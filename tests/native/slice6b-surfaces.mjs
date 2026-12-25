// Slice 6b native acceptance journey (AT-151 widget/tray/icon parts, OU-PORT-003–006, OU-UI-024,
// OU-PROJ-003, OU-ALERT-020–021, SC-049, SC-050 item 8, SC-067).
//
// Drives the real built `openusage-desktop`, `openusage-background` and `openusage` CLI on a
// private encrypted workspace with a private D-Bus tray host and notification service.
// Zero real accounts, zero network, zero real OS notifications, zero sleeps.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktop } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
assert.ok(
  process.env.OPENUSAGE_NATIVE_BINARY &&
  process.env.OPENUSAGE_NATIVE_EVIDENCE &&
  process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE &&
  (process.env.OPENUSAGE_NATIVE_CLI || process.env.OPENUSAGE_CLI_BINARY),
);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const seeder = resolve(process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE);
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
const emailLabel = 'synth-owner@example.invalid';
const projectCanary = 'alpha-secret-client';
const evidence = {
  requirement: 'SLICE-6B-SURFACES-AT-151',
  scope: 'Linux Tauri binary under Xvfb with private D-Bus tray host and notification service, synthetic readings and logs. No real accounts or network.',
  result: 'failed',
  steps: [],
};

let fixture, driver, bg, app;
const services = [];
const step = text => { evidence.steps.push(text); console.log(`ok - ${text}`); };
const call = async (command, args) => {
  const response = await driver.invoke(command, args);
  assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`);
  return response.value;
};
const tray = () => JSON.parse(execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'read', fixture.root], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
const clickTray = item => execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'click', fixture.root, item], { env: fixture.environment, encoding: 'utf8', timeout: 30000 });
const menuLabels = state => state.menu.map(item => item.label);
const submissions = async () => {
  try {
    return (await readFile(join(fixture.dirs.control, 'notification-submissions.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
};
async function startService(script, ready, extra = []) {
  const child = spawn(python, [join(repository, script), ...extra, fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  services.push(child);
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  await waitFor(() => { if (err && !out.includes(ready)) throw new Error(err); return out.includes(ready); }, ready);
  return child;
}
async function helpersGone(when) {
  await waitFor(async () => (await app.processes()).filter(p => p.helper).length === 0, `web view helpers gone after ${when}`, 30000);
}
async function openDriver(seq) {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${seq}.log`));
  await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready workspace');
}

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => {
  driver?.kill('SIGKILL');
  bg?.kill('SIGKILL');
  for (const child of services) stopGroup(child, 'SIGKILL');
  stopGroup(fixture?.bus, 'SIGKILL');
});

