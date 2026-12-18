// The WB-28 journey against the real Worker and SQLite: invite, decline, join, compare, remove,
// replay an expired invitation and attempt a cross-group read. GitHub is a stub. No network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { handle } from '../src/worker.mjs';
import { rankMembers, weekStart } from '../src/leagues.mjs';
import { d1 } from './d1.mjs';

// Thursday. The UTC week runs from Monday 2026-12-14 to Sunday 2026-12-20.
const NOW = new Date('2026-12-17T12:00:00Z');
const people = {
  alpha: { id: 101, login: 'alpha' }, beta: { id: 202, login: 'beta' }, gamma: { id: 303, login: 'gamma' }, delta: { id: 404, login: 'delta' },
};
const githubToken = name => `gho_synthetic_${name}_token_000000`;
const deps = { fetchGitHubUser: async token => Object.entries(people).find(([name]) => githubToken(name) === token)?.[1] ?? null };
const device = n => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const env = () => ({ DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } });
const request = (method, path, token, body) => new Request(`https://board.example${path}`, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) },
});
async function call(e, method, path, token, body, now = NOW) {
  const response = await handle(request(method, path, token, body), e, deps, now);
  return { status: response.status, body: await response.json() };
}
async function join(e, name, n, extra = {}) {
  const reply = await call(e, 'POST', '/v1/join', null, { githubToken: githubToken(name), deviceId: device(n), ...extra });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body.token;
}
const row = (date, total, value = 1000) => ({ date, tool: 'claude', model: 'claude-sonnet-4-5', totalTokens: total, estimatedValueMicros: value });
async function sync(e, token, n, rows, now = NOW) {
  const reply = await call(e, 'POST', '/v1/sync', token, { deviceId: device(n), rows }, now);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
}
const league = (e, token, id, query = '', now = NOW) => call(e, 'GET', `/v1/leagues/${id}${query}`, token, undefined, now);

test('a week weekStart is the UTC Monday', () => {
  assert.equal(weekStart(new Date('2026-12-14T00:00:00Z')), '2026-12-14');
  assert.equal(weekStart(new Date('2026-12-20T23:59:59Z')), '2026-12-14');
  assert.equal(weekStart(new Date('2026-12-21T00:00:00Z')), '2026-12-21');
  assert.equal(weekStart(NOW), '2026-12-14');
});

