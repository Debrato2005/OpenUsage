use super::*;
use crate::workbench::{Action, Query, Window};
use crate::{
    ResetAlertPreferences, SubscriptionInput, SubscriptionInterval, ThresholdAlertPreferences,
};

fn now(n: u32) -> String {
    format!("2026-10-18T12:00:{n:02}.000Z")
}
fn key(secondary: bool) -> Window {
    Window {
        limit_id: "codex".into(),
        role: if secondary { "secondary" } else { "primary" }.into(),
        minutes: if secondary { 10080 } else { 300 },
    }
}
fn pair(storage: &mut Storage, original: &QuotaReading, n: u32, used: [u8; 2]) {
    let mut reading = original.clone();
    let t = TIME.parse::<jiff::Timestamp>().unwrap().as_second();
    reading.run_id = id(100 + n);
    reading.observed_at_utc = now(n);
    reading.completed_at_utc = now(n);
    reading.source_kind = ActivitySourceKind::OfficialArtifact;
    reading.identity_evidence.plan = Some("Test plan".into());
    let window = |i: usize, end: u32| {
        Some(QuotaWindow {
            used_percent: used[i],
            window_duration_mins: Some(if i == 0 { 300 } else { 10080 }),
            resets_at_unix: Some(
                t + if n == 0 {
                    0
                } else if n < end {
                    end as i64
                } else {
                    1000
                },
            ),
        })
    };
    reading.limits[0].primary = window(0, 10);
    reading.limits[0].secondary = window(1, 20);
    let binding = (n == 0).then(|| association(&reading, None));
    storage
        .accept_live_quota(
            crate::reading_evidence::fixture_quota(reading),
            binding,
            &now(n),
        )
        .unwrap();
}
fn setup(threshold: bool) -> (tempfile::TempDir, Storage, QuotaReading) {
    let (dir, mut s, q) = fixture();
    s.save_alert_preferences(
        &ResetAlertPreferences {
            quiet_enabled: false,
            ..Default::default()
        },
        &ThresholdAlertPreferences {
            enabled: threshold,
            profile_overrides: vec![],
        },
    )
    .unwrap();
    pair(&mut s, &q, 0, [100, 100]);
    pair(&mut s, &q, 1, [58, 92]);
    for (second, value) in [(false, 20), (true, 10)] {
        s.change_workbench(
            &id(1),
            Action::Reserve {
                run_id: id(101),
                window: key(second),
                reserve: Some(value),
                alerts: true,
            },
            &now(2),
            true,
        )
        .unwrap();
    }
    (dir, s, q)
}
fn report(s: &mut Storage, n: u32) -> crate::workbench::Report {
    let time = TIME.parse::<jiff::Timestamp>().unwrap().as_millisecond();
    s.workbench(
        &Query {
            profile_id: id(1),
            from: time,
            to: time + 60000,
            minutes: 30,
        },
        &now(n),
        true,
    )
    .unwrap()
}

