//! Builds, seals and queues the next private snapshot from saved readings.
use super::{
    LocalSyncError, PrivateSnapshot, SnapshotActivity, SnapshotError, SnapshotInput,
    SnapshotLocalUsage, SnapshotProfile, sync_id,
};
use crate::{LogConsent, Storage, SubscriptionRecord};
use sha2::{Digest, Sha256};
use std::fmt;
use uuid::Uuid;

/// The most recent local usage days that a snapshot carries.
const LOCAL_DAYS: [i64; 3] = [365, 90, 30];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BuildError {
    /// Private sync is not enrolled or is paused.
    Inactive,
    /// A sealed packet is waiting for upload. Send it before building another.
    Pending,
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
    /// Projects every active account and every consented local tool, seals the packet and
    /// queues it. Returns the queued revision. Call only while private sync is enrolled and on.
    pub fn queue_private_sync_snapshot(
        &mut self,
        captured_at_utc: &str,
        time_zone: &str,
        today: &str,
    ) -> Result<u64, BuildError> {
        let state = self
            .private_sync_enrollment()?
            .ok_or(BuildError::Inactive)?;
        if self.pending_private_sync()?.is_some() {
            return Err(BuildError::Pending);
        }
        let revision = state.next_revision()?;
        let key = state.key();
        let device_id = key.device_id();
        let (_, key_bytes) = key.browser_link_key();

        let profiles = self
            .list_profiles()
            .map_err(|_| BuildError::ReadFailed)?
            .into_iter()
            .filter(|profile| !profile.archived)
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

        // Fewer days keep a long history within the packet limit.
        let mut last = BuildError::Invalid;
        for days in LOCAL_DAYS {
            let read = self
                .local_usage_read(&days_before(today, days)?, today)
                .map_err(|_| BuildError::ReadFailed)?;
            let grouped: Vec<&str> = read
                .grouped
                .iter()
                .map(|group| group.scope.tool.as_str())
                .collect();
            let legacy_ids: Vec<(Uuid, String)> = read
                .legacy
                .iter()
                .filter(|entry| {
                    entry.source.consent == LogConsent::Granted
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
            let projected = PrivateSnapshot::project(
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
                },
            );
            let sealed = projected.and_then(|snapshot| key.seal_for_upload(&snapshot));
            match sealed {
                Ok(packet) => {
                    drop(state);
                    self.queue_private_sync(&packet)?;
                    return Ok(revision);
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
    fn derived_ids_are_version_four_stable_and_keyed() {
        let one = derived_id(&[1; 32], b"account", "local");
        assert_eq!(one, derived_id(&[1; 32], b"account", "local"));
        assert_ne!(one, derived_id(&[2; 32], b"account", "local"));
        assert_ne!(one, derived_id(&[1; 32], b"legacy", "local"));
        assert!(sync_id(one));
    }
}
