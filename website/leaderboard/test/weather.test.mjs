// Community Capacity Weather (WB-29, SC-041) against SQLite through the D1 stand-in. No network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { foldWeather, handle, weatherBlock } from '../src/worker.mjs';
import { d1 } from './d1.mjs';

const NOW = new Date('2026-12-17T13:30:00Z'); // Block 12:00 to 15:00 UTC.
const HOUR = 3600_000;
const env = () => ({ DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } });
const accounts = new Map();
const deps = { fetchGitHubUser: async token => accounts.get(token) ?? null };
const group = { provider: 'codex', plan: 'plus', minutes: 300 };

async function people(e, count, from = 0) {
  const tokens = [];
  for (let i = from; i < from + count; i++) {
    const github = `gho_synthetic_weather_${String(i).padStart(6, '0')}`;
    accounts.set(github, { id: 5000 + i, login: `w${i}` });
    const deviceId = `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;
    const reply = await handle(new Request('https://board.example/v1/join', { method: 'POST', body: JSON.stringify({ githubToken: github, deviceId }), headers: { 'cf-connecting-ip': '203.0.113.9' } }), e, deps, NOW);
    assert.equal(reply.status, 200);
    tokens.push((await reply.json()).token);
  }
  return tokens;
}
const vote = (e, token, votes, now = NOW) => handle(new Request('https://board.example/v1/weather', {
  method: 'POST', body: JSON.stringify({ votes }), headers: { authorization: `Bearer ${token}` },
}), e, deps, now);
async function read(e, now = NOW, query = group) {
  const reply = await handle(new Request(`https://board.example/v1/weather?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`), e, deps, now);
  return { status: reply.status, body: await reply.json() };
}
async function ballot(e, tokens, yes, now = NOW) {
  for (const [i, token] of tokens.entries()) assert.equal((await vote(e, token, [{ ...group, unusual: i < yes }], now)).status, 200);
}

test('a share appears only with 25 people and 5 in each answer, rounded to 5%', async () => {
  const e = env();
  const tokens = await people(e, 25);
  await ballot(e, tokens.slice(0, 24), 6);
  assert.deepEqual((await read(e)).body, { ...group, status: 'not_enough' }, '24 people');
  await ballot(e, tokens, 4);
  assert.equal((await read(e)).body.status, 'not_enough', '4 said yes');
  await ballot(e, tokens, 21);
  assert.equal((await read(e)).body.status, 'not_enough', '4 said no');
  await ballot(e, tokens, 9);
  assert.deepEqual((await read(e)).body, { ...group, status: 'reported', blockStart: '2026-12-17T12:00:00.000Z', sharePercent: 35, unusual: null });
  // Another plan or window is another group.
  assert.equal((await read(e, NOW, { ...group, plan: 'pro' })).body.status, 'not_enough');
  assert.equal((await read(e, NOW, { ...group, minutes: 10080 })).body.status, 'not_enough');
});

test('one vote per account, group and block; a repeat replaces it', async () => {
  const e = env();
  const [token] = await people(e, 1, 100);
  await vote(e, token, [{ ...group, unusual: true }]);
  await vote(e, token, [{ ...group, unusual: false }]);
  const rows = e.DB.raw.prepare('SELECT unusual FROM weather_votes').all();
  assert.deepEqual(rows.map(r => r.unusual), [0]);
  // A second device of the same person still counts once.
  const reply = await handle(new Request('https://board.example/v1/join', { method: 'POST', body: JSON.stringify({ githubToken: 'gho_synthetic_weather_000100', deviceId: '99999999-1111-4111-8111-111111111111' }), headers: { 'cf-connecting-ip': '203.0.113.9' } }), e, deps, NOW);
  await vote(e, (await reply.json()).token, [{ ...group, unusual: true }]);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes').get().n, 1);
  // A new block takes a new vote.
  await vote(e, token, [{ ...group, unusual: true }], new Date(NOW.getTime() + 3 * HOUR));
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes').get().n, 2);
});

test('votes carry only a group and a yes or no, and need a joined device', async () => {
  const e = env();
  const [token] = await people(e, 1, 200);
  for (const votes of [[], [{ ...group }], [{ ...group, unusual: 'yes' }], [{ ...group, unusual: true, remaining: 40 }],
    [{ ...group, provider: 'other', unusual: true }], [{ ...group, plan: 'Plus', unusual: true }], [{ ...group, minutes: 0, unusual: true }],
    [{ ...group, unusual: true }, { ...group, unusual: false }]]) {
    assert.equal((await vote(e, token, votes)).status, 400, JSON.stringify(votes));
  }
  assert.equal((await vote(e, 'f'.repeat(64), [{ ...group, unusual: true }])).status, 401);
  assert.equal((await read(e, NOW, { ...group, extra: 1 })).status, 400);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes').get().n, 0);
});

test('raw votes are gone within 24 hours; only publishable totals stay', async () => {
  const e = env();
  const tokens = await people(e, 30, 300);
  await ballot(e, tokens, 10);
  const small = await people(e, 3, 400);
  await ballot(e, small, 1, new Date(NOW.getTime() + 3 * HOUR));
  // The previous block shows while the current one fills.
  const next = new Date(NOW.getTime() + 3.5 * HOUR);
  assert.equal((await read(e, next)).body.sharePercent, 35);
  await worker.scheduled({ scheduledTime: next.getTime() }, e);
  assert.deepEqual(e.DB.raw.prepare('SELECT block, participants, unusual FROM weather_blocks').all().map(r => ({ ...r })),
    [{ block: weatherBlock(NOW), participants: 30, unusual: 10 }]);
  for (let hours = 4; hours <= 23; hours++) await foldWeather(e.DB, new Date(NOW.getTime() + hours * HOUR));
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes WHERE block = ?').get(weatherBlock(NOW)).n, 0, 'deleted 22 hours after the block began');
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_blocks').get().n, 1, 'the 3-person block left no total');
  // Leaving removes a person's remaining votes.
  const [late] = await people(e, 1, 500);
  await vote(e, late, [{ ...group, unusual: true }]);
  await handle(new Request('https://board.example/v1/leave', { method: 'POST', headers: { authorization: `Bearer ${late}` } }), e, deps, NOW);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM weather_votes WHERE block = ?').get(weatherBlock(NOW)).n, 0);
});

test('after four weeks, unusual only when the share is 20 points over the usual for that hour of the week', async () => {
  const e = env();
  const block = weatherBlock(NOW);
  for (const [weeks, yes] of [[1, 8], [2, 7], [3, 9], [4, 8]]) {
    e.DB.raw.prepare('INSERT INTO weather_blocks VALUES (?, ?, 40, ?)').run('codex|plus|300', block - weeks * 56, yes);
  }
  // A busy afternoon on a different day of the week does not count.
  e.DB.raw.prepare('INSERT INTO weather_blocks VALUES (?, ?, 40, 30)').run('codex|plus|300', block - 3);
  const tokens = await people(e, 40, 600);
  await ballot(e, tokens, 16); // 40%, usual 20%.
  assert.deepEqual((await read(e)).body, { ...group, status: 'reported', blockStart: '2026-12-17T12:00:00.000Z', sharePercent: 40, unusual: true });
  await ballot(e, tokens, 14); // 35%: only 15 points over.
  assert.equal((await read(e)).body.unusual, false);
});
