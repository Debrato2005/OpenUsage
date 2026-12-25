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
