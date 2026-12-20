import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

// Each journey owns a separate workspace. No provider can inherit the operator's home.
export async function journey(name, run, prepare) {
  const fixture = await createFixture(name);
  let driver;
  let launch = 0;
  const start = () => within('launch', LAUNCH_MS, async () => {
    if (driver) await driver.stop();
    driver = new NativeDriver(fixture.application ?? process.env.OPENUSAGE_NATIVE_BINARY, {
      ...fixture.environment, HOME: fixture.root, TZ: 'UTC',
      OPENUSAGE_NATIVE_CLOCK: '2026-12-19T01:00:00Z', OPENUSAGE_NATIVE_SEED: '138',
    }, join(process.env.OPENUSAGE_NATIVE_EVIDENCE, name + '-' + ++launch + '.log'));
    await driver.start();
    await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'private workspace');
    return named(driver);
  });
  try {
    if (prepare) await within('prepare', LAUNCH_MS, () => prepare(fixture));
    await run(await start(), start, fixture);
    console.log('PASS', name);
  } catch (error) {
    console.error('FAIL', name, error.message);
    process.exitCode = 1;
  } finally {
    try { if (driver) await within('stop', LAUNCH_MS, () => driver.stop()); } finally {
      fixture.daemon?.kill('SIGTERM');
      stopGroup(fixture.bus);
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
}

// R2: every launch, stop and app call has a deadline. A failure names the step, so a
// journey can never wait for the group timeout.
const LAUNCH_MS = 60000;
const CALL_MS = 45000;
export async function within(name, ms, work) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Deadline ${ms} ms passed: ${name}`)), ms);
  });
  try {
    return await Promise.race([work(), deadline]);
  } catch (error) {
    if (error.message.includes(name)) throw error;
    throw new Error(`${name}: ${error.message}`);
  } finally {
    clearTimeout(timer);
  }
}

// Each driver call in a journey (execute, navigate, openProfileReadings and so on) gets
// the same deadline and names its method when it fails.
const named = target => new Proxy(target, {
  get(object, key) {
    const value = object[key];
    if (typeof value !== 'function' || key === 'start' || key === 'stop') return value;
    return (...args) => {
      const result = value.apply(object, args);
      return result instanceof Promise ? within('driver ' + String(key), CALL_MS, () => result) : result;
    };
  },
});

export async function read(driver, command, args) {
  const name = command === 'native_test_step' ? 'native_test_step ' + args?.input?.op : command;
  const reply = await within(name, CALL_MS, () => driver.invoke(command, args));
  assert.equal(reply.ok, true, name + ': ' + JSON.stringify(reply.error));
  return reply.value;
}

// native-test only. The app owns the virtual clock and feeds actual scheduler
// starts/completions from synthetic adapter boundaries. Never synthesize a queue
// or return predicted starts. All times below are integer milliseconds from boot.
export const step = (driver, op, fields = {}) =>
  read(driver, 'native_test_step', { input: { op, ...fields } });
