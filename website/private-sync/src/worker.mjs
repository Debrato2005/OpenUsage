import {
  MAX_PACKET_BYTES,
  MAX_PARTS,
  SnapshotStore,
  isSchemaCurrent,
  validClientId,
  validHash,
  validRefreshProof,
} from './snapshots.mjs';

const WEATHER_PROVIDERS = [
  'codex', 'claude', 'gemini', 'antigravity', 'github-copilot', 'kiro',
  'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline',
];
const WEATHER_PLAN = /^[a-z0-9][a-z0-9 ._+-]{0,31}$/;

const BROWSER_COOKIE = '__Host-ou_browser';
const TOKEN = /^ou1\.([1-9][0-9]{0,15})\.[A-Za-z0-9_-]{43}$/;
const GITHUB_TOKEN = /^gho_[A-Za-z0-9_]{20,251}$/;
const GITHUB_LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const MAX_EPOCH = (1n << 64n) - 1n;
const MAX_JSON_BYTES = 2048;
const MAX_BOARD_BYTES = 192 * 1024;
const OPEN_BROWSERS_CAP = 'open-browsers';
const MAX_BROWSER_SOCKETS = 16;
const GITHUB_USER_URL = 'https://api.github.com/user';
const RESPONSE_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};
const NOT_AUTHORIZED = { status: 'not_authorized' };
const WEB_PAGES = new Set(['/', '/accounts', '/link', '/rank', '/privacy', '/terms']);
const WEB_HEADERS = {
  ...RESPONSE_HEADERS,
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

class Refusal extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function refuse(status, code) {
  throw new Refusal(status, code);
}

function json(status, payload, extra = {}) {
  return Response.json(payload, { status, headers: { ...RESPONSE_HEADERS, ...extra } });
}

function empty(extra = {}) {
  return new Response(null, { status: 204, headers: { ...RESPONSE_HEADERS, ...extra } });
}

function result(value, ...accepted) {
  if (accepted.includes(value.status)) return value;
  const status = {
    not_authorized: 401, not_found: 404, wrong_epoch: 409, revision_conflict: 409,
    too_many_desktops: 409, too_many_browsers: 409, rate_limited: 429, invalid_snapshot: 400,
  }[value.status];
  if (!status) refuse(503, 'unavailable');
  refuse(status, value.status);
}

async function readBody(stream, maximum, length = null) {
  if (length !== null && !/^(?:0|[1-9][0-9]*)$/.test(length)) refuse(400, 'invalid_request');
  if (Number(length) > maximum) refuse(413, 'too_large');
  const reader = stream?.getReader();
  if (!reader) refuse(400, 'invalid_request');
  const output = new Uint8Array(maximum);
  let used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) refuse(400, 'invalid_request');
      if (value.byteLength > maximum - used) refuse(413, 'too_large');
      output.set(value, used);
      used += value.byteLength;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (length !== null && Number(length) !== used) refuse(400, 'invalid_request');
  return output.buffer.slice(0, used);
}

function requireContentType(request, type) {
  const header = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (header !== type || request.headers.has('content-encoding')) refuse(415, 'unsupported_type');
}

async function readJson(request, keys) {
  requireContentType(request, 'application/json');
  const bytes = await readBody(request.body, MAX_JSON_BYTES, request.headers.get('content-length'));
  let input;
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    refuse(400, 'invalid_json');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    refuse(400, 'invalid_request');
  }
  return input;
}

function tokenAccount(raw) {
  const match = typeof raw === 'string' ? TOKEN.exec(raw) : null;
  return match && Number.isSafeInteger(Number(match[1])) ? match[1] : null;
}

async function sha256Bytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(value) {
  return sha256Bytes(new TextEncoder().encode(value));
}

function createToken(accountId) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return `ou1.${accountId}.${secret}`;
}

function browserToken(request) {
  const cookies = (request.headers.get('cookie') ?? '').split(';').map(item => item.trim());
  const found = cookies.filter(item => item.startsWith(`${BROWSER_COOKIE}=`));
  return found.length === 1 ? found[0].slice(BROWSER_COOKIE.length + 1) : null;
}

