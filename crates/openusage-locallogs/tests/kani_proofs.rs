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
        assert!(
            estimate_micros(
                "antigravity",
                "gemini-4-hydrogen",
                input,
                output,
                cache_write,
                cache_read
            )
            .is_none()
        );
        assert!(
            estimate_micros(
                "antigravity",
                "gemini-4-helium",
                input,
                output,
                cache_write,
                cache_read
            )
            .is_none()
        );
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
        assert!(
            estimate_micros(
                "antigravity",
                "unpriced-model",
                input,
                output,
                0,
                cache_read
            )
            .is_none()
        );
        assert!(
            estimate_micros("codex", "gemini-4-hydrogen", input, output, 0, cache_read).is_none()
        );
    }

    #[kani::proof]
    fn pricing_estimate_micros_exact_and_overflow_free() {
        // Bounded domain: all three token buckets in `0..=255` (u8) so CBMC verifies live
        // `estimate_micros` exact half-up rounding deterministically without 128-bit division
        // bit-blasting. Wider ranges (`0..=10^13`) are checked by proptest in `tests/properties.rs`.
        let input: u8 = kani::any();
        let output: u8 = kani::any();
        let cache_read: u8 = kani::any();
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
    fn pricing_estimate_micros_exact_input_u16() {
        // Bounded domain: input bucket in `0..=65_535` (u16), output and cache_read at 0,
        // checking exact half-up rounding on live `estimate_micros`. Wider ranges are covered
        // by proptest in `tests/properties.rs`.
        let input: u16 = kani::any();
        let rate = override_rate("antigravity", "gemini-4-hydrogen").unwrap();
        let num = u128::from(input) * u128::from(rate.input_micros_per_m);
        let est = estimate_micros(
            "antigravity",
            "gemini-4-hydrogen",
            u64::from(input),
            0,
            0,
            0,
        )
        .unwrap();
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
        let result = estimate_micros(
            "antigravity",
            "gemini-4-hydrogen",
            input,
            output,
            cache_write,
            cache_read,
        );
        if input == 0 && output == 0 && cache_write == 0 && cache_read == 0 {
            assert_eq!(result.map(|e| e.micros), Some(0));
        }
        if cache_write > 0 {
            assert!(result.is_none());
        }
    }

    #[kani::proof]
    fn pricing_estimate_micros_monotonic_in_input() {
        // Bounded domain: input and delta in `0..=255` (u8), comparing two live calls.
        // Wider multi-bucket monotonicity (`0..=10^12`) is checked by proptest in `tests/properties.rs`.
        let input: u8 = kani::any();
        let di: u8 = kani::any();
        let a =
            estimate_micros("antigravity", "gemini-4-helium", u64::from(input), 0, 0, 0).unwrap();
        let b = estimate_micros(
            "antigravity",
            "gemini-4-helium",
            u64::from(input) + u64::from(di),
            0,
            0,
            0,
        )
        .unwrap();
        assert!(b.micros >= a.micros);
    }

    #[kani::proof]
    fn pricing_estimate_micros_monotonic_in_output() {
        // Bounded domain: output and delta in `0..=255` (u8), comparing two live calls.
        let output: u8 = kani::any();
        let d_out: u8 = kani::any();
        let a =
            estimate_micros("antigravity", "gemini-4-helium", 0, u64::from(output), 0, 0).unwrap();
        let b = estimate_micros(
            "antigravity",
            "gemini-4-helium",
            0,
            u64::from(output) + u64::from(d_out),
            0,
            0,
        )
        .unwrap();
        assert!(b.micros >= a.micros);
    }

    #[kani::proof]
    fn pricing_estimate_micros_monotonic_in_cache_read() {
        // Bounded domain: cache_read and delta in `0..=255` (u8), comparing two live calls.
        let cache_read: u8 = kani::any();
        let d_read: u8 = kani::any();
        let a = estimate_micros(
            "antigravity",
            "gemini-4-helium",
            0,
            0,
            0,
            u64::from(cache_read),
        )
        .unwrap();
        let b = estimate_micros(
            "antigravity",
            "gemini-4-helium",
            0,
            0,
            0,
            u64::from(cache_read) + u64::from(d_read),
        )
        .unwrap();
        assert!(b.micros >= a.micros);
    }
}

#[cfg(not(kani))]
#[test]
fn bounded_pricing_invariants_match_kani_obligations() {
    let edges = [0u64, 1, 999_999, 1_000_000, 1_000_001, 10_000_000, u64::MAX];
    for model in [
        "gemini-4-hydrogen",
        "gemini-4-helium",
        "gemini-4-hydrogen-tiered-high",
    ] {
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
