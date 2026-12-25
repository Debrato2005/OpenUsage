//! Native HTTPS client for the private sync service. Call it only after explicit consent.

mod transport;
mod wire;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use openusage_storage::private_sync::{DeviceSnapshotKey, SealedSnapshot};
use reqwest::{Method, StatusCode, Url, blocking::Client};
use serde::Serialize;
use std::{fmt, num::NonZeroU64};
use uuid::Uuid;
use zeroize::Zeroizing;

use transport::{Payload, client_builder, parse_origin, secret_json};
pub use wire::{
    BrowserInfo, DesktopInfo, DesktopState, PartReceipt, RefreshClaim, SnapshotReceipt,
};
use wire::{DesktopList, EnrollmentReply, LinkReply, ServiceToken, github_token, valid_id};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Error {
    InvalidOrigin,
    InvalidRequest,
    Transport,
    Timeout,
    RedirectRefused,
    ResponseTooLarge,
    UnexpectedResponse,
    NotAuthorized,
    GithubRefused,
    RateLimited,
    TooManyDesktops,
    WrongEpoch,
    RevisionConflict,
    MultipartUnsupported,
    ServiceUnavailable,
    Refused,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidOrigin => "The private sync origin is invalid.",
            Self::InvalidRequest => "The private sync request is invalid.",
            Self::Transport => "The secure request failed.",
            Self::Timeout => "The request exceeded its time limit.",
            Self::RedirectRefused => "The service returned a redirect.",
            Self::ResponseTooLarge => "The private sync response exceeds 4 KiB.",
            Self::UnexpectedResponse => "The service response does not match the contract.",
            Self::NotAuthorized => "The service refused this desktop credential.",
            Self::GithubRefused => "GitHub refused authorization.",
            Self::RateLimited => "The service rate limit was reached.",
            Self::TooManyDesktops => "The account reached the desktop limit.",
            Self::WrongEpoch => "This desktop needs a new sync key.",
            Self::RevisionConflict => "The service has a conflicting snapshot revision.",
            Self::MultipartUnsupported => {
                "The private sync service does not support multipart snapshots."
            }
            Self::ServiceUnavailable => "The private sync service is unavailable.",
            Self::Refused => "The service refused the request.",
        })
    }
}

impl std::error::Error for Error {}

/// Keep this value in native code and save it only in the encrypted workspace database.
pub struct DesktopCredential {
    origin: Url,
    device_id: Uuid,
    token: ServiceToken,
}

impl fmt::Debug for DesktopCredential {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DesktopCredential([redacted])")
    }
}

impl DesktopCredential {
    pub fn restore(origin: &str, device_id: Uuid, token: Zeroizing<String>) -> Result<Self, Error> {
        if !valid_id(device_id) {
            return Err(Error::InvalidRequest);
        }
        Ok(Self {
            origin: parse_origin(origin)?,
            device_id,
            token: ServiceToken::new(token).ok_or(Error::InvalidRequest)?,
        })
    }

    pub fn origin(&self) -> &str {
        self.origin.as_str()
    }

    pub fn device_id(&self) -> Uuid {
        self.device_id
    }

    pub fn token_for_storage(&self) -> &str {
        self.token.as_str()
    }
}

pub struct Enrollment {
    pub credential: DesktopCredential,
    pub key_epoch: NonZeroU64,
}

/// Only the native QR and clipboard actions need the fragment text.
pub struct BrowserLink {
    url: Zeroizing<String>,
    pub expires_at_ms: u64,
}

impl fmt::Debug for BrowserLink {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("BrowserLink([redacted])")
    }
}

impl BrowserLink {
    pub fn url_for_qr_or_clipboard(&self) -> &str {
        &self.url
    }
}

fn is_mode_0700(meta: &std::fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o7777 == 0o700
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        false
    }
}

/// The app must run these blocking calls on an owned background worker.
pub struct PrivateSyncClient {
    origin: Url,
    client: Client,
}

impl PrivateSyncClient {
    pub fn from_build_config() -> Result<Option<Self>, Error> {
        if let Some(client) = Self::native_fixture_from_env()? {
            return Ok(Some(client));
        }
        option_env!("OPENUSAGE_WEB_ORIGIN")
            .filter(|origin| !origin.is_empty())
            .map(Self::configured)
            .transpose()
    }

