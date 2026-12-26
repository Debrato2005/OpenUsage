// The opt-in OpenUsage leaderboard (SRS Section 14A). It accepts only the fields that
// OU-BOARD-003 permits, from local log totals, and it ranks values that it cannot prove.
// See docs/decisions/2026-11-07-leaderboard-service.md for every rule in this file.
import { METRICS, PERIODS, STANDINGS_CSS, standingsPage } from './standings.mjs';
import { PROFILE_CSS, PROFILE_DAYS, profilePage } from './profile.mjs';
import { leagueRoute, pruneLeagues, settleLeagues } from './leagues.mjs';
import { MAX_SYNC_BODY, Refused, batchRows, body, changedOne, day, device, exactKeys, exactNumber, json, limited, newToken, pruneLimits, refuse, sha256, tokenHash } from './common.mjs';
import tools from '../../../crates/openusage-locallogs/sources/tools.json' with { type: 'json' };

export const TITLE = 'Self-reported';
export const TOOLS = Object.freeze(Object.keys(tools).sort((a, b) => tools[a].order - tools[b].order));
const MAX_ROWS = 1000;
const PUBLIC_CACHE = 'public, max-age=60, s-maxage=300';
const MAX_COUNT = 1_000_000_000_000;
const MAX_DEVICES = 5;
const JOINS_PER_HOUR = 3;
const LEAVES_PER_HOUR = 3;
const SYNCS_PER_HOUR = 30;
/** A user day above this total is flagged and left out of the ranks until a maintainer reviews it. */
export const DAY_CEILING = 2_000_000_000;
/** A user day above this estimated value ($10,000 in micros) is flagged before ranking (SEC-01). */
export const DAY_VALUE_CEILING = 10_000_000_000;
const SYNC_JSON_CHUNK_ROWS = 100;
const RANK_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MODEL = /^[a-z0-9.:-]{1,64}$/;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REQUIRED_ROW_KEYS = ['date', 'tool', 'model', 'totalTokens', 'estimatedValueMicros'];
/** A tool that does not report a token type leaves it out or sends null. The Worker never reads it as zero. */
const TYPE_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];

const count = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT;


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

async function authLimit(request, env, prefix = '') {
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  // The edge limiter sees the IP address for a moment. The database never stores it.
  if (!env.JOIN_LIMITER) refuse(503, 'limiter_unavailable');
  if (!(await env.JOIN_LIMITER.limit({ key: `${prefix}${ip}` })).success) refuse(429, 'rate_limited');
}

async function readLimit(request, env, prefix = 'read:') {
  if (!env.READ_LIMITER) return;
  const ip = request.headers.get('cf-connecting-ip');
  // Internal service-binding subrequests omit cf-connecting-ip; the Website Worker limits
  // those routes by visitor IP so visitors never share one Board bucket (R1 / SEC-04).
  if (!ip) return;
  if (!(await env.READ_LIMITER.limit({ key: `${prefix}${ip}` })).success) refuse(429, 'rate_limited');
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
  // A league-only join sends listed: false. It applies only to a new account; an existing one keeps its choice.
  const listed = exactKeys(input, ['githubToken', 'deviceId', 'listed']) ? input.listed : true;
  if (!(exactKeys(input, ['githubToken', 'deviceId']) || exactKeys(input, ['githubToken', 'deviceId', 'listed'])) || typeof listed !== 'boolean'
    || !validGitHubToken(input.githubToken) || typeof input.deviceId !== 'string' || !UUID.test(input.deviceId)) refuse(400, 'invalid_request');
  const account = await githubAccount(input.githubToken, deps);
  if (await limited(env.DB, `join:${account.id}`, JOINS_PER_HOUR, now)) refuse(429, 'rate_limited');
  const token = newToken();
  const hash = await sha256(token);
  // Resolve the GitHub identity, capacity, and token write in one transaction.
  const results = await env.DB.batch([
    env.DB.prepare('INSERT INTO users (github_id, login, created_at, listed, idle_since) VALUES (?1, ?2, ?3, ?4, ?3) ON CONFLICT (github_id) DO UPDATE SET login = excluded.login WHERE login != excluded.login')
      .bind(account.id, account.login, now.toISOString(), Number(listed)),
    env.DB.prepare(
      `INSERT INTO devices (user_id, device_id, token_hash, created_at) SELECT u.id, ?2, ?3, ?4 FROM users u
       WHERE u.github_id = ?1 AND (EXISTS (SELECT 1 FROM devices WHERE user_id = u.id AND device_id = ?2)
         OR (SELECT count(*) FROM devices WHERE user_id = u.id) < ?5)
       ON CONFLICT (user_id, device_id) DO UPDATE SET token_hash = excluded.token_hash`,
    ).bind(account.id, input.deviceId, hash, now.toISOString(), MAX_DEVICES),
  ]);
  batchRows(results, 2);
  if (results[0].meta?.changes === 1) {
    await env.DB.prepare('UPDATE board_meta SET version = version + 1 WHERE id = 1').run();
  }
  if (!changedOne(results[1])) refuse(409, 'too_many_devices');
  return json(200, { token, login: account.login });
}

const DAY_MS = 86_400_000;
const HOLD_EXPIRE_MS = 5 * 60_000;
const FOLDED_BEFORE_SQL = "coalesce((SELECT folded_before FROM fold_state WHERE id = 1), '')";
const MONTHLY_SELECT_AGG = `sum(d.total_tokens),
  CASE WHEN count(d.estimated_value_micros) = count(*) THEN sum(d.estimated_value_micros) ELSE NULL END,
  count(*), count(d.estimated_value_micros), count(DISTINCT CASE WHEN d.total_tokens > 0 THEN d.date END), max(d.date)`;
const unflaggedDay = alias =>
  `NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = ${alias}.user_id AND f.date = ${alias}.date AND f.cleared = 0)`;
const canHoldMonthSql = (userExpr, monthExpr) =>
  `((((${monthExpr}) || '-01') >= ${FOLDED_BEFORE_SQL}
      AND NOT EXISTS (
        SELECT 1 FROM monthly_days m
        WHERE m.user_id = ${userExpr} AND m.month = ${monthExpr}
          AND NOT EXISTS (SELECT 1 FROM sync_holds h WHERE h.user_id = ${userExpr} AND h.month = ${monthExpr})
      ))
   OR EXISTS (
     SELECT 1 FROM sync_holds h
     WHERE h.user_id = ${userExpr} AND h.month = ${monthExpr}
   ))`;
