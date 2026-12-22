//! Each series is one profile binding, limit ID, role and duration, oldest first.
use serde::Serialize;
use std::collections::BTreeSet;
pub(super) const MINUTE: i64 = 60_000;
pub(super) const DAY: i64 = 1440 * MINUTE;
const FRESH: i64 = 10 * MINUTE;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub at: i64,
    pub run: String,
    pub remaining: u8,
    pub reset: Option<i64>,
    pub generation: Option<String>,
    pub eligible: bool,
    pub confirmed_reset: bool,
}

impl Sample {
    pub(super) fn current(&self, at: i64) -> bool {
        self.eligible
            && self.generation.is_some()
            && (0..FRESH).contains(&(at - self.at))
            && self.reset.is_none_or(|reset| at < reset)
    }
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub usual_twice: Option<u16>,
    pub difference_twice: Option<i16>,
    pub matches: Vec<Sample>,
    pub unstable: usize,
    pub no_sample: usize,
    /// "below" or "above" when this reading and the one before it both fall
    /// outside the 10th to 90th percentile of the matched windows (SC-041).
    pub unusual: Option<&'static str>,
}

pub(super) fn median_twice(mut values: Vec<u8>) -> Option<u16> {
    if values.len() < 5 {
        return None;
    }
    values.sort_unstable();
    Some(u16::from(values[(values.len() - 1) / 2]) + u16::from(values[values.len() / 2]))
}

/// A finished window counts only if its reset never moved, every reading was
/// eligible and a later observation positively confirmed the boundary.
fn stable(samples: &[Sample], group: &[Sample]) -> bool {
    let first = group[0].reset;
    first.is_some()
        && group.iter().all(|s| s.reset == first && s.eligible)
        && samples
            .get(samples.partition_point(|s| s.at <= group[group.len() - 1].at))
            .is_some_and(|s| s.confirmed_reset)
}

/// Nearest-rank percentile index for `n` sorted values.
fn rank(percent: usize, n: usize) -> usize {
    (percent * n).div_ceil(100).max(1) - 1
}

/// The current reading against the 10th to 90th percentile of its matches.
fn side(c: &Comparison, remaining: u8) -> Option<&'static str> {
    c.usual_twice?;
    let mut values: Vec<u8> = c.matches.iter().map(|s| s.remaining).collect();
    values.sort_unstable();
    let n = values.len();
    if remaining < values[rank(10, n)] {
        Some("below")
    } else if remaining > values[rank(90, n)] {
        Some("above")
    } else {
        None
    }
}

pub(super) fn ghost(samples: &[Sample], now: i64, known_plan: bool) -> Comparison {
    let mut result = compare(samples, now, known_plan);
    let (Some(last), Some(now_side)) = (
        samples.last(),
        samples.last().and_then(|l| side(&result, l.remaining)),
    ) else {
        return result;
    };
    // Two consecutive readings of the same window, so one odd reading never shows the badge.
    let before = &samples[..samples.len() - 1];
    let Some(previous) = before
        .last()
        .filter(|p| p.generation == last.generation && last.at - p.at < FRESH && p.current(p.at))
    else {
        return result;
    };
    if side(
        &compare(before, previous.at, known_plan),
        previous.remaining,
    ) == Some(now_side)
    {
        result.unusual = Some(now_side);
    }
    result
}

fn compare(samples: &[Sample], now: i64, known_plan: bool) -> Comparison {
    let mut result = Comparison::default();
    let Some(last) = samples.last().filter(|s| known_plan && s.current(now)) else {
        return result;
    };
    let Some(end) = last.reset else { return result };
    let position = end - last.at;
    let mut seen = BTreeSet::new();
    // A boundary counts only if a later observation positively confirmed it.
    for group in samples.chunk_by(|a, b| a.generation == b.generation).rev() {
        let Some(id) = group[0].generation.as_deref() else {
            continue;
        };
        if Some(id) == last.generation.as_deref() || !seen.insert(id) {
            continue;
        }
        if seen.len() > 9 {
            break;
        }
        if !stable(samples, group) {
            result.unstable += 1;
            continue;
        }
        let closest = group
            .iter()
            .filter_map(|s| {
                let difference = (s.reset? - s.at).abs_diff(position);
                (difference <= 5 * MINUTE as u64).then_some(((difference, s.at), s))
            })
            .min_by_key(|(key, _)| *key);
        if let Some((_, sample)) = closest {
            result.matches.push(sample.clone());
        } else {
            result.no_sample += 1;
        }
    }
    result.usual_twice = median_twice(result.matches.iter().map(|s| s.remaining).collect());
    result.difference_twice = result
        .usual_twice
        .map(|usual| 2 * i16::from(last.remaining) - usual as i16);
    result
}

