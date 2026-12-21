// AT-118, AT-119. OU-ACCT-020–023, OU-AUTH-010, OU-SRC-007/008/012–016.
import assert from 'node:assert/strict';
import { checkDirectSpacing } from './direct-spacing.mjs';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { access, copyFile, lstat, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CODEX_SENTINEL } from './private-fixture.mjs';
import { journey, read, step, within } from './slice-fixture.mjs';
import { startSecretService } from './secret-service.mjs';
import { createHash } from 'node:crypto';
import { waitFor } from './webdriver.mjs';

const home = (f, id) => join(dirname(f.database), 'profiles', id);
const capture = (f, id) => join(dirname(f.database), 'captured', 'claude-' + id + '.json');
const text = path => readFile(path, 'utf8');
const run = promisify(execFile);
const privateFile = (path, data) => writeFile(path, data, { mode: 0o600 });
async function prepare(f) {
  const bin = join(f.root, 'bin');
  await mkdir(bin, { mode: 0o700 });
  f.application = join(f.root, 'desktop');
  await copyFile(process.env.OPENUSAGE_NATIVE_BINARY, f.application);
  await copyFile(join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'), join(bin, 'openusage'));
  f.environment.PATH = bin + ':/usr/bin:/bin';
  f.environment.HOME = f.root;
  f.environment.CLAUDE_CONFIG_DIR = join(f.root, '.claude');
  f.environment.TRACE = join(f.root, 'calls');
  await privateFile(f.environment.TRACE, '');
  const executable = (name, body) => writeFile(join(bin, name), '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
  await executable('kitty', 'shift; exec "$@"');
  await executable('original', 'printf "original\\n" >> "$TRACE"; cat; exit 7');
  await executable('codex', 'echo codex >> "$TRACE"; exit 1');
  for (const [tool, variable] of [['claude', 'CLAUDE_CONFIG_DIR'], ['gemini', 'GEMINI_CLI_HOME'], ['agy', 'HOME']]) {
    await executable(tool, `
      dir="$${variable}"
      printf "%s|%s|%s\\n" "${tool}" "$*" "$dir" >> "$TRACE"
      case "$*" in
        --version) echo 1.0.0 ;;
        'auth status') if test -f "$dir/signed"; then echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; fi ;;
        'auth login'|login|'') printf '%s' '${tool}' > "$dir/signed" ;;
        *) exit 2 ;;
      esac`);
  }
}

async function add(driver, provider, label) {
  const view = await read(driver, 'create_profile', { provider, label });
  const profile = view.profiles.find(p => p.label === label);
  assert.equal(profile.provider, provider);
  return profile.id;
}
async function remove(driver, profileId) {
  const options = { profileId, history: 'delete' };
  const { approvalId } = await read(driver, 'prepare_profile_removal', options);
  await read(driver, 'apply_profile_removal', { ...options, approvalId, confirmed: true });
}

await journey('official-processes', async (driver, restart, f) => {
  const profiles = [];
  for (const [provider, tool] of [['claude', 'claude'], ['gemini', 'gemini'], ['antigravity', 'agy']]) {
    for (const suffix of ['A', 'B']) {
      const id = await add(driver, provider, provider + suffix);
      const result = await read(driver, 'start_provider_cli_login', { profileId: id, mode: 'browser', confirmed: true });
      assert.equal(result.started, true);
      const marker = join(home(f, id), 'signed');
      await waitFor(async () => (await readdir(home(f, id))).includes('signed'), provider + ' private login');
      assert.equal(await text(marker), tool);
      profiles.push([marker, tool]);
      await read(driver, 'cancel_provider_cli_login', { profileId: id });
    }
  }
  assert.doesNotMatch(await text(f.environment.TRACE), /^codex$/m);
  driver = await restart();
  for (const [marker, tool] of profiles) assert.equal(await text(marker), tool);
  assert.equal(await text(join(f.dirs.codex, 'synthetic-fixture.txt')), CODEX_SENTINEL);
}, prepare);

await journey('isolated-removal', async (driver, restart, f) => {
  const a = await add(driver, 'codex', 'First');
  const b = await add(driver, 'codex', 'Second');
  assert.notEqual(a, b);
  await mkdir(dirname(capture(f, a)), { recursive: true, mode: 0o700 });
  for (const id of [a, b]) {
    await privateFile(join(home(f, id), 'owner'), id);
    await privateFile(capture(f, id), id);
  }
  await remove(driver, a);
  driver = await restart();
  assert.deepEqual((await read(driver, 'list_profiles')).profiles.map(p => p.id), [b]);
  await assert.rejects(access(home(f, a)), { code: 'ENOENT' });
  await assert.rejects(access(capture(f, a)), { code: 'ENOENT' });
  assert.equal(await text(join(home(f, b), 'owner')), b);
  assert.equal(await text(capture(f, b)), b);
  assert.deepEqual(await readdir(f.dirs.codex), ['synthetic-fixture.txt']);
  assert.equal(await text(join(f.dirs.codex, 'synthetic-fixture.txt')), CODEX_SENTINEL);
}, prepare);

const original = '{ "theme": "dark", "statusLine": { "type":"command", "command":"original" } }\n';
const install = (driver, profileId, confirmed) =>
  driver.invoke('install_claude_statusline_hook', { profileId, scope: 'isolated', confirmed });
await journey('hook-auth', async (driver, _, f) => {
  const id = await add(driver, 'claude', 'Unsigned');
  const settings = join(home(f, id), 'settings.json');
  await privateFile(settings, original);
  assert.equal((await install(driver, id, false)).ok, false);
  assert.equal(await text(settings), original);
  const result = await install(driver, id, true);
  assert.ok(!result.ok || !result.value.hookInstalled, 'Hook installed without a signed-in Claude profile');
  assert.equal(await text(settings), original);
  assert.ok((await text(f.environment.TRACE)).includes('claude|auth status|' + home(f, id)));
}, prepare);

await journey('hook-chain', async (driver, _, f) => {
  const id = await add(driver, 'claude', 'Signed');
  const settings = join(home(f, id), 'settings.json');
  await privateFile(settings, original);
  await privateFile(join(home(f, id), 'signed'), 'claude');
  assert.equal((await install(driver, id, true)).value?.hookChained, true);
  const command = JSON.parse(await text(settings)).statusLine.command;
  const cli = join(f.root, 'bin/openusage');
  const payload = JSON.stringify({ private: 'never-save', rate_limits: { five_hour: { used_percentage: 37 } } });
  const run = input => {
    const result = spawnSync('/bin/sh', ['-c', command], {
      cwd: f.root, env: f.environment, encoding: 'utf8', input, timeout: 5000,
    });
    assert.equal(result.status, 7);
    assert.equal(result.stdout, input);
  };
  await rename(cli, cli + '.away');
  run(payload);
  await rename(cli + '.away', cli);
  run('broken capture');
  run(payload);
  assert.equal((await text(f.environment.TRACE)).split('\n').filter(x => x === 'original').length, 3);
  const saved = await text(capture(f, id));
  assert.doesNotMatch(saved, /never-save|private/);
  assert.equal(JSON.parse(saved).rateLimits.fiveHour.usedPercent, 37);
  await read(driver, 'uninstall_claude_statusline_hook', { profileId: id });
  assert.equal(await text(settings), original);
}, prepare);

await journey('passive-capture', async (driver, _, f) => {
  const id = await add(driver, 'claude', 'Passive');
  await privateFile(join(home(f, id), 'signed'), 'claude');
  assert.equal((await install(driver, id, true)).value?.hookInstalled, true);
  await mkdir(dirname(capture(f, id)), { recursive: true, mode: 0o700 });
  await privateFile(capture(f, id), JSON.stringify({
    schemaVersion: 1, provider: 'claude', sourceMethod: 'claude/statusLine/rate_limits',
    identityVerified: false, observedAtUtc: '2026-12-19T01:00:00.000Z',
    rateLimits: { fiveHour: { usedPercent: 37, resetsAtUnix: 1797652800 } },
  }));
  const state = await step(driver, 'settle');
  assert.ok(!state.events.some(e => e.kind === 'start' && e.id === id));
  const quota = await read(driver, 'load_profile_quota', { profileId: id });
  assert.equal(quota?.limits[0].primary.usedPercent, 37);
  assert.equal(quota.limits[0].secondary, null);
  assert.equal(quota.verifiedIdentityKey, null);
  await driver.navigate('accounts');
  await driver.openProfileReadings(id);
  assert.match(await driver.execute('return document.body.innerText;'), /63%|37%/);
}, prepare);

// OU-SRC-007/008, OU-AUTH-010 and OQ-5. The test observes each leak channel itself:
// the fixture files, a real export, the decrypted entries of a real backup, the fixture
// Secret Service, the app output, the replies the renderer reads and the requests that
// reach test-owned servers.
const sha = value => createHash('sha256').update(value).digest('hex');

// The declared port answers with a reading until redirectNext. Then it sends 307 to the
// redirect port, which only records. Neither server is reachable outside 127.0.0.1.
async function endpoints() {
  const seen = { declared: [], redirect: [] };
  let redirecting = false;
  const listen = (name, answer) => new Promise((done, fail) => {
    const server = createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        const record = { path: request.url, headers: JSON.stringify(request.headers), body };
        seen[name].push(record);
        answer(request, response);
        record.status = response.statusCode;
      });
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => done(server));
  });
  const json = (response, value) => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
  const redirect = await listen('redirect', (_, response) => json(response, { usedPercent: 99 }));
  const redirectUrl = 'http://127.0.0.1:' + redirect.address().port;
  const declared = await listen('declared', (request, response) => {
    if (!redirecting) return json(response, { usedPercent: 37 });
    response.writeHead(307, { location: redirectUrl + request.url });
    response.end();
  });
  return {
    routes: { declared: 'http://127.0.0.1:' + declared.address().port, redirect: redirectUrl },
    seen,
    redirectNext() { redirecting = true; },
    close() { declared.close(); redirect.close(); },
  };
}
const carrying = (records, needles) => records.filter(r => needles.some(n => r.path.includes(n) || r.headers.includes(n) || r.body.includes(n)));

