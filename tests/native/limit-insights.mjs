// NATIVE-LIMIT-INSIGHTS-001 (SC-041, SC-056): the real app shows predicted usage as a
// range and Ghost Mode's Unusual badge for a live five-hour Codex limit. Compare and Left agree.
// It then turns on community Weather after its explanation and reads a published share from the
// real leaderboard Worker on a local HTTPS stand-in seeded with 30 synthetic votes.
// Last, a person with a Rank sign-in votes. The service refuses the first vote. The next reading
// sends it again while the Left view is closed.
// Synthetic provider and history in a private home. No outside network, accounts or model calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, readlink, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { startSecretService, stopSecretService } from './secret-service.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';
import { handle } from '../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../website/leaderboard/test/d1.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const repository = resolve(join(harness, '../..'));
for (const name of ['OPENUSAGE_NATIVE_BINARY', 'OPENUSAGE_NATIVE_INSIGHTS_FIXTURE']) assert.ok(process.env[name], `Set ${name}.`);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), seeder = resolve(process.env.OPENUSAGE_NATIVE_INSIGHTS_FIXTURE);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join(tmpdir(), `openusage-insights-${randomUUID()}`));
const providerPath = 'crates/openusage-codex/tests/fixtures/synthetic-insights-provider.py';
const providerSha = 'e87b01a72ea5cd7d8a5e67ebedb65d83d3ba39289fb3ff3f41fb63e612313023';
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = { requirement: 'NATIVE-LIMIT-INSIGHTS-001', result: 'failed', startedAt: new Date().toISOString(), scope: 'Real native app with a reviewed synthetic Codex provider. Thirteen finished five-hour windows are seeded through the production storage API with the app closed. After restart, sign-in and Start monitoring, the live reading must show a predicted run-out range and the Unusual badge on Overview, Left. Turning on Weather must read the published share for its plan and window without a token, and send no vote without a Rank sign-in. With a Rank sign-in, a refused vote must be sent again after the next reading with the Left view closed.', steps: [], screenshots: [] };
let fixture, driver, workspace, executable, approvalId, server, sequence = 0;

