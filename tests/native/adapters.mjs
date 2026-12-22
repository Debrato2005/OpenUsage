// Slice 3b. OU-FLEET-005/006, OU-SRC-009/010, OU-MON-002/005/011, AT-10, AT-13, AT-37, AT-46,
// AT-57–59, AT-62, AT-141. SC-048 route table, SC-049 Antigravity rule, SC-050 item 1.
//
// The fixtures and the fake server are in tests/contract/adapters/. The record contract is in
// crates/openusage-cli/tests/slice3a_capabilities.rs. Product contract that these journeys add:
//
// - native_test_step { op: 'adapters', origin } (native-test build only). After it, the app
//   sends every adapter HTTP request to `origin` over plain HTTP. The request keeps its declared
//   host in the Host header and its method, path, query, headers and body. A shipped build has
//   no native_test_step command, so it cannot accept the override (OU-SRC-009).
// - create_profile accepts a provider id from the capability record: { provider, label } for a
//   sign-in or provider CLI route, and { provider, label, apiKey } for a user key route.
// - A device flow polls at the provider interval on the native clock.
// - load_profile_quota returns the quota windows (existing contract). Labels: 300 minutes
//   "Five-hour", 10,080 minutes "Seven-day". A calendar month has windowDurationMins null and
//   a label that names the month.
// - load_profile_balance { profileId } returns null or { profileId, observedAtUtc, entries:
//   [{ kind, unit, amount, observedAtUtc }] }. amount is an exact decimal string. unit is an
//   ISO 4217 code, "credits" or "points". kind is "available", "total" or the provider's name.
// - load_adapter_changes { profileId } returns { changes: [{ observedAtUtc, kind:
//   "added_field" | "changed_field" | "missing_method", fields: [string] }] }. A field is a
//   name or path, never a value.
// - load_monitoring reports the profile issue: sign_in_required, source_changed, unsupported
//   or account_changed.
// - Every adapter HTTP request names OpenUsage in its User-Agent.
import assert from 'node:assert/strict';
import { checkDirectSpacing } from './direct-spacing.mjs';
import { execFile, spawn } from 'node:child_process';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { installCommand, loadFixtures, startFakeProviders } from '../contract/adapters/fake-server.mjs';
import { startSecretService } from './secret-service.mjs';
import { journey, read, setAdapter, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const run = promisify(execFile);
const fixtures = await loadFixtures();
const CANARIES = [
  'canary.person.3b@example.com',
  'ou3b-canary-token-5f1e9c',
  '/home/canary3b/private/prompt.txt',
  'OU3B CANARY PROMPT refactor the billing module',
  'fn ou3b_canary_code() {}',
];
const WATCHER = fileURLToPath(new URL('./fixtures/access-watch.py', import.meta.url));
const STAGGER_MS = 2000;
const keyFor = (provider, label) => `ou3b-synthetic-${provider}-${label.toLowerCase()}-key`;
const home = (f, id) => join(dirname(f.database), 'profiles', id);

// AT-62: cookie stores and the saved credentials of other tools. OpenUsage never opens them.
const FORBIDDEN = [
  'config/google-chrome/Default/Cookies',
  'config/chromium/Default/Cookies',
  'config/BraveSoftware/Brave-Browser/Default/Cookies',
  '.mozilla/firefox/ou3b.default/cookies.sqlite',
  'config/github-copilot/apps.json',
  'config/github-copilot/hosts.json',
  'config/gh/hosts.yml',
  '.local/share/kiro-cli/data.sqlite3',
  '.aws/sso/cache/kiro-auth-token.json',
  '.gemini/oauth_creds.json',
  '.claude/.credentials.json',
  'codex/auth.json',
];

async function prepare(f) {
  const bin = join(f.root, 'bin');
  await mkdir(bin, { mode: 0o700 });
  f.application = join(f.root, 'desktop');
  await copyFile(process.env.OPENUSAGE_NATIVE_BINARY, f.application);
  f.cli = join(bin, 'openusage');
  await copyFile(join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'), f.cli);
  f.environment.PATH = bin + ':/usr/bin:/bin';
  f.environment.HOME = f.root;
  f.environment.CLAUDE_CONFIG_DIR = join(f.root, '.claude');
  // The fake CLIs keep their scenario files outside every folder that the scans read.
  f.fake = join(f.root, 'fake-cli');
  await mkdir(f.fake, { mode: 0o700 });
  f.commands = {};
  for (const fixture of fixtures.values()) {
    if (fixture.command) f.commands[fixture.provider] = await installCommand(bin, fixture, f.fake);
  }
  f.forbidden = FORBIDDEN.map(path => join(f.root, path));
  for (const path of f.forbidden) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, 'OpenUsage synthetic AT-62 file. Never read.\n', { mode: 0o600 });
  }
  const ready = join(f.fake, 'watch-ready');
  const watcher = spawn('/usr/bin/python3', ['-I', WATCHER, ready, ...f.forbidden], { stdio: ['ignore', 'pipe', 'inherit'] });
  f.watch = { child: watcher, lines: [] };
  watcher.stdout.setEncoding('utf8').on('data', chunk => f.watch.lines.push(...chunk.split('\n').filter(Boolean)));
  await waitFor(async () => access(ready).then(() => true, () => false), 'AT-62 access watch');
}