test('friends compare one week in a private league without going public', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  // Beta joins for leagues only. Beta never appears on public Rank.
  const beta = await join(e, 'beta', 2, { listed: false });
  const gamma = await join(e, 'gamma', 3, { listed: false });
  await sync(e, alpha, 1, [row('2026-12-14', 500), row('2026-12-15', 300), row('2026-12-10', 9999)]);
  await sync(e, beta, 2, [row('2026-12-16', 900, null), row('2026-12-17', 0)]);

  const created = await call(e, 'POST', '/v1/leagues', alpha, { name: 'Night owls', alias: 'Al' });
  assert.equal(created.status, 200);
  const id = created.body.league.id;
  assert.match(id, /^[0-9a-f]{24}$/);

  // Only the organizer invites.
  const invite = await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {});
  assert.equal(invite.status, 200);
  assert.equal(invite.body.expiresAt, '2026-12-18T12:00:00.000Z');

  // The invited person sees the audience and the exact fields before sharing.
  const preview = await call(e, 'POST', '/v1/invites/preview', beta, { code: invite.body.code });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.roster, ['Al']);
  assert.deepEqual(preview.body.week, { start: '2026-12-14', end: '2026-12-20' });
  assert.deepEqual(preview.body.shared, ['totalTokens', 'estimatedValueMicros', 'activeDays', 'tiles']);
  assert.equal(JSON.stringify(preview.body).includes('alpha'), false, 'no login in a league');

  // Before acceptance the league does not exist for beta.
  assert.equal((await league(e, beta, id)).status, 404);
  const accepted = await call(e, 'POST', '/v1/invites/accept', beta, { code: invite.body.code, alias: 'Bee' });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));

  // One invitation, one redemption.
  assert.equal((await call(e, 'POST', '/v1/invites/accept', gamma, { code: invite.body.code, alias: 'Gam' })).body.error, 'invite_unavailable');

  // Gamma declines a fresh invitation. The code is spent and nothing is shared.
  const second = await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {});
  assert.deepEqual((await call(e, 'POST', '/v1/invites/decline', gamma, { code: second.body.code })).body, { declined: true });
  assert.equal((await call(e, 'POST', '/v1/invites/accept', gamma, { code: second.body.code, alias: 'Gam' })).body.error, 'invite_unavailable');

  const standings = await league(e, alpha, id);
  assert.equal(standings.status, 200);
  assert.equal(standings.body.title, 'Self-reported');
  assert.deepEqual(standings.body.week, { start: '2026-12-14', end: '2026-12-20' });
  assert.deepEqual(standings.body.members, [
    // Active days match tiles: the 0-token day on 2026-12-17 does not count.
    { rank: 1, alias: 'Bee', organizer: false, you: false, totalTokens: 900, estimatedValueMicros: null, activeDays: 1, tiles: ['2026-12-16'] },
    { rank: 2, alias: 'Al', organizer: true, you: true, totalTokens: 800, estimatedValueMicros: 2000, activeDays: 2, tiles: ['2026-12-14', '2026-12-15'] },
  ]);
  assert.equal(JSON.stringify(standings.body).match(/alpha|beta/), null, 'no login in a league');
  // Both members read the same numbers.
  const fromBeta = await league(e, beta, id);
  assert.deepEqual(fromBeta.body.members.map(({ you, ...m }) => m), standings.body.members.map(({ you, ...m }) => m));

  // A repeated sync replaces the day. Still one tile for that day.
  await sync(e, beta, 2, [row('2026-12-16', 950, null)]);
  await sync(e, beta, 2, [row('2026-12-16', 950, null)]);
  const after = await league(e, alpha, id);
  assert.deepEqual(after.body.members[0].tiles, ['2026-12-16']);
  assert.equal(after.body.members[0].totalTokens, 950);

  // Public Rank shows only alpha, who joined Rank. Beta stays off it.
  const board = await call(e, 'GET', '/v1/leaderboard?period=7d&metric=tokens');
  assert.deepEqual(board.body.entries.map(entry => entry.login), ['alpha']);
  assert.equal((await call(e, 'GET', '/v1/me/rank?period=7d', beta)).body.entry, null);
  assert.deepEqual((await call(e, 'GET', '/v1/listing', beta)).body, { listed: false, profilePublic: false });
  // A later Rank-style join of the same account keeps its choice.
  const rejoined = await join(e, 'beta', 2);
  assert.deepEqual((await call(e, 'GET', '/v1/listing', rejoined)).body, { listed: false, profilePublic: false });
  assert.equal((await call(e, 'GET', '/v1/listing', beta)).status, 401);
  // Listing later is a separate, explicit choice.
  assert.deepEqual((await call(e, 'POST', '/v1/listing', rejoined, { listed: true })).body, { listed: true });
  assert.deepEqual((await call(e, 'GET', '/v1/leaderboard?period=7d&metric=tokens')).body.entries.map(entry => entry.login), ['beta', 'alpha']);
});

