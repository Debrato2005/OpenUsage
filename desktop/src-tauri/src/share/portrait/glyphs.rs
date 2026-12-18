//! Original bitmap faces drawn as runs of ink. The preview, downloaded SVG
//! and PNG never substitute a system font or fetch a webfont.
use std::fmt::Write;

// One bit per cell, top row first. A few narrow forms avoid fake padding on
// either side of punctuation and keep long dates legible on a phone.
fn letters(ch: char) -> (u16, [u8; 7]) {
    let rows = match ch {
        '0' => [14, 17, 19, 21, 25, 17, 14],
        '1' => [4, 12, 4, 4, 4, 4, 14],
        '2' => [14, 17, 1, 2, 4, 8, 31],
        '3' => [30, 1, 1, 14, 1, 1, 30],
        '4' => [2, 6, 10, 18, 31, 2, 2],
        '5' => [31, 16, 16, 30, 1, 1, 30],
        '6' => [6, 8, 16, 30, 17, 17, 14],
        '7' => [31, 1, 2, 4, 8, 8, 8],
        '8' => [14, 17, 17, 14, 17, 17, 14],
        '9' => [14, 17, 17, 15, 1, 2, 12],
        'A' => [14, 17, 17, 31, 17, 17, 17],
        'B' => [30, 17, 17, 30, 17, 17, 30],
        'C' => [15, 16, 16, 16, 16, 16, 15],
        'D' => [30, 17, 17, 17, 17, 17, 30],
        'E' => [31, 16, 16, 30, 16, 16, 31],
        'F' => [31, 16, 16, 30, 16, 16, 16],
        'G' => [15, 16, 16, 23, 17, 17, 15],
        'H' => [17, 17, 17, 31, 17, 17, 17],
        'I' => return (3, [7, 2, 2, 2, 2, 2, 7]),
        'J' => [7, 2, 2, 2, 2, 18, 12],
        'K' => [17, 18, 20, 24, 20, 18, 17],
        'L' => [16, 16, 16, 16, 16, 16, 31],
        'M' => [17, 27, 21, 21, 17, 17, 17],
        'N' => [17, 25, 25, 21, 19, 19, 17],
        'O' => [14, 17, 17, 17, 17, 17, 14],
        'P' => [30, 17, 17, 30, 16, 16, 16],
        'Q' => [14, 17, 17, 17, 21, 18, 13],
        'R' => [30, 17, 17, 30, 20, 18, 17],
        'S' => [15, 16, 16, 14, 1, 1, 30],
        'T' => [31, 4, 4, 4, 4, 4, 4],
        'U' => [17, 17, 17, 17, 17, 17, 14],
        'V' => [17, 17, 17, 17, 17, 10, 4],
        'W' => [17, 17, 17, 21, 21, 21, 10],
        'X' => [17, 17, 10, 4, 10, 17, 17],
        'Y' => [17, 17, 10, 4, 4, 4, 4],
        'Z' => [31, 1, 2, 4, 8, 16, 31],
        '.' => return (2, [0, 0, 0, 0, 0, 3, 3]),
        '/' => [1, 1, 2, 4, 8, 16, 16],
        '·' => return (2, [0, 0, 3, 3, 0, 0, 0]),
        '–' | '—' | '-' => [0, 0, 0, 31, 0, 0, 0],
        ' ' => return (3, [0; 7]),
        _ => unreachable!("internal caption alphabet"),
    };
    (5, rows)
}

