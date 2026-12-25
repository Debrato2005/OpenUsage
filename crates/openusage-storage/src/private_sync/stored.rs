use super::{DeviceSnapshotKey, NONCE_LENGTH, REFRESH_PROOF_LENGTH, SealedSnapshot, sync_id};
use crate::Storage;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::{collections::BTreeSet, fmt};
use uuid::Uuid;
use zeroize::Zeroizing;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum LocalSyncError {
    Invalid,
    Inactive,
    Stale,
    Pending,
    RevisionExhausted,
    Unavailable,
}

impl fmt::Display for LocalSyncError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Invalid => "The saved private sync data is invalid.",
            Self::Inactive => "Private sync is off.",
            Self::Stale => "The private sync state changed. Read it again.",
            Self::Pending => "A private sync packet is already pending.",
            Self::RevisionExhausted => "This desktop cannot create another sync revision.",
            Self::Unavailable => "The private sync store is unavailable.",
        })
    }
}

impl std::error::Error for LocalSyncError {}

impl From<rusqlite::Error> for LocalSyncError {
    fn from(_: rusqlite::Error) -> Self {
        Self::Unavailable
    }
}

/// Rust-only enrollment material. Never send this structure through IPC.
pub struct StoredPrivateSync {
    origin: String,
    token: Zeroizing<String>,
    key: DeviceSnapshotKey,
    pub enabled: bool,
    pub last_sync_at_ms: Option<u64>,
    /// The user has seen what this link shares. Nothing uploads before that.
    pub reviewed: bool,
    pub excluded: BTreeSet<SharedSource>,
    revision: u64,
}

/// A local account or tool that the user can keep off the website.
#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub enum SharedSource {
    Account(String),
    Tool(String),
    /// The Rank account's league standings for the current week.
    Leagues,
}

/// How far the time of a refresh request can be from this desktop's clock (SC-070).
const REFRESH_WINDOW_MS: u64 = 10 * 60_000;
/// The desktop claims a request at most every 30 seconds, so this is over two hours of requests.
/// Dropping by count and not by age keeps a proof refused after the clock moves back.
const KEPT_REFRESH_NONCES: usize = 256;

const MAX_EXCLUDED: usize = 512;
const MAX_SOURCE_ID: usize = 128;

impl SharedSource {
    fn encode(&self) -> String {
        match self {
            Self::Account(id) => format!("account:{id}"),
            Self::Tool(id) => format!("tool:{id}"),
            Self::Leagues => "leagues:standings".to_owned(),
        }
    }

    fn decode(text: &str) -> Option<Self> {
        let source = match text.split_once(':')? {
            ("account", id) => Self::Account(id.to_owned()),
            ("tool", id) => Self::Tool(id.to_owned()),
            ("leagues", "standings") => Self::Leagues,
            _ => return None,
        };
        source.valid().then_some(source)
    }

    pub fn valid(&self) -> bool {
        let (Self::Account(id) | Self::Tool(id)) = self else {
            return true;
        };
        (1..=MAX_SOURCE_ID).contains(&id.len())
            && id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    }

    pub fn is_shared(&self, excluded: &BTreeSet<Self>) -> bool {
        !excluded.contains(self)
    }
}

fn encode_excluded(excluded: &BTreeSet<SharedSource>) -> Result<String, LocalSyncError> {
    if excluded.len() > MAX_EXCLUDED || !excluded.iter().all(SharedSource::valid) {
        return Err(LocalSyncError::Invalid);
    }
    let list: Vec<String> = excluded.iter().map(SharedSource::encode).collect();
    serde_json::to_string(&list).map_err(|_| LocalSyncError::Invalid)
}

fn decode_excluded(text: &str) -> Result<BTreeSet<SharedSource>, LocalSyncError> {
    let list: Vec<String> = serde_json::from_str(text).map_err(|_| LocalSyncError::Invalid)?;
    if list.len() > MAX_EXCLUDED {
        return Err(LocalSyncError::Invalid);
    }
    let set = list
        .iter()
        .map(|item| SharedSource::decode(item).ok_or(LocalSyncError::Invalid))
        .collect::<Result<BTreeSet<_>, _>>()?;
    if set.len() != list.len() {
        return Err(LocalSyncError::Invalid);
    }
    Ok(set)
}

