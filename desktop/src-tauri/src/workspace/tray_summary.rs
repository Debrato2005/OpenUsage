//! Saved readings for the tray, the compact panel and bar widgets. Reads only; never starts a read.
use super::{
    quota_storage::{PaceEvidence, reset_due},
    *,
};
use openusage_storage::{QuotaWindow, QuotaWindowRole, pace::WindowPace};
use std::collections::{BTreeMap, BTreeSet};

/// Quota readings stay Current for 10 minutes after observation (OU-STATE-005, OU-STATE-007).
const FRESH_SECONDS: i64 = 600;

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrayLimit {
    /// `profileId/limitId/role`, the stable key that tray preferences order and hide.
    pub key: String,
    pub profile_id: String,
    pub profile_label: String,
    pub limit_name: Option<String>,
    pub duration_mins: Option<u64>,
    /// None when the account has no saved reading. Missing is not zero.
    pub remaining_percent: Option<u8>,
    pub resets_at_utc: Option<String>,
    pub observed_at_utc: Option<String>,
    /// A mark the tray must keep visible: stale, unknown, not_available, reset_passed, or a reading status.
    pub mark: Option<&'static str>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrayTool {
    pub tool: String,
    pub date: String,
    pub time_zone: String,
    /// Decimal string: token totals can exceed JavaScript's safe integers.
    pub tokens: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TraySummary {
    pub monitoring: &'static str,
    pub limits: Vec<TrayLimit>,
    pub tools: Vec<TrayTool>,
}

/// The pace of one limit, exact in basis points. Every number stays None when it is not known.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PaceReading {
    pub state: &'static str,
    pub even_pace_bp: Option<i64>,
    pub rate_bp_per_hour: Option<i64>,
    pub projected_used_bp: Option<i64>,
}

impl Default for PaceReading {
    fn default() -> Self {
        Self {
            state: "not_available",
            even_pace_bp: None,
            rate_bp_per_hour: None,
            projected_used_bp: None,
        }
    }
}

impl From<WindowPace> for PaceReading {
    fn from(pace: WindowPace) -> Self {
        Self {
            state: pace.state.as_str(),
            even_pace_bp: pace.even_pace_bp,
            rate_bp_per_hour: pace.rate_bp_per_hour,
            projected_used_bp: pace.projected_used_bp,
        }
    }
}

/// What the pages show beside a `TrayLimit`.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowReading {
    pub provider: &'static str,
    pub connection_state: &'static str,
    pub pace: PaceReading,
}

fn utc(unix: i64) -> Option<String> {
    jiff::Timestamp::from_second(unix)
        .ok()
        .map(|t| t.strftime("%Y-%m-%dT%H:%M:%SZ").to_string())
}

/// One saved window and what is known about its reading.
struct LimitWindow<'a> {
    saved: &'a openusage_storage::StoredQuota,
    limit_id: &'a str,
    role: QuotaWindowRole,
    window: &'a QuotaWindow,
    fresh: bool,
    reset_passed: bool,
    complete: bool,
}

impl Workspace {
    /// A sign-in runs, so a surface must not move under the person (OU-FLEET-003).
    pub(crate) fn sign_in_active(&self) -> bool {
        self.provider.sign_in_active() || !self.connections.device_flows.is_empty()
    }

    pub(crate) fn tray_summary(&self, now: jiff::Timestamp) -> Result<TraySummary, CommandError> {
        self.saved_limits(now, |_, _| Ok(()))
    }

    /// The tray summary with one reading for each of its limits, in the same order.
    pub(crate) fn surface_summary(
        &self,
        now: jiff::Timestamp,
    ) -> Result<(TraySummary, Vec<WindowReading>), CommandError> {
        let mut readings = Vec::new();
        let summary = self.saved_limits(now, |profile, window| {
            readings.push(WindowReading {
                provider: profile.provider.as_str(),
                connection_state: connection_state(profile.connection_state),
                pace: match window {
                    Some(window) => self.limit_pace(profile, window)?.into(),
                    None => PaceReading::default(),
                },
            });
            Ok(())
        })?;
        Ok((summary, readings))
    }

