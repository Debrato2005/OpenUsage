//! Slice 9 Kani proof harnesses (and bounded live-API equivalence checks) for `openusage-storage`
//! (AT-150, OU-ENG-015, OU-RESET-001..005, OU-CACHE-001, OU-FLEET-003).
//!
//! Because `openusage-storage` links `rusqlite` with bundled SQLCipher/OpenSSL C code:
//! 1. `pace` is included directly via `#[cfg(kani)] #[path = "../src/pace.rs"]` so Kani verifies
//!    live `pace::pace_period` and live `pace::window_pace` with zero mirror drift.
//! 2. `reset_transition` mirrors `quota_resets::derive` (§6.2 reset confirmation state machine &
//!    pending deadline latch) and is cross-checked directly against live `Storage::accept_quota`
//!    for `(state, pending_reset_at_unix, generation_run_id)` across all 468 AT-150 pairs plus
//!    multi-step post-confirmation transitions under `cargo test`.
//! 3. `checked_token_sum`, `normalize_input_kernel`, and `cache_hit_bp_kernel` verify pure exact
//!    integer kernels; `cache_hit_bp_kernel` is compared against live `compute_cache_hit_rate`'s
//!    exact formatted string and basis points under `cargo test`.
#![allow(unexpected_cfgs)]

