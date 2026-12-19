import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { handle } from '../src/worker.mjs';
import { d1 } from './d1.mjs';

function service(t) {
  const env = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  t.after(() => env.DB.raw.close());
  const account = { id: 123, login: 'before' };
  const deviceId = '11111111-1111-4111-8111-111111111111';
  const deps = { fetchGitHubUser: async () => ({ ...account }) };
  let token;
  let now = new Date('2025-10-01T12:00:00Z');
  async function request(path, body, status = 200) {
    const headers = { 'cf-connecting-ip': '203.0.113.12' };
    if (token && path !== '/v1/join') headers.authorization = 'Bearer ' + token;
    const result = await handle(new Request('https://board.invalid' + path, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    }), env, deps, now);
    assert.equal(result.status, status, path);
    return result;
  }
  return {
    request,
    async join(login) {
      account.login = login;
      token = (await (await request('/v1/join', { deviceId, githubToken: 'gho_synthetic_token_alpha_0001' })).json()).token;
    },
    async upload(date, total) {
      const rows = [{ date, tool: 'claude', model: 'synthetic', totalTokens: total, estimatedValueMicros: total * 2 }];
      assert.equal((await (await request('/v1/sync', { deviceId, rows })).json()).accepted, 1);
    },
    async totals() {
      const result = await (await request('/v1/leaderboard?period=all')).json();
      return result.entries.map(row => [row.login, row.totalTokens, row.estimatedValueMicros]);
    },
    setDate(day) { now = new Date(day + 'T12:00:00Z'); },
    sweep: () => worker.scheduled({ scheduledTime: now.getTime() }, env),
    count: table => env.DB.raw.prepare('SELECT count(*) AS n FROM ' + table).get().n,
  };
}

test('AT-124 daily history folds once and preserves all-time tokens and estimates', async t => {
  const rank = service(t);
  await rank.join('active');
  await rank.upload('2025-10-01', 123);
  rank.setDate('2026-09-10');
  await rank.upload('2026-09-10', 456);
  await rank.sweep();
  assert.equal(rank.count('days'), 2);
  assert.deepEqual(await rank.totals(), [['active', 579, 1158]]);
  rank.setDate('2026-12-19');
  await rank.sweep();
  await rank.sweep();
  assert.equal(rank.count('days'), 1);
  assert.equal(rank.count('monthly_days'), 1);
  assert.deepEqual(await rank.totals(), [['active', 579, 1158]]);
});

test('AT-132 a new login for the same GitHub ID keeps published history and removes the old URL', async t => {
  const rank = service(t);
  await rank.join('before');
  await rank.upload('2025-10-01', 123);
  await rank.request('/v1/profile', { public: true });
  await rank.request('/u/before');
  await rank.join('after');
  assert.deepEqual(await rank.totals(), [['after', 123, 246]]);
  await rank.request('/u/before', undefined, 404);
  await rank.request('/u/after');
});

test('AT-123 AT-133 full departure erases membership, votes, public page and access', async t => {
  const rank = service(t);
  await rank.join('before');
  await rank.request('/v1/profile', { public: true });
  await rank.request('/v1/leagues', { name: 'Night owls', alias: 'Al' });
  await rank.request('/v1/weather', { votes: [{ provider: 'codex', plan: 'plus', minutes: 300, unusual: false }] });
  assert.equal(rank.count('league_members'), 1);
  assert.equal(rank.count('weather_votes'), 1);
  await rank.request('/v1/leave', {});
  assert.equal(rank.count('league_members'), 0);
  assert.equal(rank.count('weather_votes'), 0);
  await rank.request('/u/before', undefined, 404);
  await rank.request('/v1/me/rank', undefined, 401);
});
