use crate::{DesktopCredential, Error, PrivateSyncClient, wire::Secret};
use reqwest::{
    Method, StatusCode, Url,
    blocking::{Body, Client, ClientBuilder, Response},
    header,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    io::{Cursor, Read},
    time::Duration,
};
use zeroize::Zeroizing;

const MAX_RESPONSE: usize = 4096;
const OPEN_BROWSERS_HEADER: &str = "x-openusage-sync-caps";
const OPEN_BROWSERS_VALUE: &str = "open-browsers";

pub(crate) fn parse_origin(text: &str) -> Result<Url, Error> {
    let url = Url::parse(text).map_err(|_| Error::InvalidOrigin)?;
    let canonical = url.origin().ascii_serialization();
    if url.scheme() != "https" || (text != canonical && text.strip_suffix('/') != Some(&canonical))
    {
        return Err(Error::InvalidOrigin);
    }
    Ok(url)
}

pub(crate) fn client_builder() -> ClientBuilder {
    Client::builder()
        .tls_backend_native()
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .no_gzip()
        .no_brotli()
        .no_zstd()
        .no_deflate()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .pool_max_idle_per_host(2)
        .pool_idle_timeout(Duration::from_secs(60))
}

pub(crate) enum Payload<'a> {
    Json(Zeroizing<Vec<u8>>),
    Packet(&'a [u8]),
}

pub(crate) fn secret_json(value: &impl Serialize) -> Result<Zeroizing<Vec<u8>>, Error> {
    let mut body = Zeroizing::new(Vec::with_capacity(320));
    serde_json::to_writer(&mut *body, value).map_err(|_| Error::InvalidRequest)?;
    Ok(body)
}

impl PrivateSyncClient {
    pub(crate) fn json<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        credential: Option<&DesktopCredential>,
        body: Option<Payload<'_>>,
        status: StatusCode,
    ) -> Result<T, Error> {
        self.json_with_open_browsers_cap(method, path, credential, body, status, false)
    }

    pub(crate) fn json_with_open_browsers_cap<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        credential: Option<&DesktopCredential>,
        body: Option<Payload<'_>>,
        status: StatusCode,
        open_browsers_cap: bool,
    ) -> Result<T, Error> {
        let response = self.send(method, path, credential, body, open_browsers_cap)?;
        if response.status() != status {
            return Err(refusal(response));
        }
        parse_json(response)
    }

    pub(crate) fn delete(&self, credential: &DesktopCredential, path: &str) -> Result<(), Error> {
        self.empty(Method::DELETE, path, credential, None)
    }

    pub(crate) fn empty(
        &self,
        method: Method,
        path: &str,
        credential: &DesktopCredential,
        body: Option<Payload<'_>>,
    ) -> Result<(), Error> {
        let response = self.send(method, path, Some(credential), body, false)?;
        if response.status() == StatusCode::NO_CONTENT {
            Ok(())
        } else {
            Err(refusal(response))
        }
    }

    pub(crate) fn send(
        &self,
        method: Method,
        path: &str,
        credential: Option<&DesktopCredential>,
        body: Option<Payload<'_>>,
        open_browsers_cap: bool,
    ) -> Result<Response, Error> {
        let url = self.origin.join(path).map_err(|_| Error::InvalidOrigin)?;
        if url.origin() != self.origin.origin() || url.query().is_some() || url.fragment().is_some()
        {
            return Err(Error::InvalidOrigin);
        }
        let mut request = self
            .client
            .request(method, url)
            .header(header::ACCEPT, "application/json")
            .header(header::ACCEPT_ENCODING, "identity")
            .header(header::USER_AGENT, "OpenUsage-Private-Sync-Client");
        if open_browsers_cap {
            request = request.header(OPEN_BROWSERS_HEADER, OPEN_BROWSERS_VALUE);
        }
        if let Some(credential) = credential {
            if credential.origin != self.origin {
                return Err(Error::InvalidOrigin);
            }
            let authorization = Zeroizing::new(format!("Bearer {}", credential.token.as_str()));
            let mut value =
                header::HeaderValue::from_str(&authorization).map_err(|_| Error::InvalidRequest)?;
            value.set_sensitive(true);
            request = request.header(header::AUTHORIZATION, value);
        }
        request = match body {
            Some(Payload::Json(bytes)) => {
                let length = bytes.len() as u64;
                request
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::sized(Cursor::new(bytes), length))
            }
            Some(Payload::Packet(bytes)) => request
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .body(bytes.to_vec()),
            None => request,
        };
        let response = request.send().map_err(|error| {
            if error.is_timeout() {
                Error::Timeout
            } else {
                Error::Transport
            }
        })?;
        if response.status().is_redirection() {
            return Err(Error::RedirectRefused);
        }
        Ok(response)
    }
}

pub(crate) fn parse_json<T: DeserializeOwned>(response: Response) -> Result<T, Error> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE as u64)
    {
        return Err(Error::ResponseTooLarge);
    }
    if response.headers().contains_key(header::CONTENT_ENCODING)
        || !response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next())
            .is_some_and(|value| value.trim().eq_ignore_ascii_case("application/json"))
    {
        return Err(Error::UnexpectedResponse);
    }
    let mut bytes = Zeroizing::new(Vec::with_capacity(MAX_RESPONSE + 1));
    response
        .take((MAX_RESPONSE + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::TimedOut
                || error
                    .get_ref()
                    .and_then(|cause| cause.downcast_ref::<reqwest::Error>())
                    .is_some_and(reqwest::Error::is_timeout)
            {
                Error::Timeout
            } else {
                Error::Transport
            }
        })?;
    if bytes.len() > MAX_RESPONSE {
        return Err(Error::ResponseTooLarge);
    }
    if bytes.iter().find(|byte| !byte.is_ascii_whitespace()) != Some(&b'{') {
        return Err(Error::UnexpectedResponse);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::UnexpectedResponse)
}

pub(crate) fn refusal(response: Response) -> Error {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Failure {
        error: Secret,
    }

    let status = response.status().as_u16();
    let failure: Failure = match parse_json(response) {
        Ok(failure) => failure,
        Err(error) => return error,
    };
    match (status, failure.error.0.as_str()) {
        (401, "not_authorized") => Error::NotAuthorized,
        (401, "github_refused") => Error::GithubRefused,
        (429, "rate_limited") => Error::RateLimited,
        (409, "too_many_desktops") => Error::TooManyDesktops,
        (409, "wrong_epoch") => Error::WrongEpoch,
        (409, "revision_conflict") => Error::RevisionConflict,
        (503, "unavailable" | "github_unavailable") => Error::ServiceUnavailable,
        (400, "invalid_request" | "invalid_json" | "invalid_snapshot")
        | (403, "wrong_origin")
        | (404, "not_found")
        | (413, "too_large")
        | (415, "unsupported_type") => Error::Refused,
        _ => Error::UnexpectedResponse,
    }
}
