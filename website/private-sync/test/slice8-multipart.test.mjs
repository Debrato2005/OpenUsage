// Slice 8 backend Private Sync Worker acceptance tests (non-UI):
// - Versioned multipart snapshot contract (OUSN format 2, SRS §17, OU-SCALE-002, OU-SYNC-008, AT-138):
//   authenticated header+device AAD, bounds checks before buffering, out-of-order staging, idempotent
//   retransmission, conflicting/mixed/expired/revoked part refusal, atomic commit only after all parts,
//   revision-pinned browser reads (never combining revisions), pause/revocation/epoch/deletion staging
//   invalidation, incomplete upload retention expiry, and rate-limit accounting once per committed revision.
// - Hosted Community Weather public proxy on Website Worker (SC-056 item 6, OU-INS-005/006, OU-WEB-006):
//   GET /api/public/weather strips credentials, validates params, uses BOARD service binding or BOARD_ORIGIN,
//   refuses POST/enrollment, and returns only eligible aggregate JSON.
// Synthetic data only, fixed clocks, local SQLite DO stand-in, no external network, no sleeps.
import assert from 'node:assert/strict';
import { checkReadBinding, edgeCache } from '../../../tests/support/edge-cache.mjs';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import test from 'node:test';
import { handle, Workspace } from '../src/worker.mjs';
import { sqliteFixture } from './support/sqlite.mjs';

const WEATHER_PROVIDERS = [
  'codex',
  'claude',
  'gemini',
  'antigravity',
  'github-copilot',
  'kiro',
  'openrouter',
  'glm',
  'deepseek',
  'kimi',
  'minimax',
  'cline',
];

const EXPECTED_WEB_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const ORIGIN = 'https://workspace.invalid';
const BOARD_ORIGIN = 'https://board.invalid';
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const DAY_MS = 86_400_000;
const GITHUB = 'gho_' + 'a'.repeat(36);
const OTHER_GITHUB = 'gho_' + 'b'.repeat(36);
const ROOT_KEY = Buffer.alloc(32, 0x42);

// Version 2 multipart packet wire format (SRS §17):
//   [0..4]   magic "OUSN" (0x4f55534e)
//   [4]      format = 2
//   [5..13]  key_epoch (u64 BE, >= 1)
//   [13..21] revision (u64 BE, >= 1)
//   [21]     schema_version = 1
//   [22..24] part_index (u16 BE, 0 <= part_index < part_count)
//   [24..26] part_count (u16 BE, 2 <= part_count <= 16)
//   [26..58] snapshot_id (32 bytes, non-zero common identity shared by every part of this revision)
//   [58..70] nonce (12 bytes, unique per part)
//   [70..len-16] ciphertext (multiple of 4096 bytes; total packet <= 1 MiB)
//   [len-16..len] AES-256-GCM tag (16 bytes)
//   AAD = header[0..58] || uuid_bytes(device_id) (74 bytes)
const V2_HEADER_LEN = 58;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const PADDING = 4096;

function uuidBytes(id) {
  return Buffer.from(id.replaceAll('-', ''), 'hex');
}

function sealV1Packet(desktopId, payloadObj, { revision = 1n, epoch = 1n, key = ROOT_KEY } = {}) {
  const header = Buffer.alloc(22);
  header.write('OUSN');
  header[4] = 1;
  header.writeBigUInt64BE(epoch, 5);
  header.writeBigUInt64BE(revision, 13);
  header[21] = 1;
  const gzip = gzipSync(Buffer.from(JSON.stringify(payloadObj)));
  const paddedLen = Math.ceil((4 + gzip.length) / PADDING) * PADDING;
  const padded = Buffer.alloc(paddedLen);
  padded.writeUInt32BE(gzip.length, 0);
  gzip.copy(padded, 4);
  const nonce = randomBytes(NONCE_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.concat([header, uuidBytes(desktopId)]));
  return Buffer.concat([header, nonce, cipher.update(padded), cipher.final(), cipher.getAuthTag()]);
}

function sealMultipartParts(desktopId, payloadObj, {
  revision = 2n,
  epoch = 1n,
  partCount = 3,
  snapshotId = Buffer.alloc(32, 0xab),
  key = ROOT_KEY,
} = {}) {
  const gzip = gzipSync(Buffer.from(JSON.stringify(payloadObj)));
  const rawTotal = 4 + gzip.length;
  // Ensure each part has a non-empty multiple of 4096 bytes.
  const minTotal = partCount * PADDING;
  const paddedLen = Math.max(minTotal, Math.ceil(rawTotal / PADDING) * PADDING);
  const padded = Buffer.alloc(paddedLen);
  padded.writeUInt32BE(gzip.length, 0);
  gzip.copy(padded, 4);

  const totalBlocks = paddedLen / PADDING;
  const baseBlocks = Math.floor(totalBlocks / partCount);
  const extraBlocks = totalBlocks % partCount;
  const parts = [];
  let offset = 0;
  for (let index = 0; index < partCount; index++) {
    const blocks = baseBlocks + (index < extraBlocks ? 1 : 0);
    const slice = padded.subarray(offset, offset + blocks * PADDING);
    offset += slice.length;
    const header = Buffer.alloc(V2_HEADER_LEN);
    header.write('OUSN');
    header[4] = 2;
    header.writeBigUInt64BE(epoch, 5);
    header.writeBigUInt64BE(revision, 13);
    header[21] = 1;
    header.writeUInt16BE(index, 22);
    header.writeUInt16BE(partCount, 24);
    snapshotId.copy(header, 26);
    const nonce = randomBytes(NONCE_LEN);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.concat([header, uuidBytes(desktopId)]));
    parts.push(Buffer.concat([header, nonce, cipher.update(slice), cipher.final(), cipher.getAuthTag()]));
  }
  return { parts, snapshotIdHex: snapshotId.toString('hex') };
}

