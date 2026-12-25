//! Versioned HTTP and CLI provider adapters for Slice 3b (OU-SRC-001–010, SC-048–051, AT-10,
//! AT-13, AT-37, AT-46, AT-57–59, AT-62, AT-141).
//!
//! Each adapter validates declared hosts/methods/commands, never follows redirects, never sends
//! cookies or borrowed client identities, uses exact decimal arithmetic for balances, and logs
//! only field names/paths (never values) on schema drift.

use super::multi::{self, ParsedQuota};
use crate::workspace::CommandError;
use openusage_board::adapter_http::{
    self, AdapterHttpError, AdapterHttpResponse, USER_AGENT, parse_retry_after,
};
use openusage_storage::{
    BalanceEntryInput, ProfileProvider as P, QuotaLimit, QuotaWindow, valid_decimal_string,
};
use serde_json::{Map, Value, json};
use std::collections::BTreeSet;
use std::io::{Read, Write};
use std::net::{SocketAddrV4, TcpStream};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;
use zeroize::Zeroizing;

pub(crate) const COPILOT_CLIENT_ID: &str = "Ov23liLbT0NvBuBsQEJE";
const MAX_HTTP_BYTES: usize = 256 * 1024;
const HTTP_TIMEOUT: Duration = Duration::from_secs(10);
const DECIMAL_SCALE: i128 = 1_000_000_000_000;

pub(crate) struct BalanceUpdate {
    pub replace: bool,
    pub entries: Vec<BalanceEntryInput>,
}

pub(crate) struct ChangeRecord {
    pub kind: &'static str,
    pub fields: Vec<String>,
}

pub(crate) enum AdapterOutcome {
    Reading {
        quota: Option<ParsedQuota>,
        balance: Option<BalanceUpdate>,
        changes: Vec<ChangeRecord>,
        account_id: Option<String>,
    },
    AuthRequired {
        changes: Vec<ChangeRecord>,
    },
    RateLimited {
        retry_after_seconds: u64,
    },
    MissingMethod {
        field: String,
    },
    SourceChanged {
        fields: Vec<String>,
    },
    AccountChanged,
    Offline,
    Transient,
}

enum SendError {
    Transport,
    Other,
}

impl SendError {
    fn into_command_error(self) -> CommandError {
        match self {
            Self::Transport => CommandError::ProviderUnavailable,
            Self::Other => CommandError::ProviderProtocolFailed,
        }
    }
}

fn outcome_for_send_error(error: SendError) -> AdapterOutcome {
    match error {
        SendError::Transport => AdapterOutcome::Offline,
        SendError::Other => AdapterOutcome::Transient,
    }
}

pub(crate) struct DeviceStart {
    pub device_code: Zeroizing<String>,
    pub user_code: String,
    pub verification_uri: String,
    pub interval_seconds: u64,
    pub expires_in_seconds: u64,
}

pub(crate) enum DevicePoll {
    Pending,
    SlowDown,
    Token(Zeroizing<Vec<u8>>),
    Failed,
}

fn send_loopback(
    endpoint: SocketAddrV4,
    method: &str,
    host: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&[u8]>,
) -> Result<AdapterHttpResponse, SendError> {
    let failed = |_| SendError::Transport;
    let mut stream = TcpStream::connect_timeout(&endpoint.into(), HTTP_TIMEOUT).map_err(failed)?;
    stream
        .set_read_timeout(Some(HTTP_TIMEOUT))
        .map_err(failed)?;
    stream
        .set_write_timeout(Some(HTTP_TIMEOUT))
        .map_err(failed)?;
    let mut head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: {USER_AGENT}\r\nAccept: application/json\r\nConnection: close\r\n"
    );
    for (name, value) in headers {
        if name.eq_ignore_ascii_case("cookie")
            || name.eq_ignore_ascii_case("host")
            || name.eq_ignore_ascii_case("user-agent")
            || name.eq_ignore_ascii_case("editor-version")
        {
            return Err(SendError::Other);
        }
        if value.contains(['\r', '\n']) {
            return Err(SendError::Other);
        }
        head.push_str(name);
        head.push_str(": ");
        head.push_str(value);
        head.push_str("\r\n");
    }
    if let Some(payload) = body {
        head.push_str(&format!("Content-Length: {}\r\n", payload.len()));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).map_err(failed)?;
    if let Some(payload) = body {
        stream.write_all(payload).map_err(failed)?;
    }
    let mut raw = Vec::new();
    stream
        .take((MAX_HTTP_BYTES + 16384) as u64)
        .read_to_end(&mut raw)
        .map_err(failed)?;
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or(SendError::Other)?;
    let header_text = std::str::from_utf8(&raw[..split]).map_err(|_| SendError::Other)?;
    let mut lines = header_text.split("\r\n");
    let status_line = lines.next().ok_or(SendError::Other)?;
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or(SendError::Other)?;
    let mut retry_after_seconds = None;
    let mut chunked = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            if key.eq_ignore_ascii_case("retry-after") {
                retry_after_seconds = parse_retry_after(v);
            } else if key.eq_ignore_ascii_case("transfer-encoding")
                && v.to_ascii_lowercase().contains("chunked")
            {
                chunked = true;
            }
        }
    }
    let rest = &raw[split + 4..];
    let body = if chunked {
        decode_chunked(rest).map_err(|_| SendError::Other)?
    } else {
        rest.to_vec()
    };
    if body.len() > MAX_HTTP_BYTES {
        return Err(SendError::Other);
    }
    Ok(AdapterHttpResponse {
        status,
        retry_after_seconds,
        body,
    })
}

