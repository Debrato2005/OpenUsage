//! The floating widgets: ordinary windows that resize, stay on a visible monitor and remember
//! their place (OU-PORT-004). Wayland tells no app where its window is, so there only the size
//! stays.
use openusage_desktop::{
    surfaces::{Bounds, Surface},
    tray::TrayService,
};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, Monitor, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, webview::NewWindowResponse,
};

const PREFIX: &str = "widget-";
const SIZE: (u32, u32) = (420, 520);
const SMALLEST: (u32, u32) = (190, 200);
/// Room for the frame that the desktop draws around the window.
const FRAME: u32 = 40;

pub(crate) fn label(id: &str) -> String {
    format!("{PREFIX}{id}")
}

/// A panel or a widget. These pages have no event permission, so Rust calls them.
pub(crate) fn changed(app: &AppHandle) {
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        for (name, window) in main.webview_windows() {
            if name == "panel" || name.starts_with(PREFIX) {
                let _ = window.eval("window.dispatchEvent(new Event('openusage:surfaces'))");
            }
        }
    });
}

fn title(surface: &Surface) -> String {
    format!("OpenUsage widget — {}", surface.name)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Area {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// The part of the monitor that panels and docks leave free, in logical pixels.
fn area(monitor: &Monitor) -> Area {
    let scale = monitor.scale_factor();
    let free = monitor.work_area();
    let position = free.position.to_logical::<i32>(scale);
    let size = free.size.to_logical::<u32>(scale);
    Area {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }
}

/// The saved place, moved and shrunk until all of it is inside `area`.
fn inside(area: Area, bounds: Bounds) -> Option<Bounds> {
    if area.width == 0 || area.height <= FRAME {
        return None;
    }
    let width = bounds.width.max(SMALLEST.0).min(area.width);
    let height = bounds.height.max(SMALLEST.1).min(area.height - FRAME);
    let fit = |at: i32, start: i32, room: u32| at.clamp(start, start.saturating_add_unsigned(room));
    Some(Bounds {
        x: fit(bounds.x, area.x, area.width - width),
        y: fit(
            bounds.y,
            area.y,
            area.height.saturating_sub(height).saturating_sub(FRAME),
        ),
        width,
        height,
    })
}

fn overlap(area: Area, bounds: Bounds) -> i64 {
    let length = |from: i32, size: u32, start: i32, room: u32| {
        let end = (i64::from(from) + i64::from(size)).min(i64::from(start) + i64::from(room));
        (end - i64::from(from.max(start))).max(0)
    };
    length(bounds.x, bounds.width, area.x, area.width)
        * length(bounds.y, bounds.height, area.y, area.height)
}

/// Where the widget goes. None lets the desktop choose.
fn place(app: &AppHandle, surface: &Surface, chosen: bool) -> Option<Bounds> {
    let primary = app.primary_monitor().ok().flatten();
    let monitors = app.available_monitors().unwrap_or_default();
    let wanted = match surface.monitor.as_deref() {
        Some("primary") => primary.clone(),
        Some(name) => monitors
            .iter()
            .find(|m| m.name().is_some_and(|n| n == name))
            .cloned(),
        None => None,
    }
    .map(|monitor| area(&monitor));
    if let Some(area) = wanted
        && (chosen || surface.bounds.is_none_or(|b| overlap(area, b) == 0))
    {
        let (width, height) = surface.bounds.map_or(SIZE, |b| (b.width, b.height));
        let middle = |start: i32, room: u32, size: u32| {
            start.saturating_add_unsigned(room.saturating_sub(size) / 2)
        };
        return inside(
            area,
            Bounds {
                x: middle(area.x, area.width, width),
                y: middle(area.y, area.height, height),
                width,
                height,
            },
        );
    }
    let bounds = surface.bounds?;
    let nearest = monitors
        .iter()
        .map(area)
        .max_by_key(|area| overlap(*area, bounds))
        .filter(|area| overlap(*area, bounds) > 0)
        .or_else(|| primary.as_ref().map(area))
        .or_else(|| monitors.first().map(area))?;
    inside(nearest, bounds)
}

fn put(window: &WebviewWindow, bounds: Bounds) {
    let _ = window.set_size(LogicalSize::new(bounds.width, bounds.height));
    let _ = window.set_position(LogicalPosition::new(bounds.x, bounds.y));
}

/// None while the window has no ordinary place.
fn bounds(window: &WebviewWindow, saved: Option<Bounds>) -> Option<Bounds> {
    if window.is_minimized().unwrap_or(false)
        || window.is_maximized().unwrap_or(false)
        || window.is_fullscreen().unwrap_or(false)
    {
        return None;
    }
    let scale = window.scale_factor().ok()?;
    let size = window.inner_size().ok()?.to_logical::<u32>(scale);
    let position = if knows_place() {
        let position = window.outer_position().ok()?.to_logical::<i32>(scale);
        (position.x, position.y)
    } else {
        saved.map_or((0, 0), |b| (b.x, b.y))
    };
    Some(Bounds {
        x: position.0,
        y: position.1,
        width: size.width,
        height: size.height,
    })
}

/// Call this on the main thread.
fn knows_place() -> bool {
    #[cfg(target_os = "linux")]
    {
        use gtk::{gdk::Display, prelude::*};
        Display::default().is_none_or(|display| display.type_().name() != "GdkWaylandDisplay")
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

pub(crate) fn open(app: &AppHandle, id: &str) {
    let surface = match app.state::<TrayService>().widget(id) {
        Ok(surface) => surface,
        Err(_) => {
            eprintln!("OpenUsage could not open the widget.");
            return;
        }
    };
    let name = label(&surface.id);
    if let Some(window) = app.get_webview_window(&name) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    let place = place(app, &surface, false);
    let (width, height) = place.map_or(SIZE, |b| (b.width, b.height));
    let page = format!("panel.html?surface=widget&instance={}", surface.id);
    let mut builder = WebviewWindowBuilder::new(app, &name, WebviewUrl::App(page.into()))
        .title(title(&surface))
        .inner_size(width.into(), height.into())
        .min_inner_size(SMALLEST.0.into(), SMALLEST.1.into())
        .resizable(true)
        .focused(true)
        .on_navigation(crate::is_bundled_url)
        .on_new_window(|_, _| NewWindowResponse::Deny);
    if let Some(place) = place {
        builder = builder.position(place.x.into(), place.y.into());
    }
    let window = match builder.build() {
        Ok(window) => window,
        Err(_) => {
            eprintln!("OpenUsage could not open the widget.");
            return;
        }
    };
    #[cfg(target_os = "linux")]
    {
        crate::windows::terminate_webview_on_destroy(&window);
        watch_monitors(app);
    }
    if let Some(place) = place {
        put(&window, place);
    }
    let tracked = window.clone();
    let id = surface.id;
    window.on_window_event(move |event| {
        let tray = tracked.state::<TrayService>();
        match event {
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                let saved = tray.place(&id);
                if let Some(bounds) = bounds(&tracked, saved) {
                    tray.moved(&id, bounds);
                }
            }
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                let tray = tray.inner().clone();
                std::thread::spawn(move || tray.keep_places());
            }
            _ => {}
        }
    });
}

pub(crate) fn is_open(app: &AppHandle, id: &str) -> bool {
    app.get_webview_window(&label(id)).is_some()
}

/// Shows the new name of an open widget, and its new monitor when `moved`.
pub(crate) fn update(app: &AppHandle, id: &str, moved: bool) {
    let main = app.clone();
    let id = id.to_owned();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = main.get_webview_window(&label(&id)) else {
            return;
        };
        let Ok(surface) = main.state::<TrayService>().widget(&id) else {
            return;
        };
        let _ = window.set_title(&title(&surface));
        if moved && let Some(place) = place(&main, &surface, true) {
            put(&window, place);
        }
    });
}

