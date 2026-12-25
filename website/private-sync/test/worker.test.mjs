import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { handle, Workspace } from '../src/worker.mjs';
import { sqliteFixture } from './support/sqlite.mjs';
import { sealRefresh } from '../../../tests/support/refresh-proof.mjs';

const ORIGIN = 'https://workspace.invalid';
const NOW = Date.UTC(2026, 10, 26);
const GITHUB = 'gho_' + 'a'.repeat(36);
const SECOND = 'gho_' + 'b'.repeat(36);
const DENIED = 'gho_' + 'c'.repeat(36);
const SYNTHETIC_ROOT = Buffer.alloc(32, 7);
const proofFor = (desktop, atMs = NOW) => sealRefresh({ desktopId: desktop.desktopId, epoch: 1, key: SYNTHETIC_ROOT, atMs });

function fixture(t, githubHeaders) {
  const accounts = new Map();
  const calls = [];
  const env = {
    WEB_ORIGIN: ORIGIN,
    PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
    PRIVATE_WORKSPACES: {
      getByName(name) {
        if (!accounts.has(name)) {
          const { db, state } = sqliteFixture(t);
          const sockets = new Set();
          state.getWebSockets = () => [...sockets];
          state.acceptWebSocket = socket => sockets.add(socket);
          accounts.set(name, { db, sockets, workspace: new Workspace(state) });
        }
        return accounts.get(name).workspace;
      },
    },
  };
  const fetchGitHub = async (url, init) => {
    const token = new Headers(init.headers).get('authorization');
    calls.push({ url, token, redirect: init.redirect });
    if (token === `Bearer ${GITHUB}`) return Response.json({ id: 101, login: 'fixture-one' }, { headers: githubHeaders });
    if (token === `Bearer ${SECOND}`) return Response.json({ id: 202, login: 'fixture-two' });
    return new Response(null, { status: 401 });
  };

  function request(path, { method = 'GET', json, packet, token, cookie, origin, headers = {}, url = ORIGIN, now = NOW } = {}) {
    const send = new Headers(headers);
    if (token) send.set('authorization', `Bearer ${token}`);
    if (cookie) send.set('cookie', cookie);
    if (origin) send.set('origin', origin);
    if (json !== undefined) send.set('content-type', 'application/json');
    if (packet) send.set('content-type', 'application/octet-stream');
    return handle(new Request(url + path, { method, headers: send, body: json === undefined ? packet : JSON.stringify(json) }), env, fetchGitHub, now);
  }

  async function enroll(githubToken = GITHUB) {
    const response = await request('/api/desktops', { method: 'POST', json: { githubToken } });
    assert.equal(response.status, 201);
    return response.json();
  }

  async function offer(desktop, keyEpoch = '1', now = NOW) {
    const response = await request('/api/links', {
      method: 'POST', token: desktop.token, json: { desktopId: desktop.desktopId, keyEpoch }, now,
    });
    assert.equal(response.status, 201);
    return response.json();
  }

  async function redeem(code, opts = {}) {
    return request('/api/browsers', { method: 'POST', origin: ORIGIN, json: { code }, ...opts });
  }

  async function link(desktop, cookie) {
    const response = await redeem((await offer(desktop)).code, { cookie });
    assert.equal(response.status, 201);
    return { ...await response.json(), cookie: response.headers.get('set-cookie').split(';')[0] };
  }

  return { accounts, calls, env, request, enroll, offer, redeem, link };
}

