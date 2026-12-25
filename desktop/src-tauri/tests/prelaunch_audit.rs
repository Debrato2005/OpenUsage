//! Pre-launch security audit regression tests for `openusage-desktop` (OU-SEC-*).
//!
//! Covers `desktop/src-tauri/src/workspace.rs:498-503`:
//! - Explicit time-zone marker write must never fall back to symlink-following `std::fs::write`
//!   when `secure_open` fails.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test prelaunch_audit
#![cfg(unix)]

use openusage_desktop::{
    keyvault::{KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::Workspace,
};
use std::cell::RefCell;
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::PathBuf;
use zeroize::Zeroizing;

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

fn open_workspace(dir: PathBuf) -> Workspace {
    Workspace::with_services(dir, RestoreCache::default(), ProviderCoordinator::default()).unwrap()
}

#[test]
fn time_zone_marker_never_follows_symlink_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let ws_dir = dir.path().join("workspace");
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir.clone());
    ws.setup(Ok(&vault)).unwrap();

    // Plant a dangling symlink at the marker target path: `Path::exists()` returns false,
    // `secure_open(..., create=true, exclusive=true)` fails with O_NOFOLLOW/EEXIST, and the
    // buggy `std::fs::write` fallback follows the symlink and creates the canary file.
    let marker = ws_dir.join("time-zone-choice.v1");
    let canary = dir.path().join("canary");
    symlink(&canary, &marker).unwrap();

    let _ = ws.time_zone(Some("America/New_York"));

    assert!(
        !canary.exists(),
        "OU-SEC: time-zone marker write followed symlink and created canary file at {}",
        canary.display()
    );
    assert!(
        fs::symlink_metadata(&marker)
            .expect("marker symlink must remain untouched")
            .file_type()
            .is_symlink(),
        "marker symlink must not be replaced"
    );

    // Sanity guard: a normal workspace without a symlink still creates a regular 0o600 marker.
    let clean_dir = dir.path().join("clean-workspace");
    let clean_vault = MemoryVault::new();
    let mut clean_ws = open_workspace(clean_dir.clone());
    clean_ws.setup(Ok(&clean_vault)).unwrap();
    assert_eq!(
        clean_ws.time_zone(Some("America/New_York")).unwrap(),
        "America/New_York"
    );
    let clean_meta = fs::symlink_metadata(clean_dir.join("time-zone-choice.v1")).unwrap();
    assert!(clean_meta.is_file());
    assert_eq!(clean_meta.permissions().mode() & 0o777, 0o600);
}

