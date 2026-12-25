//! Native private snapshot projection and sealing. This module has no network or IPC entry point.

mod build;
mod projection;
mod stored;

use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{AeadInOut, KeyInit},
};
pub use build::BuildError;
use flate2::{Compression, GzBuilder};
pub use projection::{
    MAX_LEAGUE_MEMBERS, MAX_SNAPSHOT_LEAGUES, SnapshotActivity, SnapshotInput, SnapshotLeague,
    SnapshotLeagueMember, SnapshotLocalUsage, SnapshotProfile,
};
use std::{
    fmt,
    io::{self, Write},
};
pub use stored::{LocalSyncError, PendingSync, SharedSource, StoredPrivateSync};
use uuid::{Uuid, Variant};
use zeroize::Zeroizing;

const MAGIC: &[u8; 4] = b"OUSN";
const REFRESH_MAGIC: &[u8; 4] = b"OURR";
const REFRESH_VERSION: u8 = 1;
const FORMAT: u8 = 1;
const V2_FORMAT: u8 = 2;
const VERSION: u8 = 1;
const HEADER_LENGTH: usize = 4 + 1 + 8 + 8 + 1;
const V2_HEADER_LENGTH: usize = 4 + 1 + 8 + 8 + 1 + 2 + 2 + 32;
const NONCE_LENGTH: usize = 12;
const TAG_LENGTH: usize = 16;
const REFRESH_TIME_LENGTH: usize = 8;
pub const REFRESH_PROOF_LENGTH: usize = NONCE_LENGTH + REFRESH_TIME_LENGTH + TAG_LENGTH;
const PADDING_BYTES: usize = 4096;
const MAX_PACKET_BYTES: usize = 1024 * 1024;
const MAX_PLAINTEXT: usize = 16 * 1024 * 1024;
const MIN_PARTS: usize = 2;
const MAX_PARTS: usize = 16;
const PACKET_OVERHEAD: usize = HEADER_LENGTH + NONCE_LENGTH + TAG_LENGTH;
const V2_PACKET_OVERHEAD: usize = V2_HEADER_LENGTH + NONCE_LENGTH + TAG_LENGTH;
const MAX_PADDED_BYTES: usize =
    (MAX_PACKET_BYTES - PACKET_OVERHEAD) / PADDING_BYTES * PADDING_BYTES;
const MAX_V2_PADDED_PER_PART: usize =
    (MAX_PACKET_BYTES - V2_PACKET_OVERHEAD) / PADDING_BYTES * PADDING_BYTES;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SnapshotError {
    InvalidInput,
    TooLarge,
    EncryptionFailed,
}

impl fmt::Display for SnapshotError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::InvalidInput => "The private snapshot did not pass its checks.",
            Self::TooLarge => "The private snapshot exceeds the size limit.",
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
    content_digest: [u8; 32],
}

impl PrivateSnapshot {
    pub fn project(
        device_id: Uuid,
        revision: u64,
        input: SnapshotInput<'_>,
    ) -> Result<Self, SnapshotError> {
        Self::project_with_paces(device_id, revision, input, &[])
    }

