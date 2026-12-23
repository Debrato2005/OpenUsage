//! Slice 4 frozen tests. SC-056 items 1 to 3: OU-INS-001 to OU-INS-004, AT-121, AT-152.
//! Synthetic readings through the production storage API. Times are fixed.
//!
//! Two views read the same saved observations. Compare uses `window_pace_points` with the one
//! pace calculation. Left uses the `workbench` report. They must never contradict each other:
//! - Fast burn: Left gives a run-out time before the reset.
//! - On pace: Left says that the limit lasts until the reset.
//! - Idle or Not available: Left gives no prediction.
//!
//! SC-058, answer 2: the limit runs out if the pace or most qualified past windows say so. Past
//! windows never take a Fast burn away. They can add a warning to an On pace limit, and Compare then
//! shows Fast burn too. The journey `history-pace` in tests/native/roster.mjs checks that part.
//!
//! A pace that lasts has spare time after the reset. A past window counts for a warning only when it
//! ran out early enough to use up today's spare time. The range itself starts from the reset.
#[path = "support/insights.rs"]
mod insights;

use insights::{Account, MINUTE};
use openusage_storage::{ProfileProvider, pace::PaceState, workbench::Action};
use serde_json::{Value, json};

const FIVE_HOURS: i64 = 300;
const WEEK: i64 = 10_080;

fn account(minutes: i64) -> Account {
    let mut account = Account::new(minutes, ProfileProvider::Codex, "plus");
    account.first_window();
    account
}

/// One reading every `step` minutes from the window start, up to and including `last`.
fn every(step: i64, last: i64, used: impl Fn(i64) -> i64) -> Vec<(i64, i64)> {
    (0..=last / step)
        .map(|k| (k * step, used(k * step).min(100)))
        .collect()
}

fn assert_agreement(name: &str, account: &mut Account, expected: PaceState) -> Value {
    let pace = account.compare();
    let prediction = account.left(MINUTE)["prediction"].take();
    let (now, reset) = (account.now, account.reset());
    assert_eq!(pace.state, expected, "{name}: state");
    match expected {
        PaceState::FastBurn => {
            let first = prediction["at"].as_i64().or(prediction["low"].as_i64());
            let first = first.unwrap_or_else(|| panic!("{name}: no run-out time: {prediction}"));
            assert!(now < first && first < reset, "{name}: {prediction}");
            if prediction["kind"] == "pace" {
                let left = 10_000 - pace.actual_used_bp.unwrap();
                let hours = left as f64 / pace.rate_bp_per_hour.unwrap() as f64;
                let expected = now + (hours * 3_600_000.0) as i64;
                assert!(
                    (first - expected).abs() <= MINUTE,
                    "{name}: one pace gives one run-out time"
                );
            }
        }
        PaceState::OnPace => assert_eq!(prediction["kind"], "lasts", "{name}: {prediction}"),
        PaceState::Idle | PaceState::NotAvailable => {
            assert_eq!(prediction, Value::Null, "{name}")
        }
    }
    prediction
}

/// What Left shows for a limit that lasts at its measured pace.
fn on_pace_prediction(name: &str, account: &mut Account) -> Value {
    assert_eq!(account.compare().state, PaceState::OnPace, "{name}: pace");
    account.left(MINUTE)["prediction"].take()
}

#[test]
fn compare_and_left_agree_on_the_same_five_hour_readings() {
    let drop = |from: i64, to: i64, mut readings: Vec<(i64, i64)>| {
        readings.retain(|(minute, _)| *minute <= from || *minute >= to);
        readings
    };
    let steady = |m: i64| m * 2 / 5;
    for (name, readings, expected) in [
        ("fast", every(5, 150, steady), PaceState::FastBurn),
        ("slow", every(5, 150, |m| m / 10), PaceState::OnPace),
        ("exactly 100%", every(5, 150, |m| m / 3), PaceState::OnPace),
        ("flat", every(5, 150, |m| m.min(60)), PaceState::Idle),
        (
            "burst",
            every(5, 150, |m| 30 + (m - 135).max(0)),
            PaceState::NotAvailable,
        ),
        (
            "ten-minute gap",
            drop(130, 140, every(5, 150, steady)),
            PaceState::NotAvailable,
        ),
        (
            "twenty minutes of readings",
            every(5, 20, steady),
            PaceState::NotAvailable,
        ),
        // Readings that do not fall on the start or the middle of the period.
        (
            "seven-minute readings",
            every(7, 147, steady),
            PaceState::FastBurn,
        ),
        (
            "a reading four minutes after a scheduled one",
            [every(5, 150, steady), vec![(154, 61)]].concat(),
            PaceState::FastBurn,
        ),
    ] {
        let mut account = account(FIVE_HOURS);
        account.window(readings);
        assert_agreement(name, &mut account, expected);
    }
}

