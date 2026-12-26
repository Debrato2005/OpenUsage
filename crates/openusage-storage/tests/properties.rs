//! Slice 9 property tests and bounded exhaustive reset verification for `openusage-storage`
//! (AT-149, AT-150, OU-DUP-006, OU-CACHE-001, OU-COST-001, OU-FLEET-003, OU-RESET-001..005, OU-ENG-015).
//! Synthetic inputs only in private temporary directories.

use openusage_storage::pace::{Bounds, PaceInput, PacePoint, PaceState, window_pace};
use openusage_storage::{
    ActivityError, ActivitySourceKind, CacheHitReason, EvidenceMethod, LocalUsageCoverage,
    LocalUsageRow, LocalUsageScan, LogConsent, MoneyAmount, ProfileBinding, ProfileBindingInput,
    ProfileIdentityEvidence, ProfileIdentityInput, QuotaLimit, QuotaReading, QuotaResetState,
    QuotaWindow, RawUsageObservation, ReadingEvidenceContext, ReadingEvidenceInput,
    ResponseEvidenceInput, Storage, UsageEvidenceBatch, UsagePriceEntry, compute_cache_hit_rate,
    normalize_observation, utc_to_unix_ms,
};
use proptest::prelude::*;
use std::collections::BTreeMap;

const KEY: [u8; 32] = [0x91; 32];
const EMAIL: &str = "synthetic-slice9@example.invalid";

fn private_dir() -> tempfile::TempDir {
    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    builder.tempdir().unwrap()
}

fn uuid_for(n: u32) -> String {
    format!("{n:08x}-0000-4000-8000-000000000000")
}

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

fn parse_percent_bp(text: &str) -> u64 {
    let (whole, frac) = match text.split_once('.') {
        Some((w, f)) => (w, f),
        None => (text, ""),
    };
    assert!(frac.len() <= 2, "unexpected precision: {text}");
    let w: u64 = whole.parse().unwrap();
    let f: u64 = match frac.len() {
        0 => 0,
        1 => frac.parse::<u64>().unwrap() * 10,
        2 => frac.parse::<u64>().unwrap(),
        _ => unreachable!(),
    };
    w * 100 + f
}

fn expected_cache_hit_bp(r: u128, denom: u128) -> u64 {
    // Exact long division avoids u128 overflow in `r * 10_000`.
    let mut scaled = r / denom;
    let mut rem = r % denom;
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
    scaled as u64
}

#[allow(clippy::too_many_arguments)]
fn make_obs(
    tool: &str,
    model: &str,
    date: &str,
    channel: Option<&str>,
    input: Option<u128>,
    reads: Option<u128>,
    writes: Option<u128>,
    output: Option<u128>,
    reasoning: Option<u128>,
    total: u128,
    iir: Option<bool>,
    iiw: Option<bool>,
    oir: Option<bool>,
    estimate: Option<MoneyAmount>,
) -> RawUsageObservation {
    RawUsageObservation {
        tool: tool.into(),
        model: model.into(),
        local_date: date.into(),
        channel: channel.map(str::to_owned),
        scope: "session".into(),
        read_scope: None,
        input,
        reads,
        writes,
        output,
        reasoning,
        total_tokens: total,
        input_includes_reads: iir,
        input_includes_writes: iiw,
        output_includes_reasoning: oir,
        scanner_estimate: estimate,
        anomaly: None,
    }
}

#[allow(clippy::too_many_arguments)]
fn make_quota_reading(
    run_id: u32,
    profile_id: u32,
    home_id: u32,
    binding_id: u32,
    provider_version: &str,
    source_kind: ActivitySourceKind,
    observed_unix: i64,
    limit_id: &str,
    secondary: bool,
    window: QuotaWindow,
) -> QuotaReading {
    let observed = utc_at(observed_unix);
    let run = uuid_for(run_id);
    let profile = uuid_for(profile_id);
    let binding = uuid_for(binding_id);
    let (p, s) = if secondary {
        (None, Some(window))
    } else {
        (Some(window), None)
    };
    QuotaReading {
        run_id: run.clone(),
        binding: ProfileBinding {
            profile_id: profile.clone(),
            home_reference: uuid_for(home_id),
            binding_id: binding.clone(),
        },
        identity_evidence: ProfileIdentityEvidence {
            email: EMAIL.into(),
            plan: Some("synthetic-plan".into()),
        },
        provider_version: provider_version.into(),
        source_kind,
        started_at_utc: observed.clone(),
        observed_at_utc: observed.clone(),
        completed_at_utc: observed.clone(),
        limits: vec![QuotaLimit {
            limit_id: limit_id.into(),
            limit_name: Some("Synthetic window".into()),
            primary: p,
            secondary: s,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        }],
        available_reset_credits: None,
        reset_credit_details: None,
        evidence: Some(ReadingEvidenceInput {
            context: ReadingEvidenceContext {
                method: EvidenceMethod::Quota,
                run_id: run,
                profile_id: profile,
                binding_id: binding,
                provider_version: provider_version.into(),
                source_kind,
                observed_at_utc: observed,
            },
            adapter_revision: 1,
            response: ResponseEvidenceInput {
                projection_version: 1,
                redacted_response_hash: "a".repeat(64),
                format_fingerprint: "b".repeat(64),
                unused_fields: vec![],
            },
        }),
    }
}

fn binding_input(r: &QuotaReading, prev: Option<String>) -> ProfileBindingInput {
    ProfileBindingInput {
        profile_id: r.binding.profile_id.clone(),
        expected_home_reference: r.binding.home_reference.clone(),
        expected_previous_binding_id: prev,
        new_binding_id: r.binding.binding_id.clone(),
        evidence: r.identity_evidence.clone(),
        observed_at_utc: r.observed_at_utc.clone(),
    }
}

