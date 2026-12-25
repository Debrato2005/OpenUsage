//! The windows: the dashboard, the compact panel and the widgets. Each is built on demand and destroyed on
//! close, so no web view stays behind.
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse,
};

const PANEL: &str = "panel";

/// Windows that somebody asked for and that do not exist yet.
static OPENING: AtomicUsize = AtomicUsize::new(0);

struct Opening;
impl Opening {
    fn begin() -> Self {
        OPENING.fetch_add(1, Ordering::AcqRel);
        Self
    }
}
impl Drop for Opening {
    fn drop(&mut self) {
        OPENING.fetch_sub(1, Ordering::AcqRel);
    }
}

/// No window is open or about to open.
#[cfg(target_os = "linux")]
pub(crate) fn none(app: &AppHandle) -> bool {
    OPENING.load(Ordering::Acquire) == 0 && app.webview_windows().is_empty()
}

fn build_main(app: &AppHandle) -> Result<WebviewWindow, Box<dyn std::error::Error>> {
    let window = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or("missing main window configuration")?;
    let native = WebviewWindowBuilder::from_config(app, &window)?
        .visible(false)
        .title(if cfg!(feature = "native-test") {
            "OpenUsage — Test workspace"
        } else {
            "OpenUsage"
        })
        .on_navigation(crate::is_bundled_url)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    #[cfg(target_os = "linux")]
    {
        crate::window_chrome::install(&native)?;
        terminate_webview_on_destroy(&native);
    }
    native.show()?;
    Ok(native)
}

/// Shows the dashboard, building its web view again if the window was closed to the tray.
pub(crate) fn open_dashboard(app: &AppHandle) {
    let opening = Opening::begin();
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _opening = opening;
        if let Some(window) = main.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        } else if build_main(&main).is_err() {
            eprintln!("OpenUsage could not open the dashboard.");
        }
    });
}

pub(crate) fn open_widget(app: &AppHandle, id: &str) {
    let _opening = Opening::begin();
    crate::widgets::open(app, id);
}

pub(crate) fn open_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.show();
        let _ = panel.set_focus();
        return;
    }
    let _opening = Opening::begin();
    let built = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("panel.html".into()))
        .title("OpenUsage panel")
        .inner_size(380.0, 520.0)
        // A fixed size makes tiling compositors such as Hyprland and Sway float the panel
        // as a small popup instead of tiling it across the screen.
        .resizable(false)
        .maximizable(false)
        .skip_taskbar(true)
        .focused(true)
        .on_navigation(crate::is_bundled_url)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build();
    match built {
        // Hyprland ignores the size requested at creation for a floating window, so set it again.
        Ok(panel) => {
            #[cfg(target_os = "linux")]
            terminate_webview_on_destroy(&panel);
            let _ = panel.set_size(tauri::LogicalSize::new(380.0, 520.0));
        }
        Err(_) => eprintln!("OpenUsage could not open the panel."),
    }
}

/// Terminates the backing WebKitWebProcess and trims glibc arenas when a WebKitGTK web view
/// is destroyed so closing windows to the tray does not leave ~200 MiB idling.
#[cfg(target_os = "linux")]
pub(crate) fn terminate_webview_on_destroy(window: &WebviewWindow) {
    let _ = window.with_webview(|webview| {
        use gtk::prelude::{ObjectType, WidgetExt};
        webview.inner().connect_destroy(|view| {
            unsafe extern "C" {
                fn webkit_web_view_terminate_web_process(web_view: *mut std::ffi::c_void);
            }
            // SAFETY: `view` is a live WebKitWebView on the GTK main thread during `destroy`.
            unsafe {
                webkit_web_view_terminate_web_process(view.as_ptr().cast());
                libc::malloc_trim(0);
            }
        });
    });
}
