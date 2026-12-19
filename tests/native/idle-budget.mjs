import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const seeder = resolve(process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE);
const call = async (command, args) => { const response = await driver.invoke(command, args); assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`); return response.value; };
const tray = () => JSON.parse(execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'read', fixture.root], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
const click = item => execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'click', fixture.root, item], { env: fixture.environment, encoding: 'utf8', timeout: 30000 });
const windows = pid => JSON.parse(execFileSync(python, [join(repository, 'tests/native/x11-close.py'), String(pid), 'list'], { env: fixture.environment, encoding: 'utf8', timeout: 10000 }));
const alive = async pid => { try { return await readlink(`/proc/${pid}/exe`) === application; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
async function applicationPid() {
  for (const id of await children(driver.child.pid)) if (await alive(id)) return id;
  throw new Error('The application process was not found.');
}
function service(script, ready) {
  const child = spawn(python, [join(repository, script), ...(script.endsWith('tray-host.py') ? ['serve'] : []), fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  services.push(child);
  let out = '', failure = '';
  child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { failure += chunk; });
  return waitFor(() => { if (failure && !out.includes(ready)) throw new Error(failure); return out.includes(ready); }, ready);
}
async function open(sequence) {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${sequence}.log`));
  await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready workspace');
}

const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
const clockTicks = Number(execFileSync('getconf', ['CLK_TCK'], { timeout: 5000 }));
const services = [];
let driver;
const preflight = process.argv[2] === '--preflight';
assert.deepEqual(process.argv.slice(2), preflight ? ['--preflight'] : []);
const fixture = await createFixture('idle-budget');
const report = {
  cases: preflight ? [] : ['AT-52', 'AT-125'], preflight, result: 'failed', platform: process.platform + '-' + process.arch,
  scope: 'Ten synthetic cached profiles, native-test instrumentation. No collection or real accounts.',
  expected: 'Open peak <=300 MiB, tray peak <=80 MiB, mean CPU each <1% of a logical core.',
  transitions: {}, samples: {},
};

