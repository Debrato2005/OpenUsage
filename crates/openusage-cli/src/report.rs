//! `openusage report`: local log totals with no database. It asks once for consent, accepts
//! `--yes` for scripts and saves nothing (OU-CLI-002, OU-CLI-003).

use crate::{CliError, Env, SCHEMA_VERSION, dollars, grouped, known_options, metrics::Metrics};
use jiff::{Span, civil::Date, tz::TimeZone};
use openusage_locallogs::{self as locallogs, CCUSAGE_VERSION, Detected, ScanError, ScanRequest};
use openusage_storage::LocalTokenDetails;
use serde::Serialize;
use std::collections::BTreeMap;
use std::io::{BufRead, Write};

pub const HELP: &str = "Usage: openusage report [--days N] [--yes] [--json]

Reads token counts from the local logs of the supported tools on this device
and prints the totals. It saves nothing and needs no desktop app.

Options:
  --days N  Days to include, ending today, from 1 to 365. The default is 30.
  --yes     Give consent without a prompt, for scripts.
  --json    Print versioned JSON. A missing value is null, never zero.
  --help    Show this help.
";

fn name(tool: &str) -> &'static str {
    locallogs::tool(tool).map_or("Unknown tool", |tool| tool.name.as_str())
}

#[derive(Debug, Default)]
struct Sum {
    input: u128,
    output: u128,
    cache_write: u128,
    cache_read: u128,
    total: u128,
    priced: u128,
    unpriced: usize,
    /// Input, output, cache write and cache read. A missing detail is unavailable, never zero.
    missing: [bool; 4],
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ToolReport {
    tool: &'static str,
    name: &'static str,
    metrics: Metrics,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Report {
    schema_version: u32,
    command: &'static str,
    start_date: String,
    end_date: String,
    time_zone: String,
    observed_at_utc: String,
    source: String,
    source_level: &'static str,
    tools: Vec<ToolReport>,
}

impl Report {
    fn text(&self, has_sources: bool) -> String {
        let mut out = format!(
            "Local logs from {} to {}, days in {}\n",
            self.start_date, self.end_date, self.time_zone
        );
        if self.tools.is_empty() {
            out.push_str(if has_sources {
                "No local usage in this date range\n"
            } else {
                "No tool logs on this device\n"
            });
        }
        let totals: Vec<Option<String>> = self
            .tools
            .iter()
            .map(|t| {
                t.metrics
                    .total_tokens
                    .value
                    .as_deref()
                    .and_then(|v| v.parse::<u128>().ok())
                    .map(grouped)
            })
            .collect();
        let width = totals
            .iter()
            .filter_map(|t| t.as_deref().map(str::len))
            .max()
            .unwrap_or(0);
        for (tool, total) in self.tools.iter().zip(totals) {
            let total_text = match total {
                Some(n) => format!("{n:>width$} tokens"),
                None => "Not available".to_string(),
            };
            let estimate = match tool
                .metrics
                .estimated_value_usd_micros
                .value
                .as_deref()
                .and_then(|v| v.parse::<u128>().ok())
            {
                None => "Estimated value not available".to_string(),
                Some(micros) => format!("Estimated {}", dollars(micros)),
            };
            out.push_str(&format!("{:<12} {}  {}\n", tool.name, total_text, estimate));
        }
        out
    }
}

struct Options {
    days: u16,
    yes: bool,
    json: bool,
}

fn options(args: &[String]) -> Result<Option<Options>, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(None);
    }
    let mut days = 30;
    let mut rest = Vec::new();
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        if arg == "--days" {
            days = iter
                .next()
                .and_then(|v| v.parse::<u16>().ok())
                .filter(|v| (1..=365).contains(v))
                .ok_or_else(|| CliError::usage("--days needs a whole number from 1 to 365."))?;
        } else {
            rest.push(arg.clone());
        }
    }
    known_options(&rest, &["--yes", "--json"])?;
    Ok(Some(Options {
        days,
        yes: rest.iter().any(|a| a == "--yes"),
        json: rest.iter().any(|a| a == "--json"),
    }))
}

