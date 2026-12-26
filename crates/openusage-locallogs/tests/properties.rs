//! Slice 9 property tests for `openusage-locallogs` (AT-149, OU-LOG-007, OU-LOG-013, OU-COST-001).
//! Covers exact integer pricing arithmetic, strict report parsers, missing-value preservation,
//! order independence, and no-panic robustness on synthetic inputs only.

use openusage_locallogs::pricing::{estimate_micros, override_rate};
use openusage_locallogs::{
    ReportError, parse_agent_sessions, parse_codex_snapshot, parse_daily_by_agent, parse_hours,
    parse_sessions,
};
use proptest::prelude::*;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const MAX_COUNT: u64 = 1_000_000_000_000_000;

fn synthetic_model(index: usize) -> String {
    format!("synthetic-model-{index}")
}

fn synthetic_date(day_offset: u32) -> String {
    // Valid Gregorian dates in 2026-01..=2026-12 (365 days, non-leap year).
    const MONTHS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut rem = day_offset % 365;
    for (idx, &days) in MONTHS.iter().enumerate() {
        if rem < days {
            return format!("2026-{:02}-{:02}", idx + 1, rem + 1);
        }
        rem -= days;
    }
    unreachable!()
}

fn synthetic_hour(hour_offset: u32) -> (String, String) {
    let day = (hour_offset / 24) % 28 + 1;
    let hour = hour_offset % 24;
    let next_day = ((hour_offset + 1) / 24) % 28 + 1;
    let next_hour = (hour_offset + 1) % 24;
    (
        format!("2026-11-{day:02}T{hour:02}:00:00.000Z"),
        format!("2026-11-{next_day:02}T{next_hour:02}:00:00.000Z"),
    )
}

#[derive(Clone, Debug)]
struct GenModel {
    name: String,
    input: u64,
    output: u64,
    write: u64,
    read: u64,
    cost_micros: u64,
    missing_pricing: bool,
}

#[derive(Clone, Debug)]
struct GenAgent {
    agent: &'static str,
    models: Vec<GenModel>,
}

