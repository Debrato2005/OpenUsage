//! Builds, seals and queues the next private snapshot from saved readings.
use super::{
    LocalSyncError, PrivateSnapshot, SharedSource, SnapshotActivity, SnapshotError, SnapshotInput,
    SnapshotLeague, SnapshotLocalUsage, SnapshotProfile, sync_id,
};
use crate::{
    LogConsent, ProfileConnectionState, QuotaWindowRole, Storage, SubscriptionRecord,
    pace::{Bounds, PaceInput, WindowPace, window_pace},
};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fmt};
use uuid::Uuid;

/// Local usage days carried by every snapshot (never silently shortened; OU-SCALE-002 / SRS §17).
const LOCAL_DAYS: [i64; 1] = [365];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BuildError {
    /// Private sync is not enrolled or is paused.
    Inactive,
    /// A sealed packet is waiting for upload. Send it before building another.
    Pending,
    /// The user has not yet reviewed what this link shares.
    Unreviewed,
    ReadFailed,
    TooLarge,
    Invalid,
    Local(LocalSyncError),
}

impl fmt::Display for BuildError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Inactive => f.write_str("Private sync is off."),
            Self::Pending => f.write_str("A private sync packet is already pending."),
            Self::Unreviewed => f.write_str("Choose what the website gets first."),
            Self::ReadFailed => f.write_str("Saved readings could not be read."),
            Self::TooLarge => f.write_str("The private snapshot exceeds the size limit."),
            Self::Invalid => f.write_str("Saved readings did not pass the snapshot checks."),
            Self::Local(error) => fmt::Display::fmt(error, f),
        }
    }
}

impl std::error::Error for BuildError {}

impl From<LocalSyncError> for BuildError {
    fn from(error: LocalSyncError) -> Self {
        match error {
            LocalSyncError::Inactive => Self::Inactive,
            LocalSyncError::Pending => Self::Pending,
            other => Self::Local(other),
        }
    }
}

impl From<SnapshotError> for BuildError {
    fn from(error: SnapshotError) -> Self {
        match error {
            SnapshotError::TooLarge => Self::TooLarge,
            SnapshotError::InvalidInput | SnapshotError::EncryptionFailed => Self::Invalid,
        }
    }
}