function packet(desktopId, revision = 1n, epoch = 1n) {
  const header = Buffer.from('4f55534e010000000000000001000000000000000101', 'hex');
  header.writeBigUInt64BE(epoch, 5);
  header.writeBigUInt64BE(revision, 13);
  const nonce = randomBytes(12);
  const body = Buffer.alloc(4096);
  const gzip = gzipSync(Buffer.from('{"syntheticTokens":"9007199254740993"}'));
  body.writeUInt32BE(gzip.length);
  gzip.copy(body, 4);
  const cipher = createCipheriv('aes-256-gcm', SYNTHETIC_ROOT, nonce);
  cipher.setAAD(Buffer.concat([header, Buffer.from(desktopId.replaceAll('-', ''), 'hex')]));
  return Buffer.concat([header, nonce, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
}

const path = desktop => `/api/desktops/${desktop.desktopId}`;

test('the public board and static site carry no private credential into their upstream request', async () => {
  const cookie = { cookie: '__Host-ou_browser=synthetic', authorization: 'Bearer synthetic' };
  const env = {
    BOARD_ORIGIN: 'https://board.invalid',
    ASSETS: {
      fetch(request) {
        assert.equal(new URL(request.url).pathname, '/index.html');
        assert.equal(request.headers.has('cookie'), false);
        assert.equal(request.headers.has('authorization'), false);
        return new Response('workspace', { headers: { 'content-type': 'text/html' } });
      },
    },
  };
  const page = await handle(new Request(ORIGIN + '/link', { headers: cookie }), env);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(page.headers.get('content-security-policy'), /unsafe-eval/);
  const overview = await handle(new Request(ORIGIN + '/', { headers: cookie }), env);
  assert.match(overview.headers.get('content-security-policy'), /script-src 'self' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(overview.headers.get('content-security-policy'), /'unsafe-eval'|'unsafe-inline'/);
  assert.equal((await handle(new Request(ORIGIN + '/secret'), env)).status, 404);
  const leaderboard = await handle(new Request(ORIGIN + '/api/public/leaderboard?period=30d&metric=tokens', { headers: cookie }),
    env, async (url, init) => {
      assert.equal(String(url), 'https://board.invalid/v1/leaderboard?period=30d&metric=tokens');
      assert.deepEqual(init.headers, { accept: 'application/json' });
      assert.equal(init.redirect, 'error');
      return Response.json({ entries: [], field: [] }, { headers: { 'set-cookie': 'from-board=synthetic' } });
    });
  assert.equal(leaderboard.status, 200);
  assert.equal(leaderboard.headers.has('set-cookie'), false);
  // With a service binding, the request goes to the bound Worker and never to the public fetch.
  const bound = await handle(new Request(ORIGIN + '/api/public/leaderboard?period=7d&metric=value', { headers: cookie }),
    { ...env, BOARD: { fetch: async url => {
      assert.equal(String(url), 'https://board.invalid/v1/leaderboard?period=7d&metric=value');
      return Response.json({ entries: [], field: [] });
    } } }, async () => assert.fail('public fetch used despite a binding'));
  assert.equal(bound.status, 200);
});

test('only the authorized origin and browser can subscribe, and changes reach linked sockets', async t => {
  const { enroll, link, env, accounts, request } = fixture(t);
  const desktop = await enroll();
  const other = await enroll();
  const browser = await link(desktop);
  const unrelated = await link(other);
  const update = '/api/browsers/updates', headers = { upgrade: 'websocket' };
  const live = accounts.get('101');
  const { workspace, sockets } = live;
  const calls = [];
  const peers = new Map();
  workspace.fetch = async req => {
    assert.equal(req.headers.get('upgrade'), 'websocket');
    assert.equal(req.headers.has('cookie'), false);
    const hash = req.headers.get('x-browser-hash');
    return workspace.subscribe(hash, () => {
      const socket = {
        serializeAttachment: saved => assert.equal(saved, hash),
        deserializeAttachment: () => hash,
        send: message => { calls.push([hash, message]); },
        close: code => { sockets.delete(socket); calls.push([hash, code]); },
      };
      peers.set(hash, socket);
      return { 0: null, 1: socket };
    }, () => new Response(null, { status: 200 }));
  };
  assert.equal((await request(update, { headers, cookie: browser.cookie, origin: 'https://other.invalid' })).status, 403);
  assert.equal((await request(update, { headers, origin: ORIGIN })).status, 401);
  assert.equal((await request(update, { cookie: browser.cookie, origin: ORIGIN })).status, 400);
  assert.equal((await request(update, { headers, origin: ORIGIN, cookie: browser.cookie.slice(0, -4) + 'xxxx' })).status, 401);
  for (const linked of [browser, unrelated]) {
    assert.equal((await request(update, { headers, origin: ORIGIN, cookie: linked.cookie })).status, 200);
  }
  // OU-SYNC-021 counts only open browsers linked to this desktop.
  const presence = async () => (await request(path(desktop) + '/refresh/claim', {
    method: 'POST', token: desktop.token, headers: { 'x-openusage-sync-caps': 'open-browsers' },
  })).json();
  assert.deepEqual(await presence(), { requested: false, openBrowsers: 1 });
  const expected = createHash('sha256').update(browser.cookie.split('=')[1]).digest('hex');
  assert.ok(peers.has(expected));
  const upload = { method: 'PUT', token: desktop.token, packet: packet(desktop.desktopId) };
  assert.equal((await request(path(desktop) + '/snapshot', upload)).status, 200);
  assert.equal((await request(path(desktop) + '/snapshot', upload)).status, 200);
  assert.deepEqual(calls, [[expected, 'changed']]);
  assert.equal((await request(update.replace('/updates', '/session'), { method: 'DELETE', origin: ORIGIN, cookie: browser.cookie })).status, 204);
  assert.ok(calls.some(([hash, message]) => hash === expected && message === 'ended'));
  assert.ok(calls.some(([hash, code]) => hash === expected && code === 1008));
  assert.equal(sockets.has(peers.get(expected)), false);
  assert.deepEqual(await presence(), { requested: false, openBrowsers: 0 });
  assert.equal(env.WEB_ORIGIN, ORIGIN);
});

test('desktop enrollment verifies GitHub identity and persists only its service credential hash', async t => {
  const { accounts, calls, env, request, enroll } = fixture(t);
  const desktop = await enroll();
  assert.match(desktop.desktopId, /^[0-9a-f-]{36}$/);
  assert.match(desktop.token, /^ou1\.101\.[A-Za-z0-9_-]{43}$/);
  assert.equal(desktop.keyEpoch, '1');
  assert.deepEqual(calls, [{ url: 'https://api.github.com/user', token: `Bearer ${GITHUB}`, redirect: 'error' }]);
  const { db } = accounts.get('101');
  assert.equal(db.prepare('SELECT credential_hash FROM desktops').get().credential_hash, createHash('sha256').update(desktop.token).digest('hex'));
  assert.equal((await request('/api/desktops', { method: 'POST', json: { githubToken: DENIED } })).status, 401);
  assert.equal(accounts.size, 1);
  assert.equal((await request('/api/desktops', { method: 'POST', json: { githubToken: desktop.token } })).status, 400);
  env.PRIVATE_LINK_LIMIT.limit = async () => ({ success: false });
  assert.equal((await request('/api/desktops', { method: 'POST', json: { githubToken: GITHUB } })).status, 429);
  assert.equal(calls.length, 2);
});

test('GitHub identity accepts a decoded response whose wire length describes compressed bytes', async t => {
  const { enroll } = fixture(t, { 'content-encoding': 'gzip', 'content-length': '31' });
  assert.match((await enroll()).token, /^ou1\.101\./);
});

test('snapshot upload is scoped to the desktop and ciphertext is readable only through a linked browser', async t => {
  const { request, enroll, link } = fixture(t);
  const desktop = await enroll(), sibling = await enroll(), other = await enroll(SECOND);
  const browser = await link(desktop);
  const browserSecret = browser.cookie.split('=')[1];
  const bytes = packet(desktop.desktopId, (1n << 64n) - 1n);
  const upload = { method: 'PUT', packet: bytes };
  const endpoint = path(desktop) + '/snapshot';
  for (const credentials of [{ token: other.token }, { token: sibling.token }, { token: browserSecret },
    { cookie: browser.cookie }, { token: desktop.token.replace('.101.', '.202.') }]) {
    assert.equal((await request(endpoint, { ...upload, ...credentials })).status, 401);
  }
  const accepted = await request(endpoint, { ...upload, token: desktop.token });
  assert.equal(accepted.status, 200);
  const receipt = await accepted.json();
  assert.deepEqual(receipt, { revision: '18446744073709551615', receivedAtMs: NOW });
  assert.deepEqual(await (await request(endpoint, { ...upload, token: desktop.token, now: NOW + 1 })).json(), receipt);
  assert.equal((await request(endpoint, { ...upload, token: desktop.token, packet: packet(desktop.desktopId, 1n) })).status, 409);
  assert.equal((await request(endpoint, { token: desktop.token })).status, 401);
  assert.equal((await request(endpoint, { cookie: `__Host-ou_browser=${desktop.token}` })).status, 401);
  assert.equal((await request(path(other) + '/snapshot', { cookie: browser.cookie })).status, 401);
  const read = await request(endpoint, { cookie: browser.cookie });
  assert.equal(read.headers.get('cache-control'), 'no-store');
  assert.equal(read.headers.get('content-type'), 'application/octet-stream');
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
  assert.equal((await request(endpoint, { ...upload, token: desktop.token, packet: Buffer.alloc(1_048_577) })).status, 413);
});

test('browser enrollment consumes one short-lived code and accepts no key or cross-origin write', async t => {
  const { accounts, request, enroll, offer, redeem } = fixture(t);
  const desktop = await enroll();
  const { code } = await offer(desktop);
  const db = accounts.get('101').db;
  assert.equal(db.prepare('SELECT code_hash FROM link_offers').get().code_hash, createHash('sha256').update(code).digest('hex'));
  assert.equal((await redeem(code, { origin: 'https://another.invalid' })).status, 403);
  assert.equal((await redeem(code, { json: { code, key: 'synthetic-key-must-stay-local' } })).status, 400);
  const [first, second] = await Promise.all([redeem(code), redeem(code)]);
  assert.deepEqual([first.status, second.status].sort(), [201, 401]);
  const response = first.status === 201 ? first : second;
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^__Host-ou_browser=ou1\.101\./);
  assert.match(cookie, /; Path=\/; Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await response.json()).token, undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM link_offers').get().count, 0);
  const hash = createHash('sha256').update(cookie.split(';')[0].split('=')[1]).digest('hex');
  assert.equal(db.prepare('SELECT credential_hash FROM browsers').get().credential_hash, hash);
  const expired = await offer(desktop);
  assert.equal((await redeem(expired.code, { now: NOW + 600_000 })).status, 401);
  assert.equal((await request('/api/browsers/session', { cookie: cookie.split(';')[0] })).status, 200);
});

test('desktop links share one hourly allowance and browser enrollment has its own capacity', async t => {
  const { request, enroll, offer, redeem } = fixture(t);
  const desktop = await enroll(), other = await enroll();
  for (let i = 0; i < 10; i++) {
    const issued = await offer(i % 2 === 0 ? desktop : other);
    assert.equal((await redeem(issued.code)).status, 201);
  }
  const body = { desktopId: desktop.desktopId, keyEpoch: '1' };
  assert.equal((await request('/api/links', { method: 'POST', token: desktop.token, json: body })).status, 429);
  const nextHour = NOW + 3_600_000;
  const ready = await offer(desktop, '1', nextHour);
  assert.equal((await redeem(ready.code, { now: nextHour })).status, 409);
});

test('one browser can link separate desktops and revocation advances each affected key epoch', async t => {
  const { request, enroll, link, offer, redeem } = fixture(t);
  const desktop = await enroll(), other = await enroll();
  const browser = await link(desktop);
  const combined = await link(other, browser.cookie);
  assert.equal(combined.browserId, browser.browserId);
  const previous = await offer(other);
  const ids = await (await request('/api/browsers/session', { cookie: combined.cookie })).json();
  assert.deepEqual(new Set(ids.desktops.map(row => row.desktopId)), new Set([desktop.desktopId, other.desktopId]));
  assert.equal((await request('/api/browsers/session', { method: 'DELETE', cookie: combined.cookie, origin: 'https://else.invalid' })).status, 403);
  const revoked = await request(path(desktop) + `/browsers/${browser.browserId}`, { method: 'DELETE', token: desktop.token });
  assert.equal(revoked.status, 204);
  assert.equal((await request('/api/browsers/session', { cookie: combined.cookie })).status, 401);
  assert.equal((await redeem(previous.code)).status, 401);
  for (const device of [desktop, other]) {
    const info = await request(path(device) + '/state', { token: device.token });
    assert.equal((await info.json()).keyEpoch, '2');
    const upload = { method: 'PUT', token: device.token };
    assert.equal((await request(path(device) + '/snapshot', { ...upload, packet: packet(device.desktopId) })).status, 409);
    assert.equal((await request(path(device) + '/snapshot', { ...upload, packet: packet(device.desktopId, 1n, 2n) })).status, 200);
  }
});

test('desktop and private account deletion revoke saved access while another account keeps its data', async t => {
  const { accounts, request, enroll, link } = fixture(t);
  const desktop = await enroll(), lost = await enroll(), other = await enroll(SECOND);
  const browser = await link(desktop), lostBrowser = await link(lost);
  const listing = await (await request('/api/desktops', { token: desktop.token })).json();
  assert.deepEqual(new Set(listing.desktops.map(row => row.desktopId)), new Set([desktop.desktopId, lost.desktopId]));
  for (const device of [desktop, lost, other]) {
    assert.equal((await request(path(device) + '/snapshot', { method: 'PUT', packet: packet(device.desktopId), token: device.token })).status, 200);
  }
  assert.equal((await request(path(lost), { method: 'DELETE', token: desktop.token })).status, 204);
  assert.equal((await request(path(lost) + '/snapshot', { cookie: lostBrowser.cookie })).status, 401);
  assert.equal((await request('/api/account', { method: 'DELETE', cookie: browser.cookie })).status, 401);
  assert.equal((await request('/api/account', { method: 'DELETE', token: desktop.token })).status, 204);
  assert.equal((await request('/api/browsers/session', { cookie: browser.cookie })).status, 401);
  assert.equal((await request(path(desktop) + '/state', { token: desktop.token })).status, 401);
  assert.equal(accounts.get('202').db.prepare('SELECT count(*) AS count FROM snapshots').get().count, 1);
  const replacement = await enroll();
  assert.notEqual(replacement.token, desktop.token);
});

test('missing config, public routes, and wrong origins leave the private namespace untouched', async t => {
  const { accounts, env, request } = fixture(t);
  const join = { method: 'POST', json: { githubToken: GITHUB } };
  assert.equal((await request('/v1/join', join)).status, 404);
  assert.equal((await request('/api/desktops', { ...join, url: 'http://workspace.invalid' })).status, 404);
  env.WEB_ORIGIN = '';
  assert.equal((await request('/api/desktops', join)).status, 503);
  assert.equal(accounts.size, 0);
});

test('unproven account identifiers allocate no persistent tables', async t => {
  const { accounts, request } = fixture(t);
  assert.equal((await request('/api/desktops', { token: 'ou1.303.' + 'a'.repeat(43) })).status, 401);
  assert.deepEqual(accounts.get('303').db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all(), []);
});

test('a linked browser asks its desktop to refresh, and the desktop claims it once and reports', async t => {
  const { request, enroll, link } = fixture(t);
  const desktop = await enroll(), stranger = await enroll(SECOND);
  const browser = await link(desktop);
  const route = path(desktop) + '/refresh';
  const proof = proofFor(desktop);
  const ask = (opts = {}) => request(route, { method: 'POST', cookie: browser.cookie, origin: ORIGIN, json: { proof }, ...opts });

  assert.equal((await request(route + '/claim', { method: 'POST', token: desktop.token })).status, 200);
  assert.deepEqual(await (await request(route + '/claim', { method: 'POST', token: desktop.token })).json(), { requested: false });
  assert.equal((await ask({ origin: 'https://else.invalid' })).status, 403);
  assert.equal((await ask({ cookie: undefined })).status, 401);
  assert.equal((await request(path(stranger) + '/refresh', { method: 'POST', cookie: browser.cookie, origin: ORIGIN, json: { proof: proofFor(stranger) } })).status, 401);

  const asked = await ask();
  assert.equal(asked.status, 202);
  assert.deepEqual(await asked.json(), { requestedAtMs: NOW });
  assert.equal((await ask({ now: NOW + 30_000 })).status, 429);
  let session = await (await request('/api/browsers/session', { cookie: browser.cookie })).json();
  assert.deepEqual(session.desktops[0].refresh, { requestedAtMs: NOW, claimedAtMs: null, result: null });

  assert.equal((await request(route + '/claim', { method: 'POST', token: stranger.token })).status, 401);
  const claim = await request(route + '/claim', { method: 'POST', token: desktop.token, now: NOW + 1_000 });
  assert.deepEqual(await claim.json(), { requested: true, proof });
  assert.deepEqual(await (await request(route + '/claim', { method: 'POST', token: desktop.token })).json(), { requested: false });
  assert.equal((await request(route + '/result', { method: 'POST', token: desktop.token, json: { ran: 'yes' } })).status, 400);
  assert.equal((await request(route + '/result', { method: 'POST', token: desktop.token, json: { ran: true } })).status, 204);
  assert.equal((await request(route + '/result', { method: 'POST', token: desktop.token, json: { ran: false } })).status, 404);
  session = await (await request('/api/browsers/session', { cookie: browser.cookie })).json();
  assert.deepEqual(session.desktops[0].refresh, { requestedAtMs: NOW, claimedAtMs: NOW + 1_000, result: 'ran' });
  assert.equal((await ask({ now: NOW + 60_000 })).status, 202);
});

test('AT-108 OU-SYNC-018 the service takes a refresh only with a proof, relays it unchanged and hands it over once', async t => {
  const { accounts, request, enroll, link } = fixture(t);
  const desktop = await enroll();
  const browser = await link(desktop);
  const route = path(desktop) + '/refresh';
  const ask = (opts = {}) => request(route, { method: 'POST', cookie: browser.cookie, origin: ORIGIN, ...opts });
  const claim = async now => (await request(route + '/claim', { method: 'POST', token: desktop.token, now })).json();
  const first = proofFor(desktop), second = proofFor(desktop, NOW + 60_000);

  const refused = [];
  const type = { 'content-type': 'application/json' };
  assert.equal((await ask()).status, 415, 'a body without its type is refused as on every other JSON route');
  assert.equal((await ask({ headers: type })).status, 400, 'an empty body');
  for (const json of [{}, { proof: null }, { proof: 1 }, { proof: '' }, { proof: first.slice(1) }, { proof: first + 'A' },
    { proof: '+' + first.slice(1) }, { proof: first, requestedAtMs: NOW }]) {
    const { status } = await ask({ json });
    if (status !== 400) refused.push([json, status]);
  }
  assert.deepEqual(refused, [], 'every request without exactly one well-formed proof is refused with 400');
  assert.deepEqual(await claim(NOW), { requested: false }, 'a refused request reaches no desktop');

  // A refused request also leaves the allowance of the minute, and a rate-limited one leaves the waiting proof.
  assert.equal((await ask({ json: { proof: first } })).status, 202);
  assert.equal((await ask({ json: { proof: second }, now: NOW + 30_000 })).status, 429);
  assert.deepEqual(await claim(NOW + 31_000), { requested: true, proof: first });
  assert.deepEqual(await claim(NOW + 32_000), { requested: false });

  // The newest request replaces one that no desktop took.
  assert.equal((await ask({ json: { proof: first }, now: NOW + 60_000 })).status, 202);
  assert.equal((await ask({ json: { proof: second }, now: NOW + 120_000 })).status, 202);
  assert.deepEqual(await claim(NOW + 121_000), { requested: true, proof: second });

  const { db } = accounts.get('101');
  const stored = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all()
    .map(({ name }) => JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join('\n');
  for (const form of ['hex', 'base64', 'base64url']) assert.equal(stored.includes(SYNTHETIC_ROOT.toString(form)), false);
});

test('OU-SYNC-018 storage from before the proof takes new requests and never hands over an old one without a proof', async t => {
  const { request, enroll, link, env } = fixture(t);
  const { db, state } = sqliteFixture(t);
  let workspace = new Workspace(state);
  env.PRIVATE_WORKSPACES.getByName = () => workspace;
  const desktop = await enroll();
  const browser = await link(desktop);
  // The table and the version of 2706c08f, with one request that no desktop took.
  db.exec(`DROP TABLE refresh_requests;
    CREATE TABLE refresh_requests (
      desktop_id TEXT PRIMARY KEY NOT NULL REFERENCES desktops(id) ON DELETE CASCADE,
      requested_at_ms INTEGER NOT NULL,
      claimed_at_ms INTEGER,
      result TEXT CHECK (result IN ('ran', 'deferred'))
    ) STRICT;
    UPDATE schema_meta SET version = 2 WHERE id = 1;`);
  db.prepare('INSERT INTO refresh_requests (desktop_id, requested_at_ms) VALUES (?, ?)').run(desktop.desktopId, NOW);
  workspace = new Workspace(state);

  const route = path(desktop) + '/refresh';
  const claim = async now => (await request(route + '/claim', { method: 'POST', token: desktop.token, now })).json();
  assert.deepEqual(await claim(NOW + 1_000), { requested: false });
  const proof = proofFor(desktop, NOW + 61_000);
  assert.equal((await request(route, { method: 'POST', cookie: browser.cookie, origin: ORIGIN, json: { proof }, now: NOW + 61_000 })).status, 202);
  assert.deepEqual(await claim(NOW + 62_000), { requested: true, proof });
});

test('DO alarm accepts alarmInfo object, deletes 91-day-old snapshots, and schedules next alarm', async t => {
  const { accounts, request, enroll } = fixture(t);
  const desktop = await enroll();
  const uploaded = await request(path(desktop) + '/snapshot', {
    method: 'PUT', token: desktop.token, packet: packet(desktop.desktopId), now: NOW,
  });
  assert.equal(uploaded.status, 200);
  const [account] = accounts.values();
  const origNow = Date.now;
  try {
    // 91 days later: Cloudflare invokes alarm({ retryCount: 0, isRetry: false }).
    Date.now = () => NOW + 91 * 86_400_000;
    await account.workspace.alarm({ retryCount: 0, isRetry: false });
  } finally {
    Date.now = origNow;
  }
  const tables = account.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'snapshots'").all();
  assert.equal(tables.length, 0);
});

test('AT-124 failed alarm scheduling cannot acknowledge an upload; retry keeps the original expiry', async t => {
  const { request, enroll, env } = fixture(t);
  const { state } = sqliteFixture(t);
  let deadline;
  let unavailable = false;
  state.storage.setAlarm = async when => {
    if (unavailable) throw new Error('synthetic scheduler outage');
    deadline = Number(when);
  };
  const workspace = new Workspace(state);
  env.PRIVATE_WORKSPACES.getByName = () => workspace;
  t.mock.method(Date, 'now', () => NOW);
  const desktop = await enroll();
  const at = NOW + 86_400_000;
  const body = packet(desktop.desktopId);
  const upload = now => request(path(desktop) + '/snapshot', {
    method: 'PUT', token: desktop.token, packet: body, now,
  });
  unavailable = true;
  assert.equal((await upload(at)).status, 503);
  unavailable = false;
  deadline = undefined;
  const response = await upload(at + 60_000);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).receivedAtMs, at);
  assert.ok(deadline > at && deadline <= at + 90 * 86_400_000);
  await workspace.alarm(at + 91 * 86_400_000);
  assert.equal((await request(path(desktop) + '/state', { token: desktop.token })).status, 401);
});
