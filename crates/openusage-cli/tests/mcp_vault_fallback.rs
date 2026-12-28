//! OU-CLI-006 / AT-148 / OU-PORT-002 / SC-048.
//! Regression tests for `openusage mcp` Secret Service fallback when the workspace key file is absent.
//!
//! Runs the real built `openusage` CLI binary (`native-test`, service
//! `app.openusage.desktop.native-test`) under a private synthetic `dbus-daemon` and
//! `gnome-keyring-daemon` inside a private `0o700` fixture directory. Never touches the caller's
//! session bus, keyring, home directory, or credentials.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-cli --features native-test --test mcp_vault_fallback -- --test-threads=1
#![cfg(all(target_os = "linux", feature = "native-test"))]

mod evidence_fixture {
    use openusage_storage as storage;
    include!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/support/reading_evidence.rs"
    ));
}

use openusage_storage::{
    ActivitySourceKind, ProfileAuthMode, ProfileBinding, ProfileBindingInput,
    ProfileConnectionState, ProfileIdentityEvidence, ProfileProvider, QuotaLimit, QuotaReading,
    QuotaWindow, Storage,
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{BufRead, BufReader, Read, Write},
    os::unix::fs::{DirBuilderExt, FileTypeExt, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    thread::JoinHandle,
    time::{Duration, Instant},
};

const DB_KEY: [u8; 32] = [0x6c; 32];
const MISMATCHED_KEY: [u8; 32] = [0x71; 32];
const SERVICE: &str = "app.openusage.desktop.native-test";
const ACCOUNT: &str = "primary-database-key-v1";
const MCP_GRANTS_FILE: &str = "mcp-grants.v1.json";
const PROFILE_ID: &str = "6c000000-0000-4000-8000-000000000001";
const HOME_REF: &str = "6c000000-0000-4000-8000-000000001001";
const BINDING_ID: &str = "6c000000-0000-4000-8000-000000002001";
const RUN_ID: &str = "6c000000-0000-4000-8000-000000010001";
const PROFILE_LABEL: &str = "Vault Canary Alpha";
const PROFILE_EMAIL: &str = "canary-mcp-vault@example.invalid";

fn create_private_dir(path: &Path) {
    fs::DirBuilder::new().mode(0o700).create(path).unwrap();
    let meta = fs::symlink_metadata(path).unwrap();
    assert!(meta.is_dir() && !meta.file_type().is_symlink(), "{path:?}");
    assert_eq!(meta.permissions().mode() & 0o7777, 0o700, "{path:?}");
    assert_eq!(path.canonicalize().unwrap(), path, "{path:?}");
}

fn validate_bus_address(address: &str, socket: &Path) {
    let socket_text = socket.to_str().expect("socket path must be valid UTF-8");
    let expected = format!("unix:path={socket_text}");
    if address != expected {
        let guid = address
            .strip_prefix(&expected)
            .and_then(|suffix| suffix.strip_prefix(",guid="))
            .unwrap_or_else(|| {
                panic!("private bus address escaped fixture: {address:?} (expected {expected:?})")
            });
        assert!(
            guid.len() == 32
                && guid
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
            "invalid private bus guid in {address:?}"
        );
    }
}

fn encode_vault_key(key: &[u8; 32]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut encoded = String::with_capacity(67);
    encoded.push_str("v1:");
    for byte in key {
        encoded.push(HEX[usize::from(byte >> 4)] as char);
        encoded.push(HEX[usize::from(byte & 15)] as char);
    }
    encoded
}

struct PrivateFixture {
    // Dropped before `_root` so daemons stop while fixture files still exist.
    daemon: Option<Child>,
    bus: Option<Child>,
    bus_address: String,
    uid: u32,
    home: PathBuf,
    data: PathBuf,
    config: PathBuf,
    cache: PathBuf,
    state: PathBuf,
    runtime: PathBuf,
    control: PathBuf,
    tmp: PathBuf,
    root: PathBuf,
    _root: tempfile::TempDir,
}

impl PrivateFixture {
    fn new() -> Self {
        let tempdir = tempfile::Builder::new()
            .prefix("ou-mcpv-")
            .tempdir_in("/tmp")
            .expect("create short private temp root");
        fs::set_permissions(tempdir.path(), fs::Permissions::from_mode(0o700)).unwrap();
        let root = tempdir.path().canonicalize().unwrap();
        assert_eq!(&root, tempdir.path(), "fixture root must be canonical");
        let meta = fs::symlink_metadata(&root).unwrap();
        assert!(meta.is_dir() && !meta.file_type().is_symlink());
        assert_eq!(meta.permissions().mode() & 0o7777, 0o700);
        let uid = meta.uid();

        let home = root.join("home");
        let data = root.join("data");
        let config = root.join("config");
        let cache = root.join("cache");
        let state = root.join("state");
        let runtime = root.join("runtime");
        let control = root.join("control");
        let tmp = root.join("tmp");
        for dir in [
            &home, &data, &config, &cache, &state, &runtime, &control, &tmp,
        ] {
            create_private_dir(dir);
            assert!(dir.starts_with(&root) && dir != &root);
        }

        let no_bus = runtime.join("no-session-bus");
        let no_bus_text = no_bus.to_str().unwrap();
        assert!(
            no_bus_text
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/_-.".contains(&b)),
            "disallowed chars in fixture path: {no_bus_text:?}"
        );
        assert!(
            no_bus_text.len() < 108,
            "fixture socket path too long for sockaddr_un: {no_bus_text:?}"
        );
        let bus_address = format!("unix:path={no_bus_text}");

        Self {
            daemon: None,
            bus: None,
            bus_address,
            uid,
            home,
            data,
            config,
            cache,
            state,
            runtime,
            control,
            tmp,
            root,
            _root: tempdir,
        }
    }

    fn apply_env(&self, cmd: &mut Command, path: &str, bus_address: &str) {
        cmd.env_clear()
            .current_dir(&self.home)
            .env("HOME", &self.home)
            .env("PATH", path)
            .env("TZ", "UTC")
            .env("LC_ALL", "C.UTF-8")
            .env("XDG_DATA_HOME", &self.data)
            .env("XDG_CONFIG_HOME", &self.config)
            .env("XDG_CACHE_HOME", &self.cache)
            .env("XDG_STATE_HOME", &self.state)
            .env("XDG_RUNTIME_DIR", &self.runtime)
            .env("GNOME_KEYRING_CONTROL", &self.control)
            .env("TMPDIR", &self.tmp)
            .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", &self.root)
            .env("DBUS_SESSION_BUS_ADDRESS", bus_address);
    }

    fn start_secret_service(&mut self) {
        let socket = self.runtime.join("bus");
        let socket_text = socket.to_str().unwrap();
        assert!(
            socket_text
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/_-.".contains(&b)),
            "disallowed chars in socket path: {socket_text:?}"
        );
        assert!(
            socket_text.len() < 108,
            "socket path too long for sockaddr_un: {socket_text:?}"
        );
        assert!(
            matches!(fs::symlink_metadata(&socket), Err(e) if e.kind() == std::io::ErrorKind::NotFound),
            "private bus socket already exists: {socket:?}"
        );

        let bus_config = self.root.join("session-bus.conf");
        // No service directories: only explicitly started test services can join this bus.
        let config_xml = format!(
            "<busconfig><type>session</type><listen>unix:path={socket_text}</listen><auth>EXTERNAL</auth><policy user=\"{}\"><allow own=\"*\"/><allow send_destination=\"*\"/><allow receive_sender=\"*\"/></policy></busconfig>\n",
            self.uid
        );
        fs::write(&bus_config, config_xml).unwrap();
        fs::set_permissions(&bus_config, fs::Permissions::from_mode(0o600)).unwrap();

        let mut bus_cmd = Command::new("/usr/bin/dbus-daemon");
        self.apply_env(&mut bus_cmd, "/usr/bin:/bin", &self.bus_address);
        bus_cmd
            .args([
                "--nofork",
                "--print-address=1",
                &format!("--config-file={}", bus_config.display()),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let bus = bus_cmd.spawn().expect("spawn private dbus-daemon");
        self.bus = Some(bus);
        let mut line = String::new();
        {
            let stdout = self
                .bus
                .as_mut()
                .expect("private dbus-daemon registered")
                .stdout
                .as_mut()
                .expect("dbus-daemon stdout");
            BufReader::new(stdout).read_line(&mut line).unwrap();
        }
        let address = line.trim().to_owned();
        validate_bus_address(&address, &socket);
        let socket_meta = fs::symlink_metadata(&socket).unwrap();
        assert!(socket_meta.file_type().is_socket(), "{socket:?}");
        assert_eq!(socket_meta.uid(), self.uid);
        assert_eq!(socket_meta.nlink(), 1);
        assert_eq!(socket.canonicalize().unwrap(), socket);
        self.bus_address = address;

        let mut daemon_cmd = Command::new("/usr/bin/gnome-keyring-daemon");
        self.apply_env(&mut daemon_cmd, "/usr/bin:/bin", &self.bus_address);
        daemon_cmd
            .args([
                "--foreground",
                "--components=secrets",
                "--unlock",
                &format!("--control-directory={}", self.control.display()),
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let daemon = daemon_cmd
            .spawn()
            .expect("spawn private gnome-keyring-daemon");
        self.daemon = Some(daemon);
        {
            let mut stdin = self
                .daemon
                .as_mut()
                .expect("private gnome-keyring-daemon registered")
                .stdin
                .take()
                .unwrap();
            stdin
                .write_all(b"OpenUsage synthetic MCP vault fixture passphrase")
                .unwrap();
        }

        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(status) = self.daemon.as_mut().unwrap().try_wait().unwrap() {
                panic!("private gnome-keyring-daemon exited early: {status}");
            }
            if self.default_collection_unlocked() {
                break;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting for unlocked private Secret Service"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    fn default_collection_unlocked(&self) -> bool {
        let mut alias_cmd = Command::new("/usr/bin/gdbus");
        self.apply_env(&mut alias_cmd, "/usr/bin:/bin", &self.bus_address);
        let Ok(alias) = alias_cmd
            .args([
                "call",
                "--session",
                "--dest",
                "org.freedesktop.secrets",
                "--object-path",
                "/org/freedesktop/secrets",
                "--method",
                "org.freedesktop.Secret.Service.ReadAlias",
                "default",
            ])
            .stdin(Stdio::null())
            .output()
        else {
            return false;
        };
        if !alias.status.success() {
            return false;
        }
        let alias_out = String::from_utf8_lossy(&alias.stdout);
        let Some(collection) = alias_out
            .split('\'')
            .find(|part| part.starts_with("/org/freedesktop/secrets/collection/"))
        else {
            return false;
        };
        let mut locked_cmd = Command::new("/usr/bin/gdbus");
        self.apply_env(&mut locked_cmd, "/usr/bin:/bin", &self.bus_address);
        let Ok(locked) = locked_cmd
            .args([
                "call",
                "--session",
                "--dest",
                "org.freedesktop.secrets",
                "--object-path",
                collection,
                "--method",
                "org.freedesktop.DBus.Properties.Get",
                "org.freedesktop.Secret.Collection",
                "Locked",
            ])
            .stdin(Stdio::null())
            .output()
        else {
            return false;
        };
        locked.status.success() && String::from_utf8_lossy(&locked.stdout).contains("false")
    }

    fn store_vault_key(&self, key: &[u8; 32]) {
        assert!(self.daemon.is_some(), "private Secret Service not started");
        let encoded = encode_vault_key(key);
        let mut cmd = Command::new("/usr/bin/secret-tool");
        self.apply_env(&mut cmd, "/usr/bin:/bin", &self.bus_address);
        let mut child = cmd
            .args([
                "store",
                "--label=OpenUsage synthetic MCP vault key",
                "service",
                SERVICE,
                "username",
                ACCOUNT,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn secret-tool store");
        child
            .stdin
            .take()
            .unwrap()
            .write_all(encoded.as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "secret-tool store failed ({}): {}",
            output.status,
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn seed_workspace(&self) -> (PathBuf, String) {
        let workspace = self.data.join("app.openusage.desktop/workspace");
        fs::create_dir_all(&workspace).unwrap();
        fs::set_permissions(&workspace, fs::Permissions::from_mode(0o700)).unwrap();
        let app_config = self.config.join("app.openusage.desktop");
        fs::create_dir_all(&app_config).unwrap();
        fs::set_permissions(&app_config, fs::Permissions::from_mode(0o700)).unwrap();

        let key_file = workspace.join(openusage_keys::KEY_FILE);
        fs::write(&key_file, DB_KEY).unwrap();
        fs::set_permissions(&key_file, fs::Permissions::from_mode(0o600)).unwrap();

        let now = jiff::Timestamp::from_second(1_797_649_200)
            .unwrap()
            .as_millisecond(); // 2026-12-19T03:00:00Z
        let clock = utc(now);
        let observed = utc(now - 2 * 60_000);
        let reset = (now + 2 * 3_600_000) / 1_000;

        let mut storage = Storage::create(&workspace.join("openusage.db"), &DB_KEY).unwrap();
        storage
            .create_profile_for(
                PROFILE_ID,
                PROFILE_LABEL,
                HOME_REF,
                ProfileProvider::Codex,
                ProfileAuthMode::DeviceCode,
            )
            .unwrap();
        storage
            .record_profile_connection(PROFILE_ID, HOME_REF, ProfileConnectionState::Connected)
            .unwrap();
        let evidence = ProfileIdentityEvidence {
            email: PROFILE_EMAIL.into(),
            plan: Some("Pro".into()),
        };
        let binding = ProfileBinding {
            profile_id: PROFILE_ID.into(),
            home_reference: HOME_REF.into(),
            binding_id: BINDING_ID.into(),
        };
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: RUN_ID.into(),
                    binding,
                    identity_evidence: evidence.clone(),
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: observed.clone(),
                    observed_at_utc: observed.clone(),
                    completed_at_utc: observed.clone(),
                    limits: vec![QuotaLimit {
                        limit_id: "codex".into(),
                        limit_name: Some("Codex".into()),
                        primary: Some(QuotaWindow {
                            used_percent: 35,
                            window_duration_mins: Some(300),
                            resets_at_unix: Some(reset),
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
                    profile_id: PROFILE_ID.into(),
                    expected_home_reference: HOME_REF.into(),
                    expected_previous_binding_id: None,
                    new_binding_id: BINDING_ID.into(),
                    evidence,
                    observed_at_utc: observed,
                }),
            )
            .unwrap();
        drop(storage);

        let grants_tmp = workspace.join(format!("{MCP_GRANTS_FILE}.tmp"));
        let grants_path = workspace.join(MCP_GRANTS_FILE);
        let grants = json!({
            "version": 1,
            "enabled": true,
            "accounts": [{ "profileId": PROFILE_ID, "handle": "alpha", "budgetWarnPercent": null }],
            "fields": ["status"]
        });
        fs::write(&grants_tmp, serde_json::to_vec_pretty(&grants).unwrap()).unwrap();
        fs::set_permissions(&grants_tmp, fs::Permissions::from_mode(0o600)).unwrap();
        fs::rename(&grants_tmp, &grants_path).unwrap();

        (workspace, clock)
    }

    fn spawn_mcp(&self, clock: &str) -> McpClient {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_openusage"));
        self.apply_env(&mut cmd, "/nonexistent", &self.bus_address);
        cmd.env("OPENUSAGE_NATIVE_CLOCK", clock)
            .arg("mcp")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = cmd.spawn().expect("spawn openusage mcp");
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        let mut stderr = child.stderr.take().unwrap();
        let mut client = McpClient {
            child,
            stdin: Some(stdin),
            stdout,
            stderr_reader: None,
        };
        let stderr_reader = std::thread::Builder::new()
            .name("mcp-stderr-drain".into())
            .spawn(move || -> std::io::Result<Vec<u8>> {
                let mut bytes = Vec::new();
                stderr.read_to_end(&mut bytes)?;
                Ok(bytes)
            })
            .expect("spawn stderr drain thread");
        client.stderr_reader = Some(stderr_reader);
        let init = client.request(
            1,
            "initialize",
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "mcp-vault-fallback", "version": "1" }
            }),
        );
        assert_eq!(init["result"]["serverInfo"]["name"], "openusage", "{init}");
        client.notify("notifications/initialized", json!({}));
        client
    }
}

impl Drop for PrivateFixture {
    fn drop(&mut self) {
        if let Some(mut daemon) = self.daemon.take() {
            let _ = daemon.kill();
            let _ = daemon.wait();
        }
        if let Some(mut bus) = self.bus.take() {
            let _ = bus.kill();
            let _ = bus.wait();
        }
    }
}

struct McpClient {
    child: Child,
    stdin: Option<ChildStdin>,
    stdout: BufReader<ChildStdout>,
    stderr_reader: Option<JoinHandle<std::io::Result<Vec<u8>>>>,
}

impl McpClient {
    fn pid(&self) -> u32 {
        self.child.id()
    }

    fn notify(&mut self, method: &str, params: Value) {
        let line = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        });
        let stdin = self.stdin.as_mut().expect("stdin open");
        writeln!(stdin, "{line}").unwrap();
        stdin.flush().unwrap();
    }

    fn request(&mut self, id: u64, method: &str, params: Value) -> Value {
        let line = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });
        let stdin = self.stdin.as_mut().expect("stdin open");
        writeln!(stdin, "{line}").unwrap();
        stdin.flush().unwrap();
        let mut resp = String::new();
        let read = self.stdout.read_line(&mut resp).unwrap();
        assert!(read > 0, "openusage mcp closed stdout unexpectedly");
        serde_json::from_str(resp.trim())
            .unwrap_or_else(|e| panic!("openusage mcp emitted non-JSON stdout ({e}): {resp:?}"))
    }

    fn finish(mut self) -> (i32, Vec<u8>) {
        drop(self.stdin.take());
        let status = self.child.wait().unwrap();
        let stderr = self
            .stderr_reader
            .take()
            .expect("openusage mcp stderr reader")
            .join()
            .unwrap_or_else(|payload| std::panic::resume_unwind(payload))
            .expect("read openusage mcp stderr bytes");
        (status.code().unwrap_or(-1), stderr)
    }
}

impl Drop for McpClient {
    fn drop(&mut self) {
        let _ = self.stdin.take();
        let _ = self.child.kill();
        let _ = self.child.wait();
        if let Some(reader) = self.stderr_reader.take() {
            let _ = reader.join();
        }
    }
}

fn utc(ms: i64) -> String {
    jiff::Timestamp::from_millisecond(ms)
        .unwrap()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn workspace_snapshot(workspace: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut files = BTreeMap::new();
    for entry in fs::read_dir(workspace).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with("-shm") || name == MCP_GRANTS_FILE {
            continue;
        }
        let path = entry.path();
        if path.is_file() {
            files.insert(name, fs::read(path).unwrap());
        } else {
            files.insert(name, Vec::new());
        }
    }
    files
}

fn parse_mcp_tool_text(resp: &Value) -> Value {
    let text = resp["result"]["content"][0]["text"]
        .as_str()
        .unwrap_or_else(|| panic!("expected MCP text content: {resp}"));
    serde_json::from_str(text)
        .unwrap_or_else(|e| panic!("MCP text content must be valid JSON ({e}): {text}"))
}

fn assert_no_private_canaries(resp: &Value, fixture_root: &Path) {
    let raw = resp.to_string();
    for canary in [
        PROFILE_ID,
        HOME_REF,
        BINDING_ID,
        RUN_ID,
        PROFILE_LABEL,
        PROFILE_EMAIL,
        fixture_root.to_str().unwrap(),
    ] {
        assert!(!raw.contains(canary), "MCP leaked canary {canary:?}: {raw}");
    }
}

fn assert_no_network_listener(pid: u32) {
    let mut socket_inodes = BTreeSet::new();
    for entry in fs::read_dir(format!("/proc/{pid}/fd")).unwrap() {
        let Ok(target) = fs::read_link(entry.unwrap().path()) else {
            continue;
        };
        let target = target.to_string_lossy();
        if let Some(inode) = target
            .strip_prefix("socket:[")
            .and_then(|s| s.strip_suffix(']'))
        {
            socket_inodes.insert(inode.to_owned());
        }
    }
    if socket_inodes.is_empty() {
        return;
    }
    for proc_net in [
        "/proc/net/tcp",
        "/proc/net/tcp6",
        "/proc/net/udp",
        "/proc/net/udp6",
    ] {
        if let Ok(text) = fs::read_to_string(proc_net) {
            for line in text.lines().skip(1) {
                let cols: Vec<&str> = line.split_whitespace().collect();
                if let Some(inode) = cols.get(9) {
                    assert!(
                        !socket_inodes.contains(*inode),
                        "OU-PORT-002 violation: openusage mcp holds network socket in {proc_net}: {line}"
                    );
                }
            }
        }
    }
    if let Ok(text) = fs::read_to_string("/proc/net/unix") {
        for line in text.lines().skip(1) {
            let cols: Vec<&str> = line.split_whitespace().collect();
            let flags = cols.get(3).copied().unwrap_or("");
            let inode = cols.get(6).copied().unwrap_or("");
            let path = cols.get(7).copied().unwrap_or("");
            if socket_inodes.contains(inode) && flags == "00010000" {
                panic!(
                    "OU-PORT-002 violation: openusage mcp holds listening Unix socket ({path}): {line}"
                );
            }
        }
    }
}

#[test]
fn missing_key_file_with_mismatched_vault_key_returns_locked_quietly() {
    let mut fixture = PrivateFixture::new();
    fixture.start_secret_service();
    fixture.store_vault_key(&MISMATCHED_KEY);
    let (workspace, clock) = fixture.seed_workspace();
    let ws_before = workspace_snapshot(&workspace);

    let mut mcp = fixture.spawn_mcp(&clock);
    let file_ok = mcp.request(
        10,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(file_ok["result"]["isError"], false, "{file_ok}");
    assert_eq!(
        parse_mcp_tool_text(&file_ok)["accounts"][0]["account"],
        "alpha"
    );
    assert_no_private_canaries(&file_ok, &fixture.root);

    let key_file = workspace.join(openusage_keys::KEY_FILE);
    let key_backup = fixture.home.join("key.bak");
    fs::rename(&key_file, &key_backup).unwrap();

    let locked = mcp.request(
        11,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(locked["result"]["isError"], true, "{locked}");
    assert_eq!(parse_mcp_tool_text(&locked)["error"]["code"], "locked");
    assert!(!locked.to_string().contains("alpha"), "{locked}");
    assert_no_private_canaries(&locked, &fixture.root);

    fs::rename(&key_backup, &key_file).unwrap();
    let restored = mcp.request(
        12,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(restored["result"]["isError"], false, "{restored}");
    assert_eq!(
        parse_mcp_tool_text(&restored)["accounts"][0]["account"],
        "alpha"
    );
    assert_no_private_canaries(&restored, &fixture.root);

    assert_no_network_listener(mcp.pid());
    let (exit_code, stderr) = mcp.finish();
    assert_eq!(
        workspace_snapshot(&workspace),
        ws_before,
        "openusage mcp must never write to DB, WAL, or workspace files"
    );
    assert_eq!(
        (exit_code, stderr.as_slice()),
        (0, b"".as_slice()),
        "mismatched valid synthetic vault key must return locked quietly without stderr diagnostics (lossy={:?})",
        String::from_utf8_lossy(&stderr)
    );
}

#[test]
fn missing_key_file_with_matching_vault_key_succeeds_quietly() {
    let mut fixture = PrivateFixture::new();
    fixture.start_secret_service();
    fixture.store_vault_key(&DB_KEY);
    let (workspace, clock) = fixture.seed_workspace();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::remove_file(&key_file).unwrap();
    let ws_before = workspace_snapshot(&workspace);

    let mut mcp = fixture.spawn_mcp(&clock);
    let ok = mcp.request(
        20,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(ok["result"]["isError"], false, "{ok}");
    let body = parse_mcp_tool_text(&ok);
    assert_eq!(body["accounts"][0]["account"], "alpha");
    assert_eq!(body["accounts"][0]["provider"], "codex");
    assert_eq!(body["accounts"][0]["quotaState"], "current");
    assert_no_private_canaries(&ok, &fixture.root);

    assert_no_network_listener(mcp.pid());
    let (exit_code, stderr) = mcp.finish();
    assert_eq!(
        workspace_snapshot(&workspace),
        ws_before,
        "openusage mcp must never write to DB, WAL, or workspace files"
    );
    assert_eq!(
        (exit_code, stderr.as_slice()),
        (0, b"".as_slice()),
        "unexpected stderr diagnostics (lossy={:?})",
        String::from_utf8_lossy(&stderr)
    );
}

#[test]
fn missing_key_file_with_empty_vault_returns_locked_quietly() {
    let mut fixture = PrivateFixture::new();
    fixture.start_secret_service();
    let (workspace, clock) = fixture.seed_workspace();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::remove_file(&key_file).unwrap();
    let ws_before = workspace_snapshot(&workspace);

    let mut mcp = fixture.spawn_mcp(&clock);
    let locked = mcp.request(
        30,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(locked["result"]["isError"], true, "{locked}");
    assert_eq!(parse_mcp_tool_text(&locked)["error"]["code"], "locked");
    assert!(!locked.to_string().contains("alpha"), "{locked}");
    assert_no_private_canaries(&locked, &fixture.root);

    assert_no_network_listener(mcp.pid());
    let (exit_code, stderr) = mcp.finish();
    assert_eq!(
        workspace_snapshot(&workspace),
        ws_before,
        "openusage mcp must never write to DB, WAL, or workspace files"
    );
    assert_eq!(
        (exit_code, stderr.as_slice()),
        (0, b"".as_slice()),
        "unexpected stderr diagnostics (lossy={:?})",
        String::from_utf8_lossy(&stderr)
    );
}

#[test]
fn missing_key_file_with_no_session_bus_fails_closed_quietly() {
    let fixture = PrivateFixture::new();
    let (workspace, clock) = fixture.seed_workspace();
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::remove_file(&key_file).unwrap();
    let ws_before = workspace_snapshot(&workspace);

    let mut mcp = fixture.spawn_mcp(&clock);
    let locked = mcp.request(
        40,
        "tools/call",
        json!({ "name": "get_usage_status", "arguments": {} }),
    );
    assert_eq!(locked["result"]["isError"], true, "{locked}");
    assert_eq!(parse_mcp_tool_text(&locked)["error"]["code"], "locked");
    assert!(!locked.to_string().contains("alpha"), "{locked}");
    assert_no_private_canaries(&locked, &fixture.root);

    assert_no_network_listener(mcp.pid());
    let (exit_code, stderr) = mcp.finish();
    assert_eq!(
        workspace_snapshot(&workspace),
        ws_before,
        "openusage mcp must never write to DB, WAL, or workspace files"
    );
    assert_eq!(
        (exit_code, stderr.as_slice()),
        (0, b"".as_slice()),
        "unexpected stderr diagnostics (lossy={:?})",
        String::from_utf8_lossy(&stderr)
    );
}