// The secret of every item in the fixture Secret Service, with or without attributes.
// One D-Bus connection opens a plain session and reads all items through GetSecrets.
const SECRETS = `
import json, gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
def call(method, args, reply):
    return bus.call_sync('org.freedesktop.secrets', '/org/freedesktop/secrets', 'org.freedesktop.Secret.Service',
        method, args, GLib.VariantType(reply), Gio.DBusCallFlags.NONE, 5000).unpack()
_, session = call('OpenSession', GLib.Variant('(sv)', ('plain', GLib.Variant('s', ''))), '(vo)')
unlocked, locked = call('SearchItems', GLib.Variant('(a{ss})', ({},)), '(aoao)')
assert not locked, 'The fixture Secret Service holds locked items'
secrets, = call('GetSecrets', GLib.Variant('(aoo)', (unlocked, session)), '(a{o(oayays)})')
assert sorted(secrets) == sorted(unlocked), 'GetSecrets left out an item'
print(json.dumps([bytes(secret[2]).decode('latin-1') for secret in secrets.values()]))
`;
async function storedSecrets(f) {
  const { stdout } = await run('/usr/bin/python3', ['-I', '-c', SECRETS], { env: f.environment, timeout: 10000 });
  return JSON.parse(stdout);
}

// Files under the fixture root that hold a needle. While the fixture daemon runs, its
// keyring files belong to the Secret Service, which OU-SRC-008 names as the owner.
async function filesCarrying(f, needles) {
  const daemon = f.daemon && f.daemon.exitCode === null && f.daemon.signalCode === null;
  const keyrings = join(f.dirs.data, 'keyrings');
  const found = [];
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { if (!(daemon && path === keyrings)) await walk(path); continue; }
      if (!entry.isFile()) continue;
      const bytes = await readFile(path);
      if (needles.some(n => bytes.includes(n))) found.push(path.slice(f.root.length + 1));
    }
  };
  await walk(f.root);
  return found;
}

