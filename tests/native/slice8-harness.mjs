// Shared local-HTTPS harness for Slice 8 backend native journeys (non-UI):
// - Real website/leaderboard/src/worker.mjs on in-memory SQLite (D1 stand-in)
// - Real website/private-sync/src/worker.mjs on in-memory SQLite (Durable Object stand-in)
// - Synthetic GitHub Device Flow & user API (mutable login on stable numeric github_id)
// - One self-signed loopback CA (board-ca.pem) trusted only under native-test
// - Real AES-256-GCM v1 and v2 multipart snapshot decryption + private GTK clipboard reader
// Zero external network, zero sleeps, zero real accounts or real credentials.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createDecipheriv, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';

const execFileAsync = promisify(execFile);
import { handle as handleBoard, weatherBlock } from '../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../website/leaderboard/test/d1.mjs';
import { handle as handleSync, Workspace as SyncWorkspace } from '../../website/private-sync/src/worker.mjs';
import { read } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

export const ALPHA_GITHUB_TOKEN = 'gho_synthetic_slice8_alpha_000001';
export const BETA_GITHUB_TOKEN = 'gho_synthetic_slice8_beta_0000002';
export const ALPHA_GITHUB_ID = 101;
export const BETA_GITHUB_ID = 202;

const FORWARDED = { 'cf-connecting-ip': '203.0.113.9' };
const V1_HEADER_LEN = 22;
const V2_HEADER_LEN = 58;
const NONCE_LEN = 12;
const TAG_LEN = 16;

