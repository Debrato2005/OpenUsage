// WB-28 on the real built app: a league-only GitHub sign-in, then create, invite, a friend joins,
// compare one UTC week, refuse a cross-group read and an expired invitation, remove a member and leave.
// The service is the real Rank Worker on in-memory SQLite behind local HTTPS. GitHub is synthetic.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:https';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { handle } from '../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../website/leaderboard/test/d1.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { startSecretService, stopSecretService } from './secret-service.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

assert.ok(process.env.OPENUSAGE_NATIVE_BINARY, 'OPENUSAGE_NATIVE_BINARY');
const run = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join(root, 'target/native-evidence/leagues'));
const evidence = { result: 'failed', requirement: 'WB-28, SC-041', scope: 'Compiled Linux native-test app, private display and Secret Service, the real Rank Worker on SQLite behind local HTTPS, synthetic GitHub. No live GitHub or hosted service.', startedAt: new Date().toISOString(), checks: [], screenshots: [] };
const people = { gho_synthetic_alpha_token_000000: { id: 101, login: 'synthetic-user' }, gho_synthetic_beta_token_0000000: { id: 202, login: 'synthetic-friend' } };
const deps = { fetchGitHubUser: async token => people[token] ?? null };
const env = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
const requests = [];
let fixture, driver, server;

