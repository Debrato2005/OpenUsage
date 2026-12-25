//! Conditional read-only stdio MCP server (OU-PORT-002, OU-CLI-002, AT-148).
//! Grants are configured exclusively in the desktop app and default to disabled.
//! Every `tools/call` reloads grants and opens the database read-only with zero caching.

use crate::{CliError, Env, status};
use openusage_storage::{
    ProfileConnectionState, ProfileProvider, QuotaWindowRole,
    mcp_grants::{McpGrants, load_verified_grants},
};
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{self, BufRead, Read, Write},
};

pub const HELP: &str = "Usage: openusage mcp

Runs a read-only stdio MCP server over standard input and output with no network
listeners. Access is disabled by default and grants can be configured only in
the desktop app. Every tool call re-checks the grant file and opens the saved
database read-only; no account switching, writing, or refreshing is supported.

Options:
  --help, -h  Show this help.
";

const MAX_LINE_BYTES: u64 = 1_048_576;
const DISABLED_ERROR_TEXT: &str =
    r#"{"error":{"code":"mcp_disabled","message":"MCP access is disabled."}}"#;
const NOT_AUTHORIZED_TEXT: &str =
    r#"{"error":{"code":"account_not_authorized","message":"Account is not authorized."}}"#;

fn load_live_grants(env: &Env) -> Option<McpGrants> {
    let dir = env.workspace.as_deref()?;
    load_verified_grants(dir).filter(|grants| grants.enabled)
}

fn tool_error_raw(text: &str) -> Value {
    json!({
        "isError": true,
        "content": [{ "type": "text", "text": text }]
    })
}

fn tool_error(code: &str, message: &str) -> Value {
    let text = json!({ "error": { "code": code, "message": message } }).to_string();
    tool_error_raw(&text)
}

fn rpc_result(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result,
    })
}

fn rpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message },
    })
}

fn tools_list() -> Value {
    json!({
        "tools": [
            {
                "name": "get_usage_status",
                "description": "Read approved OpenUsage account quota and balance status without changing data or switching accounts.",
                "inputSchema": {
                    "type": "object",
                    "properties": {},
                    "additionalProperties": false
                },
                "annotations": {
                    "readOnlyHint": true,
                    "destructiveHint": false,
                    "openWorldHint": false
                }
            },
            {
                "name": "get_account_status",
                "description": "Read status for one approved OpenUsage account handle.",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "account": { "type": "string" }
                    },
                    "required": ["account"],
                    "additionalProperties": false
                },
                "annotations": {
                    "readOnlyHint": true,
                    "destructiveHint": false,
                    "openWorldHint": false
                }
            }
        ]
    })
}

fn quota_state(
    observed_at_utc: Option<&str>,
    connection: ProfileConnectionState,
    now: jiff::Timestamp,
) -> &'static str {
    let Some(observed) = observed_at_utc else {
        return "not_available";
    };
    match observed.parse::<jiff::Timestamp>() {
        Ok(ts) if ts > now => "unknown",
        Ok(_) if connection != ProfileConnectionState::Connected => "stale",
        Ok(ts)
            if now.duration_since(ts)
                < jiff::SignedDuration::from_secs(status::QUOTA_FRESH_SECONDS) =>
        {
            "current"
        }
        Ok(_) => "stale",
        Err(_) => "unknown",
    }
}

