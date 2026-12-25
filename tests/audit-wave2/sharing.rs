use super::*;
use openusage_storage::{LocalUsageRow, LocalUsageScan, LogConsent, Storage};
use std::os::unix::fs::PermissionsExt;

#[test]
fn preview_keeps_reported_zero_but_counts_only_positive_dates() {
    preview_case(true);
}

#[test]
fn zero_only_preview() {
    preview_case(false);
}

fn preview_case(mixed: bool) {
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut db = Storage::create(&dir.path().join("openusage.db"), &[42; 32]).unwrap();
    let now = "2026-12-19T12:00:00.000Z";
    db.set_time_zone("UTC").unwrap();
    let source = db
        .set_log_source(
            "claude",
            dir.path().join("logs").to_str().unwrap(),
            LogConsent::Granted,
            now,
        )
        .unwrap();
    let row = |day: &str, total| LocalUsageRow {
        local_date: day.into(),
        tool: "claude".into(),
        model: "claude-sonnet".into(),
        input_tokens: total,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        total_tokens: total,
        estimated_value_usd_micros: None,
    };
    let rows = [row("2026-12-18", 0), row("2026-12-19", 15)];
    db.save_local_usage_scan(&LocalUsageScan {
        log_source_ids: &[source.id],
        scanner_version: "20.0.48",
        time_zone: "UTC",
        since: None,
        scanned_at_utc: now,
        rows: &rows[..if mixed { 2 } else { 1 }],
    })
    .unwrap();
    drop(db);
    let service = WorkspaceService::start(Default::default(), false);
    let mut ws = crate::workspace::Workspace::new(dir.path().to_owned()).unwrap();
    assert_eq!(
        ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new([42; 32]))))
            .storage,
        crate::workspace::StorageState::Ready
    );
    *service.0.lock().unwrap() = Some(ws);
    let preview = build_preview(
        &service,
        "82000000-0000-4000-8000-000000000001",
        "synthetic",
    )
    .unwrap();
    assert!(service.quit());
    assert_eq!(preview.window_end.as_deref(), Some("2026-12-19"));
    assert_eq!(preview.total_tokens, if mixed { "15" } else { "0" });
    let days = preview.days.unwrap();
    assert_eq!(
        days.iter()
            .map(|d| (d.date.as_str(), d.total_tokens.as_str()))
            .collect::<Vec<_>>(),
        &[("2026-12-18", "0"), ("2026-12-19", "15")][..if mixed { 2 } else { 1 }]
    );
    assert_eq!(preview.active_days, if mixed { "1" } else { "0" });
}