function openMultipartParts(desktopId, expectedEpoch, expectedRevision, expectedSnapshotIdHex, partBuffers, key = ROOT_KEY) {
  const plains = [];
  const count = partBuffers.length;
  for (let index = 0; index < count; index++) {
    const buf = Buffer.from(partBuffers[index]);
    const header = buf.subarray(0, V2_HEADER_LEN);
    assert.equal(header.subarray(0, 4).toString(), 'OUSN');
    assert.equal(header[4], 2);
    assert.equal(header.readBigUInt64BE(5), expectedEpoch);
    assert.equal(header.readBigUInt64BE(13), expectedRevision);
    assert.equal(header[21], 1);
    assert.equal(header.readUInt16BE(22), index);
    assert.equal(header.readUInt16BE(24), count);
    assert.equal(header.subarray(26, 58).toString('hex'), expectedSnapshotIdHex);
    const nonce = buf.subarray(V2_HEADER_LEN, V2_HEADER_LEN + NONCE_LEN);
    const body = buf.subarray(V2_HEADER_LEN + NONCE_LEN, buf.length - TAG_LEN);
    const tag = buf.subarray(buf.length - TAG_LEN);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(Buffer.concat([header, uuidBytes(desktopId)]));
    decipher.setAuthTag(tag);
    plains.push(Buffer.concat([decipher.update(body), decipher.final()]));
  }
  const full = Buffer.concat(plains);
  const gzipLen = full.readUInt32BE(0);
  return JSON.parse(gunzipSync(full.subarray(4, 4 + gzipLen)).toString('utf8'));
}

function makeFixture(t) {
  const accounts = new Map();
  const wsEvents = [];
  let alarmAt;
  const env = {
    WEB_ORIGIN: ORIGIN,
    BOARD_ORIGIN,
    PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
    PRIVATE_WORKSPACES: {
      getByName(name) {
        if (!accounts.has(name)) {
          const { db, state } = sqliteFixture(t);
          const sockets = new Set();
          state.getWebSockets = () => [...sockets];
          state.acceptWebSocket = socket => sockets.add(socket);
          state.storage.setAlarm = async at => { alarmAt = Number(at); };
          state.storage.getAlarm = async () => alarmAt ?? null;
          accounts.set(name, { db, state, sockets, workspace: new Workspace(state) });
        }
        return accounts.get(name).workspace;
      },
    },
  };
  const fetchGitHub = async (_url, init) => {
    const auth = new Headers(init.headers).get('authorization');
    if (auth === `Bearer ${GITHUB}`) return Response.json({ id: 701, login: 'sync-user' });
    if (auth === `Bearer ${OTHER_GITHUB}`) return Response.json({ id: 702, login: 'other-user' });
    return new Response(null, { status: 401 });
  };

  function request(path, { method = 'GET', json, packet, token, cookie, origin, headers = {}, now = NOW } = {}) {
    const send = new Headers(headers);
    if (token) send.set('authorization', `Bearer ${token}`);
    if (cookie) send.set('cookie', cookie);
    if (origin) send.set('origin', origin);
    if (json !== undefined) send.set('content-type', 'application/json');
    if (packet !== undefined) send.set('content-type', 'application/octet-stream');
    return handle(new Request(ORIGIN + path, {
      method,
      headers: send,
      body: json === undefined ? packet : JSON.stringify(json),
    }), env, fetchGitHub, now);
  }

  async function enroll(githubToken = GITHUB, now = NOW) {
    const res = await request('/api/desktops', { method: 'POST', json: { githubToken }, now });
    assert.equal(res.status, 201);
    return res.json();
  }

  async function linkBrowser(desktop, now = NOW) {
    const offer = await (await request('/api/links', {
      method: 'POST', token: desktop.token, json: { desktopId: desktop.desktopId, keyEpoch: '1' }, now,
    })).json();
    const res = await request('/api/browsers', {
      method: 'POST', origin: ORIGIN, json: { code: offer.code }, now,
    });
    assert.equal(res.status, 201);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return { ...await res.json(), cookie };
  }

  function attachBrowserSocket(accountId, browserCookie) {
    const acct = accounts.get(accountId);
    const hash = createHash('sha256').update(browserCookie.split('=')[1]).digest('hex');
    const socket = {
      readyState: 1,
      serializeAttachment: () => {},
      deserializeAttachment: () => hash,
      send: msg => wsEvents.push(msg),
      close: code => { socket.readyState = 3; acct.sockets.delete(socket); wsEvents.push(`close:${code}`); },
    };
    acct.sockets.add(socket);
    return socket;
  }

  return {
    accounts,
    env,
    wsEvents,
    getAlarm: () => alarmAt,
    clearAlarm: () => { alarmAt = undefined; },
    request,
    enroll,
    linkBrowser,
    attachBrowserSocket,
  };
}

