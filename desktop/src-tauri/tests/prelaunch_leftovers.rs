//! Step 1 regression tests for pre-launch leftovers F1–F4 on `e6111005`.
//!
//! - F1 (`OU-MON-011`, `OU-MON-005`): `MissingMethod` and `SourceChanged` in
//!   `desktop/src-tauri/src/workspace/connections.rs:1136-1148,1155-1167` overwrite
//!   `entry.issue` before calling `clear_initial_auth_required`, turning a confirmed
//!   signed-out account (`authentication_required`) into `error`.
//! - F2 (`OU-SEC-023`, `OU-BOARD-001`, `OU-BOARD-010`): `desktop/src-tauri/src/leaderboard.rs:998-1015`
//!   refuses `load_leaderboard_rank` before opening the session while `leave_pending` is true.
//!   After a failed Stop all + successful CLI leave (`SessionError::NotJoined`), the stale
//!   pending marker must clear and token-free public standings must succeed.
//! - F3 (`OU-SEC-023`, `OU-BOARD-010`, `OU-INS-005`): while `leave_pending` is true, Rank
//!   uploads (`leaderboard.rs` `Kind::Sync`) and Community Weather votes after re-opting in
//!   (`weather.rs` `send_locked`) must be refused just like `set_public_profile`.
//! - F4 (`OU-SYNC-007`): `desktop/src-tauri/src/private_sync.rs:481-500` captures
//!   `background_ready = false` while the workspace is still closed at launch and ignores
//!   `sync_private_now` notifications until the 30s `REFRESH_POLL` timeout expires.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test prelaunch_leftovers
#![cfg(all(unix, feature = "native-test"))]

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
    leaderboard::{begin_leaderboard, confirm_leaderboard_sync, load_leaderboard, load_leaderboard_rank},
    private_sync::sync_private_now,
    provider::ProviderCoordinator,
    restore::RestoreCache,
    service::Memory,
    sharing::stop_all_sharing,
    weather::exchange_weather,
    workspace::{StorageState, Workspace, connections::refresh_direct, workbench::change_workbench},
};
use openusage_keys::{BoardCredential, BoardGuard, BoardVault};
use openusage_locallogs::{AgentPeriod, ModelDetail, TokenDetails, UsagePeriod};
use openusage_storage::{
    ActivitySourceKind, GroupedLocalScan, LogConsent, ProfileBinding, ProfileBindingInput,
    ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading, QuotaWindow, Storage,
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::BTreeSet,
    fmt::Write as _,
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const CLOCK_AT: &str = "2026-12-20T12:00:00Z";
const CLOCK_MS: i64 = 1_797_768_000_000;
const MINUTE_MS: i64 = 60_000;
const DEVICE_ID: &str = "88888888-8888-4888-8888-888888888809";
const SYNC_TOKEN: &str = "ou1.809.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const BOARD_TOKEN_HEX: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TODAY: &str = "2026-12-20";
const CLOCK_UTC: &str = "2026-12-20T12:00:00.000Z";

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

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct KeyringFixture {
    _bus: ChildGuard,
    _daemon: ChildGuard,
}

fn make_private_dir(path: &Path) {
    fs::create_dir_all(path).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
}

fn open_workspace(dir: PathBuf) -> Workspace {
    Workspace::with_services(dir, RestoreCache::default(), ProviderCoordinator::default()).unwrap()
}

fn sqlcipher_conn(db_path: &Path, key: &[u8; 32]) -> Connection {
    let mut hex_key = Zeroizing::new(String::with_capacity(67));
    hex_key.push_str("x'");
    for byte in key {
        write!(&mut *hex_key, "{byte:02x}").unwrap();
    }
    hex_key.push('\'');
    let conn = Connection::open(db_path).unwrap();
    conn.pragma_update(None, "key", hex_key.as_str()).unwrap();
    conn
}

fn spawn_child(
    test_name: &str,
    child_env: &str,
    root: &Path,
    extra_env: &[(&str, String)],
    with_clock: bool,
    with_keyring_bus: bool,
) {
    let home = root.join("home");
    let data = home.join("data");
    make_private_dir(&home);
    make_private_dir(&data);
    let bus_path = if with_keyring_bus {
        data.join("bus")
    } else {
        PathBuf::from("MISSING")
    };
    let mut cmd = Command::new(std::env::current_exe().expect("current test binary"));
    cmd.env_clear()
        .args(["--exact", test_name, "--nocapture"])
        .env(child_env, "1")
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root)
        .env("HOME", &home)
        .env("XDG_DATA_HOME", &data)
        .env("XDG_RUNTIME_DIR", &data)
        .env("XDG_CACHE_HOME", &data)
        .env("XDG_STATE_HOME", &data)
        .env("XDG_CONFIG_HOME", &data)
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", root)
        .env("DBUS_SESSION_BUS_ADDRESS", format!("unix:path={}", bus_path.display()));
    if with_clock {
        cmd.env("OPENUSAGE_NATIVE_CLOCK", CLOCK_AT)
            .env("OPENUSAGE_NATIVE_SEED", "1");
    }
    for (k, v) in extra_env {
        cmd.env(k, v);
    }
    let output = cmd.output().expect("spawn isolated test child");
    assert!(
        output.status.success(),
        "child failed ({:?}):\nstdout: {}\nstderr: {}",
        output.status,
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

fn start_private_keyring(root: &Path) -> KeyringFixture {
    let address = std::env::var("DBUS_SESSION_BUS_ADDRESS").unwrap();
    let mut bus = ChildGuard(
        Command::new("/usr/bin/dbus-daemon")
            .args([
                "--session",
                "--nofork",
                "--print-address=1",
                &format!("--address={address}"),
            ])
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn private dbus-daemon"),
    );
    let mut line = String::new();
    BufReader::new(bus.0.stdout.take().unwrap())
        .read_line(&mut line)
        .expect("read dbus address");
    assert!(line.starts_with(&address), "unexpected dbus address: {line}");
    assert_eq!(openusage_keys::private_keyring_fixture().unwrap(), root);
    let control = root.join("control");
    let mut daemon = ChildGuard(
        Command::new("/usr/bin/gnome-keyring-daemon")
            .args([
                "--foreground",
                "--components=secrets",
                "--unlock",
                &format!("--control-directory={}", control.display()),
            ])
            .stdin(Stdio::piped())
            .spawn()
            .expect("spawn private gnome-keyring-daemon"),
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
                "org.freedesktop.secrets",
            ])
            .status()
            .unwrap()
            .success(),
        "private secret service did not become ready"
    );
    KeyringFixture {
        _bus: bus,
        _daemon: daemon,
    }
}