#[cfg(kani)]
#[path = "../src/pace.rs"]
mod pace;

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
#[cfg(kani)]
const DAY_MS: i64 = 24 * HOUR_MS;
#[cfg(kani)]
const FIVE_DAYS_MS: i128 = 5 * DAY_MS as i128;
#[cfg(kani)]
const MIN_PERIOD_MS: i128 = 30 * MINUTE_MS as i128;
#[cfg(kani)]
const TEN_YEARS_MINS: u64 = 10 * 365 * 24 * 60;
#[cfg(kani)]
const TEN_YEARS_MS: i64 = 10 * 365 * DAY_MS;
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
/// Cross-checked directly against live `Storage::accept_quota` under `#[cfg(not(kani))]`.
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
        kani::assume(
            x.next_duration_mins.is_some() && x.next_duration_mins == x.prior_duration_mins,
        );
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
        let norm_ex = normalize_input_kernel(
            u128::from(uncached),
            u128::from(reads),
            u128::from(writes),
            false,
            false,
        )
        .unwrap();
        let norm_ir = normalize_input_kernel(
            u128::from(uncached) + u128::from(reads),
            u128::from(reads),
            u128::from(writes),
            true,
            false,
        )
        .unwrap();
        let norm_ib =
            normalize_input_kernel(total, u128::from(reads), u128::from(writes), true, true)
                .unwrap();
        assert_eq!(norm_ex, norm_ir);
        assert_eq!(norm_ex, norm_ib);
        assert_eq!(norm_ex.0 + norm_ex.1 + norm_ex.2, total);
    }

    #[kani::proof]
    fn pace_period_live_bounds_hold_up_to_ten_years() {
        // Verifies live `pace::pace_period` from `../src/pace.rs` directly across
        // non-positive spans through 10 years in milliseconds (`315_360_000_000` ms).
        // Wider millisecond ranges are covered by proptest in `tests/properties.rs`.
        let span_ms: i64 = kani::any();
        kani::assume(span_ms <= TEN_YEARS_MS);
        let span = i128::from(span_ms);
        let result = pace::pace_period(span);
        if span <= 0 {
            assert!(result.is_none());
        } else {
            let (period, whole_days) = result.unwrap();
            assert!(period > 0);
            if span > FIVE_DAYS_MS {
                assert!(whole_days);
                assert!(period >= i128::from(DAY_MS));
                assert_eq!(period % i128::from(DAY_MS), 0);
            } else {
                assert!(!whole_days);
                assert!(period >= MIN_PERIOD_MS);
            }
        }
    }

    #[kani::proof]
    fn pace_even_pace_bound_up_to_ten_years_minutes() {
        // Bounded domain: span `s` and elapsed `e` up to `5_256_000` (10 years in minutes).
        // Avoids symbolic 128-bit division bit-blasting via the exact inequality:
        // `floor((e * 10_000 + s / 2) / s) <= 10_000  <==>  e * 10_000 + s / 2 < 10_001 * s`.
        // Wider millisecond ranges are covered by proptest in `tests/properties.rs`.
        let s: u64 = kani::any();
        let e: u64 = kani::any();
        kani::assume(s > 0 && s <= TEN_YEARS_MINS && e <= s);
        assert!(e * 10_000 + s / 2 < 10_001 * s);
        if e == 0 {
            assert!(e * 10_000 + s / 2 < s);
        }
        if e == s {
            assert!(10_000 * s <= e * 10_000 + s / 2);
        }
    }

    #[kani::proof]
    #[kani::unwind(6)]
    fn pace_projection_boundary_uses_live_window_pace() {
        // Verifies live `pace::window_pace` from `../src/pace.rs` on a 7-day fixed window
        // (elapsed 4d, remaining 3d, 3 points spaced 12h apart within the 2/3-day gap limit)
        // across all `0 <= u0 <= u1 <= u2 <= 100`.
        let u0: u8 = kani::any();
        let u1: u8 = kani::any();
        let u2: u8 = kani::any();
        kani::assume(u0 <= u1 && u1 <= u2 && u2 <= 100);
        let res = pace::window_pace(&pace::PaceInput {
            bounds: pace::Bounds::Fixed {
                start_ms: 0,
                end_ms: 7 * DAY_MS,
            },
            points: vec![
                pace::PacePoint {
                    at_ms: 3 * DAY_MS,
                    used_percent: u0,
                },
                pace::PacePoint {
                    at_ms: 3 * DAY_MS + 12 * HOUR_MS,
                    used_percent: u1,
                },
                pace::PacePoint {
                    at_ms: 4 * DAY_MS,
                    used_percent: u2,
                },
            ],
            fresh: true,
            complete: true,
        });
        assert_eq!(res.even_pace_bp, Some(5_714));
        assert_eq!(res.actual_used_bp, Some(i64::from(u2) * 100));
        if u2 == u0 {
            assert_eq!(res.state, pace::PaceState::Idle);
            assert_eq!(res.rate_bp_per_hour, Some(0));
            assert_eq!(res.projected_used_bp, None);
        } else {
            let proj_pct = u16::from(u2) + 3 * u16::from(u2 - u0);
            assert_eq!(res.projected_used_bp, Some(i64::from(proj_pct) * 100));
            if proj_pct <= 100 {
                assert_eq!(res.state, pace::PaceState::OnPace);
            } else {
                assert_eq!(res.state, pace::PaceState::FastBurn);
            }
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
fn format_bp(bp: u128) -> String {
    let (whole, frac) = (bp / 100, bp % 100);
    if frac == 0 {
        whole.to_string()
    } else if frac.is_multiple_of(10) {
        format!("{whole}.{}", frac / 10)
    } else {
        format!("{whole}.{frac:02}")
    }
}

#[cfg(not(kani))]
fn uuid_for(n: u32) -> String {
    format!("{n:08x}-0000-4000-8000-000000000000")
}

#[cfg(not(kani))]
fn utc_at(unix: i64) -> String {
    assert!((0..=4_102_444_800).contains(&unix));
    let days = unix.div_euclid(86_400) + 719_468;
    let seconds = unix.rem_euclid(86_400);
    let era = days.div_euclid(146_097);
    let day_of_era = days - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_part = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_part + 2) / 5 + 1;
    let month = month_part + if month_part < 10 { 3 } else { -9 };
    let year = year + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.000Z",
        seconds / 3_600,
        seconds % 3_600 / 60,
        seconds % 60
    )
}

