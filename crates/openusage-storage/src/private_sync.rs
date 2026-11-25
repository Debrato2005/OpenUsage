//! Native private snapshot projection and sealing. This module has no network or IPC entry point.

mod projection;

use openssl::{
    md::Md,
    pkey::Id,
    pkey_ctx::PkeyCtx,
    symm::{Cipher, encrypt_aead},
};
pub use projection::{SnapshotActivity, SnapshotInput, SnapshotLocalUsage, SnapshotProfile};
use std::{fmt, io};
use url::Url;
use uuid::{Uuid, Variant};
use zeroize::Zeroizing;

const VERSION: u8 = 1;
const CONTEXT: &[u8] = b"openusage/private-sync/snapshot/v1\0";
const GENERATION_END: usize = 1 + 3 * 16 + 8;
const NONCE_LENGTH: usize = 12;
const TAG_LENGTH: usize = 16;
const HEADER_LENGTH: usize = GENERATION_END + 8 + NONCE_LENGTH;
const MAX_PLAINTEXT: usize = 512 * 1024 - HEADER_LENGTH - TAG_LENGTH;
const MAX_SEALS: u32 = 1 << 20;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SnapshotError {
    InvalidInput,
    TooLarge,
    KeyLimit,
    EncryptionFailed,
}

impl fmt::Display for SnapshotError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::InvalidInput => "The private snapshot did not pass its checks.",
            Self::TooLarge => "The private snapshot exceeds the upload size limit.",
            Self::KeyLimit => "The private link needs a new key generation.",
            Self::EncryptionFailed => "The private snapshot could not be encrypted.",
        })
    }
}

impl std::error::Error for SnapshotError {}

/// A versioned projection of approved readings. Only the native sealer can read its bytes.
pub struct PrivateSnapshot {
    device_id: Uuid,
    revision: u64,
    plaintext: Zeroizing<Vec<u8>>,
}

impl PrivateSnapshot {
    pub fn project(
        device_id: Uuid,
        revision: u64,
        input: SnapshotInput<'_>,
    ) -> Result<Self, SnapshotError> {
        if !sync_id(device_id) || revision == 0 {
            return Err(SnapshotError::InvalidInput);
        }
        let value = projection::snapshot(device_id, revision, input)?;
        let mut output = SnapshotBytes(Zeroizing::new(Vec::with_capacity(MAX_PLAINTEXT)));
        serde_json::to_writer(&mut output, &value).map_err(|_| SnapshotError::TooLarge)?;
        Ok(Self {
            device_id,
            revision,
            plaintext: output.0,
        })
    }

    #[cfg(test)]
    pub(crate) fn plaintext(&self) -> &[u8] {
        &self.plaintext
    }
}

struct SnapshotBytes(Zeroizing<Vec<u8>>);

impl io::Write for SnapshotBytes {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_PLAINTEXT - self.0.len() {
            return Err(io::Error::other("snapshot size limit"));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// One native desktop/browser link. Pairing owns root generation and storage.
pub struct PrivateLink {
    origin: String,
    device_id: Uuid,
    browser_id: Uuid,
    link_id: Uuid,
    root: Zeroizing<[u8; 32]>,
}

impl PrivateLink {
    pub fn new(
        origin: &str,
        device_id: Uuid,
        browser_id: Uuid,
        link_id: Uuid,
        root: &[u8; 32],
    ) -> Result<Self, SnapshotError> {
        let parsed = Url::parse(origin).map_err(|_| SnapshotError::InvalidInput)?;
        let canonical = parsed.origin().ascii_serialization();
        if canonical != origin
            || origin.len() > 512
            || parsed.scheme() != "https"
            || ![device_id, browser_id, link_id].into_iter().all(sync_id)
            || device_id == browser_id
            || browser_id == link_id
            || device_id == link_id
        {
            return Err(SnapshotError::InvalidInput);
        }
        Ok(Self {
            origin: canonical,
            device_id,
            browser_id,
            link_id,
            root: Zeroizing::new(*root),
        })
    }

    /// Reserve a zero-based seal index durably for the link and generation before calling.
    /// A transport retry must reuse the packet instead of calling this method again.
    pub fn seal(
        &self,
        snapshot: &PrivateSnapshot,
        generation: u64,
        seal_index: u32,
    ) -> Result<Vec<u8>, SnapshotError> {
        if snapshot.device_id != self.device_id || generation == 0 {
            return Err(SnapshotError::InvalidInput);
        }
        if seal_index >= MAX_SEALS {
            return Err(SnapshotError::KeyLimit);
        }
        let mut nonce = [0; NONCE_LENGTH];
        getrandom::fill(&mut nonce).map_err(|_| SnapshotError::EncryptionFailed)?;
        self.seal_with_nonce(&snapshot.plaintext, generation, snapshot.revision, nonce)
    }

