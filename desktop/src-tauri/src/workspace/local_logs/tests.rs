use super::*;
use std::os::unix::fs::{PermissionsExt, symlink};
const NOW: &str = "2026-11-09T10:00:00.000Z";

#[test]
fn grouped_plans_pin_zones_and_recheck_membership_consent_and_resolved_paths() {
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut workspace = Workspace::new(dir.path().join("workspace")).unwrap();
    workspace.storage = Some(Storage::create(&dir.path().join("test.db"), &[43; 32]).unwrap());
    let mut sources = Vec::new();
    for name in ["b", "a"] {
        let folder = dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        sources.push(
            workspace
                .storage
                .as_mut()
                .unwrap()
                .set_log_source("amp", folder.to_str().unwrap(), LogConsent::Granted, NOW)
                .unwrap(),
        );
    }
    let mut plan = scan_groups(
        workspace.storage.as_ref().unwrap(),
        sources.clone(),
        "Asia/Kolkata",
    )
    .unwrap();
    assert_eq!(plan.len(), 1);
    let group = plan.pop().unwrap();
    assert!(group.sources[0].folder < group.sources[1].folder);
    assert_eq!(group.zone.as_deref(), Some("Asia/Kolkata"));
    // The worker plans Amp, because every catalog tool is enabled.
    let worker = workspace.local_log_scan_plan().unwrap();
    assert_eq!(worker.len(), 1);
    assert_eq!(worker[0].sources.len(), 2);
    let report = locallogs::GroupedScanResult {
        periods: vec![],
        sessions: vec![],
    };
    let scanner_version = "20.0.48-openusage.pi-bounded-release.1";
    workspace
        .save_grouped_log_reports(&group, NOW, scanner_version, &report)
        .unwrap();
    let saved = workspace
        .storage
        .as_ref()
        .unwrap()
        .local_tool_scope("amp")
        .unwrap()
        .unwrap();
    assert_eq!(saved.latest_scan.source_ids.len(), 2);
    assert_eq!(saved.latest_scan.scanner_version, scanner_version);
    let plan = scan_groups(
        workspace.storage.as_ref().unwrap(),
        sources.clone(),
        "America/New_York",
    )
    .unwrap();
    assert_eq!(plan[0].zone, group.zone);
    let incomplete = ScanGroup {
        sources: vec![sources[0].clone()],
        zone: group.zone.clone(),
    };
    assert!(
        workspace
            .save_grouped_log_reports(&incomplete, NOW, CCUSAGE_VERSION, &report)
            .is_err()
    );
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_log_source("amp", &sources[0].folder, LogConsent::Withdrawn, NOW)
        .unwrap();
    assert!(
        workspace
            .save_grouped_log_reports(&group, NOW, CCUSAGE_VERSION, &report)
            .is_err()
    );
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_log_source("amp", &sources[0].folder, LogConsent::Granted, NOW)
        .unwrap();
    std::fs::remove_dir(&sources[0].folder).unwrap();
    symlink(&sources[1].folder, &sources[0].folder).unwrap();
    assert!(
        workspace
            .save_grouped_log_reports(&group, NOW, CCUSAGE_VERSION, &report)
            .is_err()
    );
    assert_eq!(
        workspace
            .storage
            .as_ref()
            .unwrap()
            .local_tool_scope("amp")
            .unwrap(),
        Some(saved)
    );
    std::fs::remove_file(&sources[0].folder).unwrap();
    // A removed root reduces membership, without adding any saved root totals.
    let remaining = scan_groups(workspace.storage.as_ref().unwrap(), sources, "UTC").unwrap();
    assert_eq!(remaining[0].sources.len(), 1);
    workspace
        .save_grouped_log_reports(&remaining[0], NOW, CCUSAGE_VERSION, &report)
        .unwrap();
    let folder = dir.path().join("unplaced");
    std::fs::create_dir(&folder).unwrap();
    let source = workspace
        .storage
        .as_mut()
        .unwrap()
        .set_log_source(
            "opencode",
            folder.to_str().unwrap(),
            LogConsent::Granted,
            NOW,
        )
        .unwrap();
    let unplaced = scan_groups(
        workspace.storage.as_ref().unwrap(),
        vec![source],
        "Asia/Kolkata",
    )
    .unwrap();
    assert_eq!(unplaced[0].zone.as_deref(), Some("Asia/Kolkata"));
    workspace
        .save_grouped_log_reports(&unplaced[0], NOW, CCUSAGE_VERSION, &report)
        .unwrap();
}
#[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
#[test]
fn codex_grouped_plan_keeps_legacy_history_and_pins_its_own_zone() {
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let database = dir.path().join("test.db");
    let key = [45; 32];
    let mut workspace = Workspace::new(dir.path().join("workspace")).unwrap();
    workspace.storage = Some(Storage::create(&database, &key).unwrap());
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_time_zone("Asia/Kolkata")
        .unwrap();
    let mut sources = Vec::new();
    for (name, zone, total) in [("b", "UTC", 100), ("a", "America/New_York", 200)] {
        let folder = dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        let source = workspace
            .storage
            .as_mut()
            .unwrap()
            .set_log_source("codex", folder.to_str().unwrap(), LogConsent::Granted, NOW)
            .unwrap();
        let mut row = UsageRow {
            date: "2026-11-11".into(),
            tool: "codex",
            model: "legacy-model".into(),
            input_tokens: total,
            output_tokens: 0,
            cache_write_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: total,
            estimated_value_micros: None,
        };
        let sessions = locallogs::parse_sessions("codex", include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-session-codex.json"))).unwrap();
        workspace
            .save_complete_log_reports(&source, zone, NOW, &[row.clone()], &sessions, None)
            .unwrap();
        row.input_tokens = 1;
        row.total_tokens = 1;
        workspace
            .save_complete_log_reports(&source, zone, NOW, &[row], &sessions, None)
            .unwrap();
        sources.push(source);
    }
    let before = workspace
        .local_usage_read("2026-01-01", "2026-12-31")
        .unwrap();
    assert_eq!(
        before
            .legacy
            .iter()
            .map(|s| s.days[0].counts.total_tokens)
            .sum::<u64>(),
        300
    );
    assert_eq!(
        before
            .legacy
            .iter()
            .map(|s| s.differences.len())
            .sum::<usize>(),
        2
    );
    let sessions_before = workspace
        .storage
        .as_ref()
        .unwrap()
        .local_usage_sessions("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")
        .unwrap();
    let plan = workspace.local_log_scan_plan().unwrap();
    assert_eq!(plan.len(), 1);
    let group = &plan[0];
    assert_eq!(group.sources.len(), 2);
    assert!(group.sources[0].folder < group.sources[1].folder);
    assert_eq!(group.zone.as_deref(), Some("Asia/Kolkata"));
    let fixtures: serde_json::Value = serde_json::from_slice(include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../crates/openusage-locallogs/tests/fixtures/codex-snapshot-candidate.json"
    )))
    .unwrap();
    let report = locallogs::parse_codex_snapshot(
        &serde_json::to_vec(&fixtures["cases"]["unattributed"]["snapshot"]).unwrap(),
    )
    .unwrap();
    workspace
        .save_grouped_log_reports(group, NOW, "20.0.48-openusage.2", &report)
        .unwrap();
    let saved = workspace
        .local_usage_read("2026-01-01", "2026-12-31")
        .unwrap();
    assert_eq!(saved.legacy, before.legacy);
    assert_eq!(saved.grouped.len(), 1);
    let grouped = &saved.grouped[0];
    assert_eq!(grouped.scope.time_zone.as_deref(), Some("Asia/Kolkata"));
    assert_eq!(
        grouped.scope.latest_scan.scanner_version,
        "20.0.48-openusage.2"
    );
    let mut ids: Vec<_> = sources.iter().map(|s| s.id.clone()).collect();
    ids.sort();
    assert_eq!(grouped.scope.latest_scan.source_ids, ids);
    let total = grouped.dated_total.as_ref().unwrap();
    assert_eq!(total.total_tokens, 17);
    assert_eq!(total.estimated_value_micros, None);
    assert!(total.models.is_empty());
    assert_eq!(grouped.dated[0].scan.id, grouped.scope.latest_scan.id);
    assert_eq!(
        grouped.dated_sessions[0].scan.id,
        grouped.scope.latest_scan.id
    );
    assert_eq!(grouped.dated_sessions[0].session.session_key, "thread-a");
    assert_eq!(
        workspace
            .storage
            .as_ref()
            .unwrap()
            .local_usage_sessions("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")
            .unwrap(),
        sessions_before
    );
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_time_zone("America/Los_Angeles")
        .unwrap();
    assert_eq!(workspace.local_log_scan_plan().unwrap()[0].zone, group.zone);
    let incomplete = ScanGroup {
        sources: vec![group.sources[0].clone()],
        zone: group.zone.clone(),
    };
    assert!(
        workspace
            .save_grouped_log_reports(&incomplete, NOW, "20.0.48-openusage.2", &report)
            .is_err()
    );
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_log_source("codex", &sources[0].folder, LogConsent::Withdrawn, NOW)
        .unwrap();
    assert!(
        workspace
            .save_grouped_log_reports(group, NOW, "20.0.48-openusage.2", &report)
            .is_err()
    );
    assert_eq!(workspace.local_log_scan_plan().unwrap()[0].sources.len(), 1);
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_log_source("codex", &sources[0].folder, LogConsent::Granted, NOW)
        .unwrap();
    std::fs::remove_dir(&sources[0].folder).unwrap();
    symlink(&sources[1].folder, &sources[0].folder).unwrap();
    assert!(
        workspace
            .save_grouped_log_reports(group, NOW, "20.0.48-openusage.2", &report)
            .is_err()
    );
    assert_eq!(
        workspace
            .local_usage_read("2026-01-01", "2026-12-31")
            .unwrap(),
        saved
    );
    drop(workspace.storage.take());
    workspace.storage = Some(Storage::open(&database, &key).unwrap());
    assert_eq!(
        workspace
            .local_usage_read("2026-01-01", "2026-12-31")
            .unwrap(),
        saved
    );
    assert_eq!(
        workspace
            .storage
            .as_ref()
            .unwrap()
            .local_usage_sessions("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")
            .unwrap(),
        sessions_before
    );
}