const canCommitSyncSql = (userExpr, datesParam, leaseParam) =>
  `NOT EXISTS (
    SELECT 1 FROM json_each(${datesParam}) jc
    WHERE NOT (
      ((substr(jc.value, 1, 7) || '-01') >= ${FOLDED_BEFORE_SQL}
        AND NOT EXISTS (
          SELECT 1 FROM monthly_days mc
          WHERE mc.user_id = ${userExpr} AND mc.month = substr(jc.value, 1, 7)
            AND NOT EXISTS (
              SELECT 1 FROM sync_holds hc
              WHERE hc.user_id = ${userExpr} AND hc.month = substr(jc.value, 1, 7)
            )
        ))
      OR EXISTS (
        SELECT 1 FROM sync_holds ha
        WHERE ha.lease_id = ${leaseParam} AND ha.user_id = ${userExpr}
          AND ha.month = substr(jc.value, 1, 7) AND ha.state = 'active'
      )
    )
  )`;
const rowMatches = alias =>
  `${alias}.user_id = d.user_id AND ${alias}.device_id = d.device_id
   AND ${alias}.date = json_extract(j.value, '$[0]')
   AND ${alias}.tool = json_extract(j.value, '$[1]')
   AND ${alias}.model = json_extract(j.value, '$[2]')
   AND ${alias}.input_tokens IS json_extract(j.value, '$[3]')
   AND ${alias}.output_tokens IS json_extract(j.value, '$[4]')
   AND ${alias}.cache_read_tokens IS json_extract(j.value, '$[5]')
   AND ${alias}.cache_write_tokens IS json_extract(j.value, '$[6]')
   AND ${alias}.total_tokens = json_extract(j.value, '$[7]')
   AND ${alias}.estimated_value_micros IS json_extract(j.value, '$[8]')`;

async function releaseSyncHolds(db, leaseId) {
  try {
    // Flip already-folded holds to cleanup first so a concurrent fold cannot leave raw rows unindexed for ranking.
    await db.prepare(
      `UPDATE sync_holds SET state = 'cleanup'
       WHERE lease_id = ?1 AND month_start < ${FOLDED_BEFORE_SQL}`,
    ).bind(leaseId).run();
    await db.prepare(
      `DELETE FROM sync_holds
       WHERE lease_id = ?1 AND month_start >= ${FOLDED_BEFORE_SQL}`,
    ).bind(leaseId).run();
  } catch {
    // Never mask the original failure; any abandoned active hold is reaped on a later fold.
  }
}

