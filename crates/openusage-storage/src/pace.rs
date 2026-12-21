//! Pure, exact fixed-point pace calculations for quota windows (AT-152, OU-FLEET-003, OU-INS-003, SC-049).

const MINUTE_MS: i64 = 60_000;
const WINDOW_MS: i64 = 30 * MINUTE_MS;
const HALF_WINDOW_MS: i64 = 15 * MINUTE_MS;
const MAX_GAP_MS: i64 = 10 * MINUTE_MS;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const FULL_BP: i128 = 10_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bounds {
    Fixed { start_ms: i64, end_ms: i64 },
    Rolling { duration_ms: i64 },
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PacePoint {
    pub at_ms: i64,
    pub used_percent: u8,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PaceInput {
    pub bounds: Bounds,
    pub points: Vec<PacePoint>,
    pub fresh: bool,
    pub complete: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PaceState {
    Idle,
    OnPace,
    FastBurn,
    NotAvailable,
}

impl PaceState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::OnPace => "on_pace",
            Self::FastBurn => "fast_burn",
            Self::NotAvailable => "not_available",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindowPace {
    pub state: PaceState,
    pub even_pace_bp: Option<i64>,
    pub rate_bp_per_hour: Option<i64>,
    pub projected_used_bp: Option<i64>,
    pub actual_used_bp: Option<i64>,
}

#[derive(Clone, Copy, Debug)]
struct Rat {
    num: i128,
    den: i128,
}

impl Rat {
    fn new(num: i128, den: i128) -> Option<Self> {
        if den == 0 {
            return None;
        }
        let (num, den) = if den < 0 { (-num, -den) } else { (num, den) };
        let g = gcd(num.unsigned_abs(), den.unsigned_abs()) as i128;
        Some(Self {
            num: num / g,
            den: den / g,
        })
    }

    fn sub(self, other: Self) -> Option<Self> {
        let num = self
            .num
            .checked_mul(other.den)?
            .checked_sub(other.num.checked_mul(self.den)?)?;
        let den = self.den.checked_mul(other.den)?;
        Self::new(num, den)
    }

    fn add(self, other: Self) -> Option<Self> {
        let num = self
            .num
            .checked_mul(other.den)?
            .checked_add(other.num.checked_mul(self.den)?)?;
        let den = self.den.checked_mul(other.den)?;
        Self::new(num, den)
    }

    fn mul_ratio(self, num: i128, den: i128) -> Option<Self> {
        Self::new(self.num.checked_mul(num)?, self.den.checked_mul(den)?)
    }

    fn round_i64(self) -> Option<i64> {
        let half = self.den / 2;
        let rounded = if self.num >= 0 {
            self.num.checked_add(half)? / self.den
        } else {
            self.num.checked_sub(half)? / self.den
        };
        i64::try_from(rounded).ok()
    }
}

fn gcd(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a.max(1)
}

fn not_available(actual_used_bp: Option<i64>, even_pace_bp: Option<i64>) -> WindowPace {
    WindowPace {
        state: PaceState::NotAvailable,
        even_pace_bp,
        rate_bp_per_hour: None,
        projected_used_bp: None,
        actual_used_bp,
    }
}

fn sample_bp(points: &[PacePoint], target_ms: i64) -> Option<Rat> {
    for pair in points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if a.at_ms <= target_ms && target_ms <= b.at_ms {
            let a_bp = i128::from(a.used_percent) * 100;
            if target_ms == a.at_ms || a.at_ms == b.at_ms {
                return Rat::new(a_bp, 1);
            }
            let b_bp = i128::from(b.used_percent) * 100;
            if target_ms == b.at_ms {
                return Rat::new(b_bp, 1);
            }
            let dt = i128::from(b.at_ms).checked_sub(i128::from(a.at_ms))?;
            let off = i128::from(target_ms).checked_sub(i128::from(a.at_ms))?;
            let num = a_bp
                .checked_mul(dt)?
                .checked_add((b_bp - a_bp).checked_mul(off)?)?;
            return Rat::new(num, dt);
        }
    }
    None
}

/// Computes pace state, even-pace mark, 30-minute burn rate and uncapped reset projection.
pub fn window_pace(input: &PaceInput) -> WindowPace {
    let Some(last) = input.points.last() else {
        return not_available(None, None);
    };
    if last.used_percent > 100 {
        return not_available(None, None);
    }
    let actual_used_bp = Some(i64::from(last.used_percent) * 100);
    if !input.fresh || !input.complete {
        return not_available(actual_used_bp, None);
    }
    let t = last.at_ms;
    let Bounds::Fixed { start_ms, end_ms } = input.bounds else {
        return not_available(actual_used_bp, None);
    };
    if end_ms <= start_ms || t < start_ms || t >= end_ms {
        return not_available(actual_used_bp, None);
    }
    let Some(span_ms) = i128::from(end_ms).checked_sub(i128::from(start_ms)) else {
        return not_available(actual_used_bp, None);
    };
    let Some(elapsed_ms) = i128::from(t).checked_sub(i128::from(start_ms)) else {
        return not_available(actual_used_bp, None);
    };
    let Some(remaining_ms) = i128::from(end_ms).checked_sub(i128::from(t)) else {
        return not_available(actual_used_bp, None);
    };
    let even_pace_bp =
        Rat::new(elapsed_ms.saturating_mul(FULL_BP), span_ms).and_then(Rat::round_i64);

    // Require consistent timestamps and non-decreasing usage within the generation.
    for pair in input.points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if a.used_percent > 100 || b.used_percent > 100 {
            return not_available(actual_used_bp, even_pace_bp);
        }
        if b.at_ms < a.at_ms {
            return not_available(actual_used_bp, even_pace_bp);
        }
        if b.at_ms == a.at_ms && b.used_percent != a.used_percent {
            return not_available(actual_used_bp, even_pace_bp);
        }
        if b.used_percent < a.used_percent {
            return not_available(actual_used_bp, even_pace_bp);
        }
    }

    let Some(t_start) = t.checked_sub(WINDOW_MS) else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    let Some(t_mid) = t.checked_sub(HALF_WINDOW_MS) else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    let Some(first) = input.points.first() else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    if first.at_ms > t_start {
        return not_available(actual_used_bp, even_pace_bp);
    }

    // Reject any gap of 10 minutes or more overlapping the last 30 minutes.
    for pair in input.points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if b.at_ms > t_start && a.at_ms < t {
            let Some(gap) = b.at_ms.checked_sub(a.at_ms) else {
                return not_available(actual_used_bp, even_pace_bp);
            };
            if gap >= MAX_GAP_MS {
                return not_available(actual_used_bp, even_pace_bp);
            }
        }
    }

    let (Some(u_start), Some(u_mid), Some(u_end)) = (
        sample_bp(&input.points, t_start),
        sample_bp(&input.points, t_mid),
        Rat::new(i128::from(last.used_percent) * 100, 1),
    ) else {
        return not_available(actual_used_bp, even_pace_bp);
    };

    let (Some(first_half), Some(second_half), Some(total_delta)) =
        (u_mid.sub(u_start), u_end.sub(u_mid), u_end.sub(u_start))
    else {
        return not_available(actual_used_bp, even_pace_bp);
    };

    if first_half.num == 0 && second_half.num == 0 {
        return WindowPace {
            state: PaceState::Idle,
            even_pace_bp,
            rate_bp_per_hour: Some(0),
            projected_used_bp: None,
            actual_used_bp,
        };
    }

    if first_half.num <= 0 || second_half.num <= 0 || total_delta.num <= 0 {
        return not_available(actual_used_bp, even_pace_bp);
    }

    // Reject adjacent 15-minute rates that differ by more than twofold.
    let (Some(lhs1), Some(rhs1), Some(lhs2), Some(rhs2)) = (
        first_half.num.checked_mul(second_half.den),
        second_half
            .num
            .checked_mul(first_half.den)
            .and_then(|v| v.checked_mul(2)),
        second_half.num.checked_mul(first_half.den),
        first_half
            .num
            .checked_mul(second_half.den)
            .and_then(|v| v.checked_mul(2)),
    ) else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    if lhs1 > rhs1 || lhs2 > rhs2 {
        return not_available(actual_used_bp, even_pace_bp);
    }

    let Some(rate_rat) = total_delta.mul_ratio(i128::from(HOUR_MS), i128::from(WINDOW_MS)) else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    let Some(projected_rat) = rate_rat
        .mul_ratio(remaining_ms, i128::from(HOUR_MS))
        .and_then(|extra| u_end.add(extra))
    else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    let (Some(rate_bp_per_hour), Some(projected_used_bp)) =
        (rate_rat.round_i64(), projected_rat.round_i64())
    else {
        return not_available(actual_used_bp, even_pace_bp);
    };
    // A projection just above 100% can round back to 10,000 basis points.
    let state = if projected_rat.num > FULL_BP.saturating_mul(projected_rat.den) {
        PaceState::FastBurn
    } else {
        PaceState::OnPace
    };
    WindowPace {
        state,
        even_pace_bp,
        rate_bp_per_hour: Some(rate_bp_per_hour),
        projected_used_bp: Some(projected_used_bp),
        actual_used_bp,
    }
}
