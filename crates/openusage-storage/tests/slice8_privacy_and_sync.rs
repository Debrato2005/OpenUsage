//! Slice 8 backend storage acceptance tests (non-UI):
//! - Privacy allowlist & canary exclusion across BOTH Rank uploads and decrypted Private Sync
//!   snapshots, including consented Slice 5d project names, file paths, prompts, emails, raw IDs,
//!   and provider-reading isolation (OU-BOARD-004/006, OU-SYNC-006, OU-PROJ-003, AT-73/99/142, P9).
//! - Fresh private-sync link uploads nothing before explicit review/Start sharing
//!   (OU-SYNC-001/004, AT-98, P10).
//! - Exact cross-surface snapshot parity including values > 2^53-1, measured zero, null estimates,
//!   logs_gone coverage, pinned timezone, and Rust-computed window pace in PrivateSnapshot
//!   (OU-SYNC-010, AT-134, SC-049, P4).
//! - Large 365-day snapshot (> 1 MiB compressed) queues without returning TooLarge and without
//!   silently shortening the 365-day period to 90 or 30 days (OU-SCALE-002, SRS §17, AT-138).
//!
//! Synthetic data only, private temporary directories, fixed timestamps, no network, no sleeps.

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{AeadInOut, KeyInit},
};
use flate2::read::GzDecoder;
use openusage_locallogs::{AgentPeriod, AgentSession, ModelDetail, TokenDetails, UsagePeriod};
use openusage_storage::{
    ActivityDayValue, ActivityReading, ActivitySourceKind, ActivitySummaryValues, GroupedLocalScan,
    LocalUsageRow, LocalUsageScan, LogConsent, ProfileAuthMode, ProfileBinding,
    ProfileBindingInput, ProfileIdentityEvidence, ProfileProvider, ProjectName, ProjectScan,
    QuotaLimit, QuotaReading, QuotaWindow, Storage, SubscriptionInput, SubscriptionInterval,
    pace::{Bounds, PaceInput, PacePoint, PaceState, window_pace},
    private_sync::{BuildError, SharedSource},
};
use serde_json::Value;
use std::collections::BTreeSet;
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use uuid::Uuid;

const DB_KEY: [u8; 32] = [0x58; 32];
const SYNC_ORIGIN: &str = "https://private.example.invalid/";
const SYNC_TOKEN: &str = "ou1.808.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const BOARD_DEVICE_ID: &str = "88888888-8888-4888-8888-888888888801";
const SYNC_DEVICE_ID: &str = "88888888-8888-4888-8888-888888888802";
const PROFILE_ID: &str = "80000000-0000-4000-8000-000000000001";
const BINDING_ID: &str = "80000000-0000-4000-8000-000000000011";
const NOW_UTC: &str = "2026-12-19T12:00:00.000Z";
const TODAY: &str = "2026-12-19";

const V1_HEADER_LEN: usize = 22;
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;
const PADDING_BYTES: usize = 4096;

fn private_dir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .expect("private temporary directory")
}

fn open_v1_packet(device_id: Uuid, epoch: u64, key: &[u8; 32], packet: &[u8]) -> Value {
    assert!(packet.len() >= V1_HEADER_LEN + NONCE_LEN + PADDING_BYTES + TAG_LEN);
    assert_eq!(&packet[..4], b"OUSN");
    assert_eq!(packet[4], 1, "expected v1 single-packet envelope");
    assert_eq!(u64::from_be_bytes(packet[5..13].try_into().unwrap()), epoch);
    assert_eq!(packet[21], 1);
    let mut aad = [0u8; V1_HEADER_LEN + 16];
    aad[..V1_HEADER_LEN].copy_from_slice(&packet[..V1_HEADER_LEN]);
    aad[V1_HEADER_LEN..].copy_from_slice(device_id.as_bytes());
    let nonce: [u8; NONCE_LEN] = packet[V1_HEADER_LEN..V1_HEADER_LEN + NONCE_LEN]
        .try_into()
        .unwrap();
    let tag: [u8; TAG_LEN] = packet[packet.len() - TAG_LEN..].try_into().unwrap();
    let mut body = packet[V1_HEADER_LEN + NONCE_LEN..packet.len() - TAG_LEN].to_vec();
    Aes256Gcm::new(key.into())
        .decrypt_inout_detached(
            &Nonce::from(nonce),
            &aad,
            body.as_mut_slice().into(),
            &tag.into(),
        )
        .expect("decrypt v1 snapshot packet");
    let gzip_len = u32::from_be_bytes(body[..4].try_into().unwrap()) as usize;
    let mut plaintext = Vec::new();
    GzDecoder::new(&body[4..4 + gzip_len])
        .read_to_end(&mut plaintext)
        .expect("gunzip snapshot plaintext");
    serde_json::from_slice(&plaintext).expect("parse snapshot JSON")
}

