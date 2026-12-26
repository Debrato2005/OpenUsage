//! Lock-scope regression tests for `desktop/src-tauri/src/projects.rs` (follow-up from `1cf4e174`).
//!
//! Reference pattern: `desktop/src-tauri/tests/launch_reads/detection.rs` (unmodified).
//! - `projects.rs:320` (`switches()`) calls `detect_user_home()` inside `service.access`, reached
//!   by `load_project_switches`, `save_project_switch`, and `delete_project_names`.
//! - `projects.rs:390` (`save_project_switch`) calls `homes()` (which canonicalizes the home
//!   folder) inside `service.access`.
//! - `projects.rs:404` (`save_project_switch`) calls `worker.queue()` inside `service.access`.
//!   `worker.queue()` only updates worker state and signals its condvar; it never calls `realpath`.
//!   `on_scanned` proves only that a scan woke after `save_project_switch`, not lock ordering.
//!   **REQUIRED BUILD DIFF INSPECTION (not covered by this test / race):** verify in the build
//!   diff that `worker.queue()` runs outside `service.access`.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test prelaunch_leftovers_projects_lock
#![cfg(all(target_os = "linux", target_env = "gnu"))]

use openusage_desktop::{
    WorkspaceService,
    local_logs::{on_scanned, save_local_log_consent},
    projects::{delete_project_names, load_project_switches, save_project_switch},
    workspace::{StorageState, Workspace},
};
use openusage_storage::Storage;
use serde_json::json;
use std::{
    ffi::{CStr, c_char, c_void},
    os::unix::fs::PermissionsExt,
    path::Path,
    process::Command,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};

const KEY: [u8; 32] = [61; 32];

struct Probe {
    caller: libc::pthread_t,
    folders: Vec<Vec<u8>>,
    workspace: Arc<Mutex<Option<Workspace>>>,
    locked: usize,
    calls: usize,
    folder_calls: Vec<usize>,
}

static ACTIVE: AtomicBool = AtomicBool::new(false);
static PROBE: Mutex<Option<Probe>> = Mutex::new(None);

type Realpath = unsafe extern "C" fn(*const c_char, *mut c_char) -> *mut c_char;

// Forward glibc `realpath` unchanged and observe only our synthetic paths on the caller thread
// so background worker calls cannot trigger false positives against `workspace.try_lock()`.
#[unsafe(no_mangle)]
unsafe extern "C" fn realpath(path: *const c_char, buf: *mut c_char) -> *mut c_char {
    static NEXT: OnceLock<Realpath> = OnceLock::new();
    let next = NEXT.get_or_init(|| unsafe {
        let symbol = libc::dlsym(libc::RTLD_NEXT, c"realpath".as_ptr());
        if symbol.is_null() {
            std::process::abort()
        }
        std::mem::transmute::<*mut c_void, Realpath>(symbol)
    });
    if !path.is_null() && ACTIVE.load(Ordering::Acquire) {
        let bytes = unsafe { CStr::from_ptr(path) }.to_bytes();
        let current = unsafe { libc::pthread_self() };
        let mut slot = PROBE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = slot.as_mut()
            && unsafe { libc::pthread_equal(p.caller, current) } != 0
            && let Some(index) = p.folders.iter().position(|f| f.as_slice() == bytes)
        {
            p.calls += 1;
            p.folder_calls[index] += 1;
            p.locked += usize::from(p.workspace.try_lock().is_err());
        }
    }
    unsafe { next(path, buf) }
}

struct ProbeGuard;

impl ProbeGuard {
    fn watch(folders: &[&Path], svc: &WorkspaceService) -> Self {
        *PROBE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Probe {
            caller: unsafe { libc::pthread_self() },
            folders: folders
                .iter()
                .map(|f| f.as_os_str().as_encoded_bytes().to_vec())
                .collect(),
            workspace: svc.0.clone(),
            locked: 0,
            calls: 0,
            folder_calls: vec![0; folders.len()],
        });
        ACTIVE.store(true, Ordering::Release);
        Self
    }

    fn take(self) -> Probe {
        ACTIVE.store(false, Ordering::Release);
        let probe = PROBE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
            .unwrap();
        std::mem::forget(self);
        probe
    }
}

