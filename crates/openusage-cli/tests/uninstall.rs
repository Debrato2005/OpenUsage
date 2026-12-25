//! OU-DIST-012: `openusage uninstall --integrations` removes stale OpenUsage instance socket files
//! alongside launcher entry, autostart entry, and Claude Code hooks, while keeping unrelated
//! sockets and saved workspace data intact.
#![cfg(unix)]

use openusage_storage::Storage;
use serde_json::Value;
use std::{
    fs,
    os::unix::{
        fs::{PermissionsExt, symlink},
        net::UnixListener,
    },
    path::Path,
    process::{Command, Stdio},
};

const KEY: [u8; 32] = [83; 32];
const LAUNCHER_ENTRY: &str = "app.openusage.desktop.desktop";
const LAUNCHER_MARKER: &str = "X-OpenUsage-Launcher=1";
const AUTOSTART_MARKER: &str = "X-OpenUsage-Autostart=1";
const HOOK_RAW_BACKUP_FILE: &str = ".openusage-settings.raw.backup";
const APP_DIR: &str = "app.openusage.desktop";
const INSTANCE_SOCKET: &str = "control.sock";

fn make_private_dir(path: &Path) {
    fs::create_dir_all(path).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
}

fn run_uninstall(home: &Path, args: &[&str]) -> (i32, String, String) {
    let output = Command::new(env!("CARGO_BIN_EXE_openusage"))
        .env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", "/nonexistent")
        .env("TZ", "UTC")
        .env("LC_ALL", "C.UTF-8")
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("XDG_RUNTIME_DIR", home.join("runtime"))
        .stdin(Stdio::null())
        .args(args)
        .output()
        .unwrap();
    (
        output.status.code().unwrap(),
        String::from_utf8(output.stdout).unwrap(),
        String::from_utf8(output.stderr).unwrap(),
    )
}

#[test]
fn uninstall_integrations_removes_stale_instance_socket_and_preserves_data() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let data = home.join("data");
    let config = home.join("config");
    let runtime = home.join("runtime");
    let app_data = data.join(APP_DIR);
    let workspace = app_data.join("workspace");
    let apps = data.join("applications");
    let autostart_dir = config.join("autostart");
    let claude = home.join(".claude");

    for dir in [&workspace, &runtime, &apps, &autostart_dir, &claude] {
        make_private_dir(dir);
    }

    // Encrypted workspace and key file must stay intact.
    let db_path = workspace.join("openusage.db");
    let key_file = workspace.join(openusage_keys::KEY_FILE);
    fs::write(&key_file, KEY).unwrap();
    fs::set_permissions(&key_file, fs::Permissions::from_mode(0o600)).unwrap();
    drop(Storage::create(&db_path, &KEY).unwrap());
    let db_before = fs::read(&db_path).unwrap();

    // Marked desktop launcher and autostart entries.
    let launcher = apps.join(LAUNCHER_ENTRY);
    fs::write(&launcher, format!("[Desktop Entry]\n{LAUNCHER_MARKER}\n")).unwrap();
    let autostart = autostart_dir.join(LAUNCHER_ENTRY);
    fs::write(&autostart, format!("[Desktop Entry]\n{AUTOSTART_MARKER}\n")).unwrap();

    // Claude statusLine hook with raw byte-for-byte backup.
    let original_settings =
        b"{\"theme\":  \"dark\",\"statusLine\":{\"type\":\"command\",\"command\":\"/bin/echo\"}}\n";
    fs::write(claude.join(HOOK_RAW_BACKUP_FILE), original_settings).unwrap();
    fs::write(
        claude.join("settings.json"),
        br#"{"theme":"dark","statusLine":{"type":"command","command":"openusage capture claude --profile default --chain /bin/echo"}}"#,
    )
    .unwrap();

    // Real stale OpenUsage instance socket (bound, then dropped without unlinking).
    let instance_socket = app_data.join(INSTANCE_SOCKET);
    let listener = UnixListener::bind(&instance_socket).unwrap();
    drop(listener);
    assert!(fs::symlink_metadata(&instance_socket).is_ok());

    // Unrelated socket in XDG_RUNTIME_DIR must remain untouched.
    let unrelated_socket = runtime.join("unrelated.sock");
    let unrelated_listener = UnixListener::bind(&unrelated_socket).unwrap();
    drop(unrelated_listener);

    let (code, out, err) = run_uninstall(home, &["uninstall", "--integrations", "--json"]);
    assert_eq!((code, err.as_str()), (0, ""), "out={out:?} err={err:?}");
    let body: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(body["dataPreserved"], true);
    let removed: Vec<&str> = body["removed"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();

    assert!(!launcher.exists(), "launcher entry must be removed");
    assert!(!autostart.exists(), "autostart entry must be removed");
    assert_eq!(
        fs::read(claude.join("settings.json")).unwrap(),
        original_settings,
        "Claude settings must be restored byte for byte"
    );
    assert!(!claude.join(HOOK_RAW_BACKUP_FILE).exists());

    assert!(
        !instance_socket.exists() && fs::symlink_metadata(&instance_socket).is_err(),
        "OU-DIST-012: stale OpenUsage instance socket {instance_socket:?} must be removed; removed={removed:?}"
    );
    assert!(
        removed.contains(&instance_socket.to_string_lossy().as_ref()),
        "JSON removed list must include {instance_socket:?}: {removed:?}"
    );

    assert!(
        fs::symlink_metadata(&unrelated_socket).is_ok(),
        "unrelated socket in XDG_RUNTIME_DIR must be preserved"
    );
    assert_eq!(
        fs::read(&db_path).unwrap(),
        db_before,
        "OU-DIST-012: saved workspace database must stay intact"
    );
    assert!(key_file.exists(), "workspace key file must stay intact");
}

