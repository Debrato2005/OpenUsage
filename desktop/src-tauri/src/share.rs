//! Share images made on this device with no network (OU-SHARE-001 to OU-SHARE-006).
//! Rust builds each image as SVG from saved local totals. The renderer draws that SVG as PNG,
//! and Rust checks the PNG before it saves it. Saving is always an explicit action.
use crate::workspace::CommandError;
use crate::{WorkspaceService, arguments, readings_export};
use base64::Engine;
use jiff::{Span, civil::Date};
use portrait::{Artwork, Customization, Palette};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fmt::Write;
use tauri::{AppHandle, Manager, State};

mod portrait;

const REPOSITORY: &str = "github.com/Debrato2005/OpenUsage";
/// The renderer draws PNG at twice the SVG size.
const PNG_SCALE: u32 = 2;
const MAX_PNG_BYTES: usize = 8 * 1024 * 1024;
const MAX_PNG_BASE64_LEN: usize = MAX_PNG_BYTES.div_ceil(3) * 4;
const PREVIEW_CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(15);

struct PreviewCache {
    scope: Option<String>,
    range: ShareRange,
    cached_at: std::time::Instant,
    stats: Stats,
    details: ShareDetails,
    tools_empty: bool,
}

fn preview_cache() -> &'static std::sync::Mutex<Option<PreviewCache>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<Option<PreviewCache>>> =
        std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(None))
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Kind {
    Fingerprint,
    Wrapped,
    Heatmap,
    /// A README badge. It is SVG only, because a README shows SVG (OU-SHARE-006).
    Badge,
}
impl Kind {
    /// The fixed size of a PNG-capable image. A badge sets its own width from its text.
    fn size(self) -> (u32, u32) {
        match self {
            Kind::Fingerprint => (960, 960),
            Kind::Wrapped => (1200, 630),
            Kind::Heatmap => (1000, 230),
            Kind::Badge => (0, 20),
        }
    }
    fn prefix(self) -> &'static str {
        match self {
            Kind::Fingerprint => "openusage-fingerprint-",
            Kind::Wrapped => "openusage-wrapped-",
            Kind::Heatmap => "openusage-heatmap-",
            Kind::Badge => "openusage-badge-",
        }
    }
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Format {
    Svg,
    Png,
}

#[derive(Default, Deserialize, Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ShareRange {
    #[default]
    #[serde(rename = "year")]
    Year,
    #[serde(rename = "7d")]
    SevenDays,
    #[serde(rename = "30d")]
    ThirtyDays,
    #[serde(rename = "90d")]
    NinetyDays,
    #[serde(rename = "month")]
    Month,
}