function desktopToken(request) {
  const header = request.headers.get('authorization');
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

function callWorkspace(workspace, operation, inputs) {
  return workspace instanceof Workspace
    ? workspace.requestDurable(operation, inputs)
    : workspace.request(operation, inputs);
}

async function withCredential(request, env, reader, operation, inputs = []) {
  const token = reader(request);
  const accountId = tokenAccount(token);
  if (!accountId) refuse(401, 'not_authorized');
  return callWorkspace(env.PRIVATE_WORKSPACES.getByName(accountId), operation, [await sha256(token), ...inputs]);
}

function setBrowserCookie(token, maxAge = 34_560_000) {
  return { 'set-cookie': `${BROWSER_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}` };
}

function sameOrigin(request, env) {
  if (request.headers.get('origin') !== env.WEB_ORIGIN) refuse(403, 'wrong_origin');
}

async function edgeLinkRate(request, env) {
  if (!env.PRIVATE_LINK_LIMIT) refuse(503, 'unavailable');
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (!(await env.PRIVATE_LINK_LIMIT.limit({ key: ip })).success) refuse(429, 'rate_limited');
}

async function verifiedGitHubAccount(token, fetchGitHub) {
  const response = await fetchGitHub(GITHUB_USER_URL, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'OpenUsage-Private-Sync' },
    redirect: 'error', signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 401) refuse(401, 'github_refused');
  if (!response.ok) refuse(503, 'github_unavailable');
  let user;
  try {
    const bytes = await readBody(response.body, 65_536);
    user = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    refuse(503, 'github_unavailable');
  }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0
    || typeof user.login !== 'string' || !GITHUB_LOGIN.test(user.login)) refuse(401, 'github_refused');
  return String(user.id);
}

async function registerDesktop(request, env, fetchGitHub, now) {
  await edgeLinkRate(request, env);
  const { githubToken } = await readJson(request, ['githubToken']);
  if (typeof githubToken !== 'string' || !GITHUB_TOKEN.test(githubToken)) refuse(400, 'invalid_request');
  const accountId = await verifiedGitHubAccount(githubToken, fetchGitHub);
  const desktopId = crypto.randomUUID();
  const token = createToken(accountId);
  result(await callWorkspace(env.PRIVATE_WORKSPACES.getByName(accountId), 'register', [await sha256(token), desktopId, now]), 'registered');
  return json(201, { desktopId, token, keyEpoch: '1' });
}

async function issueLink(request, env, now) {
  const token = desktopToken(request);
  const accountId = tokenAccount(token);
  if (!accountId) refuse(401, 'not_authorized');
  const { desktopId, keyEpoch } = await readJson(request, ['desktopId', 'keyEpoch']);
  if (!validClientId(desktopId) || typeof keyEpoch !== 'string' || !/^[1-9][0-9]{0,19}$/.test(keyEpoch)
    || BigInt(keyEpoch) > MAX_EPOCH) refuse(400, 'invalid_request');
  const code = createToken(accountId);
  const [hash, codeHash] = await Promise.all([sha256(token), sha256(code)]);
  const issued = result(await callWorkspace(env.PRIVATE_WORKSPACES.getByName(accountId), 'issueLink',
    [hash, desktopId, keyEpoch, codeHash, now]), 'issued');
  return json(201, { code, expiresAtMs: issued.expiresAtMs });
}

async function redeemBrowser(request, env, now) {
  sameOrigin(request, env);
  await edgeLinkRate(request, env);
  const { code } = await readJson(request, ['code']);
  const accountId = tokenAccount(code);
  if (!accountId) refuse(401, 'not_authorized');
  const previous = browserToken(request);
  const previousHash = tokenAccount(previous) === accountId ? await sha256(previous) : null;
  const token = createToken(accountId);
  const [codeHash, hash] = await Promise.all([sha256(code), sha256(token)]);
  const linked = result(await callWorkspace(env.PRIVATE_WORKSPACES.getByName(accountId), 'redeemLink',
    [codeHash, crypto.randomUUID(), hash, previousHash, now]), 'linked');
  return json(201, { browserId: linked.browserId, desktopId: linked.desktopId, keyEpoch: linked.keyEpoch },
    setBrowserCookie(linked.reused ? previous : token));
}