const PACE: i64 = 30 * MINUTE;
/// Past windows needed before a range can replace the pace line (SC-041).
const RANGE_WINDOWS: usize = 10;
const MOST_WINDOWS: usize = 30;

/// Predicted usage (WB-19, SC-041). Derived on the device from this series
/// only. Never a provider reading, never used in notifications or account choice.
#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Prediction {
    /// "At this pace": one run-out time from the last 30 minutes.
    Pace { at: i64, windows: usize },
    /// 10th to 90th percentile of past pace errors. `high` is null when it reaches the reset.
    Range {
        low: i64,
        high: Option<i64>,
        windows: usize,
    },
    /// The prediction reaches the reset.
    Lasts { windows: usize },
}

/// Run-out instant from the last 30 minutes ending at the reading at `t`.
/// Hidden after a gap of 10 minutes or more, at zero pace, or when the two
/// 15-minute rates differ more than twofold.
fn pace(samples: &[Sample], t: i64) -> Option<i64> {
    let whole = movement(samples, t - PACE, t)?;
    let a = movement(samples, t - PACE, t - PACE / 2)?;
    let b = movement(samples, t - PACE / 2, t)?;
    if whole.points == 0 || whole.end != t {
        return None;
    }
    let (pa, da) = (i128::from(a.points), i128::from(a.end - a.start));
    let (pb, db) = (i128::from(b.points), i128::from(b.end - b.start));
    if pa * db > 2 * pb * da || pb * da > 2 * pa * db {
        return None;
    }
    let points = i128::from(whole.points);
    let ahead =
        (i128::from(whole.minimum) * i128::from(whole.end - whole.start) + points - 1) / points;
    t.checked_add(i64::try_from(ahead).ok()?)
}

/// The 10th and 90th percentile of pace errors, nearest rank.
fn band(errors: &[i64]) -> (i64, i64) {
    let mut sorted = errors.to_vec();
    sorted.sort_unstable();
    (
        sorted[rank(10, sorted.len())],
        sorted[rank(90, sorted.len())],
    )
}

fn median_twice_of(mut values: Vec<i64>) -> i64 {
    values.sort_unstable();
    values[(values.len() - 1) / 2] + values[values.len() / 2]
}

/// Leave-one-out: each past window is predicted from the others. The range
/// is shown only when its midpoint had a lower median error than plain pace.
fn range_beats_pace(errors: &[i64]) -> bool {
    let mut range = Vec::with_capacity(errors.len());
    let mut plain = Vec::with_capacity(errors.len());
    for (i, &error) in errors.iter().enumerate() {
        let others: Vec<i64> = errors
            .iter()
            .enumerate()
            .filter_map(|(j, &e)| (j != i).then_some(e))
            .collect();
        let (low, high) = band(&others);
        range.push((2 * error - low - high).abs());
        plain.push((2 * error).abs());
    }
    median_twice_of(range) < median_twice_of(plain)
}

