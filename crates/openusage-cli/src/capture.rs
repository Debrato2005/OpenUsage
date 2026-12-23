//! Opt-in status-line capture for Claude Code (`openusage capture claude`).
//! Reads JSON from stdin, keeps only `rate_limits.{five_hour,seven_day}` without any tokens,
//! emails, prompts, transcripts, or session IDs, and optionally chains an existing status-line
//! executable without invoking a shell.
use crate::{CliError, Env, SCHEMA_VERSION};
use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, Write};
use std::path::Path;
use std::process::{Command, Stdio};

const MAX_STDIN_BYTES: usize = 64 * 1024;
const HELP: &str = "Capture opt-in rate-limit snapshots from a tool's own output.

Usage: openusage capture claude [--profile <id>] [--chain <executable>] [--json]
       openusage capture claude-activity

Reads Claude Code statusLine JSON from stdin and keeps only rate_limits.five_hour and
rate_limits.seven_day (used_percentage and resets_at). Identity stays unverified.
With --chain, forwards stdin directly to that executable (no shell) and prints its stdout.

claude-activity reads one Claude Code hook event. While activity is on in the app, it keeps the
event kind, its time and the session, subagent and call IDs. It prints nothing and exits with 0.
";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowReading {
    used_percent: f64,
    resets_at_unix: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RateLimits {
    five_hour: Option<WindowReading>,
    seven_day: Option<WindowReading>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureRecord {
    schema_version: u32,
    provider: &'static str,
    source_method: &'static str,
    identity_verified: bool,
    observed_at_utc: String,
    rate_limits: RateLimits,
}

fn valid_profile(id: &str) -> bool {
    id == "default" || (id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
}

fn read_capped(input: &mut dyn BufRead, limit: usize) -> Result<Vec<u8>, CliError> {
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        let n = match input.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(CliError::usage("Could not read stdin.")),
        };
        if n > limit.saturating_sub(out.len()) {
            return Err(CliError::usage("statusLine input exceeds 64 KiB."));
        }
        out.extend_from_slice(&buf[..n]);
    }
    Ok(out)
}

fn parse_window(value: Option<&Value>) -> Option<WindowReading> {
    let obj = value?.as_object()?;
    let pct = obj.get("used_percentage")?.as_f64()?;
    if !pct.is_finite() || !(0.0..=100.0).contains(&pct) {
        return None;
    }
    let resets_at_unix = match obj.get("resets_at") {
        None | Some(Value::Null) => None,
        Some(v) => v.as_i64().filter(|&ts| ts > 0),
    };
    Some(WindowReading {
        used_percent: pct,
        resets_at_unix,
    })
}

fn sanitize_claude(raw: &[u8], now: jiff::Timestamp) -> Result<CaptureRecord, CliError> {
    let value: Value = serde_json::from_slice(raw)
        .map_err(|_| CliError::usage("Invalid JSON on stdin for capture claude."))?;
    let limits = value.get("rate_limits").and_then(Value::as_object);
    let rate_limits = RateLimits {
        five_hour: parse_window(limits.and_then(|m| m.get("five_hour"))),
        seven_day: parse_window(limits.and_then(|m| m.get("seven_day"))),
    };
    Ok(CaptureRecord {
        schema_version: SCHEMA_VERSION,
        provider: "claude",
        source_method: "claude/statusLine/rate_limits",
        identity_verified: false,
        observed_at_utc: now.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
        rate_limits,
    })
}

fn write_atomic(dir: &Path, profile: &str, bytes: &[u8]) -> Result<(), CliError> {
    std::fs::create_dir_all(dir)
        .map_err(|_| CliError::scan("Could not create capture directory."))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
    }
    let mut temp = tempfile::NamedTempFile::new_in(dir)
        .map_err(|_| CliError::scan("Could not prepare capture file."))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = temp
            .as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o600));
    }
    temp.write_all(bytes)
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|_| CliError::scan("Could not write capture file."))?;
    let target = dir.join(format!("claude-{profile}.json"));
    temp.persist(&target)
        .map_err(|_| CliError::scan("Could not save capture file."))?;
    Ok(())
}