fn decode_chunked(mut bytes: &[u8]) -> Result<Vec<u8>, CommandError> {
    let mut out = Vec::new();
    loop {
        let Some(pos) = bytes.windows(2).position(|w| w == b"\r\n") else {
            return Err(CommandError::ProviderProtocolFailed);
        };
        let size_line =
            std::str::from_utf8(&bytes[..pos]).map_err(|_| CommandError::ProviderProtocolFailed)?;
        let hex = size_line.split(';').next().unwrap_or("").trim();
        let size =
            usize::from_str_radix(hex, 16).map_err(|_| CommandError::ProviderProtocolFailed)?;
        bytes = &bytes[pos + 2..];
        if size == 0 {
            return Ok(out);
        }
        if bytes.len() < size + 2 || out.len().saturating_add(size) > MAX_HTTP_BYTES {
            return Err(CommandError::ProviderProtocolFailed);
        }
        out.extend_from_slice(&bytes[..size]);
        bytes = &bytes[size + 2..];
    }
}

fn send_declared(
    origin: Option<SocketAddrV4>,
    method: &str,
    host: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&[u8]>,
) -> Result<AdapterHttpResponse, SendError> {
    if let Some(endpoint) = origin {
        send_loopback(endpoint, method, host, path, headers, body)
    } else {
        adapter_http::send(method, host, path, headers, body).map_err(|err| match err {
            AdapterHttpError::Transport => SendError::Transport,
            AdapterHttpError::InvalidTarget | AdapterHttpError::TooLarge => SendError::Other,
        })
    }
}

fn check_http_status(response: &AdapterHttpResponse, path: &str) -> Option<AdapterOutcome> {
    match response.status {
        200..=299 => None,
        401 | 403 => Some(AdapterOutcome::AuthRequired { changes: vec![] }),
        404 => Some(AdapterOutcome::MissingMethod {
            field: path.to_owned(),
        }),
        429 => Some(AdapterOutcome::RateLimited {
            retry_after_seconds: response.retry_after_seconds.unwrap_or(60).max(1),
        }),
        _ => Some(AdapterOutcome::Transient),
    }
}

fn unknown_keys(obj: &Map<String, Value>, known: &[&str], out: &mut BTreeSet<String>) {
    for key in obj.keys() {
        if !known.contains(&key.as_str()) && !key.is_empty() && key.len() <= 128 && out.len() < 32 {
            out.insert(key.clone());
        }
    }
}

fn parse_decimal_scaled(raw: &str) -> Option<i128> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let (negative, body) = match trimmed.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, trimmed.strip_prefix('+').unwrap_or(trimmed)),
    };
    let (whole_str, frac_str) = match body.split_once('.') {
        Some((w, f)) => (w, f),
        None => (body, ""),
    };
    if whole_str.is_empty()
        || !whole_str.bytes().all(|b| b.is_ascii_digit())
        || !frac_str.bytes().all(|b| b.is_ascii_digit())
        || frac_str.len() > 12
    {
        return None;
    }
    let whole = whole_str.parse::<i128>().ok()?;
    let mut frac = if frac_str.is_empty() {
        0i128
    } else {
        frac_str.parse::<i128>().ok()?
    };
    for _ in frac_str.len()..12 {
        frac = frac.checked_mul(10)?;
    }
    let total = whole.checked_mul(DECIMAL_SCALE)?.checked_add(frac)?;
    Some(if negative { -total } else { total })
}

fn format_decimal_scaled(value: i128) -> String {
    let sign = if value < 0 { "-" } else { "" };
    let abs = value.unsigned_abs();
    let scale = DECIMAL_SCALE as u128;
    let whole = abs / scale;
    let frac = abs % scale;
    if frac == 0 {
        return format!("{sign}{whole}");
    }
    let mut frac_str = format!("{frac:012}");
    while frac_str.ends_with('0') {
        frac_str.pop();
    }
    format!("{sign}{whole}.{frac_str}")
}

fn parse_utc_date_unix(date: &str) -> Option<i64> {
    let civil: jiff::civil::Date = date.parse().ok()?;
    civil
        .at(0, 0, 0, 0)
        .to_zoned(jiff::tz::TimeZone::UTC)
        .ok()
        .map(|z| z.timestamp().as_second())
}

fn parse_rfc3339_unix(value: &str) -> Option<i64> {
    value.parse::<jiff::Timestamp>().ok().map(|t| t.as_second())
}

fn number_to_f64_strict(value: &Value) -> Option<f64> {
    value.as_f64().filter(|n| n.is_finite())
}

fn number_or_str_to_f64(value: &Value) -> Option<f64> {
    if let Some(n) = value.as_f64() {
        return n.is_finite().then_some(n);
    }
    if let Some(s) = value.as_str() {
        return s.trim().parse::<f64>().ok().filter(|n| n.is_finite());
    }
    None
}

fn redacted_payload(provider: &str, observed_at_utc: &str, limit_count: usize) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "provider": provider,
        "observedAtUtc": observed_at_utc,
        "limitCount": limit_count,
    }))
    .unwrap_or_default()
}

fn added_change(fields: BTreeSet<String>) -> Vec<ChangeRecord> {
    if fields.is_empty() {
        vec![]
    } else {
        vec![ChangeRecord {
            kind: "added_field",
            fields: fields.into_iter().collect(),
        }]
    }
}