pub(super) fn predict(samples: &[Sample], now: i64) -> Option<Prediction> {
    let last = samples
        .last()
        .filter(|s| s.current(now) && s.remaining > 0)?;
    let reset = last.reset?;
    let run_out = pace(samples, last.at)?;
    let position = reset - last.at;
    let mut errors = Vec::new();
    let mut seen = BTreeSet::new();
    for group in samples.chunk_by(|a, b| a.generation == b.generation).rev() {
        let Some(id) = group[0].generation.as_deref() else {
            continue;
        };
        if Some(id) == last.generation.as_deref() || !seen.insert(id) {
            continue;
        }
        if errors.len() == MOST_WINDOWS {
            break;
        }
        if !stable(samples, group) {
            continue;
        }
        let Some(end) = group[0].reset else { continue };
        // The reading at the same time before reset, within five minutes.
        let Some(point) = group
            .iter()
            .filter(|s| (end - s.at).abs_diff(position) <= 5 * MINUTE as u64)
            .min_by_key(|s| ((end - s.at).abs_diff(position), s.at))
        else {
            continue;
        };
        let Some(predicted) = pace(samples, point.at) else {
            continue;
        };
        let actual = group
            .iter()
            .find(|s| s.at >= point.at && s.remaining == 0)
            .map_or(end, |s| s.at);
        errors.push(actual.min(end) - predicted.min(end));
    }
    let windows = errors.len();
    if windows >= RANGE_WINDOWS && range_beats_pace(&errors) {
        let (low, high) = band(&errors);
        let low = run_out.saturating_add(low).max(last.at);
        let high = run_out.saturating_add(high).max(low);
        return Some(if low >= reset {
            Prediction::Lasts { windows }
        } else {
            Prediction::Range {
                low,
                high: (high < reset).then_some(high),
                windows,
            }
        });
    }
    Some(if run_out >= reset {
        Prediction::Lasts { windows }
    } else {
        Prediction::Pace {
            at: run_out,
            windows,
        }
    })
}

pub(super) fn at(samples: &[Sample], time: i64) -> Option<&Sample> {
    samples
        .get(samples.partition_point(|s| s.at <= time).checked_sub(1)?)
        .filter(|s| s.current(time))
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Movement {
    pub start: i64,
    pub end: i64,
    pub points: u8,
    pub minimum: u8,
}

pub(super) fn movement(samples: &[Sample], start: i64, end: i64) -> Option<Movement> {
    if start >= end {
        return None;
    }
    let first = at(samples, start)?;
    let last = at(samples, end)?;
    if first.at >= last.at || first.generation != last.generation {
        return None;
    }
    let range = &samples
        [samples.partition_point(|s| s.at < first.at)..samples.partition_point(|s| s.at <= end)];
    if range.windows(2).any(|pair| {
        let (a, b) = (&pair[0], &pair[1]);
        !a.current(a.at)
            || !b.current(b.at)
            || a.reset != b.reset
            || a.generation != b.generation
            || b.at <= a.at
            || b.at - a.at >= FRESH
            || b.remaining > a.remaining
    }) {
        return None;
    }
    Some(Movement {
        start: first.at,
        end: last.at,
        points: first.remaining.checked_sub(last.remaining)?,
        minimum: last.remaining,
    })
}

#[derive(Default, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub samples: usize,
    pub reached: usize,
    pub gaps: usize,
    pub crossings: usize,
    pub recoveries: usize,
}

pub(super) fn review(samples: &[Sample], from: i64, to: i64, reserve: u8) -> Review {
    let mut result = Review::default();
    let mut previous: Option<&Sample> = None;
    let mut crossed = BTreeSet::new();
    for sample in samples.iter().filter(|s| s.at >= from && s.at < to) {
        if !sample.current(sample.at) {
            result.gaps += 1;
            previous = None;
            continue;
        }
        result.samples += 1;
        result.reached += usize::from(sample.remaining <= reserve);
        if let Some(prior) = previous {
            if sample.at - prior.at >= FRESH {
                result.gaps += 1;
            } else if sample.generation == prior.generation
                && prior.remaining > reserve
                && sample.remaining <= reserve
                && crossed.insert(&sample.generation)
            {
                result.crossings += 1;
            } else if sample.confirmed_reset
                && prior.remaining <= reserve
                && sample.remaining > reserve
            {
                result.recoveries += 1;
            }
        } else if result.samples == 1 && sample.at - from >= FRESH {
            result.gaps += 1;
        }
        previous = Some(sample);
    }
    if previous.is_none_or(|p| to - p.at >= FRESH) {
        result.gaps += 1;
    }
    result
}

