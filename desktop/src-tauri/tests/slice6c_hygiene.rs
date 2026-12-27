//! Slice 6c desktop hygiene regression tests (OU-DATA-027, OU-PORT-002):
//! - B5: `Workspace::apply_restore` clears `mcp-grants.v1.json` BEFORE `restore::apply` so a
//!   failed restore leaves MCP disabled rather than retaining stale grants.
//! - Leftover `.mcp-grants-*.tmp` cleanup: `Workspace::delete_all_local_data` rejects invalid
//!   temp names with `LocalDeletionUnsafe`, then succeeds and removes both `mcp-grants.v1.json`
//!   and valid leftover `.mcp-grants-<alnum>.tmp` files (run under `native-test` in an isolated
//!   child process with `OPENUSAGE_PRIVATE_KEYRING_FIXTURE`).
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test slice6c_hygiene
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test slice6c_hygiene
#![cfg(unix)]

use openusage_desktop::{
    backup,
    keyvault::{KeyVault, VaultError},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    workspace::{CommandError, Workspace},
};
use openusage_storage::{
    ProfileAuthMode, ProfileProvider, Storage,
    mcp_grants::{MCP_GRANTS_FILE, McpGrants},
};
use std::{
    cell::RefCell,
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};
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

fn write_private_file(path: &Path, bytes: &[u8]) {
    fs::write(path, bytes).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).unwrap();
}

#[test]
fn failed_restore_clears_mcp_grants_before_restore_runs() {
    let dir = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let ws_dir = dir.path().join("workspace");
    let backup_dir = dir.path().join("backups");
    let vault = MemoryVault::new();
    let mut ws = open_workspace(ws_dir.clone());
    ws.setup(Ok(&vault)).unwrap();
    ws.create_profile_for(
        "B5 Codex",
        ProfileProvider::Codex,
        ProfileAuthMode::DeviceCode,
    )
    .unwrap();

    let password = Zeroizing::new("synthetic-slice6c-b5-password".to_owned());
    let archive = backup::create(&backup_dir, ws.backup_snapshot().unwrap(), password.clone())
        .expect("create synthetic backup");
    let preview = ws
        .prepare_restore_preview(&backup_dir, &archive.file_name, password)
        .expect("prepare restore preview");

    // Stage active MCP grants after preview creation.
    let grants_path = ws_dir.join(MCP_GRANTS_FILE);
    let grants = McpGrants {
        version: 1,
        enabled: true,
        accounts: vec![],
        fields: vec!["status".into()],
    };
    write_private_file(&grants_path, &serde_json::to_vec_pretty(&grants).unwrap());
    assert!(grants_path.exists());

    // Mutate the database out-of-band so `restore::apply` fails with `StaleRestorePreview`
    // immediately after `clear_grants` executes in `Workspace::apply_restore`.
    {
        let mut external = Storage::open(&ws_dir.join("openusage.db"), &vault.key()).unwrap();
        external.set_time_zone("Asia/Kolkata").unwrap();
    }

    assert_eq!(
        ws.apply_restore(&preview.preview_id, true).err(),
        Some(CommandError::StaleRestorePreview)
    );
    assert!(
        !grants_path.exists(),
        "failed restore must still leave mcp-grants.v1.json deleted (B5, OU-DATA-027)"
    );
}

