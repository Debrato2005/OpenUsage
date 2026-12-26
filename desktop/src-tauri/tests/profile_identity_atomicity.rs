//! OU-ACT-014, OU-NFR-007. Inspect durable state from a second SQLCipher connection.
#![cfg(all(unix, feature = "native-test"))]

use openusage_desktop::{
    keyvault::{DatabaseKey, KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::{CommandError, StorageState, Workspace, connections::refresh_direct},
};
use openusage_storage::ProfileProvider;
use rusqlite::{Connection, types::Value};
use serde_json::json;
use std::{
    cell::RefCell,
    fs,
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    os::unix::fs::PermissionsExt,
    path::Path,
    process::Command,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use zeroize::Zeroizing;

#[derive(Default)]
struct Vault(RefCell<Option<DatabaseKey>>);

impl KeyVault for Vault {
    fn load(&self) -> Result<Option<DatabaseKey>, VaultError> {
        Ok(self.0.borrow().clone())
    }
    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        self.0.replace(Some(Zeroizing::new(*key)));
        Ok(())
    }
    fn remove(&self, expected: &[u8; 32]) -> Result<(), VaultError> {
        if self.0.borrow().as_deref() != Some(expected) {
            return Err(VaultError::InvalidKey);
        }
        self.0.take();
        Ok(())
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Route {
    Collection(&'static str),
    Activity,
    Quota,
    CliQuota,
    CliBalance,
    CliBoth,
}

use Route::*;

impl Route {
    fn identity(
        self,
    ) -> (
        &'static str,
        &'static str,
        &'static str,
        Option<&'static str>,
    ) {
        let email = match self {
            CliQuota => return ("glm", "glm-quota", "unofficial", None),
            CliBoth => return ("minimax", "minimax-token-plan", "unofficial", None),
            CliBalance => return ("openrouter", "openrouter-credits", "official", None),
            Quota => "synthetic-quota@example.invalid",
            Activity => "synthetic-activity@example.invalid",
            Collection(_) => "synthetic-collection@example.invalid",
        };
        ("openai", "codex-app-server", "provisional", Some(email))
    }

    fn read_codex(self, ws: &mut Workspace, root: &Path, id: &str) -> Result<(), CommandError> {
        let bytes: &[u8] = match self {
            Collection(mode) => {
                fs::write(
                    root.join("workspace/profiles")
                        .join(id)
                        .join("synthetic-collection-config.json"),
                    json!({"mode":mode}).to_string(),
                )
                .unwrap();
                include_bytes!(
                    "../../../crates/openusage-codex/tests/fixtures/synthetic-collection-provider.py"
                )
            }
            Quota => include_bytes!("../../../tests/native/fixtures/synthetic-quota-provider.py"),
            Activity => {
                include_bytes!("../../../tests/native/fixtures/synthetic-activity-provider.py")
            }
            _ => unreachable!(),
        };
        let path = root.join("synthetic-provider.py");
        if !path.exists() {
            fs::write(&path, bytes).unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        }
        let candidate = ws
            .inspect_provider_executable(path.to_str().unwrap())
            .unwrap();
        let approval = ws
            .approve_provider_executable(&candidate.candidate_id, true)
            .unwrap()
            .approval_id;
        match self {
            Collection(_) => {
                let request = ws.begin_profile_collection_read(id, &approval).unwrap();
                let done = ws
                    .complete_profile_collection_read(id, &request.request_id)
                    .unwrap()
                    .wait_with_failure()
                    .unwrap();
                ws.finish_profile_collection_read(done)
                    .map(|r| assert!(r.accepted))
            }
            Activity => {
                let request = ws.begin_profile_activity_read(id, &approval).unwrap();
                let done = ws
                    .complete_profile_activity_read(id, &request.request_id)
                    .unwrap()
                    .wait_with_failure()
                    .unwrap();
                ws.finish_profile_activity_read(done).map(|_| ())
            }
            Quota => {
                let request = ws.begin_profile_quota_read(id, &approval).unwrap();
                let done = ws
                    .complete_profile_quota_read(id, &request.request_id)
                    .unwrap()
                    .wait_with_failure()
                    .unwrap();
                ws.finish_profile_quota_read(done).map(|_| ())
            }
            _ => unreachable!(),
        }
    }
}

fn adapter(ws: &mut Workspace, route: Route) -> (ProfileProvider, String) {
    let (provider, body) = match route {
        CliQuota => (
            ProfileProvider::Glm,
            json!({"data":{"limits":[{"type":"TOKENS_LIMIT","unit":3,"number":5,"percentage":37}]}}),
        ),
        CliBoth => (
            ProfileProvider::MiniMax,
            json!({
                "points_balance": 42,
                "model_remains": [{"current_interval_remaining_percent": 63}],
                "extra_field": 1
            }),
        ),
        CliBalance => (
            ProfileProvider::OpenRouter,
            json!({"data":{"total_credits":20,"total_usage":3}}),
        ),
        _ => unreachable!(),
    };
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    ws.native_step(json!({"op":"adapters","origin":origin}))
        .unwrap();
    ws.set_adapter_enabled(route.identity().1, true).unwrap();
    let profiles = ws
        .add_adapter_key_profile(
            provider,
            "Synthetic",
            Zeroizing::new(b"sk-synthetic-identity".to_vec()),
        )
        .unwrap();
    thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        for line in BufReader::new(&stream).lines() {
            if line.unwrap().is_empty() {
                break;
            }
        }
        let body = body.to_string();
        write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
    });
    (provider, profiles.profiles[0].id.clone())
}

fn snapshot(db: &Connection) -> Vec<(String, Vec<Vec<Value>>)> {
    let mut tables = db
        .prepare(
            "SELECT name, quote(name) FROM sqlite_schema
         WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name",
        )
        .unwrap();
    tables
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .unwrap()
        .map(|entry| {
            let (table, quoted) = entry.unwrap();
            let mut stmt = db.prepare(&format!("SELECT * FROM {quoted}")).unwrap();
            let n = stmt.column_count();
            let rows = stmt
                .query_map([], |row| (0..n).map(|i| row.get(i)).collect())
                .unwrap()
                .collect::<Result<Vec<Vec<Value>>, _>>()
                .unwrap();
            (table, rows)
        })
        .collect()
}

fn exercise(root: &Path, route: Route, fault: &str) {
    let dir = root.join("workspace");
    let open = || {
        Workspace::with_services(
            dir.clone(),
            RestoreCache::default(),
            ProviderCoordinator::default(),
        )
        .unwrap()
    };
    let vault = Vault::default();
    let mut ws = open();
    ws.setup(Ok(&vault)).unwrap();
    let db = Connection::open(dir.join("openusage.db")).unwrap();
    let key = vault.load().unwrap().unwrap();
    let hex = Zeroizing::new(key.iter().map(|b| format!("{b:02x}")).collect::<String>());
    db.pragma_update(None, "key", format!("x'{}'", hex.as_str()))
        .unwrap();
    let (provider, id) = if matches!(route, CliQuota | CliBalance | CliBoth) {
        let (provider, id) = adapter(&mut ws, route);
        let home = ws.cli_profile_context(&id).unwrap().3;
        ws.commit_cli_connection_state(
            &id,
            &home,
            openusage_storage::ProfileConnectionState::Offline,
        )
        .unwrap();
        (Some(provider), id)
    } else {
        let id = ws
            .create_profile_for(
                "Synthetic",
                ProfileProvider::Codex,
                openusage_storage::ProfileAuthMode::DeviceCode,
            )
            .unwrap()
            .profiles[0]
            .id
            .clone();
        if fault == "write" {
            route.read_codex(&mut ws, root, &id).unwrap();
            drop(ws);
            ws = open();
            assert_eq!(ws.bootstrap(Ok(&vault)).storage, StorageState::Ready);
        }
        (None, id)
    };
    let tokens = if fault == "lookup" {
        "340282366920938463463374607431768211456"
    } else {
        "18446744073709551617"
    };
    db.execute("INSERT INTO profile_identities(profile_id,provider_group,source_label,source_level,activity_tokens,updated_at)
        VALUES(?1,'old','old','provisional',?2,'2026-01-01T00:00:00.000Z')
        ON CONFLICT(profile_id) DO UPDATE SET activity_tokens=excluded.activity_tokens,updated_at=excluded.updated_at", [id.as_str(), tokens]).unwrap();
    if fault == "write" {
        db.execute_batch("CREATE TRIGGER reject_insert BEFORE INSERT ON profile_identities BEGIN SELECT RAISE(ABORT,'identity'); END;
            CREATE TRIGGER reject_update BEFORE UPDATE ON profile_identities BEGIN SELECT RAISE(ABORT,'identity'); END;").unwrap();
    }
    if fault == "balance" {
        db.execute_batch(
            "CREATE TRIGGER reject_balance BEFORE INSERT ON profile_balance_entries
            BEGIN SELECT RAISE(ABORT,'balance'); END;",
        )
        .unwrap();
    }
    let before = snapshot(&db);
    let result = if let Some(provider) = provider {
        refresh_direct(&Arc::new(Mutex::new(Some(ws))), &id, provider)
            .map(|r| assert_eq!(r.status, "saved"))
    } else {
        route.read_codex(&mut ws, root, &id)
    };
    if fault != "success" {
        assert!(
            matches!(
                result,
                Err(CommandError::StorageUnavailable
                    | CommandError::ProviderQuotaSaveFailed
                    | CommandError::ProviderActivitySaveFailed
                    | CommandError::ProviderCollectionSaveFailed)
            ),
            "{result:?}"
        );
        let after = snapshot(&db);
        assert_eq!(before.len(), after.len());
        let changed: Vec<_> = before
            .iter()
            .zip(&after)
            .filter_map(|((name, old), (next, new))| (name != next || old != new).then_some(name))
            .collect();
        assert!(
            changed.is_empty(),
            "durable changes after {fault} failure: {changed:?}"
        );
        return;
    }
    result.unwrap();
    let activity = matches!(
        route,
        Activity | Collection("success" | "quota_unsupported")
    );
    let quota = matches!(
        route,
        Quota | CliQuota | CliBoth | Collection("success" | "activity_unsupported")
    );
    let count = |table: &str| {
        db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap()
    };
    assert_eq!(count("current_quota_readings"), i64::from(quota));
    assert_eq!(count("current_activity"), i64::from(activity));
    assert_eq!(
        count("reading_evidence"),
        i64::from(activity) + i64::from(quota)
    );
    assert_eq!(
        count("profile_balance_entries"),
        i64::from(matches!(route, CliBalance | CliBoth))
    );
    if provider.is_some() {
        assert_eq!(
            db.query_row("SELECT connection_state FROM profiles", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "connected"
        );
    }
    let observed: String = db.query_row(if route == CliBalance {
        "SELECT observed_at_utc FROM profile_balances"
    } else if quota {
        "SELECT observed_at_utc FROM collection_runs JOIN current_quota_readings ON collection_run_id=id"
    } else {
        "SELECT observed_at_utc FROM collection_runs"
    }, [], |r|r.get(0)).unwrap();
    if route == CliBoth {
        assert_eq!(count("adapter_changes"), 1);
        assert!(db.query_row(
            "SELECT EXISTS(SELECT 1 FROM adapter_changes JOIN profile_balance_entries USING(profile_id)
             WHERE profile_id=?1 AND adapter_changes.observed_at_utc=?2
             AND profile_balance_entries.observed_at_utc=?2 AND amount='42' AND unit='points'
             AND adapter_changes.kind='added_field' AND json_extract(fields_json, '$[0]')='extra_field')",
            rusqlite::params![id, observed], |r| r.get::<_, bool>(0)
        ).unwrap());
    }
    let (group, label, level, email) = route.identity();
    let expected = if activity { "9007199254740993" } else { tokens };
    assert!(db.query_row("SELECT EXISTS(SELECT 1 FROM profile_identities WHERE profile_id=?1 AND provider_group=?2 AND source_label=?3 AND source_level=?4 AND returned_email IS ?5 AND verified_account_id IS NULL AND activity_tokens=?6 AND updated_at=?7)",
        rusqlite::params![id,group,label,level,email,expected,observed],|r|r.get::<_,bool>(0)).unwrap());
}

fn isolated(name: &str, route: Route, fault: &str) {
    if std::env::var_os("OU_IDENTITY_CHILD").is_some() {
        let root = std::env::current_dir().unwrap();
        exercise(&root, route, fault);
        return;
    }
    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let home = root.path().join("home");
    let data = home.join("data");
    for path in [&home, &data] {
        fs::create_dir(path).unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    }
    let mut child = Command::new(std::env::current_exe().unwrap());
    child
        .args(["--exact", name, "--nocapture"])
        .current_dir(root.path())
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", home)
        .env("XDG_DATA_HOME", data)
        .env("OU_IDENTITY_CHILD", "1")
        .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=MISSING")
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root.path())
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", root.path());
    if matches!(route, CliQuota | CliBalance | CliBoth) {
        child
            .env("OPENUSAGE_NATIVE_CLOCK", "2026-12-20T12:00:00Z")
            .env("OPENUSAGE_NATIVE_SEED", "1");
    }
    assert!(child.status().unwrap().success(), "{name}");
}

macro_rules! cases {
    ($route:expr, $success:ident, $write:ident $(, $lookup:ident)?) => {
        #[test]
        fn $success() { isolated(stringify!($success), $route, "success"); }
        #[test]
        fn $write() { isolated(stringify!($write), $route, "write"); }
        $(#[test]
        fn $lookup() { isolated(stringify!($lookup), $route, "lookup"); })?
    };
}

cases!(
    Collection("success"),
    collection_both,
    collection_both_rollback
);
cases!(
    Collection("activity_unsupported"),
    collection_quota_only,
    collection_quota_rollback,
    collection_lookup_rollback
);
cases!(
    Collection("quota_unsupported"),
    collection_activity_only,
    collection_activity_rollback
);
cases!(Activity, activity, activity_rollback);
cases!(Quota, quota, quota_rollback, quota_lookup_rollback);
cases!(
    CliQuota,
    cli_quota,
    cli_quota_rollback,
    cli_quota_lookup_rollback
);
cases!(
    CliBalance,
    cli_balance,
    cli_balance_rollback,
    cli_balance_lookup_rollback
);

cases!(
    CliBoth,
    cli_both,
    cli_both_rollback,
    cli_both_lookup_rollback
);

#[test]
fn cli_both_balance_rollback() {
    isolated("cli_both_balance_rollback", CliBoth, "balance");
}