#[derive(Default, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryFit {
    pub above: Option<usize>,
    pub eligible: usize,
    pub excluded: usize,
}
pub(super) fn fit(
    samples: &[Sample],
    blocks: &[(i64, i64)],
    duration: i64,
    reserve: u8,
    known_plan: bool,
) -> HistoryFit {
    let mut result = HistoryFit::default();
    let mut above = 0;
    for &(start, end) in blocks {
        // Whole-minute picker. Reject overlapping blocks and unknown histories.
        let matches = known_plan
            && (end - start) / MINUTE == duration
            && duration > 0
            && blocks
                .iter()
                .filter(|(a, b)| *a < end && *b > start)
                .count()
                == 1;
        if matches && let Some(delta) = movement(samples, start, end) {
            result.eligible += 1;
            above += usize::from(delta.minimum > reserve);
        } else {
            result.excluded += 1;
        }
    }
    if result.eligible >= 5 {
        result.above = Some(above);
    }
    result
}

#[derive(Default, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub both: usize,
    pub only_a: usize,
    pub only_b: usize,
    pub neither: usize,
    pub unknown: usize,
    pub checks: Vec<(i64, &'static str)>,
}

pub(super) fn coverage(
    checks: impl Iterator<Item = (i64, Option<bool>, Option<bool>)>,
) -> Coverage {
    let mut counts = Coverage::default();
    for (time, a, b) in checks {
        let (count, key) = match (a, b) {
            (Some(true), Some(true)) => (&mut counts.both, "both"),
            (Some(true), Some(false)) => (&mut counts.only_a, "a"),
            (Some(false), Some(true)) => (&mut counts.only_b, "b"),
            (Some(false), Some(false)) => (&mut counts.neither, "neither"),
            _ => (&mut counts.unknown, "unknown"),
        };
        *count += 1;
        counts.checks.push((time, key));
    }
    counts
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(generation: i64, at_min: i64, remaining: u8) -> Sample {
        Sample {
            at: (generation * 300 + at_min) * MINUTE,
            run: format!("{generation}-{at_min}"),
            generation: Some(generation.to_string()),
            remaining,
            reset: Some((generation + 1) * 300 * MINUTE),
            eligible: true,
            confirmed_reset: true,
        }
    }
    #[test]
    fn ghost_is_position_matched_not_clock_matched() {
        let mut values: Vec<_> = [46, 53, 59, 64, 72, 42]
            .into_iter()
            .enumerate()
            .map(|(i, v)| sample(i as i64, 60, v))
            .collect();
        let now = values[5].at;
        let result = ghost(&values, now, true);
        assert_eq!(
            (result.usual_twice, result.difference_twice),
            (Some(118), Some(-34))
        );
        assert_eq!(ghost(&values, now, false).usual_twice, None);
        assert_eq!(ghost(&values, now + FRESH, true).usual_twice, None);
        values[1].eligible = false;
        assert_eq!(ghost(&values, now, true).usual_twice, None);
        values[1].eligible = true;
        values.insert(0, sample(-1, 60, 61));
        assert_eq!(ghost(&values, now, true).usual_twice, Some(120));
        values[0].at += 6 * MINUTE;
        assert_eq!(ghost(&values, now, true).matches.len(), 5);
    }
    #[test]
    fn work_pairs_require_same_generation_and_continuity() {
        let mut values = [sample(0, 0, 69), sample(0, 5, 60), sample(0, 10, 57)];
        assert_eq!(movement(&values, 0, 10 * MINUTE).unwrap().points, 12);
        assert_eq!(movement(&values, 0, 20 * MINUTE), None);
        values[1].eligible = false;
        assert_eq!(movement(&values, 0, 10 * MINUTE), None);
        assert_eq!(
            movement(&[values[0].clone(), values[2].clone()], 0, 10 * MINUTE),
            None
        );
        assert_eq!(fit(&values, &[(0, 10 * MINUTE)], 10, 20, true).above, None);
    }
    #[test]
    fn coverage_counts_same_ten_checks_including_unknown() {
        let y = Some(true);
        let n = Some(false);
        let c = coverage(
            [
                (y, y),
                (y, y),
                (y, y),
                (y, y),
                (y, n),
                (y, n),
                (n, y),
                (n, n),
                (n, n),
                (None, y),
            ]
            .into_iter()
            .enumerate()
            .map(|(i, (a, b))| (i as i64, a, b)),
        );
        assert_eq!(
            [c.both, c.only_a, c.only_b, c.neither, c.unknown],
            [4, 2, 1, 2, 1]
        );
        assert_eq!(c.checks.len(), 10);
    }
}