function wantsOpenBrowsers(request) {
  const header = request.headers.get('x-openusage-sync-caps');
  return typeof header === 'string'
    && header.split(',').some(value => value.trim() === OPEN_BROWSERS_CAP);
}

async function desktopRoute(request, env, id, suffix, now) {
  const access = (operation, inputs) => withCredential(request, env, desktopToken, operation, inputs);
  if (request.method === 'GET' && suffix === '/state') {
    const includeOpen = wantsOpenBrowsers(request);
    const { keyEpoch, browsers, openBrowsers } = result(await access('desktopState', [id, includeOpen]), 'loaded');
    return json(200, openBrowsers === undefined ? { keyEpoch, browsers } : { keyEpoch, browsers, openBrowsers });
  }
  if (request.method === 'GET' && suffix === '/snapshot') {
    const snap = result(await withCredential(request, env, browserToken, 'browserSnapshot', [id]), 'saved');
    if (snap.format === 2) {
      return json(200, {
        format: 2,
        revision: snap.revision,
        keyEpoch: snap.keyEpoch,
        snapshotId: snap.snapshotId,
        partCount: snap.partCount,
        receivedAtMs: snap.receivedAtMs,
      });
    }
    return new Response(snap.packet, { headers: { ...RESPONSE_HEADERS, 'content-type': 'application/octet-stream' } });
  }
  if (request.method === 'PUT' && suffix === '/snapshot') {
    if (!tokenAccount(desktopToken(request))) refuse(401, 'not_authorized');
    requireContentType(request, 'application/octet-stream');
    const packet = await readBody(request.body, MAX_PACKET_BYTES, request.headers.get('content-length'));
    const digest = await sha256Bytes(packet);
    const { revision, receivedAtMs } = result(await access('upload', [id, packet, now, digest]), 'stored', 'duplicate');
    return json(200, { revision, receivedAtMs });
  }
  const partPut = /^\/snapshot\/parts\/(0|[1-9][0-9]*)$/.exec(suffix);
  if (request.method === 'PUT' && partPut) {
    const partIndex = Number(partPut[1]);
    if (!Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= MAX_PARTS) refuse(400, 'invalid_snapshot');
    result(await access('authorizeDesktop', [id]), 'authorized');
    requireContentType(request, 'application/octet-stream');
    const packet = await readBody(request.body, MAX_PACKET_BYTES, request.headers.get('content-length'));
    const digest = await sha256Bytes(packet);
    const out = result(
      await access('uploadPart', [id, partIndex, packet, now, digest]),
      'staged', 'staged_duplicate', 'committed',
    );
    if (out.status === 'staged' || out.status === 'staged_duplicate') {
      return json(out.status === 'staged' ? 202 : 200, {
        status: 'staged',
        revision: out.revision,
        partIndex: out.partIndex,
        partCount: out.partCount,
        receivedParts: out.receivedParts,
      });
    }
    return json(200, {
      status: 'committed',
      revision: out.revision,
      receivedAtMs: out.receivedAtMs,
      partIndex: out.partIndex,
      partCount: out.partCount,
    });
  }
  if (request.method === 'DELETE' && suffix === '/snapshot/parts') {
    result(await access('abortParts', [id]), 'aborted');
    return empty();
  }
  const partGet = /^\/snapshot\/revisions\/([1-9][0-9]{0,19})\/parts\/(0|[1-9][0-9]*)$/.exec(suffix);
  if (request.method === 'GET' && partGet) {
    const partIndex = Number(partGet[2]);
    if (!Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= MAX_PARTS) refuse(404, 'not_found');
    const { packet } = result(await withCredential(request, env, browserToken, 'browserSnapshotPart', [id, partGet[1], partIndex]), 'saved');
    return new Response(packet, { headers: { ...RESPONSE_HEADERS, 'content-type': 'application/octet-stream' } });
  }
  if (request.method === 'POST' && suffix === '/refresh') {
    sameOrigin(request, env);
    const { proof } = await readJson(request, ['proof']);
    if (!validRefreshProof(proof)) refuse(400, 'invalid_request');
    const { requestedAtMs } = result(await withCredential(request, env, browserToken, 'requestRefresh', [id, now, proof]), 'requested');
    return json(202, { requestedAtMs });
  }
  if (request.method === 'POST' && suffix === '/refresh/claim') {
    const includeOpen = wantsOpenBrowsers(request);
    const { requested, proof, openBrowsers } = result(await access('claimRefresh', [id, now, includeOpen]), 'loaded');
    return json(200, { requested, proof, openBrowsers });
  }
  if (request.method === 'POST' && suffix === '/refresh/result') {
    if (!tokenAccount(desktopToken(request))) refuse(401, 'not_authorized');
    const { ran } = await readJson(request, ['ran']);
    if (typeof ran !== 'boolean') refuse(400, 'invalid_request');
    result(await access('reportRefresh', [id, ran]), 'reported');
    return empty();
  }
  if (request.method === 'DELETE' && suffix === '') {
    result(await access('revokeDesktop', [id]), 'revoked');
    return empty();
  }
  if (request.method === 'DELETE' && suffix.startsWith('/browsers/')) {
    const browserId = suffix.slice('/browsers/'.length);
    if (validClientId(browserId)) {
      result(await access('revokeBrowserFromDesktop', [id, browserId]), 'revoked');
      return empty();
    }
  }
  refuse(404, 'not_found');
}

