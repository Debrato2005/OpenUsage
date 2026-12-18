use super::{MAX_PLAINTEXT, SnapshotError, VERSION, sync_id};
use crate::{
    ActivityDailyState, AuditedActivityDay, GroupedUsageRead, LegacyUsageRead, LocalPeriodTotal,
    LocalUsageCoverage, LocalUsageRead, LogConsent, ProfileConnectionState, ProfileSummary,
    QuotaWindow, QuotaWindowRole, ReadingAudit, SavedLocalPeriod, StoredActivity, StoredQuota,
    SubscriptionRecord, activity, quota, valid_time_zone,
};
use openusage_locallogs::{TokenDetails, UsagePeriod};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use uuid::Uuid;

pub struct SnapshotInput<'a> {
    pub captured_at_utc: &'a str,
    pub time_zone: &'a str,
    pub profiles: &'a [SnapshotProfile<'a>],
    pub local_usage: Option<SnapshotLocalUsage<'a>>,
    /// `None` leaves the field out because the user keeps Leagues off the website.
    /// `Some(None)` sends `null`: the standings are unavailable. Missing is never an empty list.
    pub leagues: Option<Option<&'a [SnapshotLeague]>>,
}

/// One league for the current UTC week, as the Rank service returned it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SnapshotLeague {
    pub name: String,
    pub week_start: String,
    pub week_end: String,
    pub members: Vec<SnapshotLeagueMember>,
}

/// One member, only by the group alias. Counts the service did not give stay `None`.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SnapshotLeagueMember {
    pub rank: Option<u64>,
    pub alias: String,
    pub organizer: bool,
    pub you: bool,
    pub total_tokens: Option<u64>,
    pub estimated_value_micros: Option<u64>,
    pub active_days: u64,
    /// The dates in the week with tokens, as YYYY-MM-DD.
    pub tiles: Vec<String>,
}

pub const MAX_SNAPSHOT_LEAGUES: usize = 10;
pub const MAX_LEAGUE_MEMBERS: usize = 32;

/// One explicitly selected account. Local profile and binding IDs only check provenance.
pub struct SnapshotProfile<'a> {
    pub account_id: Uuid,
    pub profile: &'a ProfileSummary,
    pub alias: Option<&'a str>,
    pub quota: Option<(&'a StoredQuota, Option<ReadingAudit>)>,
    pub activity: Option<SnapshotActivity<'a>>,
    pub subscriptions: &'a [SubscriptionRecord],
}

pub struct SnapshotActivity<'a> {
    pub reading: &'a StoredActivity,
    pub audit: Option<ReadingAudit>,
    pub days: &'a [AuditedActivityDay],
    pub truncated: bool,
}

pub struct SnapshotLocalUsage<'a> {
    pub read: &'a LocalUsageRead,
    /// The caller must authorize all contributing roots for each selected grouped tool.
    pub grouped_tools: &'a [&'a str],
    /// A random sync ID and the corresponding local source ID selected by the user.
    pub legacy_sources: &'a [(Uuid, &'a str)],
}