#[test]
fn margins_combined_threshold_and_persistent_watch() {
    let (dir, mut s, q) = setup(true);
    let r = report(&mut s, 2);
    assert_eq!(
        r.windows.iter().map(|w| w.margin).collect::<Vec<_>>(),
        [Some(22), Some(-2)]
    );
    assert!(r.events.is_empty());
    pair(&mut s, &q, 3, [80, 93]);
    pair(&mut s, &q, 4, [85, 93]);
    let e = report(&mut s, 5).events;
    assert_eq!(e.len(), 1);
    assert_eq!(e[0].state, "combined");
    s.change_workbench(
        &id(1),
        Action::Watch {
            run_id: id(104),
            windows: vec![key(false), key(true)],
        },
        &now(5),
        true,
    )
    .unwrap();
    let live = [id(1)];
    assert!(s.claim_workbench(&now(10), &live).unwrap().is_none());
    pair(&mut s, &q, 11, [30, 94]);
    assert!(s.claim_workbench(&now(12), &live).unwrap().is_none());
    let backup = s.backup_snapshot().unwrap();
    crate::validate_backup_snapshot(&backup.bytes, backup.schema_version).unwrap();
    drop(s);
    let mut s = Storage::open(&dir.path().join("quota.db"), &KEY).unwrap();
    pair(&mut s, &q, 21, [32, 3]);
    assert!(s.claim_workbench(&now(22), &[]).unwrap().is_none());
    let delivery = s.claim_workbench(&now(22), &live).unwrap().unwrap();
    assert_eq!(delivery.kind, "recovered");
    s.finish_workbench(&delivery.id, true).unwrap();
    assert!(s.claim_workbench(&now(23), &live).unwrap().is_none());
    assert!(report(&mut s, 23).windows.iter().all(|w| !w.watched));
}
#[test]
fn quiet_watch_cancel_and_rule_edits_never_rearm() {
    let (_dir, mut s, q) = setup(false);
    let mut quiet = s.load_reset_alert_preferences().unwrap();
    quiet.quiet_enabled = true;
    quiet.quiet_hours.time_zone = "UTC".into();
    quiet.quiet_hours.start_minute = 0;
    quiet.quiet_hours.end_minute = 1320;
    s.save_reset_alert_preferences(&quiet).unwrap();
    pair(&mut s, &q, 3, [80, 93]);
    let live = [id(1)];
    assert!(s.claim_workbench(&now(4), &live).unwrap().is_none());
    let warning = report(&mut s, 4).events.remove(0);
    assert_eq!(warning.state, "queued");
    s.change_workbench(&id(1), Action::Dismiss { id: warning.id }, &now(4), true)
        .unwrap();
    s.change_workbench(
        &id(1),
        Action::Watch {
            run_id: id(103),
            windows: vec![key(false)],
        },
        &now(5),
        true,
    )
    .unwrap();
    pair(&mut s, &q, 11, [30, 94]);
    assert!(s.claim_workbench(&now(12), &live).unwrap().is_none());
    s.change_workbench(&id(1), Action::CancelWatch, &now(13), true)
        .unwrap();
    quiet.quiet_enabled = false;
    s.save_reset_alert_preferences(&quiet).unwrap();
    assert!(s.claim_workbench(&now(14), &live).unwrap().is_none());
    let change = |value| Action::Reserve {
        run_id: id(111),
        window: key(false),
        reserve: Some(value),
        alerts: true,
    };
    assert!(
        s.change_workbench(&id(1), change(100), &now(15), true)
            .is_err()
    );
    assert!(
        s.change_workbench(&id(1), change(51), &now(15), false)
            .is_err()
    );
    s.change_workbench(&id(1), change(71), &now(15), true)
        .unwrap();
    pair(&mut s, &q, 16, [31, 94]);
    assert!(s.claim_workbench(&now(17), &live).unwrap().is_none());
    assert_eq!(report(&mut s, 17).events.len(), 1);
}
#[test]
fn reminder_and_bookmark_survive_restart_without_repeating() {
    let (dir, mut s, _q) = setup(false);
    s.set_time_zone("UTC").unwrap();
    s.create_subscription(
        &id(1),
        &id(80),
        &id(81),
        SubscriptionInput {
            plan: "Test".to_owned(),
            tier: None,
            currency: "USD".into(),
            price: Some("12.00".into()),
            interval_unit: Some(SubscriptionInterval::Month),
            interval_count: Some(1),
            start_date: Some("2026-09-19".into()),
            renewal_date: Some("2026-10-19".into()),
            end_date: None,
            cancellation_date: None,
            auto_renew: Some(true),
        },
        &now(1),
    )
    .unwrap();
    assert!(s.claim_workbench(&now(2), &[]).unwrap().is_none());
    s.change_workbench(&id(1), Action::Start { binding_id: id(3) }, &now(2), true)
        .unwrap();
    s.change_workbench(&id(1), Action::Renewal { enabled: true }, &now(2), true)
        .unwrap();
    let event = s.claim_workbench(&now(3), &[]).unwrap().unwrap();
    assert_eq!(event.kind, "renewal");
    drop(s);
    let mut s = Storage::open(&dir.path().join("quota.db"), &KEY).unwrap();
    assert!(s.claim_workbench(&now(4), &[]).unwrap().is_none());
    let block = report(&mut s, 4).blocks.remove(0);
    assert!(block.end.is_none());
    s.change_workbench(
        &id(1),
        Action::End {
            id: block.id.clone(),
        },
        &now(5),
        true,
    )
    .unwrap();
    assert_eq!(report(&mut s, 5).blocks[0].end, Some(block.start + 3000));
    s.change_workbench(&id(1), Action::Delete { id: block.id }, &now(6), true)
        .unwrap();
    assert!(report(&mut s, 6).blocks.is_empty());
}