fn opt_u128_strategy() -> impl Strategy<Value = Option<u128>> {
    prop_oneof![
        1 => Just(None),
        2 => (0u128..=1_000_000u128).prop_map(Some),
        1 => prop::sample::select(vec![u128::MAX - 2, u128::MAX - 1, u128::MAX]).prop_map(Some),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    #[test]
    fn normalize_observation_never_panics_and_enforces_subset_rule(
        input in opt_u128_strategy(),
        reads in opt_u128_strategy(),
        writes in opt_u128_strategy(),
        output in opt_u128_strategy(),
        reasoning in opt_u128_strategy(),
        total in prop_oneof![0u128..=2_000_000u128, Just(u128::MAX)],
        iir in any::<Option<bool>>(),
        iiw in any::<Option<bool>>(),
        oir in any::<Option<bool>>(),
        mismatched_scope in any::<bool>(),
    ) {
        let mut obs = make_obs(
            "claude",
            "synthetic-model",
            "2026-11-04",
            Some("direct"),
            input,
            reads,
            writes,
            output,
            reasoning,
            total,
            iir,
            iiw,
            oir,
            None,
        );
        if mismatched_scope {
            obs.read_scope = Some("other-scope".into());
        }
        let norm = normalize_observation(&obs);
        prop_assert_eq!(norm.total_tokens, total);
        if mismatched_scope {
            prop_assert_eq!(norm.reason, Some(CacheHitReason::IncompatibleScope));
            prop_assert_eq!(norm.uncached_input, None);
            prop_assert_eq!(norm.cache_reads, None);
        }
        if let (Some(u), Some(r), Some(w)) = (norm.uncached_input, norm.cache_reads, norm.cache_writes) {
            let sum = u
                .checked_add(r)
                .and_then(|s| s.checked_add(w))
                .and_then(|s| s.checked_add(norm.output_total.unwrap_or(0)));
            prop_assert!(sum.is_some_and(|s| s <= total));
        }
        if input.is_none() {
            prop_assert_eq!(norm.uncached_input, None);
            prop_assert!(norm.reason.is_some());
        }
        if reads.is_none() && input.is_some() {
            prop_assert_eq!(norm.cache_reads, None);
            prop_assert!(norm.reason.is_some());
        }
    }

    #[test]
    fn inclusive_cache_counts_match_exclusive_without_double_counting(
        uncached in 0u128..=1_000_000_000u128,
        reads in 0u128..=1_000_000_000u128,
        writes in 0u128..=1_000_000_000u128,
        non_reasoning_out in 0u128..=1_000_000_000u128,
        reasoning in 0u128..=1_000_000_000u128,
    ) {
        let output_total = non_reasoning_out + reasoning;
        let total = uncached + reads + writes + output_total;
        let exclusive = make_obs(
            "claude",
            "synthetic-model",
            "2026-11-04",
            Some("direct"),
            Some(uncached),
            Some(reads),
            Some(writes),
            Some(output_total),
            Some(reasoning),
            total,
            Some(false),
            Some(false),
            Some(true),
            None,
        );
        let incl_reads = make_obs(
            "claude",
            "synthetic-model",
            "2026-11-04",
            Some("direct"),
            Some(uncached + reads),
            Some(reads),
            Some(writes),
            Some(non_reasoning_out),
            Some(reasoning),
            total,
            Some(true),
            Some(false),
            Some(false),
            None,
        );
        let incl_both = make_obs(
            "claude",
            "synthetic-model",
            "2026-11-04",
            Some("direct"),
            Some(uncached + reads + writes),
            Some(reads),
            Some(writes),
            Some(output_total),
            Some(reasoning),
            total,
            Some(true),
            Some(true),
            Some(true),
            None,
        );
        let n_ex = normalize_observation(&exclusive);
        let n_ir = normalize_observation(&incl_reads);
        let n_ib = normalize_observation(&incl_both);
        prop_assert_eq!(&n_ex, &n_ir);
        prop_assert_eq!(&n_ex, &n_ib);
        prop_assert_eq!(n_ex.uncached_input, Some(uncached));
        prop_assert_eq!(n_ex.cache_reads, Some(reads));
        prop_assert_eq!(n_ex.cache_writes, Some(writes));
        prop_assert_eq!(n_ex.output_total, Some(output_total));
        prop_assert_eq!(n_ex.output_non_reasoning, Some(non_reasoning_out));
        prop_assert_eq!(n_ex.reasoning, Some(reasoning));
        prop_assert_eq!(n_ex.reason, None);
    }

    #[test]
    fn cache_hit_rate_bounds_exactness_symmetry_and_monotonicity(
        u in opt_u128_strategy(),
        r in opt_u128_strategy(),
        w in opt_u128_strategy(),
    ) {
        let (rate, reason) = compute_cache_hit_rate(u, r, w, None);
        match (u, r, w) {
            (None, _, _) => prop_assert_eq!((rate, reason), (None, Some(CacheHitReason::MissingInput))),
            (Some(_), None, _) => prop_assert_eq!((rate, reason), (None, Some(CacheHitReason::MissingReads))),
            (Some(_), Some(_), None) => prop_assert_eq!((rate, reason), (None, Some(CacheHitReason::MissingWrites))),
            (Some(u), Some(r), Some(w)) => {
                let denom = u.checked_add(r).and_then(|s| s.checked_add(w));
                match denom {
                    None => prop_assert_eq!((rate, reason), (None, Some(CacheHitReason::UnknownOverlap))),
                    Some(0) => prop_assert_eq!((rate, reason), (None, Some(CacheHitReason::ZeroInput))),
                    Some(denom) => {
                        prop_assert_eq!(reason, None);
                        let text = rate.unwrap();
                        let bp = parse_percent_bp(&text);
                        prop_assert!(bp <= 10_000);
                        prop_assert_eq!(bp, expected_cache_hit_bp(r, denom));
                        // Swapping uncached input and cache writes preserves the weighted hit rate.
                        let (swapped, swapped_reason) = compute_cache_hit_rate(Some(w), Some(r), Some(u), None);
                        prop_assert_eq!(swapped_reason, None);
                        prop_assert_eq!(swapped, Some(text));
                    }
                }
            }
        }
    }

    #[test]
    fn cache_hit_rate_is_monotonic_in_reads(
        u in 0u128..=1_000_000_000u128,
        w in 0u128..=1_000_000_000u128,
        r1 in 0u128..=1_000_000_000u128,
        extra in 0u128..=1_000_000_000u128,
    ) {
        prop_assume!(u + w + r1 > 0);
        let r2 = r1 + extra;
        let (p1, _) = compute_cache_hit_rate(Some(u), Some(r1), Some(w), None);
        let (p2, _) = compute_cache_hit_rate(Some(u), Some(r2), Some(w), None);
        prop_assert!(parse_percent_bp(&p2.unwrap()) >= parse_percent_bp(&p1.unwrap()));
    }

    #[test]
    fn window_pace_bounds_and_state_invariants_hold(
        start_ms in -1_000_000_000_000i64..=1_000_000_000_000i64,
        span_ms in 1i64..=30 * 24 * 3_600_000i64,
        fresh in any::<bool>(),
        complete in any::<bool>(),
        bound_kind in 0u8..3,
        raw_points in prop::collection::vec((0i64..=1_000_000_000i64, 0u8..=105u8), 0..=16),
    ) {
        let end_ms = start_ms + span_ms;
        let bounds = match bound_kind {
            0 => Bounds::Fixed { start_ms, end_ms },
            1 => Bounds::Rolling { duration_ms: span_ms },
            _ => Bounds::Unknown,
        };
        let points: Vec<PacePoint> = raw_points
            .into_iter()
            .map(|(offset, used_percent)| PacePoint {
                at_ms: start_ms + (offset % span_ms),
                used_percent,
            })
            .collect();
        let pace = window_pace(&PaceInput {
            bounds,
            points: points.clone(),
            fresh,
            complete,
        });
        if let Some(ep) = pace.even_pace_bp {
            prop_assert!((0..=10_000).contains(&ep));
        }
        match points.last() {
            None => {
                prop_assert_eq!(pace.state, PaceState::NotAvailable);
                prop_assert_eq!(pace.actual_used_bp, None);
                prop_assert_eq!(pace.rate_bp_per_hour, None);
                prop_assert_eq!(pace.projected_used_bp, None);
            }
            Some(last) if last.used_percent > 100 => {
                prop_assert_eq!(pace.state, PaceState::NotAvailable);
                prop_assert_eq!(pace.actual_used_bp, None);
            }
            Some(last) => {
                prop_assert_eq!(pace.actual_used_bp, Some(i64::from(last.used_percent) * 100));
            }
        }
        if !fresh || !complete || bound_kind != 0 {
            prop_assert_eq!(pace.state, PaceState::NotAvailable);
            prop_assert_eq!(pace.rate_bp_per_hour, None);
            prop_assert_eq!(pace.projected_used_bp, None);
        }
        match pace.state {
            PaceState::Idle => {
                prop_assert_eq!(pace.rate_bp_per_hour, Some(0));
                prop_assert_eq!(pace.projected_used_bp, None);
            }
            PaceState::OnPace => {
                let proj = pace.projected_used_bp.unwrap();
                prop_assert!(proj <= 10_000);
                prop_assert!(pace.rate_bp_per_hour.unwrap() > 0);
            }
            PaceState::FastBurn => {
                let proj = pace.projected_used_bp.unwrap();
                // Values just above 100.00% can round to 10_000 bp while staying FastBurn.
                prop_assert!(proj >= 10_000);
                prop_assert!(pace.rate_bp_per_hour.unwrap() > 0);
            }
            PaceState::NotAvailable => {
                prop_assert_eq!(pace.rate_bp_per_hour, None);
                prop_assert_eq!(pace.projected_used_bp, None);
            }
        }
        let warned = pace.warned_by_history();
        prop_assert_eq!(warned.state, PaceState::FastBurn);
        prop_assert_eq!(warned.projected_used_bp, None);
        prop_assert_eq!(warned.rate_bp_per_hour, pace.rate_bp_per_hour);
        prop_assert_eq!(warned.even_pace_bp, pace.even_pace_bp);
        prop_assert_eq!(warned.actual_used_bp, pace.actual_used_bp);
    }

    #[test]
    fn utc_to_unix_ms_is_strictly_monotonic_with_millis(
        base_sec in 0i64..=4_102_444_000i64,
        delta_sec in 0i64..=86_400i64,
        ms1 in 0u16..=999u16,
        ms2 in 0u16..=999u16,
    ) {
        let s1 = utc_at(base_sec).replace(".000Z", &format!(".{ms1:03}Z"));
        let s2 = utc_at(base_sec + delta_sec).replace(".000Z", &format!(".{ms2:03}Z"));
        let t1 = utc_to_unix_ms(&s1).unwrap();
        let t2 = utc_to_unix_ms(&s2).unwrap();
        prop_assert_eq!(t1, base_sec * 1_000 + i64::from(ms1));
        prop_assert_eq!(t2, (base_sec + delta_sec) * 1_000 + i64::from(ms2));
        if delta_sec > 0 || ms2 > ms1 {
            prop_assert!(t2 > t1);
        } else if delta_sec == 0 && ms1 == ms2 {
            prop_assert_eq!(t1, t2);
        }
    }
}

#[test]
fn utc_to_unix_ms_and_local_usage_handle_calendar_zones_and_reject_impossible_dates() {
    use openusage_locallogs::{AgentPeriod, TokenDetails, UsagePeriod};
    use openusage_storage::GroupedLocalScan;

    // 1. Month-end, year-end, and leap-day millisecond boundaries.
    for (before, after) in [
        ("2024-02-28T23:59:59.999Z", "2024-02-29T00:00:00.000Z"),
        ("2024-02-29T23:59:59.999Z", "2024-03-01T00:00:00.000Z"),
        ("2026-01-31T23:59:59.999Z", "2026-02-01T00:00:00.000Z"),
        ("2026-04-30T23:59:59.999Z", "2026-05-01T00:00:00.000Z"),
        ("2026-12-31T23:59:59.999Z", "2027-01-01T00:00:00.000Z"),
    ] {
        let t1 = utc_to_unix_ms(before).unwrap();
        let t2 = utc_to_unix_ms(after).unwrap();
        assert_eq!(t2 - t1, 1, "{before} -> {after}");
    }
    for bad in [
        "2025-02-29T00:00:00.000Z",
        "2026-04-31T00:00:00.000Z",
        "2100-02-29T00:00:00.000Z",
        "2024-02-30T00:00:00.000Z",
        "2026-13-01T00:00:00.000Z",
    ] {
        assert!(utc_to_unix_ms(bad).is_err(), "must reject {bad}");
    }

    // 2. Non-UTC local-log day scans (Asia/Kolkata, America/Los_Angeles) accept leap-day,
    //    month-end, and year-end dates, pin the zone, and reject impossible calendar dates.
    let boundary_dates = [
        "2024-02-29",
        "2026-01-31",
        "2026-02-01",
        "2026-04-30",
        "2026-12-31",
        "2027-01-01",
    ];
    for (zone, other_zone) in [
        ("Asia/Kolkata", "America/Los_Angeles"),
        ("America/Los_Angeles", "Asia/Kolkata"),
    ] {
        let dir = private_dir();
        let mut db = Storage::create(&dir.path().join("zones.db"), &KEY).unwrap();
        let src = db
            .set_log_source(
                "claude",
                "/srv/synthetic/claude",
                LogConsent::Granted,
                "2027-01-02T00:00:00.000Z",
            )
            .unwrap()
            .id;
        let rows: Vec<LocalUsageRow> = boundary_dates
            .iter()
            .map(|date| LocalUsageRow {
                local_date: (*date).into(),
                tool: "claude".into(),
                model: "synthetic-model".into(),
                input_tokens: 100,
                output_tokens: 20,
                cache_write_tokens: 0,
                cache_read_tokens: 0,
                total_tokens: 120,
                estimated_value_usd_micros: Some(500),
            })
            .collect();
        let saved = db
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: std::slice::from_ref(&src),
                scanner_version: "20.0.48",
                time_zone: zone,
                since: None,
                scanned_at_utc: "2027-01-02T00:05:00.000Z",
                rows: &rows,
            })
            .unwrap();
        assert_eq!(saved.inserted, boundary_dates.len());
        let got_dates: Vec<String> = db
            .local_usage_days("2024-01-01", "2027-12-31")
            .unwrap()
            .into_iter()
            .map(|d| d.counts.local_date)
            .collect();
        assert_eq!(got_dates, boundary_dates);
        assert_eq!(
            db.save_local_usage_scan(&LocalUsageScan {
                log_source_ids: std::slice::from_ref(&src),
                scanner_version: "20.0.48",
                time_zone: other_zone,
                since: None,
                scanned_at_utc: "2027-01-02T00:06:00.000Z",
                rows: &[],
            }),
            Err(openusage_storage::LocalLogError::TimeZoneMismatch)
        );
        for bad_date in ["2025-02-29", "2026-04-31", "2100-02-29"] {
            let bad_row = LocalUsageRow {
                local_date: bad_date.into(),
                tool: "claude".into(),
                model: "synthetic-model".into(),
                input_tokens: 1,
                output_tokens: 0,
                cache_write_tokens: 0,
                cache_read_tokens: 0,
                total_tokens: 1,
                estimated_value_usd_micros: None,
            };
            assert_eq!(
                db.save_local_usage_scan(&LocalUsageScan {
                    log_source_ids: std::slice::from_ref(&src),
                    scanner_version: "20.0.48",
                    time_zone: zone,
                    since: None,
                    scanned_at_utc: "2027-01-02T00:07:00.000Z",
                    rows: &[bad_row],
                }),
                Err(openusage_storage::LocalLogError::InvalidInput),
                "must reject impossible date {bad_date} in {zone}"
            );
        }
    }

    // 3. Exact non-UTC UTC window conversion in `local_usage_read` across leap-day, DST, and year-end.
    for (zone, day, exp_start, exp_end) in [
        (
            "Asia/Kolkata",
            "2024-02-29",
            "2024-02-28T18:30:00.000Z",
            "2024-02-29T18:30:00.000Z",
        ),
        (
            "Asia/Kolkata",
            "2026-12-31",
            "2026-12-30T18:30:00.000Z",
            "2026-12-31T18:30:00.000Z",
        ),
        (
            "America/Los_Angeles",
            "2024-02-29",
            "2024-02-29T08:00:00.000Z",
            "2024-03-01T08:00:00.000Z",
        ),
        // US DST spring-forward (23-hour day) and fall-back (25-hour day).
        (
            "America/Los_Angeles",
            "2024-03-10",
            "2024-03-10T08:00:00.000Z",
            "2024-03-11T07:00:00.000Z",
        ),
        (
            "America/Los_Angeles",
            "2024-11-03",
            "2024-11-03T07:00:00.000Z",
            "2024-11-04T08:00:00.000Z",
        ),
        (
            "America/Los_Angeles",
            "2026-12-31",
            "2026-12-31T08:00:00.000Z",
            "2027-01-01T08:00:00.000Z",
        ),
    ] {
        let dir = private_dir();
        let mut db = Storage::create(&dir.path().join("grouped.db"), &KEY).unwrap();
        let src = db
            .set_log_source(
                "pi",
                "/srv/synthetic/pi",
                LogConsent::Granted,
                "2027-01-02T00:00:00.000Z",
            )
            .unwrap()
            .id;
        let period = AgentPeriod {
            period: UsagePeriod::Day(day.into()),
            total_tokens: 42,
            details: TokenDetails::default(),
            estimated_value_micros: None,
            models: vec![],
        };
        db.save_grouped_local_scan(&GroupedLocalScan {
            tool: "pi",
            source_ids: &[src],
            time_zone: Some(zone),
            scanner_version: "20.0.48",
            observed_at_utc: "2027-01-02T00:05:00.000Z",
            periods: &[period],
            sessions: None,
        })
        .unwrap();
        let read = db.local_usage_read(day, day).unwrap();
        let g = read.grouped.iter().find(|g| g.scope.tool == "pi").unwrap();
        let w = g.window.as_ref().unwrap();
        assert_eq!(w.start_utc, exp_start, "{zone} {day} start");
        assert_eq!(w.end_utc, exp_end, "{zone} {day} end");
        assert_eq!(g.dated.len(), 1);
        assert_eq!(g.dated_total.as_ref().unwrap().total_tokens, 42);
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(8))]

    #[test]
    fn local_usage_scan_is_idempotent_order_independent_and_monotonic(
        entries in prop::collection::vec(
            (0u64..=50_000u64, 0u64..=50_000u64, 0u64..=50_000u64, 0u64..=50_000u64, any::<Option<u64>>()),
            1..=8,
        ),
        perm_seed in any::<u64>(),
    ) {
        let mut rows: Vec<LocalUsageRow> = entries
            .into_iter()
            .enumerate()
            .map(|(i, (input, output, write, read, est))| LocalUsageRow {
                local_date: format!("2026-11-{:02}", (i % 28) + 1),
                tool: if i % 2 == 0 { "claude" } else { "codex" }.into(),
                model: format!("synthetic-model-{i}"),
                input_tokens: input,
                output_tokens: output,
                cache_write_tokens: write,
                cache_read_tokens: read,
                total_tokens: input + output + write + read,
                estimated_value_usd_micros: est.map(|v| v % 1_000_000),
            })
            .collect();
        let mut shuffled = rows.clone();
        // Deterministic Fisher-Yates shuffle from `perm_seed`.
        let mut state = perm_seed;
        for i in (1..shuffled.len()).rev() {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let j = (state as usize) % (i + 1);
            shuffled.swap(i, j);
        }

        let dir_a = private_dir();
        let dir_b = private_dir();
        let mut db_a = Storage::create(&dir_a.path().join("a.db"), &KEY).unwrap();
        let mut db_b = Storage::create(&dir_b.path().join("b.db"), &KEY).unwrap();
        let now = "2026-11-20T12:00:00.000Z";
        let later = "2026-11-20T12:05:00.000Z";
        let src_a = [
            db_a.set_log_source("claude", "/srv/synthetic/claude", LogConsent::Granted, now).unwrap().id,
            db_a.set_log_source("codex", "/srv/synthetic/codex", LogConsent::Granted, now).unwrap().id,
        ];
        let src_b = [
            db_b.set_log_source("claude", "/srv/synthetic/claude", LogConsent::Granted, now).unwrap().id,
            db_b.set_log_source("codex", "/srv/synthetic/codex", LogConsent::Granted, now).unwrap().id,
        ];

        let first = db_a
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: &src_a,
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: now,
                rows: &rows,
            })
            .unwrap();
        prop_assert_eq!(first.inserted, rows.len());
        let replay = db_a
            .save_local_usage_scan(&LocalUsageScan {
                log_source_ids: &src_a,
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: later,
                rows: &rows,
            })
            .unwrap();
        prop_assert_eq!(replay.inserted, 0);
        prop_assert_eq!(replay.raised, 0);
        prop_assert_eq!(replay.kept_higher, 0);
        prop_assert_eq!(replay.unchanged, rows.len());

        db_b.save_local_usage_scan(&LocalUsageScan {
            log_source_ids: &src_b,
            scanner_version: "20.0.48",
            time_zone: "UTC",
            since: None,
            scanned_at_utc: now,
            rows: &shuffled,
        })
        .unwrap();

        let key = |d: &openusage_storage::LocalUsageDay| {
            (d.counts.local_date.clone(), d.counts.tool.clone(), d.counts.model.clone())
        };
        let norm_days = |db: &Storage| -> BTreeMap<_, _> {
            db.local_usage_days("2026-11-01", "2026-11-30")
                .unwrap()
                .into_iter()
                .map(|d| (key(&d), (d.counts, d.coverage)))
                .collect()
        };
        prop_assert_eq!(norm_days(&db_a), norm_days(&db_b));

        // Lower re-scan keeps the higher total and records one difference without losing history.
        if rows[0].total_tokens > 0 {
            let orig_total = rows[0].total_tokens;
            rows[0].input_tokens = 0;
            rows[0].output_tokens = 0;
            rows[0].cache_write_tokens = 0;
            rows[0].cache_read_tokens = 0;
            rows[0].total_tokens = 0;
            let lowered = db_a
                .save_local_usage_scan(&LocalUsageScan {
                    log_source_ids: &src_a,
                    scanner_version: "20.0.48",
                    time_zone: "UTC",
                    since: None,
                    scanned_at_utc: "2026-11-20T12:10:00.000Z",
                    rows: &rows,
                })
                .unwrap();
            prop_assert_eq!(lowered.kept_higher, 1);
            let saved = db_a.local_usage_days("2026-11-01", "2026-11-30").unwrap();
            let kept = saved
                .iter()
                .find(|d| d.counts.model == rows[0].model)
                .unwrap();
            prop_assert_eq!(kept.counts.total_tokens, orig_total);
            prop_assert_eq!(kept.coverage, LocalUsageCoverage::LogsGone);
            let diffs = db_a.local_usage_differences("2026-11-01", "2026-11-30").unwrap();
            prop_assert_eq!(diffs.len(), 1);
            // Replaying the same lower scan does not duplicate the difference record.
            db_a.save_local_usage_scan(&LocalUsageScan {
                log_source_ids: &src_a,
                scanner_version: "20.0.48",
                time_zone: "UTC",
                since: None,
                scanned_at_utc: "2026-11-20T12:15:00.000Z",
                rows: &rows,
            })
            .unwrap();
            prop_assert_eq!(
                db_a.local_usage_differences("2026-11-01", "2026-11-30").unwrap().len(),
                1
            );
        }
    }
}