async function forbiddenOpens(f) {
  f.watch.child.kill('SIGTERM');
  await new Promise(done => f.watch.child.exitCode !== null ? done() : f.watch.child.once('exit', done));
  return f.watch.lines.map(line => JSON.parse(line).path);
}

async function capabilities(f) {
  const { stdout } = await run(f.cli, ['capabilities', '--json'], { env: f.environment, timeout: 15000, maxBuffer: 4 << 20 });
  return JSON.parse(stdout);
}

function adapterOf(record, fixture) {
  const provider = record.providers.find(p => p.id === fixture.provider);
  const found = provider.adapters.filter(a => a.signIn === fixture.route && a.level !== 'local_log');
  assert.equal(found.length, 1, fixture.provider + ': one adapter');
  return { provider, adapter: found[0] };
}

async function refreshNow(driver, id) {
  await driver.navigate('accounts');
  await driver.openProfileReadings(id);
  const clicked = await driver.execute(`const b = [...document.querySelectorAll('button')].find(el =>
    el.getClientRects().length && !el.disabled && /^Refresh( now| usage)?$/i.test(el.innerText.trim()));
    if (b) b.click(); return Boolean(b);`);
  assert.ok(clicked, 'OU-ACCT-012 Refresh Now');
  await step(driver, 'settle');
}

async function signInDevice(driver, server, fixture, label) {
  const view = await read(driver, 'create_profile', { provider: fixture.provider, label });
  const id = view.profiles.find(p => p.label === label).id;
  await driver.navigate('accounts');
  await driver.openProfileReadings(id);
  const clicked = await driver.execute(`const b = [...document.querySelectorAll('button')].find(el =>
    el.getClientRects().length && !el.disabled && /^Sign in( with GitHub( Copilot)?)?$/.test(el.innerText.trim()));
    if (b) b.click(); return Boolean(b);`);
  assert.ok(clicked, 'Sign in with GitHub');
  await step(driver, 'settle');
  const { userCode, verificationUri, intervalSeconds, token } = fixture.signIn;
  await waitFor(async () => driver.execute(`return document.body.innerText.includes(arguments[0]) &&
    [...document.querySelectorAll('a[href]')].some(a => a.href === arguments[1] || a.href === arguments[1] + '/');`,
  [userCode, verificationUri]), 'the device code and the verification link');
  // OU-SRC-009: OpenUsage signs in with its own OAuth client, never a borrowed one.
  const code = server.requests.filter(r => r.path === '/login/device/code').at(-1);
  const clientId = new URLSearchParams(code.body).get('client_id');
  assert.ok(clientId, 'device code request names a client_id');
  assert.ok(!fixture.borrowedClientIds.includes(clientId), 'borrowed client_id ' + clientId);
  // The first poll gets authorization_pending, the second the token. The sign-in is complete
  // when the token reaches the quota host.
  const from = server.requests.length;
  const used = () => server.requests.slice(from).some(r => r.host === 'api.github.com' &&
    String(r.headers.authorization ?? '').includes(token));
  for (let poll = 0; poll < 6 && !used(); poll += 1) {
    await step(driver, 'advance', { ms: intervalSeconds * 1000 });
    await step(driver, 'settle');
  }
  assert.ok(used(), 'device sign-in completes and the first read uses the token');
  const polls = server.requests.slice(from).filter(r => r.path === '/login/oauth/access_token');
  assert.ok(polls.length >= 2 && polls.length <= 3, `polls at the provider interval: ${polls.length}`);
  return id;
}

async function addProfile(driver, server, fixture, label) {
  if (fixture.route === 'sign_in') return signInDevice(driver, server, fixture, label);
  const args = { provider: fixture.provider, label };
  if (fixture.route === 'user_key') args.apiKey = keyFor(fixture.provider, label);
  const view = await read(driver, 'create_profile', args);
  const profile = view.profiles.find(p => p.label === label);
  assert.equal(profile?.provider, fixture.provider, label);
  await step(driver, 'settle');
  // OU-MON-002: starts for profiles of one provider are at least 2 seconds apart, and settle
  // advances no time. The new profile can wait one stagger for each other profile of its provider.
  const others = view.profiles.filter(p => p.provider === fixture.provider && p.id !== profile.id).length;
  if (others) {
    await step(driver, 'advance', { ms: others * STAGGER_MS });
    await step(driver, 'settle');
  }
  return profile.id;
}

// No reading yet: no windows, no balance entries and no quota history.
const NONE = Object.freeze({ stamp: JSON.stringify([null, null]), windows: [], entries: [], history: [], quotaAt: null });

// The newest reading of a profile, flattened to windows and balance entries, with the newest
// page of its quota history.
async function reading(driver, id) {
  const quota = await read(driver, 'load_profile_quota', { profileId: id });
  const balance = await read(driver, 'load_profile_balance', { profileId: id });
  const history = await read(driver, 'load_profile_quota_history', { profileId: id, beforeRunId: null });
  assert.equal(history.profileId, id);
  const windows = (quota?.limits ?? []).flatMap(limit => [limit.primary, limit.secondary].filter(Boolean)
    .map(window => ({ ...window, limitName: limit.limitName })));
  if (balance) {
    assert.equal(balance.profileId, id);
    for (const entry of balance.entries) assert.equal(typeof entry.amount, 'string', 'an exact decimal string');
  }
  return {
    windows, entries: balance?.entries ?? [], history: history.entries,
    stamp: JSON.stringify([quota?.observedAtUtc ?? null, balance?.observedAtUtc ?? null]),
    quotaAt: quota?.observedAtUtc ?? null,
  };
}