// The real Worker and schema in memory. 30 synthetic people vote in the current block, 12 of them yes.
async function weatherBoard() {
  const env = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const accounts = new Map(), deps = { fetchGitHubUser: async token => accounts.get(token) ?? null };
  for (let i = 0; i < 30; i++) {
    const githubToken = `gho_synthetic_weather_${String(i).padStart(6, '0')}`;
    accounts.set(githubToken, { id: 7000 + i, login: `weather${i}` });
    const deviceId = `${String(i).padStart(8, '0')}-2222-4222-8222-222222222222`;
    const join = await handle(new Request('https://board.invalid/v1/join', { method: 'POST', body: JSON.stringify({ githubToken, deviceId }), headers: { 'cf-connecting-ip': '203.0.113.9' } }), env, deps);
    assert.equal(join.status, 200);
    const { token } = await join.json();
    const vote = await handle(new Request('https://board.invalid/v1/weather', { method: 'POST', headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ votes: [{ provider: 'codex', plan: 'plus', minutes: 300, unusual: i < 12 }] }) }), env, deps);
    assert.equal(vote.status, 200);
  }
  // The person who signs in to Rank in the app, through a synthetic GitHub device flow.
  const appToken = 'gho_synthetic_member_token_000000';
  accounts.set(appToken, { id: 9001, login: 'synthetic-member' });
  const requests = [], service = { refuseVotes: false };
  const certificate = join(fixture.root, 'board-ca.pem'), key = join(fixture.root, 'board-key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', key, '-out', certificate], { timeout: 15000, stdio: 'ignore' });
  server = createServer({ cert: await readFile(certificate), key: await readFile(key) }, async (request, response) => {
    try {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const answer = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
      if (request.url === '/login/device/code') return answer(200, { device_code: 'a'.repeat(40), user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 });
      if (request.url === '/login/oauth/access_token') return answer(200, { access_token: appToken, token_type: 'bearer', scope: '' });
      const vote = request.method === 'POST' && request.url === '/v1/weather';
      // Evidence keeps whether a token was sent, never the token.
      const entry = { method: request.method, url: request.url, signedIn: /^Bearer \S+$/.test(request.headers.authorization ?? ''), body: vote ? JSON.parse(body) : null, status: null };
      requests.push(entry);
      if (vote && service.refuseVotes) { entry.status = 503; return answer(503, { error: 'unavailable' }); }
      const headers = Object.fromEntries(['authorization', 'content-type'].filter(name => request.headers[name]).map(name => [name, request.headers[name]]));
      headers['cf-connecting-ip'] = '203.0.113.9';
      const reply = await handle(new Request(`https://127.0.0.1${request.url}`, { method: request.method, headers, body }), env, deps);
      entry.status = reply.status;
      const bytes = Buffer.from(await reply.arrayBuffer());
      response.writeHead(reply.status, { 'content-type': reply.headers.get('content-type'), 'content-length': bytes.length }); response.end(bytes);
    } catch (error) { evidence.stubError = error.stack ?? String(error); response.destroy(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { origin: `https://127.0.0.1:${server.address().port}`, requests, service, votes: () => env.DB.raw.prepare('SELECT * FROM weather_votes WHERE user_id = (SELECT id FROM users WHERE github_id = 9001)').all() };
}

const home = profile => join(workspace, 'profiles', profile.id);
async function call(command, args = {}) { const reply = await driver.invoke(command, args); assert.equal(reply.ok, true, `${command}: ${JSON.stringify(reply)}`); return reply.value; }
async function status(profile) { const value = await call('load_monitoring'); return value.profiles.find(item => item.profileId === profile.id); }
async function configure(profile, quota) {
  const path = join(home(profile), 'synthetic-collection-config.json');
  await writeFile(`${path}.next`, JSON.stringify({ mode: 'insights', requireLogin: true, ...quota }) + '\n', { mode: 0o600 }); await rename(`${path}.next`, path);
}
async function open() {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${++sequence}.log`)); await driver.start();
  await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'unlocked workspace');
}
async function close() {
  const queue = [driver.child.pid]; let pid;
  for (let count = 0; queue.length && count < 64 && !pid; count++) {
    const next = queue.shift();
    try { if (await readlink(`/proc/${next}/exe`) === application) pid = next; else queue.push(...(await readFile(`/proc/${next}/task/${next}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  assert.ok(pid, 'The owned native application must be found.');
  execFileSync('/usr/bin/python3', [join(harness, 'x11-close.py'), String(pid)], { env: fixture.environment, encoding: 'utf8', timeout: 10000 });
  await waitFor(async () => { try { await readlink(`/proc/${pid}/exe`); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } }, 'normal native exit');
  driver.session = undefined; await driver.stop(); driver = undefined;
}
async function create(label) {
  await driver.openProfileCreate(); await driver.type('#profile-label', label); await driver.click('.profile-create-form button[type=submit]');
  await waitFor(async () => (await call('list_profiles')).profiles.some(profile => profile.label === label), 'profile saved');
  return (await call('list_profiles')).profiles.find(profile => profile.label === label);
}
async function approve(profile) {
  await driver.navigate('settings', 'connection');
  if (await driver.execute('return !document.querySelector("[data-provider-settings]").closest("details").open;')) await driver.click('[data-provider-settings]');
  if (await driver.execute('return !document.querySelector("[data-provider-manual]").closest("details").open;')) await driver.click('[data-provider-manual]');
  await driver.type('#provider-executable', executable); await driver.click('.provider-inspection-form button[type=submit]');
  await waitFor(async () => driver.execute('const box=document.querySelector("#provider-executable-approved");return Boolean(box&&!box.disabled&&box.getAttribute("aria-checked")==="false");'), 'source review');
  await driver.click('#provider-executable-approved');
  await waitFor(async () => driver.execute('return document.querySelector("#provider-executable-approved")?.getAttribute("aria-checked")==="true"&&!document.querySelector(".provider-approval-form button[type=submit]").disabled;'), 'source consent');
  await driver.click('.provider-approval-form button[type=submit]');
  await waitFor(async () => driver.execute('return document.activeElement?.matches(".provider-approval-result")&&!document.querySelector("#provider-executable-approved");'), 'approval committed');
  approvalId = (await call('check_profile_connection', { profileId: profile.id })).approvalId;
}
// A completed sign-in grants runtime eligibility and starts one automatic reading.
async function login(profile) {
  const before = (await call('load_profile_quota', { profileId: profile.id }))?.collectionRunId ?? null;
  await driver.openProfileOptions(profile.id);
  await waitFor(async () => driver.execute('const b=document.querySelector(arguments[0]);return Boolean(b&&!b.disabled&&b.getClientRects().length);', [`[data-login-start="${profile.id}"]`]), 'available sign-in');
  await driver.click(`[data-login-start="${profile.id}"]`);
  await waitFor(async () => (await status(profile))?.eligible, 'completed sign-in grants eligibility');
  await waitFor(async () => { const q = await call('load_profile_quota', { profileId: profile.id }); return Boolean(q && q.collectionRunId !== before); }, 'automatic reading after sign-in', 45000);
}
// SC-056 item 3: the explanation comes first, and it sends nothing.
async function turnOnWeather() {
  await driver.click('[data-leading-window] [aria-label="Community Weather: Off"]');
  const accept = 'return [...document.querySelectorAll("dialog[open] button, [role=dialog] button")].find(b=>b.textContent.trim()==="Turn on Weather"&&!b.disabled&&b.getClientRects().length)??null;';
  await waitFor(async () => Boolean(await driver.execute(accept)), 'explanation of Community Weather');
  await driver.execute(`const button=(()=>{${accept}})();button.click();return true;`);
}
async function start(profile) {
  const revision = (await call('load_monitoring')).readingRevision;
  if ((await status(profile))?.state !== 'running') {
    await driver.openProfileOptions(profile.id);
    await waitFor(async () => driver.execute('const b=document.querySelector(arguments[0]);return Boolean(b&&!b.disabled&&b.getClientRects().length);', [`[data-monitoring-start="${profile.id}"]`]), 'Start monitoring');
    await driver.click(`[data-monitoring-start="${profile.id}"]`);
  }
  await waitFor(async () => { const value = await status(profile); return value?.state === 'running' && (await call('load_monitoring')).readingRevision !== revision && !value.readingActive; }, 'first scheduled reading', 60000);
}

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  evidence.application = { path: application, sha256: await hash(application) }; evidence.seeder = { path: seeder, sha256: await hash(seeder) };
  evidence.sourceCommit = process.env.OPENUSAGE_ACCEPTANCE_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim();
  fixture = await createFixture('limit-insights'); workspace = dirname(fixture.database); executable = join(fixture.root, 'synthetic-insights-provider');
  // The board stand-in's certificate is trusted only inside a private fixture whose home is inside it.
  const fixtureHome = join(fixture.root, 'home'); await mkdir(fixtureHome, { mode: 0o700 });
  Object.assign(fixture.environment, { HOME: fixtureHome, OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root });
  await startSecretService(fixture);
  const board = await weatherBoard();
  fixture.environment.OPENUSAGE_NATIVE_BOARD_ORIGIN = board.origin;
  await copyFile(join(repository, providerPath), executable); await chmod(executable, 0o700); assert.equal(await hash(executable), providerSha);

  // 1. A new account with no reading. Storage refuses history older than a saved reading.
  await open();
  const profile = await create('Synthetic insights account');
  await close();

  // 2. Seed history with the app closed, then point the provider at the next reading.
  const seeded = JSON.parse(execFileSync(seeder, [fixture.root, profile.id], { encoding: 'utf8', timeout: 60000, env: { PATH: '/usr/bin:/bin', ...(process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT ? { OPENUSAGE_NATIVE_FIXTURE_ROOT: process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT } : {}) } }));
  assert.equal(seeded.productionStorageApi, true); assert.equal(seeded.readingsAdded, 13 * 60 + 21);
  evidence.steps.push({ seeded });
  await configure(profile, { usedPercent: seeded.nextUsedPercent, resetsAt: seeded.resetsAt, windowMins: 300 });

  // 3. Restart. Runtime eligibility needs a fresh sign-in; then monitoring makes the reading live.
  await open(); await approve(profile); await login(profile); await start(profile);
  const now = Date.now();
  const report = await call('load_workbench', { profileId: profile.id, from: now - 7 * 86400000, to: now + 1, minutes: 60 });
  const live = report.windows.find(w => w.window.limitId === 'codex' && w.window.role === 'primary' && w.window.minutes === 300);
  assert.ok(live?.available, 'The live five-hour window is current.');
  evidence.steps.push({ ghost: live.ghost && { usualTwice: live.ghost.usualTwice, matches: live.ghost.matches.length, unusual: live.ghost.unusual }, prediction: live.prediction, remaining: live.current.remaining });
  // The first of the thirteen has no confirmed start, so twelve count (SC-056 item 2).
  assert.equal(live.ghost.matches.length, 12, 'Ghost Mode compares every finished window.');
  assert.equal(live.ghost.unusual, 'below', 'Two readings in a row with less left than every matched window.');
  assert.equal(live.prediction?.kind, 'range', 'Twelve finished windows where pace ran late: the range beats pace.');
  assert.equal(live.prediction.windows, 12);
  assert.ok(live.prediction.low > live.current.at && live.prediction.high < live.current.reset, 'The range sits between now and the reset.');

  // The same reading and the same rate behind Compare: both say it runs out before the reset (SC-056 item 3).
  const { pace } = (await call('load_profile_quota', { profileId: profile.id })).limits.find(limit => limit.primary?.windowDurationMins === 300).primary;
  evidence.steps.push({ pace });
  assert.equal(pace.state, 'fast_burn');

  // 4. What a person sees: Overview, Left.
  const { timeZone } = await call('load_time_zone');
  await driver.navigate('overview');
  await driver.click('[data-scene="left"]');
  const shownAt = Date.now();
  await waitFor(async () => driver.execute('const lead=document.querySelector("[data-leading-window]");return Boolean(lead?.querySelector("[data-prediction=range]")&&lead.querySelector(".unusual-badge"));'), 'prediction range and Unusual badge on Left');
  const shown = await driver.execute('const lead=document.querySelector("[data-leading-window]");return {prediction:lead.querySelector("[data-prediction]").textContent,badge:lead.querySelector(".unusual-badge").textContent,cell:document.querySelector("[data-stage-label^=\\"predict:\\"]")?.textContent??null};');
  const format = opts => new Intl.DateTimeFormat('en-US', { timeZone, ...opts });
  const clock = format({ hour: 'numeric', minute: '2-digit' });
  const calendar = format({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const day = format({ year: 'numeric', month: 'short', day: 'numeric' });
  const endpoint = t => (day.format(t) === day.format(shownAt) ? clock : calendar).format(t);
  const space = s => s.replace(/\s+/g, ' ');
  assert.equal(space(shown.prediction), space(`Runs out ${endpoint(live.prediction.low)}–${endpoint(live.prediction.high)}`));
  assert.equal(shown.badge, 'Unusual'); assert.match(shown.cell, /^Out in \d+m–\d+(m|h\d*)$/);
  evidence.steps.push({ shown });
  await driver.screenshot(join(output, 'limit-insights-left.png')); evidence.screenshots.push('limit-insights-left.png');

  await driver.openScene('left', 'Compare');
  const comparePace = `[data-quota-compare-account="${profile.id}"] [data-pace]`;
  await waitFor(async () => driver.execute('return document.querySelector(arguments[0])?.getAttribute("data-pace")==="fast_burn";', [comparePace]), 'Fast burn on Compare');
  await driver.openScene('left', 'Squares');

  // 5. Community Weather: opt in on Left and read the published share.
  assert.equal(report.weather, false); assert.equal(board.requests.length, 0);
  evidence.steps.push({ weatherRequests: board.requests });
  await turnOnWeather();
  await waitFor(async () => driver.execute('return document.querySelector("[data-leading-window] .limits-weather")?.textContent ?? null;').then(text => text === 'Weather: 40% of plus users see unusual drain'), 'published Weather share on Left', 30000);
  assert.equal((await call('load_workbench', { profileId: profile.id, from: now - 86400000, to: Date.now() + 1, minutes: 60 })).weather, true);
  const reads = board.requests.filter(r => r.url.startsWith('/v1/weather?'));
  assert.ok(reads.length >= 1 && reads.every(r => r.method === 'GET' && !r.signedIn), JSON.stringify(board.requests));
  assert.deepEqual(new URL(reads[0].url, 'https://x').searchParams.toString(), 'provider=codex&plan=plus&minutes=300');
  assert.equal(board.requests.filter(r => r.method === 'POST').length, 0, 'no vote without a Rank sign-in');
  evidence.steps.push({ weather: { requests: board.requests } });
  await driver.screenshot(join(output, 'limit-insights-weather.png')); evidence.screenshots.push('limit-insights-weather.png');

  // 6. Leave Weather, then sign in to Rank. A Rank sign-in is not consent to Weather.
  await driver.click('[data-leading-window] [aria-label="Community Weather: On"]');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("[data-leading-window] [aria-label=\\"Community Weather: Off\\"]"));'), 'Weather off');
  board.requests.length = 0;
  await driver.navigate('rank'); await driver.click('[data-rank] [data-scene="leagues"]');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("[data-leagues=signed-out] [data-league-signin]"));'), 'Rank sign-in');
  await driver.click('[data-league-signin]');
  await waitFor(async () => (await driver.invoke('load_leaderboard')).value?.enrollment === 'joined', 'joined Rank', 30000);
  await driver.execute('document.querySelector("dialog.rank-member")?.close();return true;');
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("[data-leading-window] .unusual-badge"));'), 'Left after the Rank sign-in');
  const weather = () => board.requests.filter(r => r.url.startsWith('/v1/weather'));
  const votes = () => weather().filter(r => r.method === 'POST');
  assert.deepEqual(weather(), [], 'no Weather request before consent');

  // 7. The service refuses the vote. The next reading sends it again with the Left view closed.
  board.service.refuseVotes = true;
  await turnOnWeather();
  await waitFor(() => votes().some(vote => vote.status === 503), 'refused vote', 30000);
  assert.deepEqual(board.votes(), []);
  await driver.navigate('accounts');
  board.service.refuseVotes = false;
  assert.ok(votes().every(vote => vote.status === 503));
  const before = (await call('load_profile_quota', { profileId: profile.id })).collectionRunId;
  await driver.waitForProfileRefresh(profile.id); await driver.readProfileQuota(profile.id);
  await waitFor(async () => (await call('load_profile_quota', { profileId: profile.id })).collectionRunId !== before, 'next reading', 45000);
  await waitFor(() => votes().some(vote => vote.status === 200), 'vote sent again after the next reading', 30000);
  for (const vote of votes()) {
    assert.equal(vote.signedIn, true);
    assert.deepEqual(vote.body, { votes: [{ provider: 'codex', plan: 'plus', minutes: 300, unusual: true }] });
  }
  assert.ok(board.votes().length >= 1);
  evidence.steps.push({ votes: votes() });
  await close();
  evidence.result = 'passed';
} catch (error) {
  evidence.error = error.stack ?? String(error); process.exitCode = 1;
  if (driver?.session) try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {}
} finally {
  server?.close();
  try { await driver?.stop(); } catch (error) { evidence.cleanupError = error.message; }
  if (fixture) { await stopSecretService(fixture); stopGroup(fixture.bus, 'SIGKILL'); await rm(fixture.root, { recursive: true, force: true }); }
  evidence.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`); if (evidence.error) console.error(evidence.error);
}
