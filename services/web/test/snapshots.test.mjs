import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { SnapshotStore } from '../src/snapshots.mjs';

const NOW = Date.UTC(2026, 10, 26);
const DEVICE = '12345678-1234-4abc-9def-000000000001';
const OTHER = '12345678-1234-4abc-9def-000000000002';
const AUTH = createHash('sha256').update('synthetic desktop credential').digest('hex');
const OTHER_AUTH = createHash('sha256').update('different synthetic credential').digest('hex');
const ROOT = Buffer.alloc(32, 7);
const VECTOR = JSON.parse(readFileSync(new URL('./fixtures/snapshot-v1.json', import.meta.url), 'utf8'));

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const storage = {
    sql: {
      // Cloudflare accepts ArrayBuffer for BLOBs. The Node binding expects a view.
      exec: (statement, ...bindings) => db.prepare(statement).all(...bindings.map(value =>
        value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
    },
    transactionSync(callback) {
      db.exec('BEGIN');
      try {
        const result = callback();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, store: new SnapshotStore(storage) };
}

function packet({ epoch = 1n, revision = 2n, sample = 'synthetic reading', nonce = randomBytes(12),
  gzip = gzipSync(Buffer.from(JSON.stringify({ sample })), { level: 1 }) } = {}) {
  const header = Buffer.alloc(22);
  header.write('OUSN');
  header[4] = 1;
  header.writeBigUInt64BE(epoch, 5);
  header.writeBigUInt64BE(revision, 13);
  header[21] = 1;
  const padded = Buffer.alloc(4096);
  padded.writeUInt32BE(gzip.length);
  gzip.copy(padded, 4);
  const key = createCipheriv('aes-256-gcm', ROOT, nonce);
  key.setAAD(Buffer.concat([header, Buffer.from(DEVICE.replaceAll('-', ''), 'hex')]));
  return Uint8Array.from(Buffer.concat([header, nonce, key.update(padded), key.final(), key.getAuthTag()])).buffer;
}

test('admits the shared Rust encryption vector', t => {
  const { store } = fixture(t);
  const bytes = packet({ nonce: Buffer.alloc(12, 8), gzip: Buffer.from(VECTOR.gzip, 'hex') });
  const buffer = Buffer.from(bytes);
  assert.equal(buffer.subarray(34, 66).toString('hex'), VECTOR.prefix);
  assert.equal(buffer.subarray(-16).toString('hex'), VECTOR.tag);
  store.registerDesktop(DEVICE, AUTH);
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, bytes, NOW).status, 'stored');
});

test('stores only opaque packet bytes and encodes the full revision without rounding', t => {
  const { db, store } = fixture(t);
  assert.equal(store.registerDesktop(DEVICE, AUTH), true);
  const bytes = packet({ revision: (1n << 64n) - 1n });
  assert.deepEqual(store.acceptSnapshot(DEVICE, AUTH, bytes, NOW), {
    status: 'stored', revision: '18446744073709551615', receivedAtMs: NOW,
  });
  const row = db.prepare('SELECT revision, packet FROM snapshots').get();
  assert.equal(row.revision, '18446744073709551615');
  assert.deepEqual(row.packet, new Uint8Array(bytes));
  assert.equal(Buffer.from(row.packet).includes('synthetic reading'), false);
  assert.equal(Buffer.from(row.packet).includes(ROOT), false);
});

test('duplicate uploads return the original receipt while older or altered revisions cannot replace it', t => {
  const { db, store } = fixture(t);
  store.registerDesktop(DEVICE, AUTH);
  const first = packet();
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, first, NOW).status, 'stored');
  assert.deepEqual(store.acceptSnapshot(DEVICE, AUTH, first, NOW + 1), {
    status: 'duplicate', revision: '2', receivedAtMs: NOW,
  });
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 1n }), NOW + 1).status, 'revision_conflict');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ sample: 'changed' }), NOW + 1).status, 'revision_conflict');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 19_999).status, 'rate_limited');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 20_000).status, 'stored');
  assert.equal(db.prepare('SELECT revision FROM snapshots').get().revision, '3');
  assert.equal(db.prepare('SELECT count(*) AS count FROM snapshots').get().count, 1);
});

