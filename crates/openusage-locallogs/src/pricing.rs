//! Verified offline pricing overrides for models missing from the pinned ccusage 20.0.48 table.
//!
//! Source (checked 2026-12-19): Google Cloud Vertex AI / Google AI Studio list pricing:
//! - `gemini-4-hydrogen`: $1.50 / 1M input, $7.50 / 1M output (incl. reasoning), $0.075 / 1M cache read.
//! - `gemini-4-helium`: $1.50 / 1M input, $7.50 / 1M output (incl. reasoning), $0.075 / 1M cache read.
//! - `gemini-4-hydrogen-tiered-high`: no separate published tiered rate; falls back to
//!   `gemini-4-hydrogen` base rates and is marked `estimated = true`.
//!
//! Cache write rates are not published separately for these models, so if a row reports
//! non-zero `cache_write_tokens` this module returns `None` rather than guessing.

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub struct OverrideRate {
    pub input_micros_per_m: u64,
    pub output_micros_per_m: u64,
    pub cache_read_micros_per_m: u64,
    pub estimated: bool,
    pub source: &'static str,
    pub verified_date: &'static str,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct OverrideEstimate {
    pub micros: u64,
    pub estimated: bool,
}

const GOOGLE_SOURCE: &str = "Google Cloud Vertex AI / AI Studio list pricing";
const VERIFIED_DATE: &str = "2026-12-19";

const BASE_RATE: OverrideRate = OverrideRate {
    input_micros_per_m: 1_500_000,
    output_micros_per_m: 7_500_000,
    cache_read_micros_per_m: 75_000,
    estimated: false,
    source: GOOGLE_SOURCE,
    verified_date: VERIFIED_DATE,
};

fn rates(tool: &str) -> &'static [(&'static str, OverrideRate)] {
    match tool {
        "antigravity" => &[
            ("gemini-4-hydrogen", BASE_RATE),
            ("gemini-4-helium", BASE_RATE),
            (
                "gemini-4-hydrogen-tiered-high",
                OverrideRate {
                    estimated: true,
                    ..BASE_RATE
                },
            ),
        ],
        _ => &[],
    }
}

/// A changed rate or model invalidates cached scans only for the affected tool.
pub fn tool_table_revision(tool: &str) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hash = DefaultHasher::new();
    rates(tool).hash(&mut hash);
    hash.finish()
}

pub fn override_rate(tool: &str, model: &str) -> Option<OverrideRate> {
    rates(tool)
        .iter()
        .find_map(|(name, rate)| name.eq_ignore_ascii_case(model.trim()).then_some(*rate))
}

/// Computes USD micros using exact u128 integer arithmetic (half-up rounding per 1M tokens).
pub fn estimate_micros(
    tool: &str,
    model: &str,
    input: u64,
    output: u64,
    cache_write: u64,
    cache_read: u64,
) -> Option<OverrideEstimate> {
    let rate = override_rate(tool, model)?;
    if cache_write > 0 {
        return None;
    }
    let numerator = u128::from(input)
        .checked_mul(u128::from(rate.input_micros_per_m))?
        .checked_add(u128::from(output).checked_mul(u128::from(rate.output_micros_per_m))?)?
        .checked_add(
            u128::from(cache_read).checked_mul(u128::from(rate.cache_read_micros_per_m))?,
        )?;
    let micros = numerator.checked_add(500_000)? / 1_000_000;
    let micros = u64::try_from(micros).ok()?;
    Some(OverrideEstimate {
        micros,
        estimated: rate.estimated,
    })
}