function createMemoryDoState(dbs) {
  const db = new DatabaseSync(':memory:');
  dbs.push(db);
  const sockets = new Set();
  let alarmAt = null;
  const storage = {
    sql: {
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
    async deleteAll() {
      storage.transactionSync(() => {
        for (const table of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY rowid DESC").all()) {
          db.exec(`DROP TABLE "${table.name.replaceAll('"', '""')}"`);
        }
      });
    },
    async setAlarm(at) { alarmAt = Number(at); },
    async getAlarm() { return alarmAt; },
  };
  const state = {
    storage,
    blockConcurrencyWhile: callback => callback(),
    getWebSockets: () => [...sockets],
    acceptWebSocket: socket => sockets.add(socket),
  };
  return { db, state, sockets, workspace: new SyncWorkspace(state) };
}

export async function startSlice8Servers(root, startMs, { weatherShares = [] } = {}) {
  let nowMs = startMs;
  let alphaLogin = 'synthetic-user';
  const boardEnv = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const extraAccounts = new Map();
  const resolveGitHubUser = token => {
    if (token === ALPHA_GITHUB_TOKEN) return { id: ALPHA_GITHUB_ID, login: alphaLogin };
    if (token === BETA_GITHUB_TOKEN) return { id: BETA_GITHUB_ID, login: 'synthetic-friend' };
    return extraAccounts.get(token) ?? null;
  };
  const boardDeps = { fetchGitHubUser: async token => resolveGitHubUser(token) };
  const callBoard = (method, path, headers = {}, body) => handleBoard(
    new Request(`https://board.invalid${path}`, {
      method,
      headers: { ...FORWARDED, ...headers },
      ...(body === undefined ? {} : { body }),
    }),
    boardEnv,
    boardDeps,
    new Date(nowMs),
  );

  // Seed 30 synthetic Community Weather peers so aggregate shares are active when opted in.
  if (weatherShares.length > 0) {
    for (let i = 0; i < 30; i++) {
      const gh = `gho_synthetic_weather_${String(i).padStart(6, '0')}`;
      extraAccounts.set(gh, { id: 7000 + i, login: `weather${i}` });
      const joined = await callBoard('POST', '/v1/join', { 'content-type': 'application/json' }, JSON.stringify({
        githubToken: gh,
        deviceId: `${String(i).padStart(8, '0')}-2222-4222-8222-222222222222`,
      }));
      assert.equal(joined.status, 200);
      const { token } = await joined.json();
      const votes = weatherShares.map(({ yes, ...group }) => ({ ...group, unusual: i < yes }));
      const voted = await callBoard('POST', '/v1/weather', {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      }, JSON.stringify({ votes }));
      assert.equal(voted.status, 200);
    }
  }

  const certificate = join(root, 'board-ca.pem');
  const key = join(root, 'board-key.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1',
    '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1',
    '-addext', 'basicConstraints=critical,CA:TRUE',
    '-keyout', key, '-out', certificate,
  ], { timeout: 15000, stdio: 'ignore' });
  const tls = { cert: await readFile(certificate), key: await readFile(key) };

  const boardRequests = [];
  const joins = [];
  const boardUploads = [];
  let boardError = null;
  let boardFault = null;
  let lastBoardToken = null;

  const boardServer = createServer(tls, async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const rawBody = chunks.length ? Buffer.concat(chunks) : undefined;
      const replyJson = (status, value) => {
        const bytes = Buffer.from(JSON.stringify(value));
        response.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length });
        response.end(bytes);
      };
      if (request.url === '/login/device/code') {
        return replyJson(200, {
          device_code: 'a'.repeat(40),
          user_code: 'SL8A-BCDE',
          verification_uri: 'https://github.com/login/device',
          expires_in: 600,
          interval: 1,
        });
      }
      if (request.url === '/login/oauth/access_token') {
        return replyJson(200, { access_token: ALPHA_GITHUB_TOKEN, token_type: 'bearer', scope: '' });
      }
      const parsed = new URL(request.url, 'https://board.invalid');
      const entry = {
        method: request.method,
        path: parsed.pathname,
        query: [...parsed.searchParams].sort(),
        status: null,
        deviceId: null,
      };
      if (request.method === 'POST' && parsed.pathname === '/v1/join' && rawBody) {
        const parsedJoin = JSON.parse(rawBody.toString('utf8'));
        entry.deviceId = parsedJoin.deviceId;
        joins.push(parsedJoin.deviceId);
      }
      if (request.method === 'POST' && parsed.pathname === '/v1/sync' && rawBody) {
        boardUploads.push(JSON.parse(rawBody.toString('utf8')));
      }
      boardRequests.push(entry);
      if (boardFault) {
        const injected = boardFault(entry, rawBody);
        if (injected) {
          const bytes = Buffer.from(JSON.stringify(injected.body ?? { error: 'unavailable' }));
          entry.status = injected.status;
          response.writeHead(injected.status, { 'content-type': 'application/json', 'content-length': bytes.length });
          response.end(bytes);
          return;
        }
      }
      const forwardHeaders = {};
      for (const name of ['authorization', 'content-type']) {
        if (request.headers[name]) forwardHeaders[name] = request.headers[name];
      }
      const reply = await callBoard(
        request.method,
        request.url,
        forwardHeaders,
        request.method === 'GET' || request.method === 'HEAD' || request.method === 'DELETE' ? undefined : rawBody,
      );
      const bytes = Buffer.from(await reply.arrayBuffer());
      entry.status = reply.status;
      if (request.method === 'POST' && parsed.pathname === '/v1/join' && reply.status === 200) {
        try { lastBoardToken = JSON.parse(bytes.toString('utf8')).token; } catch {}
      }
      response.writeHead(reply.status, {
        'content-type': reply.headers.get('content-type') ?? 'application/octet-stream',
        'content-length': bytes.length,
      });
      response.end(bytes);
    } catch (error) {
      boardError = error.stack ?? String(error);
      response.destroy();
    }
  });
  await new Promise(done => boardServer.listen(0, '127.0.0.1', done));
  const boardOrigin = `https://127.0.0.1:${boardServer.address().port}`;

  // Private Sync Worker HTTPS server.
  const syncDbs = [];
  const syncAccounts = new Map();
  const syncRequests = [];
  const issuedLinkCodes = [];
  let syncError = null;
  let syncFault = null;
  let syncOrigin = '';
  let lastSyncDesktopToken = null;
  let lastSyncDesktopId = null;

  const syncEnv = {
    get WEB_ORIGIN() { return syncOrigin; },
    BOARD_ORIGIN: boardOrigin,
    BOARD: {
      fetch: (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const u = new URL(req.url);
        return callBoard(req.method, u.pathname + u.search, Object.fromEntries(req.headers));
      },
    },
    PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
    PRIVATE_WORKSPACES: {
      getByName(name) {
        if (!syncAccounts.has(name)) syncAccounts.set(name, createMemoryDoState(syncDbs));
        return syncAccounts.get(name).workspace;
      },
    },
  };
  const syncFetchUpstream = async (url, init) => {
    const target = typeof url === 'string' ? url : url.toString();
    if (target === 'https://api.github.com/user') {
      const auth = new Headers(init?.headers).get('authorization');
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
      const user = resolveGitHubUser(token);
      return user ? Response.json(user) : new Response(null, { status: 401 });
    }
    return new Response(null, { status: 503 });
  };
  const callSync = (path, { method = 'GET', headers = {}, body } = {}) => handleSync(
    new Request(syncOrigin + path, {
      method,
      headers: { ...FORWARDED, ...headers },
      ...(body === undefined ? {} : { body }),
    }),
    syncEnv,
    syncFetchUpstream,
    nowMs,
  );

  const syncServer = createServer(tls, async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const rawBody = chunks.length ? Buffer.concat(chunks) : undefined;
      const parsed = new URL(request.url, syncOrigin);
      const entry = {
        method: request.method,
        path: parsed.pathname,
        query: [...parsed.searchParams].sort(),
        byteLength: rawBody?.length ?? 0,
        status: null,
      };
      syncRequests.push(entry);

      if (syncFault) {
        const injected = syncFault(entry, rawBody);
        if (injected) {
          const bytes = Buffer.from(JSON.stringify(injected.body ?? { error: 'unavailable' }));
          entry.status = injected.status;
          response.writeHead(injected.status, { 'content-type': 'application/json', 'content-length': bytes.length });
          response.end(bytes);
          return;
        }
      }

      const forwardHeaders = {};
      for (const name of ['authorization', 'content-type', 'content-length', 'cookie', 'origin', 'x-openusage-sync-caps']) {
        if (request.headers[name]) forwardHeaders[name] = request.headers[name];
      }
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'DELETE' && rawBody !== undefined;
      const reply = await callSync(request.url, {
        method: request.method,
        headers: forwardHeaders,
        body: hasBody ? rawBody : undefined,
      });
      const bytes = Buffer.from(await reply.arrayBuffer());
      entry.status = reply.status;
      if (request.method === 'POST' && parsed.pathname === '/api/desktops' && reply.status === 201) {
        try {
          const enrolled = JSON.parse(bytes.toString('utf8'));
          lastSyncDesktopId = enrolled.desktopId;
          lastSyncDesktopToken = enrolled.token;
        } catch {}
      }
      if (request.method === 'POST' && parsed.pathname === '/api/links' && reply.status === 201) {
        try { issuedLinkCodes.push(JSON.parse(bytes.toString('utf8')).code); } catch {}
      }
      const outHeaders = { 'content-length': bytes.length };
      const ct = reply.headers.get('content-type');
      if (ct) outHeaders['content-type'] = ct;
      const sc = reply.headers.get('set-cookie');
      if (sc) outHeaders['set-cookie'] = sc;
      response.writeHead(reply.status, outHeaders);
      response.end(bytes);
    } catch (error) {
      syncError = error.stack ?? String(error);
      response.destroy();
    }
  });
  await new Promise(done => syncServer.listen(0, '127.0.0.1', done));
  syncOrigin = `https://127.0.0.1:${syncServer.address().port}`;

  return {
    at(ms) { nowMs = ms; },
    now: () => nowMs,
    setAlphaLogin(login) { alphaLogin = login; },
    board: {
      origin: boardOrigin,
      db: boardEnv.DB.raw,
      requests: () => structuredClone(boardRequests),
      joins: () => [...joins],
      uploads: () => structuredClone(boardUploads),
      lastToken: () => lastBoardToken,
      error: () => boardError,
      setFault(fn) { boardFault = fn; },
      call: callBoard,
      savedWeatherVotes: (githubId = ALPHA_GITHUB_ID) => Object.fromEntries(
        boardEnv.DB.raw.prepare(
          'SELECT grp, unusual FROM weather_votes WHERE block = ? AND user_id = (SELECT id FROM users WHERE github_id = ?) ORDER BY grp',
        ).all(weatherBlock(new Date(nowMs)), githubId).map(row => [row.grp, Boolean(row.unusual)]),
      ),
    },
    sync: {
      origin: syncOrigin,
      requests: () => structuredClone(syncRequests),
      issuedLinkCodes: () => [...issuedLinkCodes],
      lastDesktop: () => ({ desktopId: lastSyncDesktopId, token: lastSyncDesktopToken }),
      error: () => syncError,
      setFault(fn) { syncFault = fn; },
      call: callSync,
      attachBrowserSocket(accountId, browserCookie) {
        const acct = syncAccounts.get(String(accountId));
        assert.ok(acct, `sync account ${accountId} must exist before attaching browser socket`);
        const token = browserCookie.split('=')[1];
        const hash = createHash('sha256').update(token).digest('hex');
        const socket = {
          readyState: 1,
          serializeAttachment: () => {},
          deserializeAttachment: () => hash,
          send: () => {},
          close: () => { socket.readyState = 3; acct.sockets.delete(socket); },
        };
        acct.sockets.add(socket);
        return socket;
      },
      detachBrowserSocket(accountId, socket) {
        const acct = syncAccounts.get(String(accountId));
        if (acct) acct.sockets.delete(socket);
        if (socket) socket.readyState = 3;
      },
    },
    async close() {
      boardServer.closeAllConnections();
      syncServer.closeAllConnections();
      await Promise.all([
        new Promise(done => boardServer.close(done)),
        new Promise(done => syncServer.close(done)),
      ]);
      for (const db of syncDbs) {
        try { db.close(); } catch {}
      }
    },
  };
}