fn enroll_board_credential(origin: &str) {
    let encoded = serde_json::to_vec(&json!({
        "schemaVersion": 1,
        "serviceOrigin": origin,
        "deviceId": DEVICE_ID,
        "login": "synthetic",
        "serviceToken": BOARD_TOKEN_HEX,
    }))
    .unwrap();
    BoardVault::new()
        .unwrap()
        .protect(&BoardCredential::from_secret(Zeroizing::new(encoded)).unwrap())
        .unwrap();
}

fn generate_loopback_cert(root: &Path) {
    let cert = root.join("board-ca.pem");
    let key = root.join("board-key.pem");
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
}

fn start_https_server(root: &Path, handler_js: &str) -> (String, ChildGuard, PathBuf) {
    generate_loopback_cert(root);
    let log_path = root.join("requests.jsonl");
    fs::write(&log_path, "").unwrap();
    let script = format!(
        r#"
const fs = require('node:fs');
const https = require('node:https');
const [certPath, keyPath, logPath] = process.argv.slice(1);
const server = https.createServer(
  {{ cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }},
  (req, res) => {{
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {{ body += chunk; }});
    req.on('end', () => {{
      const url = new URL(req.url || '/', 'https://127.0.0.1');
      fs.appendFileSync(logPath, JSON.stringify({{
        method: req.method,
        path: url.pathname,
        query: url.search,
        hasAuth: Boolean(req.headers.authorization),
        body,
      }}) + '\n');
      const reply = (status, payload) => {{
        const text = JSON.stringify(payload);
        res.writeHead(status, {{
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(text),
        }});
        res.end(text);
      }};
      {handler_js}
    }});
  }},
);
server.listen(0, '127.0.0.1', () => {{
  process.stdout.write(`https://127.0.0.1:${{server.address().port}}/\n`);
}});
"#
    );
    let mut child = Command::new("node")
        .args(["-e", &script])
        .arg(root.join("board-ca.pem"))
        .arg(root.join("board-key.pem"))
        .arg(&log_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn loopback HTTPS server");
    let mut origin = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut origin)
        .expect("read loopback HTTPS origin");
    let guard = ChildGuard(child);
    let origin = origin.trim().to_owned();
    assert!(
        origin.starts_with("https://127.0.0.1:"),
        "unexpected loopback origin: {origin}"
    );
    (origin, guard, log_path)
}

