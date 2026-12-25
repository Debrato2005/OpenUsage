// AT-125 and AT-52 on Linux. OU-NFR-001, OU-NFR-017, OU-NFR-018, SC-056 item 8.
// The stock release build with ten cached accounts and no swap: ten minutes with the window open,
// ten minutes closed to the tray. Synthetic data, no collection, no network. Elapsed time is part of
// the requirement, so this soak runs at the milestone, outside the fast suite.
//
// What blocks: a web view while closed, idle CPU of 1%, a timer faster than the tray's own redraw,
// a dashboard that takes over 1.5 seconds to come back, installed files over 48 MiB, and memory
// 10% above idle-baseline.json. The 30 and 200 MiB targets are reported and do not block.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { desktop, install, PROGRAMS } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const built = resolve(process.env.OPENUSAGE_NATIVE_BINARY), seeder = resolve(process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const preflight = process.argv[2] === '--preflight';
assert.deepEqual(process.argv.slice(2), preflight ? ['--preflight'] : []);
const [SETTLE_S, SAMPLES, OPENS] = preflight ? [2, 1, 2] : [60, 60, 30];
const baseline = JSON.parse(await readFile(join(harness, 'idle-baseline.json'), 'utf8'));
const clockTicks = Number(execFileSync('getconf', ['CLK_TCK'], { timeout: 5000 }));
const MiB = 1024 * 1024;
// The tray redraws its countdown every 60 seconds unless a person changes that (OU-UI-029).
const REDRAW_S = 60;

const report = { cases: ['AT-52', 'AT-125'], preflight, result: 'failed', platform: `${process.platform}-${process.arch}`,
  scope: 'Stock release build, ten synthetic cached accounts, no swap, no collection.', targetsMiB: { tray: 30, open: 200 }, failures: [] };
const check = (ok, text) => { console.log(ok ? 'ok -' : 'FAILED -', text); if (!ok) report.failures.push(text); };

const fixture = await createFixture('idle-budget', { fallbackRoot: tmpdir() });
const unit = `openusage-idle-${process.pid}.scope`;
let driver, app;

const pids = async group => (await readFile(join('/sys/fs/cgroup', group, 'cgroup.procs'), 'utf8')).split('\n').filter(Boolean).map(Number);
const field = (text, name) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0);

async function sample(group) {
  const row = { pssKiB: 0, swapKiB: 0, ticks: 0, processes: [] };
  for (const pid of await pids(group)) {
    const memory = await readFile(`/proc/${pid}/smaps_rollup`, 'utf8');
    const line = await readFile(`/proc/${pid}/stat`, 'utf8');
    const name = line.slice(line.indexOf('(') + 1, line.lastIndexOf(')'));
    assert.doesNotMatch(name, /ccusage|codex/i, 'an active collection makes the idle sample void');
    row.pssKiB += field(memory, 'Pss');
    row.swapKiB += field(memory, 'SwapPss');
    // Fields 14 to 17, with the time of children that ended.
    row.ticks += line.slice(line.lastIndexOf(')') + 2).split(' ').slice(11, 15).reduce((sum, value) => sum + Number(value), 0);
    row.processes.push([name, Math.round(field(memory, 'Pss') / 1024)]);
  }
  assert.equal(row.swapKiB, 0, 'no swap');
  return { ...row, at: performance.now() };
}

// The seconds in which each thread went to sleep again, so in which something woke it.
async function wakes(group, seen, second) {
  for (const pid of await pids(group)) {
    for (const tid of await readdir(`/proc/${pid}/task`)) {
      const status = await readFile(`/proc/${pid}/task/${tid}/status`, 'utf8').catch(() => null);
      if (!status) continue;
      const count = field(status, 'voluntary_ctxt_switches');
      const thread = seen.get(tid) ?? { name: /^Name:\s+(.+)$/m.exec(status)[1], count, seconds: [] };
      if (count !== thread.count) thread.seconds.push(second);
      seen.set(tid, { ...thread, count });
    }
  }
}
// The mean period of the fastest thread rhythm that lasts five minutes or longer, or null.
// A wake can land in the second before or after the one it belongs to.
function period(seconds, minimum = 300) {
  const awake = new Set(seconds);
  for (let every = 1; every < REDRAW_S - 5; every++) {
    for (const start of seconds) {
      let at = start, steps = 0, next;
      while ((next = [at + every, at + every + 1, at + every - 1].find(value => value > at && awake.has(value))) !== undefined) { at = next; steps++; }
      if (at - start >= minimum) return Math.round((at - start) / steps);
    }
  }
  return null;
}