fn build_daily_json(
    day_period: &str,
    agents: &[GenAgent],
) -> (Vec<u8>, BTreeMap<(&'static str, String), GenModel>) {
    let mut expected = BTreeMap::new();
    let mut agent_values = Vec::new();
    let mut day_input = 0u64;
    let mut day_output = 0u64;
    let mut day_write = 0u64;
    let mut day_read = 0u64;
    let mut day_cost_micros = 0u64;
    let mut day_models = Vec::new();
    let mut day_model_names = Vec::new();
    let mut agent_names = Vec::new();
    let mut unpriced = BTreeSet::new();

    for agent in agents {
        let mut a_in = 0u64;
        let mut a_out = 0u64;
        let mut a_write = 0u64;
        let mut a_read = 0u64;
        let mut a_cost = 0u64;
        let mut a_models = Vec::new();
        let mut a_model_names = Vec::new();

        for m in &agent.models {
            a_in += m.input;
            a_out += m.output;
            a_write += m.write;
            a_read += m.read;
            a_cost += m.cost_micros;
            if m.missing_pricing {
                unpriced.insert(m.name.clone());
            }
            let model_json = json!({
                "cacheCreationTokens": m.write,
                "cacheReadTokens": m.read,
                "cost": (m.cost_micros as f64) / 1_000_000.0,
                "inputTokens": m.input,
                "missingPricing": m.missing_pricing,
                "modelName": m.name,
                "outputTokens": m.output,
            });
            a_models.push(model_json.clone());
            a_model_names.push(m.name.clone());
            day_models.push(model_json);
            day_model_names.push(m.name.clone());
            expected.insert((agent.agent, m.name.clone()), m.clone());
        }

        agent_names.push(agent.agent);
        agent_values.push(json!({
            "agent": agent.agent,
            "cacheCreationTokens": a_write,
            "cacheReadTokens": a_read,
            "inputTokens": a_in,
            "modelBreakdowns": a_models,
            "modelsUsed": a_model_names,
            "outputTokens": a_out,
            "totalCost": (a_cost as f64) / 1_000_000.0,
            "totalTokens": a_in + a_out + a_write + a_read,
        }));

        day_input += a_in;
        day_output += a_out;
        day_write += a_write;
        day_read += a_read;
        day_cost_micros += a_cost;
    }

    let day_total = day_input + day_output + day_write + day_read;
    let total_cost = (day_cost_micros as f64) / 1_000_000.0;
    let report = json!({
        "daily": [{
            "agent": "all",
            "agents": agent_values,
            "cacheCreationTokens": day_write,
            "cacheReadTokens": day_read,
            "inputTokens": day_input,
            "metadata": { "agents": agent_names },
            "modelBreakdowns": day_models,
            "modelsUsed": day_model_names,
            "outputTokens": day_output,
            "period": day_period,
            "totalCost": total_cost,
            "totalTokens": day_total,
        }],
        "totals": {
            "cacheCreationTokens": day_write,
            "cacheReadTokens": day_read,
            "inputTokens": day_input,
            "outputTokens": day_output,
            "totalCost": total_cost,
            "totalTokens": day_total,
            "unpricedModels": unpriced.into_iter().collect::<Vec<_>>(),
        }
    });
    (serde_json::to_vec(&report).unwrap(), expected)
}

fn gen_model_strategy(max_count: u64) -> impl Strategy<Value = Vec<GenModel>> {
    prop::collection::vec(
        (
            0u64..=max_count,
            0u64..=max_count,
            0u64..=max_count,
            0u64..=max_count,
            0u64..=10_000_000u64,
            any::<bool>(),
        ),
        1..=4,
    )
    .prop_map(|items| {
        items
            .into_iter()
            .enumerate()
            .map(
                |(i, (input, output, write, read, cost_micros, missing_pricing))| GenModel {
                    name: synthetic_model(i),
                    input,
                    output,
                    write,
                    read,
                    cost_micros,
                    missing_pricing,
                },
            )
            .collect()
    })
}

fn pricing_model_strategy() -> impl Strategy<Value = &'static str> {
    prop::sample::select(vec![
        "gemini-4-hydrogen",
        "gemini-4-helium",
        "gemini-4-hydrogen-tiered-high",
    ])
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    #[test]
    fn pricing_estimate_micros_matches_exact_u128_half_up_without_overflow(
        model in pricing_model_strategy(),
        input in 0u64..=10_000_000_000_000u64,
        output in 0u64..=10_000_000_000_000u64,
        cache_read in 0u64..=10_000_000_000_000u64,
    ) {
        let rate = override_rate("antigravity", model).unwrap();
        let expected_num = u128::from(input) * u128::from(rate.input_micros_per_m)
            + u128::from(output) * u128::from(rate.output_micros_per_m)
            + u128::from(cache_read) * u128::from(rate.cache_read_micros_per_m);
        let expected_micros = u64::try_from((expected_num + 500_000) / 1_000_000).ok();
        let actual = estimate_micros("antigravity", model, input, output, 0, cache_read);
        prop_assert_eq!(actual.map(|e| e.micros), expected_micros);
        if let Some(est) = actual {
            prop_assert_eq!(est.estimated, rate.estimated);
        }
    }

    #[test]
    fn pricing_estimate_micros_is_monotonic_and_case_whitespace_invariant(
        model in pricing_model_strategy(),
        input in 0u64..=1_000_000_000_000u64,
        output in 0u64..=1_000_000_000_000u64,
        cache_read in 0u64..=1_000_000_000_000u64,
        delta in 0u64..=1_000_000_000u64,
    ) {
        let base = estimate_micros("antigravity", model, input, output, 0, cache_read).unwrap();
        let padded = format!("  {}  ", model.to_ascii_uppercase());
        let same = estimate_micros("antigravity", &padded, input, output, 0, cache_read).unwrap();
        prop_assert_eq!(base, same);

        let grown = estimate_micros(
            "antigravity",
            model,
            input + delta,
            output + delta,
            0,
            cache_read + delta,
        ).unwrap();
        prop_assert!(grown.micros >= base.micros);
    }

    #[test]
    fn pricing_missing_model_or_nonzero_cache_write_never_becomes_zero(
        model in pricing_model_strategy(),
        input in any::<u64>(),
        output in any::<u64>(),
        cache_write in 1u64..=u64::MAX,
        cache_read in any::<u64>(),
    ) {
        prop_assert_eq!(estimate_micros("antigravity", model, input, output, cache_write, cache_read), None);
        prop_assert_eq!(estimate_micros("antigravity", "unpriced-synthetic-model", input, output, 0, cache_read), None);
        prop_assert_eq!(estimate_micros("other-tool", model, input, output, 0, cache_read), None);
    }

    #[test]
    fn pricing_estimate_micros_handles_extreme_u64_without_panic(
        model in pricing_model_strategy(),
        input in any::<u64>(),
        output in any::<u64>(),
        cache_write in any::<u64>(),
        cache_read in any::<u64>(),
    ) {
        let _ = estimate_micros("antigravity", model, input, output, cache_write, cache_read);
    }

    #[test]
    fn daily_parser_preserves_exact_sums_and_unpriced_none(
        day_offset in 0u32..365,
        claude_models in gen_model_strategy(1_000_000_000_000u64),
        codex_models in gen_model_strategy(1_000_000_000_000u64),
        include_claude in any::<bool>(),
        include_codex in any::<bool>(),
    ) {
        prop_assume!(include_claude || include_codex);
        let mut agents = Vec::new();
        if include_claude {
            agents.push(GenAgent { agent: "claude", models: claude_models });
        }
        if include_codex {
            agents.push(GenAgent { agent: "codex", models: codex_models });
        }
        let date = synthetic_date(day_offset);
        let (bytes, expected) = build_daily_json(&date, &agents);
        let rows = parse_daily_by_agent(&bytes).unwrap();
        prop_assert_eq!(rows.len(), expected.len());
        for row in &rows {
            let exp = &expected[&(row.tool, row.model.clone())];
            prop_assert_eq!(&row.date, &date);
            prop_assert_eq!(row.input_tokens, exp.input);
            prop_assert_eq!(row.output_tokens, exp.output);
            prop_assert_eq!(row.cache_write_tokens, exp.write);
            prop_assert_eq!(row.cache_read_tokens, exp.read);
            prop_assert_eq!(
                row.total_tokens,
                exp.input + exp.output + exp.write + exp.read
            );
            if exp.missing_pricing {
                prop_assert_eq!(row.estimated_value_micros, None);
            } else {
                prop_assert_eq!(row.estimated_value_micros, Some(exp.cost_micros));
            }
        }
    }

    #[test]
    fn daily_parser_is_order_independent_for_agents_and_models(
        day_offset in 0u32..365,
        mut claude_models in gen_model_strategy(1_000_000_000u64),
        mut codex_models in gen_model_strategy(1_000_000_000u64),
        flip_agents in any::<bool>(),
        reverse_claude in any::<bool>(),
        reverse_codex in any::<bool>(),
    ) {
        let date = synthetic_date(day_offset);
        let canonical = vec![
            GenAgent { agent: "claude", models: claude_models.clone() },
            GenAgent { agent: "codex", models: codex_models.clone() },
        ];
        if reverse_claude {
            claude_models.reverse();
        }
        if reverse_codex {
            codex_models.reverse();
        }
        let mut reordered = vec![
            GenAgent { agent: "claude", models: claude_models },
            GenAgent { agent: "codex", models: codex_models },
        ];
        if flip_agents {
            reordered.reverse();
        }
        let (bytes_a, _) = build_daily_json(&date, &canonical);
        let (bytes_b, _) = build_daily_json(&date, &reordered);
        let key = |r: &openusage_locallogs::UsageRow| (r.date.clone(), r.tool, r.model.clone());
        let mut rows_a = parse_daily_by_agent(&bytes_a).unwrap();
        let mut rows_b = parse_daily_by_agent(&bytes_b).unwrap();
        rows_a.sort_by_key(key);
        rows_b.sort_by_key(key);
        prop_assert_eq!(rows_a, rows_b);
    }

    #[test]
    fn daily_parser_rejects_tampered_totals_and_out_of_range_counts(
        day_offset in 0u32..365,
        models in gen_model_strategy(1_000_000_000u64),
        delta in 1u64..=1000u64,
    ) {
        let date = synthetic_date(day_offset);
        let (bytes, _) = build_daily_json(&date, &[GenAgent { agent: "claude", models }]);
        let mut tampered: Value = serde_json::from_slice(&bytes).unwrap();
        let orig = tampered["totals"]["totalTokens"].as_u64().unwrap();
        tampered["totals"]["totalTokens"] = json!(orig + delta);
        let err = parse_daily_by_agent(&serde_json::to_vec(&tampered).unwrap()).unwrap_err();
        prop_assert!(matches!(err, ReportError::Inconsistent(_)));

        let mut overflowed: Value = serde_json::from_slice(&bytes).unwrap();
        overflowed["daily"][0]["agents"][0]["modelBreakdowns"][0]["inputTokens"] = json!(MAX_COUNT + 1);
        let err = parse_daily_by_agent(&serde_json::to_vec(&overflowed).unwrap()).unwrap_err();
        prop_assert!(matches!(err, ReportError::Inconsistent(_)));
    }

    #[test]
    fn hours_parser_preserves_exact_sums_and_drops_gap_blocks(
        raw_blocks in prop::collection::vec(
            (
                any::<bool>(),
                0u64..=1_000_000_000u64,
                0u64..=1_000_000_000u64,
                0u64..=1_000_000_000u64,
                0u64..=1_000_000_000u64,
            ),
            0..=8,
        ),
    ) {
        let mut blocks = Vec::new();
        let mut expected = Vec::new();
        for (idx, (is_gap, input, output, write, read)) in raw_blocks.into_iter().enumerate() {
            let (start, end) = synthetic_hour(idx as u32);
            if is_gap {
                blocks.push(json!({
                    "actualEndTime": null,
                    "burnRate": null,
                    "costUSD": 0.0,
                    "endTime": end,
                    "entries": 0,
                    "id": start,
                    "isActive": false,
                    "isGap": true,
                    "models": [],
                    "projection": null,
                    "startTime": start,
                    "tokenCounts": {
                        "cacheCreationInputTokens": 0,
                        "cacheReadInputTokens": 0,
                        "inputTokens": 0,
                        "outputTokens": 0
                    },
                    "totalTokens": 0
                }));
            } else {
                let total = input + output + write + read;
                blocks.push(json!({
                    "actualEndTime": start,
                    "burnRate": null,
                    "costUSD": 0.01,
                    "endTime": end,
                    "entries": 1,
                    "id": start,
                    "isActive": false,
                    "isGap": false,
                    "models": ["synthetic-model"],
                    "projection": null,
                    "startTime": start,
                    "tokenCounts": {
                        "cacheCreationInputTokens": write,
                        "cacheReadInputTokens": read,
                        "inputTokens": input,
                        "outputTokens": output
                    },
                    "totalTokens": total
                }));
                expected.push((start, input, output, write, read, total));
            }
        }
        let payload = serde_json::to_vec(&json!({ "blocks": blocks })).unwrap();
        let rows = parse_hours(&payload).unwrap();
        prop_assert_eq!(rows.len(), expected.len());
        for (row, (start, input, output, write, read, total)) in rows.iter().zip(expected) {
            prop_assert_eq!(row.tool, "claude");
            prop_assert_eq!(&row.start_utc, &start);
            prop_assert_eq!(row.input_tokens, input);
            prop_assert_eq!(row.output_tokens, output);
            prop_assert_eq!(row.cache_write_tokens, write);
            prop_assert_eq!(row.cache_read_tokens, read);
            prop_assert_eq!(row.total_tokens, total);
        }
    }

    #[test]
    fn parsers_never_panic_on_arbitrary_bytes(bytes in prop::collection::vec(any::<u8>(), 0..=256)) {
        let _ = parse_daily_by_agent(&bytes);
        let _ = parse_hours(&bytes);
        let _ = parse_sessions("claude", &bytes);
        let _ = parse_sessions("codex", &bytes);
        let _ = parse_codex_snapshot(&bytes);
        let _ = parse_agent_sessions("pi", &bytes);
    }
}

