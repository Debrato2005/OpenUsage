//! Slice 4 frozen tests. AT-152, OU-FLEET-003 and SC-056 item 1 pace arithmetic. Synthetic points only.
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
//! `rate_bp_per_hour` is the observed rate over the pace period. `projected_used_bp`
//! is the used percentage at reset. It is not capped at 100%. `actual_used_bp` is the current
//! reading. All cases below are exact, so no rounding rule is part of this contract.
//!
//! The pace period adapts to the window (SC-058 has the trace evidence):
//! - One tenth of the window, at least 30 minutes. A five-hour window uses 30 minutes and a
//!   one-day window 144 minutes.
//! - A window longer than five days uses whole days: one tenth rounded to the nearest day, at
//!   least one. A weekly window uses 24 hours and a 30-day window 72 hours.
//! - The period starts at the last reading at or before that time, and the rate covers the time
//!   between that reading and the current one. Readings that do not reach
//!   back that far give Not available.
//! - Below a day, a gap of one third of the period or more gives Not available, and so do two
//!   halves whose rates differ more than twofold. For 30 minutes these are the 10 minutes and
//!   the 15-minute rates of OU-INS-003.
//! - A period of whole days allows a gap below two thirds of it and has no check of its halves,
//!   because every day has working hours and a night.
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
fn at152_flat_points_that_cover_less_than_the_period_are_not_idle() {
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
fn at152_short_window_rate_uses_only_the_last_thirty_minutes() {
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

const DAY: i64 = 24 * HOUR;
const WEEK: i64 = 7 * DAY;

// One point for each pair of minutes from the window start and used percent. The window starts at 0.
fn at_minutes(points: impl IntoIterator<Item = (i64, i64)>) -> Vec<PacePoint> {
    points
        .into_iter()
        .map(|(minute, used)| PacePoint {
            at_ms: minute * MINUTE,
            used_percent: u8::try_from(used).unwrap(),
        })
        .collect()
}

// A weekly window read once an hour up to its halfway point, 84 hours in and 84 hours left.
fn weekly(used: impl Fn(i64) -> i64) -> PaceInput {
    input(
        fixed(0, WEEK),
        at_minutes((0..=84).map(|hour| (hour * 60, used(hour)))),
    )
}

fn assert_not_available(pace: openusage_storage::pace::WindowPace, why: &str) {
    assert_eq!(pace.state, PaceState::NotAvailable, "{why}");
    assert_eq!(pace.projected_used_bp, None, "{why}");
}

#[test]
fn sc056_weekly_pace_uses_the_last_twenty_four_hours() {
    // 2 points an hour long ago, then half a point an hour over the last day.
    let pace = window_pace(&weekly(|h| {
        if h <= 15 {
            2 * h
        } else {
            30 + (h - 60).max(0) / 2
        }
    }));
    assert_eq!(pace.even_pace_bp, Some(5_000));
    assert_eq!(pace.rate_bp_per_hour, Some(50));
    assert_eq!(pace.actual_used_bp, Some(4_200));
    assert_eq!(pace.projected_used_bp, Some(8_400), "42% plus 0.5 x 84 h");
    assert_eq!(pace.state, PaceState::OnPace);
}

#[test]
fn sc056_weekly_fast_burn_and_exactly_one_hundred_percent() {
    let fast = window_pace(&weekly(|h| (h - 24).max(0)));
    assert_eq!(fast.rate_bp_per_hour, Some(100));
    assert_eq!(fast.projected_used_bp, Some(14_400));
    assert_eq!(fast.state, PaceState::FastBurn);
    // 58% plus half a point an hour for 84 hours.
    let even = window_pace(&weekly(|h| 46 + (h - 60).max(0) / 2));
    assert_eq!(even.projected_used_bp, Some(10_000));
    assert_eq!(even.state, PaceState::OnPace);
}

#[test]
fn sc056_weekly_reading_that_stands_still_for_hours_is_not_idle() {
    // One point every four hours. The value has not moved for three hours.
    let points = (0..=87).map(|h| (h * 60, h / 4));
    let pace = window_pace(&input(fixed(0, WEEK), at_minutes(points)));
    assert_eq!(pace.state, PaceState::OnPace);
    assert_eq!(pace.rate_bp_per_hour, Some(25));
    assert_eq!(pace.projected_used_bp, Some(4_125), "21% plus 0.25 x 81 h");
}

#[test]
fn sc056_one_rounded_weekly_step_is_not_a_fast_burn() {
    // The same slow use, read every five minutes, right after the value stepped up.
    let points = (0..=84 * 12).map(|k| (k * 5, k * 5 / 240));
    let pace = window_pace(&input(fixed(0, WEEK), at_minutes(points)));
    assert_eq!(pace.actual_used_bp, Some(2_100));
    assert_eq!(pace.rate_bp_per_hour, Some(25));
    assert_eq!(pace.projected_used_bp, Some(4_200));
    assert_eq!(pace.state, PaceState::OnPace);
}

#[test]
fn sc056_weekly_idle_needs_a_whole_flat_day() {
    let flat = window_pace(&weekly(|h| h.min(60) / 2));
    assert_eq!(flat.state, PaceState::Idle);
    assert_eq!(flat.projected_used_bp, None);
    let moved = window_pace(&weekly(|h| h.min(62) / 2));
    assert_eq!(moved.state, PaceState::OnPace, "one point in the last day");
}

#[test]
fn sc056_weekly_night_and_working_hours_are_one_period() {
    // A flat night for 12 hours, then one point an hour.
    let pace = window_pace(&weekly(|h| 30 + (h - 72).max(0)));
    assert_eq!(pace.rate_bp_per_hour, Some(50), "12 points in 24 hours");
    assert_eq!(pace.projected_used_bp, Some(8_400));
    assert_eq!(pace.state, PaceState::OnPace);
}

#[test]
fn sc056_weekly_pace_survives_a_computer_that_is_off_at_night() {
    // No readings for 14 hours. The meter is cumulative, so the total for the day is measured.
    let without = |used: fn(i64) -> i64, from: i64, to: i64| {
        let mut trace = weekly(used);
        trace
            .points
            .retain(|p| p.at_ms <= from * HOUR || p.at_ms >= to * HOUR);
        window_pace(&trace)
    };
    let moving = without(|h| 46 + (h - 60).max(0) / 2, 62, 76);
    assert_eq!(moving.rate_bp_per_hour, Some(50));
    assert_eq!(moving.projected_used_bp, Some(10_000));
    assert_eq!(moving.state, PaceState::OnPace);
    let flat = without(|_| 30, 62, 76);
    assert_eq!(flat.state, PaceState::Idle, "equal readings on both sides");
    // 16 hours is two thirds of the day.
    assert_not_available(without(|h| 46 + (h - 60).max(0) / 2, 62, 78), "moving");
    assert_not_available(without(|_| 30, 62, 78), "flat");
}

#[test]
fn sc056_weekly_readings_of_less_than_a_day_are_not_available() {
    for used in [|h: i64| h / 2, |_: i64| 10] {
        let points = at_minutes((0..=23).map(|h| (h * 60, used(h))));
        let pace = window_pace(&input(fixed(0, WEEK), points));
        assert_not_available(pace, "23 hours of readings");
        assert!(pace.even_pace_bp.is_some(), "the mark depends on time only");
    }
}

// A one-day window read every six minutes up to its halfway point. `used` takes minutes before then.
fn daily(used: impl Fn(i64) -> i64, gap: Option<(i64, i64)>) -> PaceInput {
    let readings = (0..=40)
        .rev()
        .map(|k| k * 6)
        .filter(|&back| gap.is_none_or(|(from, to)| back >= from || back <= to))
        .map(|back| (720 - back, used(back)));
    input(fixed(0, DAY), at_minutes(readings))
}

#[test]
fn sc056_one_day_window_uses_one_tenth_of_its_length() {
    // Six points in each 72-minute half, and nothing in the last 30 minutes.
    let used = |back: i64| match back {
        144.. => 20,
        72.. => 20 + (144 - back) / 12,
        30.. => 26 + (72 - back) / 7,
        _ => 32,
    };
    let pace = window_pace(&daily(used, None));
    assert_eq!(pace.rate_bp_per_hour, Some(500), "12 points in 144 minutes");
    assert_eq!(pace.projected_used_bp, Some(9_200), "32% plus 5 x 12 h");
    assert_eq!(pace.state, PaceState::OnPace);
    // One third of 144 minutes is 48 minutes.
    let short_gap = window_pace(&daily(used, Some((66, 24))));
    assert_eq!(short_gap.rate_bp_per_hour, Some(500), "a 42-minute gap");
    assert_not_available(window_pace(&daily(used, Some((66, 18)))), "a 48-minute gap");
}

#[test]
fn sc056_one_day_window_keeps_the_twofold_check_on_its_halves() {
    let used = |back: i64| match back {
        144.. => 20,
        72.. => 20 + (144 - back) / 36,
        _ => 22 + (72 - back) / 12,
    };
    assert_not_available(
        window_pace(&daily(used, None)),
        "2 points, then 6 points in the next half",
    );
}

#[test]
fn sc056_thirty_day_window_uses_three_days() {
    // Two days with a point every 160 minutes, then a flat day. 15 of 30 days are left.
    let points = (12 * 4..=15 * 4).map(|quarter| {
        let minute = quarter * 360;
        (minute, 2 + (minute - 12 * 1_440).min(2 * 1_440) / 160)
    });
    let pace = window_pace(&input(fixed(0, 30 * DAY), at_minutes(points)));
    assert_eq!(pace.rate_bp_per_hour, Some(25), "18 points in 72 hours");
    assert_eq!(pace.actual_used_bp, Some(2_000));
    assert_eq!(
        pace.projected_used_bp,
        Some(11_000),
        "20% plus 0.25 x 360 h"
    );
    assert_eq!(pace.state, PaceState::FastBurn);
}

// Steady use from an empty to a used window, with each value rounded down to a whole percent.
// After the first period, rounding alone must never change the answer.
#[test]
fn sc056_rounding_never_turns_steady_use_into_idle_or_the_wrong_side_of_one_hundred() {
    for (minutes, period, totals) in [
        (300_i64, 30_i64, [40_i64, 60, 80, 130, 160, 200]),
        (10_080, 1_440, [20, 50, 90, 115, 150, 250]),
    ] {
        for total in totals {
            let used = |minute: i64| total * minute / minutes;
            let mut checked = 0;
            for now in (period..minutes).step_by(5) {
                if used(now) >= 100 {
                    break;
                }
                let points = at_minutes((0..=now / 5).map(|k| (k * 5, used(k * 5))));
                let pace = window_pace(&input(fixed(0, minutes * MINUTE), points));
                let expected = if total > 100 {
                    PaceState::FastBurn
                } else {
                    PaceState::OnPace
                };
                assert_eq!(
                    pace.state, expected,
                    "{total}% over {minutes} minutes, read at minute {now}"
                );
                checked += 1;
            }
            assert!(checked > 10, "{total}% over {minutes} minutes");
        }
    }
}