/** A repeated sync replaces the same device, date, tool and model (OU-BOARD-009). */
async function sync(request, env, now) {
  const hash = await tokenHash(request);
  const { github_id: githubId, device_id: deviceId } = await device(hash, env.DB);
  if (await limited(env.DB, `sync-github:${githubId}`, SYNCS_PER_HOUR, now)) refuse(429, 'rate_limited');
  const input = await body(request, MAX_SYNC_BODY);
  if (!exactKeys(input, ['deviceId', 'rows']) || input.deviceId !== deviceId || !validRows(input.rows, now)) refuse(400, 'invalid_request');
  const dates = [...new Set(input.rows.map(row => row.date))];
  const months = [...new Set(dates.map(value => value.slice(0, 7)))];
  const datesJson = JSON.stringify(dates);
  const monthsJson = JSON.stringify(months);
  const uploadedAt = now.toISOString();
  const nextCutoff = `${firstDay(PROFILE_DAYS + 1, new Date(now.getTime() + DAY_MS)).slice(0, 7)}-01`;
  const boundaryMonths = months.filter(month => `${month}-01` < nextCutoff);
  const packedChunks = [];
  for (let offset = 0; offset < input.rows.length; offset += SYNC_JSON_CHUNK_ROWS) {
    packedChunks.push(JSON.stringify(input.rows.slice(offset, offset + SYNC_JSON_CHUNK_ROWS).map(row => [
      row.date,
      row.tool,
      row.model,
      row.inputTokens ?? null,
      row.outputTokens ?? null,
      row.cacheReadTokens ?? null,
      row.cacheWriteTokens ?? null,
      row.totalTokens,
      row.estimatedValueMicros,
    ])));
  }
  const canCommit = canCommitSyncSql('d.user_id', '?3', '?4');
  let leaseId = null;
  let committed = false;
  try {
    if (dates.length > 0) {
      // Refuse already-folded-and-purged months before acquiring any hold or writing any row.
      const preflight = await env.DB.prepare(
        `SELECT d.user_id,
           CASE WHEN EXISTS (
             SELECT 1 FROM json_each(?3) j
             WHERE NOT ${canHoldMonthSql('d.user_id', 'substr(j.value, 1, 7)')}
           ) THEN 1 ELSE 0 END AS conflict
         FROM devices d
         WHERE d.token_hash = ?1 AND d.device_id = ?2`,
      ).bind(hash, deviceId, datesJson).first();
      if (!preflight) refuse(401, 'not_joined');
      if (preflight.conflict === 1) refuse(409, 'conflict');
      leaseId = crypto.randomUUID();
      // Hold months inside the next-midnight fold window even on identical replays, and hold any
      // month with changed rows so a concurrent midnight fold preserves raw rows only for this sync.
      if (boundaryMonths.length > 0) {
        await env.DB.prepare(
          `INSERT INTO sync_holds (lease_id, user_id, month, month_start, month_end, state, fold_seen_at, created_at)
           SELECT ?3, d.user_id, j.value, j.value || '-01', date(j.value || '-01', '+1 month'), 'active', NULL, ?5
           FROM devices d JOIN json_each(?4) j
           WHERE d.token_hash = ?1 AND d.device_id = ?2
             AND ${canHoldMonthSql('d.user_id', 'j.value')}
           ON CONFLICT (lease_id, user_id, month) DO NOTHING`,
        ).bind(hash, deviceId, leaseId, JSON.stringify(boundaryMonths), uploadedAt).run();
      }
      for (const packed of packedChunks) {
        await env.DB.prepare(
          `INSERT INTO sync_holds (lease_id, user_id, month, month_start, month_end, state, fold_seen_at, created_at)
           SELECT DISTINCT ?3, d.user_id, substr(json_extract(j.value, '$[0]'), 1, 7),
             substr(json_extract(j.value, '$[0]'), 1, 7) || '-01',
             date(substr(json_extract(j.value, '$[0]'), 1, 7) || '-01', '+1 month'),
             'active', NULL, ?5
           FROM devices d JOIN json_each(?4) j
           WHERE d.token_hash = ?1 AND d.device_id = ?2
             AND NOT EXISTS (SELECT 1 FROM days x WHERE ${rowMatches('x')})
             AND ${canHoldMonthSql('d.user_id', "substr(json_extract(j.value, '$[0]'), 1, 7)")}
           ON CONFLICT (lease_id, user_id, month) DO NOTHING`,
        ).bind(hash, deviceId, leaseId, packed, uploadedAt).run();
      }
    }
    const holdKey = leaseId ?? '';
    // Execute the whole sync in one atomic D1 batch within the 50-statement free-plan limit (SEC-05).
    const statements = [
      env.DB.prepare(
        `SELECT d.user_id, CASE WHEN ${canCommit} THEN 0 ELSE 1 END AS conflict
         FROM devices d
         WHERE d.token_hash = ?1 AND d.device_id = ?2`,
      ).bind(hash, deviceId, datesJson, holdKey),
    ];
    for (const packed of packedChunks) {
      // Advance cache version before mutating rows only when this chunk actually changes data;
      // any trigger failure rolls back the whole atomic D1 batch, and identical replays write 0 rows.
      statements.push(env.DB.prepare(
        `UPDATE board_meta SET version = version + 1
         WHERE id = 1 AND EXISTS (
           SELECT 1 FROM devices d JOIN json_each(?5) j
           WHERE d.token_hash = ?1 AND d.device_id = ?2
             AND ${canCommit}
             AND NOT EXISTS (SELECT 1 FROM days x WHERE ${rowMatches('x')})
         )`,
      ).bind(hash, deviceId, datesJson, holdKey, packed));
      statements.push(env.DB.prepare(
        `INSERT INTO days (user_id, device_id, date, tool, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, estimated_value_micros)
         SELECT d.user_id, d.device_id,
           json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]'),
           json_extract(j.value, '$[3]'), json_extract(j.value, '$[4]'), json_extract(j.value, '$[5]'),
           json_extract(j.value, '$[6]'), json_extract(j.value, '$[7]'), json_extract(j.value, '$[8]')
         FROM devices d JOIN json_each(?5) j
         WHERE d.token_hash = ?1 AND d.device_id = ?2
           AND ${canCommit}
         ON CONFLICT (user_id, device_id, date, tool, model) DO UPDATE SET input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
           cache_read_tokens = excluded.cache_read_tokens, cache_write_tokens = excluded.cache_write_tokens, total_tokens = excluded.total_tokens,
           estimated_value_micros = excluded.estimated_value_micros
         WHERE input_tokens IS NOT excluded.input_tokens
            OR output_tokens IS NOT excluded.output_tokens
            OR cache_read_tokens IS NOT excluded.cache_read_tokens
            OR cache_write_tokens IS NOT excluded.cache_write_tokens
            OR total_tokens IS NOT excluded.total_tokens
            OR estimated_value_micros IS NOT excluded.estimated_value_micros`,
      ).bind(hash, deviceId, datesJson, holdKey, packed));
    }
    if (dates.length > 0) {
      statements.push(env.DB.prepare(
        `INSERT INTO flags (user_id, date)
         SELECT d.user_id, j.value FROM devices d JOIN json_each(?3) j
         WHERE d.token_hash = ?1 AND d.device_id = ?2
           AND ${canCommit}
           AND (
             (SELECT coalesce(sum(total_tokens), 0) FROM days WHERE user_id = d.user_id AND date = j.value) > ?5
             OR (SELECT coalesce(sum(estimated_value_micros), 0) FROM days WHERE user_id = d.user_id AND date = j.value) > ?6
           )
         ON CONFLICT (user_id, date) DO NOTHING`,
      ).bind(hash, deviceId, datesJson, holdKey, DAY_CEILING, DAY_VALUE_CEILING));
      // If a midnight fold committed while our hold was active, keep monthly_days consistent with days + flags.
      statements.push(env.DB.prepare(
        `DELETE FROM monthly_days
         WHERE user_id = (SELECT d.user_id FROM devices d WHERE d.token_hash = ?1 AND d.device_id = ?2 AND ${canCommit})
           AND month IN (SELECT value FROM json_each(?5))
           AND month < substr(${FOLDED_BEFORE_SQL}, 1, 7)
           AND EXISTS (SELECT 1 FROM sync_holds h WHERE h.user_id = monthly_days.user_id AND h.month = monthly_days.month)
           AND NOT EXISTS (
             SELECT 1 FROM days d
             WHERE d.user_id = monthly_days.user_id
               AND d.date >= monthly_days.month || '-01'
               AND d.date < date(monthly_days.month || '-01', '+1 month')
               AND ${unflaggedDay('d')}
           )`,
      ).bind(hash, deviceId, datesJson, holdKey, monthsJson));
      statements.push(env.DB.prepare(
        `INSERT INTO monthly_days (user_id, month, total_tokens, estimated_value_micros, row_count, valued_count, active_days, last_active)
         SELECT d.user_id, j.value, ${MONTHLY_SELECT_AGG}
         FROM devices d0
         JOIN json_each(?5) j
         JOIN days d ON d.user_id = d0.user_id
           AND d.date >= j.value || '-01'
           AND d.date < date(j.value || '-01', '+1 month')
         WHERE d0.token_hash = ?1 AND d0.device_id = ?2
           AND j.value < substr(${FOLDED_BEFORE_SQL}, 1, 7)
           AND ${canCommitSyncSql('d0.user_id', '?3', '?4')}
           AND EXISTS (SELECT 1 FROM sync_holds h WHERE h.user_id = d0.user_id AND h.month = j.value)
           AND ${unflaggedDay('d')}
         GROUP BY d.user_id, j.value
         ON CONFLICT (user_id, month) DO UPDATE SET
           total_tokens = excluded.total_tokens,
           estimated_value_micros = excluded.estimated_value_micros,
           row_count = excluded.row_count,
           valued_count = excluded.valued_count,
           active_days = excluded.active_days,
           last_active = excluded.last_active
         WHERE monthly_days.total_tokens != excluded.total_tokens
            OR monthly_days.estimated_value_micros IS NOT excluded.estimated_value_micros
            OR monthly_days.row_count != excluded.row_count
            OR monthly_days.valued_count != excluded.valued_count
            OR monthly_days.active_days != excluded.active_days
            OR monthly_days.last_active != excluded.last_active`,
      ).bind(hash, deviceId, datesJson, holdKey, monthsJson));
    }
    // Record service time only in the same atomic transaction; never use client dates.
    statements.push(env.DB.prepare(
      `UPDATE users SET last_upload_at = ?5
       WHERE id = (SELECT d.user_id FROM devices d WHERE d.token_hash = ?1 AND d.device_id = ?2 AND ${canCommit})
         AND (last_upload_at IS NULL OR last_upload_at < ?5)`,
    ).bind(hash, deviceId, datesJson, holdKey, uploadedAt));
    if (leaseId !== null) {
      // Transition holds that crossed the fold cutoff to cleanup so ranking prefers live days/flags until the next fold purges them.
      statements.push(env.DB.prepare(
        `UPDATE sync_holds SET state = 'cleanup'
         WHERE lease_id = ?4 AND month_start < ${FOLDED_BEFORE_SQL}
           AND EXISTS (SELECT 1 FROM devices d WHERE d.token_hash = ?1 AND d.device_id = ?2 AND ${canCommit})`,
      ).bind(hash, deviceId, datesJson, holdKey));
      statements.push(env.DB.prepare(
        `DELETE FROM sync_holds
         WHERE lease_id = ?1 AND month_start >= ${FOLDED_BEFORE_SQL}`,
      ).bind(holdKey));
    }
    const results = await env.DB.batch(statements);
    const joined = batchRows(results, statements.length);
    if (joined.length !== 1) refuse(401, 'not_joined');
    if (joined[0].conflict === 1) refuse(409, 'conflict');
    committed = true;
    return json(200, { accepted: input.rows.length });
  } finally {
    if (!committed && leaseId !== null) await releaseSyncHolds(env.DB, leaseId);
  }
}

