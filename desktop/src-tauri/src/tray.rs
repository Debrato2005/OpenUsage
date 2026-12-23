//! Tray meter, tray menu and the compact panel (SC-041). Rust renders the tray from saved
//! readings only. Closing every window keeps this process in the tray only while a tray host
//! shows the icon, so OpenUsage never runs where nobody can see or quit it (OU-MON-016).
use crate::WorkspaceService;
use crate::workspace::{CommandError, TraySummary, prepare_directory};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder,
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{TrayIcon, TrayIconBuilder},
    webview::NewWindowResponse,
};

pub(crate) const FILE_NAME: &str = "tray.v1.json";
pub(crate) const PANEL: &str = "panel";
const REFRESH_SECONDS: &[u32] = &[30, 60, 300, 900];
const MAX_KEYS: usize = 64;
const MAX_MENU_LINES: usize = 8;
const ICON_SIZE: u32 = 32;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct TrayPreferences {
    /// Keep running in the tray after the last window closes.
    pub enabled: bool,
    /// Limit keys in the chosen order. Limits not listed follow in saved order.
    pub order: Vec<String>,
    pub hidden: Vec<String>,
    /// `tightest`, or one limit key that the icon follows.
    pub icon: String,
    /// Show the remaining percentage as text beside the icon where the tray host supports it.
    pub label: bool,
    /// Show today's tokens for each tool in the panel.
    pub tools: bool,
    pub refresh_seconds: u32,
}

impl Default for TrayPreferences {
    fn default() -> Self {
        Self {
            enabled: true,
            order: Vec::new(),
            hidden: Vec::new(),
            icon: "tightest".into(),
            label: true,
            tools: true,
            refresh_seconds: 60,
        }
    }
}

fn valid_key(key: &str) -> bool {
    let mut parts = key.split('/');
    let (Some(profile), Some(limit), Some(role), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    crate::workspace::validate_profile_id(profile).is_ok()
        && limit.len() <= 128
        && limit
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':'))
        && matches!(role, "primary" | "secondary" | "")
        && (role.is_empty() == limit.is_empty())
}

impl TrayPreferences {
    pub(crate) fn validate(&self) -> Result<(), CommandError> {
        let keys_ok = |keys: &[String]| {
            keys.len() <= MAX_KEYS
                && keys.iter().all(|k| valid_key(k))
                && keys.iter().collect::<std::collections::BTreeSet<_>>().len() == keys.len()
        };
        if keys_ok(&self.order)
            && keys_ok(&self.hidden)
            && (self.icon == "tightest" || valid_key(&self.icon))
            && REFRESH_SECONDS.contains(&self.refresh_seconds)
        {
            Ok(())
        } else {
            Err(CommandError::InvalidArguments)
        }
    }
}

/// Visible limits in the chosen order. New limits keep their saved order after chosen ones.
pub(crate) fn arrange<'a>(
    summary: &'a TraySummary,
    preferences: &TrayPreferences,
) -> Vec<&'a crate::workspace::TrayLimit> {
    let position = |key: &str| {
        preferences
            .order
            .iter()
            .position(|k| k == key)
            .unwrap_or(usize::MAX)
    };
    let mut visible: Vec<_> = summary
        .limits
        .iter()
        .filter(|l| !preferences.hidden.contains(&l.key))
        .enumerate()
        .collect();
    visible.sort_by_key(|(index, limit)| (position(&limit.key), *index));
    visible.into_iter().map(|(_, limit)| limit).collect()
}

/// The limit the icon shows: the chosen one, or the lowest remaining of the visible limits.
pub(crate) fn icon_limit<'a>(
    visible: &[&'a crate::workspace::TrayLimit],
    preferences: &TrayPreferences,
) -> Option<&'a crate::workspace::TrayLimit> {
    if preferences.icon != "tightest" {
        return visible.iter().copied().find(|l| l.key == preferences.icon);
    }
    visible
        .iter()
        .copied()
        .filter(|l| l.remaining_percent.is_some())
        .min_by_key(|l| l.remaining_percent)
}

pub(crate) fn window_name(limit: &crate::workspace::TrayLimit) -> String {
    match limit.duration_mins {
        Some(minutes) if minutes % 1440 == 0 => format!("{}d", minutes / 1440),
        Some(minutes) if minutes % 60 == 0 => format!("{}h", minutes / 60),
        Some(minutes) => format!("{minutes}m"),
        None => limit.limit_name.clone().unwrap_or_else(|| "Quota".into()),
    }
}

