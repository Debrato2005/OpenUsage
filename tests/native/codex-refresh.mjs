// Codex reads through its own program, which the virtual clock never starts. These journeys use
// real time and wait for events. The program is the registered synthetic provider: no network,
// credentials or real sign-in.
//
// Test interface (SC-057). A desktop looks for its reviewed Codex program at `openusage-codex`
// beside the app. A native-test build also accepts the registered synthetic provider there when it
// prepares Codex at launch. A production build refuses it.
import assert from 'node:assert/strict';
import { chmod, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { journey, read, setAdapter } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const providers = join(dirname(fileURLToPath(import.meta.url)), '../../crates/openusage-codex/tests/fixtures');

async function program(source, target) {
  await copyFile(source, target);
  await chmod(target, 0o700);
  return target;
}

async function prepare(f) {
  f.clock = null;
  const desktop = join(f.root, 'desktop');
  await mkdir(desktop, { mode: 0o700 });
  f.application = await program(process.env.OPENUSAGE_NATIVE_BINARY, join(desktop, 'openusage-desktop'));
  await program(join(providers, 'synthetic-collection-provider.py'), join(desktop, 'openusage-codex'));
  f.collection = await program(join(providers, 'synthetic-collection-provider.py'), join(f.root, 'collection-provider'));
  f.logout = await program(join(providers, 'synthetic-logout-provider.py'), join(f.root, 'logout-provider'));
}

const home = (f, id) => join(dirname(f.database), 'profiles', id);

async function observed(f, id) {
  const rows = [];
  for (const name of ['synthetic-collection-observations.jsonl', 'synthetic-logout-observations.jsonl']) {
    try {
      rows.push(...(await readFile(join(home(f, id), name), 'utf8')).split('\n').filter(Boolean).map(JSON.parse));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const requests = method => rows.filter(r => r.kind === 'request' && r.request.method === method).length;
  return {
    starts: rows.filter(r => r.kind === 'start' && r.arguments[0] === 'app-server').length,
    reads: requests('account/rateLimits/read'),
    signIns: requests('account/login/start'),
  };
}

async function approve(driver, path) {
  const candidate = await read(driver, 'inspect_provider_executable', { path });
  assert.equal(candidate.sourceKind, 'test_fixture');
  return (await read(driver, 'approve_provider_executable', { candidateId: candidate.candidateId, confirmed: true })).approvalId;
}

async function signIn(driver, f, label, approvalId) {
  const profileId = (await read(driver, 'create_profile', { label })).profiles.find(p => p.label === label).id;
  const config = join(home(f, profileId), 'synthetic-collection-config.json');
  await writeFile(config + '.next', JSON.stringify({ mode: 'success', requireLogin: true }), { mode: 0o600 });
  await rename(config + '.next', config);
  const { attemptId } = await read(driver, 'begin_profile_login', { profileId, approvalId, flow: 'device_code', confirmed: true });
  await read(driver, 'await_profile_login_prompt', { profileId, attemptId });
  await read(driver, 'complete_profile_login', { profileId, attemptId });
  assert.equal(await connection(driver, profileId), 'connected');
  return profileId;
}

const connection = async (driver, id) =>
  (await read(driver, 'list_profiles')).profiles.find(p => p.id === id).connectionState;
const monitoring = async (driver, id) =>
  (await read(driver, 'load_monitoring')).profiles.find(p => p.profileId === id);
const run = async (driver, id) => (await read(driver, 'load_profile_quota', { profileId: id }))?.collectionRunId ?? null;

async function newReading(driver, id, previous, label) {
  await waitFor(async () => {
    const current = await run(driver, id);
    return current !== null && current !== previous && !(await monitoring(driver, id)).readingActive;
  }, label, 45000);
  return run(driver, id);
}

// The first reading of an account that signed in without the screen. The app may read by itself.
async function firstReading(driver, profileId, approvalId) {
  await waitFor(async () => {
    if (await run(driver, profileId)) return true;
    const begun = await driver.invoke('begin_profile_collection_read', { profileId, approvalId });
    if (begun.ok) await driver.invoke('complete_profile_collection_read', { profileId, requestId: begun.value.requestId });
    return false;
  }, 'the first reading', 45000);
  return run(driver, profileId);
}

// OU-MON-001, OU-FLEET-006, AT-97. A tool that is turned off in Settings gets no read, not even
// one that a person asks for. Its saved reading stays.
await journey('codex-off', async (driver, _restart, f) => {
  const approvalId = await approve(driver, f.collection);
  const id = await signIn(driver, f, 'Kept', approvalId);
  await read(driver, 'start_profile_monitoring', { profileId: id, approvalId });
  const saved = await firstReading(driver, id, approvalId);
  // The manual cooldown must be over, or it could cause the refusals below.
  await driver.waitForProfileRefresh(id);

  await setAdapter(driver, 'Codex app-server', false);
  const before = await observed(f, id);
  for (const command of ['begin_profile_collection_read', 'begin_profile_quota_read', 'begin_profile_activity_read', 'start_profile_monitoring']) {
    assert.equal((await driver.invoke(command, { profileId: id, approvalId })).ok, false, command + ' while Codex is off');
  }
  assert.notEqual((await monitoring(driver, id)).state, 'running');
  assert.deepEqual(await observed(f, id), before, 'no Codex process starts');
  assert.equal(await run(driver, id), saved, 'the saved reading stays');

  // The same request works when Codex is on, so only the switch refused it.
  await setAdapter(driver, 'Codex app-server', true);
  const request = await read(driver, 'begin_profile_collection_read', { profileId: id, approvalId });
  assert.equal((await read(driver, 'complete_profile_collection_read', { profileId: id, requestId: request.requestId })).accepted, true);
  assert.notEqual(await run(driver, id), saved);
}, prepare);

// OU-MON-001, SC-055, SC-057. A person signs in and presses nothing else. The account gets one
// reading at once and its 5-minute schedule. Pause still stops it.
await journey('codex-sign-in', async (driver, _restart, f) => {
  const present = (selector, test = 'true') => driver.execute(
    `const node=document.querySelector(arguments[0]);return Boolean(node&&!node.disabled&&node.getClientRects().length&&(${test}));`, [selector]);
  const id = (await read(driver, 'create_profile', { label: 'New' })).profiles[0].id;
  const config = join(home(f, id), 'synthetic-collection-config.json');
  await writeFile(config, JSON.stringify({ mode: 'success', requireLogin: true }), { mode: 0o600 });
  await driver.navigate('settings', 'connection');
  for (const part of ['settings', 'manual']) {
    if (await driver.execute('return !document.querySelector(arguments[0]).closest("details").open;', [`[data-provider-${part}]`])) await driver.click(`[data-provider-${part}]`);
  }
  await driver.type('#provider-executable', f.collection);
  await driver.click('.provider-inspection-form button[type=submit]');
  await waitFor(() => present('#provider-executable-approved'), 'the source review');
  await driver.click('#provider-executable-approved');
  await waitFor(() => present('.provider-approval-form button[type=submit]'), 'the source approval');
  await driver.click('.provider-approval-form button[type=submit]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector(".provider-approval-result"))&&!document.querySelector("#provider-executable-approved");'), 'the approved source');

  await driver.openProfileOptions(id);
  await waitFor(() => present(`[data-login-start="${id}"]`), 'Sign in');
  await driver.click(`[data-login-start="${id}"]`);
  const first = await newReading(driver, id, null, 'one reading after the sign-in');
  await waitFor(async () => (await monitoring(driver, id)).state === 'running', 'automatic refresh without Start monitoring', 10000);
  const status = await monitoring(driver, id);
  assert.ok(status.nextReadInSeconds > 240 && status.nextReadInSeconds <= 300, `next read in ${status.nextReadInSeconds} s`);
  await waitFor(async () => (await monitoring(driver, id)).nextReadInSeconds <= 290, 'ten seconds after the reading', 30000);
  const seen = await observed(f, id);
  assert.deepEqual([seen.reads, seen.signIns], [1, 1], 'one reading, not two');
  assert.equal(await run(driver, id), first);
  assert.deepEqual(await driver.execute('return [...document.querySelectorAll("[role=alert]")].filter(node=>node.getClientRects().length).map(node=>node.textContent);'),
    [], 'a sign-in that worked shows no error');

  await driver.openProfileOptions(id);
  await waitFor(() => present(`[data-monitoring-pause="${id}"]`), 'Pause');
  await driver.click(`[data-monitoring-pause="${id}"]`);
  await waitFor(async () => (await monitoring(driver, id)).state === 'paused', 'paused');
  assert.equal((await monitoring(driver, id)).nextReadInSeconds, null);
}, prepare);

// OU-MON-001/013, OU-FLEET-006, AT-72, AT-97, SC-055, SC-057. After a restart a connected Codex
// account gets one read and its 5-minute schedule. No person approves, signs in or presses Start.
await journey('codex-restart', async (driver, restart, f) => {
  let approvalId = await approve(driver, f.collection);
  const out = await signIn(driver, f, 'Signed out', approvalId);
  approvalId = await approve(driver, f.logout);
  await read(driver, 'sign_out_profile', { profileId: out, approvalId, confirmed: true });
  assert.equal(await connection(driver, out), 'authentication_required');

  approvalId = await approve(driver, f.collection);
  const archived = await signIn(driver, f, 'Archived', approvalId);
  await read(driver, 'set_profile_archived', { id: archived, archived: true });
  const kept = await signIn(driver, f, 'Kept', approvalId);
  await read(driver, 'start_profile_monitoring', { profileId: kept, approvalId });
  const first = await firstReading(driver, kept, approvalId);

  await driver.stop();
  const others = [await observed(f, out), await observed(f, archived)];
  let before = await observed(f, kept);
  driver = await restart();
  const second = await newReading(driver, kept, first, 'one automatic Codex read after the restart');
  const status = await monitoring(driver, kept);
  assert.equal(status.state, 'running');
  assert.ok(status.nextReadInSeconds > 240 && status.nextReadInSeconds <= 300, `next read in ${status.nextReadInSeconds} s`);
  await driver.openProfileReadings(kept);
  await waitFor(() => driver.execute('return Boolean(document.querySelector(arguments[0])?.textContent.includes("75%"));',
    [`[data-quota-saved="${kept}"]`]), 'the reading on screen');
  assert.deepEqual(await observed(f, kept), { starts: before.starts + 1, reads: before.reads + 1, signIns: before.signIns },
    'exactly one read and no sign-in');
  // Accounts of one tool start two seconds apart. After ten seconds on the app's own countdown,
  // every account that wrongly has a schedule has started.
  await waitFor(async () => (await monitoring(driver, kept)).nextReadInSeconds <= 290, 'ten seconds after the read', 30000);
  assert.deepEqual([await observed(f, out), await observed(f, archived)], others, 'signed-out and archived accounts get no read');
  assert.equal((await observed(f, kept)).starts, before.starts + 1, 'no second read');

  // Turned off, the account stays silent through a restart. Turned on, it reads again by itself.
  await setAdapter(driver, 'Codex app-server', false);
  await driver.stop();
  before = await observed(f, kept);
  driver = await restart();
  await driver.navigate('overview');
  assert.notEqual((await monitoring(driver, kept)).state, 'running');
  assert.equal(await run(driver, kept), second);
  await driver.navigate('settings');
  assert.deepEqual(await observed(f, kept), before, 'no read while Codex is off');
  await setAdapter(driver, 'Codex app-server', true);
  await newReading(driver, kept, second, 'an automatic read after Codex is on again');
  assert.deepEqual(await observed(f, kept), { starts: before.starts + 1, reads: before.reads + 1, signIns: before.signIns });
}, prepare);