/** Leaving removes the account and its published data at once (OU-BOARD-010). */
async function leave(request, env) {
  const hash = await tokenHash(request);
  const results = await env.DB.batch([
    env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1').bind(hash),
    env.DB.prepare('DELETE FROM users WHERE id = (SELECT user_id FROM devices WHERE token_hash = ?1)').bind(hash),
    ...settleLeagues(env.DB),
    env.DB.prepare('UPDATE board_meta SET version = version + 1 WHERE id = 1'),
  ]);
  // Foreign-key cascades remove devices, days, flags and league memberships in the same transaction.
  if (batchRows(results, 5).length !== 1) refuse(401, 'not_joined');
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
    ...settleLeagues(env.DB),
    env.DB.prepare('UPDATE board_meta SET version = version + 1 WHERE id = 1'),
  ]);
  const rows = batchRows(results, 5);
  if (rows.length !== 1 || ![0, 1].includes(rows[0].local_token_revoked)) refuse(500, 'unavailable');
  return json(200, { left: true, login: account.login, localTokenRevoked: hash === null ? null : rows[0].local_token_revoked === 1 });
}

function rankingQuery(metric) {
  const order = metric === 'value' ? 'value DESC, tokens DESC' : 'tokens DESC, value DESC';
  return `WITH aggregates AS (
     SELECT u.id AS user_id, u.login AS login, sum(c.tokens) AS tokens,
       CASE WHEN sum(c.valued_count) = sum(c.row_count) THEN sum(c.value) ELSE NULL END AS value,
       count(DISTINCT c.active_date) + sum(c.active_days) AS active_days,
       max(c.last_date) AS last_active
     FROM (
       SELECT d.user_id, d.total_tokens AS tokens, d.estimated_value_micros AS value,
         1 AS row_count, CASE WHEN d.estimated_value_micros IS NULL THEN 0 ELSE 1 END AS valued_count,
         CASE WHEN d.total_tokens > 0 THEN d.date ELSE NULL END AS active_date, 0 AS active_days, d.date AS last_date
       FROM days d JOIN users u ON u.id = d.user_id
       WHERE u.hidden = 0 AND u.listed = 1 AND d.date >= ?1 AND d.date <= ?2
         AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.user_id = d.user_id AND f.date = d.date AND f.cleared = 0)
       UNION ALL
       SELECT m.user_id, m.total_tokens, m.estimated_value_micros,
         m.row_count, m.valued_count, NULL AS active_date,
         CASE WHEN m.total_tokens > 0 THEN m.active_days ELSE 0 END AS active_days, m.last_active
       FROM monthly_days m JOIN users u ON u.id = m.user_id
       WHERE u.hidden = 0 AND u.listed = 1 AND m.month >= substr(?1, 1, 7) AND m.month <= substr(?2, 1, 7)
         AND m.last_active <= ?2
         AND NOT EXISTS (SELECT 1 FROM sync_holds h WHERE h.user_id = m.user_id AND h.month = m.month)
     ) c JOIN users u ON u.id = c.user_id
     GROUP BY u.id
     HAVING count(DISTINCT c.active_date) + sum(c.active_days) > 0
   ), ranked AS (
     SELECT *, row_number() OVER (ORDER BY ${order}, login, user_id) AS rank FROM aggregates
   )`;
}

const firstDay = (days, now) => day(new Date(now.getTime() - (days - 1) * 86_400_000));
const sinceDay = (period, now) => period === 'all' ? '0000-00-00' : firstDay(period === '7d' ? 7 : 30, now);
const RANK_COLUMNS = 'CAST(rank AS TEXT) AS rank, login, CAST(tokens AS TEXT) AS tokens, CAST(value AS TEXT) AS value, CAST(active_days AS TEXT) AS active_days, last_active';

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