impl StoredPrivateSync {
    pub fn origin(&self) -> &str {
        &self.origin
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    pub fn key(&self) -> &DeviceSnapshotKey {
        &self.key
    }

    pub fn next_revision(&self) -> Result<u64, LocalSyncError> {
        if !self.enabled {
            return Err(LocalSyncError::Inactive);
        }
        self.revision
            .checked_add(1)
            .ok_or(LocalSyncError::RevisionExhausted)
    }
}

pub struct PendingSync {
    pub packet: SealedSnapshot,
    pub retry_at_ms: Option<u64>,
}

fn read_enrollment(connection: &Connection) -> Result<Option<StoredPrivateSync>, LocalSyncError> {
    let row = connection.query_row(
        "SELECT origin,desktop_id,desktop_token,key_epoch,snapshot_key,enabled,revision,last_sync_at_ms,reviewed,excluded \
         FROM private_sync_state WHERE singleton=1",
        [],
        |row| Ok(((row.get::<_, String>(0)?, row.get::<_, String>(1)?,
            Zeroizing::new(row.get::<_, String>(2)?),row.get::<_, String>(3)?,
            Zeroizing::new(row.get::<_, Vec<u8>>(4)?),row.get::<_, bool>(5)?,
            row.get::<_, String>(6)?,row.get::<_, Option<i64>>(7)?),
            (row.get::<_, bool>(8)?, row.get::<_, String>(9)?))),
    ).optional()?;
    row.map(
        |(
            (origin, id, token, epoch, key, enabled, revision, last_sync_at_ms),
            (reviewed, excluded),
        )| {
            let device_id = Uuid::parse_str(&id).map_err(|_| LocalSyncError::Invalid)?;
            if device_id.to_string() != id || !valid_enrollment(&origin, device_id, &token) {
                return Err(LocalSyncError::Invalid);
            }
            let key = DeviceSnapshotKey::new(
                device_id,
                counter(&epoch)?,
                key.as_slice()
                    .try_into()
                    .map_err(|_| LocalSyncError::Invalid)?,
            )
            .map_err(|_| LocalSyncError::Invalid)?;
            Ok(StoredPrivateSync {
                origin,
                token,
                key,
                enabled,
                last_sync_at_ms: last_sync_at_ms.map(read_millis).transpose()?,
                reviewed,
                excluded: decode_excluded(&excluded)?,
                revision: counter(&revision)?,
            })
        },
    )
    .transpose()
}

fn valid_enrollment(origin: &str, id: Uuid, token: &str) -> bool {
    (9..=512).contains(&origin.len())
        && origin.starts_with("https://")
        && origin.bytes().all(|byte| byte.is_ascii_graphic())
        && sync_id(id)
        && (49..=64).contains(&token.len())
        && token.starts_with("ou1.")
        && token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

fn counter(text: &str) -> Result<u64, LocalSyncError> {
    text.parse::<u64>()
        .ok()
        .filter(|value| value.to_string() == text)
        .ok_or(LocalSyncError::Invalid)
}

fn random_key() -> Result<Zeroizing<[u8; 32]>, LocalSyncError> {
    let mut key = Zeroizing::new([0; 32]);
    getrandom::fill(&mut *key).map_err(|_| LocalSyncError::Unavailable)?;
    Ok(key)
}

fn require_change(changed: usize) -> Result<(), LocalSyncError> {
    if changed == 1 {
        Ok(())
    } else {
        Err(LocalSyncError::Stale)
    }
}

fn read_millis(value: i64) -> Result<u64, LocalSyncError> {
    if (1..=9_007_199_254_740_991).contains(&value) {
        Ok(value as u64)
    } else {
        Err(LocalSyncError::Invalid)
    }
}

fn sqlite_millis(value: u64) -> Result<i64, LocalSyncError> {
    let value = i64::try_from(value).map_err(|_| LocalSyncError::Invalid)?;
    read_millis(value)?;
    Ok(value)
}

fn encode_hex32(bytes: &[u8; 32]) -> String {
    let mut out = String::with_capacity(64);
    for byte in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

fn decode_hex32(text: &str) -> Result<[u8; 32], LocalSyncError> {
    if text.len() != 64
        || !text
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(LocalSyncError::Invalid);
    }
    let mut out = [0u8; 32];
    for (i, slot) in out.iter_mut().enumerate() {
        *slot =
            u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).map_err(|_| LocalSyncError::Invalid)?;
    }
    if out.iter().all(|&b| b == 0) {
        return Err(LocalSyncError::Invalid);
    }
    Ok(out)
}

impl Storage {
    /// Call only after explicit consent and service enrollment. Existing credentials need explicit removal.
    pub fn enroll_private_sync(
        &mut self,
        origin: &str,
        id: Uuid,
        token: &str,
        epoch: u64,
    ) -> Result<(), LocalSyncError> {
        if !valid_enrollment(origin, id, token) || epoch != 1 {
            return Err(LocalSyncError::Invalid);
        }
        let key = random_key()?;
        require_change(self.connection.execute(
            "INSERT INTO private_sync_state(singleton,origin,desktop_id,desktop_token,key_epoch,snapshot_key,enabled) \
             VALUES(1,?1,?2,?3,'1',?4,1) ON CONFLICT(singleton) DO NOTHING",
            params![origin,id.to_string(),token,key.as_slice()],
        )?)
    }