async function staticAsset(request, url, env) {
  const page = WEB_PAGES.has(url.pathname);
  const asset = /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css|ttf|png)$/.test(url.pathname);
  if (!env.ASSETS || (request.method !== 'GET' && request.method !== 'HEAD') || (!page && !asset)) {
    refuse(404, 'not_found');
  }
  const upstream = await env.ASSETS.fetch(new Request(new URL(page ? '/index.html' : url.pathname, url), {
    method: request.method,
  }));
  const headers = new Headers(upstream.headers);
  for (const [key, value] of Object.entries(WEB_HEADERS)) headers.set(key, value);
  // Only Overview needs the bundled Rust calculator. Keep JS eval blocked.
  if (url.pathname === '/') headers.set('content-security-policy',
    WEB_HEADERS['content-security-policy'].replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"));
  if (asset && upstream.ok) headers.set('cache-control', 'public, max-age=31536000, immutable');
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function readLimit(request, env, prefix = 'read:') {
  if (!env.READ_LIMITER) return;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (!(await env.READ_LIMITER.limit({ key: `${prefix}${ip}` })).success) refuse(429, 'rate_limited');
}

async function publicBoard(request, url, env, fetchUpstream) {
  await readLimit(request, env, 'read:board:');
  const origin = URL.parse(env.BOARD_ORIGIN ?? '');
  if (origin?.protocol !== 'https:' || origin.origin !== env.BOARD_ORIGIN) refuse(503, 'unavailable');
  const { searchParams } = url;
  const period = searchParams.get('period'), metric = searchParams.get('metric');
  if (searchParams.size !== 2 || !['7d', '30d', 'all'].includes(period) || !['tokens', 'value'].includes(metric)) {
    refuse(400, 'invalid_request');
  }
  const target = new URL('/v1/leaderboard', origin);
  target.search = new URLSearchParams({ period, metric });
  // A service binding reaches the leaderboard Worker directly. Cloudflare refuses a
  // public fetch between two workers.dev Workers on one account.
  const send = env.BOARD ? (input, init) => env.BOARD.fetch(input, init) : fetchUpstream;
  const upstream = await send(target, {
    headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5_000),
  });
  if (!upstream.ok || upstream.headers.get('content-type')?.split(';')[0] !== 'application/json') refuse(503, 'unavailable');
  const bytes = await readBody(upstream.body, MAX_BOARD_BYTES);
  const cacheControl = upstream.headers.get('cache-control') ?? 'no-store';
  return new Response(bytes, {
    headers: {
      'cache-control': cacheControl,
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-type': 'application/json',
    },
  });
}

