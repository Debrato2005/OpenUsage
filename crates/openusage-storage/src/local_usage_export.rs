//! Read-only export projection of saved local log usage. Project names, paths, session IDs,
//! and model-level prompts are never included (OU-PROJ-003, OU-DATA-027, OU-UI-011).

use crate::{ExportError, Storage, activity};
use rusqlite::TransactionBehavior;
use std::collections::{BTreeMap, BTreeSet};
use zeroize::Zeroizing;

const MAX_ROWS: usize = 50_000;

/// Exact 14-column schema shared by CLI and desktop local-usage exports.
pub const LOCAL_USAGE_COLUMNS: [&str; 14] = [
    "tool",
    "scope_id",
    "scope_kind",
    "local_date",
    "time_zone",
    "metric",
    "value",
    "unit",
    "observed_at_utc",
    "source",
    "source_level",
    "coverage",
    "status",
    "inclusion_rule",
];

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct LocalUsageExportFilter {
    /// Empty selects all tools. Values must be canonical tool identifiers.
    pub tools: BTreeSet<String>,
    /// Inclusive lower bound (`YYYY-MM-DD`). When set, unplaced rows without a date are excluded.
    pub since: Option<String>,
    /// Inclusive upper bound (`YYYY-MM-DD`). When set, unplaced rows without a date are excluded.
    pub until: Option<String>,
}

impl LocalUsageExportFilter {
    pub fn validate(&self) -> Result<(), ExportError> {
        if let Some(since) = self.since.as_deref()
            && !activity::activity_date(since)
        {
            return Err(ExportError::InvalidSelection);
        }
        if let Some(until) = self.until.as_deref()
            && !activity::activity_date(until)
        {
            return Err(ExportError::InvalidSelection);
        }
        if let (Some(since), Some(until)) = (self.since.as_deref(), self.until.as_deref())
            && since > until
        {
            return Err(ExportError::InvalidSelection);
        }
        Ok(())
    }

    fn has_date_filter(&self) -> bool {
        self.since.is_some() || self.until.is_some()
    }

    fn matches_tool(&self, tool: &str) -> bool {
        self.tools.is_empty() || self.tools.contains(tool)
    }

    fn matches_date(&self, date: Option<&str>) -> bool {
        match date {
            None => !self.has_date_filter(),
            Some(day) => {
                self.since.as_deref().is_none_or(|since| day >= since)
                    && self.until.as_deref().is_none_or(|until| day <= until)
            }
        }
    }
}

pub struct LocalUsageExport {
    pub columns: &'static [&'static str],
    pub rows: Zeroizing<Vec<Vec<Option<String>>>>,
}

fn read_error(_: rusqlite::Error) -> ExportError {
    ExportError::ReadFailed
}

fn parse_u128(text: &str) -> Result<u128, ExportError> {
    if !activity::activity_decimal(text) {
        return Err(ExportError::ReadFailed);
    }
    text.parse::<u128>().map_err(|_| ExportError::ReadFailed)
}

#[derive(Clone, Copy)]
struct RowContext<'a> {
    tool: &'a str,
    scope_id: &'a str,
    scope_kind: &'a str,
    local_date: Option<&'a str>,
    time_zone: Option<&'a str>,
    observed_at_utc: Option<&'a str>,
    source: &'a str,
    coverage: &'a str,
}

fn emit_metrics(
    rows: &mut Zeroizing<Vec<Vec<Option<String>>>>,
    ctx: RowContext<'_>,
    metrics: [(&'static str, Option<String>, &'static str); 7],
) -> Result<(), ExportError> {
    for (metric, value, unit) in metrics {
        if rows.len() == MAX_ROWS {
            return Err(ExportError::TooLarge);
        }
        let status = if value.is_some() {
            "available"
        } else {
            "unavailable"
        };
        rows.push(vec![
            Some(ctx.tool.to_owned()),
            Some(ctx.scope_id.to_owned()),
            Some(ctx.scope_kind.to_owned()),
            ctx.local_date.map(str::to_owned),
            ctx.time_zone.map(str::to_owned),
            Some(metric.to_owned()),
            value,
            Some(unit.to_owned()),
            ctx.observed_at_utc.map(str::to_owned),
            Some(ctx.source.to_owned()),
            Some("local_log".to_owned()),
            Some(ctx.coverage.to_owned()),
            Some(status.to_owned()),
            Some("separate_scope_no_aggregation".to_owned()),
        ]);
    }
    Ok(())
}

struct LegacyDayGroup {
    input: u128,
    output: u128,
    cache_write: u128,
    cache_read: u128,
    total: u128,
    estimate: Option<u128>,
    time_zone: Option<String>,
    versions: BTreeSet<String>,
    logs_gone: bool,
}

