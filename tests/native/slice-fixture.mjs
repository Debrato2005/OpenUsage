import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

// Each journey owns a separate workspace. No provider can inherit the operator's home.
// `fixture.home` replaces the app's home, which is the fixture root otherwise. `fixture.timeZone` replaces UTC. `fixture.clock` sets the virtual start time of the next launch. null leaves the app on real time,
// which the production worker needs: the virtual clock stops it and never runs a Codex process.
// The virtual clock moves only the Rust side. The page reads the computer's clock, so set it to the same time.
export const pageClock = (driver, at) => driver.execute('const Real=window.RealDate??=Date,at=arguments[0];window.Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(at);}static now(){return at;}};return true;', [at]);

export async function journey(name, run, prepare) {
  const fixture = await createFixture(name);
  let driver;
  let launch = 0;
  const start = () => within('launch', LAUNCH_MS, async () => {
    if (driver) await driver.stop();
    driver = new NativeDriver(fixture.application ?? process.env.OPENUSAGE_NATIVE_BINARY, {
      ...fixture.environment, HOME: fixture.home ?? fixture.root, TZ: fixture.timeZone ?? 'UTC',
      ...(fixture.clock === null ? {} : {
        OPENUSAGE_NATIVE_CLOCK: fixture.clock ?? '2026-12-19T01:00:00Z', OPENUSAGE_NATIVE_SEED: '138',
      }),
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

// The "Use TOOL" switch from Slice 3a, in the Settings table "Provider capabilities".
export async function setAdapter(driver, tool, on) {
  await driver.navigate('settings', 'connection');
  const label = 'Use ' + tool;
  let state;
  await waitFor(async () => (state = await driver.execute(`
    const named = t => [t.getAttribute('aria-label'), t.querySelector(':scope > caption')?.textContent,
      (t.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' ')]
      .some(n => (n ?? '').trim() === 'Provider capabilities');
    const table = [...document.querySelectorAll('table, [role=table], [role=grid]')].find(named);
    const target = table && [...table.querySelectorAll('[role=switch], input[type=checkbox]')].find(s =>
      (s.getAttribute('aria-label') || (s.id && document.querySelector('label[for="' + s.id + '"]')?.textContent) || s.closest('label')?.textContent || '').trim() === arguments[0]);
    if (!target) return null;
    const checked = target.getAttribute('aria-checked') === 'true' || target.checked === true;
    if (checked !== arguments[1]) { target.scrollIntoView({ block: 'center' }); target.focus(); target.click(); }
    return checked;`, [label, on])) !== null, label);
  await waitFor(async () => (await driver.execute(`
    const target = [...document.querySelectorAll('[role=switch], input[type=checkbox]')].find(s =>
      (s.getAttribute('aria-label') || (s.id && document.querySelector('label[for="' + s.id + '"]')?.textContent) || s.closest('label')?.textContent || '').trim() === arguments[0]);
    return target && (target.getAttribute('aria-checked') === 'true' || target.checked === true);`, [label])) === on, label + (on ? ' on' : ' off'));
}