const decimal = value => {
  const text = String(value).trim().replace(/^\+/, '');
  assert.match(text, /^-?\d+(\.\d+)?$/, 'decimal ' + value);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};
const labelMatches = (actual, expected) => typeof expected === 'string'
  ? actual === expected : new RegExp(expected.pattern, expected.flags).test(actual);
const windowMatches = (w, e) => (e.label === undefined || labelMatches(w.label, e.label))
  && (e.limitName === undefined || w.limitName === e.limitName)
  && (!('windowDurationMins' in e) || w.windowDurationMins === e.windowDurationMins)
  && (e.usedPercent === undefined || (Number.isInteger(e.usedPercent) ? w.usedPercent === e.usedPercent : Math.abs(w.usedPercent - e.usedPercent) <= 0.5))
  && (!('resetsAtUnix' in e) || w.resetsAtUnix === e.resetsAtUnix);
const entryMatches = (b, e) => b.unit === e.unit && (e.kind === undefined || b.kind === e.kind)
  && (e.amount === undefined || decimal(b.amount) === decimal(e.amount));

async function issueOf(driver, id) {
  const status = (await read(driver, 'load_monitoring')).profiles.find(p => p.profileId === id);
  assert.ok(status, 'monitoring status for ' + id);
  return status.issue;
}

async function check(driver, id, where, expect, before, extra = {}) {
  const now = await reading(driver, id);
  for (const e of expect.quota ?? []) {
    assert.ok(now.windows.some(w => windowMatches(w, e)), `${where}: window ${JSON.stringify(e)} in ${JSON.stringify(now.windows)}`);
  }
  for (const e of expect.balance ?? []) {
    assert.ok(now.entries.some(b => entryMatches(b, e)), `${where}: balance ${JSON.stringify(e)} in ${JSON.stringify(now.entries)}`);
  }
  // Missing differs from zero. A newer reading leaves the value out. It never shows 0.
  if (expect.absent && now.stamp !== before.stamp) {
    for (const e of expect.absent.quota ?? []) {
      assert.ok(!now.windows.some(w => windowMatches(w, e)), `${where}: window ${JSON.stringify(e)} must be Not available`);
    }
    for (const e of expect.absent.balance ?? []) {
      assert.ok(!now.entries.some(b => entryMatches(b, e)), `${where}: balance ${JSON.stringify(e)} must be Not available`);
    }
  }
  // The saved values stay, not only their timestamps. A reading that replaces the windows
  // under the old timestamp fails (OU-FLEET-006, AT-57).
  if (expect.history === 'unchanged') {
    assert.equal(now.stamp, before.stamp, `${where}: no new reading and no guessed value`);
    // The observation stays fixed while Rust evaluates pace at the new virtual time.
    const { nowMs } = await step(driver, 'settle');
    const evaluatedAtMs = Date.parse('2026-12-19T01:00:00Z') + nowMs;
    const expected = before.windows.map(w => w.pace
      ? { ...w, pace: { ...w.pace, evaluatedAtMs } } : w);
    assert.deepEqual(now.windows, expected, `${where}: the saved windows stay`);
    assert.deepEqual(now.entries, before.entries, `${where}: the saved balance stays`);
    assert.deepEqual(now.history, before.history, `${where}: the quota history stays`);
  }
  // AT-13: a sparse update keeps the prior credit state until a full read.
  for (const e of expect.kept?.balance ?? []) {
    const prior = before.entries.find(b => entryMatches(b, e));
    const kept = now.entries.find(b => entryMatches(b, e));
    assert.ok(prior && kept, `${where}: kept ${JSON.stringify(e)}`);
    assert.deepEqual(kept, prior, `${where}: the sparse read keeps ${e.unit}`);
  }
  const issue = await issueOf(driver, id);
  if (expect.issue) assert.equal(issue, expect.issue, where + ': issue');
  else if (extra.clean) assert.equal(issue, null, where + ': no issue after a valid read');
  if (expect.change) {
    const { changes } = await read(driver, 'load_adapter_changes', { profileId: id });
    assert.ok(changes.some(c => c.kind === expect.change.kind &&
      (!expect.change.field || c.fields.some(field => field === expect.change.field || field.endsWith(expect.change.field)))),
    `${where}: change ${JSON.stringify(expect.change)} in ${JSON.stringify(changes)}`);
    for (const change of changes) for (const field of change.fields) {
      assert.ok(!CANARIES.some(c => field.includes(c)), `${where}: a change record holds a value`);
    }
  }
  return now;
}

// One scheduled read of one profile at the effective interval.
async function scheduled(driver, id, interval) {
  const { nowMs } = await step(driver, 'settle');
  const state = await step(driver, 'advance', { ms: interval });
  const start = state.events.find(e => e.kind === 'start' && e.id === id && e.atMs > nowMs);
  assert.ok(start, `a scheduled read of ${id} within ${interval} ms`);
  return { state: await step(driver, 'settle'), start };
}

// The credential in the Authorization header for each declared scheme. GLM takes the key with
// or without Bearer (opencode-quota source). GitHub takes an OAuth token as "token" or "Bearer".
const SCHEMES = {
  bearer: header => /^Bearer (\S+)$/i.exec(header)?.[1],
  bearer_or_raw: header => /^Bearer (\S+)$/i.exec(header)?.[1] ?? (/^\S+$/.test(header) ? header : undefined),
  token: header => /^(?:token|Bearer) (\S+)$/i.exec(header)?.[1],
};