pub(crate) fn mark_text(mark: &str) -> &'static str {
    match mark {
        "stale" => "Stale",
        "unknown" => "Freshness unknown",
        "not_available" => "Not available",
        "reset_passed" => "Reset time passed",
        "no_evidence" => "No reading record",
        _ => "Check reading",
    }
}

fn reset_text(at: Option<&str>, now: jiff::Timestamp) -> Option<String> {
    let seconds = at?.parse::<jiff::Timestamp>().ok()?.as_second() - now.as_second();
    if seconds <= 0 {
        return None;
    }
    let (days, hours, minutes) = (
        seconds / 86_400,
        seconds % 86_400 / 3_600,
        seconds % 3_600 / 60,
    );
    Some(if days > 0 {
        format!("resets in {days}d {hours}h")
    } else {
        format!("resets in {hours}h {minutes}m")
    })
}

/// One menu line for one limit. A mark replaces the countdown so it is never hidden.
pub(crate) fn line(limit: &crate::workspace::TrayLimit, now: jiff::Timestamp) -> String {
    let label: String = limit.profile_label.chars().take(40).collect();
    let Some(remaining) = limit.remaining_percent else {
        return format!("{label} · Not available");
    };
    let tail = match limit.mark {
        Some(mark) => mark_text(mark).to_string(),
        None => reset_text(limit.resets_at_utc.as_deref(), now)
            .unwrap_or_else(|| "reset time Not available".into()),
    };
    format!(
        "{label} · {} {remaining}% left · {tail}",
        window_name(limit)
    )
}

#[derive(Clone, Debug, Eq, PartialEq)]
struct Rendered {
    meter: Option<(u8, bool)>,
    title: Option<String>,
    lines: Vec<String>,
    monitoring: String,
}

fn render(summary: Option<&TraySummary>, preferences: &TrayPreferences) -> Rendered {
    let now = jiff::Timestamp::now();
    let Some(summary) = summary else {
        return Rendered {
            meter: None,
            title: None,
            lines: vec!["Workspace locked".into()],
            monitoring: "Monitoring stopped".into(),
        };
    };
    let visible = arrange(summary, preferences);
    let shown = icon_limit(&visible, preferences);
    let meter = shown.and_then(|l| l.remaining_percent.map(|r| (r, l.mark.is_some())));
    let mut lines: Vec<String> = visible
        .iter()
        .take(MAX_MENU_LINES)
        .map(|l| line(l, now))
        .collect();
    if visible.is_empty() {
        lines.push("No limits to show".into());
    }
    Rendered {
        title: meter
            .filter(|_| preferences.label)
            .map(|(remaining, marked)| format!("{remaining}%{}", if marked { "?" } else { "" })),
        meter,
        lines,
        monitoring: match summary.monitoring {
            "running" => "Monitoring active while OpenUsage runs",
            "paused" => "Monitoring paused",
            _ => "Monitoring stopped",
        }
        .into(),
    }
}