async function publicWeather(request, url, env, fetchUpstream, now, ctx) {
  await readLimit(request, env, 'read:weather:');
  const origin = URL.parse(env.BOARD_ORIGIN ?? '');
  if (origin?.protocol !== 'https:' || origin.origin !== env.BOARD_ORIGIN) refuse(503, 'unavailable');
  const { searchParams } = url;
  const keys = [...searchParams.keys()];
  if (keys.length !== 3 || new Set(keys).size !== 3) refuse(400, 'invalid_request');
  const provider = searchParams.get('provider');
  const plan = searchParams.get('plan');
  const minutesRaw = searchParams.get('minutes');
  if (
    !WEATHER_PROVIDERS.includes(provider)
    || typeof plan !== 'string' || !WEATHER_PLAN.test(plan)
    || typeof minutesRaw !== 'string' || !/^\d{1,5}$/.test(minutesRaw)
  ) {
    refuse(400, 'invalid_request');
  }
  const minutes = Number(minutesRaw);
  if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 44_640) refuse(400, 'invalid_request');
  const cache = globalThis.caches?.default;
  const bucket = Math.floor(now / 60_000);
  const cacheKey = cache
    ? new Request(new URL(`/__cache/public/weather?b=${bucket}&provider=${encodeURIComponent(provider)}&plan=${encodeURIComponent(plan)}&minutes=${minutesRaw}`, request.url))
    : null;
  if (cache && cacheKey) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return new Response(await cached.arrayBuffer(), {
        status: 200,
        headers: { ...RESPONSE_HEADERS, 'content-type': 'application/json' },
      });
    }
  }
  const target = new URL('/v1/weather', origin);
  target.search = new URLSearchParams({ provider, plan, minutes: minutesRaw });
  const send = env.BOARD ? (input, init) => env.BOARD.fetch(input, init) : fetchUpstream;
  const upstream = await send(target, {
    headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5_000),
  });
  if (!upstream.ok || upstream.headers.get('content-type')?.split(';')[0] !== 'application/json') refuse(503, 'unavailable');
  const bytes = await readBody(upstream.body, MAX_BOARD_BYTES);
  if (cache && cacheKey) {
    const stored = cache.put(cacheKey, new Response(bytes, {
      status: 200,
      headers: {
        'cache-control': 'public, max-age=60',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'content-type': 'application/json',
      },
    }));
    if (ctx?.waitUntil) ctx.waitUntil(stored);
    else await stored;
  }
  return new Response(bytes, { headers: { ...RESPONSE_HEADERS, 'content-type': 'application/json' } });
}

async function browserUpdates(request, env) {
  sameOrigin(request, env);
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') refuse(400, 'invalid_request');
  const token = browserToken(request);
  const accountId = tokenAccount(token);
  if (!accountId) refuse(401, 'not_authorized');
  return env.PRIVATE_WORKSPACES.getByName(accountId).fetch(new Request('https://workspace.internal/updates', {
    headers: { upgrade: 'websocket', 'x-browser-hash': await sha256(token) },
  }));
}