// null for a request that the fixture declares without auth, '' for a keyed request that
// carries no credential in the declared scheme.
function credential(fixture, request) {
  const scheme = fixture.requests.find(r => r.method === request.method && r.host === request.host && r.path === request.path)?.auth;
  if (!scheme) return null;
  assert.ok(SCHEMES[scheme], `${fixture.provider}: auth scheme ${scheme}`);
  return SCHEMES[scheme](String(request.headers.authorization ?? '').trim()) ?? '';
}

// The first read of a new key profile sends that profile's own key (OU-SRC-007). With
// assertTrace, every keyed read then carries the key of one known profile.
function sendsOwnKey(server, fixture, from, label) {
  if (fixture.route !== 'user_key') return;
  const own = keyFor(fixture.provider, label);
  assert.ok(server.requests.slice(from).some(r => r.provider === fixture.provider && credential(fixture, r) === own),
    `${label}: the read sends the ${label} key`);
}

// allowed: the credentials of this provider's profiles in the journey.
function assertTrace(requests, fixture, keys, allowed) {
  const hosts = new Set(fixture.requests.map(r => r.host));
  for (const request of requests) {
    const where = `${request.method} ${request.host}${request.path}`;
    assert.ok(request.provider === fixture.provider, `${where}: only declared methods and hosts (AT-37, OU-SRC-009)`);
    const presented = credential(fixture, request);
    if (presented !== null) {
      assert.ok(allowed.includes(presented), `${where}: ${presented ? 'an unknown credential' : 'no credential'} in the declared scheme (OU-SRC-007)`);
    }
    assert.match(String(request.headers['user-agent'] ?? ''), /OpenUsage/, `${where}: OpenUsage names itself`);
    assert.ok(!/GitHubCopilotChat|vscode/i.test(String(request.headers['user-agent'] ?? '')), `${where}: no borrowed client`);
    assert.equal(request.headers['editor-version'], undefined, `${where}: no borrowed editor header`);
    assert.equal(request.headers.cookie, undefined, `${where}: no cookie`);
    const carried = JSON.stringify([request.headers, request.query, request.body]);
    for (const [owner, key] of keys) {
      if (carried.includes(key)) assert.ok(owner === fixture.provider && hosts.has(request.host), `${where}: the ${owner} key reaches only its host`);
    }
  }
}

async function canaryFree(driver, f, ids) {
  const before = await readdir(join(f.dirs.downloads, 'OpenUsage')).catch(() => []);
  await read(driver, 'export_application_data', { confirmed: true });
  const folder = join(f.dirs.downloads, 'OpenUsage');
  const exported = (await readdir(folder)).filter(n => !before.includes(n) && n.endsWith('.json'));
  assert.equal(exported.length, 1, 'one export');
  const texts = [await readFile(join(folder, exported[0]), 'utf8')];
  for (const id of ids) {
    for (const [command, args] of [['load_profile_quota', { profileId: id }], ['load_profile_balance', { profileId: id }],
      ['load_adapter_changes', { profileId: id }]]) texts.push(JSON.stringify(await driver.invoke(command, args)));
  }
  texts.push(JSON.stringify(await driver.invoke('list_profiles', {})));
  await driver.navigate('accounts');
  for (const id of ids) {
    await driver.openProfileReadings(id);
    texts.push(await driver.execute('return document.body.innerText;'));
  }
  await driver.navigate('settings');
  texts.push(await driver.execute('return document.body.innerText;'));
  texts.push(Buffer.concat(driver.logs).toString('utf8'));
  for (const value of CANARIES) assert.ok(!texts.some(t => t.includes(value)), 'AT-59: ' + value);
  // The AT-62 watch reports any open of a forbidden file, so the scan skips those files. An
  // app write to one of them needs an open, and the watch reports it.
  const files = [];
  for (const dir of [f.dirs.data, f.dirs.config, f.dirs.cache, f.dirs.state]) {
    for (const path of await list(dir)) {
      if (f.forbidden.includes(path)) continue;
      const bytes = await readFile(path);
      if (CANARIES.some(c => bytes.includes(c))) files.push(path);
    }
  }
  assert.deepEqual(files, [], 'AT-59: files that carry a canary');
}

