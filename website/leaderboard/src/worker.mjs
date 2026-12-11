// The opt-in OpenUsage leaderboard (SRS Section 14A). It accepts only the fields that
// OU-BOARD-003 permits, from local log totals, and it ranks values that it cannot prove.
// See docs/decisions/2026-11-07-leaderboard-service.md for every rule in this file.
import { METRICS, PERIODS, STANDINGS_CSS, standingsPage } from './standings.mjs';
import { PROFILE_CSS, PROFILE_DAYS, profilePage } from './profile.mjs';

export const TITLE = 'Self-reported';
export const TOOLS = ['claude', 'codex', 'opencode', 'amp', 'droid', 'codebuff', 'hermes', 'pi', 'goose', 'kilo', 'copilot', 'gemini', 'antigravity', 'kimi', 'qwen', 'openclaw', 'grok', 'zcode'];
const MAX_BODY = 64 * 1024;
const MAX_ROWS = 400;
const MAX_COUNT = 1_000_000_000_000;
const MAX_DEVICES = 5;
const JOINS_PER_HOUR = 3;
const LEAVES_PER_HOUR = 3;
const SYNCS_PER_HOUR = 30;
/** A user day above this total is flagged and left out of the ranks until a maintainer reviews it. */
export const DAY_CEILING = 2_000_000_000;
const RANK_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MODEL = /^[a-z0-9.:-]{1,64}$/;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REQUIRED_ROW_KEYS = ['date', 'tool', 'model', 'totalTokens', 'estimatedValueMicros'];
/** A tool that does not report a token type leaves it out or sends null. The Worker never reads it as zero. */
const TYPE_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];

class Refused extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
});
const refuse = (status, code) => { throw new Refused(status, code); };

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT;

async function body(request) {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY) refuse(413, 'too_large');
  const reader = request.body?.getReader();
  if (!reader) refuse(400, 'invalid_json');
  const bytes = new Uint8Array(MAX_BODY);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) refuse(500, 'unavailable');
      if (value.byteLength > MAX_BODY - length) refuse(413, 'too_large');
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch (error) {
    // Do not wait for the source to finish cancellation.
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))); } catch { return refuse(400, 'invalid_json'); }
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

const day = date => date.toISOString().slice(0, 10);
const hour = date => date.toISOString().slice(0, 13);

/** A date within the last 400 days and not in the future, as a real calendar date. */
function validDate(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || day(parsed) !== value) return false;
  const earliest = new Date(now); earliest.setUTCDate(earliest.getUTCDate() - 400);
  return value <= day(now) && value >= day(earliest);
}

function permittedKeys(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return false;
  const keys = Object.keys(row);
  return REQUIRED_ROW_KEYS.every(key => keys.includes(key)) && keys.every(key => REQUIRED_ROW_KEYS.includes(key) || TYPE_KEYS.includes(key));
}