    fn native_fixture_from_env() -> Result<Option<Self>, Error> {
        if !cfg!(all(feature = "native-test", target_os = "linux")) {
            return Ok(None);
        }
        let Some(origin) = std::env::var_os("OPENUSAGE_NATIVE_WEB_ORIGIN") else {
            return Ok(None);
        };
        let text = origin.to_str().ok_or(Error::InvalidOrigin)?;
        let url = parse_origin(text)?;
        let is_loopback = matches!(
            url.host_str(),
            Some("127.0.0.1") | Some("[::1]") | Some("localhost")
        );
        if !is_loopback {
            return Err(Error::InvalidOrigin);
        }
        let root = std::env::var_os("OPENUSAGE_PRIVATE_KEYRING_FIXTURE")
            .map(std::path::PathBuf::from)
            .ok_or(Error::InvalidOrigin)?;
        let root_meta = std::fs::symlink_metadata(&root).map_err(|_| Error::InvalidOrigin)?;
        if !root.is_absolute()
            || root.canonicalize().map_err(|_| Error::InvalidOrigin)? != root
            || !root_meta.is_dir()
            || !is_mode_0700(&root_meta)
        {
            return Err(Error::InvalidOrigin);
        }
        let certificate_path = root.join("board-ca.pem");
        if certificate_path
            .canonicalize()
            .map_err(|_| Error::InvalidOrigin)?
            != certificate_path
            || !std::fs::symlink_metadata(&certificate_path)
                .map_err(|_| Error::InvalidOrigin)?
                .is_file()
        {
            return Err(Error::InvalidOrigin);
        }
        let certificate = std::fs::read(certificate_path).map_err(|_| Error::InvalidOrigin)?;
        let cert =
            reqwest::tls::Certificate::from_pem(&certificate).map_err(|_| Error::InvalidOrigin)?;
        let client = transport::client_builder()
            .add_root_certificate(cert)
            .build()
            .map_err(|_| Error::Transport)?;
        Ok(Some(Self {
            origin: url,
            client,
        }))
    }

    fn configured(origin: &str) -> Result<Self, Error> {
        Ok(Self {
            origin: parse_origin(origin)?,
            client: client_builder().build().map_err(|_| Error::Transport)?,
        })
    }

    pub fn origin(&self) -> &str {
        self.origin.as_str()
    }