async function list(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await list(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

// The interval floor holds: two scheduled starts of one profile are never closer than the
// effective interval (OU-MON-002), unless a Refresh Now started the second one.
function assertSpacing(state, id, interval, manual = []) {
  const starts = state.events.filter(e => e.kind === 'start' && e.id === id).map(e => e.atMs);
  for (let i = 1; i < starts.length; i += 1) {
    if (manual.includes(starts[i])) continue;
    assert.ok(starts[i] - starts[i - 1] >= interval, `${id}: starts ${starts[i - 1]} and ${starts[i]} are closer than ${interval} ms`);
  }
}

// AT-141 replay for one adapter on its own schedule.
async function replay(driver, f, server, fixture, record) {
  const { adapter } = adapterOf(record, fixture);
  if (!adapter.defaultEnabled) await setAdapter(driver, adapter.tool, true);
  const interval = Math.max(5, adapter.intervalFloorMinutes) * 60000;
  const cli = f.commands[fixture.provider];
  const select = name => cli ? cli.use(name) : server.use(fixture.provider, name);
  const scenarios = fixture.scenarios;
  await select('valid');
  let from = server.requests.length;
  const main = await addProfile(driver, server, fixture, 'Main');
  let last = await check(driver, main, 'valid', scenarios.valid.expect, NONE, { clean: true });
  sendsOwnKey(server, fixture, from, 'Main');
  assert.ok(last.quotaAt || last.entries.length, 'the first read saves a reading');

  const order = ['addedField', 'canary', 'missing', 'valid', 'changedField', 'valid'];
  if (scenarios.sparse) order.push('sparse', 'valid');
  for (const name of order) {
    await select(name);
    const runs = cli ? (await cli.runs()).length : 0;
    await scheduled(driver, main, interval);
    last = await check(driver, main, name, scenarios[name].expect, last, { clean: name === 'valid' });
    if (cli) {
      const added = (await cli.runs()).slice(runs);
      assert.equal(added.length, 1, `${name}: one run`);
      assert.equal(added[0].args, fixture.command.args.join(' '), `${name}: only the declared command`);
      assert.equal(added[0].home, home(f, main), `${name}: the profile's own home`);
    }
  }
  await canaryFree(driver, f, [main]);

  // OU-MON-002 and OU-MON-010: an explicit retry time extends the interval.
  if (!scenarios.rateLimited.notApplicable) {
    await select('rateLimited');
    const { state, start } = await scheduled(driver, main, interval);
    const retryAt = state.retryAtMs[main];
    assert.ok(retryAt >= start.atMs + scenarios.rateLimited.expect.retryAfterSeconds * 1000, `Retry-After holds: ${retryAt}`);
    last = await check(driver, main, 'rateLimited', scenarios.rateLimited.expect, last);
    await select('valid');
    const after = await step(driver, 'advance', { ms: retryAt - state.nowMs + interval });
    const next = after.events.find(e => e.kind === 'start' && e.id === main && e.atMs > start.atMs);
    assert.ok(next && next.atMs >= retryAt, `no read before the retry time (${next?.atMs} < ${retryAt})`);
    await step(driver, 'settle');
    last = await check(driver, main, 'valid after the retry time', scenarios.valid.expect, last, { clean: true });
  }

  // AT-46: a method missing in the pinned version marks the capability Unsupported. The app
  // stays usable and the other profile keeps its reading.
  if (!scenarios.missingMethod.notApplicable) {
    await select('missingMethod');
    const runs = cli ? (await cli.runs()).length : 0;
    from = server.requests.length;
    const gone = await addProfile(driver, server, fixture, 'Gone');
    await check(driver, gone, 'missingMethod', scenarios.missingMethod.expect, NONE);
    sendsOwnKey(server, fixture, from, 'Gone');
    if (scenarios.missingMethod.expect.runs) {
      assert.equal((await cli.runs()).length - runs, scenarios.missingMethod.expect.runs, 'no fallback command (AT-37)');
    }
    assert.equal((await reading(driver, main)).stamp, last.stamp, 'the other profile keeps its reading');
    assert.ok((await read(driver, 'list_profiles')).profiles.length >= 2, 'the app stays usable');
  }

  // The account behind the session changes. No reading is attributed to the first account.
  if (!scenarios.wrongAccount.notApplicable) {
    await select('wrongAccount');
    const before = await reading(driver, main);
    await scheduled(driver, main, interval);
    await check(driver, main, 'wrongAccount', scenarios.wrongAccount.expect, before);
  }

  // OU-MON-011: a rejected key or session pauses that profile until reconnect.
  await select('expired');
  from = server.requests.length;
  const expired = await addProfile(driver, server, fixture, 'Expired');
  await check(driver, expired, 'expired', scenarios.expired.expect, NONE);
  sendsOwnKey(server, fixture, from, 'Expired');
  const pausedAt = (await step(driver, 'settle')).nowMs;
  const paused = await step(driver, 'advance', { ms: 2 * interval });
  assert.deepEqual(paused.events.filter(e => e.kind === 'start' && e.id === expired && e.atMs > pausedAt), [],
    'no read while sign-in is needed');
  assertSpacing(await step(driver, 'settle'), main, interval);

  return main;
}

// One journey for each HTTP adapter.
for (const fixture of fixtures.values()) {
  if (!fixture.requests) continue;
  await journey('adapter-' + fixture.provider, async (driver, _restart, f) => {
    const server = await startFakeProviders(fixtures);
    try {
      await step(driver, 'adapters', { origin: server.origin });
      const record = await capabilities(f);
      await replay(driver, f, server, fixture, record);
      const keys = ['Main', 'Gone', 'Expired'].map(label => [fixture.provider, keyFor(fixture.provider, label)]);
      if (fixture.signIn) keys.push([fixture.provider, fixture.signIn.token]);
      const allowed = fixture.signIn ? [fixture.signIn.token] : keys.map(([, key]) => key);
      assert.ok(server.requests.length > 0, 'the fake server saw the reads');
      assertTrace(server.requests, fixture, keys, allowed);
      assert.deepEqual(await forbiddenOpens(f), [], 'AT-62: no cookie store or other tool credentials');
    } finally {
      f.watch.child.kill('SIGTERM');
      await server.close();
    }
  }, prepare);
}

// Kiro: the provider CLI on the user interval, in the profile's own home.
await journey('adapter-kiro', async (driver, _restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    await replay(driver, f, server, fixtures.get('kiro'), await capabilities(f));
    assert.deepEqual(server.requests, [], 'OpenUsage itself contacts no Kiro host');
    for (const runRecord of await f.commands.kiro.runs()) {
      assert.equal(runRecord.args, 'chat --no-interactive /usage --v2', 'only the declared command');
    }
    assert.deepEqual(await f.commands.antigravity.runs(), [], 'no agy run');
    assert.deepEqual(await forbiddenOpens(f), [], 'AT-62: no cookie store or other tool credentials');
  } finally {
    f.watch.child.kill('SIGTERM');
    await server.close();
  }
}, prepare);

// SC-049: no schedule starts agy. A manual refresh runs only the declared command in the
// profile's own home, and the reading lands on that profile.
await journey('adapter-antigravity', async (driver, _restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    const fixture = fixtures.get('antigravity');
    const record = await capabilities(f);
    const { adapter } = adapterOf(record, fixture);
    const agy = f.commands.antigravity;
    const expected = fixture.command.args.join(' ');
    await agy.use('valid');
    const ids = [];
    for (const label of ['First', 'Second']) {
      const view = await read(driver, 'create_profile', { provider: 'antigravity', label });
      ids.push(view.profiles.find(p => p.label === label).id);
    }
    const [first, second] = ids;
    if (!adapter.defaultEnabled) {
      // Off by default: a refresh runs nothing.
      await driver.navigate('accounts');
      await driver.openProfileReadings(first);
      await driver.execute(`const b = [...document.querySelectorAll('button')].find(el =>
        el.getClientRects().length && !el.disabled && /^Refresh( now| usage)?$/i.test(el.innerText.trim())); if (b) b.click(); return true;`);
      await step(driver, 'settle');
      assert.deepEqual(await agy.runs(), [], 'a disabled adapter runs no agy');
      await setAdapter(driver, adapter.tool, true);
    }
    // Sixty minutes and every interval pass. No schedule starts agy.
    for (let minute = 0; minute < 61; minute += 1) await step(driver, 'advance', { ms: 60000 });
    await step(driver, 'settle');
    assert.deepEqual(await agy.runs(), [], 'no schedule starts agy');

    const manual = async (id, scenario) => {
      await agy.use(scenario);
      await step(driver, 'advance', { ms: 30000 });
      const before = (await agy.runs()).length;
      await refreshNow(driver, id);
      const runs = (await agy.runs()).slice(before);
      assert.equal(runs.length, 1, `${scenario}: one agy run`);
      assert.equal(runs[0].args, expected, `${scenario}: only agy ${expected}`);
      assert.equal(runs[0].home, home(f, id), `${scenario}: the profile's own home`);
    };
    let last = NONE;
    await manual(first, 'valid');
    last = await check(driver, first, 'valid', fixture.scenarios.valid.expect, last, { clean: true });
    assert.equal((await reading(driver, second)).quotaAt, null, 'the reading lands only on the refreshed profile');
    for (const scenario of ['addedField', 'canary', 'missing', 'valid', 'changedField', 'valid', 'expired']) {
      await manual(first, scenario);
      last = await check(driver, first, scenario, fixture.scenarios[scenario].expect, last, { clean: scenario === 'valid' });
    }
    await canaryFree(driver, f, [first, second]);
    assert.equal((await reading(driver, second)).quotaAt, null, 'the second profile has no reading');
    await manual(second, 'valid');
    await check(driver, second, 'second valid', fixture.scenarios.valid.expect, NONE, { clean: true });
    const quietFrom = (await step(driver, 'settle')).nowMs;
    const state = await step(driver, 'advance', { ms: 3 * Math.max(5, adapter.intervalFloorMinutes) * 60000 });
    assert.equal((await agy.runs()).length, 9, 'only the nine manual refreshes ran agy');
    assert.deepEqual(state.events.filter(e => e.kind === 'start' && ids.includes(e.id) && e.atMs > quietFrom), [],
      'no scheduled start for an Antigravity profile');
    assert.deepEqual(server.requests, [], 'OpenUsage itself contacts no Antigravity host');
    assert.deepEqual(await forbiddenOpens(f), [], 'AT-62: no cookie store or other tool credentials');
  } finally {
    f.watch.child.kill('SIGTERM');
    await server.close();
  }
}, prepare);