#[test]
fn compare_and_left_agree_on_the_same_weekly_readings() {
    let hours = |used: fn(i64) -> i64, off: Option<(i64, i64)>| {
        (0..=84)
            .filter(move |h| off.is_none_or(|(from, to)| *h <= from || *h >= to))
            .map(move |h| (h * 60, used(h)))
            .collect::<Vec<_>>()
    };
    let fast: fn(i64) -> i64 = |h| (h - 24).max(0);
    for (name, readings, expected) in [
        ("fast", hours(fast, None), PaceState::FastBurn),
        ("slow", hours(|h| h / 4, None), PaceState::OnPace),
        ("flat day", hours(|h| h.min(58), None), PaceState::Idle),
        (
            "computer off for 14 hours",
            hours(fast, Some((62, 76))),
            PaceState::FastBurn,
        ),
        (
            "computer off for 16 hours",
            hours(fast, Some((62, 78))),
            PaceState::NotAvailable,
        ),
    ] {
        let mut account = account(WEEK);
        account.window(readings);
        assert_agreement(name, &mut account, expected);
    }
}

#[test]
fn compare_and_left_agree_for_official_and_unofficial_accounts() {
    // OU-INS-001 names the person's accepted readings, without a limit to Official ones.
    for provider in [ProfileProvider::Claude, ProfileProvider::Glm] {
        let mut account = Account::new(FIVE_HOURS, provider, "pro");
        account.first_window();
        account.window(every(5, 150, |m| m * 2 / 5));
        assert_agreement(provider.as_str(), &mut account, PaceState::FastBurn);
    }
}

#[test]
fn a_window_without_a_confirmed_reset_has_the_same_prediction() {
    // No reset comes before an account's first window. A reset also stays unconfirmed when the
    // first reading after it is not lower. Compare shows a pace for these readings.
    let steady = |m: i64| 10 + m * 2 / 5;
    let mut first = Account::new(FIVE_HOURS, ProfileProvider::Codex, "plus");
    first.window(every(5, 150, steady));
    let prediction = assert_agreement("first window", &mut first, PaceState::FastBurn);
    // 70% used at 24 points an hour: out in 75 minutes.
    let run_out = first.now + 75 * MINUTE;
    assert_eq!(
        prediction,
        json!({ "kind": "pace", "at": run_out, "windows": 0 })
    );

    let mut week = Account::new(WEEK, ProfileProvider::Codex, "plus");
    week.window(every(60, 48 * 60, |m| m / 60));
    assert_agreement("first week", &mut week, PaceState::FastBurn);

    let mut slow = Account::new(FIVE_HOURS, ProfileProvider::Codex, "plus");
    slow.window(every(5, 150, |m| m / 10));
    let prediction = assert_agreement("slow first window", &mut slow, PaceState::OnPace);
    assert_eq!(prediction, json!({ "kind": "lasts", "windows": 0 }));

    let mut unconfirmed = account(FIVE_HOURS);
    unconfirmed.window(every(5, 295, |_| 5));
    unconfirmed.window(every(5, 150, steady));
    assert_agreement("unconfirmed reset", &mut unconfirmed, PaceState::FastBurn);
}

#[test]
fn weekly_pace_reads_a_whole_day_of_five_minute_readings() {
    // 26 hours at the automatic refresh interval: 313 readings, one point every 80 minutes.
    let mut account = account(WEEK);
    account.window(every(5, 26 * 60, |m| m / 80));
    assert_agreement("weekly", &mut account, PaceState::FastBurn);
    assert_eq!(account.compare().rate_bp_per_hour, Some(75), "18 in a day");
}