impl Storage {
    /// Reads grouped, unplaced, and legacy local-log totals inside one deferred read snapshot.
    /// Avoids the 366-day interactive cap so wide or unbounded exports stay complete.
    pub fn local_usage_export(
        &mut self,
        filter: &LocalUsageExportFilter,
    ) -> Result<LocalUsageExport, ExportError> {
        filter.validate()?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Deferred)
            .map_err(read_error)?;
        let mut rows = Zeroizing::new(Vec::new());

        // 1. Grouped and unplaced records (sessions and project fields are never read).
        {
            let mut stmt = tx
                .prepare(
                    "SELECT r.tool, r.kind, r.period_key, sc.time_zone, r.retained, \
                            s.scanner_version, s.observed_at_utc, \
                            r.total_tokens, r.input_tokens, r.output_tokens, \
                            r.cache_write_tokens, r.cache_read_tokens, r.reasoning_tokens, \
                            r.estimated_value_micros \
                     FROM local_usage_records r \
                     JOIN local_usage_scopes sc ON sc.tool = r.tool \
                     JOIN local_usage_scans s ON s.id = r.scan_id \
                     WHERE r.kind IN ('day', 'unplaced') \
                     ORDER BY r.tool, CASE r.kind WHEN 'day' THEN 0 ELSE 1 END, r.period_key",
                )
                .map_err(read_error)?;
            let mut query = stmt.query([]).map_err(read_error)?;
            while let Some(row) = query.next().map_err(read_error)? {
                let tool: String = row.get(0).map_err(read_error)?;
                let kind: String = row.get(1).map_err(read_error)?;
                let period_key: String = row.get(2).map_err(read_error)?;
                let time_zone: Option<String> = row.get(3).map_err(read_error)?;
                let retained: bool = row.get(4).map_err(read_error)?;
                let scanner_version: String = row.get(5).map_err(read_error)?;
                let observed_at_utc: String = row.get(6).map_err(read_error)?;
                let total: String = row.get(7).map_err(read_error)?;
                let input: Option<String> = row.get(8).map_err(read_error)?;
                let output: Option<String> = row.get(9).map_err(read_error)?;
                let cache_write: Option<String> = row.get(10).map_err(read_error)?;
                let cache_read: Option<String> = row.get(11).map_err(read_error)?;
                let reasoning: Option<String> = row.get(12).map_err(read_error)?;
                let estimate: Option<String> = row.get(13).map_err(read_error)?;

                if !filter.matches_tool(&tool) {
                    continue;
                }
                let (scope_kind, local_date) = match kind.as_str() {
                    "day" => ("grouped", Some(period_key.as_str())),
                    "unplaced" => ("unplaced", None),
                    _ => return Err(ExportError::ReadFailed),
                };
                if !filter.matches_date(local_date) {
                    continue;
                }
                let total = parse_u128(&total)?;
                let opt_dec = |value: Option<String>| -> Result<Option<String>, ExportError> {
                    value
                        .as_deref()
                        .map(parse_u128)
                        .transpose()
                        .map(|opt| opt.map(|v| v.to_string()))
                };
                let scope_id = format!("{scope_kind}:{tool}");
                let source = format!("ccusage {scanner_version}");
                let coverage = if retained { "logs_gone" } else { "complete" };
                emit_metrics(
                    &mut rows,
                    RowContext {
                        tool: &tool,
                        scope_id: &scope_id,
                        scope_kind,
                        local_date,
                        time_zone: time_zone.as_deref(),
                        observed_at_utc: Some(&observed_at_utc),
                        source: &source,
                        coverage,
                    },
                    [
                        ("total_tokens", Some(total.to_string()), "tokens"),
                        ("input_tokens", opt_dec(input)?, "tokens"),
                        ("output_tokens", opt_dec(output)?, "tokens"),
                        ("cache_write_tokens", opt_dec(cache_write)?, "tokens"),
                        ("cache_read_tokens", opt_dec(cache_read)?, "tokens"),
                        ("reasoning_tokens", opt_dec(reasoning)?, "tokens"),
                        (
                            "estimated_value_usd_micros",
                            opt_dec(estimate)?,
                            "usd_micros",
                        ),
                    ],
                )?;
            }
        }

