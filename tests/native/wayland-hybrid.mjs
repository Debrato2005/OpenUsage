// OU-PLAT-011 / AT-127. Run under private Xvfb with a native-test desktop.
// X11 carries WebDriver, while WAYLAND_DISPLAY exercises the launcher's Wayland policy.
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, install } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const key = 'WEBKIT_DISABLE_DMABUF_RENDERER';
const cases = [
  { name: 'nvidia-active', active: 'renderD129' },
  { name: 'intel-active', active: 'renderD135', intel: 'renderD135', nvidia: 'renderD131' },
  { name: 'nvidia-only', intel: null, fallback: true },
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
  intel = 'renderD128', nvidia = 'renderD129', vendor = '0x10de',
  active = nvidia, result = 'ok', broken,
}) {
  const dri = join(root, 'dev/dri');
  await mkdir(dri, { recursive: true });
  await mkdir(join(root, 'sys/module/nvidia'), { recursive: true });
  await writeFile(join(root, 'dev/nvidia0'), '');
  for (const [node, id] of [[intel, '0x8086'], [nvidia, vendor]]) {
    if (!node) continue;
    const device = join(root, 'sys/class/drm', node, 'device');
    await mkdir(device, { recursive: true });
    await writeFile(join(device, 'vendor'), id + '\n');
    if (node === active && broken === 'missing') continue;
    if (node === active && broken === 'directory') await mkdir(join(dri, node));
    else await writeFile(join(dri, node), '', { mode: 0o600 });
  }
  // Synthetic observation at the hardware boundary, never a renderer preference.
  if (active) await writeFile(join(root, 'dmabuf-probe'), `${active} ${result}\n`);
}

async function run(test) {
  const fixture = await createFixture(test.name);
  let driver;
  try {
    const application = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(fixture.root, 'desktop'));
    const root = join(fixture.root, 'gpu');
    await topology(root, test);
    const env = { ...fixture.environment, GDK_BACKEND: 'x11', OPENUSAGE_NATIVE_GPU_ROOT: root };
    if (test.wayland === false) delete env.WAYLAND_DISPLAY;
    else env.WAYLAND_DISPLAY = 'wayland-0';
    if (test.override === undefined) delete env[key];
    else env[key] = test.override;
    driver = new NativeDriver(application, env, join(process.env.OPENUSAGE_NATIVE_EVIDENCE, test.name + '.log'));
    await driver.start();
    await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'workspace ready', 30000);
    await waitFor(() => driver.execute(`
      const heading = document.querySelector('h1');
      return document.visibilityState === 'visible' && !!heading?.innerText.trim()
        && heading.getBoundingClientRect().height > 0;
    `), 'visible dashboard heading');
    const children = (await desktop(fixture, application).processes())
      .filter(p => p.program === 'WebKitWebProcess');
    assert.ok(children.length, 'expected a WebKit content process');
    for (const { pid } of children) {
      const entries = (await readFile(`/proc/${pid}/environ`, 'utf8')).split('\0');
      const expected = test.override ?? (test.fallback ? '1' : undefined);
      assert.deepEqual(entries.filter(line => line.startsWith(key + '=')),
        expected === undefined ? [] : [`${key}=${expected}`], test.name);
    }
  } finally {
    try { await driver?.stop(); } finally {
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