async function measure(group, mode) {
  await delay(SETTLE_S * 1000);
  const first = await sample(group), rows = [], threads = new Map();
  await wakes(group, threads, 0);
  for (let second = 1; second <= SAMPLES * 10; second++) {
    await delay(Math.max(0, first.at + second * 1000 - performance.now()));
    await wakes(group, threads, second);
    if (second % 10 === 0) rows.push(await sample(group));
  }
  const last = rows.at(-1), seconds = (last.at - first.at) / 1000;
  assert.ok(seconds < SAMPLES * 10 + 5, 'the computer was too busy to sample on time');
  const peak = rows.reduce((max, row) => row.pssKiB > max.pssKiB ? row : max);
  const result = { peakMiB: +(peak.pssKiB / 1024).toFixed(2), cpuPercent: +(100 * (last.ticks - first.ticks) / clockTicks / seconds).toFixed(3), processes: peak.processes,
    wakes: [...threads.values()].filter(t => t.seconds.length).map(({ name, seconds }) => ({ name, times: seconds.length, period: period(seconds), seconds })) };
  report[mode] = result;
  console.log(mode, JSON.stringify({ ...result, wakes: result.wakes.map(({ name, times, period }) => [name, times, period]) }));
  check(result.cpuPercent < 1, `${mode}: mean CPU ${result.cpuPercent}% stays below 1%`);
  check(result.peakMiB <= baseline[mode].peakMiB * 1.1, `${mode}: ${result.peakMiB} MiB is at most 10% above the ${baseline[mode].peakMiB} MiB of ${baseline.commit.slice(0, 8)}`);
  console.log(`${mode}: target ${report.targetsMiB[mode]} MiB ${result.peakMiB <= report.targetsMiB[mode] ? 'met' : 'missed (reported, does not block)'}`);
}

function cleanup() {
  driver?.kill('SIGKILL');
  try { execFileSync('systemctl', ['--user', 'kill', '--signal=SIGKILL', unit], { stdio: 'ignore', timeout: 10000 }); } catch {}
  for (const child of app?.services ?? []) stopGroup(child);
  stopGroup(fixture.bus);
}
process.once('exit', cleanup);
process.once('SIGTERM', () => process.exit(124));

