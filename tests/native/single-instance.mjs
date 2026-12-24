// AT-127, one-process part. OU-UI-034, SC-048. Only one OpenUsage runs, and opening it again shows
// its window, also when no tray is available. Each case launches the app as a person does, without a
// driver. The cases differ in what the two launches could disagree about.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { desktop, install } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const DASHBOARD = 'the dashboard';
let failed = 0;

async function scenario(name, run) {
  const fixture = await createFixture('single-instance');
  const application = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(fixture.root, 'desktop'));
  const app = desktop(fixture, application);
  const launched = [];
  const launch = (...args) => {
    const child = spawn(application, args, { env: { ...fixture.environment, TZ: 'UTC' }, detached: true, stdio: 'ignore' });
    launched.push(child);
    return child;
  };
  const opened = () => waitFor(() => app.dashboards().length === 1, DASHBOARD, 30000);
  // Every program that this test started ended by itself, without a crash (OU-UI-022).
  const ended = async when => {
    await app.ended(when);
    await waitFor(() => launched.every(child => child.exitCode !== null || child.signalCode), `${when}: exit codes`, 10000);
    assert.deepEqual(launched.map(child => child.signalCode ?? child.exitCode), launched.map(() => 0), `${when}: how the launches ended`);
  };
  // A later launch hands over and ends. The same window stays, and no program and no tray icon is there twice.
  const again = async (when, windows = 1, ...args) => {
    const shown = () => app.dashboards().map(window => window.windowId);
    const before = shown(), icons = app.services.length ? 1 : undefined;
    assert.equal(before.length, windows, `${when}: windows before`);
    const child = launch(...args);
    await waitFor(() => child.exitCode !== null, `${when}: the second launch ends`, 20000)
      .catch(async () => assert.fail(`${when}: the second launch keeps running. Windows: ${app.dashboards().length}. Processes: ${(await app.own()).length}`));
    assert.equal(child.exitCode, 0, `${when}: exit code of the second launch`);
    await waitFor(() => app.settled(icons), `${when}: each program once${icons ? ' and one tray icon' : ''}`, 10000);
    assert.deepEqual(shown(), before, `${when}: the same window stays`);
  };
  try {
    await run({ fixture, app, launch, opened, again, ended });
    console.log('PASS', name);
  } catch (error) {
    failed++;
    console.error('FAIL', name, error.message);
  } finally {
    for (const child of [...launched, ...app.services]) stopGroup(child, 'SIGKILL');
    for (const pid of await app.own()) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    stopGroup(fixture.bus, 'SIGKILL');
    await waitFor(async () => (await app.processes()).length === 0, 'fixture processes to end', 10000);
    await rm(fixture.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}

// The app's own socket name does not fit in a Unix socket path (108 bytes) below this folder.
async function longRuntimeFolder(fixture) {
  const folder = join(fixture.root, 'runtime-' + 'x'.repeat(100));
  await mkdir(folder, { mode: 0o700 });
  fixture.environment.XDG_RUNTIME_DIR = folder;
}
const RUNTIME_FOLDERS = {
  'short-path': async () => {},
  'long-path': longRuntimeFolder,
  'no-folder': async fixture => { delete fixture.environment.XDG_RUNTIME_DIR; },
};

for (const [name, prepare] of Object.entries(RUNTIME_FOLDERS)) {
  await scenario(`no-tray, ${name}`, async ({ fixture, app, launch, opened, again, ended }) => {
    await prepare(fixture);
    launch();
    await opened();
    await again('window open');
    await again('a login start while the window is open', 1, '--background');
    // The window goes, and with no tray the app ends. A new launch opens it again.
    app.close(app.dashboards()[0].title);
    await ended('closed with no tray');
    launch();
    await opened();
    await again('after a new start');
  });

  await scenario(`tray, ${name}`, async ({ fixture, app, launch, opened, again, ended }) => {
    await prepare(fixture);
    await app.trayHost();
    launch('--background');
    await app.trayReady();
    assert.equal(app.windows().length, 0, 'a login start opens no window');
    await again('a second login start', 0, '--background');
    for (const round of ['first', 'second']) {
      const child = launch();
      await opened().catch(() => assert.fail(`${round} launch from the tray opens the window`));
      await app.trayReady();
      await again(`window open, ${round} time`);
      app.close(app.dashboards()[0].title);
      await waitFor(() => app.windows().length === 0, 'closed window', 30000);
      await app.trayReady();
      await waitFor(() => app.settled(1), 'one program and one tray icon after closing', 10000);
      await waitFor(() => child.exitCode !== null, 'the launch from the tray ends', 20000);
    }
    await app.click('Quit OpenUsage');
    await ended('Quit');
  });
}

// Two launches at the same moment, as a double click or a login start beside a pinned icon gives.
// Neither finds the other one running yet.
for (const [name, prepare] of [['short-path', RUNTIME_FOLDERS['short-path']], ['long-path', longRuntimeFolder]]) {
  await scenario(`at-the-same-time, ${name}`, async ({ fixture, app, launch }) => {
    await prepare(fixture);
    const both = [launch(), launch()];
    await waitFor(() => both.some(child => child.exitCode !== null), 'one of two launches ends', 20000)
      .catch(() => assert.fail(`both launches keep running, with ${app.dashboards().length} windows`));
    await waitFor(() => app.dashboards().length === 1, DASHBOARD, 30000);
    assert.deepEqual(both.filter(child => child.exitCode !== null).map(child => child.exitCode), [0]);
    await waitFor(() => app.settled(), 'each program once', 10000);
    assert.equal(app.dashboards().length, 1);
  });
}

// The person opens the app again while the window that just closed hands over to the background.
await scenario('while-closing', async ({ app, launch, opened, ended }) => {
  await app.trayHost();
  launch();
  await opened();
  await app.trayReady();
  for (let wait = 0; wait <= 1000; wait += 100) {
    app.close(app.dashboards()[0].title);
    await waitFor(() => app.windows().length === 0, 'closed window', 30000);
    await delay(wait);
    launch();
    await opened().catch(() => assert.fail(`a launch ${wait} ms after the close: ${app.dashboards().length} windows`));
    await waitFor(() => app.settled(1), 'settled', 10000)
      .catch(async () => assert.fail(`a launch ${wait} ms after the close: ${(await app.own()).length} processes and ${app.trayIcons()} tray icons`));
    assert.equal(app.dashboards().length, 1, `a launch ${wait} ms after the close: windows`);
  }
  await app.click('Quit OpenUsage');
  await ended('Quit');
});

// Quit beside a hand-over between the window and the background (OU-UI-022, SC-063). A Quit that the
// tray took always ends the app, and the next launch opens the window. Commit e6b08d0d lost only the
// clicks of the last 15 ms before the change, so these clicks come at each millisecond around it.
// The bus can bring a click in the very moment that a program leaves it. Nobody can answer that one,
// so one click without an answer may pass, provided the app still accepts a launch and opens its
// window afterwards before the person clicks Quit again.
async function quitBeside(app, launch, opened, when, answer, lost) {
  if (answer !== 'refused') {
    const stays = await waitFor(async () => (await app.own()).length === 0, 'the end', 5000).then(() => false, () => true);
    if (stays) lost.push(`${when}, ${answer}`);
    else return;
  }
  const reopen = launch();
  await waitFor(() => reopen.exitCode !== null, `${when}: launch after stayed Quit ends`, 35000);
  assert.equal(reopen.exitCode, 0, `${when}: launch after stayed Quit`);
  await opened();
  await app.click('Quit OpenUsage');
}
function noLostQuit(lost, tries) {
  const unanswered = lost.filter(click => click.endsWith('unanswered')).length;
  console.log(lost.length, 'of', tries, 'Quits lost');
  assert.ok(lost.length === unanswered && unanswered <= 1, `${lost.length} of ${tries} Quits were lost: ${lost.join('; ')}`);
}

await scenario('quit-while-closing', async ({ app, launch, opened, ended }) => {
  await app.trayHost();
  const closed = async () => {
    launch();
    await opened();
    await app.trayReady();
    const tray = await app.aim();
    app.close(app.dashboards()[0].title);
    return tray;
  };
  let change = Infinity;
  for (let round = 0; round < 3; round++) {
    const tray = await closed();
    tray.tell('gone');
    change = Math.min(change, Number((await tray.heard(1))[0]));
    await app.click('Quit OpenUsage');
    await ended('Quit after the change');
  }
  const lost = [];
  let tries = 0, before = 0;
  for (let offset = -20; offset <= 4; offset++, tries++) {
    const tray = await closed();
    tray.tell(`${Math.max(0, change + offset)} Quit OpenUsage`);
    const [answer] = await tray.heard(1);
    if (answer !== 'refused') before++;
    await quitBeside(app, launch, opened, `${offset} ms from the change`, answer, lost);
    await ended(`Quit ${offset} ms from the change`);
  }
  console.log('the change comes', change, 'ms after the close; clicks before it:', before, 'of', tries);
  assert.ok(before > 0, 'at least one click reached the tray before the change');
  noLostQuit(lost, tries);
  launch();
  await opened();
  await app.click('Quit OpenUsage');
  await ended('Quit after reopening');
});

await scenario('quit-while-opening', async ({ app, launch, opened, ended }) => {
  await app.trayHost();
  const lost = [], waits = [0, 0, 0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, 75];
  for (const wait of waits) {
    launch('--background');
    await app.trayReady();
    const tray = await app.aim();
    tray.tell('0 Open dashboard');
    tray.tell(`${wait} Quit OpenUsage`);
    const [open, answer] = await tray.heard(2);
    assert.notEqual(open, 'refused', 'the tray takes "Open dashboard"');
    await quitBeside(app, launch, opened, `${wait} ms after "Open dashboard"`, answer, lost);
    await ended(`Quit ${wait} ms after "Open dashboard"`);
  }
  noLostQuit(lost, waits.length);
  launch();
  await opened();
  await app.click('Quit OpenUsage');
  await ended('Quit after reopening');
});

// A crash leaves files behind. They must not keep the next launch out.
await scenario('after-a-crash', async ({ app, launch, opened, again }) => {
  launch();
  await opened();
  for (const pid of await app.own()) process.kill(pid, 'SIGKILL');
  await app.ended('crash');
  await waitFor(() => app.dashboards().length === 0, 'no window after the crash');
  launch();
  await opened();
  await again('after a crash');
});

process.exitCode = failed ? 1 : 0;