#[test]
fn usage_evidence_summary_is_order_independent_and_keeps_currencies_separate() {
    let dir_a = private_dir();
    let dir_b = private_dir();
    let db_a = std::cell::RefCell::new(Storage::create(&dir_a.path().join("a.db"), &KEY).unwrap());
    let db_b = std::cell::RefCell::new(Storage::create(&dir_b.path().join("b.db"), &KEY).unwrap());
    let prices = vec![
        UsagePriceEntry {
            model: "synthetic-model".into(),
            date: "2026-11-01".into(),
            component: "input".into(),
            currency: "USD".into(),
            micros_per_million: 1_000_000,
        },
        UsagePriceEntry {
            model: "synthetic-model".into(),
            date: "2026-11-01".into(),
            component: "read".into(),
            currency: "USD".into(),
            micros_per_million: 100_000,
        },
    ];
    let strategy = (
        prop::collection::vec(
            (
                0u8..2,
                0u8..3,
                0u128..=10_000u128,
                0u128..=10_000u128,
                0u128..=10_000u128,
                0u128..=10_000u128,
                any::<bool>(),
            ),
            1..=8,
        ),
        any::<u64>(),
    );
    let mut runner = proptest::test_runner::TestRunner::new(ProptestConfig::with_cases(64));
    runner
        .run(&strategy, |(items, perm_seed)| {
            struct ToolExp {
                input: u128,
                reads: u128,
                writes: u128,
                output: u128,
                total: u128,
                usd_micros: Option<u128>,
                complete: bool,
            }
            struct ChExp {
                usd_num: u128,
                has_priced_comp: bool,
                priced: u128,
                unpriced: u128,
                savings_num: u128,
                has_reads: bool,
            }
            let mut exp_tools: BTreeMap<&'static str, ToolExp> = BTreeMap::new();
            let mut exp_channels: BTreeMap<&'static str, ChExp> = BTreeMap::new();
            let mut exp_est_by_currency: BTreeMap<String, u128> = BTreeMap::new();
            let mut exp_grand_input = 0u128;
            let mut exp_grand_reads = 0u128;
            let mut exp_grand_writes = 0u128;
            let mut exp_grand_output = 0u128;
            let mut exp_grand_total = 0u128;

            let observations: Vec<RawUsageObservation> = items
                .into_iter()
                .enumerate()
                .map(|(i, (tool_idx, ch_idx, u, r, w, o, priced))| {
                    let tool = if tool_idx == 0 { "claude" } else { "codex" };
                    let channel = match ch_idx {
                        0 => "direct",
                        1 => "subscription",
                        _ => "bedrock",
                    };
                    let currency = if i % 2 == 0 { "USD" } else { "EUR" };
                    let micros_val = (i as u128 + 1) * 100;
                    let est = priced.then(|| MoneyAmount {
                        currency: currency.into(),
                        micros: micros_val.to_string(),
                    });
                    let row_total = u + r + w + o;
                    exp_grand_input += u;
                    exp_grand_reads += r;
                    exp_grand_writes += w;
                    exp_grand_output += o;
                    exp_grand_total += row_total;

                    let t = exp_tools.entry(tool).or_insert(ToolExp {
                        input: 0,
                        reads: 0,
                        writes: 0,
                        output: 0,
                        total: 0,
                        usd_micros: None,
                        complete: true,
                    });
                    t.input += u;
                    t.reads += r;
                    t.writes += w;
                    t.output += o;
                    t.total += row_total;
                    if priced && currency == "USD" {
                        *t.usd_micros.get_or_insert(0) += micros_val;
                    } else {
                        t.complete = false;
                    }

                    if priced {
                        *exp_est_by_currency.entry(currency.into()).or_default() += micros_val;
                    }

                    let c = exp_channels.entry(channel).or_insert(ChExp {
                        usd_num: 0,
                        has_priced_comp: false,
                        priced: 0,
                        unpriced: 0,
                        savings_num: 0,
                        has_reads: false,
                    });
                    c.usd_num += u * 1_000_000 + r * 100_000;
                    c.has_priced_comp |= u > 0 || r > 0;
                    c.priced += u + r;
                    c.unpriced += w + o;
                    if r > 0 {
                        c.has_reads = true;
                        c.savings_num += r * 900_000;
                    }

                    make_obs(
                        tool,
                        "synthetic-model",
                        "2026-11-04",
                        Some(channel),
                        Some(u),
                        Some(r),
                        Some(w),
                        Some(o),
                        Some(0),
                        row_total,
                        Some(false),
                        Some(false),
                        Some(true),
                        est,
                    )
                })
                .collect();
            let mut shuffled = observations.clone();
            let mut state = perm_seed;
            for i in (1..shuffled.len()).rev() {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                let j = (state as usize) % (i + 1);
                shuffled.swap(i, j);
            }
            let mut db_a = db_a.borrow_mut();
            let mut db_b = db_b.borrow_mut();
            db_a.replace_usage_evidence(
                &UsageEvidenceBatch {
                    observations,
                    prices: prices.clone(),
                    ..UsageEvidenceBatch::default()
                },
                "2026-11-04T12:00:00.000Z",
            )
            .unwrap();
            db_b.replace_usage_evidence(
                &UsageEvidenceBatch {
                    observations: shuffled,
                    prices: prices.clone(),
                    ..UsageEvidenceBatch::default()
                },
                "2026-11-04T12:00:00.000Z",
            )
            .unwrap();
            let sum_a = db_a
                .usage_evidence_summary("2026-11-01", "2026-11-30")
                .unwrap();
            let sum_b = db_b
                .usage_evidence_summary("2026-11-01", "2026-11-30")
                .unwrap();
            prop_assert_eq!(&sum_a.tools, &sum_b.tools);

            // Exact per-tool assertions and combined Σ tools totals.
            prop_assert_eq!(sum_a.tools.len(), exp_tools.len());
            let mut sum_input = 0u128;
            let mut sum_reads = 0u128;
            let mut sum_writes = 0u128;
            let mut sum_output = 0u128;
            let mut sum_total = 0u128;
            for tool in &sum_a.tools {
                let exp = &exp_tools[tool.tool.as_str()];
                prop_assert_eq!(tool.input_tokens, Some(exp.input));
                prop_assert_eq!(tool.cache_read_tokens, Some(exp.reads));
                prop_assert_eq!(tool.cache_write_tokens, Some(exp.writes));
                prop_assert_eq!(tool.output_tokens, Some(exp.output));
                prop_assert_eq!(tool.reasoning_tokens, Some(0));
                prop_assert_eq!(tool.total_tokens, exp.total);
                prop_assert_eq!(tool.day_totals.get("2026-11-04").copied(), Some(exp.total));
                prop_assert_eq!(tool.estimated_value_usd_micros, exp.usd_micros);
                prop_assert_eq!(tool.estimate_complete, exp.complete);
                let denom = exp.input + exp.reads + exp.writes;
                if denom == 0 {
                    prop_assert_eq!(tool.input_cache_hit_percent.as_deref(), None);
                    prop_assert_eq!(tool.cache_hit_reason.as_deref(), Some("No input tokens"));
                } else {
                    prop_assert_eq!(
                        parse_percent_bp(tool.input_cache_hit_percent.as_deref().unwrap()),
                        expected_cache_hit_bp(exp.reads, denom)
                    );
                    prop_assert_eq!(tool.cache_hit_reason.as_deref(), None);
                }
                sum_input += tool.input_tokens.unwrap();
                sum_reads += tool.cache_read_tokens.unwrap();
                sum_writes += tool.cache_write_tokens.unwrap();
                sum_output += tool.output_tokens.unwrap();
                sum_total += tool.total_tokens;
            }
            prop_assert_eq!(sum_input, exp_grand_input);
            prop_assert_eq!(sum_reads, exp_grand_reads);
            prop_assert_eq!(sum_writes, exp_grand_writes);
            prop_assert_eq!(sum_output, exp_grand_output);
            prop_assert_eq!(sum_total, exp_grand_total);

            let cost_a = sum_a.cost.unwrap();
            let cost_b = sum_b.cost.unwrap();
            prop_assert_eq!(cost_a.combined_micros, None);
            prop_assert_eq!(cost_b.combined_micros, None);
            prop_assert_eq!(&cost_a.channels, &cost_b.channels);

            // Exact per-channel priced/unpriced tokens, equivalent API cost, and cache savings.
            let round_half_up =
                |num: u128| num / 1_000_000 + u128::from(num % 1_000_000 >= 500_000);
            let channel_rank = |c: Option<&str>| match c {
                Some("direct") => 0u8,
                Some("subscription") => 1,
                Some("bedrock") => 2,
                _ => 3,
            };
            let mut expected_channel_keys: Vec<&'static str> =
                exp_channels.keys().copied().collect();
            expected_channel_keys.sort_by_key(|k| channel_rank(Some(*k)));
            prop_assert_eq!(cost_a.channels.len(), expected_channel_keys.len());
            for (actual, key) in cost_a.channels.iter().zip(expected_channel_keys) {
                let exp = &exp_channels[key];
                prop_assert_eq!(actual.channel.as_deref(), Some(key));
                prop_assert_eq!(&actual.priced_tokens, &exp.priced.to_string());
                prop_assert_eq!(&actual.unpriced_tokens, &exp.unpriced.to_string());
                let exp_eq = if exp.has_priced_comp {
                    vec![MoneyAmount {
                        currency: "USD".into(),
                        micros: round_half_up(exp.usd_num).to_string(),
                    }]
                } else {
                    vec![]
                };
                prop_assert_eq!(&actual.equivalent_api, &exp_eq);
                let exp_savings = exp.has_reads.then(|| MoneyAmount {
                    currency: "USD".into(),
                    micros: round_half_up(exp.savings_num).to_string(),
                });
                prop_assert_eq!(&actual.estimated_cache_savings, &exp_savings);
            }

            // Exact per-currency scanner estimate totals, kept separate (no cross-currency sum).
            let map_est = |v: Vec<MoneyAmount>| -> BTreeMap<String, String> {
                v.into_iter().map(|m| (m.currency, m.micros)).collect()
            };
            let est_a = map_est(cost_a.scanner_estimates);
            let est_b = map_est(cost_b.scanner_estimates);
            prop_assert_eq!(&est_a, &est_b);
            let exp_est_strings: BTreeMap<String, String> = exp_est_by_currency
                .into_iter()
                .map(|(k, v)| (k, v.to_string()))
                .collect();
            prop_assert_eq!(est_a, exp_est_strings);
            Ok(())
        })
        .unwrap();
}