fn read_requests(log_path: &Path) -> Vec<Value> {
    fs::read_to_string(log_path)
        .unwrap_or_default()
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn unwrap_board<T>(result: Result<T, openusage_desktop::leaderboard::Issue>, ctx: &str) -> T {
    match result {
        Ok(value) => value,
        Err(issue) => panic!("{ctx}: {}", serde_json::to_string(&issue).unwrap()),
    }
}

fn spawn_http_sequence(responses: Vec<&'static str>) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind loopback HTTP server");
    let addr = listener.local_addr().expect("local addr");
    let handle = thread::spawn(move || {
        for response in responses {
            let (mut stream, _) = listener.accept().expect("accept loopback HTTP request");
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
        }
    });
    (format!("http://127.0.0.1:{}", addr.port()), handle)
}

fn run_f1_case(
    test_name: &str,
    child_env: &str,
    second_response: &'static str,
    expected_status: &'static str,
) {
    if std::env::var_os(child_env).is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let _keyring = start_private_keyring(&root);
        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let (origin, server) = spawn_http_sequence(vec![
            "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            second_response,
            // Companion sanity check after reopening workspace (no confirmed SignInRequired in RAM).
            second_response,
        ]);

        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        ws.setup(Ok(&vault)).unwrap();
        ws.native_step(json!({ "op": "adapters", "origin": origin }))
            .expect("configure loopback adapter origin");
        let profile_id = ws
            .add_adapter_key_profile(
                ProfileProvider::OpenRouter,
                "F1 Synthetic OpenRouter",
                Zeroizing::new(b"sk-synthetic-f1".to_vec()),
            )
            .unwrap()
            .profiles[0]
            .id
            .clone();

        let shared = Arc::new(Mutex::new(Some(ws)));
        let first = refresh_direct(&shared, &profile_id, ProfileProvider::OpenRouter).unwrap();
        assert_eq!(first.status, "auth_required");

        {
            let mut guard = shared.lock().unwrap();
            guard
                .as_mut()
                .unwrap()
                .native_step(json!({ "op": "advance", "ms": 31_000 }))
                .unwrap();
        }

        let second = refresh_direct(&shared, &profile_id, ProfileProvider::OpenRouter).unwrap();
        assert_eq!(second.status, expected_status);
        let state_after_confirmed = shared
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .list_profiles()
            .unwrap()
            .profiles
            .into_iter()
            .find(|p| p.id == profile_id)
            .unwrap()
            .connection_state;

        // Sanity guard: after workspace reopen (unconfirmed initial authentication_required),
        // the same reply still clears authentication_required to error.
        drop(shared);
        let mut reopened = open_workspace(ws_dir);
        assert_eq!(reopened.bootstrap(Ok(&vault)).storage, StorageState::Ready);
        reopened
            .native_step(json!({ "op": "adapters", "origin": origin }))
            .unwrap();
        let reopened_shared = Arc::new(Mutex::new(Some(reopened)));
        let third =
            refresh_direct(&reopened_shared, &profile_id, ProfileProvider::OpenRouter).unwrap();
        assert_eq!(third.status, expected_status);
        let state_after_reopen = reopened_shared
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .list_profiles()
            .unwrap()
            .profiles
            .into_iter()
            .find(|p| p.id == profile_id)
            .unwrap()
            .connection_state;
        server.join().unwrap();

        assert_eq!(
            state_after_reopen, "error",
            "sanity guard: unconfirmed initial authentication_required must clear to error on {expected_status}"
        );
        assert_eq!(
            state_after_confirmed, "authentication_required",
            "OU-MON-011: confirmed SignInRequired must stay authentication_required on {expected_status}, not become {state_after_confirmed}"
        );
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    spawn_child(test_name, child_env, root.path(), &[], true, true);
}

#[test]
fn f1_missing_method_preserves_confirmed_sign_in_required() {
    run_f1_case(
        "f1_missing_method_preserves_confirmed_sign_in_required",
        "OU_F1_MISSING_METHOD_CHILD",
        "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        "unsupported",
    );
}

#[test]
fn f1_source_changed_preserves_confirmed_sign_in_required() {
    let body = r#"{"unexpected":1}"#;
    let response = Box::leak(
        format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .into_boxed_str(),
    );
    run_f1_case(
        "f1_source_changed_preserves_confirmed_sign_in_required",
        "OU_F1_SOURCE_CHANGED_CHILD",
        response,
        "source_changed",
    );
}

#[test]
fn f2_not_joined_clears_stale_leave_pending_and_allows_public_standings() {
    if std::env::var_os("OU_F2_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_BOARD_ORIGIN").unwrap();
        let log_path = PathBuf::from(std::env::var("OU_REQUEST_LOG").unwrap());
        let _keyring = start_private_keyring(&root);
        enroll_board_credential(&origin);

        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir);
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);

        let service = WorkspaceService::start(Memory::default(), false);
        *service.0.lock().unwrap() = Some(ws);

        // Fail Stop all on /v1/leave 503 so leave_pending is persisted.
        let stopped = stop_all_sharing(Some(&json!({ "confirmed": true })), &service).unwrap();
        assert!(!stopped.stopped, "503 leave must report incomplete stop");

        // Negative control: while still enrolled locally, leave_pending must block rank reads.
        let rank_args = json!({ "period": "7d", "metric": "tokens", "board": true });
        let blocked = load_leaderboard_rank(Some(&rank_args), &service);
        assert!(
            blocked.is_err(),
            "leave_pending with local enrollment must remain unavailable"
        );
        let after_blocked = read_requests(&log_path);
        assert!(
            after_blocked.iter().all(|r| r["path"] != "/v1/leaderboard"),
            "still-enrolled leave_pending must not fetch /v1/leaderboard: {after_blocked:?}"
        );

        // Simulate successful CLI leave erasing the local board credential.
        let guard = BoardGuard::acquire(&root.join("leaderboard")).unwrap();
        BoardVault::new().unwrap().erase_local(&guard).unwrap();

        let result = load_leaderboard_rank(Some(&rank_args), &service);
        let requests = read_requests(&log_path);
        // Re-enroll only to observe whether the stale leave_pending marker was cleared:
        // `load_sharing_overview` leaves `rank.enabled == None` while leave_pending is true,
        // and queries GET /v1/listing (`Some(true)`) once leave_pending is false.
        enroll_board_credential(&origin);
        let overview =
            openusage_desktop::sharing::load_sharing_overview(Some(&json!({})), &service).unwrap();
        let rank_service = serde_json::to_value(&overview.services)
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == "rank")
            .cloned()
            .unwrap();
        assert!(service.quit());

        let rank = unwrap_board(
            result,
            "NotJoined must clear stale leave_pending and return public standings",
        );
        let rank_json = serde_json::to_value(&rank).unwrap();
        assert!(rank_json["entry"].is_null());
        assert!(rank_json["board"].is_array());
        let board_hits: Vec<&Value> = requests
            .iter()
            .filter(|r| r["method"] == "GET" && r["path"] == "/v1/leaderboard")
            .collect();
        assert_eq!(board_hits.len(), 1, "expected one public standings read: {requests:?}");
        assert_eq!(
            board_hits[0]["hasAuth"], false,
            "OU-BOARD-001: public standings read must send no token: {board_hits:?}"
        );
        assert_eq!(
            rank_service["enabled"], true,
            "stale leave_pending marker must be cleared after NotJoined: {rank_service}"
        );
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let (origin, _server, log_path) = start_https_server(
        root.path(),
        r#"
        if (req.method === 'POST' && url.pathname === '/v1/leave') {
          return reply(503, { error: 'unavailable' });
        }
        if (req.method === 'GET' && url.pathname === '/v1/leaderboard') {
          return reply(200, {
            title: 'Self-reported',
            period: url.searchParams.get('period'),
            metric: url.searchParams.get('metric'),
            entries: [],
          });
        }
        if (req.method === 'GET' && url.pathname === '/v1/listing') {
          return reply(200, { listed: true, profilePublic: false });
        }
        return reply(404, { error: 'not_found' });
        "#,
    );
    spawn_child(
        "f2_not_joined_clears_stale_leave_pending_and_allows_public_standings",
        "OU_F2_CHILD",
        root.path(),
        &[
            ("OPENUSAGE_NATIVE_BOARD_ORIGIN", origin),
            ("OU_REQUEST_LOG", log_path.to_string_lossy().into_owned()),
        ],
        true,
        true,
    );
}

