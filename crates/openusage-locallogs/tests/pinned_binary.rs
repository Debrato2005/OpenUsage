//! Runs the real pinned ccusage binary against synthetic logs, one consented folder at a time.
//! Set OPENUSAGE_CCUSAGE_BIN to the provisioned binary; without it the test says so and passes.

use openusage_locallogs::{
    DEFAULT_MAX_OUTPUT, ScanError, ScanRequest, UsageRow, parse_daily_by_agent, parse_hours,
    parse_sessions, pinned_sha256, scan, scan_hours, scan_sessions,
};
use std::path::{Path, PathBuf};
use std::time::Duration;

// Scanner runs share one lock in the library. Parallel tests here would see ScanError::Busy.
static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn copy_tree(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &target)
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn fixture_home(to: &Path) {
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    copy_tree(&fixtures.join("home/.claude"), &to.join(".claude"));
    copy_tree(&fixtures.join("codex"), &to.join(".codex"));
}

fn request<'a>(
    binary: &'a Path,
    folder: &'a Path,
    empty: &'a Path,
    tool: &'a str,
) -> ScanRequest<'a> {
    ScanRequest {
        binary,
        expected_sha256: pinned_sha256("x86_64-unknown-linux-gnu").unwrap(),
        tool,
        folder,
        empty_home: empty,
        timezone: "UTC",
        since: None,
        timeout: Duration::from_secs(60),
        max_output: DEFAULT_MAX_OUTPUT,
    }
}

fn scan_tool(binary: &Path, home: &Path, tool: &str, folder: &str) -> Vec<UsageRow> {
    let empty = tempfile::tempdir().unwrap();
    scan(&request(binary, &home.join(folder), empty.path(), tool)).unwrap()
}

fn check_folder_boundaries(binary: &Path) {
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    for (tool, source, child) in [
        ("claude", "home/.claude", "projects"),
        ("codex", "codex", "sessions"),
    ] {
        let root = tempfile::tempdir().unwrap();
        let first = root.path().join("first");
        let second = root.path().join("second");
        copy_tree(&fixtures.join(source), &first);
        copy_tree(&fixtures.join(source), &second);
        // Each literal folder is empty. Splitting or trimming it selects populated decoys.
        for folder in [
            std::path::PathBuf::from(format!("{},{}", first.display(), second.display())),
            std::path::PathBuf::from(format!("{} ", first.display())),
            std::path::PathBuf::from(format!("{}\u{2003}", first.display())),
        ] {
            std::fs::create_dir_all(folder.join(child)).unwrap();
            let empty = tempfile::tempdir().unwrap();
            let request = request(binary, &folder, empty.path(), tool);
            assert_eq!(
                scan(&request),
                Err(ScanError::InvalidRequest),
                "{tool}: {folder:?}"
            );
            assert_eq!(scan_sessions(&request), Err(ScanError::InvalidRequest));
            if tool == "claude" {
                assert_eq!(scan_hours(&request), Err(ScanError::InvalidRequest));
            }
        }
        // Spaces inside a path and Unicode names remain valid, with exact repeated results.
        let supported = root.path().join("usage logs café");
        copy_tree(&fixtures.join(source), &supported);
        let empty = tempfile::tempdir().unwrap();
        let expected = scan(&request(binary, &first, empty.path(), tool)).unwrap();
        let empty = tempfile::tempdir().unwrap();
        let supported_request = request(binary, &supported, empty.path(), tool);
        assert_eq!(scan(&supported_request).unwrap(), expected);
        assert_eq!(scan(&supported_request).unwrap(), expected);
        assert!(!scan_sessions(&supported_request).unwrap().is_empty());
        #[cfg(unix)]
        {
            let link = root.path().join("alias");
            std::os::unix::fs::symlink(&supported, &link).unwrap();
            // Detection resolves links before consent; the resolved root remains valid.
            let resolved = std::fs::canonicalize(link).unwrap();
            let empty = tempfile::tempdir().unwrap();
            assert_eq!(
                scan(&request(binary, &resolved, empty.path(), tool)).unwrap(),
                expected
            );
        }
    }
}

