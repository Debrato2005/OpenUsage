//! OU-SYNC-018, AT-108: the sync service cannot create, change or replay a website refresh.
//!
//! The desktop runs its real refresh poll against a loopback HTTPS service that lies (SC-070).
//! Synthetic keys, a private temporary home and no provider.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test refresh_proof
#![cfg(all(feature = "native-test", target_os = "linux"))]

use openusage_desktop::{
    WorkspaceService,
    keyvault::{KeyVault, VaultError},
    private_sync::{load_private_sync, native_sync_tick},
    provider::ProviderCoordinator,
    restore::RestoreCache,
    service::Memory,
    workspace::{StorageState, Workspace},
};
use openusage_storage::Storage;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    fs,
    io::{BufRead, BufReader},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
};
use uuid::Uuid;
use zeroize::Zeroizing;

const TOKEN: &str = "ou1.809.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const DEVICE: &str = "88888888-8888-4888-8888-888888888809";
const FORGED: [&str; 12] = [
    "no proof",
    "empty proof",
    "random bytes",
    "another key",
    "revoked browser",
    "revoked key, current epoch",
    "current key, earlier epoch",
    "another desktop",
    "another purpose",
    "changed time",
    "an hour old",
    "an hour ahead",
];

/// Keeps the synthetic workspace key in the private home, so a second process opens the same workspace.
struct FileVault(PathBuf, RefCell<()>);

impl KeyVault for FileVault {
    fn load(&self) -> Result<Option<Zeroizing<[u8; 32]>>, VaultError> {
        Ok(fs::read(&self.0)
            .ok()
            .map(|bytes| Zeroizing::new(bytes.try_into().unwrap())))
    }

    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        let _guard = self.1.borrow_mut();
        fs::write(&self.0, key).unwrap();
        Ok(())
    }

    fn remove(&self, _: &[u8; 32]) -> Result<(), VaultError> {
        fs::remove_file(&self.0).unwrap();
        Ok(())
    }
}

struct Service(Child);

impl Drop for Service {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn vault(root: &Path) -> FileVault {
    FileVault(root.join("workspace.key"), RefCell::new(()))
}

fn workspace(root: &Path) -> Workspace {
    Workspace::with_services(
        root.join("workspace"),
        RestoreCache::default(),
        ProviderCoordinator::default(),
    )
    .unwrap()
}

/// Links a desktop and revokes a browser once, so epoch 1 has a key that a revoked browser still holds.
fn link_and_rotate(root: &Path, origin: &str) {
    let mut fresh = workspace(root);
    assert_eq!(
        fresh.setup(Ok(&vault(root))).unwrap().storage,
        StorageState::Ready
    );
    drop(fresh);
    let key = vault(root).load().unwrap().unwrap();
    let id = Uuid::parse_str(DEVICE).unwrap();
    let mut storage = Storage::open(&root.join("workspace/openusage.db"), &key).unwrap();
    storage.enroll_private_sync(origin, id, TOKEN, 1).unwrap();
    let link_key = |storage: &Storage| -> String {
        let state = storage.private_sync_enrollment().unwrap().unwrap();
        let (_, bytes) = state.key().browser_link_key();
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    };
    let revoked = link_key(&storage);
    storage.rotate_private_sync_key(id, 1, 2).unwrap();
    let current = link_key(&storage);
    assert_ne!(revoked, current);
    let keys = json!({"desktopId": DEVICE, "revoked": revoked, "current": current});
    fs::write(root.join("keys.json"), keys.to_string()).unwrap();
}

struct Desktop<'a> {
    root: &'a Path,
    service: WorkspaceService,
}

impl<'a> Desktop<'a> {
    fn start(root: &'a Path) -> Self {
        let service = WorkspaceService::start(Memory::default(), false);
        let mut opened = workspace(root);
        assert_eq!(
            opened.bootstrap(Ok(&vault(root))).storage,
            StorageState::Ready
        );
        *service.0.lock().unwrap() = Some(opened);
        Self { root, service }
    }