export async function handle(request, env, fetchUpstream = fetch, now = Date.now(), ctx = null) {
  try {
    const url = new URL(request.url);
    const { pathname, search, origin } = url;
    if (!pathname.startsWith('/api/')) return await staticAsset(request, url, env);
    if (request.method === 'GET' && pathname === '/api/public/leaderboard') return await publicBoard(request, url, env, fetchUpstream);
    if (pathname === '/api/public/weather') {
      if (request.method !== 'GET') refuse(405, 'method_not_allowed');
      return await publicWeather(request, url, env, fetchUpstream, now, ctx);
    }
    if (search) refuse(404, 'not_found');
    const configured = URL.parse(env.WEB_ORIGIN ?? '');
    if (configured?.protocol !== 'https:' || configured.origin !== env.WEB_ORIGIN || !env.PRIVATE_WORKSPACES) refuse(503, 'unavailable');
    if (origin !== configured.origin) refuse(404, 'not_found');

    switch (`${request.method} ${pathname}`) {
      case 'POST /api/desktops': return await registerDesktop(request, env, fetchUpstream, now);
      case 'POST /api/links': return await issueLink(request, env, now);
      case 'POST /api/browsers': return await redeemBrowser(request, env, now);
      case 'GET /api/browsers/updates': return await browserUpdates(request, env);
      case 'GET /api/desktops': {
        const { desktops } = result(await withCredential(request, env, desktopToken, 'listDesktops'), 'loaded');
        return json(200, { desktops });
      }
      case 'GET /api/browsers/session': {
        const { browserId, desktops } = result(await withCredential(request, env, browserToken, 'browserState'), 'loaded');
        return json(200, { browserId, desktops });
      }
      case 'DELETE /api/browsers/session':
        sameOrigin(request, env);
        result(await withCredential(request, env, browserToken, 'revokeBrowser'), 'revoked');
        return empty(setBrowserCookie('', 0));
      case 'DELETE /api/account':
        result(await withCredential(request, env, desktopToken, 'deleteAccount'), 'deleted');
        return empty();
    }

    const match = /^\/api\/desktops\/([^/]+)(.*)$/.exec(pathname);
    if (match && validClientId(match[1])) return await desktopRoute(request, env, match[1], match[2], now);
    refuse(404, 'not_found');
  } catch (error) {
    if (error instanceof Refusal) return json(error.status, { error: error.code });
    return json(503, { error: 'unavailable' });
  }
}

// Only the Worker reaches these operations over its private Durable Object binding.
export class Workspace {
  #state;
  #store;
  #alarmAt;
  #alarmPending;
  #alarmGeneration = 0;