    pub fn private_sync_enrollment(&self) -> Result<Option<StoredPrivateSync>, LocalSyncError> {
        read_enrollment(&self.connection)
    }

    /// Save exactly one v1 packet or v2 multipart upload. A competing writer must read the current revision before trying again.
    pub fn queue_private_sync(&mut self, packet: &SealedSnapshot) -> Result<(), LocalSyncError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let state = read_enrollment(&tx)?.ok_or(LocalSyncError::Inactive)?;
        let next = state.next_revision()?;
        if state.key.device_id != packet.device_id
            || state.key.epoch != packet.epoch
            || next != packet.revision
        {
            return Err(LocalSyncError::Stale);
        }
        if let (Some(parts), Some(snapshot_id)) = (packet.parts(), packet.snapshot_id()) {
            let count = parts.len();
            if !(super::MIN_PARTS..=super::MAX_PARTS).contains(&count) {
                return Err(LocalSyncError::Invalid);
            }
            for (index, part) in parts.iter().enumerate() {
                state
                    .key
                    .authenticate_part(part, next, index as u16, count as u16, &snapshot_id)
                    .map_err(|_| LocalSyncError::Invalid)?;
            }
            let sid_hex = encode_hex32(&snapshot_id);
            let changed = tx.execute(
                "UPDATE private_sync_state \
                 SET revision=?1,packet=NULL,pending_format=2,pending_snapshot_id=?2,pending_part_count=?3 \
                 WHERE singleton=1 AND packet IS NULL AND pending_format IS NULL",
                params![next.to_string(), sid_hex, count as i64],
            )?;
            if changed != 1 {
                return Err(LocalSyncError::Pending);
            }
            tx.execute("DELETE FROM private_sync_parts", [])?;
            for (index, part) in parts.iter().enumerate() {
                tx.execute(
                    "INSERT INTO private_sync_parts(part_index,revision,part_count,snapshot_id,packet) \
                     VALUES(?1,?2,?3,?4,?5)",
                    params![index as i64, next.to_string(), count as i64, sid_hex, part.as_slice()],
                )?;
            }
            tx.commit()?;
            return Ok(());
        }
        let (revision, _) = state
            .key
            .authenticate_packet(packet.as_bytes())
            .map_err(|_| LocalSyncError::Invalid)?;
        if revision != next {
            return Err(LocalSyncError::Invalid);
        }
        let changed = tx.execute(
            "UPDATE private_sync_state \
             SET revision=?1,packet=?2,pending_format=NULL,pending_snapshot_id=NULL,pending_part_count=NULL \
             WHERE singleton=1 AND packet IS NULL AND pending_format IS NULL",
            params![next.to_string(),packet.as_bytes()],
        )?;
        if changed != 1 {
            return Err(LocalSyncError::Pending);
        }
        tx.commit()?;
        Ok(())
    }

