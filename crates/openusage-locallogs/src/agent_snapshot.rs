//! Pi candidate reports from one captured source set. No tool is enabled here.
use crate::agent_report::{inconsistent, shape};
use crate::{GroupedScanResult, ReportError, parse_agent_periods, parse_agent_sessions};
use serde::Deserialize;
use serde_json::value::RawValue;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Snapshot<'a> {
    pub(crate) schema_version: u32,
    pub(crate) tool: &'a str,
    // Keep the original JSON so the report parsers can reject duplicate fields.
    #[serde(borrow)]
    pub(crate) daily: &'a RawValue,
    #[serde(borrow)]
    pub(crate) session: &'a RawValue,
}

// The shipped scanner has no `pi snapshot` report yet. This parser waits for the Pi patches.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn parse_pi_snapshot(bytes: &[u8]) -> Result<GroupedScanResult, ReportError> {
    let snapshot: Snapshot<'_> =
        serde_json::from_slice(bytes).map_err(|_| shape("invalid Pi snapshot envelope"))?;
    if snapshot.schema_version != 1 || snapshot.tool != "pi" {
        return Err(shape("unsupported Pi snapshot envelope"));
    }
    let daily = parse_agent_periods("pi", snapshot.daily.get().as_bytes())?;
    let session = parse_agent_sessions("pi", snapshot.session.get().as_bytes())?;
    match (daily, session) {
        (None, None) => Ok(GroupedScanResult {
            periods: Vec::new(),
            sessions: Vec::new(),
        }),
        (Some(daily), Some(session)) if daily.total_tokens == session.total_tokens => {
            Ok(GroupedScanResult {
                periods: daily.periods,
                sessions: session.sessions,
            })
        }
        _ => Err(inconsistent("Pi snapshot reports disagree")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn fixture() -> Value {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-snapshot-candidate.json"
        ))
        .unwrap();
        reports["total_only"].clone()
    }

    #[test]
    fn snapshot_preserves_independent_totals_and_missing_measurements() {
        let result = parse_pi_snapshot(&serde_json::to_vec(&fixture()).unwrap()).unwrap();
        assert_eq!(result.periods[0].total_tokens, 162);
        assert_eq!(result.sessions[0].total_tokens, 162);
        assert_eq!(result.periods[0].details, crate::TokenDetails::default());
        assert_eq!(result.sessions[0].details, crate::TokenDetails::default());
        assert_eq!(result.periods[0].estimated_value_micros, None);
        assert_eq!(result.sessions[0].estimated_value_micros, None);
    }

    #[test]
    fn snapshot_rejects_unknown_missing_changed_or_duplicate_fields() {
        let base = fixture();
        for case in [
            "version",
            "tool",
            "unknown",
            "missing",
            "nested",
            "mismatched",
        ] {
            let mut value = base.clone();
            match case {
                "version" => value["schemaVersion"] = json!(2),
                "tool" => value["tool"] = json!("amp"),
                "unknown" => value["extra"] = json!(true),
                "missing" => {
                    value.as_object_mut().unwrap().remove("session");
                }
                "nested" => value["daily"]["daily"][0]["extra"] = json!(true),
                "mismatched" => {
                    value["session"]["sessions"][0]["totalTokens"] = json!(163);
                    value["session"]["totals"]["totalTokens"] = json!(163);
                }
                _ => unreachable!(),
            }
            assert!(
                parse_pi_snapshot(&serde_json::to_vec(&value).unwrap()).is_err(),
                "{case}"
            );
        }
        let text = serde_json::to_string(&base).unwrap();
        for (from, to) in [
            (
                "\"schemaVersion\":1",
                "\"schemaVersion\":1,\"schemaVersion\":1",
            ),
            (
                "\"totalTokens\":162",
                "\"totalTokens\":162,\"totalTokens\":162",
            ),
        ] {
            let changed = text.replacen(from, to, 1);
            assert_ne!(changed, text);
            assert!(parse_pi_snapshot(changed.as_bytes()).is_err());
        }
    }
    #[test]
    fn recorded_snapshot_keeps_empty_sources_and_unattributed_usage_distinct() {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-snapshot-candidate.json"
        ))
        .unwrap();
        let empty = parse_pi_snapshot(&serde_json::to_vec(&reports["empty"]).unwrap()).unwrap();
        assert!(empty.periods.is_empty() && empty.sessions.is_empty());
        let result =
            parse_pi_snapshot(&serde_json::to_vec(&reports["unattributed"]).unwrap()).unwrap();
        assert_eq!(result.periods[0].total_tokens, 162);
        assert_eq!(result.sessions[0].total_tokens, 162);
        assert!(result.periods[0].models.is_empty() && result.sessions[0].models.is_empty());
        let mut incomplete = reports["baseline"].clone();
        incomplete["session"] = reports["empty"]["session"].clone();
        assert!(parse_pi_snapshot(&serde_json::to_vec(&incomplete).unwrap()).is_err());
    }

    #[test]
    fn observed_zero_is_a_record_and_missing_measurements_stay_unavailable() {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-observation-candidate.json"
        ))
        .unwrap();
        for case in [
            "message_zero",
            "message_zero_total_only",
            "zero_unattributed",
        ] {
            let result = parse_pi_snapshot(&serde_json::to_vec(&reports[case]).unwrap()).unwrap();
            assert_eq!(result.periods.len(), 1, "{case}");
            assert_eq!(result.sessions.len(), 1, "{case}");
            assert_eq!(result.periods[0].total_tokens, 0);
            assert_eq!(result.sessions[0].total_tokens, 0);
            assert_eq!(result.periods[0].details, crate::TokenDetails::default());
            assert_eq!(result.sessions[0].details, crate::TokenDetails::default());
            assert_eq!(result.periods[0].estimated_value_micros, None);
            assert_eq!(result.sessions[0].estimated_value_micros, None);
        }
        let mut zero = reports["message_zero_total_only"].clone();
        zero["session"]["sessions"][0]["firstActivity"] = Value::Null;
        zero["session"]["sessions"][0]["lastActivity"] = Value::Null;
        let result = parse_pi_snapshot(&serde_json::to_vec(&zero).unwrap()).unwrap();
        assert_eq!(result.sessions[0].first_activity_utc, None);
        assert_eq!(result.sessions[0].last_activity_utc, None);
        zero["session"] = reports["empty"]["session"].clone();
        assert!(parse_pi_snapshot(&serde_json::to_vec(&zero).unwrap()).is_err());
    }

    #[test]
    fn all_supported_observation_reports_preserve_independent_totals() {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-observation-candidate.json"
        ))
        .unwrap();
        let mut supported = 0;
        for (case, report) in reports.as_object().unwrap() {
            if report.get("unavailable").is_some() {
                continue;
            }
            let result = parse_pi_snapshot(&serde_json::to_vec(report).unwrap()).unwrap();
            let expected = match case.as_str() {
                "nested_time_absent"
                | "nested_time_is_not_entry_time"
                | "entry_offset"
                | "zero_then_positive" => 162,
                name if name.ends_with("_total_only") && !name.contains("zero") => 162,
                name if name.ends_with("_partial") => 162,
                _ => 0,
            };
            assert_eq!(
                result
                    .periods
                    .iter()
                    .map(|day| day.total_tokens)
                    .sum::<u64>(),
                expected,
                "{case}"
            );
            assert_eq!(
                result
                    .sessions
                    .iter()
                    .map(|session| session.total_tokens)
                    .sum::<u64>(),
                expected,
                "{case}"
            );
            supported += 1;
        }
        assert_eq!(supported, 30);
    }

    #[test]
    fn pinned_producer_reports_keep_counts_and_unavailable_measurements() {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-producer-candidate.json"
        ))
        .unwrap();
        for (case, expected, sessions) in [
            ("setup_only", 0, 0),
            ("user_only", 0, 0),
            ("assistant", 120, 1),
            ("append_after_reopen", 137, 1),
            ("summaries_and_usage", 203, 1),
            ("optional_summary_usage", 120, 1),
            ("inactive_branch", 160, 1),
            ("branched_session", 191, 2),
            ("fork_new_usage", 151, 2),
            ("reported_zero", 0, 1),
            ("absent_categories", 162, 1),
            ("buffered_flush", 137, 1),
            ("copied_producer_file", 120, 1),
        ] {
            let result = parse_pi_snapshot(&serde_json::to_vec(&reports[case]).unwrap()).unwrap();
            assert_eq!(result.sessions.len(), sessions, "{case}");
            assert_eq!(
                result.periods.iter().map(|p| p.total_tokens).sum::<u64>(),
                expected,
                "{case}"
            );
            assert_eq!(
                result.sessions.iter().map(|s| s.total_tokens).sum::<u64>(),
                expected,
                "{case}"
            );
            for session in result.sessions {
                assert_eq!(session.details, crate::TokenDetails::default());
                assert_eq!(session.estimated_value_micros, None);
                assert_eq!(
                    session.first_activity_utc.as_deref(),
                    Some("2026-05-28T20:26:40.000Z")
                );
            }
        }
    }

    #[test]
    fn valid_report_shape_cannot_prove_a_producer_finished_its_write() {
        let reports: Value = serde_json::from_slice(include_bytes!(
            "../tests/fixtures/remaining-tools/pi-producer-schedules.json"
        ))
        .unwrap();
        for (case, prefix_total) in [("paused_writer_header", 0), ("paused_writer_usage", 17)] {
            let record = &reports[case];
            assert_eq!(record["qualified"], false);
            let prefix =
                parse_pi_snapshot(&serde_json::to_vec(&record["observedPrefix"]).unwrap()).unwrap();
            let complete =
                parse_pi_snapshot(&serde_json::to_vec(&record["completed"]).unwrap()).unwrap();
            assert_eq!(
                prefix.periods.iter().map(|p| p.total_tokens).sum::<u64>(),
                prefix_total
            );
            assert_eq!(complete.periods[0].total_tokens, 137);
        }
    }
}
