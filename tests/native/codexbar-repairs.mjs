// CB-02 and CB-04 in the real app and the real command (OU-UI-005, OU-FLEET-003, OU-PORT-006).
// The Codex program is the registered synthetic provider and `claude` is a small script here: no network,
// credentials or real sign-in. The virtual clock never starts Codex, so these journeys use real time and wait for events.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { journey, read } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const providers = join(dirname(fileURLToPath(import.meta.url)), '../../crates/openusage-codex/tests/fixtures');
const cli = resolve(process.env.OPENUSAGE_NATIVE_CLI ?? join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'));
const run = promisify(execFile);
const EMAIL = 'synthetic-collection@example.invalid';

async function program(source, target) {
  await copyFile(source, target);
  await chmod(target, 0o700);
  return target;
}

async function prepare(f) {
  f.clock = null;
  const desktop = join(f.root, 'desktop'), bin = join(f.root, 'bin');
  for (const path of [desktop, bin]) await mkdir(path, { mode: 0o700 });
  f.application = await program(process.env.OPENUSAGE_NATIVE_BINARY, join(desktop, 'openusage-desktop'));
  await program(join(providers, 'synthetic-collection-provider.py'), join(desktop, 'openusage-codex'));
  f.collection = await program(join(providers, 'synthetic-collection-provider.py'), join(f.root, 'collection-provider'));
  // Its sign-in waits for a file, and ends with the fixture.
  await writeFile(join(bin, 'claude'), `#!/bin/sh
case "$*" in
  --version) echo 1.0.0 ;;
  'auth status') if test -f "$CLAUDE_CONFIG_DIR/signed"; then echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; fi ;;
  'auth login')
    : > "$CLAUDE_CONFIG_DIR/waiting"
    while ! test -f "$CLAUDE_CONFIG_DIR/go"; do test -d "$CLAUDE_CONFIG_DIR" || exit 1; sleep 0.1; done
    : > "$CLAUDE_CONFIG_DIR/signed" ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  f.environment.PATH = `${bin}:/usr/bin:/bin`;
}

const home = (f, id) => join(dirname(f.database), 'profiles', id);
const configure = async (f, id, mode) => {
  const config = join(home(f, id), 'synthetic-collection-config.json');
  await writeFile(config + '.next', JSON.stringify({ mode, requireLogin: true }), { mode: 0o600 });
  await rename(config + '.next', config);
};
const add = async (driver, provider, label) =>
  (await read(driver, 'create_profile', { provider, label })).profiles.find(p => p.label === label).id;
const approve = async (driver, f) => {
  const { candidateId } = await read(driver, 'inspect_provider_executable', { path: f.collection });
  return (await read(driver, 'approve_provider_executable', { candidateId, confirmed: true })).approvalId;
};
const begin = async (driver, profileId, approvalId) => {
  const { attemptId } = await read(driver, 'begin_profile_login', { profileId, approvalId, flow: 'device_code', confirmed: true });
  await read(driver, 'await_profile_login_prompt', { profileId, attemptId });
  return { profileId, attemptId };
};

/** What the Plasma widget reads. The command cannot start another program here. */
async function status(f) {
  const { stdout } = await run(cli, ['status', '--json'], { timeout: 15_000, env: {
    HOME: f.root, PATH: '/nonexistent', TZ: 'UTC', LC_ALL: 'C.UTF-8', XDG_DATA_HOME: f.dirs.data, XDG_CONFIG_HOME: f.dirs.config, XDG_CACHE_HOME: f.dirs.cache,
  } });
  const value = JSON.parse(stdout);
  assert.equal(value.schemaVersion, 2, 'The field is an addition, so widgets of version 2 still read the reply.');
  assert.ok([undefined, false, true].includes(value.signInActive), 'signInActive is true, false or absent.');
  return value;
}
const signsIn = async f => (await status(f)).signInActive === true;
const ends = (f, name) => waitFor(async () => !await signsIn(f), name, 10_000);

// OU-FLEET-003: pages never advance during sign-in. The command is the only thing that the widget reads.
await journey('sign-in-state-in-status', async (driver, restart, f) => {
  const approvalId = await approve(driver, f), codex = await add(driver, 'codex', 'Codex'), claude = await add(driver, 'claude', 'Claude');
  assert.equal(await signsIn(f), false, 'accounts that need a sign-in are not a sign-in that runs');

  await configure(f, codex, 'login_pending');
  const first = await begin(driver, codex, approvalId);
  assert.equal(await signsIn(f), true, 'a Codex sign-in runs');
  await read(driver, 'cancel_profile_login', first);
  await ends(f, 'the state after Cancel');

  const second = await begin(driver, codex, approvalId);
  assert.equal(await signsIn(f), true, 'a second Codex sign-in runs');
  await configure(f, codex, 'success');
  await read(driver, 'complete_profile_login', second);
  await ends(f, 'the state after a finished sign-in');

  // Claude Code signs in with its own program, on another path of the app.
  await read(driver, 'start_provider_cli_login', { profileId: claude, mode: 'browser', confirmed: true });
  assert.equal(await signsIn(f), true, 'a Claude Code sign-in runs');
  await writeFile(join(home(f, claude), 'go'), '', { mode: 0o600 });
  await ends(f, 'the state after the program of Claude Code ended');

  // An app that dies during a sign-in cannot say that it ended. The widget must not stand still for ever.
  await configure(f, codex, 'login_pending');
  await begin(driver, codex, await approve(driver, f));
  assert.equal(await signsIn(f), true, 'a sign-in runs before the app dies');
  driver.kill('SIGKILL');
  await waitFor(() => !driver.groupAlive(), 'the app is gone');
  driver.session = undefined;
  await ends(f, 'the state after the app died');
  await restart();
  assert.equal(await signsIn(f), false, 'the state after the next start');
}, prepare);

// OU-UI-005: the page gets the returned email of each account and searches in it. It never joins accounts.
await journey('search-by-returned-email', async (driver, restart, f) => {
  const approvalId = await approve(driver, f), signedIn = [];
  for (const label of ['Alpha', 'Beta']) {
    const id = await add(driver, 'codex', label);
    await configure(f, id, 'success');
    await read(driver, 'complete_profile_login', await begin(driver, id, approvalId));
    await waitFor(async () => {
      if (await read(driver, 'load_profile_quota', { profileId: id })) return true;
      const begun = await driver.invoke('begin_profile_collection_read', { profileId: id, approvalId });
      if (begun.ok) await driver.invoke('complete_profile_collection_read', { profileId: id, requestId: begun.value.requestId });
      return false;
    }, `the first reading of ${label}`, 45_000);
    signedIn.push(id);
  }
  const other = await add(driver, 'codex', 'Gamma'), all = [...signedIn, other];
  const emails = async target => Object.fromEntries((await read(target, 'list_profiles')).profiles.map(p => [p.id, p.returnedEmail ?? null]));
  const expected = { [signedIn[0]]: EMAIL, [signedIn[1]]: EMAIL, [other]: null };
  assert.deepEqual(await emails(driver), expected, 'each account has its own returned email');
  assert.equal(JSON.stringify(await status(f)).includes(EMAIL), false, 'the command shows no email');

  driver = await restart();
  assert.deepEqual(await emails(driver), expected, 'the email is saved with the account');
  await driver.navigate('accounts');
  const search = async text => assert.equal(await driver.execute(`
    const field = [...document.querySelectorAll('[data-workspace-view=accounts] input[type=search]')].find(node => node.getClientRects().length
      && [node.getAttribute('aria-label'), ...[...node.labels ?? []].map(label => label.textContent)].some(name => name?.trim() === 'Find account'));
    if (!field) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, arguments[0]);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;`, [text]), true, 'Accounts has the field "Find account"');
  const rows = () => driver.execute('return [...document.querySelectorAll("[data-workspace-view=accounts] [data-account-row]")].filter(node=>node.getClientRects().length).map(node=>node.dataset.accountRow).sort();');
  const shows = (ids, name) => waitFor(async () => JSON.stringify(await rows()) === JSON.stringify([...ids].sort()), name, 10_000);
  await shows(all, 'every account');
  await search('  SYNTHETIC-collection@ ');
  await shows(signedIn, 'both accounts with this email, each in its own row');
  await search('gam');
  await shows([other], 'the account with this name');
  await search('');
  await shows(all, 'every account again');
}, prepare);
