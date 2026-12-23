use super::*;
use crate::{CURRENT_SCHEMA_VERSION, backup_validation::validate_connection};

const NOW: &str = "2026-11-07T08:00:00.000Z";
const LATER: &str = "2026-11-07T09:00:00.000Z";
const CLAUDE_HOME: &str = "/home/synthetic/.claude";
const CODEX_HOME: &str = "/home/synthetic/.codex";
const KEY: [u8; 32] = [51; 32];

fn row(date: &str, tool: &str, model: &str, input: u64, value: Option<u64>) -> LocalUsageRow {
    LocalUsageRow {
        local_date: date.into(),
        tool: tool.into(),
        model: model.into(),
        input_tokens: input,
        output_tokens: 5,
        cache_write_tokens: 2,
        cache_read_tokens: 1,
        total_tokens: input + 8,
        estimated_value_usd_micros: value,
    }
}

fn scan<'a>(
    sources: &'a [String],
    zone: &'a str,
    since: Option<&'a str>,
    rows: &'a [LocalUsageRow],
) -> LocalUsageScan<'a> {
    LocalUsageScan {
        log_source_ids: sources,
        scanner_version: "20.0.48",
        time_zone: zone,
        since,
        scanned_at_utc: LATER,
        rows,
    }
}

fn setup() -> (tempfile::TempDir, Storage, String, String) {
    let dir = crate::tests::private_directory();
    let mut storage = Storage::create(&dir.path().join("logs.db"), &KEY).unwrap();
    let claude = storage
        .set_log_source("claude", CLAUDE_HOME, LogConsent::Granted, NOW)
        .unwrap()
        .id;
    let codex = storage
        .set_log_source("codex", CODEX_HOME, LogConsent::Granted, NOW)
        .unwrap()
        .id;
    (dir, storage, claude, codex)
}

fn totals(storage: &Storage) -> Vec<(String, String, u64, Option<u64>, LocalUsageCoverage)> {
    storage
        .local_usage_days("2026-01-01", "2026-12-31")
        .unwrap()
        .into_iter()
        .map(|d| {
            (
                d.counts.local_date,
                d.counts.tool,
                d.counts.total_tokens,
                d.counts.estimated_value_usd_micros,
                d.coverage,
            )
        })
        .collect()
}

fn differences(storage: &Storage) -> Vec<(String, u64, u64)> {
    storage
        .local_usage_differences("2026-01-01", "2026-12-31")
        .unwrap()
        .into_iter()
        .map(|d| (d.local_date, d.saved_total_tokens, d.new_total_tokens))
        .collect()
}

