use super::*;
use std::{
    ffi::{CStr, c_char, c_void},
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
};

struct Probe {
    folders: Vec<Vec<u8>>,
    workspace: Arc<Mutex<Option<Workspace>>>,
    locked: usize,
    calls: usize,
    folder_calls: Vec<usize>,
}

// Process-wide so folder canonicalizations executed on helper threads while `svc.0`
// is held are observed alongside calls on the test thread.
static ACTIVE: AtomicBool = AtomicBool::new(false);
static PROBE: Mutex<Option<Probe>> = Mutex::new(None);

type Realpath = unsafe extern "C" fn(*const c_char, *mut c_char) -> *mut c_char;

// glibc Linux only (`#[cfg(all(target_os = "linux", target_env = "gnu"))]`):
// - Assumes dynamic linking against glibc's `realpath` ABI. We use `libc::dlsym`
//   with `libc::RTLD_NEXT` rather than hard-coding `dlvsym(..., "GLIBC_2.3")`
//   because glibc symbol versions differ by architecture (e.g. `GLIBC_2.3` on
//   x86_64 vs `GLIBC_2.17` on aarch64).
// - Platform coverage gaps: Windows (`GetFinalPathNameByHandleW`), macOS (dyld
//   interposing), and musl (static linking / non-glibc ABI) are not covered by
//   this `realpath` interposition check.
// - Caller scope note: `desktop/src-tauri/src/projects.rs:320` (`switches()`)
//   also calls `detect_user_home()` under `service.access` via
//   `load_project_switches`, `save_project_switch`, and `delete_project_names`.
//   That module is documented here rather than asserted below so this suite
//   stays scoped to the three `local_logs.rs` command callers (`load_local_logs`,
//   `scan_local_logs`, and `save_local_log_consent`).
//
// The detector canonicalizes each matched folder. Forward the original arguments
// to glibc unchanged and observe only our synthetic folders across all threads.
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
        // Never hold PROBE across `next(...)`, and do nothing inside this lock
        // that can allocate or re-enter `realpath`.
        let mut slot = PROBE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = slot.as_mut()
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

#[test]
fn detection_outside_workspace_access() {
    private(|root| {
        use openusage_desktop::local_logs::{load_local_logs, on_scanned};
        let folder = root.join(".claude");
        std::fs::create_dir_all(folder.join("projects")).unwrap();
        drop(create(root));
        let svc = service(root);
        let load = || load_local_logs(Some(&json!({})), &svc).unwrap();
        let initial = load();

        let sanity = ProbeGuard::watch(&[&folder], &svc);
        std::fs::canonicalize(&folder).unwrap();
        assert_eq!(sanity.take().calls, 1);

        let repeat = ProbeGuard::watch(&[&folder], &svc);
        on_scanned(|_| {});
        assert_eq!(initial, load());
        assert_eq!(initial, load());
        let p_repeat = repeat.take();
        assert!(
            p_repeat.calls >= 2,
            "expected at least 2 resolutions across two load_local_logs calls, got {}",
            p_repeat.calls
        );

        // Creating a new tool folder after earlier loads must still trigger
        // detection so caching cannot bypass the lock-freedom assertion.
        let codex = root.join(".codex");
        std::fs::create_dir_all(codex.join("sessions")).unwrap();
        let created = ProbeGuard::watch(&[&folder, &codex], &svc);
        let after = to_value(load()).unwrap();
        let p_created = created.take();
        assert!(
            after["tools"]
                .as_array()
                .unwrap()
                .iter()
                .any(|t| t["tool"] == "codex" && t["detected"] == true && t["granted"] == true),
            "newly created .codex/sessions was not detected: {after}"
        );
        assert!(
            p_created.folder_calls[1] >= 1,
            "expected newly created .codex folder resolution, got {:?}",
            p_created.folder_calls
        );

        let total_locked = p_repeat.locked + p_created.locked;
        assert_eq!(
            total_locked, 0,
            "load_local_logs resolved folders under the workspace lock (repeat={}, new_folder={})",
            p_repeat.locked, p_created.locked
        );
    })
}

#[test]
fn scan_detection_outside_workspace_access() {
    private(|root| {
        use openusage_desktop::local_logs::scan_local_logs;
        let folder = root.join(".claude");
        std::fs::create_dir_all(folder.join("projects")).unwrap();
        drop(create(root));
        let svc = service(root);
        let guard = ProbeGuard::watch(&[&folder], &svc);
        let _ = scan_local_logs(Some(&json!({})), &svc).unwrap();
        let p = guard.take();
        assert!(
            p.calls >= 1,
            "expected scan_local_logs to resolve .claude folder, got {}",
            p.calls
        );
        assert_eq!(
            p.locked, 0,
            "scan_local_logs resolved {} folders under the workspace lock",
            p.locked
        );
    })
}

#[test]
fn consent_detection_outside_workspace_access() {
    private(|root| {
        use openusage_desktop::local_logs::save_local_log_consent;
        let folder = root.join(".claude");
        std::fs::create_dir_all(folder.join("projects")).unwrap();
        drop(create(root));
        let svc = service(root);
        let guard = ProbeGuard::watch(&[&folder], &svc);
        let _ = save_local_log_consent(Some(&json!({"tools": ["claude"]})), &svc).unwrap();
        let p = guard.take();
        assert!(
            p.calls >= 1,
            "expected save_local_log_consent to resolve .claude folder, got {}",
            p.calls
        );
        assert_eq!(
            p.locked, 0,
            "save_local_log_consent resolved {} folders under the workspace lock",
            p.locked
        );
    })
}