#[test]
fn uninstall_integrations_never_follows_socket_symlink() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let data = home.join("data");
    let app_data = data.join(APP_DIR);
    let runtime = home.join("runtime");
    for dir in [&app_data, &runtime] {
        make_private_dir(dir);
    }
    let sentinel = home.join("sentinel-keep.txt");
    fs::write(&sentinel, b"keep").unwrap();
    let socket_link = app_data.join(INSTANCE_SOCKET);
    symlink(&sentinel, &socket_link).unwrap();

    let (code, _out, err) = run_uninstall(home, &["uninstall", "--integrations", "--json"]);
    assert_eq!((code, err.as_str()), (0, ""));
    assert_eq!(
        fs::read(&sentinel).unwrap(),
        b"keep",
        "uninstall must never follow or delete the target of a symlink at control.sock"
    );
}

#[test]
fn uninstall_integrations_keeps_live_instance_socket_when_lock_held() {
    use std::fs::OpenOptions;
    use std::os::unix::net::UnixStream;

    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let data = home.join("data");
    let app_data = data.join(APP_DIR);
    let runtime = home.join("runtime");
    for dir in [&app_data, &runtime] {
        make_private_dir(dir);
    }

    let lock_path = app_data.join("instance.lock");
    let lock_file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
        .unwrap();
    lock_file
        .try_lock()
        .expect("hold instance.lock like a running desktop app");

    let instance_socket = app_data.join(INSTANCE_SOCKET);
    let live_listener = UnixListener::bind(&instance_socket).unwrap();

    let (code, out, err) = run_uninstall(home, &["uninstall", "--integrations", "--json"]);
    assert_eq!((code, err.as_str()), (0, ""), "out={out:?} err={err:?}");
    let body: Value = serde_json::from_str(&out).unwrap();
    let removed: Vec<&str> = body["removed"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();

    assert!(
        fs::symlink_metadata(&instance_socket).is_ok(),
        "OU-DIST-012: live instance socket must NOT be deleted while instance.lock is held; removed={removed:?}"
    );
    assert!(
        !removed.contains(&instance_socket.to_string_lossy().as_ref()),
        "live instance socket must not be reported removed: {removed:?}"
    );
    assert!(
        UnixStream::connect(&instance_socket).is_ok(),
        "live listener socket must stay reachable"
    );

    drop(live_listener);
    drop(lock_file);
}