  constructor(state) { this.#state = state; }

  request(operation, inputs) {
    const { response, alarm } = this.#dispatch(operation, inputs);
    if (alarm) void alarm.catch(() => {});
    return response;
  }

  async requestDurable(operation, inputs) {
    const { response, alarm } = this.#dispatch(operation, inputs);
    if (alarm) await alarm;
    return await response;
  }

  #dispatch(operation, [hash, ...args]) {
    if (!this.#store) {
      const { storage } = this.#state;
      if (isSchemaCurrent(storage)) {
        this.#store = new SnapshotStore(storage, Date.now(), true);
      } else {
        const initialized = operation === 'register' || [...storage.sql.exec(
          "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'desktops'",
        )].length > 0;
        if (!initialized) return { response: NOT_AUTHORIZED, alarm: undefined };
        const nowMs = operation === 'register' ? (args[1] ?? Date.now())
          : operation === 'upload' ? args[2]
          : operation === 'uploadPart' ? args[3]
          : operation === 'issueLink' ? args[3]
          : Date.now();
        this.#store = new SnapshotStore(storage, nowMs, false);
      }
    }

    const store = this.#store;
    const loaded = value => value ? { status: 'loaded', ...value } : NOT_AUTHORIZED;
    const done = (response, alarm) => ({ response, alarm });
    switch (operation) {
      case 'register': {
        const registered = store.registerDesktop(args[0], hash, args[1] ?? Date.now());
        // Roll back an unreturned registration row if durable alarm scheduling fails (OU-SYNC-021).
        const alarm = registered ? this.#scheduleAlarm()?.catch(error => {
          if (this.#store === store) {
            try { store.revokeDesktop(args[0], hash); } catch { /* preserve original alarm error */ }
          }
          throw error;
        }) : undefined;
        return done({ status: registered ? 'registered' : 'too_many_desktops' }, alarm);
      }
      case 'authorizeDesktop': {
        return done(store.authorizeDesktop(args[0], hash) ? { status: 'authorized' } : NOT_AUTHORIZED);
      }
      case 'upload': {
        const receipt = store.acceptSnapshot(args[0], hash, args[1], args[2], args[3] ?? null);
        if (receipt.status === 'stored') this.#notify(args[0]);
        const alarm = receipt.status === 'stored' || receipt.status === 'duplicate'
          ? this.#scheduleAlarm()
          : undefined;
        return done(receipt, alarm);
      }
      case 'uploadPart': {
        const receipt = store.acceptSnapshotPart(args[0], hash, args[1], args[2], args[3], args[4]);
        if (receipt.status === 'committed' && !receipt.duplicate) this.#notify(args[0]);
        const alarm = receipt.status === 'staged' || receipt.status === 'staged_duplicate' || receipt.status === 'committed'
          ? this.#scheduleAlarm()
          : undefined;
        return done(receipt, alarm);
      }
      case 'abortParts': {
        return done(store.abortSnapshotParts(args[0], hash));
      }
      case 'desktopState': {
        const state = loaded(store.desktopState(args[0], hash));
        if (args[1] && state.status === 'loaded') {
          const openBrowsers = this.#openBrowserCount(args[0]);
          if (openBrowsers !== undefined) state.openBrowsers = openBrowsers;
        }
        return done(state);
      }
      case 'listDesktops': {
        const desktops = store.listDesktops(hash);
        return done(loaded(desktops ? { desktops } : null));
      }
      case 'issueLink': {
        const issued = store.issueLink(args[0], hash, args[1], args[2], args[3]);
        return done(issued, issued.status === 'issued' ? this.#scheduleAlarm() : undefined);
      }
      case 'redeemLink': return done(store.redeemLink(hash, ...args));
      case 'browserState': return done(loaded(store.browserState(hash)));
      case 'browserSnapshot': return done(store.browserSnapshot(args[0], hash));
      case 'browserSnapshotPart': return done(store.browserSnapshotPart(args[0], hash, args[1], args[2]));
      case 'revokeDesktop': return done(this.#revoked(store.revokeDesktop(args[0], hash)));
      case 'revokeBrowser': return done(this.#revoked(store.revokeBrowser(hash)));
      case 'revokeBrowserFromDesktop': return done(this.#revoked(store.revokeBrowserFromDesktop(args[0], hash, args[1])));
      case 'deleteAccount': return done(this.#deleteAccount(hash));
      case 'requestRefresh': return done(this.#changed(store.requestRefresh(args[0], hash, args[1], args[2]), 'requested', args[0]));
      case 'claimRefresh': {
        const value = store.claimRefresh(args[0], hash, args[1]);
        // Avoid notifying linked browsers on idle polls with no pending refresh.
        if (value.status === 'loaded' && value.requested) this.#notify(args[0]);
        if (args[2] && value.status === 'loaded') {
          const openBrowsers = this.#openBrowserCount(args[0]);
          if (openBrowsers !== undefined) value.openBrowsers = openBrowsers;
        }
        return done(value);
      }
      case 'reportRefresh': return done(this.#changed(store.reportRefresh(args[0], hash, args[1]), 'reported', args[0]));
      default: return done(NOT_AUTHORIZED);
    }
  }

  subscribe(hash, pair, upgrade) {
    if (!this.request('browserState', [hash]).browserId) return json(401, { error: 'not_authorized' });
    if (this.#state.getWebSockets().length >= MAX_BROWSER_SOCKETS) return json(429, { error: 'rate_limited' });
    const { 0: client, 1: server } = pair();
    this.#state.acceptWebSocket(server);
    server.serializeAttachment(hash);
    return upgrade(client);
  }

  #changed(value, success, desktopId) {
    if (value.status === success) this.#notify(desktopId);
    return value;
  }

  #revoked(success) {
    if (!success) return NOT_AUTHORIZED;
    this.#notify();
    return { status: 'revoked' };
  }

  #openBrowserCount(desktopId) {
    if (typeof this.#state.getWebSockets !== 'function') return undefined;
    let sockets;
    try {
      sockets = this.#state.getWebSockets();
    } catch {
      return undefined;
    }
    if (!Array.isArray(sockets)) return undefined;
    const hashes = new Set();
    for (const socket of sockets) {
      if (typeof socket?.readyState === 'number' && socket.readyState !== 1) continue;
      try {
        const hash = socket.deserializeAttachment();
        if (validHash(hash)) hashes.add(hash);
      } catch {
        // Ignore sockets closing or unreadable during counting.
      }
    }
    if (hashes.size === 0) return 0;
    return this.#store?.openBrowserCount(desktopId, [...hashes]) ?? 0;
  }

  #notify(desktopId) {
    for (const socket of this.#state.getWebSockets?.() ?? []) {
      try {
        const view = this.#store?.browserState(socket.deserializeAttachment());
        if (!view) {
          socket.send('ended');
          socket.close(1008, 'Session ended');
        } else if (!desktopId || view.desktops.some(row => row.desktopId === desktopId)) {
          socket.send('changed');
        }
      } catch {
        // The storage transaction already committed. A dropped socket reconnects independently.
        try { socket.close(1011, 'Updates unavailable'); } catch { /* peer already closed */ }
      }
    }
  }

  async alarm(alarmInfo) {
    // Cloudflare passes { retryCount, isRetry } to alarm(), not a timestamp number (OU-SYNC-021).
    const now = typeof alarmInfo === 'number' ? alarmInfo : Date.now();
    this.#alarmGeneration += 1;
    this.#alarmAt = undefined;
    this.#alarmPending = undefined;
    if (!this.#store) {
      if (isSchemaCurrent(this.#state.storage)) {
        this.#store = new SnapshotStore(this.#state.storage, now, true);
      } else {
        const initialized = [...this.#state.storage.sql.exec(
          "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'desktops'",
        )].length > 0;
        if (!initialized) {
          await this.#state.storage.deleteAll();
          return;
        }
        this.#store = new SnapshotStore(this.#state.storage, now, false);
      }
    }
    const empty = this.#store.prune(now);
    if (empty) {
      await this.#state.storage.deleteAll();
      this.#store = undefined;
      this.#notify();
    } else {
      await this.#scheduleAlarm({ force: true });
    }
  }

  #scheduleAlarm({ force = false } = {}) {
    if (typeof this.#state.storage.setAlarm !== 'function') return undefined;
    const target = this.#store?.nextCleanupAtMs();
    if (target === null || target === undefined) return undefined;
    if (!force && this.#alarmPending?.target === target) return this.#alarmPending.promise;
    if (!force && !this.#alarmPending && this.#alarmAt === target) return undefined;

    const generation = this.#alarmGeneration;
    const previous = this.#alarmPending?.promise;
    let entry;
    const run = () => {
      if (this.#alarmGeneration !== generation) return undefined;
      const desired = this.#store?.nextCleanupAtMs();
      if (desired === null || desired === undefined) return undefined;
      if (entry) entry.target = desired;
      if (!force && this.#alarmAt === desired) return undefined;
      const callSetAlarm = () => {
        if (this.#alarmGeneration !== generation) return undefined;
        let pending;
        try {
          pending = this.#state.storage.setAlarm(desired);
        } catch (error) {
          return Promise.reject(error);
        }
        return Promise.resolve(pending).then(() => {
          if (this.#alarmGeneration === generation) this.#alarmAt = desired;
        });
      };
      if (!force && typeof this.#state.storage.getAlarm === 'function') {
        let existing;
        try {
          existing = this.#state.storage.getAlarm();
        } catch (error) {
          return Promise.reject(error);
        }
        return Promise.resolve(existing).then(current => {
          if (this.#alarmGeneration !== generation) return undefined;
          if (current === desired) {
            this.#alarmAt = desired;
            return undefined;
          }
          return callSetAlarm();
        });
      }
      return callSetAlarm();
    };

    const raw = previous ? previous.catch(() => {}).then(run) : run();
    if (!raw) return undefined;
    entry = { target, promise: undefined };
    entry.promise = Promise.resolve(raw).then(
      value => {
        if (this.#alarmPending === entry) this.#alarmPending = undefined;
        return value;
      },
      error => {
        if (this.#alarmPending === entry) this.#alarmPending = undefined;
        if (this.#alarmGeneration === generation) this.#alarmAt = undefined;
        throw error;
      },
    );
    this.#alarmPending = entry;
    return entry.promise;
  }

  #deleteAccount(hash) {
    return this.#state.blockConcurrencyWhile(async () => {
      if (!this.#store?.hasDesktop(hash)) return NOT_AUTHORIZED;
      await this.#state.storage.deleteAll();
      this.#alarmGeneration += 1;
      this.#store = undefined;
      this.#alarmAt = undefined;
      this.#alarmPending = undefined;
      this.#notify();
      return { status: 'deleted' };
    });
  }
}
