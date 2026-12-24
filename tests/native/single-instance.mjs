// AT-127, one-process part. OU-UI-034, SC-048. Only one OpenUsage runs, and opening it again shows
// its window, also when no tray is available. Each case launches the app as a person does, without a
// driver. The cases differ in what the two launches could disagree about.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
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
  // A later launch hands over and ends. The processes, the window and the tray icon stay as they were.
  const again = async (when, windows = 1, ...args) => {
    const before = await app.own();
    const child = launch(...args);
    await waitFor(() => child.exitCode !== null, `${when}: the second launch ends`, 20000)
      .catch(async () => assert.fail(`${when}: the second launch keeps running. Windows: ${app.dashboards().length}. Processes: ${(await app.own()).length}, before ${before.length}`));
    assert.equal(child.exitCode, 0, `${when}: exit code of the second launch`);
    assert.equal(app.dashboards().length, windows, `${when}: windows`);
    assert.deepEqual(await app.own(), before, `${when}: the running processes stay the same`);
  };
  try {
    await run({ fixture, app, launch, opened, again });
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
  await scenario(`no-tray, ${name}`, async ({ fixture, app, launch, opened, again }) => {
    await prepare(fixture);
    launch();
    await opened();
    await again('window open');
    await again('a login start while the window is open', 1, '--background');
    // The window goes, and with no tray the app ends. A new launch opens it again.
    app.close(app.dashboards()[0].title);
    await app.ended('closed with no tray');
    launch();
    await opened();
    await again('after a new start');
  });

  await scenario(`tray, ${name}`, async ({ fixture, app, launch, opened, again }) => {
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
      assert.equal(app.trayIcons(), 1, `one tray icon with the window open, ${round} time`);
      app.close(app.dashboards()[0].title);
      await waitFor(() => app.windows().length === 0, 'closed window', 30000);
      await app.trayReady();
      await waitFor(() => app.trayIcons() === 1, 'one tray icon after closing', 10000);
      await waitFor(() => child.exitCode !== null, 'the launch from the tray ends', 20000);
    }
    await app.click('Quit OpenUsage');
    await app.ended('Quit');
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
  });
}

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
