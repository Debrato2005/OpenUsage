//! Saved readings for the tray, the compact panel and bar widgets. Reads only; never starts a read.
use super::*;
use openusage_storage::QuotaWindow;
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

fn utc(unix: i64) -> Option<String> {
    jiff::Timestamp::from_second(unix)
        .ok()
        .map(|t| t.strftime("%Y-%m-%dT%H:%M:%SZ").to_string())
}

impl Workspace {
    pub(crate) fn tray_summary(&self, now: jiff::Timestamp) -> Result<TraySummary, CommandError> {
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
            let offline = profile.connection_state == ProfileConnectionState::Offline;
            let freshness = match reading.commit.observed_at_utc.parse::<jiff::Timestamp>() {
                Ok(observed) if observed > now => Some("unknown"),
                Ok(_) if offline => Some("stale"),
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
                for (role, window) in [("primary", &limit.primary), ("secondary", &limit.secondary)]
                {
                    let Some(&QuotaWindow {
                        used_percent,
                        window_duration_mins,
                        resets_at_unix,
                    }) = window.as_ref()
                    else {
                        continue;
                    };
                    let passed = resets_at_unix.is_some_and(|at| at <= now.as_second());
                    limits.push(TrayLimit {
                        key: format!("{}/{}/{role}", profile.id, limit.limit_id),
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