#[test]
fn combined_accounts_dedups_verified_ids_only_and_is_order_independent() {
    let dir_fwd = private_dir();
    let dir_rev = private_dir();
    let db_fwd =
        std::cell::RefCell::new(Storage::create(&dir_fwd.path().join("fwd.db"), &KEY).unwrap());
    let db_rev =
        std::cell::RefCell::new(Storage::create(&dir_rev.path().join("rev.db"), &KEY).unwrap());
    for id in [1u32, 2u32, 3u32] {
        db_fwd
            .borrow_mut()
            .create_profile(
                &uuid_for(id),
                &format!("Synthetic {id}"),
                &uuid_for(100 + id),
            )
            .unwrap();
    }
    for id in [3u32, 2u32, 1u32] {
        db_rev
            .borrow_mut()
            .create_profile(
                &uuid_for(id),
                &format!("Synthetic {id}"),
                &uuid_for(100 + id),
            )
            .unwrap();
    }
    let strategy = (
        0u128..=1_000_000u128,
        0u128..=1_000_000u128,
        0u128..=1_000_000u128,
    );
    let mut runner = proptest::test_runner::TestRunner::new(ProptestConfig::with_cases(64));
    runner
        .run(&strategy, |(t1, t2, t3)| {
            let records = [
                (1u32, Some("acct-verified-1"), Some(t1)),
                (2u32, Some("acct-verified-1"), Some(t2)),
                (3u32, None, Some(t3)),
            ];
            let mut db_fwd = db_fwd.borrow_mut();
            let mut db_rev = db_rev.borrow_mut();
            for &(id, acct, tokens) in &records {
                db_fwd
                    .save_profile_identity(&ProfileIdentityInput {
                        profile_id: uuid_for(id),
                        provider_group: "codex".into(),
                        source_label: format!("src-{id}"),
                        source_level: "official".into(),
                        returned_email: Some(EMAIL.into()),
                        verified_account_id: acct.map(str::to_owned),
                        activity_tokens: tokens,
                        updated_at: "2026-11-04T12:00:00.000Z".into(),
                    })
                    .unwrap();
            }
            for &(id, acct, tokens) in records.iter().rev() {
                db_rev
                    .save_profile_identity(&ProfileIdentityInput {
                        profile_id: uuid_for(id),
                        provider_group: "codex".into(),
                        source_label: format!("src-{id}"),
                        source_level: "official".into(),
                        returned_email: Some(EMAIL.into()),
                        verified_account_id: acct.map(str::to_owned),
                        activity_tokens: tokens,
                        updated_at: "2026-11-04T12:00:00.000Z".into(),
                    })
                    .unwrap();
            }
            let sum_fwd = db_fwd.combined_accounts().unwrap();
            let sum_rev = db_rev.combined_accounts().unwrap();
            // Only the two verified profiles merge, taking max(t1, t2); unverified profile 3 stays out.
            let expected = t1.max(t2).to_string();
            prop_assert_eq!(
                sum_fwd.verified_activity_tokens.as_deref(),
                Some(expected.as_str())
            );
            prop_assert_eq!(sum_fwd.combined_accounts.len(), 2);
            prop_assert_eq!(sum_fwd, sum_rev);
            let dups = db_fwd.duplicate_profile_ids().unwrap();
            // Profile 3 shares the email without a matching verified account ID.
            prop_assert!(dups.contains(&uuid_for(3)));
            prop_assert!(dups.contains(&uuid_for(1)));
            prop_assert!(dups.contains(&uuid_for(2)));
            Ok(())
        })
        .unwrap();
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ResetCase {
    has_prior: bool,
    same_binding: bool,
    same_limit_id: bool,
    same_role: bool,
    prior_dur: Option<u64>,
    next_dur: Option<u64>,
    same_provider_version: bool,
    same_source_kind: bool,
    prior_reset: Option<i64>,
    obs_at: i64,
    next_reset: Option<i64>,
    prior_used: u8,
    next_used: u8,
}

fn oracle_should_confirm(c: ResetCase, include_deadline_check: bool) -> bool {
    let deadline_ok = if include_deadline_check {
        c.prior_reset.is_some_and(|before| c.obs_at >= before)
    } else {
        true
    };
    c.has_prior
        && c.same_binding
        && c.same_limit_id
        && c.same_role
        && c.prior_dur.is_some()
        && c.prior_dur == c.next_dur
        && c.same_provider_version
        && c.same_source_kind
        && deadline_ok
        && match (c.prior_reset, c.next_reset) {
            (Some(before), Some(after)) => after > before && c.next_used < c.prior_used,
            _ => false,
        }
}

fn run_reset_case(
    db: &mut Storage,
    seq: &mut u32,
    case: ResetCase,
) -> (QuotaResetState, Option<String>, Option<String>) {
    *seq += 10;
    let profile_id = *seq;
    let home_id = *seq + 1;
    let binding_a = *seq + 2;
    let binding_b = if case.same_binding {
        binding_a
    } else {
        *seq + 3
    };
    let run_a = *seq + 4;
    let run_b = *seq + 5;
    let run_c = *seq + 6;

    db.create_profile(
        &uuid_for(profile_id),
        &format!("Reset {profile_id}"),
        &uuid_for(home_id),
    )
    .unwrap();

    if case.has_prior {
        let prior = make_quota_reading(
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
                used_percent: case.prior_used,
                window_duration_mins: case.prior_dur,
                resets_at_unix: case.prior_reset,
            },
        );
        db.accept_quota(prior.clone(), Some(binding_input(&prior, None)))
            .unwrap();
    }

    let next_version = if case.same_provider_version {
        "0.163.0"
    } else {
        "0.164.0"
    };
    let next_source = if case.same_source_kind {
        ActivitySourceKind::TestFixture
    } else {
        ActivitySourceKind::OfficialArtifact
    };
    let next_limit = if case.same_limit_id { "codex" } else { "other" };
    let next = make_quota_reading(
        run_b,
        profile_id,
        home_id,
        binding_b,
        next_version,
        next_source,
        case.obs_at,
        next_limit,
        !case.same_role,
        QuotaWindow {
            used_percent: case.next_used,
            window_duration_mins: case.next_dur,
            resets_at_unix: case.next_reset,
        },
    );
    let assoc = if !case.has_prior {
        Some(binding_input(&next, None))
    } else if !case.same_binding {
        Some(binding_input(&next, Some(uuid_for(binding_a))))
    } else {
        None
    };
    db.accept_quota(next.clone(), assoc).unwrap();
    let saved = db.current_quota(&uuid_for(profile_id)).unwrap().unwrap();
    let assessment = &saved.reset_assessments[0];
    let state = assessment.state;
    let generation = assessment.generation_run_id.clone();

    if state == QuotaResetState::Confirmed {
        assert_eq!(
            generation.as_deref(),
            Some(uuid_for(run_b).as_str()),
            "new generation must match run_b"
        );
        // Replay exact same run_id must be rejected without adding a generation.
        assert_eq!(
            db.accept_quota(next.clone(), None),
            Err(ActivityError::AlreadyAccepted)
        );
        // Repeating the same window state at a later timestamp must not mint a second generation.
        let replay = make_quota_reading(
            run_c,
            profile_id,
            home_id,
            binding_b,
            next_version,
            next_source,
            case.obs_at + 1,
            next_limit,
            !case.same_role,
            QuotaWindow {
                used_percent: case.next_used,
                window_duration_mins: case.next_dur,
                resets_at_unix: case.next_reset,
            },
        );
        db.accept_quota(replay, None).unwrap();
        let after = db.current_quota(&uuid_for(profile_id)).unwrap().unwrap();
        assert_eq!(after.reset_assessments[0].state, QuotaResetState::Confirmed);
        assert_eq!(after.reset_assessments[0].generation_run_id, generation);
    }
    (state, generation, Some(uuid_for(run_b)))
}