fn build_account(
    storage: &openusage_storage::Storage,
    grant: &openusage_storage::mcp_grants::McpAccountGrant,
    profile: &openusage_storage::ProfileSummary,
    fields: &BTreeSet<&str>,
    alerts_enabled: bool,
    now: jiff::Timestamp,
) -> Result<Value, &'static str> {
    let quota_view = storage
        .current_quota_view(&profile.id)
        .map_err(|_| "read_failed")?;
    let balance = storage
        .load_profile_balance(&profile.id)
        .map_err(|_| "read_failed")?;

    let observed_at = quota_view
        .as_ref()
        .map(|v| v.reading.commit.observed_at_utc.as_str());
    let any_reset_due = quota_view.as_ref().is_some_and(|view| {
        view.reading.limits.iter().any(|limit| {
            [
                (QuotaWindowRole::Primary, &limit.primary),
                (QuotaWindowRole::Secondary, &limit.secondary),
            ]
            .into_iter()
            .any(|(role, window)| {
                let Some(w) = window.as_ref() else {
                    return false;
                };
                let pending = view
                    .reading
                    .reset_assessments
                    .iter()
                    .find(|a| a.limit_id == limit.limit_id && a.window_role == role)
                    .and_then(|a| a.pending_reset_at_unix);
                status::reset_due(pending, now) || status::reset_due(w.resets_at_unix, now)
            })
        })
    });
    let state = match quota_state(observed_at, profile.connection_state, now) {
        "current" if any_reset_due => "reset_due",
        other => other,
    };

    let include_times = fields.contains("observation_times");
    let mut windows = Vec::new();
    let mut used_percents = Vec::new();
    if let Some(view) = &quota_view {
        for limit in &view.reading.limits {
            for (role, window) in [
                (QuotaWindowRole::Primary, &limit.primary),
                (QuotaWindowRole::Secondary, &limit.secondary),
            ] {
                let Some(w) = window.as_ref() else {
                    continue;
                };
                used_percents.push(w.used_percent);
                let mut item = Map::new();
                item.insert("limitId".into(), Value::String(limit.limit_id.clone()));
                item.insert("role".into(), Value::String(role.as_str().to_owned()));
                item.insert(
                    "durationMins".into(),
                    w.window_duration_mins.map_or(Value::Null, Value::from),
                );
                item.insert("usedPercent".into(), Value::from(w.used_percent));
                item.insert(
                    "remainingPercent".into(),
                    Value::from(100 - w.used_percent.min(100)),
                );
                if include_times {
                    let reset_at = w
                        .resets_at_unix
                        .and_then(|secs| jiff::Timestamp::from_second(secs).ok())
                        .map(|ts| Value::String(ts.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()))
                        .unwrap_or(Value::Null);
                    item.insert("resetsAtUtc".into(), reset_at);
                }
                windows.push(Value::Object(item));
            }
        }
    }

    let mut obj = Map::new();
    if fields.contains("status") {
        obj.insert("account".into(), Value::String(grant.handle.clone()));
        obj.insert(
            "provider".into(),
            Value::String(profile.provider.as_str().to_owned()),
        );
        obj.insert("quotaState".into(), Value::String(state.to_owned()));
    }
    if fields.contains("observation_times") {
        obj.insert(
            "observedAtUtc".into(),
            observed_at.map_or(Value::Null, |s| Value::String(s.to_owned())),
        );
    }
    if fields.contains("quota_windows") {
        obj.insert("quotaWindows".into(), Value::Array(windows));
        let balances: Vec<Value> = balance
            .map(|record| {
                record
                    .entries
                    .into_iter()
                    .map(|entry| {
                        let mut item = Map::new();
                        item.insert("kind".into(), Value::String(entry.kind));
                        item.insert("amount".into(), Value::String(entry.amount));
                        item.insert("unit".into(), Value::String(entry.unit));
                        if include_times {
                            item.insert(
                                "observedAtUtc".into(),
                                Value::String(entry.observed_at_utc),
                            );
                        }
                        Value::Object(item)
                    })
                    .collect()
            })
            .unwrap_or_default();
        obj.insert("balances".into(), Value::Array(balances));
    }
    if fields.contains("source_states") {
        obj.insert(
            "connectionState".into(),
            Value::String(status::connection(profile.connection_state).to_owned()),
        );
        let source = quota_view.as_ref().map(|v| {
            if profile.provider == ProfileProvider::Codex {
                format!("codex app-server {}", v.reading.provider_version)
            } else {
                format!(
                    "{} {}",
                    profile.provider.as_str(),
                    v.reading.provider_version
                )
            }
        });
        obj.insert("source".into(), source.map_or(Value::Null, Value::String));
        obj.insert(
            "readingStatus".into(),
            quota_view
                .as_ref()
                .and_then(|v| v.audit.reading_status())
                .map_or(Value::Null, |s| Value::String(s.to_owned())),
        );
        obj.insert(
            "sourceLevel".into(),
            quota_view
                .as_ref()
                .and_then(|v| v.audit.source_level())
                .map_or(Value::Null, |s| Value::String(s.to_owned())),
        );
    }
    if fields.contains("budget_thresholds") {
        let warning_triggered = if state == "current"
            && let Some(warn) = grant.budget_warn_percent
            && !used_percents.is_empty()
        {
            Value::Bool(used_percents.iter().any(|&used| used >= warn))
        } else {
            Value::Null
        };
        obj.insert(
            "budgetThresholds".into(),
            json!({
                "warnAtUsedPercent": grant.budget_warn_percent,
                "alertLevels": [80, 90, 100],
                "alertsEnabled": alerts_enabled,
                "warningTriggered": warning_triggered,
                "advisoryOnly": true,
            }),
        );
    }
    Ok(Value::Object(obj))
}