// OU-FLEET-006, OU-SRC-010, AT-141: every user key adapter at once. One failure and one
// disabled adapter leave the other readings intact.
await journey('adapter-fleet', async (driver, _restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    const record = await capabilities(f);
    const keyed = [...fixtures.values()].filter(x => x.route === 'user_key');
    const profiles = new Map();
    const effective = new Map();
    let interval = 5 * 60000;
    for (const fixture of keyed) {
      const { adapter } = adapterOf(record, fixture);
      if (!adapter.defaultEnabled) await setAdapter(driver, adapter.tool, true);
      effective.set(fixture.provider, Math.max(5, adapter.intervalFloorMinutes) * 60000);
      interval = Math.max(interval, effective.get(fixture.provider));
      server.use(fixture.provider, 'valid');
    }

    // The Add account form offers each key provider and takes the key in a password field.
    const ui = keyed[0];
    const uiName = record.providers.find(p => p.id === ui.provider).name;
    await driver.openProfileCreate();
    const offered = await driver.execute(`
      const provider = [...document.querySelectorAll('select')].find(el => Array.from(el.labels).some(l => l.innerText.trim() === 'Provider'));
      return provider ? Array.from(provider.options).map(o => o.text.trim()) : [];`);
    for (const fixture of keyed) {
      const providerName = record.providers.find(p => p.id === fixture.provider).name;
      assert.ok(offered.includes(providerName), 'Add account offers ' + providerName);
    }
    assert.ok(await driver.execute(`
      const provider = [...document.querySelectorAll('select')].find(el => Array.from(el.labels).some(l => l.innerText.trim() === 'Provider'));
      const option = Array.from(provider.options).find(o => o.text.trim() === arguments[0]);
      if (!option) return false;
      provider.value = option.value;
      provider.dispatchEvent(new Event('change', { bubbles: true }));
      return true;`, [uiName]), 'choose ' + uiName);
    for (const [label, value] of [['Alias', 'Fleet'], ['API key', keyFor(ui.provider, 'Fleet')]]) {
      const field = await driver.execute(`return [...document.querySelectorAll('input')].find(el =>
        el.getClientRects().length && (el.getAttribute('aria-label') === arguments[0] ||
        Array.from(el.labels).some(l => l.innerText.trim() === arguments[0]))) ?? null;`, [label]);
      assert.ok(field, label);
      if (label === 'API key') assert.equal(await driver.execute('return arguments[0].type;', [field]), 'password');
      await driver.request('POST', '/session/' + driver.session + '/element/' +
        field['element-6066-11e4-a52e-4f735466cecf'] + '/value', { text: value, value: [...value] });
    }
    await driver.execute(`[...document.querySelectorAll('button')].find(el =>
      el.type === 'submit' && el.getClientRects().length && el.innerText === 'Add account').click(); return true;`);
    await step(driver, 'settle');
    const fleet = (await read(driver, 'list_profiles')).profiles.find(p => p.label === 'Fleet');
    assert.equal(fleet?.provider, ui.provider, 'the form adds a key account');
    profiles.set(ui.provider, fleet.id);
    for (const fixture of keyed.slice(1)) {
      const view = await read(driver, 'create_profile', { provider: fixture.provider, label: 'Fleet', apiKey: keyFor(fixture.provider, 'Fleet') });
      profiles.set(fixture.provider, view.profiles.filter(p => p.provider === fixture.provider && p.label === 'Fleet').at(-1).id);
      await step(driver, 'settle');
    }
    const last = new Map();
    for (const fixture of keyed) {
      last.set(fixture.provider, await check(driver, profiles.get(fixture.provider), fixture.provider + ' valid',
        fixture.scenarios.valid.expect, NONE, { clean: true }));
    }

    // One adapter fails its format and one loses its key. The others read as before.
    const [broken, rejected, disabled, ...healthy] = keyed;
    server.use(broken.provider, 'changedField');
    server.use(rejected.provider, 'expired');
    await step(driver, 'advance', { ms: interval });
    await step(driver, 'settle');
    await check(driver, profiles.get(broken.provider), broken.provider + ' changedField', broken.scenarios.changedField.expect, last.get(broken.provider));
    await check(driver, profiles.get(rejected.provider), rejected.provider + ' expired', rejected.scenarios.expired.expect, last.get(rejected.provider));
    for (const fixture of [disabled, ...healthy]) {
      const now = await check(driver, profiles.get(fixture.provider), fixture.provider + ' beside the failures',
        fixture.scenarios.valid.expect, NONE, { clean: true });
      assert.notEqual(now.stamp, last.get(fixture.provider).stamp, fixture.provider + ': a new reading');
      last.set(fixture.provider, now);
    }

    // OU-FLEET-006: the user disables one adapter. Its collection stops, its history stays.
    const { adapter } = adapterOf(record, disabled);
    const disabledId = profiles.get(disabled.provider);
    const history = await read(driver, 'load_profile_quota_history', { profileId: disabledId, beforeRunId: null });
    assert.ok(history.entries.length > 0, 'the disabled adapter has history to keep');
    await setAdapter(driver, adapter.tool, false);
    const seen = server.requests.filter(r => r.provider === disabled.provider).length;
    await step(driver, 'advance', { ms: 2 * interval });
    const state = await step(driver, 'settle');
    assert.equal(server.requests.filter(r => r.provider === disabled.provider).length, seen, 'a disabled adapter sends no request');
    assert.equal((await reading(driver, disabledId)).stamp, last.get(disabled.provider).stamp, 'the disabled adapter keeps its reading');
    assert.deepEqual(await read(driver, 'load_profile_quota_history', { profileId: disabledId, beforeRunId: null }), history, 'history stays');
    for (const fixture of healthy) {
      const now = await reading(driver, profiles.get(fixture.provider));
      assert.notEqual(now.stamp, last.get(fixture.provider).stamp, fixture.provider + ': reads go on');
    }
    for (const fixture of keyed) assertSpacing(state, profiles.get(fixture.provider), effective.get(fixture.provider));

    const keys = keyed.map(fixture => [fixture.provider, keyFor(fixture.provider, 'Fleet')]);
    for (const fixture of keyed) {
      assertTrace(server.requests.filter(r => r.provider === fixture.provider), fixture, keys, [keyFor(fixture.provider, 'Fleet')]);
    }
    assert.deepEqual(server.requests.filter(r => r.provider === null), [], 'no request outside the declared hosts and methods');
    assert.deepEqual(await forbiddenOpens(f), [], 'AT-62: no cookie store or other tool credentials');
  } finally {
    f.watch.child.kill('SIGTERM');
    await server.close();
  }
}, prepare);