#[test]
fn a_reading_that_is_no_longer_current_has_no_prediction() {
    let mut account = account(FIVE_HOURS);
    account.window(every(5, 100, |m| m * 2 / 5));
    assert_eq!(account.left(MINUTE)["prediction"]["kind"], "pace");
    assert_eq!(account.left(10 * MINUTE)["prediction"], Value::Null);
}

/// `past` finished five-hour windows, then the current one up to 100 minutes.
fn five_hour_history(past: usize, used: impl Fn(i64) -> i64, now: impl Fn(i64) -> i64) -> Account {
    let mut account = account(FIVE_HOURS);
    for _ in 0..past {
        account.window(every(5, 295, &used));
    }
    account.window(every(5, 100, now));
    account
}

#[test]
fn ins002_range_needs_ten_windows_and_a_lower_error_than_the_pace_line() {
    // 40% used at 100 minutes at 24 points an hour: out in 150 minutes, before the reset.
    let steady = |m: i64| m * 2 / 5;
    // Earlier windows sped up after this point and ran out after another 100 minutes.
    let faster = |m: i64| {
        if m <= 100 {
            m * 2 / 5
        } else {
            40 + (m - 100) * 3 / 5
        }
    };
    let pace = |now: i64, windows: i64| json!({ "kind": "pace", "at": now + 150 * MINUTE, "windows": windows });

    let mut same = five_hour_history(12, steady, steady);
    let now = same.now;
    let prediction = assert_agreement("no better", &mut same, PaceState::FastBurn);
    assert_eq!(prediction, pace(now, 12), "the range is no better");

    let mut nine = five_hour_history(9, faster, steady);
    let now = nine.now;
    let prediction = assert_agreement("nine windows", &mut nine, PaceState::FastBurn);
    assert_eq!(prediction, pace(now, 9), "nine windows are not enough");
    assert_eq!(nine.left(10 * MINUTE)["prediction"], Value::Null, "stale");

    let mut twelve = five_hour_history(12, faster, steady);
    let end = twelve.now + 100 * MINUTE;
    let prediction = assert_agreement("twelve windows", &mut twelve, PaceState::FastBurn);
    assert_eq!(
        prediction,
        json!({ "kind": "range", "low": end, "high": end, "windows": 12 })
    );
}

/// Finished windows given as the use after 100 minutes and the minutes from there to the real
/// run-out, where 400 means that the window lasted. At 40% the pace line says that a window runs
/// out 150 minutes later, and at 30% that it lasts. The current window is at the same point.
fn run_outs(now: i64, past: impl IntoIterator<Item = (i64, i64)>) -> Account {
    let mut account = account(FIVE_HOURS);
    for (used, minutes) in past {
        account.window(every(5, 295, |m| {
            if m <= 100 {
                m * used / 100
            } else {
                used + (m - 100) * (100 - used) / minutes
            }
        }));
    }
    account.window(every(5, 100, |m| m * now / 100));
    account
}

fn ten_run_outs(used: i64, after: [i64; 10]) -> Account {
    run_outs(used, after.map(|minutes| (used, minutes)))
}

#[test]
fn ins002_ten_windows_give_the_tenth_to_ninetieth_percentile() {
    // The lowest and the highest value occur twice, so every percentile method gives them.
    let mut band = ten_run_outs(40, [100, 80, 120, 105, 90, 80, 110, 120, 95, 100]);
    let now = band.now;
    let prediction = assert_agreement("ten windows", &mut band, PaceState::FastBurn);
    assert_eq!(
        prediction,
        json!({ "kind": "range", "low": now + 80 * MINUTE, "high": now + 120 * MINUTE, "windows": 10 })
    );

    // Eight windows were 5 minutes off and two were 90 minutes off. The middle of 60 to 145
    // minutes is further from most of them than the pace line.
    let mut outliers = ten_run_outs(40, [145, 145, 60, 145, 145, 145, 60, 145, 145, 145]);
    let now = outliers.now;
    let prediction = assert_agreement("outliers", &mut outliers, PaceState::FastBurn);
    assert_eq!(
        prediction,
        json!({ "kind": "pace", "at": now + 150 * MINUTE, "windows": 10 })
    );
}

