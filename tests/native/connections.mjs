// AT-118, AT-119. OU-ACCT-020–023, OU-AUTH-010, OU-SRC-007/008/012–016.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { CODEX_SENTINEL } from './private-fixture.mjs';
import { journey, read, step } from './slice-fixture.mjs';
import { startSecretService } from './secret-service.mjs';
import { createHash } from 'node:crypto';
import { waitFor } from './webdriver.mjs';

const home = (f, id) => join(dirname(f.database), 'profiles', id);
const capture = (f, id) => join(dirname(f.database), 'captured', 'claude-' + id + '.json');
const text = path => readFile(path, 'utf8');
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

// OU-SRC-007/008, OU-AUTH-010 and OQ-5. The synthetic transport records
// destination and credential digests, never a second copy of a user's input.
for (const store of [true, false]) {
  await journey(store ? 'key-store' : 'memory-only', async (driver, restart) => {
    const routes = { declared: 'usage.example.invalid', redirect: 'other.example.invalid' };
    await step(driver, 'routes', routes);
    await driver.openProfileCreate();
    const key = 'synthetic-AT118-nonfunctional-9a534c';
    const digest = createHash('sha256').update(key).digest('hex');
    const select = await driver.execute(`
      const provider = [...document.querySelectorAll('select')].find(el =>
        Array.from(el.labels).some(l => l.innerText.trim() === 'Provider'));
      const option = Array.from(provider.options).find(o => o.text === 'Fixture API');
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
    await driver.openProfileReadings(id);
    assert.equal(await driver.execute(`return document.body.innerText.includes(arguments[0]) ||
      Array.from(document.querySelectorAll('input')).some(el => el.value.includes(arguments[0]));`, [key]), false);
    const audit = await step(driver, 'audit', { id });
    assert.deepEqual(audit.storeDigests, store ? [digest] : []);
    assert.ok(audit.requests.some(r => r.host === routes.declared && r.digest === digest));
    assert.ok(audit.requests.every(r => !r.digest || r.host === routes.declared));
    for (const channel of ['files', 'logs', 'export', 'backup', 'sync', 'rendererReplies']) {
      assert.equal(audit[channel].includes(digest), false, channel);
    }
    assert.deepEqual(audit.foreignReads, []);
    driver = await restart();
    await step(driver, 'routes', routes);
    const saved = (await read(driver, 'list_profiles')).profiles.find(p => p.id === id);
    assert.equal(saved?.connectionState, store ? 'connected' : 'authentication_required');
    await remove(driver, id);
    assert.deepEqual((await step(driver, 'audit', { id })).storeDigests, []);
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
  await step(driver, 'routes', { declared: 'usage.example.invalid', redirect: 'other.example.invalid' });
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
}, prepare);

await journey('device-session', async (driver, restart) => {
  const routes = { declared: 'usage.example.invalid', redirect: 'other.example.invalid' };
  await step(driver, 'routes', routes);
  const profileId = await add(driver, 'fixture_device', 'Device flow');
  await driver.navigate('accounts');
  await driver.openProfileReadings(profileId);
  await driver.execute(`[...document.querySelectorAll('button')].find(el =>
    el.getClientRects().length && /^Sign in( with Fixture Device)?$/.test(el.innerText)).click();return true;`);
  const token = 'device-session-AT118-nonfunctional';
  const digest = createHash('sha256').update(token).digest('hex');
  await step(driver, 'authorize', { id: profileId, token });
  const audit = await step(driver, 'audit', { id: profileId });
  assert.deepEqual(audit.storeDigests, [digest]);
  assert.ok(!audit.rendererReplies.includes(digest) && !audit.files.includes(digest));
  driver = await restart();
  await step(driver, 'routes', routes);
  assert.deepEqual((await step(driver, 'audit', { id: profileId })).storeDigests, [digest]);
  await remove(driver, profileId);
  assert.deepEqual((await step(driver, 'audit', { id: profileId })).storeDigests, []);
}, async f => {
  await prepare(f);
  await startSecretService(f);
});