fn assert_only_keys(value: &Value, allowed: &[&str], context: &str) {
    let obj = value
        .as_object()
        .unwrap_or_else(|| panic!("{context}: expected JSON object"));
    let allowed_set: BTreeSet<&str> = allowed.iter().copied().collect();
    for key in obj.keys() {
        assert!(
            allowed_set.contains(key.as_str()),
            "{context}: unexpected key `{key}` outside strict allowlist"
        );
    }
}

fn run_uuid(n: u32) -> String {
    format!("81000000-0000-4000-8000-{n:012}")
}

/// Seeds one rich synthetic workspace containing:
/// - Connected Codex profile with private label/email/home/limit-name canaries,
///   activity above JS MAX_SAFE_INTEGER ("9007199254740993"), and 16 sequential quota readings
///   forming an exact AT-152 FastBurn pace (used 60% at halfway of a 240-min window, 25 pp/h).
/// - Subscription with free-text plan canary.
/// - Consented grouped Claude & Codex local usage in Asia/Kolkata with:
///   * Consented Slice 5d projects (project name canary, renamed alias canary, project session/day),
///   * Legacy folder with path/prompt canary and `logs_gone` retained day,
///   * Unknown model (`estimatedValueMicros: null`) and measured `$0` (`estimatedValueMicros: 0`).
fn seed_rich_workspace() -> (tempfile::TempDir, Storage) {
    let dir = private_dir();
    let mut storage =
        Storage::create(&dir.path().join("openusage.db"), &DB_KEY).expect("create storage");
    storage
        .set_time_zone("Asia/Kolkata")
        .expect("set Asia/Kolkata");

    let home_ref = "80000000-0000-4000-8000-000000000099";
    storage
        .create_profile_for(
            PROFILE_ID,
            "canary-email@example.invalid Work Laptop",
            home_ref,
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
        )
        .expect("create profile");
    let binding = ProfileBinding {
        profile_id: PROFILE_ID.into(),
        home_reference: home_ref.into(),
        binding_id: BINDING_ID.into(),
    };
    let identity_evidence = ProfileIdentityEvidence {
        email: "canary-email@example.invalid".into(),
        plan: Some("Plus".into()),
    };

    // 16 readings over 36 minutes ending at 12:00:00Z (halfway through 10:00Z..14:00Z 240-min window):
    // 144 seconds per percentage point = 25 pp/h; ends at used=60% -> evenPaceBp=5000, rate=2500, projected=11000.
    let end_ms = jiff::Timestamp::from_second(1_797_681_600)
        .unwrap()
        .as_millisecond(); // 2026-12-19T12:00:00Z
    let reset_unix = 1_797_681_600 + 2 * 3600; // 2026-12-19T14:00:00Z
    for step in (0..=15_u8).rev() {
        let at_ms = end_ms - i64::from(step) * 144_000;
        let at_ts = jiff::Timestamp::from_millisecond(at_ms).unwrap();
        let observed = at_ts.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();
        let used = 60 - step;
        let run_id = run_uuid(100 + u32::from(15 - step));
        let association = (step == 15).then(|| ProfileBindingInput {
            profile_id: PROFILE_ID.into(),
            expected_home_reference: home_ref.into(),
            expected_previous_binding_id: None,
            new_binding_id: BINDING_ID.into(),
            evidence: identity_evidence.clone(),
            observed_at_utc: observed.clone(),
        });
        let reading = evidence_fixture::quota(QuotaReading {
            run_id,
            binding: binding.clone(),
            identity_evidence: identity_evidence.clone(),
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::OfficialArtifact,
            started_at_utc: observed.clone(),
            observed_at_utc: observed.clone(),
            completed_at_utc: observed,
            limits: vec![QuotaLimit {
                limit_id: "canary-provider-limit-id".into(),
                limit_name: Some("canary-secret-limit-label".into()),
                primary: Some(QuotaWindow {
                    used_percent: used,
                    window_duration_mins: Some(240),
                    resets_at_unix: Some(reset_unix),
                }),
                secondary: None,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            }],
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: None,
        });
        storage
            .accept_quota(reading, association)
            .expect("save quota reading");
    }

    // Activity summary with exact value above JS MAX_SAFE_INTEGER.
    let act_reading = evidence_fixture::activity(ActivityReading {
        run_id: run_uuid(200),
        binding: binding.clone(),
        identity_evidence: identity_evidence.clone(),
        provider_version: "0.163.0".into(),
        source_kind: ActivitySourceKind::OfficialArtifact,
        started_at_utc: NOW_UTC.into(),
        observed_at_utc: NOW_UTC.into(),
        completed_at_utc: NOW_UTC.into(),
        summary: ActivitySummaryValues {
            lifetime_tokens: Some("9007199254740993".into()),
            peak_daily_tokens: Some("500000".into()),
            longest_running_turn_sec: Some("42".into()),
            current_streak_days: Some("5".into()),
            longest_streak_days: Some("10".into()),
        },
        daily_usage: Some(vec![ActivityDayValue {
            provider_date: TODAY.into(),
            tokens: "500000".into(),
        }]),
        evidence: None,
    });
    storage
        .accept_activity(act_reading)
        .expect("save activity reading");

    // Subscription with free-text plan canary.
    storage
        .create_subscription(
            PROFILE_ID,
            &run_uuid(300),
            &run_uuid(301),
            SubscriptionInput {
                plan: "canary-secret-subscription-plan".into(),
                tier: Some("canary-secret-tier".into()),
                currency: "USD".into(),
                price: Some("20.00".into()),
                interval_unit: Some(SubscriptionInterval::Month),
                interval_count: Some(1),
                start_date: Some("2026-12-01".into()),
                renewal_date: Some("2027-01-01".into()),
                end_date: None,
                cancellation_date: None,
                auto_renew: Some(true),
            },
            NOW_UTC,
        )
        .expect("create subscription");

    // Consented grouped Claude source with Slice 5d projects + unknown model + measured $0 + logs_gone.
    let claude_path = dir
        .path()
        .join("canary-file-path-secret/claude-prompt-message-dir");
    let claude_source = storage
        .set_log_source(
            "claude",
            claude_path.to_str().unwrap(),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant claude log source");
    storage
        .grant_projects("claude", None, &|_| None, NOW_UTC)
        .expect("grant claude project consent");
    let grant_id = storage
        .project_consents()
        .expect("read project consents")
        .get("claude")
        .cloned()
        .expect("claude project grant id");
    let project_id = "a".repeat(64);
    let claude_periods = vec![
        AgentPeriod {
            period: UsagePeriod::Day("2026-12-18".into()),
            total_tokens: 1_500,
            details: TokenDetails {
                input_tokens: Some(1_000),
                output_tokens: Some(300),
                cache_read_tokens: Some(150),
                cache_write_tokens: Some(50),
                reasoning_tokens: None,
            },
            estimated_value_micros: Some(0),
            models: vec![ModelDetail {
                model: "claude-sonnet-4-5".into(),
                total_tokens: Some(1_500),
                details: TokenDetails {
                    input_tokens: Some(1_000),
                    output_tokens: Some(300),
                    cache_read_tokens: Some(150),
                    cache_write_tokens: Some(50),
                    reasoning_tokens: None,
                },
                estimated_value_micros: Some(0),
            }],
        },
        AgentPeriod {
            period: UsagePeriod::Day(TODAY.into()),
            total_tokens: 2_400,
            details: TokenDetails {
                input_tokens: Some(1_800),
                output_tokens: Some(600),
                cache_read_tokens: Some(0),
                cache_write_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: None,
            models: vec![ModelDetail {
                model: "unknown-synthetic-model".into(),
                total_tokens: Some(2_400),
                details: TokenDetails {
                    input_tokens: Some(1_800),
                    output_tokens: Some(600),
                    cache_read_tokens: Some(0),
                    cache_write_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: None,
            }],
        },
    ];
    let claude_sessions = vec![AgentSession {
        session_key: "canary-session-prompt-text-001".into(),
        project: Some("canary-secret-project-alpha".into()),
        first_activity_utc: Some("2026-12-19T08:00:00.000Z".into()),
        last_activity_utc: Some("2026-12-19T09:00:00.000Z".into()),
        total_tokens: 2_400,
        details: TokenDetails {
            input_tokens: Some(1_800),
            output_tokens: Some(600),
            cache_read_tokens: Some(0),
            cache_write_tokens: Some(0),
            reasoning_tokens: None,
        },
        estimated_value_micros: None,
        models: vec![],
    }];
    let project_scan = ProjectScan {
        grant_id,
        names: vec![ProjectName {
            id: project_id.clone(),
            alias: "canary-secret-project-alpha".into(),
        }],
        sessions: vec![(
            "canary-session-prompt-text-001".into(),
            Some(project_id.clone()),
        )],
        days: None,
    };
    storage
        .save_grouped_local_scan_with_projects(
            &GroupedLocalScan {
                tool: "claude",
                source_ids: std::slice::from_ref(&claude_source.id),
                time_zone: Some("Asia/Kolkata"),
                scanner_version: "20.0.48",
                observed_at_utc: NOW_UTC,
                periods: &claude_periods,
                sessions: Some(&claude_sessions),
            },
            Some(&project_scan),
        )
        .expect("save grouped claude scan with projects");
    storage
        .rename_project(&project_id, "canary-renamed-proj")
        .expect("rename project");

    // Second scan omitting 2026-12-18 so 2026-12-18 becomes `retained: true` (logs_gone).
    storage
        .save_grouped_local_scan(&GroupedLocalScan {
            tool: "claude",
            source_ids: std::slice::from_ref(&claude_source.id),
            time_zone: Some("Asia/Kolkata"),
            scanner_version: "20.0.48",
            observed_at_utc: "2026-12-19T12:05:00.000Z",
            periods: &claude_periods[1..],
            sessions: None,
        })
        .expect("save retained-day scan");

    // Consented legacy Codex source with a second path canary.
    let codex_path = dir.path().join("canary-codex-path/secret-workspace");
    let codex_source = storage
        .set_log_source(
            "codex",
            codex_path.to_str().unwrap(),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant codex log source");
    storage
        .save_local_usage_scan(&LocalUsageScan {
            log_source_ids: std::slice::from_ref(&codex_source.id),
            scanner_version: "20.0.48",
            time_zone: "Asia/Kolkata",
            since: None,
            scanned_at_utc: NOW_UTC,
            rows: &[LocalUsageRow {
                local_date: TODAY.into(),
                tool: "codex".into(),
                model: "gpt-5".into(),
                input_tokens: 700,
                output_tokens: 300,
                cache_write_tokens: 0,
                cache_read_tokens: 0,
                total_tokens: 1_000,
                estimated_value_usd_micros: Some(250_000),
            }],
        })
        .expect("save legacy codex scan");

    (dir, storage)
}

#[test]
fn privacy_allowlist_excludes_projects_paths_prompts_and_provider_readings_p9() {
    let (_dir, mut storage) = seed_rich_workspace();
    let now = NOW_UTC.parse::<jiff::Timestamp>().unwrap();

    // 1. Rank upload strict allowlist & canary exclusion (OU-BOARD-003/004/006, P9).
    let board_json_text = storage
        .leaderboard_upload(BOARD_DEVICE_ID, 30, now)
        .expect("build leaderboard upload");
    let board_val: Value = serde_json::from_str(&board_json_text).expect("valid board JSON");
    assert_only_keys(&board_val, &["deviceId", "rows"], "board upload root");
    assert_eq!(board_val["deviceId"], BOARD_DEVICE_ID);
    let rows = board_val["rows"].as_array().expect("rows array");
    assert!(!rows.is_empty());
    for (idx, row) in rows.iter().enumerate() {
        assert_only_keys(
            row,
            &[
                "date",
                "tool",
                "model",
                "inputTokens",
                "outputTokens",
                "cacheReadTokens",
                "cacheWriteTokens",
                "totalTokens",
                "estimatedValueMicros",
            ],
            &format!("board row {idx}"),
        );
    }
    // Provider activity (500,000 / 9007199254740993) must never enter Rank upload (OU-BOARD-006).
    assert!(!board_json_text.contains("9007199254740993"));
    assert!(!board_json_text.contains("500000"));

    // 2. Private sync snapshot strict allowlist & canary exclusion (OU-SYNC-005/006, OU-PROJ-003, P9).
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).unwrap();
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .expect("enroll private sync");
    storage
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .expect("approve sharing");
    storage
        .queue_private_sync_snapshot(NOW_UTC, "Asia/Kolkata", TODAY)
        .expect("queue private snapshot");

    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let pending = storage.pending_private_sync().unwrap().unwrap();
    let (epoch, key_bytes) = state.key().browser_link_key();
    let snap = open_v1_packet(sync_id, epoch, key_bytes, pending.packet.as_bytes());
    let snap_text = serde_json::to_string(&snap).unwrap();

    assert_only_keys(
        &snap,
        &[
            "schemaVersion",
            "deviceId",
            "revision",
            "capturedAtUtc",
            "timeZone",
            "profiles",
            "localUsage",
            "leagues",
        ],
        "private snapshot root",
    );
    let profile = &snap["profiles"][0];
    assert_only_keys(
        profile,
        &[
            "accountId",
            "alias",
            "provider",
            "connectionState",
            "archived",
            "quota",
            "activity",
            "subscriptions",
        ],
        "snapshot profile",
    );
    assert_ne!(
        profile["accountId"].as_str().unwrap(),
        PROFILE_ID,
        "local profile UUID must never leak into snapshot"
    );

    // Zero private canaries in EITHER Rank upload or Private Sync snapshot.
    for canary in [
        "canary-secret-project-alpha",
        "canary-renamed-proj",
        "canary-file-path-secret",
        "claude-prompt-message-dir",
        "canary-codex-path",
        "secret-workspace",
        "canary-session-prompt-text-001",
        "canary-email@example.invalid",
        "Work Laptop",
        "80000000-0000-4000-8000-000000000099",
        "canary-provider-limit-id",
        "canary-secret-limit-label",
        "canary-secret-subscription-plan",
        "canary-secret-tier",
        PROFILE_ID,
        BINDING_ID,
        &"a".repeat(64),
    ] {
        assert!(
            !board_json_text.contains(canary),
            "board upload leaked canary: {canary}"
        );
        assert!(
            !snap_text.contains(canary),
            "private snapshot leaked canary: {canary}"
        );
    }
}

#[test]
fn fresh_link_refuses_upload_before_explicit_sharing_review_p10() {
    let (_dir, mut storage) = seed_rich_workspace();
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).unwrap();
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .expect("enroll private sync");

    let enrolled = storage.private_sync_enrollment().unwrap().unwrap();
    assert!(!enrolled.reviewed, "fresh link must start unreviewed");
    assert_eq!(
        storage.queue_private_sync_snapshot(NOW_UTC, "Asia/Kolkata", TODAY),
        Err(BuildError::Unreviewed)
    );
    assert_eq!(
        storage.queue_private_sync_snapshot_if_changed(NOW_UTC, "Asia/Kolkata", TODAY, None),
        Err(BuildError::Unreviewed)
    );
    assert!(storage.pending_private_sync().unwrap().is_none());

    // Explicit Start sharing excluding codex logs uploads only approved sources.
    let mut excluded = BTreeSet::new();
    excluded.insert(SharedSource::Tool("codex".into()));
    storage
        .set_private_sync_sharing(sync_id, &excluded)
        .expect("approve sharing selection");
    let rev = storage
        .queue_private_sync_snapshot(NOW_UTC, "Asia/Kolkata", TODAY)
        .expect("queue after explicit review");
    assert_eq!(rev, 1);

    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let pending = storage.pending_private_sync().unwrap().unwrap();
    let (epoch, key_bytes) = state.key().browser_link_key();
    let snap = open_v1_packet(sync_id, epoch, key_bytes, pending.packet.as_bytes());
    let grouped = snap["localUsage"]["grouped"].as_array().unwrap();
    let legacy = snap["localUsage"]["legacy"].as_array().unwrap();
    assert_eq!(grouped.len(), 1);
    assert_eq!(grouped[0]["tool"], "claude");
    assert!(legacy.is_empty(), "excluded codex tool must not upload");
}

#[test]
fn private_snapshot_preserves_exact_parity_and_includes_rust_pace_sc049_at134() {
    let (_dir, mut storage) = seed_rich_workspace();
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).unwrap();
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .expect("enroll private sync");
    storage
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .expect("approve sharing");
    storage
        .queue_private_sync_snapshot(NOW_UTC, "Asia/Kolkata", TODAY)
        .expect("queue snapshot");

    let state = storage.private_sync_enrollment().unwrap().unwrap();
    let pending = storage.pending_private_sync().unwrap().unwrap();
    let (epoch, key_bytes) = state.key().browser_link_key();
    let snap = open_v1_packet(sync_id, epoch, key_bytes, pending.packet.as_bytes());

    // Local usage parity: exact counts, null vs zero estimate, retained flag, timezone.
    let local_read = storage
        .local_usage_read("2025-12-20", TODAY)
        .expect("local usage read");
    let claude_local = local_read
        .grouped
        .iter()
        .find(|g| g.scope.tool == "claude")
        .expect("claude grouped read");
    let claude_snap = snap["localUsage"]["grouped"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["tool"] == "claude")
        .expect("claude in snapshot");
    assert_eq!(claude_snap["timeZone"], "Asia/Kolkata");
    assert_eq!(
        claude_snap["datedTotal"]["totalTokens"],
        claude_local
            .dated_total
            .as_ref()
            .unwrap()
            .total_tokens
            .to_string()
    );
    assert!(
        claude_snap["datedTotal"]["estimatedValueMicros"].is_null(),
        "unknown model keeps combined estimate null"
    );
    let dated = claude_snap["dated"].as_array().unwrap();
    let dec18 = dated.iter().find(|d| d["date"] == "2026-12-18").unwrap();
    assert_eq!(
        dec18["retained"], true,
        "logs_gone coverage must survive sync"
    );
    assert_eq!(dec18["totalTokens"], "1500");
    assert_eq!(dec18["estimatedValueMicros"], "0", "measured zero stays 0");
    let dec19 = dated.iter().find(|d| d["date"] == TODAY).unwrap();
    assert_eq!(dec19["totalTokens"], "2400");
    assert!(
        dec19["estimatedValueMicros"].is_null(),
        "missing estimate stays null"
    );

    // Activity exact value > 2^53-1 survives as decimal string.
    assert_eq!(
        snap["profiles"][0]["activity"]["lifetimeTokens"],
        "9007199254740993"
    );

    // SC-049: One Rust calculation feeds every surface including the website snapshot.
    // Compute expected pace directly via the canonical Rust function.
    let end_ms = jiff::Timestamp::from_second(1_797_681_600)
        .unwrap()
        .as_millisecond();
    let points: Vec<PacePoint> = (0..=15_u8)
        .rev()
        .map(|step| PacePoint {
            at_ms: end_ms - i64::from(step) * 144_000,
            used_percent: 60 - step,
        })
        .collect();
    let expected_pace = window_pace(&PaceInput {
        bounds: Bounds::Fixed {
            start_ms: end_ms - 2 * 3_600_000,
            end_ms: end_ms + 2 * 3_600_000,
        },
        points,
        fresh: true,
        complete: true,
    });
    assert_eq!(expected_pace.state, PaceState::FastBurn);
    assert_eq!(expected_pace.even_pace_bp, Some(5_000));
    assert_eq!(expected_pace.rate_bp_per_hour, Some(2_500));
    assert_eq!(expected_pace.projected_used_bp, Some(11_000));

    let primary = &snap["profiles"][0]["quota"]["limits"][0]["primary"];
    let snap_pace = primary.get("pace").unwrap_or_else(|| {
        panic!("SC-049 / AT-134: private snapshot quota window is missing Rust-computed `pace` field: {primary}")
    });
    assert_eq!(snap_pace["state"], expected_pace.state.as_str());
    assert_eq!(snap_pace["evenPaceBp"], 5_000);
    assert_eq!(snap_pace["rateBpPerHour"], 2_500);
    assert_eq!(snap_pace["projectedUsedBp"], 11_000);
}

fn pseudo_model(seed: &mut u64) -> String {
    const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut out = String::with_capacity(116);
    out.push_str("m-");
    for _ in 0..114 {
        let mut x = *seed;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        *seed = x;
        out.push(ALPHABET[(x as usize) % ALPHABET.len()] as char);
    }
    out
}

fn seed_high_entropy_days(
    storage: &mut Storage,
    dir: &tempfile::TempDir,
    days: i64,
    models_per_day: usize,
) -> String {
    let source = storage
        .set_log_source(
            "claude",
            dir.path().join("bulk-logs").to_str().unwrap(),
            LogConsent::Granted,
            NOW_UTC,
        )
        .expect("grant bulk source");
    let end_date: jiff::civil::Date = TODAY.parse().unwrap();
    let start_date = end_date
        .checked_sub(jiff::Span::new().days(days - 1))
        .unwrap();
    let mut seed: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut periods = Vec::with_capacity(days as usize);
    for offset in 0..days {
        let day = start_date
            .checked_add(jiff::Span::new().days(offset))
            .unwrap()
            .to_string();
        let mut models = Vec::with_capacity(models_per_day);
        let mut total = 0u64;
        for _ in 0..models_per_day {
            let name = pseudo_model(&mut seed);
            let t = 100 + (seed % 900);
            total += t;
            models.push(ModelDetail {
                model: name,
                total_tokens: Some(t),
                details: TokenDetails {
                    input_tokens: Some(t),
                    output_tokens: Some(0),
                    cache_write_tokens: Some(0),
                    cache_read_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: Some(t * 2),
            });
        }
        periods.push(AgentPeriod {
            period: UsagePeriod::Day(day),
            total_tokens: total,
            details: TokenDetails {
                input_tokens: Some(total),
                output_tokens: Some(0),
                cache_write_tokens: Some(0),
                cache_read_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: Some(total * 2),
            models,
        });
    }
    storage
        .save_grouped_local_scan(&GroupedLocalScan {
            tool: "claude",
            source_ids: std::slice::from_ref(&source.id),
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: NOW_UTC,
            periods: &periods,
            sessions: None,
        })
        .expect("save high-entropy grouped scan");
    start_date.to_string()
}

#[test]
fn large_365_day_snapshot_queues_without_silently_shortening_period_ou_scale_002() {
    // Case A: 365 days compressed > 1 MiB while 90 days fits < 1 MiB.
    // SRS §17 / OU-SCALE-002 forbid silently shortening 365 days to 90 or 30 days.
    let dir_a = private_dir();
    let mut storage_a = Storage::create(&dir_a.path().join("bulk-365.db"), &DB_KEY).unwrap();
    let from_365 = seed_high_entropy_days(&mut storage_a, &dir_a, 365, 42);
    let sync_id = Uuid::parse_str(SYNC_DEVICE_ID).unwrap();
    storage_a
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .unwrap();
    storage_a
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .unwrap();
    let rev_a = storage_a
        .queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY)
        .expect("365-day snapshot >1 MiB compressed must queue as multipart without TooLarge");
    assert_eq!(rev_a, 1);
    assert_eq!(
        storage_a.queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY),
        Err(BuildError::Pending),
        "queued large 365-day snapshot must block overlapping revision with BuildError::Pending"
    );
    if let Some(pending) = storage_a.pending_private_sync().unwrap() {
        let state = storage_a.private_sync_enrollment().unwrap().unwrap();
        let (epoch, key_bytes) = state.key().browser_link_key();
        let bytes = pending.packet.as_bytes();
        if bytes.get(4) == Some(&1) {
            let snap = open_v1_packet(sync_id, epoch, key_bytes, bytes);
            assert_eq!(
                snap["localUsage"]["fromDate"], from_365,
                "OU-SCALE-002 / SRS §17: must NEVER silently shorten 365-day period to 90 or 30 days"
            );
        }
    }

    // Case B: Even a 30-day window exceeds 1 MiB compressed (~1.3 MiB gzipped, < 4 MiB plaintext).
    // Must queue cleanly via multipart rather than returning Err(BuildError::TooLarge).
    let dir_b = private_dir();
    let mut storage_b = Storage::create(&dir_b.path().join("bulk-30.db"), &DB_KEY).unwrap();
    let _from_30 = seed_high_entropy_days(&mut storage_b, &dir_b, 30, 480);
    storage_b
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .unwrap();
    storage_b
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .unwrap();
    let rev_b = storage_b
        .queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY)
        .expect(
            "snapshot exceeding single-packet 1 MiB cap must queue via multipart, not TooLarge",
        );
    assert_eq!(rev_b, 1);
    assert_eq!(
        storage_b.queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY),
        Err(BuildError::Pending),
        "queued multipart snapshot must block overlapping revision with BuildError::Pending"
    );
}