/// A 32 px matte-noir ring: `#767676` (`4.5:1` on both white and black, OU-UI-024 / AT-129).
/// States also differ by shape so they remain distinct in grayscale:
/// - `>= 50%`: solid filled arc
/// - `20..50%`: notched arc (small tick at 6 o'clock)
/// - `< 20%`: filled arc plus solid centre dot
/// - marked/stale: dashed arc
pub(crate) fn meter_icon(meter: Option<(u8, bool)>) -> Vec<u8> {
    let size = ICON_SIZE as usize;
    let mut rgba = vec![0u8; size * size * 4];
    let (outer, inner) = (14.5_f32, 9.0_f32);
    let fg: [u8; 3] = [118, 118, 118]; // WCAG >= 4.5:1 against both #000 and #fff.
    let track: [u8; 3] = [140, 140, 140];
    for y in 0..size {
        for x in 0..size {
            let (dx, dy) = (x as f32 + 0.5 - 16.0, y as f32 + 0.5 - 16.0);
            let distance = (dx * dx + dy * dy).sqrt();
            let offset = (y * size + x) * 4;
            if let Some((remaining, false)) = meter
                && remaining < 20
                && distance <= 3.5
            {
                let cov = (3.5 - distance).clamp(0.0, 1.0);
                rgba[offset..offset + 3].copy_from_slice(&fg);
                rgba[offset + 3] = (255.0 * cov).round() as u8;
                continue;
            }
            if let Some((remaining, false)) = meter
                && (20..50).contains(&remaining)
                && (4.0..=7.0).contains(&dy)
                && dx.abs() <= 2.0
            {
                rgba[offset..offset + 3].copy_from_slice(&fg);
                rgba[offset + 3] = 255;
                continue;
            }
            let coverage = (outer - distance).clamp(0.0, 1.0) * (distance - inner).clamp(0.0, 1.0);
            if coverage <= 0.0 {
                continue;
            }
            // Clockwise from twelve o'clock, 0 to 1.
            let turn = (dx.atan2(-dy) / std::f32::consts::TAU).rem_euclid(1.0);
            let (colour, alpha) = match meter {
                Some((remaining, true)) if turn <= f32::from(remaining.min(100)) / 100.0 => {
                    // Dashed arc for marked/stale readings.
                    let dash = ((turn * 12.0).fract()) < 0.6;
                    if dash { (fg, 255.0) } else { (track, 90.0) }
                }
                Some((remaining, false)) if turn <= f32::from(remaining.min(100)) / 100.0 => {
                    (fg, 255.0)
                }
                _ => (track, 110.0),
            };
            rgba[offset..offset + 3].copy_from_slice(&colour);
            rgba[offset + 3] = (alpha * coverage).round() as u8;
        }
    }
    rgba
}

#[derive(Default)]
struct Inner {
    preferences: Mutex<TrayPreferences>,
    icon: Mutex<Option<TrayIcon>>,
    rendered: Mutex<Option<Rendered>>,
    /// A tray host currently shows status icons.
    hosted: AtomicBool,
    stop: AtomicBool,
    wake: (Mutex<bool>, Condvar),
}

#[derive(Clone, Default)]
pub(crate) struct TrayService(Arc<Inner>);

static RUNNING: std::sync::OnceLock<TrayService> = std::sync::OnceLock::new();

/// Redraws the tray soon after saved data changes. Does nothing before the tray starts.
pub(crate) fn changed() {
    if let Some(service) = RUNNING.get() {
        service.wake();
    }
}

/// Held by a command that changes saved data; the tray redraws when the command finishes.
pub(crate) struct Changed;
impl Drop for Changed {
    fn drop(&mut self) {
        changed();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrayState {
    /// A tray host shows the icon now, so closing the window keeps OpenUsage running.
    available: bool,
    preferences: TrayPreferences,
    /// None where this build cannot register a login item.
    start_at_login: Option<bool>,
    /// None while the workspace is locked.
    summary: Option<TraySummary>,
}

fn directory(app: &AppHandle) -> Result<PathBuf, CommandError> {
    // Device configuration, beside the display size. `openusage widget` reads it too.
    app.path()
        .app_config_dir()
        .map_err(|_| CommandError::StorageUnavailable)
}

fn read_preferences(directory: &Path) -> TrayPreferences {
    (|| {
        let path = directory.join(FILE_NAME);
        let metadata = fs::symlink_metadata(&path).ok()?;
        if !metadata.is_file() || metadata.len() > 16 * 1024 {
            return None;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            // geteuid reads the current process identity without pointer arguments.
            if metadata.uid() != unsafe { libc::geteuid() } || metadata.mode() & 0o077 != 0 {
                return None;
            }
        }
        let mut options = OpenOptions::new();
        options.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW);
        }
        let mut text = String::new();
        options
            .open(path)
            .ok()?
            .take(16 * 1024)
            .read_to_string(&mut text)
            .ok()?;
        let preferences: TrayPreferences = serde_json::from_str(&text).ok()?;
        preferences.validate().ok()?;
        Some(preferences)
    })()
    // An unreadable file falls back to defaults. The next save replaces it.
    .unwrap_or_default()
}