test('a cross-group read, a stranger and a stale token all fail closed', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  const beta = await join(e, 'beta', 2);
  const own = (await call(e, 'POST', '/v1/leagues', alpha, { name: 'Alpha club', alias: 'A' })).body.league.id;
  const other = (await call(e, 'POST', '/v1/leagues', beta, { name: 'Beta club', alias: 'B' })).body.league.id;
  // Not a member: the same reply as an unknown league.
  assert.deepEqual(await league(e, alpha, other), { status: 404, body: { error: 'not_found' } });
  assert.deepEqual(await league(e, alpha, 'f'.repeat(24)), { status: 404, body: { error: 'not_found' } });
  assert.equal((await call(e, 'POST', `/v1/leagues/${other}/invites`, alpha, {})).status, 404);
  assert.equal((await call(e, 'POST', `/v1/leagues/${other}/block`, alpha, { alias: 'B' })).status, 404);
  assert.equal((await call(e, 'POST', `/v1/leagues/${other}/report`, alpha, { alias: 'B', reason: 'spam' })).status, 404);
  assert.equal((await league(e, null, own)).status, 401);
  // Leaving the service revokes the token at once, and the league ends with its only member.
  assert.deepEqual((await call(e, 'POST', '/v1/leave', alpha)).body, { left: true });
  assert.equal((await league(e, alpha, own)).status, 401);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM leagues').get().n, 1);
});

test('an expired invitation cannot be replayed, and the organizer limits hold', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  const beta = await join(e, 'beta', 2);
  const id = (await call(e, 'POST', '/v1/leagues', alpha, { name: 'Club', alias: 'A' })).body.league.id;
  const invite = await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {});
  const later = new Date(NOW.getTime() + 24 * 3600_000 + 1);
  assert.equal((await call(e, 'POST', '/v1/invites/preview', beta, { code: invite.body.code }, later)).body.error, 'invite_unavailable');
  assert.equal((await call(e, 'POST', '/v1/invites/accept', beta, { code: invite.body.code, alias: 'B' }, later)).body.error, 'invite_unavailable');
  // A member who is not the organizer cannot invite.
  const fresh = await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {});
  assert.equal((await call(e, 'POST', '/v1/invites/accept', beta, { code: fresh.body.code, alias: 'B' })).status, 200);
  assert.deepEqual(await call(e, 'POST', `/v1/leagues/${id}/invites`, beta, {}), { status: 403, body: { error: 'organizer_only' } });
  // Twenty invitations a day per organizer.
  for (let n = 2; n < 20; n++) assert.equal((await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {})).status, 200);
  assert.deepEqual(await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {}), { status: 429, body: { error: 'rate_limited' } });
  // The hourly cleanup removes expired codes.
  await worker.scheduled({ scheduledTime: new Date(NOW.getTime() + 3 * 86_400_000).getTime() }, e);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM league_invites').get().n, 0);
});

test('a league holds at most 32 members and an alias is unique within it', async () => {
  const e = env();
  const organizer = await join(e, 'alpha', 1);
  const id = (await call(e, 'POST', '/v1/leagues', organizer, { name: 'Big', alias: 'Owner' })).body.league.id;
  for (let n = 2; n <= 32; n++) e.DB.raw.prepare(`INSERT INTO users (id, github_id, login, created_at) VALUES (?, ?, ?, '2026-12-01')`).run(1000 + n, 5000 + n, `m${n}`);
  for (let n = 2; n <= 32; n++) e.DB.raw.prepare(`INSERT INTO league_members (league_id, user_id, alias, joined_at) SELECT id, ?, ?, '2026-12-01' FROM leagues`).run(1000 + n, `M${n}`);
  const beta = await join(e, 'beta', 2);
  const code = (await call(e, 'POST', `/v1/leagues/${id}/invites`, organizer, {})).body.code;
  assert.equal((await call(e, 'POST', '/v1/invites/preview', beta, { code })).body.full, true);
  assert.deepEqual(await call(e, 'POST', '/v1/invites/accept', beta, { code, alias: 'B' }), { status: 409, body: { error: 'league_full' } });
  e.DB.raw.prepare(`DELETE FROM league_members WHERE alias = 'M32'`).run();
  assert.deepEqual(await call(e, 'POST', '/v1/invites/accept', beta, { code, alias: 'M2' }), { status: 409, body: { error: 'alias_taken' } });
  assert.equal((await call(e, 'POST', '/v1/invites/accept', beta, { code, alias: 'B' })).status, 200);
  assert.equal((await league(e, beta, id)).body.members.length, 32);
});