#[test]
fn at150_bounded_exhaustive_reset_confirmation_and_deadline_mutation_check() {
    const DEADLINE: i64 = 1_750_000_000;
    let dir = private_dir();
    let mut db = Storage::create(&dir.path().join("reset.db"), &KEY).unwrap();
    let mut seq = 100u32;

    let mut cases = Vec::new();
    // 1. Complete Cartesian product of core provenance, deadline, reset, and usage conditions
    //    (2 * 2 * 3 * 4 * 3 = 144 pairs).
    for same_provider_version in [false, true] {
        for same_source_kind in [false, true] {
            for obs_at in [DEADLINE - 1, DEADLINE, DEADLINE + 1] {
                for next_reset in [None, Some(DEADLINE - 1), Some(DEADLINE), Some(DEADLINE + 1)] {
                    for next_used in [20u8, 80u8, 90u8] {
                        cases.push(ResetCase {
                            has_prior: true,
                            same_binding: true,
                            same_limit_id: true,
                            same_role: true,
                            prior_dur: Some(300),
                            next_dur: Some(300),
                            same_provider_version,
                            same_source_kind,
                            prior_reset: Some(DEADLINE),
                            obs_at,
                            next_reset,
                            prior_used: 80,
                            next_used,
                        });
                    }
                }
            }
        }
    }

    // 2. Every compatibility/absence condition flipped across deadline and next-reset boundaries.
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
                for next_used in [20u8, 80u8, 90u8] {
                    cases.push(ResetCase {
                        has_prior,
                        same_binding,
                        same_limit_id,
                        same_role,
                        prior_dur,
                        next_dur,
                        same_provider_version: true,
                        same_source_kind: true,
                        prior_reset,
                        obs_at,
                        next_reset,
                        prior_used: 80,
                        next_used,
                    });
                }
            }
        }
    }

    assert_eq!(cases.len(), 468);
    let mut confirmed_count = 0usize;
    let mut mutated_oracle_mismatches = 0usize;
    for case in &cases {
        let (actual_state, actual_generation, _) = run_reset_case(&mut db, &mut seq, *case);
        let expected_confirm = oracle_should_confirm(*case, true);
        assert_eq!(
            actual_state == QuotaResetState::Confirmed,
            expected_confirm,
            "§6.2 mismatch for {case:?}"
        );
        if expected_confirm {
            confirmed_count += 1;
        } else {
            assert_eq!(
                actual_generation, None,
                "unconfirmed case must have generation == None for {case:?}"
            );
        }
        // Check against the deliberately mutated oracle (deadline condition removed).
        if (actual_state == QuotaResetState::Confirmed) != oracle_should_confirm(*case, false) {
            mutated_oracle_mismatches += 1;
        }
    }
    // Exactly two cases in the checked domain confirm:
    // obs_at in {DEADLINE, DEADLINE + 1}, next_reset = Some(DEADLINE + 1), next_used = 20, all compatible.
    assert_eq!(confirmed_count, 2);
    // AT-150 self-check: removing the deadline condition must be detected on obs_at = DEADLINE - 1.
    assert_eq!(mutated_oracle_mismatches, 1);

    // Confirm revoked local-log consent refuses scans cleanly.
    let withdrawn = db
        .set_log_source(
            "claude",
            "/srv/synthetic/revoked",
            LogConsent::Withdrawn,
            "2026-11-20T12:00:00.000Z",
        )
        .unwrap()
        .id;
    assert_eq!(
        db.save_local_usage_scan(&LocalUsageScan {
            log_source_ids: &[withdrawn],
            scanner_version: "20.0.48",
            time_zone: "UTC",
            since: None,
            scanned_at_utc: "2026-11-20T12:05:00.000Z",
            rows: &[],
        }),
        Err(openusage_storage::LocalLogError::NotConsented)
    );
}