// A real export and a real backup land in the fixture downloads folder before the scan.
const BACKUP_PASSWORD = 'OpenUsage synthetic AT-118 backup passphrase';
async function exportAndBackup(driver, f) {
  const folder = join(f.dirs.downloads, 'OpenUsage');
  const before = await readdir(folder).catch(() => []);
  await read(driver, 'export_application_data', { confirmed: true });
  await read(driver, 'create_backup', { password: BACKUP_PASSWORD });
  const added = (await readdir(folder)).filter(name => !before.includes(name));
  const exported = added.filter(name => name.endsWith('.json'));
  const backups = added.filter(name => name.endsWith('.oubackup'));
  assert.equal(exported.length, 1, 'A real export exists before the scan');
  assert.equal(backups.length, 1, 'A real backup exists before the scan');
  for (const name of [...exported, ...backups]) assert.ok((await lstat(join(folder, name))).isFile(), name);
  return join(folder, backups[0]);
}

// OU-SEC-013 encrypts the backup, so the test decrypts it with its passphrase through the
// test-owned scanner and checks each entry, including the plaintext database snapshot.
async function backupEntriesCarrying(f, archive, needles) {
  const scanner = process.env.OPENUSAGE_BACKUP_SCANNER;
  assert.ok(scanner, 'Set OPENUSAGE_BACKUP_SCANNER to the test-owned backup scanner.');
  const staging = join(f.root, 'backup-scan');
  await mkdir(staging, { recursive: true, mode: 0o700 });
  const pending = run(scanner, [archive, staging], { timeout: 30000 });
  pending.child.stdin.end(JSON.stringify({ password: BACKUP_PASSWORD, needles }));
  const { entries } = JSON.parse((await pending).stdout);
  assert.ok(entries.some(entry => entry.sqlite), 'The backup holds a plaintext database snapshot');
  return entries.filter(entry => entry.carrying.length).map(entry => entry.name);
}