    pub fn pending_private_sync(&mut self) -> Result<Option<PendingSync>, LocalSyncError> {
        let tx = self.connection.transaction()?;
        let Some(state) = read_enrollment(&tx)? else {
            return Ok(None);
        };
        if !state.enabled {
            return Ok(None);
        }
        struct PendingRow {
            bytes: Option<Vec<u8>>,
            retry_at_ms: Option<i64>,
            pending_format: Option<i64>,
            pending_snapshot_id: Option<String>,
            pending_part_count: Option<i64>,
        }
        let PendingRow {
            bytes,
            retry_at_ms,
            pending_format,
            pending_snapshot_id,
            pending_part_count,
        } = tx.query_row(
            "SELECT packet,retry_at_ms,pending_format,pending_snapshot_id,pending_part_count \
             FROM private_sync_state WHERE singleton=1",
            [],
            |row| {
                Ok(PendingRow {
                    bytes: row.get(0)?,
                    retry_at_ms: row.get(1)?,
                    pending_format: row.get(2)?,
                    pending_snapshot_id: row.get(3)?,
                    pending_part_count: row.get(4)?,
                })
            },
        )?;
        if pending_format == Some(2) {
            let sid_hex = pending_snapshot_id.ok_or(LocalSyncError::Invalid)?;
            let snapshot_id = decode_hex32(&sid_hex)?;
            let count = pending_part_count.ok_or(LocalSyncError::Invalid)?;
            if !(super::MIN_PARTS as i64..=super::MAX_PARTS as i64).contains(&count) {
                return Err(LocalSyncError::Invalid);
            }
            let expected_count = count as usize;
            struct PartRow {
                idx: i64,
                rev: String,
                part_count: i64,
                sid: String,
                part_bytes: Vec<u8>,
            }
            let mut stmt = tx.prepare(
                "SELECT part_index,revision,part_count,snapshot_id,packet \
                 FROM private_sync_parts ORDER BY part_index",
            )?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(PartRow {
                        idx: row.get(0)?,
                        rev: row.get(1)?,
                        part_count: row.get(2)?,
                        sid: row.get(3)?,
                        part_bytes: row.get(4)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            drop(stmt);
            if rows.len() != expected_count {
                return Err(LocalSyncError::Invalid);
            }
            let rev_text = state.revision.to_string();
            let mut parts = Vec::with_capacity(expected_count);
            for (expected_index, row) in rows.into_iter().enumerate() {
                if row.idx != expected_index as i64
                    || row.rev != rev_text
                    || row.part_count != count
                    || row.sid != sid_hex
                {
                    return Err(LocalSyncError::Invalid);
                }
                state
                    .key
                    .authenticate_part(
                        &row.part_bytes,
                        state.revision,
                        expected_index as u16,
                        expected_count as u16,
                        &snapshot_id,
                    )
                    .map_err(|_| LocalSyncError::Invalid)?;
                parts.push(row.part_bytes);
            }
            let packet = SealedSnapshot {
                device_id: state.key.device_id,
                epoch: state.key.epoch,
                revision: state.revision,
                bytes: parts[0].clone(),
                parts: Some(parts),
                snapshot_id: Some(snapshot_id),
            };
            return Ok(Some(PendingSync {
                packet,
                retry_at_ms: retry_at_ms.map(read_millis).transpose()?,
            }));
        }
        let Some(bytes) = bytes else { return Ok(None) };
        let (revision, _) = state
            .key
            .authenticate_packet(&bytes)
            .map_err(|_| LocalSyncError::Invalid)?;
        if state.revision != revision {
            return Err(LocalSyncError::Invalid);
        }
        let packet = SealedSnapshot {
            device_id: state.key.device_id,
            epoch: state.key.epoch,
            revision,
            bytes,
            parts: None,
            snapshot_id: None,
        };
        Ok(Some(PendingSync {
            packet,
            retry_at_ms: retry_at_ms.map(read_millis).transpose()?,
        }))
    }

    pub fn defer_private_sync(
        &mut self,
        id: Uuid,
        revision: u64,
        retry_at_ms: u64,
    ) -> Result<(), LocalSyncError> {
        let retry_at_ms = sqlite_millis(retry_at_ms)?;
        require_change(self.connection.execute(
            "UPDATE private_sync_state SET retry_at_ms=max(coalesce(retry_at_ms,0),?3) \
             WHERE singleton=1 AND enabled=1 AND desktop_id=?1 AND revision=?2 \
               AND (packet IS NOT NULL OR pending_format IS NOT NULL)",
            params![id.to_string(), revision.to_string(), retry_at_ms],
        )?)
    }

    pub fn accept_private_sync(
        &mut self,
        id: Uuid,
        revision: u64,
        received_at_ms: u64,
    ) -> Result<(), LocalSyncError> {
        let received_at_ms = sqlite_millis(received_at_ms)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_change(tx.execute(
            "UPDATE private_sync_state \
             SET packet=NULL,retry_at_ms=NULL,pending_format=NULL,pending_snapshot_id=NULL,pending_part_count=NULL,last_sync_at_ms=?3 \
             WHERE singleton=1 AND enabled=1 AND desktop_id=?1 AND revision=?2 \
               AND (packet IS NOT NULL OR pending_format IS NOT NULL)",
            params![id.to_string(),revision.to_string(),received_at_ms],
        )?)?;
        tx.execute("DELETE FROM private_sync_parts", [])?;
        tx.commit()?;
        Ok(())
    }

    /// A revoked browser cannot use a later packet. Keep issued revisions across key rotation.
    pub fn rotate_private_sync_key(
        &mut self,
        id: Uuid,
        expected_epoch: u64,
        new_epoch: u64,
    ) -> Result<(), LocalSyncError> {
        if new_epoch <= expected_epoch || expected_epoch == 0 {
            return Err(LocalSyncError::Invalid);
        }
        let key = random_key()?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_change(tx.execute(
            "UPDATE private_sync_state \
             SET key_epoch=?3,snapshot_key=?4,refresh_nonces=x'',packet=NULL,retry_at_ms=NULL,pending_format=NULL,pending_snapshot_id=NULL,pending_part_count=NULL \
             WHERE singleton=1 AND desktop_id=?1 AND key_epoch=?2",
            params![id.to_string(),expected_epoch.to_string(),new_epoch.to_string(),key.as_slice()],
        )?)?;
        tx.execute("DELETE FROM private_sync_parts", [])?;
        tx.commit()?;
        Ok(())
    }

    /// Accepts a website refresh request once: the current key opens its proof, it is recent, and
    /// it was not accepted before. The nonce is saved before the caller runs anything, so a crash
    /// or a restart cannot run a request twice.
    pub fn accept_refresh_proof(
        &mut self,
        id: Uuid,
        proof: &[u8; REFRESH_PROOF_LENGTH],
        now_ms: u64,
    ) -> Result<bool, LocalSyncError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let state = read_enrollment(&tx)?.ok_or(LocalSyncError::Inactive)?;
        if state.key.device_id != id {
            return Err(LocalSyncError::Stale);
        }
        let recent = state
            .key
            .open_refresh_proof(proof)
            .is_some_and(|at_ms| at_ms.abs_diff(now_ms) <= REFRESH_WINDOW_MS);
        if !recent {
            return Ok(false);
        }
        let nonce = &proof[..NONCE_LENGTH];
        let mut nonces: Vec<u8> = tx.query_row(
            "SELECT refresh_nonces FROM private_sync_state WHERE singleton=1",
            [],
            |row| row.get(0),
        )?;
        if nonces.chunks(NONCE_LENGTH).any(|used| used == nonce) {
            return Ok(false);
        }
        nonces.extend_from_slice(nonce);
        let dropped = nonces
            .len()
            .saturating_sub(KEPT_REFRESH_NONCES * NONCE_LENGTH);
        require_change(tx.execute(
            "UPDATE private_sync_state SET refresh_nonces=?1 WHERE singleton=1",
            [&nonces[dropped..]],
        )?)?;
        tx.commit()?;
        Ok(true)
    }

    /// A pause discards the packet and retains the credential for later revocation or consent.
    pub fn set_private_sync_enabled(
        &mut self,
        id: Uuid,
        enabled: bool,
    ) -> Result<(), LocalSyncError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_change(tx.execute(
            "UPDATE private_sync_state SET enabled=?2,\
             packet=CASE WHEN ?2 THEN packet ELSE NULL END, \
             retry_at_ms=CASE WHEN ?2 THEN retry_at_ms ELSE NULL END, \
             pending_format=CASE WHEN ?2 THEN pending_format ELSE NULL END, \
             pending_snapshot_id=CASE WHEN ?2 THEN pending_snapshot_id ELSE NULL END, \
             pending_part_count=CASE WHEN ?2 THEN pending_part_count ELSE NULL END \
             WHERE singleton=1 AND desktop_id=?1",
            params![id.to_string(), enabled],
        )?)?;
        if !enabled {
            tx.execute("DELETE FROM private_sync_parts", [])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Replaces what this link shares and marks it reviewed. A waiting packet may hold a
    /// source the user just removed, so it is discarded and the next upload is rebuilt.
    pub fn set_private_sync_sharing(
        &mut self,
        id: Uuid,
        excluded: &BTreeSet<SharedSource>,
    ) -> Result<(), LocalSyncError> {
        let excluded = encode_excluded(excluded)?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_change(tx.execute(
            "UPDATE private_sync_state \
             SET reviewed=1,excluded=?2,packet=NULL,retry_at_ms=NULL,pending_format=NULL,pending_snapshot_id=NULL,pending_part_count=NULL \
             WHERE singleton=1 AND desktop_id=?1",
            params![id.to_string(), excluded],
        )?)?;
        tx.execute("DELETE FROM private_sync_parts", [])?;
        tx.commit()?;
        Ok(())
    }

    pub fn forget_private_sync(&mut self, id: Uuid) -> Result<(), LocalSyncError> {
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_change(tx.execute(
            "DELETE FROM private_sync_state WHERE singleton=1 AND desktop_id=?1",
            [id.to_string()],
        )?)?;
        tx.execute("DELETE FROM private_sync_parts", [])?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