#[test]
fn history_warning_clears_even_a_present_projection() {
    use openusage_storage::pace::WindowPace;
    let pace = WindowPace {
        state: PaceState::OnPace,
        even_pace_bp: Some(5000),
        rate_bp_per_hour: Some(800),
        projected_used_bp: Some(8000),
        actual_used_bp: Some(4000),
    };
    assert_eq!(
        pace.warned_by_history(),
        WindowPace {
            state: PaceState::FastBurn,
            projected_used_bp: None,
            ..pace
        }
    );
}

#[test]
fn at149_scan_replay_missing_input_and_withdrawal() {
    let dir = private_dir();
    let mut db = Storage::create(&dir.path().join("scan.db"), &KEY).unwrap();
    let now = "2026-11-20T12:00:00.000Z";
    let folder = "/srv/synthetic/logs";
    let source = db
        .set_log_source("claude", folder, LogConsent::Granted, now)
        .unwrap();
    let row = LocalUsageRow {
        local_date: "2026-11-19".into(),
        tool: "claude".into(),
        model: "synthetic".into(),
        input_tokens: 17,
        output_tokens: 3,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        total_tokens: 20,
        estimated_value_usd_micros: None,
    };
    let mut scan = LocalUsageScan {
        log_source_ids: &[source.id],
        scanner_version: "20.0.48",
        time_zone: "UTC",
        since: None,
        scanned_at_utc: now,
        rows: &[row],
    };
    assert_eq!(db.save_local_usage_scan(&scan).unwrap().inserted, 1);
    scan.scanned_at_utc = "2026-11-20T12:01:00.000Z";
    assert_eq!(db.save_local_usage_scan(&scan).unwrap().unchanged, 1);
    let days = db.local_usage_days("2026-11-18", "2026-11-20").unwrap();
    assert_eq!(days.len(), 1);
    assert_eq!(days[0].counts.total_tokens, 20, "duplicate usage");
    let mut obs = make_obs(
        "claude",
        "synthetic",
        "2026-11-19",
        None,
        None,
        Some(2),
        None,
        Some(3),
        None,
        20,
        None,
        None,
        None,
        None,
    );
    obs.anomaly = Some("missing_input".into());
    assert_eq!(
        normalize_observation(&obs).uncached_input,
        None,
        "missing input became zero"
    );
    db.set_log_source(
        "claude",
        folder,
        LogConsent::Withdrawn,
        "2026-11-20T12:02:00.000Z",
    )
    .unwrap();
    scan.scanned_at_utc = "2026-11-20T12:03:00.000Z";
    assert_eq!(
        db.save_local_usage_scan(&scan),
        Err(openusage_storage::LocalLogError::NotConsented),
        "revoked consent"
    );
}