#[test]
fn late_run_outs_leave_the_pace_in_charge() {
    // Two of the ten windows lasted, so the later end of the range is the reset.
    let after = [190, 160, 400, 170, 180, 160, 400, 170, 190, 180];
    let mut fast_burn = ten_run_outs(40, after);
    let now = fast_burn.now;
    let prediction = assert_agreement("fast burn", &mut fast_burn, PaceState::FastBurn);
    assert_eq!(
        prediction,
        json!({ "kind": "pace", "at": now + 150 * MINUTE, "windows": 10 })
    );

    // At 30% the pace has 33 minutes to spare. Eight windows ran out before the reset, but only two
    // of them by more than that.
    let mut on_pace = ten_run_outs(30, after);
    assert_eq!(
        on_pace_prediction("on pace", &mut on_pace),
        json!({ "kind": "lasts", "windows": 10 })
    );
}

#[test]
fn past_windows_add_a_warning_and_never_remove_one() {
    // 90% projected. Earlier windows sped up at this point and ran out before the reset.
    let slow = |m: i64| m * 3 / 10;
    let sped_up = |m: i64| {
        if m <= 100 {
            m * 3 / 10
        } else {
            30 + (m - 100) * 3 / 5
        }
    };
    let mut on_pace = five_hour_history(12, sped_up, slow);
    let run_out = on_pace.now + 120 * MINUTE;
    assert_eq!(
        on_pace_prediction("on pace", &mut on_pace),
        json!({ "kind": "range", "low": run_out, "high": run_out, "windows": 12 })
    );

    // 120% projected. Earlier windows slowed down at this point and lasted.
    let fast = |m: i64| m * 2 / 5;
    let slowed = |m: i64| {
        if m <= 100 {
            m * 2 / 5
        } else {
            40 + (m - 100) / 10
        }
    };
    let mut fast_burn = five_hour_history(12, slowed, fast);
    let now = fast_burn.now;
    let prediction = assert_agreement("fast burn", &mut fast_burn, PaceState::FastBurn);
    assert_eq!(
        prediction,
        json!({ "kind": "pace", "at": now + 150 * MINUTE, "windows": 12 })
    );
}

#[test]
fn a_warning_needs_more_than_half_of_the_past_windows() {
    // Twenty windows whose range beats the pace line. Ten or eleven ran out after a pace that lasted.
    // The last two had a Fast burn at this point.
    let history = |ran_out: usize, fast: (i64, i64)| {
        let past = [(30, 100); 2]
            .into_iter()
            .chain([(30, 160)].into_iter().cycle().take(ran_out - 2))
            .chain([(30, 400)].into_iter().cycle().take(18 - ran_out))
            .chain([fast; 2]);
        run_outs(30, past)
    };
    let mut tie = history(10, (40, 400));
    assert_eq!(
        on_pace_prediction("tie", &mut tie),
        json!({ "kind": "lasts", "windows": 20 })
    );
    // The last two now ran out too, 45 minutes later than their pace said. Today's pace reaches the
    // reset, so the same error does not make it run out: twelve windows ran out and ten warn.
    let mut later = history(10, (40, 195));
    assert_eq!(
        on_pace_prediction("later than their pace", &mut later),
        json!({ "kind": "lasts", "windows": 20 })
    );
    let mut most = history(11, (40, 400));
    let now = most.now;
    assert_eq!(
        on_pace_prediction("eleven of twenty", &mut most),
        json!({ "kind": "range", "low": now + 100 * MINUTE, "high": null, "windows": 20 })
    );
}

#[test]
fn a_history_that_has_not_qualified_adds_no_warning() {
    // Every window ran out after 100 minutes, but nine are not enough.
    let mut nine = run_outs(30, [(30, 100); 9]);
    assert_eq!(
        on_pace_prediction("nine windows", &mut nine),
        json!({ "kind": "lasts", "windows": 9 })
    );
    // Eight windows ran out 40 minutes before the reset and two 150 minutes before it. The middle of
    // the range is further from most of them than the pace line.
    let mut outliers = ten_run_outs(30, [160, 160, 50, 160, 160, 160, 50, 160, 160, 160]);
    assert_eq!(
        on_pace_prediction("outliers", &mut outliers),
        json!({ "kind": "lasts", "windows": 10 })
    );
}