fn parsed_quota(
    limits: Vec<QuotaLimit>,
    provider_slug: &str,
    provider_version: &str,
    format_tag: &'static str,
    observed_at_utc: String,
) -> ParsedQuota {
    let payload = redacted_payload(provider_slug, &observed_at_utc, limits.len());
    ParsedQuota {
        limits,
        provider_version: provider_version.to_owned(),
        observed_at_utc,
        redacted_payload: payload,
        format_tag,
    }
}

// ---------------------------------------------------------------------------
// GitHub Copilot device flow (OU-SRC-009: never borrow VS Code / gh client IDs)
// ---------------------------------------------------------------------------

pub(crate) fn start_copilot_device(
    origin: Option<SocketAddrV4>,
) -> Result<DeviceStart, CommandError> {
    // The shared OpenUsage app also signs in to the leaderboard and sync.
    // Request no additional grants for the public numeric account ID.
    let body = format!("client_id={COPILOT_CLIENT_ID}");
    let response = send_declared(
        origin,
        "POST",
        "github.com",
        "/login/device/code",
        &[("Content-Type", "application/x-www-form-urlencoded")],
        Some(body.as_bytes()),
    )
    .map_err(SendError::into_command_error)?;
    if !(200..300).contains(&response.status) {
        return Err(CommandError::ProviderUnavailable);
    }
    let json: Value =
        serde_json::from_slice(&response.body).map_err(|_| CommandError::ProviderProtocolFailed)?;
    let device_code = json["device_code"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(CommandError::ProviderProtocolFailed)?;
    let user_code = json["user_code"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(CommandError::ProviderProtocolFailed)?;
    let verification_uri = json["verification_uri"]
        .as_str()
        .filter(|s| s.starts_with("https://github.com/"))
        .ok_or(CommandError::ProviderProtocolFailed)?;
    let interval_seconds = json["interval"].as_u64().unwrap_or(5).clamp(1, 60);
    let expires_in_seconds = json["expires_in"].as_u64().unwrap_or(900).clamp(60, 3600);
    Ok(DeviceStart {
        device_code: Zeroizing::new(device_code.to_owned()),
        user_code: user_code.to_owned(),
        verification_uri: verification_uri.to_owned(),
        interval_seconds,
        expires_in_seconds,
    })
}

pub(crate) fn poll_copilot_device(
    origin: Option<SocketAddrV4>,
    device_code: &str,
) -> Result<DevicePoll, CommandError> {
    let body = format!(
        "client_id={COPILOT_CLIENT_ID}&device_code={device_code}&grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code"
    );
    let response = send_declared(
        origin,
        "POST",
        "github.com",
        "/login/oauth/access_token",
        &[("Content-Type", "application/x-www-form-urlencoded")],
        Some(body.as_bytes()),
    )
    .map_err(SendError::into_command_error)?;
    if response.status == 429 || (500..600).contains(&response.status) {
        return Err(CommandError::ProviderUnavailable);
    }
    if !(200..300).contains(&response.status) {
        return Ok(DevicePoll::Failed);
    }
    let json: Value =
        serde_json::from_slice(&response.body).map_err(|_| CommandError::ProviderUnavailable)?;
    if let Some(token) = json["access_token"].as_str().filter(|s| !s.is_empty()) {
        // Existing authorizations can include profile access. Reject broader grants.
        if !matches!(json["scope"].as_str(), Some("" | "read:user")) {
            return Ok(DevicePoll::Failed);
        }
        return Ok(DevicePoll::Token(Zeroizing::new(token.as_bytes().to_vec())));
    }
    match json["error"].as_str() {
        Some("authorization_pending") => Ok(DevicePoll::Pending),
        Some("slow_down") => Ok(DevicePoll::SlowDown),
        _ => Ok(DevicePoll::Failed),
    }
}

// ---------------------------------------------------------------------------
// HTTP provider collection dispatch
// ---------------------------------------------------------------------------

pub(crate) fn fetch_http_provider(
    provider: P,
    origin: Option<SocketAddrV4>,
    credential: &[u8],
    expected_account_id: Option<&str>,
    observed_at_utc: String,
) -> AdapterOutcome {
    let secret = match std::str::from_utf8(credential) {
        Ok(s) if !s.is_empty() => s,
        _ => return AdapterOutcome::AuthRequired { changes: vec![] },
    };
    match provider {
        P::GithubCopilot => fetch_copilot(origin, secret, expected_account_id, observed_at_utc),
        P::OpenRouter => fetch_openrouter(origin, secret, observed_at_utc),
        P::Glm => fetch_glm(origin, secret, observed_at_utc),
        P::DeepSeek => fetch_deepseek(origin, secret, observed_at_utc),
        P::Kimi => fetch_kimi(origin, secret, observed_at_utc),
        P::MiniMax => fetch_minimax(origin, secret, observed_at_utc),
        P::Cline => fetch_cline(origin, secret, observed_at_utc),
        _ => AdapterOutcome::MissingMethod {
            field: provider.as_str().to_owned(),
        },
    }
}

fn fetch_copilot(
    origin: Option<SocketAddrV4>,
    token: &str,
    expected_account_id: Option<&str>,
    observed_at_utc: String,
) -> AdapterOutcome {
    let auth = format!("token {token}");
    let user_resp = match send_declared(
        origin,
        "GET",
        "api.github.com",
        "/user",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&user_resp, "/user") {
        return outcome;
    }
    let user_json: Value = match serde_json::from_slice(&user_resp.body) {
        Ok(v) => v,
        Err(_) => {
            return AdapterOutcome::SourceChanged {
                fields: vec!["user".into()],
            };
        }
    };
    let Some(account_num) = user_json["id"].as_u64() else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["id".into()],
        };
    };
    let account_id = account_num.to_string();
    if expected_account_id.is_some_and(|saved| saved != account_id) {
        return AdapterOutcome::AccountChanged;
    }

    let quota_resp = match send_declared(
        origin,
        "GET",
        "api.github.com",
        "/copilot_internal/user",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&quota_resp, "/copilot_internal/user") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&quota_resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    let mut added = BTreeSet::new();
    unknown_keys(
        &root,
        &[
            "copilot_plan",
            "token_based_billing",
            "quota_reset_date",
            "quota_snapshots",
        ],
        &mut added,
    );
    let Some(snapshots) = root.get("quota_snapshots").and_then(Value::as_object) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["quota_snapshots".into()],
        };
    };
    let reset_unix = root
        .get("quota_reset_date")
        .and_then(Value::as_str)
        .and_then(parse_utc_date_unix);
    let mut limits = Vec::new();
    if let Some(premium) = snapshots
        .get("premium_interactions")
        .and_then(Value::as_object)
    {
        let unlimited = premium
            .get("unlimited")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let entitlement = premium.get("entitlement").and_then(number_to_f64_strict);
        let remaining = premium.get("remaining").and_then(number_to_f64_strict);
        let placeholder = !unlimited
            && entitlement.is_some_and(|e| e == 0.0)
            && remaining.is_some_and(|r| r == 0.0);
        if !unlimited && !placeholder {
            let used_pct = if let Some(pct_rem) = premium
                .get("percent_remaining")
                .and_then(number_to_f64_strict)
            {
                Some((100.0 - pct_rem).round().clamp(0.0, 100.0) as u8)
            } else if let (Some(e), Some(r)) = (entitlement, remaining) {
                (e > 0.0).then(|| (((e - r) / e) * 100.0).round().clamp(0.0, 100.0) as u8)
            } else {
                None
            };
            if let Some(used_percent) = used_pct {
                limits.push(QuotaLimit {
                    limit_id: "github-copilot:monthly".into(),
                    limit_name: Some("Monthly".into()),
                    primary: Some(QuotaWindow {
                        used_percent,
                        window_duration_mins: None,
                        resets_at_unix: reset_unix,
                    }),
                    secondary: None,
                    reached_type: None,
                    monthly_credit_limit: None,
                    spend_control_reached: None,
                });
            }
        }
    }
    AdapterOutcome::Reading {
        quota: Some(parsed_quota(
            limits,
            "github-copilot",
            "copilot-api",
            "github-copilot/user/v1",
            observed_at_utc,
        )),
        balance: None,
        changes: added_change(added),
        account_id: Some(account_id),
    }
}