#[test]
fn date_and_hour_parsers_cover_calendar_boundaries_and_reject_impossible_dates() {
    let model = |name: &str| GenModel {
        name: name.into(),
        input: 100,
        output: 50,
        write: 10,
        read: 25,
        cost_micros: 12_345,
        missing_pricing: false,
    };

    // Valid month-end, year-end, and leap-day dates must parse with exact values.
    for date in [
        "2024-02-29",
        "2000-02-29",
        "2026-01-31",
        "2026-04-30",
        "2026-11-30",
        "2026-12-31",
        "2027-01-01",
    ] {
        let (bytes, _) = build_daily_json(
            date,
            &[GenAgent {
                agent: "claude",
                models: vec![model("synthetic-model-0")],
            }],
        );
        let rows = parse_daily_by_agent(&bytes).unwrap_or_else(|e| panic!("{date}: {e:?}"));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].date, date);
        assert_eq!(rows[0].total_tokens, 185);
    }

    // Impossible calendar dates must be rejected strictly.
    for bad_date in [
        "2025-02-29",
        "2026-04-31",
        "2100-02-29",
        "2024-02-30",
        "2026-13-01",
    ] {
        let (bytes, _) = build_daily_json(
            bad_date,
            &[GenAgent {
                agent: "claude",
                models: vec![model("synthetic-model-0")],
            }],
        );
        let err = parse_daily_by_agent(&bytes).unwrap_err();
        assert!(
            matches!(err, ReportError::Shape(_)),
            "expected Shape rejection for {bad_date}, got {err:?}"
        );
    }

    let hour_block = |start: &str, end: &str, input: u64| {
        json!({
            "actualEndTime": start,
            "burnRate": null,
            "costUSD": 0.01,
            "endTime": end,
            "entries": 1,
            "id": start,
            "isActive": false,
            "isGap": false,
            "models": ["synthetic-model"],
            "projection": null,
            "startTime": start,
            "tokenCounts": {
                "cacheCreationInputTokens": 0,
                "cacheReadInputTokens": 0,
                "inputTokens": input,
                "outputTokens": 0
            },
            "totalTokens": input
        })
    };

    // Valid UTC hour transitions across month-end, leap-day, and year-end.
    let valid_hours = json!({
        "blocks": [
            hour_block("2024-02-28T23:00:00.000Z", "2024-02-29T00:00:00.000Z", 10),
            hour_block("2024-02-29T00:00:00.000Z", "2024-02-29T01:00:00.000Z", 20),
            hour_block("2024-02-29T23:00:00.000Z", "2024-03-01T00:00:00.000Z", 30),
            hour_block("2026-01-31T23:00:00.000Z", "2026-02-01T00:00:00.000Z", 40),
            hour_block("2026-12-31T23:00:00.000Z", "2027-01-01T00:00:00.000Z", 50),
        ]
    });
    let rows = parse_hours(&serde_json::to_vec(&valid_hours).unwrap()).unwrap();
    assert_eq!(rows.len(), 5);
    assert_eq!(rows[0].start_utc, "2024-02-28T23:00:00.000Z");
    assert_eq!(rows[1].start_utc, "2024-02-29T00:00:00.000Z");
    assert_eq!(rows[2].start_utc, "2024-02-29T23:00:00.000Z");
    assert_eq!(rows[3].start_utc, "2026-01-31T23:00:00.000Z");
    assert_eq!(rows[4].start_utc, "2026-12-31T23:00:00.000Z");

    // Non-UTC offsets and impossible dates are rejected by the strict UTC hour parser.
    for (bad_start, bad_end) in [
        ("2025-02-29T00:00:00.000Z", "2025-02-29T01:00:00.000Z"),
        ("2026-04-31T00:00:00.000Z", "2026-04-31T01:00:00.000Z"),
        ("2026-01-31T23:00:00+05:30", "2026-02-01T00:00:00+05:30"),
        ("2024-02-29T00:00:00-08:00", "2024-02-29T01:00:00-08:00"),
    ] {
        let payload = serde_json::to_vec(&json!({
            "blocks": [hour_block(bad_start, bad_end, 10)]
        }))
        .unwrap();
        assert!(
            parse_hours(&payload).is_err(),
            "expected rejection for hour block {bad_start}..{bad_end}"
        );
    }
}

