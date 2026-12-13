//! WB-19 synthetic method checks only. No application path, service or real readings.
//! Protocol and thresholds are frozen in docs/implementation-slices.md.
#[derive(Clone, Copy)]
struct Origin {
    generation: u32,
    stratum: u32,
    remaining: u8,
    preceding: u8,
    recent: u8,
    reset_in: u32,
    longest_gap: u32,
    confirmed: bool,
    complete: bool,
    outcome: Option<u32>,
}

impl Origin {
    // Units are whole seconds. Each pace observation spans 15 minutes.
    fn baseline(self) -> Option<u32> {
        let slow = self.recent.min(self.preceding);
        let fast = self.recent.max(self.preceding);
        if !self.confirmed
            || !self.complete
            || self.longest_gap >= 600
            || slow == 0
            || self.remaining == 0
            || u16::from(fast) > 2 * u16::from(slow)
            || u32::from(self.remaining) + u32::from(slow) + u32::from(fast) > 100
        {
            return None;
        }
        Some((u32::from(self.remaining) * 1800).div_ceil(u32::from(fast) + u32::from(slow)))
    }
}

#[derive(Default, Debug, Clone, Copy)]
struct Score {
    origins: usize,
    withheld: usize,
    censored: usize,
    scored: usize,
    covered: usize,
    early: usize,
    late: usize,
    median_width: u32,
    median_baseline: u32,
    median_error: u32,
}
impl Score {
    fn gate(self) -> bool {
        self.scored >= 100
            && self.covered * 10 >= 9 * self.scored
            && self.median_width <= 1800
            && self.withheld * 5 <= self.origins * 3
            && self.early * 20 <= self.scored
            && self.median_error < self.median_baseline
    }
}
fn percentile(values: &[i64], p: usize) -> i64 {
    values[(values.len() * p).div_ceil(100) - 1]
}

fn predict(prior: &[Origin], current: Origin) -> Option<(u32, u32, u32)> {
    let base = current.baseline()?;
    let mut errors: Vec<_> = prior
        .iter()
        .filter(|r| r.stratum == current.stratum && r.generation < current.generation)
        .filter_map(|r| Some(i64::from(r.outcome?) - i64::from(r.baseline()?)))
        .collect();
    if errors.len() < 30 {
        return None;
    }
    errors.sort_unstable();
    let lower = u32::try_from(i64::from(base) + percentile(&errors, 5)).ok()?;
    let upper = u32::try_from(i64::from(base) + percentile(&errors, 95)).ok()?;
    (lower > 0 && upper < current.reset_in.min(7200)).then_some((lower, upper, base))
}

fn evaluate(ordered: &[Origin], stratum: u32) -> Score {
    let records: Vec<_> = ordered
        .iter()
        .filter(|o| o.stratum == stratum)
        .copied()
        .collect();
    assert!(
        records
            .windows(2)
            .all(|w| w[0].generation < w[1].generation)
    );
    let mut score = Score::default();
    let (mut widths, mut errors, mut baseline) = (vec![], vec![], vec![]);
    for (i, &origin) in records.iter().enumerate().skip(30) {
        score.origins += 1;
        let prediction = predict(&records[..i], origin);
        if prediction.is_none() {
            score.withheld += 1;
        }
        let Some(actual) = origin.outcome else {
            score.censored += 1;
            continue;
        };
        let Some((lower, upper, recent)) = prediction else {
            continue;
        };
        score.scored += 1;
        if actual < lower {
            score.early += 1;
        } else if actual > upper {
            score.late += 1;
        } else {
            score.covered += 1;
        }
        widths.push(upper - lower);
        errors.push(u32::midpoint(lower, upper).abs_diff(actual));
        baseline.push(recent.abs_diff(actual));
    }
    let median = |mut values: Vec<u32>| {
        if values.is_empty() {
            return 0;
        }
        values.sort_unstable();
        u32::midpoint(values[(values.len() - 1) / 2], values[values.len() / 2])
    };
    score.median_width = median(widths);
    score.median_error = median(errors);
    score.median_baseline = median(baseline);
    score
}
fn synthetic(n: u32) -> Vec<Origin> {
    (0..n)
        .map(|generation| Origin {
            generation,
            stratum: 1,
            remaining: 40,
            preceding: 10,
            recent: 10,
            reset_in: 8000,
            longest_gap: 300,
            confirmed: true,
            complete: true,
            outcome: Some(3900),
        })
        .collect()
}

#[test]
fn refuses_sparse_shifted_reset_first_and_incomplete_inputs() {
    let earlier = synthetic(30);
    let now = Origin {
        generation: 30,
        ..earlier[0]
    };
    assert!(predict(&earlier[..29], now).is_none());
    assert_eq!(predict(&earlier, now), Some((3900, 3900, 3600)));
    for change in [
        Origin { recent: 21, ..now },
        Origin { recent: 0, ..now },
        Origin {
            reset_in: 3900,
            ..now
        },
        Origin {
            longest_gap: 600,
            ..now
        },
        Origin { stratum: 2, ..now },
        Origin {
            confirmed: false,
            ..now
        },
        Origin {
            complete: false,
            ..now
        },
        Origin {
            remaining: 80,
            recent: 5,
            preceding: 5,
            ..now
        },
    ] {
        assert!(predict(&earlier, change).is_none());
    }
    let mut with_future = earlier.clone();
    with_future.extend((31..80).map(|generation| Origin {
        generation,
        outcome: Some(1),
        ..now
    }));
    assert_eq!(predict(&earlier, now), predict(&with_future, now));
}

#[test]
fn synthetic_holdouts_reject_false_reassurance_and_no_improvement() {
    let mut sequence = synthetic(140);
    for item in &mut sequence[30..] {
        item.outcome = Some(3900 - (item.generation - 29) * 15);
    }
    let shifted = evaluate(&sequence, 1);
    assert!(shifted.early > 0);
    assert!(!shifted.gate());
    for item in &mut sequence {
        item.outcome = Some(3600);
    }
    let flat = evaluate(&sequence, 1);
    assert_eq!(flat.covered, 110);
    assert!(!flat.gate());
    for item in &mut sequence[30..50] {
        item.outcome = None;
    }
    let censored = evaluate(&sequence, 1);
    assert_eq!(censored.censored, 20);
    assert_eq!(censored.scored, 90);
    assert!(!censored.gate());
}
