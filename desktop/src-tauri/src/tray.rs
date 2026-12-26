//! Tray meter and tray menu (SC-041). Rust renders the tray from saved readings only. Closing
//! every window keeps OpenUsage in the tray only while a tray host shows the icon, so it never
//! runs where nobody can see or quit it (OU-MON-016).
use crate::{
    WorkspaceService,
    notifications::{account_alias, private_label},
    private_file, snooze,
    surfaces::{Bounds, PANEL, Settings, Surface, SurfaceSummary, SurfacesState, valid_widget},
    workspace::{CommandError, TraySummary},
};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc, Condvar, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
const FILE_NAME: &str = "tray.v1.json";
const MAX_FILE: u64 = 16 * 1024;
const REFRESH_SECONDS: &[u32] = &[30, 60, 300, 900];
/// How long the first menu waits for the workspace.
const OPENING: Duration = Duration::from_secs(5);
/// The fastest refresh while no window is open (SC-063).
const CLOSED_REFRESH_SECONDS: u32 = 60;
const MAX_KEYS: usize = 64;
const MAX_MENU_LINES: usize = 8;
pub const ICON_SIZE: u32 = 32;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrayPreferences {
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

pub(crate) fn valid_key(key: &str) -> bool {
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

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct Rendered {
    pub meter: Option<(u8, bool)>,
    pub title: Option<String>,
    pub lines: Vec<String>,
    pub monitoring: String,
}

pub struct MenuEntry<'a> {
    pub label: &'a str,
    /// None for a line that only informs.
    pub action: Option<Action>,
}

impl Rendered {
    /// The menu from top to bottom. None is a separator.
    pub fn menu(&self) -> Vec<Option<MenuEntry<'_>>> {
        let entry = |label, action| Some(MenuEntry { label, action });
        let mut menu = vec![entry("Open panel", Some(Action::Panel)), None];
        menu.extend(self.lines.iter().map(|line| entry(line, None)));
        menu.extend([
            None,
            entry("Open dashboard", Some(Action::Dashboard)),
            entry(&self.monitoring, None),
            None,
            entry("Quit OpenUsage", Some(Action::Quit)),
        ]);
        menu
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum Action {
    Panel,
    Dashboard,
    /// The floating widget with this ID.
    Widget(String),
    Quit,
}

/// The icon in the status area of the desktop.
pub trait Icon: Send + Sync {
    /// Shows the new content. False when the desktop refused it.
    fn show(&self, content: &Rendered) -> bool;
    /// A tray host shows status icons now.
    fn hosted(&self) -> bool;
    /// Takes the clicks that already arrived, then removes the icon.
    fn close(&self) {}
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
pub fn meter_icon(meter: Option<(u8, bool)>) -> Vec<u8> {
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

struct Inner {
    service: WorkspaceService,
    /// Device configuration, beside the display size. `openusage widget` reads it too.
    directory: PathBuf,
    icon: Option<Box<dyn Icon>>,
    preferences: Mutex<TrayPreferences>,
    surfaces: Mutex<Settings>,
    /// A widget moved since the last save.
    moved: AtomicBool,
    shown: Mutex<Option<Rendered>>,
    /// No window is open in this program.
    closed: bool,
    stop: AtomicBool,
    wake: (Mutex<bool>, Condvar),
}

#[derive(Clone)]
pub struct TrayService(Arc<Inner>);

static RUNNING: std::sync::OnceLock<TrayService> = std::sync::OnceLock::new();

/// Redraws the tray soon after saved data changes. Does nothing before the tray starts.
pub fn changed() {
    if let Some(service) = RUNNING.get() {
        service.wake();
    }
}

/// Held by a command that changes saved data; the tray redraws when the command finishes.
pub struct Changed;
impl Drop for Changed {
    fn drop(&mut self) {
        changed();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayState {
    /// A tray host shows the icon now, so closing the window keeps OpenUsage running.
    available: bool,
    preferences: TrayPreferences,
    /// None where this build cannot register a login item.
    pub start_at_login: Option<bool>,
    /// None while the workspace is locked.
    summary: Option<SurfaceSummary>,
}

fn read_preferences(directory: &Path) -> TrayPreferences {
    // An unreadable file falls back to defaults. The next save replaces it.
    private_file::read(directory, FILE_NAME, MAX_FILE)
        .and_then(|text| serde_json::from_str::<TrayPreferences>(&text).ok())
        .filter(|preferences| preferences.validate().is_ok())
        .unwrap_or_default()
}

/// Presentation mode hides the private names and the amounts (SC-067). The readings stay.
fn mask(summary: &mut TraySummary) {
    for limit in &mut summary.limits {
        if private_label(&limit.profile_label) {
            limit.profile_label = account_alias(&limit.profile_id);
        }
        limit.limit_name = None;
    }
    summary.tools.clear();
}

impl TrayService {
    /// Starts the one refresh thread. Without an icon the app runs only while a window is open.
    /// `last` is what the last program of this process showed. It stays until the workspace opens.
    pub fn start(
        service: WorkspaceService,
        directory: PathBuf,
        icon: Option<Box<dyn Icon>>,
        last: Option<Rendered>,
        closed: bool,
    ) -> Self {
        snooze::start(&directory);
        let tray = Self(Arc::new(Inner {
            preferences: Mutex::new(read_preferences(&directory)),
            surfaces: Mutex::new(Settings::read(&directory)),
            moved: AtomicBool::new(false),
            service,
            directory,
            icon,
            shown: Mutex::new(last),
            closed,
            stop: AtomicBool::new(false),
            wake: (Mutex::new(false), Condvar::new()),
        }));
        if tray.0.icon.is_some() {
            let _ = RUNNING.set(tray.clone());
            let running = tray.clone();
            std::thread::spawn(move || running.run());
        }
        tray
    }

    fn run(&self) {
        let show = |content: &Rendered| self.0.icon.as_ref().is_some_and(|icon| icon.show(content));
        let last = self.shown();
        let mut kept = last.as_ref().is_some_and(show);
        // The workspace opens beside this thread. Until then a menu would wrongly say it is locked.
        let mut opening = (!kept).then(|| Instant::now() + OPENING);
        while !self.0.stop.load(Ordering::Acquire) {
            let summary = self.summary();
            let left = opening
                .filter(|_| summary.is_none())
                .map(|end| end.saturating_duration_since(Instant::now()))
                .filter(|left| !left.is_zero());
            if left.is_none() {
                opening = None;
            }
            if !std::mem::take(&mut kept) && left.is_none() {
                let next = render(summary.as_ref(), &self.preferences());
                if self.shown().as_ref() != Some(&next) && show(&next) {
                    *self.0.shown.lock().unwrap_or_else(|p| p.into_inner()) = Some(next);
                }
            }
            self.keep_places();
            let mut seconds = self.preferences().refresh_seconds;
            if self.0.closed {
                seconds = seconds.max(CLOSED_REFRESH_SECONDS);
            }
            let wait = left.unwrap_or(Duration::from_secs(u64::from(seconds)));
            let (lock, signal) = &self.0.wake;
            let guard = lock.lock().unwrap_or_else(|p| p.into_inner());
            let (mut woken, _) = signal
                .wait_timeout_while(guard, wait, |woken| {
                    !*woken && !self.0.stop.load(Ordering::Acquire)
                })
                .unwrap_or_else(|p| p.into_inner());
            *woken = false;
        }
    }

    /// What the icon shows now.
    pub fn shown(&self) -> Option<Rendered> {
        self.0
            .shown
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    pub fn wake(&self) {
        let (lock, signal) = &self.0.wake;
        *lock.lock().unwrap_or_else(|p| p.into_inner()) = true;
        signal.notify_all();
    }

    pub fn request_stop(&self) {
        self.keep_places();
        self.0.stop.store(true, Ordering::Release);
        self.wake();
    }

    /// Ends the icon. Each click that the desktop delivered has reached this program then.
    pub fn close(&self) {
        self.request_stop();
        if let Some(icon) = &self.0.icon {
            icon.close();
        }
    }

    /// True when closing the last window should leave OpenUsage running in the tray.
    pub fn keeps_running(&self) -> bool {
        self.hosted() && self.preferences().enabled
    }

    pub fn hosted(&self) -> bool {
        self.0.icon.as_ref().is_some_and(|icon| icon.hosted())
    }

    fn preferences(&self) -> TrayPreferences {
        self.0
            .preferences
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    fn surfaces(&self) -> MutexGuard<'_, Settings> {
        self.0.surfaces.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn summary(&self) -> Option<TraySummary> {
        let mut summary = {
            let state = self.0.service.0.lock().ok()?;
            let ws = state.as_ref()?;
            ws.tray_summary(time(ws)).ok()?
        };
        if self.surfaces().presentation_mode {
            mask(&mut summary);
        }
        Some(summary)
    }

    /// The summary with the provider and the pace of each limit, for the pages.
    fn surface_summary(&self) -> Option<SurfaceSummary> {
        let (mut summary, readings, sign_in) = {
            let state = self.0.service.0.lock().ok()?;
            let ws = state.as_ref()?;
            let (summary, readings) = ws.surface_summary(time(ws)).ok()?;
            (summary, readings, ws.sign_in_active())
        };
        if self.surfaces().presentation_mode {
            mask(&mut summary);
        }
        Some(SurfaceSummary::new(summary, readings, sign_in))
    }

    pub fn state(&self, start_at_login: Option<bool>) -> TrayState {
        TrayState {
            available: self.hosted(),
            preferences: self.preferences(),
            start_at_login,
            summary: self.surface_summary(),
        }
    }

    pub fn save(&self, preferences: TrayPreferences) -> Result<(), CommandError> {
        preferences.validate()?;
        let mut saved = self.0.preferences.lock().unwrap_or_else(|p| p.into_inner());
        private_file::write(&self.0.directory, FILE_NAME, MAX_FILE, &preferences)?;
        *saved = preferences;
        drop(saved);
        self.wake();
        Ok(())
    }

    /// The panel shows what `tray.v1.json` holds for it.
    fn panel(&self, settings: &Settings) -> Surface {
        let preferences = self.preferences();
        let mut panel = settings
            .get(PANEL)
            .cloned()
            .unwrap_or_else(|| Surface::new(PANEL));
        panel.enabled = preferences.enabled;
        panel.metrics.show_tools = preferences.tools;
        panel.order = preferences.order;
        panel.hidden = preferences.hidden;
        panel
    }

    /// Whether presentation mode is enabled, without locking the workspace or reading storage.
    pub fn presentation_mode(&self) -> bool {
        self.surfaces().presentation_mode
    }

    pub fn surfaces_state(&self) -> SurfacesState {
        let (presentation_mode, surfaces) = {
            let settings = self.surfaces();
            let widgets = settings.surfaces.iter().filter(|s| s.id != PANEL).cloned();
            let surfaces = std::iter::once(self.panel(&settings)).chain(widgets);
            (settings.presentation_mode, surfaces.collect())
        };
        SurfacesState {
            presentation_mode,
            surfaces,
            summary: self.surface_summary(),
        }
    }

    fn change<T>(
        &self,
        change: impl FnOnce(&mut Settings) -> Result<T, CommandError>,
    ) -> Result<T, CommandError> {
        let mut saved = self.surfaces();
        let mut next = saved.clone();
        let result = change(&mut next)?;
        if next != *saved || self.0.moved.load(Ordering::Acquire) {
            next.write(&self.0.directory)?;
            *saved = next;
            self.0.moved.store(false, Ordering::Release);
        }
        drop(saved);
        self.wake();
        Ok(result)
    }

    /// `open` is true while the window of this widget exists. Its own place then stays, unless
    /// the person chose another monitor.
    pub fn save_surface(&self, mut surface: Surface, open: bool) -> Result<(), CommandError> {
        surface.validate()?;
        if surface.id == PANEL {
            let mut preferences = self.preferences();
            preferences.order = surface.order.clone();
            preferences.hidden = surface.hidden.clone();
            preferences.tools = surface.metrics.show_tools;
            self.save(preferences)?;
        }
        self.change(|settings| {
            if open
                && let Some(saved) = settings.get(&surface.id)
                && saved.monitor == surface.monitor
            {
                surface.bounds = saved.bounds;
            }
            settings.put(surface);
            Ok(())
        })
    }

    /// The accounts, their history and the other surfaces stay.
    pub fn remove_surface(&self, id: &str) -> Result<(), CommandError> {
        self.change(|settings| {
            if id == PANEL || settings.get(id).is_none() {
                return Err(CommandError::InvalidArguments);
            }
            settings.surfaces.retain(|s| s.id != id);
            Ok(())
        })
    }

    pub fn reset_surface(&self, id: &str) -> Result<(), CommandError> {
        if id == PANEL {
            let mut preferences = self.preferences();
            preferences.order.clear();
            preferences.hidden.clear();
            preferences.tools = true;
            self.save(preferences)?;
        }
        self.change(|settings| {
            let fresh = Surface::new(id);
            if let Some(saved) = settings.get(id) {
                let fresh = Surface {
                    name: saved.name.clone(),
                    enabled: saved.enabled,
                    ..fresh
                };
                settings.put(fresh);
            } else if id != PANEL {
                return Err(CommandError::InvalidArguments);
            }
            Ok(())
        })
    }

    pub fn set_presentation_mode(&self, enabled: bool) -> Result<(), CommandError> {
        self.change(|settings| {
            settings.presentation_mode = enabled;
            Ok(())
        })
    }

    /// The widget with this ID. A new ID gets the default settings.
    pub fn widget(&self, id: &str) -> Result<Surface, CommandError> {
        if !valid_widget(id) {
            return Err(CommandError::InvalidArguments);
        }
        self.change(|settings| {
            if settings.get(id).is_none() {
                settings.put(Surface::new(id));
            }
            settings
                .get(id)
                .cloned()
                .ok_or(CommandError::InvalidArguments)
        })
    }

    /// The widgets that open with a start at login.
    pub fn login_widgets(&self) -> Vec<String> {
        self.surfaces()
            .surfaces
            .iter()
            .filter(|s| s.id != PANEL && s.enabled)
            .map(|s| s.id.clone())
            .collect()
    }

    pub fn place(&self, id: &str) -> Option<Bounds> {
        self.surfaces().get(id)?.bounds
    }

    /// Where the person put this widget. `keep_places` saves it later.
    pub fn moved(&self, id: &str, bounds: Bounds) {
        let mut settings = self.surfaces();
        if let Some(widget) = settings.surfaces.iter_mut().find(|s| s.id == id)
            && widget.bounds != Some(bounds)
        {
            widget.bounds = Some(bounds);
            self.0.moved.store(true, Ordering::Release);
        }
    }

    pub fn keep_places(&self) {
        if self.0.moved.swap(false, Ordering::AcqRel) {
            let _ = self.surfaces().write(&self.0.directory);
        }
    }

    pub fn directory(&self) -> &Path {
        &self.0.directory
    }
}

fn time(workspace: &crate::workspace::Workspace) -> jiff::Timestamp {
    jiff::Timestamp::try_from(workspace.wall_time()).unwrap_or_else(|_| jiff::Timestamp::now())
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