export async function runBoardOp(driver, kind, extra = {}) {
  const started = await read(driver, 'begin_leaderboard', { kind, ...extra, confirmed: true });
  const id = started.operation.id;
  let current;
  await waitFor(async () => {
    current = await read(driver, 'load_leaderboard');
    return current.operation?.id === id && current.operation.phase === 'finished' && !current.busy;
  }, `board ${kind} finished`, 30000);
  return current;
}

export async function syncRank(driver, days = 30) {
  const started = await read(driver, 'begin_leaderboard', { kind: 'sync', days, confirmed: true });
  const id = started.operation.id;
  let current;
  await waitFor(async () => {
    current = await read(driver, 'load_leaderboard');
    return current.operation?.id === id && current.operation.phase === 'preview';
  }, 'board sync preview', 30000);
  await read(driver, 'confirm_leaderboard_sync', { operationId: id, confirmed: true });
  await waitFor(async () => {
    current = await read(driver, 'load_leaderboard');
    return current.operation?.id === id && current.operation.phase === 'finished' && !current.busy;
  }, 'board sync finished', 30000);
  assert.equal(current.operation.outcome.state, 'synced');
  return current;
}

export async function waitScanIdle(driver, after = null) {
  await waitFor(async () => {
    const { scan } = await read(driver, 'load_local_logs');
    assert.notEqual(scan.state, 'failed', 'local log scan failed');
    return scan.state === 'idle' && Boolean(scan.lastScanAtUtc) && scan.lastScanAtUtc !== after;
  }, 'local log scan idle', 45000);
}

