//! Slice 6c storage acceptance tests: multi-provider balance export, sentinel email redaction,
//! and read-only SQLCipher export snapshot invariants (AT-31, OU-UI-011, OU-DATA-022, OU-DATA-027,
//! OU-SEC-012, OU-CLI-002).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-storage --test slice6c_export
#![cfg(target_os = "linux")]

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_storage::{
    ActivityDayValue, ActivityReading, ActivitySourceKind, ActivitySummaryValues,
    BalanceEntryInput, ProfileAuthMode, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    QuotaWindow, Storage,
};
use std::{collections::BTreeMap, fs, os::unix::fs::PermissionsExt};

const KEY: [u8; 32] = [0x6c; 32];

fn uuid(n: u32) -> String {
    format!("6c000000-0000-4000-8000-{n:012}")
}

fn add_profile(
    storage: &mut Storage,
    n: u32,
    label: &str,
    provider: ProfileProvider,
    auth: ProfileAuthMode,
) -> ProfileBinding {
    let profile_id = uuid(n);
    let home_ref = uuid(1000 + n);
    let binding_id = uuid(2000 + n);
    storage
        .create_profile_for(&profile_id, label, &home_ref, provider, auth)
        .unwrap();
    storage
        .record_profile_connection(&profile_id, &home_ref, ProfileConnectionState::Connected)
        .unwrap();
    ProfileBinding {
        profile_id,
        home_reference: home_ref,
        binding_id,
    }
}

fn rows_as_maps(
    export: &openusage_storage::ReadingsExport,
) -> Vec<BTreeMap<&'static str, Option<String>>> {
    export
        .rows
        .iter()
        .map(|row| {
            export
                .columns
                .iter()
                .copied()
                .zip(row.iter().cloned())
                .collect()
        })
        .collect()
}

