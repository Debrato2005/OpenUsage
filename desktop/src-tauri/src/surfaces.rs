//! The settings of the compact surfaces (SC-067): the tray panel and each floating widget.
//! `tray.v1.json` stays the one store for the order and the hidden limits of the panel.
use crate::{
    private_file,
    tray::valid_key,
    workspace::{CommandError, TrayLimit, TraySummary, WindowReading},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, path::Path};

const FILE_NAME: &str = "surfaces.v1.json";
const LAYOUT_FILE_NAME: &str = "overview-layout.v1.json";
const MAX_FILE: u64 = 64 * 1024;
const MAX_WIDGETS: usize = 16;
const MAX_KEYS: usize = 64;
pub const PANEL: &str = "panel";
/// The widget of `--widget` without a name of its own.
pub const DEFAULT_WIDGET: &str = "default";

/// The name of one widget in an argument, a window label and the settings file.
pub fn valid_id(id: &str) -> bool {
    let mut bytes = id.bytes();
    id.len() <= 32
        && bytes
            .next()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-'))
}

/// The panel is no widget.
pub fn valid_widget(id: &str) -> bool {
    valid_id(id) && id != PANEL
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Panel,
    Widget,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    Remaining,
    Used,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Density {
    Compact,
    Comfortable,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum View {
    Compact,
    Expanded,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Accent {
    Neutral,
    Amber,
}

/// An empty list means all of them.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scope {
    pub profiles: Vec<String>,
    pub providers: Vec<String>,
    pub limits: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Metrics {
    pub show_percent: bool,
    pub show_reset: bool,
    pub show_tools: bool,
    pub show_age: bool,
}

/// Logical pixels.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Surface {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    /// A widget opens at login. The panel follows the tray.
    pub enabled: bool,
    pub scope: Scope,
    pub metrics: Metrics,
    pub order: Vec<String>,
    pub hidden: Vec<String>,
    pub direction: Direction,
    pub density: Density,
    pub view: View,
    pub columns: u8,
    pub page_size: u8,
    pub cycle_enabled: bool,
    pub cycle_seconds: u16,
    pub pace_state: bool,
    pub pace_mark: bool,
    pub pace_projection: bool,
    pub accent: Accent,
    /// `primary`, the name of one monitor, or None for where the window was last.
    pub monitor: Option<String>,
    pub bounds: Option<Bounds>,
}

impl Surface {
    pub fn new(id: &str) -> Self {
        let panel = id == PANEL;
        Self {
            id: id.into(),
            kind: if panel { Kind::Panel } else { Kind::Widget },
            name: match id {
                PANEL => "Tray panel".into(),
                DEFAULT_WIDGET => "Widget".into(),
                _ => id.into(),
            },
            enabled: panel,
            scope: Scope::default(),
            metrics: Metrics {
                show_percent: true,
                show_reset: true,
                show_tools: true,
                show_age: true,
            },
            order: Vec::new(),
            hidden: Vec::new(),
            direction: Direction::Remaining,
            density: Density::Comfortable,
            view: View::Expanded,
            columns: 1,
            page_size: 8,
            cycle_enabled: false,
            cycle_seconds: 15,
            pace_state: true,
            pace_mark: true,
            pace_projection: true,
            accent: Accent::Neutral,
            monitor: None,
            bounds: None,
        }
    }

    pub(crate) fn validate(&self) -> Result<(), CommandError> {
        let unique = |list: &[String], valid: &dyn Fn(&str) -> bool| {
            list.len() <= MAX_KEYS
                && list.iter().all(|item| valid(item))
                && list.iter().collect::<BTreeSet<_>>().len() == list.len()
        };
        let text = |value: &str| {
            let length = value.chars().count();
            (1..=64).contains(&length)
                && value.trim() == value
                && !value.chars().any(|c| {
                    c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                })
        };
        let bounds = self.bounds.is_none_or(|b| {
            b.x.unsigned_abs() <= 100_000
                && b.y.unsigned_abs() <= 100_000
                && (1..=20_000).contains(&b.width)
                && (1..=20_000).contains(&b.height)
        });
        if valid_id(&self.id)
            && (self.id == PANEL) == (self.kind == Kind::Panel)
            && text(&self.name)
            && unique(&self.scope.profiles, &|id| {
                crate::workspace::validate_profile_id(id).is_ok()
            })
            && unique(&self.scope.providers, &|name| {
                (1..=32).contains(&name.len())
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
            })
            && unique(&self.scope.limits, &valid_key)
            && unique(&self.order, &valid_key)
            && unique(&self.hidden, &valid_key)
            && matches!(self.columns, 1 | 2)
            && (1..=16).contains(&self.page_size)
            && (5..=300).contains(&self.cycle_seconds)
            && self.monitor.as_deref().is_none_or(text)
            && bounds
        {
            Ok(())
        } else {
            Err(CommandError::InvalidArguments)
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Settings {
    pub presentation_mode: bool,
    pub surfaces: Vec<Surface>,
}

impl Settings {
    fn validate(&self) -> Result<(), CommandError> {
        for surface in &self.surfaces {
            surface.validate()?;
        }
        let ids: BTreeSet<_> = self.surfaces.iter().map(|s| &s.id).collect();
        let widgets = self.surfaces.iter().filter(|s| s.id != PANEL).count();
        if ids.len() == self.surfaces.len() && widgets <= MAX_WIDGETS {
            Ok(())
        } else {
            Err(CommandError::InvalidArguments)
        }
    }

    pub fn read(directory: &Path) -> Self {
        match std::fs::symlink_metadata(directory.join(FILE_NAME)) {
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Self::default(),
            Err(_) => {
                return Self {
                    presentation_mode: true,
                    surfaces: Vec::new(),
                };
            }
            Ok(_) => {}
        }
        // Any existing unreadable, tampered, or invalid settings file fails closed (INV-22).
        private_file::read(directory, FILE_NAME, MAX_FILE)
            .and_then(|text| serde_json::from_str::<Self>(&text).ok())
            .filter(|settings| settings.validate().is_ok())
            .unwrap_or(Self {
                presentation_mode: true,
                surfaces: Vec::new(),
            })
    }

    pub fn write(&self, directory: &Path) -> Result<(), CommandError> {
        self.validate()?;
        private_file::write(directory, FILE_NAME, MAX_FILE, self)
    }

    pub fn get(&self, id: &str) -> Option<&Surface> {
        self.surfaces.iter().find(|s| s.id == id)
    }

    pub fn put(&mut self, surface: Surface) {
        match self.surfaces.iter_mut().find(|s| s.id == surface.id) {
            Some(saved) => *saved = surface,
            None => self.surfaces.push(surface),
        }
    }
}

/// The order and the hidden cards of the Overview (OU-UI-026). None shows them all.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct OverviewLayout {
    order: Vec<String>,
    hidden: Vec<String>,
}

const CARDS: [&str; 11] = [
    "tokens",
    "value",
    "model",
    "days",
    "streak",
    "busiest",
    "cache",
    "left",
    "side:models",
    "side:projects",
    "side:left",
];

impl OverviewLayout {
    fn valid(&self) -> bool {
        [&self.order, &self.hidden].into_iter().all(|list| {
            list.iter().all(|id| CARDS.contains(&id.as_str()))
                && list.iter().collect::<BTreeSet<_>>().len() == list.len()
        })
    }
}

pub fn read_layout(directory: &Path) -> Option<OverviewLayout> {
    private_file::read(directory, LAYOUT_FILE_NAME, MAX_FILE)
        .and_then(|text| serde_json::from_str::<Option<OverviewLayout>>(&text).ok()?)
        .filter(OverviewLayout::valid)
}

pub fn save_layout(
    directory: &Path,
    layout: Option<OverviewLayout>,
) -> Result<Option<OverviewLayout>, CommandError> {
    if layout.as_ref().is_some_and(|layout| !layout.valid()) {
        return Err(CommandError::InvalidArguments);
    }
    private_file::write(directory, LAYOUT_FILE_NAME, MAX_FILE, &layout)?;
    Ok(layout)
}

/// One limit with what only the pages show.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SurfaceLimit {
    #[serde(flatten)]
    limit: TrayLimit,
    #[serde(flatten)]
    reading: WindowReading,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SurfaceSummary {
    monitoring: &'static str,
    sign_in_active: bool,
    limits: Vec<SurfaceLimit>,
    tools: Vec<crate::workspace::TrayTool>,
}

impl SurfaceSummary {
    pub fn new(summary: TraySummary, readings: Vec<WindowReading>, sign_in_active: bool) -> Self {
        Self {
            monitoring: summary.monitoring,
            sign_in_active,
            limits: summary
                .limits
                .into_iter()
                .zip(readings)
                .map(|(limit, reading)| SurfaceLimit { limit, reading })
                .collect(),
            tools: summary.tools,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SurfacesState {
    pub(crate) presentation_mode: bool,
    pub(crate) surfaces: Vec<Surface>,
    /// None while the workspace is locked.
    pub(crate) summary: Option<SurfaceSummary>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PreviewState {
    Low,
    Stale,
    Missing,
    SignInNeeded,
}

#[derive(Serialize)]
pub struct SurfacePreview {
    sample: bool,
    #[serde(flatten)]
    summary: SurfaceSummary,
}

/// Invented readings. This reads no storage.
pub fn preview(state: PreviewState) -> SurfacePreview {
    use crate::workspace::PaceReading;
    let now = jiff::Timestamp::now();
    let at = |seconds: i64| {
        jiff::Timestamp::from_second(now.as_second() + seconds)
            .ok()
            .map(|t| t.strftime("%Y-%m-%dT%H:%M:%SZ").to_string())
    };
    let (number, remaining, observed, mark, connection) = match state {
        PreviewState::Low => (1, Some(8), at(-120), None, "connected"),
        PreviewState::Stale => (2, Some(45), at(-3 * 3600), Some("stale"), "offline"),
        PreviewState::Missing => (3, None, None, Some("not_available"), "connected"),
        PreviewState::SignInNeeded => (
            4,
            None,
            None,
            Some("not_available"),
            "authentication_required",
        ),
    };
    let profile_id = format!("00000000-0000-4000-8000-{number:012}");
    let limit = TrayLimit {
        key: match remaining {
            Some(_) => format!("{profile_id}/sample/primary"),
            None => format!("{profile_id}//"),
        },
        profile_id,
        profile_label: "Sample account".into(),
        limit_name: None,
        duration_mins: remaining.map(|_| 300),
        remaining_percent: remaining,
        resets_at_utc: remaining.and_then(|_| at(2 * 3600)),
        observed_at_utc: observed,
        mark,
    };
    let reading = WindowReading {
        provider: "codex",
        connection_state: connection,
        pace: match state {
            PreviewState::Low => PaceReading {
                state: "fast_burn",
                even_pace_bp: Some(6_000),
                rate_bp_per_hour: Some(3_066),
                projected_used_bp: Some(15_333),
            },
            _ => PaceReading::default(),
        },
    };
    SurfacePreview {
        sample: true,
        summary: SurfaceSummary {
            monitoring: "running",
            sign_in_active: false,
            limits: vec![SurfaceLimit { limit, reading }],
            tools: Vec::new(),
        },
    }
}
