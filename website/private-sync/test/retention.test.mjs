// AT-124 / OU-SYNC-021. Restart the Durable Object before each alarm.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCipheriv } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Workspace } from '../src/worker.mjs';
import { sqliteFixture } from './support/sqlite.mjs';

const day = 86_400_000;
const start = Date.UTC(2026, 0, 1);
const id = '11111111-1111-4111-8111-111111111111';
const auth = 'a'.repeat(64);

function packet(revision) {
  const header = Buffer.alloc(22);
  header.write('OUSN');
  header[4] = header[21] = 1;
  header.writeBigUInt64BE(1n, 5);
  header.writeBigUInt64BE(BigInt(revision), 13);
  const nonce = Buffer.alloc(12, revision);
  const data = gzipSync(JSON.stringify({ sample: revision }));
  const padded = Buffer.alloc(4096);
  padded.writeUInt32BE(data.length);
  data.copy(padded, 4);
  const cipher = createCipheriv('aes-256-gcm', Buffer.alloc(32, 7), nonce);
  cipher.setAAD(Buffer.concat([header, Buffer.from(id.replaceAll('-', ''), 'hex')]));
  return Uint8Array.from(Buffer.concat([header, nonce, cipher.update(padded), cipher.final(), cipher.getAuthTag()])).buffer;
}

for (const replaced of [false, true]) {
  test('AT-124 snapshot age follows the latest revision after ' + (replaced ? 'replacement' : 'duplicate delivery'), async t => {
    const { db, state } = sqliteFixture(t);
    let now = start;
    t.mock.method(Date, 'now', () => now);
    let next;
    state.storage.setAlarm = async time => { next = Number(time); };
    const account = new Workspace(state);
    assert.equal(account.request('register', [auth, id]).status, 'registered');
    const upload = revision => account.request('upload', [auth, id, packet(revision), now]).status;
    assert.equal(upload(1), 'stored');
    assert.ok(next > start && next <= start + 90 * day);
    now += 80 * day;
    assert.equal(upload(replaced ? 2 : 1), replaced ? 'stored' : 'duplicate');
    const revisions = () => db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='snapshots'").get()
      ? db.prepare('SELECT revision FROM snapshots').all().map(r => Number(r.revision)) : [];
    const fire = async days => {
      now = start + days * day;
      next = undefined;
      await new Workspace(state).alarm({ retryCount: 0, isRetry: false });
    };
    await fire(89);
    assert.deepEqual(revisions(), [replaced ? 2 : 1]);
    assert.ok(next > now && next <= start + (replaced ? 170 : 90) * day, 'a live snapshot needs another cleanup alarm');
    await fire(91);
    assert.deepEqual(revisions(), replaced ? [2] : []);
    if (replaced) {
      await fire(171);
      assert.deepEqual(revisions(), []);
    }
  });
}