#[test]
fn pinned_binary_reads_synthetic_claude_and_codex_logs() {
    let _serial = SERIAL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Ok(binary) = std::env::var("OPENUSAGE_CCUSAGE_BIN") else {
        eprintln!("OPENUSAGE_CCUSAGE_BIN is not set; the pinned binary did not run");
        return;
    };
    let binary = Path::new(&binary);
    let home = tempfile::tempdir().unwrap();
    fixture_home(home.path());
    // One run for each consented folder. Together they equal one run over the whole home.
    let mut rows = scan_tool(binary, home.path(), "claude", ".claude");
    assert!(rows.iter().all(|row| row.tool == "claude"));
    let codex = scan_tool(binary, home.path(), "codex", ".codex");
    assert!(!codex.is_empty() && codex.iter().all(|row| row.tool == "codex"));
    rows.extend(codex);
    let mut expected = parse_daily_by_agent(include_bytes!(
        "fixtures/ccusage-20.0.48-daily-by-agent.json"
    ))
    .unwrap();
    let key = |row: &UsageRow| (row.date.clone(), row.tool, row.model.clone());
    rows.sort_by_key(key);
    expected.sort_by_key(key);
    assert_eq!(rows, expected);
    // The same logs give the same totals on a second scan (OU-LOG-012).
    let mut again = scan_tool(binary, home.path(), "claude", ".claude");
    again.extend(scan_tool(binary, home.path(), "codex", ".codex"));
    again.sort_by_key(key);
    assert_eq!(again, rows);
    // The session report of each tool matches its recorded output (SC-021).
    for (tool, folder, recorded) in [
        (
            "claude",
            ".claude",
            &include_bytes!("fixtures/ccusage-20.0.48-session-claude.json")[..],
        ),
        (
            "codex",
            ".codex",
            &include_bytes!("fixtures/ccusage-20.0.48-session-codex.json")[..],
        ),
    ] {
        let empty = tempfile::tempdir().unwrap();
        let folder = home.path().join(folder);
        let sessions = scan_sessions(&request(binary, &folder, empty.path(), tool)).unwrap();
        assert!(!sessions.is_empty());
        assert_eq!(sessions, parse_sessions(tool, recorded).unwrap());
    }
    // The hours of Claude Code match its recorded blocks report (SC-021).
    let empty = tempfile::tempdir().unwrap();
    let folder = home.path().join(".claude");
    let hours = scan_hours(&request(binary, &folder, empty.path(), "claude")).unwrap();
    assert_eq!(
        hours,
        parse_hours(include_bytes!(
            "fixtures/ccusage-20.0.48-blocks-claude.json"
        ))
        .unwrap()
    );

    // Stored charges, including zero, must not replace API-price estimates (OU-LOG-014).
    let projects = folder.join("projects/-home-dev-alpha");
    for name in [
        "11111111-aaaa-4aaa-8aaa-111111111111.jsonl",
        "33333333-cccc-4ccc-8ccc-333333333333.jsonl",
    ] {
        let path = projects.join(name);
        let contents = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<String> = contents
            .lines()
            .enumerate()
            .map(|(index, line)| {
                let mut row: serde_json::Value = serde_json::from_str(line).unwrap();
                row["costUSD"] = if name.starts_with('1') && index == 0 {
                    serde_json::json!(0)
                } else {
                    serde_json::json!(999)
                };
                serde_json::to_string(&row).unwrap()
            })
            .collect();
        std::fs::write(path, lines.join("\n") + "\n").unwrap();
    }
    assert_eq!(
        scan_tool(binary, home.path(), "claude", ".claude"),
        parse_daily_by_agent(include_bytes!(
            "fixtures/ccusage-20.0.48-daily-by-agent-claude.json"
        ))
        .unwrap()
    );
    let empty = tempfile::tempdir().unwrap();
    assert_eq!(
        scan_sessions(&request(binary, &folder, empty.path(), "claude")).unwrap(),
        parse_sessions(
            "claude",
            include_bytes!("fixtures/ccusage-20.0.48-session-claude.json")
        )
        .unwrap()
    );
    let empty = tempfile::tempdir().unwrap();
    assert_eq!(
        scan_hours(&request(binary, &folder, empty.path(), "claude")).unwrap(),
        hours
    );

    check_folder_boundaries(binary);
}

// Every detected tool must scan with the binary that ships. A report the pinned build
// does not have fails the whole run, as `pi snapshot` did on a home with an empty Pi folder.
#[test]
fn pinned_binary_scans_every_enabled_agent_tool_from_an_empty_folder() {
    let _serial = SERIAL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Ok(binary) = std::env::var("OPENUSAGE_CCUSAGE_BIN") else {
        eprintln!("OPENUSAGE_CCUSAGE_BIN is not set; the pinned binary did not run");
        return;
    };
    let binary = Path::new(&binary);
    let mut scanned = Vec::new();
    for tool in openusage_locallogs::tools().iter().filter(|tool| {
        tool.enabled && tool.session_shape == Some(openusage_locallogs::tools::SessionShape::Agent)
    }) {
        // A file marker needs a real database, so only folder markers start empty here.
        let Some(root) = tool
            .roots
            .iter()
            .find(|root| root.kind == openusage_locallogs::tools::MarkerKind::Directory)
        else {
            continue;
        };
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join(&root.path);
        std::fs::create_dir_all(folder.join(&root.marker).components().collect::<PathBuf>())
            .unwrap_or_else(|error| panic!("{}: {error}", tool.id));
        let folder = std::fs::canonicalize(&folder).unwrap();
        let empty = tempfile::tempdir().unwrap();
        let result = openusage_locallogs::scan_grouped(&openusage_locallogs::GroupedScanRequest {
            binary,
            expected_sha256: pinned_sha256("x86_64-unknown-linux-gnu").unwrap(),
            tool: &tool.id,
            folders: &[folder.as_path()],
            empty_home: empty.path(),
            timezone: "Asia/Kolkata",
            timeout: Duration::from_secs(60),
            max_output: DEFAULT_MAX_OUTPUT,
        });
        let result = result.unwrap_or_else(|error| panic!("{}: {error:?}", tool.id));
        assert!(
            result.periods.is_empty() && result.sessions.is_empty(),
            "{}",
            tool.id
        );
        scanned.push(tool.id.as_str());
    }
    assert!(
        scanned.contains(&"pi") && scanned.contains(&"gemini"),
        "{scanned:?}"
    );
}