#[test]
fn heavier_past_windows_add_no_warning_to_a_light_one() {
    // Every past window was at 30% here and ran out 100 minutes later. With the same use today that
    // is a warning. With half of it, the pace has hours to spare.
    let past = [(30, 100); 10];
    let mut usual = run_outs(30, past);
    let run_out = usual.now + 100 * MINUTE;
    assert_eq!(
        on_pace_prediction("usual", &mut usual),
        json!({ "kind": "range", "low": run_out, "high": run_out, "windows": 10 })
    );
    let mut light = run_outs(15, past);
    assert_eq!(
        on_pace_prediction("light", &mut light),
        json!({ "kind": "lasts", "windows": 10 })
    );
}

#[test]
fn past_windows_add_no_warning_without_a_measured_use() {
    let steady: fn(i64) -> i64 = |m| m * 3 / 10;
    let flat: fn(i64) -> i64 = |m| (m * 3 / 10).min(20);
    let burst: fn(i64) -> i64 = |m| 15 + (m - 85).max(0);
    for (name, used, state, kind) in [
        ("steady", steady, PaceState::OnPace, json!("range")),
        ("flat", flat, PaceState::Idle, Value::Null),
        ("burst", burst, PaceState::NotAvailable, Value::Null),
    ] {
        let mut account = five_hour_history(10, |m| m * 3 / 10 + (m - 100).max(0) * 2 / 5, used);
        assert_eq!(account.compare().state, state, "{name}: pace");
        assert_eq!(account.left(MINUTE)["prediction"]["kind"], kind, "{name}");
    }
}

#[test]
fn a_late_speed_up_in_earlier_windows_warns_while_the_pace_still_lasts() {
    // 45% used halfway at 18 points an hour: 90% at the reset. Every earlier window was the same
    // until 60% after 200 minutes, then sped up and ran out 240 to 270 minutes after its start.
    let steady = |m: i64| m * 3 / 10;
    let mut account = account(FIVE_HOURS);
    for run_out in [250, 240, 270, 260, 245, 240, 265, 270, 255, 250] {
        account.window(every(5, 295, |m| {
            if m <= 200 {
                steady(m)
            } else {
                60 + (m - 200) * 40 / (run_out - 200)
            }
        }));
    }
    account.window(every(5, 150, steady));
    let now = account.now;
    assert_eq!(
        on_pace_prediction("halfway", &mut account),
        json!({ "kind": "range", "low": now + 90 * MINUTE, "high": now + 120 * MINUTE, "windows": 10 })
    );
}

#[test]
fn ins002_weekly_range_uses_weekly_pace_in_past_windows() {
    // 63% used halfway at 0.75 points an hour: out in 49 hours. Earlier weeks doubled their
    // pace at this point and ran out after about 27 hours. Readings are three hours apart.
    let steady = |m: i64| m * 3 / 240;
    let doubled = |m: i64| {
        if m <= 5_040 {
            m * 3 / 240
        } else {
            63 + (m - 5_040) * 3 / 120
        }
    };
    let mut account = account(WEEK);
    for _ in 0..11 {
        account.window(every(180, WEEK - 180, doubled));
    }
    account.window(every(180, 5_040, steady));
    let prediction = assert_agreement("weekly", &mut account, PaceState::FastBurn);
    assert_eq!(prediction["kind"], "range", "{prediction}");
    assert_eq!(prediction["windows"], 11);
    for end in ["low", "high"] {
        let hours = (prediction[end].as_i64().unwrap() - account.now) / (60 * MINUTE);
        assert!((25..=28).contains(&hours), "{end} after {hours} hours");
    }
}

/// `past` finished windows that hold 38% to 42% used at 95 and 100 minutes. The current window
/// has the given values at the same two points.
fn ghosts(past: i64, before: i64, now: i64) -> Account {
    let mut account = account(FIVE_HOURS);
    for n in 0..past {
        let used = 38 + n % 5;
        account.window([(0, 0), (95, used), (100, used), (295, 80)]);
    }
    account.window([(0, 0), (95, before), (100, now)]);
    account
}