/** The public board and the field come from one database snapshot and one rankingQuery evaluation. */
export async function standings(db, period, metric, now) {
  const column = metric === 'value' ? 'value' : 'tokens';
  const bind = [sinceDay(period, now), day(now), RANK_LIMIT];
  const { results, success } = await db.prepare(
    `${rankingQuery(metric)}, edges (low, high) AS (VALUES ${EDGE_ROWS}),
     top_entries AS (SELECT ${RANK_COLUMNS} FROM ranked ORDER BY ranked.rank LIMIT ?3),
     bins AS (
       SELECT CAST(e.low AS TEXT) AS low, CAST(e.high AS TEXT) AS high, CAST(count(*) AS TEXT) AS count,
         CAST((SELECT count(*) FROM ranked WHERE ${column} IS NOT NULL) AS TEXT) AS counted
       FROM ranked r JOIN edges e ON r.${column} >= e.low AND r.${column} < e.high
       GROUP BY e.low ORDER BY e.low
     )
     SELECT 'entry' AS kind, rank, login, tokens, value, active_days, last_active, NULL AS low, NULL AS high, NULL AS count, NULL AS counted FROM top_entries
     UNION ALL
     SELECT 'bin' AS kind, NULL, NULL, NULL, NULL, NULL, NULL, low, high, count, counted FROM bins`,
  ).bind(...bind).all();
  if (success !== true || !Array.isArray(results)) refuse(500, 'unavailable');
  const entries = results.filter(row => row.kind === 'entry').map(rankEntry);
  const binRows = results.filter(row => row.kind === 'bin');
  return { entries, field: fieldBins(binRows) };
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
  const column = metric === 'value' ? 'value' : 'tokens';
  const bind = [sinceDay(period, now), day(now), hash];
  // The own rank and the field share one database snapshot and one rankingQuery evaluation.
  const { results, success } = await env.DB.prepare(
    `${rankingQuery(metric)}, edges (low, high) AS (VALUES ${EDGE_ROWS}),
     own AS (
       SELECT CAST((SELECT count(*) FROM ranked) AS TEXT) AS participants, ${RANK_COLUMNS}
       FROM devices a LEFT JOIN ranked r ON r.user_id = a.user_id WHERE a.token_hash = ?3
     ),
     bins AS (
       SELECT CAST(e.low AS TEXT) AS low, CAST(e.high AS TEXT) AS high, CAST(count(*) AS TEXT) AS count,
         CAST((SELECT count(*) FROM ranked WHERE ${column} IS NOT NULL) AS TEXT) AS counted
       FROM ranked r JOIN edges e ON r.${column} >= e.low AND r.${column} < e.high
       GROUP BY e.low ORDER BY e.low
     )
     SELECT 'own' AS kind, participants, rank, login, tokens, value, active_days, last_active, NULL AS low, NULL AS high, NULL AS count, NULL AS counted FROM own
     UNION ALL
     SELECT 'bin' AS kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, low, high, count, counted FROM bins`,
  ).bind(...bind).all();
  if (success !== true || !Array.isArray(results)) refuse(500, 'unavailable');
  const found = results.find(row => row.kind === 'own');
  if (!found) refuse(401, 'not_joined');
  const field = fieldBins(results.filter(row => row.kind === 'bin'));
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

/** Whether the account appears on public Rank. League standings do not depend on it. */
async function setListing(request, env) {
  const hash = await tokenHash(request);
  await device(hash, env.DB);
  const input = await body(request);
  if (!exactKeys(input, ['listed']) || typeof input.listed !== 'boolean') refuse(400, 'invalid_request');
  const results = await env.DB.batch([
    env.DB.prepare(
      'UPDATE users SET listed = ?1 WHERE id = (SELECT user_id FROM devices WHERE token_hash = ?2)',
    ).bind(Number(input.listed), hash),
    env.DB.prepare('UPDATE board_meta SET version = version + 1 WHERE id = 1'),
  ]);
  if (!Array.isArray(results) || results.length !== 2 || results.some(result => result?.success !== true)) refuse(500, 'unavailable');
  if (!changedOne(results[0])) refuse(401, 'not_joined');
  return json(200, { listed: input.listed });
}

async function readListing(request, env) {
  const hash = await tokenHash(request);
  const found = await env.DB.prepare('SELECT u.listed, u.profile_public FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ?1').bind(hash).first();
  if (!found) refuse(401, 'not_joined');
  return json(200, { listed: found.listed === 1, profilePublic: found.profile_public === 1 });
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

// Community Capacity Weather (WB-29, SC-041). See docs/srs-clarifications.md#sc-041-launch-scope-and-limit-insights.
const BLOCK_MS = 3 * 3600_000;
const WEEK_BLOCKS = 56;
export const WEATHER_MIN_PEOPLE = 25;
export const WEATHER_MIN_ANSWER = 5;
const WEATHER_VOTES_PER_HOUR = 12;
const MAX_VOTES = 16;
const PROVIDERS = [
  'codex', 'claude', 'gemini', 'antigravity', 'github-copilot', 'kiro',
  'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline',
];
const PLAN = /^[a-z0-9][a-z0-9 ._+-]{0,31}$/;
/** A share this many points above the usual share for the same hour of the week is unusual. */
const UNUSUAL_POINTS = 20;
export const weatherBlock = now => Math.floor(now.getTime() / BLOCK_MS);

function weatherGroup(value) {
  if (!exactKeys(value, ['provider', 'plan', 'minutes']) || !PROVIDERS.includes(value.provider) || typeof value.plan !== 'string'
    || !PLAN.test(value.plan) || !Number.isSafeInteger(value.minutes) || value.minutes < 1 || value.minutes > 44640) return null;
  return `${value.provider}|${value.plan}|${value.minutes}`;
}
const publishable = (participants, unusual) => participants >= WEATHER_MIN_PEOPLE && unusual >= WEATHER_MIN_ANSWER && participants - unusual >= WEATHER_MIN_ANSWER;
// Rounded to 5% so that one more vote rarely changes what anyone sees.
const share = (participants, unusual) => Math.round(unusual * 20 / participants) * 5;

/** One vote per signed-in account, group and block. A repeat replaces the earlier answer. */
async function weatherVote(request, env, now) {
  const hash = await tokenHash(request);
  const { github_id: githubId } = await device(hash, env.DB);
  if (await limited(env.DB, `weather-github:${githubId}`, WEATHER_VOTES_PER_HOUR, now)) refuse(429, 'rate_limited');
  const input = await body(request);
  if (!exactKeys(input, ['votes']) || !Array.isArray(input.votes) || input.votes.length === 0 || input.votes.length > MAX_VOTES) refuse(400, 'invalid_request');
  const seen = new Set();
  const votes = input.votes.map(vote => {
    const group = vote !== null && typeof vote === 'object' && !Array.isArray(vote) && Object.keys(vote).length === 4 && typeof vote.unusual === 'boolean'
      ? weatherGroup({ provider: vote.provider, plan: vote.plan, minutes: vote.minutes }) : null;
    if (!group || seen.has(group)) refuse(400, 'invalid_request');
    seen.add(group);
    return [group, vote.unusual ? 1 : 0];
  });
  const block = weatherBlock(now);
  const statements = [env.DB.prepare('SELECT user_id FROM devices WHERE token_hash = ?1').bind(hash),
    ...votes.map(([group, unusual]) => env.DB.prepare(
      `INSERT INTO weather_votes (user_id, grp, block, unusual) SELECT user_id, ?2, ?3, ?4 FROM devices WHERE token_hash = ?1
       ON CONFLICT (user_id, grp, block) DO UPDATE SET unusual = excluded.unusual`).bind(hash, group, block, unusual))];
  if (batchRows(await env.DB.batch(statements), statements.length).length !== 1) refuse(401, 'not_joined');
  return json(200, { accepted: votes.length, blockStart: new Date(block * BLOCK_MS).toISOString() });
}

async function cachedWeather(request, env, searchParams, now, ctx) {
  const keys = [...searchParams.keys()];
  if (keys.length !== 3 || new Set(keys).size !== 3) refuse(400, 'invalid_request');
  const query = { provider: searchParams.get('provider'), plan: searchParams.get('plan'), minutes: Number(searchParams.get('minutes')) };
  if (!/^\d{1,5}$/.test(searchParams.get('minutes') ?? '')) refuse(400, 'invalid_request');
  const group = weatherGroup(query);
  if (!group) refuse(400, 'invalid_request');
  const cache = globalThis.caches?.default;
  if (!cache) return await weatherRead(env, query, group, now);
  const meta = await env.DB.prepare('SELECT version FROM board_meta WHERE id = 1').first();
  const version = meta?.version ?? 1;
  const current = weatherBlock(now);
  const cacheKey = new Request(
    new URL(`/__cache/v1/weather?v=${version}&b=${current}&provider=${encodeURIComponent(query.provider)}&plan=${encodeURIComponent(query.plan)}&minutes=${query.minutes}`, request.url),
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    return new Response(await cached.arrayBuffer(), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      },
    });
  }
  const response = await weatherRead(env, query, group, now);
  const cacheable = new Response(await response.clone().arrayBuffer(), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'public, max-age=60',
    },
  });
  const stored = cache.put(cacheKey, cacheable);
  if (ctx?.waitUntil) ctx.waitUntil(stored);
  else await stored;
  return response;
}