test('OU-SCALE-002 OU-SYNC-008 SRS §17 AT-138: multipart upload commits atomically out-of-order, reassembles cleanly, accepts idempotent retries, and rejects conflicting/mixed/invalid parts', async t => {
  const fx = makeFixture(t);
  const desktop = await fx.enroll();
  const other = await fx.enroll(OTHER_GITHUB);
  const browser = await fx.linkBrowser(desktop);
  fx.attachBrowserSocket('701', browser.cookie);
  const base = `/api/desktops/${desktop.desktopId}`;

  // 1. Seed a complete v1 revision 1 first.
  const v1Payload = { schemaVersion: 1, deviceId: desktop.desktopId, revision: '1', note: 'v1-good' };
  const v1Bytes = sealV1Packet(desktop.desktopId, v1Payload, { revision: 1n, epoch: 1n });
  assert.equal((await fx.request(`${base}/snapshot`, { method: 'PUT', token: desktop.token, packet: v1Bytes, now: NOW })).status, 200);
  assert.deepEqual(fx.wsEvents, ['changed']);
  fx.wsEvents.length = 0;

  // Record a completed refresh acknowledgement on v1 rev 1 so we prove partial uploads never alter it (OU-SYNC-008).
  const proof = 'A'.repeat(48); // The service relays a proof without reading it (SC-070).
  assert.equal((await fx.request(`${base}/refresh`, { method: 'POST', cookie: browser.cookie, origin: ORIGIN, json: { proof }, now: NOW })).status, 202);
  assert.deepEqual(await (await fx.request(`${base}/refresh/claim`, { method: 'POST', token: desktop.token, now: NOW + 1_000 })).json(), { requested: true, proof });
  assert.equal((await fx.request(`${base}/refresh/result`, { method: 'POST', token: desktop.token, json: { ran: true }, now: NOW + 1_000 })).status, 204);
  fx.wsEvents.length = 0;
  const expectedRefreshAck = { requestedAtMs: NOW, claimedAtMs: NOW + 1_000, result: 'ran' };

  // 2. Build a 3-part v2 revision 2.
  const v2Payload = { schemaVersion: 1, deviceId: desktop.desktopId, revision: '2', days: 365, marker: 'complete-multipart-rev2' };
  const rev2Time = NOW + 30_000;
  const { parts, snapshotIdHex } = sealMultipartParts(desktop.desktopId, v2Payload, {
    revision: 2n, epoch: 1n, partCount: 3, snapshotId: Buffer.alloc(32, 0x22),
  });

  // Authorization and header/bounds validation BEFORE buffering.
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: other.token, packet: parts[0], now: rev2Time })).status, 401);
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: parts[0], now: rev2Time })).status, 400, 'URL partIndex must match header partIndex');
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: Buffer.alloc(1_048_577), now: rev2Time })).status, 413, 'oversized part rejected');
  const badPartCount = Buffer.from(parts[0]); badPartCount.writeUInt16BE(1, 24); // partCount < 2 invalid
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: badPartCount, now: rev2Time })).status, 400);
  const zeroSnapId = Buffer.from(parts[0]); zeroSnapId.fill(0, 26, 58);
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: zeroSnapId, now: rev2Time })).status, 400);

  // 3. Deliver Part 0 -> 202 staged; v1 revision 1 remains intact; NO browser notification!
  const p0 = await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: parts[0], now: rev2Time });
  assert.equal(p0.status, 202);
  assert.deepEqual(await p0.json(), { status: 'staged', revision: '2', partIndex: 0, partCount: 3, receivedParts: 1 });
  assert.deepEqual(fx.wsEvents, [], 'staged part must not notify browser');
  const midSnap = await fx.request(`${base}/snapshot`, { cookie: browser.cookie, now: rev2Time });
  assert.equal(midSnap.status, 200);
  assert.deepEqual(Buffer.from(await midSnap.arrayBuffer()), v1Bytes, 'v1 must remain readable while v2 is partial');
  const midSession = await (await fx.request('/api/browsers/session', { cookie: browser.cookie, now: rev2Time })).json();
  assert.equal(midSession.desktops[0].revision, '1');
  assert.equal(midSession.desktops[0].receivedAtMs, NOW, 'partial upload must not alter last complete snapshot receive time');
  assert.deepEqual(midSession.desktops[0].refresh, expectedRefreshAck, 'OU-SYNC-008: partial upload must not alter refresh acknowledgement');

  // 4. Out-of-order Part 2 -> 202 staged; identical retry of Part 0 -> idempotent 200 staged.
  const p2 = await fx.request(`${base}/snapshot/parts/2`, { method: 'PUT', token: desktop.token, packet: parts[2], now: rev2Time + 100 });
  assert.equal(p2.status, 202);
  assert.deepEqual(await p2.json(), { status: 'staged', revision: '2', partIndex: 2, partCount: 3, receivedParts: 2 });
  const p0Retry = await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: parts[0], now: rev2Time + 200 });
  assert.equal(p0Retry.status, 200);
  assert.deepEqual(await p0Retry.json(), { status: 'staged', revision: '2', partIndex: 0, partCount: 3, receivedParts: 2 });

  // 5. Reject conflicting bytes at same index, mixed snapshot_id, mixed partCount, and wrong epoch.
  const conflictingP0 = sealMultipartParts(desktop.desktopId, { ...v2Payload, altered: true }, {
    revision: 2n, epoch: 1n, partCount: 3, snapshotId: Buffer.alloc(32, 0x22),
  }).parts[0];
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: conflictingP0, now: rev2Time + 300 })).status, 409);
  const mixedSnapIdP1 = sealMultipartParts(desktop.desktopId, v2Payload, {
    revision: 2n, epoch: 1n, partCount: 3, snapshotId: Buffer.alloc(32, 0x99),
  }).parts[1];
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: mixedSnapIdP1, now: rev2Time + 300 })).status, 409);
  const mixedEpochP1 = sealMultipartParts(desktop.desktopId, v2Payload, {
    revision: 2n, epoch: 2n, partCount: 3, snapshotId: Buffer.alloc(32, 0x22),
  }).parts[1];
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: mixedEpochP1, now: rev2Time + 300 })).status, 409);
  assert.deepEqual(fx.wsEvents, []);

  // 6. Final missing Part 1 arrives -> atomic commit (200), browser notified once!
  const commitTime = rev2Time + 1000;
  const p1 = await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: parts[1], now: commitTime });
  assert.equal(p1.status, 200);
  assert.deepEqual(await p1.json(), { status: 'committed', revision: '2', receivedAtMs: commitTime, partIndex: 1, partCount: 3 });
  assert.deepEqual(fx.wsEvents, ['changed']);
  fx.wsEvents.length = 0;

  // Idempotent retransmission of already-committed Part 1 returns original receipt without re-notifying.
  const p1Again = await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: parts[1], now: commitTime + 500 });
  assert.equal(p1Again.status, 200);
  assert.deepEqual(await p1Again.json(), { status: 'committed', revision: '2', receivedAtMs: commitTime, partIndex: 1, partCount: 3 });
  assert.deepEqual(fx.wsEvents, []);

  // 7. Browser reads session + v2 manifest + revision-pinned parts and reassembles exact plaintext!
  const session = await (await fx.request('/api/browsers/session', { cookie: browser.cookie, now: commitTime })).json();
  assert.equal(session.desktops[0].revision, '2');
  assert.equal(session.desktops[0].partCount, 3);
  const manifestRes = await fx.request(`${base}/snapshot`, { cookie: browser.cookie, now: commitTime });
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get('content-type'), /^application\/json/);
  const manifest = await manifestRes.json();
  assert.deepEqual(manifest, {
    format: 2, revision: '2', keyEpoch: '1', snapshotId: snapshotIdHex, partCount: 3, receivedAtMs: commitTime,
  });

  const downloaded = [];
  for (let i = 0; i < 3; i++) {
    const partRes = await fx.request(`${base}/snapshot/revisions/2/parts/${i}`, { cookie: browser.cookie, now: commitTime });
    assert.equal(partRes.status, 200);
    assert.equal(partRes.headers.get('content-type'), 'application/octet-stream');
    downloaded.push(await partRes.arrayBuffer());
  }
  const decoded = openMultipartParts(desktop.desktopId, 1n, 2n, snapshotIdHex, downloaded);
  assert.deepEqual(decoded, v2Payload);

  // 8. Readers NEVER combine revisions: commit revision 3, then pinned reads for revision 2 fail!
  const rev3Time = commitTime + 30_000;
  const rev3 = sealMultipartParts(desktop.desktopId, { ...v2Payload, revision: '3', marker: 'rev3' }, {
    revision: 3n, epoch: 1n, partCount: 2, snapshotId: Buffer.alloc(32, 0x33),
  });
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev3.parts[0], now: rev3Time })).status, 202);
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: rev3.parts[1], now: rev3Time })).status, 200);
  assert.equal((await fx.request(`${base}/snapshot/revisions/2/parts/0`, { cookie: browser.cookie, now: rev3Time })).status, 404, 'stale revision part read must fail closed');
  // Daily upload count incremented once per committed revision (v1 + rev2 + rev3 = 3, NOT per part).
  assert.equal(fx.accounts.get('701').db.prepare('SELECT daily_uploads FROM desktops WHERE id = ?').get(desktop.desktopId).daily_uploads, 3);
});