fn exit_code_from_status(status: std::process::ExitStatus) -> u8 {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        status
            .code()
            .and_then(|c| u8::try_from(c).ok())
            .filter(|&c| c > 0)
            .or_else(|| {
                status
                    .signal()
                    .and_then(|s| u8::try_from(128_i32.saturating_add(s)).ok())
            })
            .unwrap_or(1)
    }
    #[cfg(not(unix))]
    {
        status
            .code()
            .and_then(|c| u8::try_from(c).ok())
            .filter(|&c| c > 0)
            .unwrap_or(1)
    }
}

fn save_capture(
    raw: &[u8],
    now: jiff::Timestamp,
    workspace: Option<&Path>,
    profile: &str,
) -> Result<String, CliError> {
    let record = sanitize_claude(raw, now)?;
    let serialized = serde_json::to_string(&record)
        .map_err(|_| CliError::scan("Could not encode capture record."))?;
    if let Some(workspace) = workspace {
        write_atomic(&workspace.join("captured"), profile, serialized.as_bytes())?;
    }
    Ok(serialized)
}

fn stream_chain(
    exec: &str,
    input: &mut dyn BufRead,
    now: jiff::Timestamp,
    workspace: Option<&Path>,
    profile: &str,
) -> Result<String, CliError> {
    let mut child = Command::new(exec)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| CliError::scan("Could not start chained statusLine command."))?;
    let Some(mut child_stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(CliError::scan("Could not read chained statusLine output."));
    };
    let stdout_thread = std::thread::spawn(move || -> Vec<u8> {
        let mut out = Vec::new();
        let _ = std::io::Read::read_to_end(&mut child_stdout, &mut out);
        out
    });
    let mut child_stdin = child.stdin.take();
    let mut capture_buf = Vec::new();
    let mut over_capture_cap = false;
    let mut saw_eof = false;
    let mut read_err = false;
    let mut buf = [0u8; 8192];
    loop {
        let n = match input.read(&mut buf) {
            Ok(0) => {
                saw_eof = true;
                break;
            }
            Ok(n) => n,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                read_err = true;
                break;
            }
        };
        if !over_capture_cap {
            if n > MAX_STDIN_BYTES.saturating_sub(capture_buf.len()) {
                over_capture_cap = true;
                capture_buf = Vec::new();
            } else {
                capture_buf.extend_from_slice(&buf[..n]);
            }
        }
        if let Some(stdin) = child_stdin.as_mut()
            && stdin.write_all(&buf[..n]).is_err()
        {
            child_stdin = None;
            break;
        }
    }
    drop(child_stdin);
    // OU-SRC-016: when chaining, capture errors must never hide the original status line
    // or alter its exit status.
    if saw_eof && !over_capture_cap {
        let _ = save_capture(&capture_buf, now, workspace, profile);
    }
    let status = child
        .wait()
        .map_err(|_| CliError::scan("Chained statusLine command failed."));
    let stdout_bytes = stdout_thread.join().unwrap_or_default();
    if read_err {
        return Err(CliError::usage("Could not read stdin."));
    }
    let status = status?;
    let stdout = String::from_utf8_lossy(&stdout_bytes).into_owned();
    if !status.success() {
        return Err(CliError {
            code: "chained_exit",
            exit: exit_code_from_status(status),
            message: stdout,
        });
    }
    Ok(stdout)
}