#[test]
fn consent_and_the_pinned_zone_gate_every_scan() {
    let (_dir, mut storage, claude, codex) = setup();
    let rows = [row("2026-11-05", "claude", "claude-sonnet-4", 10, Some(30))];
    let unknown = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa".to_string()];
    assert_eq!(
        storage.save_local_usage_scan(&scan(&unknown, "Asia/Kolkata", None, &rows)),
        Err(LocalLogError::NotConsented)
    );
    let only_claude = [claude.clone()];
    // The first saved scan pins the zone. A later display zone cannot move saved days (AT-68).
    storage
        .save_local_usage_scan(&scan(&only_claude, "Asia/Kolkata", None, &rows))
        .unwrap();
    assert_eq!(
        storage.save_local_usage_scan(&scan(&only_claude, "UTC", None, &rows)),
        Err(LocalLogError::TimeZoneMismatch)
    );
    // A row needs a consented source of its own tool in the same run.
    let codex_row = [row("2026-11-05", "codex", "gpt-5-codex", 1, None)];
    assert_eq!(
        storage.save_local_usage_scan(&scan(&only_claude, "Asia/Kolkata", None, &codex_row)),
        Err(LocalLogError::InvalidInput)
    );
    // Withdrawn consent stops scans and keeps saved totals. Granting again keeps the source and its zone.
    storage
        .set_log_source("claude", CLAUDE_HOME, LogConsent::Withdrawn, LATER)
        .unwrap();
    assert_eq!(
        storage.save_local_usage_scan(&scan(&only_claude, "Asia/Kolkata", None, &rows)),
        Err(LocalLogError::NotConsented)
    );
    assert_eq!(totals(&storage).len(), 1);
    let granted = storage
        .set_log_source("claude", CLAUDE_HOME, LogConsent::Granted, LATER)
        .unwrap();
    assert_eq!(
        (granted.id.as_str(), granted.time_zone.as_deref()),
        (claude.as_str(), Some("Asia/Kolkata"))
    );
    assert_eq!(
        storage
            .log_sources()
            .unwrap()
            .iter()
            .map(|s| (s.tool.as_str(), s.time_zone.as_deref()))
            .collect::<Vec<_>>(),
        [("claude", Some("Asia/Kolkata")), ("codex", None)]
    );
    // Two sources of one tool cannot share a run.
    let second = storage
        .set_log_source("codex", "/srv/other/.codex", LogConsent::Granted, NOW)
        .unwrap()
        .id;
    assert_eq!(
        storage.save_local_usage_scan(&scan(&[codex, second], "UTC", None, &[])),
        Err(LocalLogError::InvalidInput)
    );
    for folder in [
        "",
        "relative/.claude",
        "/a/../b",
        "/a/./b",
        "/a/",
        "/a//b",
        "/a/\nb",
    ] {
        assert_eq!(
            storage.set_log_source("claude", folder, LogConsent::Granted, NOW),
            Err(LocalLogError::InvalidInput),
            "{folder:?}"
        );
    }
    assert_eq!(
        storage.set_log_source("Claude Code", CLAUDE_HOME, LogConsent::Granted, NOW),
        Err(LocalLogError::InvalidInput)
    );
}

#[test]
fn a_scan_raises_a_total_but_never_lowers_it_and_saves_the_difference() {
    let (dir, mut storage, claude, codex) = setup();
    let both = [claude.clone(), codex.clone()];
    let first = [
        row("2026-11-05", "claude", "claude-sonnet-4", 142, Some(900)),
        row("2026-11-06", "claude", "claude-sonnet-4", 32, Some(200)),
        row("2026-11-05", "codex", "gpt-5-codex", 42, None),
    ];
    assert_eq!(
        storage
            .save_local_usage_scan(&scan(&both, "UTC", None, &first))
            .unwrap(),
        LocalUsageScanSummary {
            inserted: 3,
            ..Default::default()
        }
    );
    let saved = totals(&storage);
    // The same logs give the same totals (AT-66).
    assert_eq!(
        storage
            .save_local_usage_scan(&scan(&both, "UTC", None, &first))
            .unwrap(),
        LocalUsageScanSummary {
            unchanged: 3,
            ..Default::default()
        }
    );
    assert_eq!(totals(&storage), saved);
    // Part of the 5 November Claude log and all of 6 November are deleted; the Codex day grew (AT-67).
    let second = [
        row("2026-11-05", "claude", "claude-sonnet-4", 72, Some(400)),
        row("2026-11-05", "codex", "gpt-5-codex", 62, None),
    ];
    let expected = LocalUsageScanSummary {
        raised: 1,
        kept_higher: 2,
        ..Default::default()
    };
    assert_eq!(
        storage
            .save_local_usage_scan(&scan(&both, "UTC", None, &second))
            .unwrap(),
        expected
    );
    let gone = LocalUsageCoverage::LogsGone;
    let complete = LocalUsageCoverage::Complete;
    let after = vec![
        ("2026-11-05".into(), "claude".into(), 150, Some(900), gone),
        ("2026-11-05".into(), "codex".into(), 70, None, complete),
        ("2026-11-06".into(), "claude".into(), 40, Some(200), gone),
    ];
    assert_eq!(totals(&storage), after);
    let saved_differences = vec![("2026-11-05".into(), 150, 80), ("2026-11-06".into(), 40, 0)];
    assert_eq!(differences(&storage), saved_differences);
    // A repeated lower scan saves no second copy.
    let expected = LocalUsageScanSummary {
        unchanged: 1,
        kept_higher: 2,
        ..Default::default()
    };
    assert_eq!(
        storage
            .save_local_usage_scan(&scan(&both, "UTC", None, &second))
            .unwrap(),
        expected
    );
    assert_eq!(differences(&storage), saved_differences);
    // A scan from 6 November does not judge earlier days.
    assert_eq!(
        storage
            .save_local_usage_scan(&scan(
                std::slice::from_ref(&codex),
                "UTC",
                Some("2026-11-06"),
                &[]
            ))
            .unwrap(),
        LocalUsageScanSummary::default()
    );
    assert_eq!(totals(&storage), after);
    // New usage above the saved total raises it and clears the mark.
    let raised = [row(
        "2026-11-05",
        "claude",
        "claude-sonnet-4",
        192,
        Some(1200),
    )];
    storage
        .save_local_usage_scan(&scan(&[claude], "UTC", Some("2026-11-05"), &raised))
        .unwrap();
    assert_eq!(
        totals(&storage)[0],
        (
            "2026-11-05".into(),
            "claude".into(),
            200,
            Some(1200),
            complete
        )
    );
    let before = (totals(&storage), differences(&storage));
    drop(storage);
    let storage = Storage::open(&dir.path().join("logs.db"), &KEY).unwrap();
    assert_eq!((totals(&storage), differences(&storage)), before);
    validate_connection(&storage.connection, CURRENT_SCHEMA_VERSION).unwrap();
}