test('SRS §17 AT-138: dropped part keeps last snapshot; supersession, pause, expiry, key rotation, and revocation invalidate staged work', async t => {
  const fx = makeFixture(t);
  const desktop = await fx.enroll();
  const browser = await fx.linkBrowser(desktop);
  const base = `/api/desktops/${desktop.desktopId}`;

  // Commit v1 revision 1.
  const v1 = sealV1Packet(desktop.desktopId, { revision: '1', ok: true }, { revision: 1n, epoch: 1n });
  assert.equal((await fx.request(`${base}/snapshot`, { method: 'PUT', token: desktop.token, packet: v1, now: NOW })).status, 200);

  // Stage only Part 0 of revision 2 (Part 1 dropped), then pause via DELETE /snapshot/parts.
  const rev2 = sealMultipartParts(desktop.desktopId, { revision: '2' }, { revision: 2n, epoch: 1n, partCount: 2, snapshotId: Buffer.alloc(32, 0x44) });
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev2.parts[0], now: NOW + 30_000 })).status, 202);
  const abort = await fx.request(`${base}/snapshot/parts`, { method: 'DELETE', token: desktop.token, now: NOW + 31_000 });
  assert.equal(abort.status, 204);
  // Sending Part 1 after pause-abort cannot complete the invalidated revision 2; it stages freshly as 1/2.
  const afterAbort = await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: rev2.parts[1], now: NOW + 32_000 });
  assert.equal(afterAbort.status, 202);
  assert.equal((await afterAbort.json()).receivedParts, 1);
  // Last committed v1 revision 1 is still intact.
  assert.deepEqual(Buffer.from(await (await fx.request(`${base}/snapshot`, { cookie: browser.cookie, now: NOW + 32_000 })).arrayBuffer()), v1);

  // Supersession: a higher revision 3 replaces incomplete staged revision 2 cleanly.
  const rev3 = sealMultipartParts(desktop.desktopId, { revision: '3', superseded: true }, { revision: 3n, epoch: 1n, partCount: 2, snapshotId: Buffer.alloc(32, 0x55) });
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev3.parts[0], now: NOW + 40_000 })).status, 202);
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: rev3.parts[1], now: NOW + 40_500 })).status, 200);
  // Old revision 2 part is now rejected as revision_conflict.
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev2.parts[0], now: NOW + 41_000 })).status, 409);

  // Incomplete upload expiry via DO alarm keeps last good revision 3 intact.
  const rev4 = sealMultipartParts(desktop.desktopId, { revision: '4' }, { revision: 4n, epoch: 1n, partCount: 2, snapshotId: Buffer.alloc(32, 0x66) });
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev4.parts[0], now: NOW + 70_000 })).status, 202);
  const acct = fx.accounts.get('701');
  await new Workspace(acct.state).alarm(NOW + 2 * DAY_MS);
  // Revision 3 must still be readable; revision 4's staged part 0 must have expired (so sending part 1 gives 1/2, not commit!).
  const manifest = await (await fx.request(`${base}/snapshot`, { cookie: browser.cookie, now: NOW + 2 * DAY_MS })).json();
  assert.equal(manifest.revision, '3');
  const postExpiry = await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: rev4.parts[1], now: NOW + 2 * DAY_MS + 1000 });
  assert.equal(postExpiry.status, 202);
  assert.equal((await postExpiry.json()).receivedParts, 1);

  // Browser revocation rotates key epoch -> invalidates staged work and refuses old-epoch parts.
  assert.equal((await fx.request(`${base}/browsers/${browser.browserId}`, { method: 'DELETE', token: desktop.token, now: NOW + 2 * DAY_MS + 2000 })).status, 204);
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev4.parts[0], now: NOW + 2 * DAY_MS + 3000 })).status, 409);

  // Desktop revocation removes all staged & committed parts cleanly.
  const rev5 = sealMultipartParts(desktop.desktopId, { revision: '5' }, { revision: 5n, epoch: 2n, partCount: 2, snapshotId: Buffer.alloc(32, 0x77) });
  assert.equal((await fx.request(`${base}/snapshot/parts/0`, { method: 'PUT', token: desktop.token, packet: rev5.parts[0], now: NOW + 2 * DAY_MS + 4000 })).status, 202);
  assert.equal((await fx.request(base, { method: 'DELETE', token: desktop.token, now: NOW + 2 * DAY_MS + 5000 })).status, 204);
  assert.equal((await fx.request(`${base}/snapshot/parts/1`, { method: 'PUT', token: desktop.token, packet: rev5.parts[1], now: NOW + 2 * DAY_MS + 6000 })).status, 401);
});