fn write_preferences(directory: &Path, value: &TrayPreferences) -> Result<(), CommandError> {
    let failed = |_| CommandError::StorageUnavailable;
    prepare_directory(directory)?;
    let temporary = directory.join(format!("{FILE_NAME}.tmp"));
    let _ = fs::remove_file(&temporary);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    let mut file = options.open(&temporary).map_err(failed)?;
    file.write_all(
        &serde_json::to_vec_pretty(value).map_err(|_| CommandError::StorageUnavailable)?,
    )
    .and_then(|_| file.sync_all())
    .map_err(failed)?;
    fs::rename(&temporary, directory.join(FILE_NAME)).map_err(failed)
}

/// libappindicator aborts the process when its library is missing, so look first.
#[cfg(target_os = "linux")]
fn indicator_library() -> bool {
    ["libayatana-appindicator3.so.1", "libappindicator3.so.1"]
        .iter()
        .any(|name| {
            let name = std::ffi::CString::new(*name).unwrap_or_default();
            // dlopen with a constant name; the handle is released right away.
            let handle = unsafe { libc::dlopen(name.as_ptr(), libc::RTLD_LAZY | libc::RTLD_LOCAL) };
            if handle.is_null() {
                false
            } else {
                unsafe { libc::dlclose(handle) };
                true
            }
        })
}

/// A StatusNotifierWatcher means a panel will show the icon. Without one the icon is invisible.
#[cfg(target_os = "linux")]
fn tray_host() -> bool {
    tauri::async_runtime::block_on(async {
        tokio::time::timeout(Duration::from_secs(2), async {
            let connection = zbus::Connection::session().await.ok()?;
            let reply = connection
                .call_method(
                    Some("org.freedesktop.DBus"),
                    "/org/freedesktop/DBus",
                    Some("org.freedesktop.DBus"),
                    "NameHasOwner",
                    &("org.kde.StatusNotifierWatcher",),
                )
                .await
                .ok()?;
            reply.body().deserialize::<bool>().ok()
        })
        .await
        .ok()
        .flatten()
        .unwrap_or(false)
    })
}

#[cfg(not(target_os = "linux"))]
fn tray_host() -> bool {
    true
}

impl TrayService {
    /// Builds the icon and starts the one refresh thread. Failure leaves the window-only app.
    pub(crate) fn start(&self, app: &AppHandle) {
        if let Ok(directory) = directory(app) {
            *self.0.preferences.lock().unwrap_or_else(|p| p.into_inner()) =
                read_preferences(&directory);
        }
        #[cfg(target_os = "linux")]
        if !indicator_library() {
            eprintln!("OpenUsage tray unavailable: install libayatana-appindicator3.");
            return;
        }
        let built = (|| {
            let menu = Menu::with_items(
                app,
                &[&MenuItem::with_id(
                    app,
                    "panel",
                    "Open panel",
                    true,
                    None::<&str>,
                )?],
            )?;
            TrayIconBuilder::with_id("openusage")
                .icon(Image::new_owned(meter_icon(None), ICON_SIZE, ICON_SIZE))
                .tooltip("OpenUsage")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "panel" => open_panel(app),
                    "dashboard" => crate::open_dashboard(app),
                    "refresh" => refresh_now(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)
        })();
        match built {
            Ok(icon) => *self.0.icon.lock().unwrap_or_else(|p| p.into_inner()) = Some(icon),
            Err(_) => {
                eprintln!("OpenUsage tray unavailable.");
                return;
            }
        }
        let _ = RUNNING.set(self.clone());
        let service = self.clone();
        let app = app.clone();
        std::thread::spawn(move || service.run(&app));
    }

    fn run(&self, app: &AppHandle) {
        while !self.0.stop.load(Ordering::Acquire) {
            self.0.hosted.store(tray_host(), Ordering::Release);
            self.update(app);
            let seconds = self
                .0
                .preferences
                .lock()
                .map(|p| p.refresh_seconds)
                .unwrap_or(60);
            let (lock, signal) = &self.0.wake;
            let guard = lock.lock().unwrap_or_else(|p| p.into_inner());
            let (mut woken, _) = signal
                .wait_timeout_while(guard, Duration::from_secs(u64::from(seconds)), |woken| {
                    !*woken && !self.0.stop.load(Ordering::Acquire)
                })
                .unwrap_or_else(|p| p.into_inner());
            *woken = false;
        }
    }

    pub(crate) fn wake(&self) {
        let (lock, signal) = &self.0.wake;
        *lock.lock().unwrap_or_else(|p| p.into_inner()) = true;
        signal.notify_all();
    }