pub(crate) fn close(app: &AppHandle, id: &str) {
    let main = app.clone();
    let id = id.to_owned();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = main.get_webview_window(&label(&id)) {
            let _ = window.close();
        }
    });
}

/// Brings each widget back when a monitor shrinks or goes away.
#[cfg(target_os = "linux")]
fn watch_monitors(app: &AppHandle) {
    static WATCHING: std::sync::Once = std::sync::Once::new();
    let app = app.clone();
    WATCHING.call_once(|| {
        let main = app.clone();
        let _ = main.run_on_main_thread(move || {
            let Some(screen) = gtk::gdk::Screen::default() else {
                return;
            };
            let sizes = app.clone();
            screen.connect_monitors_changed(move |_| recover(&app));
            screen.connect_size_changed(move |_| recover(&sizes));
        });
    });
}

#[cfg(target_os = "linux")]
fn recover(app: &AppHandle) {
    if !knows_place() {
        return;
    }
    for (name, window) in app.webview_windows() {
        let Some(id) = name.strip_prefix(PREFIX) else {
            continue;
        };
        let tray = app.state::<TrayService>();
        let Some(now) = bounds(&window, None) else {
            continue;
        };
        let Ok(mut surface) = tray.widget(id) else {
            continue;
        };
        surface.bounds = Some(now);
        surface.monitor = None;
        if let Some(place) = place(app, &surface, false).filter(|place| *place != now) {
            put(&window, place);
        }
    }
}
