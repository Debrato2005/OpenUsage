// NATIVE-LIMIT-INSIGHTS-001 (SC-041, SC-056): the real app shows predicted usage as a
// range and Ghost Mode's Unusual badge for a live five-hour Codex limit. Compare and Left agree.
// It then turns on community Weather after its explanation and reads a published share from the
// real leaderboard Worker on a local HTTPS stand-in seeded with 30 synthetic votes.
// Last, a person with a Rank sign-in votes. The service refuses the first vote. The next reading
// sends it again while the Left view is closed.
// Synthetic provider and history in a private home. No outside network, accounts or model calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, readlink, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { startSecretService, stopSecretService } from './secret-service.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';
import { acceptWeather, leaveWeather, signInToRank, weatherBoard } from './weather-board.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const repository = resolve(join(harness, '../..'));
for (const name of ['OPENUSAGE_NATIVE_BINARY', 'OPENUSAGE_NATIVE_INSIGHTS_FIXTURE']) assert.ok(process.env[name], `Set ${name}.`);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), seeder = resolve(process.env.OPENUSAGE_NATIVE_INSIGHTS_FIXTURE);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join(tmpdir(), `openusage-insights-${randomUUID()}`));
const providerPath = 'crates/openusage-codex/tests/fixtures/synthetic-insights-provider.py';
const providerSha = 'e87b01a72ea5cd7d8a5e67ebedb65d83d3ba39289fb3ff3f41fb63e612313023';
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = { requirement: 'NATIVE-LIMIT-INSIGHTS-001', result: 'failed', startedAt: new Date().toISOString(), scope: 'Real native app with a reviewed synthetic Codex provider. Thirteen finished five-hour windows are seeded through the production storage API with the app closed. After restart and sign-in, the live reading must show a predicted run-out range and the Unusual badge on Overview, Left. Turning on Weather must read the published share for its plan and window without a token, and send no vote without a Rank sign-in. With a Rank sign-in, a refused vote must be sent again after the next reading with the Left view closed.', steps: [], screenshots: [] };
let fixture, driver, workspace, executable, approvalId, board, sequence = 0;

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
// SC-057: a sign-in starts automatic refresh, so nobody presses Start monitoring.
const running = profile => waitFor(async () => { const value = await status(profile); return value?.state === 'running' && !value.readingActive; }, 'automatic refresh after the sign-in', 60000);

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  evidence.application = { path: application, sha256: await hash(application) }; evidence.seeder = { path: seeder, sha256: await hash(seeder) };
  evidence.sourceCommit = process.env.OPENUSAGE_ACCEPTANCE_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim();
  fixture = await createFixture('limit-insights'); workspace = dirname(fixture.database); executable = join(fixture.root, 'synthetic-insights-provider');
  // The board stand-in's certificate is trusted only inside a private fixture whose home is inside it.
  const fixtureHome = join(fixture.root, 'home'); await mkdir(fixtureHome, { mode: 0o700 });
  Object.assign(fixture.environment, { HOME: fixtureHome, OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root });
  board = await weatherBoard(fixture.root, [{ provider: 'codex', plan: 'plus', minutes: 300, yes: 12 }]);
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

  // 3. Restart. The sign-in starts automatic refresh, which makes the reading live.
  // The Rank sign-in needs a credential store. The seeder needed the key file of a computer without one.
  await startSecretService(fixture);
  await open(); await approve(profile); await login(profile); await running(profile);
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

  // The same reading and the same rate for Compare: both say it runs out before the reset (SC-056 item 3).
  // Compare draws its table for two or more accounts, and roster.mjs covers that.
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

  // 5. Community Weather: opt in on Left and read the published share.
  assert.equal(report.weather, false); assert.deepEqual(board.requests(), []);
  await acceptWeather(driver, board);
  await waitFor(async () => driver.execute('return document.querySelector("[data-leading-window] .limits-weather")?.textContent ?? null;').then(text => text === 'Weather: 40% of plus users see unusual drain'), 'published Weather share on Left', 30000);
  assert.equal((await call('load_workbench', { profileId: profile.id, from: now - 86400000, to: Date.now() + 1, minutes: 60 })).weather, true);
  const reads = board.requests();
  assert.ok(reads.length >= 1);
  for (const { method, path, query, authorization } of reads) assert.deepEqual({ method, path, query, authorization }, { method: 'GET', path: '/v1/weather', query: [['minutes', '300'], ['plan', 'plus'], ['provider', 'codex']], authorization: 'none' }, 'a public share, no vote and no token');
  evidence.steps.push({ weather: reads });
  await driver.screenshot(join(output, 'limit-insights-weather.png')); evidence.screenshots.push('limit-insights-weather.png');

  // 6. Leave Weather, then sign in to Rank. A Rank sign-in is not consent to Weather.
  await leaveWeather(driver);
  const asked = board.weather().length;
  await signInToRank(driver);
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("[data-leading-window] .unusual-badge"));'), 'Left after the Rank sign-in');
  assert.equal(board.weather().length, asked, 'no Weather request before consent');

  // 7. The service refuses the vote. The next reading sends it again with the Left view closed.
  // weather-votes.mjs has the blocks, groups and repeats on a virtual clock. This is the real reading path.
  board.refuseVotes = true;
  await acceptWeather(driver, board);
  await waitFor(() => board.votes().some(vote => vote.status === 503), 'refused vote', 30000);
  await driver.openProfileReadings(profile.id);
  const refused = board.votes().length;
  await driver.waitForProfileRefresh(profile.id);
  assert.equal(board.votes().length, refused, 'a refused vote waits for the next reading');
  assert.deepEqual(board.saved(), {});
  board.refuseVotes = false;
  const before = (await call('load_profile_quota', { profileId: profile.id })).collectionRunId;
  const refresh = `[data-collection-read="${profile.id}"]`;
  await waitFor(async () => driver.execute('const b=document.querySelector(arguments[0]);return Boolean(b&&!b.disabled&&b.getClientRects().length);', [refresh]), 'Refresh readings');
  await driver.click(refresh);
  await waitFor(async () => (await call('load_profile_quota', { profileId: profile.id })).collectionRunId !== before, 'next reading', 45000);
  await waitFor(() => board.votes().length > refused, 'vote sent again after the next reading', 30000);
  await waitFor(() => board.votes().at(-1).status === 200, 'accepted vote');
  for (const vote of board.votes()) {
    assert.equal(vote.authorization, 'bearer'); assert.deepEqual(vote.query, []);
    assert.deepEqual(vote.body, { votes: [{ provider: 'codex', plan: 'plus', minutes: 300, unusual: true }] });
  }
  assert.deepEqual(board.saved(), { 'codex|plus|300': true });
  evidence.steps.push({ votes: board.votes() });
  await close();
  evidence.result = 'passed';
} catch (error) {
  evidence.error = error.stack ?? String(error); process.exitCode = 1;
  if (driver?.session) try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {}
} finally {
  if (board?.error) evidence.stubError = board.error;
  board?.close();
  try { await driver?.stop(); } catch (error) { evidence.cleanupError = error.message; }
  if (fixture) { await stopSecretService(fixture); stopGroup(fixture.bus, 'SIGKILL'); await rm(fixture.root, { recursive: true, force: true }); }
  evidence.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`); if (evidence.error) console.error(evidence.error);
}