fn call_tool(env: &Env, name: &str, args: &Value) -> Result<Value, (i64, &'static str)> {
    let target_account = match name {
        "get_usage_status" => None,
        "get_account_status" => {
            let account = args
                .as_object()
                .and_then(|m| m.get("account"))
                .and_then(Value::as_str)
                .ok_or((-32602, "Invalid params: 'account' string is required."))?;
            Some(account)
        }
        _ => return Err((-32602, "Invalid params: unknown tool.")),
    };

    let Some(grants) = load_live_grants(env) else {
        return Ok(tool_error_raw(DISABLED_ERROR_TEXT));
    };
    let storage = match status::open(env) {
        Ok(storage) => storage,
        Err(err) => return Ok(tool_error(err.code, &err.message)),
    };
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    let now_iso = now.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();

    let Ok(profiles) = storage.list_profiles() else {
        return Ok(tool_error(
            "read_failed",
            "OpenUsage could not read the saved data.",
        ));
    };
    let active: BTreeMap<&str, &openusage_storage::ProfileSummary> = profiles
        .iter()
        .filter(|p| !p.archived)
        .map(|p| (p.id.as_str(), p))
        .collect();
    let Ok(threshold_prefs) = storage.load_threshold_alert_preferences() else {
        return Ok(tool_error(
            "read_failed",
            "OpenUsage could not read the saved data.",
        ));
    };
    let fields: BTreeSet<&str> = grants.fields.iter().map(String::as_str).collect();

    let mut payload = Map::new();
    payload.insert("schemaVersion".into(), Value::from(1));
    payload.insert("readOnly".into(), Value::Bool(true));
    if fields.contains("observation_times") {
        payload.insert("observedAtUtc".into(), Value::String(now_iso));
    }

    if let Some(requested) = target_account {
        let Some((grant, profile)) = grants
            .accounts
            .iter()
            .find(|g| g.handle == requested)
            .and_then(|g| active.get(g.profile_id.as_str()).map(|p| (g, *p)))
        else {
            return Ok(tool_error_raw(NOT_AUTHORIZED_TEXT));
        };
        let Ok(account) = build_account(
            &storage,
            grant,
            profile,
            &fields,
            threshold_prefs.is_enabled_for(&profile.id),
            now,
        ) else {
            return Ok(tool_error(
                "read_failed",
                "OpenUsage could not read the saved data.",
            ));
        };
        payload.insert("account".into(), account);
    } else {
        let mut accounts = Vec::new();
        for grant in &grants.accounts {
            let Some(profile) = active.get(grant.profile_id.as_str()) else {
                continue;
            };
            let Ok(account) = build_account(
                &storage,
                grant,
                profile,
                &fields,
                threshold_prefs.is_enabled_for(&profile.id),
                now,
            ) else {
                return Ok(tool_error(
                    "read_failed",
                    "OpenUsage could not read the saved data.",
                ));
            };
            accounts.push(account);
        }
        payload.insert("accounts".into(), Value::Array(accounts));
    }

    let text = Value::Object(payload).to_string();
    Ok(json!({
        "isError": false,
        "content": [{ "type": "text", "text": text }],
    }))
}