    /// Lets the service answer one claim with this case. Returns whether the desktop says that it ran.
    fn claim(&self, case: &str) -> bool {
        let before = self.log().len();
        let shown = self.last_refresh();
        fs::write(self.root.join("case"), case).unwrap();
        native_sync_tick(&self.service);
        let log = self.log().split_off(before);
        assert!(
            log.contains(&json!({"claimed": case})),
            "the desktop never took the case {case:?}: {log:?}"
        );
        let reported = log.contains(&json!({"reported": case, "ran": true}));
        let now = self.last_refresh();
        let ran = now["result"] == "ran" && now != shown;
        assert_eq!(
            ran, reported,
            "the website and the desktop disagree about {case:?}: {log:?}, {now}"
        );
        ran
    }

    fn log(&self) -> Vec<Value> {
        fs::read_to_string(self.root.join("log.jsonl"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn last_refresh(&self) -> Value {
        let view = load_private_sync(Some(&json!({})), &self.service).unwrap();
        serde_json::to_value(view).unwrap()["lastRefresh"].clone()
    }
}

#[test]
fn only_a_fresh_proof_from_the_current_browser_key_runs_a_refresh_and_only_once() {
    if let Some(phase) = std::env::var_os("OPENUSAGE_REFRESH_PROOF_PHASE") {
        let root = PathBuf::from(std::env::var_os("OPENUSAGE_PRIVATE_KEYRING_FIXTURE").unwrap());
        if phase == "first" {
            link_and_rotate(
                &root,
                &std::env::var("OPENUSAGE_NATIVE_WEB_ORIGIN").unwrap(),
            );
            let desktop = Desktop::start(&root);
            let ran: Vec<_> = FORGED
                .into_iter()
                .filter(|case| desktop.claim(case))
                .collect();
            assert!(
                ran.is_empty(),
                "the service made the desktop refresh with: {ran:?}"
            );
            // The refused requests leave nothing behind that stops a real one.
            assert!(desktop.claim("valid"), "a real request must run");
            assert!(!desktop.claim("replay"), "a proof runs once");
            desktop.service.quit();
        } else {
            let desktop = Desktop::start(&root);
            assert!(
                !desktop.claim("replay"),
                "a restart must not let the service run an earlier proof again"
            );
            assert!(
                desktop.claim("valid after restart"),
                "the next real request must run"
            );
            desktop.service.quit();
        }
        return;
    }

    let home = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let root = home.path().canonicalize().unwrap();
    let data = root.join("workspace");
    fs::create_dir(&data).unwrap();
    fs::set_permissions(&data, fs::Permissions::from_mode(0o700)).unwrap();
    let made = Command::new("openssl")
        .args("req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -addext basicConstraints=critical,CA:TRUE -keyout".split(' '))
        .arg(root.join("board-key.pem"))
        .arg("-out")
        .arg(root.join("board-ca.pem"))
        .stderr(Stdio::null())
        .status()
        .unwrap();
    assert!(made.success(), "the synthetic certificate was not made");

    let mut node = Command::new("node")
        .arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/refresh-service.mjs"
        ))
        .arg(&root)
        .env_remove("NODE_OPTIONS")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let stdout = node.stdout.take().unwrap();
    let _service = Service(node);
    let mut origin = String::new();
    BufReader::new(stdout).read_line(&mut origin).unwrap();

    for phase in ["first", "after restart"] {
        let output = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "only_a_fresh_proof_from_the_current_browser_key_runs_a_refresh_and_only_once",
                "--nocapture",
            ])
            .env("OPENUSAGE_REFRESH_PROOF_PHASE", phase)
            .env("OPENUSAGE_NATIVE_WEB_ORIGIN", origin.trim())
            .env("OPENUSAGE_PRIVATE_KEYRING_FIXTURE", &root)
            .env("HOME", &root)
            .env("XDG_DATA_HOME", root.join("data"))
            .env("XDG_CONFIG_HOME", root.join("config"))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{phase}: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}