pub fn command(args: &[String], env: &Env, input: &mut dyn BufRead) -> Result<String, CliError> {
    match args.first().map(String::as_str) {
        Some("--help" | "-h" | "help") => return Ok(HELP.to_string()),
        Some("claude") => {}
        // A hook of Claude Code. Any output or failure could change its session (SC-059).
        Some("claude-activity") => {
            if let Some(workspace) = &env.workspace {
                let now = env.now.unwrap_or_else(jiff::Timestamp::now);
                openusage_storage::agent_activity::ActivityStore::new(workspace)
                    .record(input, now.as_millisecond());
            }
            return Ok(String::new());
        }
        _ => {
            return Err(CliError::usage(
                "Usage: openusage capture claude [--profile <id>] [--chain <executable>] [--json]",
            ));
        }
    }
    let mut profile = "default".to_string();
    let mut chain: Option<String> = None;
    let mut want_json = false;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--help" | "-h" => return Ok(HELP.to_string()),
            "--json" => want_json = true,
            "--profile" => {
                i += 1;
                let value = args
                    .get(i)
                    .ok_or_else(|| CliError::usage("--profile expects an ID."))?;
                if !valid_profile(value) {
                    return Err(CliError::usage("Invalid profile ID."));
                }
                profile = value.clone();
            }
            "--chain" => {
                i += 1;
                let value = args
                    .get(i)
                    .ok_or_else(|| CliError::usage("--chain expects an executable path."))?;
                if value.is_empty() || value.contains('\0') {
                    return Err(CliError::usage("Invalid --chain executable."));
                }
                chain = Some(value.clone());
            }
            other => {
                return Err(CliError::usage(format!(
                    "Unknown option '{other}' for capture claude."
                )));
            }
        }
        i += 1;
    }
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    if let Some(exec) = chain {
        return stream_chain(&exec, input, now, env.workspace.as_deref(), &profile);
    }
    let raw = read_capped(input, MAX_STDIN_BYTES)?;
    let serialized = save_capture(&raw, now, env.workspace.as_deref(), &profile)?;
    if want_json || env.workspace.is_none() {
        return Ok(format!("{serialized}\n"));
    }
    Ok(String::new())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::os::unix::fs::PermissionsExt;

    fn test_env(workspace: Option<std::path::PathBuf>) -> Env {
        Env {
            workspace,
            home: None,
            now: Some("2026-12-19T12:00:00.000Z".parse().unwrap()),
            ..Env::for_tests()
        }
    }

    fn chain_script(dir: &Path, name: &str, body: &str) -> String {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        path.to_string_lossy().into_owned()
    }

    #[test]
    fn bad_json_and_write_failure_still_run_chain_and_keep_exit_status() {
        let dir = tempfile::tempdir().unwrap();
        let chain = chain_script(
            dir.path(),
            "orig.sh",
            "cat >/dev/null\nprintf 'orig-line\\n'\nexit 7",
        );
        let args = vec![
            "claude".into(),
            "--profile".into(),
            "default".into(),
            "--chain".into(),
            chain.clone(),
        ];
        // Invalid JSON with --chain prints chained output and returns exit 7.
        let err = command(
            &args,
            &test_env(Some(dir.path().to_path_buf())),
            &mut Cursor::new(b"not-json"),
        )
        .unwrap_err();
        assert_eq!(err.code, "chained_exit");
        assert_eq!(err.exit, 7);
        assert_eq!(err.message, "orig-line\n");
        // Capture write failure (workspace path is a regular file) still prints chained output.
        let bad_ws = dir.path().join("not-a-dir");
        std::fs::write(&bad_ws, b"x").unwrap();
        let err = command(
            &args,
            &test_env(Some(bad_ws)),
            &mut Cursor::new(br#"{"rate_limits":{"five_hour":{"used_percentage":42}}}"#),
        )
        .unwrap_err();
        assert_eq!(err.code, "chained_exit");
        assert_eq!(err.exit, 7);
        assert_eq!(err.message, "orig-line\n");
        // Without --chain, invalid JSON still fails with usage error.
        let no_chain = vec!["claude".into(), "--profile".into(), "default".into()];
        assert_eq!(
            command(&no_chain, &test_env(None), &mut Cursor::new(b"not-json"))
                .unwrap_err()
                .code,
            "usage"
        );
        // Valid JSON captures rate_limits only and forwards stdin to chain.
        let echo = chain_script(dir.path(), "echo.sh", "cat");
        let ok_args = vec![
            "claude".into(),
            "--profile".into(),
            "default".into(),
            "--chain".into(),
            echo,
        ];
        let payload = br#"{"email":"secret@example.invalid","rate_limits":{"five_hour":{"used_percentage":55,"resets_at":1800000000}}}"#;
        let out = command(
            &ok_args,
            &test_env(Some(dir.path().to_path_buf())),
            &mut Cursor::new(payload),
        )
        .unwrap();
        assert_eq!(out, String::from_utf8_lossy(payload));
        let saved =
            std::fs::read_to_string(dir.path().join("captured/claude-default.json")).unwrap();
        assert!(!saved.contains("secret@example.invalid"));
        assert!(saved.contains("\"usedPercent\":55"));
    }
}