try {
  evidence.application = { path: application, sha256: createHash('sha256').update(await readFile(application)).digest('hex') };
  fixture = await createFixture('slice6b');
  fixture.environment.HOME = join(fixture.root, 'home');
  fixture.environment.OPENUSAGE_NATIVE_LOG_HOME = join(fixture.root, 'logs');
  await mkdir(fixture.environment.HOME, { mode: 0o700 });
  const projDir = join(fixture.root, 'logs/.claude/projects', `-home-synthetic-${projectCanary}`);
  await mkdir(projDir, { recursive: true, mode: 0o700 });
  await writeFile(join(projDir, 's1.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: '2026-12-20T06:00:00.000Z', cwd: `/home/synthetic/${projectCanary}`,
    sessionId: 's1', requestId: 'r1', version: '2.0.0',
    message: { role: 'assistant', id: 'm1', model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 800, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  }) + '\n', { mode: 0o600 });

  app = desktop(fixture, application);
  let notifService = await startService('tests/native/notification-service.py', 'private-notifications-ready');
  let trayService = await startService('tests/native/tray-host.py', 'private-tray-host-ready', ['serve']);

  // 1. Separate widget-only start on empty private home with off-screen saved bounds:
  // recovers onto visible screen, no forced dashboard, one collector (OU-PORT-004, OU-PORT-006, AT-151).
  const cfgDir = join(fixture.dirs.config, 'app.openusage.desktop');
  await mkdir(cfgDir, { recursive: true, mode: 0o700 });
  await writeFile(join(cfgDir, 'surfaces.v1.json'), JSON.stringify({
    presentationMode: false,
    surfaces: [{
      id: 'desk-a', kind: 'widget', name: 'Desk A', enabled: true,
      scope: { profiles: [], providers: [], limits: [] },
      metrics: { showPercent: true, showReset: true, showTools: true, showAge: true },
      order: [], hidden: [], direction: 'remaining', density: 'compact', view: 'expanded',
      columns: 1, pageSize: 12, cycleEnabled: false, cycleSeconds: 15,
      paceState: true, paceMark: true, paceProjection: true, accent: 'neutral',
      monitor: null, bounds: { x: 99999, y: 99999, width: 420, height: 520 },
    }],
  }), { mode: 0o600 });
  const widgetProc = spawn(application, ['--widget', '--instance', 'desk-a'], { env: fixture.environment, detached: true, stdio: 'ignore' });
  await waitFor(() => app.windows().some(w => w.title.startsWith('OpenUsage widget')), 'standalone widget window without dashboard', 30000);
  assert.equal(app.dashboards().length, 0, 'widget-only start must not force dashboard open');
  assert.equal((await app.own()).length, 1, 'single collector process');
  const firstWidget = app.windows().find(w => w.title.startsWith('OpenUsage widget'));
  if (firstWidget && typeof firstWidget.x === 'number' && typeof firstWidget.y === 'number') {
    assert.ok(firstWidget.x < 4000 && firstWidget.y < 4000, `off-screen widget was not recovered: x=${firstWidget.x}, y=${firstWidget.y}`);
  }
  step('Widget-only start recovered off-screen bounds, opened no forced dashboard, and kept one collector.');

  // Launch second independent widget instance without spawning a second collector.
  const secondLaunch = spawn(application, ['--widget', '--instance', 'desk-b'], { env: fixture.environment, stdio: 'ignore' });
  const secondCode = await new Promise(done => secondLaunch.once('exit', done));
  assert.equal(secondCode, 0);
  await waitFor(() => app.windows().filter(w => w.title.startsWith('OpenUsage widget')).length >= 2, 'second widget window', 30000);
  assert.equal((await app.own()).length, 1, 'second widget must not start another collector');
  clickTray('Quit OpenUsage');
  await app.ended('Quit from widget-only session');
  widgetProc.kill('SIGKILL');
  step('Two widget instances shared one collector and Quit exited cleanly.');

  // 2. Open dashboard, create account with email-like label, seed quota + renewal alert.
  await openDriver(1);
  await driver.openProfileCreate();
  await driver.type('#profile-label', emailLabel);
  await driver.click('.profile-create-form button[type=submit]');
  await waitFor(async () => (await call('list_profiles')).profiles.some(p => p.label === emailLabel), 'profile created');
  const profile = (await call('list_profiles')).profiles.find(p => p.label === emailLabel);
  await driver.stop(); driver = undefined;

  const now = Date.now(), day = 86_400_000, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const marker = join(fixture.dirs.control, 'tray-fixture.json');
  await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-tray-v1', profileId: profile.id }), { mode: 0o600, flag: 'wx' });
  execFileSync(seeder, [fixture.root, profile.id], {
    input: JSON.stringify({ observedAt: new Date(now).toISOString(), primaryResetUnix: Math.floor(now / 1000) + 7200, secondaryResetUnix: Math.floor(now / 1000) + 3 * 86400, startDate: iso(now - 29 * day), renewalDate: iso(now + day) }),
    encoding: 'utf8', timeout: 30000, env: { PATH: '/usr/bin:/bin' },
  });
  await rm(marker);

  // 3. SC-050 item 8 tray menu (no Refresh now) + Icon-only mode (OU-UI-024) + surfaces.v1.json (0o600).
  await openDriver(2);
  let state;
  await waitFor(() => { state = tray(); return menuLabels(state).includes('Quit OpenUsage') && menuLabels(state).includes('Open dashboard'); }, 'tray menu populated', 30000);
  assert.ok(menuLabels(state).includes('Open panel'), 'Open panel present');
  assert.equal(menuLabels(state).includes('Refresh now'), false, 'SC-050 item 8 forbids Refresh now in tray menu');

  const trayState = await call('load_tray');
  await call('save_tray_preferences', { preferences: { ...trayState.preferences, label: false } });
  await waitFor(() => tray().label === '', 'icon-only clears tray text label', 15000);
  assert.ok(tray().icon, 'icon-only still serves a readable meter icon file');
  step('SC-050 tray menu has no Refresh now, and icon-only mode cleared label while keeping the icon.');

  // 4. Snooze suppresses renewal alert while test notification delivers via D-Bus (SC-049, OU-ALERT-021).
  const snoozed = await call('set_notification_snooze', { duration: '1h' });
  assert.ok(snoozed.snoozeUntilUtc, 'snooze saved an expiry timestamp');
  const testAccepted = await call('send_test_notification');
  assert.equal(testAccepted.outcome, 'accepted', 'test notification accepted by private D-Bus service');
  await waitFor(async () => (await submissions()).length >= 1, 'test notification recorded');

  // Stop notification service -> test notification returns unavailable without stalling UI.
  stopGroup(notifService, 'SIGTERM');
  const testUnavailable = await call('send_test_notification');
  assert.equal(testUnavailable.outcome, 'unavailable', 'missing notification service returns unavailable promptly');
  notifService = await startService('tests/native/notification-service.py', 'private-notifications-ready');

  // 5. Presentation mode hides email-like label & project canary on tray and persists in surfaces.v1.json.
  await call('set_presentation_mode', { enabled: true });
  const surfacesPath = join(fixture.dirs.config, 'app.openusage.desktop/surfaces.v1.json');
  assert.equal((await stat(surfacesPath)).mode & 0o777, 0o600, 'surfaces.v1.json must be private 0600');
  await waitFor(() => {
    const labels = menuLabels(tray()).join('\n');
    return !labels.includes(emailLabel) && !labels.includes(projectCanary);
  }, 'presentation mode hides private identifiers in tray menu', 15000);
  step('Presentation mode wrote 0600 surfaces.v1.json and hid private identifiers in the tray.');

  // 6. Close dashboard: web view helpers end cleanly while tray stays alive; snoozed renewal is NOT sent.
  for (const title of app.windows().map(w => w.title)) app.close(title);
  await waitFor(() => app.windows().length === 0, 'all windows closed', 30000);
  await helpersGone('closing to tray');
  const sentDuringSnooze = await submissions();
  assert.equal(sentDuringSnooze.some(n => n.title.includes('Subscription date')), false, 'snoozed renewal alert must not be sent');
  step('Closing dashboard released web view helpers while snoozed renewal stayed suppressed.');

  // 7. Lose tray host -> reopen dashboard reaches fallback without stranding hidden process (OU-PORT-005).
  clickTray('Quit OpenUsage');
  await app.ended('Quit after snooze check');
  driver.session = undefined; await driver.stop(); driver = undefined;

  stopGroup(trayService, 'SIGTERM');
  await openDriver(3);
  assert.equal((await call('load_tray')).available, false, 'missing tray host reported accurately');
  for (const title of app.windows().map(w => w.title)) app.close(title);
  await app.ended('closing dashboard without tray host exits instead of stranding');
  driver.session = undefined; await driver.stop(); driver = undefined;
  step('Missing tray host exited cleanly instead of stranding a hidden process.');

  // Reconnect tray host -> background start recovers icon-only tray cleanly and Quit ends with exit 0.
  trayService = await startService('tests/native/tray-host.py', 'private-tray-host-ready', ['serve']);
  bg = spawn(application, ['--background'], { env: fixture.environment, detached: true, stdio: 'ignore' });
  await waitFor(() => {
    try { return tray().icon !== null && tray().label === ''; } catch { return false; }
  }, 'tray recovered after host reconnect', 45000);
  clickTray('Quit OpenUsage');
  await app.ended('Quit after reconnect');
  await waitFor(() => bg.exitCode !== null || bg.signalCode !== null, 'background exit code', 10000);
  assert.equal(bg.signalCode ?? bg.exitCode, 0);
  bg = undefined;
  evidence.result = 'passed';
} catch (error) {
  evidence.error = error.stack ?? String(error);
  process.exitCode = 1;
} finally {
  if (driver) { try { await driver.stop(); } catch {} }
  for (const child of services) stopGroup(child);
  stopGroup(fixture?.bus);
  await writeFile(join(output, 'slice6b-surfaces.json'), JSON.stringify(evidence, null, 2), { mode: 0o600 });
  if (fixture) {
    try { await waitFor(async () => (await app.processes()).length === 0, 'fixture processes exited', 10000); }
    catch { for (const { pid } of await app.processes()) { try { process.kill(pid, 'SIGKILL'); } catch {} } }
    await rm(fixture.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
  console.log(evidence.result === 'passed' ? 'Slice 6b surfaces journey passed.' : `Slice 6b surfaces journey failed: ${evidence.error}`);
}