fn fetch_openrouter(
    origin: Option<SocketAddrV4>,
    key: &str,
    _observed_at_utc: String,
) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "openrouter.ai",
        "/api/v1/credits",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/api/v1/credits") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    let mut added = BTreeSet::new();
    unknown_keys(&root, &["data"], &mut added);
    let Some(data) = root.get("data").and_then(Value::as_object) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["data".into()],
        };
    };
    unknown_keys(data, &["total_credits", "total_usage"], &mut added);
    let parse_field = |field: &str| -> Result<Option<i128>, ()> {
        let Some(val) = data.get(field) else {
            return Ok(None);
        };
        if val.is_null() {
            return Ok(None);
        }
        let Some(num) = val.as_number() else {
            return Err(());
        };
        parse_decimal_scaled(&num.to_string()).map(Some).ok_or(())
    };
    let total = match parse_field("total_credits") {
        Ok(v) => v,
        Err(()) => {
            return AdapterOutcome::SourceChanged {
                fields: vec!["total_credits".into()],
            };
        }
    };
    let used = match parse_field("total_usage") {
        Ok(v) => v,
        Err(()) => {
            return AdapterOutcome::SourceChanged {
                fields: vec!["total_usage".into()],
            };
        }
    };
    let entries = match (total, used) {
        (Some(t), Some(u)) => match t.checked_sub(u) {
            Some(diff) => vec![BalanceEntryInput {
                entry_key: "usd:available".into(),
                kind: "available".into(),
                unit: "USD".into(),
                amount: format_decimal_scaled(diff),
            }],
            None => {
                return AdapterOutcome::SourceChanged {
                    fields: vec!["total_credits".into()],
                };
            }
        },
        _ => vec![],
    };
    AdapterOutcome::Reading {
        quota: None,
        balance: Some(BalanceUpdate {
            replace: true,
            entries,
        }),
        changes: added_change(added),
        account_id: None,
    }
}

