// AT-124 / OU-BOARD-017. Exercise the HTTP contract and the actual scheduled handler.
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { handle } from '../src/worker.mjs';
import { d1 } from './d1.mjs';

const start = Date.UTC(2025, 10, 8, 0, 5);
const anniversary = Date.UTC(2026, 10, 8, 0, 5);
const day = 86_400_000;

function rank(t) {
  const env = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  t.after(() => env.DB.raw.close());
  const deps = { fetchGitHubUser: async key => ({ id: Number(key.at(-1)), login: 'user' + key.at(-1) }) };
  async function post(action, body, when, token) {
    const headers = { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.12' };
    if (token) headers.authorization = 'Bearer ' + token;
    return handle(new Request('https://rank.invalid/v1/' + action, {
      method: 'POST', headers, body: JSON.stringify(body),
    }), env, deps, new Date(when));
  }
  async function join(n) {
    const deviceId = '11111111-1111-4111-8111-11111111111' + n;
    const result = await post('join', { deviceId, githubToken: 'gho_synthetic_token_user_000' + n }, start);
    assert.equal(result.status, 200);
    const { token } = await result.json();
    return (when, rows) => post('sync', { deviceId, rows }, when, token);
  }
  return { join, sweep: scheduledTime => worker.scheduled({ scheduledTime }, env),
    users: () => env.DB.raw.prepare('SELECT login FROM users ORDER BY login').all().map(r => r.login) };
}

function row(when, model) {
  return { date: new Date(when).toISOString().slice(0, 10), tool: 'codex', model,
    totalTokens: 20, inputTokens: 10, outputTokens: 7, cacheReadTokens: 2,
    cacheWriteTokens: 1, estimatedValueMicros: 100 };
}

test('AT-124 Rank removes only accounts with twelve months without a successful upload', async t => {
  const { join, sweep, users } = rank(t);
  const idle = await join(1);
  const active = await join(2);
  for (const upload of [idle, active]) assert.equal((await upload(start, [row(start, 'model')])).status, 200);
  const recent = anniversary - day;
  assert.equal((await active(recent, [row(recent, 'model')])).status, 200);
  assert.equal((await idle(recent, [{ ...row(recent, 'model'), totalTokens: -1 }])).status, 400);
  await sweep(anniversary - 1);
  assert.deepEqual(users(), ['user1', 'user2']);
  await sweep(anniversary + day);
  assert.deepEqual(users(), ['user2']);
  assert.equal((await idle(anniversary + day, [row(anniversary, 'model')])).status, 401);
  assert.equal((await active(anniversary + day, [row(anniversary, 'model')])).status, 200);
});

test('AT-124 Rank accepts the same 400 complete rows required of the desktop client', async t => {
  const upload = await rank(t).join(1);
  const when = Date.UTC(2026, 11, 18);
  const response = await upload(when + day, Array.from({ length: 400 }, (_, i) => row(when, 'model-' + i)));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, 400);
});