test('removal, block, report and departure take effect on the next read', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  const beta = await join(e, 'beta', 2, { listed: false });
  const gamma = await join(e, 'gamma', 3, { listed: false });
  await sync(e, beta, 2, [row('2026-12-15', 40)]);
  const id = (await call(e, 'POST', '/v1/leagues', alpha, { name: 'Club', alias: 'A' })).body.league.id;
  for (const [token, alias] of [[beta, 'B'], [gamma, 'G']]) {
    const code = (await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {})).body.code;
    assert.equal((await call(e, 'POST', '/v1/invites/accept', token, { code, alias })).status, 200);
  }
  // A member without data has no rank and no invented zero.
  const start = (await league(e, gamma, id)).body.members;
  assert.deepEqual(start.map(m => [m.alias, m.rank, m.totalTokens]), [['B', 1, 40], ['A', null, null], ['G', null, null]]);

  // A block hides both people from each other, and not from anyone else.
  assert.deepEqual((await call(e, 'POST', `/v1/leagues/${id}/block`, gamma, { alias: 'B' })).body, { blocked: true });
  assert.deepEqual((await league(e, gamma, id)).body.members.map(m => m.alias), ['A', 'G']);
  assert.deepEqual((await league(e, beta, id)).body.members.map(m => m.alias), ['B', 'A']);
  assert.equal((await league(e, alpha, id)).body.members.length, 3);

  // A report keeps a fixed reason and no free text.
  assert.deepEqual((await call(e, 'POST', `/v1/leagues/${id}/report`, alpha, { alias: 'B', reason: 'implausible' })).body, { reported: true });
  assert.equal((await call(e, 'POST', `/v1/leagues/${id}/report`, alpha, { alias: 'B', reason: 'because' })).status, 400);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM league_reports').get().n, 1);
  await worker.scheduled({ scheduledTime: new Date(NOW.getTime() + 31 * 86_400_000).getTime() }, e);
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM league_reports').get().n, 0);

  // Only the organizer removes. A removed member loses access at once and cannot return.
  assert.deepEqual(await call(e, 'POST', `/v1/leagues/${id}/remove`, gamma, { alias: 'A' }), { status: 403, body: { error: 'organizer_only' } });
  assert.deepEqual((await call(e, 'POST', `/v1/leagues/${id}/remove`, alpha, { alias: 'B' })).body, { removed: true });
  assert.equal((await league(e, beta, id)).status, 404);
  assert.deepEqual((await league(e, alpha, id)).body.members.map(m => m.alias), ['A', 'G']);
  const back = (await call(e, 'POST', `/v1/leagues/${id}/invites`, alpha, {})).body.code;
  assert.equal((await call(e, 'POST', '/v1/invites/accept', beta, { code: back, alias: 'B2' })).body.error, 'invite_unavailable');
  // Beta's own data and Rank enrollment stay. A removal touches only the league.
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM days WHERE user_id = (SELECT id FROM users WHERE login = ?)').get('beta').n, 1);

  // When the organizer leaves, the earliest member leads. When the last member leaves, the league ends.
  assert.deepEqual((await call(e, 'POST', `/v1/leagues/${id}/leave`, alpha, {})).body, { left: true });
  assert.equal((await league(e, gamma, id)).body.members[0].organizer, true);
  assert.deepEqual((await call(e, 'GET', '/v1/leagues', gamma)).body.leagues, [{ id, name: 'Club', alias: 'G', organizer: true, members: 1 }]);
  assert.deepEqual((await call(e, 'POST', `/v1/leagues/${id}/leave`, gamma, {})).body, { left: true });
  assert.equal(e.DB.raw.prepare('SELECT count(*) AS n FROM leagues').get().n, 0);
});

