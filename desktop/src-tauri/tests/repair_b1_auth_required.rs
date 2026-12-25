//! Repair B1 regression test (`desktop/src-tauri/src/workspace/connections.rs:985-1058`):
//! When an adapter returns `AuthRequired` with a stale `observed_at_utc` relative to a newer
//! accepted reading, `record_operational_failure` returns `StorageError::InvalidAlertEvidence`.
//! The workspace must NOT turn that into `CommandError::StorageUnavailable` and must still commit
//! `ProfileConnectionState::AuthenticationRequired` and return `status: "auth_required"`.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test repair_b1_auth_required
#![cfg(all(unix, feature = "native-test"))]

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
    workspace::{Workspace, connections::refresh_direct},
};
use openusage_storage::{
    ActivitySourceKind, OperationalFailure, OperationalFailureKind, ProfileBinding,
    ProfileBindingInput, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    QuotaWindow, Storage, StorageError,
};
use serde_json::json;
use std::{
    cell::RefCell,
    fs,
    io::{Read, Write},
    net::TcpListener,
    os::unix::fs::PermissionsExt,
    path::PathBuf,
    process::Command,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use zeroize::Zeroizing;

const CLOCK_AT: &str = "2026-12-20T12:00:00Z";
const CLOCK_UTC: &str = "2026-12-20T12:00:00.000Z";
const NEWER_UTC: &str = "2026-12-21T12:00:00.000Z";

struct MemoryVault(RefCell<Option<Zeroizing<[u8; 32]>>>);

impl MemoryVault {
    fn new() -> Self {
        Self(RefCell::new(None))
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

fn spawn_401_server() -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind loopback 401 server");
    let addr = listener.local_addr().expect("local addr");
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            let _ = stream.flush();
        }
    });
    (format!("http://127.0.0.1:{}", addr.port()), handle)
}