#[cfg(feature = "native-test")]
mod reliability {
    use super::*;
    use openusage_desktop::workspace::connections::refresh_direct;
    use openusage_storage::{ProfileAuthMode, ProfileProvider as P};
    use serde_json::json;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        process::Command,
        sync::{Arc, Mutex},
    };

    struct Server(std::process::Child);
    impl Drop for Server {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    fn isolated(name: &str, run: impl FnOnce(PathBuf, Workspace, MemoryVault)) {
        if let Some(root) = std::env::var_os("OU_REPAIR_CHILD") {
            let root = PathBuf::from(root);
            let mut ws = open_workspace(root.join("workspace"));
            let vault = MemoryVault::new();
            ws.setup(Ok(&vault)).unwrap();
            if name == "stop_sync" {
                drop(ws);
                let path = root.join("workspace");
                let mut db = openusage_storage::Storage::open(
                    &path.join("openusage.db"),
                    &vault.load().unwrap().unwrap(),
                )
                .unwrap();
                db.enroll_private_sync(
                    &std::env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap(),
                    "88888888-8888-4888-8888-888888888809".parse().unwrap(),
                    "ou1.809.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
                    1,
                )
                .unwrap();
                drop(db);
                ws = open_workspace(path);
                assert_eq!(
                    ws.bootstrap(Ok(&vault)).storage,
                    openusage_desktop::workspace::StorageState::Ready
                );
            }
            run(root, ws, vault);
            return;
        }
        let dir = tempfile::Builder::new()
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir()
            .unwrap();
        let root = dir.path();
        let home = root.join("home");
        fs::create_dir_all(home.join("data")).unwrap();
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap());
        child
            .env_clear()
            .env("OPENUSAGE_NATIVE_BOARD_ORIGIN", "invalid");
        let _server = matches!(name, "stop_sync" | "failed_leave").then(|| {
            use std::io::{BufRead, BufReader};
            use std::process::Stdio;
            assert!(Command::new("openssl").current_dir(root).args(["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=127.0.0.1","-addext","subjectAltName=IP:127.0.0.1","-addext","basicConstraints=critical,CA:TRUE","-keyout","key.pem","-out","board-ca.pem"]).stderr(Stdio::null()).status().unwrap().success());
            let mut server = Command::new("node").current_dir(root).args(["-e",r#"
                const fs = require('node:fs');
                const server = require('node:https').createServer({
                    key: fs.readFileSync('key.pem'), cert: fs.readFileSync('board-ca.pem')
                }, (req, res) => {
                    fs.appendFileSync('requests', req.method + ' ' + req.url + '\n');
                    res.writeHead(503, {'content-type':'application/json'});
                    res.end('{}');
                });
                server.listen(0,'127.0.0.1',()=>console.log('https://127.0.0.1:'+server.address().port+'/'));
            "#]).stdout(Stdio::piped()).spawn().unwrap();
            let mut origin = String::new();
            BufReader::new(server.stdout.take().unwrap()).read_line(&mut origin).unwrap();
            let guard = Server(server);
            assert!(origin.starts_with("https://127.0.0.1:"));
            if name == "failed_leave" {
                child.env("OPENUSAGE_NATIVE_BOARD_ORIGIN", origin.trim());
            } else {
                child.env("OPENUSAGE_NATIVE_WEB_ORIGIN", origin.trim());
            }
            guard
        });
        let bus = if name == "failed_leave" {
            fs::set_permissions(home.join("data"), fs::Permissions::from_mode(0o700)).unwrap();
            for key in [
                "XDG_RUNTIME_DIR",
                "XDG_CACHE_HOME",
                "XDG_STATE_HOME",
                "XDG_CONFIG_HOME",
            ] {
                child.env(key, home.join("data"));
            }
            home.join("data/bus")
        } else {
            root.join("bus")
        };
        let output = child
            .args(["--exact", &format!("reliability::{name}"), "--nocapture"])
            .env("OU_REPAIR_CHILD", root)
            .env("PATH", root)
            .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root)
            .env("HOME", &home)
            .env("XDG_DATA_HOME", home.join("data"))
            .env("OPENUSAGE_NATIVE_CLOCK", "2026-12-20T12:00:00Z")
            .env("OPENUSAGE_NATIVE_SEED", "1")
            .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", root)
            .env(
                "DBUS_SESSION_BUS_ADDRESS",
                format!("unix:path={}", bus.display()),
            )
            .output()
            .unwrap();
        assert!(
            output.status.success() && String::from_utf8_lossy(&output.stdout).contains("1 passed"),
            "{} {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn refresh(name: &str, provider: P, script: &str) {
        isolated(name, |root, mut ws, _| {
            let exe = root.join(if provider == P::Kiro {
                "kiro-cli"
            } else {
                "agy"
            });
            if script.contains("noise") {
                fs::write(root.join("noise"), vec![b'x'; 4 * 1024 * 1024]).unwrap();
            }
            fs::write(
                &exe,
                format!("#!/bin/sh\ncd \"$OU_REPAIR_CHILD\" || exit 2\n: > ran\n{script}\n"),
            )
            .unwrap();
            fs::set_permissions(exe, fs::Permissions::from_mode(0o700)).unwrap();
            ws.set_adapter_enabled(
                if provider == P::Kiro {
                    "kiro-cli"
                } else {
                    "antigravity-cli"
                },
                true,
            )
            .unwrap();
            let id = ws
                .create_profile_for("Synthetic", provider, ProfileAuthMode::Cli)
                .unwrap()
                .profiles
                .remove(0)
                .id;
            let shared = Arc::new(Mutex::new(Some(ws)));
            let result = refresh_direct(&shared, &id, provider).unwrap();
            assert!(root.join("ran").exists());
            if name == "stalled_read" {
                assert!(root.join("blocked").exists());
                assert!(
                    !root.join("expired").exists(),
                    "provider read exceeded the OU-PROC-011 deadline"
                );
            }
            assert!(
                !root.join("drained").exists(),
                "producer finished 4 MiB despite the capture limit"
            );
            assert!(
                matches!(result.status, "error" | "source_changed" | "rate_limited"),
                "{}",
                result.status
            );
            let profiles = shared
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .list_profiles()
                .unwrap();
            assert_ne!(
                profiles.profiles[0].connection_state,
                "authentication_required"
            );
        });
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stalled_read() {
        // A watchdog bounds the broken product too. The provider never completes voluntarily.
        refresh(
            "stalled_read",
            P::Kiro,
            r#"exec /usr/bin/python3 -I -c '
import signal
def watchdog(*args):
    open("expired", "w").close()
    raise SystemExit(1)
signal.signal(signal.SIGALRM, watchdog)
signal.alarm(35)
open("blocked", "w").close()
signal.pause()
'"#,
        );
    }

    #[test]
    fn agy_network() {
        refresh(
            "agy_network",
            P::Antigravity,
            r#"echo '{"status":"NETWORK_ERROR"}'"#,
        );
    }

    #[test]
    fn agy_exit() {
        refresh("agy_exit", P::Antigravity, "echo offline >&2; exit 1");
    }

    #[test]
    fn kiro_exit() {
        refresh("kiro_exit", P::Kiro, "echo offline >&2; exit 1");
    }

    #[test]
    fn agy_stdout() {
        refresh(
            "agy_stdout",
            P::Antigravity,
            "/bin/cat noise && : > drained",
        );
    }

    #[test]
    fn kiro_stderr() {
        refresh("kiro_stderr", P::Kiro, "/bin/cat noise >&2 && : > drained");
    }

    #[test]
    fn copilot_disconnect() {
        isolated("copilot_disconnect", |_, mut ws, _| {
            // A stuck in-flight poll can prevent the virtual clock from advancing.
            let (done, guard) = std::sync::mpsc::channel::<()>();
            std::thread::spawn(move || {
                if matches!(
                    guard.recv_timeout(std::time::Duration::from_secs(10)),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                ) {
                    eprintln!("Copilot polling stalled the virtual clock");
                    std::process::exit(1);
                }
            });
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let origin = format!("http://{}", server.local_addr().unwrap());
            ws.native_step(json!({"op":"adapters", "origin":origin}))
                .unwrap();
            let id = ws
                .create_profile_for("Synthetic", P::GithubCopilot, ProfileAuthMode::DeviceCode)
                .unwrap()
                .profiles
                .remove(0)
                .id;
            let (tx, polls) = std::sync::mpsc::channel();
            let address = server.local_addr().unwrap();
            let server_thread = std::thread::spawn(move || {
                for index in 0..3 {
                    let (mut stream, _) = server.accept().unwrap();
                    use std::io::{BufRead, BufReader};
                    stream
                        .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                        .unwrap();
                    if stream.peek(&mut [0]).unwrap() == 0 {
                        return;
                    }
                    if index == 1 {
                        // Unread request bytes force a transport reset, not a malformed HTTP response.
                        drop(stream);
                        continue;
                    }
                    let mut reader = BufReader::new(&stream);
                    let mut length = None;
                    for line in reader.by_ref().lines() {
                        let line = line.unwrap();
                        if line.is_empty() {
                            break;
                        }
                        if let Some(n) = line.strip_prefix("Content-Length: ") {
                            length = Some(n.parse::<usize>().unwrap());
                        }
                    }
                    let mut payload = vec![0; length.unwrap()];
                    reader.read_exact(&mut payload).unwrap();
                    assert!(payload.starts_with(b"client_id="));
                    let body = if index == 2 {
                        assert!(
                            String::from_utf8_lossy(&payload).contains("device_code=synthetic")
                        );
                        tx.send(()).unwrap();
                        r#"{"error":"authorization_pending"}"#
                    } else {
                        r#"{"device_code":"synthetic","user_code":"TEST","verification_uri":"https://github.com/login/device","interval":5,"expires_in":900}"#
                    };
                    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
                    drop(stream);
                }
            });
            ws.start_adapter_device_flow(&id).unwrap();
            assert!(ws.prepare_adapter_device_flow(&id).is_err());
            ws.native_step(json!({"op":"advance","ms":5000})).unwrap();
            let reserved = ws.prepare_adapter_device_flow(&id).is_err();
            ws.native_step(json!({"op":"advance","ms":4999})).unwrap();
            assert!(
                polls.try_recv().is_err(),
                "retried before the provider interval"
            );
            ws.native_step(json!({"op":"advance","ms":1})).unwrap();
            let retried = polls.try_recv().is_ok();
            // Release accept on the broken path where no retry arrived.
            if !retried {
                drop(std::net::TcpStream::connect(address));
            }
            server_thread.join().unwrap();
            drop(done);
            assert!(
                retried,
                "no second poll of the same code after the transport failure"
            );
            assert!(
                reserved && ws.prepare_adapter_device_flow(&id).is_err(),
                "transport failure discarded a live device code"
            );
        });
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stop_rank() {
        isolated("stop_rank", |_, ws, _| {
            let service = openusage_desktop::WorkspaceService::start(Default::default(), false);
            *service.0.lock().unwrap() = Some(ws);
            let result = openusage_desktop::sharing::stop_all_sharing(
                Some(&json!({"confirmed":true})),
                &service,
            );
            service.quit();
            assert!(
                !result.unwrap().stopped,
                "Rank context unavailable, yet Stop all reported success"
            );
        });
    }

    #[cfg(target_os = "linux")]
    fn reopen(root: &std::path::Path, vault: &MemoryVault) -> openusage_desktop::WorkspaceService {
        let mut ws = open_workspace(root.join("workspace"));
        assert_eq!(
            ws.bootstrap(Ok(vault)).storage,
            openusage_desktop::workspace::StorageState::Ready
        );
        let service = openusage_desktop::WorkspaceService::start(Default::default(), false);
        *service.0.lock().unwrap() = Some(ws);
        service
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stop_sync() {
        isolated("stop_sync", |root, ws, vault| {
            let service = openusage_desktop::WorkspaceService::start(Default::default(), false);
            *service.0.lock().unwrap() = Some(ws);
            let result = openusage_desktop::sharing::stop_all_sharing(
                Some(&json!({"confirmed":true})),
                &service,
            )
            .unwrap();
            assert!(!result.stopped);
            let requests = || fs::read_to_string(root.join("requests")).unwrap();
            let before = requests();
            assert!(before.starts_with("DELETE "));
            openusage_desktop::private_sync::native_sync_tick(&service);
            assert!(service.quit());
            drop(service);
            let live = requests();
            let restarted = reopen(&root, &vault);
            openusage_desktop::private_sync::native_sync_tick(&restarted);
            assert!(restarted.quit());
            assert_eq!(
                (live.as_str(), requests().as_str()),
                (before.as_str(), before.as_str()),
                "a stopped desktop must not poll after failed revocation"
            );
        });
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn expired_snooze() {
        isolated("expired_snooze", |root, mut ws, vault| {
            use openusage_desktop::{WorkspaceService, tray::TrayService};

            let (conn, id, plan) = reminder(&root, &mut ws, vault);
            conn.execute("INSERT INTO workbench_events VALUES('55555555-1111-4111-8111-111111111111',?1,'renewal',?2,'2026-12-20T11:55:00.000Z',NULL,NULL,NULL,NULL,'2026-12-20','queued')", [&id,plan]).unwrap();
            conn.execute_batch(
                "CREATE TRIGGER suppression_error BEFORE UPDATE OF state ON workbench_events
                WHEN NEW.state='suppressed' AND OLD.deadline='2026-12-20'
                BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
            )
            .unwrap();
            let saved = root.join("notification-snooze.v1.json");
            fs::write(&saved, r#"{"snoozeUntilUtc":"2026-12-20T12:00:00.000Z"}"#).unwrap();
            fs::set_permissions(saved, fs::Permissions::from_mode(0o600)).unwrap();
            let service = WorkspaceService::start(Default::default(), false);
            let tray = TrayService::start(service.clone(), root, None, None, false);
            for _ in 0..4 {
                ws.native_step(json!({"op":"advance","ms":60000})).unwrap();
                ws.native_step(json!({"op":"settle"})).unwrap();
            }

            let attempted = |day: &str| {
                conn.query_row("SELECT EXISTS(SELECT 1 FROM workbench_events WHERE deadline=?1 AND state IN ('failed','submitted','uncertain'))",[day],|row| row.get::<_,bool>(0)).unwrap()
            };
            let fresh = attempted("2026-12-21");
            conn.execute_batch("DROP TRIGGER suppression_error")
                .unwrap();
            ws.native_step(json!({"op":"settle"})).unwrap();
            tray.close();
            service.quit();
            assert!(
                attempted("2026-12-21"),
                "control reminder was not deliverable"
            );
            assert!(!attempted("2026-12-20"), "never replay a snoozed alert");
            assert!(
                fresh,
                "a failed suppression blocked a fresh reminder after expiry"
            );
        });
    }

    #[cfg(target_os = "linux")]
    fn reminder(
        root: &std::path::Path,
        ws: &mut Workspace,
        vault: MemoryVault,
    ) -> (rusqlite::Connection, String, &'static str) {
        use openusage_storage::{Storage, SubscriptionInput};
        let id = ws
            .create_profile_for("Synthetic", P::Codex, ProfileAuthMode::DeviceCode)
            .unwrap()
            .profiles
            .remove(0)
            .id;
        ws.time_zone(Some("UTC")).unwrap();
        let path = root.join("workspace/openusage.db");
        let key = vault.load().unwrap().unwrap();
        let plan = "33333333-1111-4111-8111-111111111111";
        let mut db = Storage::open(&path, &key).unwrap();
        db.create_subscription(
            &id,
            plan,
            "44444444-1111-4111-8111-111111111111",
            SubscriptionInput {
                plan: "Synthetic".into(),
                tier: None,
                currency: "USD".into(),
                price: None,
                interval_unit: None,
                interval_count: None,
                start_date: None,
                renewal_date: Some("2026-12-20".into()),
                end_date: Some("2026-12-21".into()),
                cancellation_date: None,
                auto_renew: None,
            },
            "2026-12-19T00:00:00.000Z",
        )
        .unwrap();
        drop(db);
        let conn = rusqlite::Connection::open(path).unwrap();
        let hex = key
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        conn.pragma_update(None, "key", format!("x'{hex}'"))
            .unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO workbench_preferences(profile_id,renewal) VALUES(?1,1)",
            [&id],
        )
        .unwrap();

        (conn, id, plan)
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn notification_lock() {
        isolated("notification_lock", |root, mut ws, vault| {
            use std::{os::unix::net::UnixListener, sync::mpsc, time::Duration};
            let (db, _, _) = reminder(&root, &mut ws, vault);
            let bus = UnixListener::bind(root.join("bus")).unwrap();
            let (tx, rx) = mpsc::channel();
            std::thread::spawn(move || {
                let (stream, _) = bus.accept().unwrap();
                let _ = tx.send(stream);
            });
            let service = openusage_desktop::WorkspaceService::start(Default::default(), false);
            *service.0.lock().unwrap() = Some(ws);
            service.3.wake();
            // The native worker checks the outbox every ten seconds. Hold the bus handshake
            // until we have inspected the durable claim and tried a concurrent workspace read.
            let stream = rx
                .recv_timeout(Duration::from_secs(15))
                .expect("notification bus handshake");
            let claimed: bool = db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM workbench_events WHERE state='uncertain')",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            let readable = service
                .0
                .try_lock()
                .is_ok_and(|guard| guard.as_ref().unwrap().list_profiles().is_ok());
            drop(stream);
            service.quit();
            assert!(claimed, "must claim before OS submission");
            assert!(
                readable,
                "workspace busy while notification service is blocked"
            );
        });
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn failed_leave() {
        isolated("failed_leave", |root, ws, vault| {
            use openusage_keys::{BoardCredential, BoardVault};
            use std::{
                io::{BufRead, BufReader},
                process::Stdio,
            };
            let address = std::env::var("DBUS_SESSION_BUS_ADDRESS").unwrap();
            assert_eq!(
                address,
                format!("unix:path={}/home/data/bus", root.display())
            );
            let mut bus = Server(
                Command::new("/usr/bin/dbus-daemon")
                    .args([
                        "--session",
                        "--nofork",
                        "--print-address=1",
                        &format!("--address={address}"),
                    ])
                    .stdout(Stdio::piped())
                    .spawn()
                    .unwrap(),
            );
            let mut line = String::new();
            BufReader::new(bus.0.stdout.take().unwrap())
                .read_line(&mut line)
                .unwrap();
            assert!(line.starts_with(&address));
            assert_eq!(openusage_keys::private_keyring_fixture().unwrap(), root);
            let mut daemon = Server(
                Command::new("/usr/bin/gnome-keyring-daemon")
                    .args([
                        "--foreground",
                        "--components=secrets",
                        "--unlock",
                        &format!("--control-directory={}/control", root.display()),
                    ])
                    .stdin(Stdio::piped())
                    .spawn()
                    .unwrap(),
            );
            daemon
                .0
                .stdin
                .take()
                .unwrap()
                .write_all(b"synthetic private fixture")
                .unwrap();
            assert!(
                Command::new("/usr/bin/gdbus")
                    .args([
                        "wait",
                        "--session",
                        "--timeout",
                        "5",
                        "org.freedesktop.secrets"
                    ])
                    .status()
                    .unwrap()
                    .success()
            );
            let encoded = serde_json::to_vec(&json!({
                "schemaVersion":1, "serviceOrigin":std::env::var("OPENUSAGE_NATIVE_BOARD_ORIGIN").unwrap(),
                "deviceId":"88888888-8888-4888-8888-888888888809", "login":"synthetic", "serviceToken":"a".repeat(64)
            })).unwrap();
            BoardVault::new()
                .unwrap()
                .protect(&BoardCredential::from_secret(Zeroizing::new(encoded)).unwrap())
                .unwrap();
            let service = openusage_desktop::WorkspaceService::start(Default::default(), false);
            *service.0.lock().unwrap() = Some(ws);
            let result = openusage_desktop::sharing::stop_all_sharing(
                Some(&json!({"confirmed":true})),
                &service,
            )
            .unwrap();
            assert!(!result.stopped);
            let _ = openusage_desktop::sharing::load_sharing_overview(Some(&json!({})), &service);
            assert!(service.quit());
            drop(service);
            let live = fs::read_to_string(root.join("requests")).unwrap();
            let restarted = reopen(&root, &vault);
            let _ = openusage_desktop::sharing::load_sharing_overview(Some(&json!({})), &restarted);
            assert!(restarted.quit());
            let calls = fs::read_to_string(root.join("requests")).unwrap();
            assert_eq!(
                (live.as_str(), calls.as_str()),
                ("POST /v1/leave\n", "POST /v1/leave\n"),
                "a failed leave must block subsequent Rank reads"
            );
        });
    }
}
