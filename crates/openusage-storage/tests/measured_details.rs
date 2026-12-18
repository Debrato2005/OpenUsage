#![cfg(unix)]
//! Gemini CLI and Antigravity reports keep measured details, and storage must accept them.
//! The parser once put thinking beside output, so storage refused every Gemini CLI scan.

use openusage_locallogs::{parse_agent_periods, parse_agent_sessions};
use openusage_storage::{GroupedLocalScan, LogConsent, Storage};

const NOW: &str = "2026-11-10T12:00:00.000Z";

#[test]
fn measured_gemini_and_antigravity_reports_save() {
    let fixtures: serde_json::Value = serde_json::from_slice(include_bytes!(
        "../../openusage-locallogs/tests/fixtures/remaining-tools/expected.json"
    ))
    .unwrap();
    for tool in ["gemini", "antigravity"] {
        let bytes = |kind: &str| serde_json::to_vec(&fixtures[tool][kind]).unwrap();
        let periods = parse_agent_periods(tool, &bytes("daily")).unwrap().unwrap();
        let sessions = parse_agent_sessions(tool, &bytes("session"))
            .unwrap()
            .unwrap();
        assert!(
            periods.periods[0].details.reasoning_tokens.is_some(),
            "{tool}"
        );
        let root = tempfile::Builder::new()
            .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
            .tempdir()
            .unwrap();
        let folder = root.path().join("logs");
        std::fs::create_dir(&folder).unwrap();
        let mut storage = Storage::create(&root.path().join("usage.db"), &[7; 32])
            .unwrap_or_else(|error| panic!("{tool}: {error:?}"));
        let source = storage
            .set_log_source(tool, folder.to_str().unwrap(), LogConsent::Granted, NOW)
            .unwrap_or_else(|error| panic!("{tool}: {error:?}"))
            .id;
        storage
            .save_grouped_local_scan(&GroupedLocalScan {
                tool,
                source_ids: &[source],
                time_zone: Some("Asia/Kolkata"),
                scanner_version: "20.0.48",
                observed_at_utc: NOW,
                periods: &periods.periods,
                sessions: Some(&sessions.sessions),
            })
            .unwrap_or_else(|error| panic!("{tool}: {error:?}"));
    }
}
