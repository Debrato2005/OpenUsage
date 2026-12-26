use super::*;
use std::{
    cell::RefCell,
    ffi::{CStr, c_char, c_void},
    sync::{Arc, Mutex, OnceLock},
};

struct Probe {
    folder: Vec<u8>,
    workspace: Arc<Mutex<Option<Workspace>>>,
    locked: usize,
    calls: usize,
}
thread_local! {
    static PROBE:RefCell<Option<Probe>>=const {RefCell::new(None)};
}

type Realpath = unsafe extern "C" fn(*const c_char, *mut c_char) -> *mut c_char;
unsafe extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

// The detector canonicalizes each matched folder. Forward the original arguments
// to glibc unchanged and observe only our synthetic folder on the calling thread.
#[unsafe(no_mangle)]
unsafe extern "C" fn realpath(path: *const c_char, buf: *mut c_char) -> *mut c_char {
    static NEXT: OnceLock<Realpath> = OnceLock::new();
    let next = NEXT.get_or_init(|| unsafe {
        // RTLD_NEXT resolves the next implementation of this exact C ABI.
        let symbol = dlsym(
            std::ptr::without_provenance_mut(usize::MAX),
            c"realpath".as_ptr(),
        );
        if symbol.is_null() {
            std::process::abort()
        }
        std::mem::transmute::<*mut c_void, Realpath>(symbol)
    });
    if !path.is_null() {
        let _ = PROBE.try_with(|cell| {
            if let Ok(mut slot) = cell.try_borrow_mut()
                && let Some(p) = slot.as_mut()
                && unsafe { CStr::from_ptr(path) }.to_bytes() == p.folder
            {
                p.calls += 1;
                p.locked += usize::from(p.workspace.try_lock().is_err());
            }
        });
    }
    unsafe { next(path, buf) }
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
        let watch = || {
            PROBE.set(Some(Probe {
                folder: folder.as_os_str().as_encoded_bytes().to_vec(),
                workspace: svc.0.clone(),
                calls: 0,
                locked: 0,
            }))
        };
        watch();
        std::fs::canonicalize(&folder).unwrap();
        assert_eq!(PROBE.take().unwrap().calls, 1);
        watch();
        on_scanned(|_| {});
        assert_eq!(initial, load());
        assert_eq!(initial, load());
        let p = PROBE.take().unwrap();
        assert_eq!(
            p.locked, 0,
            "{} folder resolutions under the workspace lock",
            p.locked
        );
    })
}
