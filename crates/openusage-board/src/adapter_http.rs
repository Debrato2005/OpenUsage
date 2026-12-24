//! Minimal HTTPS transport for declared provider adapter endpoints (OU-SRC-009, AT-37).
//! TLS 1.2+ only, no redirects, no cookies, strict host validation, bounded body and timeout.

use std::io::{Read, Write};
use std::time::Duration;

const MAX_RESPONSE_BYTES: usize = 256 * 1024;
const TIMEOUT: Duration = Duration::from_secs(15);
const DOWNLOAD_CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_DOWNLOAD_REDIRECTS: usize = 5;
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

fn validate_download_url(
    raw: &str,
    allowed_hosts: &[&str],
    loopback_port: Option<u16>,
) -> Result<reqwest::Url, AdapterHttpError> {
    let url = reqwest::Url::parse(raw).map_err(|_| AdapterHttpError::InvalidTarget)?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AdapterHttpError::InvalidTarget);
    }
    if let Some(port) = loopback_port {
        if url.scheme() != "http" || url.host_str() != Some("127.0.0.1") || url.port() != Some(port)
        {
            return Err(AdapterHttpError::InvalidTarget);
        }
        return Ok(url);
    }
    if url.scheme() != "https" || url.port().is_some_and(|p| p != 443) {
        return Err(AdapterHttpError::InvalidTarget);
    }
    let host = url.host_str().ok_or(AdapterHttpError::InvalidTarget)?;
    if !allowed_hosts
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(host))
    {
        return Err(AdapterHttpError::InvalidTarget);
    }
    Ok(url)
}

/// Downloads a pinned release archive up to `max_bytes`, following verified redirects only.
/// Production allows HTTPS to `allowed_hosts`; `allow_loopback_http` restricts all hops to the
/// initial `http://127.0.0.1:<port>` origin.
pub fn download_archive(
    initial_url: &str,
    allowed_hosts: &[&str],
    allow_loopback_http: bool,
    max_bytes: u64,
    dest: &mut impl Write,
) -> Result<u64, AdapterHttpError> {
    let loopback_port = if allow_loopback_http {
        let parsed =
            reqwest::Url::parse(initial_url).map_err(|_| AdapterHttpError::InvalidTarget)?;
        if parsed.scheme() != "http" || parsed.host_str() != Some("127.0.0.1") {
            return Err(AdapterHttpError::InvalidTarget);
        }
        let port = parsed
            .port()
            .filter(|&p| p != 0)
            .ok_or(AdapterHttpError::InvalidTarget)?;
        Some(port)
    } else {
        None
    };

    let mut current = validate_download_url(initial_url, allowed_hosts, loopback_port)?;
    let mut builder = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .tls_backend_native()
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .user_agent(USER_AGENT)
        .connect_timeout(DOWNLOAD_CONNECT_TIMEOUT);
    if loopback_port.is_some() {
        builder = builder.no_proxy();
    }
    let client = builder.build().map_err(|_| AdapterHttpError::Transport)?;

    for _ in 0..=MAX_DOWNLOAD_REDIRECTS {
        let mut response = client
            .get(current.clone())
            .send()
            .map_err(|_| AdapterHttpError::Transport)?;
        let status = response.status().as_u16();
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or(AdapterHttpError::InvalidTarget)?;
            let next = current
                .join(location)
                .map_err(|_| AdapterHttpError::InvalidTarget)?;
            current = validate_download_url(next.as_str(), allowed_hosts, loopback_port)?;
            continue;
        }
        if status != 200 {
            return Err(AdapterHttpError::Transport);
        }
        let expected_len = response
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok());
        if expected_len.is_some_and(|len| len > max_bytes) {
            return Err(AdapterHttpError::TooLarge);
        }
        let mut total: u64 = 0;
        let mut buf = [0_u8; 64 * 1024];
        loop {
            let n = response
                .read(&mut buf)
                .map_err(|_| AdapterHttpError::Transport)?;
            if n == 0 {
                break;
            }
            total = total
                .checked_add(n as u64)
                .ok_or(AdapterHttpError::TooLarge)?;
            if total > max_bytes {
                return Err(AdapterHttpError::TooLarge);
            }
            dest.write_all(&buf[..n])
                .map_err(|_| AdapterHttpError::Transport)?;
        }
        if expected_len.is_some_and(|len| total != len) {
            return Err(AdapterHttpError::Transport);
        }
        return Ok(total);
    }
    Err(AdapterHttpError::InvalidTarget)
}