// OU-SRC-007: the app never logs the key. The driver captures the app stdout and stderr.
const outputCarries = (driver, needles) => {
  const output = Buffer.concat(driver.logs);
  return needles.some(n => output.includes(n));
};
// R13: restart stops the first driver. Its pipes close after the last output of the run,
// including the final calls and shutdown, so the scan then sees the complete run.
async function stoppedOutputCarries(stopped, needles) {
  const pipes = [stopped.child.stdout, stopped.child.stderr].filter(pipe => !pipe.closed);
  await within('first run output', 10000, () => Promise.all(pipes.map(pipe => once(pipe, 'close'))));
  return outputCarries(stopped, needles);
}

async function rendererReplies(driver, id) {
  const replies = [];
  for (const [command, args] of [['list_profiles', {}], ['load_profile_quota', { profileId: id }], ['load_provider_status', { profileId: id }]]) {
    const reply = await driver.invoke(command, args);
    replies.push(JSON.stringify(reply));
  }
  replies.push(await driver.execute(`return document.body.innerText + [...document.querySelectorAll('input')].map(el => el.value).join(' ');`));
  return replies.join('\n');
}

async function assertNoCopies(driver, f, id, secret) {
  const needles = [secret, sha(secret)];
  const archive = await exportAndBackup(driver, f);
  assert.deepEqual(await filesCarrying(f, needles), [], 'files, logs and export');
  assert.deepEqual(await backupEntriesCarrying(f, archive, needles), [], 'decrypted backup entries');
  const replies = await rendererReplies(driver, id);
  assert.ok(!needles.some(n => replies.includes(n)), 'renderer replies and page');
  // Sync has no test-owned server before Slice 8, so the app reports its outgoing payload digests.
  assert.equal((await step(driver, 'audit', { id })).sync.includes(sha(secret)), false, 'sync');
}