#[test]
fn at149_quota_stays_with_its_account_and_rejects_forged_reset_history() {
    use openusage_storage::{BackupValidationError, validate_backup_snapshot};
    let dir = private_dir();
    let path = dir.path().join("quota.db");
    let mut db = Storage::create(&path, &KEY).unwrap();
    let deadline = 1_700_001_000;
    for profile in [10, 20] {
        db.create_profile(
            &uuid_for(profile),
            &format!("Synthetic {profile}"),
            &uuid_for(profile + 1),
        )
        .unwrap();
        for step in 0..2 {
            let reading = make_quota_reading(
                profile + 3 + step,
                profile,
                profile + 1,
                profile + 2,
                "0.163.0",
                ActivitySourceKind::TestFixture,
                deadline - 2 + i64::from(step),
                "codex",
                false,
                QuotaWindow {
                    used_percent: if step == 0 { 80 } else { 20 },
                    window_duration_mins: Some(300),
                    resets_at_unix: Some(deadline + i64::from(step) * 18000),
                },
            );
            db.accept_quota(
                reading.clone(),
                (step == 0).then(|| binding_input(&reading, None)),
            )
            .unwrap();
        }
    }
    for profile in [10, 20] {
        let current = db.current_quota(&uuid_for(profile)).unwrap().unwrap();
        assert_eq!(
            current.binding.profile_id,
            uuid_for(profile),
            "wrong account"
        );
        let assessment = &current.reset_assessments[0];
        assert_eq!(
            assessment.state,
            QuotaResetState::NotConfirmed,
            "false reset before deadline"
        );
        assert_eq!(assessment.pending_reset_at_unix, Some(deadline));
        assert_eq!(format!("{assessment:?}"), "QuotaResetAssessment { .. }");
    }
    let snapshot = db.backup_snapshot().unwrap();
    validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();
    let copy = dir.path().join("forged.db");
    std::fs::write(&copy, &snapshot.bytes).unwrap();
    let conn = rusqlite::Connection::open(&copy).unwrap();
    assert_eq!(conn.execute("UPDATE quota_reset_assessments SET pending_reset_at_utc=NULL WHERE collection_run_id=?1", [uuid_for(14)]).unwrap(),1);
    drop(conn);
    assert_eq!(
        validate_backup_snapshot(&std::fs::read(copy).unwrap(), snapshot.schema_version),
        Err(BackupValidationError::InvalidDatabase)
    );
    drop(db);
    let original = std::fs::read(&path).unwrap();
    let truncated = &original[..512];
    std::fs::write(&path, truncated).unwrap();
    assert!(Storage::open_read_only(&path, &KEY).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), truncated);
    assert!(Storage::open(&path, &KEY).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), truncated);
    std::fs::write(&path, original).unwrap();
    let restored = Storage::open(&path, &KEY).unwrap();
    assert_eq!(
        restored
            .current_quota(&uuid_for(10))
            .unwrap()
            .unwrap()
            .commit
            .collection_run_id,
        uuid_for(14)
    );
}

