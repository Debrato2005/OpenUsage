//! Slice 4 frozen tests. AT-152, OU-FLEET-003 pace arithmetic. Synthetic points only.
//!
//! Contract that these tests define (the build supplies it):
//! `openusage_storage::pace::window_pace(&PaceInput) -> WindowPace` is the one Rust pace
//! calculation that every surface uses (SC-049). Inputs:
//! - `bounds`: `Fixed { start_ms, end_ms }` for a window with known fixed start and end,
//!   `Rolling { duration_ms }` for a rolling window, `Unknown` when the bounds are not known.
//! - `points`: accepted used-percent samples of one window generation, oldest first. The
//!   last point is the current reading. Its `at_ms` is the observation time.
//! - `fresh`: the current reading is within its freshness period.
//! - `complete`: the evidence is complete and consistent (official, eligible readings).
//!
//! Outputs are in basis points (1% = 100). `even_pace_bp` is the used-mode even-pace mark.
//! The remaining-mode mark is `10000 - even_pace_bp`, and the renderer test checks it.
//! `rate_bp_per_hour` is the observed rate over the last 30 minutes. `projected_used_bp`
//! is the used percentage at reset. It is not capped at 100%. `actual_used_bp` is the current
//! reading. All cases below are exact, so no rounding rule is part of this contract.
use openusage_storage::pace::{Bounds, PaceInput, PacePoint, PaceState, window_pace};

const MINUTE: i64 = 60_000;
const HOUR: i64 = 60 * MINUTE;
// 144 seconds per percentage point is 25 percentage points an hour.
const STEP: i64 = 144_000;

// Points ending at `t` with `used` percent, one point every `spacing` ms, oldest first.
// Each step back in time removes `per_step` points of usage.
fn line(t: i64, used: u8, steps: u8, spacing: i64, per_step: u8) -> Vec<PacePoint> {
    (0..=steps)
        .rev()
        .map(|k| PacePoint {
            at_ms: t - i64::from(k) * spacing,
            used_percent: used - k * per_step,
        })
        .collect()
}

fn fixed(start_ms: i64, end_ms: i64) -> Bounds {
    Bounds::Fixed { start_ms, end_ms }
}

fn input(bounds: Bounds, points: Vec<PacePoint>) -> PaceInput {
    PaceInput {
        bounds,
        points,
        fresh: true,
        complete: true,
    }
}

// The AT-152 base case: a four-hour fixed window, observed at its halfway point with two hours
// left, 60% used at 25 percentage points an hour over the last 36 minutes.
fn halfway() -> PaceInput {
    input(fixed(0, 4 * HOUR), line(2 * HOUR, 60, 15, STEP, 1))
}

#[test]
fn at152_halfway_fast_window_shows_even_pace_projection_and_actual_usage() {
    let pace = window_pace(&halfway());
    assert_eq!(pace.even_pace_bp, Some(5_000), "even pace is 50%");
    assert_eq!(
        pace.rate_bp_per_hour,
        Some(2_500),
        "25 percentage points an hour"
    );
    assert_eq!(
        pace.projected_used_bp,
        Some(11_000),
        "projected usage is 110%"
    );
    assert_eq!(
        pace.actual_used_bp,
        Some(6_000),
        "the actual meter stays at 60%"
    );
    assert_eq!(pace.state, PaceState::FastBurn);
}

#[test]
fn at152_even_pace_is_elapsed_time_over_full_duration_at_observation() {
    let pace = window_pace(&input(fixed(0, 4 * HOUR), line(HOUR, 30, 15, STEP, 1)));
    assert_eq!(pace.even_pace_bp, Some(2_500));
    // 30% plus 25 points an hour for three hours.
    assert_eq!(pace.projected_used_bp, Some(10_500));
    assert_eq!(pace.state, PaceState::FastBurn);
}

#[test]
fn at152_exactly_one_hundred_percent_is_on_pace() {
    let pace = window_pace(&input(fixed(0, 4 * HOUR), line(2 * HOUR, 50, 15, STEP, 1)));
    assert_eq!(pace.projected_used_bp, Some(10_000));
    assert_eq!(pace.state, PaceState::OnPace);
}

#[test]
fn at152_measured_flat_interval_is_idle_without_a_projection() {
    let pace = window_pace(&input(fixed(0, 4 * HOUR), line(2 * HOUR, 30, 15, STEP, 0)));
    assert_eq!(pace.state, PaceState::Idle);
    assert_eq!(pace.projected_used_bp, None, "zero pace gives no forecast");
    assert_eq!(
        pace.even_pace_bp,
        Some(5_000),
        "the mark depends on time only"
    );
    assert_eq!(pace.actual_used_bp, Some(3_000));
}

