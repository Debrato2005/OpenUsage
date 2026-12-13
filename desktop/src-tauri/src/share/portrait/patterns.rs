//! Orbit and Signal are illustration, not time series. Grid alone is
//! quantitative: the same active-day count as the headline, without dates.
use super::{Artwork, Palette};
use std::fmt::Write;

// Only these local inks reach the exporter; a customization can never
// introduce a CSS declaration, image link or user-controlled string.
pub(super) struct Inks {
    pub ground: &'static str,
    pub text: &'static str,
    pub accent: &'static str,
    orbit: [&'static str; 3],
    stripes: [&'static str; 7],
    grid: [&'static str; 3],
}

pub(super) fn inks(style: Artwork, palette: Palette) -> Inks {
    match palette {
        Palette::Original => {
            let (ground, text, accent) = match style {
                Artwork::Orbit => ("#ff542e", "#211620", "#211620"),
                Artwork::Signal => ("#171024", "#fff3df", "#ffac89"),
                Artwork::Grid => ("#221a62", "#fbf8ff", "#e4ff76"),
            };
            Inks {
                ground,
                text,
                accent,
                orbit: ["#211620", "#ffeade", "#ffd84b"],
                stripes: [
                    "#7463fa", "#a784ff", "#d2a0ff", "#ff89a5", "#ff6757", "#ff9a69", "#ffda92",
                ],
                grid: ["#e4ff76", "#49d8c9", "#9896ff"],
            }
        }
        Palette::Cool => Inks {
            ground: "#061e36",
            text: "#f2fcff",
            accent: "#75fbe6",
            orbit: ["#598cf7", "#d7f8ff", "#75fbe6"],
            stripes: [
                "#a38fff", "#788eff", "#598cf7", "#4ebefb", "#34e0d1", "#75fbe6", "#c4fdb6",
            ],
            grid: ["#bdfcec", "#32c8ca", "#598cf7"],
        },
        Palette::Warm => Inks {
            ground: "#ffe8ae",
            text: "#351824",
            accent: "#8a1f23",
            orbit: ["#461336", "#e22662", "#ed4a1f"],
            stripes: [
                "#421234", "#761c51", "#b22343", "#df2750", "#ed4a1f", "#e96d14", "#ad330f",
            ],
            grid: ["#ed4a1f", "#a4174a", "#43162d"],
        },
    }
}

// Four broad, off-axis bands sampled on a 90 × 52 pixel surface. Paint
// runs of one ink, not individual cells, to avoid seams at small sizes.
pub(super) fn orbit(svg: &mut String, colors: &Inks) {
    let mut paths = [String::new(), String::new(), String::new()];
    let band = |x: i32, y: i32| {
        let u = 2 * x + 1 - 90;
        let v = 2 * y + 1 - 52;
        let r = (3 * u - v).pow(2) + 9 * (u + 3 * v).pow(2);
        match r {
            0..=7840 => Some(0),
            7841..=21160 => Some(1),
            21161..=43560 => None,
            43561..=77440 => Some(2),
            77441..=112360 => Some(0),
            _ => None,
        }
    };
    for y in 0..52 {
        let mut x = 0;
        while x < 90 {
            let from = x;
            let color = band(x, y);
            x += 1;
            while x < 90 && band(x, y) == color {
                x += 1;
            }
            if let Some(i) = color {
                let w = 6 * (x - from);
                let _ = write!(paths[i], "M{} {}h{w}v6h-{w}z", 6 * from, 327 + 6 * y);
            }
        }
    }
    svg.push_str(r#"<g aria-hidden="true" shape-rendering="crispEdges">"#);
    for (path, color) in paths.into_iter().zip(colors.orbit) {
        let _ = write!(svg, r#"<path d="{path}" fill="{color}"/>"#);
    }
    svg.push_str("</g>");
}

// A stack of offset printing plates. Its turn is a function of the public
// counts, not an encoding of which dates, tools or projects were active.
pub(super) fn signal(svg: &mut String, active: usize, streak: usize, colors: &Inks) {
    let paper = colors.ground;
    let angle = (active % 13 + streak % 9) as i32 - 12;
    svg.push_str(r#"<g aria-hidden="true" transform="translate(270 366) scale(1 .90)">"#);
    for i in (0..35).rev() {
        let half = 147 + i * 3;
        let edge = 115 - i * 2;
        let turn = angle * 10 + i * 28;
        let color = colors.stripes[(i / 5) as usize];
        let _ = write!(
            svg,
            r#"<rect x="-{half}" y="-{half}" width="{size}" height="{size}" rx="{edge}" transform="rotate({:.1})" fill="{color}" stroke="{paper}" stroke-width="2.5"/>"#,
            f64::from(turn) / 10.,
            size = half * 2
        );
    }
    let _ = write!(
        svg,
        r#"<rect x="-142" y="-142" width="284" height="284" rx="116" transform="rotate({angle})" fill="{paper}"/></g>"#
    );
}

// Three planes share a corner. Adding tiles in shells grows the object
// from that point, without creating empty cells or a misleading calendar.
type Axis = (i32, i32);
const FACES: [(Axis, Axis); 3] = [((2, -1), (-2, -1)), ((-2, -1), (0, 2)), ((0, 2), (2, -1))];

pub(super) fn grid(svg: &mut String, count: usize, colors: &Inks) {
    let side = count.div_ceil(3).isqrt().max(1);
    let outer = if side * side * 3 < count {
        side + 1
    } else {
        side
    };
    let unit = 88 / outer as i32;
    let y_center = if count == 1 { 262 + unit } else { 262 };
    let _ = write!(
        svg,
        r#"<g aria-hidden="true" stroke="{}" stroke-width="2" stroke-linejoin="round">"#,
        colors.ground
    );
    for n in 0..count {
        let (u, v) = FACES[n % 3];
        let fill = colors.grid[n % 3];
        let index = (n / 3) as i32;
        let k = index.isqrt();
        let offset = index - k * k;
        let (i, j) = if offset % 2 == 0 {
            (k, offset / 2)
        } else {
            (offset / 2, k)
        };
        let point = |a, b| {
            let x = 270 + unit * (a * u.0 + b * v.0);
            let y = y_center + unit * (a * u.1 + b * v.1);
            format!("{x},{y}")
        };
        let _ = write!(
            svg,
            r#"<polygon fill="{fill}" points="{} {} {} {}"/>"#,
            point(i, j),
            point(i + 1, j),
            point(i + 1, j + 1),
            point(i, j + 1)
        );
    }
    svg.push_str("</g>");
}