#[cfg(not(all(feature = "codex-native-qualification", target_os = "linux")))]
#[test]
fn ordinary_codex_plan_keeps_each_source_and_its_zone() {
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut workspace = Workspace::new(dir.path().join("workspace")).unwrap();
    workspace.storage = Some(Storage::create(&dir.path().join("test.db"), &[46; 32]).unwrap());
    let mut zones = Vec::new();
    for (name, zone) in [("a", "UTC"), ("b", "America/New_York")] {
        let folder = dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        let source = workspace
            .storage
            .as_mut()
            .unwrap()
            .set_log_source("codex", folder.to_str().unwrap(), LogConsent::Granted, NOW)
            .unwrap();
        workspace
            .save_complete_log_reports(&source, zone, NOW, &[], &[], None)
            .unwrap();
        zones.push((source.id, zone.to_string()));
    }
    workspace
        .storage
        .as_mut()
        .unwrap()
        .set_time_zone("Asia/Kolkata")
        .unwrap();
    let plan = workspace.local_log_scan_plan().unwrap();
    assert_eq!(plan.len(), 2);
    for group in plan {
        assert_eq!(group.sources.len(), 1);
        let expected = zones
            .iter()
            .find(|(id, _)| id == &group.sources[0].id)
            .unwrap();
        assert_eq!(group.zone.as_ref(), Some(&expected.1));
    }
    assert!(crate::local_logs::tool_allowed("codex"));
    assert_eq!(
        workspace
            .storage
            .as_ref()
            .unwrap()
            .local_tool_scope("codex")
            .unwrap(),
        None
    );
}

