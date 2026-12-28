#![cfg(all(target_os = "linux", feature = "native-test"))]

use openusage_desktop::{
    WorkspaceService, local_logs,
    local_usage::load_local_usage,
    service::Memory,
    workspace::{StorageState, Workspace},
};
use openusage_storage::Storage;
use serde_json::{Value, json};
use std::{
    env, fs,
    io::Write,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    time::{Duration, Instant},
};

const DAY: &str = "2026-11-04";

fn path(home: &Path, tool: &str) -> PathBuf {
    home.join(match tool {
        "claude" => ".claude/projects/synthetic/example.jsonl",
        "codex" => {
            ".codex/sessions/rollout-2026-11-04T12-00-00-11111111-1111-4111-8111-111111111111.jsonl"
        }
        _ => unreachable!(),
    })
}

fn record(tool: &str, second: u32, units: u32) -> Vec<u8> {
    let timestamp = format!("{DAY}T12:00:0{second}.000Z");
    let mut row = if tool == "claude" {
        json!({"timestamp":timestamp,"type":"assistant","sessionId":"example","requestId":second.to_string(),
            "message":{"id":second.to_string(),"role":"assistant","model":"claude-sonnet-4-5",
                "usage":{"input_tokens":100*units,"output_tokens":10*units,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}})
    } else {
        json!({"timestamp":timestamp,"type":"event_msg","payload":{"type":"token_count",
            "info":{"model":"gpt-5","last_token_usage":{"input_tokens":100*units,"output_tokens":10*units,
                "total_tokens":110*units,"cached_input_tokens":0,"reasoning_output_tokens":0}}}})
    };
    if second == 2 {
        row["note"] = json!("x");
    }
    let mut bytes = serde_json::to_vec(&row).unwrap();
    bytes.push(b'\n');
    bytes
}

fn source(tool: &str, case: &str) -> Vec<u8> {
    let mut first = record(tool, 1, 1);
    let mut last = record(tool, 3, 2);
    match case {
        "bom" => first = [b"\xef\xbb\xbf".as_slice(), &first].concat(),
        "no_lf" => last.truncate(last.len() - 1),
        "partial" => last.truncate(last.len() - 2),
        "model" | "note" | "clean" => {
            let mut middle = record(tool, 2, 4);
            if case != "clean" {
                let needle = format!("\"{case}\":\"");
                let pos =
                    std::str::from_utf8(&middle).unwrap().find(&needle).unwrap() + needle.len();
                middle[pos] = 0xff;
            }
            first.extend(middle);
        }
        "pair" => (),
        _ => unreachable!(),
    }
    first.extend(last);
    first
}

fn write(home: &Path, tool: &str, bytes: &[u8]) {
    let file = path(home, tool);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, bytes).unwrap();
}

fn reports(tool: &str, bytes: &[u8]) -> [u64; 2] {
    // The by-agent command discovers every installed tool. Give it only this source.
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    fs::create_dir_all(home.join(".claude/projects")).unwrap();
    fs::create_dir_all(home.join(".codex/sessions")).unwrap();
    write(home, tool, bytes);
    [["daily", "--by-agent"], [tool, "session"]].map(|args| {
        let output = Command::new(env::var_os("OPENUSAGE_NATIVE_CCUSAGE").unwrap())
            .current_dir(home)
            .env_clear()
            .env("HOME", home)
            .env("TMPDIR", home)
            .env("PATH", "/usr/bin:/bin")
            .env("TZ", "UTC")
            .env("CODEX_HOME", home.join(".codex"))
            .env("CLAUDE_CONFIG_DIR", home.join(".claude"))
            .args(args)
            .args([
                "--offline",
                "--json",
                "--no-color",
                "--mode",
                "calculate",
                "--timezone",
                "UTC",
            ])
            .output()
            .unwrap();
        assert!(output.status.success(), "{args:?}: {output:?}");
        let report: Value = serde_json::from_slice(&output.stdout).unwrap();
        let rows = report[if args[0] == "daily" {
            "daily"
        } else {
            "sessions"
        }]
        .as_array()
        .unwrap();
        assert_eq!(rows.len(), 1, "{report}");
        let row = if args[0] == "daily" {
            assert_eq!(rows[0]["period"], DAY);
            let agent = &rows[0]["agents"][0];
            assert_eq!(agent["agent"], tool);
            agent
        } else {
            &rows[0]
        };
        assert_eq!(row["totalTokens"], report["totals"]["totalTokens"]);
        assert_eq!(fs::read(path(home, tool)).unwrap(), bytes);
        row["totalTokens"].as_u64().unwrap()
    })
}

fn saved(view: &Value, key: &str, tool: &str) -> u64 {
    let rows: Vec<_> = view[key]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["tool"] == tool)
        .collect();
    assert_eq!(rows.len(), 1, "{key} {tool}: {rows:?}");
    rows[0]["totalTokens"].as_str().unwrap().parse().unwrap()
}

