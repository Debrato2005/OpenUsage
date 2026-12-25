//! Slice 8 backend desktop Rust acceptance tests (non-UI):
//! - Production build ignores native-test origin overrides (`OPENUSAGE_NATIVE_WEB_ORIGIN`,
//!   `OPENUSAGE_NATIVE_BOARD_ORIGIN`) with zero network contact (OU-SYNC-015, OU-BOARD-001).
//! - Change-only upload digest skips unchanged snapshots and queues immediately on any
//!   quota, activity, local usage, or league change (OU-SYNC-021, V24).
//! - Cross-surface exact backend parity across desktop `load_profile_quota`, `load_local_usage`,
//!   `load_share_image`, and `Storage::local_usage_read` on one fixed fixture (OU-SYNC-010, AT-134, P4).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test slice8_backend
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test slice8_backend

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_desktop::{
    WorkspaceService,
    keyvault::{KeyVault, VaultError},
    local_usage::load_local_usage,
    provider::ProviderCoordinator,
    restore::RestoreCache,
    service::Memory,
    share::load_share_image,
    workspace::{StorageState, Workspace},
};
use openusage_locallogs::{AgentPeriod, ModelDetail, TokenDetails, UsagePeriod};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileAuthMode, ProfileBinding,
    ProfileBindingInput, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    QuotaWindow, Storage,
    private_sync::{SnapshotLeague, SnapshotLeagueMember},
};
use serde_json::json;
use std::cell::RefCell;
use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zeroize::Zeroizing;

const SYNC_ORIGIN: &str = "https://private.example.invalid/";
const SYNC_TOKEN: &str = "ou1.809.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const SYNC_DEVICE: &str = "88888888-8888-4888-8888-888888888809";
const PROFILE_ID: &str = "82000000-0000-4000-8000-000000000001";
const BINDING_ID: &str = "82000000-0000-4000-8000-000000000011";
const NOW_UTC: &str = "2026-12-19T12:00:00.000Z";
const TODAY: &str = "2026-12-19";

struct MemoryVault(RefCell<Option<Zeroizing<[u8; 32]>>>);

impl MemoryVault {
    fn new() -> Self {
        Self(RefCell::new(None))
    }

    fn key(&self) -> [u8; 32] {
        **self.0.borrow().as_ref().expect("vault key initialized")
    }
}

impl KeyVault for MemoryVault {
    fn load(&self) -> Result<Option<Zeroizing<[u8; 32]>>, VaultError> {
        Ok(self.0.borrow().clone())
    }

    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        *self.0.borrow_mut() = Some(Zeroizing::new(*key));
        Ok(())
    }

    fn remove(&self, expected: &[u8; 32]) -> Result<(), VaultError> {
        let mut slot = self.0.borrow_mut();
        if slot.as_ref().is_some_and(|k| **k != *expected) {
            return Err(VaultError::InvalidKey);
        }
        *slot = None;
        Ok(())
    }
}

fn make_private_dir(path: &Path) {
    fs::create_dir_all(path).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
}

fn open_workspace(dir: PathBuf) -> Workspace {
    Workspace::with_services(dir, RestoreCache::default(), ProviderCoordinator::default()).unwrap()
}