#[cfg(not(kani))]
#[allow(clippy::too_many_arguments)]
fn make_reading(
    run_id: u32,
    profile_id: u32,
    home_id: u32,
    binding_id: u32,
    provider_version: &str,
    source_kind: openusage_storage::ActivitySourceKind,
    observed_unix: i64,
    limit_id: &str,
    secondary: bool,
    window: openusage_storage::QuotaWindow,
) -> openusage_storage::QuotaReading {
    let observed = utc_at(observed_unix);
    let run = uuid_for(run_id);
    let profile = uuid_for(profile_id);
    let binding = uuid_for(binding_id);
    let (primary, sec) = if secondary {
        (None, Some(window))
    } else {
        (Some(window), None)
    };
    openusage_storage::QuotaReading {
        run_id: run.clone(),
        binding: openusage_storage::ProfileBinding {
            profile_id: profile.clone(),
            home_reference: uuid_for(home_id),
            binding_id: binding.clone(),
        },
        identity_evidence: openusage_storage::ProfileIdentityEvidence {
            email: "synthetic-kani@example.invalid".into(),
            plan: Some("synthetic-plan".into()),
        },
        provider_version: provider_version.into(),
        source_kind,
        started_at_utc: observed.clone(),
        observed_at_utc: observed.clone(),
        completed_at_utc: observed.clone(),
        limits: vec![openusage_storage::QuotaLimit {
            limit_id: limit_id.into(),
            limit_name: Some("Synthetic window".into()),
            primary,
            secondary: sec,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }],
        available_reset_credits: None,
        reset_credit_details: None,
        evidence: Some(openusage_storage::ReadingEvidenceInput {
            context: openusage_storage::ReadingEvidenceContext {
                method: openusage_storage::EvidenceMethod::Quota,
                run_id: run,
                profile_id: profile,
                binding_id: binding,
                provider_version: provider_version.into(),
                source_kind,
                observed_at_utc: observed,
            },
            adapter_revision: 1,
            response: openusage_storage::ResponseEvidenceInput {
                projection_version: 1,
                redacted_response_hash: "a".repeat(64),
                format_fingerprint: "b".repeat(64),
                unused_fields: vec![],
            },
        }),
    }
}

#[cfg(not(kani))]
fn binding_for(
    r: &openusage_storage::QuotaReading,
    prev: Option<String>,
) -> openusage_storage::ProfileBindingInput {
    openusage_storage::ProfileBindingInput {
        profile_id: r.binding.profile_id.clone(),
        expected_home_reference: r.binding.home_reference.clone(),
        expected_previous_binding_id: prev,
        new_binding_id: r.binding.binding_id.clone(),
        evidence: r.identity_evidence.clone(),
        observed_at_utc: r.observed_at_utc.clone(),
    }
}