#[test]
fn readings_export_includes_multi_provider_balances_suppresses_sentinel_emails_and_runs_read_only()
{
    let dir = tempfile::tempdir().unwrap();
    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o700)).unwrap();
    let db = dir.path().join("slice6c-storage.db");
    let mut storage = Storage::create(&db, &KEY).unwrap();

    let observed = "2026-12-19T02:00:00.000Z";

    // 1. Codex profile with quota + activity + real synthetic email.
    let codex = add_profile(
        &mut storage,
        1,
        "Work Codex",
        ProfileProvider::Codex,
        ProfileAuthMode::DeviceCode,
    );
    let codex_ev = ProfileIdentityEvidence {
        email: "codex-export@example.invalid".into(),
        plan: Some("Pro".into()),
    };
    storage
        .accept_quota(
            evidence_fixture::quota(QuotaReading {
                run_id: uuid(10_001),
                binding: codex.clone(),
                identity_evidence: codex_ev.clone(),
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: observed.into(),
                observed_at_utc: observed.into(),
                completed_at_utc: observed.into(),
                limits: vec![QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: Some("Codex".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 35,
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(1_797_656_400),
                    }),
                    secondary: Some(QuotaWindow {
                        used_percent: 0,
                        window_duration_mins: Some(10_080),
                        resets_at_unix: None,
                    }),
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                }],
                available_reset_credits: None,
                reset_credit_details: None,
                evidence: None,
            }),
            Some(ProfileBindingInput {
                profile_id: codex.profile_id.clone(),
                expected_home_reference: codex.home_reference.clone(),
                expected_previous_binding_id: None,
                new_binding_id: codex.binding_id.clone(),
                evidence: codex_ev.clone(),
                observed_at_utc: observed.into(),
            }),
        )
        .unwrap();
    storage
        .accept_activity(evidence_fixture::activity(ActivityReading {
            run_id: uuid(10_002),
            binding: codex.clone(),
            identity_evidence: codex_ev,
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: observed.into(),
            observed_at_utc: observed.into(),
            completed_at_utc: observed.into(),
            summary: ActivitySummaryValues {
                lifetime_tokens: Some("9223372036854775807".into()),
                peak_daily_tokens: Some("9007199254740993".into()),
                longest_running_turn_sec: Some("0".into()),
                current_streak_days: Some("0".into()),
                longest_streak_days: None,
            },
            daily_usage: Some(vec![ActivityDayValue {
                provider_date: "2026-12-19".into(),
                tokens: "4200".into(),
            }]),
            evidence: None,
        }))
        .unwrap();

    // 2. OpenRouter balance-only profile with exact decimal + measured zero balance entries.
    let openrouter = add_profile(
        &mut storage,
        2,
        "Team OpenRouter",
        ProfileProvider::OpenRouter,
        ProfileAuthMode::ApiKey,
    );
    storage
        .save_profile_balance(
            &openrouter.profile_id,
            observed,
            &[
                BalanceEntryInput {
                    entry_key: "available_usd".into(),
                    kind: "available".into(),
                    unit: "USD".into(),
                    amount: "12.50".into(),
                },
                BalanceEntryInput {
                    entry_key: "grant_usd".into(),
                    kind: "grant".into(),
                    unit: "USD".into(),
                    amount: "0.00".into(),
                },
            ],
            true,
        )
        .unwrap();

    // 3. Claude quota profile with internal `@local.invalid` sentinel email from CLI/hook path.
    let claude = add_profile(
        &mut storage,
        3,
        "Work Claude",
        ProfileProvider::Claude,
        ProfileAuthMode::StatusLine,
    );
    let sentinel_email = format!("claude-{}@local.invalid", claude.profile_id);
    let claude_ev = ProfileIdentityEvidence {
        email: sentinel_email.clone(),
        plan: Some("Max".into()),
    };
    storage
        .accept_quota(
            evidence_fixture::quota(QuotaReading {
                run_id: uuid(10_003),
                binding: claude.clone(),
                identity_evidence: claude_ev.clone(),
                provider_version: "statusLine".into(),
                source_kind: ActivitySourceKind::TestFixture,
                started_at_utc: observed.into(),
                observed_at_utc: observed.into(),
                completed_at_utc: observed.into(),
                limits: vec![QuotaLimit {
                    limit_id: "claude".into(),
                    limit_name: Some("Five-hour".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 42,
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(1_797_656_400),
                    }),
                    secondary: None,
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                }],
                available_reset_credits: None,
                reset_credit_details: None,
                evidence: None,
            }),
            Some(ProfileBindingInput {
                profile_id: claude.profile_id.clone(),
                expected_home_reference: claude.home_reference.clone(),
                expected_previous_binding_id: None,
                new_binding_id: claude.binding_id.clone(),
                evidence: claude_ev,
                observed_at_utc: observed.into(),
            }),
        )
        .unwrap();

    // 4. Empty profile with no quota, no activity, and no balance.
    let empty = add_profile(
        &mut storage,
        4,
        "Empty DeepSeek",
        ProfileProvider::DeepSeek,
        ProfileAuthMode::ApiKey,
    );
    drop(storage);

    // Export must succeed through a read-only SQLCipher connection without modifying bytes (OU-CLI-002).
    let before_db = fs::read(&db).unwrap();
    let mut ro = Storage::open_read_only(&db, &KEY).unwrap();
    let ids = vec![
        codex.profile_id.clone(),
        openrouter.profile_id.clone(),
        claude.profile_id.clone(),
        empty.profile_id.clone(),
    ];

    // Default redacted export.
    let redacted = ro.readings_export(&ids, false).unwrap();
    assert_eq!(redacted.profile_count, 4);
    let redacted_rows = rows_as_maps(&redacted);

    // OpenRouter balance entries are exported with exact decimals, units, scope, and provenance.
    let balance_rows: Vec<_> = redacted_rows
        .iter()
        .filter(|r| r["record_kind"].as_deref() == Some("balance"))
        .collect();
    assert_eq!(
        balance_rows.len(),
        2,
        "OpenRouter profile must export its two saved balance entries: {redacted_rows:#?}"
    );
    for row in &balance_rows {
        assert_eq!(row["profile"].as_deref(), Some("profile-2"));
        assert_eq!(row["profile_id"], None);
        assert_eq!(row["profile_label"], None);
        assert_eq!(row["email"], None);
        assert_eq!(row["observed_at_utc"].as_deref(), Some(observed));
        assert_eq!(row["source_method"].as_deref(), Some("openrouter/balance"));
        assert_eq!(row["source_kind"].as_deref(), Some("provider_balance"));
        assert_eq!(row["source_scope"].as_deref(), Some("account_balance"));
        assert_eq!(row["status"].as_deref(), Some("available"));
        assert_eq!(
            row["inclusion_rule"].as_deref(),
            Some("separate_profile_no_aggregation")
        );
        assert_eq!(
            row["evidence_availability"].as_deref(),
            Some("not_available")
        );
    }
    assert!(
        balance_rows.iter().any(|r| {
            r["metric"].as_deref() == Some("available")
                && r["value"].as_deref() == Some("12.50")
                && r["unit"].as_deref() == Some("USD")
                && r["raw_scope"].as_deref() == Some("available_usd")
        }),
        "missing 12.50 USD balance entry: {balance_rows:#?}"
    );
    assert!(
        balance_rows.iter().any(|r| {
            r["metric"].as_deref() == Some("grant")
                && r["value"].as_deref() == Some("0.00")
                && r["unit"].as_deref() == Some("USD")
                && r["status"].as_deref() == Some("available")
        }),
        "measured 0.00 balance must remain exact and available: {balance_rows:#?}"
    );

    // Empty profile emits no invented balance rows and keeps missing reading unavailable.
    assert!(
        redacted_rows
            .iter()
            .filter(|r| r["profile"].as_deref() == Some("profile-4"))
            .all(|r| r["record_kind"].as_deref() != Some("balance"))
    );
    assert!(redacted_rows.iter().any(|r| {
        r["profile"].as_deref() == Some("profile-4")
            && r["record_kind"].as_deref() == Some("quota_summary")
            && r["value"].is_none()
            && r["status"].as_deref() == Some("unavailable")
    }));

    // Codex has no balance rows (backwards-compatible with existing Codex-only tests).
    assert!(
        redacted_rows
            .iter()
            .filter(|r| r["profile"].as_deref() == Some("profile-1"))
            .all(|r| r["record_kind"].as_deref() != Some("balance"))
    );

    // Default redaction hides every profile ID, label, and email.
    for row in &redacted_rows {
        assert_eq!(row["profile_id"], None);
        assert_eq!(row["profile_label"], None);
        assert_eq!(row["email"], None);
    }

    // Opt-in identifiers export real email for Codex, balance identifiers for OpenRouter,
    // and NEVER leak internal `@local.invalid` sentinel emails for non-Codex CLI profiles.
    let identified = ro.readings_export(&ids, true).unwrap();
    let identified_rows = rows_as_maps(&identified);
    assert!(identified_rows.iter().any(|r| {
        r["profile_id"].as_deref() == Some(codex.profile_id.as_str())
            && r["profile_label"].as_deref() == Some("Work Codex")
            && r["email"].as_deref() == Some("codex-export@example.invalid")
    }));
    assert!(identified_rows.iter().any(|r| {
        r["profile_id"].as_deref() == Some(openrouter.profile_id.as_str())
            && r["profile_label"].as_deref() == Some("Team OpenRouter")
            && r["record_kind"].as_deref() == Some("balance")
            && r["email"].is_none()
    }));
    let claude_rows: Vec<_> = identified_rows
        .iter()
        .filter(|r| r["profile_id"].as_deref() == Some(claude.profile_id.as_str()))
        .collect();
    assert!(!claude_rows.is_empty());
    assert!(
        claude_rows.iter().all(|r| r["email"].is_none()),
        "internal @local.invalid sentinel must never leak into exported email column: {claude_rows:#?}"
    );
    let claude_quota_rows: Vec<_> = claude_rows
        .iter()
        .filter(|r| {
            r["record_kind"]
                .as_deref()
                .is_some_and(|k| k.starts_with("quota"))
        })
        .collect();
    assert!(
        !claude_quota_rows.is_empty(),
        "expected at least one Claude quota row: {claude_rows:#?}"
    );
    assert!(
        claude_quota_rows
            .iter()
            .all(|r| r["source_method"].as_deref() == Some("statusLine")),
        "Claude quota rows must report statusLine source_method: {claude_quota_rows:#?}"
    );
    for row in &identified_rows {
        for value in row.values().flatten() {
            assert!(
                !value.contains(&sentinel_email) && !value.ends_with("@local.invalid"),
                "leaked internal sentinel email: {value}"
            );
        }
    }

    drop(ro);
    assert_eq!(fs::read(&db).unwrap(), before_db);
}