try {
  await mkdir(output, { recursive: true, mode: 0o700 });
  fixture.environment.TZ = 'UTC';
  // A folder of its own keeps the Codex and scanner programs beside the build out of the measurement.
  const application = await install(built, join(fixture.root, 'desktop'));
  report.sha256 = createHash('sha256').update(await readFile(application)).digest('hex');
  app = desktop(fixture, application);
  await app.trayHost();

  driver = new NativeDriver(application, fixture.environment, join(output, 'driver.log'));
  await driver.start();
  const call = async (command, args) => { const reply = await driver.invoke(command, args); assert.equal(reply.ok, true, `${command}: ${JSON.stringify(reply.error)}`); return reply.value; };
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready workspace');
  for (let i = 1; i <= 10; i++) await call('create_profile', { label: `Synthetic idle ${i}` });
  const { profiles } = await call('list_profiles');
  assert.equal(profiles.length, 10);
  await app.trayReady();
  await app.click('Quit OpenUsage');
  await app.ended('Quit before the measurement');
  driver.session = undefined;
  await driver.stop();
  driver = undefined;

  // Limits that reset hours from now, so the tray has a countdown to keep right.
  const now = Date.now(), day = 86_400_000, date = ms => new Date(ms).toISOString().slice(0, 10);
  const marker = join(fixture.dirs.control, 'tray-fixture.json');
  for (const [index, { id }] of profiles.entries()) {
    await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-tray-v1', profileId: id }), { mode: 0o600, flag: 'wx' });
    execFileSync(seeder, [fixture.root, id], { timeout: 30000, env: { PATH: '/usr/bin:/bin', OPENUSAGE_NATIVE_FIXTURE_ROOT: dirname(fixture.root) }, input: JSON.stringify({
      idleSlot: index + 1, observedAt: new Date(now).toISOString(), primaryResetUnix: Math.floor(now / 1000) + 3 * 3600,
      secondaryResetUnix: Math.floor(now / 1000) + 3 * 86400, startDate: date(now - 5 * day), renewalDate: date(now + 25 * day) }) });
    await rm(marker);
  }

  // The scope belongs to the person's own service manager. The app inside sees only the fixture.
  const inside = Object.entries(fixture.environment).map(([name, value]) => `${name}=${value}`);
  const measured = spawn('systemd-run', ['--user', '--scope', '--quiet', `--unit=${unit}`, '--property=MemorySwapMax=0', '--', 'env', '-i', ...inside, application], { stdio: 'ignore' });
  await waitFor(() => app.dashboards().length === 1, 'the dashboard', 30000);
  const limits = state => state.menu.filter(entry => entry.label?.startsWith('Synthetic idle ')).length;
  await app.trayReady(state => limits(state) >= 1, 'the saved limits in the tray');
  const group = execFileSync('systemctl', ['--user', 'show', '--property=ControlGroup', '--value', unit], { encoding: 'utf8', timeout: 10000 }).trim();
  assert.ok(group.endsWith(unit));

  await measure(group, 'open');
  app.close(app.dashboards()[0].title);
  await waitFor(() => app.windows().length === 0, 'closed window', 30000);
  await app.trayReady(state => limits(state) >= 1, 'the saved limits in the tray after closing');
  let webViewGone = false;
  try { await app.noWebView('closed to the tray'); webViewGone = true; check(true, 'no process has the web view while closed'); } catch (error) { check(false, error.message); }
  await measure(group, 'tray');
  const fast = report.tray.wakes.filter(thread => thread.period !== null);
  check(fast.length === 0, `no timer faster than ${REDRAW_S} s while closed${fast.map(t => `; ${t.name} wakes every ${t.period} s`).join('')}`);

  // OU-NFR-001 for the dashboard that comes back from the tray.
  // The old program could still open the window until the background has taken over, so each round waits for that.
  const opens = [];
  const closed = async () => { await app.noWebView('closed to the tray'); await app.trayReady(); };
  for (let i = 0; i < OPENS && webViewGone; i++) {
    await closed();
    const asked = performance.now();
    await app.click('Open dashboard');
    while (app.dashboards().length === 0) assert.ok(performance.now() - asked < 30000, 'Open dashboard shows the window');
    opens.push(Math.round(performance.now() - asked));
    app.close(app.dashboards()[0].title);
    await waitFor(() => app.windows().length === 0, 'closed window', 30000);
  }
  if (webViewGone) await closed();
  report.openMs = opens;
  const slow = opens.toSorted((a, b) => a - b)[Math.ceil(opens.length * 0.95) - 1];
  check(slow <= 1500, webViewGone ? `the dashboard is back within 1.5 s: 95th percentile ${slow} ms` : 'the return of the dashboard is not measured while a closed app keeps the web view');
  await app.click('Quit OpenUsage');
  await app.ended('Quit');
  await waitFor(() => measured.exitCode !== null || measured.signalCode, 'exit code after Quit', 10000);
  check((measured.signalCode ?? measured.exitCode) === 0, 'Quit ends without a crash');

  // Installed files (OU-NFR-017): the programs of the package without the downloaded Codex companion.
  report.installed = {};
  for (const name of [...PROGRAMS, 'openusage-ccusage']) {
    try { report.installed[name] = (await stat(join(dirname(built), name))).size; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const name of ['openusage-desktop', 'openusage', 'openusage-ccusage']) assert.ok(report.installed[name], `Build or stage ${name} beside the app.`);
  const installed = Object.values(report.installed).reduce((sum, size) => sum + size, 0) / MiB;
  check(installed <= 48, `installed programs ${installed.toFixed(2)} MiB of 48 MiB`);

  assert.deepEqual(report.failures, []);
  report.result = preflight ? 'setup verified only' : 'passed';
} finally {
  cleanup();
  process.removeListener('exit', cleanup);
  await writeFile(join(output, preflight ? 'idle-preflight.json' : 'idle-budget.json'), JSON.stringify(report), { mode: 0o600, flag: 'wx' });
  await waitFor(async () => (await app.processes()).length === 0, 'fixture processes to end', 10000).catch(() => {});
  await rm(fixture.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