    pub(crate) fn request_stop(&self) {
        self.0.stop.store(true, Ordering::Release);
        self.wake();
    }

    /// True when closing the last window should leave OpenUsage running in the tray.
    pub(crate) fn keeps_running(&self) -> bool {
        self.0.hosted.load(Ordering::Acquire)
            && self.0.icon.lock().is_ok_and(|icon| icon.is_some())
            && self.0.preferences.lock().is_ok_and(|p| p.enabled)
    }

    pub(crate) fn hosted(&self) -> bool {
        self.0.hosted.load(Ordering::Acquire)
    }

    fn summary(app: &AppHandle) -> Option<TraySummary> {
        let workspace = Arc::clone(&app.state::<WorkspaceService>().0);
        let state = workspace.lock().ok()?;
        state.as_ref()?.tray_summary(jiff::Timestamp::now()).ok()
    }

    fn update(&self, app: &AppHandle) {
        let preferences = self
            .0
            .preferences
            .lock()
            .map(|p| p.clone())
            .unwrap_or_default();
        let next = render(Self::summary(app).as_ref(), &preferences);
        let mut last = self.0.rendered.lock().unwrap_or_else(|p| p.into_inner());
        if last.as_ref() == Some(&next) {
            return;
        }
        let Some(icon) = self.0.icon.lock().ok().and_then(|i| i.clone()) else {
            return;
        };
        let result = (|| {
            if last.as_ref().is_none_or(|l| l.meter != next.meter) {
                icon.set_icon(Some(Image::new_owned(
                    meter_icon(next.meter),
                    ICON_SIZE,
                    ICON_SIZE,
                )))?;
            }
            icon.set_title(next.title.as_deref())?;
            icon.set_tooltip(next.lines.first().map(String::as_str))?;
            let menu = Menu::new(app)?;
            menu.append(&MenuItem::with_id(
                app,
                "panel",
                "Open panel",
                true,
                None::<&str>,
            )?)?;
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            for (index, text) in next.lines.iter().enumerate() {
                menu.append(&MenuItem::with_id(
                    app,
                    format!("limit-{index}"),
                    text,
                    false,
                    None::<&str>,
                )?)?;
            }
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            menu.append(&MenuItem::with_id(
                app,
                "dashboard",
                "Open dashboard",
                true,
                None::<&str>,
            )?)?;
            menu.append(&MenuItem::with_id(
                app,
                "refresh",
                "Refresh now",
                true,
                None::<&str>,
            )?)?;
            menu.append(&MenuItem::with_id(
                app,
                "monitoring",
                &next.monitoring,
                false,
                None::<&str>,
            )?)?;
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            menu.append(&MenuItem::with_id(
                app,
                "quit",
                "Quit OpenUsage",
                true,
                None::<&str>,
            )?)?;
            icon.set_menu(Some(menu))
        })();
        if result.is_ok() {
            *last = Some(next);
        }
    }

    pub(crate) fn state(&self, app: &AppHandle) -> TrayState {
        TrayState {
            available: self.keeps_running_possible(),
            preferences: self
                .0
                .preferences
                .lock()
                .map(|p| p.clone())
                .unwrap_or_default(),
            start_at_login: crate::autostart::enabled(app),
            summary: Self::summary(app),
        }
    }

    fn keeps_running_possible(&self) -> bool {
        self.hosted() && self.0.icon.lock().is_ok_and(|icon| icon.is_some())
    }

    pub(crate) fn save(
        &self,
        app: &AppHandle,
        preferences: TrayPreferences,
    ) -> Result<TrayState, CommandError> {
        preferences.validate()?;
        write_preferences(&directory(app)?, &preferences)?;
        *self.0.preferences.lock().unwrap_or_else(|p| p.into_inner()) = preferences;
        self.wake();
        Ok(self.state(app))
    }
}