/** The current block if it is publishable, else the one before it. Never a count below the minimums. */
async function weatherRead(env, query, group, now) {
  const current = weatherBlock(now);
  const { results } = await env.DB.prepare(
    `SELECT block, count(*) AS participants, sum(unusual) AS unusual FROM weather_votes v
     WHERE v.grp = ?1 AND v.block IN (?2, ?3)
       AND NOT EXISTS (SELECT 1 FROM weather_blocks b WHERE b.grp = ?1 AND b.block = v.block)
     GROUP BY v.block
     UNION ALL SELECT block, participants, unusual FROM weather_blocks WHERE grp = ?1 AND block = ?3
     ORDER BY block DESC`).bind(group, current, current - 1).all();
  const found = results.find(row => publishable(row.participants, row.unusual));
  if (!found) return json(200, { ...query, status: 'not_enough' });
  const percent = share(found.participants, found.unusual);
  // The usual share for this hour of the week, once four earlier weeks were publishable.
  const { results: past } = await env.DB.prepare(
    `SELECT participants, unusual FROM weather_blocks WHERE grp = ?1 AND block < ?2 AND block >= ?3 AND (?2 - block) % ?4 = 0`)
    .bind(group, found.block, found.block - 8 * WEEK_BLOCKS, WEEK_BLOCKS).all();
  let unusual = null;
  if (past.length >= 4) {
    const shares = past.map(row => share(row.participants, row.unusual)).sort((a, b) => a - b);
    const usual = (shares[(shares.length - 1) >> 1] + shares[shares.length >> 1]) / 2;
    unusual = percent >= usual + UNUSUAL_POINTS;
  }
  return json(200, { ...query, status: 'reported', blockStart: new Date(found.block * BLOCK_MS).toISOString(), sharePercent: percent, unusual });
}

/** Keep publishable totals of finished blocks, then delete raw votes before they are a day old. */
export async function foldWeather(db, now) {
  const current = weatherBlock(now);
  const results = await db.batch([
    db.prepare(`INSERT INTO weather_blocks (grp, block, participants, unusual)
      SELECT grp, block, count(*), sum(unusual) FROM weather_votes WHERE block < ?1 GROUP BY grp, block
      HAVING count(*) >= ?2 AND sum(unusual) >= ?3 AND count(*) - sum(unusual) >= ?3
      ON CONFLICT (grp, block) DO NOTHING`).bind(current, WEATHER_MIN_PEOPLE, WEATHER_MIN_ANSWER),
    // A vote in block b is gone once block b + 7 starts: at most 22 hours with an hourly schedule.
    db.prepare('DELETE FROM weather_votes WHERE block < ?1').bind(current - 6),
  ]);
  if (!Array.isArray(results) || results.length !== 2 || results.some(result => result?.success !== true)) refuse(500, 'unavailable');
}

