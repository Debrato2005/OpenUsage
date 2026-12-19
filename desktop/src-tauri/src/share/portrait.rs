//! Share a selected range without exposing a calendar or provider details.
//! The only marks derived from activity use the same totals as the text.
use std::fmt::Write;

#[path = "portrait/glyphs.rs"]
mod glyphs;
#[path = "portrait/patterns.rs"]
mod patterns;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Artwork {
    Orbit,
    Signal,
    Grid,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Palette {
    Original,
    Cool,
    Warm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Customization {
    pub palette: Palette,
    pub show_tokens: bool,
    pub show_streak: bool,
}

impl Default for Customization {
    fn default() -> Self {
        Self {
            palette: Palette::Original,
            show_tokens: true,
            show_streak: true,
        }
    }
}

fn day_count(n: usize) -> String {
    format!("{n} {}", if n == 1 { "day" } else { "days" })
}

fn date(value: &str) -> Option<String> {
    let months = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    if value.len() != 10
        || !value.bytes().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
    {
        return None;
    }
    let month = months.get(value[5..7].parse::<usize>().ok()?.checked_sub(1)?)?;
    let day = value[8..].parse::<u8>().ok()?;
    (1..=31)
        .contains(&day)
        .then(|| format!("{day} {month} {}", &value[..4]))
}

// Round once, with integer arithmetic even beyond u64. A carry such as
// 999.95K becomes 1M. Portrait cards keep "Under 1K" as a privacy floor.
pub(super) fn compact(total: u128, floor_1k: bool) -> String {
    match total {
        0 => return "0".into(),
        1..=999 => {
            return if floor_1k {
                "Under 1K".into()
            } else {
                total.to_string()
            };
        }
        _ => {}
    }
    let mut unit = 1_000;
    let mut exponent = 3;
    while total / unit >= 1_000 {
        unit *= 1_000;
        exponent += 3;
    }
    let mut tenths = (total / (unit / 100) + 5) / 10;
    if tenths == 10_000 {
        tenths = 10;
        exponent += 3;
    }
    let mut number = (tenths / 10).to_string();
    if !tenths.is_multiple_of(10) {
        let _ = write!(number, ".{}", tenths % 10);
    }
    match exponent {
        3 => number.push('K'),
        6 => number.push('M'),
        9 => number.push('B'),
        12 => number.push('T'),
        _ => {
            number.push_str("×10");
            for digit in exponent.to_string().bytes() {
                number.push(
                    ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'][(digit - b'0') as usize],
                );
            }
        }
    }
    number
}

pub(super) fn summary(
    start: &str,
    end: &str,
    active: Option<usize>,
    total: Option<u128>,
    longest_streak: Option<usize>,
    customization: Customization,
) -> String {
    let mut text = format!(
        "Recorded activity from {start} to {end}, active days: {}",
        active.map_or_else(|| "Not available".into(), |n| n.to_string()),
    );
    if customization.show_tokens {
        let tokens = total.map_or_else(|| "Not available".into(), |n| compact(n, true));
        let _ = write!(text, ", tokens: {tokens}");
    }
    if customization.show_streak {
        let streak = longest_streak.map_or_else(|| "Not available".into(), day_count);
        let _ = write!(text, ", longest streak: {streak}");
    }
    text
}

/// 540 × 960 postcard with transparent corners; PNG is drawn at 2×.
pub(super) fn render(
    days: &[(String, Option<u128>)],
    active_days: Option<usize>,
    longest_streak: Option<usize>,
    total: Option<u128>,
    branding: bool,
    artwork: Artwork,
    customization: Customization,
) -> String {
    // Remove hidden values *before* laying out the design. In particular, a
    // hidden streak must not influence the angle of the folded stripe artwork.
    let total = total.filter(|_| customization.show_tokens);
    let longest_streak = longest_streak.filter(|_| customization.show_streak);
    let period = match (
        days.first().and_then(|d| date(&d.0)),
        days.last().and_then(|d| date(&d.0)),
    ) {
        (Some(start), Some(end)) if start == end => start,
        (Some(start), Some(end)) => format!("{start} – {end}"),
        _ => "Dates unavailable".into(),
    };
    let colors = patterns::inks(artwork, customization.palette);
    let (ground, ink, accent) = (colors.ground, colors.text, colors.accent);
    let mut svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960"><rect width="540" height="960" rx="30" fill="{ground}"/>"#
    );
    // Center the artwork when no stats row renders (either hidden or empty period).
    let has_stats = total.is_some() || longest_streak.is_some();
    let offset = if has_stats {
        0
    } else if branding {
        90
    } else {
        134
    };
    if offset > 0 {
        let _ = write!(svg, r#"<g transform="translate(0 {offset})">"#);
    }
    let (center, size, label_y) = match artwork {
        Artwork::Orbit => {
            patterns::orbit(&mut svg, &colors);
            (166, 16, 286)
        }
        Artwork::Signal => {
            patterns::signal(
                &mut svg,
                active_days.unwrap_or(0),
                longest_streak.unwrap_or(0),
                &colors,
            );
            (341, 9, 428)
        }
        Artwork::Grid if active_days.unwrap_or(0) > 0 => {
            patterns::grid(&mut svg, active_days.unwrap_or(0), &colors);
            glyphs::caption(&mut svg, "1 tile per active day", (270, 474), 3, ink);
            (574, 12, 665)
        }
        Artwork::Grid => (342, 16, 461),
    };
    if offset > 0 {
        svg.push_str("</g>");
    }
    let center = center + offset;
    let label_y = label_y + offset;
    glyphs::caption(&mut svg, &period, (270, 45), 3, accent);
    if let Some(active) = active_days {
        let label = if active == 1 {
            "active day"
        } else {
            "active days"
        };
        glyphs::number(&mut svg, &active.to_string(), (270, center), size, ink);
        glyphs::caption(
            &mut svg,
            label,
            (270, label_y),
            if artwork == Artwork::Signal { 3 } else { 4 },
            ink,
        );
    } else {
        glyphs::caption(
            &mut svg,
            "No data",
            (270, center),
            if artwork == Artwork::Signal { 5 } else { 8 },
            ink,
        );
    }
    if total.is_some() || longest_streak.is_some() {
        let streak = longest_streak.map(day_count);
        let y = if artwork == Artwork::Grid && active_days.unwrap_or(0) > 0 {
            758
        } else {
            735
        };
        let pair = customization.show_tokens && customization.show_streak;
        for (show, column, value, label) in [
            (
                customization.show_tokens,
                140,
                total.map(|n| compact(n, true)),
                "tokens",
            ),
            (customization.show_streak, 400, streak, "longest streak"),
        ] {
            if !show {
                continue;
            }
            let x = if pair { column } else { 270 };
            if let Some(value) = value {
                glyphs::number(&mut svg, &value, (x, y), if pair { 5 } else { 6 }, ink);
            } else {
                glyphs::caption(&mut svg, "No data", (x, y), 4, ink);
            }
            glyphs::caption(&mut svg, label, (x, y + 54), 3, accent);
        }
    }
    if branding {
        glyphs::caption(&mut svg, "OpenUsage", (270, 880), 3, ink);
        glyphs::caption(&mut svg, super::REPOSITORY, (270, 913), 2, accent);
    }
    svg.push_str("</svg>");
    svg
}