fn fetch_glm(origin: Option<SocketAddrV4>, key: &str, observed_at_utc: String) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "api.z.ai",
        "/api/monitor/usage/quota/limit",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/api/monitor/usage/quota/limit") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    if root.get("success").and_then(Value::as_bool) == Some(false)
        || root.get("code").and_then(Value::as_i64) == Some(401)
    {
        return AdapterOutcome::AuthRequired { changes: vec![] };
    }
    let mut added = BTreeSet::new();
    unknown_keys(&root, &["code", "msg", "success", "data"], &mut added);
    let Some(data) = root.get("data").and_then(Value::as_object) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["data".into()],
        };
    };
    unknown_keys(data, &["planName", "limits"], &mut added);
    let Some(items) = data.get("limits").and_then(Value::as_array) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["limits".into()],
        };
    };
    let mut limits = Vec::new();
    for item in items {
        let Some(obj) = item.as_object() else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["limits".into()],
            };
        };
        let kind = obj.get("type").and_then(Value::as_str).unwrap_or("");
        let (limit_id, limit_name, duration_mins) = match kind {
            "TOKENS_LIMIT" => {
                let unit = obj.get("unit").and_then(Value::as_u64);
                let number = obj.get("number").and_then(Value::as_u64);
                match (unit, number) {
                    (Some(3), Some(5)) => ("glm:5h".into(), "Five-hour".into(), Some(300)),
                    (Some(6), Some(1)) => ("glm:weekly".into(), "Seven-day".into(), Some(10_080)),
                    _ => continue,
                }
            }
            "TIME_LIMIT" => ("glm:monthly".into(), "Monthly".into(), None),
            _ => continue,
        };
        let Some(pct_val) = obj.get("percentage") else {
            continue;
        };
        let Some(pct) = number_to_f64_strict(pct_val).filter(|v| (0.0..=100.0).contains(v)) else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["percentage".into()],
            };
        };
        let resets_at_unix = obj
            .get("nextResetTime")
            .and_then(Value::as_i64)
            .map(|ms| ms / 1000);
        limits.push(QuotaLimit {
            limit_id,
            limit_name: Some(limit_name),
            primary: Some(QuotaWindow {
                used_percent: pct.round().clamp(0.0, 100.0) as u8,
                window_duration_mins: duration_mins,
                resets_at_unix,
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        });
    }
    AdapterOutcome::Reading {
        quota: Some(parsed_quota(
            limits,
            "glm",
            "glm-api",
            "zai/quota-limit/v1",
            observed_at_utc,
        )),
        balance: None,
        changes: added_change(added),
        account_id: None,
    }
}

fn fetch_deepseek(
    origin: Option<SocketAddrV4>,
    key: &str,
    _observed_at_utc: String,
) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "api.deepseek.com",
        "/user/balance",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/user/balance") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    let mut added = BTreeSet::new();
    unknown_keys(&root, &["is_available", "balance_infos"], &mut added);
    let Some(infos) = root.get("balance_infos").and_then(Value::as_array) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["balance_infos".into()],
        };
    };
    let mut entries = Vec::new();
    for info in infos {
        let Some(obj) = info.as_object() else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["balance_infos".into()],
            };
        };
        unknown_keys(
            obj,
            &[
                "currency",
                "total_balance",
                "granted_balance",
                "topped_up_balance",
            ],
            &mut added,
        );
        let Some(currency) = obj
            .get("currency")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty() && s.len() <= 16)
        else {
            continue;
        };
        let Some(raw) = obj.get("total_balance") else {
            continue;
        };
        if raw.is_null() {
            continue;
        }
        let Some(amount) = raw.as_str().filter(|s| valid_decimal_string(s)) else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["total_balance".into()],
            };
        };
        entries.push(BalanceEntryInput {
            entry_key: format!("{}:total", currency.to_ascii_lowercase()),
            kind: "total".into(),
            unit: currency.to_owned(),
            amount: amount.trim().to_owned(),
        });
    }
    AdapterOutcome::Reading {
        quota: None,
        balance: Some(BalanceUpdate {
            replace: true,
            entries,
        }),
        changes: added_change(added),
        account_id: None,
    }
}

fn fetch_kimi(origin: Option<SocketAddrV4>, key: &str, _observed_at_utc: String) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "api.moonshot.ai",
        "/v1/users/me/balance",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/v1/users/me/balance") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    let code = root.get("code").and_then(Value::as_i64);
    let status = root.get("status").and_then(Value::as_bool);
    if code.is_some_and(|c| c != 0) || status == Some(false) {
        return AdapterOutcome::AuthRequired { changes: vec![] };
    }
    let mut added = BTreeSet::new();
    unknown_keys(&root, &["code", "data", "scode", "status"], &mut added);
    let Some(data) = root.get("data").and_then(Value::as_object) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["data".into()],
        };
    };
    unknown_keys(
        data,
        &["available_balance", "voucher_balance", "cash_balance"],
        &mut added,
    );
    let mut entries = Vec::new();
    if let Some(val) = data.get("available_balance")
        && !val.is_null()
    {
        let Some(num) = val.as_number() else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["available_balance".into()],
            };
        };
        let amount = num.to_string();
        if !valid_decimal_string(&amount) {
            return AdapterOutcome::SourceChanged {
                fields: vec!["available_balance".into()],
            };
        }
        entries.push(BalanceEntryInput {
            entry_key: "usd:available".into(),
            kind: "available".into(),
            unit: "USD".into(),
            amount,
        });
    }
    AdapterOutcome::Reading {
        quota: None,
        balance: Some(BalanceUpdate {
            replace: true,
            entries,
        }),
        changes: added_change(added),
        account_id: None,
    }
}