impl Drop for ProbeGuard {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
        *PROBE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

fn private(case: fn(&Path)) {
    let name = std::thread::current().name().unwrap().to_owned();
    if std::env::var("OU_PROJ_LOCK_CASE").as_deref() == Ok(&name) {
        assert_eq!(
            std::env::var_os("OPENUSAGE_NATIVE_LOG_HOME"),
            std::env::var_os("HOME")
        );
        case(Path::new(&std::env::var_os("HOME").unwrap()));
        return;
    }
    let home = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let result = Command::new(std::env::current_exe().unwrap())
        .env_clear()
        .current_dir(home.path())
        .env("HOME", home.path())
        .env("OPENUSAGE_NATIVE_LOG_HOME", home.path())
        .env("OU_PROJ_LOCK_CASE", &name)
        .args(["--exact", &name, "--nocapture"])
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{} {}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
}

fn open_service(root: &Path) -> WorkspaceService {
    drop(Storage::create(&root.join("openusage.db"), &KEY).unwrap());
    // Other fields of `Memory` are private, so struct update syntax fails with E0451.
    #[allow(clippy::field_reassign_with_default)]
    let memory = {
        let mut memory = openusage_desktop::service::Memory::default();
        memory.scans = Some(openusage_desktop::local_logs::Schedule::after_login());
        memory
    };
    let svc = WorkspaceService::start(memory, false);
    let mut ws = Workspace::with_services(root.into(), svc.1.clone(), svc.2.clone()).unwrap();
    let state = ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(KEY))));
    assert_eq!(state.storage, StorageState::Ready);
    *svc.0.lock().unwrap() = Some(ws);
    svc
}

fn setup_consented_claude(
    root: &Path,
) -> (WorkspaceService, std::path::PathBuf, mpsc::Receiver<bool>) {
    let folder = root.join(".claude");
    std::fs::create_dir_all(folder.join("projects")).unwrap();
    let (tx, rx) = mpsc::sync_channel(8);
    on_scanned(move |changed| {
        let _ = tx.send(changed);
    });
    let svc = open_service(root);
    let _ = save_local_log_consent(Some(&json!({ "tools": ["claude"] })), &svc).unwrap();
    // Wait for consent scan to settle before installing the probe.
    rx.recv_timeout(Duration::from_secs(5))
        .expect("initial consent scan did not complete");
    (svc, folder, rx)
}

#[test]
fn load_project_switches_detects_outside_workspace_lock() {
    private(|root| {
        let (svc, folder, _) = setup_consented_claude(root);

        let sanity = ProbeGuard::watch(&[&folder], &svc);
        std::fs::canonicalize(&folder).unwrap();
        assert_eq!(sanity.take().calls, 1);

        let guard = ProbeGuard::watch(&[&folder], &svc);
        let _ = load_project_switches(Some(&json!({})), &svc).unwrap();
        let probe = guard.take();
        assert!(svc.quit());

        assert!(
            probe.calls >= 1,
            "expected load_project_switches to resolve .claude, got {}",
            probe.calls
        );
        assert_eq!(
            probe.locked, 0,
            "projects.rs:320 load_project_switches resolved {} folders under svc.0 lock",
            probe.locked
        );
    })
}

#[test]
fn save_project_switch_detects_outside_workspace_lock_and_wakes_scan() {
    private(|root| {
        let (svc, folder, scanned) = setup_consented_claude(root);

        let sanity = ProbeGuard::watch(&[root, &folder], &svc);
        std::fs::canonicalize(root).unwrap();
        std::fs::canonicalize(&folder).unwrap();
        assert_eq!(sanity.take().folder_calls, vec![1, 1]);

        let guard = ProbeGuard::watch(&[root, &folder], &svc);
        let _ = save_project_switch(Some(&json!({ "tool": "claude", "on": true })), &svc).unwrap();
        let probe = guard.take();
        // `on_scanned` proves only that a scan woke after `save_project_switch`.
        // `projects.rs:404` (`worker.queue()` outside `service.access`) requires build diff inspection.
        let woke = scanned.recv_timeout(Duration::from_secs(5));
        assert!(svc.quit());
        assert!(woke.is_ok(), "save_project_switch must still queue a scan");

        assert!(
            probe.folder_calls[0] >= 1,
            "expected save_project_switch to resolve home root ({}), got {:?}",
            root.display(),
            probe.folder_calls
        );
        assert!(
            probe.folder_calls[1] >= 1,
            "expected save_project_switch to resolve .claude ({}), got {:?}",
            folder.display(),
            probe.folder_calls
        );
        assert_eq!(
            probe.locked, 0,
            "projects.rs:320/390 save_project_switch resolved {} caller path(s) (calls={:?}) under svc.0 lock; projects.rs:404 worker.queue() ordering requires build diff inspection",
            probe.locked, probe.folder_calls
        );
    })
}

#[test]
fn delete_project_names_detects_outside_workspace_lock() {
    private(|root| {
        let (svc, folder, _) = setup_consented_claude(root);

        let sanity = ProbeGuard::watch(&[&folder], &svc);
        std::fs::canonicalize(&folder).unwrap();
        assert_eq!(sanity.take().calls, 1);

        let guard = ProbeGuard::watch(&[&folder], &svc);
        let _ = delete_project_names(Some(&json!({ "tool": "claude" })), &svc).unwrap();
        let probe = guard.take();
        assert!(svc.quit());

        assert!(
            probe.calls >= 1,
            "expected delete_project_names to resolve .claude, got {}",
            probe.calls
        );
        assert_eq!(
            probe.locked, 0,
            "projects.rs:320 delete_project_names resolved {} folders under svc.0 lock",
            probe.locked
        );
    })
}