test('SC-056 item 6 OU-INS-005/006 OU-WEB-006: /api/public/weather proxies aggregate Weather read without credentials or enrollment', async t => {
  const { env } = makeFixture(t);
  const privateHeaders = { cookie: '__Host-ou_browser=ou1.701.' + 'x'.repeat(43), authorization: 'Bearer secret-token' };

  let upstreamCalls = 0;
  const fetchUpstream = async (url, init) => {
    upstreamCalls++;
    assert.equal(String(url), `${BOARD_ORIGIN}/v1/weather?provider=codex&plan=plus&minutes=300`);
    assert.deepEqual(init.headers, { accept: 'application/json' });
    assert.equal(init.redirect, 'error');
    return Response.json(
      { provider: 'codex', plan: 'plus', minutes: 300, status: 'reported', blockStart: '2026-12-20T12:00:00.000Z', sharePercent: 35, unusual: false },
      { headers: { 'set-cookie': 'board-cookie=never-forward' } },
    );
  };

  // Valid public Weather query strips cookie/authorization, returns eligible aggregate JSON, sets no cookie.
  const ok = await handle(new Request(`${ORIGIN}/api/public/weather?provider=codex&plan=plus&minutes=300`, { headers: privateHeaders }), env, fetchUpstream, NOW);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('set-cookie'), null);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(await ok.json(), {
    provider: 'codex', plan: 'plus', minutes: 300, status: 'reported', blockStart: '2026-12-20T12:00:00.000Z', sharePercent: 35, unusual: false,
  });
  assert.equal(upstreamCalls, 1);

  // Service binding env.BOARD takes precedence over public fetch, and all 12 canonical providers
  // (codex, claude, gemini, antigravity, and the 8 Slice 3b providers) must be accepted.
  // Note: website/leaderboard/src/worker.mjs:369 and the Weather proxy validator must share one allowlist.
  for (const provider of WEATHER_PROVIDERS) {
    const bound = await handle(
      new Request(`${ORIGIN}/api/public/weather?provider=${provider}&plan=pro&minutes=10080`, { headers: privateHeaders }),
      {
        ...env,
        BOARD: {
          fetch: async (url, init) => {
            assert.equal(String(url), `${BOARD_ORIGIN}/v1/weather?provider=${provider}&plan=pro&minutes=10080`);
            assert.deepEqual(init.headers, { accept: 'application/json' });
            assert.equal(init.redirect, 'error');
            return Response.json({ provider, plan: 'pro', minutes: 10080, status: 'not_enough' });
          },
        },
      },
      async () => assert.fail('public fetch must not run when BOARD service binding is present'),
      NOW,
    );
    assert.equal(bound.status, 200, `provider ${provider} must be accepted by /api/public/weather`);
    assert.deepEqual(await bound.json(), { provider, plan: 'pro', minutes: 10080, status: 'not_enough' });
  }

  // Invalid / extra / duplicate query params fail closed (400) BEFORE contacting upstream.
  const beforeInvalid = upstreamCalls;
  for (const qs of [
    '',
    '?provider=codex&plan=plus',
    '?provider=other&plan=plus&minutes=300',
    '?provider=CODEX&plan=plus&minutes=300',
    '?provider=codex&plan=Plus&minutes=300',
    '?provider=codex&plan=plus&minutes=0',
    '?provider=codex&plan=plus&minutes=99999',
    '?provider=codex&plan=plus&minutes=300&extra=1',
    '?provider=codex&provider=claude&plan=plus&minutes=300',
  ]) {
    const res = await handle(new Request(`${ORIGIN}/api/public/weather${qs}`), env, fetchUpstream, NOW);
    assert.equal(res.status, 400, `must reject invalid query ${qs}`);
  }
  assert.equal(upstreamCalls, beforeInvalid, 'invalid queries must not contact upstream');

  // Website public Weather route never accepts votes or enrolls visitors (POST refused).
  const postRes = await handle(new Request(`${ORIGIN}/api/public/weather?provider=codex&plan=plus&minutes=300`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ votes: [] }),
  }), env, fetchUpstream, NOW);
  assert.ok(postRes.status === 404 || postRes.status === 405, `POST /api/public/weather must be refused (got ${postRes.status})`);
});