#[test]
fn ins004_usual_value_shows_by_default_after_five_windows() {
    let mut four = ghosts(4, 40, 40);
    assert_eq!(four.left(0)["ghost"]["usualTwice"], Value::Null);
    let mut five = ghosts(5, 40, 50);
    let ghost = five.left(0)["ghost"].take();
    assert_eq!(ghost["usualTwice"], 120, "60% left is usual");
    assert_eq!(ghost["differenceTwice"], -20, "10 points less left");
}

#[test]
fn ins004_unusual_needs_ten_windows_and_two_readings_on_the_same_side() {
    for (past, before, now, expected) in [
        (5, 70, 75, Value::Null),
        (9, 70, 75, Value::Null),
        (10, 70, 75, json!("below")),
        (10, 10, 10, json!("above")),
        (10, 40, 75, Value::Null),
        (10, 70, 70, json!("below")),
        // Both readings are outside, on different sides.
        (10, 10, 75, Value::Null),
        (10, 40, 41, Value::Null),
        // Exactly on an end of the usual range, twice, is still inside it.
        (10, 42, 42, Value::Null),
        (10, 38, 38, Value::Null),
    ] {
        let ghost = ghosts(past, before, now).left(0)["ghost"].take();
        assert_ne!(ghost["usualTwice"], Value::Null);
        assert_eq!(
            ghost["unusual"], expected,
            "{past} windows, {before}% then {now}% used"
        );
    }
}

#[test]
fn ins004_each_reading_compares_with_the_usual_values_at_its_own_time() {
    // Usual use is 28% to 32% after 95 minutes and 38% to 42% after 100.
    let unusual = |before: i64, now: i64| {
        let mut account = account(FIVE_HOURS);
        for n in 0..10 {
            let used = 28 + n % 5;
            account.window([(0, 0), (95, used), (100, used + 10), (295, 80)]);
        }
        account.window([(0, 0), (95, before), (100, now)]);
        account.left(0)["ghost"]["unusual"].take()
    };
    assert_eq!(unusual(35, 45), "below");
    assert_eq!(unusual(32, 42), Value::Null, "on the moving end");
    assert_eq!(unusual(28, 38), Value::Null, "on the other moving end");
}

#[test]
fn ins004_a_window_without_a_confirmed_reset_is_not_history() {
    let mut account = account(FIVE_HOURS);
    for n in 0..9 {
        let used = 38 + n % 5;
        account.window([(0, 0), (95, used), (100, used), (295, 80)]);
    }
    // Use does not fall between these two, so the reset between them stays unconfirmed.
    account.window([(0, 0), (95, 38), (100, 38), (295, 40)]);
    account.window([(0, 40), (95, 40), (100, 40), (295, 80)]);
    account.window([(0, 0), (95, 70), (100, 75)]);
    let ghost = account.left(0)["ghost"].take();
    assert_eq!(ghost["matches"].as_array().unwrap().len(), 9);
    assert_eq!(ghost["unusual"], Value::Null);
}

#[test]
fn ins004_comparison_uses_more_than_nine_windows() {
    let ghost = ghosts(12, 40, 40).left(0)["ghost"].take();
    assert_eq!(ghost["matches"].as_array().unwrap().len(), 12);
    // Eight older windows at 20% used and five recent ones at 60%: the older ones decide.
    let mut account = account(FIVE_HOURS);
    for used in [20, 20, 20, 20, 20, 20, 20, 20, 60, 60, 60, 60, 60] {
        account.window([(0, 0), (100, used), (295, 80)]);
    }
    account.window([(0, 0), (100, 20)]);
    let ghost = account.left(0)["ghost"].take();
    assert_eq!(ghost["matches"].as_array().unwrap().len(), 13);
    assert_eq!(ghost["usualTwice"], 160);
}

#[test]
fn ghost_and_weather_are_separate_choices() {
    let mut account = ghosts(10, 70, 75);
    let choices = |account: &mut Account| {
        let window = account.left(0);
        window["ghost"] != Value::Null
    };
    assert!(choices(&mut account), "Ghost Mode is on by default");
    account.set(Action::Weather { enabled: true });
    account.set(Action::Ghost { enabled: false });
    assert!(
        !choices(&mut account),
        "Weather does not bring the marker back"
    );
    account.set(Action::Weather { enabled: false });
    account.set(Action::Ghost { enabled: true });
    assert!(choices(&mut account), "leaving Weather keeps the marker");
}