#[test]
fn readings_csv_numeric_exemption_accepts_negative_balances_and_rejects_formulas() {
    let make_row = |kind: &str, value: &str, unit: &str| {
        let mut row = vec![None; openusage_storage::READINGS_COLUMNS.len()];
        row[4] = Some(kind.into());
        row[6] = Some(value.into());
        row[7] = Some(unit.into());
        row
    };

    for valid in ["0", "12.50", "0.00", "-12.50", "-0.01", "-100", "-0.0001"] {
        let row = make_row("balance", valid, "USD");
        assert!(
            openusage_storage::is_readings_csv_numeric_value(&row, 6, valid),
            "valid balance decimal must be exempt: {valid}"
        );
        assert!(
            !openusage_storage::is_readings_csv_numeric_value(&row, 5, valid),
            "wrong column index must never be exempt: {valid}"
        );
    }

    for invalid in [
        "", "-", "-12.", "-.5", "--1", "+1.0", "=1", "-1+1", " -1.0", "-1.0 ", "-1e3", "@SUM(A1)",
    ] {
        let row = make_row("balance", invalid, "USD");
        assert!(
            !openusage_storage::is_readings_csv_numeric_value(&row, 6, invalid),
            "malformed balance value must be rejected: {invalid:?}"
        );
    }

    let non_balance = make_row("quota_summary", "-12.50", "percent");
    assert!(!openusage_storage::is_readings_csv_numeric_value(
        &non_balance,
        6,
        "-12.50"
    ));

    let timestamp = make_row("quota_window", "-1", "unix_seconds");
    assert!(openusage_storage::is_readings_csv_numeric_value(
        &timestamp, 6, "-1"
    ));
    let non_canonical_ts = make_row("quota_window", "-01", "unix_seconds");
    assert!(!openusage_storage::is_readings_csv_numeric_value(
        &non_canonical_ts,
        6,
        "-01"
    ));
}