#[test]
fn a_save_keeps_unseen_tools_on_and_discovery_preserves_ambiguous_withdrawals() {
    const LATER: &str = "2026-12-12T10:00:00.000Z";
    let dir = tempfile::Builder::new()
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut workspace = Workspace::new(dir.path().join("workspace")).unwrap();
    workspace.storage = Some(Storage::create(&dir.path().join("test.db"), &[44; 32]).unwrap());
    let consent = |w: &mut Workspace| -> Vec<(String, LogConsent)> {
        w.log_sources()
            .unwrap()
            .into_iter()
            .map(|s| (s.tool, s.consent))
            .collect()
    };
    // First consent: the person sees every detected tool, and explicitly unticks Gemini.
    workspace
        .set_local_log_consent(
            &[
                ("claude", "/synthetic/claude"),
                ("gemini", "/synthetic/gemini"),
            ],
            &["claude".to_string()],
            &["gemini".to_string()],
            NOW,
        )
        .unwrap();
    // A tool found after Settings loaded was never shown, so a Save keeps it on (OU-LOG-001).
    workspace
        .set_local_log_consent(
            &[("claude", "/synthetic/claude"), ("pi", "/synthetic/pi")],
            &["claude".to_string()],
            &[],
            LATER,
        )
        .unwrap();
    // An already saved tool omitted from `tools` (and not in `withdrawn`) stays on (OU-LOG-022).
    workspace
        .set_local_log_consent(
            &[("claude", "/synthetic/claude")],
            &["claude".to_string()],
            &[],
            LATER,
        )
        .unwrap();
    // An old unscanned row stores no reason. The same row can come from
    // an explicit first-save opt-out (AT-112), so discovery cannot infer consent.
    let storage = workspace.storage.as_mut().unwrap();
    storage
        .set_log_source(
            "antigravity",
            "/synthetic/antigravity",
            LogConsent::Withdrawn,
            LATER,
        )
        .unwrap();
    // A person turned OpenCode off after it was on: that choice stays.
    storage
        .set_log_source("opencode", "/synthetic/opencode", LogConsent::Granted, NOW)
        .unwrap();
    storage
        .set_log_source(
            "opencode",
            "/synthetic/opencode",
            LogConsent::Withdrawn,
            LATER,
        )
        .unwrap();
    workspace.register_new_log_tools(&[]).unwrap();
    assert_eq!(
        consent(&mut workspace),
        vec![
            ("antigravity".to_string(), LogConsent::Withdrawn),
            ("claude".to_string(), LogConsent::Granted),
            ("gemini".to_string(), LogConsent::Withdrawn),
            ("opencode".to_string(), LogConsent::Withdrawn),
            ("pi".to_string(), LogConsent::Granted),
        ]
    );
    // Explicitly restoring the ambiguous source must leave other opt-outs intact.
    workspace
        .set_local_log_consent(
            &[("antigravity", "/synthetic/antigravity")],
            &["antigravity".into()],
            &[],
            "2026-12-13T10:00:00.000Z",
        )
        .unwrap();
    workspace.register_new_log_tools(&[]).unwrap();
    assert_eq!(
        consent(&mut workspace),
        vec![
            ("antigravity".to_string(), LogConsent::Granted),
            ("claude".to_string(), LogConsent::Granted),
            ("gemini".to_string(), LogConsent::Withdrawn),
            ("opencode".to_string(), LogConsent::Withdrawn),
            ("pi".to_string(), LogConsent::Granted),
        ]
    );
}