fn fetch_minimax(
    origin: Option<SocketAddrV4>,
    key: &str,
    observed_at_utc: String,
) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "api.minimax.io",
        "/v1/token_plan/remains",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/v1/token_plan/remains") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    if root
        .get("base_resp")
        .and_then(|b| b.get("status_code"))
        .and_then(Value::as_i64)
        == Some(1004)
    {
        return AdapterOutcome::AuthRequired { changes: vec![] };
    }
    let mut added = BTreeSet::new();
    let payload = if let Some(Value::Object(data)) = root.get("data") {
        unknown_keys(&root, &["base_resp", "data"], &mut added);
        unknown_keys(
            data,
            &["current_subscribe_title", "points_balance", "model_remains"],
            &mut added,
        );
        data
    } else {
        unknown_keys(
            &root,
            &[
                "base_resp",
                "current_subscribe_title",
                "points_balance",
                "model_remains",
            ],
            &mut added,
        );
        &root
    };
    let balance = if let Some(pts_val) = payload.get("points_balance") {
        let amount = if let Some(s) = pts_val.as_str() {
            s.trim().to_owned()
        } else if let Some(n) = pts_val.as_number() {
            n.to_string()
        } else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["points_balance".into()],
            };
        };
        if !valid_decimal_string(&amount) {
            return AdapterOutcome::SourceChanged {
                fields: vec!["points_balance".into()],
            };
        }
        Some(BalanceUpdate {
            replace: true,
            entries: vec![BalanceEntryInput {
                entry_key: "points:available".into(),
                kind: "available".into(),
                unit: "points".into(),
                amount,
            }],
        })
    } else {
        // AT-13: sparse response without points_balance keeps the previous balance intact.
        Some(BalanceUpdate {
            replace: false,
            entries: vec![],
        })
    };
    let Some(models) = payload.get("model_remains").and_then(Value::as_array) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["model_remains".into()],
        };
    };
    let mut limits = Vec::new();
    if let Some(model) = models.first().and_then(Value::as_object) {
        let mut primary = None;
        if let Some(val) = model.get("current_interval_remaining_percent") {
            let Some(rem) = number_or_str_to_f64(val).filter(|v| (0.0..=100.0).contains(v)) else {
                return AdapterOutcome::SourceChanged {
                    fields: vec!["current_interval_remaining_percent".into()],
                };
            };
            primary = Some(QuotaWindow {
                used_percent: (100.0 - rem).round().clamp(0.0, 100.0) as u8,
                window_duration_mins: Some(300),
                resets_at_unix: model
                    .get("end_time")
                    .and_then(Value::as_i64)
                    .map(|ms| ms / 1000),
            });
        }
        let mut secondary = None;
        if let Some(val) = model.get("current_weekly_remaining_percent") {
            let Some(rem) = number_or_str_to_f64(val).filter(|v| (0.0..=100.0).contains(v)) else {
                return AdapterOutcome::SourceChanged {
                    fields: vec!["current_weekly_remaining_percent".into()],
                };
            };
            secondary = Some(QuotaWindow {
                used_percent: (100.0 - rem).round().clamp(0.0, 100.0) as u8,
                window_duration_mins: Some(10_080),
                resets_at_unix: model
                    .get("weekly_end_time")
                    .and_then(Value::as_i64)
                    .map(|ms| ms / 1000),
            });
        }
        if primary.is_some() || secondary.is_some() {
            limits.push(QuotaLimit {
                limit_id: "minimax:token-plan".into(),
                limit_name: Some("Token Plan".into()),
                primary,
                secondary,
                reached_type: None,
                monthly_credit_limit: None,
                spend_control_reached: None,
            });
        }
    }
    AdapterOutcome::Reading {
        quota: Some(parsed_quota(
            limits,
            "minimax",
            "minimax-api",
            "minimax/token-plan-remains/v1",
            observed_at_utc,
        )),
        balance,
        changes: added_change(added),
        account_id: None,
    }
}

fn fetch_cline(origin: Option<SocketAddrV4>, key: &str, observed_at_utc: String) -> AdapterOutcome {
    let auth = format!("Bearer {key}");
    let resp = match send_declared(
        origin,
        "GET",
        "api.cline.bot",
        "/api/v1/users/me/plan/usage-limits",
        &[("Authorization", &auth)],
        None,
    ) {
        Ok(r) => r,
        Err(err) => return outcome_for_send_error(err),
    };
    if let Some(outcome) = check_http_status(&resp, "/api/v1/users/me/plan/usage-limits") {
        return outcome;
    }
    let Ok(Value::Object(root)) = serde_json::from_slice(&resp.body) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["body".into()],
        };
    };
    if root.get("success").and_then(Value::as_bool) == Some(false) {
        return AdapterOutcome::AuthRequired { changes: vec![] };
    }
    let mut added = BTreeSet::new();
    unknown_keys(&root, &["data", "success"], &mut added);
    let Some(data) = root.get("data").and_then(Value::as_object) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["data".into()],
        };
    };
    unknown_keys(data, &["limits"], &mut added);
    let Some(items) = data.get("limits").and_then(Value::as_array) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["limits".into()],
        };
    };
    let mut limits = Vec::new();
    for item in items {
        let Some(obj) = item.as_object() else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["limits".into()],
            };
        };
        let kind = obj.get("type").and_then(Value::as_str).unwrap_or("");
        let (limit_id, limit_name, duration_mins) = match kind {
            "five_hour" => ("cline:5h".into(), "Five-hour".into(), Some(300)),
            "weekly" => ("cline:weekly".into(), "Seven-day".into(), Some(10_080)),
            "monthly" => ("cline:monthly".into(), "Monthly".into(), None),
            _ => continue,
        };
        let Some(pct_val) = obj.get("percentUsed") else {
            continue;
        };
        let Some(pct) = number_to_f64_strict(pct_val).filter(|v| (0.0..=100.0).contains(v)) else {
            return AdapterOutcome::SourceChanged {
                fields: vec!["percentUsed".into()],
            };
        };
        let resets_at_unix = obj
            .get("resetsAt")
            .and_then(Value::as_str)
            .and_then(parse_rfc3339_unix);
        limits.push(QuotaLimit {
            limit_id,
            limit_name: Some(limit_name),
            primary: Some(QuotaWindow {
                used_percent: pct.round().clamp(0.0, 100.0) as u8,
                window_duration_mins: duration_mins,
                resets_at_unix,
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        });
    }
    AdapterOutcome::Reading {
        quota: Some(parsed_quota(
            limits,
            "cline",
            "cline-api",
            "cline/usage-limits/v1",
            observed_at_utc,
        )),
        balance: None,
        changes: added_change(added),
        account_id: None,
    }
}