        // 2. Legacy model maxima grouped per (tool, log_source_id, local_date); no observation time.
        let mut legacy_groups: BTreeMap<(String, String, String), LegacyDayGroup> = BTreeMap::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT d.tool, d.log_source_id, d.local_date, ls.time_zone, \
                            d.input_tokens, d.output_tokens, d.cache_write_tokens, \
                            d.cache_read_tokens, d.total_tokens, d.estimated_value_usd_micros, \
                            d.scanner_version, d.coverage \
                     FROM local_usage_days d \
                     JOIN log_sources ls ON ls.id = d.log_source_id \
                     ORDER BY d.tool, d.log_source_id, d.local_date, d.model",
                )
                .map_err(read_error)?;
            let mut query = stmt.query([]).map_err(read_error)?;
            while let Some(row) = query.next().map_err(read_error)? {
                let tool: String = row.get(0).map_err(read_error)?;
                let source_id: String = row.get(1).map_err(read_error)?;
                let local_date: String = row.get(2).map_err(read_error)?;
                if !filter.matches_tool(&tool) || !filter.matches_date(Some(&local_date)) {
                    continue;
                }
                let time_zone: Option<String> = row.get(3).map_err(read_error)?;
                let input = parse_u128(&row.get::<_, String>(4).map_err(read_error)?)?;
                let output = parse_u128(&row.get::<_, String>(5).map_err(read_error)?)?;
                let cache_write = parse_u128(&row.get::<_, String>(6).map_err(read_error)?)?;
                let cache_read = parse_u128(&row.get::<_, String>(7).map_err(read_error)?)?;
                let total = parse_u128(&row.get::<_, String>(8).map_err(read_error)?)?;
                let estimate = row
                    .get::<_, Option<String>>(9)
                    .map_err(read_error)?
                    .as_deref()
                    .map(parse_u128)
                    .transpose()?;
                let version: String = row.get(10).map_err(read_error)?;
                let coverage: String = row.get(11).map_err(read_error)?;
                let logs_gone = match coverage.as_str() {
                    "complete" => false,
                    "logs_gone" => true,
                    _ => return Err(ExportError::ReadFailed),
                };
                let entry = legacy_groups
                    .entry((tool, source_id, local_date))
                    .or_insert_with(|| LegacyDayGroup {
                        input: 0,
                        output: 0,
                        cache_write: 0,
                        cache_read: 0,
                        total: 0,
                        estimate: Some(0),
                        time_zone,
                        versions: BTreeSet::new(),
                        logs_gone: false,
                    });
                entry.input = entry
                    .input
                    .checked_add(input)
                    .ok_or(ExportError::ReadFailed)?;
                entry.output = entry
                    .output
                    .checked_add(output)
                    .ok_or(ExportError::ReadFailed)?;
                entry.cache_write = entry
                    .cache_write
                    .checked_add(cache_write)
                    .ok_or(ExportError::ReadFailed)?;
                entry.cache_read = entry
                    .cache_read
                    .checked_add(cache_read)
                    .ok_or(ExportError::ReadFailed)?;
                entry.total = entry
                    .total
                    .checked_add(total)
                    .ok_or(ExportError::ReadFailed)?;
                entry.estimate = entry
                    .estimate
                    .zip(estimate)
                    .and_then(|(a, b)| a.checked_add(b));
                entry.versions.insert(format!("ccusage {version}"));
                entry.logs_gone |= logs_gone;
            }
        }
        tx.commit().map_err(read_error)?;

        for ((tool, source_id, local_date), group) in legacy_groups {
            let scope_id = format!("legacy:{source_id}");
            let source = group.versions.into_iter().collect::<Vec<_>>().join(", ");
            let coverage = if group.logs_gone {
                "logs_gone"
            } else {
                "complete"
            };
            emit_metrics(
                &mut rows,
                RowContext {
                    tool: &tool,
                    scope_id: &scope_id,
                    scope_kind: "legacy",
                    local_date: Some(&local_date),
                    time_zone: group.time_zone.as_deref(),
                    observed_at_utc: None,
                    source: &source,
                    coverage,
                },
                [
                    ("total_tokens", Some(group.total.to_string()), "tokens"),
                    ("input_tokens", Some(group.input.to_string()), "tokens"),
                    ("output_tokens", Some(group.output.to_string()), "tokens"),
                    (
                        "cache_write_tokens",
                        Some(group.cache_write.to_string()),
                        "tokens",
                    ),
                    (
                        "cache_read_tokens",
                        Some(group.cache_read.to_string()),
                        "tokens",
                    ),
                    ("reasoning_tokens", None, "tokens"),
                    (
                        "estimated_value_usd_micros",
                        group.estimate.map(|v| v.to_string()),
                        "usd_micros",
                    ),
                ],
            )?;
        }

        Ok(LocalUsageExport {
            columns: &LOCAL_USAGE_COLUMNS,
            rows,
        })
    }
}
