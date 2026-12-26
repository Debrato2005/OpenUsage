//! `openusage`, `openusage status --json` and `openusage statusline` read saved data only.
//! They open the database read-only, never prompt, and never use the network (OU-CLI-002, OU-CLI-006).

use crate::local_status;
use crate::{CliError, Env, SCHEMA_VERSION, grouped};
use openusage_keys::{VaultError, load_file_key};
use openusage_storage::{
    ProfileConnectionState, ProfileProvider, QuotaResetState, QuotaWindow, QuotaWindowRole,
    ReadOnlyOpenError, ReadingAudit, Storage, pace, workbench::Window as WorkbenchWindow,
};
use serde::Serialize;
use std::collections::BTreeSet;

pub const STATUS_HELP: &str = "Usage: openusage status [--json] [options]

Runs when openusage has no command. Shows saved quotas and local usage by saved
scope. Each dated scope uses today in its saved time zone. Undated usage and
legacy folders stay separate. It reads
saved data only: it never writes the database, starts a reading, or uses the
network. A missing value shows Not available, and in JSON it is null.

Options:
  --json                         Print versioned JSON (schemaVersion 2).
  --profile <UUID>               Limit to matching active profile(s); clears local scopes.
  --provider <PROVIDER>          Limit to matching provider(s) and local tool(s).
  --limit <KEY>                  Limit to <profileId>/<limitId>/<primary|secondary>.
  --direction <remaining|used>   Show remaining (default) or used percentages.
  --pace-state <show|hide>       Show (default) or hide pace state text.
  --pace-mark <show|hide>        Show (default) or hide the even-pace mark.
  --pace-projection <show|hide>  Show (default) or hide the reset projection.
  --help                         Show this help.
";

pub const STATUSLINE_HELP: &str = "Usage: openusage statusline [options]

Prints one line for tmux and shell prompts. It never prompts. When the
workspace is locked, it prints 'OpenUsage locked' and exits with code 7.

Options:
  --profile <UUID>               Limit to matching active profile(s); clears local scopes.
  --provider <PROVIDER>          Limit to matching provider(s) and local tool(s).
  --limit <KEY>                  Limit to <profileId>/<limitId>/<primary|secondary>.
  --direction <remaining|used>   Show remaining (default) or used percentages.
  --pace-state <show|hide>       Show (default) or hide pace state text.
  --pace-mark <show|hide>        Show (default) or hide the even-pace mark.
  --pace-projection <show|hide>  Show (default) or hide the reset projection.
  --help                         Show this help.
";

/// Quota readings stay Current for 10 minutes after observation (OU-STATE-005, OU-STATE-007).
pub(crate) const QUOTA_FRESH_SECONDS: i64 = 600;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) enum Direction {
    #[default]
    Remaining,
    Used,
}

#[derive(Clone, Debug)]
pub(crate) struct SurfaceOptions {
    pub(crate) profiles: BTreeSet<String>,
    pub(crate) providers: BTreeSet<&'static str>,
    pub(crate) local_tools: BTreeSet<&'static str>,
    pub(crate) limits: BTreeSet<String>,
    pub(crate) direction: Direction,
    pub(crate) show_pace_state: bool,
    pub(crate) show_pace_mark: bool,
    pub(crate) show_pace_projection: bool,
    pub(crate) json: bool,
    pub(crate) waybar: bool,
}

impl Default for SurfaceOptions {
    fn default() -> Self {
        Self {
            profiles: BTreeSet::new(),
            providers: BTreeSet::new(),
            local_tools: BTreeSet::new(),
            limits: BTreeSet::new(),
            direction: Direction::Remaining,
            show_pace_state: true,
            show_pace_mark: true,
            show_pace_projection: true,
            json: false,
            waybar: false,
        }
    }
}

impl SurfaceOptions {
    pub(crate) fn has_scope(&self) -> bool {
        !self.profiles.is_empty() || !self.providers.is_empty() || !self.limits.is_empty()
    }
}

pub(crate) fn valid_uuid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && bytes.iter().enumerate().all(|(index, &b)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_digit() || matches!(b, b'a'..=b'f')
            }
        })
}

fn valid_limit_key(value: &str) -> bool {
    let mut parts = value.split('/');
    let (Some(profile), Some(limit), Some(role), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    valid_uuid(profile)
        && !limit.is_empty()
        && limit.len() <= 128
        && limit
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':'))
        && matches!(role, "primary" | "secondary")
}

pub(crate) fn parse_provider(value: &str) -> Option<(&'static str, &'static str)> {
    match value {
        "codex" => Some(("codex", "codex")),
        "claude" | "claude-code" => Some(("claude", "claude")),
        "antigravity" => Some(("antigravity", "antigravity")),
        "gemini" | "gemini-cli" => Some(("gemini", "gemini")),
        "github-copilot" | "copilot" => Some(("github-copilot", "copilot")),
        "kiro" => Some(("kiro", "kiro")),
        "openrouter" => Some(("openrouter", "openrouter")),
        "glm" => Some(("glm", "glm")),
        "deepseek" => Some(("deepseek", "deepseek")),
        "kimi" => Some(("kimi", "kimi")),
        "minimax" => Some(("minimax", "minimax")),
        "cline" => Some(("cline", "cline")),
        _ => None,
    }
}

fn parse_visibility(flag: &str, value: Option<&String>) -> Result<bool, CliError> {
    match value.map(String::as_str) {
        Some("show") => Ok(true),
        Some("hide") => Ok(false),
        _ => Err(CliError::usage(format!("{flag} expects 'show' or 'hide'."))),
    }
}

pub(crate) fn parse_surface_options(
    args: &[String],
    allow_json: bool,
    allow_waybar: bool,
) -> Result<SurfaceOptions, CliError> {
    let mut opts = SurfaceOptions::default();
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--json" if allow_json => opts.json = true,
            "--waybar" if allow_waybar => opts.waybar = true,
            "--profile" => {
                let value = iter
                    .next()
                    .filter(|v| valid_uuid(v))
                    .ok_or_else(|| CliError::usage("--profile expects a canonical UUID."))?;
                opts.profiles.insert(value.clone());
            }
            "--provider" => {
                let (provider, tool) =
                    iter.next().and_then(|v| parse_provider(v)).ok_or_else(|| {
                        CliError::usage("--provider expects a supported provider id.")
                    })?;
                opts.providers.insert(provider);
                opts.local_tools.insert(tool);
            }
            "--limit" => {
                let value = iter.next().filter(|v| valid_limit_key(v)).ok_or_else(|| {
                    CliError::usage("--limit expects <profileId>/<limitId>/<primary|secondary>.")
                })?;
                opts.limits.insert(value.clone());
            }
            "--direction" => {
                opts.direction = match iter.next().map(String::as_str) {
                    Some("remaining") => Direction::Remaining,
                    Some("used") => Direction::Used,
                    _ => {
                        return Err(CliError::usage(
                            "--direction expects 'remaining' or 'used'.",
                        ));
                    }
                };
            }
            "--pace-state" => opts.show_pace_state = parse_visibility("--pace-state", iter.next())?,
            "--pace-mark" => opts.show_pace_mark = parse_visibility("--pace-mark", iter.next())?,
            "--pace-projection" => {
                opts.show_pace_projection = parse_visibility("--pace-projection", iter.next())?;
            }
            other => return Err(CliError::usage(format!("Unknown option '{other}'."))),
        }
    }
    Ok(opts)
}

