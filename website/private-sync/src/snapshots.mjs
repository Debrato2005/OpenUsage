const DESKTOP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const REFRESH_PROOF = /^[A-Za-z0-9_-]{48}$/;
export const MAX_PACKET_BYTES = 1024 * 1024;
export const MAX_PARTS = 16;
const MIN_PARTS = 2;
const V1_HEADER_BYTES = 22;
const V2_HEADER_BYTES = 58;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const PACKET_OVERHEAD = V1_HEADER_BYTES + NONCE_BYTES + TAG_BYTES;
const V2_OVERHEAD = V2_HEADER_BYTES + NONCE_BYTES + TAG_BYTES;
const PADDING_BYTES = 4096;
const MAX_EPOCH = (1n << 64n) - 1n;
const MAX_DESKTOPS = 5;
const MAX_BROWSERS = 10;
const LINKS_PER_HOUR = 10;
const HOUR_MS = 3_600_000;
const LINK_TTL_MS = 600_000;
const MIN_UPLOAD_INTERVAL_MS = 20_000;
const MAX_DAILY_UPLOADS = 2000;
const DAY_MS = 86_400_000;
const STAGED_TTL_MS = DAY_MS;
const RETENTION_DAYS = 90;
const RETENTION_MS = RETENTION_DAYS * DAY_MS;
const MIN_REFRESH_INTERVAL_MS = 60_000;
const SCHEMA_VERSION = 3;

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function bytesEqual(a, b) {
  const left = toBytes(a);
  const right = toBytes(b);
  if (!left || !right || left.byteLength !== right.byteLength) return false;
  for (let i = 0; i < left.byteLength; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function packetMetadata(packet) {
  if (!(packet instanceof ArrayBuffer) || packet.byteLength > MAX_PACKET_BYTES) return null;
  const padded = packet.byteLength - PACKET_OVERHEAD;
  if (padded <= 0 || padded % PADDING_BYTES !== 0) return null;
  const view = new DataView(packet);
  if (view.getUint32(0) !== 0x4f55534e || view.getUint8(4) !== 1 || view.getUint8(21) !== 1) return null;
  const epoch = view.getBigUint64(5);
  const revision = view.getBigUint64(13);
  return epoch > 0n && revision > 0n ? { epoch: epoch.toString(), revision } : null;
}

function partMetadata(packet, expectedIndex) {
  if (!(packet instanceof ArrayBuffer) || packet.byteLength > MAX_PACKET_BYTES) return null;
  const padded = packet.byteLength - V2_OVERHEAD;
  if (padded <= 0 || padded % PADDING_BYTES !== 0) return null;
  const view = new DataView(packet);
  if (view.getUint32(0) !== 0x4f55534e || view.getUint8(4) !== 2 || view.getUint8(21) !== 1) return null;
  const epoch = view.getBigUint64(5);
  const revision = view.getBigUint64(13);
  const partIndex = view.getUint16(22);
  const partCount = view.getUint16(24);
  if (epoch === 0n || revision === 0n) return null;
  if (partCount < MIN_PARTS || partCount > MAX_PARTS) return null;
  if (partIndex >= partCount || partIndex !== expectedIndex) return null;
  const idBytes = new Uint8Array(packet, 26, 32);
  if (idBytes.every(byte => byte === 0)) return null;
  const snapshotId = Array.from(idBytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return { epoch: epoch.toString(), revision, partIndex, partCount, snapshotId };
}

export const validClientId = id => typeof id === 'string' && DESKTOP_ID.test(id);
export const validHash = hash => typeof hash === 'string' && SHA256.test(hash);
export const validRefreshProof = proof => typeof proof === 'string' && REFRESH_PROOF.test(proof);

/** Single indexed read to check whether this Durable Object is already migrated (no DDL/PRAGMA on cold wake). */
export function isSchemaCurrent(storage) {
  try {
    const [row] = [...storage.sql.exec('SELECT version FROM schema_meta WHERE id = 1')];
    return row?.version === SCHEMA_VERSION;
  } catch {
    return false;
  }
}

// Each instance uses the SQLite storage of one user's Durable Object.
// Only the Worker can enroll a desktop after it verifies that user's GitHub identity.
export class SnapshotStore {
  #storage;
  #sql;

  constructor(storage, nowMs = Date.now(), initialized = false) {
    this.#storage = storage;
    this.#sql = storage.sql;
    if (initialized) return;
    storage.transactionSync(() => {
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS desktops (
        id TEXT PRIMARY KEY NOT NULL,
        credential_hash TEXT UNIQUE NOT NULL,
        key_epoch TEXT NOT NULL DEFAULT '1',
        upload_day INTEGER,
        daily_uploads INTEGER NOT NULL DEFAULT 0,
        seen_day INTEGER
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS snapshots (
        desktop_id TEXT PRIMARY KEY NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        revision TEXT NOT NULL,
        received_at_ms INTEGER NOT NULL,
        packet BLOB,
        digest TEXT,
        checked_at_ms INTEGER,
        format INTEGER NOT NULL DEFAULT 1,
        snapshot_id TEXT,
        part_count INTEGER
      ) STRICT`);
      this.#ensureColumn('desktops', 'seen_day', 'INTEGER');
      this.#ensureColumn('snapshots', 'digest', 'TEXT');
      this.#ensureColumn('snapshots', 'checked_at_ms', 'INTEGER');
      this.#migrateSnapshotsV2();
      if (Number.isSafeInteger(nowMs) && nowMs >= 0) {
        this.#sql.exec(
          'UPDATE desktops SET seen_day = ? WHERE upload_day IS NULL AND seen_day IS NULL',
          Math.floor(nowMs / DAY_MS),
        );
      }
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS staged_parts (
        desktop_id TEXT NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        part_index INTEGER NOT NULL,
        revision TEXT NOT NULL,
        part_count INTEGER NOT NULL,
        snapshot_id TEXT NOT NULL,
        digest TEXT NOT NULL,
        received_at_ms INTEGER NOT NULL,
        packet BLOB NOT NULL,
        PRIMARY KEY (desktop_id, part_index)
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS snapshot_parts (
        desktop_id TEXT NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        revision TEXT NOT NULL,
        part_index INTEGER NOT NULL,
        packet BLOB NOT NULL,
        PRIMARY KEY (desktop_id, part_index)
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS browsers (
        id TEXT PRIMARY KEY NOT NULL,
        credential_hash TEXT UNIQUE NOT NULL
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS browser_desktops (
        browser_id TEXT NOT NULL REFERENCES browsers(id) ON DELETE CASCADE,
        desktop_id TEXT NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        PRIMARY KEY (browser_id, desktop_id)
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS link_offers (
        code_hash TEXT PRIMARY KEY NOT NULL,
        desktop_id TEXT NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        key_epoch TEXT NOT NULL,
        expires_at_ms INTEGER NOT NULL
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS refresh_requests (
        desktop_id TEXT PRIMARY KEY NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        requested_at_ms INTEGER NOT NULL,
        claimed_at_ms INTEGER,
        result TEXT CHECK (result IN ('ran', 'deferred')),
        proof TEXT
      ) STRICT`);
      this.#ensureColumn('refresh_requests', 'proof', 'TEXT');
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS link_limits (
        hour INTEGER PRIMARY KEY,
        count INTEGER NOT NULL
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS schema_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL
      ) STRICT`);
      this.#sql.exec(
        'INSERT INTO schema_meta (id, version) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET version = excluded.version',
        SCHEMA_VERSION,
      );
    });
  }

  registerDesktop(id, hash, nowMs = Date.now()) {
    if (!validClientId(id) || !validHash(hash) || !Number.isSafeInteger(nowMs) || nowMs < 0) return false;
    const seenDay = Math.floor(nowMs / DAY_MS);
    return this.#storage.transactionSync(() => Boolean(this.#first(`
      INSERT INTO desktops (id, credential_hash, seen_day)
      SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM desktops) < ?
      ON CONFLICT DO NOTHING RETURNING id`, id, hash, seenDay, MAX_DESKTOPS)));
  }

  authorizeDesktop(id, hash) {
    return Boolean(this.#desktop(id, hash));
  }

  acceptSnapshot(id, hash, packet, receivedAtMs, digest = null) {
    const metadata = packetMetadata(packet);
    if (!metadata || !Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0) return { status: 'invalid_snapshot' };
    if (digest !== null && !validHash(digest)) return { status: 'invalid_snapshot' };
    if (!validClientId(id) || !validHash(hash)) return { status: 'not_authorized' };
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      if (!device) return { status: 'not_authorized' };
      if (device.key_epoch !== metadata.epoch) return { status: 'wrong_epoch' };

      const revision = metadata.revision.toString();
      const day = Math.floor(receivedAtMs / DAY_MS);
      const saved = this.#first('SELECT revision, received_at_ms, digest, format FROM snapshots WHERE desktop_id = ?', id);
      if (saved) {
        if (metadata.revision < BigInt(saved.revision)) return { status: 'revision_conflict' };
        if (revision === saved.revision) {
          if (saved.format !== 1) return { status: 'revision_conflict' };
          const match = saved.digest !== null && digest !== null
            ? saved.digest === digest
            : Boolean(this.#first('SELECT 1 FROM snapshots WHERE desktop_id = ? AND packet = ?', id, packet));
          if (!match) return { status: 'revision_conflict' };
          if (saved.digest === null && digest !== null) {
            this.#sql.exec('UPDATE snapshots SET digest = ? WHERE desktop_id = ?', digest, id);
          }
          return { status: 'duplicate', revision, receivedAtMs: saved.received_at_ms };
        }
        if (receivedAtMs - saved.received_at_ms < MIN_UPLOAD_INTERVAL_MS) return { status: 'rate_limited' };
      }

      const uploads = device.upload_day === day ? device.daily_uploads : 0;
      if (uploads >= MAX_DAILY_UPLOADS) return { status: 'rate_limited' };

      this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
      this.#sql.exec('DELETE FROM snapshot_parts WHERE desktop_id = ?', id);
      this.#sql.exec(`INSERT INTO snapshots (desktop_id, revision, received_at_ms, packet, digest, checked_at_ms, format, snapshot_id, part_count)
        VALUES (?, ?, ?, ?, ?, NULL, 1, NULL, NULL)
        ON CONFLICT (desktop_id) DO UPDATE SET revision = excluded.revision, received_at_ms = excluded.received_at_ms,
        packet = excluded.packet, digest = excluded.digest, checked_at_ms = NULL, format = 1, snapshot_id = NULL, part_count = NULL`,
      id, revision, receivedAtMs, packet, digest);
      this.#sql.exec('UPDATE desktops SET upload_day = ?, daily_uploads = ?, seen_day = ? WHERE id = ?', day, uploads + 1, day, id);
      return { status: 'stored', revision, receivedAtMs };
    });
  }

  acceptSnapshotPart(id, hash, expectedIndex, packet, receivedAtMs, digest) {
    const metadata = partMetadata(packet, expectedIndex);
    if (!metadata || !Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0 || !validHash(digest)) {
      return { status: 'invalid_snapshot' };
    }
    if (!validClientId(id) || !validHash(hash)) return { status: 'not_authorized' };
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      if (!device) return { status: 'not_authorized' };
      if (device.key_epoch !== metadata.epoch) return { status: 'wrong_epoch' };

      const revision = metadata.revision.toString();
      const day = Math.floor(receivedAtMs / DAY_MS);
      const saved = this.#first(
        'SELECT revision, received_at_ms, format, snapshot_id, part_count FROM snapshots WHERE desktop_id = ?',
        id,
      );
      if (saved) {
        if (metadata.revision < BigInt(saved.revision)) return { status: 'revision_conflict' };
        if (revision === saved.revision) {
          if (saved.format !== 2 || saved.snapshot_id !== metadata.snapshotId || saved.part_count !== metadata.partCount) {
            return { status: 'revision_conflict' };
          }
          const existingPart = this.#first(
            'SELECT packet FROM snapshot_parts WHERE desktop_id = ? AND revision = ? AND part_index = ?',
            id, revision, metadata.partIndex,
          );
          if (!existingPart || !bytesEqual(existingPart.packet, packet)) return { status: 'revision_conflict' };
          return {
            status: 'committed',
            duplicate: true,
            revision,
            receivedAtMs: saved.received_at_ms,
            partIndex: metadata.partIndex,
            partCount: metadata.partCount,
          };
        }
        if (receivedAtMs - saved.received_at_ms < MIN_UPLOAD_INTERVAL_MS) return { status: 'rate_limited' };
      }

      let staged = [...this.#sql.exec(
        'SELECT part_index, revision, part_count, snapshot_id, digest FROM staged_parts WHERE desktop_id = ?',
        id,
      )];
      if (staged.length > 0) {
        const stagedRev = BigInt(staged[0].revision);
        if (metadata.revision < stagedRev) return { status: 'revision_conflict' };
        if (metadata.revision > stagedRev) {
          this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
          staged = [];
        } else {
          if (staged[0].snapshot_id !== metadata.snapshotId || staged[0].part_count !== metadata.partCount) {
            return { status: 'revision_conflict' };
          }
          const existing = staged.find(row => row.part_index === metadata.partIndex);
          if (existing) {
            if (existing.digest !== digest) return { status: 'revision_conflict' };
            return {
              status: 'staged_duplicate',
              revision,
              partIndex: metadata.partIndex,
              partCount: metadata.partCount,
              receivedParts: staged.length,
            };
          }
        }
      }

      const uploads = device.upload_day === day ? device.daily_uploads : 0;
      if (uploads >= MAX_DAILY_UPLOADS) return { status: 'rate_limited' };

      const receivedParts = staged.length + 1;
      if (receivedParts < metadata.partCount) {
        this.#sql.exec(
          `INSERT INTO staged_parts (desktop_id, part_index, revision, part_count, snapshot_id, digest, received_at_ms, packet)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id, metadata.partIndex, revision, metadata.partCount, metadata.snapshotId, digest, receivedAtMs, packet,
        );
        return {
          status: 'staged',
          revision,
          partIndex: metadata.partIndex,
          partCount: metadata.partCount,
          receivedParts,
        };
      }

      // Final missing part arrived: commit atomically in this transaction and count one daily upload.
      this.#sql.exec('DELETE FROM snapshot_parts WHERE desktop_id = ?', id);
      this.#sql.exec(
        `INSERT INTO snapshot_parts (desktop_id, revision, part_index, packet)
         SELECT desktop_id, revision, part_index, packet FROM staged_parts WHERE desktop_id = ?`,
        id,
      );
      this.#sql.exec(
        'INSERT INTO snapshot_parts (desktop_id, revision, part_index, packet) VALUES (?, ?, ?, ?)',
        id, revision, metadata.partIndex, packet,
      );
      this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
      this.#sql.exec(
        `INSERT INTO snapshots (desktop_id, revision, received_at_ms, packet, digest, checked_at_ms, format, snapshot_id, part_count)
         VALUES (?, ?, ?, NULL, NULL, NULL, 2, ?, ?)
         ON CONFLICT (desktop_id) DO UPDATE SET revision = excluded.revision, received_at_ms = excluded.received_at_ms,
         packet = NULL, digest = NULL, checked_at_ms = NULL, format = 2, snapshot_id = excluded.snapshot_id, part_count = excluded.part_count`,
        id, revision, receivedAtMs, metadata.snapshotId, metadata.partCount,
      );
      this.#sql.exec('UPDATE desktops SET upload_day = ?, daily_uploads = ?, seen_day = ? WHERE id = ?', day, uploads + 1, day, id);
      return {
        status: 'committed',
        duplicate: false,
        revision,
        receivedAtMs,
        partIndex: metadata.partIndex,
        partCount: metadata.partCount,
      };
    });
  }

  abortSnapshotParts(id, hash) {
    return this.#storage.transactionSync(() => {
      if (!this.#desktop(id, hash)) return { status: 'not_authorized' };
      this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
      return { status: 'aborted' };
    });
  }

  /** Returns the earliest ms timestamp when a snapshot, staged upload, snapshotless desktop, or daily cleanup is due, or null if none. */
  nextCleanupAtMs() {
    const snapshot = this.#first('SELECT MIN(received_at_ms) AS ms FROM snapshots');
    const staged = this.#first('SELECT MIN(received_at_ms) AS ms FROM staged_parts');
    const desktop = this.#first(`SELECT MIN(coalesce(d.upload_day, d.seen_day)) AS day
      FROM desktops d LEFT JOIN snapshots s ON s.desktop_id = d.id
      WHERE s.desktop_id IS NULL AND coalesce(d.upload_day, d.seen_day) IS NOT NULL`);
    const offer = this.#first('SELECT MIN(expires_at_ms) AS ms FROM link_offers');
    const limit = this.#first('SELECT MIN(hour) AS hour FROM link_limits');
    const candidates = [];
    if (snapshot?.ms != null) candidates.push(snapshot.ms + RETENTION_MS);
    if (staged?.ms != null) candidates.push(staged.ms + STAGED_TTL_MS);
    if (desktop?.day != null) candidates.push((desktop.day + RETENTION_DAYS) * DAY_MS);
    if (offer?.ms != null) candidates.push(Math.ceil(offer.ms / DAY_MS) * DAY_MS);
    if (limit?.hour != null) candidates.push(Math.ceil(((limit.hour + 1) * HOUR_MS) / DAY_MS) * DAY_MS);
    return candidates.length > 0 ? Math.min(...candidates) : null;
  }

  /** Deletes expired snapshots/staged parts and removes expired snapshotless desktops/unlinked browsers. Returns true when empty. */
  prune(nowMs) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) return false;
    const cutoffMs = nowMs - RETENTION_MS;
    const stagedCutoffMs = nowMs - STAGED_TTL_MS;
    const cutoffDay = Math.floor(nowMs / DAY_MS) - RETENTION_DAYS;
    return this.#storage.transactionSync(() => {
      this.#sql.exec('DELETE FROM snapshots WHERE received_at_ms <= ?', cutoffMs);
      this.#sql.exec('DELETE FROM snapshot_parts WHERE NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.desktop_id = snapshot_parts.desktop_id AND s.revision = snapshot_parts.revision)');
      this.#sql.exec('DELETE FROM staged_parts WHERE received_at_ms <= ?', stagedCutoffMs);
      this.#sql.exec('DELETE FROM link_offers WHERE expires_at_ms <= ?', nowMs);
      this.#sql.exec('DELETE FROM link_limits WHERE hour < ?', Math.floor(nowMs / HOUR_MS));
      const stale = [...this.#sql.exec(
        `SELECT d.id FROM desktops d LEFT JOIN snapshots s ON s.desktop_id = d.id
         WHERE s.desktop_id IS NULL AND coalesce(d.upload_day, d.seen_day) IS NOT NULL
         AND coalesce(d.upload_day, d.seen_day) <= ?`, cutoffDay,
      )];
      for (const row of stale) this.#removeDesktop(row.id);
      this.#removeUnlinkedBrowsers();
      const remaining = this.#first('SELECT count(*) AS count FROM desktops')?.count ?? 0;
      return remaining === 0;
    });
  }

  openBrowserCount(desktopId, uniqueHashes) {
    if (!validClientId(desktopId) || !Array.isArray(uniqueHashes)) return 0;
    const hashes = uniqueHashes.filter(validHash);
    if (hashes.length === 0) return 0;
    const placeholders = hashes.map(() => '?').join(', ');
    const row = this.#first(
      `SELECT COUNT(DISTINCT b.id) AS count
       FROM browsers b
       JOIN browser_desktops bd ON bd.browser_id = b.id
       WHERE bd.desktop_id = ? AND b.credential_hash IN (${placeholders})`,
      desktopId,
      ...hashes,
    );
    return row?.count ?? 0;
  }

  advanceEpoch(id, hash) {
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      return device ? this.#advanceEpoch(id, device.key_epoch) : null;
    });
  }

  revokeDesktop(id, hash) {
    if (!validClientId(id)) return false;
    return this.#storage.transactionSync(() => {
      if (!this.hasDesktop(hash) || !this.#first('SELECT 1 FROM desktops WHERE id = ?', id)) return false;
      this.#removeDesktop(id);
      this.#removeUnlinkedBrowsers();
      return true;
    });
  }

  hasDesktop(hash) {
    return validHash(hash) && Boolean(this.#first('SELECT 1 FROM desktops WHERE credential_hash = ?', hash));
  }

  listDesktops(hash) {
    if (!this.hasDesktop(hash)) return null;
    return [...this.#sql.exec('SELECT id AS desktopId, key_epoch AS keyEpoch FROM desktops ORDER BY id')];
  }

  desktopState(id, hash) {
    const device = this.#desktop(id, hash);
    if (!device) return null;
    const browsers = [...this.#sql.exec(`SELECT browser_id AS browserId FROM browser_desktops
      WHERE desktop_id = ? ORDER BY browser_id`, id)];
    return { keyEpoch: device.key_epoch, browsers };
  }

  issueLink(id, hash, keyEpoch, codeHash, now) {
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      if (!device) return { status: 'not_authorized' };
      if (device.key_epoch !== keyEpoch) return { status: 'wrong_epoch' };
      const hour = Math.floor(now / HOUR_MS);
      this.#sql.exec('DELETE FROM link_limits WHERE hour < ?', hour);
      const allowance = this.#first(`INSERT INTO link_limits (hour, count) VALUES (?, 1)
        ON CONFLICT (hour) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count`, hour, LINKS_PER_HOUR);
      if (!allowance) return { status: 'rate_limited' };
      this.#sql.exec('DELETE FROM link_offers WHERE expires_at_ms <= ?', now);
      const expiresAtMs = now + LINK_TTL_MS;
      this.#sql.exec('INSERT INTO link_offers VALUES (?, ?, ?, ?)', codeHash, id, keyEpoch, expiresAtMs);
      return { status: 'issued', expiresAtMs };
    });
  }

  redeemLink(codeHash, newId, newHash, previousHash, now) {
    return this.#storage.transactionSync(() => {
      const offer = this.#first(`SELECT o.desktop_id, o.key_epoch FROM link_offers o
        JOIN desktops d ON d.id = o.desktop_id AND d.key_epoch = o.key_epoch
        WHERE o.code_hash = ? AND o.expires_at_ms > ?`, codeHash, now);
      if (!offer) return { status: 'not_authorized' };
      const existing = this.#browser(previousHash);
      const browserId = existing?.id ?? newId;
      if (!existing) {
        const created = this.#first(`INSERT INTO browsers (id, credential_hash)
          SELECT ?, ? WHERE (SELECT COUNT(*) FROM browsers) < ? RETURNING id`, newId, newHash, MAX_BROWSERS);
        if (!created) return { status: 'too_many_browsers' };
      }
      this.#sql.exec('INSERT INTO browser_desktops VALUES (?, ?) ON CONFLICT DO NOTHING', browserId, offer.desktop_id);
      this.#sql.exec('DELETE FROM link_offers WHERE code_hash = ?', codeHash);
      return { status: 'linked', browserId, desktopId: offer.desktop_id, keyEpoch: offer.key_epoch, reused: Boolean(existing) };
    });
  }

  browserState(hash) {
    const browser = this.#browser(hash);
    if (!browser) return null;
    const desktops = [...this.#sql.exec(`SELECT d.id AS desktopId, d.key_epoch AS keyEpoch,
      s.revision, s.received_at_ms AS receivedAtMs, s.format, s.part_count AS partCount,
      r.requested_at_ms AS requestedAtMs, r.claimed_at_ms AS claimedAtMs, r.result FROM browser_desktops bd
      JOIN desktops d ON d.id = bd.desktop_id LEFT JOIN snapshots s ON s.desktop_id = d.id
      LEFT JOIN refresh_requests r ON r.desktop_id = d.id
      WHERE bd.browser_id = ? ORDER BY d.id`, browser.id)].map(({ requestedAtMs, claimedAtMs, result, format, partCount, ...row }) => ({
      ...row,
      ...(format === 2 ? { partCount } : {}),
      refresh: requestedAtMs === null ? null : { requestedAtMs, claimedAtMs, result },
    }));
    return { browserId: browser.id, desktops };
  }

  // A linked browser asks its desktop to collect (OU-SYNC-017). The proof is relayed unread: only the desktop has its key (OU-SYNC-018).
  requestRefresh(id, hash, now, proof) {
    if (!validClientId(id) || !Number.isSafeInteger(now) || now < 0) return { status: 'not_authorized' };
    return this.#storage.transactionSync(() => {
      const browser = this.#browser(hash);
      if (!browser || !this.#first('SELECT 1 FROM browser_desktops WHERE browser_id = ? AND desktop_id = ?', browser.id, id)) {
        return { status: 'not_authorized' };
      }
      const saved = this.#first('SELECT requested_at_ms FROM refresh_requests WHERE desktop_id = ?', id);
      if (saved && now - saved.requested_at_ms < MIN_REFRESH_INTERVAL_MS) return { status: 'rate_limited' };
      this.#sql.exec(`INSERT INTO refresh_requests (desktop_id, requested_at_ms, proof) VALUES (?, ?, ?)
        ON CONFLICT (desktop_id) DO UPDATE SET requested_at_ms = excluded.requested_at_ms,
        claimed_at_ms = NULL, result = NULL, proof = excluded.proof`, id, now, proof);
      return { status: 'requested', requestedAtMs: now };
    });
  }

  // The desktop takes an unclaimed request at most once. One from before proofs existed has none and stays here.
  claimRefresh(id, hash, now) {
    return this.#storage.transactionSync(() => {
      if (!this.#desktop(id, hash)) return { status: 'not_authorized' };
      const claimed = this.#first(`UPDATE refresh_requests SET claimed_at_ms = ?
        WHERE desktop_id = ? AND claimed_at_ms IS NULL AND proof IS NOT NULL RETURNING proof`, now, id);
      return { status: 'loaded', requested: Boolean(claimed), proof: claimed?.proof };
    });
  }

  reportRefresh(id, hash, ran) {
    return this.#storage.transactionSync(() => {
      if (!this.#desktop(id, hash)) return { status: 'not_authorized' };
      const updated = this.#first(`UPDATE refresh_requests SET result = ?
        WHERE desktop_id = ? AND claimed_at_ms IS NOT NULL AND result IS NULL RETURNING desktop_id`, ran ? 'ran' : 'deferred', id);
      return updated ? { status: 'reported' } : { status: 'not_found' };
    });
  }

  browserSnapshot(id, hash) {
    const row = this.#first(`SELECT d.key_epoch AS keyEpoch, s.revision, s.received_at_ms AS receivedAtMs,
      s.packet, s.format, s.snapshot_id AS snapshotId, s.part_count AS partCount
      FROM browsers b JOIN browser_desktops bd ON bd.browser_id = b.id
      JOIN desktops d ON d.id = bd.desktop_id
      LEFT JOIN snapshots s ON s.desktop_id = bd.desktop_id
      WHERE b.credential_hash = ? AND bd.desktop_id = ?`, hash, id);
    if (!row) return { status: 'not_authorized' };
    if (row.format === 2 && row.revision !== null) {
      return {
        status: 'saved',
        format: 2,
        revision: row.revision,
        keyEpoch: row.keyEpoch,
        snapshotId: row.snapshotId,
        partCount: row.partCount,
        receivedAtMs: row.receivedAtMs,
      };
    }
    return row.packet ? { status: 'saved', format: 1, packet: row.packet } : { status: 'not_found' };
  }

  browserSnapshotPart(id, hash, revision, partIndex) {
    if (!validClientId(id) || !Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= MAX_PARTS) {
      return { status: 'not_found' };
    }
    const row = this.#first(`SELECT sp.packet
      FROM browsers b
      JOIN browser_desktops bd ON bd.browser_id = b.id
      JOIN snapshots s ON s.desktop_id = bd.desktop_id
      JOIN snapshot_parts sp ON sp.desktop_id = s.desktop_id AND sp.revision = s.revision
      WHERE b.credential_hash = ? AND bd.desktop_id = ?
        AND s.format = 2 AND s.revision = ? AND sp.part_index = ? AND sp.part_index < s.part_count`,
    hash, id, revision, partIndex);
    if (!row) {
      const owns = this.#first(`SELECT 1 FROM browsers b JOIN browser_desktops bd ON bd.browser_id = b.id
        WHERE b.credential_hash = ? AND bd.desktop_id = ?`, hash, id);
      return owns ? { status: 'not_found' } : { status: 'not_authorized' };
    }
    return { status: 'saved', packet: row.packet };
  }

  revokeBrowser(hash) {
    return this.#storage.transactionSync(() => {
      const browser = this.#browser(hash);
      if (!browser) return false;
      this.#removeBrowser(browser.id);
      return true;
    });
  }

  revokeBrowserFromDesktop(id, hash, browserId) {
    return this.#storage.transactionSync(() => {
      if (!this.#desktop(id, hash) || !this.#first(
        'SELECT 1 FROM browser_desktops WHERE browser_id = ? AND desktop_id = ?', browserId, id,
      )) return false;
      this.#removeBrowser(browserId);
      return true;
    });
  }

  #advanceEpoch(id, current) {
    if (BigInt(current) === MAX_EPOCH) return null;
    const next = (BigInt(current) + 1n).toString();
    this.#sql.exec('UPDATE desktops SET key_epoch = ? WHERE id = ?', next, id);
    this.#sql.exec('DELETE FROM snapshots WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM snapshot_parts WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM link_offers WHERE desktop_id = ?', id);
    return next;
  }

  #ensureColumn(table, name, type) {
    const exists = [...this.#sql.exec(`PRAGMA table_info(${table})`)].some(row => row.name === name);
    if (!exists) this.#sql.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }

  #migrateSnapshotsV2() {
    const cols = [...this.#sql.exec('PRAGMA table_info(snapshots)')];
    const hasFormat = cols.some(row => row.name === 'format');
    const packetCol = cols.find(row => row.name === 'packet');
    if (hasFormat && packetCol?.notnull === 0) return;
    this.#sql.exec(`CREATE TABLE snapshots_v2 (
      desktop_id TEXT PRIMARY KEY NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
      revision TEXT NOT NULL,
      received_at_ms INTEGER NOT NULL,
      packet BLOB,
      digest TEXT,
      checked_at_ms INTEGER,
      format INTEGER NOT NULL DEFAULT 1,
      snapshot_id TEXT,
      part_count INTEGER
    ) STRICT`);
    this.#sql.exec(`INSERT INTO snapshots_v2 (desktop_id, revision, received_at_ms, packet, digest, checked_at_ms, format, snapshot_id, part_count)
      SELECT desktop_id, revision, received_at_ms, packet, digest, checked_at_ms, 1, NULL, NULL FROM snapshots`);
    this.#sql.exec('DROP TABLE snapshots');
    this.#sql.exec('ALTER TABLE snapshots_v2 RENAME TO snapshots');
  }

  #removeBrowser(id) {
    const desktops = [...this.#sql.exec(`SELECT d.id, d.key_epoch FROM browser_desktops bd
      JOIN desktops d ON d.id = bd.desktop_id WHERE bd.browser_id = ?`, id)];
    this.#sql.exec('DELETE FROM browser_desktops WHERE browser_id = ?', id);
    this.#sql.exec('DELETE FROM browsers WHERE id = ?', id);
    for (const desktop of desktops) {
      if (!this.#advanceEpoch(desktop.id, desktop.key_epoch)) this.#removeDesktop(desktop.id);
    }
    this.#removeUnlinkedBrowsers();
  }

  #removeDesktop(id) {
    this.#sql.exec('DELETE FROM snapshots WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM snapshot_parts WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM staged_parts WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM refresh_requests WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM link_offers WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM browser_desktops WHERE desktop_id = ?', id);
    this.#sql.exec('DELETE FROM desktops WHERE id = ?', id);
  }

  #removeUnlinkedBrowsers() {
    this.#sql.exec('DELETE FROM browsers WHERE NOT EXISTS (SELECT 1 FROM browser_desktops WHERE browser_id = browsers.id)');
  }

  #browser(hash) {
    return validHash(hash) ? this.#first('SELECT id FROM browsers WHERE credential_hash = ?', hash) : undefined;
  }

  #desktop(id, hash) {
    if (!validClientId(id) || !validHash(hash)) return undefined;
    return this.#first('SELECT key_epoch, upload_day, daily_uploads FROM desktops WHERE id = ? AND credential_hash = ?', id, hash);
  }

  #first(statement, ...bindings) {
    const [row] = [...this.#sql.exec(statement, ...bindings)];
    return row;
  }
}