#[test]
fn f3_rank_sync_refused_while_leave_pending() {
    if std::env::var_os("OU_F3_SYNC_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_BOARD_ORIGIN").unwrap();
        let log_path = PathBuf::from(std::env::var("OU_REQUEST_LOG").unwrap());
        let _keyring = start_private_keyring(&root);
        enroll_board_credential(&origin);

        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
        let key = vault.key();
        drop(ws);

        // Seed one valid local usage row so Rank Sync has a non-empty upload payload.
        let mut storage = Storage::open(&ws_dir.join("openusage.db"), &key).unwrap();
        let source_id = storage
            .set_log_source(
                "claude",
                root.join("claude-logs").to_str().unwrap(),
                LogConsent::Granted,
                CLOCK_UTC,
            )
            .unwrap()
            .id;
        storage
            .save_grouped_local_scan(&GroupedLocalScan {
                tool: "claude",
                source_ids: &[source_id],
                time_zone: Some("UTC"),
                scanner_version: "20.0.48",
                observed_at_utc: CLOCK_UTC,
                periods: &[AgentPeriod {
                    period: UsagePeriod::Day(TODAY.into()),
                    total_tokens: 100,
                    details: TokenDetails {
                        input_tokens: Some(100),
                        output_tokens: Some(0),
                        cache_read_tokens: Some(0),
                        cache_write_tokens: Some(0),
                        ..Default::default()
                    },
                    estimated_value_micros: None,
                    models: vec![ModelDetail {
                        model: "claude-sonnet".into(),
                        total_tokens: Some(100),
                        details: TokenDetails {
                            input_tokens: Some(100),
                            output_tokens: Some(0),
                            cache_read_tokens: Some(0),
                            cache_write_tokens: Some(0),
                            ..Default::default()
                        },
                        estimated_value_micros: None,
                    }],
                }],
                sessions: None,
            })
            .unwrap();
        drop(storage);

        let mut ws = open_workspace(ws_dir);
        assert_eq!(ws.bootstrap(Ok(&vault)).storage, StorageState::Ready);
        let service = WorkspaceService::start(Memory::default(), false);
        *service.0.lock().unwrap() = Some(ws);

        let stopped = stop_all_sharing(Some(&json!({ "confirmed": true })), &service).unwrap();
        assert!(!stopped.stopped, "503 leave must keep leave_pending active");

        let started = unwrap_board(
            begin_leaderboard(
                Some(&json!({ "kind": "sync", "days": 30, "confirmed": true })),
                &service,
            ),
            "begin_leaderboard sync failed",
        );
        let op_id = serde_json::to_value(&started).unwrap()["operation"]["id"]
            .as_str()
            .unwrap()
            .to_owned();

        // Poll `load_leaderboard` until the worker finishes (with zero sleeps): if it enters
        // `preview` (as on `e6111005`), confirm once so we also verify whether `/v1/sync` is hit.
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut confirmed = false;
        let finished_json = loop {
            let view = unwrap_board(
                load_leaderboard(Some(&json!({})), &service),
                "load_leaderboard failed",
            );
            let value = serde_json::to_value(&view).unwrap();
            if value["busy"] == false {
                break value;
            }
            if !confirmed && value["operation"]["phase"] == "preview" {
                unwrap_board(
                    confirm_leaderboard_sync(
                        Some(&json!({ "operationId": op_id, "confirmed": true })),
                        &service,
                    ),
                    "confirm_leaderboard_sync failed",
                );
                confirmed = true;
            }
            assert!(
                Instant::now() < deadline,
                "Kind::Sync neither refused nor finished before deadline: {value}"
            );
            thread::yield_now();
        };
        let requests = read_requests(&log_path);
        assert!(service.quit());

        let sync_hits: Vec<&Value> = requests
            .iter()
            .filter(|r| r["method"] == "POST" && r["path"] == "/v1/sync")
            .collect();
        assert!(
            sync_hits.is_empty(),
            "OU-SEC-023: Kind::Sync uploaded while leave_pending was true: hits={sync_hits:?}, view={finished_json}"
        );
        assert_eq!(
            finished_json["operation"]["outcome"]["state"], "failed",
            "Kind::Sync must fail while leave_pending is true: {finished_json}"
        );
        assert_eq!(
            finished_json["operation"]["outcome"]["issue"], "unavailable",
            "Kind::Sync must fail with unavailable while leave_pending is true: {finished_json}"
        );
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let (origin, _server, log_path) = start_https_server(
        root.path(),
        r#"
        if (req.method === 'POST' && url.pathname === '/v1/leave') {
          return reply(503, { error: 'unavailable' });
        }
        if (req.method === 'POST' && url.pathname === '/v1/sync') {
          const parsed = JSON.parse(body || '{}');
          return reply(200, { accepted: Array.isArray(parsed.rows) ? parsed.rows.length : 0 });
        }
        return reply(404, { error: 'not_found' });
        "#,
    );
    spawn_child(
        "f3_rank_sync_refused_while_leave_pending",
        "OU_F3_SYNC_CHILD",
        root.path(),
        &[
            ("OPENUSAGE_NATIVE_BOARD_ORIGIN", origin),
            ("OU_REQUEST_LOG", log_path.to_string_lossy().into_owned()),
        ],
        true,
        true,
    );
}