export function readClipboard(fixture) {
  assert.equal(process.env.OPENUSAGE_NATIVE_PRIVATE_XVFB, '1', 'Clipboard reads require a private Xvfb display.');
  return execFileSync('python3', ['-I', '-c', `
import sys, gi
gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
from gi.repository import Gtk, Gdk
assert Gtk.init_check()[0], 'No private display'
text = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text()
assert text is not None, 'Clipboard empty'
sys.stdout.write(text)
`], { env: fixture.environment, encoding: 'utf8', timeout: 10000 });
}

export function parseBrowserLink(url) {
  const parsed = new URL(url);
  const parts = parsed.hash.replace(/^#/, '').split('.');
  // Format: ou1.<desktopId>.<epoch>.<base64urlKey>.ou1.<accountId>.<secret>
  assert.equal(parts[0], 'ou1', `unexpected browser link scheme: ${parsed.hash}`);
  assert.equal(parts.length, 7, `unexpected browser link segment count: ${parts.length}`);
  const desktopId = parts[1];
  const epoch = BigInt(parts[2]);
  const key = Buffer.from(parts[3], 'base64url');
  const code = `${parts[4]}.${parts[5]}.${parts[6]}`;
  assert.equal(key.length, 32, 'browser link key must be 32 bytes');
  return { desktopId, epoch, key, code };
}

function uuidBytes(id) {
  return Buffer.from(id.replaceAll('-', ''), 'hex');
}

export function decryptV1Packet(desktopId, epoch, key, packetBytes) {
  const buf = Buffer.from(packetBytes);
  const header = buf.subarray(0, V1_HEADER_LEN);
  assert.equal(header.subarray(0, 4).toString(), 'OUSN');
  assert.equal(header[4], 1, 'expected v1 packet');
  assert.equal(header.readBigUInt64BE(5), epoch);
  const revision = header.readBigUInt64BE(13);
  assert.equal(header[21], 1);
  const nonce = buf.subarray(V1_HEADER_LEN, V1_HEADER_LEN + NONCE_LEN);
  const body = buf.subarray(V1_HEADER_LEN + NONCE_LEN, buf.length - TAG_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(Buffer.concat([header, uuidBytes(desktopId)]));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(body), decipher.final()]);
  const gzipLen = plain.readUInt32BE(0);
  return { revision, snapshot: JSON.parse(gunzipSync(plain.subarray(4, 4 + gzipLen)).toString('utf8')) };
}