async function children(pid) {
  const ids = new Set([pid]);
  for (const id of ids) {
    const tasks = '/proc/' + id + '/task';
    try {
      for (const tid of await readdir(tasks)) {
        const list = await readFile(join(tasks, tid, 'children'), 'utf8');
        for (const child of list.match(/\d+/g) ?? []) ids.add(Number(child));
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return ids;
}

async function sample(pid, mode) {
  assert.ok(await alive(pid));
  let rssKiB = 0, ticks = 0, views = 0;
  for (const id of await children(pid)) {
    const status = await readFile('/proc/' + id + '/status', 'utf8');
    const name = /^Name:\s+(.+)$/m.exec(status)[1];
    if (name === 'WebKitWebProces') views++;
    // An active collection invalidates the idle sample.
    assert.doesNotMatch(name, /ccusage|codex/i);
    rssKiB += Number(/^VmRSS:\s+(\d+)/m.exec(status)[1]);
    const stat = await readFile('/proc/' + id + '/stat', 'utf8');
    // Fields 14–17 include CPU time of reaped children.
    ticks += stat.slice(stat.lastIndexOf(')') + 2).split(' ').slice(11, 15).reduce((sum, field) => sum + Number(field), 0);
  }
  assert.equal(views > 0, mode === 'open');
  return { rssKiB, ticks, elapsedMs: performance.now() };
}

async function measure(pid, mode, limit) {
  // At t=0 the closed window can still be handing off to --tray-resume.
  // Preserve that transition and use its CPU baseline. The 60 RSS samples start at t=10s.
  const start = report.transitions[mode] = await sample(pid, mode);
  const rows = report.samples[mode] = [];
  if (preflight) return;
  for (let i = 1; i <= 60; i++) {
    // Real elapsed time is part of the resource requirement, independent of the fixture clock.
    await delay(Math.ceil(start.elapsedMs + i * 10_000 - performance.now()));
    const row = await sample(pid, mode);
    assert.ok(Math.abs(row.elapsedMs - start.elapsedMs - i * 10_000) < 1000, 'sampling missed its deadline');
    rows.push(row);
  }
  const last = rows.at(-1);
  const cpu = 100_000 * (last.ticks - start.ticks) / clockTicks / (last.elapsedMs - start.elapsedMs);
  const peakMiB = Math.max(...rows.map(row => row.rssKiB)) / 1024;
  report[mode] = { cpu, peakMiB, pass: cpu >= 0 && cpu < 1 && peakMiB <= limit };
  console.log(mode, report[mode]);
}

async function quit(pid) {
  click('Quit OpenUsage');
  await waitFor(async () => !await alive(pid), 'tray quit', 30000);
  driver.session = undefined;
  await driver.stop();
  driver = undefined;
}

function cleanup() {
  driver?.kill('SIGKILL');
  for (const child of services) stopGroup(child);
  stopGroup(fixture.bus);
}
process.once('exit', cleanup);
process.once('SIGTERM', () => process.exit(124));
try {
  await mkdir(output, { recursive: true, mode: 0o700 });
  report.sha256 = createHash('sha256').update(await readFile(application)).digest('hex');
  fixture.environment.TZ = 'UTC';
  fixture.environment.HOME = join(fixture.root, 'home');
  await mkdir(fixture.environment.HOME, { mode: 0o700 });
  for (const key of Object.keys(fixture.environment)) {
    if (/(_DATA_DIR|_HOME|_CONFIG_DIR)$/.test(key) && !key.startsWith('XDG_') && key !== 'CODEX_HOME') delete fixture.environment[key];
  }
  await service('tests/native/tray-host.py', 'private-tray-host-ready');
  await open(1);
  for (let i = 1; i <= 10; i++) await call('create_profile', { label: 'Synthetic idle ' + i });
  const { profiles } = await call('list_profiles');
  assert.equal(profiles.length, 10);
  await waitFor(() => tray().menu.some(item => item.label === 'Quit OpenUsage'), 'tray registered');
  await quit(await applicationPid());

  const marker = join(fixture.dirs.control, 'tray-fixture.json');
  for (const [index, profile] of profiles.entries()) {
    await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-tray-v1', profileId: profile.id }), { mode: 0o600, flag: 'wx' });
    const seeded = JSON.parse(execFileSync(seeder, [fixture.root, profile.id], {
      input: JSON.stringify({ idleSlot: index + 1, observedAt: '2026-12-19T12:00:00.000Z',
        primaryResetUnix: Date.parse('2026-12-19T14:00:00Z') / 1000, secondaryResetUnix: Date.parse('2026-12-22T12:00:00Z') / 1000,
        startDate: '2026-12-01', renewalDate: '2027-01-01' }),
      timeout: 30000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' },
    }));
    await rm(marker);
    assert.equal(seeded.profileId, profile.id);
  }
  await open(2);
  const pid = await applicationPid();
  for (const profile of profiles) {
    const quota = await call('load_profile_quota', { profileId: profile.id });
    assert.equal(quota.accepted, true);
    assert.equal(quota.monitoring, 'stopped');
  }
  console.log('Ten cached profiles verified. Starting open-window samples.');
  const visible = () => windows(pid).ownedWindows.filter(w => w.mapState === 2 && w.title.startsWith('OpenUsage'));
  await waitFor(() => visible().length === 1, 'mapped dashboard');
  await measure(pid, 'open', 300);
  execFileSync(python, [join(repository, 'tests/native/x11-close.py'), String(pid), 'close', visible()[0].title], { env: fixture.environment, timeout: 10000 });
  await waitFor(async () => {
    if (visible().length) return false;
    for (const id of await children(pid)) {
      if ((await readFile('/proc/' + id + '/comm', 'utf8')).startsWith('WebKitWebProces')) return false;
    }
    return true;
  }, 'all web views gone', 30000);
  await measure(pid, 'tray', 80);
  await quit(pid);
  if (preflight) report.result = 'setup verified only';
  else {
    assert.ok(report.open.pass && report.tray.pass, report.expected);
    report.result = 'passed';
  }
} finally {
  cleanup();
  process.removeListener('exit', cleanup);
  await writeFile(join(output, preflight ? 'idle-preflight.json' : 'idle-budget.json'), JSON.stringify(report), { mode: 0o600, flag: 'wx' });
  await rm(fixture.root, { recursive: true, force: true });
}