const today = new Date().toISOString().slice(0, 10);
async function call(method, path, token, body) {
  const response = await handle(new Request(`https://board.example${path}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  }), env, deps);
  return { status: response.status, body: await response.json() };
}
// The board worker serves one request at a time, as the page does. Wait out a status check, like the page.
async function league(args) {
  let result;
  await waitFor(async () => { result = await driver.invoke('league_request', args); return result.ok || result.error !== 'busy'; }, `league ${args.action} admitted`);
  return result;
}
const text = selector => driver.execute('return document.querySelector(arguments[0])?.textContent ?? null;', [selector]);
async function shot(name) { await driver.screenshot(join(output, name)); evidence.screenshots.push(name); }
async function button(label, scope = '[data-leagues]') {
  await waitFor(() => driver.execute('return [...document.querySelectorAll(arguments[1]+" button")].some(b=>b.textContent.trim()===arguments[0]&&!b.disabled&&b.getClientRects().length);', [label, scope]), `button ${label}`);
  await driver.execute('[...document.querySelectorAll(arguments[1]+" button")].find(b=>b.textContent.trim()===arguments[0]&&!b.disabled&&b.getClientRects().length).click();return true;', [label, scope]);
}
// Buttons wait while a league request runs. Click one once it is available.
async function press(selector) {
  await waitFor(() => driver.execute('const b=document.querySelector(arguments[0]);return Boolean(b&&!b.disabled&&b.getClientRects().length);', [selector]), `available ${selector}`);
  await driver.click(selector);
}
const rows = () => driver.execute('return [...document.querySelectorAll("[data-league-row]")].map(r=>[r.dataset.leagueRow,r.querySelector(".league-person bdi").textContent,r.hasAttribute("data-you"),r.querySelector(".league-mosaic").dataset.tiles]);');

try {
  await mkdir(output, { recursive: true, mode: 0o700 });
  evidence.sourceCommit = (await run('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim();
  evidence.applicationSha256 = createHash('sha256').update(await readFile(application)).digest('hex');
  fixture = await createFixture('leagues');
  const home = join(fixture.root, 'home'); await mkdir(home, { mode: 0o700 });
  Object.assign(fixture.environment, { HOME: home, OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root });
  await startSecretService(fixture);
  const certificate = join(fixture.root, 'board-ca.pem'), key = join(fixture.root, 'board-key.pem');
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', key, '-out', certificate], { timeout: 15000 });
  server = createServer({ cert: await readFile(certificate), key: await readFile(key) }, async (request, response) => {
    try {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      requests.push(`${request.method} ${request.url.split('?')[0]}`);
      const reply = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
      // Synthetic GitHub device flow. The app's token belongs to synthetic-user.
      if (request.url === '/login/device/code') return reply(200, { device_code: 'a'.repeat(40), user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 });
      if (request.url === '/login/oauth/access_token') return reply(200, { access_token: 'gho_synthetic_alpha_token_000000', token_type: 'bearer', scope: '' });
      const forwarded = await handle(new Request(`https://board.example${request.url}`, {
        method: request.method, headers: { ...request.headers, 'cf-connecting-ip': '127.0.0.1' }, ...(body.length ? { body } : {}),
      }), env, deps);
      response.writeHead(forwarded.status, Object.fromEntries(forwarded.headers));
      response.end(Buffer.from(await forwarded.arrayBuffer()));
    } catch (error) { evidence.serverError = error.stack; response.destroy(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  fixture.environment.OPENUSAGE_NATIVE_BOARD_ORIGIN = `https://127.0.0.1:${server.address().port}`;

  driver = new NativeDriver(application, fixture.environment, join(output, 'driver.log'));
  await driver.start();
  await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'ready workspace');
  await driver.navigate('rank');
  await driver.click('[data-rank] [data-scene="leagues"]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-leagues=signed-out] [data-league-signin]"));'), 'signed-out Leagues');
  assert.deepEqual(await league({ action: 'list' }), { ok: false, error: 'not_joined' });
  assert.equal(requests.filter(r => r.includes('/v1/leagues')).length, 0);
  await shot('signed-out.png');

  // League-only sign-in through the real device flow. A new account stays off public Rank.
  await driver.click('[data-league-signin]');
  await waitFor(async () => (await driver.invoke('load_leaderboard')).value?.enrollment === 'joined', 'league-only join', 30000);
  const user = env.DB.raw.prepare('SELECT id, listed FROM users WHERE github_id = 101').get();
  assert.equal(user.listed, 0);
  await driver.execute('document.querySelector("dialog.rank-member")?.close();return true;');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-leagues=joined]"));'), 'joined Leagues view');
  await waitFor(() => driver.execute('return document.querySelector("[data-league-listed]")?.checked===false;'), 'not listed on public Rank');
  evidence.checks.push('Sign in for Leagues only joined through the GitHub device flow. The new account is not listed on public Rank.');

  // This week's uploads: the app's account (as a Rank upload would store it) and a friend's.
  const deviceId = env.DB.raw.prepare('SELECT device_id FROM devices WHERE user_id = ?').get(user.id).device_id;
  env.DB.raw.prepare(`INSERT INTO days (user_id, device_id, date, tool, model, total_tokens, estimated_value_micros) VALUES (?, ?, ?, 'claude', 'synthetic-model', 1200000, 3600000)`).run(user.id, deviceId, today);
  const friend = (await call('POST', '/v1/join', null, { githubToken: 'gho_synthetic_beta_token_0000000', deviceId: '22222222-2222-4222-8222-222222222222', listed: false })).body.token;
  assert.equal((await call('POST', '/v1/sync', friend, { deviceId: '22222222-2222-4222-8222-222222222222', rows: [{ date: today, tool: 'codex', model: 'synthetic-model', totalTokens: 3400000, estimatedValueMicros: null }] })).status, 200);

  await press('[data-league-new]');
  await driver.type('[data-league-name-input]', 'Night owls');
  await driver.type('[data-league-alias-input]', 'Deb');
  await button('Create');
  await waitFor(async () => await text('[data-league-name]') === 'Night owls', 'created league');
  await press('[data-league-invite]');
  await waitFor(async () => /^[0-9a-f]{32}$/.test(await text('[data-league-invite-code]') ?? ''), 'invitation code');
  const code = await text('[data-league-invite-code]');
  const preview = await call('POST', '/v1/invites/preview', friend, { code });
  assert.deepEqual(preview.body.roster, ['Deb']);
  assert.equal((await call('POST', '/v1/invites/accept', friend, { code, alias: 'Bee' })).status, 200);
  assert.equal((await call('POST', '/v1/invites/accept', friend, { code, alias: 'Bee2' })).body.error, 'invite_unavailable');
  await press('[data-league-refresh]');
  await waitFor(async () => JSON.stringify(await rows()) === JSON.stringify([['1', 'Bee', false, '1'], ['2', 'Deb', true, '1']]), 'two members ranked by this week');
  assert.equal((await text('[data-league-standings]')).includes('synthetic'), false);
  await shot('standings.png');
  evidence.checks.push('The organizer created a league and an invitation in the app. A friend previewed and accepted it once. Both see one week by alias, with one tile per active day.');

  // A cross-group read and an expired invitation fail closed.
  const other = (await call('POST', '/v1/leagues', friend, { name: 'Friend only', alias: 'Bee' })).body.league.id;
  assert.deepEqual(await league({ action: 'standings', league: other }), { ok: false, error: 'league_not_found' });
  const stale = (await call('POST', `/v1/leagues/${other}/invites`, friend, {})).body.code;
  env.DB.raw.prepare("UPDATE league_invites SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  await press('[data-league-code]');
  await driver.type('[data-league-code-input]', stale);
  await button('Review');
  await waitFor(async () => (await text('[data-leagues] [role=alert]')) === 'This invitation is used, expired or not for you.', 'expired invitation refused');
  await shot('expired-invitation.png');
  await button('Cancel');
  evidence.checks.push('Reading another group and replaying an expired invitation both failed with no data.');

  // The organizer removes the friend, who loses access at once.
  const id = await driver.execute('return document.querySelector(".league-rail button[aria-pressed=true]").dataset.league;');
  await driver.execute('[...document.querySelectorAll("[data-league-row]")].find(r=>r.textContent.includes("Bee")).querySelector("button").click();return true;');
  await press('[data-league-remove]');
  await waitFor(async () => (await rows()).length === 1, 'member removed');
  assert.equal((await call('GET', `/v1/leagues/${id}`, friend)).status, 404);
  // Leaving the only league ends it. Public Rank never listed this account.
  await button('Leave', '.league-head');
  await press('[data-league-leave]');
  await waitFor(() => driver.execute('return document.querySelector(".league-rail")?.textContent.includes("No leagues yet");'), 'left the league');
  assert.equal((await call('GET', '/v1/leaderboard?period=7d&metric=tokens')).body.entries.length, 0);
  await shot('left.png');
  evidence.checks.push('Removal revoked the friend at once. Leaving ended the league. Public Rank stayed empty.');
  evidence.result = 'passed';
} catch (error) {
  evidence.error = error.stack ?? String(error); process.exitCode = 1;
  if (driver?.session) try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {}
} finally {
  try { await driver?.stop(); } catch (error) { evidence.cleanupError = error.message; process.exitCode = 1; }
  if (server) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
  if (fixture) { await stopSecretService(fixture); stopGroup(fixture.bus, 'SIGKILL'); await rm(fixture.root, { recursive: true, force: true }); }
  evidence.requests = requests;
  evidence.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  console.log(`Native Leagues journey: ${evidence.result}. Evidence: ${output}`);
  if (evidence.error) console.error(evidence.error);
}