/// A random-looking ID that stays stable for one key epoch and reveals no local ID.
fn derived_id(key: &[u8; 32], label: &[u8], local: &str) -> Uuid {
    let mut hash = Sha256::new();
    hash.update(b"openusage-private-sync-id\0");
    hash.update(key);
    hash.update(label);
    hash.update([0]);
    hash.update(local.as_bytes());
    let digest = hash.finalize();
    let mut bytes = [0; 16];
    bytes.copy_from_slice(&digest[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    Uuid::from_bytes(bytes)
}

fn days_before(today: &str, days: i64) -> Result<String, BuildError> {
    let date: jiff::civil::Date = today.parse().map_err(|_| BuildError::Invalid)?;
    date.checked_sub(jiff::Span::new().days(days - 1))
        .map(|day| day.to_string())
        .map_err(|_| BuildError::Invalid)
}

impl Storage {
    /// Projects every active account and consented local tool that the user left shared,
    /// seals the packet and queues it. Returns the queued revision. Call only while private sync is enrolled and on.
    pub fn queue_private_sync_snapshot(
        &mut self,
        captured_at_utc: &str,
        time_zone: &str,
        today: &str,
    ) -> Result<u64, BuildError> {
        self.queue_private_sync_snapshot_with_leagues(captured_at_utc, time_zone, today, None)
    }

    /// Same as `queue_private_sync_snapshot`, but skips queuing when the content digest
    /// (excluding `capturedAtUtc` and `revision`) matches `previous_digest`.
    pub fn queue_private_sync_snapshot_if_changed(
        &mut self,
        captured_at_utc: &str,
        time_zone: &str,
        today: &str,
        previous_digest: Option<[u8; 32]>,
    ) -> Result<Option<(u64, [u8; 32])>, BuildError> {
        self.queue_private_sync_snapshot_full(
            captured_at_utc,
            time_zone,
            today,
            None,
            previous_digest,
        )
    }

    /// As [`Self::queue_private_sync_snapshot`], with the Rank account's league standings.
    /// `None` means the standings are unavailable, so a shared snapshot carries `null`.
    pub fn queue_private_sync_snapshot_with_leagues(
        &mut self,
        captured_at_utc: &str,
        time_zone: &str,
        today: &str,
        leagues: Option<&[SnapshotLeague]>,
    ) -> Result<u64, BuildError> {
        self.queue_private_sync_snapshot_full(captured_at_utc, time_zone, today, leagues, None)?
            .map(|(revision, _)| revision)
            .ok_or(BuildError::Invalid)
    }

    pub fn queue_private_sync_snapshot_full(
        &mut self,
        captured_at_utc: &str,
        time_zone: &str,
        today: &str,
        leagues: Option<&[SnapshotLeague]>,
        previous_digest: Option<[u8; 32]>,
    ) -> Result<Option<(u64, [u8; 32])>, BuildError> {
        let state = self
            .private_sync_enrollment()?
            .ok_or(BuildError::Inactive)?;
        if !state.reviewed {
            return Err(BuildError::Unreviewed);
        }
        if self.pending_private_sync()?.is_some() {
            return Err(BuildError::Pending);
        }
        let excluded = &state.excluded;
        let leagues = SharedSource::Leagues.is_shared(excluded).then_some(leagues);
        let revision = state.next_revision()?;
        let key = state.key();
        let device_id = key.device_id();
        let (_, key_bytes) = key.browser_link_key();

        let profiles = self
            .list_profiles()
            .map_err(|_| BuildError::ReadFailed)?
            .into_iter()
            .filter(|profile| {
                !profile.archived && SharedSource::Account(profile.id.clone()).is_shared(excluded)
            })
            .collect::<Vec<_>>();
        let mut quotas = Vec::with_capacity(profiles.len());
        let mut activities = Vec::with_capacity(profiles.len());
        let mut subscriptions: Vec<Vec<SubscriptionRecord>> = Vec::with_capacity(profiles.len());
        for profile in &profiles {
            quotas.push(
                self.current_quota_view(&profile.id)
                    .map_err(|_| BuildError::ReadFailed)?,
            );
            activities.push(
                self.current_activity_view(&profile.id)
                    .map_err(|_| BuildError::ReadFailed)?,
            );
            subscriptions.push(
                self.list_subscriptions(&profile.id, None)
                    .map_err(|_| BuildError::ReadFailed)?
                    .records,
            );
        }
        let captured_ms = captured_at_utc
            .parse::<jiff::Timestamp>()
            .map_err(|_| BuildError::Invalid)?
            .as_millisecond();
        let mut paces: Vec<BTreeMap<(usize, &'static str), WindowPace>> =
            Vec::with_capacity(profiles.len());
        for (index, profile) in profiles.iter().enumerate() {
            let mut profile_paces = BTreeMap::new();
            if let Some(view) = &quotas[index] {
                let saved = &view.reading;
                let observed_ms = saved
                    .commit
                    .observed_at_utc
                    .parse::<jiff::Timestamp>()
                    .map_err(|_| BuildError::Invalid)?
                    .as_millisecond();
                let offline = profile.connection_state == ProfileConnectionState::Offline;
                let age_fresh =
                    !offline && captured_ms >= observed_ms && captured_ms - observed_ms <= 600_000;
                let complete = view.audit.reading_status().is_some();
                for (limit_index, limit) in saved.limits.iter().enumerate() {
                    for (role, field, window) in [
                        (QuotaWindowRole::Primary, "primary", &limit.primary),
                        (QuotaWindowRole::Secondary, "secondary", &limit.secondary),
                    ] {
                        let Some(w) = window.as_ref() else {
                            continue;
                        };
                        let bounds = match (w.resets_at_unix, w.window_duration_mins) {
                            (Some(reset_sec), Some(mins)) if mins > 0 => {
                                let end_ms = reset_sec.checked_mul(1_000);
                                let span_ms =
                                    i64::try_from(mins).ok().and_then(|m| m.checked_mul(60_000));
                                match (end_ms, span_ms.and_then(|s| end_ms?.checked_sub(s))) {
                                    (Some(end_ms), Some(start_ms)) if end_ms > start_ms => {
                                        Bounds::Fixed { start_ms, end_ms }
                                    }
                                    _ => Bounds::Unknown,
                                }
                            }
                            _ => Bounds::Unknown,
                        };
                        let points = self
                            .window_pace_points(
                                saved,
                                &limit.limit_id,
                                role,
                                w.window_duration_mins,
                                w.resets_at_unix,
                            )
                            .map_err(|_| BuildError::ReadFailed)?;
                        let reset_due = w
                            .resets_at_unix
                            .is_some_and(|r| r.saturating_mul(1_000) <= captured_ms);
                        let pace = window_pace(&PaceInput {
                            bounds,
                            points,
                            fresh: age_fresh && !reset_due,
                            complete,
                        });
                        profile_paces.insert((limit_index, field), pace);
                    }
                }
            }
            paces.push(profile_paces);
        }
        let snapshot_profiles = profiles
            .iter()
            .enumerate()
            .map(|(index, profile)| SnapshotProfile {
                account_id: derived_id(key_bytes, b"account", &profile.id),
                profile,
                alias: None,
                quota: quotas[index]
                    .as_ref()
                    .map(|view| (&view.reading, Some(view.audit))),
                activity: activities[index].as_ref().map(|view| SnapshotActivity {
                    reading: &view.reading,
                    audit: Some(view.audit),
                    days: &view.days,
                    truncated: view.truncated,
                }),
                subscriptions: &subscriptions[index],
            })
            .collect::<Vec<_>>();
        if snapshot_profiles
            .iter()
            .any(|profile| !sync_id(profile.account_id) || profile.account_id == device_id)
        {
            return Err(BuildError::Invalid);
        }

        let granted: Vec<String> = self
            .log_sources()
            .map_err(|_| BuildError::ReadFailed)?
            .into_iter()
            .filter(|source| {
                source.consent == LogConsent::Granted
                    && SharedSource::Tool(source.tool.clone()).is_shared(excluded)
            })
            .map(|source| source.tool)
            .collect();
        // Fewer days keep a long history within the packet limit.
        let mut last = BuildError::Invalid;
        for days in LOCAL_DAYS {
            let read = self
                .local_usage_read(&days_before(today, days)?, today)
                .map_err(|_| BuildError::ReadFailed)?;
            // A tool that is now off keeps its saved rows locally but leaves the snapshot.
            let grouped: Vec<&str> = read
                .grouped
                .iter()
                .map(|group| group.scope.tool.as_str())
                .filter(|tool| granted.iter().any(|source| source == tool))
                .collect();
            let legacy_ids: Vec<(Uuid, String)> = read
                .legacy
                .iter()
                .filter(|entry| {
                    entry.source.consent == LogConsent::Granted
                        && SharedSource::Tool(entry.source.tool.clone()).is_shared(excluded)
                        && openusage_locallogs::tools::tool(&entry.source.tool).is_some()
                })
                .map(|entry| {
                    (
                        derived_id(key_bytes, b"legacy", &entry.source.id),
                        entry.source.id.clone(),
                    )
                })
                .collect();
            let legacy: Vec<(Uuid, &str)> = legacy_ids
                .iter()
                .map(|(id, source)| (*id, source.as_str()))
                .collect();
            let projected = PrivateSnapshot::project_with_paces(
                device_id,
                revision,
                SnapshotInput {
                    captured_at_utc,
                    time_zone,
                    profiles: &snapshot_profiles,
                    local_usage: Some(SnapshotLocalUsage {
                        read: &read,
                        grouped_tools: &grouped,
                        legacy_sources: &legacy,
                    }),
                    leagues,
                },
                &paces,
            );
            let digest = match &projected {
                Ok(snapshot) => {
                    let digest = snapshot.content_digest();
                    if previous_digest == Some(digest) {
                        return Ok(None);
                    }
                    Some(digest)
                }
                Err(_) => None,
            };
            let sealed = projected.and_then(|snapshot| key.seal_for_upload(&snapshot));
            match sealed {
                Ok(packet) => {
                    drop(state);
                    self.queue_private_sync(&packet)?;
                    return Ok(digest.map(|value| (revision, value)));
                }
                Err(error) => {
                    last = error.into();
                    if last != BuildError::TooLarge {
                        break;
                    }
                }
            }
        }
        Err(last)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::private_sync::MAX_SNAPSHOT_LEAGUES;
    use serde_json::Value;

    const ORIGIN: &str = "https://private.example.invalid/";
    const TOKEN: &str = "ou1.101.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const KEY: [u8; 32] = [84; 32];

    fn id() -> Uuid {
        Uuid::parse_str("12345678-1234-4abc-9def-000000000001").unwrap()
    }

    #[test]
    fn queues_one_sealed_revision_and_refuses_a_second_until_it_is_accepted() {
        let directory = crate::tests::private_directory();
        let mut storage = Storage::create(&directory.path().join("w.db"), &KEY).unwrap();
        assert_eq!(
            storage.queue_private_sync_snapshot("2026-12-17T12:00:00.000Z", "UTC", "2026-12-17"),
            Err(BuildError::Inactive)
        );
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
        assert_eq!(
            storage.queue_private_sync_snapshot("2026-12-17T12:00:00.000Z", "UTC", "2026-12-17"),
            Err(BuildError::Unreviewed)
        );
        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        let first = storage
            .queue_private_sync_snapshot("2026-12-17T12:00:00.000Z", "UTC", "2026-12-17")
            .unwrap();
        assert_eq!(first, 1);
        assert_eq!(
            storage.queue_private_sync_snapshot("2026-12-17T12:00:01.000Z", "UTC", "2026-12-17"),
            Err(BuildError::Pending)
        );
        let pending = storage.pending_private_sync().unwrap().unwrap();
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        assert_eq!(pending.packet.revision(), 1);
        let plaintext = state
            .key()
            .open_test_packet(pending.packet.as_bytes())
            .unwrap();
        let json: Value = serde_json::from_slice(&plaintext).unwrap();
        assert_eq!(json["deviceId"], id().to_string());
        assert_eq!(json["localUsage"]["toDate"], "2026-12-17");
        assert_eq!(json["localUsage"]["fromDate"], "2025-12-18");

        storage.accept_private_sync(id(), 1, 1_000).unwrap();
        assert_eq!(
            storage
                .queue_private_sync_snapshot("2026-12-17T12:01:00.000Z", "UTC", "2026-12-17")
                .unwrap(),
            2
        );
        storage.set_private_sync_enabled(id(), false).unwrap();
        assert_eq!(
            storage.queue_private_sync_snapshot("2026-12-17T12:02:00.000Z", "UTC", "2026-12-17"),
            Err(BuildError::Inactive)
        );
    }

    #[test]
    fn granted_local_logs_enter_the_snapshot_under_a_keyed_id_and_leave_when_disabled() {
        let directory = crate::tests::private_directory();
        let mut storage = Storage::create(&directory.path().join("w.db"), &KEY).unwrap();
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        let folder = directory.path().join("private-log-folder");
        let folder = folder.to_str().unwrap();
        let now = "2026-12-17T12:00:00.000Z";
        let source = storage
            .set_log_source("codex", folder, LogConsent::Granted, now)
            .unwrap();
        let row = crate::LocalUsageRow {
            local_date: "2026-12-16".into(),
            tool: "codex".into(),
            model: "gpt-5".into(),
            input_tokens: 8,
            output_tokens: 4,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: 12,
            estimated_value_usd_micros: None,
        };
        storage
            .save_local_usage_scan(&crate::LocalUsageScan {
                log_source_ids: std::slice::from_ref(&source.id),
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: now,
                rows: std::slice::from_ref(&row),
            })
            .unwrap();
        let snapshot = |storage: &mut Storage, revision: u64| {
            storage
                .queue_private_sync_snapshot(now, "UTC", "2026-12-17")
                .unwrap();
            let state = storage.private_sync_enrollment().unwrap().unwrap();
            let pending = storage.pending_private_sync().unwrap().unwrap();
            let json: Value = serde_json::from_slice(
                &state
                    .key()
                    .open_test_packet(pending.packet.as_bytes())
                    .unwrap(),
            )
            .unwrap();
            storage
                .accept_private_sync(id(), revision, 1_000 * revision)
                .unwrap();
            (json, state)
        };
        let (json, state) = snapshot(&mut storage, 1);
        let legacy = &json["localUsage"]["legacy"][0];
        let expected = derived_id(state.key().browser_link_key().1, b"legacy", &source.id);
        assert_eq!(legacy["sourceId"], expected.to_string());
        assert_eq!(legacy["days"][0]["totalTokens"], "12");
        assert!(
            !serde_json::to_string(&json)
                .unwrap()
                .contains("private-log-folder")
        );

        let excluded = [SharedSource::Tool("codex".into())].into();
        storage.set_private_sync_sharing(id(), &excluded).unwrap();
        let (json, _) = snapshot(&mut storage, 2);
        assert_eq!(json["localUsage"]["legacy"], serde_json::json!([]));

        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        storage
            .set_log_source("codex", folder, LogConsent::Withdrawn, now)
            .unwrap();
        let (json, _) = snapshot(&mut storage, 3);
        assert_eq!(json["localUsage"]["legacy"], serde_json::json!([]));
    }

    #[test]
    fn an_excluded_account_leaves_the_snapshot_and_a_change_drops_the_waiting_packet() {
        let directory = crate::tests::private_directory();
        let mut storage = Storage::create(&directory.path().join("w.db"), &KEY).unwrap();
        let kept = "12345678-1234-4abc-9def-00000000000a";
        let left = "12345678-1234-4abc-9def-00000000000b";
        storage.create_profile(kept, "Kept", kept).unwrap();
        storage.create_profile(left, "Left", left).unwrap();
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        storage
            .queue_private_sync_snapshot("2026-12-17T12:00:00.000Z", "UTC", "2026-12-17")
            .unwrap();
        let excluded = [SharedSource::Account(left.into())].into();
        storage.set_private_sync_sharing(id(), &excluded).unwrap();
        assert!(storage.pending_private_sync().unwrap().is_none());
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        assert!(state.reviewed);
        assert_eq!(state.excluded, excluded);

        storage
            .queue_private_sync_snapshot("2026-12-17T12:01:00.000Z", "UTC", "2026-12-17")
            .unwrap();
        let pending = storage.pending_private_sync().unwrap().unwrap();
        let json: Value = serde_json::from_slice(
            &state
                .key()
                .open_test_packet(pending.packet.as_bytes())
                .unwrap(),
        )
        .unwrap();
        let key = state.key().browser_link_key().1;
        let accounts: Vec<_> = json["profiles"]
            .as_array()
            .unwrap()
            .iter()
            .map(|profile| profile["accountId"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(accounts, [derived_id(key, b"account", kept).to_string()]);

        let bad = [SharedSource::Tool("../x".into())].into();
        assert_eq!(
            storage.set_private_sync_sharing(id(), &bad),
            Err(LocalSyncError::Invalid)
        );
    }

    fn league() -> SnapshotLeague {
        let member = |alias: &str, rank: Option<u64>, tokens: Option<u64>, you: bool| {
            crate::private_sync::SnapshotLeagueMember {
                rank,
                alias: alias.into(),
                organizer: !you,
                you,
                total_tokens: tokens,
                estimated_value_micros: None,
                active_days: u64::from(tokens.is_some()),
                tiles: tokens.map_or_else(Vec::new, |_| vec!["2026-12-15".into()]),
            }
        };
        SnapshotLeague {
            name: "Night owls".into(),
            week_start: "2026-12-14".into(),
            week_end: "2026-12-20".into(),
            members: vec![
                member("Bee", Some(1), Some(9_007_199_254_740_993), false),
                member("Deb", None, None, true),
            ],
        }
    }

    fn queued(storage: &mut Storage, leagues: Option<&[SnapshotLeague]>) -> Value {
        storage
            .queue_private_sync_snapshot_with_leagues(
                "2026-12-17T12:00:00.000Z",
                "UTC",
                "2026-12-17",
                leagues,
            )
            .unwrap();
        let pending = storage.pending_private_sync().unwrap().unwrap();
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        let plaintext = state
            .key()
            .open_test_packet(pending.packet.as_bytes())
            .unwrap();
        let revision = pending.packet.revision();
        storage.accept_private_sync(id(), revision, 1_000).unwrap();
        serde_json::from_slice(&plaintext).unwrap()
    }

    #[test]
    fn leagues_are_present_null_when_unavailable_and_absent_when_excluded() {
        let directory = crate::tests::private_directory();
        let mut storage = Storage::create(&directory.path().join("w.db"), &KEY).unwrap();
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        let leagues = [league()];

        let shared = queued(&mut storage, Some(&leagues));
        assert_eq!(
            shared["leagues"],
            serde_json::json!([{
                "name": "Night owls", "weekStart": "2026-12-14", "weekEnd": "2026-12-20",
                "members": [
                    { "rank": "1", "alias": "Bee", "organizer": true, "you": false,
                      "totalTokens": "9007199254740993", "estimatedValueMicros": null,
                      "activeDays": "1", "tiles": ["2026-12-15"] },
                    { "rank": null, "alias": "Deb", "organizer": false, "you": true,
                      "totalTokens": null, "estimatedValueMicros": null,
                      "activeDays": "0", "tiles": [] },
                ],
            }])
        );
        // A failed read is unavailable, never an empty list or a zero.
        let unavailable = queued(&mut storage, None);
        assert!(unavailable.as_object().unwrap().contains_key("leagues"));
        assert_eq!(unavailable["leagues"], Value::Null);
        assert_eq!(
            queued(&mut storage, Some(&[]))["leagues"],
            serde_json::json!([])
        );

        let excluded = [SharedSource::Leagues].into_iter().collect();
        storage.set_private_sync_sharing(id(), &excluded).unwrap();
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        assert!(state.excluded.contains(&SharedSource::Leagues));
        let hidden = queued(&mut storage, Some(&leagues));
        assert!(!hidden.as_object().unwrap().contains_key("leagues"));
    }

    #[test]
    fn a_league_outside_the_service_rules_is_refused() {
        assert!(league().is_valid());
        let mut wrong = league();
        wrong.week_start = "2026-12-15".into();
        assert!(!wrong.is_valid());
        let mut wrong = league();
        wrong.members[0].tiles = vec!["2026-12-21".into()];
        assert!(!wrong.is_valid());
        let mut wrong = league();
        wrong.members[1].alias = "Bee".into();
        assert!(!wrong.is_valid());
        let mut wrong = league();
        wrong.members[1].you = false;
        assert!(!wrong.is_valid());
        let mut wrong = league();
        wrong.name = " spaced".into();
        assert!(!wrong.is_valid());
        let many = vec![league(); MAX_SNAPSHOT_LEAGUES + 1];
        let storage_dir = crate::tests::private_directory();
        let mut storage = Storage::create(&storage_dir.path().join("w.db"), &KEY).unwrap();
        storage.enroll_private_sync(ORIGIN, id(), TOKEN, 1).unwrap();
        storage
            .set_private_sync_sharing(id(), &Default::default())
            .unwrap();
        assert_eq!(
            storage.queue_private_sync_snapshot_with_leagues(
                "2026-12-17T12:00:00.000Z",
                "UTC",
                "2026-12-17",
                Some(&many),
            ),
            Err(BuildError::Invalid)
        );
    }

    #[test]
    fn derived_ids_are_version_four_stable_and_keyed() {
        let one = derived_id(&[1; 32], b"account", "local");
        assert_eq!(one, derived_id(&[1; 32], b"account", "local"));
        assert_ne!(one, derived_id(&[2; 32], b"account", "local"));
        assert_ne!(one, derived_id(&[1; 32], b"legacy", "local"));
        assert!(sync_id(one));
    }
}