/// Terminates the backing WebKitWebProcess and trims glibc arenas when a WebKitGTK web view
/// is destroyed so closing windows to the tray does not leave ~200 MiB idling.
#[cfg(target_os = "linux")]
pub(crate) fn terminate_webview_on_destroy(window: &tauri::WebviewWindow) {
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

/// Replaces this process image with a clean `--tray-resume` instance after the last window closes
/// so GTK/WebKitGTK mapped libraries and allocator arenas return completely to the OS (<= 80 MiB RSS,
/// OU-NFR-017). Preserves the exact PID so single-instance monitors continue tracking it.
#[cfg(target_os = "linux")]
pub(crate) fn schedule_reexec_when_idle(app: &AppHandle) {
    use std::os::unix::process::CommandExt;
    static PENDING: AtomicBool = AtomicBool::new(false);
    if PENDING.swap(true, Ordering::AcqRel) {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        if !handle.webview_windows().is_empty() || !handle.state::<TrayService>().keeps_running() {
            PENDING.store(false, Ordering::Release);
            return;
        }
        let Ok(exe) = std::env::current_exe() else {
            PENDING.store(false, Ordering::Release);
            return;
        };
        crate::instance::close();
        handle.state::<TrayService>().request_stop();
        let service = handle.state::<WorkspaceService>();
        service.4.request_stop();
        service.3.request_stop();
        service.5.request_stop();
        service.6.request_stop();
        service.1.close();
        let _ = service.2.close();
        let _ = service.4.close();
        let _ = service.3.close();
        let _ = service.5.close();
        let _ = service.6.close();
        terminate_owned_webkit_children();
        let err = std::process::Command::new(exe).arg("--tray-resume").exec();
        eprintln!("OpenUsage tray re-exec failed: {err}");
        PENDING.store(false, Ordering::Release);
    });
}