#[test]
fn codex_fork_replay_is_deduped_by_pinned_scanner() {
    let _serial = SERIAL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Ok(binary) = std::env::var("OPENUSAGE_CCUSAGE_BIN") else {
        eprintln!("OPENUSAGE_CCUSAGE_BIN is not set; the pinned scanner did not run");
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let codex_dir = root.path().join(".codex");
    let day_dir = codex_dir.join("sessions/2026/11/05");
    std::fs::create_dir_all(&day_dir).unwrap();
    let parent_id = "aaaa1111-aaaa-4aaa-8aaa-111111111111";
    let child_id = "bbbb2222-bbbb-4bbb-8bbb-222222222222";
    let parent_event = serde_json::json!({
        "timestamp": "2026-11-05T12:00:05.000Z",
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "info": {
                "total_token_usage": {
                    "input_tokens": 10_000,
                    "cached_input_tokens": 2_000,
                    "output_tokens": 1_500,
                    "reasoning_output_tokens": 300,
                    "total_tokens": 11_500
                },
                "last_token_usage": {
                    "input_tokens": 10_000,
                    "cached_input_tokens": 2_000,
                    "output_tokens": 1_500,
                    "reasoning_output_tokens": 300,
                    "total_tokens": 11_500
                },
                "model_context_window": 272_000
            }
        }
    });
    let child_event = serde_json::json!({
        "timestamp": "2026-11-05T12:05:10.000Z",
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "info": {
                "total_token_usage": {
                    "input_tokens": 12_000,
                    "cached_input_tokens": 2_500,
                    "output_tokens": 1_800,
                    "reasoning_output_tokens": 400,
                    "total_tokens": 13_800
                },
                "last_token_usage": {
                    "input_tokens": 2_000,
                    "cached_input_tokens": 500,
                    "output_tokens": 300,
                    "reasoning_output_tokens": 100,
                    "total_tokens": 2_300
                },
                "model_context_window": 272_000
            }
        }
    });
    let parent_lines = [
        serde_json::json!({
            "timestamp": "2026-11-05T12:00:00.000Z",
            "type": "session_meta",
            "payload": {
                "id": parent_id,
                "cwd": "/home/dev/alpha",
                "originator": "codex_cli_rs",
                "cli_version": "0.166.0"
            }
        }),
        serde_json::json!({
            "timestamp": "2026-11-05T12:00:01.000Z",
            "type": "turn_context",
            "payload": { "cwd": "/home/dev/alpha", "model": "gpt-5-codex" }
        }),
        parent_event.clone(),
    ];
    let child_lines = [
        serde_json::json!({
            "timestamp": "2026-11-05T12:05:00.000Z",
            "type": "session_meta",
            "payload": {
                "id": child_id,
                "forked_from_id": parent_id,
                "cwd": "/home/dev/alpha",
                "originator": "codex_cli_rs",
                "cli_version": "0.166.0"
            }
        }),
        serde_json::json!({
            "timestamp": "2026-11-05T12:05:01.000Z",
            "type": "turn_context",
            "payload": { "cwd": "/home/dev/alpha", "model": "gpt-5-codex" }
        }),
        parent_event,
        child_event,
    ];
    let write_jsonl = |path: &Path, lines: &[serde_json::Value]| {
        let mut text = String::new();
        for line in lines {
            text.push_str(&line.to_string());
            text.push('\n');
        }
        std::fs::write(path, text).unwrap();
    };
    write_jsonl(
        &day_dir.join(format!("rollout-2026-11-05T12-00-00-{parent_id}.jsonl")),
        &parent_lines,
    );
    write_jsonl(
        &day_dir.join(format!("rollout-2026-11-05T12-05-00-{child_id}.jsonl")),
        &child_lines,
    );
    // Naive sum across both files counts the replayed parent event twice (25,300 vs 13,800).
    let naive_sum: u64 = parent_lines
        .iter()
        .chain(&child_lines)
        .filter_map(|line| line["payload"]["info"]["last_token_usage"]["total_tokens"].as_u64())
        .sum();
    assert_eq!(naive_sum, 25_300);

    let folder = std::fs::canonicalize(&codex_dir).unwrap();
    let empty_home = tempfile::tempdir().unwrap();
    let rows = scan(&request(
        Path::new(&binary),
        &folder,
        empty_home.path(),
        "codex",
    ))
    .unwrap();
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(row.date, "2026-11-05");
    assert_eq!(row.tool, "codex");
    assert_eq!(row.model, "gpt-5-codex");
    assert_eq!(
        (
            row.input_tokens,
            row.output_tokens,
            row.cache_write_tokens,
            row.cache_read_tokens,
            row.total_tokens,
        ),
        (9_500, 1_800, 0, 2_500, 13_800)
    );
}