test('OU-NFR-017/018 OU-DES-011: /api/public/leaderboard preserves PUBLIC_CACHE while keeping nosniff/no-referrer and stripping credentials', async t => {
  const { env } = makeFixture(t);
  const publicCache = 'public, max-age=60, s-maxage=300';
  const payload = { title: 'Self-reported', period: '30d', metric: 'tokens', entries: [], field: [] };
  const privateHeaders = {
    cookie: '__Host-ou_browser=ou1.701.' + 'x'.repeat(43),
    authorization: 'Bearer secret-desktop-token',
  };
  let calls = 0;
  const res = await handle(
    new Request(`${ORIGIN}/api/public/leaderboard?period=30d&metric=tokens`, { headers: privateHeaders }),
    {
      ...env,
      BOARD: {
        fetch: async (url, init) => {
          calls++;
          assert.equal(String(url), `${BOARD_ORIGIN}/v1/leaderboard?period=30d&metric=tokens`);
          assert.deepEqual(init.headers, { accept: 'application/json' });
          assert.equal(init.redirect, 'error');
          return Response.json(payload, {
            headers: {
              'cache-control': publicCache,
              'set-cookie': 'board-cookie=never-forward',
            },
          });
        },
      },
    },
    async () => assert.fail('public fetch must not run when BOARD service binding is present'),
    NOW,
  );
  assert.equal(calls, 1);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('set-cookie'), null, 'upstream cookies must never pass through');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(
    res.headers.get('cache-control'),
    publicCache,
    'publicBoard proxy must preserve upstream PUBLIC_CACHE instead of overwriting with no-store',
  );
  assert.deepEqual(await res.json(), payload);
});

function parseCloudflareHeaders(text) {
  const rules = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(rawLine)) {
      current = { pattern: trimmed, ops: [] };
      rules.push(current);
      continue;
    }
    assert.ok(current, `orphaned header line in _headers: ${rawLine}`);
    if (trimmed.startsWith('!')) {
      current.ops.push({ detach: trimmed.slice(1).trim().toLowerCase() });
    } else {
      const colon = trimmed.indexOf(':');
      assert.ok(colon > 0, `invalid header line in _headers: ${rawLine}`);
      current.ops.push({
        name: trimmed.slice(0, colon).trim().toLowerCase(),
        value: trimmed.slice(colon + 1).trim(),
      });
    }
  }
  return rules;
}