#[test]
fn quota_reset_derive_isolates_assessments_across_limits_and_roles() {
    use openusage_storage::{QuotaWindowRole, validate_backup_snapshot};

    const DEADLINE: i64 = 1_750_000_000;
    let dir = private_dir();
    let mut db = Storage::create(&dir.path().join("multi-limit.db"), &KEY).unwrap();
    let profile_id = 300;
    let home_id = 301;
    let binding_id = 302;
    db.create_profile(
        &uuid_for(profile_id),
        "Synthetic Multi-Limit",
        &uuid_for(home_id),
    )
    .unwrap();

    let build_reading = |run_id: u32, observed_unix: i64, a_primary: QuotaWindow| {
        let observed = utc_at(observed_unix);
        let run = uuid_for(run_id);
        let profile = uuid_for(profile_id);
        let binding = uuid_for(binding_id);
        QuotaReading {
            run_id: run.clone(),
            binding: ProfileBinding {
                profile_id: profile.clone(),
                home_reference: uuid_for(home_id),
                binding_id: binding.clone(),
            },
            identity_evidence: ProfileIdentityEvidence {
                email: EMAIL.into(),
                plan: Some("synthetic-plan".into()),
            },
            provider_version: "0.163.0".into(),
            source_kind: ActivitySourceKind::TestFixture,
            started_at_utc: observed.clone(),
            observed_at_utc: observed.clone(),
            completed_at_utc: observed.clone(),
            limits: vec![
                QuotaLimit {
                    limit_id: "limit-a".into(),
                    limit_name: Some("Synthetic Limit A".into()),
                    primary: Some(a_primary),
                    secondary: Some(QuotaWindow {
                        used_percent: 80,
                        window_duration_mins: Some(10_080),
                        resets_at_unix: Some(DEADLINE + 500),
                    }),
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                },
                QuotaLimit {
                    limit_id: "limit-b".into(),
                    limit_name: Some("Synthetic Limit B".into()),
                    primary: Some(QuotaWindow {
                        used_percent: 80,
                        window_duration_mins: Some(300),
                        resets_at_unix: Some(DEADLINE + 1_000),
                    }),
                    secondary: None,
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                },
            ],
            available_reset_credits: None,
            reset_credit_details: None,
            evidence: Some(ReadingEvidenceInput {
                context: ReadingEvidenceContext {
                    method: EvidenceMethod::Quota,
                    run_id: run,
                    profile_id: profile,
                    binding_id: binding,
                    provider_version: "0.163.0".into(),
                    source_kind: ActivitySourceKind::TestFixture,
                    observed_at_utc: observed,
                },
                adapter_revision: 1,
                response: ResponseEvidenceInput {
                    projection_version: 1,
                    redacted_response_hash: "a".repeat(64),
                    format_fingerprint: "b".repeat(64),
                    unused_fields: vec![],
                },
            }),
        }
    };

    let r1 = build_reading(
        310,
        DEADLINE - 10,
        QuotaWindow {
            used_percent: 80,
            window_duration_mins: Some(300),
            resets_at_unix: Some(DEADLINE - 5),
        },
    );
    let r2 = build_reading(
        311,
        DEADLINE,
        QuotaWindow {
            used_percent: 20,
            window_duration_mins: Some(300),
            resets_at_unix: Some(DEADLINE + 18_000),
        },
    );
    let r3 = build_reading(
        312,
        DEADLINE + 10,
        QuotaWindow {
            used_percent: 20,
            window_duration_mins: Some(300),
            resets_at_unix: Some(DEADLINE + 18_000),
        },
    );

    db.accept_quota(r1.clone(), Some(binding_input(&r1, None)))
        .unwrap();
    db.accept_quota(r2, None).unwrap();
    db.accept_quota(r3, None).unwrap();

    let saved = db.current_quota(&uuid_for(profile_id)).unwrap().unwrap();
    let find = |limit_id: &str, role: QuotaWindowRole| {
        saved
            .reset_assessments
            .iter()
            .find(|a| a.limit_id == limit_id && a.window_role == role)
            .unwrap()
    };

    let a_primary = find("limit-a", QuotaWindowRole::Primary);
    assert_eq!(a_primary.state, QuotaResetState::Confirmed);
    assert_eq!(
        a_primary.generation_run_id.as_deref(),
        Some(uuid_for(311).as_str())
    );
    assert_eq!(a_primary.pending_reset_at_unix, Some(DEADLINE + 18_000));

    // Same limit_id with different window_role must not inherit limit-a Primary's confirmation.
    let a_secondary = find("limit-a", QuotaWindowRole::Secondary);
    assert_eq!(a_secondary.state, QuotaResetState::NotConfirmed);
    assert_eq!(a_secondary.generation_run_id, None);
    assert_eq!(a_secondary.pending_reset_at_unix, Some(DEADLINE + 500));

    // Different limit_id with same window_role must not inherit limit-a Primary's confirmation.
    let b_primary = find("limit-b", QuotaWindowRole::Primary);
    assert_eq!(b_primary.state, QuotaResetState::NotConfirmed);
    assert_eq!(b_primary.generation_run_id, None);
    assert_eq!(b_primary.pending_reset_at_unix, Some(DEADLINE + 1_000));

    let snapshot = db.backup_snapshot().unwrap();
    validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();
}

#[test]
fn quota_reset_validate_rejects_non_tail_current_reading() {
    use openusage_storage::{BackupValidationError, validate_backup_snapshot};

    let dir = private_dir();
    let mut db = Storage::create(&dir.path().join("chain.db"), &KEY).unwrap();
    let profile_id = 400;
    let home_id = 401;
    let binding_id = 402;
    let deadline = 1_750_000_000;
    db.create_profile(&uuid_for(profile_id), "Synthetic Chain", &uuid_for(home_id))
        .unwrap();
    for (idx, run_id) in [410u32, 411u32].into_iter().enumerate() {
        let reading = make_quota_reading(
            run_id,
            profile_id,
            home_id,
            binding_id,
            "0.163.0",
            ActivitySourceKind::TestFixture,
            deadline + idx as i64,
            "codex",
            false,
            QuotaWindow {
                used_percent: 40 + idx as u8 * 10,
                window_duration_mins: Some(300),
                resets_at_unix: Some(deadline + 3_600),
            },
        );
        db.accept_quota(
            reading.clone(),
            (idx == 0).then(|| binding_input(&reading, None)),
        )
        .unwrap();
    }

    let snapshot = db.backup_snapshot().unwrap();
    validate_backup_snapshot(&snapshot.bytes, snapshot.schema_version).unwrap();

    let copy = dir.path().join("non-tail.db");
    std::fs::write(&copy, &snapshot.bytes).unwrap();
    let conn = rusqlite::Connection::open(&copy).unwrap();
    conn.execute_batch("PRAGMA foreign_keys = OFF;").unwrap();
    assert_eq!(
        conn.execute(
            "UPDATE current_quota_readings SET collection_run_id=?1, updated_at_utc=?2 WHERE profile_id=?3",
            rusqlite::params![uuid_for(410), utc_at(deadline), uuid_for(profile_id)],
        )
        .unwrap(),
        1
    );
    assert_eq!(
        conn.execute(
            "UPDATE current_quota SET collection_run_id=?1, used_percent=40, updated_at_utc=?2 WHERE profile_id=?3",
            rusqlite::params![uuid_for(410), utc_at(deadline), uuid_for(profile_id)],
        )
        .unwrap(),
        1
    );
    let mut fk = conn.prepare("PRAGMA foreign_key_check").unwrap();
    assert!(fk.query([]).unwrap().next().unwrap().is_none());
    drop(fk);
    drop(conn);
    assert_eq!(
        validate_backup_snapshot(&std::fs::read(copy).unwrap(), snapshot.schema_version),
        Err(BackupValidationError::InvalidDatabase)
    );
}