pub(crate) fn display_percent(window: &Window, direction: Direction) -> u8 {
    match direction {
        Direction::Remaining => window.remaining_percent,
        Direction::Used => window.used_percent,
    }
}

/// Formats integer basis points as an exact decimal percentage without trailing zeroes.
pub(crate) fn format_bp(bp: i64) -> String {
    let abs = bp.unsigned_abs();
    let whole = abs / 100;
    let frac = abs % 100;
    let sign = if bp < 0 && abs > 0 { "-" } else { "" };
    if frac == 0 {
        format!("{sign}{whole}")
    } else if frac.is_multiple_of(10) {
        format!("{sign}{whole}.{}", frac / 10)
    } else {
        format!("{sign}{whole}.{frac:02}")
    }
}

pub(crate) fn pace_state_label(state: &str) -> Option<&'static str> {
    match state {
        "fast_burn" => Some("Fast burn"),
        "on_pace" => Some("On pace"),
        "idle" => Some("Idle"),
        _ => None,
    }
}

pub(crate) fn pace_details(pace: &Pace, options: &SurfaceOptions) -> Option<String> {
    if pace.state == "not_available" {
        return None;
    }
    let mut parts = Vec::new();
    if options.show_pace_state
        && let Some(label) = pace_state_label(pace.state)
    {
        parts.push(label.to_string());
    }
    if options.show_pace_mark
        && let Some(even_bp) = pace.even_pace_bp
    {
        let shown_bp = match options.direction {
            Direction::Used => even_bp,
            Direction::Remaining => 10_000 - even_bp,
        };
        parts.push(format!("even {}%", format_bp(shown_bp)));
    }
    if options.show_pace_projection
        && let Some(projected_bp) = pace.projected_used_bp
    {
        parts.push(format!("{}% projected", format_bp(projected_bp)));
    }
    (!parts.is_empty()).then(|| parts.join(", "))
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Pace {
    pub(crate) state: &'static str,
    pub(crate) even_pace_bp: Option<i64>,
    pub(crate) rate_bp_per_hour: Option<i64>,
    pub(crate) projected_used_bp: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Window {
    pub(crate) limit_id: String,
    pub(crate) limit_name: Option<String>,
    pub(crate) role: &'static str,
    pub(crate) duration_mins: Option<u64>,
    pub(crate) used_percent: u8,
    /// Derived: 100 minus the used percentage (OU-NUM-002).
    pub(crate) remaining_percent: u8,
    pub(crate) resets_at_utc: Option<String>,
    pub(crate) reset_state: &'static str,
    pub(crate) pace: Pace,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Quota {
    pub(crate) state: &'static str,
    pub(crate) status: Option<&'static str>,
    pub(crate) source: Option<String>,
    pub(crate) observed_at_utc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) audit: Option<ReadingAudit>,
    pub(crate) windows: Vec<Window>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) provider: &'static str,
    pub(crate) connection_state: &'static str,
    pub(crate) quota: Quota,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    pub(crate) schema_version: u32,
    pub(crate) command: &'static str,
    pub(crate) observed_at_utc: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(crate) presentation_mode: bool,
    /// Widgets keep their page while a sign-in runs (OU-FLEET-003).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(crate) sign_in_active: bool,
    pub(crate) profiles: Vec<Profile>,
    pub(crate) local: local_status::Local,
}

const SURFACES_FILE: &str = "surfaces.v1.json";
const MAX_SURFACES_BYTES: usize = 64 * 1024;
const MAX_SURFACE_WIDGETS: usize = 16;
const MAX_SURFACE_KEYS: usize = 64;

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum SurfaceKind {
    Panel,
    Widget,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum SurfaceDirection {
    Remaining,
    Used,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum SurfaceDensity {
    Compact,
    Comfortable,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum SurfaceView {
    Compact,
    Expanded,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
enum SurfaceAccent {
    Neutral,
    Amber,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SurfaceScope {
    profiles: Vec<String>,
    providers: Vec<String>,
    limits: Vec<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SurfaceMetrics {
    show_percent: bool,
    show_reset: bool,
    show_tools: bool,
    show_age: bool,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct SurfaceBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SurfaceRecord {
    id: String,
    kind: SurfaceKind,
    name: String,
    enabled: bool,
    scope: SurfaceScope,
    metrics: SurfaceMetrics,
    order: Vec<String>,
    hidden: Vec<String>,
    direction: SurfaceDirection,
    density: SurfaceDensity,
    view: SurfaceView,
    columns: u8,
    page_size: u8,
    cycle_enabled: bool,
    cycle_seconds: u16,
    pace_state: bool,
    pace_mark: bool,
    pace_projection: bool,
    accent: SurfaceAccent,
    monitor: Option<String>,
    bounds: Option<SurfaceBounds>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SurfacesPresentation {
    presentation_mode: bool,
    surfaces: Vec<SurfaceRecord>,
}

fn valid_surface_id(id: &str) -> bool {
    let mut bytes = id.bytes();
    id.len() <= 32
        && bytes
            .next()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-'))
}

fn valid_surface_key(key: &str) -> bool {
    let mut parts = key.split('/');
    let (Some(profile), Some(limit), Some(role), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    valid_uuid(profile)
        && limit.len() <= 128
        && limit
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':'))
        && matches!(role, "primary" | "secondary" | "")
        && (role.is_empty() == limit.is_empty())
}

fn valid_surface_text(value: &str) -> bool {
    let length = value.chars().count();
    (1..=64).contains(&length)
        && value.trim() == value
        && !value.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

fn unique_surface_strings(list: &[String], valid: impl Fn(&str) -> bool) -> bool {
    list.len() <= MAX_SURFACE_KEYS
        && list.iter().all(|item| valid(item))
        && list.iter().collect::<BTreeSet<_>>().len() == list.len()
}

impl SurfaceRecord {
    fn valid(&self) -> bool {
        let _ = (
            &self.enabled,
            &self.metrics.show_percent,
            &self.metrics.show_reset,
            &self.metrics.show_tools,
            &self.metrics.show_age,
            &self.direction,
            &self.density,
            &self.view,
            &self.cycle_enabled,
            &self.pace_state,
            &self.pace_mark,
            &self.pace_projection,
            &self.accent,
        );
        let bounds = self.bounds.as_ref().is_none_or(|b| {
            b.x.unsigned_abs() <= 100_000
                && b.y.unsigned_abs() <= 100_000
                && (1..=20_000).contains(&b.width)
                && (1..=20_000).contains(&b.height)
        });
        valid_surface_id(&self.id)
            && ((self.id == "panel") == matches!(self.kind, SurfaceKind::Panel))
            && valid_surface_text(&self.name)
            && unique_surface_strings(&self.scope.profiles, valid_uuid)
            && unique_surface_strings(&self.scope.providers, |name| {
                (1..=32).contains(&name.len())
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
            })
            && unique_surface_strings(&self.scope.limits, valid_surface_key)
            && unique_surface_strings(&self.order, valid_surface_key)
            && unique_surface_strings(&self.hidden, valid_surface_key)
            && matches!(self.columns, 1 | 2)
            && (1..=16).contains(&self.page_size)
            && (5..=300).contains(&self.cycle_seconds)
            && self.monitor.as_deref().is_none_or(valid_surface_text)
            && bounds
    }
}

impl SurfacesPresentation {
    fn valid(&self) -> bool {
        let ids: BTreeSet<_> = self.surfaces.iter().map(|s| &s.id).collect();
        let widgets = self.surfaces.iter().filter(|s| s.id != "panel").count();
        ids.len() == self.surfaces.len()
            && widgets <= MAX_SURFACE_WIDGETS
            && self.surfaces.iter().all(SurfaceRecord::valid)
    }
}

fn private_label(label: &str) -> bool {
    label.contains(['@', '/', '\\'])
        || label.trim_start().starts_with("sk-")
        || label.trim_start().starts_with("Bearer ")
}

fn account_alias(profile_id: &str) -> String {
    format!("Account {}", profile_id.get(..8).unwrap_or_default())
}

fn presentation_mode(env: &Env) -> bool {
    use std::io::{ErrorKind, Read};
    let Some(path) = env
        .tray
        .as_deref()
        .and_then(std::path::Path::parent)
        .map(|dir| dir.join(SURFACES_FILE))
    else {
        return false;
    };
    let before = match std::fs::symlink_metadata(&path) {
        Err(err) if err.kind() == ErrorKind::NotFound => return false,
        Err(_) => return true,
        Ok(meta) => meta,
    };
    // Any existing unreadable, tampered, or invalid settings file fails closed (INV-22).
    if !before.is_file()
        || before.file_type().is_symlink()
        || before.len() > MAX_SURFACES_BYTES as u64
    {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.mode() & 0o077 != 0 || before.nlink() != 1 {
            return true;
        }
    }
    let Ok(file) = openusage_storage::open_no_follow(&path, false) else {
        return true;
    };
    let Ok(after) = file.metadata() else {
        return true;
    };
    if !after.is_file() || after.len() > MAX_SURFACES_BYTES as u64 {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if after.dev() != before.dev()
            || after.ino() != before.ino()
            || after.mode() & 0o077 != 0
            || after.nlink() != 1
        {
            return true;
        }
    }
    let mut bytes = Vec::new();
    if file
        .take((MAX_SURFACES_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() > MAX_SURFACES_BYTES
    {
        return true;
    }
    match serde_json::from_slice::<SurfacesPresentation>(&bytes) {
        Ok(settings) if settings.valid() => settings.presentation_mode,
        _ => true,
    }
}

pub(crate) fn apply_presentation_mode(status: &mut Status, env: &Env) {
    if !presentation_mode(env) {
        return;
    }
    status.presentation_mode = true;
    for profile in &mut status.profiles {
        if private_label(&profile.label) {
            profile.label = account_alias(&profile.id);
        }
        for window in &mut profile.quota.windows {
            window.limit_name = None;
        }
    }
}

fn locked(message: &str) -> CliError {
    CliError {
        code: "locked",
        exit: 7,
        message: message.into(),
    }
}

pub(crate) fn connection(state: ProfileConnectionState) -> &'static str {
    match state {
        ProfileConnectionState::Connected => "connected",
        ProfileConnectionState::AuthenticationRequired => "authentication_required",
        ProfileConnectionState::Unauthorized => "unauthorized",
        ProfileConnectionState::Offline => "offline",
        ProfileConnectionState::Unsupported => "unsupported",
        ProfileConnectionState::Error => "error",
    }
}

/// Opens the saved workspace read-only. An old password workspace is Locked: the CLI never prompts.
/// A workspace set up without an OS key store keeps its key in a private file (SC-032).
pub(crate) fn open(env: &Env) -> Result<Storage, CliError> {
    let directory = env.workspace.as_deref().ok_or_else(|| CliError {
        code: "no_workspace",
        exit: 8,
        message: "No OpenUsage workspace on this device. Open the desktop app first.".into(),
    })?;
    let database = directory.join("openusage.db");
    if !database.is_file() {
        return Err(CliError {
            code: "no_workspace",
            exit: 8,
            message: "No OpenUsage workspace on this device. Open the desktop app first.".into(),
        });
    }
    if directory.join(".local-deletion.v1").exists() {
        return Err(locked(
            "Local data deletion did not finish. Open the desktop app to finish it.",
        ));
    }
    if directory.join("database-key.v1").exists() {
        return Err(locked(
            "This workspace uses an app password, so the CLI cannot open it without a prompt.",
        ));
    }
    let key = match load_file_key(directory) {
        Ok(Some(key)) => key,
        Err(_) => return Err(locked("OpenUsage could not read the workspace key file.")),
        Ok(None) => match (env.key)() {
            Ok(Some(key)) => key,
            Ok(None) | Err(VaultError::InvalidKey) => {
                return Err(locked("The workspace key is not in the system key store."));
            }
            Err(VaultError::Unavailable) => {
                return Err(locked("The system key store is locked or unavailable."));
            }
        },
    };
    Storage::open_read_only_checked(&database, &key).map_err(|error| match error {
        ReadOnlyOpenError::OlderSchema | ReadOnlyOpenError::NewerSchema => CliError {
            code: "unsupported_schema",
            exit: 9,
            message: error.to_string(),
        },
        ReadOnlyOpenError::Storage(_) => locked("OpenUsage could not open the saved data."),
    })
}

fn utc(unix: i64) -> Option<String> {
    jiff::Timestamp::from_second(unix)
        .ok()
        .map(|t| t.strftime("%Y-%m-%dT%H:%M:%SZ").to_string())
}

pub(crate) fn reset_due(reset: Option<i64>, now: jiff::Timestamp) -> bool {
    let Some(reset @ -62_135_596_800..=253_402_300_799) = reset else {
        return false;
    };
    let now_sys: std::time::SystemTime = now.into();
    let time = |seconds: i64| {
        let duration = std::time::Duration::from_secs(seconds.unsigned_abs());
        if seconds >= 0 {
            std::time::UNIX_EPOCH.checked_add(duration)
        } else {
            std::time::UNIX_EPOCH.checked_sub(duration)
        }
    };
    match (time(-62_135_596_800), time(253_402_300_800), time(reset)) {
        (Some(first), Some(end), Some(deadline)) => {
            now_sys >= first && now_sys < end && now_sys >= deadline
        }
        _ => false,
    }
}

pub(crate) fn snapshot(
    storage: &Storage,
    now: jiff::Timestamp,
    options: &SurfaceOptions,
) -> Result<Status, CliError> {
    let unreadable = |_| CliError {
        code: "read_failed",
        exit: 10,
        message: "OpenUsage could not read the saved data.".into(),
    };
    let mut profiles = Vec::new();
    for profile in storage
        .list_profiles()
        .map_err(|_| unreadable(()))?
        .into_iter()
        .filter(|p| !p.archived)
    {
        if !options.profiles.is_empty() && !options.profiles.contains(&profile.id) {
            continue;
        }
        if !options.providers.is_empty() && !options.providers.contains(profile.provider.as_str()) {
            continue;
        }
        let saved = storage
            .current_quota_view(&profile.id)
            .map_err(|_| unreadable(()))?;
        let quota = match saved {
            None => Quota {
                state: "not_available",
                status: None,
                source: None,
                observed_at_utc: None,
                audit: None,
                windows: Vec::new(),
            },
            Some(view) => {
                let saved = view.reading;
                let offline = profile.connection_state == ProfileConnectionState::Offline;
                let state = match saved.commit.observed_at_utc.parse::<jiff::Timestamp>() {
                    Ok(observed) if observed > now => "unknown",
                    Ok(_) if offline => "stale",
                    Ok(observed)
                        if now.duration_since(observed)
                            < jiff::SignedDuration::from_secs(QUOTA_FRESH_SECONDS) =>
                    {
                        "current"
                    }
                    Ok(_) => "stale",
                    Err(_) => "unknown",
                };
                let fresh = state == "current";
                let complete = view.audit.reading_status().is_some();
                let live = profile.connection_state == ProfileConnectionState::Connected;
                let mut past_warnings: Option<Option<BTreeSet<WorkbenchWindow>>> = None;
                let mut windows = Vec::new();
                for limit in &saved.limits {
                    for (role_enum, window) in [
                        (QuotaWindowRole::Primary, &limit.primary),
                        (QuotaWindowRole::Secondary, &limit.secondary),
                    ] {
                        let Some(&QuotaWindow {
                            used_percent,
                            window_duration_mins,
                            resets_at_unix,
                        }) = window.as_ref()
                        else {
                            continue;
                        };
                        let role = role_enum.as_str();
                        if !options.limits.is_empty()
                            && !options
                                .limits
                                .contains(&format!("{}/{}/{role}", profile.id, limit.limit_id))
                        {
                            continue;
                        }
                        let assessment = saved
                            .reset_assessments
                            .iter()
                            .find(|a| a.limit_id == limit.limit_id && a.window_role == role_enum)
                            .ok_or_else(|| unreadable(()))?;
                        let reset_state = if reset_due(assessment.pending_reset_at_unix, now) {
                            "due"
                        } else if assessment.state == QuotaResetState::Confirmed {
                            "confirmed"
                        } else if assessment.pending_reset_at_unix == resets_at_unix {
                            "expected"
                        } else {
                            "unconfirmed"
                        };
                        let bounds = match (resets_at_unix, window_duration_mins) {
                            (Some(reset_sec), Some(mins)) if mins > 0 => {
                                let end_ms = reset_sec.checked_mul(1_000);
                                let span_ms =
                                    i64::try_from(mins).ok().and_then(|m| m.checked_mul(60_000));
                                match (end_ms, span_ms.and_then(|s| end_ms?.checked_sub(s))) {
                                    (Some(end_ms), Some(start_ms)) if end_ms > start_ms => {
                                        pace::Bounds::Fixed { start_ms, end_ms }
                                    }
                                    _ => pace::Bounds::Unknown,
                                }
                            }
                            _ => pace::Bounds::Unknown,
                        };
                        let points = storage
                            .window_pace_points(
                                &saved,
                                &limit.limit_id,
                                role_enum,
                                window_duration_mins,
                                resets_at_unix,
                            )
                            .map_err(|_| unreadable(()))?;
                        let window_fresh = fresh && !reset_due(resets_at_unix, now);
                        let mut window_pace = pace::window_pace(&pace::PaceInput {
                            bounds,
                            points,
                            fresh: window_fresh,
                            complete,
                        });
                        if live
                            && window_fresh
                            && window_pace.state == pace::PaceState::OnPace
                            && let Some(minutes) =
                                window_duration_mins.and_then(|m| i64::try_from(m).ok())
                        {
                            let warnings = match &past_warnings {
                                Some(cached) => cached,
                                None => {
                                    let loaded = storage
                                        .past_window_warnings(&saved)
                                        .map_err(|_| unreadable(()))?;
                                    past_warnings.insert(loaded)
                                }
                            };
                            if warnings.as_ref().is_some_and(|set| {
                                set.contains(&WorkbenchWindow {
                                    limit_id: limit.limit_id.clone(),
                                    role: role.into(),
                                    minutes,
                                })
                            }) {
                                window_pace = window_pace.warned_by_history();
                            }
                        }
                        windows.push(Window {
                            limit_id: limit.limit_id.clone(),
                            limit_name: limit.limit_name.clone(),
                            role,
                            duration_mins: window_duration_mins,
                            used_percent,
                            remaining_percent: 100 - used_percent.min(100),
                            resets_at_utc: resets_at_unix.and_then(utc),
                            reset_state,
                            pace: Pace {
                                state: window_pace.state.as_str(),
                                even_pace_bp: window_pace.even_pace_bp,
                                rate_bp_per_hour: window_pace.rate_bp_per_hour,
                                projected_used_bp: window_pace.projected_used_bp,
                            },
                        });
                    }
                }
                let source = if profile.provider == ProfileProvider::Codex {
                    format!("codex app-server {}", saved.provider_version)
                } else {
                    format!("{} {}", profile.provider.as_str(), saved.provider_version)
                };
                Quota {
                    state,
                    status: view.audit.reading_status(),
                    source: Some(source),
                    observed_at_utc: Some(saved.commit.observed_at_utc.clone()),
                    audit: Some(view.audit),
                    windows,
                }
            }
        };
        if !options.limits.is_empty() && quota.windows.is_empty() {
            continue;
        }
        profiles.push(Profile {
            id: profile.id,
            label: profile.label,
            provider: profile.provider.as_str(),
            connection_state: connection(profile.connection_state),
            quota,
        });
    }
    let local = if !options.profiles.is_empty() || !options.limits.is_empty() {
        local_status::Local { scopes: Vec::new() }
    } else {
        let mut local = local_status::read(storage, now)?;
        if !options.local_tools.is_empty() {
            local
                .scopes
                .retain(|scope| options.local_tools.contains(scope.tool.as_str()));
        }
        local
    };
    Ok(Status {
        schema_version: SCHEMA_VERSION,
        command: "status",
        observed_at_utc: now.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
        presentation_mode: false,
        sign_in_active: false,
        profiles,
        local,
    })
}

/// Five-hour and Seven-day are the names that OU-QUOTA-005 and OU-QUOTA-006 give.
fn window_name(duration: Option<u64>) -> String {
    match duration {
        Some(300) => "Five-hour".into(),
        Some(10_080) => "Seven-day".into(),
        Some(minutes) if minutes % 1440 == 0 => format!("{}-day", minutes / 1440),
        Some(minutes) if minutes % 60 == 0 => format!("{}-hour", minutes / 60),
        Some(minutes) => format!("{minutes}-minute"),
        None => "Window".into(),
    }
}

fn short_name(duration: Option<u64>) -> String {
    match duration {
        Some(minutes) if minutes % 1440 == 0 => format!("{}d", minutes / 1440),
        Some(minutes) if minutes % 60 == 0 => format!("{}h", minutes / 60),
        Some(minutes) => format!("{minutes}m"),
        None => "?".into(),
    }
}

/// A reset time is not proof of a reset, so a past time says only that it passed.
fn reset_text(resets: Option<&str>, now: jiff::Timestamp) -> String {
    let Some(at) = resets.and_then(|r| r.parse::<jiff::Timestamp>().ok()) else {
        return "reset time Not available".into();
    };
    let seconds = at.as_second() - now.as_second();
    if seconds <= 0 {
        return "the expected reset time passed".into();
    }
    let (days, hours, minutes) = (
        seconds / 86_400,
        seconds % 86_400 / 3_600,
        seconds % 3_600 / 60,
    );
    if days > 0 {
        format!("resets in {days}d {hours}h")
    } else {
        format!("resets in {hours}h {minutes}m")
    }
}

/// A short count for one prompt line, cut to tenths with integers. JSON keeps every digit.
fn compact(value: u128) -> String {
    for (unit, suffix) in [(1_000_000_000, "B"), (1_000_000, "M"), (1_000, "K")] {
        if value >= unit {
            let tenths = value * 10 / unit;
            return format!("{}.{}{suffix}", tenths / 10, tenths % 10);
        }
    }
    value.to_string()
}

fn connection_detail(profile: &Profile) -> String {
    let label = match profile.connection_state {
        "authentication_required" => "Authentication required",
        "unauthorized" => "Unauthorized",
        "offline" => "Offline",
        "unsupported" => "Unsupported",
        "error" => "Error",
        _ => return String::new(),
    };
    let observed = profile.quota.observed_at_utc.as_deref().filter(|value| {
        !value.chars().any(char::is_control) && value.parse::<jiff::Timestamp>().is_ok()
    });
    match observed {
        Some(observed) => format!(" {label} (observed {observed})"),
        None => format!(" {label}"),
    }
}

fn text(status: &Status, now: jiff::Timestamp, options: &SurfaceOptions) -> String {
    let mut out = String::new();
    if status.profiles.is_empty() {
        out.push_str("No accounts\n");
    }
    let direction_word = match options.direction {
        Direction::Remaining => "left",
        Direction::Used => "used",
    };
    for profile in &status.profiles {
        out.push_str(&format!(
            "{}{}\n",
            profile.label,
            connection_detail(profile)
        ));
        if profile.quota.windows.is_empty() {
            out.push_str("  Quota Not available\n");
        }
        let freshness = match profile.quota.state {
            "stale" => "  Stale",
            "unknown" => "  Freshness unknown",
            _ => "",
        };
        for window in &profile.quota.windows {
            let reset = if window.reset_state == "due" {
                "the expected reset time passed".into()
            } else {
                reset_text(window.resets_at_utc.as_deref(), now)
            };
            let pace = (window.reset_state != "due")
                .then(|| pace_details(&window.pace, options))
                .flatten()
                .map(|details| format!(", {details}"))
                .unwrap_or_default();
            out.push_str(&format!(
                "  {:<10} {}% {direction_word}, {reset}{pace}{freshness}\n",
                window_name(window.duration_mins),
                display_percent(window, options.direction),
            ));
        }
    }
    out.push_str("This device\n");
    if status.local.scopes.is_empty() {
        out.push_str("  No saved local usage today\n");
    }
    for (index, scope) in status.local.scopes.iter().enumerate() {
        let total = scope
            .metrics
            .total_tokens
            .value
            .as_deref()
            .and_then(|v| v.parse().ok())
            .map(grouped)
            .unwrap_or_else(|| "Not available".into());
        let period = match (&scope.date, &scope.time_zone) {
            (Some(day), Some(zone)) => format!("{day}, {zone}"),
            _ => "Undated".into(),
        };
        out.push_str(&format!(
            "  {}: {total} tokens ({period})\n",
            scope_label(scope, index)
        ));
    }
    out
}

fn scope_label(scope: &local_status::LocalScope, index: usize) -> String {
    if scope.kind == "legacy" {
        format!("{} legacy {}", scope.name, index + 1)
    } else {
        scope.name.clone()
    }
}

fn line(status: &Status, options: &SurfaceOptions) -> String {
    let mut parts: Vec<String> = status
        .profiles
        .iter()
        .map(|profile| {
            if profile.quota.windows.is_empty() {
                return format!(
                    "{} Not available{}",
                    profile.label,
                    connection_detail(profile)
                );
            }
            let windows: Vec<String> = profile
                .quota
                .windows
                .iter()
                .map(|w| {
                    let base = format!(
                        "{} {}%",
                        short_name(w.duration_mins),
                        display_percent(w, options.direction)
                    );
                    if w.reset_state == "due" {
                        format!("{base} Reset time passed")
                    } else {
                        match pace_details(&w.pace, options) {
                            Some(details) => format!("{base} ({details})"),
                            None => base,
                        }
                    }
                })
                .collect();
            let freshness = match profile.quota.state {
                "stale" => " Stale",
                "unknown" => " Freshness unknown",
                _ => "",
            };
            format!(
                "{} {}{}{}",
                profile.label,
                windows.join(" "),
                freshness,
                connection_detail(profile)
            )
        })
        .collect();
    parts.extend(
        status
            .local
            .scopes
            .iter()
            .enumerate()
            .map(|(index, scope)| {
                let total = scope
                    .metrics
                    .total_tokens
                    .value
                    .as_deref()
                    .and_then(|v| v.parse().ok())
                    .map(compact)
                    .unwrap_or_else(|| "Not available".into());
                let period = scope
                    .time_zone
                    .as_ref()
                    .map(|z| format!("today ({z})"))
                    .unwrap_or_else(|| "undated".into());
                format!("{} {total} {period}", scope_label(scope, index))
            }),
    );
    if parts.is_empty() {
        return "OpenUsage no data\n".into();
    }
    format!("{}\n", parts.join(" | "))
}

pub fn status(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(STATUS_HELP.to_string());
    }
    let options = parse_surface_options(args, true, false)?;
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    let mut status = snapshot(&open(env)?, now, &options)?;
    apply_presentation_mode(&mut status, env);
    status.sign_in_active = env
        .workspace
        .as_deref()
        .is_some_and(openusage_storage::sign_in::sign_in_active);
    Ok(if options.json {
        format!(
            "{}\n",
            serde_json::to_string_pretty(&status).unwrap_or_default()
        )
    } else {
        text(&status, now, &options)
    })
}

pub fn statusline(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(STATUSLINE_HELP.to_string());
    }
    let options = parse_surface_options(args, false, false)?;
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    match open(env) {
        Ok(storage) => {
            let mut status = snapshot(&storage, now, &options)?;
            apply_presentation_mode(&mut status, env);
            Ok(line(&status, &options))
        }
        // A prompt line stays one short line for each state.
        Err(error) if error.code == "locked" => Err(CliError {
            message: "OpenUsage locked".into(),
            ..error
        }),
        Err(error) if error.code == "no_workspace" => Err(CliError {
            message: "OpenUsage no data".into(),
            ..error
        }),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    mod evidence_fixture {
        use openusage_storage as storage;
        include!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/support/reading_evidence.rs"
        ));
    }
    use super::*;
    use openusage_storage::{
        ActivitySourceKind, LogConsent, ProfileBinding, ProfileBindingInput,
        ProfileIdentityEvidence, QuotaLimit, QuotaReading,
    };

    const KEY: [u8; 32] = [71; 32];

    fn env(workspace: &std::path::Path, key: Result<Option<[u8; 32]>, VaultError>) -> Env {
        Env {
            workspace: Some(workspace.to_path_buf()),
            key: Box::new(move || key.map(|k| k.map(zeroize::Zeroizing::new))),
            now: Some("2026-11-08T10:00:00Z".parse().unwrap()),
            ..Env::for_tests()
        }
    }

    fn private(dir: &std::path::Path) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let workspace = dir.join("workspace");
        std::fs::create_dir(&workspace).unwrap();
        std::fs::set_permissions(&workspace, std::fs::Permissions::from_mode(0o700)).unwrap();
        workspace
    }

    fn quota_workspace(observed: &str) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let workspace = private(dir.path());
        let mut storage = Storage::create(&workspace.join("openusage.db"), &KEY).unwrap();
        let binding = ProfileBinding {
            profile_id: "00000001-0000-4000-8000-000000000000".into(),
            home_reference: "00000002-0000-4000-8000-000000000000".into(),
            binding_id: "00000003-0000-4000-8000-000000000000".into(),
        };
        storage
            .create_profile(
                &binding.profile_id,
                "Synthetic quota",
                &binding.home_reference,
            )
            .unwrap();
        storage
            .record_profile_connection(
                &binding.profile_id,
                &binding.home_reference,
                ProfileConnectionState::Connected,
            )
            .unwrap();
        let evidence = ProfileIdentityEvidence {
            email: "quota@example.invalid".into(),
            plan: None,
        };
        let association = ProfileBindingInput {
            profile_id: binding.profile_id.clone(),
            expected_home_reference: binding.home_reference.clone(),
            expected_previous_binding_id: None,
            new_binding_id: binding.binding_id.clone(),
            evidence: evidence.clone(),
            observed_at_utc: observed.into(),
        };
        storage
            .accept_quota(
                evidence_fixture::quota(QuotaReading {
                    run_id: "00000004-0000-4000-8000-000000000000".into(),
                    binding,
                    identity_evidence: evidence,
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    started_at_utc: observed.into(),
                    observed_at_utc: observed.into(),
                    completed_at_utc: observed.into(),
                    limits: vec![QuotaLimit {
                        limit_id: "codex".into(),
                        limit_name: Some("Synthetic limit".into()),
                        primary: Some(QuotaWindow {
                            used_percent: 37,
                            window_duration_mins: Some(300),
                            resets_at_unix: Some(0),
                        }),
                        secondary: Some(QuotaWindow {
                            used_percent: 100,
                            window_duration_mins: Some(10_080),
                            resets_at_unix: None,
                        }),
                        reached_type: None,
                        monthly_credit_limit: None,
                        spend_control_reached: None,
                    }],
                    available_reset_credits: None,
                    reset_credit_details: None,
                    evidence: None,
                }),
                Some(association),
            )
            .unwrap();
        drop(storage);
        (dir, workspace)
    }

    fn command(workspace: &std::path::Path, now: &str, args: &[&str]) -> String {
        let mut env = env(workspace, Ok(Some(KEY)));
        env.now = Some(now.parse().unwrap());
        let mut prompt = Vec::new();
        let (result, _) = crate::run(
            &args.iter().map(|arg| (*arg).into()).collect::<Vec<_>>(),
            &env,
            &mut std::io::empty(),
            &mut prompt,
        );
        assert!(prompt.is_empty());
        result.unwrap()
    }

    #[test]
    fn future_quota_commands_keep_values_with_unknown_freshness_without_writes() {
        let (_dir, workspace) = quota_workspace("2026-11-08T10:00:00.500Z");
        let database = workspace.join("openusage.db");
        let before = std::fs::read(&database).unwrap();
        let now = "2026-11-08T10:00:00.000Z";
        let json: serde_json::Value =
            serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
        assert_eq!(json["schemaVersion"], 2);
        assert_eq!(json["command"], "status");
        assert_eq!(json["observedAtUtc"], now);
        assert_eq!(
            json["profiles"][0]["quota"],
            serde_json::json!({
                "state": "unknown",
                "status": "official",
                "source": "codex app-server 0.163.0",
                "observedAtUtc": "2026-11-08T10:00:00.500Z",
                "audit": {"availability": "complete", "readingStatus": "official", "sourceLevel": "official"},
                "windows": [
                    {
                        "limitId": "codex", "limitName": "Synthetic limit", "role": "primary",
                        "durationMins": 300, "usedPercent": 37, "remainingPercent": 63,
                        "resetsAtUtc": "1970-01-01T00:00:00Z",
                        "resetState": "due",
                        "pace": {"state": "not_available", "evenPaceBp": null, "rateBpPerHour": null, "projectedUsedBp": null}
                    },
                    {
                        "limitId": "codex", "limitName": "Synthetic limit", "role": "secondary",
                        "durationMins": 10080, "usedPercent": 100, "remainingPercent": 0,
                        "resetsAtUtc": null,
                        "resetState": "expected",
                        "pace": {"state": "not_available", "evenPaceBp": null, "rateBpPerHour": null, "projectedUsedBp": null}
                    }
                ]
            })
        );
        let text = "Synthetic quota\n  Five-hour  63% left, the expected reset time passed  Freshness unknown\n  Seven-day  0% left, reset time Not available  Freshness unknown\nThis device\n  No saved local usage today\n";
        assert_eq!(command(&workspace, now, &["status"]), text);
        assert_eq!(command(&workspace, now, &[]), text);
        assert_eq!(
            command(&workspace, now, &["statusline"]),
            "Synthetic quota 5h 63% Reset time passed 7d 0% Freshness unknown\n"
        );
        assert_eq!(std::fs::read(&database).unwrap(), before);
        assert_eq!(std::fs::read_dir(&workspace).unwrap().count(), 1);
    }

    #[test]
    fn quota_commands_use_precise_ten_minute_boundary() {
        let (_dir, workspace) = quota_workspace("2026-11-08T10:00:00.500Z");
        for (now, state, mark) in [
            (
                "2026-11-08T10:00:00.499999999Z",
                "unknown",
                " Freshness unknown",
            ),
            ("2026-11-08T10:00:00.500Z", "current", ""),
            ("2026-11-08T10:00:00.500000001Z", "current", ""),
            ("2026-11-08T10:10:00.499999999Z", "current", ""),
            ("2026-11-08T10:10:00.500Z", "stale", " Stale"),
            ("2026-11-08T10:10:00.500000001Z", "stale", " Stale"),
            ("2026-11-08T10:10:01.000Z", "stale", " Stale"),
        ] {
            let json: serde_json::Value =
                serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
            assert_eq!(json["profiles"][0]["quota"]["state"], state, "{now}");
            assert_eq!(
                json["profiles"][0]["quota"]["observedAtUtc"],
                "2026-11-08T10:00:00.500Z"
            );
            assert_eq!(
                command(&workspace, now, &["statusline"]),
                format!("Synthetic quota 5h 63% Reset time passed 7d 0%{mark}\n"),
                "{now}"
            );
            let text_mark = if mark.is_empty() {
                String::new()
            } else {
                format!(" {mark}")
            };
            assert_eq!(
                command(&workspace, now, &["status"]),
                format!(
                    "Synthetic quota\n  Five-hour  63% left, the expected reset time passed{text_mark}\n  Seven-day  0% left, reset time Not available{text_mark}\nThis device\n  No saved local usage today\n"
                ),
                "{now}"
            );
        }
    }

    #[test]
    fn offline_commands_show_connection_and_last_observation_without_writes() {
        let (_dir, workspace) = quota_workspace("2026-11-08T10:00:00.500Z");
        let now = "2026-11-08T10:01:00.500Z";
        let before: serde_json::Value =
            serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
        assert_eq!(before["profiles"][0]["connectionState"], "connected");
        assert_eq!(before["profiles"][0]["quota"]["state"], "current");
        let database = workspace.join("openusage.db");
        let mut storage = Storage::open(&database, &KEY).unwrap();
        storage
            .record_profile_connection(
                "00000001-0000-4000-8000-000000000000",
                "00000002-0000-4000-8000-000000000000",
                ProfileConnectionState::Offline,
            )
            .unwrap();
        drop(storage);
        let saved = std::fs::read(&database).unwrap();
        let after: serde_json::Value =
            serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
        assert_eq!(after["profiles"][0]["connectionState"], "offline");
        // OU-DATA-024, OU-STATE-009: offline overrides Current -> Stale regardless of age.
        let mut expected_quota = before["profiles"][0]["quota"].clone();
        expected_quota["state"] = serde_json::json!("stale");
        assert_eq!(after["profiles"][0]["quota"], expected_quota);
        let text = "Synthetic quota Offline (observed 2026-11-08T10:00:00.500Z)\n  Five-hour  63% left, the expected reset time passed  Stale\n  Seven-day  0% left, reset time Not available  Stale\nThis device\n  No saved local usage today\n";
        assert_eq!(command(&workspace, now, &["status"]), text);
        assert_eq!(command(&workspace, now, &[]), text);
        assert_eq!(
            command(&workspace, now, &["statusline"]),
            "Synthetic quota 5h 63% Reset time passed 7d 0% Stale Offline (observed 2026-11-08T10:00:00.500Z)\n"
        );
        assert_eq!(std::fs::read(&database).unwrap(), saved);
        assert_eq!(std::fs::read_dir(&workspace).unwrap().count(), 1);
    }

    #[test]
    fn connection_failures_remain_visible_with_saved_quota() {
        let (_dir, workspace) = quota_workspace("2026-11-08T10:00:00.500Z");
        let now = "2026-11-08T10:01:00.500Z";
        let database = workspace.join("openusage.db");
        let before: serde_json::Value =
            serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
        for (state, wire, label) in [
            (
                ProfileConnectionState::AuthenticationRequired,
                "authentication_required",
                "Authentication required",
            ),
            (
                ProfileConnectionState::Unauthorized,
                "unauthorized",
                "Unauthorized",
            ),
            (
                ProfileConnectionState::Unsupported,
                "unsupported",
                "Unsupported",
            ),
            (ProfileConnectionState::Error, "error", "Error"),
        ] {
            let mut storage = Storage::open(&database, &KEY).unwrap();
            storage
                .record_profile_connection(
                    "00000001-0000-4000-8000-000000000000",
                    "00000002-0000-4000-8000-000000000000",
                    state,
                )
                .unwrap();
            drop(storage);
            let saved = std::fs::read(&database).unwrap();
            let after: serde_json::Value =
                serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
            assert_eq!(after["profiles"][0]["connectionState"], wire);
            assert_eq!(
                after["profiles"][0]["quota"],
                before["profiles"][0]["quota"]
            );
            assert_eq!(
                command(&workspace, now, &["status"]),
                format!(
                    "Synthetic quota {label} (observed 2026-11-08T10:00:00.500Z)\n  Five-hour  63% left, the expected reset time passed\n  Seven-day  0% left, reset time Not available\nThis device\n  No saved local usage today\n"
                )
            );
            assert_eq!(
                command(&workspace, now, &["statusline"]),
                format!(
                    "Synthetic quota 5h 63% Reset time passed 7d 0% {label} (observed 2026-11-08T10:00:00.500Z)\n"
                )
            );
            assert_eq!(std::fs::read(&database).unwrap(), saved);
            assert_eq!(std::fs::read_dir(&workspace).unwrap().count(), 1);
        }
    }

    #[test]
    fn connection_marks_keep_clock_freshness_and_missing_quota_separate() {
        let (_dir, workspace) = quota_workspace("2026-11-08T10:00:00.500Z");
        let database = workspace.join("openusage.db");
        let mut storage = Storage::open(&database, &KEY).unwrap();
        storage
            .record_profile_connection(
                "00000001-0000-4000-8000-000000000000",
                "00000002-0000-4000-8000-000000000000",
                ProfileConnectionState::Offline,
            )
            .unwrap();
        drop(storage);
        let saved = std::fs::read(&database).unwrap();
        for (now, state, mark) in [
            ("2026-11-08T10:00:00.499Z", "unknown", " Freshness unknown"),
            ("2026-11-08T10:10:00.500Z", "stale", " Stale"),
        ] {
            let json: serde_json::Value =
                serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
            assert_eq!(json["profiles"][0]["connectionState"], "offline");
            assert_eq!(json["profiles"][0]["quota"]["state"], state);
            assert_eq!(
                command(&workspace, now, &["statusline"]),
                format!(
                    "Synthetic quota 5h 63% Reset time passed 7d 0%{mark} Offline (observed 2026-11-08T10:00:00.500Z)\n"
                )
            );
            let text = command(&workspace, now, &["status"]);
            assert!(
                text.starts_with("Synthetic quota Offline (observed 2026-11-08T10:00:00.500Z)\n")
            );
            assert_eq!(text.matches(mark.trim_start()).count(), 2);
        }
        assert_eq!(std::fs::read(&database).unwrap(), saved);
        assert_eq!(std::fs::read_dir(&workspace).unwrap().count(), 1);

        let empty = tempfile::tempdir().unwrap();
        let workspace = private(empty.path());
        let database = workspace.join("openusage.db");
        let mut storage = Storage::create(&database, &KEY).unwrap();
        storage
            .create_profile(
                "00000005-0000-4000-8000-000000000000",
                "Empty profile",
                "00000006-0000-4000-8000-000000000000",
            )
            .unwrap();
        drop(storage);
        let saved = std::fs::read(&database).unwrap();
        let now = "2026-11-08T10:01:00.500Z";
        let json: serde_json::Value =
            serde_json::from_str(&command(&workspace, now, &["status", "--json"])).unwrap();
        assert_eq!(
            json["profiles"][0]["connectionState"],
            "authentication_required"
        );
        assert_eq!(json["profiles"][0]["quota"]["state"], "not_available");
        assert_eq!(
            json["profiles"][0]["quota"]["observedAtUtc"],
            serde_json::Value::Null
        );
        assert_eq!(
            json["profiles"][0]["quota"]["windows"],
            serde_json::json!([])
        );
        assert_eq!(
            command(&workspace, now, &["status"]),
            "Empty profile Authentication required\n  Quota Not available\nThis device\n  No saved local usage today\n"
        );
        assert_eq!(
            command(&workspace, now, &["statusline"]),
            "Empty profile Not available Authentication required\n"
        );
        assert_eq!(std::fs::read(&database).unwrap(), saved);
        assert_eq!(std::fs::read_dir(&workspace).unwrap().count(), 1);
    }

    #[test]
    fn saved_data_prints_exact_values_and_never_prompts() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = private(dir.path());
        // No workspace and a locked key store give their own codes and exit codes.
        assert_eq!(
            status(&[], &env(&workspace, Ok(Some(KEY))))
                .unwrap_err()
                .exit,
            8
        );
        let mut storage = Storage::create(&workspace.join("openusage.db"), &KEY).unwrap();
        let source = storage
            .set_log_source(
                "claude",
                "/home/synthetic/.claude",
                LogConsent::Granted,
                "2026-11-08T08:00:00.000Z",
            )
            .unwrap();
        storage
            .save_local_usage_scan(&openusage_storage::LocalUsageScan {
                log_source_ids: &[source.id],
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: "2026-11-08T09:00:00.000Z",
                rows: &[openusage_storage::LocalUsageRow {
                    local_date: "2026-11-08".into(),
                    tool: "claude".into(),
                    model: "claude-sonnet-4".into(),
                    input_tokens: 1_200_000,
                    output_tokens: 34_567,
                    cache_write_tokens: 0,
                    cache_read_tokens: 0,
                    total_tokens: 1_234_567,
                    estimated_value_usd_micros: None,
                }],
            })
            .unwrap();
        drop(storage);
        let locked_store = status(&[], &env(&workspace, Err(VaultError::Unavailable))).unwrap_err();
        assert_eq!((locked_store.code, locked_store.exit), ("locked", 7));
        assert_eq!(
            statusline(&[], &env(&workspace, Ok(None)))
                .unwrap_err()
                .message,
            "OpenUsage locked"
        );
        // With the key, the saved data prints, and no account means No accounts, not zero.
        let text = status(&[], &env(&workspace, Ok(Some(KEY)))).unwrap();
        assert_eq!(
            text,
            "No accounts\nThis device\n  Claude Code legacy 1: 1,234,567 tokens (2026-11-08, UTC)\n"
        );
        let json: serde_json::Value = serde_json::from_str(
            &status(&["--json".into()], &env(&workspace, Ok(Some(KEY)))).unwrap(),
        )
        .unwrap();
        assert_eq!(json["schemaVersion"], 2);
        assert_eq!(
            json["local"]["scopes"][0]["metrics"]["totalTokens"]["value"],
            "1234567"
        );
        assert_eq!(
            json["local"]["scopes"][0]["metrics"]["estimatedValueUsdMicros"]["value"],
            serde_json::Value::Null
        );
        assert_eq!(
            statusline(&[], &env(&workspace, Ok(Some(KEY)))).unwrap(),
            "Claude Code legacy 1 1.2M today (UTC)\n"
        );
        // A key file workspace opens without the OS key store. A damaged key file is Locked.
        let key_file = workspace.join(openusage_keys::KEY_FILE);
        std::fs::write(&key_file, KEY).unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&key_file, std::fs::Permissions::from_mode(0o600)).unwrap();
        let mut file_env = env(&workspace, Ok(None));
        file_env.key = Box::new(|| panic!("A file-key workspace must not contact the key store"));
        assert_eq!(
            statusline(&[], &file_env).unwrap(),
            "Claude Code legacy 1 1.2M today (UTC)\n"
        );
        std::fs::set_permissions(&key_file, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(statusline(&[], &file_env).unwrap_err().exit, 7);
        std::fs::set_permissions(&key_file, std::fs::Permissions::from_mode(0o600)).unwrap();
        std::fs::write(&key_file, "synthetic").unwrap();
        assert_eq!(
            statusline(&[], &env(&workspace, Ok(Some(KEY))))
                .unwrap_err()
                .exit,
            7
        );
        std::fs::remove_file(&key_file).unwrap();
        std::os::unix::fs::symlink("absent", &key_file).unwrap();
        assert_eq!(statusline(&[], &file_env).unwrap_err().exit, 7);
        std::fs::remove_file(&key_file).unwrap();
        // An old password workspace is Locked, because the CLI never prompts.
        std::fs::write(workspace.join("database-key.v1"), "synthetic").unwrap();
        assert_eq!(
            statusline(&[], &env(&workspace, Ok(Some(KEY))))
                .unwrap_err()
                .exit,
            7
        );
        assert_eq!(
            status(&["--loud".into()], &env(&workspace, Ok(Some(KEY))))
                .unwrap_err()
                .code,
            "usage"
        );
    }

    #[test]
    fn windows_and_reset_times_use_their_names_and_never_claim_a_reset() {
        let now: jiff::Timestamp = "2026-11-08T10:00:00Z".parse().unwrap();
        assert_eq!(window_name(Some(300)), "Five-hour");
        assert_eq!(window_name(Some(10_080)), "Seven-day");
        assert_eq!(window_name(Some(90)), "90-minute");
        assert_eq!(short_name(Some(300)), "5h");
        assert_eq!(short_name(Some(10_080)), "7d");
        assert_eq!(
            reset_text(Some("2026-11-08T12:13:00Z"), now),
            "resets in 2h 13m"
        );
        assert_eq!(
            reset_text(Some("2026-11-12T13:00:00Z"), now),
            "resets in 4d 3h"
        );
        assert_eq!(
            reset_text(Some("2026-11-08T09:00:00Z"), now),
            "the expected reset time passed"
        );
        assert_eq!(reset_text(None, now), "reset time Not available");
        assert_eq!(compact(1_234_567), "1.2M");
        assert_eq!(compact(999), "999");
    }
}