pub(super) fn snapshot(
    device_id: Uuid,
    revision: u64,
    input: SnapshotInput<'_>,
) -> Result<Value, SnapshotError> {
    require(
        activity::activity_utc_timestamp(input.captured_at_utc) && valid_time_zone(input.time_zone),
    )?;
    let mut ids = BTreeSet::new();
    let mut local_ids = BTreeSet::new();
    // Every counted object occupies more than 32 JSON bytes. Bound the projection before allocating it.
    let mut remaining = MAX_PLAINTEXT / 32;
    reserve(&mut remaining, input.profiles.len())?;
    let profiles = input
        .profiles
        .iter()
        .map(|profile| {
            require(
                sync_id(profile.account_id)
                    && ids.insert(profile.account_id)
                    && local_ids.insert(&profile.profile.id)
                    && profile.account_id != device_id
                    && Uuid::parse_str(&profile.profile.id).ok() != Some(profile.account_id),
            )?;
            project_profile(profile, &mut remaining)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let local_usage = input
        .local_usage
        .map(|input| local_usage(input, &mut remaining))
        .transpose()?;
    let mut value = json!({
        "schemaVersion": VERSION,
        "deviceId": device_id.to_string(),
        "revision": revision.to_string(),
        "capturedAtUtc": input.captured_at_utc,
        "timeZone": input.time_zone,
        "profiles": profiles,
        "localUsage": local_usage,
    });
    if let Some(leagues) = input.leagues {
        let leagues = match leagues {
            Some(list) => Value::Array(project_leagues(list, &mut remaining)?),
            None => Value::Null,
        };
        value["leagues"] = leagues;
    }
    Ok(value)
}

/// The service's league text rule: letters and digits first, then spaces and `'’._-`.
fn league_text(value: &str, max: usize) -> bool {
    (1..=max).contains(&value.chars().count())
        && value.trim() == value
        && value
            .chars()
            .all(|c| c.is_alphanumeric() || " '’._-".contains(c))
        && value.chars().next().is_some_and(char::is_alphanumeric)
}

fn project_leagues(
    leagues: &[SnapshotLeague],
    remaining: &mut usize,
) -> Result<Vec<Value>, SnapshotError> {
    require(leagues.len() <= MAX_SNAPSHOT_LEAGUES)?;
    reserve(remaining, leagues.len())?;
    leagues
        .iter()
        .map(|league| project_league(league, remaining))
        .collect()
}

impl SnapshotLeague {
    /// Whether this league passes the same checks as the snapshot projection.
    pub fn is_valid(&self) -> bool {
        project_league(self, &mut usize::MAX.clone()).is_ok()
    }
}

fn project_league(league: &SnapshotLeague, remaining: &mut usize) -> Result<Value, SnapshotError> {
    {
        let start: jiff::civil::Date = league
            .week_start
            .parse()
            .map_err(|_| SnapshotError::InvalidInput)?;
        let end = start
            .checked_add(jiff::Span::new().days(6))
            .map_err(|_| SnapshotError::InvalidInput)?;
        require(
            league_text(&league.name, 40)
                && start.weekday() == jiff::civil::Weekday::Monday
                && start.to_string() == league.week_start
                && end.to_string() == league.week_end
                && (1..=MAX_LEAGUE_MEMBERS).contains(&league.members.len())
                && league.members.iter().filter(|m| m.you).count() == 1,
        )?;
        reserve(remaining, league.members.len())?;
        let mut aliases = BTreeSet::new();
        let members = league
            .members
            .iter()
            .map(|m| {
                let mut tiles = BTreeSet::new();
                require(
                    league_text(&m.alias, 24)
                        && aliases.insert(m.alias.as_str())
                        && m.rank
                            .is_none_or(|rank| (1..=MAX_LEAGUE_MEMBERS as u64).contains(&rank))
                        && m.active_days <= 7
                        && m.tiles.len() <= 7
                        && m.tiles.iter().all(|day| {
                            day.as_str() >= league.week_start.as_str()
                                && day.as_str() <= league.week_end.as_str()
                                && day
                                    .parse::<jiff::civil::Date>()
                                    .is_ok_and(|d| d.to_string() == *day)
                                && tiles.insert(day.as_str())
                        }),
                )?;
                let decimal =
                    |n: Option<u64>| n.map_or(Value::Null, |n| Value::String(n.to_string()));
                Ok(json!({
                    "rank": decimal(m.rank),
                    "alias": m.alias,
                    "organizer": m.organizer,
                    "you": m.you,
                    "totalTokens": decimal(m.total_tokens),
                    "estimatedValueMicros": decimal(m.estimated_value_micros),
                    "activeDays": m.active_days.to_string(),
                    "tiles": tiles.into_iter().collect::<Vec<_>>(),
                }))
            })
            .collect::<Result<Vec<_>, SnapshotError>>()?;
        Ok(json!({
            "name": league.name,
            "weekStart": league.week_start,
            "weekEnd": league.week_end,
            "members": members,
        }))
    }
}

fn project_profile(
    profile: &SnapshotProfile<'_>,
    remaining: &mut usize,
) -> Result<Value, SnapshotError> {
    let id = &profile.profile.id;
    let alias = profile.alias;
    require(alias.is_none_or(|value| {
        (1..=48).contains(&value.len())
            && value == value.trim()
            && value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b" ._-".contains(&b))
    }))?;
    let quota = profile
        .quota
        .map(|(reading, audit)| {
            reserve(remaining, reading.limits.len())?;
            if let Some(credits) = &reading.reset_credit_details {
                reserve(remaining, credits.len())?;
            }
            require(
                &reading.binding.profile_id == id
                    && &reading.commit.profile_id == id
                    && reading.binding.binding_id == reading.commit.binding_id,
            )?;
            Ok(project_quota(reading, audit))
        })
        .transpose()?;
    let activity = profile
        .activity
        .as_ref()
        .map(|selection| {
            let SnapshotActivity {
                reading,
                audit,
                days,
                truncated,
            } = selection;
            reserve(remaining, days.len())?;
            require(
                &reading.binding.profile_id == id
                    && &reading.commit.profile_id == id
                    && reading.binding.binding_id == reading.commit.binding_id
                    && profile
                        .quota
                        .is_none_or(|(quota, _)| quota.binding == reading.binding)
                    && days.iter().all(|day| {
                        &day.context.profile_id == id
                            && day.context.binding_id == reading.binding.binding_id
                    }),
            )?;
            Ok(project_activity(reading, *audit, days, *truncated))
        })
        .transpose()?;
    reserve(remaining, profile.subscriptions.len())?;
    let subscriptions = profile
        .subscriptions
        .iter()
        .map(|record| {
            require(&record.profile_id == id)?;
            Ok(subscription(record))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let connection = match profile.profile.connection_state {
        ProfileConnectionState::Connected => "connected",
        ProfileConnectionState::AuthenticationRequired => "authentication_required",
        ProfileConnectionState::Unauthorized => "unauthorized",
        ProfileConnectionState::Offline => "offline",
        ProfileConnectionState::Unsupported => "unsupported",
        ProfileConnectionState::Error => "error",
    };
    Ok(json!({
        "accountId": profile.account_id.to_string(), "alias": alias, "provider": profile.profile.provider.as_str(),
        "connectionState": connection, "archived": profile.profile.archived,
        "quota": quota, "activity": activity, "subscriptions": subscriptions,
    }))
}

fn project_quota(quota: &StoredQuota, audit: Option<ReadingAudit>) -> Value {
    let limits = quota.limits.iter().enumerate().map(|(index, limit)| {
        let window = |window: &QuotaWindow, role| {
            let reset = quota.reset_assessments.iter().find(|reset| reset.limit_id == limit.limit_id && reset.window_role == role);
            json!({
                "usedPercent": window.used_percent,
                "windowDurationMins": exact(window.window_duration_mins),
                "resetsAtUtc": window.resets_at_unix.map(quota::unix_to_utc),
                "resetState": reset.map(|reset| reset.state.as_str()),
                "pendingResetAtUtc": reset.and_then(|reset| reset.pending_reset_at_unix).map(quota::unix_to_utc),
            })
        };
        json!({
            "ordinal": index,
            "primary": limit.primary.as_ref().map(|v| window(v, QuotaWindowRole::Primary)),
            "secondary": limit.secondary.as_ref().map(|v| window(v, QuotaWindowRole::Secondary)),
            "spendControlReached": limit.spend_control_reached,
        })
    }).collect::<Vec<_>>();
    let credits = quota.reset_credit_details.as_ref().map(|details| details.iter().map(|credit| {
        json!({ "status": credit.status.as_str(), "grantedAtUtc": quota::unix_to_utc(credit.granted_at_unix), "expiresAtUtc": credit.expires_at_unix.map(quota::unix_to_utc) })
    }).collect::<Vec<_>>());
    json!({
        "sourceMethod": crate::QUOTA_SOURCE_METHOD, "scope": crate::QUOTA_SOURCE_SCOPE,
        "sourceKind": quota.source_kind.as_str(), "sourceVersion": version(&quota.provider_version),
        "observedAtUtc": quota.commit.observed_at_utc, "audit": audit, "limits": limits,
        "availableResetCredits": quota.available_reset_credits, "resetCreditDetails": credits,
    })
}

fn project_activity(
    reading: &StoredActivity,
    audit: Option<ReadingAudit>,
    days: &[AuditedActivityDay],
    truncated: bool,
) -> Value {
    let state = match reading.daily_state {
        ActivityDailyState::Unavailable => "unavailable",
        ActivityDailyState::Empty => "empty",
        ActivityDailyState::Returned => "returned",
    };
    let days = days
        .iter()
        .map(|day| {
            json!({
                "providerDate": day.day.provider_date, "tokens": day.day.tokens,
                "observedAtUtc": day.context.observed_at_utc,
                "sourceKind": day.context.source_kind.as_str(),
                "sourceVersion": version(&day.context.provider_version), "audit": day.audit,
            })
        })
        .collect::<Vec<_>>();
    let summary = &reading.summary;
    json!({
        "sourceMethod": crate::ACTIVITY_SOURCE_METHOD, "scope": crate::ACTIVITY_SOURCE_SCOPE,
        "sourceKind": reading.source_kind.as_str(), "sourceVersion": version(&reading.provider_version),
        "observedAtUtc": reading.commit.observed_at_utc, "audit": audit,
        "lifetimeTokens": summary.lifetime_tokens, "peakDailyTokens": summary.peak_daily_tokens,
        "longestRunningTurnSec": summary.longest_running_turn_sec, "currentStreakDays": summary.current_streak_days,
        "longestStreakDays": summary.longest_streak_days, "dailyState": state, "days": days, "truncated": truncated,
    })
}

fn subscription(record: &SubscriptionRecord) -> Value {
    json!({
        "source": "user_confirmed", "observedAtUtc": record.confirmed_at_utc,
        "currency": record.currency, "currencyScale": record.currency_scale,
        "amountMinor": record.amount_minor, "intervalUnit": record.interval_unit.map(|unit| unit.as_str()),
        "intervalCount": exact(record.interval_count), "startDate": record.start_date,
        "renewalDate": record.renewal_date, "endDate": record.end_date, "cancellationDate": record.cancellation_date,
        "autoRenew": record.auto_renew, "archived": record.archived,
    })
}

fn local_usage(
    input: SnapshotLocalUsage<'_>,
    remaining: &mut usize,
) -> Result<Value, SnapshotError> {
    let read = input.read;
    require(
        activity::activity_date(&read.from_date)
            && activity::activity_date(&read.to_date)
            && read.from_date <= read.to_date,
    )?;
    let mut seen = BTreeSet::new();
    let grouped = input
        .grouped_tools
        .iter()
        .map(|tool| {
            require(seen.insert(*tool) && openusage_locallogs::tools::tool(tool).is_some())?;
            let group = read
                .grouped
                .iter()
                .find(|entry| entry.scope.tool == *tool)
                .ok_or(SnapshotError::InvalidInput)?;
            reserve(remaining, 1)?;
            for saved in group.dated.iter().chain(group.unplaced.iter()) {
                reserve(remaining, 1)?;
                reserve(remaining, saved.period.models.len())?;
            }
            Ok(grouped_usage(group))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut seen_ids = BTreeSet::new();
    let mut seen_local_ids = BTreeSet::new();
    let legacy = input
        .legacy_sources
        .iter()
        .map(|(id, source)| {
            require(
                sync_id(*id)
                    && seen_ids.insert(*id)
                    && seen_local_ids.insert(*source)
                    && Uuid::parse_str(source).ok() != Some(*id),
            )?;
            let entry = read
                .legacy
                .iter()
                .find(|entry| entry.source.id == *source)
                .ok_or(SnapshotError::InvalidInput)?;
            require(
                entry.source.consent == LogConsent::Granted
                    && openusage_locallogs::tools::tool(&entry.source.tool).is_some(),
            )?;
            reserve(remaining, 1)?;
            reserve(remaining, entry.days.len())?;
            Ok(legacy_usage(*id, entry))
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(
        json!({ "fromDate": read.from_date, "toDate": read.to_date, "grouped": grouped, "legacy": legacy }),
    )
}

fn grouped_usage(group: &GroupedUsageRead) -> Value {
    let scope = &group.scope;
    json!({
        "tool": scope.tool, "timeZone": scope.time_zone,
        "observedAtUtc": scope.latest_scan.observed_at_utc,
        "sourceVersion": version(&scope.latest_scan.scanner_version),
        "window": group.window.as_ref().map(|w| json!({ "startUtc": w.start_utc, "endUtc": w.end_utc })),
        "dated": group.dated.iter().map(local_period).collect::<Vec<_>>(),
        "unplaced": group.unplaced.as_ref().map(local_period),
        "datedTotal": group.dated_total.as_ref().map(period_total),
        "unplacedTotal": group.unplaced_total.as_ref().map(period_total),
    })
}

fn local_period(saved: &SavedLocalPeriod) -> Value {
    let period = &saved.period;
    let date = match &period.period {
        UsagePeriod::Day(day) => Some(day.as_str()),
        UsagePeriod::Unplaced => None,
    };
    json!({
        "date": date, "observedAtUtc": saved.scan.observed_at_utc, "sourceVersion": version(&saved.scan.scanner_version),
        "retained": saved.retained, "totalTokens": period.total_tokens.to_string(),
        "estimatedValueMicros": exact(period.estimated_value_micros), "details": details(&period.details),
        "models": period.models.iter().map(|model| json!({
            "model": label(&model.model), "totalTokens": exact(model.total_tokens),
            "estimatedValueMicros": exact(model.estimated_value_micros), "details": details(&model.details),
        })).collect::<Vec<_>>(),
    })
}

fn period_total(total: &LocalPeriodTotal) -> Value {
    json!({
        "totalTokens": total.total_tokens.to_string(),
        "estimatedValueMicros": exact(total.estimated_value_micros),
        "modelTotalsComplete": total.model_totals_complete,
        "details": {
            "inputTokens": exact(total.details.input_tokens), "outputTokens": exact(total.details.output_tokens),
            "cacheWriteTokens": exact(total.details.cache_write_tokens), "cacheReadTokens": exact(total.details.cache_read_tokens),
            "reasoningTokens": exact(total.details.reasoning_tokens),
        },
    })
}

fn details(details: &TokenDetails) -> Value {
    json!({ "inputTokens": exact(details.input_tokens), "outputTokens": exact(details.output_tokens),
        "cacheWriteTokens": exact(details.cache_write_tokens), "cacheReadTokens": exact(details.cache_read_tokens),
        "reasoningTokens": exact(details.reasoning_tokens) })
}

fn legacy_usage(id: Uuid, entry: &LegacyUsageRead) -> Value {
    let days = entry.days.iter().map(|entry| {
        let day = &entry.counts;
        json!({
            "date": day.local_date, "model": label(&day.model), "sourceVersion": version(&entry.scanner_version),
            "coverage": match entry.coverage { LocalUsageCoverage::Complete => "complete", LocalUsageCoverage::LogsGone => "logs_gone" },
            "totalTokens": day.total_tokens.to_string(), "inputTokens": day.input_tokens.to_string(),
            "outputTokens": day.output_tokens.to_string(), "cacheWriteTokens": day.cache_write_tokens.to_string(),
            "cacheReadTokens": day.cache_read_tokens.to_string(), "estimatedValueMicros": exact(day.estimated_value_usd_micros),
        })
    }).collect::<Vec<_>>();
    json!({ "sourceId": id.to_string(), "tool": entry.source.tool, "timeZone": entry.source.time_zone,
        "observedAtUtc": entry.source.last_scan_at_utc, "days": days })
}

fn exact(value: Option<impl ToString>) -> Option<String> {
    value.map(|value| value.to_string())
}

fn label(value: &str) -> Option<&str> {
    ((1..=128).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:+".contains(&b)))
    .then_some(value)
}

fn version(value: &str) -> Option<&str> {
    value
        .as_bytes()
        .first()
        .filter(|byte| byte.is_ascii_digit())?;
    label(value)
}

fn require(condition: bool) -> Result<(), SnapshotError> {
    condition.then_some(()).ok_or(SnapshotError::InvalidInput)
}

fn reserve(remaining: &mut usize, count: usize) -> Result<(), SnapshotError> {
    *remaining = remaining
        .checked_sub(count)
        .ok_or(SnapshotError::TooLarge)?;
    Ok(())
}
