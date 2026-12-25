use crate::Error;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use openusage_storage::private_sync::REFRESH_PROOF_LENGTH;
use serde::{Deserialize, Deserializer, de::Error as _};
use std::{collections::BTreeSet, num::NonZeroU64};
use uuid::{Uuid, Variant};
use zeroize::Zeroizing;

const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub(crate) fn github_token(value: &str) -> bool {
    value.strip_prefix("gho_").is_some_and(|secret| {
        (20..=251).contains(&secret.len())
            && secret
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_')
    })
}

pub(crate) struct Secret(pub Zeroizing<String>);

impl<'de> Deserialize<'de> for Secret {
    fn deserialize<D: Deserializer<'de>>(decoder: D) -> Result<Self, D::Error> {
        String::deserialize(decoder).map(|value| Self(Zeroizing::new(value)))
    }
}

pub(crate) struct ServiceToken {
    raw: Zeroizing<String>,
    account: u64,
}

impl ServiceToken {
    pub(crate) fn new(raw: Zeroizing<String>) -> Option<Self> {
        let (account_text, encoded) = raw.strip_prefix("ou1.")?.split_once('.')?;
        let account = account_text.parse::<u64>().ok()?;
        if !(1..=MAX_SAFE_INTEGER).contains(&account)
            || account.to_string() != account_text
            || encoded.len() != 43
        {
            return None;
        }
        let mut bytes = Zeroizing::new([0; 33]);
        if URL_SAFE_NO_PAD.decode_slice(encoded, &mut *bytes).ok()? != 32 {
            return None;
        }
        Some(Self { raw, account })
    }

    pub(crate) fn as_str(&self) -> &str {
        &self.raw
    }

    pub(crate) fn account(&self) -> u64 {
        self.account
    }
}

impl<'de> Deserialize<'de> for ServiceToken {
    fn deserialize<D: Deserializer<'de>>(decoder: D) -> Result<Self, D::Error> {
        Self::new(Secret::deserialize(decoder)?.0)
            .ok_or_else(|| D::Error::custom("invalid service token"))
    }
}

pub(crate) fn valid_id(id: Uuid) -> bool {
    id.get_version_num() == 4 && id.get_variant() == Variant::RFC4122
}

fn id<'de, D: Deserializer<'de>>(decoder: D) -> Result<Uuid, D::Error> {
    let text = String::deserialize(decoder)?;
    Uuid::parse_str(&text)
        .ok()
        .filter(|id| valid_id(*id) && id.to_string() == text)
        .ok_or_else(|| D::Error::custom("invalid sync ID"))
}

fn counter<'de, D: Deserializer<'de>>(decoder: D) -> Result<NonZeroU64, D::Error> {
    let text = String::deserialize(decoder)?;
    text.parse::<NonZeroU64>()
        .ok()
        .filter(|counter| counter.to_string() == text)
        .ok_or_else(|| D::Error::custom("invalid sync counter"))
}

fn millis<'de, D: Deserializer<'de>>(decoder: D) -> Result<u64, D::Error> {
    let value = u64::deserialize(decoder)?;
    if (1..=MAX_SAFE_INTEGER).contains(&value) {
        Ok(value)
    } else {
        Err(D::Error::custom("invalid sync timestamp"))
    }
}

fn proof<'de, D: Deserializer<'de>>(
    decoder: D,
) -> Result<Option<[u8; REFRESH_PROOF_LENGTH]>, D::Error> {
    URL_SAFE_NO_PAD
        .decode(String::deserialize(decoder)?)
        .ok()
        .and_then(|bytes| bytes.try_into().ok())
        .map(Some)
        .ok_or_else(|| D::Error::custom("invalid refresh proof"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct EnrollmentReply {
    #[serde(deserialize_with = "id")]
    pub desktop_id: Uuid,
    pub token: ServiceToken,
    #[serde(deserialize_with = "counter")]
    pub key_epoch: NonZeroU64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopInfo {
    #[serde(deserialize_with = "id")]
    pub desktop_id: Uuid,
    #[serde(deserialize_with = "counter")]
    pub key_epoch: NonZeroU64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DesktopList {
    pub desktops: Vec<DesktopInfo>,
}

impl DesktopList {
    pub(crate) fn validate(&self, own: Uuid) -> Result<(), Error> {
        let ids: BTreeSet<_> = self.desktops.iter().map(|entry| entry.desktop_id).collect();
        if ids.len() != self.desktops.len() || ids.len() > 5 || !ids.contains(&own) {
            return Err(Error::UnexpectedResponse);
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrowserInfo {
    #[serde(deserialize_with = "id")]
    pub browser_id: Uuid,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopState {
    #[serde(deserialize_with = "counter")]
    pub key_epoch: NonZeroU64,
    pub browsers: Vec<BrowserInfo>,
    /// Present only when the client opts into `open-browsers` and the service can count open sockets.
    #[serde(default)]
    pub open_browsers: Option<u32>,
}

impl DesktopState {
    pub(crate) fn validate(&self) -> Result<(), Error> {
        let ids: BTreeSet<_> = self.browsers.iter().map(|entry| entry.browser_id).collect();
        if ids.len() != self.browsers.len()
            || ids.len() > 10
            || self
                .open_browsers
                .is_some_and(|count| count as usize > self.browsers.len())
        {
            return Err(Error::UnexpectedResponse);
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RefreshClaim {
    pub requested: bool,
    /// Sealed by a linked browser. Only the desktop's key can check it (OU-SYNC-018).
    #[serde(default, deserialize_with = "proof")]
    pub proof: Option<[u8; REFRESH_PROOF_LENGTH]>,
    #[serde(default)]
    pub open_browsers: Option<u32>,
}

impl RefreshClaim {
    pub(crate) fn validate(&self) -> Result<(), Error> {
        if self.requested != self.proof.is_some()
            || self.open_browsers.is_some_and(|count| count > 10)
        {
            return Err(Error::UnexpectedResponse);
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LinkReply {
    pub code: ServiceToken,
    #[serde(deserialize_with = "millis")]
    pub expires_at_ms: u64,
}

#[derive(Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SnapshotReceipt {
    #[serde(deserialize_with = "counter")]
    pub revision: NonZeroU64,
    #[serde(deserialize_with = "millis")]
    pub received_at_ms: u64,
}

#[derive(Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PartReceipt {
    pub status: String,
    #[serde(deserialize_with = "counter")]
    pub revision: NonZeroU64,
    pub part_index: u16,
    pub part_count: u16,
    #[serde(default)]
    pub received_parts: Option<u16>,
    #[serde(default)]
    pub received_at_ms: Option<u64>,
}