export async function fetchGitHubUser(token) {
  const response = await fetch('https://api.github.com/user', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'OpenUsage-Leaderboard' },
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return null;
  const user = await response.json();
  return { id: user.id, login: user.login };
}

async function cachedLeaderboard(request, env, period, metric, now, ctx) {
  const cache = globalThis.caches?.default;
  if (!cache) {
    const { entries, field } = await standings(env.DB, period, metric, now);
    return json(200, { title: TITLE, period, metric, entries, field }, PUBLIC_CACHE);
  }
  const meta = await env.DB.prepare('SELECT version FROM board_meta WHERE id = 1').first();
  const version = meta?.version ?? 1;
  const cacheKey = new Request(
    new URL(`/__cache/v1/leaderboard?v=${version}&day=${day(now)}&period=${period}&metric=${metric}`, request.url),
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    return new Response(await cached.arrayBuffer(), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'cache-control': PUBLIC_CACHE,
      },
    });
  }
  const { entries, field } = await standings(env.DB, period, metric, now);
  const response = json(200, { title: TITLE, period, metric, entries, field }, PUBLIC_CACHE);
  const stored = cache.put(cacheKey, response.clone());
  if (ctx?.waitUntil) ctx.waitUntil(stored);
  else await stored;
  return response;
}

async function cachedStandingsPage(request, env, period, metric, now, ctx) {
  const cache = globalThis.caches?.default;
  if (!cache) {
    const { entries } = await standings(env.DB, period, metric, now);
    return standingsPage(TITLE, entries, period, metric);
  }
  const meta = await env.DB.prepare('SELECT version FROM board_meta WHERE id = 1').first();
  const version = meta?.version ?? 1;
  const cacheKey = new Request(
    new URL(`/__cache/standings?v=${version}&day=${day(now)}&period=${period}&metric=${metric}`, request.url),
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    return new Response(await cached.arrayBuffer(), { status: 200, headers });
  }
  const { entries } = await standings(env.DB, period, metric, now);
  const response = standingsPage(TITLE, entries, period, metric);
  const stored = cache.put(cacheKey, response.clone());
  if (ctx?.waitUntil) ctx.waitUntil(stored);
  else await stored;
  return response;
}

export async function handle(request, env, deps = { fetchGitHubUser }, now = new Date(), ctx = null) {
  try {
    const { pathname, searchParams } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (route === 'POST /v1/join') return await join(request, env, deps, now);
    if (route === 'POST /v1/sync') return await sync(request, env, now);
    if (route === 'POST /v1/leave') return await leave(request, env);
    if (route === 'POST /v1/leave/github') return await leaveGitHub(request, env, deps, now);
    if (route === 'POST /v1/profile') return await setProfile(request, env);
    if (route === 'POST /v1/listing') return await setListing(request, env);
    if (route === 'GET /v1/listing') return await readListing(request, env);
    if (pathname.startsWith('/v1/leagues') || pathname.startsWith('/v1/invites/')) {
      const response = await leagueRoute(request, env, pathname, searchParams, now);
      if (response) return response;
    }
    if (route === 'POST /v1/weather') return await weatherVote(request, env, now);
    if (route === 'GET /v1/weather') {
      await readLimit(request, env, 'weather:');
      return await cachedWeather(request, env, searchParams, now, ctx);
    }
    if (route === 'GET /leaderboard.css' || route === 'GET /u/profile.css') {
      const css = pathname === '/leaderboard.css' ? STANDINGS_CSS : PROFILE_CSS;
      return new Response(css, {
        headers: {
          'content-type': 'text/css; charset=utf-8',
          'x-content-type-options': 'nosniff',
          'cache-control': 'public, max-age=3600',
        },
      });
    }
    const profile = /^\/u\/([^/]+)$/.exec(pathname)?.[1];
    if (request.method === 'GET' && profile && LOGIN.test(profile)) {
      await readLimit(request, env, 'profile:');
      return await readProfile(env, profile, now);
    }
    if (route === 'GET /v1/leaderboard' || route === 'GET /v1/me/rank' || route === 'GET /' || route === 'GET /leaderboard') {
      if (route !== 'GET /v1/me/rank') await readLimit(request, env, 'board:');
      const { period, metric } = rankSelectors(searchParams);
      if (route === 'GET /v1/me/rank') return await ownRank(request, env, period, metric, now);
      if (route === 'GET /v1/leaderboard') return await cachedLeaderboard(request, env, period, metric, now, ctx);
      return await cachedStandingsPage(request, env, period, metric, now, ctx);
    }
    return json(404, { error: 'not_found' });
  } catch (error) {
    if (error instanceof Refused) return json(error.status, { error: error.code });
    return json(500, { error: 'unavailable' });
  }
}

/** Twelve UTC calendar months before now, clamping leap-day dates to the end of the target month. */
function twelveMonthsAgo(now) {
  const year = now.getUTCFullYear() - 1;
  const month = now.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cutoff = new Date(now.getTime());
  cutoff.setUTCFullYear(year, month, Math.min(now.getUTCDate(), lastDay));
  return cutoff.toISOString();
}

/** Delete accounts with no upload for twelve UTC calendar months, anchoring legacy accounts conservatively. */
export async function deleteIdleAccounts(db, now) {
  const stamped = now.toISOString();
  const cutoff = twelveMonthsAgo(now);
  const results = await db.batch([
    db.prepare('UPDATE users SET idle_since = ?1 WHERE last_upload_at IS NULL AND idle_since IS NULL').bind(stamped),
    db.prepare(
      `DELETE FROM users
       WHERE (last_upload_at IS NOT NULL AND last_upload_at <= ?1)
          OR (last_upload_at IS NULL AND idle_since IS NOT NULL AND idle_since <= ?1)`,
    ).bind(cutoff),
    ...settleLeagues(db),
  ]);
  if (!Array.isArray(results) || results.length !== 4 || results.some(result => result?.success !== true)) refuse(500, 'unavailable');
  if ((results[1]?.meta?.changes ?? 0) > 0) {
    await db.prepare('UPDATE board_meta SET version = version + 1 WHERE id = 1').run();
  }
}