fn ask(
    detected: &[Detected],
    env: &Env,
    input: &mut dyn BufRead,
    prompt: &mut dyn Write,
) -> Result<(), CliError> {
    let mut tools: Vec<&str> = detected.iter().map(|d| name(d.tool)).collect();
    tools.dedup();
    if !env.interactive {
        return Err(CliError::consent(
            "Reading local logs needs consent. Run again in a terminal, or add --yes.",
        ));
    }
    let _ = write!(
        prompt,
        "OpenUsage will read token counts from the local logs of {}. It saves nothing. Continue? [y/N] ",
        tools.join(" and ")
    );
    let _ = prompt.flush();
    let mut answer = String::new();
    input
        .read_line(&mut answer)
        .map_err(|_| CliError::consent("No answer was read."))?;
    if matches!(answer.trim().to_ascii_lowercase().as_str(), "y" | "yes") {
        Ok(())
    } else {
        Err(CliError::consent(
            "You did not give consent, so no log was read.",
        ))
    }
}

pub fn command(
    args: &[String],
    env: &Env,
    input: &mut dyn BufRead,
    prompt: &mut dyn Write,
) -> Result<String, CliError> {
    let Some(options) = options(args)? else {
        return Ok(HELP.to_string());
    };
    let zone = TimeZone::get(&env.time_zone)
        .map_err(|_| CliError::usage(format!("The time zone '{}' is not known.", env.time_zone)))?;
    let today = env
        .today
        .unwrap_or_else(|| jiff::Timestamp::now().to_zoned(zone).date());
    let start = today
        .checked_sub(Span::new().days(i64::from(options.days) - 1))
        .map_err(|_| CliError::usage("--days goes before the calendar start."))?;
    let detected = env
        .home
        .as_deref()
        .map(locallogs::detect)
        .unwrap_or_default();
    if !detected.is_empty() && !options.yes {
        ask(&detected, env, input, prompt)?;
    }
    let mut sums: BTreeMap<&'static str, Sum> = BTreeMap::new();
    let mut roots: BTreeMap<&'static str, Vec<&std::path::Path>> = BTreeMap::new();
    for source in &detected {
        roots
            .entry(source.tool)
            .or_default()
            .push(std::path::Path::new(&source.folder));
    }
    for (tool, folders) in roots {
        let digest = env
            .ccusage_digest
            .as_deref()
            .ok_or_else(|| CliError::ccusage("No pinned ccusage exists for this platform yet."))?;
        let mut builder = tempfile::Builder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(std::fs::Permissions::from_mode(0o700));
        }
        let empty_home = builder.tempdir().map_err(|_| {
            CliError::scan("OpenUsage could not create a private folder for ccusage.")
        })?;
        let agent = locallogs::tool(tool)
            .is_some_and(|t| t.session_shape == Some(locallogs::tools::SessionShape::Agent));
        let scanned = if agent {
            locallogs::scan_grouped(&locallogs::GroupedScanRequest {
                binary: &env.ccusage,
                expected_sha256: digest,
                tool,
                folders: &folders,
                empty_home: empty_home.path(),
                timezone: &env.time_zone,
                timeout: locallogs::DEFAULT_TIMEOUT,
                max_output: locallogs::DEFAULT_MAX_OUTPUT,
            })
            .map(|result| {
                // Usage without a day stays out of a dated report (L-1f7).
                result
                    .periods
                    .into_iter()
                    .filter_map(|period| match period.period.clone() {
                        locallogs::UsagePeriod::Day(date) => Some((date, period)),
                        locallogs::UsagePeriod::Unplaced => None,
                    })
                    .collect::<Vec<_>>()
            })
        } else {
            locallogs::scan_daily_roots(
                &ScanRequest {
                    binary: &env.ccusage,
                    expected_sha256: digest,
                    tool,
                    folder: folders[0],
                    empty_home: empty_home.path(),
                    timezone: &env.time_zone,
                    since: None,
                    timeout: locallogs::DEFAULT_TIMEOUT,
                    max_output: locallogs::DEFAULT_MAX_OUTPUT,
                },
                &folders,
            )
            .map(|rows| {
                rows.into_iter()
                    .map(|row| {
                        let period = locallogs::AgentPeriod {
                            period: locallogs::UsagePeriod::Unplaced,
                            total_tokens: row.total_tokens,
                            details: locallogs::TokenDetails {
                                input_tokens: Some(row.input_tokens),
                                output_tokens: Some(row.output_tokens),
                                cache_write_tokens: Some(row.cache_write_tokens),
                                cache_read_tokens: Some(row.cache_read_tokens),
                                reasoning_tokens: None,
                            },
                            estimated_value_micros: row.estimated_value_micros,
                            models: Vec::new(),
                        };
                        (row.date, period)
                    })
                    .collect()
            })
        };
        let rows = scanned.map_err(|error| match error {
            ScanError::Unavailable | ScanError::Digest => CliError::ccusage(format!(
                "The pinned ccusage {CCUSAGE_VERSION} is missing or changed. Reinstall OpenUsage."
            )),
            _ => CliError::scan(format!(
                "The {} log scan failed. Nothing was saved.",
                name(tool)
            )),
        })?;
        for (day, row) in rows {
            let Ok(date) = day.parse::<Date>() else {
                continue;
            };
            if date < start || date > today {
                continue;
            }
            let sum = sums.entry(tool).or_default();
            let details = [
                row.details.input_tokens,
                row.details.output_tokens,
                row.details.cache_write_tokens,
                row.details.cache_read_tokens,
            ];
            let parts = [
                &mut sum.input,
                &mut sum.output,
                &mut sum.cache_write,
                &mut sum.cache_read,
            ];
            for ((part, value), missing) in parts.into_iter().zip(details).zip(&mut sum.missing) {
                match value {
                    Some(value) => *part += u128::from(value),
                    None => *missing = true,
                }
            }
            sum.total += u128::from(row.total_tokens);
            match row.estimated_value_micros {
                Some(value) => sum.priced += u128::from(value),
                None => sum.unpriced += 1,
            }
        }
    }
    let order = |tool: &str| locallogs::tool(tool).map(|tool| tool.order);
    let mut tools: Vec<_> = sums.into_iter().collect();
    tools.sort_by_key(|(tool, _)| order(tool));
    let observed = env
        .now
        .unwrap_or_else(jiff::Timestamp::now)
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();
    let source = format!("ccusage {CCUSAGE_VERSION}");
    let report = Report {
        schema_version: SCHEMA_VERSION,
        command: "report",
        start_date: start.to_string(),
        end_date: today.to_string(),
        time_zone: env.time_zone.clone(),
        observed_at_utc: observed.clone(),
        source: source.clone(),
        source_level: "local_log",
        tools: tools
            .into_iter()
            .map(|(tool, s)| ToolReport {
                tool,
                name: name(tool),
                metrics: Metrics::new(
                    Some(s.total),
                    &LocalTokenDetails {
                        input_tokens: (!s.missing[0]).then_some(s.input),
                        output_tokens: (!s.missing[1]).then_some(s.output),
                        cache_write_tokens: (!s.missing[2]).then_some(s.cache_write),
                        cache_read_tokens: (!s.missing[3]).then_some(s.cache_read),
                        reasoning_tokens: None,
                    },
                    (s.unpriced == 0).then_some(s.priced),
                    Some(&source),
                    Some(&observed),
                ),
            })
            .collect(),
    };
    Ok(if options.json {
        format!(
            "{}\n",
            serde_json::to_string_pretty(&report)
                .map_err(|_| CliError::scan("The report could not be written."))?
        )
    } else {
        report.text(!detected.is_empty())
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    const CLAUDE_REPORT: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../openusage-locallogs/tests/fixtures/ccusage-20.0.48-daily-by-agent-claude.json"
    );

    fn make_env(dir: &std::path::Path, body: &str) -> Env {
        let binary = dir.join("ccusage");
        std::fs::write(&binary, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();
        let home = dir.join("home");
        std::fs::create_dir_all(home.join(".claude/projects")).unwrap();
        Env {
            home: Some(home),
            ccusage_digest: Some(locallogs::sha256_hex(&std::fs::read(&binary).unwrap())),
            ccusage: binary,
            desktop: dir.join("missing-desktop"),
            interactive: false,
            today: Some("2026-11-08".parse().unwrap()),
            time_zone: "UTC".into(),
            ..Env::for_tests()
        }
    }
    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| v.to_string()).collect()
    }

    // One test, because ccusage runs share one process-wide lock.
    #[test]
    fn report_asks_once_saves_nothing_and_prints_exact_totals() {
        let dir = tempfile::tempdir().unwrap();
        let mut env = make_env(dir.path(), &format!("cat {CLAUDE_REPORT}"));
        // A script without --yes and without a terminal gets an error, never a hang.
        let error = command(
            &args(&["--json"]),
            &env,
            &mut std::io::empty(),
            &mut std::io::sink(),
        )
        .unwrap_err();
        assert_eq!((error.code, error.exit), ("consent_required", 3));
        // A person who answers no reads nothing.
        env.interactive = true;
        let mut prompt = Vec::new();
        let error = command(&[], &env, &mut "n\n".as_bytes(), &mut prompt).unwrap_err();
        assert_eq!(error.code, "consent_required");
        assert!(
            String::from_utf8(prompt)
                .unwrap()
                .contains("local logs of Claude Code. It saves nothing. Continue? [y/N]")
        );
        let text = command(&[], &env, &mut "y\n".as_bytes(), &mut std::io::sink()).unwrap();
        assert_eq!(
            text,
            "Local logs from 2026-10-10 to 2026-11-08, days in UTC\nClaude Code  14,950 tokens  Estimated value not available\n"
        );
        let json: serde_json::Value = serde_json::from_str(
            &command(
                &args(&["--yes", "--json"]),
                &env,
                &mut std::io::empty(),
                &mut std::io::sink(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(json["schemaVersion"], 2);
        assert_eq!(json["sourceLevel"], "local_log");
        assert_eq!(json["tools"][0]["metrics"]["totalTokens"]["value"], "14950");
        assert_eq!(
            json["tools"][0]["metrics"]["estimatedValueUsdMicros"]["value"],
            serde_json::Value::Null
        );
        assert_eq!(
            json["tools"][0]["metrics"]["estimatedValueUsdMicros"]["state"],
            "not_available"
        );
        assert_eq!(
            json["tools"][0]["metrics"]["reasoningTokens"]["value"],
            serde_json::Value::Null
        );
        assert_eq!(
            json["tools"][0]["metrics"]["totalTokens"]["status"],
            serde_json::Value::Null
        );
        // Two roots of one tool go to one complete report; copied fixtures do not add twice.
        std::fs::create_dir_all(env.home.as_ref().unwrap().join(".config/claude/projects"))
            .unwrap();
        let marker = dir.path().join("runs");
        let mut multiple = make_env(
            dir.path(),
            &format!(
                "test \"$(ls -ld \"$HOME\" | cut -c1-10)\" = drwx------ || exit 3; printf '%s\\n' \"$CLAUDE_CONFIG_DIR\" >> {}; cat {CLAUDE_REPORT}",
                marker.display()
            ),
        );
        multiple.interactive = true;
        let mut prompt = Vec::new();
        let output = command(
            &args(&["--json"]),
            &multiple,
            &mut "y\n".as_bytes(),
            &mut prompt,
        )
        .unwrap();
        assert_eq!(
            String::from_utf8(prompt)
                .unwrap()
                .matches("Continue?")
                .count(),
            1
        );
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&output).unwrap()["tools"][0]["metrics"]["totalTokens"]
                ["value"],
            "14950"
        );
        let runs = std::fs::read_to_string(&marker).unwrap();
        assert_eq!(runs.lines().count(), 1);
        assert!(runs.contains(','));
        // Refresh the script digest for later tests after replacing the test scanner.
        env.ccusage_digest = multiple.ccusage_digest;
        // A shorter range leaves out older days.
        let short = command(
            &args(&["--yes", "--days", "3", "--json"]),
            &env,
            &mut std::io::empty(),
            &mut std::io::sink(),
        )
        .unwrap();
        assert!(short.contains("\"startDate\": \"2026-11-06\""));
        assert!(!short.contains("\"tool\""));
        let empty_range = command(
            &args(&["--yes", "--days", "3"]),
            &env,
            &mut std::io::empty(),
            &mut std::io::sink(),
        )
        .unwrap();
        assert_eq!(
            empty_range,
            "Local logs from 2026-11-06 to 2026-11-08, days in UTC\nNo local usage in this date range\n"
        );
        // Nothing to read needs no consent or platform scanner pin.
        let empty = Env {
            home: Some(dir.path().join("nobody")),
            ccusage_digest: None,
            ..make_env(dir.path(), "exit 9")
        };
        assert!(
            command(&[], &empty, &mut std::io::empty(), &mut std::io::sink())
                .unwrap()
                .ends_with("No tool logs on this device\n")
        );
        // A missing or mismatched pin prevents execution even with consent.
        let mut changed = make_env(dir.path(), &format!("touch {}/ran", dir.path().display()));
        for digest in [None, Some("0".repeat(64))] {
            changed.ccusage_digest = digest;
            let error = command(
                &args(&["--yes"]),
                &changed,
                &mut std::io::empty(),
                &mut std::io::sink(),
            )
            .unwrap_err();
            assert_eq!((error.code, error.exit), ("ccusage_unavailable", 4));
        }
        assert!(!dir.path().join("ran").exists());
        assert_eq!(
            command(
                &args(&["--yes"]),
                &make_env(dir.path(), "exit 3"),
                &mut std::io::empty(),
                &mut std::io::sink()
            )
            .unwrap_err()
            .code,
            "scan_failed"
        );
        for bad in [&["--days", "0"][..], &["--days"], &["--loud"]] {
            assert_eq!(
                command(
                    &args(bad),
                    &env,
                    &mut std::io::empty(),
                    &mut std::io::sink()
                )
                .unwrap_err()
                .code,
                "usage"
            );
        }
        assert!(
            command(
                &args(&["--help"]),
                &env,
                &mut std::io::empty(),
                &mut std::io::sink()
            )
            .unwrap()
            .contains("--days N")
        );
    }

    #[test]
    fn missing_and_unparseable_values_are_never_zero() {
        use crate::metrics::Metric;
        let metric = |value: Option<&str>| Metric {
            value: value.map(str::to_owned),
            state: if value.is_some() {
                "current"
            } else {
                "not_available"
            },
            status: None,
            source: Some("ccusage synthetic".into()),
            observed_at_utc: Some("2026-12-25T00:00:00.000Z".into()),
        };
        let tool = |id: &'static str,
                    name: &'static str,
                    total: Option<&str>,
                    estimate: Option<&str>| ToolReport {
            tool: id,
            name,
            metrics: Metrics {
                total_tokens: metric(total),
                input_tokens: metric(None),
                output_tokens: metric(None),
                cache_write_tokens: metric(None),
                cache_read_tokens: metric(None),
                reasoning_tokens: metric(None),
                estimated_value_usd_micros: metric(estimate),
            },
        };
        let report = Report {
            schema_version: SCHEMA_VERSION,
            command: "report",
            start_date: "2026-12-01".into(),
            end_date: "2026-12-25".into(),
            time_zone: "UTC".into(),
            observed_at_utc: "2026-12-25T00:00:00.000Z".into(),
            source: "ccusage synthetic".into(),
            source_level: "local_log",
            tools: vec![
                tool("missing", "MissingTool", None, None),
                tool("bad", "BadTool", Some("not-a-number"), Some("not-a-number")),
                tool("valid", "ValidTool", Some("42"), Some("1500000")),
            ],
        };
        let rendered = report.text(true);
        let lines: Vec<&str> = rendered.lines().collect();
        let line_for = |label: &str| {
            *lines
                .iter()
                .find(|line| line.starts_with(label))
                .expect("tool line present")
        };
        let split_columns = |label: &str| {
            let line = line_for(label);
            let rest = line
                .strip_prefix(label)
                .expect("label prefix present")
                .trim();
            rest.split_once("  ")
                .map(|(tokens, estimate)| (tokens.trim(), estimate.trim()))
                .expect("row must have separate token and estimate columns")
        };
        let is_unavailable = |part: &str| {
            let lower = part.to_ascii_lowercase();
            lower.contains("not available") || lower.contains("unavailable") || part.contains('—')
        };

        let (missing_tokens, missing_estimate) = split_columns("MissingTool");
        assert!(
            !missing_tokens.contains("0 tokens") && is_unavailable(missing_tokens),
            "OU-STATE-003: missing total_tokens must render unavailable (never 0 or blank): {missing_tokens:?}"
        );
        assert!(
            !missing_estimate.contains("$0.00") && is_unavailable(missing_estimate),
            "OU-STATE-003: missing estimated_value_usd_micros must render unavailable: {missing_estimate:?}"
        );

        let (bad_tokens, bad_estimate) = split_columns("BadTool");
        assert!(
            !bad_tokens.contains("0 tokens") && is_unavailable(bad_tokens),
            "OU-STATE-003: unparseable total_tokens must render unavailable (never 0 or blank): {bad_tokens:?}"
        );
        assert!(
            !bad_estimate.contains("$0.00") && is_unavailable(bad_estimate),
            "OU-STATE-003: unparseable estimated_value_usd_micros must render unavailable (never $0.00 or blank): {bad_estimate:?}"
        );

        let (valid_tokens, valid_estimate) = split_columns("ValidTool");
        assert!(
            valid_tokens.contains("42 tokens") && valid_estimate.contains("$1.50"),
            "valid tool row must stay exact: tokens={valid_tokens:?} estimate={valid_estimate:?}"
        );
    }
}