#[test]
fn tiered_fallback_is_estimated_and_has_a_distinct_tool_revision() {
    use openusage_locallogs::pricing::{OverrideRate, tool_table_revision};
    use std::hash::{DefaultHasher, Hash, Hasher};

    let base_rate = OverrideRate {
        input_micros_per_m: 1_500_000,
        output_micros_per_m: 7_500_000,
        cache_read_micros_per_m: 75_000,
        estimated: false,
        source: "Google Cloud Vertex AI / AI Studio list pricing",
        verified_date: "2026-12-19",
    };
    let expected_rate_table = [
        ("gemini-4-hydrogen", base_rate),
        ("gemini-4-helium", base_rate),
        (
            "gemini-4-hydrogen-tiered-high",
            OverrideRate {
                estimated: true,
                ..base_rate
            },
        ),
    ];
    let table_hash = |rows: &[(&str, OverrideRate)]| {
        let mut hash = DefaultHasher::new();
        rows.hash(&mut hash);
        hash.finish()
    };

    let estimate = |model| estimate_micros("antigravity", model, 1_000_000, 0, 0, 0).unwrap();
    let base = estimate("gemini-4-hydrogen");
    let fallback = estimate("gemini-4-hydrogen-tiered-high");
    assert!(
        !override_rate("antigravity", "gemini-4-hydrogen")
            .unwrap()
            .estimated
    );
    assert!(
        override_rate("antigravity", "gemini-4-hydrogen-tiered-high")
            .unwrap()
            .estimated
    );
    assert!(!base.estimated);
    assert!(fallback.estimated);
    assert_eq!(fallback.micros, base.micros);
    assert_eq!(fallback.micros, 1_500_000);

    let antigravity_rev = tool_table_revision("antigravity");
    let codex_rev = tool_table_revision("codex");
    assert_eq!(antigravity_rev, table_hash(&expected_rate_table));
    assert_eq!(codex_rev, table_hash(&[]));
    assert_ne!(antigravity_rev, 0);
    assert_ne!(antigravity_rev, 1);
    assert_ne!(antigravity_rev, codex_rev);
}