// ---------------------------------------------------------------------------
// Provider CLI adapters: Antigravity (manual only, SC-049) and Kiro (interval)
// ---------------------------------------------------------------------------

const CLI_TIMEOUT: Duration = Duration::from_secs(15);

fn find_on_path(name: &str) -> Option<std::path::PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        if !dir.is_absolute() {
            continue;
        }
        let candidate = dir.join(name);
        if multi::is_executable_file(&candidate) {
            return Some(candidate);
        }
    }
    None
}

fn run_cli_capture(mut cmd: Command) -> Result<(i32, Vec<u8>, Vec<u8>), CommandError> {
    use std::sync::mpsc;
    use std::thread;
    use std::time::Instant;

    multi::configure_process_group(&mut cmd);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| CommandError::ProviderUnavailable)?;
    let stdout = child
        .stdout
        .take()
        .ok_or(CommandError::ProviderUnavailable)?;
    let stderr = child
        .stderr
        .take()
        .ok_or(CommandError::ProviderUnavailable)?;
    let (send, receive) = mpsc::sync_channel::<(bool, std::io::Result<Vec<u8>>)>(2);
    let spawn_reader =
        |is_stderr: bool,
         pipe: Box<dyn Read + Send>,
         tx: mpsc::SyncSender<(bool, std::io::Result<Vec<u8>>)>| {
            thread::Builder::new().spawn(move || {
                let mut bytes = Vec::new();
                let result = pipe.take(MAX_HTTP_BYTES as u64 + 1).read_to_end(&mut bytes);
                drop(tx.send((is_stderr, result.map(|_| bytes))));
            })
        };
    let result = (|| {
        spawn_reader(false, Box::new(stdout), send.clone())
            .map_err(|_| CommandError::ProviderUnavailable)?;
        spawn_reader(true, Box::new(stderr), send)
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let deadline = Instant::now() + CLI_TIMEOUT;
        let mut out = None;
        let mut err = None;
        while out.is_none() || err.is_none() {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(CommandError::ProviderQuotaTimedOut);
            }
            let (is_stderr, bytes_res) = receive
                .recv_timeout(remaining)
                .map_err(|_| CommandError::ProviderQuotaTimedOut)?;
            let bytes = bytes_res.map_err(|_| CommandError::ProviderUnavailable)?;
            if bytes.len() > MAX_HTTP_BYTES {
                return Err(CommandError::ProviderUnavailable);
            }
            if is_stderr {
                err = Some(bytes);
            } else {
                out = Some(bytes);
            }
        }
        loop {
            if let Some(status) = child
                .try_wait()
                .map_err(|_| CommandError::ProviderUnavailable)?
            {
                return Ok((
                    status.code().unwrap_or(1),
                    out.unwrap_or_default(),
                    err.unwrap_or_default(),
                ));
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(CommandError::ProviderQuotaTimedOut);
            }
            thread::sleep(remaining.min(Duration::from_millis(20)));
        }
    })();
    if result.is_err() {
        let _ = multi::stop_and_reap(child, None, false);
    }
    result
}

fn looks_like_auth_error(stdout: &[u8], stderr: &[u8]) -> bool {
    const INDICATORS: &[&str] = &[
        "unauthenticated",
        "unauthorized",
        "not authenticated",
        "not logged in",
        "please log in",
        "please sign in",
        "login required",
        "sign in required",
        "auth_required",
        "authentication required",
        "invalid api key",
        "invalid token",
        "token expired",
    ];
    [stdout, stderr].into_iter().any(|bytes| {
        let lower = String::from_utf8_lossy(bytes).to_ascii_lowercase();
        INDICATORS.iter().any(|needle| lower.contains(needle))
    })
}

