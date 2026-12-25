// Slice 8 backend Worker acceptance tests (non-UI):
// - Privacy allowlist on /v1/sync (OU-BOARD-004, P9)
// - Anti-abuse & identity: GitHub numeric user ID (never email or login), upload rate limit,
//   cross-device daily cap, public profile toggle & preview card (OU-BOARD-009/011/012/015/016, AT-132, R15)
// - Retention folding across 400+ days, 12-month idle deletion with leap-day clamping,
//   and worst-case row-limit fits size-limit (OU-BOARD-017, AT-124, V23)
// - Departure cascade & multi-member league recomputation + Weather vote deletion & privacy bounds
//   (OU-LEAGUE-004, OU-INS-005/006, AT-122, AT-123, AT-133, R14, SC-056)
// Synthetic data only, fixed clocks, local SQLite D1 stand-in, no external network, no sleeps.
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { DAY_CEILING, TITLE, handle, weatherBlock } from '../src/worker.mjs';
import { d1 } from './d1.mjs';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const BASE = Date.UTC(2025, 9, 15, 12, 0, 0); // 2025-10-15T12:00:00Z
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

function spyDb(db) {
  const log = [];
  const explain = (sql, params) => {
    try {
      return db.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map(row => row.detail);
    } catch {
      return [];
    }
  };
  const wrapStmt = (sql, params, inner) => ({
    bind: (...values) => wrapStmt(sql, values, inner.bind(...values)),
    first: async () => {
      const out = await inner.first();
      log.push({ sql, params, plan: explain(sql, params), changes: 0 });
      return out;
    },
    all: async () => {
      const out = await inner.all();
      log.push({ sql, params, plan: explain(sql, params), changes: out?.meta?.changes ?? 0 });
      return out;
    },
    run: async () => {
      const out = await inner.run();
      log.push({ sql, params, plan: explain(sql, params), changes: out?.meta?.changes ?? 0 });
      return out;
    },
    beforeRun: async () => inner.beforeRun(),
    runSync: () => {
      const out = inner.runSync();
      log.push({ sql, params, plan: explain(sql, params), changes: out?.meta?.changes ?? 0 });
      return out;
    },
  });
  return {
    raw: db.raw,
    log,
    clear: () => { log.length = 0; },
    prepare: sql => wrapStmt(sql, [], db.prepare(sql)),
    batch: statements => db.batch(statements),
  };
}

function mockCaches(t) {
  const previous = globalThis.caches;
  const pending = [];
  const keyOf = req => new URL(req instanceof Request ? req.url : String(req)).href;
  const makeDc = () => {
    const entries = new Map();
    return {
      entries,
      cache: {
        async match(req) {
          const saved = entries.get(keyOf(req));
          return saved ? new Response(saved.body.slice(0), { status: saved.status, headers: saved.headers }) : undefined;
        },
        put(req, res) {
          const key = keyOf(req);
          const clone = res.clone();
          const job = clone.arrayBuffer().then(buf => {
            entries.set(key, { status: clone.status, headers: [...clone.headers], body: new Uint8Array(buf) });
          });
          pending.push(job);
          return job;
        },
        async delete(req) {
          return entries.delete(keyOf(req));
        },
      },
    };
  };
  const dcs = [makeDc(), makeDc()];
  const useDc = index => {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      writable: true,
      value: { default: dcs[index].cache },
    });
  };
  useDc(0);
  t.after(() => {
    if (previous === undefined) delete globalThis.caches;
    else Object.defineProperty(globalThis, 'caches', { configurable: true, writable: true, value: previous });
  });
  return {
    dcs,
    useDc,
    drain: async () => {
      await Promise.all(pending.splice(0));
    },
  };
}

function makeDevice(n) {
  return `${String(n).padStart(8, '0')}-8888-4888-8888-888888888888`;
}