fn utc_ms(ms: i64) -> String {
    format!("{:.3}", jiff::Timestamp::from_millisecond(ms).unwrap())
}

#[test]
fn f3_weather_vote_refused_while_leave_pending_after_reopt_in() {
    if std::env::var_os("OU_F3_WEATHER_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_BOARD_ORIGIN").unwrap();
        let log_path = PathBuf::from(std::env::var("OU_REQUEST_LOG").unwrap());
        let _keyring = start_private_keyring(&root);
        enroll_board_credential(&origin);

        // Current 11th 5-hour window starts 100 minutes before CLOCK_MS at 75% used (unusual drain).
        let current_begin = CLOCK_MS - 100 * MINUTE_MS;
        let reset_unix = (current_begin + 300 * MINUTE_MS) / 1000;
        let glm_body = format!(
            r#"{{"code":200,"msg":"ok","success":true,"data":{{"planName":"pro","limits":[{{"type":"TOKENS_LIMIT","unit":3,"number":5,"percentage":75,"nextResetTime":{reset_ms}}}]}}}}"#,
            reset_ms = reset_unix * 1000
        );
        let glm_response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{glm_body}",
            glm_body.len()
        );
        let (glm_origin, glm_server) =
            spawn_http_sequence(vec![Box::leak(glm_response.into_boxed_str())]);

        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
        let key = vault.key();
        ws.native_step(json!({ "op": "adapters", "origin": glm_origin }))
            .unwrap();
        ws.set_adapter_enabled("glm-quota", true).unwrap();
        let profile_id = ws
            .add_adapter_key_profile(
                ProfileProvider::Glm,
                "F3 Synthetic GLM",
                Zeroizing::new(b"sk-synthetic-glm".to_vec()),
            )
            .unwrap()
            .profiles[0]
            .id
            .clone();

        // Seed binding (plan="pro") and 10 historical 300-min windows at 38–42% used at 100 min.
        // Keep `ws` alive so its in-memory API key fallback and Running monitoring state persist.
        let home_ref: String = sqlcipher_conn(&ws_dir.join("openusage.db"), &key)
            .query_row(
                "SELECT approved_home_reference FROM profiles WHERE id=?1",
                [&profile_id],
                |row| row.get(0),
            )
            .unwrap();
        let mut seed = Storage::open(&ws_dir.join("openusage.db"), &key).unwrap();
        let binding_id = "49000000-0000-4000-8000-0000000000f3".to_owned();
        let evidence = ProfileIdentityEvidence {
            email: format!("glm-{profile_id}@local.invalid"),
            plan: Some("pro".into()),
        };
        // First window establishes the reset transition and does not count as history, so seed 11
        // prior 300-min windows to produce 10 matched finished windows at 38–42% used at 100 min.
        let first_start = current_begin - 11 * 300 * MINUTE_MS;
        seed.associate_profile_binding(ProfileBindingInput {
            profile_id: profile_id.clone(),
            expected_home_reference: home_ref.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: utc_ms(first_start),
        })
        .unwrap();
        let binding = ProfileBinding {
            profile_id: profile_id.clone(),
            home_reference: home_ref,
            binding_id,
        };
        let mut seq = 0u32;
        for w in 0..11i64 {
            let begin = first_start + w * 300 * MINUTE_MS;
            let usual = u8::try_from(38 + w % 5).unwrap();
            for (minute, used) in [(0, 0), (95, usual), (100, usual), (295, 80)] {
                seq += 1;
                let at = utc_ms(begin + minute * MINUTE_MS);
                seed.accept_quota(
                    evidence_fixture::quota(QuotaReading {
                        run_id: format!("{seq:08x}-f300-4f30-8f30-000000000001"),
                        binding: binding.clone(),
                        identity_evidence: evidence.clone(),
                        provider_version: "glm-api".into(),
                        source_kind: ActivitySourceKind::TestFixture,
                        started_at_utc: at.clone(),
                        observed_at_utc: at.clone(),
                        completed_at_utc: at,
                        limits: vec![QuotaLimit {
                            limit_id: "glm:5h".into(),
                            limit_name: Some("Five-hour".into()),
                            primary: Some(QuotaWindow {
                                used_percent: used,
                                window_duration_mins: Some(300),
                                resets_at_unix: Some((begin + 300 * MINUTE_MS) / 1000),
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
            }
        }
        // Seed start of current window (minute 0 -> 0%, minute 95 -> 75%) so the live refresh
        // at minute 100 matches the `slice4_weather` reading cadence.
        for (minute, used) in [(0, 0), (95, 75)] {
            seq += 1;
            let at = utc_ms(current_begin + minute * MINUTE_MS);
            seed.accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: format!("{seq:08x}-f300-4f30-8f30-000000000001"),
                    binding: binding.clone(),
                    identity_evidence: evidence.clone(),
                    provider_version: "glm-api".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: at.clone(),
                    observed_at_utc: at.clone(),
                    completed_at_utc: at,
                    limits: vec![QuotaLimit {
                        limit_id: "glm:5h".into(),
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
                None,
            )
            .unwrap();
        }
        drop(seed);

        let service = WorkspaceService::start(Memory::default(), false);
        *service.0.lock().unwrap() = Some(ws);

        // Fetch live reading at 75% used so quota_sessions is fresh and entry is Running.
        let refreshed = refresh_direct(&service.0, &profile_id, ProfileProvider::Glm).unwrap();
        assert_eq!(refreshed.status, "saved");
        glm_server.join().unwrap();

        // Opt in, fail Stop all (disables weather + sets leave_pending), then opt in again.
        change_workbench(
            Some(&json!({ "profileId": profile_id, "action": { "kind": "weather", "enabled": true } })),
            &service,
        )
        .unwrap();
        let stopped = stop_all_sharing(Some(&json!({ "confirmed": true })), &service).unwrap();
        assert!(!stopped.stopped, "503 leave must keep leave_pending active");
        change_workbench(
            Some(&json!({ "profileId": profile_id, "action": { "kind": "weather", "enabled": true } })),
            &service,
        )
        .unwrap();

        // Sanity guard: confirm the fixture actually produces one unusual-drain vote.
        let mut check_db = Storage::open(&root.join("workspace/openusage.db"), &key).unwrap();
        let votes = check_db.weather_votes(&profile_id, CLOCK_UTC, true).unwrap();
        drop(check_db);
        assert!(
            votes.iter().any(|v| v.unusual == Some(true)),
            "sanity guard: expected an unusual-drain weather vote before exchange_weather, got {votes:?}"
        );

        let view = exchange_weather(Some(&json!({})), &service).unwrap();
        let requests = read_requests(&log_path);
        assert!(service.quit());

        let vote_hits: Vec<&Value> = requests
            .iter()
            .filter(|r| r["method"] == "POST" && r["path"] == "/v1/weather")
            .collect();
        assert!(
            vote_hits.is_empty(),
            "OU-SEC-023: weather vote sent while leave_pending was true after re-opting in: hits={vote_hits:?}, voted={}",
            serde_json::to_value(&view).unwrap()
        );
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let (origin, _server, log_path) = start_https_server(
        root.path(),
        r#"
        if (req.method === 'POST' && url.pathname === '/v1/leave') {
          return reply(503, { error: 'unavailable' });
        }
        if (req.method === 'POST' && url.pathname === '/v1/weather') {
          const parsed = JSON.parse(body || '{}');
          const count = Array.isArray(parsed.votes) ? parsed.votes.length : 0;
          return reply(200, { accepted: count, blockStart: '2026-12-20T12:00:00.000Z' });
        }
        if (req.method === 'GET' && url.pathname === '/v1/weather') {
          return reply(200, {
            provider: url.searchParams.get('provider'),
            plan: url.searchParams.get('plan'),
            minutes: Number(url.searchParams.get('minutes')),
            status: 'not_enough',
            blockStart: null,
            sharePercent: null,
            unusual: null,
          });
        }
        return reply(404, { error: 'not_found' });
        "#,
    );
    spawn_child(
        "f3_weather_vote_refused_while_leave_pending_after_reopt_in",
        "OU_F3_WEATHER_CHILD",
        root.path(),
        &[
            ("OPENUSAGE_NATIVE_BOARD_ORIGIN", origin),
            ("OU_REQUEST_LOG", log_path.to_string_lossy().into_owned()),
        ],
        true,
        true,
    );
}

#[test]
fn f4_sync_now_does_not_wait_30s_after_launch_before_workspace_ready() {
    if std::env::var_os("OU_F4_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        let origin = std::env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap();
        let port = std::env::var("OU_F4_PORT").unwrap();
        let (tx, rx) = mpsc::sync_channel::<String>(4);

        // Start a small loopback HTTPS server inside the child so arrival notifies `rx` with no sleeps.
        let script = r#"
const fs = require('node:fs');
const https = require('node:https');
const [certPath, keyPath, port] = process.argv.slice(1);
const server = https.createServer(
  { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) },
  (req, res) => {
    req.resume();
    req.on('end', () => {
      process.stdout.write(`HIT ${req.method} ${req.url}\n`);
      const text = JSON.stringify({ error: 'unavailable' });
      res.writeHead(503, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(text),
      });
      res.end(text);
    });
  },
);
server.listen(Number(port), '127.0.0.1', () => {
  process.stdout.write(`READY https://127.0.0.1:${server.address().port}/\n`);
});
"#;
        let mut server = Command::new("node")
            .args(["-e", script])
            .arg(root.join("board-ca.pem"))
            .arg(root.join("board-key.pem"))
            .arg(&port)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn child HTTPS server");
        let mut stdout = BufReader::new(server.stdout.take().unwrap());
        let mut ready = String::new();
        stdout.read_line(&mut ready).unwrap();
        let local_origin = ready.strip_prefix("READY ").unwrap().trim().to_owned();
        assert_eq!(local_origin, origin, "server origin mismatch");
        let _server = ChildGuard(server);
        let reader = thread::spawn(move || {
            for line in stdout.lines().map_while(Result::ok) {
                if let Some(hit) = line.strip_prefix("HIT ") {
                    let _ = tx.send(hit.to_owned());
                }
            }
        });

        // Start WorkspaceService BEFORE workspace is placed in `service.0` so the worker enters
        // `wait_timeout_while(..., REFRESH_POLL=30s, ...)` with `background_ready = false`.
        let service = WorkspaceService::start(Memory::default(), false);

        // Synchronous DB creation + enrollment runs while the worker thread sleeps on 30s poll.
        let ws_dir = root.join("workspace");
        make_private_dir(&ws_dir);
        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        assert_eq!(ws.setup(Ok(&vault)).unwrap().storage, StorageState::Ready);
        let key = vault.key();
        drop(ws);

        let sync_id = Uuid::parse_str(DEVICE_ID).unwrap();
        {
            let mut storage = Storage::open(&ws_dir.join("openusage.db"), &key).unwrap();
            storage
                .enroll_private_sync(&local_origin, sync_id, SYNC_TOKEN, 1)
                .unwrap();
            storage
                .set_private_sync_sharing(sync_id, &BTreeSet::new())
                .unwrap();
            storage
                .queue_private_sync_snapshot(CLOCK_UTC, "UTC", TODAY)
                .unwrap();
        }
        let mut unlocked = open_workspace(ws_dir);
        assert_eq!(unlocked.bootstrap(Ok(&vault)).storage, StorageState::Ready);
        *service.0.lock().unwrap() = Some(unlocked);

        let _ = sync_private_now(Some(&json!({})), &service).unwrap();
        let arrived = rx.recv_timeout(Duration::from_secs(2));
        let quit_ok = service.quit();
        drop(_server);
        let _ = reader.join();
        assert!(quit_ok);
        assert!(
            arrived.is_ok(),
            "OU-SYNC-007: sync_private_now waited >2s after workspace opened (private_sync.rs:481-500 stale !background_ready holds REFRESH_POLL=30s)"
        );
        return;
    }

    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    generate_loopback_cert(root.path());
    let mut probe = Command::new("node")
        .args([
            "-e",
            "const net=require('node:net');const s=net.createServer();s.listen(0,'127.0.0.1',()=>{console.log('https://127.0.0.1:'+s.address().port+'/');s.close();});",
        ])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut origin = String::new();
    BufReader::new(probe.stdout.take().unwrap())
        .read_line(&mut origin)
        .unwrap();
    let _ = probe.wait();
    let origin = origin.trim().to_owned();
    let port = origin
        .trim_start_matches("https://127.0.0.1:")
        .trim_end_matches('/')
        .to_owned();
    spawn_child(
        "f4_sync_now_does_not_wait_30s_after_launch_before_workspace_ready",
        "OU_F4_CHILD",
        root.path(),
        &[
            ("OPENUSAGE_NATIVE_WEB_ORIGIN", origin),
            ("OU_F4_PORT", port),
            ("PATH", std::env::var("PATH").unwrap_or_default()),
        ],
        false,
        false,
    );
}