function matchHeaderPattern(pattern, pathname) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${escaped}$`).test(pathname);
}

function resolveHeadersForPath(rules, pathname) {
  const map = new Map();
  for (const rule of rules) {
    if (!matchHeaderPattern(rule.pattern, pathname)) continue;
    for (const op of rule.ops) {
      if ('detach' in op) {
        map.delete(op.detach);
      } else {
        const prev = map.get(op.name);
        map.set(op.name, prev ? `${prev}, ${op.value}` : op.value);
      }
    }
  }
  return Object.fromEntries(map);
}

test('OU-NFR-017/018: wrangler.toml narrows run_worker_first to API routes and _headers matches WEB_HEADERS CSP parity', () => {
  // SPA not_found_handling status behavior (200 shell vs 404) stays verified separately via wrangler dev before deploy.
  // Also note: apps/web/vite.config.ts must enable copying public/_headers into dist/ (not publicDir: false).
  const wranglerPath = new URL('../wrangler.toml', import.meta.url);
  const wrangler = readFileSync(wranglerPath, 'utf8');
  const activeLines = wrangler
    .split(/\r?\n/)
    .map(line => line.replace(/#.*$/, '').trim())
    .filter(Boolean);
  const rwfLine = activeLines.find(line => /^run_worker_first\s*=/.test(line));
  assert.ok(rwfLine, 'wrangler.toml must declare run_worker_first explicitly');
  const rwfValue = rwfLine.replace(/^run_worker_first\s*=\s*/, '');
  assert.notEqual(
    rwfValue,
    'true',
    'run_worker_first must NOT be true (would bill static asset fetches and bot 404s as Worker invocations)',
  );
  const arrayMatch = /^\[(.*)\]$/.exec(rwfValue);
  assert.ok(arrayMatch, `run_worker_first must be an array of API route patterns, got: ${rwfValue}`);
  const patterns = arrayMatch[1]
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
    .map(item => {
      const m = /^["']([^"']+)["']$/.exec(item);
      assert.ok(m, `invalid run_worker_first entry: ${item}`);
      return m[1];
    });
  assert.ok(patterns.includes('/api/*'), `run_worker_first must include "/api/*", got: ${JSON.stringify(patterns)}`);
  for (const pat of patterns) {
    assert.ok(pat.startsWith('/api/'), `run_worker_first must stay narrowed to API routes, got: ${pat}`);
  }

  const headersPath = new URL('../../../apps/web/public/_headers', import.meta.url);
  assert.equal(existsSync(headersPath), true, 'apps/web/public/_headers must exist for static-asset CSP parity');
  const viteConfigPath = new URL('../../../apps/web/vite.config.ts', import.meta.url);
  const viteConfig = readFileSync(viteConfigPath, 'utf8');
  assert.equal(
    !/\bpublicDir\s*:\s*false\b/.test(viteConfig) || /_headers/.test(viteConfig),
    true,
    'apps/web/vite.config.ts must not keep publicDir: false without copying _headers into dist/',
  );
  const distHeadersPath = new URL('../../../apps/web/dist/_headers', import.meta.url);
  assert.equal(
    existsSync(distHeadersPath),
    true,
    'apps/web/dist/_headers must exist after build:web (Vite must copy public/_headers into dist/)',
  );
  const publicHeadersText = readFileSync(headersPath, 'utf8');
  assert.equal(
    readFileSync(distHeadersPath, 'utf8'),
    publicHeadersText,
    'apps/web/dist/_headers must match apps/web/public/_headers verbatim',
  );
  const rules = parseCloudflareHeaders(publicHeadersText);

  const overview = resolveHeadersForPath(rules, '/');
  assert.equal(overview['x-content-type-options'], 'nosniff');
  assert.equal(overview['referrer-policy'], 'no-referrer');
  assert.equal(overview['cache-control'], 'no-store');
  assert.equal(
    overview['content-security-policy'],
    EXPECTED_WEB_CSP.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"),
  );

  // Direct asset routing makes /index.html reachable as well as SPA routes; every one must carry strict CSP.
  for (const route of ['/accounts', '/link', '/rank', '/privacy', '/terms', '/index.html']) {
    const h = resolveHeadersForPath(rules, route);
    assert.equal(h['x-content-type-options'], 'nosniff', `${route} nosniff`);
    assert.equal(h['referrer-policy'], 'no-referrer', `${route} referrer-policy`);
    assert.equal(h['cache-control'], 'no-store', `${route} cache-control`);
    assert.equal(h['content-security-policy'], EXPECTED_WEB_CSP, `${route} must match WEB_HEADERS without wasm-unsafe-eval`);
    assert.equal(h['content-security-policy'].includes('wasm-unsafe-eval'), false, `${route} must block wasm-unsafe-eval`);
  }

  const asset = resolveHeadersForPath(rules, '/assets/app-12345678.js');
  assert.equal(asset['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(asset['x-content-type-options'], 'nosniff');
  assert.equal(asset['referrer-policy'], 'no-referrer');
  assert.equal((asset['content-security-policy'] ?? '').includes('wasm-unsafe-eval'), false);
});

test('OU-NFR-017/018: DO cold wake skips DDL/PRAGMA write tx and #openBrowserCount runs O(1) SQL across 14 open sockets', async t => {
  const { state } = sqliteFixture(t);
  const sockets = new Set();
  const sqlLog = [];
  let txCount = 0;
  let alarmAt;

  const rawExec = state.storage.sql.exec;
  state.storage.sql.exec = (statement, ...bindings) => {
    sqlLog.push(String(statement));
    return rawExec(statement, ...bindings);
  };
  const rawTx = state.storage.transactionSync;
  state.storage.transactionSync = callback => {
    txCount++;
    return rawTx(callback);
  };
  state.getWebSockets = () => [...sockets];
  state.acceptWebSocket = socket => sockets.add(socket);
  state.storage.setAlarm = async at => { alarmAt = Number(at); };
  state.storage.getAlarm = async () => alarmAt ?? null;

  let activeWorkspace = new Workspace(state);
  const env = {
    WEB_ORIGIN: ORIGIN,
    BOARD_ORIGIN,
    PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
    PRIVATE_WORKSPACES: { getByName: () => activeWorkspace },
  };
  const fetchGitHub = async (_url, init) => {
    const auth = new Headers(init.headers).get('authorization');
    if (auth === `Bearer ${GITHUB}`) return Response.json({ id: 701, login: 'cold-wake-user' });
    return new Response(null, { status: 401 });
  };
  const send = (path, { method = 'GET', json, token, origin, headers = {}, now = NOW } = {}) => {
    const h = new Headers(headers);
    if (token) h.set('authorization', `Bearer ${token}`);
    if (origin) h.set('origin', origin);
    if (json !== undefined) h.set('content-type', 'application/json');
    return handle(new Request(ORIGIN + path, {
      method,
      headers: h,
      body: json === undefined ? undefined : JSON.stringify(json),
    }), env, fetchGitHub, now);
  };

  const d1 = await (await send('/api/desktops', { method: 'POST', json: { githubToken: GITHUB } })).json();
  const d2 = await (await send('/api/desktops', { method: 'POST', json: { githubToken: GITHUB } })).json();

  const attachSocket = cookie => {
    const hash = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const socket = {
      readyState: 1,
      serializeAttachment: () => {},
      deserializeAttachment: () => hash,
      send: () => {},
      close: () => { socket.readyState = 3; sockets.delete(socket); },
    };
    sockets.add(socket);
    return socket;
  };

  // Link 8 browsers to desktop 1 (4 with 2 tabs = 12 sockets) + 1 browser only to desktop 2 (2 tabs = 2 sockets).
  // Total = 14 open WebSockets (<= MAX_BROWSER_SOCKETS = 16) and 9 browsers (<= MAX_BROWSERS = 10).
  const d1Browsers = [];
  for (let i = 0; i < 8; i++) {
    const offer = await (await send('/api/links', {
      method: 'POST', token: d1.token, json: { desktopId: d1.desktopId, keyEpoch: '1' },
    })).json();
    const res = await send('/api/browsers', { method: 'POST', origin: ORIGIN, json: { code: offer.code } });
    assert.equal(res.status, 201);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const body = await res.json();
    d1Browsers.push({ ...body, cookie });
    attachSocket(cookie);
    if (i < 4) attachSocket(cookie);
  }
  const d2Offer = await (await send('/api/links', {
    method: 'POST', token: d2.token, json: { desktopId: d2.desktopId, keyEpoch: '1' },
  })).json();
  const d2BrowserRes = await send('/api/browsers', { method: 'POST', origin: ORIGIN, json: { code: d2Offer.code } });
  assert.equal(d2BrowserRes.status, 201);
  const d2Cookie = d2BrowserRes.headers.get('set-cookie').split(';')[0];
  attachSocket(d2Cookie);
  attachSocket(d2Cookie);
  assert.equal(sockets.size, 14);

  // Simulate hibernation wake: fresh Workspace instance over the exact same SQLite backing store.
  sqlLog.length = 0;
  txCount = 0;
  activeWorkspace = new Workspace(state);

  const wakeRes = await send(`/api/desktops/${d1.desktopId}/state`, {
    token: d1.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  });
  assert.equal(wakeRes.status, 200);
  const wakeBody = await wakeRes.json();
  assert.equal(wakeBody.openBrowsers, 8);
  assert.equal(wakeBody.browsers.length, 8);

  assert.equal(
    sqlLog.some(s => /\bCREATE\s+TABLE\b/i.test(s)),
    false,
    `cold wake must not run CREATE TABLE DDL once schema matches; got:\n${sqlLog.join('\n')}`,
  );
  assert.equal(
    sqlLog.some(s => /\bPRAGMA\s+table_info\b/i.test(s)),
    false,
    `cold wake must not run PRAGMA table_info once schema matches; got:\n${sqlLog.join('\n')}`,
  );
  assert.equal(
    sqlLog.some(s => /\bPRAGMA\s+user_version\b/i.test(s)),
    false,
    `cold wake must not run PRAGMA user_version (unsupported in Cloudflare Durable Objects SQLite); got:\n${sqlLog.join('\n')}`,
  );
  assert.equal(
    sqlLog.some(s => /\bUPDATE\s+desktops\b/i.test(s)),
    false,
    `read-only cold wake must not run UPDATE desktops; got:\n${sqlLog.join('\n')}`,
  );
  assert.equal(txCount, 0, `read-only cold wake must not open a write transaction (got ${txCount})`);
  assert.equal(
    sqlLog.some(s => /\bLEFT\s+JOIN\s+(snapshots|refresh_requests)\b/i.test(s)),
    false,
    `#openBrowserCount must not execute 4-table browserState JOINs per socket; got:\n${sqlLog.join('\n')}`,
  );
  assert.ok(
    sqlLog.length <= 6,
    `cold wake + #openBrowserCount across 14 sockets must run O(1) SQL (<= 6 statements, got ${sqlLog.length}):\n${sqlLog.join('\n')}`,
  );

  // Desktop 2 sees only its 1 linked browser (not desktop 1's 12 sockets).
  const d2State = await (await send(`/api/desktops/${d2.desktopId}/state`, {
    token: d2.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  })).json();
  assert.equal(d2State.openBrowsers, 1);

  // claimRefresh with 14 open sockets also uses O(1) SQL without per-socket 4-table JOINs.
  sqlLog.length = 0;
  const claimRes = await send(`/api/desktops/${d1.desktopId}/refresh/claim`, {
    method: 'POST',
    token: d1.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  });
  assert.equal(claimRes.status, 200);
  assert.equal((await claimRes.json()).openBrowsers, 8);
  assert.equal(
    sqlLog.some(s => /\bLEFT\s+JOIN\s+(snapshots|refresh_requests)\b/i.test(s)),
    false,
    `claimRefresh #openBrowserCount must not run 4-table JOINs per socket`,
  );
  assert.ok(
    sqlLog.length <= 6,
    `claimRefresh #openBrowserCount across 14 sockets must run O(1) SQL (<= 6 statements, got ${sqlLog.length})`,
  );

  // Revoke one dual-socket browser from desktop 1 -> openBrowsers drops immediately from 8 to 7.
  assert.equal((await send(`/api/desktops/${d1.desktopId}/browsers/${d1Browsers[0].browserId}`, {
    method: 'DELETE', token: d1.token,
  })).status, 204);
  const afterRevokeBrowser = await (await send(`/api/desktops/${d1.desktopId}/state`, {
    token: d1.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  })).json();
  assert.equal(afterRevokeBrowser.openBrowsers, 7);

  // Revoke desktop 2 -> desktop 2 refused and desktop 1 openBrowsers stays 7.
  assert.equal((await send(`/api/desktops/${d2.desktopId}`, { method: 'DELETE', token: d2.token })).status, 204);
  assert.equal((await send(`/api/desktops/${d2.desktopId}/state`, {
    token: d2.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  })).status, 401);
  const afterRevokeDesktop = await (await send(`/api/desktops/${d1.desktopId}/state`, {
    token: d1.token,
    headers: { 'x-openusage-sync-caps': 'open-browsers' },
  })).json();
  assert.equal(afterRevokeDesktop.openBrowsers, 7);
});