pub(crate) fn fetch_antigravity_outcome(home: &Path, observed_at_utc: String) -> AdapterOutcome {
    let Some(exe) = find_on_path("agy") else {
        return AdapterOutcome::Transient;
    };
    let mut cmd = Command::new(exe);
    cmd.args(["-p", "/usage", "--output-format", "json"])
        .env("HOME", home)
        .env("ANTIGRAVITY_DATA_DIR", home);
    let Ok((code, stdout, stderr)) = run_cli_capture(cmd) else {
        return AdapterOutcome::Transient;
    };
    if code != 0 {
        return if looks_like_auth_error(&stdout, &stderr) {
            AdapterOutcome::AuthRequired { changes: vec![] }
        } else {
            AdapterOutcome::Transient
        };
    }
    let bytes = if !stdout.is_empty() { &stdout } else { &stderr };
    let Ok(Value::Object(root)) = serde_json::from_slice(bytes) else {
        return AdapterOutcome::SourceChanged {
            fields: vec!["stdout".into()],
        };
    };
    match root.get("status").and_then(Value::as_str) {
        Some("SUCCESS") => {}
        Some(
            "UNAUTHENTICATED" | "UNAUTHORIZED" | "AUTH_REQUIRED" | "LOGIN_REQUIRED"
            | "NOT_LOGGED_IN",
        ) => {
            return AdapterOutcome::AuthRequired { changes: vec![] };
        }
        Some("RATE_LIMITED" | "RESOURCE_EXHAUSTED") => {
            return AdapterOutcome::RateLimited {
                retry_after_seconds: 60,
            };
        }
        _ => {
            return if looks_like_auth_error(&stdout, &stderr) {
                AdapterOutcome::AuthRequired { changes: vec![] }
            } else {
                AdapterOutcome::Transient
            };
        }
    }
    let mut added = BTreeSet::new();
    unknown_keys(
        &root,
        &[
            "conversation_id",
            "status",
            "response",
            "duration_seconds",
            "num_turns",
            "usage",
            "command",
        ],
        &mut added,
    );
    // Validate remaining_fraction strictly before delegating to parse_agy_usage_json.
    if let Some(groups) = root
        .get("command")
        .and_then(|c| c.get("data"))
        .and_then(|d| d.get("groups"))
        .and_then(Value::as_array)
    {
        for group in groups {
            if let Some(buckets) = group.get("buckets").and_then(Value::as_array) {
                for bucket in buckets {
                    if let Some(frac) = bucket.get("remaining_fraction")
                        && !frac.is_null()
                        && number_to_f64_strict(frac)
                            .filter(|v| (0.0..=1.0).contains(v))
                            .is_none()
                    {
                        return AdapterOutcome::SourceChanged {
                            fields: vec!["remaining_fraction".into()],
                        };
                    }
                }
            }
        }
    }
    match multi::parse_agy_usage_json(bytes, observed_at_utc) {
        Ok(quota) => AdapterOutcome::Reading {
            quota: Some(quota),
            balance: None,
            changes: added_change(added),
            account_id: None,
        },
        Err(CommandError::ProviderAuthenticationRequired) => {
            AdapterOutcome::AuthRequired { changes: vec![] }
        }
        Err(_) => AdapterOutcome::SourceChanged {
            fields: vec!["command".into()],
        },
    }
}

pub(crate) fn fetch_kiro_outcome(home: &Path, observed_at_utc: String) -> AdapterOutcome {
    let Some(exe) = find_on_path("kiro-cli") else {
        return AdapterOutcome::Transient;
    };
    let mut cmd = Command::new(exe);
    cmd.args(["chat", "--no-interactive", "/usage", "--v2"])
        .env("HOME", home);
    let Ok((code, stdout, stderr)) = run_cli_capture(cmd) else {
        return AdapterOutcome::Transient;
    };
    let bytes = if !stdout.is_empty() { &stdout } else { &stderr };
    let text = String::from_utf8_lossy(bytes);
    if code != 0 {
        let stderr_text = String::from_utf8_lossy(&stderr);
        if text.contains("unexpected argument '--v2'")
            || text.contains("unknown argument '--v2'")
            || stderr_text.contains("unexpected argument '--v2'")
            || stderr_text.contains("unknown argument '--v2'")
        {
            return AdapterOutcome::MissingMethod {
                field: "--v2".into(),
            };
        }
        return if looks_like_auth_error(&stdout, &stderr) {
            AdapterOutcome::AuthRequired { changes: vec![] }
        } else {
            AdapterOutcome::Transient
        };
    }
    let mut has_header = false;
    let mut has_managed = false;
    let mut reset_unix = None;
    let mut used_percent: Option<u8> = None;
    let mut extra_line = false;
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("Estimated Usage |") {
            has_header = true;
            if let Some(pos) = line.find("resets on ") {
                let date_part = line[pos + "resets on ".len()..]
                    .split_whitespace()
                    .next()
                    .unwrap_or("");
                reset_unix = parse_utc_date_unix(date_part);
            }
            continue;
        }
        if line.starts_with("Plan:") || line.contains("managed by admin") {
            has_managed = true;
            continue;
        }
        if line.starts_with("Credits (") {
            continue;
        }
        if let Some(pct) = parse_kiro_percent_line(line) {
            used_percent = Some(pct);
            continue;
        }
        // Record presence of an extra line without storing its text (AT-59 canary safety).
        extra_line = true;
    }
    if !has_header && !has_managed {
        return AdapterOutcome::SourceChanged {
            fields: vec!["output_format".into()],
        };
    }
    let mut limits = Vec::new();
    if let Some(pct) = used_percent {
        limits.push(QuotaLimit {
            limit_id: "kiro:monthly".into(),
            limit_name: Some("Monthly".into()),
            primary: Some(QuotaWindow {
                used_percent: pct,
                window_duration_mins: None,
                resets_at_unix: reset_unix,
            }),
            secondary: None,
            reached_type: None,
            monthly_credit_limit: None,
            spend_control_reached: None,
        });
    }
    let changes = if extra_line && !has_managed {
        vec![ChangeRecord {
            kind: "added_field",
            fields: vec!["extra_line".into()],
        }]
    } else {
        vec![]
    };
    AdapterOutcome::Reading {
        quota: Some(parsed_quota(
            limits,
            "kiro",
            "kiro-cli",
            "kiro-cli/usage-v2/text/v1",
            observed_at_utc,
        )),
        balance: None,
        changes,
        account_id: None,
    }
}

fn parse_kiro_percent_line(line: &str) -> Option<u8> {
    let last = line.split_whitespace().last()?;
    let digits = last.strip_suffix('%')?;
    let val = digits.parse::<u8>().ok()?;
    (val <= 100 && line.contains('█')).then_some(val)
}