    /// Projects a snapshot and attaches Rust-computed `pace` objects to quota windows.
    /// `pace` is excluded from `content_digest` so time-based staleness never triggers
    /// spurious change-only uploads when underlying readings are unchanged.
    pub(crate) fn project_with_paces(
        device_id: Uuid,
        revision: u64,
        input: SnapshotInput<'_>,
        paces: &[std::collections::BTreeMap<(usize, &'static str), crate::pace::WindowPace>],
    ) -> Result<Self, SnapshotError> {
        if !sync_id(device_id) || revision == 0 {
            return Err(SnapshotError::InvalidInput);
        }
        let mut value = projection::snapshot(device_id, revision, input)?;
        if let Some(profiles) = value
            .get_mut("profiles")
            .and_then(serde_json::Value::as_array_mut)
        {
            for (profile_index, profile_val) in profiles.iter_mut().enumerate() {
                let Some(profile_paces) = paces.get(profile_index) else {
                    continue;
                };
                if let Some(limits) = profile_val
                    .get_mut("quota")
                    .and_then(|q| q.get_mut("limits"))
                    .and_then(serde_json::Value::as_array_mut)
                {
                    for (limit_index, limit_val) in limits.iter_mut().enumerate() {
                        for field in ["primary", "secondary"] {
                            if let Some(pace) = profile_paces.get(&(limit_index, field))
                                && let Some(window_obj) = limit_val
                                    .get_mut(field)
                                    .and_then(serde_json::Value::as_object_mut)
                            {
                                window_obj.insert(
                                    "pace".to_owned(),
                                    serde_json::json!({
                                        "state": pace.state.as_str(),
                                        "evenPaceBp": pace.even_pace_bp,
                                        "rateBpPerHour": pace.rate_bp_per_hour,
                                        "projectedUsedBp": pace.projected_used_bp,
                                    }),
                                );
                            }
                        }
                    }
                }
            }
        }
        let mut output = SnapshotBytes::with_limit(MAX_PLAINTEXT);
        serde_json::to_writer(&mut output, &value).map_err(|_| SnapshotError::TooLarge)?;
        if let Some(object) = value.as_object_mut() {
            object.remove("capturedAtUtc");
            object.remove("revision");
            if let Some(local_usage) = object
                .get_mut("localUsage")
                .and_then(serde_json::Value::as_object_mut)
            {
                local_usage.remove("fromDate");
                local_usage.remove("toDate");
                if let Some(grouped) = local_usage
                    .get_mut("grouped")
                    .and_then(serde_json::Value::as_array_mut)
                {
                    for group in grouped {
                        if let Some(group_obj) = group.as_object_mut() {
                            group_obj.remove("window");
                        }
                    }
                }
            }
            if let Some(profiles) = object
                .get_mut("profiles")
                .and_then(serde_json::Value::as_array_mut)
            {
                for profile_val in profiles {
                    if let Some(limits) = profile_val
                        .get_mut("quota")
                        .and_then(|q| q.get_mut("limits"))
                        .and_then(serde_json::Value::as_array_mut)
                    {
                        for limit_val in limits {
                            for field in ["primary", "secondary"] {
                                if let Some(window_obj) = limit_val
                                    .get_mut(field)
                                    .and_then(serde_json::Value::as_object_mut)
                                {
                                    window_obj.remove("pace");
                                }
                            }
                        }
                    }
                }
            }
        }
        let mut digest_bytes = Zeroizing::new(Vec::new());
        serde_json::to_writer(&mut *digest_bytes, &value)
            .map_err(|_| SnapshotError::InvalidInput)?;
        let content_digest: [u8; 32] =
            <sha2::Sha256 as sha2::Digest>::digest(&*digest_bytes).into();
        Ok(Self {
            device_id,
            revision,
            plaintext: output.bytes,
            content_digest,
        })
    }

    pub fn content_digest(&self) -> [u8; 32] {
        self.content_digest
    }

    #[cfg(test)]
    pub(crate) fn plaintext(&self) -> &[u8] {
        &self.plaintext
    }
}

struct SnapshotBytes {
    bytes: Zeroizing<Vec<u8>>,
    limit: usize,
}

impl SnapshotBytes {
    fn with_limit(limit: usize) -> Self {
        Self {
            bytes: Zeroizing::new(Vec::with_capacity(limit)),
            limit,
        }
    }
}

impl Write for SnapshotBytes {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.limit - self.bytes.len() {
            return Err(io::Error::other("snapshot size limit"));
        }
        self.bytes.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// The desktop's native snapshot key for one epoch. Linking owns key storage and rotation.
pub struct DeviceSnapshotKey {
    device_id: Uuid,
    epoch: u64,
    key: Zeroizing<[u8; 32]>,
}

/// A packet (v1 single or v2 multipart) created by the native sealer for one desktop and revision.
pub struct SealedSnapshot {
    device_id: Uuid,
    epoch: u64,
    revision: u64,
    /// For v1 this is the whole packet; for v2 this holds part 0 (format byte `2`).
    bytes: Vec<u8>,
    parts: Option<Vec<Vec<u8>>>,
    snapshot_id: Option<[u8; 32]>,
}

impl SealedSnapshot {
    pub fn device_id(&self) -> Uuid {
        self.device_id
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn is_multipart(&self) -> bool {
        self.parts.is_some()
    }

    pub fn parts(&self) -> Option<&[Vec<u8>]> {
        self.parts.as_deref()
    }

    pub fn snapshot_id(&self) -> Option<[u8; 32]> {
        self.snapshot_id
    }
}

impl DeviceSnapshotKey {
    pub fn new(device_id: Uuid, epoch: u64, key: &[u8; 32]) -> Result<Self, SnapshotError> {
        if !sync_id(device_id) || epoch == 0 {
            return Err(SnapshotError::InvalidInput);
        }
        Ok(Self {
            device_id,
            epoch,
            key: Zeroizing::new(*key),
        })
    }

    pub fn device_id(&self) -> Uuid {
        self.device_id
    }

    /// Use the key only to make a browser link on the desktop.
    pub fn browser_link_key(&self) -> (u64, &[u8; 32]) {
        (self.epoch, &self.key)
    }

    /// The request time that a linked browser sealed with this key (OU-SYNC-018, SC-070).
    /// None when the proof has another key, epoch, desktop or purpose, or was changed.
    fn open_refresh_proof(&self, proof: &[u8; REFRESH_PROOF_LENGTH]) -> Option<u64> {
        let mut aad = [0; 4 + 1 + 8 + 16];
        aad[..4].copy_from_slice(REFRESH_MAGIC);
        aad[4] = REFRESH_VERSION;
        aad[5..13].copy_from_slice(&self.epoch.to_be_bytes());
        aad[13..].copy_from_slice(self.device_id.as_bytes());
        let (nonce, sealed) = proof.split_first_chunk::<NONCE_LENGTH>()?;
        let (time, tag) = sealed.split_first_chunk::<REFRESH_TIME_LENGTH>()?;
        let tag: [u8; TAG_LENGTH] = tag.try_into().ok()?;
        let mut time = *time;
        Aes256Gcm::new((&*self.key).into())
            .decrypt_inout_detached(
                &Nonce::from(*nonce),
                &aad,
                time.as_mut_slice().into(),
                &tag.into(),
            )
            .ok()?;
        Some(u64::from_be_bytes(time))
    }

    pub fn seal_for_upload(
        &self,
        snapshot: &PrivateSnapshot,
    ) -> Result<SealedSnapshot, SnapshotError> {
        if snapshot.device_id != self.device_id {
            return Err(SnapshotError::InvalidInput);
        }
        let body =
            compressed_body_with_limit(&snapshot.plaintext, MAX_PARTS * MAX_V2_PADDED_PER_PART)?;
        if body.len() <= MAX_PADDED_BYTES {
            let mut nonce = [0; NONCE_LENGTH];
            getrandom::fill(&mut nonce).map_err(|_| SnapshotError::EncryptionFailed)?;
            let bytes = self.seal_body(snapshot.revision, nonce, body)?;
            return Ok(SealedSnapshot {
                device_id: self.device_id,
                epoch: self.epoch,
                revision: snapshot.revision,
                bytes,
                parts: None,
                snapshot_id: None,
            });
        }
        let parts_and_id = self.seal_parts(snapshot.revision, body)?;
        Ok(SealedSnapshot {
            device_id: self.device_id,
            epoch: self.epoch,
            revision: snapshot.revision,
            bytes: parts_and_id.0[0].clone(),
            parts: Some(parts_and_id.0),
            snapshot_id: Some(parts_and_id.1),
        })
    }

    /// Seal once per revision. The upload queue must reuse the sealed packet on retry.
    pub fn seal(&self, snapshot: &PrivateSnapshot) -> Result<Vec<u8>, SnapshotError> {
        if snapshot.device_id != self.device_id {
            return Err(SnapshotError::InvalidInput);
        }
        let mut nonce = [0; NONCE_LENGTH];
        getrandom::fill(&mut nonce).map_err(|_| SnapshotError::EncryptionFailed)?;
        self.seal_body(
            snapshot.revision,
            nonce,
            compressed_body(&snapshot.plaintext)?,
        )
    }

    fn seal_parts(
        &self,
        revision: u64,
        mut body: Zeroizing<Vec<u8>>,
    ) -> Result<(Vec<Vec<u8>>, [u8; 32]), SnapshotError> {
        let max_blocks_per_part = MAX_V2_PADDED_PER_PART / PADDING_BYTES;
        let min_total = MIN_PARTS * PADDING_BYTES;
        if body.len() < min_total {
            body.resize(min_total, 0);
        }
        let total_blocks = body.len() / PADDING_BYTES;
        let part_count = total_blocks.div_ceil(max_blocks_per_part).max(MIN_PARTS);
        if part_count > MAX_PARTS {
            return Err(SnapshotError::TooLarge);
        }
        let mut snapshot_id = [0u8; 32];
        loop {
            getrandom::fill(&mut snapshot_id).map_err(|_| SnapshotError::EncryptionFailed)?;
            if snapshot_id.iter().any(|&b| b != 0) {
                break;
            }
        }
        let base_blocks = total_blocks / part_count;
        let extra_blocks = total_blocks % part_count;
        let cipher = Aes256Gcm::new((&*self.key).into());
        let mut parts = Vec::with_capacity(part_count);
        let mut offset = 0usize;
        for index in 0..part_count {
            let blocks = base_blocks + usize::from(index < extra_blocks);
            let slice_len = blocks * PADDING_BYTES;
            let header = self.v2_header(revision, index as u16, part_count as u16, &snapshot_id);
            let mut nonce = [0u8; NONCE_LENGTH];
            getrandom::fill(&mut nonce).map_err(|_| SnapshotError::EncryptionFailed)?;
            let mut chunk = Zeroizing::new(body[offset..offset + slice_len].to_vec());
            offset += slice_len;
            let tag = cipher
                .encrypt_inout_detached(
                    &Nonce::from(nonce),
                    &self.v2_aad(&header),
                    chunk.as_mut_slice().into(),
                )
                .map_err(|_| SnapshotError::EncryptionFailed)?;
            let mut packet = Vec::with_capacity(V2_PACKET_OVERHEAD + chunk.len());
            packet.extend_from_slice(&header);
            packet.extend_from_slice(&nonce);
            packet.extend_from_slice(&chunk);
            packet.extend_from_slice(&tag);
            parts.push(packet);
        }
        Ok((parts, snapshot_id))
    }

    fn v2_header(
        &self,
        revision: u64,
        part_index: u16,
        part_count: u16,
        snapshot_id: &[u8; 32],
    ) -> [u8; V2_HEADER_LENGTH] {
        let mut header = [0u8; V2_HEADER_LENGTH];
        header[..4].copy_from_slice(MAGIC);
        header[4] = V2_FORMAT;
        header[5..13].copy_from_slice(&self.epoch.to_be_bytes());
        header[13..21].copy_from_slice(&revision.to_be_bytes());
        header[21] = VERSION;
        header[22..24].copy_from_slice(&part_index.to_be_bytes());
        header[24..26].copy_from_slice(&part_count.to_be_bytes());
        header[26..58].copy_from_slice(snapshot_id);
        header
    }

    fn v2_aad(&self, header: &[u8; V2_HEADER_LENGTH]) -> [u8; V2_HEADER_LENGTH + 16] {
        let mut aad = [0u8; V2_HEADER_LENGTH + 16];
        aad[..V2_HEADER_LENGTH].copy_from_slice(header);
        aad[V2_HEADER_LENGTH..].copy_from_slice(self.device_id.as_bytes());
        aad
    }

    fn authenticate_part(
        &self,
        packet: &[u8],
        expected_revision: u64,
        expected_index: u16,
        expected_count: u16,
        expected_snapshot_id: &[u8; 32],
    ) -> Result<(), SnapshotError> {
        if !(V2_PACKET_OVERHEAD + PADDING_BYTES..=MAX_PACKET_BYTES).contains(&packet.len())
            || !(packet.len() - V2_PACKET_OVERHEAD).is_multiple_of(PADDING_BYTES)
            || expected_revision == 0
            || !(MIN_PARTS..=MAX_PARTS).contains(&(expected_count as usize))
            || expected_index >= expected_count
            || expected_snapshot_id.iter().all(|&b| b == 0)
        {
            return Err(SnapshotError::InvalidInput);
        }
        let header: &[u8; V2_HEADER_LENGTH] = packet[..V2_HEADER_LENGTH].try_into().unwrap();
        if *header
            != self.v2_header(
                expected_revision,
                expected_index,
                expected_count,
                expected_snapshot_id,
            )
        {
            return Err(SnapshotError::InvalidInput);
        }
        let body_start = V2_HEADER_LENGTH + NONCE_LENGTH;
        let tag_start = packet.len() - TAG_LENGTH;
        let nonce: [u8; NONCE_LENGTH] = packet[V2_HEADER_LENGTH..body_start].try_into().unwrap();
        let tag: [u8; TAG_LENGTH] = packet[tag_start..].try_into().unwrap();
        let mut body = Zeroizing::new(packet[body_start..tag_start].to_vec());
        Aes256Gcm::new((&*self.key).into())
            .decrypt_inout_detached(
                &Nonce::from(nonce),
                &self.v2_aad(header),
                body.as_mut_slice().into(),
                &tag.into(),
            )
            .map_err(|_| SnapshotError::EncryptionFailed)?;
        Ok(())
    }

    fn seal_body(
        &self,
        revision: u64,
        nonce: [u8; NONCE_LENGTH],
        mut body: Zeroizing<Vec<u8>>,
    ) -> Result<Vec<u8>, SnapshotError> {
        let header = self.header(revision);
        let cipher = Aes256Gcm::new((&*self.key).into());
        let tag = cipher
            .encrypt_inout_detached(
                &Nonce::from(nonce),
                &self.aad(&header),
                body.as_mut_slice().into(),
            )
            .map_err(|_| SnapshotError::EncryptionFailed)?;
        let mut packet = Vec::with_capacity(PACKET_OVERHEAD + body.len());
        packet.extend_from_slice(&header);
        packet.extend_from_slice(&nonce);
        packet.extend_from_slice(&body);
        packet.extend_from_slice(&tag);
        Ok(packet)
    }

    fn header(&self, revision: u64) -> [u8; HEADER_LENGTH] {
        let mut header = [0; HEADER_LENGTH];
        header[..4].copy_from_slice(MAGIC);
        header[4] = FORMAT;
        header[5..13].copy_from_slice(&self.epoch.to_be_bytes());
        header[13..21].copy_from_slice(&revision.to_be_bytes());
        header[21] = VERSION;
        header
    }

    fn aad(&self, header: &[u8; HEADER_LENGTH]) -> [u8; HEADER_LENGTH + 16] {
        let mut aad = [0; HEADER_LENGTH + 16];
        aad[..HEADER_LENGTH].copy_from_slice(header);
        aad[HEADER_LENGTH..].copy_from_slice(self.device_id.as_bytes());
        aad
    }

    fn authenticate_packet(
        &self,
        packet: &[u8],
    ) -> Result<(u64, Zeroizing<Vec<u8>>), SnapshotError> {
        if !(PACKET_OVERHEAD + PADDING_BYTES..=MAX_PACKET_BYTES).contains(&packet.len())
            || !(packet.len() - PACKET_OVERHEAD).is_multiple_of(PADDING_BYTES)
        {
            return Err(SnapshotError::InvalidInput);
        }
        let header: &[u8; HEADER_LENGTH] = packet[..HEADER_LENGTH].try_into().unwrap();
        let revision = u64::from_be_bytes(header[13..21].try_into().unwrap());
        if revision == 0 || *header != self.header(revision) {
            return Err(SnapshotError::InvalidInput);
        }
        let body_start = HEADER_LENGTH + NONCE_LENGTH;
        let tag_start = packet.len() - TAG_LENGTH;
        let nonce: [u8; NONCE_LENGTH] = packet[HEADER_LENGTH..body_start].try_into().unwrap();
        let tag: [u8; TAG_LENGTH] = packet[tag_start..].try_into().unwrap();
        let mut body = Zeroizing::new(packet[body_start..tag_start].to_vec());
        Aes256Gcm::new((&*self.key).into())
            .decrypt_inout_detached(
                &Nonce::from(nonce),
                &self.aad(header),
                body.as_mut_slice().into(),
                &tag.into(),
            )
            .map_err(|_| SnapshotError::EncryptionFailed)?;
        Ok((revision, body))
    }

    #[cfg(test)]
    pub(crate) fn open_test_packet(
        &self,
        packet: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, SnapshotError> {
        use std::io::Read;
        let (_, body) = self.authenticate_packet(packet)?;
        let size = 4 + u32::from_be_bytes(body[..4].try_into().unwrap()) as usize;
        if size > body.len()
            || size.next_multiple_of(PADDING_BYTES) != body.len()
            || body[size..].iter().any(|byte| *byte != 0)
        {
            return Err(SnapshotError::InvalidInput);
        }
        let mut plaintext = Zeroizing::new(Vec::new());
        flate2::read::GzDecoder::new(&body[4..size])
            .take((MAX_PLAINTEXT + 1) as u64)
            .read_to_end(&mut plaintext)
            .map_err(|_| SnapshotError::InvalidInput)?;
        if plaintext.len() > MAX_PLAINTEXT {
            return Err(SnapshotError::TooLarge);
        }
        Ok(plaintext)
    }
}

fn compressed_body(plaintext: &[u8]) -> Result<Zeroizing<Vec<u8>>, SnapshotError> {
    compressed_body_with_limit(plaintext, MAX_PADDED_BYTES)
}

fn compressed_body_with_limit(
    plaintext: &[u8],
    limit: usize,
) -> Result<Zeroizing<Vec<u8>>, SnapshotError> {
    let mut buffer = SnapshotBytes::with_limit(limit);
    buffer.bytes.extend_from_slice(&[0; 4]);
    let mut gzip = GzBuilder::new()
        .operating_system(255)
        .write(buffer, Compression::fast());
    gzip.write_all(plaintext)
        .map_err(|_| SnapshotError::TooLarge)?;
    let mut body = gzip.finish().map_err(|_| SnapshotError::TooLarge)?.bytes;
    let gzip_length = (body.len() - 4) as u32;
    body[..4].copy_from_slice(&gzip_length.to_be_bytes());
    let padded_size = body.len().next_multiple_of(PADDING_BYTES);
    if padded_size > limit {
        return Err(SnapshotError::TooLarge);
    }
    body.resize(padded_size, 0);
    Ok(body)
}

fn sync_id(id: Uuid) -> bool {
    id.get_version_num() == 4 && id.get_variant() == Variant::RFC4122
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rust_envelope_matches_the_service_vector() {
        let vector: serde_json::Value = serde_json::from_str(include_str!(
            "../../../website/private-sync/test/fixtures/snapshot-v1.json"
        ))
        .unwrap();
        let decode = |name| {
            let hex: &str = vector.get(name).unwrap().as_str().unwrap();
            (0..hex.len())
                .step_by(2)
                .map(|offset| u8::from_str_radix(&hex[offset..offset + 2], 16).unwrap())
                .collect::<Vec<_>>()
        };
        let device = Uuid::parse_str("12345678-1234-4abc-9def-000000000001").unwrap();
        let key = DeviceSnapshotKey::new(device, 1, &[7; 32]).unwrap();
        let gzip = decode("gzip");
        let mut padded = Zeroizing::new(vec![0; PADDING_BYTES]);
        padded[..4].copy_from_slice(&(gzip.len() as u32).to_be_bytes());
        padded[4..4 + gzip.len()].copy_from_slice(&gzip);
        let packet = key.seal_body(2, [8; 12], padded).unwrap();
        assert_eq!(&packet[34..66], decode("prefix"));
        assert_eq!(&packet[packet.len() - TAG_LENGTH..], decode("tag"));
        assert_eq!(
            key.open_test_packet(&packet).unwrap().as_slice(),
            br#"{"sample":"synthetic reading"}"#
        );
    }

    #[test]
    fn decoded_and_sealed_sizes_stay_bounded() {
        let plaintext = vec![b'a'; MAX_PLAINTEXT];
        let mut output = SnapshotBytes::with_limit(MAX_PLAINTEXT);
        output.write_all(&plaintext).unwrap();
        assert!(output.write_all(&[0]).is_err());
        let padded = compressed_body(&plaintext).unwrap();
        assert!(padded.len().is_multiple_of(PADDING_BYTES));
        assert!(padded.len() + PACKET_OVERHEAD <= MAX_PACKET_BYTES);
        let mut envelope = SnapshotBytes::with_limit(MAX_PADDED_BYTES);
        envelope.write_all(&vec![0; MAX_PADDED_BYTES]).unwrap();
        assert!(envelope.write_all(&[0]).is_err());
        let mut incompressible = vec![0; MAX_PLAINTEXT];
        getrandom::fill(&mut incompressible).unwrap();
        assert!(matches!(
            compressed_body(&incompressible),
            Err(SnapshotError::TooLarge)
        ));
    }
}
