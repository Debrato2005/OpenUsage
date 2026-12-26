// SC-061 point 1 and OU-ALERT-001: the two levels of the usage alerts, from the page to the desktop.
// The levels are saved in Rust, survive a restart, a restore and an undo, and move the alerts that go out.
import { EXPECTED_SCHEMA_VERSION } from './schema.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
assert.ok(process.env.OPENUSAGE_NATIVE_BINARY && process.env.OPENUSAGE_NATIVE_EVIDENCE && process.env.OPENUSAGE_NATIVE_ALERT_FIXTURE);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE), seeder = resolve(process.env.OPENUSAGE_NATIVE_ALERT_FIXTURE);
const password = 'OpenUsage synthetic alert levels backup 2026';
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = { requirement: 'NATIVE-ALERT-LEVELS-001', result: 'failed', scope: 'Linux Tauri app under Xvfb with a private workspace, a private notification service and synthetic readings. No real account, credential or network.', closes: [], steps: [], screenshots: [], startedAt: new Date().toISOString() };
let fixture, driver, service, sequence = 0;
const step = text => evidence.steps.push(text);
const call = async (command, args) => { const response = await driver.invoke(command, args); assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`); return response.value; };
const load = () => call('load_notification_preferences');
const submissions = async () => { try { return (await readFile(join(fixture.dirs.control, 'notification-submissions.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };

async function open() {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${++sequence}.log`)); await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready workspace');
  assert.equal((await call('bootstrap')).schemaVersion, EXPECTED_SCHEMA_VERSION);
}
async function close() {
  const queue = [driver.child.pid]; let owned;
  for (let n = 0; queue.length && n < 64; n++) {
    const pid = queue.shift();
    try { if (await readlink(`/proc/${pid}/exe`) === application) { owned = pid; break; } queue.push(...(await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  assert.ok(owned);
  evidence.closes.push(JSON.parse(execFileSync('/usr/bin/python3', [join(repository, 'tests/native/x11-close.py'), String(owned)], { env: fixture.environment, encoding: 'utf8', timeout: 10000 })));
  await waitFor(async () => { try { await readlink(`/proc/${owned}/exe`); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } }, 'genuine native close');
  driver.session = undefined; await driver.stop(); driver = undefined;
}

// A field that is absent means its default. A field that is null or anything else fails the comparison.
const levelsOf = usage => ['lowPercentLeft' in usage ? usage.lowPercentLeft : 20, 'veryLowPercentLeft' in usage ? usage.veryLowPercentLeft : 10];
const withUsage = (value, usage) => ({ ...value, usage: { enabled: value.usage.enabled, profileOverrides: value.usage.profileOverrides, ...usage } });

/** Accepts readings through the storage of the app while the app is closed. The first one of a seed belongs to the window before. */
async function readings(profile, mode, used, window) {
  assert.equal(driver, undefined, 'Close the application before synthetic storage acceptance.');
  const marker = join(fixture.dirs.control, 'alert-fixture.json');
  await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-reset-notifications-v1', profileId: profile.id }), { mode: 0o600, flag: 'wx' });
  try {
    const now = Date.now();
    const times = {
      used, runIds: used.map(() => randomUUID()), acceptedAt: new Date(now).toISOString(),
      observations: used.map((_, index) => new Date(mode === 'threshold-levels-seed' && index === 0 ? now - 120000 : now - (used.length - index) * 1000).toISOString()), ...window,
    };
    const result = JSON.parse(execFileSync(seeder, [fixture.root, profile.id, mode], { input: JSON.stringify({ notificationTimes: times }), encoding: 'utf8', timeout: 30000, env: { PATH: '/usr/bin:/bin', OPENUSAGE_NATIVE_FIXTURE_ROOT: dirname(fixture.root) } }));
    assert.equal(result.synthetic, true); assert.equal(result.schemaVersion, EXPECTED_SCHEMA_VERSION);
    return { states: result.thresholds, used: new Map(times.runIds.map((run, index) => [run, used[index]])) };
  } finally { await rm(marker); }
}
async function restore(fileName, wanted, note) {
  const preview = await call('prepare_restore_preview', { fileName, password });
  assert.equal((await call('apply_restore', { previewId: preview.previewId, confirmed: true })).applied, true);
  await wanted(note);
  return preview.checkpoint.id;
}
async function undo(checkpointId, wanted, note) {
  const preview = await call('prepare_checkpoint_restore_preview', { checkpointId });
  assert.equal((await call('apply_restore', { previewId: preview.previewId, confirmed: true })).applied, true);
  await wanted(note);
}
const SLIDER = `[...document.querySelectorAll('[data-settings-pane=notifications] input[type=range], [data-settings-pane=notifications] [role=slider]')].find(n => (n.getAttribute('aria-label') || n.labels?.[0]?.textContent || document.getElementById(n.getAttribute('aria-labelledby') ?? '')?.textContent || '').trim() === arguments[0])`;
const sliderValue = name => driver.execute(`const n = ${SLIDER}; return n ? Number(n.getAttribute('aria-valuenow') ?? n.value) : null;`, [name]);
async function pressSlider(name, key) {
  assert.equal(await driver.execute(`const n = ${SLIDER}; n.scrollIntoView({ block: 'center' }); n.focus(); return document.activeElement === n;`, [name]), true);
  await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'levels', actions: [{ type: 'keyDown', value: key }, { type: 'keyUp', value: key }] }] });
  await driver.request('DELETE', `/session/${driver.session}/actions`);
}

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(service, 'SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  evidence.application = { path: application, sha256: await hash(application) }; evidence.seederSha256 = await hash(seeder);
  fixture = await createFixture('alert-levels', { fallbackRoot: tmpdir() }); fixture.environment.HOME = join(fixture.root, 'synthetic-home'); await mkdir(fixture.environment.HOME, { mode: 0o700 });
  service = spawn('/usr/bin/python3', [join(repository, 'tests/native/notification-service.py'), fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let ready = '', serviceFailure = ''; service.stdout.on('data', chunk => { ready += chunk; }); service.stderr.on('data', chunk => { serviceFailure += chunk; });
  service.once('error', error => { serviceFailure += error.message; });
  await waitFor(() => { if (serviceFailure) throw new Error(serviceFailure); return ready.includes('private-notifications-ready'); }, 'private notification service');
  await open();
  const accounts = [];
  for (const label of ['Synthetic steps', 'Synthetic jump', 'Synthetic muted']) accounts.push(await driver.addCodexAccount(label, { from: 'accounts' }));
  const [steps, jump, muted] = accounts;

  // 1. Without a choice the levels are 20% and 10% left, which is 80% and 90% used.
  const defaults = await load();
  assert.deepEqual(levelsOf(defaults.usage), [20, 10]);

  // 2. Every whole pair of the two ranges is kept exactly. Everything else is refused and changes nothing.
  for (const [low, veryLow] of [[50, 1], [50, 24], [25, 24], [11, 1], [11, 10], [20, 10]]) {
    const next = withUsage(defaults, { lowPercentLeft: low, veryLowPercentLeft: veryLow });
    assert.deepEqual(levelsOf((await call('save_notification_preferences', { preferences: next })).usage), [low, veryLow]);
    assert.deepEqual(levelsOf((await load()).usage), [low, veryLow]);
  }
  const kept = await load();
  for (const usage of [
    ...[null, '30', 30.5, true, -1, 0, 10, 51, 101].map(low => ({ lowPercentLeft: low, veryLowPercentLeft: 5 })),
    ...[null, '5', 5.5, false, -1, 0, 25, 101].map(veryLow => ({ lowPercentLeft: 50, veryLowPercentLeft: veryLow })),
    { lowPercentLeft: 20, veryLowPercentLeft: 20 }, { lowPercentLeft: 15, veryLowPercentLeft: 16 }, { veryLowPercentLeft: 20 },
    { lowPercentLeft: 30, veryLowPercentLeft: 5, criticalPercentLeft: 1 },
  ]) {
    assert.deepEqual(await driver.invoke('save_notification_preferences', { preferences: withUsage(kept, usage) }), { ok: false, error: 'invalid_arguments' }, JSON.stringify(usage));
    assert.deepEqual(await load(), kept, JSON.stringify(usage));
  }
  // An older caller sends no levels at all, and means the defaults.
  await call('save_notification_preferences', { preferences: withUsage(kept, { lowPercentLeft: 40, veryLowPercentLeft: 12 }) });
  await call('save_notification_preferences', { preferences: withUsage(kept, {}) });
  assert.deepEqual(levelsOf((await load()).usage), [20, 10]);
  step('Defaults, both ends of both ranges, and the default for a caller without levels. Every invalid pair was refused and changed nothing.');

  // 3. The page moves one level at a time, and the workspace holds it.
  const silent = accounts.map(profile => ({ profileId: profile.id, enabled: false }));
  await call('save_notification_preferences', { preferences: { ...withUsage(defaults, { lowPercentLeft: 29, veryLowPercentLeft: 4, enabled: true, profileOverrides: [{ profileId: muted.id, enabled: false }] }),
    reset: { ...defaults.reset, quietEnabled: false, profileOverrides: silent } } });
  await close(); await open();
  await driver.navigate('settings', 'notifications');
  await waitFor(async () => (await sliderValue('Low')) === 29 && (await sliderValue('Very low')) === 4, 'both sliders show the saved levels after a restart');
  await driver.changeNotifications(next => { next.usage.lowPercentLeft = 30; }, () => pressSlider('Low', '\uE014'));
  await driver.changeNotifications(next => { next.usage.veryLowPercentLeft = 5; }, () => pressSlider('Very low', '\uE014'));
  await driver.screenshot(join(output, 'alert-levels.png')); evidence.screenshots.push('alert-levels.png');
  const chosen = await load();
  await close(); await open();
  assert.deepEqual(await load(), chosen, 'a restart keeps the levels');
  step('The sliders showed the saved levels after a restart, and one key press on each saved exactly that level.');

  // 4. A backup holds the levels. A restore brings them back, and Undo takes them away again.
  const levels = (low, veryLow) => async note => assert.deepEqual(levelsOf((await load()).usage), [low, veryLow], note);
  const archive = await call('create_backup', { password });
  await call('save_notification_preferences', { preferences: withUsage(chosen, { lowPercentLeft: 40, veryLowPercentLeft: 12 }) });
  await undo(await restore(archive.fileName, levels(30, 5), 'a restore brings back the levels of the backup'), levels(40, 12), 'Undo brings back the levels before the restore');
  await call('save_notification_preferences', { preferences: chosen });
  assert.deepEqual(await load(), chosen);
  step('A backup, a restore and its Undo each kept the levels of their own moment.');

  // 5. 30% and 5% left are 70% and 95% used. 80% and 90% are no longer levels, and 100% stays one.
  await close();
  const now = Math.floor(Date.now() / 1000), window = { priorResetUnix: now - 60, nextResetUnix: now + 18000 };
  const stepped = await readings(steps, 'threshold-levels-seed', [99, 69, 70, 80, 90, 94, 95, 100], window);
  assert.deepEqual(stepped.states, [[70, 'queued'], [95, 'queued'], [100, 'queued']]);
  const jumped = await readings(jump, 'threshold-levels-seed', [99, 96], window);
  assert.deepEqual(jumped.states, [[70, 'covered'], [95, 'queued']]);
  const silenced = await readings(muted, 'threshold-levels-seed', [99, 96], window), mutedLevels = silenced.states;
  assert.deepEqual(mutedLevels.map(([level]) => level), [70, 95], 'the history keeps what an account that is off reached');
  assert.equal(mutedLevels.some(([, state]) => state === 'queued'), false, 'an account that is off sends nothing');
  await open();
  await waitFor(async () => (await call('load_alert_history')).events.filter(event => event.deliveryState === 'submitted').length === 4, 'four acknowledged alerts', 90000);
  const sent = await submissions(); assert.equal(sent.length, 4);
  const about = profile => sent.filter(row => row.title.startsWith(profile.label)).map(row => Number(/\b(\d+)%/.exec(`${row.title} ${row.body}`)?.[1])).sort((a, b) => a - b);
  assert.deepEqual(about(steps), [70, 95, 100]); assert.deepEqual(about(jump), [95]); assert.deepEqual(about(muted), []);
  step('Readings at 69, 70, 80, 90, 94, 95 and 100% used sent alerts at 70, 95 and 100 only. A jump to 96% sent one. The account that is off sent none.');

  // 6. The page lists the real levels.
  const history = await call('load_alert_history');
  // The label alone hides a level that went off one reading early, so each alert names the reading that raised it.
  const raisedBy = (profile, { used }) => history.events.filter(event => event.profileId === profile.id && event.kind === 'quota_threshold').map(event => [event.thresholdPercent, used.get(event.evidenceRunId) ?? event.evidenceRunId]).sort(([a], [b]) => a - b);
  assert.deepEqual(raisedBy(steps, stepped), [[70, 70], [95, 95], [100, 100]], 'each level goes off at the first reading that reaches it');
  assert.deepEqual(raisedBy(jump, jumped), [[70, 96], [95, 96]], 'one reading passes both levels');
  assert.deepEqual(raisedBy(muted, silenced), [[70, 96], [95, 96]], 'an account that is off keeps the same evidence');
  await driver.navigate('settings', 'notifications');
  await waitFor(() => driver.execute('const all=[...document.querySelectorAll("[data-alert-history-event] strong")].map(n=>n.textContent);return ["70% quota used","95% quota used","100% quota used"].every(text=>all.includes(text))&&!all.some(text=>/^(80|90)%/.test(text));'), 'the history names the levels that were crossed');

  // 7. A level that moves later does not raise an old crossing again, and neither does a second crossing, a restore or an undo.
  await driver.changeNotifications(next => { next.usage.lowPercentLeft = 31; }, () => pressSlider('Low', '\uE014'));
  const second = await call('create_backup', { password });
  await close();
  await readings(steps, 'threshold-levels-followup', [60, 72, 96, 100], window);
  await open();
  const pass = await call('notification_dispatch_passes');
  await waitFor(async () => (await call('notification_dispatch_passes')) > pass, 'notification dispatcher pass', 30000);
  assert.deepEqual(await call('load_alert_history'), history);
  const same = async note => { assert.deepEqual(await call('load_alert_history'), history, note); await levels(31, 5)(note); };
  await undo(await restore(second.fileName, same, 'a restore keeps the history with its own levels'), same, 'Undo keeps the history with its own levels');
  assert.equal((await submissions()).length, 4);
  step('A changed level, a second crossing, a restore and its Undo sent no alert again and left the history as it was.');
  await close();
  assert.equal(await hash(application), evidence.application.sha256); evidence.result = 'passed';
} catch (error) {
  evidence.error = String(error?.stack ?? error);
  if (driver?.session) try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {}
  process.exitCode = 1;
} finally {
  try { await driver?.stop(); }
  finally {
    stopGroup(service, 'SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); if (fixture) await rm(fixture.root, { recursive: true, force: true });
    evidence.finishedAt = new Date().toISOString(); await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
    console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`); if (evidence.error) console.error(evidence.error);
  }
}