#[test]
fn backup_checkpoint_restore_and_export_keep_local_usage() {
    let (dir, mut source, claude, codex) = setup();
    let both = [claude, codex];
    let first = [
        row("2026-11-05", "claude", "claude-sonnet-4", 142, Some(900)),
        row("2026-11-05", "codex", "unknown-model", 42, None),
    ];
    source
        .save_local_usage_scan(&scan(&both, "UTC", None, &first))
        .unwrap();
    source
        .save_local_usage_scan(&scan(&both, "UTC", None, &first[1..]))
        .unwrap();
    let expected = (
        totals(&source),
        differences(&source),
        source.log_sources().unwrap(),
    );
    // An unknown model keeps its tokens and has no estimate (AT-69).
    assert_eq!(expected.0[1].2, 50);
    assert_eq!(expected.0[1].3, None);
    let snapshot = source.backup_snapshot().unwrap();
    crate::validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();
    let checkpoint = dir.path().join("checkpoint.db");
    source.create_encrypted_checkpoint(&checkpoint).unwrap();
    let reopened = Storage::open(&checkpoint, &KEY).unwrap();
    assert_eq!(
        (
            totals(&reopened),
            differences(&reopened),
            reopened.log_sources().unwrap()
        ),
        expected
    );
    // Restore replaces the target's own local usage with the backup's.
    let (_target_dir, mut target, target_claude, _) = setup();
    target
        .save_local_usage_scan(&scan(
            &[target_claude],
            "UTC",
            None,
            &[row("2026-10-01", "claude", "m", 1, None)],
        ))
        .unwrap();
    let revision = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &[])
        .unwrap();
    assert_eq!(
        (
            totals(&target),
            differences(&target),
            target.log_sources().unwrap()
        ),
        expected
    );
    let mut json = Vec::new();
    target.write_application_export(&mut json, LATER).unwrap();
    let document: serde_json::Value = serde_json::from_slice(&json).unwrap();
    let rows = |name: &str| {
        document["tables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|table| table["name"] == name)
            .unwrap()["rows"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!(
        (
            rows("log_sources"),
            rows("local_usage_days"),
            rows("local_usage_differences")
        ),
        (2, 2, 1)
    );
}

fn session(
    tool: &str,
    key: &str,
    end: &str,
    input: u64,
    reasoning: Option<u64>,
) -> LocalUsageSession {
    LocalUsageSession {
        tool: tool.into(),
        session_key: key.into(),
        project_name: (tool == "claude").then(|| "-home-synthetic-alpha".into()),
        start_utc: (tool == "claude").then(|| "2026-11-05T09:00:00.000Z".into()),
        end_utc: end.into(),
        input_tokens: input,
        output_tokens: 5,
        cache_write_tokens: 2,
        cache_read_tokens: 1,
        reasoning_tokens: reasoning,
        total_tokens: input + 8,
        estimated_value_usd_micros: Some(7),
    }
}

fn hour(start: &str, input: u64) -> LocalUsageHour {
    LocalUsageHour {
        tool: "claude".into(),
        hour_start_utc: start.into(),
        input_tokens: input,
        output_tokens: 5,
        cache_write_tokens: 2,
        cache_read_tokens: 1,
        total_tokens: input + 8,
    }
}

fn hour_scan<'a>(source: &'a str, hours: &'a [LocalUsageHour]) -> LocalHourScan<'a> {
    LocalHourScan {
        log_source_id: source,
        scanner_version: "20.0.48",
        scanned_at_utc: LATER,
        hours,
    }
}

#[test]
fn complete_scan_rolls_back_days_when_a_later_report_cannot_save() {
    let (_dir, mut storage, claude, _codex) = setup();
    let ids = [claude.clone()];
    let rows = [row("2026-11-04", "claude", "sonnet", 10, None)];
    let days = scan(&ids, "UTC", None, &rows);
    let sessions = session_scan(&claude, &[]);
    let hours = [hour("2026-11-04T09:00:00.000Z", 10)];
    let hours = hour_scan(&claude, &hours);
    storage.connection.execute_batch("CREATE TEMP TRIGGER fail_hours BEFORE INSERT ON local_usage_hours BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
    assert_eq!(
        storage.save_complete_local_scan(&days, &sessions, Some(&hours)),
        Err(LocalLogError::WriteFailed)
    );
    assert!(totals(&storage).is_empty());
    let source = storage
        .log_sources()
        .unwrap()
        .into_iter()
        .find(|s| s.id == claude)
        .unwrap();
    assert!(source.time_zone.is_none() && source.last_scan_at_utc.is_none());
    storage
        .connection
        .execute_batch("DROP TRIGGER fail_hours;")
        .unwrap();
    storage
        .save_complete_local_scan(&days, &sessions, Some(&hours))
        .unwrap();
    let saved = totals(&storage);
    let raised = [row("2026-11-04", "claude", "sonnet", 100, None)];
    let bad_session = LocalUsageSession {
        total_tokens: u64::MAX,
        ..session("claude", "invalid", "2026-11-05T10:00:00.000Z", 10, None)
    };
    let bad = [bad_session];
    assert_eq!(
        storage.save_complete_local_scan(
            &scan(&ids, "UTC", None, &raised),
            &session_scan(&claude, &bad),
            Some(&hours)
        ),
        Err(LocalLogError::InvalidInput)
    );
    assert_eq!(totals(&storage), saved);
}

#[test]
fn hours_rise_never_fall_and_survive_backup_and_restore() {
    let (_dir, mut storage, claude, codex) = setup();
    let first = [
        hour("2026-11-05T09:00:00.000Z", 100),
        hour("2026-11-05T10:00:00.000Z", 10),
    ];
    assert_eq!(
        storage
            .save_local_hours(&hour_scan(&claude, &first))
            .unwrap()
            .inserted,
        2
    );
    let second = [
        hour("2026-11-05T09:00:00.000Z", 200),
        hour("2026-11-05T10:00:00.000Z", 1),
    ];
    let summary = storage
        .save_local_hours(&hour_scan(&claude, &second))
        .unwrap();
    assert_eq!((summary.raised, summary.kept_higher), (1, 1));
    let read = |storage: &Storage| {
        storage
            .local_usage_hours("2026-11-05T09:00:00.000Z", "2026-11-05T11:00:00.000Z")
            .unwrap()
            .into_iter()
            .map(|h| (h.hour.hour_start_utc, h.hour.total_tokens))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        read(&storage),
        [
            ("2026-11-05T09:00:00.000Z".to_string(), 208),
            ("2026-11-05T10:00:00.000Z".to_string(), 18)
        ]
    );
    assert_eq!(
        storage
            .local_usage_hours("2026-11-05T09:00:00.000Z", "2026-11-05T10:00:00.000Z")
            .unwrap()
            .len(),
        1,
        "The end bound is excluded."
    );
    // Only whole hours of the source's own tool are saved.
    assert_eq!(
        storage.save_local_hours(&hour_scan(&claude, &[hour("2026-11-05T09:30:00.000Z", 1)])),
        Err(LocalLogError::InvalidInput)
    );
    assert_eq!(
        storage.save_local_hours(&hour_scan(&codex, &[hour("2026-11-05T11:00:00.000Z", 1)])),
        Err(LocalLogError::InvalidInput)
    );
    let snapshot = storage.backup_snapshot().unwrap();
    crate::validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();
    let (_target_dir, mut target, _, _) = setup();
    let revision = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &[])
        .unwrap();
    assert_eq!(read(&target), read(&storage));
    for bad in [
        "UPDATE local_usage_hours SET total_tokens='1'",
        "UPDATE local_usage_hours SET hour_start_utc='2026-11-05T09:30:00.000Z' WHERE total_tokens='18'",
    ] {
        let tx = storage.connection.transaction().unwrap();
        tx.execute_batch(&format!(
            "PRAGMA ignore_check_constraints=ON; {bad}; PRAGMA ignore_check_constraints=OFF;"
        ))
        .unwrap();
        assert_eq!(
            validate_connection(&tx, CURRENT_SCHEMA_VERSION),
            Err(crate::BackupValidationError::InvalidDatabase),
            "{bad}"
        );
        drop(tx);
    }
}

fn session_scan<'a>(source: &'a str, sessions: &'a [LocalUsageSession]) -> LocalSessionScan<'a> {
    LocalSessionScan {
        log_source_id: source,
        scanner_version: "20.0.48",
        scanned_at_utc: LATER,
        sessions,
    }
}

fn session_totals(storage: &Storage) -> Vec<(String, u64, Option<u64>)> {
    storage
        .local_usage_sessions("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")
        .unwrap()
        .into_iter()
        .map(|s| {
            (
                s.session.session_key,
                s.session.total_tokens,
                s.session.reasoning_tokens,
            )
        })
        .collect()
}

#[test]
fn sessions_rise_never_fall_and_survive_backup_and_restore() {
    let (dir, mut storage, claude, codex) = setup();
    let first = [
        session("claude", "a", "2026-11-05T11:00:00.000Z", 100, None),
        session("claude", "b", "2026-11-06T11:00:00.000Z", 10, None),
    ];
    let summary = storage
        .save_local_sessions(&session_scan(&claude, &first))
        .unwrap();
    assert_eq!(summary.inserted, 2);
    // A later run reads more for a and less for b. Session b keeps its saved counts.
    let second = [
        session("claude", "a", "2026-11-05T12:00:00.000Z", 200, None),
        session("claude", "b", "2026-11-06T11:00:00.000Z", 4, None),
    ];
    let summary = storage
        .save_local_sessions(&session_scan(&claude, &second))
        .unwrap();
    assert_eq!((summary.raised, summary.kept_higher), (1, 1));
    storage
        .save_local_sessions(&session_scan(
            &codex,
            &[session(
                "codex",
                "2026/11/05/rollout-x",
                "2026-11-05T12:00:05.000Z",
                3,
                Some(4),
            )],
        ))
        .unwrap();
    assert_eq!(
        session_totals(&storage),
        [
            ("b".into(), 18, None),
            ("2026/11/05/rollout-x".into(), 11, Some(4)),
            ("a".into(), 208, None)
        ]
    );
    // The range reads by end time, newest first, and excludes its upper bound.
    let day = storage
        .local_usage_sessions("2026-11-05T00:00:00.000Z", "2026-11-06T00:00:00.000Z")
        .unwrap();
    assert_eq!(
        day.iter()
            .map(|s| s.session.session_key.as_str())
            .collect::<Vec<_>>(),
        ["2026/11/05/rollout-x", "a"]
    );
    // Folder access alone saves no project name (OU-PROJ-001, SC-060).
    assert_eq!(day[1].session.project_name, None);
    assert_eq!(day[0].session.start_utc, None, "Codex reports no start.");
    // A run of one tool cannot save rows for another, and a withdrawn source saves nothing.
    assert_eq!(
        storage.save_local_sessions(&session_scan(
            &claude,
            &[session("codex", "c", "2026-11-05T12:00:05.000Z", 1, None)]
        )),
        Err(LocalLogError::InvalidInput)
    );
    let mut bad = session("codex", "d", "2026-11-05T12:00:05.000Z", 1, Some(6));
    assert_eq!(
        storage.save_local_sessions(&session_scan(&codex, std::slice::from_ref(&bad))),
        Err(LocalLogError::InvalidInput),
        "Reasoning is part of output."
    );
    bad.reasoning_tokens = None;
    bad.start_utc = Some("2026-11-06T00:00:00.000Z".into());
    assert_eq!(
        storage.save_local_sessions(&session_scan(&codex, std::slice::from_ref(&bad))),
        Err(LocalLogError::InvalidInput),
        "A start after the end."
    );
    storage
        .set_log_source("codex", CODEX_HOME, LogConsent::Withdrawn, LATER)
        .unwrap();
    assert_eq!(
        storage.save_local_sessions(&session_scan(
            &codex,
            &[session("codex", "e", "2026-11-05T12:00:05.000Z", 1, None)]
        )),
        Err(LocalLogError::NotConsented)
    );
    // Backup, checkpoint and restore keep the sessions.
    let expected = session_totals(&storage);
    let snapshot = storage.backup_snapshot().unwrap();
    crate::validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();
    let checkpoint = dir.path().join("sessions-checkpoint.db");
    storage.create_encrypted_checkpoint(&checkpoint).unwrap();
    assert_eq!(
        session_totals(&Storage::open(&checkpoint, &KEY).unwrap()),
        expected
    );
    let (_target_dir, mut target, target_claude, _) = setup();
    target
        .save_local_sessions(&session_scan(
            &target_claude,
            &[session(
                "claude",
                "old",
                "2026-11-05T10:00:00.000Z",
                1,
                None,
            )],
        ))
        .unwrap();
    let revision = target.restore_state().unwrap().revision;
    target
        .replace_records_from_backup(&snapshot.bytes, snapshot.schema_version, &revision, &[])
        .unwrap();
    assert_eq!(session_totals(&target), expected);
    // A tampered session fails the backup check and the read.
    for bad in [
        "UPDATE local_usage_sessions SET total_tokens='1' WHERE session_key='a'",
        "UPDATE local_usage_sessions SET log_account_key='someone' WHERE session_key='a'",
        "UPDATE local_usage_sessions SET end_utc='2026-11-05 12:00:00.000' WHERE session_key='a'",
        "UPDATE local_usage_sessions SET session_key='a b' WHERE session_key='a'",
    ] {
        let tx = storage.connection.transaction().unwrap();
        tx.execute_batch(&format!(
            "PRAGMA ignore_check_constraints=ON; {bad}; PRAGMA ignore_check_constraints=OFF;"
        ))
        .unwrap();
        assert_eq!(
            validate_connection(&tx, CURRENT_SCHEMA_VERSION),
            Err(crate::BackupValidationError::InvalidDatabase),
            "{bad}"
        );
        drop(tx);
    }
}

#[test]
fn invalid_rows_and_tampered_records_are_refused() {
    let (_dir, mut storage, claude, _) = setup();
    let only_claude = [claude];
    let mut wrong_total = row("2026-11-05", "claude", "m", 1, None);
    wrong_total.total_tokens = 5;
    let duplicate = row("2026-11-05", "claude", "m", 1, None);
    for rows in [
        vec![wrong_total],
        vec![row("2026-02-30", "claude", "m", 1, None)],
        // Log text never becomes markup or a path (AT-73, OU-SEC-021).
        vec![row("2026-11-05", "claude", "<b>marker</b>", 1, None)],
        vec![duplicate.clone(), duplicate],
        vec![row("2026-11-05", "claude", "m", MAX_COUNT, None)],
        vec![row("2026-11-05", "claude", "m", 1, Some(MAX_COUNT + 1))],
    ] {
        assert_eq!(
            storage.save_local_usage_scan(&scan(&only_claude, "UTC", None, &rows)),
            Err(LocalLogError::InvalidInput)
        );
    }
    let mut bad = scan(&only_claude, "UTC", Some("2026-13-01"), &[]);
    assert_eq!(
        storage.save_local_usage_scan(&bad),
        Err(LocalLogError::InvalidInput)
    );
    bad.since = None;
    bad.scanner_version = "20.0.48-beta";
    assert_eq!(
        storage.save_local_usage_scan(&bad),
        Err(LocalLogError::InvalidInput)
    );
    assert!(totals(&storage).is_empty());
    assert_eq!(storage.log_sources().unwrap()[0].time_zone, None);
    storage
        .save_local_usage_scan(&scan(
            &only_claude,
            "UTC",
            None,
            &[
                row("2026-11-05", "claude", "m", 100, None),
                row("2026-11-04", "claude", "n", 1, None),
            ],
        ))
        .unwrap();
    storage
        .save_local_usage_scan(&scan(
            &only_claude,
            "UTC",
            None,
            &[
                row("2026-11-05", "claude", "m", 50, None),
                row("2026-11-04", "claude", "n", 1, None),
            ],
        ))
        .unwrap();
    validate_connection(&storage.connection, CURRENT_SCHEMA_VERSION).unwrap();
    for bad in [
        "UPDATE local_usage_days SET total_tokens='0108'",
        "UPDATE local_usage_days SET input_tokens='1'",
        // Day n has no difference row, so only the date rule can refuse it.
        "UPDATE local_usage_days SET local_date='2026-02-30' WHERE model='n'",
        "UPDATE local_usage_days SET scanner_version='latest'",
        "UPDATE local_usage_days SET coverage='partial'",
        "UPDATE local_usage_days SET estimated_value_usd_micros='-1'",
        "UPDATE log_sources SET folder='/a'||char(10)||'b'",
        "UPDATE log_sources SET time_zone='Not/AZone '",
        "UPDATE log_sources SET consent='maybe'",
        "UPDATE local_usage_differences SET new_total_tokens=saved_total_tokens",
    ] {
        let tx = storage.connection.transaction().unwrap();
        tx.execute_batch(&format!(
            "PRAGMA ignore_check_constraints=ON; {bad}; PRAGMA ignore_check_constraints=OFF;"
        ))
        .unwrap();
        assert_eq!(
            validate_connection(&tx, CURRENT_SCHEMA_VERSION),
            Err(crate::BackupValidationError::InvalidDatabase),
            "{bad}"
        );
        drop(tx);
    }
    // A read refuses a stored value that breaks a write rule.
    storage
            .connection
            .execute_batch("PRAGMA ignore_check_constraints=ON; UPDATE local_usage_days SET total_tokens='0108'; PRAGMA ignore_check_constraints=OFF;")
            .unwrap();
    assert_eq!(
        storage.local_usage_days("2026-01-01", "2026-12-31"),
        Err(LocalLogError::ReadFailed)
    );
}