#[test]
fn at152_flat_points_with_a_ten_minute_gap_are_not_idle() {
    let mut points = line(2 * HOUR, 30, 15, STEP, 0);
    // Remove the points between 22 and 12 minutes before the observation: a 10-minute gap.
    points.retain(|p| !(2 * HOUR - 22 * MINUTE < p.at_ms && p.at_ms < 2 * HOUR - 12 * MINUTE));
    assert!(
        points
            .windows(2)
            .any(|w| w[1].at_ms - w[0].at_ms >= 10 * MINUTE)
    );
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_flat_points_that_cover_less_than_thirty_minutes_are_not_idle() {
    // 20 minutes of flat points: not a complete interval.
    let pace = window_pace(&input(fixed(0, 4 * HOUR), line(2 * HOUR, 30, 8, STEP, 0)));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_moving_points_with_a_gap_give_no_forecast() {
    let mut points = line(2 * HOUR, 60, 15, STEP, 1);
    points.retain(|p| !(2 * HOUR - 22 * MINUTE < p.at_ms && p.at_ms < 2 * HOUR - 12 * MINUTE));
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_stale_reading_gives_no_forecast() {
    let mut stale = halfway();
    stale.fresh = false;
    let pace = window_pace(&stale);
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
    assert_eq!(
        pace.actual_used_bp,
        Some(6_000),
        "the saved value stays with its mark"
    );
}

#[test]
fn at152_incomplete_evidence_gives_no_forecast() {
    let mut incomplete = halfway();
    incomplete.complete = false;
    let pace = window_pace(&incomplete);
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_missing_reading_is_not_available_and_not_idle() {
    let pace = window_pace(&input(fixed(0, 4 * HOUR), Vec::new()));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.actual_used_bp, None, "missing is not zero");
    assert_eq!(pace.even_pace_bp, None, "no observation, no mark");
    assert_eq!(pace.projected_used_bp, None);
    assert_eq!(pace.rate_bp_per_hour, None);
}

#[test]
fn at152_rolling_window_has_no_mark_and_no_projection() {
    let pace = window_pace(&input(
        Bounds::Rolling {
            duration_ms: 5 * HOUR,
        },
        line(2 * HOUR, 60, 15, STEP, 1),
    ));
    assert_eq!(pace.even_pace_bp, None);
    assert_eq!(
        pace.projected_used_bp, None,
        "a rolling window has no reset to project to"
    );
    assert_eq!(pace.state, PaceState::NotAvailable);
}

#[test]
fn at152_unknown_bounds_have_no_fabricated_boundary() {
    let pace = window_pace(&input(Bounds::Unknown, line(2 * HOUR, 60, 15, STEP, 1)));
    assert_eq!(pace.even_pace_bp, None);
    assert_eq!(pace.projected_used_bp, None);
    assert_eq!(pace.state, PaceState::NotAvailable);
}

#[test]
fn at152_expired_window_has_no_mark_and_no_projection() {
    // The window ended 10 minutes before the observation.
    let pace = window_pace(&input(
        fixed(0, 2 * HOUR - 10 * MINUTE),
        line(2 * HOUR, 60, 15, STEP, 1),
    ));
    assert_eq!(pace.even_pace_bp, None);
    assert_eq!(pace.projected_used_bp, None);
    assert_ne!(pace.state, PaceState::FastBurn);
    assert_ne!(pace.state, PaceState::OnPace);
}

#[test]
fn at152_rate_that_more_than_doubles_between_halves_gives_no_forecast() {
    // 12.5 points an hour from 36 to 15 minutes before the observation, then 50 points an hour.
    let t = 2 * HOUR;
    let mut points: Vec<PacePoint> = (0..=7)
        .rev()
        .map(|k| PacePoint {
            at_ms: t - 15 * MINUTE - i64::from(k) * 2 * STEP,
            used_percent: 40 - k as u8,
        })
        .collect();
    points.extend((1..=12).map(|k| PacePoint {
        at_ms: t - 15 * MINUTE + i64::from(k) * 75_000,
        used_percent: 40 + k as u8,
    }));
    assert_eq!(points.last().map(|p| p.at_ms), Some(t));
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

// Points every three minutes, oldest first, ending at the halfway point of a four-hour window.
fn every_three_minutes(used: &[u8]) -> Vec<PacePoint> {
    let t = 2 * HOUR;
    let last = used.len() as i64 - 1;
    used.iter()
        .enumerate()
        .map(|(k, &used_percent)| PacePoint {
            at_ms: t - (last - k as i64) * 3 * MINUTE,
            used_percent,
        })
        .collect()
}

#[test]
fn at152_rate_uses_only_the_last_thirty_minutes() {
    // 0% to 30% in the first nine minutes, then 3 points a step to 60% over the last 30 minutes.
    let points = every_three_minutes(&[0, 10, 20, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60]);
    assert_eq!(
        points.first().map(|p| p.at_ms),
        Some(2 * HOUR - 39 * MINUTE)
    );
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.even_pace_bp, Some(5_000));
    assert_eq!(
        pace.rate_bp_per_hour,
        Some(6_000),
        "30 points in the last 30 minutes, not the whole-history average"
    );
    assert_eq!(
        pace.projected_used_bp,
        Some(18_000),
        "60% plus 60 points an hour for two hours"
    );
    assert_eq!(pace.actual_used_bp, Some(6_000));
    assert_eq!(pace.state, PaceState::FastBurn);
}

#[test]
fn at152_rate_that_falls_by_more_than_half_between_halves_gives_no_forecast() {
    // 80 points an hour from 30 to 15 minutes before the observation, then 20 points an hour.
    let points = every_three_minutes(&[26, 30, 34, 38, 42, 46, 50, 51, 52, 53, 54, 55]);
    assert_eq!(
        points.first().map(|p| p.at_ms),
        Some(2 * HOUR - 33 * MINUTE)
    );
    assert!(
        points
            .windows(2)
            .all(|w| w[1].at_ms - w[0].at_ms < 10 * MINUTE),
        "coverage is continuous"
    );
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_falling_usage_inside_one_generation_is_inconsistent() {
    let mut points = line(2 * HOUR, 60, 15, STEP, 1);
    points[10].used_percent = 20;
    let pace = window_pace(&input(fixed(0, 4 * HOUR), points));
    assert_eq!(pace.state, PaceState::NotAvailable);
    assert_eq!(pace.projected_used_bp, None);
}

#[test]
fn at152_same_inputs_give_the_same_result() {
    let first = window_pace(&halfway());
    let second = window_pace(&halfway());
    assert_eq!(first, second);
}
