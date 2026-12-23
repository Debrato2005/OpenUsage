//! Average tokens per minute: saved tokens divided by the minutes that the logs cover (SC-059).
use super::ToolTotals;
use jiff::{Span, Timestamp, civil::Date, tz::TimeZone};
use serde::Serialize;
use std::collections::BTreeSet;

/// The dates with a saved entry of one tool, and the end of its last finished scan.
pub(super) struct Coverage {
    tool: String,
    dates: BTreeSet<Date>,
    scanned_at: Timestamp,
}

impl Coverage {
    pub(super) fn new(tool: &str, dates: &[String], scanned_at: &str) -> Option<Self> {
        Some(Self {
            tool: tool.into(),
            dates: dates
                .iter()
                .map(|date| date.parse().ok())
                .collect::<Option<_>>()?,
            scanned_at: scanned_at.parse().ok()?,
        })
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TokenRate {
    /// None for all tools together, which is not the sum of their own averages.
    tool: Option<String>,
    /// The first and last date with counted minutes.
    start_date: String,
    end_date: String,
    covered_days: usize,
    days: usize,
    total: String,
    input: Option<String>,
    cache_read: Option<String>,
    cache_write: Option<String>,
    output: Option<String>,
}

/// None when a saved value cannot be read. No minutes give no rate, never a rate of zero.
pub(super) fn token_rates(
    tools: &[ToolTotals],
    coverage: &[Coverage],
    start: Date,
    end: Date,
    zone: &TimeZone,
) -> Option<Vec<TokenRate>> {
    let included: Vec<(&ToolTotals, &Coverage)> = coverage
        .iter()
        .filter(|own| own.dates.range(start..=end).next().is_some())
        .filter_map(|own| Some((tools.iter().find(|t| t.tool == own.tool)?, own)))
        .collect();
    let mut rates = Vec::new();
    for (tool, rows) in std::iter::once((None, included.as_slice())).chain(
        included
            .iter()
            .map(|row| (Some(row.0.tool.clone()), std::slice::from_ref(row))),
    ) {
        rates.extend(token_rate(tool, rows, start, end, zone)?);
    }
    Some(rates)
}

fn token_rate(
    tool: Option<String>,
    rows: &[(&ToolTotals, &Coverage)],
    start: Date,
    end: Date,
    zone: &TimeZone,
) -> Option<Option<TokenRate>> {
    let (Some(first), Some(scanned_at)) = (
        rows.iter().filter_map(|(_, own)| own.dates.first()).min(),
        rows.iter().map(|(_, own)| own.scanned_at).max(),
    ) else {
        return Some(None);
    };
    let midnight = |date: Date| Some(date.to_zoned(zone.clone()).ok()?.timestamp());
    let from = midnight(start.max(*first))?;
    let until = midnight(end.checked_add(Span::new().days(1)).ok()?)?.min(scanned_at);
    let minutes = Minutes::between(from, until);
    let Some(minutes) = minutes else {
        return Some(None);
    };
    let sum = |pick: fn(&ToolTotals) -> Option<&String>| {
        rows.iter().try_fold(0u128, |sum, (row, _)| {
            sum.checked_add(pick(row)?.parse().ok()?)
        })
    };
    let part = |pick| sum(pick).and_then(|tokens| minutes.rate(tokens));
    let total = minutes.rate(sum(|t| Some(&t.total_tokens))?)?;
    let last = until.checked_sub(Span::new().milliseconds(1)).ok()?;
    let mut covered = rows[0].1.dates.clone();
    covered.retain(|date| {
        (start..=end).contains(date) && rows.iter().all(|(_, own)| own.dates.contains(date))
    });
    Some(Some(TokenRate {
        tool,
        start_date: start.max(*first).to_string(),
        end_date: last.to_zoned(zone.clone()).date().to_string(),
        covered_days: covered.len(),
        days: usize::try_from(start.until(end).ok()?.get_days()).ok()? + 1,
        total,
        input: part(|t| t.input_tokens.as_ref()),
        cache_read: part(|t| t.cache_read_tokens.as_ref()),
        cache_write: part(|t| t.cache_write_tokens.as_ref()),
        output: part(|t| t.output_tokens.as_ref()),
    }))
}

/// Covered time in milliseconds, so a scan inside a minute stays exact.
struct Minutes(u128);

impl Minutes {
    fn between(from: Timestamp, until: Timestamp) -> Option<Self> {
        u128::try_from(until.as_millisecond() - from.as_millisecond())
            .ok()
            .filter(|ms| *ms > 0)
            .map(Self)
    }

    /// One decimal, half rounded up. Below 0.1 a rate above zero is not zero.
    fn rate(&self, tokens: u128) -> Option<String> {
        let tenths = tokens.checked_mul(600_000)?;
        if tokens > 0 && tenths < self.0 {
            return Some("<0.1".into());
        }
        let tenths = tenths.checked_mul(2)?.checked_add(self.0)? / (2 * self.0);
        Some(format!("{}.{}", tenths / 10, tenths % 10))
    }
}