/// Process IDs of the direct children of this process, finished or not.
#[cfg(target_os = "linux")]
fn direct_children() -> Vec<i32> {
    let Ok(tasks) = std::fs::read_dir("/proc/self/task") else {
        return Vec::new();
    };
    tasks
        .flatten()
        .filter_map(|task| std::fs::read_to_string(task.path().join("children")).ok())
        .flat_map(|children| {
            children
                .split_whitespace()
                .filter_map(|raw| raw.parse().ok())
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Collects every child that `execve` handed over from the previous process image. Only a parent
/// can collect a finished child and the code that watched these ended with that image, so each
/// close to the tray would leave more dead processes until Quit (OU-NFR-017).
/// Call this before anything else starts a child.
#[cfg(target_os = "linux")]
pub(crate) fn collect_inherited_children() {
    for pid in direct_children() {
        std::thread::spawn(move || {
            // SAFETY: waitpid accepts a null status pointer. `pid` stays our child until collected.
            while unsafe { libc::waitpid(pid, std::ptr::null_mut(), 0) } == -1
                && std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted
            {
            }
        });
    }
}

/// Terminates direct `WebKit*` helper children before `execve` so inherited IPC sockets without
/// `O_CLOEXEC` do not keep `WebKitNetworkProcess` idling while closed to the tray (OU-NFR-017).
/// The next image collects them in `collect_inherited_children`.
#[cfg(target_os = "linux")]
fn terminate_owned_webkit_children() {
    let my_pid = std::process::id();
    for pid in direct_children() {
        if pid <= 1 || pid as u32 == my_pid {
            continue;
        }
        let Ok(comm) = std::fs::read_to_string(format!("/proc/{pid}/comm")) else {
            continue;
        };
        if !comm.trim_start().starts_with("WebKit") {
            continue;
        }
        // Confirm direct parent is still this process before signaling.
        let Ok(stat) = std::fs::read_to_string(format!("/proc/{pid}/stat")) else {
            continue;
        };
        let Some(after) = stat.rfind(')') else {
            continue;
        };
        let ppid = stat[after + 2..]
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u32>().ok());
        if ppid == Some(my_pid) {
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
        }
    }
}

/// The compact panel. Built on demand and destroyed on close, so no web view idles in the tray.
pub(crate) fn open_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.show();
        let _ = panel.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("panel.html".into()))
        .title("OpenUsage panel")
        .inner_size(380.0, 520.0)
        // A fixed size makes tiling compositors such as Hyprland and Sway float the panel
        // as a small popup instead of tiling it across the screen.
        .resizable(false)
        .maximizable(false)
        .always_on_top(true)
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

pub(crate) fn refresh_now(app: &AppHandle) {
    let service = app.state::<WorkspaceService>();
    if let Ok(mut state) = service.0.lock()
        && let Some(workspace) = state.as_mut()
    {
        workspace.request_refresh_now();
    }
    service.3.wake();
    service.4.wake();
    app.state::<TrayService>().wake();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::TrayLimit;

    fn limit(key: &str, remaining: Option<u8>, mark: Option<&'static str>) -> TrayLimit {
        TrayLimit {
            key: key.into(),
            profile_id: key.split('/').next().unwrap().into(),
            profile_label: "Work".into(),
            limit_name: None,
            duration_mins: Some(300),
            remaining_percent: remaining,
            resets_at_utc: None,
            observed_at_utc: None,
            mark,
        }
    }
    const A: &str = "11111111-1111-4111-8111-111111111111/codex/primary";
    const B: &str = "11111111-1111-4111-8111-111111111111/codex/secondary";
    const C: &str = "22222222-2222-4222-8222-222222222222//";

    #[test]
    fn icon_follows_the_lowest_visible_limit_and_missing_is_not_zero() {
        let summary = TraySummary {
            monitoring: "running",
            limits: vec![
                limit(A, Some(40), None),
                limit(B, Some(12), None),
                limit(C, None, Some("not_available")),
            ],
            tools: vec![],
        };
        let mut preferences = TrayPreferences::default();
        let visible = arrange(&summary, &preferences);
        assert_eq!(icon_limit(&visible, &preferences).unwrap().key, B);
        preferences.hidden = vec![B.into()];
        let visible = arrange(&summary, &preferences);
        assert_eq!(icon_limit(&visible, &preferences).unwrap().key, A);
        preferences.icon = C.into();
        assert_eq!(render(Some(&summary), &preferences).meter, None);
        preferences.order = vec![C.into(), A.into()];
        let keys: Vec<_> = arrange(&summary, &preferences)
            .iter()
            .map(|l| l.key.as_str())
            .collect();
        assert_eq!(keys, [C, A]);
    }

    #[test]
    fn preferences_reject_unknown_shapes() {
        let mut value = TrayPreferences::default();
        assert!(value.validate().is_ok());
        value.order = vec![A.into(), A.into()];
        assert!(value.validate().is_err());
        value.order = vec!["../escape/primary".into()];
        assert!(value.validate().is_err());
        value.order = vec![];
        value.refresh_seconds = 1;
        assert!(value.validate().is_err());
        assert!(serde_json::from_str::<TrayPreferences>(r#"{"enabled":true}"#).is_err());
    }

    #[test]
    fn meter_fills_clockwise_with_high_contrast_and_distinct_grayscale_states() {
        let pixel =
            |rgba: &[u8], x: usize, y: usize| rgba[(y * 32 + x) * 4..(y * 32 + x) * 4 + 4].to_vec();
        let lum = |rgb: &[u8]| -> f64 {
            let c = |v: u8| {
                let s = f64::from(v) / 255.0;
                if s <= 0.03928 {
                    s / 12.92
                } else {
                    ((s + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * c(rgb[0]) + 0.7152 * c(rgb[1]) + 0.0722 * c(rgb[2])
        };
        let ratio = |a: f64, b: f64| (a.max(b) + 0.05) / (a.min(b) + 0.05);
        let quarter = meter_icon(Some((25, false)));
        // Right of centre is inside the first quarter; left of centre is not.
        let fg = &pixel(&quarter, 28, 15)[..3];
        assert_eq!(fg, &[118, 118, 118]);
        assert!(
            ratio(lum(fg), 1.0) >= 3.0,
            "contrast on white must be >= 3:1"
        );
        assert!(
            ratio(lum(fg), 0.0) >= 3.0,
            "contrast on black must be >= 3:1"
        );
        assert_eq!(&pixel(&quarter, 3, 16)[..3], &[140, 140, 140]);
        assert_eq!(pixel(&quarter, 16, 16)[3], 0);
        // Critical (<20%) draws a centre dot; warning (20..50%) draws a bottom tick; marked is dashed.
        let critical = meter_icon(Some((10, false)));
        assert_eq!(pixel(&critical, 16, 16)[3], 255);
        let ok = meter_icon(Some((75, false)));
        let marked = meter_icon(Some((75, true)));
        let none = meter_icon(None);
        assert_ne!(ok, marked);
        assert_ne!(ok, none);
        assert_ne!(quarter, critical);
        assert_ne!(marked, none);
    }
}