// A separate, heavier face for figures. The full-height left stroke on B
// and the two open counters on 8 stay distinct even on the small preview.
fn display(ch: char) -> (u16, [u8; 10]) {
    let rows = match ch {
        '0' => [126, 255, 231, 195, 195, 195, 195, 231, 255, 126],
        '1' => return (6, [12, 28, 60, 60, 12, 12, 12, 12, 63, 63]),
        '2' => [126, 255, 195, 3, 15, 60, 112, 192, 255, 255],
        '3' => [254, 255, 3, 3, 62, 62, 3, 3, 255, 254],
        '4' => [14, 30, 62, 118, 230, 198, 255, 255, 6, 6],
        '5' => [255, 255, 192, 192, 254, 255, 3, 3, 255, 254],
        '6' => [62, 126, 224, 192, 254, 255, 195, 195, 255, 126],
        '7' => [255, 255, 3, 7, 14, 28, 56, 112, 112, 112],
        '8' => [126, 255, 195, 195, 126, 126, 195, 195, 255, 126],
        '9' => [126, 255, 195, 195, 255, 127, 3, 7, 126, 124],
        'K' => [195, 199, 206, 220, 248, 248, 220, 206, 199, 195],
        'M' => [195, 231, 255, 255, 219, 195, 195, 195, 195, 195],
        'B' => [252, 254, 199, 199, 254, 254, 199, 199, 254, 252],
        'T' => [255, 255, 24, 24, 24, 24, 24, 24, 24, 24],
        '.' => return (2, [0, 0, 0, 0, 0, 0, 0, 0, 3, 3]),
        '—' => [0, 0, 0, 0, 255, 255, 0, 0, 0, 0],
        '×' => return (6, [0, 0, 33, 51, 30, 30, 51, 33, 0, 0]),
        '⁰' => return (4, [6, 9, 9, 9, 6, 0, 0, 0, 0, 0]),
        '¹' => return (4, [2, 6, 2, 2, 7, 0, 0, 0, 0, 0]),
        '²' => return (4, [14, 1, 6, 8, 15, 0, 0, 0, 0, 0]),
        '³' => return (4, [14, 1, 6, 1, 14, 0, 0, 0, 0, 0]),
        '⁴' => return (4, [2, 6, 10, 15, 2, 0, 0, 0, 0, 0]),
        '⁵' => return (4, [15, 8, 14, 1, 14, 0, 0, 0, 0, 0]),
        '⁶' => return (4, [7, 8, 14, 9, 6, 0, 0, 0, 0, 0]),
        '⁷' => return (4, [15, 1, 2, 4, 4, 0, 0, 0, 0, 0]),
        '⁸' => return (4, [6, 9, 6, 9, 6, 0, 0, 0, 0, 0]),
        '⁹' => return (4, [6, 9, 7, 1, 14, 0, 0, 0, 0, 0]),
        ' ' => return (2, [0; 10]),
        'D' | 'A' | 'Y' | 'S' | 'U' | 'N' | 'E' | 'R' => {
            let (width, bits) = letters(ch);
            let mut rows = [0; 10];
            rows[3..].copy_from_slice(&bits);
            return (width, rows);
        }
        _ => unreachable!("internal number alphabet"),
    };
    (8, rows)
}

fn ink<const N: usize>(
    svg: &mut String,
    text: &str,
    center: (u16, u16),
    size: u16,
    color: &str,
    face: fn(char) -> (u16, [u8; N]),
) {
    let width = text
        .chars()
        .map(|c| face(c.to_ascii_uppercase()).0 + 1)
        .sum::<u16>()
        - 1;
    let scale = size.min((center.0.min(540 - center.0) * 2 - 32) / width);
    let height = N as u16 * scale;
    let mut x = center.0 - width * scale / 2;
    let top = center.1 - height / 2;
    let mut path = String::new();
    for ch in text.chars() {
        let (columns, rows) = face(ch.to_ascii_uppercase());
        for (row, bits) in rows.into_iter().enumerate() {
            let mut col = 0;
            while col < columns {
                if bits & (1 << (columns - 1 - col)) == 0 {
                    col += 1;
                    continue;
                }
                let start = col;
                while col < columns && bits & (1 << (columns - 1 - col)) != 0 {
                    col += 1;
                }
                let span = (col - start) * scale;
                let _ = write!(
                    path,
                    "M{} {}h{span}v{scale}h-{span}z",
                    x + start * scale,
                    top + row as u16 * scale
                );
            }
        }
        x += (columns + 1) * scale;
    }
    let escaped = super::super::escape(text);
    let _ = write!(svg, r#"<g aria-label="{escaped}">"#);
    let _ = write!(svg, r#"<path fill="{color}" d="{path}"/></g>"#);
}

pub(super) fn caption(svg: &mut String, text: &str, center: (u16, u16), size: u16, color: &str) {
    ink(svg, text, center, size, color, letters);
}

pub(super) fn number(svg: &mut String, text: &str, center: (u16, u16), size: u16, color: &str) {
    ink(svg, text, center, size, color, display);
}