fn run(tool: &str, case: &str) {
    let home = env::current_dir().unwrap();
    let peer = if tool == "claude" { "codex" } else { "claude" };
    let healthy = record(peer, 1, 5);
    write(&home, peer, &healthy);
    let mut bytes = source(tool, case);
    write(&home, tool, &bytes);
    let key = [42; 32];
    drop(Storage::create(&home.join("openusage.db"), &key).unwrap());
    let mut memory = Memory::default();
    memory.scans = Some(local_logs::Schedule::after_login());
    let svc = WorkspaceService::start(memory, false);
    let mut ws = Workspace::with_services(home.clone(), svc.1.clone(), svc.2.clone()).unwrap();
    assert_eq!(
        ws.bootstrap_with_key(|| Ok(Some(zeroize::Zeroizing::new(key))))
            .storage,
        StorageState::Ready
    );
    ws.time_zone(Some("UTC")).unwrap();
    *svc.0.lock().unwrap() = Some(ws);
    let (tx, rx) = mpsc::channel();
    local_logs::on_scanned(move |v| {
        let _ = tx.send(v);
    });
    let mut errors = Vec::new();
    let mut previous = None;
    for phase in ["initial", "repeat", "repair", "repaired repeat"] {
        if phase == "repair" {
            match case {
                "partial" => {
                    fs::OpenOptions::new()
                        .append(true)
                        .open(path(&home, tool))
                        .unwrap()
                        .write_all(b"}\n")
                        .unwrap();
                    bytes = source(tool, "pair");
                }
                "model" | "note" => {
                    bytes = source(tool, "clean");
                    write(&home, tool, &bytes);
                }
                _ => break,
            }
        }
        let [daily, session] = reports(tool, &bytes);
        if phase == "initial" {
            local_logs::save_local_log_consent(Some(&json!({"tools":["claude","codex"]})), &svc)
                .unwrap();
        } else {
            local_logs::scan_local_logs(Some(&json!({})), &svc).unwrap();
        }
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .unwrap();
            let status = json!(local_logs::load_local_logs(Some(&json!({})), &svc).unwrap());
            if status["scan"]["state"] != "running" {
                assert_eq!(status["scan"]["state"], "idle", "{status}");
                break;
            }
        }
        let flags = json!(local_logs::load_local_log_tool_status(None, &svc).unwrap());
        let usage = json!(
            load_local_usage(
                Some(&json!({"since":DAY,"until":DAY,"period":"day","scope":"combined"})),
                &svc
            )
            .unwrap()
        );
        let incomplete = |name: &str| {
            let entry = flags["tools"]
                .as_array()
                .unwrap()
                .iter()
                .find(|r| r["tool"] == name)
                .unwrap();
            assert_eq!(entry["scanFailed"], false);
            assert!(entry["lastScanAtUtc"].is_string());
            entry["incomplete"] == true
        };
        let totals =
            |name: &str| ["tools", "buckets", "sessions"].map(|key| saved(&usage, key, name));
        let target = totals(tool);
        let other = totals(peer);
        let observed = [daily, session, target[0], target[1], target[2]];
        let repaired = phase.starts_with("repair");
        let damaged = matches!(case, "model" | "note") && !repaired;
        let partial = case == "partial" && !repaired;
        let expected = if partial {
            110
        } else if damaged && daily == 330 {
            330
        } else if matches!(case, "model" | "note") {
            770
        } else {
            330
        };
        let mark = incomplete(tool);
        let peer_mark = incomplete(peer);
        let detail = format!(
            "{tool} {case} {phase}: daily/session/saved/day/session {observed:?}, incomplete={mark}, {peer} {other:?} incomplete={peer_mark}"
        );
        eprintln!("{detail}");
        if observed != [expected; 5]
            || other != [550; 3]
            || peer_mark
            || (damaged && observed.contains(&330) && !mark)
            || (!damaged && !partial && mark)
            || (phase.ends_with("repeat") && previous != Some(observed))
        {
            errors.push(detail);
        }
        previous = Some(observed);
        assert_eq!(fs::read(path(&home, tool)).unwrap(), bytes);
        assert_eq!(fs::read(path(&home, peer)).unwrap(), healthy);
    }
    assert!(errors.is_empty(), "{}", errors.join("\n"));
}

fn isolated(name: &str, tool: &str, case: &str) {
    if env::var("OU_PLAIN_JSONL_CHILD").as_deref() == Ok(name) {
        let root = PathBuf::from(env::var_os("OPENUSAGE_NATIVE_FIXTURE_ROOT").unwrap());
        assert_eq!(env::current_dir().unwrap(), root.join("home"));
        run(tool, case);
        return;
    }
    let scanner = env::var_os("OPENUSAGE_NATIVE_CCUSAGE")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("binaries/openusage-ccusage-x86_64-unknown-linux-gnu")
        })
        .canonicalize()
        .unwrap();
    assert_eq!(
        openusage_locallogs::sha256_hex(&fs::read(&scanner).unwrap()),
        openusage_locallogs::pinned_sha256_here().unwrap()
    );
    let root = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(0o700))
        .tempdir()
        .unwrap();
    let home = root.path().join("home");
    fs::create_dir(&home).unwrap();
    fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
    fs::create_dir(home.join("data")).unwrap();
    let status = Command::new(env::current_exe().unwrap())
        .args(["--exact", name, "--nocapture"])
        .current_dir(&home)
        .env_clear()
        .env("OU_PLAIN_JSONL_CHILD", name)
        .env("HOME", &home)
        .env("TMPDIR", &home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("TZ", "UTC")
        .env("PATH", "/usr/bin:/bin")
        .env("OPENUSAGE_NATIVE_FIXTURE_ROOT", root.path())
        .env("OPENUSAGE_NATIVE_LOG_HOME", &home)
        .env("OPENUSAGE_NATIVE_SEED", "21")
        .env("OPENUSAGE_NATIVE_CCUSAGE", scanner)
        .status()
        .unwrap();
    assert!(status.success(), "{name}: {status}");
}

macro_rules! cases {
    ($tool:literal, $($name:ident => $case:literal),+) => {$(
        #[test]
        fn $name() { isolated(stringify!($name),$tool,$case); }
    )+};
}
cases!("claude",claude_bom=>"bom",claude_no_lf=>"no_lf",claude_model=>"model",claude_note=>"note",claude_append=>"partial");
cases!("codex",codex_bom=>"bom",codex_no_lf=>"no_lf",codex_model=>"model",codex_note=>"note",codex_append=>"partial");
