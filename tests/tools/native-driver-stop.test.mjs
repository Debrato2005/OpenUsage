// Root cause of fb4173c: NativeDriver.stop() sent SIGKILL 200 ms after SIGTERM. The driver and its helpers
// were still stopping. They then wrote into the fixture while the journey removed it.
// Run: node --test tests/tools/native-driver-stop.test.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

test('stop lets the driver and every helper in its process group finish', async () => {
  const marks = mkdtempSync(join(tmpdir(), 'openusage-driver-stop-'));
  const previous = process.env.TAURI_DRIVER;
  try {
    process.env.TAURI_DRIVER = join(here, 'fixtures/slow-native-driver.mjs');
    const { NativeDriver } = await import(join(root, 'tests/native/webdriver.mjs'));
    const driver = new NativeDriver('/synthetic/application', { ...process.env, SLOW_DRIVER_MARKS: marks, XDG_RUNTIME_DIR: marks }, join(marks, 'driver.log'));
    await driver.start();
    const group = driver.child.pid;
    await driver.stop();
    assert.equal(existsSync(join(marks, 'driver')), true, 'The driver finished its own shutdown.');
    assert.equal(existsSync(join(marks, 'helper')), true, 'The helper finished its own shutdown.');
    assert.throws(() => process.kill(-group, 0), { code: 'ESRCH' }, 'No process of the driver group is left.');
  } finally {
    if (previous === undefined) delete process.env.TAURI_DRIVER; else process.env.TAURI_DRIVER = previous;
    rmSync(marks, { recursive: true, force: true });
  }
});