test('standings reset each UTC week and keep four weeks of history', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  await sync(e, alpha, 1, [row('2026-12-13', 70), row('2026-12-14', 30)]);
  const id = (await call(e, 'POST', '/v1/leagues', alpha, { name: 'Weekly', alias: 'A' })).body.league.id;
  assert.equal((await league(e, alpha, id)).body.members[0].totalTokens, 30);
  const last = await league(e, alpha, id, '?week=2026-12-07');
  assert.deepEqual([last.body.week, last.body.members[0].totalTokens, last.body.members[0].tiles], [{ start: '2026-12-07', end: '2026-12-13' }, 70, ['2026-12-13']]);
  assert.equal((await league(e, alpha, id, '?week=2026-11-23')).status, 200);
  for (const query of ['?week=2026-11-16', '?week=2026-12-15', '?week=2026-12-21', '?week=x', '?week=2026-12-14&week=2026-12-07', '?other=1']) {
    assert.deepEqual(await league(e, alpha, id, query), { status: 400, body: { error: 'invalid_request' } }, query);
  }
  // Monday starts a fresh week with no numbers.
  const monday = new Date('2026-12-21T00:00:01Z');
  assert.equal((await league(e, alpha, id, '', monday)).body.members[0].totalTokens, null);
});

test('flagged days and hidden accounts follow the Rank rules', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  await sync(e, alpha, 1, [row('2026-12-14', 2_000_000_001), row('2026-12-15', 10)]);
  const id = (await call(e, 'POST', '/v1/leagues', alpha, { name: 'Rules', alias: 'A' })).body.league.id;
  assert.equal((await league(e, alpha, id)).body.members[0].totalTokens, 10);
  e.DB.raw.prepare('UPDATE users SET hidden = 1').run();
  assert.equal((await league(e, alpha, id)).body.members[0].totalTokens, null);
});

test('league input refuses free text, wrong shapes and too many leagues', async () => {
  const e = env();
  const alpha = await join(e, 'alpha', 1);
  for (const input of [{ name: '', alias: 'A' }, { name: 'x'.repeat(41), alias: 'A' }, { name: 'Ok', alias: 'a\u0000' }, { name: 'Ok', alias: '<b>' }, { name: 'Ok' }, { name: 'Ok', alias: 'A', extra: 1 }]) {
    assert.equal((await call(e, 'POST', '/v1/leagues', alpha, input)).status, 400, JSON.stringify(input));
  }
  assert.equal((await call(e, 'POST', '/v1/invites/accept', alpha, { code: 'nothex', alias: 'A' })).status, 400);
  for (let n = 0; n < 5; n++) assert.equal((await call(e, 'POST', '/v1/leagues', alpha, { name: `L${n}`, alias: 'A' })).status, 200);
  assert.deepEqual(await call(e, 'POST', '/v1/leagues', alpha, { name: 'L5', alias: 'A' }), { status: 429, body: { error: 'rate_limited' } });
});

test('ranking is deterministic: tokens, then numeric value, then alias', () => {
  const rows = [
    { alias: 'b', organizer: 0, you: 0, tokens: '10', value: null, active_days: '1', tiles: '2026-12-14' },
    { alias: 'a', organizer: 0, you: 0, tokens: '10', value: null, active_days: '1', tiles: '2026-12-14' },
    { alias: 'c', organizer: 0, you: 0, tokens: '10', value: '5', active_days: '1', tiles: '2026-12-14' },
    { alias: 'd', organizer: 0, you: 0, tokens: null, value: null, active_days: '0', tiles: null },
  ];
  assert.deepEqual(rankMembers(rows, '2026-12-14', '2026-12-20').map(m => [m.alias, m.rank]), [['c', 1], ['a', 2], ['b', 3], ['d', null]]);
});