#[cfg(not(kani))]
#[test]
fn bounded_storage_kernels_match_live_api_and_kani_obligations() {
    use openusage_storage::pace::{Bounds, PaceInput, PacePoint, PaceState, window_pace};
    use openusage_storage::{
        ActivitySourceKind, CacheHitReason, QuotaResetState, QuotaWindow, Storage,
        compute_cache_hit_rate,
    };

    const KEY: [u8; 32] = [0x92; 32];
    const DEADLINE: i64 = 1_750_000_000;

    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    let dir = builder.tempdir().unwrap();
    let mut db = Storage::create(&dir.path().join("mirror.db"), &KEY).unwrap();
    let mut seq = 1_000u32;

    // 1. Cross-check `reset_transition` mirror's (state, pending_reset_at_unix, generation_run_id)
    //    directly against live `quota_resets::derive` via `Storage::accept_quota` across all 468
    //    AT-150 transition pairs (including `(None, None)` duration).
    let mut specs = Vec::new();
    for same_provider_version in [false, true] {
        for same_source_kind in [false, true] {
            for obs_at in [DEADLINE - 1, DEADLINE, DEADLINE + 1] {
                for next_reset in [None, Some(DEADLINE - 1), Some(DEADLINE), Some(DEADLINE + 1)] {
                    for next_used in [20u8, 80, 90] {
                        specs.push((
                            true,
                            true,
                            true,
                            true,
                            Some(300u64),
                            Some(300u64),
                            same_provider_version,
                            same_source_kind,
                            Some(DEADLINE),
                            obs_at,
                            next_reset,
                            next_used,
                        ));
                    }
                }
            }
        }
    }
    for (has_prior, same_binding, same_limit_id, same_role, prior_dur, next_dur, prior_reset) in [
        (
            false,
            true,
            true,
            true,
            Some(300),
            Some(300),
            Some(DEADLINE),
        ),
        (
            true,
            false,
            true,
            true,
            Some(300),
            Some(300),
            Some(DEADLINE),
        ),
        (
            true,
            true,
            false,
            true,
            Some(300),
            Some(300),
            Some(DEADLINE),
        ),
        (
            true,
            true,
            true,
            false,
            Some(300),
            Some(300),
            Some(DEADLINE),
        ),
        (true, true, true, true, None, Some(300), Some(DEADLINE)),
        (true, true, true, true, Some(300), None, Some(DEADLINE)),
        (true, true, true, true, None, None, Some(DEADLINE)),
        (true, true, true, true, Some(300), Some(301), Some(DEADLINE)),
        (true, true, true, true, Some(300), Some(300), None),
    ] {
        for obs_at in [DEADLINE - 1, DEADLINE, DEADLINE + 1] {
            for next_reset in [None, Some(DEADLINE - 1), Some(DEADLINE), Some(DEADLINE + 1)] {
                for next_used in [20u8, 80, 90] {
                    specs.push((
                        has_prior,
                        same_binding,
                        same_limit_id,
                        same_role,
                        prior_dur,
                        next_dur,
                        true,
                        true,
                        prior_reset,
                        obs_at,
                        next_reset,
                        next_used,
                    ));
                }
            }
        }
    }
    assert_eq!(specs.len(), 468);

    for (
        has_prior,
        same_binding,
        same_limit_id,
        same_role,
        prior_dur,
        next_dur,
        same_ver,
        same_src,
        prior_reset,
        obs_at,
        next_reset,
        next_used,
    ) in specs
    {
        seq += 10;
        let (profile_id, home_id, binding_a) = (seq, seq + 1, seq + 2);
        let binding_b = if same_binding { binding_a } else { seq + 3 };
        let (run_a, run_b) = (seq + 4, seq + 5);
        db.create_profile(
            &uuid_for(profile_id),
            &format!("Mirror {profile_id}"),
            &uuid_for(home_id),
        )
        .unwrap();
        if has_prior {
            let prior = make_reading(
                run_a,
                profile_id,
                home_id,
                binding_a,
                "0.163.0",
                ActivitySourceKind::TestFixture,
                1_700_000_000,
                "codex",
                false,
                QuotaWindow {
                    used_percent: 80,
                    window_duration_mins: prior_dur,
                    resets_at_unix: prior_reset,
                },
            );
            db.accept_quota(prior.clone(), Some(binding_for(&prior, None)))
                .unwrap();
        }
        let next = make_reading(
            run_b,
            profile_id,
            home_id,
            binding_b,
            if same_ver { "0.163.0" } else { "0.164.0" },
            if same_src {
                ActivitySourceKind::TestFixture
            } else {
                ActivitySourceKind::OfficialArtifact
            },
            obs_at,
            if same_limit_id { "codex" } else { "other" },
            !same_role,
            QuotaWindow {
                used_percent: next_used,
                window_duration_mins: next_dur,
                resets_at_unix: next_reset,
            },
        );
        let assoc = if !has_prior {
            Some(binding_for(&next, None))
        } else if !same_binding {
            Some(binding_for(&next, Some(uuid_for(binding_a))))
        } else {
            None
        };
        db.accept_quota(next, assoc).unwrap();
        let saved = db.current_quota(&uuid_for(profile_id)).unwrap().unwrap();
        let live = &saved.reset_assessments[0];
        let mirror = reset_transition(ResetInput {
            has_prior,
            same_binding,
            same_limit_id,
            same_role,
            prior_duration_mins: prior_dur,
            next_duration_mins: next_dur,
            same_provider_version: same_ver,
            same_source_kind: same_src,
            prior_reset,
            next_reset,
            observed_at: obs_at,
            prior_used: 80,
            next_used,
            old_confirmed: false,
            old_pending_reset: prior_reset,
            old_generation: None,
            run_id: 2,
        });
        assert_eq!(live.state == QuotaResetState::Confirmed, mirror.confirmed);
        assert_eq!(live.pending_reset_at_unix, mirror.pending_reset);
        assert_eq!(
            live.generation_run_id,
            mirror.generation.map(|_| uuid_for(run_b))
        );
    }

    // 2. Cross-check 3-step post-confirmation transitions (stay confirmed, pending latch,
    //    provenance change, incompatible duration, and second confirmed generation).
    for (step3_ver, step3_src, step3_dur, step3_obs, step3_reset, step3_used) in [
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 50,
            Some(DEADLINE + 100),
            25,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 50,
            Some(DEADLINE + 200),
            25,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 50,
            Some(DEADLINE + 50),
            25,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 50,
            None,
            25,
        ),
        (
            "0.164.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 50,
            Some(DEADLINE + 100),
            25,
        ),
        (
            "0.163.0",
            ActivitySourceKind::OfficialArtifact,
            Some(300),
            DEADLINE + 50,
            Some(DEADLINE + 100),
            25,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            None,
            DEADLINE + 100,
            Some(DEADLINE + 200),
            10,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(301),
            DEADLINE + 100,
            Some(DEADLINE + 200),
            10,
        ),
        (
            "0.163.0",
            ActivitySourceKind::TestFixture,
            Some(300),
            DEADLINE + 100,
            Some(DEADLINE + 200),
            10,
        ),
    ] {
        seq += 10;
        let (profile_id, home_id, binding_id, run_a, run_b, run_c) =
            (seq, seq + 1, seq + 2, seq + 3, seq + 4, seq + 5);
        db.create_profile(
            &uuid_for(profile_id),
            &format!("Mirror3 {profile_id}"),
            &uuid_for(home_id),
        )
        .unwrap();
        let r1 = make_reading(
            run_a,
            profile_id,
            home_id,
            binding_id,
            "0.163.0",
            ActivitySourceKind::TestFixture,
            1_700_000_000,
            "codex",
            false,
            QuotaWindow {
                used_percent: 80,
                window_duration_mins: Some(300),
                resets_at_unix: Some(DEADLINE),
            },
        );
        db.accept_quota(r1.clone(), Some(binding_for(&r1, None)))
            .unwrap();
        let r2 = make_reading(
            run_b,
            profile_id,
            home_id,
            binding_id,
            "0.163.0",
            ActivitySourceKind::TestFixture,
            DEADLINE,
            "codex",
            false,
            QuotaWindow {
                used_percent: 20,
                window_duration_mins: Some(300),
                resets_at_unix: Some(DEADLINE + 100),
            },
        );
        db.accept_quota(r2, None).unwrap();
        let r3 = make_reading(
            run_c,
            profile_id,
            home_id,
            binding_id,
            step3_ver,
            step3_src,
            step3_obs,
            "codex",
            false,
            QuotaWindow {
                used_percent: step3_used,
                window_duration_mins: step3_dur,
                resets_at_unix: step3_reset,
            },
        );
        db.accept_quota(r3, None).unwrap();
        let saved = db.current_quota(&uuid_for(profile_id)).unwrap().unwrap();
        let live = &saved.reset_assessments[0];
        let mirror = reset_transition(ResetInput {
            has_prior: true,
            same_binding: true,
            same_limit_id: true,
            same_role: true,
            prior_duration_mins: Some(300),
            next_duration_mins: step3_dur,
            same_provider_version: step3_ver == "0.163.0",
            same_source_kind: step3_src == ActivitySourceKind::TestFixture,
            prior_reset: Some(DEADLINE + 100),
            next_reset: step3_reset,
            observed_at: step3_obs,
            prior_used: 20,
            next_used: step3_used,
            old_confirmed: true,
            old_pending_reset: Some(DEADLINE + 100),
            old_generation: Some(2),
            run_id: 3,
        });
        assert_eq!(live.state == QuotaResetState::Confirmed, mirror.confirmed);
        assert_eq!(live.pending_reset_at_unix, mirror.pending_reset);
        let expected_gen = mirror.generation.map(|id| match id {
            2 => uuid_for(run_b),
            3 => uuid_for(run_c),
            _ => unreachable!(),
        });
        assert_eq!(live.generation_run_id, expected_gen);
    }

    // 3. Pace boundary agrees with live `openusage_storage::pace::window_pace`.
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
    assert_eq!(
        normalize_input_kernel(100, 30, 10, false, false),
        Some((100, 30, 10))
    );
    assert_eq!(
        normalize_input_kernel(130, 30, 10, true, false),
        Some((100, 30, 10))
    );
    assert_eq!(
        normalize_input_kernel(140, 30, 10, true, true),
        Some((100, 30, 10))
    );
    assert_eq!(normalize_input_kernel(20, 30, 10, true, false), None);

    // 4. Cache kernel exact output value agrees with live `compute_cache_hit_rate` (string + bp).
    for (reads, denom) in [
        (0u128, 1u128),
        (1, 1),
        (18, 100),
        (1, 3),
        (2, 3),
        (1, 200),
        (1, 2_000),
        (1, 20_000),
        (1, 20_001),
        (99_995, 100_000),
        (u128::MAX - 1, u128::MAX),
        (u128::MAX, u128::MAX),
    ] {
        let bp = cache_hit_bp_kernel(reads, denom).unwrap();
        assert!(bp <= 10_000);
        let (rate, reason) =
            compute_cache_hit_rate(Some(denom - reads), Some(reads), Some(0), None);
        assert_eq!(reason, None);
        assert_eq!(rate, Some(format_bp(bp)), "mismatch for {reads}/{denom}");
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

/// Multi-window regression test killing `quota_resets.rs:88` `&&` -> `||`:
/// `old.limit_id == limit.limit_id && old.window_role == role` must never let one window's
/// confirmation state, generation run ID, or pending reset leak into a sibling window (same
/// `limit_id`, opposite role) or another limit (different `limit_id`, same role).
#[cfg(not(kani))]
#[test]
fn quota_reset_multi_window_keeps_primary_and_secondary_assessments_separate() {
    use openusage_storage::{
        ActivitySourceKind, ProfileAuthMode, ProfileBinding, ProfileIdentityEvidence,
        ProfileProvider, QuotaLimit, QuotaReading, QuotaResetState, QuotaWindow, QuotaWindowRole,
        ReadingEvidenceContext, ReadingEvidenceInput, ResponseEvidenceInput, Storage,
    };

    const KEY: [u8; 32] = [0x93; 32];
    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    let dir = builder.tempdir().unwrap();
    let db_path = dir.path().join("multi-window.db");
    let mut db = Storage::create(&db_path, &KEY).unwrap();

    let profile_id = uuid_for(10);
    let home_id = uuid_for(20);
    let binding_id = uuid_for(30);
    db.create_profile_for(
        &profile_id,
        "Synthetic Multi-Window",
        &home_id,
        ProfileProvider::Codex,
        ProfileAuthMode::DeviceCode,
    )
    .unwrap();

    let build_packet = |run_num: u32,
                        observed_unix: i64,
                        codex_primary: QuotaWindow,
                        codex_secondary: QuotaWindow,
                        other_primary: QuotaWindow,
                        other_secondary: QuotaWindow| {
        let run_id = uuid_for(run_num);
        let observed = utc_at(observed_unix);
        QuotaReading {
            run_id: run_id.clone(),
            binding: ProfileBinding {
                profile_id: profile_id.clone(),
                home_reference: home_id.clone(),
                binding_id: binding_id.clone(),
            },
            identity_evidence: ProfileIdentityEvidence {
                email: "synthetic-mw@example.invalid".into(),
                plan: Some("synthetic-plan".into()),
            },
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: observed.clone(),
            observed_at_utc: observed.clone(),
            completed_at_utc: observed.clone(),
            limits: vec![
                QuotaLimit {
                    limit_id: "codex".into(),
                    limit_name: Some("Codex".into()),
                    primary: Some(codex_primary),
                    secondary: Some(codex_secondary),
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                },
                QuotaLimit {
                    limit_id: "other".into(),
                    limit_name: Some("Other".into()),
                    primary: Some(other_primary),
                    secondary: Some(other_secondary),
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                },
            ],
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: Some(ReadingEvidenceInput {
                context: ReadingEvidenceContext {
                    method: openusage_storage::EvidenceMethod::Quota,
                    run_id,
                    profile_id: profile_id.clone(),
                    binding_id: binding_id.clone(),
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    observed_at_utc: observed,
                },
                adapter_revision: 1,
                response: ResponseEvidenceInput {
                    projection_version: 1,
                    redacted_response_hash: "c".repeat(64),
                    format_fingerprint: "d".repeat(64),
                    unused_fields: vec![],
                },
            }),
        }
    };

    let win = |used_percent: u8, mins: u64, reset: i64| QuotaWindow {
        used_percent,
        window_duration_mins: Some(mins),
        resets_at_unix: Some(reset),
    };

    let r0 = build_packet(
        100,
        1_000,
        win(80, 300, 1_000),
        win(50, 10_080, 5_000),
        win(70, 300, 1_000),
        win(90, 10_080, 900),
    );
    db.accept_quota(r0.clone(), Some(binding_for(&r0, None)))
        .unwrap();

    // r1 confirms codex/primary and other/secondary while leaving codex/secondary and other/primary unconfirmed.
    let r1 = build_packet(
        101,
        2_000,
        win(10, 300, 20_000),
        win(60, 10_080, 5_000),
        win(75, 300, 1_000),
        win(10, 10_080, 30_000),
    );
    db.accept_quota(r1.clone(), None).unwrap();

    // r2 must look up each exact (limit_id, window_role) predecessor independently.
    let r2 = build_packet(
        102,
        2_100,
        win(15, 300, 20_000),
        win(65, 10_080, 5_000),
        win(78, 300, 1_000),
        win(12, 10_080, 30_000),
    );
    db.accept_quota(r2, None).unwrap();

    let assert_all = |saved: &openusage_storage::StoredQuota| {
        let find = |limit_id: &str, role: QuotaWindowRole| {
            saved
                .reset_assessments
                .iter()
                .find(|a| a.limit_id == limit_id && a.window_role == role)
                .unwrap_or_else(|| panic!("missing assessment for ({limit_id}, {role:?})"))
        };
        let cp = find("codex", QuotaWindowRole::Primary);
        assert_eq!(cp.state, QuotaResetState::Confirmed);
        assert_eq!(cp.pending_reset_at_unix, Some(20_000));
        assert_eq!(cp.generation_run_id, Some(uuid_for(101)));

        let cs = find("codex", QuotaWindowRole::Secondary);
        assert_eq!(cs.state, QuotaResetState::NotConfirmed);
        assert_eq!(cs.pending_reset_at_unix, Some(5_000));
        assert_eq!(cs.generation_run_id, None);

        let op = find("other", QuotaWindowRole::Primary);
        assert_eq!(op.state, QuotaResetState::NotConfirmed);
        assert_eq!(op.pending_reset_at_unix, Some(1_000));
        assert_eq!(op.generation_run_id, None);

        let os = find("other", QuotaWindowRole::Secondary);
        assert_eq!(os.state, QuotaResetState::Confirmed);
        assert_eq!(os.pending_reset_at_unix, Some(30_000));
        assert_eq!(os.generation_run_id, Some(uuid_for(101)));
    };

    let saved = db.current_quota(&profile_id).unwrap().unwrap();
    assert_all(&saved);

    let snapshot = db.backup_snapshot().unwrap();
    openusage_storage::validate_backup_snapshot(
        &snapshot.bytes,
        openusage_storage::CURRENT_SCHEMA_VERSION,
    )
    .unwrap();
    drop(db);
    let reopened = Storage::open(&db_path, &KEY).unwrap();
    assert_all(&reopened.current_quota(&profile_id).unwrap().unwrap());
}