// OU-MON-002/005, SC-055. A person who wants a reading sooner than the next routine one presses
// Refresh Now. Only the 30-second cooldown and the provider spacing delay it. All profiles are
// past that cooldown and minutes short of the next routine read, so only the direct command can
// cause these requests.
await journey('direct-adapter-spacing', async driver => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    const create = async (provider, label) => {
      server.use(provider, 'valid');
      const view = await read(driver, 'create_profile', { provider, label, apiKey: keyFor(provider, label) });
      return view.profiles.find(p => p.label === label).id;
    };
    const first = await create('deepseek', 'First');
    const independent = await create('openrouter', 'Independent');
    await step(driver, 'settle');
    await step(driver, 'advance', { ms: STAGGER_MS });
    const second = await create('deepseek', 'Second');
    await step(driver, 'settle');
    await step(driver, 'advance', { ms: 30000 });
    const counts = () => ['deepseek', 'openrouter'].map(p => server.requests.filter(r => r.provider === p).length);
    assert.deepEqual(counts(), [2, 1]);
    const refresh = profileId => read(driver, 'refresh_provider_quota', { profileId });
    await refresh(first);
    await refresh(independent);
    assert.deepEqual(counts(), [3, 2], 'another provider is free to start');
    await checkDirectSpacing(driver, second, () => {
      assert.deepEqual(counts(), [3, 2], 'the same provider must wait');
    });
    assert.deepEqual(counts(), [4, 2]);
    sendsOwnKey(server, fixtures.get('deepseek'), 5, 'Second');
  } finally {
    await server.close();
  }
});

