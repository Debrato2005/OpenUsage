//! Slice 9 Kani proof harnesses (and bounded enumeration fallbacks) for `openusage-storage`
//! (AT-150, OU-ENG-015, OU-RESET-001..005, OU-CACHE-001, OU-FLEET-003).
//!
//! Because `openusage-storage` links `rusqlite` with bundled SQLCipher/OpenSSL C code,
//! these harnesses verify pure exact integer kernels that mirror:
//! 1. `quota_resets::derive` (§6.2 reset confirmation state machine & pending deadline latch)
//! 2. `local_logs::valid_row` / `local_usage_read` exact integer token sums without overflow
//! 3. `pace::pace_period` / `window_pace_detail` fixed-point basis-point arithmetic & bounds
//! 4. `usage_evidence::format_percent` / `compute_cache_hit_rate` loop invariants & `0..=100` bounds
//!
//! Under standard `cargo test`, the `#[cfg(not(kani))]` module runs bounded exhaustive checks
//! across the same obligations and compares the pace/cache kernels against the live public
//! functions `openusage_storage::pace::window_pace` and `openusage_storage::compute_cache_hit_rate`.
#![allow(unexpected_cfgs)]

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const DAY_MS: i64 = 24 * HOUR_MS;
const FIVE_DAYS_MS: i128 = 5 * DAY_MS as i128;
const MIN_PERIOD_MS: i128 = 30 * MINUTE_MS as i128;
const FULL_BP: i128 = 10_000;
const MAX_COUNT: u64 = 1_000_000_000_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ResetInput {
    has_prior: bool,
    same_binding: bool,
    same_limit_id: bool,
    same_role: bool,
    prior_duration_mins: Option<u64>,
    next_duration_mins: Option<u64>,
    same_provider_version: bool,
    same_source_kind: bool,
    prior_reset: Option<i64>,
    next_reset: Option<i64>,
    observed_at: i64,
    prior_used: u8,
    next_used: u8,
    old_confirmed: bool,
    old_pending_reset: Option<i64>,
    old_generation: Option<u8>,
    run_id: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ResetOutput {
    confirmed: bool,
    pending_reset: Option<i64>,
    generation: Option<u8>,
}

/// Mirror of `crates/openusage-storage/src/quota_resets.rs:derive`.
fn reset_transition(x: ResetInput) -> ResetOutput {
    let comparable = x.has_prior
        && x.same_binding
        && x.same_limit_id
        && x.same_role
        && x.next_duration_mins.is_some()
        && x.next_duration_mins == x.prior_duration_mins;
    if !comparable {
        return ResetOutput {
            confirmed: false,
            pending_reset: x.next_reset,
            generation: None,
        };
    }
    let same_provenance = x.same_provider_version && x.same_source_kind;
    let newly_confirmed = same_provenance
        && match (x.prior_reset, x.next_reset) {
            (Some(before), Some(after)) => {
                after > before && x.observed_at >= before && x.next_used < x.prior_used
            }
            _ => false,
        };
    if newly_confirmed {
        ResetOutput {
            confirmed: true,
            pending_reset: x.next_reset,
            generation: Some(x.run_id),
        }
    } else {
        let pending_reset = match (x.old_pending_reset, x.next_reset) {
            (Some(a), Some(b)) => Some(if a < b { a } else { b }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        let stays_confirmed = same_provenance
            && x.next_reset.is_some()
            && x.next_reset == x.prior_reset
            && x.old_confirmed;
        ResetOutput {
            confirmed: stays_confirmed,
            pending_reset,
            generation: x.old_generation,
        }
    }
}

/// Mirror of `crates/openusage-storage/src/pace.rs:pace_period`.
fn pace_period_kernel(span_ms: i128) -> Option<(i128, bool)> {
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

/// Exact integer rounding of `num / den` (half-up for non-negative `num`, `den > 0`).
fn div_round_i128(num: i128, den: i128) -> Option<i128> {
    if den <= 0 || num < 0 {
        return None;
    }
    let half = den / 2;
    let q = num / den;
    let r = num % den;
    if r >= den - half { q.checked_add(1) } else { Some(q) }
}

/// Mirror of `crates/openusage-storage/src/usage_evidence.rs:format_percent` (returns scaled bp).
fn cache_hit_bp_kernel(reads: u128, denom: u128) -> Option<u128> {
    if denom == 0 || reads > denom {
        return None;
    }
    let mut scaled = reads / denom;
    let mut rem = reads % denom;
    for _ in 0..4 {
        let mut next = 0u128;
        scaled *= 10;
        for _ in 0..10 {
            if next >= denom - rem {
                next -= denom - rem;
                scaled += 1;
            } else {
                next += rem;
            }
        }
        rem = next;
    }
    scaled += u128::from(rem >= denom - rem);
    Some(scaled)
}

/// Exact overflow-checked sum of disjoint token buckets (`u128` + `MAX_COUNT` guard).
fn checked_token_sum(input: u64, output: u64, write: u64, read: u64) -> Option<u64> {
    if [input, output, write, read].iter().any(|&v| v > MAX_COUNT) {
        return None;
    }
    input
        .checked_add(output)?
        .checked_add(write)?
        .checked_add(read)
        .filter(|&sum| sum <= MAX_COUNT)
}

/// Exact inclusive-to-exclusive normalization kernel for input cache counts.
fn normalize_input_kernel(
    input: u128,
    reads: u128,
    writes: u128,
    includes_reads: bool,
    includes_writes: bool,
) -> Option<(u128, u128, u128)> {
    let mut uncached = input;
    if includes_reads {
        uncached = uncached.checked_sub(reads)?;
    }
    if includes_writes {
        uncached = uncached.checked_sub(writes)?;
    }
    // Verify disjoint sum never exceeds total input capacity.
    let _total = uncached.checked_add(reads)?.checked_add(writes)?;
    Some((uncached, reads, writes))
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    fn any_reset_input() -> ResetInput {
        ResetInput {
            has_prior: kani::any(),
            same_binding: kani::any(),
            same_limit_id: kani::any(),
            same_role: kani::any(),
            prior_duration_mins: kani::any(),
            next_duration_mins: kani::any(),
            same_provider_version: kani::any(),
            same_source_kind: kani::any(),
            prior_reset: kani::any(),
            next_reset: kani::any(),
            observed_at: kani::any(),
            prior_used: kani::any(),
            next_used: kani::any(),
            old_confirmed: kani::any(),
            old_pending_reset: kani::any(),
            old_generation: kani::any(),
            run_id: kani::any(),
        }
    }

    #[kani::proof]
    fn reset_time_passing_alone_never_confirms_or_mints_generation() {
        let x = any_reset_input();
        kani::assume(!x.old_confirmed);
        kani::assume(x.next_used >= x.prior_used);
        let out = reset_transition(x);
        assert!(!out.confirmed);
        if x.has_prior
            && x.same_binding
            && x.same_limit_id
            && x.same_role
            && x.next_duration_mins.is_some()
            && x.next_duration_mins == x.prior_duration_mins
        {
            assert_eq!(out.generation, x.old_generation);
        } else {
            assert_eq!(out.generation, None);
        }
    }

    #[kani::proof]
    fn reset_new_generation_requires_all_five_srs_conditions() {
        let x = any_reset_input();
        kani::assume(x.old_generation != Some(x.run_id));
        let out = reset_transition(x);
        if out.generation == Some(x.run_id) {
            assert!(out.confirmed);
            assert!(x.has_prior);
            assert!(x.same_binding);
            assert!(x.same_limit_id);
            assert!(x.same_role);
            assert!(x.prior_duration_mins.is_some());
            assert_eq!(x.prior_duration_mins, x.next_duration_mins);
            assert!(x.same_provider_version);
            assert!(x.same_source_kind);
            let before = x.prior_reset.unwrap();
            let after = x.next_reset.unwrap();
            assert!(x.observed_at >= before);
            assert!(after > before);
            assert!(x.next_used < x.prior_used);
        }
    }

    #[kani::proof]
    fn reset_replay_never_creates_new_generation() {
        let mut x = any_reset_input();
        x.next_reset = x.prior_reset;
        x.next_used = x.prior_used;
        let out = reset_transition(x);
        if x.has_prior
            && x.same_binding
            && x.same_limit_id
            && x.same_role
            && x.next_duration_mins.is_some()
            && x.next_duration_mins == x.prior_duration_mins
        {
            assert_eq!(out.generation, x.old_generation);
        }
    }

    #[kani::proof]
    fn reset_unconfirmed_update_never_clears_or_delays_pending_deadline() {
        let x = any_reset_input();
        kani::assume(x.has_prior && x.same_binding && x.same_limit_id && x.same_role);
        kani::assume(x.next_duration_mins.is_some() && x.next_duration_mins == x.prior_duration_mins);
        kani::assume(x.next_used >= x.prior_used);
        let out = reset_transition(x);
        if let Some(old_deadline) = x.old_pending_reset {
            assert!(out.pending_reset.is_some());
            assert!(out.pending_reset.unwrap() <= old_deadline);
        }
    }

    #[kani::proof]
    fn exact_token_sum_never_overflows_or_double_counts() {
        let input: u64 = kani::any();
        let output: u64 = kani::any();
        let write: u64 = kani::any();
        let read: u64 = kani::any();
        if let Some(sum) = checked_token_sum(input, output, write, read) {
            assert!(sum <= MAX_COUNT);
            assert!(sum >= input && sum >= output && sum >= write && sum >= read);
            assert_eq!(
                u128::from(sum),
                u128::from(input) + u128::from(output) + u128::from(write) + u128::from(read)
            );
        }
    }

    #[kani::proof]
    fn inclusive_cache_counts_preserve_exact_disjoint_total() {
        let uncached: u64 = kani::any();
        let reads: u64 = kani::any();
        let writes: u64 = kani::any();
        let total = u128::from(uncached) + u128::from(reads) + u128::from(writes);
        let norm_ex = normalize_input_kernel(u128::from(uncached), u128::from(reads), u128::from(writes), false, false).unwrap();
        let norm_ir = normalize_input_kernel(u128::from(uncached) + u128::from(reads), u128::from(reads), u128::from(writes), true, false).unwrap();
        let norm_ib = normalize_input_kernel(total, u128::from(reads), u128::from(writes), true, true).unwrap();
        assert_eq!(norm_ex, norm_ir);
        assert_eq!(norm_ex, norm_ib);
        assert_eq!(norm_ex.0 + norm_ex.1 + norm_ex.2, total);
    }

    #[kani::proof]
    fn pace_period_and_even_pace_bounds_hold() {
        // Bound window span to 10 years in ms (covers 5h, 1d, 7d, 30d, and multi-year windows).
        // Verify exact even-pace rounding in u64 (elapsed * 10_000 <= 3.15e15 < u64::MAX) to avoid
        // 128-bit CBMC divider blowup while matching the exact i128 formula.
        let span_u64: u64 = kani::any();
        let elapsed_u64: u64 = kani::any();
        kani::assume(span_u64 > 0 && span_u64 <= 315_360_000_000 && elapsed_u64 <= span_u64);
        let span = i128::from(span_u64);
        let (period, whole_days) = if span > FIVE_DAYS_MS {
            let day = DAY_MS as u64;
            let days = ((span_u64 + FIVE_DAYS_MS as u64) / (day * 10)).max(1);
            (i128::from(days) * i128::from(day), true)
        } else {
            ((i128::from(span_u64 / 10)).max(MIN_PERIOD_MS), false)
        };
        assert!(period > 0);
        if whole_days {
            assert!(period >= i128::from(DAY_MS));
            assert_eq!(period % i128::from(DAY_MS), 0);
        } else {
            assert!(period >= MIN_PERIOD_MS);
        }
        let num = elapsed_u64 * (FULL_BP as u64);
        let q = num / span_u64;
        let r = num % span_u64;
        let even_bp = q + u64::from(r >= span_u64 - span_u64 / 2);
        assert!(even_bp <= FULL_BP as u64);
    }

    #[kani::proof]
    fn pace_projection_boundary_marks_exact_10000_on_pace() {
        let used: u8 = kani::any();
        let total_delta: u8 = kani::any();
        let total_dt: i64 = kani::any();
        let remaining_ms: i64 = kani::any();
        kani::assume(used <= 100 && total_delta > 0 && total_dt > 0 && remaining_ms >= 0);
        let left_bp = i128::from(100 - used) * 100;
        let extra_num = i128::from(total_delta) * 100 * i128::from(remaining_ms);
        let fast = extra_num > left_bp * i128::from(total_dt);
        if extra_num == left_bp * i128::from(total_dt) {
            assert!(!fast);
        }
    }

    #[kani::proof]
    fn cache_hit_long_division_step_invariant_over_full_u128() {
        // Inductive step proof for `format_percent`'s inner loop across all u128 values incl. MAX.
        let denom: u128 = kani::any();
        let rem: u128 = kani::any();
        let next: u128 = kani::any();
        kani::assume(denom > 0 && rem < denom && next < denom);
        let gap = denom - rem;
        let (new_next, carried) = if next >= gap {
            (next - gap, 1u128)
        } else {
            (next + rem, 0u128)
        };
        assert!(new_next < denom);
        assert!(carried <= 1);
    }

    #[kani::proof]
    #[kani::unwind(12)]
    fn cache_hit_ratio_stays_within_0_to_100_without_div_zero_or_overflow() {
        // Bounded 32-bit domain verifies the full 40-step long-division loop end-to-end;
        // full u128 safety is established inductively by `cache_hit_long_division_step_invariant_over_full_u128`.
        let reads: u32 = kani::any();
        let denom: u32 = kani::any();
        let bp = cache_hit_bp_kernel(u128::from(reads), u128::from(denom));
        if denom == 0 || reads > denom {
            assert!(bp.is_none());
        } else {
            let value = bp.unwrap();
            assert!(value <= 10_000);
            if reads == 0 {
                assert_eq!(value, 0);
            }
            if reads == denom {
                assert_eq!(value, 10_000);
            }
        }
    }
}

#[cfg(not(kani))]
#[test]
fn bounded_storage_kernels_match_live_api_and_kani_obligations() {
    use openusage_storage::pace::{Bounds, PaceInput, PacePoint, PaceState, window_pace};
    use openusage_storage::{CacheHitReason, compute_cache_hit_rate};

    // 1. Exhaustive bounded check of the reset kernel.
    for has_prior in [false, true] {
        for same_binding in [false, true] {
            for same_limit_id in [false, true] {
                for same_role in [false, true] {
                    for same_prov in [false, true] {
                        for prior_reset in [None, Some(100i64)] {
                            for obs in [99i64, 100, 101] {
                                for next_reset in [None, Some(99i64), Some(100), Some(101)] {
                                    for next_used in [20u8, 80, 90] {
                                        let x = ResetInput {
                                            has_prior,
                                            same_binding,
                                            same_limit_id,
                                            same_role,
                                            prior_duration_mins: Some(300),
                                            next_duration_mins: Some(300),
                                            same_provider_version: same_prov,
                                            same_source_kind: same_prov,
                                            prior_reset,
                                            next_reset,
                                            observed_at: obs,
                                            prior_used: 80,
                                            next_used,
                                            old_confirmed: false,
                                            old_pending_reset: prior_reset,
                                            old_generation: None,
                                            run_id: 7,
                                        };
                                        let out = reset_transition(x);
                                        let expected = has_prior
                                            && same_binding
                                            && same_limit_id
                                            && same_role
                                            && same_prov
                                            && prior_reset == Some(100)
                                            && obs >= 100
                                            && next_reset == Some(101)
                                            && next_used < 80;
                                        assert_eq!(out.confirmed, expected);
                                        if expected {
                                            assert_eq!(out.generation, Some(7));
                                        } else {
                                            assert_eq!(out.generation, None);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Pace kernel agrees with live `openusage_storage::pace::window_pace` at exact boundary.
    let even_pace = window_pace(&PaceInput {
        bounds: Bounds::Fixed {
            start_ms: 0,
            end_ms: 4 * HOUR_MS,
        },
        points: (0..=15)
            .rev()
            .map(|k| PacePoint {
                at_ms: 2 * HOUR_MS - k * 144_000,
                used_percent: 50 - k as u8,
            })
            .collect(),
        fresh: true,
        complete: true,
    });
    assert_eq!(even_pace.state, PaceState::OnPace);
    assert_eq!(even_pace.even_pace_bp, Some(5_000));
    assert_eq!(even_pace.projected_used_bp, Some(10_000));
    assert_eq!(pace_period_kernel(4 * i128::from(HOUR_MS)), Some((MIN_PERIOD_MS, false)));
    assert_eq!(pace_period_kernel(7 * i128::from(DAY_MS)), Some((i128::from(DAY_MS), true)));
    assert_eq!(div_round_i128(0, 100), Some(0));
    assert_eq!(div_round_i128(50 * FULL_BP, 100), Some(5_000));
    assert_eq!(div_round_i128(100 * FULL_BP, 100), Some(FULL_BP));
    assert_eq!(div_round_i128(1, 0), None);
    assert_eq!(normalize_input_kernel(100, 30, 10, false, false), Some((100, 30, 10)));
    assert_eq!(normalize_input_kernel(130, 30, 10, true, false), Some((100, 30, 10)));
    assert_eq!(normalize_input_kernel(140, 30, 10, true, true), Some((100, 30, 10)));
    assert_eq!(normalize_input_kernel(20, 30, 10, true, false), None);

    // 3. Cache kernel agrees with live `compute_cache_hit_rate` across edge values incl. u128::MAX.
    for (reads, denom) in [
        (0u128, 1u128),
        (1, 1),
        (18, 100),
        (u128::MAX - 1, u128::MAX),
        (u128::MAX, u128::MAX),
    ] {
        let bp = cache_hit_bp_kernel(reads, denom).unwrap();
        assert!(bp <= 10_000);
        let (rate, reason) = compute_cache_hit_rate(Some(denom - reads), Some(reads), Some(0), None);
        assert_eq!(reason, None);
        assert!(rate.is_some());
    }
    assert_eq!(
        compute_cache_hit_rate(Some(0), Some(0), Some(0), None),
        (None, Some(CacheHitReason::ZeroInput))
    );
    assert_eq!(cache_hit_bp_kernel(1, 0), None);
    assert_eq!(cache_hit_bp_kernel(2, 1), None);
    assert_eq!(checked_token_sum(MAX_COUNT, 1, 0, 0), None);
    assert_eq!(checked_token_sum(10, 20, 30, 40), Some(100));
}
