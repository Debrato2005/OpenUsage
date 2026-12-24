// AT-125 without the soak in idle-budget.mjs. OU-NFR-017, OU-NFR-022, OU-MON-001, OU-NFR-003, SC-048,
// SC-055, SC-056 item 8. With no window open, a small background process without the web view keeps
// the tray and the automatic reads. The provider is the registered synthetic one: no network and no
// real sign-in. The app runs on real time, because the virtual clock never starts a Codex process.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmod, copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktop, install } from './app-processes.mjs';
import { stopGroup } from './private-fixture.mjs';
import { journey as slice, read } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const provider = join(dirname(fileURLToPath(import.meta.url)), '../../crates/openusage-codex/tests/fixtures/synthetic-insights-provider.py');
const MiB = 1024 * 1024, DAY = 86_400_000;
const logHome = f => f.environment.OPENUSAGE_NATIVE_LOG_HOME;

// One Claude Code session with 11 tokens in each message.
async function writeLog(f, session, at, messages) {
  const folder = join(logHome(f), '.claude/projects/-synthetic');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, session + '.jsonl'), Array.from({ length: messages }, (_, n) => JSON.stringify({ type: 'assistant', timestamp: at, sessionId: session, requestId: `req_${session}_${n}`, version: '2.0.0',
    message: { role: 'assistant', id: `msg_${session}_${n}`, model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } })).join('\n') + '\n');
}

const CASES = new Set([
  'no-web-view-while-closed',
  'reads-while-closed',
  'captures-while-closed',
  'no-repeated-memory-warning',
  'thirty-days',
  'undo-after-previews',
]);
const requested = process.argv.slice(2);
for (const name of requested) assert.ok(CASES.has(name), `Unknown background journey case: ${name}`);
const selected = requested.length ? new Set(requested) : CASES;

// A driver ends before a login start and the tray host do, so a failed case ends them here.
const journey = (name, run, prepare) => {
  assert.ok(CASES.has(name), `Unregistered background journey case: ${name}`);
  if (!selected.has(name)) return Promise.resolve();
  return slice(name, async (driver, restart, f) => {
    try { await run(driver, restart, f); } finally {
      for (const pid of await f.app?.own() ?? []) { try { process.kill(pid, 'SIGKILL'); } catch {} }
      for (const child of f.app?.services ?? []) stopGroup(child);
    }
  }, prepare);
};

async function prepare(f) {
  f.clock = null;
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  f.program = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(f.root, 'desktop'));
  // Everything here starts the app through this script, because a driver hides how the app ended.
  f.exits = join(f.root, 'exits');
  f.application = join(f.root, 'start');
  await writeFile(f.exits, '');
  await writeFile(f.application, `#!/bin/sh\necho start >> '${f.exits}'\n'${f.program}' "$@"\ncode=$?\necho $code >> '${f.exits}'\nexit $code\n`, { mode: 0o700 });
  // The app looks for its reviewed Codex program beside itself (SC-057).
  await copyFile(provider, join(f.root, 'desktop/openusage-codex'));
  await chmod(join(f.root, 'desktop/openusage-codex'), 0o700);
  f.app = desktop(f, f.program);
  await f.app.trayHost();
}
const environment = f => ({ ...f.environment, HOME: f.root, TZ: 'UTC' });
const home = (f, id) => join(dirname(f.database), 'profiles', id);

