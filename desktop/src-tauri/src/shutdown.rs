//! One shutdown path signals all owned workers before waiting outside the GUI thread.
use openusage_desktop::{WorkspaceService, tray::TrayService};
use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{AppHandle, ExitRequestApi, Manager};

const IDLE: u8 = 0;
const STOPPING: u8 = 1;
const READY: u8 = 2;

#[derive(Default)]
pub(crate) struct Shutdown(AtomicU8);

impl Shutdown {
    pub(crate) fn request(app: &AppHandle, api: &ExitRequestApi, code: Option<i32>) {
        let shutdown = app.state::<Self>();
        if shutdown.0.load(Ordering::Acquire) == READY {
            return;
        }
        api.prevent_exit();
        if shutdown
            .0
            .compare_exchange(IDLE, STOPPING, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            #[cfg(target_os = "linux")]
            if !crate::window_program::quit(&app) {
                return;
            }
            app.state::<TrayService>().request_stop();
            let clean = app.state::<WorkspaceService>().quit();
            if !clean {
                // No provider frames, credentials, process arguments, or paths in diagnostics.
                eprintln!("OpenUsage could not complete owned worker cleanup.");
            }
            let code = if clean { code.unwrap_or(0) } else { 1 };
            #[cfg(target_os = "linux")]
            {
                openusage_desktop::handover::terminate_owned_webkit_children();
                openusage_desktop::handover::end(code);
            }
            #[cfg(not(target_os = "linux"))]
            {
                app.state::<Self>().0.store(READY, Ordering::Release);
                app.exit(code);
            }
        });
    }
}