test('verifies device credential and epoch during every write and revocation', t => {
  const { db, store } = fixture(t);
  store.registerDesktop(DEVICE, AUTH);
  store.registerDesktop(OTHER, OTHER_AUTH);
  assert.equal(store.acceptSnapshot(DEVICE, OTHER_AUTH, packet(), NOW).status, 'not_authorized');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ epoch: 2n }), NOW).status, 'wrong_epoch');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet(), NOW).status, 'stored');
  assert.equal(store.advanceEpoch(DEVICE, AUTH), '2');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 20_000).status, 'wrong_epoch');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ epoch: 2n, revision: 3n }), NOW + 20_000).status, 'stored');
  assert.equal(store.revokeDesktop(DEVICE, OTHER_AUTH), false);
  assert.equal(store.revokeDesktop(DEVICE, AUTH), true);
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ epoch: 2n, revision: 4n }), NOW + 40_000).status, 'not_authorized');
  assert.equal(db.prepare('SELECT count(*) AS count FROM snapshots').get().count, 0);
  assert.equal(db.prepare('SELECT id FROM desktops').get().id, OTHER);
});

test('refuses malformed headers, zero counters, and incorrect packet lengths before any write', t => {
  const { db, store } = fixture(t);
  store.registerDesktop(DEVICE, AUTH);
  const valid = packet();
  const unsupported = valid.slice(0);
  new Uint8Array(unsupported)[21] = 2;
  for (const malformed of [valid.slice(0, -1), valid.slice(0, 34), unsupported,
    packet({ revision: 0n }), packet({ epoch: 0n }), new ArrayBuffer(1_048_577)]) {
    assert.equal(store.acceptSnapshot(DEVICE, AUTH, malformed, NOW).status, 'invalid_snapshot');
  }
  assert.equal(db.prepare('SELECT count(*) AS count FROM snapshots').get().count, 0);
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, valid, NOW).status, 'stored');
});

test('limits enrollment and refuses credentials with trailing characters', t => {
  const { db, store } = fixture(t);
  assert.equal(store.registerDesktop(DEVICE + '\n', AUTH), false);
  assert.equal(store.registerDesktop(DEVICE, AUTH + '\n'), false);
  for (let number = 1; number <= 6; number++) {
    const id = '12345678-1234-4abc-9def-00000000000' + number;
    const hash = createHash('sha256').update(id).digest('hex');
    assert.equal(store.registerDesktop(id, hash), number <= 5);
  }
  assert.equal(db.prepare('SELECT count(*) AS count FROM desktops').get().count, 5);
});

test('counts accepted uploads at the UTC daily limit and preserves genuine retries', t => {
  const { db, store } = fixture(t);
  store.registerDesktop(DEVICE, AUTH);
  db.prepare('UPDATE desktops SET upload_day = ?, daily_uploads = 1999').run(Math.floor(NOW / 86_400_000));
  const last = packet();
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, last, NOW).status, 'stored');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, last, NOW + 20_000).status, 'duplicate');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 20_000).status, 'rate_limited');
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 86_400_000).status, 'stored');
  assert.equal(db.prepare('SELECT daily_uploads FROM desktops').get().daily_uploads, 1);
});

test('a storage failure preserves the previously accepted bytes and upload count', t => {
  const { db, store } = fixture(t);
  store.registerDesktop(DEVICE, AUTH);
  const first = packet();
  assert.equal(store.acceptSnapshot(DEVICE, AUTH, first, NOW).status, 'stored');
  db.exec(`CREATE TRIGGER refuse_upload_counter BEFORE UPDATE OF daily_uploads ON desktops
    BEGIN SELECT RAISE(ABORT, 'synthetic storage failure'); END`);
  assert.throws(() => store.acceptSnapshot(DEVICE, AUTH, packet({ revision: 3n }), NOW + 20_000), /synthetic storage failure/);
  const saved = db.prepare('SELECT revision, packet FROM snapshots').get();
  assert.equal(saved.revision, '2');
  assert.deepEqual(saved.packet, new Uint8Array(first));
  assert.equal(db.prepare('SELECT daily_uploads FROM desktops').get().daily_uploads, 1);
});
