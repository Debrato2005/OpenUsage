import { MAX_PACKET_BYTES, SnapshotStore, validClientId } from './snapshots.mjs';

const BROWSER_COOKIE = '__Host-ou_browser';
const TOKEN = /^ou1\.([1-9][0-9]{0,15})\.[A-Za-z0-9_-]{43}$/;
const GITHUB_TOKEN = /^gho_[A-Za-z0-9_]{20,251}$/;
const GITHUB_LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const MAX_EPOCH = (1n << 64n) - 1n;
const MAX_JSON_BYTES = 2048;
const GITHUB_USER_URL = 'https://api.github.com/user';
const RESPONSE_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};
const NOT_AUTHORIZED = { status: 'not_authorized' };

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

async function sha256(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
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

async function withCredential(request, env, reader, operation, inputs = []) {
  const token = reader(request);
  const accountId = tokenAccount(token);
  if (!accountId) refuse(401, 'not_authorized');
  return env.PRIVATE_WORKSPACES.getByName(accountId).request(operation, [await sha256(token), ...inputs]);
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

async function registerDesktop(request, env, fetchGitHub) {
  await edgeLinkRate(request, env);
  const { githubToken } = await readJson(request, ['githubToken']);
  if (typeof githubToken !== 'string' || !GITHUB_TOKEN.test(githubToken)) refuse(400, 'invalid_request');
  const accountId = await verifiedGitHubAccount(githubToken, fetchGitHub);
  const desktopId = crypto.randomUUID();
  const token = createToken(accountId);
  result(await env.PRIVATE_WORKSPACES.getByName(accountId).request('register', [await sha256(token), desktopId]), 'registered');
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
  const issued = result(await env.PRIVATE_WORKSPACES.getByName(accountId).request('issueLink',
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
  const linked = result(await env.PRIVATE_WORKSPACES.getByName(accountId).request('redeemLink',
    [codeHash, crypto.randomUUID(), hash, previousHash, now]), 'linked');
  return json(201, { browserId: linked.browserId, desktopId: linked.desktopId, keyEpoch: linked.keyEpoch },
    setBrowserCookie(linked.reused ? previous : token));
}

async function desktopRoute(request, env, id, suffix, now) {
  const access = (operation, inputs) => withCredential(request, env, desktopToken, operation, inputs);
  if (request.method === 'GET' && suffix === '/state') {
    const { keyEpoch, browsers } = result(await access('desktopState', [id]), 'loaded');
    return json(200, { keyEpoch, browsers });
  }
  if (request.method === 'GET' && suffix === '/snapshot') {
    const { packet } = result(await withCredential(request, env, browserToken, 'browserSnapshot', [id]), 'saved');
    return new Response(packet, { headers: { ...RESPONSE_HEADERS, 'content-type': 'application/octet-stream' } });
  }
  if (request.method === 'PUT' && suffix === '/snapshot') {
    if (!tokenAccount(desktopToken(request))) refuse(401, 'not_authorized');
    requireContentType(request, 'application/octet-stream');
    const packet = await readBody(request.body, MAX_PACKET_BYTES, request.headers.get('content-length'));
    const { revision, receivedAtMs } = result(await access('upload', [id, packet, now]), 'stored', 'duplicate');
    return json(200, { revision, receivedAtMs });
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

export async function handle(request, env, fetchGitHub = fetch, now = Date.now()) {
  try {
    const { pathname, search, origin } = new URL(request.url);
    if (!pathname.startsWith('/api/') || search) refuse(404, 'not_found');
    const configured = URL.parse(env.WEB_ORIGIN ?? '');
    if (configured?.protocol !== 'https:' || configured.origin !== env.WEB_ORIGIN || !env.PRIVATE_WORKSPACES) refuse(503, 'unavailable');
    if (origin !== configured.origin) refuse(404, 'not_found');

    switch (`${request.method} ${pathname}`) {
      case 'POST /api/desktops': return await registerDesktop(request, env, fetchGitHub);
      case 'POST /api/links': return await issueLink(request, env, now);
      case 'POST /api/browsers': return await redeemBrowser(request, env, now);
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

  constructor(state) { this.#state = state; }

  request(operation, [hash, ...args]) {
    if (!this.#store) {
      const { storage } = this.#state;
      const initialized = operation === 'register' || [...storage.sql.exec(
        "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'desktops'",
      )].length > 0;
      if (!initialized) return NOT_AUTHORIZED;
      this.#store = new SnapshotStore(storage);
    }

    const store = this.#store;
    const loaded = value => value ? { status: 'loaded', ...value } : NOT_AUTHORIZED;
    const status = (success, name) => success ? { status: name } : NOT_AUTHORIZED;
    switch (operation) {
      case 'register': return { status: store.registerDesktop(args[0], hash) ? 'registered' : 'too_many_desktops' };
      case 'upload': return store.acceptSnapshot(args[0], hash, args[1], args[2]);
      case 'desktopState': return loaded(store.desktopState(args[0], hash));
      case 'listDesktops': {
        const desktops = store.listDesktops(hash);
        return loaded(desktops ? { desktops } : null);
      }
      case 'issueLink': return store.issueLink(args[0], hash, args[1], args[2], args[3]);
      case 'redeemLink': return store.redeemLink(hash, ...args);
      case 'browserState': return loaded(store.browserState(hash));
      case 'browserSnapshot': return store.browserSnapshot(args[0], hash);
      case 'revokeDesktop': return status(store.revokeDesktop(args[0], hash), 'revoked');
      case 'revokeBrowser': return status(store.revokeBrowser(hash), 'revoked');
      case 'revokeBrowserFromDesktop': return status(store.revokeBrowserFromDesktop(args[0], hash, args[1]), 'revoked');
      case 'deleteAccount': return this.#deleteAccount(hash);
      default: return NOT_AUTHORIZED;
    }
  }

  #deleteAccount(hash) {
    return this.#state.blockConcurrencyWhile(async () => {
      if (!this.#store?.hasDesktop(hash)) return NOT_AUTHORIZED;
      await this.#state.storage.deleteAll();
      this.#store = undefined;
      return { status: 'deleted' };
    });
  }
}