// What the provider says from now on. The tray shows what is left.
async function left(f, id, percent) {
  const path = join(home(f, id), 'synthetic-collection-config.json');
  await writeFile(path + '.next', JSON.stringify({ mode: 'insights', requireLogin: true, usedPercent: 100 - percent,
    resetsAt: f.resetsAt ??= Math.floor(Date.now() / 1000) + 4 * 3600, windowMins: 300 }), { mode: 0o600 });
  await rename(path + '.next', path);
}
// The seconds at which the provider was asked for limits.
const reads = async (f, id) => (await readFile(join(home(f, id), 'synthetic-collection-observations.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse)
  .filter(row => row.kind === 'request' && row.request.method === 'account/rateLimits/read').map(row => Number(row.monotonicNs) / 1e9);

async function signIn(driver, f, percent) {
  const id = (await read(driver, 'create_profile', { label: 'Background' })).profiles[0].id;
  await left(f, id, percent);
  const candidate = await read(driver, 'inspect_provider_executable', { path: join(f.root, 'desktop/openusage-codex') });
  const { approvalId } = await read(driver, 'approve_provider_executable', { candidateId: candidate.candidateId, confirmed: true });
  const { attemptId } = await read(driver, 'begin_profile_login', { profileId: id, approvalId, flow: 'device_code', confirmed: true });
  await read(driver, 'await_profile_login_prompt', { profileId: id, attemptId });
  await read(driver, 'complete_profile_login', { profileId: id, attemptId });
  await read(driver, 'start_profile_monitoring', { profileId: id, approvalId });
  // The app may read by itself. The first reading is needed, not who asked for it.
  await waitFor(async () => {
    if (await read(driver, 'load_profile_quota', { profileId: id })) return true;
    const begun = await driver.invoke('begin_profile_collection_read', { profileId: id, approvalId });
    if (begun.ok) await driver.invoke('complete_profile_collection_read', { profileId: id, requestId: begun.value.requestId });
    return false;
  }, 'the first reading', 45000);
  return id;
}
const shows = (f, percent, when) => f.app.trayReady(state => state.label === `${percent}%`, `${percent}% in the tray ${when}`);
async function closeAll(f) {
  for (const { title } of f.app.windows()) f.app.close(title);
  await waitFor(() => f.app.windows().length === 0, 'closed windows', 30000);
}
async function background(f, percent, when) {
  await shows(f, percent, when);
  assert.equal(f.app.windows().length, 0, `${when}: no window`);
  await f.app.noWebView(when);
  assert.notEqual((await f.app.own()).length, 0, `${when}: OpenUsage keeps running`);
  await waitFor(() => f.app.trayIcons() === 1, `one tray icon ${when}`, 10000);
}
async function openFromTray(f) {
  await f.app.click('Open dashboard');
  await waitFor(() => f.app.dashboards().length === 1, 'the dashboard from the tray', 30000);
}
// How each start so far ended. 139 is a segmentation fault (OU-UI-022).
async function exits(f, when) {
  let lines;
  const codes = () => lines.filter(line => line !== 'start');
  await waitFor(async () => { lines = (await readFile(f.exits, 'utf8')).split('\n').filter(Boolean); return codes().length * 2 === lines.length; }, `${when}: exit codes`, 10000);
  assert.deepEqual(codes(), codes().map(() => '0'), `${when}: exit codes`);
}
const quit = async (f, when) => { await f.app.click('Quit OpenUsage'); await f.app.ended(when); await exits(f, when); };
// What the command line reads from the saved records, without the app.
const status = f => JSON.parse(execFileSync(join(f.root, 'desktop/openusage'), ['status', '--json'], { env: environment(f), encoding: 'utf8', timeout: 30000 }));
const login = f => spawn(f.application, ['--background'], { env: environment(f), detached: true, stdio: 'ignore' });

// Each way into the state with no window: the first close, a second close, a closed panel and a
// login start. Quit ends everything, with and without a window.
await journey('no-web-view-while-closed', async (driver, _, f) => {
  await signIn(driver, f, 64);
  await shows(f, 64, 'with the window open');
  await closeAll(f);
  await background(f, 64, 'after closing the window');
  await openFromTray(f);
  await closeAll(f);
  await background(f, 64, 'after closing it a second time');
  await f.app.click('Open panel');
  await waitFor(() => f.app.windows().some(w => w.title === 'OpenUsage panel'), 'the panel', 30000);
  await closeAll(f);
  await background(f, 64, 'after closing the panel');
  await openFromTray(f);
  await quit(f, 'Quit with the window open');
  login(f);
  await background(f, 64, 'after a login start');
  await quit(f, 'Quit with no window');
}, prepare);

// A login start reads a connected account without a window, scans the local logs after 60 seconds
// (OU-LOG-028, OU-MON-017), and the five-minute schedule goes on after the window opens and closes.
// Opening and closing asks the provider for nothing extra.
await journey('reads-while-closed', async (driver, _, f) => {
  const id = await signIn(driver, f, 64);
  await shows(f, 64, 'with the window open');
  await closeAll(f);
  await background(f, 64, 'after closing the window');
  await quit(f, 'Quit with no window');
  const before = (await reads(f, id)).length;

  await left(f, id, 53);
  // Today and tomorrow, so the total is the same on both sides of midnight.
  for (const day of [0, 1]) await writeLog(f, `login-${day}`, new Date(Date.now() + day * DAY).toISOString(), 7);
  const scanned = () => status(f).local?.scopes.find(scope => scope.tool === 'claude')?.metrics.totalTokens.value;
  assert.equal(scanned(), undefined, 'no tokens before the login start');
  const started = performance.now();
  login(f);
  await background(f, 53, 'after a read by a login start');
  assert.equal((await reads(f, id)).length, before + 1, 'one read by the login start');
  await waitFor(() => scanned() === '77', 'the scan of the local logs with no window', 90000);
  assert.ok(performance.now() - started >= 60000, 'a login start waits 60 seconds before its first scan');
  assert.equal(f.app.windows().length, 0, 'no window during the scan');
  await openFromTray(f);
  await closeAll(f);
  await background(f, 53, 'after opening and closing');

  await left(f, id, 41);
  await waitFor(async () => (await reads(f, id)).length > before + 1, 'a scheduled read with no window', 330000);
  const [previous, next] = (await reads(f, id)).slice(-2);
  assert.ok(next - previous >= 295 && next - previous <= 325, `the next read comes after five minutes, not ${Math.round(next - previous)} s`);
  await background(f, 41, 'after the scheduled read');
  assert.equal((await reads(f, id)).length, before + 2, 'opening and closing the window started no read');
  await quit(f, 'Quit after the scheduled read');
}, prepare);

// Claude Code reports its limits to the command line. With no window the app still takes them in.
await journey('captures-while-closed', async (driver, _, f) => {
  const { id } = (await read(driver, 'create_profile', { provider: 'claude', label: 'Captured' })).profiles[0];
  await writeFile(join(home(f, id), 'signed'), 'claude', { mode: 0o600 });
  await read(driver, 'install_claude_statusline_hook', { profileId: id, scope: 'isolated', confirmed: true });
  const resets_at = Math.floor(Date.now() / 1000) + 4 * 3600;
  const capture = used => execFileSync(join(f.root, 'desktop/openusage'), ['capture', 'claude', '--profile', id],
    { env: environment(f), input: JSON.stringify({ rate_limits: { five_hour: { used_percentage: used, resets_at } } }), timeout: 30000 });
  const saved = used => waitFor(() => status(f).profiles.find(profile => profile.id === id)?.quota.windows[0]?.usedPercent === used, `the saved capture of ${used}%`, 90000);
  capture(36);
  await saved(36);
  await closeAll(f);
  await background(f, 64, 'after closing the window');
  capture(47);
  await saved(47);
  assert.equal(f.app.windows().length, 0, 'no window during the capture');
  await quit(f, 'Quit after the capture');
}, async f => {
  await prepare(f);
  await mkdir(join(f.root, 'bin'), { mode: 0o700 });
  await writeFile(join(f.root, 'bin/claude'), `#!/bin/sh
case "$*" in
  --version) echo 1.0.0 ;;
  'auth status') if test -f "$CLAUDE_CONFIG_DIR/signed"; then echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; fi ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  f.environment.PATH = join(f.root, 'bin') + ':/usr/bin:/bin';
  f.environment.CLAUDE_CONFIG_DIR = join(f.root, '.claude');
});

// SQLCipher can lock its memory and prints a line each time the computer refuses. With 64 KiB
// allowed and 13 saved limit windows, commit a5a2cc19 printed 8,413 lines.
await journey('no-repeated-memory-warning', async (driver, _, f) => {
  const { id } = (await read(driver, 'create_profile', { label: 'History' })).profiles[0];
  await f.app.trayReady();
  await quit(f, 'Quit before the history');
  execFileSync(process.env.OPENUSAGE_NATIVE_INSIGHTS_FIXTURE, [f.root, id], { timeout: 60000, env: { PATH: '/usr/bin:/bin',
    ...(process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT ? { OPENUSAGE_NATIVE_FIXTURE_ROOT: process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT } : {}) } });
  const child = spawn('prlimit', ['--memlock=65536:65536', '--', f.application], { env: environment(f), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = { total: 0, memory: 0 };
  let rest = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop();
    lines.total += parts.length;
    lines.memory += parts.filter(line => /mlock/i.test(line)).length;
  });
  await waitFor(() => f.app.dashboards().length === 1, 'the dashboard', 30000);
  await f.app.trayReady(state => state.menu.some(entry => entry.label?.startsWith('History · 5h')), 'the saved limit in the tray');
  await closeAll(f);
  await f.app.trayReady();
  await openFromTray(f);
  await quit(f, 'Quit after the history');
  console.log('output', JSON.stringify(lines));
  assert.ok(lines.memory <= 1, `the memory warning appears ${lines.memory} times`);
}, prepare);

// Thirty days on the app's own clock: a start, new logs, every page and four restores each day. Its
// logs, caches and restore points together stay under one cap (OU-NFR-022). The live records and the
// person's own backup files do not count. The newest and the oldest point that the app lists still
// bring back the account that existed only before that restore (OU-BACKUP-008).
const CAP = 64 * MiB;
const FIRST = Date.parse('2026-11-20T09:00:00Z');
const dayOfLogs = (f, day) => writeLog(f, `day-${day}`, new Date(FIRST + day * DAY - 3_600_000).toISOString(), 200);
async function files(folder) {
  const found = [];
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    try { found.push([path, (await stat(path)).size]); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return found;
}
// Everything that OpenUsage keeps beside the live records and the person's own backup files.
async function kept(f, fileName) {
  const mine = path => ![logHome(f), f.dirs.control, f.dirs.codex, f.dirs.downloads].some(folder => path.startsWith(folder + '/'))
    && !path.startsWith(f.database) && !path.includes('/' + fileName);
  const rows = (await files(f.root)).filter(([path]) => mine(path)).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, size]) => sum + size, 0);
  const points = rows.filter(([path]) => path.startsWith(join(dirname(f.database), 'restore-checkpoints') + '/'));
  console.log('kept', (total / MiB).toFixed(1), 'MiB, restore points', points.length, 'largest', JSON.stringify(rows.slice(0, 3).map(([path, size]) => [relative(f.root, path), size])));
  assert.ok(total <= CAP, `logs, caches and restore points use ${(total / MiB).toFixed(1)} MiB of ${CAP / MiB} MiB`);
}
const labels = async driver => (await read(driver, 'list_profiles')).profiles.map(profile => profile.label);
const points = async driver => (await read(driver, 'list_restore_checkpoints')).checkpoints.map(point => point.id);
async function undo(driver, checkpointId, account, when) {
  const { previewId } = await read(driver, 'prepare_checkpoint_restore_preview', { checkpointId });
  await read(driver, 'apply_restore', { previewId, confirmed: true });
  assert.deepEqual(await labels(driver), [account], `${when} brings back its account`);
}
async function scan(driver, when) {
  await read(driver, 'scan_local_logs');
  await waitFor(async () => { const { scan } = await read(driver, 'load_local_logs'); return scan.state === 'idle' && !!scan.lastScanAtUtc; }, when, 30000);
}

await journey('thirty-days', async (driver, restart, f) => {
  const password = 'OpenUsage synthetic thirty days 2026', accounts = new Map();
  let fileName;
  for (let day = 0; day < 30; day++) {
    if (day > 0) {
      await dayOfLogs(f, day);
      f.clock = new Date(FIRST + day * DAY).toISOString();
      driver = await restart();
    }
    await scan(driver, `the scan of day ${day + 1}`);
    for (const view of ['accounts', 'rank', 'settings', 'overview']) await driver.navigate(view);
    fileName ??= (await read(driver, 'create_backup', { password })).fileName;
    for (let restore = 0; restore < 4; restore++) {
      const label = `Day ${day + 1}, restore ${restore + 1}`;
      await read(driver, 'create_profile', { label });
      const { previewId } = await read(driver, 'prepare_restore_preview', { fileName, password });
      accounts.set((await read(driver, 'apply_restore', { previewId, confirmed: true })).checkpoint.id, label);
      assert.deepEqual(await labels(driver), [], 'the backup holds no account');
    }
  }
  const newest = [...accounts.keys()].at(-1);
  assert.ok((await points(driver)).includes(newest), 'the last restore can be undone');
  await undo(driver, newest, accounts.get(newest), 'the newest restore point');
  const oldest = (await points(driver)).at(-1);
  await undo(driver, oldest, accounts.get(oldest), 'the oldest listed restore point');
  await driver.stop();
  await kept(f, fileName);
}, async f => {
  f.clock = new Date(FIRST).toISOString();
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  await dayOfLogs(f, 0);
});

// The person looks at saved copies after a restore and closes each preview. Each look saves one more
// point. The point that undoes the last restore stays, also after a restart (OU-BACKUP-008). It is not
// the newest one any more. Many sessions make each point larger, so fewer looks fill the space.
await journey('undo-after-previews', async (driver, restart, f) => {
  const password = 'OpenUsage synthetic previews 2026';
  await scan(driver, 'the scan');
  const { fileName } = await read(driver, 'create_backup', { password });
  let last;
  for (const label of ['Before the first restore', 'Before the last restore']) {
    await read(driver, 'create_profile', { label });
    const { previewId } = await read(driver, 'prepare_restore_preview', { fileName, password });
    last = (await read(driver, 'apply_restore', { previewId, confirmed: true })).checkpoint.id;
    assert.deepEqual(await labels(driver), [], 'the backup holds no account');
  }
  await scan(driver, 'the scan after the restore');
  let source = last, bytes = 0, looks = 0;
  const look = async () => {
    const { previewId, checkpoint } = await read(driver, 'prepare_checkpoint_restore_preview', { checkpointId: source });
    await read(driver, 'cancel_restore_preview', { previewId });
    [source, bytes, looks] = [checkpoint.id, bytes + Number(checkpoint.fileBytes), looks + 1];
    assert.ok((await points(driver)).includes(last), `the last restore cannot be undone after ${looks} closed previews (${(bytes / MiB).toFixed(1)} MiB)`);
  };
  while (bytes <= CAP) await look();
  driver = await restart();
  for (let n = 0; n < 2; n++) await look();
  console.log('closed previews', looks);
  await kept(f, fileName);
  await undo(driver, last, 'Before the last restore', 'the point of the last restore');
  await driver.stop();
  await kept(f, fileName);
}, async f => {
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  for (let session = 0; session < 8000; session++) await writeLog(f, `look-${session}`, '2026-12-19T00:30:00Z', 1);
});
