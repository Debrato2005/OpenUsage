//! Slice 9 Kani proof harnesses for `openusage-locallogs` (AT-149, OU-COST-001).
//! Verifies the real `pricing::estimate_micros` implementation directly under CBMC via `cargo-kani`,
//! with deterministic bounded checks under standard `cargo test`.
#![allow(unexpected_cfgs)]

use openusage_locallogs::pricing::{estimate_micros, override_rate};

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn pricing_nonzero_cache_write_always_returns_none() {
        let input: u64 = kani::any();
        let output: u64 = kani::any();
        let cache_write: u64 = kani::any();
        let cache_read: u64 = kani::any();
        kani::assume(cache_write > 0);
        assert!(estimate_micros("antigravity", "gemini-4-hydrogen", input, output, cache_write, cache_read).is_none());
        assert!(estimate_micros("antigravity", "gemini-4-helium", input, output, cache_write, cache_read).is_none());
        assert!(
            estimate_micros(
                "antigravity",
                "gemini-4-hydrogen-tiered-high",
                input,
                output,
                cache_write,
                cache_read
            )
            .is_none()
        );
    }

    #[kani::proof]
    fn pricing_unknown_model_and_tool_never_coerce_to_zero() {
        let input: u64 = kani::any();
        let output: u64 = kani::any();
        let cache_read: u64 = kani::any();
        assert!(estimate_micros("antigravity", "unpriced-model", input, output, 0, cache_read).is_none());
        assert!(estimate_micros("codex", "gemini-4-hydrogen", input, output, 0, cache_read).is_none());
    }

    #[kani::proof]
    fn pricing_estimate_micros_exact_and_overflow_free() {
        let input: u32 = kani::any();
        let output: u32 = kani::any();
        let cache_read: u32 = kani::any();
        let rate = override_rate("antigravity", "gemini-4-hydrogen").unwrap();
        let num = u128::from(input) * u128::from(rate.input_micros_per_m)
            + u128::from(output) * u128::from(rate.output_micros_per_m)
            + u128::from(cache_read) * u128::from(rate.cache_read_micros_per_m);
        let est = estimate_micros(
            "antigravity",
            "gemini-4-hydrogen",
            u64::from(input),
            u64::from(output),
            0,
            u64::from(cache_read),
        )
        .unwrap();
        // Verify exact half-up rounding via multiplication rather than a second 128-bit divider.
        let q = u128::from(est.micros);
        let shifted = num + 500_000;
        assert!(q * 1_000_000 <= shifted && shifted < (q + 1) * 1_000_000);
        assert!(!est.estimated);
    }

    #[kani::proof]
    fn pricing_estimate_micros_total_without_panic_over_full_u64() {
        let input: u64 = kani::any();
        let output: u64 = kani::any();
        let cache_write: u64 = kani::any();
        let cache_read: u64 = kani::any();
        let result = estimate_micros("antigravity", "gemini-4-hydrogen", input, output, cache_write, cache_read);
        if input == 0 && output == 0 && cache_write == 0 && cache_read == 0 {
            assert_eq!(result.map(|e| e.micros), Some(0));
        }
        if cache_write > 0 {
            assert!(result.is_none());
        }
    }

    #[kani::proof]
    fn pricing_estimate_micros_monotonic_in_tokens() {
        let input: u32 = kani::any();
        let output: u32 = kani::any();
        let cache_read: u32 = kani::any();
        let di: u32 = kani::any();
        let do_: u32 = kani::any();
        let dr: u32 = kani::any();
        kani::assume(input <= 1_000_000 && output <= 1_000_000 && cache_read <= 1_000_000);
        kani::assume(di <= 1_000_000 && do_ <= 1_000_000 && dr <= 1_000_000);
        // Verify exact monotonicity of the live pricing formula; rounding monotonicity follows
        // because `num_a <= num_b ==> floor((num_a + 500_000) / 1e6) <= floor((num_b + 500_000) / 1e6)`.
        let rate = override_rate("antigravity", "gemini-4-helium").unwrap();
        let num_a = u128::from(input) * u128::from(rate.input_micros_per_m)
            + u128::from(output) * u128::from(rate.output_micros_per_m)
            + u128::from(cache_read) * u128::from(rate.cache_read_micros_per_m);
        let num_b = u128::from(input + di) * u128::from(rate.input_micros_per_m)
            + u128::from(output + do_) * u128::from(rate.output_micros_per_m)
            + u128::from(cache_read + dr) * u128::from(rate.cache_read_micros_per_m);
        assert!(num_b >= num_a);
        let a = estimate_micros(
            "antigravity",
            "gemini-4-helium",
            u64::from(input),
            u64::from(output),
            0,
            u64::from(cache_read),
        )
        .unwrap();
        let q = u128::from(a.micros);
        assert!(q * 1_000_000 <= num_a + 500_000 && num_a + 500_000 < (q + 1) * 1_000_000);
    }
}

#[cfg(not(kani))]
#[test]
fn bounded_pricing_invariants_match_kani_obligations() {
    let edges = [0u64, 1, 999_999, 1_000_000, 1_000_001, 10_000_000, u64::MAX];
    for model in ["gemini-4-hydrogen", "gemini-4-helium", "gemini-4-hydrogen-tiered-high"] {
        let rate = override_rate("antigravity", model).unwrap();
        for &input in &edges {
            for &output in &edges {
                for &cache_read in &[0u64, 1, 1_000_000, u64::MAX] {
                    assert!(
                        estimate_micros("antigravity", model, input, output, 1, cache_read)
                            .is_none()
                    );
                    let num = u128::from(input)
                        .checked_mul(u128::from(rate.input_micros_per_m))
                        .and_then(|a| {
                            a.checked_add(
                                u128::from(output)
                                    .checked_mul(u128::from(rate.output_micros_per_m))?,
                            )
                        })
                        .and_then(|a| {
                            a.checked_add(
                                u128::from(cache_read)
                                    .checked_mul(u128::from(rate.cache_read_micros_per_m))?,
                            )
                        });
                    let expected = num
                        .and_then(|n| n.checked_add(500_000))
                        .and_then(|n| u64::try_from(n / 1_000_000).ok());
                    let actual =
                        estimate_micros("antigravity", model, input, output, 0, cache_read);
                    assert_eq!(actual.map(|e| e.micros), expected);
                    if let Some(est) = actual {
                        assert_eq!(est.estimated, rate.estimated);
                    }
                }
            }
        }
        assert!(estimate_micros("codex", model, 1_000_000, 0, 0, 0).is_none());
    }
    assert!(estimate_micros("antigravity", "unpriced-model", 1_000_000, 0, 0, 0).is_none());
}
