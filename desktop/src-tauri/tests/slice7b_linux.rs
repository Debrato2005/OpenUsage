//! Slice 7b Rust acceptance checks:
//! - Production build ignores native-test Codex release pin overrides (OU-DIST-003, OU-PROTO-005).
//! - Offline profiles mark saved quota and activity (including daily buckets) as Stale regardless
//!   of age, while keeping clock-skew future timestamps Unknown (OU-DATA-024, OU-STATE-009).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test slice7b_linux
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test slice7b_linux

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_desktop::{
    keyvault::{KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::{StorageState, Workspace},
};
use openusage_storage::{
    ActivityDayValue, ActivityReading, ActivitySourceKind, ActivitySummaryValues, ProfileAuthMode,
    ProfileBinding, ProfileBindingInput, ProfileConnectionState, ProfileIdentityEvidence,
    ProfileProvider, QuotaLimit, QuotaReading, QuotaWindow, Storage,
};
use std::cell::RefCell;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use zeroize::Zeroizing;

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

fn open_workspace(dir: PathBuf) -> Workspace {
    Workspace::with_services(dir, RestoreCache::default(), ProviderCoordinator::default()).unwrap()
}

fn utc(time: SystemTime) -> String {
    jiff::Timestamp::try_from(time)
        .unwrap()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn uuid(n: u32) -> String {
    format!("70000000-0000-4000-8000-{n:012}")
}

fn make_private_dir(path: &Path) {
    fs::create_dir_all(path).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
}

/// OU-DIST-003, OU-PROTO-005: a production build without `native-test` must never honor
/// `OPENUSAGE_NATIVE_CODEX_RELEASE_*` environment variables when verifying Codex executables.
/// Runs the check in a child process so no env var is mutated in the multithreaded test runner.
#[cfg(not(feature = "native-test"))]
#[test]
fn production_ignores_codex_download_test_overrides() {
    use openusage_desktop::provider::ExecutableSourceKind;
    use sha2::{Digest, Sha256};

    let script = b"#!/bin/sh\necho synthetic-codex\nexit 0\n";
    let digest = {
        let hash = Sha256::digest(script);
        let mut out = String::with_capacity(64);
        for byte in hash {
            out.push_str(&format!("{byte:02x}"));
        }
        out
    };

    if std::env::var_os("OPENUSAGE_SLICE7B_CHILD").is_none() {
        let exe = std::env::current_exe().expect("current test binary path");
        let output = std::process::Command::new(exe)
            .args([
                "--exact",
                "production_ignores_codex_download_test_overrides",
                "--nocapture",
            ])
            .env("OPENUSAGE_SLICE7B_CHILD", "1")
            .env(
                "OPENUSAGE_NATIVE_CODEX_RELEASE_URL",
                "http://127.0.0.1:9/codex.tar.gz",
            )
            .env("OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256", &digest)
            .env("OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256", &digest)
            .output()
            .expect("spawn child test process");
        assert!(
            output.status.success(),
            "child check failed ({:?}):\nstdout: {}\nstderr: {}",
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }

    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path().join("openusage-codex");
    fs::write(&bin, script).unwrap();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();

    let ws_dir = dir.path().join("workspace");
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir);
    ws.setup(Ok(&vault)).unwrap();

    let inspected = ws.inspect_provider_executable(bin.to_str().unwrap());
    let prepared =
        ProviderCoordinator::default().prepare_connection(&bin, &dir.path().join("profiles"));

    let candidate = inspected.expect("inspect should describe unverified executable");
    assert_eq!(candidate.source_kind, ExecutableSourceKind::Unverified);
    assert!(!candidate.source_verified);
    assert!(
        prepared.is_err(),
        "production build must refuse synthetic test Codex pin: {prepared:?}"
    );
}

/// OU-DATA-024, OU-STATE-009: when a profile is Offline, its displayed provider quota and
/// activity readings (including daily buckets) are labeled Stale regardless of age (both in-session
/// and after restart), suppressing live pace, while clock-skew future timestamps remain Unknown.
#[test]
fn offline_profile_activity_and_quota_are_stale_regardless_of_age() {
    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    make_private_dir(&ws_dir);
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir.clone());
    assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
    let created = ws
        .create_profile_for(
            "Offline Synthetic",
            ProfileProvider::Codex,
            ProfileAuthMode::DeviceCode,
        )
        .unwrap();
    let profile_id = created.profiles[0].id.clone();
    drop(ws);

    let key = vault.key();
    let db = ws_dir.join("openusage.db");
    let now = SystemTime::now();
    let observed_recent = utc(now - Duration::from_secs(60));
    let observed_earlier = utc(now - Duration::from_secs(31 * 60));
    let reset_unix = (now + Duration::from_secs(3 * 3600))
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;

    let mut storage = Storage::open(&db, &key).unwrap();
    let rev = storage.restore_state().unwrap().revision;
    let home_ref = storage
        .restore_home_mappings(&rev)
        .unwrap()
        .into_iter()
        .find(|h| h.profile_id == profile_id)
        .unwrap()
        .managed_home_reference;
    let binding_id = uuid(99);
    let binding = ProfileBinding {
        profile_id: profile_id.clone(),
        home_reference: home_ref.clone(),
        binding_id: binding_id.clone(),
    };
    let evidence = ProfileIdentityEvidence {
        email: "offline-synthetic@example.invalid".into(),
        plan: Some("pro".into()),
    };

    // Two quota readings 30 minutes apart in the same 5-hour window so pace would be active if Fresh.
    for (idx, (obs, used)) in [(&observed_earlier, 20u8), (&observed_recent, 45u8)]
        .into_iter()
        .enumerate()
    {
        let association = (idx == 0).then(|| ProfileBindingInput {
            profile_id: profile_id.clone(),
            expected_home_reference: home_ref.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: obs.clone(),
        });
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: uuid(10 + idx as u32),
                    binding: binding.clone(),
                    identity_evidence: evidence.clone(),
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::OfficialArtifact,
                    started_at_utc: obs.clone(),
                    observed_at_utc: obs.clone(),
                    completed_at_utc: obs.clone(),
                    limits: vec![QuotaLimit {
                        limit_id: "codex".into(),
                        limit_name: Some("Five-hour".into()),
                        primary: Some(QuotaWindow {
                            used_percent: used,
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
                }),
                association,
            )
            .unwrap();
    }

    // Recent accepted activity reading (1 minute old) with daily buckets.
    storage
        .accept_activity(evidence_fixture::activity(ActivityReading {
            run_id: uuid(20),
            binding: binding.clone(),
            identity_evidence: evidence.clone(),
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::OfficialArtifact,
            started_at_utc: observed_recent.clone(),
            observed_at_utc: observed_recent.clone(),
            completed_at_utc: observed_recent.clone(),
            summary: ActivitySummaryValues {
                lifetime_tokens: Some("5000".into()),
                peak_daily_tokens: Some("3000".into()),
                longest_running_turn_sec: Some("42".into()),
                current_streak_days: Some("2".into()),
                longest_streak_days: Some("4".into()),
            },
            daily_usage: Some(vec![ActivityDayValue {
                provider_date: "2026-12-19".into(),
                tokens: "3000".into(),
            }]),
            evidence: None,
        }))
        .unwrap();

    // Mark the account Offline while its readings are only 60 seconds old.
    storage
        .record_profile_connection(&profile_id, &home_ref, ProfileConnectionState::Offline)
        .unwrap();
    drop(storage);

    // Reopen workspace (fresh process session) and inspect desktop IPC views.
    let mut reopened = open_workspace(ws_dir.clone());
    assert_eq!(reopened.bootstrap(Ok(&vault)).storage, StorageState::Ready);

    let quota = serde_json::to_value(
        reopened
            .load_profile_quota(&profile_id)
            .unwrap()
            .expect("saved quota must survive offline"),
    )
    .unwrap();
    assert_eq!(
        quota["freshness"], "stale",
        "OU-DATA-024: offline quota must be stale regardless of age: {quota}"
    );
    assert_eq!(
        quota["limits"][0]["primary"]["usedPercent"], 45,
        "prior accepted quota value must stay intact"
    );
    assert_eq!(
        quota["limits"][0]["primary"]["pace"]["state"], "not_available",
        "stale offline quota must not report live pace"
    );

    let activity = serde_json::to_value(
        reopened
            .load_profile_activity(&profile_id)
            .unwrap()
            .expect("saved activity must survive offline"),
    )
    .unwrap();
    assert_eq!(
        activity["freshness"], "stale",
        "OU-DATA-024: offline activity summary must be stale regardless of age: {activity}"
    );
    assert_eq!(
        activity["summary"]["lifetimeTokens"], "5000",
        "prior accepted activity must stay intact"
    );
    assert_eq!(
        activity["dailyUsageBuckets"][0]["freshness"], "stale",
        "OU-DATA-024: offline daily bucket must be stale regardless of age"
    );
    drop(reopened);

    // Clock-skew future timestamp remains Unknown even when Offline (OU-STATE-009).
    let future = utc(SystemTime::now() + Duration::from_secs(3600));
    let mut storage = Storage::open(&db, &key).unwrap();
    storage
        .accept_quota(
            evidence_fixture::quota(QuotaReading {
                run_id: uuid(30),
                binding,
                identity_evidence: evidence,
                provider_version: "0.163.0".into(),
                source_kind: ActivitySourceKind::OfficialArtifact,
                started_at_utc: future.clone(),
                observed_at_utc: future.clone(),
                completed_at_utc: future,
                limits: vec![QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: Some("Five-hour".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 50,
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
            }),
            None,
        )
        .unwrap();
    drop(storage);

    let mut reopened = open_workspace(ws_dir);
    assert_eq!(reopened.bootstrap(Ok(&vault)).storage, StorageState::Ready);
    let future_quota =
        serde_json::to_value(reopened.load_profile_quota(&profile_id).unwrap().unwrap()).unwrap();
    assert_eq!(
        future_quota["freshness"], "unknown",
        "future observation timestamp stays unknown even while offline"
    );
}