/** Fold complete months older than PROFILE_DAYS into monthly_days and purge raw rows and flags except active in-flight holds. */
export async function foldMonthlyDays(db, now) {
  const cutoffDate = `${firstDay(PROFILE_DAYS + 1, now).slice(0, 7)}-01`;
  const foldAt = now.toISOString();
  const expireBefore = new Date(now.getTime() - HOLD_EXPIRE_MS).toISOString();
  const statements = [
    db.prepare(
      `INSERT INTO fold_state (id, folded_before) VALUES (1, ?1)
       ON CONFLICT (id) DO UPDATE SET
         folded_before = max(coalesce(folded_before, ''), excluded.folded_before)`,
    ).bind(cutoffDate),
    // Fold unheld months and purge their raw rows/flags immediately.
    db.prepare(
      `INSERT INTO monthly_days (user_id, month, total_tokens, estimated_value_micros, row_count, valued_count, active_days, last_active)
       SELECT d.user_id, substr(d.date, 1, 7) AS month, ${MONTHLY_SELECT_AGG}
       FROM days d INDEXED BY days_by_date
       WHERE d.date < ?1
         AND ${unflaggedDay('d')}
         AND NOT EXISTS (
           SELECT 1 FROM sync_holds h
           WHERE h.user_id = d.user_id
             AND d.date >= h.month_start
             AND d.date < h.month_end
         )
       GROUP BY d.user_id, substr(d.date, 1, 7)
       ON CONFLICT (user_id, month) DO UPDATE SET
         total_tokens = monthly_days.total_tokens + excluded.total_tokens,
         estimated_value_micros = CASE
           WHEN monthly_days.valued_count + excluded.valued_count = monthly_days.row_count + excluded.row_count
           THEN monthly_days.estimated_value_micros + excluded.estimated_value_micros
           ELSE NULL
         END,
         row_count = monthly_days.row_count + excluded.row_count,
         valued_count = monthly_days.valued_count + excluded.valued_count,
         active_days = (CASE WHEN monthly_days.total_tokens > 0 THEN monthly_days.active_days ELSE 0 END) + excluded.active_days,
         last_active = max(monthly_days.last_active, excluded.last_active)`,
    ).bind(cutoffDate),
    // Recompute held months (active or pending cleanup) idempotently from live days + flags before reaping expired holds.
    db.prepare(
      `WITH held AS (
         SELECT DISTINCT user_id, month, month_start, month_end
         FROM sync_holds
         WHERE month_start < ?1
       ), unflagged_held AS (
         SELECT DISTINCT d.user_id, h.month
         FROM days d INDEXED BY days_by_date
         JOIN held h ON h.user_id = d.user_id AND d.date >= h.month_start AND d.date < h.month_end
         WHERE d.date < ?1
           AND ${unflaggedDay('d')}
       )
       DELETE FROM monthly_days
       WHERE (user_id, month) IN (SELECT user_id, month FROM held)
         AND (user_id, month) NOT IN (SELECT user_id, month FROM unflagged_held)`,
    ).bind(cutoffDate),
    db.prepare(
      `WITH held AS (
         SELECT DISTINCT user_id, month, month_start, month_end
         FROM sync_holds
         WHERE month_start < ?1
       )
       INSERT INTO monthly_days (user_id, month, total_tokens, estimated_value_micros, row_count, valued_count, active_days, last_active)
       SELECT d.user_id, h.month, ${MONTHLY_SELECT_AGG}
       FROM days d INDEXED BY days_by_date
       JOIN held h ON h.user_id = d.user_id AND d.date >= h.month_start AND d.date < h.month_end
       WHERE d.date < ?1
         AND ${unflaggedDay('d')}
       GROUP BY d.user_id, h.month
       ON CONFLICT (user_id, month) DO UPDATE SET
         total_tokens = excluded.total_tokens,
         estimated_value_micros = excluded.estimated_value_micros,
         row_count = excluded.row_count,
         valued_count = excluded.valued_count,
         active_days = excluded.active_days,
         last_active = excluded.last_active`,
    ).bind(cutoffDate),
    // Reap abandoned active holds seen on an earlier fold before purging raw rows and flags.
    db.prepare(
      `DELETE FROM sync_holds
       WHERE state = 'active' AND fold_seen_at IS NOT NULL AND fold_seen_at <= ?1`,
    ).bind(expireBefore),
    db.prepare(
      `DELETE FROM days INDEXED BY days_by_date
       WHERE date < ?1
         AND NOT EXISTS (
           SELECT 1 FROM sync_holds h
           WHERE h.user_id = days.user_id
             AND days.date >= h.month_start
             AND days.date < h.month_end
             AND h.state = 'active'
         )`,
    ).bind(cutoffDate),
    db.prepare(
      `DELETE FROM flags INDEXED BY flags_by_date
       WHERE date < ?1
         AND NOT EXISTS (
           SELECT 1 FROM sync_holds h
           WHERE h.user_id = flags.user_id
             AND flags.date >= h.month_start
             AND flags.date < h.month_end
             AND h.state = 'active'
         )`,
    ).bind(cutoffDate),
    db.prepare(
      `UPDATE sync_holds
       SET fold_seen_at = ?2
       WHERE state = 'active' AND fold_seen_at IS NULL AND month_start < ?1`,
    ).bind(cutoffDate, foldAt),
    db.prepare(
      `DELETE FROM sync_holds
       WHERE state = 'cleanup' AND month_start < ?1
         AND NOT EXISTS (
           SELECT 1 FROM sync_holds h2
           WHERE h2.user_id = sync_holds.user_id
             AND h2.month = sync_holds.month
             AND h2.state = 'active'
         )`,
    ).bind(cutoffDate),
  ];
  const results = await db.batch(statements);
  if (!Array.isArray(results) || results.length !== statements.length || results.some(result => result?.success !== true)) refuse(500, 'unavailable');
}

export default {
  fetch: (request, env, ctx) => handle(request, env, undefined, undefined, ctx),
  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    await pruneLimits(env.DB, now);
    await pruneLeagues(env.DB, now);
    await foldWeather(env.DB, now);
    if (now.getUTCHours() === 0) {
      await deleteIdleAccounts(env.DB, now);
      await foldMonthlyDays(env.DB, now);
    }
  },
};