// OU-MON-001/013, OU-FLEET-006, SC-055. A restart gives a connected account one read at once and
// then one every 5 minutes. An archived, signed-out or turned-off account gets none.
await journey('adapter-restart', async (driver, restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    const add = async (provider, label, scenario = 'valid') => {
      server.use(provider, scenario);
      return addProfile(driver, server, fixtures.get(provider), label);
    };
    const kept = await add('deepseek', 'Kept');
    const others = {
      archived: await add('deepseek', 'Archived'),
      'signed-out': await add('kimi', 'Expired', 'expired'),
      'turned-off': await add('openrouter', 'Off'),
    };
    await read(driver, 'set_profile_archived', { id: others.archived, archived: true });
    await setAdapter(driver, 'OpenRouter', false);
    const before = await reading(driver, kept);
    assert.ok(before.entries.length, 'a saved balance before the restart');
    const saved = (await read(driver, 'list_profiles')).profiles;
    assert.equal(saved.find(p => p.id === others['signed-out']).connectionState, 'authentication_required');

    server.use('kimi', 'valid');
    const sent = server.requests.length;
    f.clock = '2026-12-19T03:00:00Z';
    driver = await restart();
    const starts = state => state.events.filter(e => e.kind === 'start').map(e => [e.id, e.atMs]);
    assert.deepEqual(starts(await step(driver, 'adapters', { origin: server.origin })), [[kept, 0]], 'one read at once');
    const now = await check(driver, kept, 'after the restart', fixtures.get('deepseek').scenarios.valid.expect, NONE, { clean: true });
    assert.notEqual(now.stamp, before.stamp, 'a new reading');
    assert.deepEqual(starts(await step(driver, 'advance', { ms: 299999 })), [[kept, 0]]);
    assert.deepEqual(starts(await step(driver, 'advance', { ms: 1 })), [[kept, 0], [kept, 300000]]);
    assert.ok(server.requests.length > sent);
    sendsOwnKey(server, fixtures.get('deepseek'), sent, 'Kept');
    assert.deepEqual([...new Set(server.requests.slice(sent).map(r => r.provider))], ['deepseek']);
    const status = await read(driver, 'load_monitoring');
    assert.equal(status.state, 'running');
    for (const [name, id] of Object.entries(others)) {
      assert.notEqual(status.profiles.find(p => p.profileId === id)?.state, 'running', `the ${name} account has no schedule`);
    }
  } finally {
    await server.close();
  }
}, startSecretService);

// SC-056 item 3, SC-058, OU-INS-001. A reading that Accounts and Compare show as current is current
// for the Left view too: usual value, prediction and Weather vote. This holds for each provider and
// for an accepted reading with the Unverified mark. Contract: load_workbench follows the virtual
// clock in a native-test build.
await journey('adapter-left', async driver => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    await setAdapter(driver, 'GLM', true);
    server.use('glm', 'valid');
    const id = await addProfile(driver, server, fixtures.get('glm'), 'Left');
    const { windows, quotaAt } = await reading(driver, id);
    const known = windows.filter(w => w.windowDurationMins !== null && w.resetsAtUnix * 1000 > Date.parse(quotaAt));
    assert.ok(known.length, 'a window with a known length and reset');
    const at = Date.parse(quotaAt);
    const report = await read(driver, 'load_workbench', { profileId: id, from: at - 3_600_000, to: at + 60_000, minutes: 60 });
    for (const window of known) {
      const left = report.windows.find(w => w.window.minutes === window.windowDurationMins);
      assert.equal(left?.current.remaining, 100 - window.usedPercent);
      assert.equal(left.available, true, `the ${window.windowDurationMins}-minute window is current`);
    }
  } finally {
    await server.close();
  }
}, startSecretService);
