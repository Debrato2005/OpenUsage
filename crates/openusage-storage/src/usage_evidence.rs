//! Production cache normalization, weighted input cache hit rate, and separated
//! billing-channel cost calculation (OU-CACHE-001, OU-CACHE-002, OU-COST-001, SC-050).
//!
//! All arithmetic uses exact `u128` integers. Missing components, unknown overlaps,
//! incompatible scopes, and excess reads remain unavailable with an explicit reason
//! while retaining the reported source total.

use crate::{BackupValidationError, Storage, StorageError, activity};
use rusqlite::{Connection, Row, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) const TABLES: &[(&str, &str)] = &[
    (
        "usage_observations",
        "id,source_kind,tool,model,local_date,channel,scope,read_scope,input_raw,reads_raw,writes_raw,output_raw,reasoning_raw,total_tokens,input_includes_reads,input_includes_writes,output_includes_reasoning,scanner_estimate_currency,scanner_estimate_micros,anomaly,recorded_at_utc",
    ),
    (
        "usage_prices",
        "model,effective_date,component,currency,micros_per_million",
    ),
    ("usage_account_amounts", "kind,currency,micros"),
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoneyAmount {
    pub currency: String,
    pub micros: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RawUsageObservation {
    pub tool: String,
    pub model: String,
    pub local_date: String,
    pub channel: Option<String>,
    pub scope: String,
    pub read_scope: Option<String>,
    pub input: Option<u128>,
    pub reads: Option<u128>,
    pub writes: Option<u128>,
    pub output: Option<u128>,
    pub reasoning: Option<u128>,
    pub total_tokens: u128,
    pub input_includes_reads: Option<bool>,
    pub input_includes_writes: Option<bool>,
    pub output_includes_reasoning: Option<bool>,
    pub scanner_estimate: Option<MoneyAmount>,
    pub anomaly: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UsagePriceEntry {
    pub model: String,
    pub date: String,
    pub component: String,
    pub currency: String,
    pub micros_per_million: u128,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UsageEvidenceBatch {
    pub observations: Vec<RawUsageObservation>,
    pub prices: Vec<UsagePriceEntry>,
    pub subscription_price: Option<MoneyAmount>,
    pub reported_balance: Option<MoneyAmount>,
    pub metered_usage: Option<MoneyAmount>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum CacheHitReason {
    IncompatibleScope,
    UnknownOverlap,
    ExcessReads,
    MissingInput,
    MissingReads,
    MissingWrites,
    ZeroInput,
}

impl CacheHitReason {
    pub fn message(self) -> &'static str {
        match self {
            Self::IncompatibleScope => "Incompatible scope",
            Self::UnknownOverlap => "Overlap unknown",
            Self::ExcessReads => "Cache reads exceed input",
            Self::MissingInput => "Input tokens missing",
            Self::MissingReads => "Cache reads missing",
            Self::MissingWrites => "Cache writes missing",
            Self::ZeroInput => "No input tokens",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NormalizedObservation {
    pub uncached_input: Option<u128>,
    pub cache_reads: Option<u128>,
    pub cache_writes: Option<u128>,
    pub output_total: Option<u128>,
    pub output_non_reasoning: Option<u128>,
    pub reasoning: Option<u128>,
    pub total_tokens: u128,
    pub reason: Option<CacheHitReason>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UsageModelSummary {
    pub total_tokens: u128,
    pub estimated_value_usd_micros: Option<u128>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UsageToolSummary {
    pub models: BTreeMap<String, UsageModelSummary>,
    pub estimated_value_usd_micros: Option<u128>,
    pub estimate_complete: bool,
    pub tool: String,
    pub input_tokens: Option<u128>,
    pub cache_read_tokens: Option<u128>,
    pub cache_write_tokens: Option<u128>,
    pub output_tokens: Option<u128>,
    pub reasoning_tokens: Option<u128>,
    pub total_tokens: u128,
    pub input_cache_hit_percent: Option<String>,
    pub cache_hit_reason: Option<String>,
    pub day_totals: BTreeMap<String, u128>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelCostSummary {
    pub channel: Option<String>,
    pub equivalent_api: Vec<MoneyAmount>,
    pub estimated_cache_savings: Option<MoneyAmount>,
    pub priced_tokens: String,
    pub unpriced_tokens: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageCostSummary {
    pub subscription_price: Option<MoneyAmount>,
    pub reported_balance: Option<MoneyAmount>,
    pub metered_usage: Option<MoneyAmount>,
    pub combined_micros: Option<String>,
    pub scanner_estimates: Vec<MoneyAmount>,
    pub price_table_date: Option<String>,
    pub channels: Vec<ChannelCostSummary>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UsageEvidenceSummary {
    pub tools: Vec<UsageToolSummary>,
    pub cost: Option<UsageCostSummary>,
}

impl UsageEvidenceSummary {
    /// Grouped periods have scanner values but no billing channel or verified price coverage.
    pub fn include_grouped_cost<'a>(
        &mut self,
        periods: impl IntoIterator<Item = &'a crate::SavedLocalPeriod>,
    ) -> Result<(), StorageError> {
        let mut unpriced = 0u128;
        for saved in periods {
            let period = &saved.period;
            unpriced = unpriced
                .checked_add(u128::from(period.total_tokens))
                .ok_or(StorageError::ReadFailed)?;
            if let Some(micros) = period.estimated_value_micros {
                let estimates = &mut self.cost.get_or_insert_default().scanner_estimates;
                add_estimate(estimates, "USD", micros.into())?;
            }
        }
        if unpriced == 0 {
            return Ok(());
        }
        let channels = &mut self.cost.get_or_insert_default().channels;
        if let Some(unknown) = channels.iter_mut().find(|c| c.channel.is_none()) {
            unknown.unpriced_tokens = unknown
                .unpriced_tokens
                .parse::<u128>()
                .ok()
                .and_then(|n| n.checked_add(unpriced))
                .ok_or(StorageError::ReadFailed)?
                .to_string();
            unknown.estimated_cache_savings = None;
        } else {
            channels.push(ChannelCostSummary {
                channel: None,
                equivalent_api: Vec::new(),
                estimated_cache_savings: None,
                priced_tokens: "0".into(),
                unpriced_tokens: unpriced.to_string(),
            });
        }
        Ok(())
    }
}

fn add_estimate(
    totals: &mut Vec<MoneyAmount>,
    currency: &str,
    micros: u128,
) -> Result<(), StorageError> {
    if let Some(total) = totals.iter_mut().find(|t| t.currency == currency) {
        total.micros = total
            .micros
            .parse::<u128>()
            .ok()
            .and_then(|sum| sum.checked_add(micros))
            .ok_or(StorageError::ReadFailed)?
            .to_string();
    } else {
        totals.push(MoneyAmount {
            currency: currency.into(),
            micros: micros.to_string(),
        });
    }
    Ok(())
}

fn valid_text(value: &str, max_bytes: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max_bytes && !value.chars().any(char::is_control)
}

fn valid_decimal(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 39
        && (value == "0" || (!value.starts_with('0') && value.bytes().all(|b| b.is_ascii_digit())))
}

fn valid_currency(value: &str) -> bool {
    value.len() == 3 && value.bytes().all(|b| b.is_ascii_uppercase())
}

fn valid_channel(value: &str) -> bool {
    matches!(value, "direct" | "subscription" | "bedrock" | "vertex")
}

fn valid_component(value: &str) -> bool {
    matches!(value, "input" | "read" | "write" | "output" | "reasoning")
}

fn valid_anomaly(value: &str) -> bool {
    matches!(value, "missing_input" | "missing_reads" | "excess_reads")
}

fn valid_money(amount: &MoneyAmount) -> bool {
    valid_currency(&amount.currency)
        && valid_decimal(&amount.micros)
        && amount.micros.parse::<u128>().is_ok()
}

fn valid_observation(obs: &RawUsageObservation) -> bool {
    valid_text(&obs.tool, 64)
        && valid_text(&obs.model, 128)
        && activity::activity_date(&obs.local_date)
        && obs.channel.as_deref().is_none_or(valid_channel)
        && valid_text(&obs.scope, 64)
        && obs.read_scope.as_deref().is_none_or(|s| valid_text(s, 64))
        && obs.scanner_estimate.as_ref().is_none_or(valid_money)
        && obs.anomaly.as_deref().is_none_or(valid_anomaly)
}

fn valid_price(entry: &UsagePriceEntry) -> bool {
    valid_text(&entry.model, 128)
        && activity::activity_date(&entry.date)
        && valid_component(&entry.component)
        && valid_currency(&entry.currency)
}

fn normalize_output(obs: &RawUsageObservation) -> (Option<u128>, Option<u128>, Option<u128>, bool) {
    match (obs.output, obs.reasoning, obs.output_includes_reasoning) {
        (Some(out), Some(reas), Some(true)) => {
            if reas > out {
                (None, None, None, true)
            } else {
                (Some(out), Some(out - reas), Some(reas), false)
            }
        }
        (Some(out), Some(reas), Some(false)) => match out.checked_add(reas) {
            Some(total_out) if total_out <= obs.total_tokens => {
                (Some(total_out), Some(out), Some(reas), false)
            }
            _ => (None, None, None, true),
        },
        (Some(out), Some(0), None) => (Some(out), Some(out), Some(0), false),
        (Some(_), Some(_), None) => (None, None, None, true),
        (Some(out), None, _) => (Some(out), Some(out), None, false),
        (None, Some(reas), _) => (None, None, Some(reas), false),
        (None, None, _) => (None, None, None, false),
    }
}

/// Normalizes a single raw observation into disjoint token buckets without inflating totals.
pub fn normalize_observation(obs: &RawUsageObservation) -> NormalizedObservation {
    let (output_total, output_non_reasoning, reasoning, output_overlap_bad) = normalize_output(obs);
    let mut reason = if output_overlap_bad {
        Some(CacheHitReason::UnknownOverlap)
    } else {
        None
    };

    let (uncached_input, cache_reads, cache_writes) =
        if obs.read_scope.as_deref().is_some_and(|rs| rs != obs.scope) {
            reason = Some(CacheHitReason::IncompatibleScope);
            (None, None, obs.writes)
        } else if let Some(anomaly) = obs.anomaly.as_deref() {
            match anomaly {
                "missing_input" => {
                    reason = reason.or(Some(CacheHitReason::MissingInput));
                    let fits = obs.reads.and_then(|r| {
                        r.checked_add(obs.writes.unwrap_or(0))?
                            .checked_add(output_total.unwrap_or(0))
                            .map(|s| s <= obs.total_tokens)
                    });
                    let reads = if fits == Some(true) { obs.reads } else { None };
                    (None, reads, obs.writes)
                }
                "missing_reads" => {
                    reason = reason.or(Some(CacheHitReason::MissingReads));
                    (None, None, obs.writes)
                }
                "excess_reads" => {
                    reason = reason.or(Some(CacheHitReason::ExcessReads));
                    (None, None, obs.writes)
                }
                _ => {
                    reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                    (None, None, obs.writes)
                }
            }
        } else if let (Some(input), Some(reads)) = (obs.input, obs.reads) {
            match obs.input_includes_reads {
                None => {
                    reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                    (None, None, obs.writes)
                }
                Some(true) => {
                    if reads > input {
                        reason = reason.or(Some(CacheHitReason::ExcessReads));
                        (None, None, obs.writes)
                    } else {
                        match (obs.writes, obs.input_includes_writes) {
                            (None, _) => {
                                reason = reason.or(Some(CacheHitReason::MissingWrites));
                                (None, Some(reads), None)
                            }
                            (Some(w), None) if w > 0 => {
                                reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                                (None, None, Some(w))
                            }
                            (Some(w), Some(true)) => match reads.checked_add(w) {
                                Some(sub) if sub <= input => {
                                    (Some(input - sub), Some(reads), Some(w))
                                }
                                _ => {
                                    reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                                    (None, None, Some(w))
                                }
                            },
                            (Some(w), Some(false)) | (Some(w), None) => {
                                (Some(input - reads), Some(reads), Some(w))
                            }
                        }
                    }
                }
                Some(false) => match obs.writes {
                    None => {
                        reason = reason.or(Some(CacheHitReason::MissingWrites));
                        (None, Some(reads), None)
                    }
                    Some(w) => {
                        if obs.input_includes_writes == Some(true) {
                            if w > input {
                                reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                                (None, None, Some(w))
                            } else {
                                (Some(input - w), Some(reads), Some(w))
                            }
                        } else if w > 0 && obs.input_includes_writes.is_none() {
                            reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                            (None, None, Some(w))
                        } else {
                            (Some(input), Some(reads), Some(w))
                        }
                    }
                },
            }
        } else if obs.input.is_none() {
            reason = reason.or(Some(CacheHitReason::MissingInput));
            let fits = obs.reads.and_then(|r| {
                r.checked_add(obs.writes.unwrap_or(0))?
                    .checked_add(output_total.unwrap_or(0))
                    .map(|s| s <= obs.total_tokens)
            });
            let reads = if fits == Some(true) { obs.reads } else { None };
            (None, reads, obs.writes)
        } else {
            reason = reason.or(Some(CacheHitReason::MissingReads));
            (None, None, obs.writes)
        };

    // Subset rule (OU-CACHE-001): disjoint components must never exceed the source total.
    let (uncached_input, cache_reads, cache_writes) =
        if let (Some(u), Some(r), Some(w)) = (uncached_input, cache_reads, cache_writes) {
            let sum = u
                .checked_add(r)
                .and_then(|s| s.checked_add(w))
                .and_then(|s| s.checked_add(output_total.unwrap_or(0)));
            match sum {
                Some(s) if s <= obs.total_tokens => (Some(u), Some(r), Some(w)),
                _ => {
                    reason = reason.or(Some(CacheHitReason::UnknownOverlap));
                    (None, None, None)
                }
            }
        } else {
            (uncached_input, cache_reads, cache_writes)
        };

    NormalizedObservation {
        uncached_input,
        cache_reads,
        cache_writes,
        output_total,
        output_non_reasoning,
        reasoning,
        total_tokens: obs.total_tokens,
        reason,
    }
}

fn format_percent(reads: u128, denom: u128) -> Option<String> {
    // Long division keeps the remainder below the denominator even at u128::MAX.
    let mut scaled = reads / denom;
    let mut rem = reads % denom;
    for _ in 0..4 {
        let mut next = 0;
        scaled *= 10;
        for _ in 0..10 {
            if next >= denom - rem {
                next -= denom - rem;
                scaled += 1;
            } else {
                next += rem;
            }
        }
        rem = next;
    }
    scaled += u128::from(rem >= denom - rem);
    let (whole, frac) = (scaled / 100, scaled % 100);
    if frac == 0 {
        Some(whole.to_string())
    } else if frac.is_multiple_of(10) {
        Some(format!("{whole}.{}", frac / 10))
    } else {
        Some(format!("{whole}.{frac:02}"))
    }
}

/// Computes the weighted input cache hit percentage from summed disjoint input components.
pub fn compute_cache_hit_rate(
    uncached_input: Option<u128>,
    cache_reads: Option<u128>,
    cache_writes: Option<u128>,
    reason: Option<CacheHitReason>,
) -> (Option<String>, Option<CacheHitReason>) {
    if let Some(reason) = reason {
        return (None, Some(reason));
    }
    let Some(u) = uncached_input else {
        return (None, Some(CacheHitReason::MissingInput));
    };
    let Some(r) = cache_reads else {
        return (None, Some(CacheHitReason::MissingReads));
    };
    let Some(w) = cache_writes else {
        return (None, Some(CacheHitReason::MissingWrites));
    };
    let Some(denom) = u.checked_add(r).and_then(|s| s.checked_add(w)) else {
        return (None, Some(CacheHitReason::UnknownOverlap));
    };
    if denom == 0 {
        return (None, Some(CacheHitReason::ZeroInput));
    }
    if r > denom {
        return (None, Some(CacheHitReason::ExcessReads));
    }
    (format_percent(r, denom), None)
}

fn channel_order(channel: Option<&str>) -> u8 {
    match channel {
        Some("direct") => 0,
        Some("subscription") => 1,
        Some("bedrock") => 2,
        Some("vertex") => 3,
        _ => 4,
    }
}

fn effective_price<'a>(
    prices: &'a [UsagePriceEntry],
    model: &str,
    date: Option<&str>,
    component: &str,
) -> Option<&'a UsagePriceEntry> {
    prices
        .iter()
        .filter(|p| p.model == model && p.component == component)
        .filter(|p| date.is_none_or(|day| p.date.as_str() <= day))
        .max_by(|a, b| a.date.cmp(&b.date))
}

fn round_micros(numerator: u128) -> Option<u128> {
    Some(numerator / 1_000_000 + u128::from(numerator % 1_000_000 >= 500_000))
}

fn add_opt(a: Option<u128>, b: Option<u128>) -> Result<Option<u128>, StorageError> {
    a.zip(b)
        .map(|(x, y)| x.checked_add(y).ok_or(StorageError::ReadFailed))
        .transpose()
}

fn write_err(_: rusqlite::Error) -> StorageError {
    StorageError::WriteFailed
}

fn read_err(_: rusqlite::Error) -> StorageError {
    StorageError::ReadFailed
}

fn decimal(text: String) -> rusqlite::Result<u128> {
    if !valid_decimal(&text) {
        return Err(rusqlite::Error::InvalidQuery);
    }
    text.parse().map_err(|_| rusqlite::Error::InvalidQuery)
}

fn read_observation(row: &Row<'_>) -> rusqlite::Result<RawUsageObservation> {
    let input_raw: Option<String> = row.get(8)?;
    let reads_raw: Option<String> = row.get(9)?;
    let writes_raw: Option<String> = row.get(10)?;
    let output_raw: Option<String> = row.get(11)?;
    let reasoning_raw: Option<String> = row.get(12)?;
    let total_raw: String = row.get(13)?;
    let iir: Option<i64> = row.get(14)?;
    let iiw: Option<i64> = row.get(15)?;
    let oir: Option<i64> = row.get(16)?;
    let est_cur: Option<String> = row.get(17)?;
    let est_mic: Option<String> = row.get(18)?;
    let scanner_estimate = est_cur
        .zip(est_mic)
        .map(|(currency, micros)| MoneyAmount { currency, micros });
    if scanner_estimate.as_ref().is_some_and(|m| !valid_money(m)) {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(RawUsageObservation {
        tool: row.get(2)?,
        model: row.get(3)?,
        local_date: row.get(4)?,
        channel: row.get(5)?,
        scope: row.get(6)?,
        read_scope: row.get(7)?,
        input: input_raw.map(decimal).transpose()?,
        reads: reads_raw.map(decimal).transpose()?,
        writes: writes_raw.map(decimal).transpose()?,
        output: output_raw.map(decimal).transpose()?,
        reasoning: reasoning_raw.map(decimal).transpose()?,
        total_tokens: decimal(total_raw)?,
        input_includes_reads: iir.map(|v| v != 0),
        input_includes_writes: iiw.map(|v| v != 0),
        output_includes_reasoning: oir.map(|v| v != 0),
        scanner_estimate,
        anomaly: row.get(19)?,
    })
}

fn insert_observation(
    conn: &Connection,
    id: &str,
    source_kind: &str,
    obs: &RawUsageObservation,
    recorded_at_utc: &str,
) -> Result<(), StorageError> {
    if !valid_observation(obs) {
        return Err(StorageError::WriteFailed);
    }
    let to_text = |v: Option<u128>| v.map(|n| n.to_string());
    let to_flag = |v: Option<bool>| v.map(i64::from);
    conn.execute(
        "INSERT INTO usage_observations(\
         id,source_kind,tool,model,local_date,channel,scope,read_scope,\
         input_raw,reads_raw,writes_raw,output_raw,reasoning_raw,total_tokens,\
         input_includes_reads,input_includes_writes,output_includes_reasoning,\
         scanner_estimate_currency,scanner_estimate_micros,anomaly,recorded_at_utc\
         ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
        params![
            id,
            source_kind,
            obs.tool,
            obs.model,
            obs.local_date,
            obs.channel,
            obs.scope,
            obs.read_scope,
            to_text(obs.input),
            to_text(obs.reads),
            to_text(obs.writes),
            to_text(obs.output),
            to_text(obs.reasoning),
            obs.total_tokens.to_string(),
            to_flag(obs.input_includes_reads),
            to_flag(obs.input_includes_writes),
            to_flag(obs.output_includes_reasoning),
            obs.scanner_estimate.as_ref().map(|m| m.currency.as_str()),
            obs.scanner_estimate.as_ref().map(|m| m.micros.as_str()),
            obs.anomaly,
            recorded_at_utc,
        ],
    )
    .map_err(write_err)?;
    Ok(())
}

pub(crate) fn validate(connection: &Connection, schema: &str) -> Result<(), BackupValidationError> {
    let mut stmt = connection
        .prepare(&format!(
            "SELECT {} FROM {schema}.usage_observations",
            TABLES[0].1
        ))
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    let rows = stmt
        .query_map([], read_observation)
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    for row in rows {
        let obs = row.map_err(|_| BackupValidationError::InvalidDatabase)?;
        if !valid_observation(&obs) {
            return Err(BackupValidationError::InvalidDatabase);
        }
    }
    let mut stmt = connection
        .prepare(&format!(
            "SELECT {} FROM {schema}.usage_prices",
            TABLES[1].1
        ))
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    for row in rows {
        let (model, date, component, currency, micros) =
            row.map_err(|_| BackupValidationError::InvalidDatabase)?;
        if !valid_text(&model, 128)
            || !activity::activity_date(&date)
            || !valid_component(&component)
            || !valid_currency(&currency)
            || !valid_decimal(&micros)
            || micros.parse::<u128>().is_err()
        {
            return Err(BackupValidationError::InvalidDatabase);
        }
    }
    let mut stmt = connection
        .prepare(&format!(
            "SELECT {} FROM {schema}.usage_account_amounts",
            TABLES[2].1
        ))
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|_| BackupValidationError::InvalidDatabase)?;
    for row in rows {
        let (kind, currency, micros) = row.map_err(|_| BackupValidationError::InvalidDatabase)?;
        if !matches!(
            kind.as_str(),
            "subscription_price" | "reported_balance" | "metered_usage"
        ) || !valid_currency(&currency)
            || !valid_decimal(&micros)
            || micros.parse::<u128>().is_err()
        {
            return Err(BackupValidationError::InvalidDatabase);
        }
    }
    Ok(())
}

pub(crate) fn save_scan_evidence(
    tx: &Connection,
    source: &str,
    tool: &str,
    observations: &[RawUsageObservation],
    at: &str,
) -> Result<(), StorageError> {
    let mut groups = BTreeMap::<_, Vec<_>>::new();
    for obs in observations {
        if obs.tool != tool || !valid_observation(obs) {
            return Err(StorageError::WriteFailed);
        }
        groups
            .entry((&obs.local_date, &obs.model))
            .or_default()
            .push(obs);
    }
    for ((date, model), rows) in groups {
        let total = rows
            .iter()
            .try_fold(0u128, |n, o| n.checked_add(o.total_tokens))
            .ok_or(StorageError::WriteFailed)?;
        let prefix = format!("scan:{source}:");
        let mut stmt = tx.prepare("SELECT total_tokens FROM usage_observations WHERE source_kind='scan' AND instr(id,?1)=1 AND tool=?2 AND local_date=?3 AND model=?4").map_err(read_err)?;
        let mut saved = 0u128;
        for n in stmt
            .query_map(params![prefix, tool, date, model], |r| decimal(r.get(0)?))
            .map_err(read_err)?
        {
            saved = saved
                .checked_add(n.map_err(read_err)?)
                .ok_or(StorageError::ReadFailed)?;
        }
        let legacy = tx.query_row("SELECT max(total_tokens) FROM local_usage_days WHERE log_source_id=?1 AND local_date=?2 AND model=?3", params![source,date,model], |r| r.get::<_,Option<String>>(0)?.map(decimal).transpose()).map_err(read_err)?;
        if total < saved || legacy.is_some_and(|n| n > total) {
            continue;
        }
        tx.execute("DELETE FROM usage_observations WHERE source_kind='scan' AND instr(id,?1)=1 AND tool=?2 AND local_date=?3 AND model=?4",params![prefix,tool,date,model]).map_err(write_err)?;
        for obs in rows {
            let id = format!(
                "{prefix}{}",
                activity::new_uuid().map_err(|_| StorageError::WriteFailed)?
            );
            insert_observation(tx, &id, "scan", obs, at)?;
        }
    }
    Ok(())
}

// USD micros per million from the pinned LiteLLM snapshot in packaging/ccusage-build.json.
// Only exact model names with known component rates are eligible. Write duration is unknown.
// The pinned commit 1046716b was recorded at 2026-11-02T13:57:51Z.
// It prices every saved day, and the page shows its date (SC-053).
const SNAPSHOT_DATE: &str = "2026-11-02";

fn bundled_prices() -> Vec<UsagePriceEntry> {
    let mut prices = Vec::new();
    for (model, input, read, output) in [
        ("gpt-5-codex", 1_250_000, 125_000, 10_000_000),
        ("gpt-5.1-codex", 1_250_000, 125_000, 10_000_000),
        ("gpt-5.2-codex", 1_750_000, 175_000, 14_000_000),
        ("gpt-5.3-codex", 1_750_000, 175_000, 14_000_000),
        ("claude-sonnet-4-5-20250929", 3_000_000, 300_000, 15_000_000),
    ] {
        for (component, rate) in [
            ("input", input),
            ("read", read),
            ("output", output),
            ("reasoning", output),
        ] {
            prices.push(UsagePriceEntry {
                model: model.into(),
                date: SNAPSHOT_DATE.into(),
                component: component.into(),
                currency: "USD".into(),
                micros_per_million: rate,
            });
        }
    }
    prices
}

impl Storage {
    /// Replaces synthetic/bundled usage evidence observations, unit prices, and account amounts.
    pub fn replace_usage_evidence(
        &mut self,
        batch: &UsageEvidenceBatch,
        recorded_at_utc: &str,
    ) -> Result<(), StorageError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_err)?;
        tx.execute(
            "DELETE FROM usage_observations WHERE source_kind='evidence'",
            [],
        )
        .map_err(write_err)?;
        tx.execute("DELETE FROM usage_prices", [])
            .map_err(write_err)?;
        tx.execute("DELETE FROM usage_account_amounts", [])
            .map_err(write_err)?;
        for (idx, obs) in batch.observations.iter().enumerate() {
            let id = format!("ev-{idx}");
            insert_observation(&tx, &id, "evidence", obs, recorded_at_utc)?;
        }
        for price in &batch.prices {
            if !valid_price(price) {
                return Err(StorageError::WriteFailed);
            }
            tx.execute(
                "INSERT INTO usage_prices(model,effective_date,component,currency,micros_per_million) VALUES (?1,?2,?3,?4,?5)",
                params![
                    price.model,
                    price.date,
                    price.component,
                    price.currency,
                    price.micros_per_million.to_string(),
                ],
            )
            .map_err(write_err)?;
        }
        for (kind, amount) in [
            ("subscription_price", &batch.subscription_price),
            ("reported_balance", &batch.reported_balance),
            ("metered_usage", &batch.metered_usage),
        ] {
            if let Some(amount) = amount {
                if !valid_money(amount) {
                    return Err(StorageError::WriteFailed);
                }
                tx.execute(
                    "INSERT INTO usage_account_amounts(kind,currency,micros) VALUES (?1,?2,?3)",
                    params![kind, amount.currency, amount.micros],
                )
                .map_err(write_err)?;
            }
        }
        tx.commit().map_err(write_err)
    }

    /// Replaces scan-derived observations for the given `(tool, local_date)` pairs.
    pub fn replace_scan_usage_observations(
        &mut self,
        tool: &str,
        observations: &[RawUsageObservation],
        recorded_at_utc: &str,
    ) -> Result<(), StorageError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_err)?;
        save_scan_evidence(&tx, "", tool, observations, recorded_at_utc)?;
        tx.commit().map_err(write_err)
    }

    /// Marks a consented source scanned and persists raw observations when `ccusage` could not
    /// emit reconciled rows (for example, missing `input_tokens`).
    pub fn mark_log_source_scanned_with_observations(
        &mut self,
        source_id: &str,
        tool: &str,
        zone: &str,
        scanned_at_utc: &str,
        observations: &[RawUsageObservation],
    ) -> Result<(), StorageError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(write_err)?;
        let consent: Option<String> = tx
            .query_row(
                "SELECT consent FROM log_sources WHERE id=?1 AND tool=?2",
                params![source_id, tool],
                |row| row.get(0),
            )
            .ok();
        if consent.as_deref() != Some("granted") {
            return Err(StorageError::WriteFailed);
        }
        let mut complete = Vec::new();
        let mut partial = Vec::new();
        for obs in observations {
            if let (Some(input), Some(reads), Some(writes), Some(output)) =
                (obs.input, obs.reads, obs.writes, obs.output)
            {
                let count = |n| u64::try_from(n).map_err(|_| StorageError::WriteFailed);
                complete.push(crate::LocalUsageRow {
                    tool: obs.tool.clone(),
                    local_date: obs.local_date.clone(),
                    model: obs.model.clone(),
                    input_tokens: count(input)?,
                    cache_read_tokens: count(reads)?,
                    cache_write_tokens: count(writes)?,
                    output_tokens: count(output)?,
                    total_tokens: count(obs.total_tokens)?,
                    estimated_value_usd_micros: obs
                        .scanner_estimate
                        .as_ref()
                        .map(|m| m.micros.parse().map_err(|_| StorageError::WriteFailed))
                        .transpose()?,
                });
            } else {
                partial.push(obs.clone());
            }
        }
        crate::local_logs::save_days(
            &tx,
            &crate::LocalUsageScan {
                log_source_ids: &[source_id.to_owned()],
                scanner_version: openusage_locallogs::CCUSAGE_VERSION,
                time_zone: zone,
                scanned_at_utc,
                since: None,
                rows: &complete,
            },
            &partial,
        )
        .map_err(|_| StorageError::WriteFailed)?;
        save_scan_evidence(&tx, source_id, tool, observations, scanned_at_utc)?;
        tx.commit().map_err(write_err)
    }

    /// Summarizes normalized cache/token counts and separated billing-channel costs for `from..=to`.
    pub fn usage_evidence_summary(
        &self,
        from: &str,
        to: &str,
    ) -> Result<UsageEvidenceSummary, StorageError> {
        self.scoped_usage_evidence(from, to, None, true)
    }

    pub fn scoped_usage_evidence(
        &self,
        from: &str,
        to: &str,
        sources: Option<&BTreeSet<&str>>,
        combined: bool,
    ) -> Result<UsageEvidenceSummary, StorageError> {
        let mut summary = self.observation_evidence(from, to, sources, combined)?;
        if combined {
            for tool in openusage_locallogs::tools() {
                let scope = self
                    .local_tool_scope(&tool.id)
                    .map_err(|_| StorageError::ReadFailed)?;
                if scope.is_some_and(|s| s.time_zone.is_some()) {
                    let periods = self
                        .local_periods(&tool.id)
                        .map_err(|_| StorageError::ReadFailed)?;
                    summary.include_grouped_cost(periods.iter().filter(|saved| {
                        matches!(&saved.period.period, openusage_locallogs::UsagePeriod::Day(day)
                            if day.as_str() >= from && day.as_str() <= to)
                    }))?;
                }
            }
        }
        Ok(summary)
    }

    /// The desktop already has the selected grouped periods from its usage projection.
    pub fn observation_evidence(
        &self,
        from: &str,
        to: &str,
        sources: Option<&BTreeSet<&str>>,
        combined: bool,
    ) -> Result<UsageEvidenceSummary, StorageError> {
        self.observation_evidence_inner(from, to, sources, combined, None)
    }

    /// Reuses legacy day rows already loaded by `local_usage_snapshot` to avoid re-reading
    /// `local_usage_days`.
    pub fn observation_evidence_with_days(
        &self,
        from: &str,
        to: &str,
        sources: Option<&BTreeSet<&str>>,
        combined: bool,
        days: &[crate::LocalUsageDay],
    ) -> Result<UsageEvidenceSummary, StorageError> {
        self.observation_evidence_inner(from, to, sources, combined, Some(days))
    }

    fn observation_evidence_inner(
        &self,
        from: &str,
        to: &str,
        sources: Option<&BTreeSet<&str>>,
        combined: bool,
        preloaded_days: Option<&[crate::LocalUsageDay]>,
    ) -> Result<UsageEvidenceSummary, StorageError> {
        let mut stmt = self
            .connection
            .prepare(&format!(
                "SELECT {} FROM usage_observations WHERE local_date >= ?1 AND local_date <= ?2 ORDER BY local_date, id",
                TABLES[0].1
            ))
            .map_err(read_err)?;
        let mut obs_rows = Vec::new();
        let mut covered = BTreeSet::new();
        let mut scanned = false;
        let mut rows = stmt.query(params![from, to]).map_err(read_err)?;
        while let Some(row) = rows.next().map_err(read_err)? {
            let id: String = row.get(0).map_err(read_err)?;
            let obs = read_observation(row).map_err(read_err)?;
            if row.get::<_, String>(1).map_err(read_err)? == "scan" {
                let source = id
                    .strip_prefix("scan:")
                    .and_then(|s| s.split_once(':'))
                    .map(|v| v.0);
                if sources.is_some_and(|ids| !source.is_some_and(|id| ids.contains(id))) {
                    continue;
                }
                if let Some(source) = source {
                    covered.insert((source.to_owned(), obs.local_date.clone(), obs.model.clone()));
                }
                scanned = true;
            } else if !combined {
                continue;
            }
            obs_rows.push(obs);
        }
        // Older days have no evidence row. Include their saved disjoint components once.
        if let Some(ids) = sources {
            let owned_days;
            let days = match preloaded_days {
                Some(days) => days,
                None => {
                    owned_days = self
                        .local_usage_days(from, to)
                        .map_err(|_| StorageError::ReadFailed)?;
                    &owned_days
                }
            };
            for day in days {
                let r = &day.counts;
                if !ids.contains(day.log_source_id.as_str())
                    || covered.contains(&(
                        day.log_source_id.clone(),
                        r.local_date.clone(),
                        r.model.clone(),
                    ))
                {
                    continue;
                }
                scanned = true;
                obs_rows.push(RawUsageObservation {
                    tool: r.tool.clone(),
                    model: r.model.clone(),
                    local_date: r.local_date.clone(),
                    channel: None,
                    scope: "session".into(),
                    read_scope: None,
                    input: Some(r.input_tokens.into()),
                    reads: Some(r.cache_read_tokens.into()),
                    writes: Some(r.cache_write_tokens.into()),
                    output: Some(r.output_tokens.into()),
                    reasoning: None,
                    total_tokens: r.total_tokens.into(),
                    input_includes_reads: Some(false),
                    input_includes_writes: Some(false),
                    output_includes_reasoning: Some(true),
                    scanner_estimate: r.estimated_value_usd_micros.map(|n| MoneyAmount {
                        currency: "USD".into(),
                        micros: n.to_string(),
                    }),
                    anomaly: None,
                });
            }
        }

        let mut stmt = self
            .connection
            .prepare(&format!(
                "SELECT {} FROM usage_prices ORDER BY model, component, effective_date",
                TABLES[1].1
            ))
            .map_err(read_err)?;
        let mut prices = stmt
            .query_map([], |row| {
                Ok(UsagePriceEntry {
                    model: row.get(0)?,
                    date: row.get(1)?,
                    component: row.get(2)?,
                    currency: row.get(3)?,
                    micros_per_million: decimal(row.get(4)?)?,
                })
            })
            .map_err(read_err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(read_err)?;

        let mut stmt = self
            .connection
            .prepare(&format!(
                "SELECT {} FROM usage_account_amounts",
                TABLES[2].1
            ))
            .map_err(read_err)?;
        let snapshot_only = scanned && prices.is_empty();
        if snapshot_only {
            prices = bundled_prices();
        }
        let mut subscription_price = None;
        let mut reported_balance = None;
        let mut metered_usage = None;
        let account_rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(read_err)?;
        for row in account_rows {
            let (kind, currency, micros) = row.map_err(read_err)?;
            if !combined {
                continue;
            }
            let amount = MoneyAmount { currency, micros };
            if !valid_money(&amount) {
                return Err(StorageError::ReadFailed);
            }
            match kind.as_str() {
                "subscription_price" => subscription_price = Some(amount),
                "reported_balance" => reported_balance = Some(amount),
                "metered_usage" => metered_usage = Some(amount),
                _ => {}
            }
        }

        if obs_rows.is_empty()
            && subscription_price.is_none()
            && reported_balance.is_none()
            && metered_usage.is_none()
        {
            return Ok(UsageEvidenceSummary::default());
        }

        let mut by_tool: BTreeMap<&str, (UsageToolSummary, Option<CacheHitReason>)> =
            BTreeMap::new();
        let mut scanner_estimates: Vec<MoneyAmount> = Vec::new();
        let mut has_cost_data = subscription_price.is_some()
            || reported_balance.is_some()
            || metered_usage.is_some()
            || !prices.is_empty();

        struct ChannelAcc {
            currency_nums: BTreeMap<String, u128>,
            priced_tokens: u128,
            unpriced_tokens: u128,
            savings_currency: Option<String>,
            savings_num: u128,
            savings_has_reads: bool,
            savings_invalid: bool,
        }
        let mut by_channel: BTreeMap<Option<String>, ChannelAcc> = BTreeMap::new();

        for obs in &obs_rows {
            let norm = normalize_observation(obs);
            let (acc, reason) = by_tool.entry(&obs.tool).or_insert_with(|| {
                (
                    UsageToolSummary {
                        tool: obs.tool.clone(),
                        models: BTreeMap::new(),
                        estimated_value_usd_micros: None,
                        estimate_complete: true,
                        input_tokens: Some(0),
                        cache_read_tokens: Some(0),
                        cache_write_tokens: Some(0),
                        output_tokens: Some(0),
                        reasoning_tokens: Some(0),
                        total_tokens: 0,
                        input_cache_hit_percent: None,
                        cache_hit_reason: None,
                        day_totals: BTreeMap::new(),
                    },
                    None,
                )
            });
            acc.input_tokens = add_opt(acc.input_tokens, norm.uncached_input)?;
            acc.cache_read_tokens = add_opt(acc.cache_read_tokens, norm.cache_reads)?;
            acc.cache_write_tokens = add_opt(acc.cache_write_tokens, norm.cache_writes)?;
            acc.output_tokens = add_opt(acc.output_tokens, norm.output_total)?;
            acc.reasoning_tokens = add_opt(acc.reasoning_tokens, norm.reasoning)?;
            if let Some(next) = norm.reason {
                *reason = Some(reason.map_or(next, |prior| prior.min(next)));
            }
            let day = acc.day_totals.entry(obs.local_date.clone()).or_default();
            let model = acc
                .models
                .entry(obs.model.clone())
                .or_insert(UsageModelSummary {
                    total_tokens: 0,
                    estimated_value_usd_micros: Some(0),
                });
            for total in [&mut acc.total_tokens, day, &mut model.total_tokens] {
                *total = total
                    .checked_add(norm.total_tokens)
                    .ok_or(StorageError::ReadFailed)?;
            }
            // A tool can show a partial estimate. A model needs a price for every row.
            let usd = obs
                .scanner_estimate
                .as_ref()
                .filter(|m| m.currency == "USD")
                .map(|m| {
                    m.micros
                        .parse::<u128>()
                        .map_err(|_| StorageError::ReadFailed)
                })
                .transpose()?;
            model.estimated_value_usd_micros = add_opt(model.estimated_value_usd_micros, usd)?;
            if let Some(value) = usd {
                let sum = acc.estimated_value_usd_micros.get_or_insert(0);
                *sum = sum.checked_add(value).ok_or(StorageError::ReadFailed)?;
            } else {
                acc.estimate_complete = false;
            }

            if let Some(ref est) = obs.scanner_estimate {
                has_cost_data = true;
                let micros = est.micros.parse().map_err(|_| StorageError::ReadFailed)?;
                add_estimate(&mut scanner_estimates, &est.currency, micros)?;
            }

            if !prices.is_empty() {
                let day = (!snapshot_only).then_some(obs.local_date.as_str());
                let ch = by_channel
                    .entry(obs.channel.clone())
                    .or_insert_with(|| ChannelAcc {
                        currency_nums: BTreeMap::new(),
                        priced_tokens: 0,
                        unpriced_tokens: 0,
                        savings_currency: None,
                        savings_num: 0,
                        savings_has_reads: false,
                        savings_invalid: false,
                    });
                let mut unresolved = norm.total_tokens;
                for (component, count) in [
                    ("input", norm.uncached_input),
                    ("read", norm.cache_reads),
                    ("write", norm.cache_writes),
                    ("output", norm.output_non_reasoning),
                    ("reasoning", norm.reasoning),
                ] {
                    let Some(tokens) = count.filter(|&t| t > 0) else {
                        continue;
                    };
                    unresolved = unresolved
                        .checked_sub(tokens)
                        .ok_or(StorageError::ReadFailed)?;
                    if let Some(price) = effective_price(&prices, &obs.model, day, component) {
                        let num = tokens
                            .checked_mul(price.micros_per_million)
                            .ok_or(StorageError::ReadFailed)?;
                        let entry = ch.currency_nums.entry(price.currency.clone()).or_default();
                        *entry = entry.checked_add(num).ok_or(StorageError::ReadFailed)?;
                        ch.priced_tokens = ch
                            .priced_tokens
                            .checked_add(tokens)
                            .ok_or(StorageError::ReadFailed)?;
                    } else {
                        ch.unpriced_tokens = ch
                            .unpriced_tokens
                            .checked_add(tokens)
                            .ok_or(StorageError::ReadFailed)?;
                    }
                }
                ch.unpriced_tokens = ch
                    .unpriced_tokens
                    .checked_add(unresolved)
                    .ok_or(StorageError::ReadFailed)?;
                ch.savings_invalid |= unresolved != 0 || norm.reason.is_some();
                if let Some(read_tokens) = norm.cache_reads.filter(|&t| t > 0) {
                    ch.savings_has_reads = true;
                    let input_p = effective_price(&prices, &obs.model, day, "input");
                    let read_p = effective_price(&prices, &obs.model, day, "read");
                    match (input_p, read_p) {
                        (Some(inp), Some(rd))
                            if inp.currency == rd.currency
                                && inp.micros_per_million >= rd.micros_per_million =>
                        {
                            let diff = inp.micros_per_million - rd.micros_per_million;
                            match &ch.savings_currency {
                                None => ch.savings_currency = Some(inp.currency.clone()),
                                Some(cur) if cur != &inp.currency => ch.savings_invalid = true,
                                _ => {}
                            }
                            let num = read_tokens
                                .checked_mul(diff)
                                .ok_or(StorageError::ReadFailed)?;
                            ch.savings_num = ch
                                .savings_num
                                .checked_add(num)
                                .ok_or(StorageError::ReadFailed)?;
                        }
                        _ => ch.savings_invalid = true,
                    }
                }
            }
        }

        let tools = by_tool
            .into_values()
            .map(|(mut acc, reason)| {
                let (rate, reason) = compute_cache_hit_rate(
                    acc.input_tokens,
                    acc.cache_read_tokens,
                    acc.cache_write_tokens,
                    reason,
                );
                acc.input_cache_hit_percent = rate;
                acc.cache_hit_reason = reason.map(|r| r.message().to_string());
                acc
            })
            .collect();

        let cost = if has_cost_data {
            let mut channels: Vec<(Option<String>, ChannelAcc)> = by_channel.into_iter().collect();
            channels.sort_by_key(|(ch, _)| channel_order(ch.as_deref()));
            let channel_summaries = channels
                .into_iter()
                .map(|(channel, acc)| {
                    let equivalent_api = acc
                        .currency_nums
                        .into_iter()
                        .filter_map(|(currency, num)| {
                            Some(MoneyAmount {
                                currency,
                                micros: round_micros(num)?.to_string(),
                            })
                        })
                        .collect();
                    let estimated_cache_savings = if acc.savings_has_reads && !acc.savings_invalid {
                        acc.savings_currency.and_then(|currency| {
                            Some(MoneyAmount {
                                currency,
                                micros: round_micros(acc.savings_num)?.to_string(),
                            })
                        })
                    } else {
                        None
                    };
                    ChannelCostSummary {
                        channel,
                        equivalent_api,
                        estimated_cache_savings,
                        priced_tokens: acc.priced_tokens.to_string(),
                        unpriced_tokens: acc.unpriced_tokens.to_string(),
                    }
                })
                .collect();
            Some(UsageCostSummary {
                subscription_price,
                reported_balance,
                metered_usage,
                combined_micros: None,
                scanner_estimates,
                price_table_date: snapshot_only.then(|| SNAPSHOT_DATE.into()),
                channels: channel_summaries,
            })
        } else {
            None
        };

        Ok(UsageEvidenceSummary { tools, cost })
    }
}