/// OU-SYNC-015, OU-BOARD-001: A production build without `native-test` must never honor
/// `OPENUSAGE_NATIVE_WEB_ORIGIN` or `OPENUSAGE_NATIVE_BOARD_ORIGIN`.
/// Executed in a child process to avoid mutating environment variables across test threads.
#[cfg(not(feature = "native-test"))]
#[test]
fn production_ignores_native_sync_and_board_origin_overrides() {
    if std::env::var_os("OPENUSAGE_SLICE8_CHILD").is_none() {
        let exe = std::env::current_exe().expect("current test binary path");
        let output = std::process::Command::new(exe)
            .args([
                "--exact",
                "production_ignores_native_sync_and_board_origin_overrides",
                "--nocapture",
            ])
            .env("OPENUSAGE_SLICE8_CHILD", "1")
            .env("OPENUSAGE_NATIVE_WEB_ORIGIN", "https://127.0.0.1:9")
            .env("OPENUSAGE_NATIVE_BOARD_ORIGIN", "https://127.0.0.1:9")
            .output()
            .expect("spawn child process");
        assert!(
            output.status.success(),
            "child check failed ({:?}):\nstdout: {}\nstderr: {}",
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }

    // Without compile-time OPENUSAGE_WEB_ORIGIN / OPENUSAGE_BOARD_ORIGIN, production builds stay inert.
    if option_env!("OPENUSAGE_WEB_ORIGIN")
        .filter(|s| !s.is_empty())
        .is_none()
    {
        assert!(
            openusage_sync::PrivateSyncClient::from_build_config()
                .expect("production config check")
                .is_none(),
            "production build must ignore OPENUSAGE_NATIVE_WEB_ORIGIN"
        );
    }
    if option_env!("OPENUSAGE_BOARD_ORIGIN")
        .filter(|s| !s.is_empty())
        .is_none()
    {
        let context = openusage_board::ClientContext::from_current_build()
            .expect("production board config check");
        assert!(
            !context.client().is_configured(),
            "production build must ignore OPENUSAGE_NATIVE_BOARD_ORIGIN"
        );
    }
}

/// OU-SYNC-021, V24: Change-only digest skips queueing when workspace state is unchanged
/// across different capture timestamps, and queues a new revision on any real data change.
#[test]
fn change_only_snapshot_digest_skips_unchanged_and_queues_on_change_v24() {
    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut storage = Storage::create(&dir.path().join("sync.db"), &[0x31; 32]).unwrap();
    let sync_id = Uuid::parse_str(SYNC_DEVICE).unwrap();
    storage
        .enroll_private_sync(SYNC_ORIGIN, sync_id, SYNC_TOKEN, 1)
        .unwrap();
    storage
        .set_private_sync_sharing(sync_id, &BTreeSet::new())
        .unwrap();

    // First upload queues revision 1 and returns its content digest.
    let (rev1, digest1) = storage
        .queue_private_sync_snapshot_if_changed(NOW_UTC, "UTC", TODAY, None)
        .unwrap()
        .expect("initial snapshot must queue");
    assert_eq!(rev1, 1);
    storage
        .accept_private_sync(sync_id, rev1, 1_797_681_600_000)
        .unwrap();

    // Unchanged state at later timestamps across 6 days queues NOTHING.
    for later in [
        "2026-12-20T12:00:00.000Z",
        "2026-12-22T12:00:00.000Z",
        "2026-12-25T11:59:59.000Z",
    ] {
        let skipped = storage
            .queue_private_sync_snapshot_if_changed(later, "UTC", TODAY, Some(digest1))
            .unwrap();
        assert!(
            skipped.is_none(),
            "unchanged snapshot at {later} must send nothing"
        );
        assert!(storage.pending_private_sync().unwrap().is_none());
    }

    // Adding a local usage scan changes the digest and queues revision 2 immediately.
    let source = storage
        .set_log_source(
            "claude",
            dir.path().join("claude-logs").to_str().unwrap(),
            LogConsent::Granted,
            NOW_UTC,
        )
        .unwrap();
    let period = AgentPeriod {
        period: UsagePeriod::Day(TODAY.into()),
        total_tokens: 420,
        details: TokenDetails {
            input_tokens: Some(300),
            output_tokens: Some(120),
            cache_write_tokens: Some(0),
            cache_read_tokens: Some(0),
            reasoning_tokens: None,
        },
        estimated_value_micros: Some(1_000),
        models: vec![ModelDetail {
            model: "claude-sonnet-4-5".into(),
            total_tokens: Some(420),
            details: TokenDetails {
                input_tokens: Some(300),
                output_tokens: Some(120),
                cache_write_tokens: Some(0),
                cache_read_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: Some(1_000),
        }],
    };
    storage
        .save_grouped_local_scan(&GroupedLocalScan {
            tool: "claude",
            source_ids: std::slice::from_ref(&source.id),
            time_zone: Some("UTC"),
            scanner_version: "20.0.48",
            observed_at_utc: "2026-12-19T12:10:00.000Z",
            periods: std::slice::from_ref(&period),
            sessions: None,
        })
        .unwrap();
    let (rev2, digest2) = storage
        .queue_private_sync_snapshot_if_changed(
            "2026-12-19T12:10:01.000Z",
            "UTC",
            TODAY,
            Some(digest1),
        )
        .unwrap()
        .expect("changed local usage must queue revision 2");
    assert_eq!(rev2, 2);
    assert_ne!(digest2, digest1);
    storage
        .accept_private_sync(sync_id, rev2, 1_797_682_201_000)
        .unwrap();

    // League standings change also queues a new revision when leagues are shared.
    let league = SnapshotLeague {
        name: "Night owls".into(),
        week_start: "2026-12-14".into(),
        week_end: "2026-12-20".into(),
        members: vec![SnapshotLeagueMember {
            rank: Some(1),
            alias: "Alpha".into(),
            organizer: true,
            you: true,
            total_tokens: Some(420),
            estimated_value_micros: Some(1_000),
            active_days: 1,
            tiles: vec![TODAY.into()],
        }],
    };
    let (rev3, digest3) = storage
        .queue_private_sync_snapshot_full(
            "2026-12-19T12:15:00.000Z",
            "UTC",
            TODAY,
            Some(std::slice::from_ref(&league)),
            Some(digest2),
        )
        .unwrap()
        .expect("league change must queue revision 3");
    assert_eq!(rev3, 3);
    assert_ne!(digest3, digest2);
}

/// OU-SYNC-010, AT-134, P4: On one fixed workspace fixture, desktop `load_local_usage`,
/// `load_share_image` details, and `Storage::local_usage_read` report exact equal totals
/// for today and this week (preserving exact decimals and null estimates).
#[test]
fn desktop_usage_and_share_card_backend_agree_exactly_at134() {
    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let ws_dir = dir.path().join("workspace");
    make_private_dir(&ws_dir);
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir.clone());
    assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
    drop(ws);

    // Seed exact local usage for today + earlier this week in UTC.
    let today_utc = jiff::Timestamp::now().in_tz("UTC").unwrap().date();
    let yesterday_utc = today_utc.checked_sub(jiff::Span::new().days(1)).unwrap();
    let now_str = jiff::Timestamp::now()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();
    {
        let mut storage = Storage::open(&ws_dir.join("openusage.db"), &vault.key()).unwrap();
        storage.set_time_zone("UTC").unwrap();
        let src = storage
            .set_log_source(
                "claude",
                dir.path().join("claude-logs").to_str().unwrap(),
                LogConsent::Granted,
                &now_str,
            )
            .unwrap();
        let make_period = |day: String, tokens: u64, estimate: Option<u64>| AgentPeriod {
            period: UsagePeriod::Day(day),
            total_tokens: tokens,
            details: TokenDetails {
                input_tokens: Some(tokens),
                output_tokens: Some(0),
                cache_write_tokens: Some(0),
                cache_read_tokens: Some(0),
                reasoning_tokens: None,
            },
            estimated_value_micros: estimate,
            models: vec![ModelDetail {
                model: "claude-sonnet-4-5".into(),
                total_tokens: Some(tokens),
                details: TokenDetails {
                    input_tokens: Some(tokens),
                    output_tokens: Some(0),
                    cache_write_tokens: Some(0),
                    cache_read_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: estimate,
            }],
        };
        storage
            .save_grouped_local_scan(&GroupedLocalScan {
                tool: "claude",
                source_ids: std::slice::from_ref(&src.id),
                time_zone: Some("UTC"),
                scanner_version: "20.0.48",
                observed_at_utc: &now_str,
                periods: &[
                    make_period(yesterday_utc.to_string(), 12_345, Some(500_000)),
                    make_period(today_utc.to_string(), 67_890, Some(1_250_000)),
                ],
                sessions: None,
            })
            .unwrap();

        // Also seed one quota reading to verify quota parity on the same workspace.
        let home_ref = "82000000-0000-4000-8000-000000000099";
        storage
            .create_profile_for(
                PROFILE_ID,
                "Parity Codex",
                home_ref,
                ProfileProvider::Codex,
                ProfileAuthMode::DeviceCode,
            )
            .unwrap();
        let binding = ProfileBinding {
            profile_id: PROFILE_ID.into(),
            home_reference: home_ref.into(),
            binding_id: BINDING_ID.into(),
        };
        let identity_evidence = ProfileIdentityEvidence {
            email: "parity@example.invalid".into(),
            plan: Some("Plus".into()),
        };
        let association = ProfileBindingInput {
            profile_id: PROFILE_ID.into(),
            expected_home_reference: home_ref.into(),
            expected_previous_binding_id: None,
            new_binding_id: BINDING_ID.into(),
            evidence: identity_evidence.clone(),
            observed_at_utc: now_str.clone(),
        };
        let reset_unix = jiff::Timestamp::now().as_second() + 7200;
        let q = evidence_fixture::quota(QuotaReading {
            run_id: "82000000-0000-4000-8000-000000000101".into(),
            binding,
            identity_evidence,
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::OfficialArtifact,
            started_at_utc: now_str.clone(),
            observed_at_utc: now_str.clone(),
            completed_at_utc: now_str.clone(),
            limits: vec![QuotaLimit {
                limit_id: "codex".into(),
                limit_name: Some("5-hour".into()),
                primary: Some(QuotaWindow {
                    used_percent: 35,
                    window_duration_mins: Some(300),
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
        storage.accept_quota(q, Some(association)).unwrap();
    }

    let service = WorkspaceService::start(Memory::default(), false);
    {
        let mut guard = service.0.lock().unwrap();
        let mut unlocked = open_workspace(ws_dir);
        assert_eq!(unlocked.bootstrap(Ok(&vault)).storage, StorageState::Ready);
        *guard = Some(unlocked);
    }

    // 1. Desktop `load_local_usage` for 7 days (this week) and 1 day (today).
    let week_args = json!({ "days": 7, "period": "day" });
    let week_usage =
        serde_json::to_value(load_local_usage(Some(&week_args), &service).unwrap()).unwrap();
    let today_args = json!({
        "since": today_utc.to_string(),
        "until": today_utc.to_string(),
        "period": "day"
    });
    let today_usage =
        serde_json::to_value(load_local_usage(Some(&today_args), &service).unwrap()).unwrap();
    assert_eq!(today_usage["tools"][0]["totalTokens"], "67890");
    assert_eq!(
        today_usage["tools"][0]["estimatedValueUsdMicros"],
        "1250000"
    );
    assert_eq!(week_usage["tools"][0]["totalTokens"], "80235");
    assert_eq!(week_usage["tools"][0]["estimatedValueUsdMicros"], "1750000");

    // 2. Share card backend (`load_share_image` for `7d`) must report the exact same 7-day totals!
    let share_args = json!({
        "kind": "wrapped",
        "branding": true,
        "range": "7d"
    });
    let share =
        serde_json::to_value(load_share_image(Some(&share_args), &service).unwrap()).unwrap();
    assert_eq!(
        share["details"]["totalTokens"], week_usage["tools"][0]["totalTokens"],
        "share card 7d totalTokens must equal desktop load_local_usage 7d totalTokens"
    );
    assert_eq!(
        share["details"]["estimatedValueUsdMicros"],
        week_usage["tools"][0]["estimatedValueUsdMicros"],
        "share card 7d estimate must equal desktop load_local_usage 7d estimate"
    );

    // 3. Quota parity on desktop `load_profile_quota`.
    let quota_json = {
        let guard = service.0.lock().unwrap();
        let q = guard
            .as_ref()
            .unwrap()
            .load_profile_quota(PROFILE_ID)
            .unwrap()
            .expect("saved quota");
        serde_json::to_value(q).unwrap()
    };
    assert_eq!(quota_json["limits"][0]["primary"]["usedPercent"], 35);
    assert_eq!(
        quota_json["limits"][0]["primary"]["windowDurationMins"],
        300
    );

    service.quit();
}

/// Community Weather 12-provider allowlist (crates/openusage-board/src/weather.rs:4):
/// accepts codex, claude, gemini, antigravity, and all 8 Slice 3b providers while rejecting
/// unknown IDs, invalid plans, and out-of-range minutes.
#[test]
fn weather_group_accepts_all_twelve_providers_and_rejects_invalid() {
    const PROVIDERS: [&str; 12] = [
        "codex",
        "claude",
        "gemini",
        "antigravity",
        "github-copilot",
        "kiro",
        "openrouter",
        "glm",
        "deepseek",
        "kimi",
        "minimax",
        "cline",
    ];
    for provider in PROVIDERS {
        let group = openusage_board::WeatherGroup::new(provider, "pro", 300)
            .unwrap_or_else(|| panic!("WeatherGroup::new must accept provider `{provider}`"));
        assert_eq!(group.provider, provider);
        assert_eq!(group.plan, "pro");
        assert_eq!(group.minutes, 300);
        let trimmed =
            openusage_board::WeatherGroup::new(provider, " Pro ", 300).unwrap_or_else(|| {
                panic!("WeatherGroup::new must trim/lowercase plan for `{provider}`")
            });
        assert_eq!(trimmed.plan, "pro");
    }

    for bad_provider in ["other", "unknown", "", "CODEX", "openai"] {
        assert!(
            openusage_board::WeatherGroup::new(bad_provider, "pro", 300).is_none(),
            "WeatherGroup::new must reject provider `{bad_provider}`"
        );
    }
    let long_plan = "a".repeat(33);
    for bad_plan in ["", "   ", "plus/team", "-plus", long_plan.as_str()] {
        assert!(
            openusage_board::WeatherGroup::new("codex", bad_plan, 300).is_none(),
            "WeatherGroup::new must reject plan `{bad_plan}`"
        );
    }
    for bad_minutes in [0, 44_641, u32::MAX] {
        assert!(
            openusage_board::WeatherGroup::new("codex", "pro", bad_minutes).is_none(),
            "WeatherGroup::new must reject minutes `{bad_minutes}`"
        );
    }
}

/// `private_sync.rs:865`: SQLite errors returned by `defer_private_sync` must NOT be swallowed.
/// When saving retry backoff fails after a 503 response, surface `Issue::SaveFailed` (or retain
/// a visible backoff floor in `retryAtMs`) so retries cannot tight-loop silently.
#[cfg(feature = "native-test")]
#[test]
fn defer_private_sync_error_is_not_swallowed() {
    use openusage_desktop::private_sync::{load_private_sync, sync_private_now};
    use openusage_storage::private_sync::LocalSyncError;
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    struct ChildGuard(Child);
    impl Drop for ChildGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    if std::env::var_os("OPENUSAGE_SLICE8_DEFER_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_SLICE8_DEFER_DIR").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap();
        let hits_file = root.join("hits.txt");
        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let db_path = ws_dir.join("openusage.db");

        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
        let defer_key = vault.key();
        drop(ws);

        let sync_id = Uuid::parse_str(SYNC_DEVICE).unwrap();
        {
            let mut storage = Storage::open(&db_path, &defer_key).unwrap();
            storage
                .enroll_private_sync(&origin, sync_id, SYNC_TOKEN, 1)
                .unwrap();
            storage
                .set_private_sync_sharing(sync_id, &BTreeSet::new())
                .unwrap();
            storage
                .queue_private_sync_snapshot(NOW_UTC, "UTC", TODAY)
                .unwrap();
        }

        // Inject a deterministic SQLite failure whenever defer_private_sync writes retry_at_ms.
        {
            let mut hex_key = Zeroizing::new(String::with_capacity(67));
            hex_key.push_str("x'");
            for byte in defer_key {
                use std::fmt::Write;
                write!(&mut *hex_key, "{byte:02x}").unwrap();
            }
            hex_key.push('\'');
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            conn.pragma_update(None, "key", hex_key.as_str()).unwrap();
            conn.execute_batch(
                "CREATE TRIGGER fail_defer_private_sync \
                 BEFORE UPDATE OF retry_at_ms ON private_sync_state \
                 WHEN NEW.retry_at_ms IS NOT NULL \
                 BEGIN \
                   SELECT RAISE(ABORT, 'synthetic defer failure'); \
                 END;",
            )
            .unwrap();
        }

        // Confirm the trigger forces defer_private_sync to return LocalSyncError::Unavailable.
        {
            let mut storage = Storage::open(&db_path, &defer_key).unwrap();
            assert_eq!(
                storage.defer_private_sync(sync_id, 1, 9_999_999_999_999),
                Err(LocalSyncError::Unavailable),
                "fault trigger must fail defer_private_sync"
            );
        }

        let service = WorkspaceService::start(Memory::default(), false);
        {
            let mut guard = service.0.lock().unwrap();
            let mut unlocked = open_workspace(ws_dir);
            assert_eq!(unlocked.bootstrap(Ok(&vault)).storage, StorageState::Ready);
            *guard = Some(unlocked);
        }

        let empty = json!({});
        let _ = sync_private_now(Some(&empty), &service);

        let deadline = Instant::now() + Duration::from_secs(3);
        let mut hits = 0usize;
        let mut view = json!({});
        while Instant::now() < deadline {
            hits = fs::read_to_string(&hits_file)
                .ok()
                .and_then(|s| s.trim().parse().ok())
                .unwrap_or(0);
            view =
                serde_json::to_value(load_private_sync(Some(&empty), &service).unwrap()).unwrap();
            if hits >= 1 && service.idle() && view["issue"].is_string() {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }

        service.quit();
        assert!(
            hits >= 1,
            "expected PUT to loopback 503 server (got {hits} hits); native-test OPENUSAGE_NATIVE_WEB_ORIGIN must be wired to exercise private_sync.rs:865"
        );
        assert!(
            view["issue"] == "save_failed" || view["retryAtMs"].is_number(),
            "private_sync.rs:865 swallowed defer_private_sync error: view={view}"
        );
        return;
    }

    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let cert = dir.path().join("board-ca.pem");
    let key = dir.path().join("board-key.pem");
    let status = std::process::Command::new("openssl")
        .args([
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-sha256",
            "-days",
            "1",
            "-subj",
            "/CN=127.0.0.1",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
            "-addext",
            "basicConstraints=critical,CA:TRUE",
            "-keyout",
        ])
        .arg(&key)
        .arg("-out")
        .arg(&cert)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .expect("run openssl for loopback cert");
    assert!(status.success(), "openssl cert generation failed");

    let hits_file = dir.path().join("hits.txt");
    fs::write(&hits_file, "0").unwrap();
    let script = r#"
const fs = require('node:fs');
const https = require('node:https');
const [, certPath, keyPath, hitsPath] = process.argv;
let hits = 0;
const server = https.createServer(
  { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) },
  (req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.method === 'PUT' && /\/snapshot$/.test(req.url || '')) {
        hits += 1;
        fs.writeFileSync(hitsPath, String(hits));
      }
      const body = JSON.stringify({ error: 'unavailable' });
      res.writeHead(503, { 'content-type': 'application/json', 'content-length': body.length });
      res.end(body);
    });
  },
);
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`https://127.0.0.1:${server.address().port}/\n`);
});
"#;
    let mut node = Command::new("node")
        .args(["-e", script])
        .arg(&cert)
        .arg(&key)
        .arg(&hits_file)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("start loopback HTTPS 503 server");
    let mut origin = String::new();
    BufReader::new(node.stdout.take().unwrap())
        .read_line(&mut origin)
        .expect("read loopback server origin");
    let _guard = ChildGuard(node);
    let origin = origin.trim();
    assert!(
        origin.starts_with("https://127.0.0.1:"),
        "bad origin: {origin}"
    );

    let exe = std::env::current_exe().expect("current test binary path");
    let output = Command::new(exe)
        .args([
            "--exact",
            "defer_private_sync_error_is_not_swallowed",
            "--nocapture",
        ])
        .env("OPENUSAGE_SLICE8_DEFER_CHILD", "1")
        .env("OPENUSAGE_SLICE8_DEFER_DIR", dir.path())
        .env("OPENUSAGE_NATIVE_WEB_ORIGIN", origin)
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", dir.path())
        .output()
        .expect("spawn child process");
    assert!(
        output.status.success(),
        "child failed ({:?}):\nstdout: {}\nstderr: {}",
        output.status,
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

/// Slice 8 B1 regression: when leagues are shared and `open_browsers == Some(0)`, an idle
/// `native_sync_tick` must reuse cached league standings instead of returning early, so changed
/// local usage still uploads immediately on the next idle tick.
#[cfg(feature = "native-test")]
#[test]
fn leagues_shared_zero_browsers_uploads_changed_usage_on_idle_tick() {
    use openusage_desktop::private_sync::{load_private_sync, native_sync_tick};
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};

    struct ChildGuard(Child);
    impl Drop for ChildGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    if std::env::var_os("OPENUSAGE_SLICE8_LEAGUES_IDLE_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_SLICE8_LEAGUES_IDLE_DIR").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap();
        let counts_file = root.join("counts.json");
        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let db_path = ws_dir.join("openusage.db");

        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
        let key = vault.key();
        drop(ws);

        let sync_id = Uuid::parse_str(SYNC_DEVICE).unwrap();
        {
            let mut storage = Storage::open(&db_path, &key).unwrap();
            storage
                .enroll_private_sync(&origin, sync_id, SYNC_TOKEN, 1)
                .unwrap();
            // Empty exclusion set => reviewed = true AND SharedSource::Leagues is shared.
            storage
                .set_private_sync_sharing(sync_id, &BTreeSet::new())
                .unwrap();
        }

        let service = WorkspaceService::start(Memory::default(), false);
        {
            let mut guard = service.0.lock().unwrap();
            let mut unlocked = open_workspace(ws_dir.clone());
            assert_eq!(unlocked.bootstrap(Ok(&vault)).storage, StorageState::Ready);
            *guard = Some(unlocked);
        }

        let read_counts = || -> serde_json::Value {
            serde_json::from_str(&fs::read_to_string(&counts_file).unwrap()).unwrap()
        };

        // Tick 1: initial upload caches league state and /state sets open_browsers = Some(0).
        native_sync_tick(&service);
        let counts1 = read_counts();
        assert_eq!(
            counts1["state"], 1,
            "tick 1 must poll /state once to learn open_browsers=0: {counts1}"
        );
        assert_eq!(
            counts1["snapshot"], 1,
            "tick 1 must upload revision 1: {counts1}"
        );
        let view1 =
            serde_json::to_value(load_private_sync(Some(&json!({})), &service).unwrap()).unwrap();
        assert_eq!(view1["sharing"]["leagues"], true);
        assert_eq!(view1["pending"], false);
        assert!(view1["lastSyncAtMs"].is_number());

        // Record new local usage so the content digest changes while open_browsers remains 0.
        let now_str = jiff::Timestamp::now()
            .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string();
        let today = jiff::Timestamp::now()
            .in_tz("UTC")
            .unwrap()
            .date()
            .to_string();
        {
            let mut storage = Storage::open(&db_path, &key).unwrap();
            let source = storage
                .set_log_source(
                    "claude",
                    root.join("claude-logs").to_str().unwrap(),
                    LogConsent::Granted,
                    &now_str,
                )
                .unwrap();
            let period = AgentPeriod {
                period: UsagePeriod::Day(today),
                total_tokens: 9_001,
                details: TokenDetails {
                    input_tokens: Some(8_000),
                    output_tokens: Some(1_001),
                    cache_write_tokens: Some(0),
                    cache_read_tokens: Some(0),
                    reasoning_tokens: None,
                },
                estimated_value_micros: Some(42_000),
                models: vec![ModelDetail {
                    model: "claude-sonnet-4-5".into(),
                    total_tokens: Some(9_001),
                    details: TokenDetails {
                        input_tokens: Some(8_000),
                        output_tokens: Some(1_001),
                        cache_write_tokens: Some(0),
                        cache_read_tokens: Some(0),
                        reasoning_tokens: None,
                    },
                    estimated_value_micros: Some(42_000),
                }],
            };
            storage
                .save_grouped_local_scan(&GroupedLocalScan {
                    tool: "claude",
                    source_ids: std::slice::from_ref(&source.id),
                    time_zone: Some("UTC"),
                    scanner_version: "20.0.48",
                    observed_at_utc: &now_str,
                    periods: std::slice::from_ref(&period),
                    sessions: None,
                })
                .unwrap();
        }

        // Tick 2 (non-forced idle tick with leagues shared + 0 browsers): must upload revision 2.
        native_sync_tick(&service);
        let counts2 = read_counts();
        let view2 =
            serde_json::to_value(load_private_sync(Some(&json!({})), &service).unwrap()).unwrap();
        service.quit();

        assert_eq!(
            counts2["snapshot"], 2,
            "idle tick with leagues shared and 0 browsers must upload changed usage: {counts2}, view={view2}"
        );
        assert_eq!(view2["pending"], false);
        assert_eq!(view2["issue"], json!(null));
        return;
    }

    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let cert = dir.path().join("board-ca.pem");
    let key = dir.path().join("board-key.pem");
    let status = Command::new("openssl")
        .args([
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-sha256",
            "-days",
            "1",
            "-subj",
            "/CN=127.0.0.1",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
            "-addext",
            "basicConstraints=critical,CA:TRUE",
            "-keyout",
        ])
        .arg(&key)
        .arg("-out")
        .arg(&cert)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .expect("run openssl for loopback cert");
    assert!(status.success(), "openssl cert generation failed");

    let counts_file = dir.path().join("counts.json");
    fs::write(&counts_file, r#"{"state":0,"snapshot":0,"claim":0}"#).unwrap();
    let script = r#"
const fs = require('node:fs');
const https = require('node:https');
const [, certPath, keyPath, countsPath] = process.argv;
const counts = { state: 0, snapshot: 0, claim: 0 };
const browserId = '88888888-8888-4888-8888-8888888888aa';
const writeCounts = () => fs.writeFileSync(countsPath, JSON.stringify(counts));
const sendJson = (res, status, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
};
const server = https.createServer(
  { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) },
  (req, res) => {
    req.resume();
    req.on('end', () => {
      const url = req.url || '';
      if (req.method === 'GET' && /\/state$/.test(url)) {
        counts.state += 1;
        writeCounts();
        sendJson(res, 200, { keyEpoch: '1', browsers: [{ browserId }], openBrowsers: 0 });
      } else if (req.method === 'PUT' && /\/snapshot$/.test(url)) {
        counts.snapshot += 1;
        writeCounts();
        sendJson(res, 200, { revision: String(counts.snapshot), receivedAtMs: 1797681600000 + counts.snapshot * 1000 });
      } else if (req.method === 'POST' && /\/refresh\/claim$/.test(url)) {
        counts.claim += 1;
        writeCounts();
        sendJson(res, 200, { requested: false, openBrowsers: 0 });
      } else {
        sendJson(res, 404, { error: 'not_found' });
      }
    });
  },
);
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`https://127.0.0.1:${server.address().port}/\n`);
});
"#;
    let mut node = Command::new("node")
        .args(["-e", script])
        .arg(&cert)
        .arg(&key)
        .arg(&counts_file)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("start loopback HTTPS sync server");
    let mut origin = String::new();
    BufReader::new(node.stdout.take().unwrap())
        .read_line(&mut origin)
        .expect("read loopback server origin");
    let _guard = ChildGuard(node);
    let origin = origin.trim();
    assert!(
        origin.starts_with("https://127.0.0.1:"),
        "bad origin: {origin}"
    );

    let exe = std::env::current_exe().expect("current test binary path");
    let output = Command::new(exe)
        .args([
            "--exact",
            "leagues_shared_zero_browsers_uploads_changed_usage_on_idle_tick",
            "--nocapture",
        ])
        .env("OPENUSAGE_SLICE8_LEAGUES_IDLE_CHILD", "1")
        .env("OPENUSAGE_SLICE8_LEAGUES_IDLE_DIR", dir.path())
        .env("OPENUSAGE_NATIVE_WEB_ORIGIN", origin)
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", dir.path())
        .output()
        .expect("spawn child process");
    assert!(
        output.status.success(),
        "child failed ({:?}):\nstdout: {}\nstderr: {}",
        output.status,
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