/** Every row must hold only the permitted fields, add up, and be unique (OU-BOARD-003, OU-BOARD-004). */
export function validRows(rows, now) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) return false;
  const keys = new Set();
  for (const row of rows) {
    if (!permittedKeys(row) || !validDate(row.date, now) || !TOOLS.includes(row.tool) || typeof row.model !== 'string' || !MODEL.test(row.model)) return false;
    const parts = TYPE_KEYS.map(key => row[key] ?? null);
    const present = parts.filter(part => part !== null);
    if (!present.every(count) || !count(row.totalTokens)) return false;
    // All four types present: the total equals their sum. Otherwise the total covers the types that are present.
    const sum = present.reduce((a, b) => a + b, 0);
    if (present.length === TYPE_KEYS.length ? sum !== row.totalTokens : sum > row.totalTokens) return false;
    if (!(row.estimatedValueMicros === null || count(row.estimatedValueMicros))) return false;
    const key = `${row.date}|${row.tool}|${row.model}`;
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

// Check the statement result before accepting a conditional write.
function changedOne(result) {
  if (result?.success !== true || ![0, 1].includes(result.meta?.changes)) refuse(500, 'unavailable');
  return result.meta.changes === 1;
}

function batchRows(results, length) {
  if (!Array.isArray(results) || results.length !== length
    || results.some(result => result?.success !== true || !Array.isArray(result.results))) refuse(500, 'unavailable');
  return results[0].results;
}

async function limited(db, key, limit, now) {
  const window = hour(now);
  const result = await db.prepare(
    `INSERT INTO limits (key, hour, count) VALUES (?1, ?2, 1)
     ON CONFLICT (key, hour) DO UPDATE SET count = count + 1 WHERE count < ?3`,
  ).bind(key, window, limit).run();
  if (!changedOne(result)) return true;
  await pruneLimits(db, now);
  return false;
}

async function pruneLimits(db, now) {
  const result = await db.prepare('DELETE FROM limits WHERE hour < ?1').bind(hour(new Date(now.getTime() - 2 * 3600_000))).run();
  if (result?.success !== true || !Number.isSafeInteger(result.meta?.changes) || result.meta.changes < 0) refuse(500, 'unavailable');
}

async function tokenHash(request) {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer ([0-9a-f]{64})$/.exec(header)?.[1];
  if (!token) refuse(401, 'not_joined');
  return sha256(token);
}

async function device(hash, db) {
  const found = await db.prepare('SELECT d.device_id, u.github_id FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ?1').bind(hash).first();
  return found ?? refuse(401, 'not_joined');
}

async function authLimit(request, env, prefix = '') {
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  // The edge limiter sees the IP address for a moment. The database never stores it.
  if (!env.JOIN_LIMITER) refuse(503, 'limiter_unavailable');
  if (!(await env.JOIN_LIMITER.limit({ key: `${prefix}${ip}` })).success) refuse(429, 'rate_limited');
}

const validGitHubToken = token => typeof token === 'string' && token.length >= 20 && token.length <= 255;

async function githubAccount(token, deps) {
  const account = await deps.fetchGitHubUser(token);
  if (!account || !Number.isSafeInteger(account.id) || account.id <= 0 || typeof account.login !== 'string' || !LOGIN.test(account.login)) refuse(401, 'github_refused');
  return account;
}

/** Joining reads the GitHub account once and discards the GitHub token (OU-BOARD-002). */
async function join(request, env, deps, now) {
  await authLimit(request, env);
  const input = await body(request);
  if (!exactKeys(input, ['githubToken', 'deviceId']) || !validGitHubToken(input.githubToken)
    || typeof input.deviceId !== 'string' || !UUID.test(input.deviceId)) refuse(400, 'invalid_request');
  const account = await githubAccount(input.githubToken, deps);
  if (await limited(env.DB, `join:${account.id}`, JOINS_PER_HOUR, now)) refuse(429, 'rate_limited');
  const token = newToken();
  const hash = await sha256(token);
  // Resolve the GitHub identity, capacity, and token write in one transaction.
  const results = await env.DB.batch([
    env.DB.prepare('INSERT INTO users (github_id, login, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (github_id) DO UPDATE SET login = excluded.login')
      .bind(account.id, account.login, now.toISOString()),
    env.DB.prepare(
      `INSERT INTO devices (user_id, device_id, token_hash, created_at) SELECT u.id, ?2, ?3, ?4 FROM users u
       WHERE u.github_id = ?1 AND (EXISTS (SELECT 1 FROM devices WHERE user_id = u.id AND device_id = ?2)
         OR (SELECT count(*) FROM devices WHERE user_id = u.id) < ?5)
       ON CONFLICT (user_id, device_id) DO UPDATE SET token_hash = excluded.token_hash`,
    ).bind(account.id, input.deviceId, hash, now.toISOString(), MAX_DEVICES),
  ]);
  batchRows(results, 2);
  if (!changedOne(results[1])) refuse(409, 'too_many_devices');
  return json(200, { token, login: account.login });
}

/** A repeated sync replaces the same device, date, tool and model (OU-BOARD-009). */
async function sync(request, env, now) {
  const hash = await tokenHash(request);
  const { github_id: githubId, device_id: deviceId } = await device(hash, env.DB);
  if (await limited(env.DB, `sync-github:${githubId}`, SYNCS_PER_HOUR, now)) refuse(429, 'rate_limited');
  const input = await body(request);
  if (!exactKeys(input, ['deviceId', 'rows']) || input.deviceId !== deviceId || !validRows(input.rows, now)) refuse(400, 'invalid_request');
  // The token check and every mutation share one transaction, including empty syncs.
  const statements = [env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1 AND device_id = ?2').bind(hash, deviceId)];
  statements.push(...input.rows.map(row => env.DB.prepare(
    `INSERT INTO days (user_id, device_id, date, tool, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, estimated_value_micros)
     SELECT d.user_id, d.device_id, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
     FROM devices d WHERE d.token_hash = ?1 AND d.device_id = ?2
     ON CONFLICT (user_id, device_id, date, tool, model) DO UPDATE SET input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
       cache_read_tokens = excluded.cache_read_tokens, cache_write_tokens = excluded.cache_write_tokens, total_tokens = excluded.total_tokens,
       estimated_value_micros = excluded.estimated_value_micros`,
  ).bind(hash, deviceId, row.date, row.tool, row.model, row.inputTokens ?? null, row.outputTokens ?? null, row.cacheReadTokens ?? null, row.cacheWriteTokens ?? null, row.totalTokens, row.estimatedValueMicros)));
  const dates = [...new Set(input.rows.map(row => row.date))];
  for (const date of dates) {
    statements.push(env.DB.prepare(
      `INSERT INTO flags (user_id, date) SELECT d.user_id, ?2 FROM devices d WHERE d.token_hash = ?1
       AND (SELECT coalesce(sum(total_tokens), 0) FROM days WHERE user_id = d.user_id AND date = ?2) > ?3
       ON CONFLICT (user_id, date) DO NOTHING`,
    ).bind(hash, date, DAY_CEILING));
  }
  if (batchRows(await env.DB.batch(statements), statements.length).length !== 1) refuse(401, 'not_joined');
  return json(200, { accepted: input.rows.length });
}

/** Leaving removes the account and its published data at once (OU-BOARD-010). */
async function leave(request, env) {
  const hash = await tokenHash(request);
  const results = await env.DB.batch([
    env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1').bind(hash),
    env.DB.prepare('DELETE FROM users WHERE id = (SELECT user_id FROM devices WHERE token_hash = ?1)').bind(hash),
  ]);
  // Foreign-key cascades remove devices, days, and flags in the same transaction.
  if (batchRows(results, 2).length !== 1) refuse(401, 'not_joined');
  return json(200, { left: true });
}

/** Fresh GitHub authorization can remove an enrollment even when every local token is lost. */
async function leaveGitHub(request, env, deps, now) {
  await authLimit(request, env, 'leave:');
  const input = await body(request);
  if (!exactKeys(input, ['githubToken']) || !validGitHubToken(input.githubToken)) refuse(400, 'invalid_request');
  const hash = request.headers.has('authorization') ? await tokenHash(request) : null;
  const account = await githubAccount(input.githubToken, deps);
  if (await limited(env.DB, `leave-github:${account.id}`, LEAVES_PER_HOUR, now)) refuse(429, 'rate_limited');
  const results = await env.DB.batch([
    env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM devices d JOIN users u ON u.id = d.user_id
      WHERE u.github_id = ?1 AND d.token_hash = ?2) AS local_token_revoked`).bind(account.id, hash),
    env.DB.prepare('DELETE FROM users WHERE github_id = ?1').bind(account.id),
  ]);
  const rows = batchRows(results, 2);
  if (rows.length !== 1 || ![0, 1].includes(rows[0].local_token_revoked)) refuse(500, 'unavailable');
  return json(200, { left: true, login: account.login, localTokenRevoked: hash === null ? null : rows[0].local_token_revoked === 1 });
}

function rankingQuery(metric) {
  const order = metric === 'value' ? 'value DESC, tokens DESC' : 'tokens DESC, value DESC';
  return `WITH aggregates AS (
     SELECT u.id AS user_id, u.login AS login, sum(d.total_tokens) AS tokens,
       CASE WHEN count(d.estimated_value_micros) = count(*) THEN sum(d.estimated_value_micros) ELSE NULL END AS value,
       count(DISTINCT d.date) AS active_days,
       (SELECT max(x.date) FROM days x WHERE x.user_id = u.id AND x.date <= ?2
         AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = x.user_id AND f.date = x.date AND f.cleared = 0)) AS last_active
     FROM days d JOIN users u ON u.id = d.user_id
     WHERE u.hidden = 0 AND d.date >= ?1 AND d.date <= ?2
       AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = d.user_id AND f.date = d.date AND f.cleared = 0)
     GROUP BY u.id
   ), ranked AS (
     SELECT *, row_number() OVER (ORDER BY ${order}, login, user_id) AS rank FROM aggregates
   )`;
}

const firstDay = (days, now) => day(new Date(now.getTime() - (days - 1) * 86_400_000));
const sinceDay = (period, now) => period === 'all' ? '0000-00-00' : firstDay(period === '7d' ? 7 : 30, now);
const RANK_COLUMNS = 'CAST(rank AS TEXT) AS rank, login, CAST(tokens AS TEXT) AS tokens, CAST(value AS TEXT) AS value, CAST(active_days AS TEXT) AS active_days, last_active';

// SQLite keeps integer sums exact. Read text before conversion so D1 cannot round an unsafe sum.
function exactNumber(text) {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) refuse(500, 'unavailable');
  const value = Number(text);
  if (!Number.isSafeInteger(value)) refuse(500, 'unavailable');
  return value;
}

function lastActive(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text) || day(new Date(`${text}T00:00:00Z`)) !== text) refuse(500, 'unavailable');
  return text;
}

const rankEntry = row => ({
  rank: exactNumber(row.rank), login: row.login, totalTokens: exactNumber(row.tokens),
  estimatedValueMicros: row.value === null ? null : exactNumber(row.value),
  activeDays: exactNumber(row.active_days), lastActive: lastActive(row.last_active),
});

/** Fixed 1-2-5 edges: 0, 1, 2, 5, 10, 20, 50, and so on up to 10^16. Every bin is [low, high). */
const EDGES = (() => {
  const edges = [0];
  for (let power = 1; power <= 1e16; power *= 10) for (const step of [1, 2, 5]) if (power * step <= 1e16) edges.push(power * step);
  return edges;
})();
const EDGE_ROWS = EDGES.slice(0, -1).map((low, index) => `(${low}, ${EDGES[index + 1]})`).join(', ');

/** Counts all eligible participants for the ranked metric. It gives no login and no person total. A missing estimate is not counted. */
function fieldQuery(metric) {
  const column = metric === 'value' ? 'value' : 'tokens';
  return `${rankingQuery(metric)}, edges (low, high) AS (VALUES ${EDGE_ROWS})
    SELECT CAST(e.low AS TEXT) AS low, CAST(e.high AS TEXT) AS high, CAST(count(*) AS TEXT) AS count,
      CAST((SELECT count(*) FROM ranked WHERE ${column} IS NOT NULL) AS TEXT) AS counted
    FROM ranked r JOIN edges e ON r.${column} >= e.low AND r.${column} < e.high GROUP BY e.low ORDER BY e.low`;
}

/** The run from the first to the last non-empty bin. Empty bins between them stay in the run with a zero count. */
function fieldBins(rows) {
  if (!Array.isArray(rows)) refuse(500, 'unavailable');
  if (rows.length === 0) return [];
  const counted = exactNumber(rows[0].counted);
  const byLow = new Map(rows.map(row => [row.low, row]));
  const first = EDGES.indexOf(Number(rows[0].low));
  const last = EDGES.indexOf(Number(rows.at(-1).low));
  if (first < 0 || last < first) refuse(500, 'unavailable');
  const bins = [];
  let total = 0;
  for (let index = first; index <= last; index++) {
    const found = byLow.get(String(EDGES[index]));
    const amount = found ? exactNumber(found.count) : 0;
    total += amount;
    bins.push({ low: String(EDGES[index]), high: String(EDGES[index + 1]), count: String(amount) });
  }
  // A participant above the last edge would be missing from the bins.
  if (total !== counted) refuse(500, 'unavailable');
  return bins;
}

/** The public board and the field come from one database snapshot. */
export async function standings(db, period, metric, now) {
  const bind = [sinceDay(period, now), day(now)];
  const results = await db.batch([
    db.prepare(`${rankingQuery(metric)} SELECT ${RANK_COLUMNS} FROM ranked ORDER BY ranked.rank LIMIT ?3`).bind(...bind, RANK_LIMIT),
    db.prepare(fieldQuery(metric)).bind(...bind),
  ]);
  if (!Array.isArray(results) || results.length !== 2 || results.some(result => result?.success !== true || !Array.isArray(result.results))) refuse(500, 'unavailable');
  return { entries: results[0].results.map(rankEntry), field: fieldBins(results[1].results) };
}

/** Ranks over 7 days, 30 days or all time, by tokens or estimated value (OU-BOARD-008). */
export async function ranks(db, period, metric, now) {
  return (await standings(db, period, metric, now)).entries;
}

/** Reads the joined user's ordinal rank across all eligible participants (OU-BOARD-013, OU-BOARD-014). */
async function ownRank(request, env, period, metric, now) {
  const hash = await tokenHash(request);
  const joined = await env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1').bind(hash).first();
  if (!joined) refuse(401, 'not_joined');
  const bind = [sinceDay(period, now), day(now)];
  // The own rank and the field share one database snapshot.
  const results = await env.DB.batch([
    env.DB.prepare(`${rankingQuery(metric)}
    SELECT CAST((SELECT count(*) FROM ranked) AS TEXT) AS participants, ${RANK_COLUMNS}
    FROM devices a LEFT JOIN ranked r ON r.user_id = a.user_id WHERE a.token_hash = ?3`).bind(...bind, hash),
    env.DB.prepare(fieldQuery(metric)).bind(...bind),
  ]);
  const found = batchRows(results, 2)[0];
  if (!found) refuse(401, 'not_joined');
  const field = fieldBins(results[1].results);
  return json(200, { title: TITLE, period, metric, snapshotAt: now.toISOString(), totalParticipants: exactNumber(found.participants), entry: found.rank === null ? null : rankEntry(found), field });
}

function rankSelectors(searchParams) {
  const period = searchParams.get('period') ?? '30d';
  const metric = searchParams.get('metric') ?? 'tokens';
  if (!Object.hasOwn(PERIODS, period) || !Object.hasOwn(METRICS, metric)
    || [...searchParams.keys()].some(key => key !== 'period' && key !== 'metric')
    || searchParams.getAll('period').length > 1 || searchParams.getAll('metric').length > 1) refuse(400, 'invalid_request');
  return { period, metric };
}

async function setProfile(request, env) {
  const hash = await tokenHash(request);
  await device(hash, env.DB);
  const input = await body(request);
  if (!exactKeys(input, ['public']) || typeof input.public !== 'boolean') refuse(400, 'invalid_request');
  const result = await env.DB.prepare(
    'UPDATE users SET profile_public = ?1 WHERE id = (SELECT user_id FROM devices WHERE token_hash = ?2)',
  ).bind(Number(input.public), hash).run();
  if (!changedOne(result)) refuse(401, 'not_joined');
  return json(200, { public: input.public });
}

async function readProfile(env, login, now) {
  // Consent, moderation and the public aggregates come from the same database snapshot.
  const { results } = await env.DB.prepare(`WITH matching AS (
      SELECT id, login, profile_public, hidden FROM users WHERE login = ?1 COLLATE NOCASE LIMIT 2
    ), published AS (
      SELECT id, login FROM matching WHERE profile_public = 1 AND hidden = 0 AND (SELECT count(*) FROM matching) = 1
    ), daily AS (
      SELECT d.date, d.tool, CAST(sum(d.total_tokens) AS TEXT) AS tokens,
        CASE WHEN count(d.estimated_value_micros) = count(*) THEN CAST(sum(d.estimated_value_micros) AS TEXT) ELSE NULL END AS value
      FROM published u JOIN days d ON d.user_id = u.id
      WHERE d.date BETWEEN ?2 AND ?3
        AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = d.user_id AND f.date = d.date AND f.cleared = 0)
      GROUP BY d.date, d.tool
    ) SELECT u.login, d.date, d.tool, d.tokens, d.value FROM published u LEFT JOIN daily d ON TRUE ORDER BY d.date DESC, d.tool`)
    .bind(login, firstDay(PROFILE_DAYS, now), day(now)).all();
  if (results.length === 0) refuse(404, 'not_found');
  const entries = results.filter(row => row.date !== null).map(row => {
    if (!TOOLS.includes(row.tool)) refuse(500, 'unavailable');
    return { date: row.date, tool: row.tool, tokens: exactNumber(row.tokens), value: row.value === null ? null : exactNumber(row.value) };
  });
  return profilePage(TITLE, results[0].login, entries);
}

export async function fetchGitHubUser(token) {
  const response = await fetch('https://api.github.com/user', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'OpenUsage-Leaderboard' },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return { id: user.id, login: user.login };
}

export async function handle(request, env, deps = { fetchGitHubUser }, now = new Date()) {
  try {
    const { pathname, searchParams } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (route === 'POST /v1/join') return await join(request, env, deps, now);
    if (route === 'POST /v1/sync') return await sync(request, env, now);
    if (route === 'POST /v1/leave') return await leave(request, env);
    if (route === 'POST /v1/leave/github') return await leaveGitHub(request, env, deps, now);
    if (route === 'POST /v1/profile') return await setProfile(request, env);
    if (route === 'GET /leaderboard.css' || route === 'GET /u/profile.css') {
      const css = pathname === '/leaderboard.css' ? STANDINGS_CSS : PROFILE_CSS;
      return new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8', 'x-content-type-options': 'nosniff' } });
    }
    const profile = /^\/u\/([^/]+)$/.exec(pathname)?.[1];
    if (request.method === 'GET' && profile && LOGIN.test(profile)) return await readProfile(env, profile, now);
    if (route === 'GET /v1/leaderboard' || route === 'GET /v1/me/rank' || route === 'GET /' || route === 'GET /leaderboard') {
      const { period, metric } = rankSelectors(searchParams);
      if (route === 'GET /v1/me/rank') return await ownRank(request, env, period, metric, now);
      const { entries, field } = await standings(env.DB, period, metric, now);
      if (route === 'GET /v1/leaderboard') return json(200, { title: TITLE, period, metric, entries, field });
      return standingsPage(TITLE, entries, period, metric);
    }
    return json(404, { error: 'not_found' });
  } catch (error) {
    if (error instanceof Refused) return json(error.status, { error: error.code });
    return json(500, { error: 'unavailable' });
  }
}

export default {
  fetch: (request, env) => handle(request, env),
  async scheduled(controller, env) {
    await pruneLimits(env.DB, new Date(controller.scheduledTime));
  },
};
