//! Minimal HTTPS transport for declared provider adapter endpoints (OU-SRC-009, AT-37).
//! TLS 1.2+ only, no redirects, no cookies, strict host validation, bounded body and timeout.

use std::io::Read;
use std::time::Duration;

const MAX_RESPONSE_BYTES: usize = 256 * 1024;
const TIMEOUT: Duration = Duration::from_secs(15);
pub const USER_AGENT: &str = concat!("OpenUsage/", env!("CARGO_PKG_VERSION"));

#[derive(Debug)]
pub struct AdapterHttpResponse {
    pub status: u16,
    pub retry_after_seconds: Option<u64>,
    pub body: Vec<u8>,
}

#[derive(Debug)]
pub enum AdapterHttpError {
    InvalidTarget,
    Transport,
    TooLarge,
}

fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host.contains('.')
        && !host.starts_with('.')
        && !host.ends_with('.')
        && !matches!(host, "localhost" | "127.0.0.1")
        && host
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

pub fn parse_retry_after(value: &str) -> Option<u64> {
    let trimmed = value.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    trimmed.parse::<u64>().ok().map(|s| s.min(604_800))
}

pub fn send(
    method: &str,
    host: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&[u8]>,
) -> Result<AdapterHttpResponse, AdapterHttpError> {
    if !matches!(method, "GET" | "POST")
        || !valid_host(host)
        || !path.starts_with('/')
        || path.contains(['\r', '\n', ' '])
    {
        return Err(AdapterHttpError::InvalidTarget);
    }
    let url = format!("https://{host}{path}");
    let client = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .tls_backend_native()
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .user_agent(USER_AGENT)
        .timeout(TIMEOUT)
        .connect_timeout(TIMEOUT)
        .build()
        .map_err(|_| AdapterHttpError::Transport)?;
    let mut request = match method {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        _ => return Err(AdapterHttpError::InvalidTarget),
    };
    request = request.header(reqwest::header::ACCEPT, "application/json");
    for (name, value) in headers {
        if name.eq_ignore_ascii_case("cookie")
            || name.eq_ignore_ascii_case("host")
            || name.eq_ignore_ascii_case("editor-version")
        {
            return Err(AdapterHttpError::InvalidTarget);
        }
        request = request.header(*name, *value);
    }
    if let Some(payload) = body {
        request = request.body(payload.to_vec());
    }
    let mut response = request.send().map_err(|_| AdapterHttpError::Transport)?;
    let status = response.status().as_u16();
    let retry_after_seconds = response
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(parse_retry_after);
    let mut buf = Vec::new();
    response
        .by_ref()
        .take((MAX_RESPONSE_BYTES + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|_| AdapterHttpError::Transport)?;
    if buf.len() > MAX_RESPONSE_BYTES {
        return Err(AdapterHttpError::TooLarge);
    }
    Ok(AdapterHttpResponse {
        status,
        retry_after_seconds,
        body: buf,
    })
}
