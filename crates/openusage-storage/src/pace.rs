//! Pure, exact fixed-point pace calculations for quota windows (AT-152, OU-FLEET-003, OU-INS-003, SC-049).

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const DAY_MS: i64 = 24 * HOUR_MS;
const FIVE_DAYS_MS: i128 = 5 * DAY_MS as i128;
const MIN_PERIOD_MS: i128 = 30 * MINUTE_MS as i128;
const FULL_BP: i128 = 10_000;

/// Adapts the pace period to the window length (SC-058). Returns `(period_ms, whole_days)`.
pub(crate) fn pace_period(span_ms: i128) -> Option<(i128, bool)> {
    if span_ms <= 0 {
        return None;
    }
    if span_ms > FIVE_DAYS_MS {
        let day = i128::from(DAY_MS);
        let days = span_ms
            .checked_add(FIVE_DAYS_MS)?
            .checked_div(day.checked_mul(10)?)?
            .max(1);
        Some((days.checked_mul(day)?, true))
    } else {
        Some(((span_ms / 10).max(MIN_PERIOD_MS), false))
    }
}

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

impl WindowPace {
    /// Past windows run out although the measured pace lasts (SC-058). The rate stays. A projection
    /// of at most 100% would contradict the warning.
    pub fn warned_by_history(self) -> Self {
        Self {
            state: PaceState::FastBurn,
            projected_used_bp: None,
            ..self
        }
    }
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

/// Computes pace state, even-pace mark, burn rate over the adapted period,
/// uncapped reset projection, and the run-out timestamp at the measured rate. Fast burn runs out
/// before the reset, On pace at or after it.
pub(crate) fn window_pace_detail(input: &PaceInput) -> (WindowPace, Option<i64>) {
    let Some(last) = input.points.last() else {
        return (not_available(None, None), None);
    };
    if last.used_percent > 100 {
        return (not_available(None, None), None);
    }
    let actual_used_bp = Some(i64::from(last.used_percent) * 100);
    if !input.fresh || !input.complete {
        return (not_available(actual_used_bp, None), None);
    }
    let t = last.at_ms;
    let Bounds::Fixed { start_ms, end_ms } = input.bounds else {
        return (not_available(actual_used_bp, None), None);
    };
    if end_ms <= start_ms || t < start_ms || t >= end_ms {
        return (not_available(actual_used_bp, None), None);
    }
    let Some(span_ms) = i128::from(end_ms).checked_sub(i128::from(start_ms)) else {
        return (not_available(actual_used_bp, None), None);
    };
    let Some(elapsed_ms) = i128::from(t).checked_sub(i128::from(start_ms)) else {
        return (not_available(actual_used_bp, None), None);
    };
    let Some(remaining_ms) = i128::from(end_ms).checked_sub(i128::from(t)) else {
        return (not_available(actual_used_bp, None), None);
    };
    let even_pace_bp =
        Rat::new(elapsed_ms.saturating_mul(FULL_BP), span_ms).and_then(Rat::round_i64);

    // Require consistent timestamps and non-decreasing usage within the generation.
    for pair in input.points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if a.used_percent > 100 || b.used_percent > 100 {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
        if b.at_ms < a.at_ms {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
        if b.at_ms == a.at_ms && b.used_percent != a.used_percent {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
        if b.used_percent < a.used_percent {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
    }

    let Some((period_ms, whole_days)) = pace_period(span_ms) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let Some(t_start) = i128::from(t).checked_sub(period_ms) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let Some(start_idx) = input
        .points
        .partition_point(|p| i128::from(p.at_ms) <= t_start)
        .checked_sub(1)
    else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let p_start = input.points[start_idx];
    if p_start.at_ms >= t {
        return (not_available(actual_used_bp, even_pace_bp), None);
    }

    // Sub-day periods reject gaps of 1/3 or more; whole-day periods reject gaps of 2/3 or more.
    for pair in input.points[start_idx..].windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let Some(gap) = i128::from(b.at_ms).checked_sub(i128::from(a.at_ms)) else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        let Some(lhs) = gap.checked_mul(3) else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        let Some(rhs) = (if whole_days {
            period_ms.checked_mul(2)
        } else {
            Some(period_ms)
        }) else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        if lhs >= rhs {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
    }

    let total_delta = i128::from(last.used_percent) - i128::from(p_start.used_percent);
    let Some(total_dt) = i128::from(t).checked_sub(i128::from(p_start.at_ms)) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    if total_delta == 0 {
        return (
            WindowPace {
                state: PaceState::Idle,
                even_pace_bp,
                rate_bp_per_hour: Some(0),
                projected_used_bp: None,
                actual_used_bp,
            },
            None,
        );
    }

    if !whole_days {
        let Some(t_mid) = i128::from(t).checked_sub(period_ms / 2) else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        let Some(mid_idx) = input
            .points
            .partition_point(|p| i128::from(p.at_ms) <= t_mid)
            .checked_sub(1)
        else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        let p_mid = input.points[mid_idx];
        if p_mid.at_ms <= p_start.at_ms || p_mid.at_ms >= t {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
        let first_delta = i128::from(p_mid.used_percent) - i128::from(p_start.used_percent);
        let second_delta = i128::from(last.used_percent) - i128::from(p_mid.used_percent);
        let first_dt = i128::from(p_mid.at_ms) - i128::from(p_start.at_ms);
        let second_dt = i128::from(t) - i128::from(p_mid.at_ms);
        if first_delta <= 0 || second_delta <= 0 {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
        // Reject halves whose rates differ by more than twofold.
        let (Some(lhs1), Some(rhs1), Some(lhs2), Some(rhs2)) = (
            first_delta.checked_mul(second_dt),
            second_delta
                .checked_mul(first_dt)
                .and_then(|v| v.checked_mul(2)),
            second_delta.checked_mul(first_dt),
            first_delta
                .checked_mul(second_dt)
                .and_then(|v| v.checked_mul(2)),
        ) else {
            return (not_available(actual_used_bp, even_pace_bp), None);
        };
        if lhs1 > rhs1 || lhs2 > rhs2 {
            return (not_available(actual_used_bp, even_pace_bp), None);
        }
    }

    let Some(u_end) = Rat::new(i128::from(last.used_percent) * 100, 1) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let Some(delta_bp) = Rat::new(total_delta * 100, 1) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let Some(rate_rat) = delta_bp.mul_ratio(i128::from(HOUR_MS), total_dt) else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let Some(projected_rat) = rate_rat
        .mul_ratio(remaining_ms, i128::from(HOUR_MS))
        .and_then(|extra| u_end.add(extra))
    else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    let (Some(rate_bp_per_hour), Some(projected_used_bp)) =
        (rate_rat.round_i64(), projected_rat.round_i64())
    else {
        return (not_available(actual_used_bp, even_pace_bp), None);
    };
    // A projection just above 100% can round back to 10,000 basis points.
    let fast = projected_rat.num > FULL_BP.saturating_mul(projected_rat.den);
    let state = if fast {
        PaceState::FastBurn
    } else {
        PaceState::OnPace
    };
    let run_out_at_ms = i128::from(100 - last.used_percent)
        .saturating_mul(total_dt)
        .checked_add(total_delta - 1)
        .and_then(|n| i64::try_from(n / total_delta).ok())
        .and_then(|ahead| t.checked_add(ahead))
        .map(|at| {
            if fast {
                at.min(end_ms.saturating_sub(1))
            } else {
                at
            }
        });
    (
        WindowPace {
            state,
            even_pace_bp,
            rate_bp_per_hour: Some(rate_bp_per_hour),
            projected_used_bp: Some(projected_used_bp),
            actual_used_bp,
        },
        run_out_at_ms,
    )
}

/// Computes pace state, even-pace mark, adapted-period burn rate and uncapped reset projection.
pub fn window_pace(input: &PaceInput) -> WindowPace {
    window_pace_detail(input).0
}