impl ShareRange {
    pub(crate) fn dates(self, today: Date) -> Result<(Date, Date), CommandError> {
        let start = match self {
            Self::Month => today.first_of_month(),
            other => today
                .checked_sub(Span::new().days(match other {
                    Self::Year => 364,
                    Self::SevenDays => 6,
                    Self::ThirtyDays => 29,
                    Self::NinetyDays => 89,
                    Self::Month => unreachable!(),
                }))
                .map_err(|_| CommandError::InvalidArguments)?,
        };
        Ok((start, today))
    }
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Layout {
    Portrait,
}

impl Layout {
    fn size(layout: Option<Self>, kind: Kind) -> (u32, u32) {
        if layout == Some(Self::Portrait) {
            (540, 960)
        } else {
            kind.size()
        }
    }
}

// Only omission selects the default. A present null, object or unknown name is invalid.
fn read_style<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Artwork>, D::Error> {
    match String::deserialize(input)?.as_str() {
        "orbit" => Ok(Some(Artwork::Orbit)),
        "signal" => Ok(Some(Artwork::Signal)),
        "grid" => Ok(Some(Artwork::Grid)),
        _ => Err(serde::de::Error::custom("invalid portrait style")),
    }
}

fn read_palette<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Palette>, D::Error> {
    match String::deserialize(input)?.as_str() {
        "original" => Ok(Some(Palette::Original)),
        "cool" => Ok(Some(Palette::Cool)),
        "warm" => Ok(Some(Palette::Warm)),
        _ => Err(serde::de::Error::custom("invalid portrait palette")),
    }
}

fn read_toggle<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<bool>, D::Error> {
    bool::deserialize(input).map(Some)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Portrait {
    style: Artwork,
    customization: Customization,
}

// Resolve both preview and save before opening the workspace or processing a PNG.
fn portrait_options(
    kind: Kind,
    layout: Option<Layout>,
    style: Option<Artwork>,
    palette: Option<Palette>,
    show_tokens: Option<bool>,
    show_streak: Option<bool>,
) -> Result<Option<Portrait>, CommandError> {
    if kind == Kind::Wrapped && layout == Some(Layout::Portrait) {
        let defaults = Customization::default();
        return Ok(Some(Portrait {
            style: style.unwrap_or(Artwork::Orbit),
            customization: Customization {
                palette: palette.unwrap_or(defaults.palette),
                show_tokens: show_tokens.unwrap_or(defaults.show_tokens),
                show_streak: show_streak.unwrap_or(defaults.show_streak),
            },
        }));
    }
    if layout.is_some()
        || style.is_some()
        || palette.is_some()
        || show_tokens.is_some()
        || show_streak.is_some()
    {
        return Err(CommandError::InvalidArguments);
    }
    Ok(None)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadArgs {
    kind: Kind,
    branding: bool,
    layout: Option<Layout>,
    #[serde(default, deserialize_with = "read_style")]
    style: Option<Artwork>,
    #[serde(default, deserialize_with = "read_palette")]
    palette: Option<Palette>,
    #[serde(default, deserialize_with = "read_toggle")]
    show_tokens: Option<bool>,
    #[serde(default, deserialize_with = "read_toggle")]
    show_streak: Option<bool>,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    range: ShareRange,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    kind: Kind,
    branding: bool,
    layout: Option<Layout>,
    #[serde(default, deserialize_with = "read_style")]
    style: Option<Artwork>,
    #[serde(default, deserialize_with = "read_palette")]
    palette: Option<Palette>,
    #[serde(default, deserialize_with = "read_toggle")]
    show_tokens: Option<bool>,
    #[serde(default, deserialize_with = "read_toggle")]
    show_streak: Option<bool>,
    preview_fingerprint: Option<String>,
    format: Format,
    /// Base64 PNG bytes that the renderer drew from this image. Only with the PNG format.
    png: Option<String>,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    range: ShareRange,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ShareImage {
    svg: String,
    width: u32,
    height: u32,
    /// A plain description of the image for its alternative text.
    summary: String,
    details: Option<ShareDetails>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview_fingerprint: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ShareDetails {
    range: ShareRange,
    start_date: String,
    end_date: String,
    time_zone: String,
    total_tokens: Option<String>,
    estimated_value_usd_micros: Option<String>,
    estimated_value_display: Option<String>,
    estimate_complete: bool,
    active_days: Option<usize>,
    saved_days: usize,
    missing_days: usize,
    missing_components: Vec<&'static str>,
    logs_gone: bool,
    pricing_basis: &'static str,
    source_scope: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ShareReceipt {
    file_name: String,
    directory: String,
    format: &'static str,
    byte_count: String,
}

/// Exact statistics for the dates `start..=end` from saved local days only.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Stats {
    bands: BTreeMap<String, BTreeMap<(u8, u8), u128>>,
    start: String,
    end: String,
    days: Vec<(String, Option<u128>)>,
    total: u128,
    total_available: bool,
    active_days: Option<usize>,
    longest_streak: Option<usize>,
    busiest: Option<(String, u128)>,
    tools: Vec<(String, u128)>,
    estimate: Option<u128>,
    estimate_complete: bool,
    missing_components: Vec<&'static str>,
}

fn stats(view: &crate::local_usage::LocalUsageView) -> Result<Stats, CommandError> {
    if !view.available || !view.dated {
        return Err(CommandError::InvalidArguments);
    }
    let number = |value: &str| {
        value
            .parse::<u128>()
            .map_err(|_| CommandError::StorageUnavailable)
    };
    let mut by_day: BTreeMap<String, u128> = BTreeMap::new();
    let mut bands = BTreeMap::<String, BTreeMap<(u8, u8), u128>>::new();
    for bucket in &view.buckets {
        let tokens = number(&bucket.total_tokens)?;
        let sum = by_day.entry(bucket.start_date.clone()).or_default();
        *sum = sum
            .checked_add(tokens)
            .ok_or(CommandError::StorageUnavailable)?;
        let color = openusage_locallogs::tools::tool(&bucket.tool)
            .map_or((255, 255), |t| (t.order, t.tint));
        *bands
            .entry(bucket.start_date.clone())
            .or_default()
            .entry(color)
            .or_default() += tokens;
    }
    let start = view
        .start_date
        .parse::<Date>()
        .map_err(|_| CommandError::StorageUnavailable)?;
    let end = view
        .end_date
        .parse::<Date>()
        .map_err(|_| CommandError::StorageUnavailable)?;
    let mut cursor = start;
    let mut days = Vec::new();
    while cursor <= end {
        let key = cursor.to_string();
        days.push((key.clone(), by_day.get(&key).copied()));
        cursor = cursor
            .checked_add(Span::new().days(1))
            .map_err(|_| CommandError::StorageUnavailable)?;
    }
    let mut tools = Vec::new();
    let mut priced = None;
    let mut complete = !view.tools.is_empty();
    let mut missing_components = Vec::new();
    for (name, missing) in [
        (
            "inputTokens",
            view.tools.iter().any(|t| t.input_tokens.is_none()),
        ),
        (
            "outputTokens",
            view.tools.iter().any(|t| t.output_tokens.is_none()),
        ),
        (
            "cacheReadTokens",
            view.tools.iter().any(|t| t.cache_read_tokens.is_none()),
        ),
        (
            "cacheWriteTokens",
            view.tools.iter().any(|t| t.cache_write_tokens.is_none()),
        ),
        (
            "reasoningTokens",
            view.tools.iter().any(|t| t.reasoning_tokens.is_none()),
        ),
    ] {
        if missing {
            missing_components.push(name);
        }
    }
    for tool in &view.tools {
        tools.push((tool.tool.clone(), number(&tool.total_tokens)?));
        if let Some(value) = &tool.estimated_value_usd_micros {
            priced = Some(priced.unwrap_or(0) + number(value)?);
        }
        complete &= tool.estimate_complete;
    }
    tools.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let total = tools.iter().map(|(_, n)| n).sum();
    Ok(Stats {
        bands,
        start: view.start_date.clone(),
        end: view.end_date.clone(),
        days,
        total,
        total_available: !view.tools.is_empty(),
        active_days: (!by_day.is_empty()).then_some(view.active_days).flatten(),
        longest_streak: (!by_day.is_empty())
            .then_some(view.longest_streak_days)
            .flatten(),
        busiest: view
            .busiest_day
            .as_ref()
            .map(|d| Ok((d.date.clone(), number(&d.total_tokens)?)))
            .transpose()?,
        tools,
        estimate: priced,
        estimate_complete: complete,
        missing_components,
    })
}

fn details(
    view: &crate::local_usage::LocalUsageView,
    stats: &Stats,
    range: ShareRange,
) -> ShareDetails {
    let saved_days = stats
        .days
        .iter()
        .filter(|(_, total)| total.is_some())
        .count();
    ShareDetails {
        range,
        start_date: stats.start.clone(),
        end_date: stats.end.clone(),
        time_zone: view.time_zone.clone(),
        total_tokens: stats.total_available.then(|| stats.total.to_string()),
        estimated_value_usd_micros: stats.estimate.map(|n| n.to_string()),
        estimated_value_display: stats.estimate.map(dollars),
        estimate_complete: stats.estimate_complete,
        active_days: stats.active_days,
        saved_days,
        missing_days: stats.days.len() - saved_days,
        missing_components: stats.missing_components.clone(),
        logs_gone: view.tools.iter().any(|tool| tool.logs_gone),
        pricing_basis: "Stored scanner estimates at public API prices",
        source_scope: if view.scope == "combined" {
            "Accepted local history on this device"
        } else {
            "Selected accepted local history"
        },
    }
}

fn grouped(value: u128) -> String {
    let digits = value.to_string();
    let mut out = String::new();
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// A short count using the shared formatter in `portrait`.
fn compact(value: u128) -> String {
    portrait::compact(value, false)
}

fn dollars(micros: u128) -> String {
    let cents = (micros + 5_000) / 10_000;
    format!("${}.{:02}", grouped(cents / 100), cents % 100)
}

/// Log text never becomes markup (OU-SEC-021): every string is escaped.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn tool_name(tool: &str) -> &str {
    match tool {
        "claude" => "Claude Code",
        "codex" => "Codex",
        other => other,
    }
}

fn tool_color(tool: &str) -> &'static str {
    match tool {
        "claude" => "#f0701e",
        "codex" => "#1ea56a",
        _ => "#7c6cf2",
    }
}

const FONT: &str = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const INK: &str = "#f3f4f6";
const MUTED: &str = "#9aa3af";
const BACKGROUND: &str = "#101216";
const PANEL: &str = "#1a1d23";

fn wrapped(stats: &Stats, branding: bool) -> String {
    let (width, height) = Kind::Wrapped.size();
    let mut svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{height}\" viewBox=\"0 0 {width} {height}\" font-family=\"{FONT}\">\
         <rect width=\"{width}\" height=\"{height}\" rx=\"32\" fill=\"{BACKGROUND}\"/>\
         <text x=\"64\" y=\"92\" font-size=\"28\" fill=\"{MUTED}\">Local AI coding usage, {} to {}</text>",
        escape(&stats.start),
        escape(&stats.end)
    );
    let _ = write!(
        svg,
        "<text x=\"64\" y=\"222\" font-size=\"128\" font-weight=\"700\" fill=\"{INK}\">{}</text>\
         <text x=\"64\" y=\"266\" font-size=\"28\" fill=\"{MUTED}\">{}</text>",
        if stats.total_available {
            compact(stats.total)
        } else {
            "Not available".into()
        },
        if stats.total_available {
            format!("{} tokens", grouped(stats.total))
        } else {
            "Tokens".into()
        }
    );
    let busiest = stats
        .busiest
        .as_ref()
        .map_or("Not available".to_string(), |(date, total)| {
            format!("{date}, {}", compact(*total))
        });
    let saved = stats
        .days
        .iter()
        .filter(|(_, value)| value.is_some())
        .count();
    let tiles = [
        (
            "Active days",
            stats
                .active_days
                .map_or("Not available".into(), |n| n.to_string()),
        ),
        (
            "Longest streak",
            stats
                .longest_streak
                .map_or("Not available".into(), |n| format!("{n} days")),
        ),
        ("Busiest day", busiest),
        ("Saved days", format!("{saved} / {}", stats.days.len())),
    ];
    for (index, (label, value)) in tiles.iter().enumerate() {
        let x = 64 + index as u32 * 272;
        // A long value gets a smaller size, and past 20 characters it ends with an ellipsis.
        let shown: String = if value.chars().count() > 20 {
            value.chars().take(19).chain(['…']).collect()
        } else {
            value.clone()
        };
        let _ = write!(
            svg,
            "<rect x=\"{x}\" y=\"312\" width=\"256\" height=\"112\" rx=\"20\" fill=\"{PANEL}\"/>\
             <text x=\"{}\" y=\"352\" font-size=\"20\" fill=\"{MUTED}\">{label}</text>\
             <text x=\"{}\" y=\"396\" font-size=\"{}\" font-weight=\"600\" fill=\"{INK}\">{}</text>",
            x + 20,
            x + 20,
            if shown.chars().count() > 13 { 19 } else { 30 },
            escape(&shown)
        );
    }
    // One stacked bar of tools. Tools stay separate, so the bar shows shares, not a sum label.
    let mut x = 64u128;
    let span = 1072u128;
    for (tool, total) in &stats.tools {
        let width = (span * total)
            .checked_div(stats.total)
            .map_or(0, |w| w.max(4));
        let _ = write!(
            svg,
            "<rect x=\"{x}\" y=\"456\" width=\"{width}\" height=\"18\" rx=\"9\" fill=\"{}\"/>",
            tool_color(tool)
        );
        x += width;
    }
    for (index, (tool, total)) in stats.tools.iter().take(3).enumerate() {
        let x = 64 + index as u32 * 300;
        let _ = write!(
            svg,
            "<circle cx=\"{}\" cy=\"508\" r=\"7\" fill=\"{}\"/><text x=\"{}\" y=\"515\" font-size=\"22\" fill=\"{INK}\">{} {}</text>",
            x + 7,
            tool_color(tool),
            x + 22,
            escape(tool_name(tool)),
            compact(*total)
        );
    }
    let estimate = match stats.estimate {
        None => "Estimated API value Not available".to_string(),
        Some(micros) => format!(
            "Estimated API value {}{}",
            dollars(micros),
            if stats.estimate_complete {
                ""
            } else {
                " · Incomplete"
            }
        ),
    };
    let _ = write!(
        svg,
        "<text x=\"64\" y=\"562\" font-size=\"22\" fill=\"{MUTED}\">{}</text>",
        escape(&estimate)
    );
    let missing_days = stats
        .days
        .iter()
        .filter(|(_, total)| total.is_none())
        .count();
    let _ = write!(
        svg,
        "<text x=\"64\" y=\"596\" font-size=\"18\" fill=\"{MUTED}\">{missing_days} days without saved usage</text>"
    );
    if branding {
        let _ = write!(
            svg,
            "<text x=\"{}\" y=\"596\" font-size=\"20\" text-anchor=\"end\" fill=\"{MUTED}\">OpenUsage  {REPOSITORY}</text>",
            width - 64
        );
    }
    svg.push_str("</svg>");
    svg
}

/// Days with saved usage get one of four levels. A day with no saved usage is an outline (OU-SHARE-004).
fn heatmap(stats: &Stats, branding: bool) -> String {
    let (width, height) = Kind::Heatmap.size();
    let mut nonzero: Vec<u128> = stats
        .days
        .iter()
        .filter_map(|(_, t)| *t)
        .filter(|t| *t > 0)
        .collect();
    nonzero.sort_unstable();
    let cut = |q: usize| {
        nonzero
            .get(nonzero.len().saturating_sub(1) * q / 4)
            .copied()
            .unwrap_or(0)
    };
    let cuts = [cut(1), cut(2), cut(3)];
    let shades = ["#3d3480", "#5a4bc0", "#7c6cf2", "#b8adff"];
    let mut svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{height}\" viewBox=\"0 0 {width} {height}\" font-family=\"{FONT}\">\
         <rect width=\"{width}\" height=\"{height}\" rx=\"24\" fill=\"{BACKGROUND}\"/>\
         <text x=\"32\" y=\"44\" font-size=\"20\" font-weight=\"600\" fill=\"{INK}\">Tokens per day, {} to {}</text>\
         <text x=\"{}\" y=\"44\" font-size=\"20\" text-anchor=\"end\" fill=\"{MUTED}\">{} tokens</text>",
        escape(&stats.start),
        escape(&stats.end),
        width - 32,
        grouped(stats.total)
    );
    let first = stats
        .days
        .first()
        .and_then(|(date, _)| date.parse::<Date>().ok());
    let offset = first.map_or(0, |d| i64::from(d.weekday().to_monday_zero_offset()));
    for (index, (date, total)) in stats.days.iter().enumerate() {
        let cell = index as i64 + offset;
        let (column, row) = (cell / 7, cell % 7);
        let (x, y) = (32 + column * 17, 64 + row * 17);
        let fill = if total.is_none() {
            "fill=\"none\" stroke=\"#3a3f47\"".to_string()
        } else if *total == Some(0) {
            "fill=\"#252932\"".to_string()
        } else {
            let level = cuts
                .iter()
                .filter(|c| total.is_some_and(|t| t > **c))
                .count();
            format!("fill=\"{}\"", shades[level])
        };
        let _ = write!(
            svg,
            "<rect x=\"{x}\" y=\"{y}\" width=\"13\" height=\"13\" rx=\"3\" {fill}><title>{}</title></rect>",
            escape(&if total.is_none() {
                format!("{date}: no saved usage")
            } else {
                format!("{date}: {} tokens", grouped(total.unwrap_or(0)))
            })
        );
    }
    let _ = write!(
        svg,
        "<rect x=\"32\" y=\"196\" width=\"13\" height=\"13\" rx=\"3\" fill=\"none\" stroke=\"#3a3f47\"/>\
         <text x=\"52\" y=\"207\" font-size=\"14\" fill=\"{MUTED}\">No saved usage</text>\
         <text x=\"200\" y=\"207\" font-size=\"14\" fill=\"{MUTED}\">Less</text>"
    );
    for (index, shade) in shades.iter().enumerate() {
        let _ = write!(
            svg,
            "<rect x=\"{}\" y=\"196\" width=\"13\" height=\"13\" rx=\"3\" fill=\"{shade}\"/>",
            240 + index * 17
        );
    }
    let _ = write!(
        svg,
        "<text x=\"312\" y=\"207\" font-size=\"14\" fill=\"{MUTED}\">More</text>"
    );
    if branding {
        let _ = write!(
            svg,
            "<text x=\"{}\" y=\"207\" font-size=\"14\" text-anchor=\"end\" fill=\"{MUTED}\">OpenUsage  {REPOSITORY}</text>",
            width - 32
        );
    }
    svg.push_str("</svg>");
    svg
}

/// Text widths use 7 pixels a character at 11 pixels, which fits the common badge fonts.
fn badge(stats: &Stats, branding: bool) -> String {
    let left = if branding { "OpenUsage" } else { "AI coding" };
    let right = format!("{} tokens, 365 days", compact(stats.total));
    let width = |text: &str| 12 + 7 * text.chars().count() as u32;
    let (left_width, right_width) = (width(left), width(&right));
    let total = left_width + right_width;
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{total}\" height=\"20\" viewBox=\"0 0 {total} 20\" font-family=\"Verdana, 'DejaVu Sans', sans-serif\" font-size=\"11\">\
         <rect width=\"{total}\" height=\"20\" rx=\"3\" fill=\"#7c6cf2\"/>\
         <rect width=\"{left_width}\" height=\"20\" rx=\"3\" fill=\"#555b66\"/>\
         <rect x=\"{}\" width=\"4\" height=\"20\" fill=\"#555b66\"/>\
         <text x=\"{}\" y=\"14\" fill=\"#ffffff\" text-anchor=\"middle\">{}</text>\
         <text x=\"{}\" y=\"14\" fill=\"#ffffff\" text-anchor=\"middle\">{}</text></svg>",
        left_width - 4,
        left_width / 2,
        escape(left),
        left_width + right_width / 2,
        escape(&right)
    )
}

// Fingerprint v1 matches stage/calendar.ts. Only date labels and catalog colors
// reach the image. Tool identifiers, paths and model labels never enter markup.
fn fingerprint(stats: &Stats, branding: bool) -> Result<String, CommandError> {
    use std::f64::consts::TAU;
    let count = stats.days.len();
    if !(1..=366).contains(&count) {
        return Err(CommandError::InvalidArguments);
    }
    let peak = stats
        .days
        .iter()
        .filter_map(|(_, value)| *value)
        .max()
        .unwrap_or_default();
    let lanes = (52 / count).clamp(1, 6);
    let step = TAU / count as f64;
    let pitch = 0.6 / 16.;
    let colors = [
        "#b8893f", "#4d86c4", "#cc6a3a", "#8478d0", "#9a9a3a", "#b0688a", "#53bd87", "#38b2c4",
        "#d4a644", "#6d9cf5",
    ];
    let mut svg = String::from(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 960 960"><rect width="960" height="960" fill="#151412"/><g transform="translate(480 466)"><g fill="none" stroke="#393836"><circle r="141"/><circle r="427"/></g>"##,
    );
    for (index, (date, total)) in stats.days.iter().enumerate() {
        let angle = step * index as f64;
        let Some(value) = total.filter(|n| *n > 0) else {
            let fill = if total.is_none() { "none" } else { INK };
            let size = (step * 142.).clamp(2., 13.);
            let _ = write!(
                svg,
                r#"<rect x="{:.2}" y="{:.2}" width="{size:.2}" height="{size:.2}" stroke="{MUTED}" fill="{fill}"/>"#,
                166. * angle.sin() - size / 2.,
                -166. * angle.cos() - size / 2.
            );
            continue;
        };
        let layers = value
            .checked_mul(16)
            .ok_or(CommandError::StorageUnavailable)?
            .div_ceil(peak);
        let bands = stats
            .bands
            .get(date)
            .ok_or(CommandError::StorageUnavailable)?;
        for layer in 0..layers {
            let radius = 0.4 + layer as f64 * pitch;
            let width = pitch.min(step * radius * 0.85 / lanes as f64);
            let midpoint = value
                .checked_mul(layer * 2 + 1)
                .ok_or(CommandError::StorageUnavailable)?
                / (layers * 2);
            let mut edge = 0;
            let mut ink = MUTED;
            for ((_, tint), tokens) in bands {
                edge += tokens;
                if edge > midpoint {
                    ink = colors.get(usize::from(*tint)).copied().unwrap_or(MUTED);
                    break;
                }
            }
            let size = width * 415. * 0.84;
            for lane in 0..lanes {
                let rotation = angle + (lane as f64 - (lanes - 1) as f64 / 2.) * width / radius;
                let _ = write!(
                    svg,
                    r#"<rect transform="rotate({:.4})" x="{:.2}" y="{:.2}" width="{size:.2}" height="{size:.2}" fill="{ink}"/>"#,
                    rotation.to_degrees(),
                    -size / 2.,
                    -radius * 415. - size / 2.
                );
            }
        }
    }
    let active = stats
        .days
        .iter()
        .filter(|(_, n)| n.is_some_and(|v| v > 0))
        .count();
    let missing = stats.days.iter().filter(|(_, n)| n.is_none()).count();
    let _ = write!(
        svg,
        r#"</g><g text-anchor="middle" font-family="{FONT}" fill="{INK}"><text x="480" y="455" font-size="80">{active}</text><text x="480" y="492" font-size="22">active days</text><text x="480" y="526" font-size="18" fill="{MUTED}">{missing} missing</text><text x="480" y="36" font-size="19">{} – {}</text>"#,
        escape(&stats.start),
        escape(&stats.end)
    );
    if branding {
        let _ = write!(
            svg,
            r#"<text x="480" y="932" font-size="18">OpenUsage · {REPOSITORY}</text>"#
        );
    }
    svg.push_str("</g></svg>");
    Ok(svg)
}

fn summary(kind: Kind, stats: &Stats) -> String {
    match kind {
        Kind::Badge => format!(
            "{} tokens from local logs in 365 days",
            grouped(stats.total)
        ),
        Kind::Wrapped => format!(
            "{} tokens from local logs, {} to {}, active days: {}",
            if stats.total_available {
                grouped(stats.total)
            } else {
                "Not available".into()
            },
            stats.start,
            stats.end,
            stats
                .active_days
                .map_or("Not available".into(), |n| n.to_string())
        ),
        Kind::Fingerprint | Kind::Heatmap => format!(
            "Tokens per day from local logs, {} to {}",
            stats.start, stats.end
        ),
    }
}

fn render_image(
    stats: &Stats,
    kind: Kind,
    branding: bool,
    portrait: Option<Portrait>,
) -> Result<String, CommandError> {
    if let Some(options) = portrait {
        Ok(portrait::render(
            &stats.days,
            stats.active_days,
            stats.longest_streak,
            stats.total_available.then_some(stats.total),
            branding,
            options.style,
            options.customization,
        ))
    } else {
        Ok(match kind {
            Kind::Wrapped => wrapped(stats, branding),
            Kind::Heatmap => heatmap(stats, branding),
            Kind::Fingerprint => fingerprint(stats, branding)?,
            Kind::Badge => badge(stats, branding),
        })
    }
}

fn image(
    workspace: &mut crate::workspace::Workspace,
    kind: Kind,
    branding: bool,
    scope: Option<String>,
    range: ShareRange,
    portrait: Option<Portrait>,
    use_cache: bool,
) -> Result<(Stats, String, Option<ShareDetails>), CommandError> {
    if portrait.is_some() && kind != Kind::Wrapped {
        return Err(CommandError::InvalidArguments);
    }
    if !matches!(kind, Kind::Wrapped | Kind::Fingerprint) && range != ShareRange::Year {
        return Err(CommandError::InvalidArguments);
    }
    let cached = if use_cache {
        let guard = preview_cache()
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        guard.as_ref().and_then(|entry| {
            (entry.scope == scope
                && entry.range == range
                && entry.cached_at.elapsed() < PREVIEW_CACHE_TTL)
                .then(|| {
                    (
                        entry.stats.clone(),
                        entry.details.clone(),
                        entry.tools_empty,
                    )
                })
        })
    } else {
        None
    };
    let (stats, computed_details, tools_empty) = if let Some(hit) = cached {
        hit
    } else {
        let view = crate::local_usage::share_view(workspace, scope.clone(), range)?;
        let stats = stats(&view)?;
        let computed_details = details(&view, &stats, range);
        let tools_empty = view.tools.is_empty();
        if use_cache {
            let mut guard = preview_cache()
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            *guard = Some(PreviewCache {
                scope,
                range,
                cached_at: std::time::Instant::now(),
                stats: stats.clone(),
                details: computed_details.clone(),
                tools_empty,
            });
        }
        (stats, computed_details, tools_empty)
    };
    if tools_empty && range == ShareRange::Year {
        return Err(CommandError::InvalidArguments);
    }
    let svg = render_image(&stats, kind, branding, portrait)?;
    let details = (kind == Kind::Wrapped).then_some(computed_details);
    Ok((stats, svg, details))
}

fn badge_width(svg: &str) -> Option<u32> {
    let rest = svg.split_once("width=\"")?.1;
    rest.split_once('"')?.0.parse().ok()
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
}

fn valid_ihdr(data: &[u8], expected: [u32; 2]) -> bool {
    if data.len() != 13 {
        return false;
    }
    let dims = [
        u32::from_be_bytes([data[0], data[1], data[2], data[3]]),
        u32::from_be_bytes([data[4], data[5], data[6], data[7]]),
    ];
    let (depth, color, compression, filter, interlace) =
        (data[8], data[9], data[10], data[11], data[12]);
    let valid_depth = match color {
        0 => matches!(depth, 1 | 2 | 4 | 8 | 16),
        2 | 4 | 6 => matches!(depth, 8 | 16),
        3 => matches!(depth, 1 | 2 | 4 | 8),
        _ => false,
    };
    dims == expected && valid_depth && compression == 0 && filter == 0 && interlace <= 1
}

/// Checks size before decoding, then verifies PNG framing, dimensions, chunk CRCs and EOF.
fn checked_png(kind: Kind, layout: Option<Layout>, encoded: &str) -> Result<Vec<u8>, CommandError> {
    if encoded.len() > MAX_PNG_BASE64_LEN {
        return Err(CommandError::InvalidArguments);
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| CommandError::InvalidArguments)?;
    let (width, height) = Layout::size(layout, kind);
    let expected = [width * PNG_SCALE, height * PNG_SCALE];
    if bytes.len() > MAX_PNG_BYTES || bytes.len() < 33 || bytes[..8] != *b"\x89PNG\r\n\x1a\n" {
        return Err(CommandError::InvalidArguments);
    }
    let mut offset = 8usize;
    let mut chunk_index = 0usize;
    let mut saw_idat = false;
    let mut saw_iend = false;
    while offset < bytes.len() {
        let header_end = offset
            .checked_add(8)
            .filter(|&end| end <= bytes.len())
            .ok_or(CommandError::InvalidArguments)?;
        let len = u32::from_be_bytes(
            bytes[offset..offset + 4]
                .try_into()
                .map_err(|_| CommandError::InvalidArguments)?,
        ) as usize;
        let kind_bytes = &bytes[offset + 4..header_end];
        let data_end = header_end
            .checked_add(len)
            .filter(|&end| end <= bytes.len())
            .ok_or(CommandError::InvalidArguments)?;
        let crc_end = data_end
            .checked_add(4)
            .filter(|&end| end <= bytes.len())
            .ok_or(CommandError::InvalidArguments)?;
        let expected_crc = u32::from_be_bytes(
            bytes[data_end..crc_end]
                .try_into()
                .map_err(|_| CommandError::InvalidArguments)?,
        );
        if crc32(&bytes[offset + 4..data_end]) != expected_crc {
            return Err(CommandError::InvalidArguments);
        }
        let data = &bytes[header_end..data_end];
        if chunk_index == 0 {
            if kind_bytes != b"IHDR" || !valid_ihdr(data, expected) {
                return Err(CommandError::InvalidArguments);
            }
        } else if kind_bytes == b"IHDR" {
            return Err(CommandError::InvalidArguments);
        } else if kind_bytes == b"IDAT" {
            saw_idat = true;
        } else if kind_bytes == b"IEND" {
            if len != 0 || !saw_idat || crc_end != bytes.len() {
                return Err(CommandError::InvalidArguments);
            }
            saw_iend = true;
        }
        offset = crc_end;
        chunk_index += 1;
    }
    if !saw_iend {
        return Err(CommandError::InvalidArguments);
    }
    Ok(bytes)
}

fn preview_fingerprint(
    svg: &str,
    details: &ShareDetails,
    scope: Option<&str>,
    portrait: Option<Portrait>,
    longest_streak: Option<usize>,
) -> Result<String, CommandError> {
    // Bind normalized options and private totals even when two choices look identical.
    // The streak is not part of the renderer's details, and need not appear on the card.
    let context = if let Some(options) = portrait {
        let style = match options.style {
            Artwork::Orbit => "orbit",
            Artwork::Signal => "signal",
            Artwork::Grid => "grid",
        };
        let palette = match options.customization.palette {
            Palette::Original => "original",
            Palette::Cool => "cool",
            Palette::Warm => "warm",
        };
        serde_json::to_vec(&(
            details,
            scope,
            style,
            palette,
            options.customization.show_tokens,
            options.customization.show_streak,
            longest_streak,
        ))
    } else {
        serde_json::to_vec(&(details, scope))
    }
    .map_err(|_| CommandError::StorageUnavailable)?;
    let mut hash = Sha256::new();
    hash.update(b"OpenUsage share preview v1");
    hash.update((svg.len() as u64).to_be_bytes());
    hash.update(svg.as_bytes());
    hash.update(context);
    Ok(format!("{:x}", hash.finalize()))
}

fn check_share_preview(
    portrait: Option<Portrait>,
    provided: Option<&str>,
    svg: &str,
    details: Option<&ShareDetails>,
    scope: Option<&str>,
    longest_streak: Option<usize>,
) -> Result<(), CommandError> {
    if provided.is_none() && portrait.is_none() {
        return Ok(());
    }
    let current = preview_fingerprint(
        svg,
        details.ok_or(CommandError::InvalidArguments)?,
        scope,
        portrait,
        longest_streak,
    )?;
    if provided != Some(current.as_str()) {
        return Err(CommandError::StaleSharePreview);
    }
    Ok(())
}

#[tauri::command]
pub async fn load_share_image(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ShareImage, CommandError> {
    let args: LoadArgs = arguments(&request)?;
    let portrait = portrait_options(
        args.kind,
        args.layout,
        args.style,
        args.palette,
        args.show_tokens,
        args.show_streak,
    )?;
    crate::subscriptions::access(service, move |workspace| {
        let (stats, svg, details) = image(
            workspace,
            args.kind,
            args.branding,
            args.scope.clone(),
            args.range,
            portrait,
            true,
        )?;
        let (width, height) = match args.kind {
            // The badge width is the first number in its SVG, set by its text.
            Kind::Badge => (
                badge_width(&svg).ok_or(CommandError::StorageUnavailable)?,
                20,
            ),
            kind => Layout::size(args.layout, kind),
        };
        let preview_fingerprint = details
            .as_ref()
            .map(|details| {
                preview_fingerprint(
                    &svg,
                    details,
                    args.scope.as_deref(),
                    portrait,
                    stats.longest_streak,
                )
            })
            .transpose()?;
        Ok(ShareImage {
            svg,
            width,
            height,
            summary: if let Some(options) = portrait {
                portrait::summary(
                    &stats.start,
                    &stats.end,
                    stats.active_days,
                    stats.total_available.then_some(stats.total),
                    stats.longest_streak,
                    options.customization,
                )
            } else {
                summary(args.kind, &stats)
            },
            details,
            preview_fingerprint,
        })
    })
    .await
}

/// Saves the image in Downloads/OpenUsage. The renderer never chooses the path or the name.
#[tauri::command]
pub async fn save_share_image(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<ShareReceipt, CommandError> {
    let args: SaveArgs = arguments(&request)?;
    let portrait = portrait_options(
        args.kind,
        args.layout,
        args.style,
        args.palette,
        args.show_tokens,
        args.show_streak,
    )?;
    let png = match (args.format, args.png.as_deref()) {
        (Format::Png, Some(_)) if args.kind == Kind::Badge => {
            return Err(CommandError::InvalidArguments);
        }
        (Format::Png, Some(encoded)) => Some(checked_png(args.kind, args.layout, encoded)?),
        (Format::Svg, None) => None,
        _ => return Err(CommandError::InvalidArguments),
    };
    let directory = app
        .path()
        .download_dir()
        .map_err(|_| CommandError::ExportUnavailable)?
        .join("OpenUsage");
    let kind = args.kind;
    let format = args.format;
    let bytes = crate::subscriptions::access(service, move |workspace| {
        let (stats, svg, details) = image(
            workspace,
            kind,
            args.branding,
            args.scope.clone(),
            args.range,
            portrait,
            false,
        )?;
        if let Err(err) = check_share_preview(
            portrait,
            args.preview_fingerprint.as_deref(),
            &svg,
            details.as_ref(),
            args.scope.as_deref(),
            stats.longest_streak,
        ) {
            if err == CommandError::StaleSharePreview {
                let mut guard = preview_cache()
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner());
                *guard = None;
            }
            return Err(err);
        }
        Ok(match png {
            Some(bytes) => bytes,
            None => svg.into_bytes(),
        })
    })
    .await?;
    // Release the workspace lock before writing to Downloads/OpenUsage.
    let extension = if format == Format::Png { "png" } else { "svg" };
    tauri::async_runtime::spawn_blocking(move || {
        let (file, ()) = readings_export::publish(
            &directory,
            kind.prefix(),
            extension,
            MAX_PNG_BYTES as u64,
            |writer| writer.write_all(&bytes).map_err(readings_export::io_error),
        )?;
        Ok(ShareReceipt {
            file_name: file.file_name,
            directory: file.directory,
            format: extension,
            byte_count: file.byte_count.to_string(),
        })
    })
    .await
    .map_err(|_| CommandError::ExportUnavailable)?
}