async function refreshNow(driver, id) {
  await driver.navigate('accounts');
  await driver.openProfileReadings(id);
  const clicked = await driver.execute(`const b = [...document.querySelectorAll('button')].find(el =>
    el.getClientRects().length && !el.disabled && /^Refresh( now| usage)?$/i.test(el.innerText.trim()));
    if (b) b.click(); return Boolean(b);`);
  assert.ok(clicked, 'OU-ACCT-012 Refresh Now for the key account');
  await step(driver, 'settle');
}

for (const store of [true, false]) {
  await journey(store ? 'key-store' : 'memory-only', async (driver, restart, f) => {
    const server = await endpoints();
    try {
      await step(driver, 'routes', server.routes);
      await driver.openProfileCreate();
      const key = 'synthetic-AT118-nonfunctional-9a534c';
      const select = await driver.execute(`
        const provider = [...document.querySelectorAll('select')].find(el =>
          Array.from(el.labels).some(l => l.innerText.trim() === 'Provider'));
        const option = provider && Array.from(provider.options).find(o => o.text === 'Fixture API');
        if (!option) return false;
        provider.value = option.value;
        provider.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      `);
      assert.ok(select, 'Offer the key-based provider');
      for (const [label, value] of [['Alias', 'Key account'], ['API key', key]]) {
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
      const account = (await read(driver, 'list_profiles')).profiles.find(p => p.label === 'Key account');
      assert.equal(account?.connectionState, 'connected');
      const id = account.id;
      assert.ok(carrying(server.seen.declared, [key]).length > 0, 'The key reaches the declared port');
      await driver.openProfileReadings(id);
      assert.match(await driver.execute('return document.body.innerText;'), /37%|63%/);

      // OU-MON-005: the 30-second manual cooldown passes on the native clock first.
      await step(driver, 'advance', { ms: 30000 });
      server.redirectNext();
      await refreshNow(driver, id);
      assert.ok(server.seen.declared.some(r => r.status === 307), 'Refresh Now reaches the declared port, which answers 307');
      assert.deepEqual(carrying(server.seen.redirect, [key, sha(key)]), [], 'No key after a redirect to an undeclared port');

      const secrets = await storedSecrets(f).catch(error => { if (store) throw error; return []; });
      assert.equal(secrets.filter(s => s.includes(key)).length, store ? 1 : 0, 'Secret Service entries for the key');
      await assertNoCopies(driver, f, id, key);

      const first = driver;
      driver = await restart();
      assert.equal(await stoppedOutputCarries(first, [key, sha(key)]), false, 'app output of the first run');
      await step(driver, 'routes', server.routes);
      const saved = (await read(driver, 'list_profiles')).profiles.find(p => p.id === id);
      assert.equal(saved?.connectionState, store ? 'connected' : 'authentication_required');
      await remove(driver, id);
      if (store) assert.equal((await storedSecrets(f)).filter(s => s.includes(key)).length, 0, 'Removal deletes the key entry');
      assert.deepEqual(await filesCarrying(f, [key, sha(key)]), []);
      assert.equal(outputCarries(driver, [key, sha(key)]), false, 'app output at the end');
    } finally {
      server.close();
    }
  }, async f => {
    await prepare(f);
    if (store) await startSecretService(f);
  });
}

await journey('separate-sign-in-slot', async driver => {
  const profileId = await add(driver, 'claude', 'Sign in');
  const state = await step(driver, 'occupy', { durationMs: 10000 });
  assert.equal(state.events.filter(e => e.kind === 'start').length, 2);
  const login = await read(driver, 'start_provider_cli_login', { profileId, mode: 'browser', confirmed: true });
  assert.ok(login.started);
  assert.equal((await step(driver, 'settle')).events.filter(e => e.kind === 'finish').length, 0);
}, prepare);

await journey('unsupported-route', async (driver, _, f) => {
  const server = await endpoints();
  try {
    await step(driver, 'routes', server.routes);
    await driver.openProfileCreate();
    const message = await driver.execute(`
      const option = [...document.querySelectorAll('option')].find(el => el.text.startsWith('Fixture Unsupported'));
      if (!option) return '';
      if (!option.disabled) {
        option.selected = true;
        option.parentElement.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return document.body.innerText + ' ' + option.text;
    `);
    assert.match(message, /no (supported|permitted) (sign.in|connection|access)|local logs only/i);
    assert.deepEqual((await read(driver, 'list_profiles')).profiles, []);
    assert.doesNotMatch(await text(f.environment.TRACE), /codex|login/);
    assert.deepEqual([...server.seen.declared, ...server.seen.redirect], []);
  } finally {
    server.close();
  }
}, prepare);

await journey('device-session', async (driver, restart, f) => {
  const server = await endpoints();
  try {
    await step(driver, 'routes', server.routes);
    const profileId = await add(driver, 'fixture_device', 'Device flow');
    await driver.navigate('accounts');
    await driver.openProfileReadings(profileId);
    await driver.execute(`[...document.querySelectorAll('button')].find(el =>
      el.getClientRects().length && /^Sign in( with Fixture Device)?$/.test(el.innerText)).click();return true;`);
    const token = 'device-session-AT118-nonfunctional';
    await step(driver, 'authorize', { id: profileId, token });
    assert.equal((await storedSecrets(f)).filter(s => s.includes(token)).length, 1);
    await assertNoCopies(driver, f, profileId, token);
    const first = driver;
    driver = await restart();
    assert.equal(await stoppedOutputCarries(first, [token, sha(token)]), false, 'app output of the first run');
    await step(driver, 'routes', server.routes);
    assert.equal((await storedSecrets(f)).filter(s => s.includes(token)).length, 1);
    await remove(driver, profileId);
    assert.equal((await storedSecrets(f)).filter(s => s.includes(token)).length, 0);
    assert.equal(outputCarries(driver, [token, sha(token)]), false, 'app output at the end');
  } finally {
    server.close();
  }
}, async f => {
  await prepare(f);
  await startSecretService(f);
});

// OU-MON-002/005. Exercise refresh_key through the direct IPC, not a scheduler event.
await journey('direct-key-spacing', async driver => {
  const server = await endpoints();
  try {
    await step(driver, 'routes', server.routes);
    const addKey = async label => {
      const view = await read(driver, 'create_profile', {
        provider: 'fixture_api', label, apiKey: 'synthetic-spacing-' + label,
      });
      return view.profiles.find(p => p.label === label).id;
    };
    const first = await addKey('First');
    await step(driver, 'advance', { ms: 2000 });
    const second = await addKey('Second');
    await step(driver, 'advance', { ms: 30000 });
    assert.equal(server.seen.declared.length, 2);
    await read(driver, 'refresh_provider_quota', { profileId: first });
    assert.equal(carrying(server.seen.declared, ['synthetic-spacing-First']).length, 2);
    await checkDirectSpacing(driver, second, () => {
      assert.equal(server.seen.declared.length, 3, 'no second key request inside provider spacing');
    });
    assert.equal(carrying(server.seen.declared, ['synthetic-spacing-Second']).length, 2);
    assert.equal(server.seen.declared.length, 4);
    assert.deepEqual(server.seen.redirect, []);
  } finally {
    server.close();
  }
});
