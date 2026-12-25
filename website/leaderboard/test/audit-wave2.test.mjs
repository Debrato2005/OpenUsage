import assert from 'node:assert/strict';
import test from 'node:test';
import { foldMonthlyDays, handle } from '../src/worker.mjs';
import { d1 } from './d1.mjs';

const now = new Date('2026-12-23T12:00:00Z');
const deviceId = '00000000-0000-4000-8000-000000000101';
const login = 'synthetic-fold';
const row = (date, totalTokens, estimatedValueMicros = 0, tool = 'claude') =>
  ({ date, tool, model: 'synthetic', totalTokens, estimatedValueMicros });

async function participant(db = d1(), at = now) {
  const env = { DB: db, JOIN_LIMITER: { async limit() { return { success: true }; } } };
  const github = { async fetchGitHubUser() { return { id: 101, login }; } };
  const headers = { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' };
  const request = (path, body, clock = at) => handle(new Request('https://board.test' + path, {
    headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  }), env, github, clock);
  async function ok(...args) {
    const response = await request(...args);
    assert.equal(response.status, 200, args[0]);
    return response;
  }
  const joined = await ok('/v1/join', { githubToken: 'gho_synthetic_token_1234567890', deviceId, listed: true });
  headers.authorization = 'Bearer ' + (await joined.json()).token;
  return {
    request, ok,
    sync: (rows, clock) => ok('/v1/sync', { deviceId, rows }, clock),
    league: async () => (await (await ok('/v1/leagues', { name: 'Parity', alias: 'Tester' })).json()).league.id,
    async profile() {
      await ok('/v1/profile', { public: true });
      return (await ok('/u/' + login)).text();
    },
  };
}

for (const [first, late, expected, reversed] of [[null, 5000, null], [5000, null, null], [5000, 300, 5300], [100, 200, 300, true]]) {
  test(`CDR-01: fold across midnight retains estimates ${first} + ${late}`, async () => {
    let interrupt;
    const db = d1({ async beforeBatch() {
      const hook = interrupt;
      interrupt = undefined;
      await hook?.();
    } });
    const user = await participant(db, new Date('2026-11-15T12:00:00Z'));
    const month = () => db.raw.prepare("SELECT * FROM monthly_days WHERE month = '2025-10'").get();
    await user.sync([row(reversed ? '2025-10-31' : '2025-10-15', 3000, first)]);
    // The second request has passed the 400-day check when the midnight job commits.
    interrupt = async () => {
      await foldMonthlyDays(db, new Date('2026-12-06T00:00:00Z'));
      assert.equal(month().total_tokens, 3000);
    };
    await user.sync([row(reversed ? '2025-10-15' : '2025-10-31', 100, late)], new Date(reversed ? '2026-11-18T23:59:59Z' : '2026-12-05T23:59:59Z'));
    await foldMonthlyDays(db, new Date('2026-12-07T00:00:00Z'));
    const m = month();
    assert.deepEqual([m.total_tokens, m.estimated_value_micros, m.row_count, m.valued_count, m.active_days, m.last_active],
      [3100, expected, 2, expected === null ? 1 : 2, 2, '2025-10-31']);
  });
}

async function checkAllTime(user, clock, entry) {
  for (const metric of ['tokens', 'value']) {
    const query = '?period=all&metric=' + metric;
    const board = await (await user.ok('/v1/leaderboard' + query, undefined, clock)).json();
    const own = await (await user.ok('/v1/me/rank' + query, undefined, clock)).json();
    assert.deepEqual(board.entries, entry ? [entry] : []);
    assert.deepEqual(own.entry, entry);
    assert.equal(own.totalParticipants, entry ? 1 : 0);
  }
}

const boundary = '2025-10-31';
for (const [scenario, first, late, expected] of [
  ['identical replay', 3000, row(boundary, 3000, 5000), [3000, 5000, 1]],
  ['replacement', 3000, row(boundary, 4000, 7000), [4000, 7000, 1]],
  ['second tool', 3000, row(boundary, 100, 300, 'codex'), [3100, 5300, 2]],
  ['combined daily cap', 1_500_000_000, row(boundary, 1_500_000_000, 300, 'codex'), null],
]) {
  test('CDR-01: same date across midnight fold, ' + scenario, async () => {
    let interrupt;
    const db = d1({ async beforeBatch() {
      const hook = interrupt;
      interrupt = undefined;
      await hook?.();
    } });
    const user = await participant(db, new Date('2026-11-15T12:00:00Z'));
    const month = () => db.raw.prepare("SELECT * FROM monthly_days WHERE month = '2025-10'").get();
    await user.sync([row(boundary, first, 5000)]);
    interrupt = async () => {
      await foldMonthlyDays(db, new Date('2026-12-06T00:00:00Z'));
      assert.equal(month().total_tokens, first);
    };
    await user.sync([late], new Date('2026-12-05T23:59:59Z'));
    assert.equal(interrupt, undefined);
    const entry = expected && { rank: 1, login, totalTokens: expected[0], estimatedValueMicros: expected[1],
      activeDays: 1, lastActive: boundary };
    if (!expected) {
      assert.equal(db.raw.prepare('SELECT cleared FROM flags WHERE date = ?').get(boundary)?.cleared, 0);
    }
    await checkAllTime(user, new Date('2026-12-06T00:01:00Z'), entry);
    const next = new Date('2026-12-07T00:00:00Z');
    await foldMonthlyDays(db, next);
    await checkAllTime(user, next, entry);
    if (expected) {
      const m = month();
      assert.deepEqual([m.total_tokens, m.estimated_value_micros, m.row_count, m.valued_count, m.active_days, m.last_active],
        [...expected, expected[2], 1, boundary]);
    }
  });
}

for (const positive of [false, true]) {
  test('INV-08: legacy zero-only month ' + (positive ? 'beside a positive month' : 'alone'), async () => {
    const db = d1();
    const user = await participant(db);
    db.raw.exec(`INSERT INTO monthly_days (user_id, month, total_tokens, estimated_value_micros, row_count, valued_count, active_days, last_active)
      SELECT id, '2025-01', 0, 0, 1, 1, 1, '2025-01-08' FROM users`);
    if (positive) {
      await user.sync([row('2026-12-22', 12, 100)]);
      await foldMonthlyDays(db, new Date('2028-03-01T00:00:00Z'));
    }
    await checkAllTime(user, new Date('2028-03-02T00:00:00Z'), positive
      ? { rank: 1, login, totalTokens: 12, estimatedValueMicros: 100, activeDays: 1, lastActive: '2026-12-22' }
      : null);
  });
}

const mixed = [row('2026-12-21', 0), row('2026-12-22', 12), row('2026-12-22', 3, 0, 'codex')];
for (const rows of [mixed.slice(0, 1), mixed]) {
  test(`INV-08: public and own Rank agree with league tiles for ${rows.length} rows`, async () => {
    const user = await participant();
    await user.sync(rows);
    const league = await (await user.ok('/v1/leagues/' + await user.league())).json();
    const days = league.members[0].activeDays;
    assert.equal(days, rows.length === 1 ? 0 : 1);
    const board = await (await user.ok('/v1/leaderboard?period=7d')).json();
    const own = await (await user.ok('/v1/me/rank?period=7d')).json();
    if (days === 0) {
      assert.deepEqual([board.entries, own.entry], [[], null]);
    } else {
      assert.deepEqual([board.entries[0].activeDays, own.entry.activeDays], [days, days]);
    }
  });
}

test('INV-08: folded history and all-time Rank count distinct positive days', async () => {
  const db = d1();
  const user = await participant(db);
  await user.sync(mixed);
  const later = new Date('2028-03-01T00:00:00Z');
  await foldMonthlyDays(db, later);
  const month = db.raw.prepare('SELECT * FROM monthly_days').get();
  const board = await (await user.ok('/v1/leaderboard?period=all', undefined, later)).json();
  assert.deepEqual([month.row_count, month.total_tokens, month.active_days, board.entries[0].activeDays], [3, 15, 1, 1]);
});

for (const [rows, count] of [[mixed.slice(0, 1), '0'], [mixed, '1']]) {
  test(`INV-08: profile keeps measured zero with ${count} active days`, async () => {
    const user = await participant();
    await user.sync(rows);
    const html = await user.profile();
    assert.match(html, /id="day-2026-12-21"[^]*?<td class="value">0<\/td>/);
    assert.equal(html.match(/<dt>Active days<\/dt><dd>(\d+)<\/dd>/)?.[1], count);
  });
}

test('F-03: an impossible league week is a client error', async () => {
  const user = await participant();
  const path = '/v1/leagues/' + await user.league() + '?week=';
  await user.ok(path + '2026-12-21');
  const response = await user.request(path + '2026-99-99');
  assert.deepEqual([response.status, await response.json()], [400, { error: 'invalid_request' }]);
});

for (const tools of [['claude', 'codex'], ['claude', 'codex', 'gemini']]) {
  test(`F-05: ${tools.length} positive tools fit in the 28 keys of a peak day`, async () => {
    const user = await participant();
    await user.sync(tools.map((tool, i) => row('2026-12-22', i ? 1 : 10000, 0, tool)));
    const figure = (await user.profile()).match(/<figure class="board">([^]*?)<\/figure>/)[1];
    const colors = tag => new Set([...figure.matchAll(new RegExp('<' + tag + ' [^>]*class="(t\\d+)"', 'g'))].map(m => m[1]));
    assert.equal(colors('li').size, tools.length);
    assert.equal(figure.match(/<rect /g).length, 28);
    assert.deepEqual(colors('rect'), colors('li'));
  });
}
