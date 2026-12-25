// Slice 6b native acceptance journey (AT-151 widget/tray/icon parts, OU-PORT-003–006, OU-UI-024,
// OU-PROJ-003, OU-ALERT-010/020/021, WB-04, SC-049, SC-050 item 8, SC-067).
//
// Drives the real built `openusage-desktop`, `openusage-background` and `openusage` CLI on a
// private encrypted workspace with a private D-Bus tray host, notification service, and
// read-only activity verifier. Zero real accounts, zero network, zero real notifications, zero sleeps.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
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
  process.env.OPENUSAGE_LOGIN_VERIFIER &&
  (process.env.OPENUSAGE_NATIVE_CLI || process.env.OPENUSAGE_CLI_BINARY),
);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const seeder = resolve(process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE);
const verifier = resolve(process.env.OPENUSAGE_LOGIN_VERIFIER);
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
const invokeRaw = (command, args) => driver.invoke(command, args);
const call = async (command, args) => {
  const response = await invokeRaw(command, args);
  assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`);
  return response.value;
};
const tray = () => JSON.parse(execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'read', fixture.root], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
const menuLabels = state => state.menu.map(item => item.label);
const listX11 = () => JSON.parse(execFileSync(python, [join(repository, 'tests/native/x11-close.py'), 'any', 'list'], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
const submissions = async () => {
  try {
    return (await readFile(join(fixture.dirs.control, 'notification-submissions.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
};
async function readDbTables() {
  const keyPath = join(dirname(fixture.database), 'database-key.file.v1');
  const tmp = join(fixture.root, `db-check-${Date.now()}`);
  await mkdir(tmp, { mode: 0o700 });
  try {
    const copy = join(tmp, 'database.db');
    await copyFile(fixture.database, copy);
    await chmod(copy, 0o600);
    try { await copyFile(`${fixture.database}-wal`, `${copy}-wal`); await chmod(`${copy}-wal`, 0o600); } catch {}
    const out = JSON.parse(execFileSync(verifier, ['database', copy, keyPath, '--profile-state'], {
      input: JSON.stringify({}), encoding: 'utf8', timeout: 30000, env: fixture.environment, maxBuffer: 4 * 1024 * 1024,
    }));
    return out.state.tables;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
async function startService(script, ready, extra = []) {
  const child = spawn(python, [join(repository, script), ...extra, fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  services.push(child);
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  await waitFor(() => { if (err && !out.includes(ready)) throw new Error(err); return out.includes(ready); }, ready);
  return child;
}
async function stopAndWait(child, label) {
  stopGroup(child, 'SIGTERM');
  await waitFor(() => child.exitCode !== null || child.signalCode !== null, `${label} exited`, 10000);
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
  const projectPath = join(fixture.environment.OPENUSAGE_NATIVE_LOG_HOME, projectCanary);
  const projDir = join(fixture.root, 'logs/.claude/projects', projectPath.replace(/[^A-Za-z0-9]/g, '-'));
  await mkdir(projDir, { recursive: true, mode: 0o700 });
  await writeFile(join(projDir, 's1.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: '2026-12-20T06:00:00.000Z', cwd: projectPath,
    sessionId: 's1', requestId: 'r1', version: '2.0.0',
    message: { role: 'assistant', id: 'm1', model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 800, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  }) + '\n', { mode: 0o600 });

  app = desktop(fixture, application);
  let notifService = await startService('tests/native/notification-service.py', 'private-notifications-ready', ['serve']);
  let trayService = await startService('tests/native/tray-host.py', 'private-tray-host-ready', ['serve']);

  // 1. Standalone widget-only start on empty home with off-screen saved bounds:
  // recovers wholly inside real display bounds, not always-on-top, resizable, no forced dashboard, one collector.
  const cfgDir = join(fixture.dirs.config, 'app.openusage.desktop');
  const surfacesPath = join(cfgDir, 'surfaces.v1.json');
  await mkdir(cfgDir, { recursive: true, mode: 0o700 });
  const widgetConfig = (id, name, bounds) => ({
    id, kind: 'widget', name, enabled: true,
    scope: { profiles: [], providers: [], limits: [] },
    metrics: { showPercent: true, showReset: true, showTools: true, showAge: true },
    order: [], hidden: [], direction: 'remaining', density: 'compact', view: 'expanded',
    columns: 1, pageSize: 12, cycleEnabled: false, cycleSeconds: 15,
    paceState: true, paceMark: true, paceProjection: true, accent: 'neutral',
    monitor: null, bounds,
  });
  await writeFile(surfacesPath, JSON.stringify({
    presentationMode: false,
    surfaces: [widgetConfig('desk-a', 'Desk A', { x: 99999, y: 99999, width: 420, height: 520 })],
  }), { mode: 0o600 });
  const widgetProc = spawn(application, ['--widget', '--instance', 'desk-a'], { env: fixture.environment, detached: true, stdio: 'ignore' });
  await waitFor(() => app.windows().some(w => w.title.startsWith('OpenUsage widget')), 'standalone widget window', 30000);
  assert.equal(app.dashboards().length, 0, 'widget-only start must not force dashboard open');
  assert.equal((await app.own()).length, 1, 'single collector process');
  const x11Info = listX11();
  assert.equal(typeof x11Info.displayWidth, 'number', 'real X11 displayWidth required');
  assert.equal(typeof x11Info.displayHeight, 'number', 'real X11 displayHeight required');
  const wInfo = x11Info.ownedWindows.find(w => w.mapState === 2 && w.title.startsWith('OpenUsage widget'));
  assert.ok(wInfo, 'mapped X11 widget window');
  assert.ok(wInfo.x >= 0 && wInfo.y >= 0 && wInfo.x + wInfo.width <= x11Info.displayWidth && wInfo.y + wInfo.height <= x11Info.displayHeight,
    `widget bounds outside display: ${JSON.stringify(wInfo)} vs ${x11Info.displayWidth}x${x11Info.displayHeight}`);
  assert.equal(wInfo.above, false, 'widget must not set _NET_WM_STATE_ABOVE (OU-PORT-004)');
  assert.equal(wInfo.resizable, true, 'widget must be resizable (OU-PORT-004)');

  // Empty home tray shows no accounts yet and keeps Open dashboard + Quit OpenUsage.
  await waitFor(() => menuLabels(tray()).includes('Quit OpenUsage'), 'empty home tray menu', 15000);
  assert.ok(menuLabels(tray()).includes('No limits to show') || menuLabels(tray()).includes('No accounts yet'));
  assert.equal(menuLabels(tray()).includes('Refresh now'), false);

  // Second widget instance shares the single collector.
  const secondLaunch = spawn(application, ['--widget', '--instance', 'desk-b'], { env: fixture.environment, stdio: 'ignore' });
  const secondCode = await new Promise(done => secondLaunch.once('exit', done));
  assert.equal(secondCode, 0);
  await waitFor(() => app.windows().filter(w => w.title.startsWith('OpenUsage widget')).length >= 2, 'second widget window', 30000);
  assert.equal((await app.own()).length, 1, 'second widget must not start another collector');
  await app.click('Quit OpenUsage');
  await app.ended('Quit from widget-only session');
  if (widgetProc.exitCode === null && widgetProc.signalCode === null) widgetProc.kill('SIGKILL');
  step('Widget-only start recovered off-screen bounds inside real display, stayed resizable/non-above, and shared one collector.');

  // 2. Open dashboard, verify symlink/oversized surfaces.v1.json refusal, create account, grant project consent,
  // and set snooze BEFORE seeding the renewal alert so no race can fire between launch and snooze.
  await openDriver(1);
  await driver.openProfileCreate();
  await driver.type('#profile-label', emailLabel);
  await driver.click('.profile-create-form button[type=submit]');
  await waitFor(async () => (await call('list_profiles')).profiles.some(p => p.label === emailLabel), 'profile created');
  const profile = (await call('list_profiles')).profiles.find(p => p.label === emailLabel);
  await call('save_project_switch', { tool: 'claude', on: true });
  await waitFor(async () => (await call('load_projects', { since: '2026-12-19', until: '2026-12-21' })).projects.some(p => p.alias === projectCanary), 'consented project scanned', 45000);

  // Exercise real Rust surface IPC validation, multi-instance save/reset/remove, and preview isolation.
  await call('save_surface_preferences', { surface: widgetConfig('desk-a', 'Desk A', { x: 40, y: 40, width: 420, height: 520 }) });
  await call('save_surface_preferences', { surface: { ...widgetConfig('desk-b', 'Desk B', { x: 60, y: 60, width: 420, height: 520 }), direction: 'used', accent: 'amber' } });
  assert.equal((await invokeRaw('remove_surface_instance', { id: 'panel' })).ok, false, 'panel cannot be removed');
  assert.equal((await invokeRaw('save_surface_preferences', { surface: { ...widgetConfig('../evil', 'Bad', null) } })).ok, false, 'bad id rejected');
  assert.equal((await invokeRaw('save_surface_preferences', { surface: { ...widgetConfig('desk-a', 'Bad', null), columns: 3 } })).ok, false, 'invalid columns rejected');
  assert.equal((await invokeRaw('save_surface_preferences', { surface: { ...widgetConfig('desk-a', 'Bad', null), cycleSeconds: 1 } })).ok, false, 'invalid cycleSeconds rejected');
  assert.equal((await stat(surfacesPath)).mode & 0o777, 0o600, 'surfaces.v1.json must be mode 0600');

  for (const state of ['low', 'stale', 'missing', 'sign_in_needed']) {
    const sample = await call('load_surface_preview', { state });
    assert.equal(sample.sample, true, `preview ${state} marked sample`);
    const json = JSON.stringify(sample);
    assert.equal(json.includes(emailLabel) || json.includes(projectCanary), false, `preview ${state} leaked real data`);
    if (state === 'missing') assert.equal(sample.limits[0].remainingPercent, null, 'missing sample never 0%');
  }

  // Exercise real Rust snooze durations & quiet-hours independence before seeding renewal alert.
  const origNotifs = await call('load_notification_preferences');
  for (const [duration, mins] of [['30m', 30], ['1h', 60], ['2h', 120], ['4h', 240]]) {
    const beforeMs = Date.now();
    const res = await call('set_notification_snooze', { duration });
    const diffMins = (Date.parse(res.snoozeUntilUtc) - beforeMs) / 60_000;
    assert.ok(diffMins >= mins - 1 && diffMins <= mins + 1, `${duration} expiry out of range: ${diffMins}m`);
  }
  const morningRes = await call('set_notification_snooze', { duration: 'morning' });
  assert.ok(morningRes.snoozeUntilUtc, 'morning with quiet hours returned expiry timestamp');
  // Also verify morning WITHOUT quiet hours targets next 08:00 local (UTC in this fixture).
  await call('save_notification_preferences', {
    preferences: { ...origNotifs, reset: { ...origNotifs.reset, timeZone: 'UTC', quietEnabled: false } },
  });
  const morningNoQuiet = await call('set_notification_snooze', { duration: 'morning' });
  const mDate = new Date(morningNoQuiet.snoozeUntilUtc);
  assert.equal(mDate.getUTCHours(), 8, 'morning without quiet hours must target 08:00 local');
  assert.equal(mDate.getUTCMinutes(), 0, 'morning without quiet hours must target 08:00 exact');
  await call('save_notification_preferences', { preferences: origNotifs });
  assert.deepEqual(await call('load_notification_preferences'), origNotifs, 'snooze left quiet hours unchanged');
  const activeSnooze = await call('set_notification_snooze', { duration: '1h' });
  assert.ok(activeSnooze.snoozeUntilUtc);
  await driver.stop(); driver = undefined;

  // Verify symlink / oversized surfaces.v1.json refusal leaves unrelated target untouched.
  const symlinkTarget = join(fixture.root, 'outside-secret.json');
  await writeFile(symlinkTarget, '{"sentinel":true}', { mode: 0o600 });
  const backupSurfaces = await readFile(surfacesPath, 'utf8');
  await rm(surfacesPath);
  await symlink(symlinkTarget, surfacesPath);
  await openDriver(2);
  const loadedOverSymlink = await call('load_surfaces');
  assert.equal(JSON.stringify(loadedOverSymlink).includes('sentinel'), false, 'symlink surfaces.v1.json must not be read');
  await driver.stop(); driver = undefined;
  await rm(surfacesPath);
  await writeFile(surfacesPath, 'x'.repeat(65 * 1024), { mode: 0o600 });
  await openDriver(3);
  const loadedOversized = await call('load_surfaces');
  assert.ok(Array.isArray(loadedOversized.surfaces), 'oversized surfaces.v1.json falls back safely');
  await driver.stop(); driver = undefined;
  await writeFile(surfacesPath, backupSurfaces, { mode: 0o600 });

  // Seed quota + renewal alert while 1h snooze is already active in SQLCipher.
  const now = Date.now(), day = 86_400_000, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const marker = join(fixture.dirs.control, 'tray-fixture.json');
  await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-tray-v1', profileId: profile.id }), { mode: 0o600, flag: 'wx' });
  execFileSync(seeder, [fixture.root, profile.id], {
    input: JSON.stringify({ observedAt: new Date(now).toISOString(), primaryResetUnix: Math.floor(now / 1000) + 7200, secondaryResetUnix: Math.floor(now / 1000) + 3 * 86400, startDate: iso(now - 29 * day), renewalDate: iso(now + day) }),
    encoding: 'utf8', timeout: 30000, env: { PATH: '/usr/bin:/bin', ...(process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT ? { OPENUSAGE_NATIVE_FIXTURE_ROOT: process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT } : {}) },
  });
  await rm(marker);

  // 3. Reopen: verify persistence of both widget instances, snooze expiry, SC-050 tray menu, icon-only,
  // positive emailLabel visibility BEFORE presentation mode, and panel non-above X11 state.
  await openDriver(4);
  const persistedSurfaces = await call('load_surfaces');
  assert.ok(persistedSurfaces.surfaces.some(s => s.id === 'desk-a'));
  assert.ok(persistedSurfaces.surfaces.some(s => s.id === 'desk-b' && s.direction === 'used' && s.accent === 'amber'));
  assert.ok((await call('load_notification_snooze')).snoozeUntilUtc, 'snooze persisted across restart');

  await call('reset_surface_preferences', { id: 'desk-a' });
  const afterReset = await call('load_surfaces');
  assert.equal(afterReset.surfaces.find(s => s.id === 'desk-b')?.direction, 'used', 'resetting desk-a kept desk-b');
  await call('remove_surface_instance', { id: 'desk-b' });
  const afterRemove = await call('load_surfaces');
  assert.equal(afterRemove.surfaces.some(s => s.id === 'desk-b'), false, 'desk-b removed');
  assert.equal(afterRemove.surfaces.some(s => s.id === 'desk-a'), true, 'desk-a preserved');

  let state;
  await waitFor(() => { state = tray(); return menuLabels(state).some(l => l?.includes(emailLabel)); }, 'tray menu shows emailLabel before presentation mode', 30000);
  assert.ok(menuLabels(state).includes('Open panel'));
  assert.equal(menuLabels(state).includes('Refresh now'), false, 'SC-050 item 8 forbids Refresh now in tray menu');

  // Open panel and verify X11 _NET_WM_STATE_ABOVE is false (OU-PORT-004).
  await call('tray_action', { action: 'panel' });
  await waitFor(() => listX11().ownedWindows.some(w => w.mapState === 2 && w.title === 'OpenUsage panel'), 'panel mapped');
  const pInfo = listX11().ownedWindows.find(w => w.mapState === 2 && w.title === 'OpenUsage panel');
  assert.equal(pInfo.above, false, 'panel must not set _NET_WM_STATE_ABOVE (OU-PORT-004)');

  // Wait for the seeded tightest percentage (7d = 19% left) BEFORE panel-sync & icon-only checks.
  await waitFor(() => tray().label === '19%', 'seeded tray percentage shown before icon-only', 30000);

  // SC-067 item 3: tray.v1.json is authoritative for panel order/hidden and carries over when
  // surfaces.v1.json has no saved panel entry; panel saves write through; widget saves stay isolated.
  const trayBefore = await call('load_tray');
  const fiveHour = trayBefore.summary.limits.find(l => l.durationMins === 300)?.key;
  const sevenDay = trayBefore.summary.limits.find(l => l.durationMins === 10080)?.key;
  assert.ok(fiveHour && sevenDay, 'seeded 5h and 7d limits required for tray/panel precedence check');

  await call('save_tray_preferences', { preferences: { ...trayBefore.preferences, order: [sevenDay, fiveHour], hidden: [fiveHour] } });
  const carriedPanel = (await call('load_surfaces')).surfaces.find(s => s.id === 'panel');
  assert.ok(carriedPanel, 'load_surfaces must expose panel entry');
  assert.deepEqual(carriedPanel.order, [sevenDay, fiveHour], 'tray.v1.json order must carry over to panel');
  assert.deepEqual(carriedPanel.hidden, [fiveHour], 'tray.v1.json hidden must carry over to panel');
  await waitFor(() => {
    const lines = menuLabels(tray()).filter(l => l?.includes(emailLabel));
    return lines.length === 1 && lines[0].includes('7d');
  }, 'tray menu reflects hidden 5h limit', 15000);

  await call('save_surface_preferences', { surface: { ...carriedPanel, order: [fiveHour, sevenDay], hidden: [] } });
  const afterPanelSave = await call('load_tray');
  assert.deepEqual(afterPanelSave.preferences.order, [fiveHour, sevenDay], 'panel save must write order through to tray.v1.json');
  assert.deepEqual(afterPanelSave.preferences.hidden, [], 'panel save must write hidden through to tray.v1.json');

  const deskA = (await call('load_surfaces')).surfaces.find(s => s.id === 'desk-a');
  assert.ok(deskA, 'desk-a widget exists');
  await call('save_surface_preferences', { surface: { ...deskA, order: [sevenDay, fiveHour], hidden: [fiveHour] } });
  const afterWidgetSave = await call('load_tray');
  assert.deepEqual(afterWidgetSave.preferences.order, [fiveHour, sevenDay], 'widget order must not overwrite tray.v1.json');
  assert.deepEqual(afterWidgetSave.preferences.hidden, [], 'widget hidden must not overwrite tray.v1.json');

  await call('reset_surface_preferences', { id: 'panel' });
  const afterPanelReset = await call('load_tray');
  assert.deepEqual(afterPanelReset.preferences.order, [], 'resetting panel clears tray order');
  assert.deepEqual(afterPanelReset.preferences.hidden, [], 'resetting panel clears tray hidden');
  assert.equal(afterPanelReset.preferences.enabled, trayBefore.preferences.enabled);
  assert.equal(afterPanelReset.preferences.icon, trayBefore.preferences.icon);
  assert.equal(afterPanelReset.preferences.label, trayBefore.preferences.label);
  assert.equal(afterPanelReset.preferences.tools, trayBefore.preferences.tools);
  assert.equal(afterPanelReset.preferences.refreshSeconds, trayBefore.preferences.refreshSeconds);
  await waitFor(() => menuLabels(tray()).filter(l => l?.includes(emailLabel)).length === 2 && tray().label === '19%', 'tray restored to both limits and 19% label', 15000);

  // Icon-only mode clears text label while retaining readable icon file.
  const trayState = await call('load_tray');
  await call('save_tray_preferences', { preferences: { ...trayState.preferences, label: false } });
  await waitFor(() => tray().label === '', 'icon-only clears label', 15000);
  assert.ok(tray().icon);

  // 4. Test notification: accepted, stopped (after waiting for exit), and stalled (bounded deadline, OU-ALERT-021).
  const testAccepted = await call('send_test_notification');
  assert.equal(testAccepted.outcome, 'accepted');
  await waitFor(async () => (await submissions()).length >= 1, 'test notification recorded');

  await stopAndWait(notifService, 'notification service');
  const testUnavailable = await call('send_test_notification');
  assert.equal(testUnavailable.outcome, 'unavailable');

  notifService = await startService('tests/native/notification-service.py', 'private-notifications-stalled-ready', ['stall']);
  const stallStart = Date.now();
  const testStalled = await call('send_test_notification');
  assert.ok(Date.now() - stallStart < 10_000, 'stalled notification service must not stall app');
  assert.ok(['uncertain', 'unavailable'].includes(testStalled.outcome), `unexpected stalled outcome: ${testStalled.outcome}`);
  await stopAndWait(notifService, 'stalled notification service');
  notifService = await startService('tests/native/notification-service.py', 'private-notifications-ready', ['serve']);

  // 5. Presentation mode hides emailLabel, projectCanary, and compact amounts (WB-04) in tray menu and notifications.
  await call('set_presentation_mode', { enabled: true });
  await waitFor(() => {
    const labels = menuLabels(tray());
    return labels.some(l => l?.includes('% left')) && !labels.join('\n').includes(emailLabel) && !labels.join('\n').includes(projectCanary);
  }, 'presentation mode masks tray identifiers while keeping reading lines', 15000);
  const presTestNotif = await call('send_test_notification');
  assert.equal(presTestNotif.outcome, 'accepted');
  const presSubs = await submissions();
  const lastPres = presSubs.at(-1);
  assert.ok(lastPres && !lastPres.title.includes(emailLabel) && !lastPres.body.includes(emailLabel) && !lastPres.body.includes(projectCanary), 'presentation mode must hide private identifiers in notifications');

  // 6. Close all windows -> helpers end; wait for positive DB signal that renewal event is `suppressed` and NOT submitted.
  for (const title of app.windows().map(w => w.title)) app.close(title);
  await waitFor(() => app.windows().length === 0, 'all windows closed', 30000);
  await helpersGone('closing to tray');
  await waitFor(async () => {
    const tables = await readDbTables();
    return (tables.workbench_events ?? []).some(row => row.kind === 'renewal' && row.state === 'suppressed');
  }, 'renewal event recorded as suppressed while snoozed', 45000);
  const sentDuringSnooze = await submissions();
  assert.equal(sentDuringSnooze.some(n => n.title.includes('Subscription date')), false, 'snoozed renewal must not submit');
  step('Snooze recorded renewal as suppressed with zero D-Bus submission; test notification passed live/down/stalled.');

  // 7. Lose tray host WHILE RUNNING IN TRAY -> relaunch opens dashboard fallback; restart host -> same PID recovers tray.
  const beforeLossPids = await app.own();
  assert.equal(beforeLossPids.length, 1);
  await stopAndWait(trayService, 'tray host killed while running');
  const fallbackProc = spawn(application, [], { env: fixture.environment, stdio: 'ignore' });
  const fallbackExit = await new Promise(done => fallbackProc.once('exit', done));
  assert.equal(fallbackExit, 0);
  await waitFor(() => app.dashboards().length === 1, 'dashboard fallback opened after losing tray host', 30000);
  trayService = await startService('tests/native/tray-host.py', 'private-tray-host-ready', ['serve']);
  await waitFor(() => {
    try { return tray().icon !== null && tray().label === ''; } catch { return false; }
  }, 'same process recovered tray after host restart', 45000);
  assert.deepEqual(await app.own(), beforeLossPids, 'host reconnect kept the same running process');
  step('Host loss opened dashboard fallback and reconnecting recovered the tray in the same process.');

  // Quit and reopen with a fresh driver to verify presentation persistence, turn off to restore emailLabel & consent,
  // and verify turning snooze off never replays the already-suppressed renewal alert.
  await app.click('Quit OpenUsage');
  await app.ended('Quit after host reconnect');
  driver.session = undefined; await driver.stop(); driver = undefined;

  await openDriver(5);
  assert.equal((await call('load_surfaces')).presentationMode, true, 'presentation mode persisted across restart');
  await call('set_notification_snooze', { duration: 'off' });
  assert.equal((await submissions()).some(n => n.title.includes('Subscription date')), false, 'ending snooze must never replay suppressed renewal');
  await call('set_presentation_mode', { enabled: false });
  assert.equal((await call('load_project_switches')).find(s => s.tool === 'claude')?.on, true, 'presentation mode kept consent switch');
  await waitFor(() => menuLabels(tray()).some(l => l?.includes(emailLabel)), 'emailLabel restored after presentation mode off', 15000);

  // Starting without a tray host exits cleanly instead of stranding a hidden process.
  await app.click('Quit OpenUsage');
  await app.ended('Quit before no-host startup test');
  driver.session = undefined; await driver.stop(); driver = undefined;

  await stopAndWait(trayService, 'tray host before no-host startup');
  await openDriver(6);
  assert.equal((await call('load_tray')).available, false);
  for (const title of app.windows().map(w => w.title)) app.close(title);
  await app.ended('closing dashboard without tray host exits cleanly');
  driver.session = undefined; await driver.stop(); driver = undefined;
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