    fn routing(&self, generation: u64) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(HEADER_LENGTH);
        bytes.push(VERSION);
        bytes.extend_from_slice(self.device_id.as_bytes());
        bytes.extend_from_slice(self.browser_id.as_bytes());
        bytes.extend_from_slice(self.link_id.as_bytes());
        bytes.extend_from_slice(&generation.to_be_bytes());
        bytes
    }

    fn context(&self, header: &[u8]) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(CONTEXT);
        bytes.extend_from_slice(&(self.origin.len() as u16).to_be_bytes());
        bytes.extend_from_slice(self.origin.as_bytes());
        bytes.extend_from_slice(header);
        bytes
    }

    fn derive(&self, routing: &[u8]) -> Result<Zeroizing<[u8; 32]>, SnapshotError> {
        fn hkdf(
            root: &[u8],
            salt: &[u8],
            info: &[u8],
            key: &mut [u8],
        ) -> Result<usize, openssl::error::ErrorStack> {
            let mut ctx = PkeyCtx::new_id(Id::HKDF)?;
            ctx.derive_init()?;
            ctx.set_hkdf_md(Md::sha256())?;
            ctx.set_hkdf_salt(salt)?;
            ctx.set_hkdf_key(root)?;
            ctx.add_hkdf_info(info)?;
            ctx.derive(Some(key))
        }

        let mut derived = Zeroizing::new([0; 32]);
        let length = hkdf(
            &self.root[..],
            self.link_id.as_bytes(),
            &self.context(routing),
            &mut derived[..],
        )
        .map_err(|_| SnapshotError::EncryptionFailed)?;
        if length != derived.len() {
            return Err(SnapshotError::EncryptionFailed);
        }
        Ok(derived)
    }

    fn seal_with_nonce(
        &self,
        plaintext: &[u8],
        generation: u64,
        revision: u64,
        nonce: [u8; NONCE_LENGTH],
    ) -> Result<Vec<u8>, SnapshotError> {
        let mut packet = self.routing(generation);
        let key = self.derive(&packet)?;
        packet.extend_from_slice(&revision.to_be_bytes());
        packet.extend_from_slice(&nonce);
        let mut tag = [0; TAG_LENGTH];
        let ciphertext = encrypt_aead(
            Cipher::aes_256_gcm(),
            &key[..],
            Some(&nonce),
            &self.context(&packet),
            plaintext,
            &mut tag,
        )
        .map_err(|_| SnapshotError::EncryptionFailed)?;
        packet.extend_from_slice(&ciphertext);
        packet.extend_from_slice(&tag);
        Ok(packet)
    }

    #[cfg(test)]
    pub(crate) fn open_test_packet(
        &self,
        packet: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, SnapshotError> {
        if packet.len() < HEADER_LENGTH + TAG_LENGTH {
            return Err(SnapshotError::InvalidInput);
        }
        let generation = u64::from_be_bytes(packet[49..GENERATION_END].try_into().unwrap());
        let routing = self.routing(generation);
        if packet[..GENERATION_END] != routing {
            return Err(SnapshotError::InvalidInput);
        }
        let key = self.derive(&routing)?;
        let tag_at = packet.len() - TAG_LENGTH;
        openssl::symm::decrypt_aead(
            Cipher::aes_256_gcm(),
            &key[..],
            Some(&packet[HEADER_LENGTH - NONCE_LENGTH..HEADER_LENGTH]),
            &self.context(&packet[..HEADER_LENGTH]),
            &packet[HEADER_LENGTH..tag_at],
            &packet[tag_at..],
        )
        .map(Zeroizing::new)
        .map_err(|_| SnapshotError::EncryptionFailed)
    }
}

fn sync_id(id: Uuid) -> bool {
    id.get_version_num() == 4 && id.get_variant() == Variant::RFC4122
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_envelope_matches_web_crypto_vector() {
        let id = |tail: u128| Uuid::from_u128(0x12345678_1234_4abc_9def_000000000000 + tail);
        let link =
            PrivateLink::new("https://workspace.invalid", id(1), id(2), id(3), &[7; 32]).unwrap();
        let packet = link
            .seal_with_nonce(
                br#"{"test":true}"#,
                5,
                2,
                [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
            )
            .unwrap();
        let hex: String = packet.iter().map(|byte| format!("{byte:02x}")).collect();
        assert_eq!(
            hex,
            concat!(
                "011234567812344abc9def0000000000011234567812344abc9def000000000002",
                "1234567812344abc9def00000000000300000000000000050000000000000002",
                "000102030405060708090a0b6f09e4d3a2c0b57121292c473e286a3d0fbd6905ffdfd351a3a5c80132",
            )
        );
    }

    #[test]
    fn snapshot_writer_refuses_bytes_over_the_packet_limit() {
        use std::io::Write;
        let mut bytes = SnapshotBytes(Zeroizing::new(Vec::new()));
        bytes.write_all(&vec![0; MAX_PLAINTEXT]).unwrap();
        assert!(bytes.write_all(&[0]).is_err());
        assert_eq!(bytes.0.len() + HEADER_LENGTH + TAG_LENGTH, 512 * 1024);
    }
}
