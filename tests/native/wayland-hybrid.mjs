// OU-PLAT-011 / AT-127. Run under private Xvfb with a native-test desktop.
// X11 carries WebDriver, while WAYLAND_DISPLAY exercises the launcher's Wayland policy.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, install } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const key = 'WEBKIT_DISABLE_DMABUF_RENDERER';
const cases = [
  { name: 'nvidia-active', active: 'renderD129' },
  { name: 'intel-active', active: 'renderD131', peer: 'renderD131', nvidia: 'renderD135' },
  { name: 'amd-active', active: 'renderD128', peerVendor: '0x1002' },
  { name: 'intel-import-failed', active: 'renderD128', result: 'failed', fallback: true },
  { name: 'intel-missing', active: 'renderD128', broken: 'missing', fallback: true },
  { name: 'intel-only-failed', nvidia: null, active: 'renderD128', result: 'failed', fallback: true },
  { name: 'nvidia-only', peer: null },
  { name: 'module-only', nvidia: null, marker: 'module', fallback: true },
  { name: 'device-only', nvidia: null, marker: 'device', fallback: true },
  { name: 'vendor-only', marker: 'vendor', active: null, fallback: true },
  { name: 'empty', raw: '', fallback: true },
  { name: 'truncated', raw: 'renderD129', fallback: true },
  { name: 'unexpected-result', result: 'okay', fallback: true },
  { name: 'extra-field', raw: 'renderD129 ok extra\n', fallback: true },
  { name: 'denied', mode: 0, fallback: true },
  { name: 'read-only', mode: 0o400, fallback: true },
  { name: 'reopen', result: 'failed', fallback: true, reopen: true },
  { name: 'reopen-explicit', result: 'failed', override: '1', reopen: true },
  { name: 'unknown-active', active: null, fallback: true },
  { name: 'unmatched-active', active: 'renderD142', fallback: true },
  { name: 'failed-import', result: 'failed', fallback: true },
  { name: 'unsupported-probe', result: 'unsupported', fallback: true },
  { name: 'missing-active-node', broken: 'missing', fallback: true },
  { name: 'directory-as-node', broken: 'directory', fallback: true },
  { name: 'unknown-vendor', vendor: 'unknown', fallback: true },
  { name: 'user-disables', override: '1' },
  { name: 'user-enables', result: 'failed', override: '0' },
  { name: 'x11-only', wayland: false, result: 'failed' },
];

async function topology(root, {
  peer = 'renderD128', peerVendor = '0x8086', nvidia = 'renderD129', vendor = '0x10de',
  active = nvidia, result = 'ok', broken, mode = 0o600, raw, marker = nvidia ? 'all' : 'none',
}) {
  const dri = join(root, 'dev/dri');
  await mkdir(dri, { recursive: true });
  if (marker === 'all' || marker === 'module') await mkdir(join(root, 'sys/module/nvidia'), { recursive: true });
  if (marker === 'all' || marker === 'device') await writeFile(join(root, 'dev/nvidia0'), '');
  for (const [node, id] of [[peer, peerVendor], [nvidia, vendor]]) {
    if (!node) continue;
    const device = join(root, 'sys/class/drm', node, 'device');
    await mkdir(device, { recursive: true });
    await writeFile(join(device, 'vendor'), id + '\n');
    if (node === active && broken === 'missing') continue;
    if (node === active && broken === 'directory') await mkdir(join(dri, node));
    else await writeFile(join(dri, node), '', { mode: node === active ? mode : 0o600 });
  }
  // Synthetic observation at the hardware boundary, never a renderer preference.
  if (active) await writeFile(join(root, 'dmabuf-probe'), raw ?? `${active} ${result}\n`);
}

async function checkRenderer(app, name, expected) {
  let children;
  await waitFor(async () => {
    children = (await app.processes()).filter(p => p.program === 'WebKitWebProcess');
    return children.length > 0;
  }, 'WebKit content process');
  for (const { pid } of children) {
    const entries = (await readFile(`/proc/${pid}/environ`, 'utf8')).split('\0');
    assert.deepEqual(entries.filter(line => line.startsWith(key + '=')),
      expected === undefined ? [] : [`${key}=${expected}`], name);
  }
}

// Closing the last window ends its WebDriver session. Exercise the actual tray handover.
async function reopen(app, application, env, root, test, expected) {
  const opened = () => waitFor(() => app.dashboards().length === 1, 'dashboard', 30000);
  await app.trayHost();
  const child = spawn(application, [], { env, detached: true, stdio: 'ignore' });
  try {
    await opened();
    await app.trayReady();
    await checkRenderer(app, test.name, expected);
    app.close(app.dashboards()[0].title);
    await app.noWebView('closed to tray');
    await app.trayReady();
    await writeFile(join(root, 'dmabuf-probe'), 'renderD129 ok\n');
    await app.click('Open dashboard');
    await opened();
    await checkRenderer(app, test.name + ' after reopening', test.override);
    await app.click('Quit OpenUsage');
    await app.ended('quit from tray');
  } finally {
    stopGroup(child, 'SIGKILL');
    for (const pid of await app.own()) {
      try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
}

async function run(test) {
  const fixture = await createFixture(test.name);
  let driver, app;
  try {
    const application = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(fixture.root, 'desktop'));
    const root = join(fixture.root, 'gpu');
    await topology(root, test);
    const env = { ...fixture.environment, GDK_BACKEND: 'x11', OPENUSAGE_NATIVE_GPU_ROOT: root };
    if (test.wayland === false) delete env.WAYLAND_DISPLAY;
    else env.WAYLAND_DISPLAY = 'wayland-0';
    if (test.override === undefined) delete env[key];
    else env[key] = test.override;
    app = desktop(fixture, application);
    const expected = test.override ?? (test.fallback ? '1' : undefined);
    if (test.reopen) {
      await reopen(app, application, env, root, test, expected);
      return;
    }
    driver = new NativeDriver(application, env, join(process.env.OPENUSAGE_NATIVE_EVIDENCE, test.name + '.log'));
    await driver.start();
    await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'workspace ready', 30000);
    await waitFor(() => driver.execute(`
      const heading = document.querySelector('h1');
      return document.visibilityState === 'visible' && !!heading?.innerText.trim()
        && heading.getBoundingClientRect().height > 0;
    `), 'visible dashboard heading');
    await checkRenderer(app, test.name, expected);
  } finally {
    try { await driver?.stop(); } finally {
      for (const service of app?.services ?? []) stopGroup(service, 'SIGKILL');
      stopGroup(fixture.bus, 'SIGKILL');
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
}

for (const test of cases) {
  try {
    await run(test);
    console.log('PASS', test.name);
  } catch (error) {
    console.error('FAIL', test.name, error.message, error.actual, error.expected);
    process.exitCode = 1;
  }
}