test('SEC-04: exhausted public Weather budget stops before the Board service', async t => {
  const { env } = makeFixture(t);
  let calls = 0;
  env.READ_LIMITER = { limit: async () => ({ success: false }) };
  const upstream = async () => {
    calls++;
    return Response.json({ status: 'unavailable' });
  };
  env.BOARD = { fetch: upstream };
  const request = new Request(`${ORIGIN}/api/public/weather?provider=codex&plan=plus&minutes=300`, {
    headers: { 'cf-connecting-ip': '203.0.113.9' },
  });
  const response = await handle(request, env, upstream, NOW);
  assert.deepEqual([response.status, calls], [429, 0]);
});

test('SEC-04: Website deploys the public read limiter', () => checkReadBinding(import.meta.url));

test('SEC-04: a warm public Weather response avoids the upstream service', async t => {
  const hits = edgeCache(t);
  const { env } = makeFixture(t);
  env.READ_LIMITER = { limit: async () => ({ success: true }) };
  const aggregate = { provider: 'codex', plan: 'plus', minutes: 300, status: 'not_enough' };
  let calls = 0;
  const upstream = async () => {
    calls++;
    return Response.json(aggregate);
  };
  env.BOARD = { fetch: upstream };
  for (let i = 0; i < 2; i++) {
    const request = new Request(`${ORIGIN}/api/public/weather?provider=codex&plan=plus&minutes=300`, {
      headers: { 'cf-connecting-ip': '203.0.113.9' },
    });
    const response = await handle(request, env, upstream, NOW);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), aggregate);
  }
  assert.deepEqual([hits() > 0, calls], [true, 1]);
});