    pub fn enroll(&self, token: Zeroizing<String>) -> Result<Enrollment, Error> {
        if !github_token(&token) {
            return Err(Error::InvalidRequest);
        }
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Request<'a> {
            github_token: &'a str,
        }
        let body = secret_json(&Request {
            github_token: &token,
        })?;
        drop(token);
        let reply: EnrollmentReply = self.json(
            Method::POST,
            "api/desktops",
            None,
            Some(Payload::Json(body)),
            StatusCode::CREATED,
        )?;
        if reply.key_epoch.get() != 1 {
            return Err(Error::UnexpectedResponse);
        }
        Ok(Enrollment {
            credential: DesktopCredential {
                origin: self.origin.clone(),
                device_id: reply.desktop_id,
                token: reply.token,
            },
            key_epoch: reply.key_epoch,
        })
    }

    pub fn list_desktops(&self, credential: &DesktopCredential) -> Result<Vec<DesktopInfo>, Error> {
        let reply: DesktopList = self.json(
            Method::GET,
            "api/desktops",
            Some(credential),
            None,
            StatusCode::OK,
        )?;
        reply.validate(credential.device_id)?;
        Ok(reply.desktops)
    }

    pub fn desktop_state(&self, credential: &DesktopCredential) -> Result<DesktopState, Error> {
        let state: DesktopState = self.json_with_open_browsers_cap(
            Method::GET,
            &format!("api/desktops/{}/state", credential.device_id),
            Some(credential),
            None,
            StatusCode::OK,
            true,
        )?;
        state.validate()?;
        Ok(state)
    }

    pub fn issue_browser_link(
        &self,
        credential: &DesktopCredential,
        key: &DeviceSnapshotKey,
    ) -> Result<BrowserLink, Error> {
        if key.device_id() != credential.device_id {
            return Err(Error::InvalidRequest);
        }
        let (epoch, key_bytes) = key.browser_link_key();
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Request {
            desktop_id: String,
            key_epoch: String,
        }
        let body = secret_json(&Request {
            desktop_id: credential.device_id.to_string(),
            key_epoch: epoch.to_string(),
        })?;
        let reply: LinkReply = self.json(
            Method::POST,
            "api/links",
            Some(credential),
            Some(Payload::Json(body)),
            StatusCode::CREATED,
        )?;
        if reply.code.account() != credential.token.account()
            || reply.code.as_str() == credential.token.as_str()
        {
            return Err(Error::UnexpectedResponse);
        }
        let encoded_key = Zeroizing::new(URL_SAFE_NO_PAD.encode(key_bytes));
        let url = Zeroizing::new(format!(
            "{}link#ou1.{}.{epoch}.{}.{}",
            self.origin,
            credential.device_id,
            encoded_key.as_str(),
            reply.code.as_str(),
        ));
        Ok(BrowserLink {
            url,
            expires_at_ms: reply.expires_at_ms,
        })
    }

    /// The caller retains the same sealed bytes until the service accepts the revision.
    pub fn upload(
        &self,
        credential: &DesktopCredential,
        packet: &SealedSnapshot,
    ) -> Result<SnapshotReceipt, Error> {
        if packet.device_id() != credential.device_id {
            return Err(Error::InvalidRequest);
        }
        let receipt: SnapshotReceipt = self.json(
            Method::PUT,
            &format!("api/desktops/{}/snapshot", credential.device_id),
            Some(credential),
            Some(Payload::Packet(packet.as_bytes())),
            StatusCode::OK,
        )?;
        if receipt.revision.get() != packet.revision() {
            return Err(Error::UnexpectedResponse);
        }
        Ok(receipt)
    }

    /// Uploads one part of a v2 multipart snapshot (SRS §17). Accepts 200 or 202 and maps 404 to
    /// `Error::MultipartUnsupported` so callers never silently fall back to shortened v1.
    pub fn upload_part(
        &self,
        credential: &DesktopCredential,
        revision: u64,
        part_index: u16,
        part_count: u16,
        bytes: &[u8],
    ) -> Result<PartReceipt, Error> {
        if revision == 0 || !(2..=16).contains(&part_count) || part_index >= part_count {
            return Err(Error::InvalidRequest);
        }
        let response = self.send(
            Method::PUT,
            &format!(
                "api/desktops/{}/snapshot/parts/{part_index}",
                credential.device_id
            ),
            Some(credential),
            Some(Payload::Packet(bytes)),
            false,
        )?;
        match response.status() {
            StatusCode::OK | StatusCode::ACCEPTED => {
                let receipt: PartReceipt = transport::parse_json(response)?;
                if receipt.revision.get() != revision
                    || receipt.part_index != part_index
                    || receipt.part_count != part_count
                {
                    return Err(Error::UnexpectedResponse);
                }
                Ok(receipt)
            }
            StatusCode::NOT_FOUND => Err(Error::MultipartUnsupported),
            _ => Err(transport::refusal(response)),
        }
    }

    /// Aborts any staged multipart upload for this desktop without touching committed state.
    pub fn abort_multipart(&self, credential: &DesktopCredential) -> Result<(), Error> {
        self.delete(
            credential,
            &format!("api/desktops/{}/snapshot/parts", credential.device_id),
        )
    }

    /// Takes a pending website refresh request (OU-SYNC-017). A request is returned once.
    pub fn take_refresh_request(&self, credential: &DesktopCredential) -> Result<bool, Error> {
        self.take_refresh_claim(credential)
            .map(|claim| claim.requested)
    }

    /// Takes a pending refresh request and optional live open-browser count (OU-SYNC-017, OU-SYNC-021).
    pub fn take_refresh_claim(
        &self,
        credential: &DesktopCredential,
    ) -> Result<RefreshClaim, Error> {
        let reply: RefreshClaim = self.json_with_open_browsers_cap(
            Method::POST,
            &format!("api/desktops/{}/refresh/claim", credential.device_id),
            Some(credential),
            None,
            StatusCode::OK,
            true,
        )?;
        reply.validate()?;
        Ok(reply)
    }

    /// Tells the website whether the claimed refresh ran or was deferred.
    pub fn report_refresh(&self, credential: &DesktopCredential, ran: bool) -> Result<(), Error> {
        #[derive(Serialize)]
        struct Request {
            ran: bool,
        }
        let body = secret_json(&Request { ran })?;
        self.empty(
            Method::POST,
            &format!("api/desktops/{}/refresh/result", credential.device_id),
            credential,
            Some(Payload::Json(body)),
        )
    }

    pub fn revoke_browser(&self, credential: &DesktopCredential, id: Uuid) -> Result<(), Error> {
        if !valid_id(id) {
            return Err(Error::InvalidRequest);
        }
        self.delete(
            credential,
            &format!("api/desktops/{}/browsers/{id}", credential.device_id),
        )
    }

    pub fn revoke_desktop(&self, credential: &DesktopCredential, id: Uuid) -> Result<(), Error> {
        if !valid_id(id) {
            return Err(Error::InvalidRequest);
        }
        self.delete(credential, &format!("api/desktops/{id}"))
    }

    pub fn delete_account(&self, credential: &DesktopCredential) -> Result<(), Error> {
        self.delete(credential, "api/account")
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests;