#[test]
fn rejected_sign_in_with_stale_reading_ignores_invalid_alert_evidence_and_commits_auth_required() {
    if std::env::var_os("OPENUSAGE_REPAIR_B1_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let ws_dir = root.join("workspace");
        fs::create_dir_all(&ws_dir).unwrap();
        fs::set_permissions(&ws_dir, fs::Permissions::from_mode(0o700)).unwrap();

        let (origin, server) = spawn_401_server();
        let vault = MemoryVault::new();
        let mut ws = Workspace::with_services(
            ws_dir.clone(),
            RestoreCache::default(),
            ProviderCoordinator::default(),
        )
        .unwrap();
        ws.setup(Ok(&vault)).unwrap();
        let db_key = vault.load().unwrap().unwrap();
        ws.native_step(json!({ "op": "adapters", "origin": origin }))
            .expect("configure loopback adapter origin under virtual clock");

        let profiles = ws
            .add_adapter_key_profile(
                ProfileProvider::OpenRouter,
                "Repair B1 OpenRouter",
                Zeroizing::new(b"sk-synthetic-repair-b1".to_vec()),
            )
            .expect("create openrouter api-key profile");
        let profile = &profiles.profiles[0];
        let profile_id = profile.id.clone();
        assert_eq!(profile.connection_state, "connected");

        // Seed a newer accepted reading so the virtual-clock AuthRequired failure at CLOCK_UTC
        // hits `newest > failure.observed_at_utc` and produces `StorageError::InvalidAlertEvidence`.
        let db_path = ws_dir.join("openusage.db");
        let home_ref: String = {
            let mut hex_key = Zeroizing::new(String::with_capacity(67));
            hex_key.push_str("x'");
            for byte in db_key.iter() {
                use std::fmt::Write as _;
                write!(&mut *hex_key, "{byte:02x}").unwrap();
            }
            hex_key.push('\'');
            let conn = rusqlite::Connection::open(&db_path).unwrap();
            conn.pragma_update(None, "key", hex_key.as_str()).unwrap();
            conn.query_row(
                "SELECT approved_home_reference FROM profiles WHERE id=?1",
                [&profile_id],
                |row| row.get(0),
            )
            .unwrap()
        };
        let mut seed = Storage::open(&db_path, &db_key).unwrap();
        let binding_id = "49000000-0000-4000-8000-0000000000b1".to_owned();
        let identity_evidence = ProfileIdentityEvidence {
            email: "repair-b1@example.invalid".into(),
            plan: Some("Synthetic".into()),
        };
        let reading = evidence_fixture::quota(QuotaReading {
            run_id: "49000000-0000-4000-8000-0000000000b2".into(),
            binding: ProfileBinding {
                profile_id: profile_id.clone(),
                home_reference: home_ref.clone(),
                binding_id: binding_id.clone(),
            },
            identity_evidence: identity_evidence.clone(),
            provider_version: "openrouter-api".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: NEWER_UTC.into(),
            observed_at_utc: NEWER_UTC.into(),
            completed_at_utc: NEWER_UTC.into(),
            limits: vec![QuotaLimit {
                limit_id: "openrouter".into(),
                limit_name: Some("Credits".into()),
                primary: Some(QuotaWindow {
                    used_percent: 25,
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(1_893_456_000),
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
        seed.accept_quota(
            reading,
            Some(ProfileBindingInput {
                profile_id: profile_id.clone(),
                expected_home_reference: home_ref.clone(),
                expected_previous_binding_id: None,
                new_binding_id: binding_id.clone(),
                evidence: identity_evidence,
                observed_at_utc: NEWER_UTC.into(),
            }),
        )
        .unwrap();
        // Sanity check: the exact failure shape produced by connections.rs returns InvalidAlertEvidence.
        assert_eq!(
            seed.record_operational_failure(
                &OperationalFailure {
                    request_id: "49000000-0000-4000-8000-0000000000b3".into(),
                    profile_id: profile_id.clone(),
                    expected_home_reference: home_ref,
                    expected_binding_id: Some(binding_id),
                    provider_version: "openrouter-api".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    observed_at_utc: CLOCK_UTC.into(),
                    kind: OperationalFailureKind::AuthenticationRequired,
                },
                CLOCK_UTC,
            ),
            Err(StorageError::InvalidAlertEvidence)
        );
        drop(seed);

        let shared = Arc::new(Mutex::new(Some(ws)));
        let result = refresh_direct(&shared, &profile_id, ProfileProvider::OpenRouter)
            .expect("InvalidAlertEvidence on stale AuthRequired must not fail refresh_direct");
        server.join().unwrap();

        assert_eq!(result.profile_id, profile_id);
        assert_eq!(result.provider, "openrouter");
        assert_eq!(result.status, "auth_required");
        assert!(result.quota.is_none());

        let persisted = shared
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .list_profiles()
            .unwrap()
            .profiles
            .into_iter()
            .find(|p| p.id == profile_id)
            .unwrap();
        assert_eq!(persisted.connection_state, "authentication_required");
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let home = root.path().join("home");
    let data = home.join("data");
    fs::create_dir_all(&data).unwrap();
    fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
    fs::set_permissions(&data, fs::Permissions::from_mode(0o700)).unwrap();

    let exe = std::env::current_exe().expect("current test binary path");
    let output = Command::new(exe)
        .args([
            "--exact",
            "rejected_sign_in_with_stale_reading_ignores_invalid_alert_evidence_and_commits_auth_required",
            "--nocapture",
        ])
        .env("OPENUSAGE_REPAIR_B1_CHILD", "1")
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root.path())
        .env("HOME", &home)
        .env("XDG_DATA_HOME", &data)
        .env("OPENUSAGE_NATIVE_CLOCK", CLOCK_AT)
        .env("OPENUSAGE_NATIVE_SEED", "1")
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", root.path())
        .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=MISSING")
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