fn read_bounded_line(reader: &mut dyn BufRead, buf: &mut Vec<u8>) -> io::Result<Option<bool>> {
    buf.clear();
    let n = (&mut *reader)
        .take(MAX_LINE_BYTES + 1)
        .read_until(b'\n', buf)?;
    if n == 0 {
        return Ok(None);
    }
    if buf.len() as u64 > MAX_LINE_BYTES && buf.last() != Some(&b'\n') {
        let mut discard = Vec::new();
        while reader.read_until(b'\n', &mut discard)? > 0 {
            let ended = discard.last() == Some(&b'\n');
            discard.clear();
            if ended {
                break;
            }
        }
        return Ok(Some(true));
    }
    Ok(Some(false))
}

fn handle_message(env: &Env, line: &[u8]) -> Option<Value> {
    let message: Value = match serde_json::from_slice(line) {
        Ok(value) => value,
        Err(_) => return Some(rpc_error(Value::Null, -32700, "Parse error.")),
    };
    let Some(obj) = message.as_object() else {
        return Some(rpc_error(Value::Null, -32600, "Invalid request."));
    };
    let id = obj.get("id").cloned();
    let Some(method) = obj.get("method").and_then(Value::as_str) else {
        return id.map(|id| rpc_error(id, -32600, "Invalid request."));
    };
    let params = obj.get("params").cloned().unwrap_or_else(|| json!({}));

    if method == "notifications/initialized"
        || (method.starts_with("notifications/") && id.is_none())
    {
        return None;
    }
    let id = id?;

    match method {
        "initialize" => {
            let version = params
                .get("protocolVersion")
                .and_then(Value::as_str)
                .unwrap_or("2024-11-05");
            Some(rpc_result(
                id,
                json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": {} },
                    "serverInfo": {
                        "name": "openusage",
                        "version": env!("CARGO_PKG_VERSION"),
                    }
                }),
            ))
        }
        "ping" => Some(rpc_result(id, json!({}))),
        "tools/list" => Some(rpc_result(id, tools_list())),
        "tools/call" => {
            let Some(name) = params.get("name").and_then(Value::as_str) else {
                return Some(rpc_error(id, -32602, "Invalid params: tool name required."));
            };
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match call_tool(env, name, &args) {
                Ok(result) => Some(rpc_result(id, result)),
                Err((code, msg)) => Some(rpc_error(id, code, msg)),
            }
        }
        _ => Some(rpc_error(id, -32601, "Method not found.")),
    }
}

pub fn command(
    args: &[String],
    env: &Env,
    input: &mut dyn BufRead,
    output: &mut dyn Write,
) -> Result<String, CliError> {
    if args.len() == 1 && matches!(args[0].as_str(), "--help" | "-h") {
        return Ok(HELP.to_string());
    }
    if !args.is_empty() {
        return Err(CliError::usage(
            "openusage mcp accepts no flags. Configure grants in the desktop app.",
        ));
    }

    let mut line = Vec::new();
    while let Some(too_large) = read_bounded_line(input, &mut line).map_err(|_| CliError {
        code: "read_failed",
        exit: 10,
        message: "Could not read MCP stdin.".into(),
    })? {
        let response = if too_large {
            Some(rpc_error(Value::Null, -32600, "Request too large."))
        } else if line.iter().all(u8::is_ascii_whitespace) {
            None
        } else {
            handle_message(env, &line)
        };
        if let Some(reply) = response {
            writeln!(output, "{reply}")
                .and_then(|()| output.flush())
                .map_err(|_| CliError {
                    code: "read_failed",
                    exit: 10,
                    message: "Could not write MCP stdout.".into(),
                })?;
        }
    }
    Ok(String::new())
}