#[cfg(feature = "native-test")]
#[test]
fn local_data_deletion_cleans_valid_mcp_grant_temps_and_rejects_invalid_names() {
    use std::io::Write;
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    struct ChildGuard(Child);
    impl Drop for ChildGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    if std::env::var_os("OPENUSAGE_SLICE6C_DELETE_CHILD").is_some() {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_PRIVATE_KEYRING_FIXTURE").unwrap());
        let ws_dir = root.join("workspace");
        let vault = MemoryVault::new();
        let mut ws = open_workspace(ws_dir.clone());
        ws.setup(Ok(&vault)).unwrap();

        let grants_path = ws_dir.join(MCP_GRANTS_FILE);
        let valid_tmp = ws_dir.join(".mcp-grants-abc123XYZ.tmp");
        let invalid_tmp = ws_dir.join(".mcp-grants-bad!.tmp");
        write_private_file(&grants_path, b"{}");
        write_private_file(&valid_tmp, b"{}");
        write_private_file(&invalid_tmp, b"{}");

        // Invalid temp filenames must fail closed with LocalDeletionUnsafe.
        assert_eq!(
            ws.delete_all_local_data(
                Ok(&vault),
                true,
                openusage_desktop::leaderboard_credentials::prepare,
            )
            .err(),
            Some(CommandError::LocalDeletionUnsafe)
        );
        assert!(grants_path.exists());
        assert!(valid_tmp.exists());
        assert!(invalid_tmp.exists());

        // Removing only the invalid file lets deletion succeed and remove valid `.mcp-grants-*.tmp`.
        fs::remove_file(&invalid_tmp).unwrap();
        ws.delete_all_local_data(
            Ok(&vault),
            true,
            openusage_desktop::leaderboard_credentials::prepare,
        )
        .expect("deletion must clean mcp-grants.v1.json and valid .mcp-grants-*.tmp");

        assert!(!grants_path.exists(), "mcp-grants.v1.json must be deleted");
        assert!(
            !valid_tmp.exists(),
            "leftover .mcp-grants-*.tmp must be deleted"
        );
        return;
    }

    let root = tempfile::Builder::new()
        .prefix("ou-s6c-")
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let root_path = root.path().canonicalize().unwrap();
    let mk = |name: &str| {
        let p = root_path.join(name);
        fs::create_dir_all(&p).unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o700)).unwrap();
        p
    };
    let home = mk("h");
    let config = mk("c");
    let data = mk("d");
    let cache = mk("a");
    let state = mk("s");
    let runtime = mk("r");
    let control = mk("k");
    let bus_path = runtime.join("bus");
    let bus_addr = format!("unix:path={}", bus_path.display());

    let dbus = Command::new("dbus-daemon")
        .args(["--session", "--nofork", &format!("--address={bus_addr}")])
        .env_clear()
        .env("HOME", &home)
        .env("XDG_RUNTIME_DIR", &runtime)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("start private dbus-daemon");
    let _dbus_guard = ChildGuard(dbus);
    let wait_bus = Instant::now() + Duration::from_secs(5);
    while !bus_path.exists() {
        assert!(Instant::now() < wait_bus, "private dbus socket timed out");
        std::thread::sleep(Duration::from_millis(20));
    }

    let sdk = std::env::var_os("OPENUSAGE_SECRET_SERVICE_SDK").map(PathBuf::from);
    let keyring_bin = sdk
        .as_ref()
        .map(|s| s.join("runtime/usr/bin/gnome-keyring-daemon"))
        .unwrap_or_else(|| PathBuf::from("gnome-keyring-daemon"));
    let mut keyring_cmd = Command::new(keyring_bin);
    keyring_cmd
        .args([
            "--foreground",
            "--components=secrets",
            "--unlock",
            &format!("--control-directory={}", control.display()),
        ])
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", &home)
        .env("XDG_CONFIG_HOME", &config)
        .env("XDG_DATA_HOME", &data)
        .env("XDG_CACHE_HOME", &cache)
        .env("XDG_STATE_HOME", &state)
        .env("XDG_RUNTIME_DIR", &runtime)
        .env("DBUS_SESSION_BUS_ADDRESS", &bus_addr)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(s) = sdk.as_ref() {
        keyring_cmd.env(
            "LD_LIBRARY_PATH",
            s.join("runtime/usr/lib/x86_64-linux-gnu"),
        );
    }
    let mut keyring = keyring_cmd.spawn().expect("start private gnome-keyring");
    keyring
        .stdin
        .take()
        .unwrap()
        .write_all(b"OpenUsage synthetic keyring fixture passphrase")
        .unwrap();
    let _keyring_guard = ChildGuard(keyring);

    let wait_secret = Instant::now() + Duration::from_secs(10);
    // ReadAlias can auto-start a different daemon before --unlock claims the name.
    let expected_owner = format!("(uint32 {},)", _keyring_guard.0.id());
    loop {
        let owner = Command::new("gdbus")
            .args([
                "call",
                "--session",
                "--dest",
                "org.freedesktop.DBus",
                "--object-path",
                "/org/freedesktop/DBus",
                "--method",
                "org.freedesktop.DBus.GetConnectionUnixProcessID",
                "org.freedesktop.secrets",
            ])
            .env("DBUS_SESSION_BUS_ADDRESS", &bus_addr)
            .output()
            .expect("query private Secret Service owner");
        if owner.status.success() {
            assert_eq!(
                String::from_utf8_lossy(&owner.stdout).trim(),
                expected_owner
            );
            break;
        }
        assert!(
            Instant::now() < wait_secret,
            "private keyring did not claim the Secret Service name in time"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
    loop {
        let out = Command::new("gdbus")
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
            .env("DBUS_SESSION_BUS_ADDRESS", &bus_addr)
            .output();
        if let Ok(out) = out
            && out.status.success()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(collection) = text
                .split('\'')
                .find(|s| s.starts_with("/org/freedesktop/secrets/collection/"))
            {
                let locked = Command::new("gdbus")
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
                    .env("DBUS_SESSION_BUS_ADDRESS", &bus_addr)
                    .output();
                if let Ok(locked) = locked
                    && String::from_utf8_lossy(&locked.stdout).contains("false")
                {
                    break;
                }
            }
        }
        assert!(
            Instant::now() < wait_secret,
            "private Secret Service did not unlock in time"
        );
        std::thread::sleep(Duration::from_millis(50));
    }

    let exe = std::env::current_exe().expect("current test binary path");
    let mut child_cmd = Command::new(exe);
    child_cmd
        .args([
            "--exact",
            "local_data_deletion_cleans_valid_mcp_grant_temps_and_rejects_invalid_names",
            "--nocapture",
        ])
        .env("OPENUSAGE_SLICE6C_DELETE_CHILD", "1")
        .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", &root_path)
        .env("HOME", &home)
        .env("XDG_CONFIG_HOME", &config)
        .env("XDG_DATA_HOME", &data)
        .env("XDG_CACHE_HOME", &cache)
        .env("XDG_STATE_HOME", &state)
        .env("XDG_RUNTIME_DIR", &runtime)
        .env("DBUS_SESSION_BUS_ADDRESS", &bus_addr);
    if let Some(s) = sdk.as_ref() {
        child_cmd.env(
            "LD_LIBRARY_PATH",
            s.join("runtime/usr/lib/x86_64-linux-gnu"),
        );
    }
    let output = child_cmd.output().expect("spawn child process");
    assert!(
        output.status.success(),
        "child failed ({:?}):\nstdout: {}\nstderr: {}",
        output.status,
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