export function decryptV2Parts(desktopId, epoch, expectedRevision, expectedSnapshotIdHex, key, partBuffers) {
  const plains = [];
  const count = partBuffers.length;
  for (let index = 0; index < count; index++) {
    const buf = Buffer.from(partBuffers[index]);
    const header = buf.subarray(0, V2_HEADER_LEN);
    assert.equal(header.subarray(0, 4).toString(), 'OUSN');
    assert.equal(header[4], 2, 'expected v2 multipart packet');
    assert.equal(header.readBigUInt64BE(5), epoch);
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

export async function writeSyntheticClaudeLogs(logHome, projectName, entries) {
  const cwd = join(logHome, projectName);
  const encoded = cwd.replace(/[^A-Za-z0-9]/g, '-');
  const dir = join(logHome, '.claude/projects', encoded);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const sessionId = '44444441-dddd-4ddd-8ddd-444444444444';
  const lines = entries.map(({ date, time, input, output = 0, reads = 0, writes = 0, model = 'claude-sonnet-4-5-20250929' }, index) => JSON.stringify({
    type: 'assistant',
    timestamp: `${date}T${time ?? `10:00:0${index}`}.000Z`,
    cwd,
    sessionId,
    requestId: `req_slice8_${date}_${index}`,
    version: '2.0.0',
    message: {
      role: 'assistant',
      id: `msg_slice8_${date}_${index}`,
      model,
      usage: {
        input_tokens: input,
        output_tokens: output,
        cache_creation_input_tokens: writes,
        cache_read_input_tokens: reads,
      },
    },
  }));
  await writeFile(join(dir, `${sessionId}.jsonl`), lines.join('\n') + '\n', { mode: 0o600 });
}

export async function writeSyntheticCodexLog(logHome, date, input, output) {
  const fixture = await readFile(
    'crates/openusage-locallogs/tests/fixtures/codex/sessions/2026/11/05/rollout-2026-11-05T12-00-00-22222222-bbbb-4bbb-8bbb-222222222222.jsonl',
    'utf8',
  );
  const id = '22222222-bbbb-4bbb-8bbb-2222' + date.replaceAll('-', '');
  const dir = join(logHome, '.codex/sessions', ...date.split('-'));
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const records = fixture.trim().replaceAll('2026-11-05', date).split('\n').map(JSON.parse);
  records[0].payload.id = id;
  const counts = {
    input_tokens: input,
    cached_input_tokens: 0,
    output_tokens: output,
    reasoning_output_tokens: 0,
    total_tokens: input + output,
  };
  Object.assign(records[2].payload.info, { total_token_usage: counts, last_token_usage: counts });
  await writeFile(
    join(dir, `rollout-${date}T12-00-00-${id}.jsonl`),
    records.map(r => JSON.stringify(r)).join('\n') + '\n',
    { mode: 0o600 },
  );
}

export async function startSecretReadMonitor(fixture) {
  const monitor = spawn('dbus-monitor', [
    '--monitor',
    "type='method_call',interface='org.freedesktop.Secret.Service'",
    "type='method_call',interface='org.freedesktop.Secret.Item'",
    "type='method_call',interface='org.freedesktop.Secret.Collection'",
    "type='method_call',interface='org.freedesktop.DBus.Peer'",
  ], { env: fixture.environment, stdio: ['ignore', 'pipe', 'pipe'] });
  let buffer = '';
  let reads = 0;
  let seenPings = 0;
  let sentPings = 0;
  let monitorError = null;
  const readPattern = /method call .*interface=org\.freedesktop\.Secret\.(?:Service|Item|Collection); member=(?:ReadAlias|OpenSession|SearchItems|GetSecrets|GetSecret)\b/;
  const pingPattern = /method call .*interface=org\.freedesktop\.DBus\.Peer; member=Ping\b/;
  monitor.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (readPattern.test(line)) reads++;
      if (pingPattern.test(line)) seenPings++;
    }
  });
  monitor.once('error', error => { monitorError = error; });
  const flush = async () => {
    if (monitorError) throw monitorError;
    sentPings++;
    await execFileAsync('gdbus', [
      'call', '--session',
      '--dest', 'org.freedesktop.DBus',
      '--object-path', '/org/freedesktop/DBus',
      '--method', 'org.freedesktop.DBus.Peer.Ping',
    ], { env: fixture.environment, timeout: 5000 });
    await waitFor(() => {
      if (monitorError) throw monitorError;
      return seenPings >= sentPings;
    }, 'dbus-monitor secret read fence', 5000);
  };
  await flush();
  return {
    count: () => reads,
    flush,
    stop: () => {
      if (monitor.exitCode === null && monitor.signalCode === null) monitor.kill('SIGTERM');
    },
  };
}