function makeService(t, initialAccounts = {}) {
  const db = spyDb(d1());
  const env = { DB: db, JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  t.after(() => env.DB.raw.close());
  const accounts = new Map(Object.entries(initialAccounts));
  const deps = { fetchGitHubUser: async token => accounts.get(token) ?? null };

  async function req(method, path, { token, body, now = new Date(BASE), ip = '203.0.113.88' } = {}) {
    const headers = { 'cf-connecting-ip': ip };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    return handle(new Request(`https://board.invalid${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env, deps, now);
  }

  async function join(githubToken, deviceId, { now = new Date(BASE), listed } = {}) {
    const payload = listed === undefined ? { githubToken, deviceId } : { githubToken, deviceId, listed };
    const res = await req('POST', '/v1/join', { body: payload, now });
    return { status: res.status, body: await res.json() };
  }

  async function sync(token, deviceId, rows, { now = new Date(BASE) } = {}) {
    const res = await req('POST', '/v1/sync', { token, body: { deviceId, rows }, now });
    return { status: res.status, body: await res.json() };
  }

  return {
    env,
    accounts,
    req,
    join,
    sync,
    sweep: ms => worker.scheduled({ scheduledTime: ms }, env),
    count: table => env.DB.raw.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,
  };
}

function validRow(date, total, extra = {}) {
  const input = total >= 4 ? total - 3 : total;
  const rest = total >= 4 ? 1 : 0;
  return {
    date,
    tool: 'claude',
    model: 'claude-sonnet-4-5',
    inputTokens: input,
    outputTokens: rest,
    cacheReadTokens: rest,
    cacheWriteTokens: rest,
    totalTokens: total,
    estimatedValueMicros: 500,
    ...extra,
  };
}

test('OU-BOARD-004 P9: sync rejects every prohibited private field without storing any row', async t => {
  const tok = 'gho_synthetic_privacy_000001';
  const dev = makeDevice(1);
  const svc = makeService(t, { [tok]: { id: 1001, login: 'privacy-user', email: 'private@example.invalid' } });
  const joined = await svc.join(tok, dev);
  assert.equal(joined.status, 200);

  const prohibited = [
    { project: 'secret-client-repo' },
    { projectName: 'secret-client-repo' },
    { path: '/home/dev/secret-repo/src/main.rs' },
    { filePath: '/home/dev/secret-repo/src/main.rs' },
    { prompt: 'secret user prompt text' },
    { message: 'secret assistant response' },
    { sessionContent: 'secret session transcript' },
    { email: 'private@example.invalid' },
    { providerAccountId: 'acct_secret_999' },
    { deviceName: 'work-laptop-hostname' },
  ];
  for (const extra of prohibited) {
    const res = await svc.sync(joined.body.token, dev, [validRow('2025-10-15', 100, extra)]);
    assert.equal(res.status, 400, `must reject prohibited field ${Object.keys(extra)[0]}`);
    assert.deepEqual(res.body, { error: 'invalid_request' });
  }
  assert.equal(svc.count('days'), 0);
  // Email returned by GitHub must never be stored anywhere in D1.
  const dump = JSON.stringify(
    ['users', 'devices', 'days', 'flags', 'limits'].map(table => svc.env.DB.raw.prepare(`SELECT * FROM ${table}`).all()),
  );
  assert.equal(dump.includes('private@example.invalid'), false);
});

test('OU-BOARD-015 OU-BOARD-011 OU-BOARD-016 AT-132 R15: identity follows GitHub ID not email or login, enforces rate limit and cross-device cap, and renders safe preview card', async t => {
  const tokA = 'gho_synthetic_id_alpha_00001';
  const tokB = 'gho_synthetic_id_beta_000002';
  const sharedEmail = 'shared-address@example.invalid';
  const devA1 = makeDevice(11);
  const devA2 = makeDevice(12);
  const devB1 = makeDevice(21);
  const now = new Date('2026-12-18T12:00:00Z');
  const svc = makeService(t, {
    [tokA]: { id: 4101, login: 'alpha-before', email: sharedEmail },
    [tokB]: { id: 4202, login: 'beta-other', email: sharedEmail },
  });

  // Two distinct GitHub IDs with the same email must remain strictly separate accounts.
  const jA1 = await svc.join(tokA, devA1, { now });
  const jA2 = await svc.join(tokA, devA2, { now });
  const jB1 = await svc.join(tokB, devB1, { now });
  assert.equal(jA1.status, 200);
  assert.equal(jA2.status, 200);
  assert.equal(jB1.status, 200);
  assert.equal(svc.count('users'), 2);

  // Cross-device daily cap: 1.2B on device 1 + 0.9B on device 2 on 2026-12-17 = 2.1B > DAY_CEILING.
  assert.equal((await svc.sync(jA1.body.token, devA1, [
    validRow('2026-12-18', 1500, { tool: 'claude', model: 'secret-model-alpha', estimatedValueMicros: 3_000_000 }),
    validRow('2026-12-17', 1_200_000_000, { tool: 'codex', model: 'gpt-5', inputTokens: 1_000_000_000, outputTokens: 200_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 }),
  ], { now })).status, 200);
  assert.equal((await svc.sync(jA2.body.token, devA2, [
    validRow('2026-12-17', 900_000_000, { tool: 'codex', model: 'gpt-5', inputTokens: 800_000_000, outputTokens: 100_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 }),
  ], { now })).status, 200);
  assert.equal((await svc.sync(jB1.body.token, devB1, [
    validRow('2026-12-18', 800, { tool: 'codex', model: 'gpt-5', estimatedValueMicros: 1_000_000 }),
  ], { now })).status, 200);

  // 2026-12-17 must be flagged and excluded from standings; only 2026-12-18 (1,500 tokens) ranks for alpha.
  const boardBefore = await (await svc.req('GET', '/v1/leaderboard?period=30d&metric=tokens', { now })).json();
  assert.deepEqual(
    boardBefore.entries.map(e => [e.login, e.totalTokens]),
    [['alpha-before', 1500], ['beta-other', 800]],
  );

  // Public profile off by default, then enabled: preview card carries only OU-BOARD-003 fields.
  assert.equal((await svc.req('GET', '/u/alpha-before', { now })).status, 404);
  assert.equal((await svc.req('POST', '/v1/profile', { token: jA1.body.token, body: { public: true }, now })).status, 200);
  const profileRes = await svc.req('GET', '/u/alpha-before', { now });
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.headers.get('cache-control'), 'no-store');
  assert.match(profileRes.headers.get('content-security-policy'), /default-src 'none'/);
  const html = await profileRes.text();
  assert.match(html, /<meta property="og:type" content="profile">/);
  assert.match(html, /<meta property="og:title" content="@alpha-before on OpenUsage">/);
  assert.match(html, /<meta property="og:description" content="[^"]*Self-reported[^"]*">/);
  assert.match(html, /1,500/);
  for (const forbidden of [
    'secret-model-alpha', 'gpt-5', sharedEmail, devA1, devA2, '2026-12-17', '1,200,000,000', 'beta-other', '<script',
  ]) {
    assert.equal(html.includes(forbidden), false, `public profile leaked ${forbidden}`);
  }

  // Rename GitHub login for ID 4101; another user (4202) claims the old login.
  svc.accounts.set(tokA, { id: 4101, login: 'alpha-after', email: sharedEmail });
  const rejoinedA = await svc.join(tokA, devA1, { now });
  assert.equal(rejoinedA.status, 200);
  svc.accounts.set(tokB, { id: 4202, login: 'alpha-before', email: sharedEmail });
  assert.equal((await svc.join(tokB, devB1, { now })).status, 200);

  // Profile, history, and public visibility follow numeric GitHub ID 4101 (now /u/alpha-after).
  // User 4202 (now alpha-before) remains private (404) and never inherits 4101's rows.
  assert.equal((await svc.req('GET', '/u/alpha-before', { now })).status, 404);
  const renamedProfile = await svc.req('GET', '/u/alpha-after', { now });
  assert.equal(renamedProfile.status, 200);
  const renamedHtml = await renamedProfile.text();
  assert.match(renamedHtml, /<meta property="og:title" content="@alpha-after on OpenUsage">/);
  assert.match(renamedHtml, /1,500/);
  const boardAfter = await (await svc.req('GET', '/v1/leaderboard?period=all&metric=tokens', { now })).json();
  assert.deepEqual(
    boardAfter.entries.map(e => [e.login, e.totalTokens]),
    [['alpha-after', 1500], ['alpha-before', 800]],
  );

  // Upload rate limit (30 syncs/hr across devices for GitHub ID 4101; 2 already spent above).
  for (let i = 0; i < 28; i++) {
    const r = await svc.sync(rejoinedA.body.token, devA1, [validRow('2026-12-18', 1500 + i)], { now });
    assert.equal(r.status, 200, `sync #${i + 3} must succeed`);
  }
  const limited = await svc.sync(jA2.body.token, devA2, [validRow('2026-12-18', 2000)], { now });
  assert.equal(limited.status, 429);
  assert.deepEqual(limited.body, { error: 'rate_limited' });
  // Next UTC hour restores the allowance.
  const nextHour = new Date(now.getTime() + HOUR_MS);
  assert.equal((await svc.sync(jA2.body.token, devA2, [validRow('2026-12-18', 10)], { now: nextHour })).status, 200);
});

test('OU-BOARD-017 AT-124 V23: 400-day folding preserves exact all-time totals, null/zero estimates, active days, and field; 12-month idle deletion cascades cleanly', async t => {
  const tokActive = 'gho_synthetic_ret_active_001';
  const tokNullEst = 'gho_synthetic_ret_null_00002';
  const tokZeroEst = 'gho_synthetic_ret_zero_00003';
  const tokIdle = 'gho_synthetic_ret_idle_00004';
  const dev1 = makeDevice(31);
  const dev2 = makeDevice(32);
  const devNull = makeDevice(33);
  const devZero = makeDevice(34);
  const devIdle = makeDevice(35);

  const svc = makeService(t, {
    [tokActive]: { id: 5101, login: 'ret-active' },
    [tokNullEst]: { id: 5102, login: 'ret-null' },
    [tokZeroEst]: { id: 5103, login: 'ret-zero' },
    [tokIdle]: { id: 5104, login: 'ret-idle' },
  });

  const t0 = new Date('2025-10-20T12:00:00Z');
  const a1 = (await svc.join(tokActive, dev1, { now: t0 })).body.token;
  const a2 = (await svc.join(tokActive, dev2, { now: t0 })).body.token;
  const n1 = (await svc.join(tokNullEst, devNull, { now: t0 })).body.token;
  const z1 = (await svc.join(tokZeroEst, devZero, { now: t0 })).body.token;
  const i1 = (await svc.join(tokIdle, devIdle, { now: t0 })).body.token;

  // Idle user joins a league with active user, turns on public profile, and submits a weather vote.
  assert.equal((await svc.req('POST', '/v1/profile', { token: i1, body: { public: true }, now: t0 })).status, 200);
  const league = await (await svc.req('POST', '/v1/leagues', { token: i1, body: { name: 'Retention club', alias: 'IdleOrg' }, now: t0 })).json();
  const inv = await (await svc.req('POST', `/v1/leagues/${league.league.id}/invites`, { token: i1, body: {}, now: t0 })).json();
  assert.equal((await svc.req('POST', '/v1/invites/accept', { token: a1, body: { code: inv.code, alias: 'ActiveMem' }, now: t0 })).status, 200);
  assert.equal((await svc.req('POST', '/v1/weather', {
    token: i1, body: { votes: [{ provider: 'codex', plan: 'plus', minutes: 300, unusual: true }] }, now: t0,
  })).status, 200);

  // October 2025 rows across multiple devices, tools, flagged day, null estimate, and zero estimate.
  assert.equal((await svc.sync(a1, dev1, [
    validRow('2025-10-05', 1000, { tool: 'claude', estimatedValueMicros: 2000 }),
    validRow('2025-10-12', 2500, { tool: 'codex', estimatedValueMicros: 5000 }),
    validRow('2025-10-18', DAY_CEILING + 100, { tool: 'codex', inputTokens: DAY_CEILING, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, estimatedValueMicros: 1 }),
  ], { now: t0 })).status, 200);
  assert.equal((await svc.sync(a2, dev2, [
    validRow('2025-10-05', 500, { tool: 'claude', estimatedValueMicros: 1000 }),
  ], { now: t0 })).status, 200);
  assert.equal((await svc.sync(n1, devNull, [
    validRow('2025-10-10', 400, { estimatedValueMicros: 900 }),
    validRow('2025-10-11', 300, { estimatedValueMicros: null }),
  ], { now: t0 })).status, 200);
  assert.equal((await svc.sync(z1, devZero, [
    validRow('2025-10-14', 200, { estimatedValueMicros: 0 }),
  ], { now: t0 })).status, 200);
  assert.equal((await svc.sync(i1, devIdle, [
    validRow('2025-10-15', 900, { estimatedValueMicros: 1800 }),
  ], { now: t0 })).status, 200);

  // Keep the 3 active users uploading within 12 months; idle user never uploads again.
  const tKeep = new Date('2026-10-01T12:00:00Z');
  assert.equal((await svc.sync(a1, dev1, [validRow('2026-10-01', 600, { estimatedValueMicros: 1200 })], { now: tKeep })).status, 200);
  assert.equal((await svc.sync(n1, devNull, [validRow('2026-10-01', 100, { estimatedValueMicros: 200 })], { now: tKeep })).status, 200);
  assert.equal((await svc.sync(z1, devZero, [validRow('2026-10-01', 50, { estimatedValueMicros: 0 })], { now: tKeep })).status, 200);

  // Snapshot all-time standings BEFORE 400-day folding (2026-11-15T00:00Z: 2025-10 is not yet folded;
  // idle user is already >12 months idle since 2025-10-20, so first daily sweep deletes idle user only).
  const tAfter12m = new Date('2026-11-15T00:00:00Z');
  await svc.sweep(tAfter12m.getTime());

  // Idle user must be completely deleted (users, devices, days, monthly_days, league_members, weather_votes, /u/).
  assert.equal((await svc.req('GET', '/u/ret-idle', { now: tAfter12m })).status, 404);
  assert.equal((await svc.req('GET', '/v1/me/rank?period=all', { token: i1, now: tAfter12m })).status, 401);
  // Remaining league member must be promoted to organizer after idle organizer deletion.
  const standingsAfterIdle = await (await svc.req('GET', `/v1/leagues/${league.league.id}`, { token: a1, now: tAfter12m })).json();
  assert.deepEqual(standingsAfterIdle.members.map(m => [m.alias, m.organizer]), [['ActiveMem', true]]);

  // Capture exact all-time token & value standings + own rank + field BEFORE 400-day folding.
  const tFold = new Date('2026-12-20T00:00:00Z'); // firstDay(401) is 2025-11-14 -> cutoffMonth = 2025-11 -> 2025-10 folds!
  const beforeTokens = await (await svc.req('GET', '/v1/leaderboard?period=all&metric=tokens', { now: tFold })).json();
  const beforeValue = await (await svc.req('GET', '/v1/leaderboard?period=all&metric=value', { now: tFold })).json();
  const beforeOwnA = await (await svc.req('GET', '/v1/me/rank?period=all&metric=tokens', { token: a1, now: tFold })).json();
  const beforeOwnN = await (await svc.req('GET', '/v1/me/rank?period=all&metric=value', { token: n1, now: tFold })).json();

  // Verify expected totals before folding (flagged 2025-10-18 excluded, 2025-10-05 devices summed).
  assert.deepEqual(beforeTokens.entries.map(e => [e.login, e.totalTokens, e.estimatedValueMicros, e.activeDays, e.lastActive]), [
    ['ret-active', 4600, 9200, 3, '2026-10-01'],
    ['ret-null', 800, null, 3, '2026-10-01'],
    ['ret-zero', 250, 0, 2, '2026-10-01'],
  ]);

  // Run daily 00:xx UTC scheduled cron TWICE to verify idempotent folding and query plans.
  svc.env.DB.clear();
  await svc.sweep(tFold.getTime());
  const foldLogs = [...svc.env.DB.log];
  await svc.sweep(tFold.getTime() + 30 * 60_000);

  // Raw 2025-10 days and 2025-10 flags must be gone; monthly_days must hold the 3 folded users.
  assert.equal(svc.env.DB.raw.prepare("SELECT count(*) AS n FROM days WHERE date < '2025-11-01'").get().n, 0);
  assert.equal(svc.env.DB.raw.prepare("SELECT count(*) AS n FROM flags WHERE date < '2025-11-01'").get().n, 0);
  assert.equal(svc.count('monthly_days'), 3);

  // OU-NFR-017/018: foldMonthlyDays must use indexed date-range queries (no substr(date,1,7) in WHERE),
  // and pruneLeagues / pruneLimits must use indexes without full table scans.
  for (const entry of foldLogs) {
    const whereClauses = [...entry.sql.matchAll(/\bWHERE\b([\s\S]*?)(?=\b(?:GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|UNION|INTERSECT|EXCEPT|ON\s+CONFLICT)\b|;|$)/gi)]
      .map(m => m[1]);
    assert.equal(
      whereClauses.some(clause => /\bsubstr\s*\(\s*(?:[a-z_]\w*\.)?date\s*,\s*1\s*,\s*7\s*\)/i.test(clause)),
      false,
      `query must not use substr(date, 1, 7) in WHERE (defeats days_by_date index):\n${entry.sql}`,
    );
    const planText = entry.plan.join('\n');
    if (/\bFROM\s+days\b|\bDELETE\s+FROM\s+days\b/i.test(entry.sql)) {
      assert.equal(/\bSCAN\s+(?:days|d)\b/i.test(planText), false, `days query must not full-scan:\n${entry.sql}\n${planText}`);
      assert.match(planText, /\bdays_by_date\b/i, `days query must use days_by_date index:\n${entry.sql}\n${planText}`);
    }
    if (/\bDELETE\s+FROM\s+league_invites\b/i.test(entry.sql)) {
      assert.equal(/\bSCAN\s+league_invites\b/i.test(planText), false, `pruneLeagues league_invites must use index:\n${planText}`);
    }
    if (/\bDELETE\s+FROM\s+league_reports\b/i.test(entry.sql)) {
      assert.equal(/\bSCAN\s+league_reports\b/i.test(planText), false, `pruneLeagues league_reports must use index:\n${planText}`);
    }
    if (/\bDELETE\s+FROM\s+limits\b/i.test(entry.sql)) {
      assert.equal(/\bSCAN\s+limits\b/i.test(planText), false, `pruneLimits limits must use index:\n${planText}`);
    }
  }

  // Every single all-time metric, estimate, null/zero distinction, activeDays, lastActive, and field bin must match!
  const afterTokens = await (await svc.req('GET', '/v1/leaderboard?period=all&metric=tokens', { now: tFold })).json();
  const afterValue = await (await svc.req('GET', '/v1/leaderboard?period=all&metric=value', { now: tFold })).json();
  const afterOwnA = await (await svc.req('GET', '/v1/me/rank?period=all&metric=tokens', { token: a1, now: tFold })).json();
  const afterOwnN = await (await svc.req('GET', '/v1/me/rank?period=all&metric=value', { token: n1, now: tFold })).json();
  assert.deepEqual(afterTokens, beforeTokens);
  assert.deepEqual(afterValue, beforeValue);
  assert.deepEqual(afterOwnA.entry, beforeOwnA.entry);
  assert.deepEqual(afterOwnA.field, beforeOwnA.field);
  assert.deepEqual(afterOwnN.entry, beforeOwnN.entry);
  assert.equal(afterOwnN.entry.estimatedValueMicros, null, 'null estimate must survive monthly folding');

  // Row limit fits size limit (OU-BOARD-017): 1,000 worst-case rows succeed within MAX_SYNC_BODY.
  const worstModel = 'm'.repeat(58);
  const rows1000 = Array.from({ length: 1000 }, (_, idx) => ({
    date: '2026-12-20',
    tool: 'antigravity',
    model: `${worstModel}-${String(idx).padStart(5, '0')}`,
    inputTokens: 250_000_000_000,
    outputTokens: 250_000_000_000,
    cacheReadTokens: 250_000_000_000,
    cacheWriteTokens: 250_000_000_000,
    totalTokens: 1_000_000_000_000,
    estimatedValueMicros: 1_000_000_000_000,
  }));
  const maxRes = await svc.sync(a1, dev1, rows1000, { now: tFold });
  assert.equal(maxRes.status, 200);
  assert.equal(maxRes.body.accepted, 1000);
});

test('OU-LEAGUE-004 OU-INS-005 OU-INS-006 AT-122 AT-123 R14: leaving removes league membership and Weather votes and immediately enforces Weather thresholds and privacy bounds', async t => {
  const now = new Date('2026-12-18T13:00:00Z');
  const group = { provider: 'codex', plan: 'plus', minutes: 300 };
  const init = {};
  for (let i = 0; i < 25; i++) {
    init[`gho_synthetic_w_user_${String(i).padStart(5, '0')}`] = { id: 6000 + i, login: `wuser${i}` };
  }
  const svc = makeService(t, init);

  const tokens = [];
  for (let i = 0; i < 25; i++) {
    const joined = await svc.join(`gho_synthetic_w_user_${String(i).padStart(5, '0')}`, makeDevice(100 + i), { now });
    assert.equal(joined.status, 200);
    tokens.push(joined.body.token);
  }

  // User 0 creates a league with user 1; user 0 has higher weekly usage.
  await svc.sync(tokens[0], makeDevice(100), [validRow('2026-12-18', 5000)], { now });
  await svc.sync(tokens[1], makeDevice(101), [validRow('2026-12-18', 2000)], { now });
  const created = await (await svc.req('POST', '/v1/leagues', { token: tokens[0], body: { name: 'Weather pals', alias: 'Alpha' }, now })).json();
  const inv = await (await svc.req('POST', `/v1/leagues/${created.league.id}/invites`, { token: tokens[0], body: {}, now })).json();
  assert.equal((await svc.req('POST', '/v1/invites/accept', { token: tokens[1], body: { code: inv.code, alias: 'Beta' }, now })).status, 200);

  // Privacy bounds: reject extra fields in Weather votes.
  for (const extra of [{ remaining: 10 }, { tokens: 100 }, { email: 'a@b.invalid' }, { project: 'secret' }, { deviceId: makeDevice(100) }]) {
    const bad = await svc.req('POST', '/v1/weather', {
      token: tokens[0], body: { votes: [{ ...group, unusual: true, ...extra }] }, now,
    });
    assert.equal(bad.status, 400);
  }

  // Cast exactly 25 votes: 5 yes (including user 0), 20 no -> publishable at 20%.
  for (let i = 0; i < 25; i++) {
    const res = await svc.req('POST', '/v1/weather', {
      token: tokens[i], body: { votes: [{ ...group, unusual: i < 5 }] }, now,
    });
    assert.equal(res.status, 200);
  }
  const before = await (await svc.req('GET', '/v1/weather?provider=codex&plan=plus&minutes=300', { now })).json();
  assert.deepEqual(before, {
    ...group, status: 'reported', blockStart: '2026-12-18T12:00:00.000Z', sharePercent: 20, unusual: null,
  });
  assert.equal(Object.hasOwn(before, 'participants'), false, 'never expose participant counts');

  // Rate limit on Weather votes: 12/hr per account (user 1 already cast 1 -> 11 more succeed, 13th returns 429).
  for (let k = 0; k < 11; k++) {
    assert.equal((await svc.req('POST', '/v1/weather', {
      token: tokens[1], body: { votes: [{ ...group, unusual: false }] }, now,
    })).status, 200);
  }
  assert.equal((await svc.req('POST', '/v1/weather', {
    token: tokens[1], body: { votes: [{ ...group, unusual: false }] }, now,
  })).status, 429);

  // User 0 leaves via POST /v1/leave -> removes league membership, promotes Beta to organizer & rank 1,
  // deletes user 0's weather vote, AND drops live participants to 24 (and yes votes to 4) -> not_enough!
  assert.equal((await svc.req('POST', '/v1/leave', { token: tokens[0], body: {}, now })).status, 200);
  assert.equal(svc.env.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes WHERE block = ?').get(weatherBlock(now)).n, 24);
  const afterWeather = await (await svc.req('GET', '/v1/weather?provider=codex&plan=plus&minutes=300', { now })).json();
  assert.deepEqual(afterWeather, { ...group, status: 'not_enough' });
  const afterLeague = await (await svc.req('GET', `/v1/leagues/${created.league.id}`, { token: tokens[1], now })).json();
  assert.deepEqual(afterLeague.members.map(m => [m.rank, m.alias, m.organizer, m.totalTokens]), [[1, 'Beta', true, 2000]]);

  // Leaving via POST /v1/leave/github also deletes weather votes and league memberships cleanly.
  assert.equal((await svc.req('POST', '/v1/leave/github', {
    body: { githubToken: 'gho_synthetic_w_user_00001' }, now,
  })).status, 200);
  assert.equal(svc.env.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes WHERE block = ?').get(weatherBlock(now)).n, 23);
  assert.equal(svc.count('league_members'), 0);
  assert.equal(svc.count('leagues'), 0);

  // Scheduled cleanup purges raw votes within 24 hours without publishing the sub-threshold block.
  await svc.sweep(now.getTime() + 23 * HOUR_MS);
  assert.equal(svc.count('weather_votes'), 0);
  assert.equal(svc.count('weather_blocks'), 0);
  assert.equal(TITLE, 'Self-reported');
});

test('OU-NFR-017/018 OU-BOARD-010: leaderboard and ownRank avoid double rankingQuery scan, cache public standings/CSS, and drop left/unlisted users immediately', async t => {
  const caches = mockCaches(t);
  const tokA = 'gho_synthetic_perf_alpha_001';
  const tokB = 'gho_synthetic_perf_beta_0002';
  const devA = makeDevice(201);
  const devB = makeDevice(202);
  const now = new Date('2026-12-20T12:00:00Z');
  const svc = makeService(t, {
    [tokA]: { id: 8101, login: 'perf-alpha' },
    [tokB]: { id: 8102, login: 'perf-beta' },
  });
  const a = (await svc.join(tokA, devA, { now })).body.token;
  const b = (await svc.join(tokB, devB, { now })).body.token;
  assert.equal((await svc.sync(a, devA, [validRow('2026-12-20', 4000), validRow('2026-12-19', 1000)], { now })).status, 200);
  assert.equal((await svc.sync(b, devB, [validRow('2026-12-20', 2500)], { now })).status, 200);
  // Seed monthly_days rows as well so the query planner sees both raw and folded tables populated.
  svc.env.DB.raw.prepare(
    `INSERT INTO monthly_days (user_id, month, total_tokens, estimated_value_micros, row_count, valued_count, active_days, last_active)
     SELECT id, '2025-09', 900, 1800, 1, 1, 1, '2025-09-20' FROM users`,
  ).run();

  // (a) GET /v1/leaderboard executes rankingQuery / days scan at most ONCE per request and sets PUBLIC_CACHE.
  const views = [
    ['/v1/leaderboard?period=30d&metric=tokens', [['perf-alpha', 5000], ['perf-beta', 2500]]],
    ['/v1/leaderboard?period=7d&metric=tokens', [['perf-alpha', 5000], ['perf-beta', 2500]]],
    ['/v1/leaderboard?period=all&metric=tokens', [['perf-alpha', 5900], ['perf-beta', 3400]]],
    ['/v1/leaderboard?period=30d&metric=value', [['perf-alpha', 1000], ['perf-beta', 500]]],
    ['/v1/leaderboard?period=all&metric=value', [['perf-alpha', 2800], ['perf-beta', 2300]]],
  ];
  const metricOf = (entry, url) => (url.includes('metric=value') ? entry.estimatedValueMicros : entry.totalTokens);

  caches.useDc(0);
  svc.env.DB.clear();
  const res1 = await svc.req('GET', views[0][0], { now });
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('cache-control'), 'public, max-age=60, s-maxage=300');
  const body1 = await res1.json();
  assert.deepEqual(body1.entries.map(e => [e.login, e.totalTokens]), views[0][1]);
  const boardDayScans = svc.env.DB.log.filter(e => /\bWITH\s+aggregates\b|\bFROM\s+days\b/i.test(e.sql));
  assert.ok(
    boardDayScans.length <= 1,
    `GET /v1/leaderboard must not execute rankingQuery / days scan twice per request (got ${boardDayScans.length})`,
  );
  for (const entry of boardDayScans) {
    assert.match(entry.plan.join('\n'), /\bdays_by_date\b/i, `bounded 30d leaderboard scan should use days_by_date:\n${entry.plan.join('\n')}`);
  }

  // Warm 7d, all, and value views on DC 0 and every view on a SECOND data centre cache (DC 1).
  for (const [url, expected] of views.slice(1)) {
    const r = await svc.req('GET', url, { now });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=60, s-maxage=300');
    const b = await r.json();
    assert.deepEqual(b.entries.map(e => [e.login, metricOf(e, url)]), expected, `DC 0 warm ${url}`);
  }
  await caches.drain();
  caches.useDc(1);
  for (const [url, expected] of views) {
    const r = await svc.req('GET', url, { now });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=60, s-maxage=300');
    const b = await r.json();
    assert.deepEqual(b.entries.map(e => [e.login, metricOf(e, url)]), expected, `DC 1 warm ${url}`);
  }
  await caches.drain();

  // (b) Repeat identical GET /v1/leaderboard serves from cache with at most ONE small indexed version-check read
  // (never any days, monthly_days, flags, or ranking query).
  for (const dc of [0, 1]) {
    caches.useDc(dc);
    svc.env.DB.clear();
    const res2 = await svc.req('GET', views[0][0], { now });
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('cache-control'), 'public, max-age=60, s-maxage=300');
    assert.deepEqual(await res2.json(), body1);
    assert.ok(
      svc.env.DB.log.length <= 1,
      `repeat GET /v1/leaderboard on DC ${dc} may run at most 1 indexed version check (got ${svc.env.DB.log.length} statements)`,
    );
    for (const stmt of svc.env.DB.log) {
      assert.equal(
        /\b(?:days|monthly_days|flags|aggregates|ranked)\b/i.test(stmt.sql),
        false,
        `repeat GET /v1/leaderboard on DC ${dc} must never query days or rankings:\n${stmt.sql}`,
      );
      assert.equal(
        /\bSCAN\b/i.test(stmt.plan.join('\n')),
        false,
        `version check on DC ${dc} must be indexed (no SCAN):\n${stmt.sql}\n${stmt.plan.join('\n')}`,
      );
    }
  }

  // GET /v1/me/rank also avoids double rankingQuery / days scan.
  svc.env.DB.clear();
  const ownRes = await svc.req('GET', '/v1/me/rank?period=30d&metric=tokens', { token: a, now });
  assert.equal(ownRes.status, 200);
  const ownDayScans = svc.env.DB.log.filter(e => /\bWITH\s+aggregates\b|\bFROM\s+days\b/i.test(e.sql));
  assert.ok(
    ownDayScans.length <= 1,
    `GET /v1/me/rank must not execute rankingQuery / days scan twice per request (got ${ownDayScans.length})`,
  );

  // (c) Static CSS assets carry public, max-age=... cache-control headers.
  for (const cssPath of ['/leaderboard.css', '/u/profile.css']) {
    const cssRes = await svc.req('GET', cssPath, { now });
    assert.equal(cssRes.status, 200);
    assert.match(
      cssRes.headers.get('cache-control') ?? '',
      /^public,\s*max-age=[1-9]\d*/,
      `${cssPath} must return public, max-age=... cache-control`,
    );
  }

  // OU-BOARD-010: Unlisting or leaving on DC 0 removes the user immediately on BOTH DC 0 and the
  // second warm cache instance (DC 1, where cache.delete never runs) across 30d, 7d, all, and value views.
  caches.useDc(0);
  assert.equal((await svc.req('POST', '/v1/listing', { token: b, body: { listed: false }, now })).status, 200);
  await caches.drain();
  for (const dc of [1, 0]) {
    caches.useDc(dc);
    for (const [url] of views) {
      const afterUnlist = await (await svc.req('GET', url, { now })).json();
      assert.deepEqual(
        afterUnlist.entries.map(e => e.login),
        ['perf-alpha'],
        `unlisted user must disappear immediately on DC ${dc} for ${url}`,
      );
    }
  }
  await caches.drain();

  caches.useDc(0);
  assert.equal((await svc.req('POST', '/v1/leave', { token: a, body: {}, now })).status, 200);
  await caches.drain();
  for (const dc of [1, 0]) {
    caches.useDc(dc);
    for (const [url] of views) {
      const afterLeave = await (await svc.req('GET', url, { now })).json();
      assert.deepEqual(afterLeave.entries, [], `left user must disappear immediately on DC ${dc} for ${url} (OU-BOARD-010)`);
    }
  }
});

test('OU-NFR-017/018: scheduled gates daily tasks to 00:xx UTC and identical POST /v1/sync performs zero row writes', async t => {
  const tok = 'gho_synthetic_cron_00001';
  const dev = makeDevice(211);
  const now = new Date('2026-12-20T13:00:00Z');
  const svc = makeService(t, { [tok]: { id: 8201, login: 'cron-user' } });
  const token = (await svc.join(tok, dev, { now })).body.token;
  const rows = [validRow('2026-12-19', 1200), validRow('2026-12-20', 800)];

  // First sync writes rows; identical repeat sync at a later timestamp must perform 0 row writes
  // to days/flags while STILL updating last_upload_at.
  const readLastUpload = () => svc.env.DB.raw.prepare('SELECT last_upload_at FROM users WHERE github_id = 8201').get()?.last_upload_at ?? null;
  assert.equal((await svc.sync(token, dev, rows, { now })).status, 200);
  assert.equal(readLastUpload(), now.toISOString());

  const later = new Date(now.getTime() + HOUR_MS);
  svc.env.DB.clear();
  assert.equal((await svc.sync(token, dev, rows, { now: later })).status, 200);
  const dayFlagChanges = svc.env.DB.log
    .filter(e => !/\bINTO\s+limits\b/i.test(e.sql) && !/\bUPDATE\s+users\b/i.test(e.sql))
    .reduce((sum, e) => sum + e.changes, 0);
  assert.equal(
    dayFlagChanges,
    0,
    `identical repeat POST /v1/sync must perform 0 row writes on days/flags (got ${dayFlagChanges})`,
  );
  assert.equal(
    readLastUpload(),
    later.toISOString(),
    'identical repeat POST /v1/sync at a later timestamp must still refresh last_upload_at',
  );

  // Outside 00:xx UTC (13:00Z): scheduled skips foldMonthlyDays and deleteIdleAccounts, keeps foldWeather and pruneLimits.
  svc.env.DB.clear();
  await svc.sweep(now.getTime());
  const hourlyLogs = [...svc.env.DB.log];
  assert.equal(hourlyLogs.some(e => /\bDELETE\s+FROM\s+limits\b/i.test(e.sql)), true, 'hourly sweep keeps pruneLimits');
  assert.equal(hourlyLogs.some(e => /\bweather_blocks\b|\bweather_votes\b/i.test(e.sql)), true, 'hourly sweep keeps foldWeather');
  assert.equal(
    hourlyLogs.some(e => /\bmonthly_days\b|\bDELETE\s+FROM\s+days\b/i.test(e.sql)),
    false,
    'scheduled outside 00:xx UTC must skip foldMonthlyDays',
  );
  assert.equal(
    hourlyLogs.some(e => /\bDELETE\s+FROM\s+users\b|\bSET\s+idle_since\b/i.test(e.sql)),
    false,
    'scheduled outside 00:xx UTC must skip deleteIdleAccounts',
  );

  // Inside 00:xx UTC (00:05Z): scheduled runs foldMonthlyDays and deleteIdleAccounts.
  svc.env.DB.clear();
  await svc.sweep(Date.UTC(2026, 11, 20, 0, 5, 0));
  const dailyLogs = [...svc.env.DB.log];
  assert.equal(dailyLogs.some(e => /\bmonthly_days\b/i.test(e.sql)), true, '00:xx UTC sweep runs foldMonthlyDays');
  assert.equal(dailyLogs.some(e => /\bDELETE\s+FROM\s+users\b/i.test(e.sql)), true, '00:xx UTC sweep runs deleteIdleAccounts');

  // OU-BOARD-017: an account uploading identical rows every 30 days survives past 12 months (13 * 30 = 390 days;
  // 2026-12-19 remains within validDate's 400-day window at day 390).
  let tickMs = now.getTime();
  for (let month = 1; month <= 13; month++) {
    tickMs += 30 * DAY_MS;
    const tickAt = new Date(tickMs);
    svc.env.DB.clear();
    assert.equal((await svc.sync(token, dev, rows, { now: tickAt })).status, 200, `30-day keepalive sync #${month}`);
    const repeatChanges = svc.env.DB.log
      .filter(e => !/\bINTO\s+limits\b/i.test(e.sql) && !/\bUPDATE\s+users\b/i.test(e.sql))
      .reduce((sum, e) => sum + e.changes, 0);
    assert.equal(repeatChanges, 0, `30-day identical sync #${month} must perform 0 row writes on days/flags`);
    assert.equal(readLastUpload(), tickAt.toISOString(), `30-day identical sync #${month} must refresh last_upload_at`);
    const nextMidnight = new Date(Date.UTC(tickAt.getUTCFullYear(), tickAt.getUTCMonth(), tickAt.getUTCDate() + 1, 0, 5, 0));
    await svc.sweep(nextMidnight.getTime());
    assert.equal(svc.count('users'), 1, `account must survive daily sweep after 30-day identical sync #${month}`);
  }
});

test('OU-INS-005 OU-INS-006: Community Weather accepts all 12 canonical providers and rejects unknown providers', async t => {
  // Note: website/leaderboard/src/worker.mjs:369 and crates/openusage-board/src/weather.rs:4 must share this allowlist.
  const now = new Date('2026-12-20T12:00:00Z');
  const init = {};
  for (let i = 0; i < 25; i++) {
    init[`gho_synthetic_wp_${String(i).padStart(5, '0')}`] = { id: 9000 + i, login: `wpuser${i}` };
  }
  const svc = makeService(t, init);
  const tokens = [];
  for (let i = 0; i < 25; i++) {
    const joined = await svc.join(`gho_synthetic_wp_${String(i).padStart(5, '0')}`, makeDevice(300 + i), { now });
    assert.equal(joined.status, 200);
    tokens.push(joined.body.token);
  }

  for (let i = 0; i < 25; i++) {
    const votes = WEATHER_PROVIDERS.map(provider => ({ provider, plan: 'pro', minutes: 300, unusual: i < 5 }));
    const res = await svc.req('POST', '/v1/weather', { token: tokens[i], body: { votes }, now });
    assert.equal(res.status, 200, `voter ${i} must accept all 12 providers`);
  }

  for (const provider of WEATHER_PROVIDERS) {
    const res = await svc.req('GET', `/v1/weather?provider=${provider}&plan=pro&minutes=300`, { now });
    assert.equal(res.status, 200, `GET /v1/weather must accept provider ${provider}`);
    assert.deepEqual(await res.json(), {
      provider, plan: 'pro', minutes: 300, status: 'reported', blockStart: '2026-12-20T12:00:00.000Z', sharePercent: 20, unusual: null,
    });
  }

  for (const badProvider of ['other', 'CODEX', 'unknown']) {
    const voteRes = await svc.req('POST', '/v1/weather', {
      token: tokens[0], body: { votes: [{ provider: badProvider, plan: 'pro', minutes: 300, unusual: true }] }, now,
    });
    assert.equal(voteRes.status, 400, `POST /v1/weather must reject provider=${badProvider}`);
    const readRes = await svc.req('GET', `/v1/weather?provider=${badProvider}&plan=pro&minutes=300`, { now });
    assert.equal(readRes.status, 400, `GET /v1/weather must reject provider=${badProvider}`);
  }
});