    fn limit_pace(
        &self,
        profile: &openusage_storage::ProfileSummary,
        limit: LimitWindow<'_>,
    ) -> Result<WindowPace, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        self.saved_window_pace(
            storage,
            limit.saved,
            limit.limit_id,
            limit.role,
            limit.window,
            PaceEvidence {
                fresh: limit.fresh && !limit.reset_passed,
                complete: limit.complete,
                live: self.live_quota_for_profile(profile),
            },
        )
    }

    /// Calls `each` once for each limit of the summary, in the same order.
    fn saved_limits(
        &self,
        now: jiff::Timestamp,
        mut each: impl FnMut(
            &openusage_storage::ProfileSummary,
            Option<LimitWindow<'_>>,
        ) -> Result<(), CommandError>,
    ) -> Result<TraySummary, CommandError> {
        let storage = self.storage.as_ref().ok_or(CommandError::WorkspaceLocked)?;
        let failed = |_| CommandError::StorageUnavailable;
        let mut limits = Vec::new();
        for profile in storage
            .list_profiles()
            .map_err(failed)?
            .into_iter()
            .filter(|p| !p.archived)
        {
            let Some(view) = storage
                .current_quota_view(&profile.id)
                .map_err(|_| CommandError::ProviderQuotaLoadFailed)?
            else {
                each(&profile, None)?;
                limits.push(TrayLimit {
                    key: format!("{}//", profile.id),
                    profile_id: profile.id.clone(),
                    profile_label: profile.label.clone(),
                    limit_name: None,
                    duration_mins: None,
                    remaining_percent: None,
                    resets_at_utc: None,
                    observed_at_utc: None,
                    mark: Some("not_available"),
                });
                continue;
            };
            let reading = view.reading;
            let disconnected = profile.connection_state != ProfileConnectionState::Connected;
            let freshness = match reading.commit.observed_at_utc.parse::<jiff::Timestamp>() {
                Ok(observed) if observed > now => Some("unknown"),
                Ok(_) if disconnected => Some("stale"),
                Ok(observed)
                    if now.duration_since(observed)
                        < jiff::SignedDuration::from_secs(FRESH_SECONDS) =>
                {
                    None
                }
                Ok(_) => Some("stale"),
                Err(_) => Some("unknown"),
            };
            // A reading saved before evidence records existed keeps a visible mark (S-04).
            let status = view
                .audit
                .reading_status()
                .is_none()
                .then_some("no_evidence");
            for limit in &reading.limits {
                for (role, window) in [
                    (QuotaWindowRole::Primary, &limit.primary),
                    (QuotaWindowRole::Secondary, &limit.secondary),
                ] {
                    let Some(window) = window.as_ref() else {
                        continue;
                    };
                    let QuotaWindow {
                        used_percent,
                        window_duration_mins,
                        resets_at_unix,
                    } = *window;
                    let pending_reset_at_unix = reading
                        .reset_assessments
                        .iter()
                        .find(|a| a.limit_id == limit.limit_id && a.window_role == role)
                        .and_then(|a| a.pending_reset_at_unix);
                    let passed = reset_due(pending_reset_at_unix, now.into())
                        || reset_due(resets_at_unix, now.into());
                    each(
                        &profile,
                        Some(LimitWindow {
                            saved: &reading,
                            limit_id: &limit.limit_id,
                            role,
                            window,
                            fresh: freshness.is_none(),
                            reset_passed: passed,
                            complete: status.is_none(),
                        }),
                    )?;
                    limits.push(TrayLimit {
                        key: format!("{}/{}/{}", profile.id, limit.limit_id, role.as_str()),
                        profile_id: profile.id.clone(),
                        profile_label: profile.label.clone(),
                        limit_name: limit.limit_name.clone(),
                        duration_mins: window_duration_mins,
                        remaining_percent: Some(100 - used_percent.min(100)),
                        resets_at_utc: resets_at_unix.and_then(utc),
                        observed_at_utc: Some(reading.commit.observed_at_utc.clone()),
                        // A passed reset time is not proof of a reset (Section 6.2).
                        mark: if passed {
                            Some("reset_passed")
                        } else {
                            freshness.or(status)
                        },
                    });
                }
            }
        }
        Ok(TraySummary {
            monitoring: self.monitoring_state().as_str(),
            limits,
            tools: today_tools(storage, now)?,
        })
    }
}

/// Today's tokens per tool, each in its own saved time zone. Undated totals stay out.
fn today_tools(storage: &Storage, now: jiff::Timestamp) -> Result<Vec<TrayTool>, CommandError> {
    let failed = |_| CommandError::StorageUnavailable;
    let date = |zone: &str| {
        jiff::tz::TimeZone::get(zone)
            .map(|tz| now.to_zoned(tz).date().to_string())
            .map_err(|_| CommandError::StorageUnavailable)
    };
    let zones: BTreeSet<String> = storage
        .log_sources()
        .map_err(failed)?
        .into_iter()
        .filter_map(|s| s.time_zone)
        .collect();
    let mut days = BTreeMap::new();
    for zone in &zones {
        days.insert(date(zone)?, ());
    }
    let mut tools = BTreeMap::new();
    for day in days.keys() {
        let read = storage.local_usage_read(day, day).map_err(failed)?;
        for group in read.grouped {
            let Some(zone) = group.scope.time_zone.clone() else {
                continue;
            };
            if &date(&zone)? != day {
                continue;
            }
            let Some(total) = group.dated_total else {
                continue;
            };
            tools.insert(
                group.scope.tool.clone(),
                TrayTool {
                    tool: group.scope.tool,
                    date: day.clone(),
                    time_zone: zone,
                    tokens: total.total_tokens.to_string(),
                },
            );
        }
        let mut legacy_totals: BTreeMap<String, (String, u128)> = BTreeMap::new();
        for entry in read.legacy {
            if entry.source.consent != openusage_storage::LogConsent::Granted {
                continue;
            }
            let Some(zone) = entry.source.time_zone.clone() else {
                continue;
            };
            if &date(&zone)? != day || tools.contains_key(&entry.source.tool) {
                continue;
            }
            let sum: u128 = entry
                .days
                .iter()
                .filter(|d| d.counts.local_date == *day)
                .map(|d| u128::from(d.counts.total_tokens))
                .sum();
            if sum > 0 {
                let slot = legacy_totals
                    .entry(entry.source.tool)
                    .or_insert_with(|| (zone, 0));
                slot.1 = slot.1.saturating_add(sum);
            }
        }
        for (tool, (time_zone, total)) in legacy_totals {
            tools.insert(
                tool.clone(),
                TrayTool {
                    tool,
                    date: day.clone(),
                    time_zone,
                    tokens: total.to_string(),
                },
            );
        }
    }
    Ok(tools.into_values().collect())
}
