const DESKTOP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MAX_PACKET_BYTES = 1024 * 1024;
const PACKET_OVERHEAD = 22 + 12 + 16;
const PADDING_BYTES = 4096;
const MAX_EPOCH = (1n << 64n) - 1n;
const MAX_DESKTOPS = 5;
const MIN_UPLOAD_INTERVAL_MS = 20_000;
const MAX_DAILY_UPLOADS = 2000;
const DAY_MS = 86_400_000;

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

function validCredential(id, hash) {
  return typeof id === 'string' && DESKTOP_ID.test(id) && typeof hash === 'string' && SHA256.test(hash);
}

// Each instance uses the SQLite storage of one user's Durable Object.
// Only the Worker can enroll a desktop after it verifies that user's GitHub identity.
export class SnapshotStore {
  #storage;
  #sql;

  constructor(storage) {
    this.#storage = storage;
    this.#sql = storage.sql;
    storage.transactionSync(() => {
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS desktops (
        id TEXT PRIMARY KEY NOT NULL,
        credential_hash TEXT UNIQUE NOT NULL,
        key_epoch TEXT NOT NULL DEFAULT '1',
        upload_day INTEGER,
        daily_uploads INTEGER NOT NULL DEFAULT 0
      ) STRICT`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS snapshots (
        desktop_id TEXT PRIMARY KEY NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
        revision TEXT NOT NULL,
        received_at_ms INTEGER NOT NULL,
        packet BLOB NOT NULL
      ) STRICT`);
    });
  }

  registerDesktop(id, hash) {
    if (!validCredential(id, hash)) return false;
    return this.#storage.transactionSync(() => Boolean(this.#first(`
      INSERT INTO desktops (id, credential_hash)
      SELECT ?, ? WHERE (SELECT COUNT(*) FROM desktops) < ?
      ON CONFLICT DO NOTHING RETURNING id`, id, hash, MAX_DESKTOPS)));
  }

  acceptSnapshot(id, hash, packet, receivedAtMs) {
    const metadata = packetMetadata(packet);
    if (!metadata || !Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0) return { status: 'invalid_snapshot' };
    if (!validCredential(id, hash)) return { status: 'not_authorized' };
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      if (!device) return { status: 'not_authorized' };
      if (device.key_epoch !== metadata.epoch) return { status: 'wrong_epoch' };

      const revision = metadata.revision.toString();
      const saved = this.#first('SELECT revision, received_at_ms FROM snapshots WHERE desktop_id = ?', id);
      if (saved) {
        if (metadata.revision < BigInt(saved.revision)) return { status: 'revision_conflict' };
        if (revision === saved.revision) {
          const match = this.#first('SELECT 1 FROM snapshots WHERE desktop_id = ? AND packet = ?', id, packet);
          return match ? { status: 'duplicate', revision, receivedAtMs: saved.received_at_ms } : { status: 'revision_conflict' };
        }
        if (receivedAtMs - saved.received_at_ms < MIN_UPLOAD_INTERVAL_MS) return { status: 'rate_limited' };
      }

      const day = Math.floor(receivedAtMs / DAY_MS);
      const uploads = device.upload_day === day ? device.daily_uploads : 0;
      if (uploads >= MAX_DAILY_UPLOADS) return { status: 'rate_limited' };

      this.#sql.exec(`INSERT INTO snapshots (desktop_id, revision, received_at_ms, packet) VALUES (?, ?, ?, ?)
        ON CONFLICT (desktop_id) DO UPDATE SET revision = excluded.revision, received_at_ms = excluded.received_at_ms,
        packet = excluded.packet`, id, revision, receivedAtMs, packet);
      this.#sql.exec('UPDATE desktops SET upload_day = ?, daily_uploads = ? WHERE id = ?', day, uploads + 1, id);
      return { status: 'stored', revision, receivedAtMs };
    });
  }

  advanceEpoch(id, hash) {
    if (!validCredential(id, hash)) return null;
    return this.#storage.transactionSync(() => {
      const device = this.#desktop(id, hash);
      if (!device || BigInt(device.key_epoch) === MAX_EPOCH) return null;
      const epoch = (BigInt(device.key_epoch) + 1n).toString();
      this.#sql.exec('UPDATE desktops SET key_epoch = ? WHERE id = ?', epoch, id);
      return epoch;
    });
  }

  revokeDesktop(id, hash) {
    if (!validCredential(id, hash)) return false;
    return this.#storage.transactionSync(() => {
      if (!this.#desktop(id, hash)) return false;
      this.#sql.exec('DELETE FROM snapshots WHERE desktop_id = ?', id);
      this.#sql.exec('DELETE FROM desktops WHERE id = ?', id);
      return true;
    });
  }

  #desktop(id, hash) {
    return this.#first('SELECT key_epoch, upload_day, daily_uploads FROM desktops WHERE id = ? AND credential_hash = ?', id, hash);
  }

  #first(statement, ...bindings) {
    const [row] = [...this.#sql.exec(statement, ...bindings)];
    return row;
  }
}
