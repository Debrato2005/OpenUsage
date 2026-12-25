// Slice 7b post-merge frozen regressions · B1 (OU-DATA-016), B2 (OU-DIST-003), B3 (OU-SRC-007).
// Covers the three defects repaired in f5f1e94d:
// - B1: Local data deletion succeeds after Codex companion install and with a leftover
//       `.openusage-codex-<uuid>.tmp`; fails closed with `local_deletion_busy` while a companion
//       download holds `ProviderCoordinator::connection_lease()`, and succeeds once it finishes.
// - B2: Companion downloads interrupted by SIGTERM and SIGKILL leave no broken install; on
//       restart, `Workspace::open` removes leftover archive/executable temps without following
//       symlinks (including a symlinked `companions` directory), and a later download succeeds.
// - B3: Sign-out and account removal remove OS keyring credentials in both Offline and
//       AuthenticationRequired (rejected-key) states (`secrets left == 0`), fail closed with
//       `provider_credential_store_unavailable` keeping the account when Secret Service is down,
//       and `delete_all_local_data` removes all OS keyring secrets for Connected, Offline, and
//       AuthenticationRequired accounts.
//
// Synthetic data in private temporary homes only. No network, no real credentials.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { loadFixtures, startFakeProviders } from '../contract/adapters/fake-server.mjs';
import { startSecretService, stopSecretService } from './secret-service.mjs';
import { journey, read, setAdapter, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const run = promisify(execFile);
const harness = dirname(fileURLToPath(import.meta.url));
const providerSource = resolve(harness, '../../crates/openusage-codex/tests/fixtures/synthetic-collection-provider.py');
const MEMBER = 'codex-x86_64-unknown-linux-musl';
const MIN_ARCHIVE_BYTES = 8 * 1024 * 1024;
const RELEASE_PATH = '/releases/download/rust-v0.163.0/codex-x86_64-unknown-linux-musl.tar.gz';
const ASSET_PATH = '/assets/codex-x86_64-unknown-linux-musl.tar.gz';
const ARCHIVE_TEMP_RE = /^\.openusage-codex-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;
const EXE_TEMP_RE = /^\.codex-x86_64-unknown-linux-musl\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;
const SYNTHETIC_KEY_PREFIX = 'ou-syn-cline-';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Deterministic incompressible Python comment padding (~11.8 MiB raw -> >= 8 MiB gzipped).
function buildPaddedProvider(baseBytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lines = 128000;
  const lineLen = 92;
  const pad = Buffer.allocUnsafe(lines * lineLen);
  let state = 0x9e3779b9;
  let off = 0;
  for (let i = 0; i < lines; i++) {
    pad[off++] = 0x23;
    pad[off++] = 0x20;
    for (let j = 0; j < 89; j++) {
      state ^= (state << 13) >>> 0;
      state ^= state >>> 17;
      state ^= (state << 5) >>> 0;
      pad[off++] = alphabet.charCodeAt(state & 63);
    }
    pad[off++] = 0x0a;
  }
  return Buffer.concat([baseBytes, Buffer.from('\n'), pad]);
}

function tarEntry(name, content, { typeflag = '0', mode = 0o755, linkname = '' } = {}) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, 100, 'utf8');
  header.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write((typeflag === '0' ? body.length : 0).toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header.write(typeflag, 156, 1, 'ascii');
  header.write(linkname, 157, 100, 'utf8');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  if (typeflag !== '0') return header;
  const pad = (512 - (body.length % 512)) % 512;
  return Buffer.concat([header, body, Buffer.alloc(pad, 0)]);
}

function makeTarGz(entries) {
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(1024, 0)]), { level: 1 });
}

async function closedPort() {
  const srv = createNetServer();
  await new Promise((ok, fail) => srv.once('error', fail).listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  await new Promise(ok => srv.close(ok));
  return port;
}

async function listTree(dir, base = dir) {
  const out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    const rel = full.slice(base.length + 1);
    if (entry.isDirectory()) out.push(...await listTree(full, base));
    else out.push(rel);
  }
  return out.sort();
}

async function listRegularMatching(dir, pattern) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return entries.filter(e => e.isFile() && pattern.test(e.name)).map(e => e.name).sort();
}

async function absent(path) {
  await assert.rejects(lstat(path), { code: 'ENOENT' }, `expected absent: ${path}`);
}

async function copyAppWithoutCompanion(f) {
  const desktopDir = join(f.root, 'desktop');
  await mkdir(desktopDir, { mode: 0o700 });
  const app = join(desktopDir, 'openusage-desktop');
  await copyFile(process.env.OPENUSAGE_NATIVE_BINARY, app);
  await chmod(app, 0o700);
  // Deliberately NO `openusage-codex` beside `openusage-desktop` (OU-DIST-003).
  f.application = app;
  f.clock = null;
}

async function startReleaseServer() {
  let handler = (_req, res) => { res.writeHead(404); res.end('missing'); };
  let port = 0;
  const server = createServer((req, res) => {
    if (req.url === RELEASE_PATH) {
      res.writeHead(302, { location: `http://127.0.0.1:${port}${ASSET_PATH}` });
      res.end();
      return;
    }
    if (req.url === ASSET_PATH) {
      handler(req, res);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}${RELEASE_PATH}`,
    setHandler(fn) { handler = fn; },
    close: () => new Promise(ok => { server.closeAllConnections?.(); server.close(ok); }),
  };
}

const READ_SECRETS_PY = `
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
if not unlocked:
    print('[]')
else:
    secrets, = call('GetSecrets', GLib.Variant('(aoo)', (unlocked, session)), '(a{o(oayays)})')
    assert sorted(secrets) == sorted(unlocked), 'GetSecrets left out an item'
    print(json.dumps([bytes(secret[2]).decode('latin-1') for secret in secrets.values()]))
`;

async function clineSecretCount(f) {
  const { stdout } = await run('/usr/bin/python3', ['-I', '-c', READ_SECRETS_PY], { env: f.environment, timeout: 10000 });
  return JSON.parse(stdout).filter(value => value.includes(SYNTHETIC_KEY_PREFIX)).length;
}

const baseProviderBytes = await readFile(providerSource);
const providerBytes = buildPaddedProvider(baseProviderBytes);
const providerDigest = sha256(providerBytes);
const validArchive = makeTarGz([tarEntry(MEMBER, providerBytes)]);
assert.ok(
  validArchive.length >= MIN_ARCHIVE_BYTES,
  `valid archive must be >= 8 MiB incompressible (got ${validArchive.length} bytes)`,
);
const validArchiveDigest = sha256(validArchive);
const serveFull = (_req, res) => {
  res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
  res.end(validArchive);
};

async function prepareRelease(f) {
  await copyAppWithoutCompanion(f);
  f.server = await startReleaseServer();
  f.server.setHandler(serveFull);
  const pathBin = join(f.root, 'path-bin');
  await mkdir(pathBin, { mode: 0o700 });
  await writeFile(join(pathBin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  f.environment.PATH = `${pathBin}:/usr/bin:/bin`;
  f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = f.server.url;
  f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
  f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
}

async function prepareKeyring(f) {
  // virtual_time.rs requires XDG_DATA_HOME == HOME/data (HOME == f.root), while
  // openusage-keys requires all six XDG/HOME dirs strictly inside OPENUSAGE_PRIVATE_KEYRING_FIXTURE.
  // private-fixture.mjs keeps dirname(f.root) private (0o700) and owned by this user.
  f.environment.OPENUSAGE_PRIVATE_KEYRING_FIXTURE = dirname(f.root);
  await startSecretService(f);
}

async function prepareReleaseAndKeyring(f) {
  await prepareRelease(f);
  f.home = f.dirs['private-home'];
  f.environment.OPENUSAGE_PRIVATE_KEYRING_FIXTURE = f.root;
  await startSecretService(f);
}

async function assertCleanWorkspace(f) {
  const workspace = dirname(f.database);
  assert.deepEqual((await readdir(workspace)).sort(), ['.instance.lock']);
  const leftover = (await listTree(f.dirs.data)).filter(p => /codex|companion|\.tmp|\.part/i.test(p));
  assert.deepEqual(leftover, [], `expected zero companion/temp leftovers, got: ${leftover.join(', ')}`);
}

async function addClineAccount(driver, server, label) {
  await step(driver, 'adapters', { origin: server.origin });
  await setAdapter(driver, 'Cline', true);
  server.use('cline', 'valid');
  const { profiles } = await read(driver, 'create_profile', {
    provider: 'cline',
    label,
    apiKey: `${SYNTHETIC_KEY_PREFIX}${label}`,
  });
  await step(driver, 'settle');
  return profiles.find(profile => profile.label === label).id;
}

async function profileState(driver, id) {
  return (await read(driver, 'list_profiles')).profiles.find(profile => profile.id === id)?.connectionState;
}

async function removeProfile(driver, id) {
  const args = { profileId: id, history: 'delete' };
  const { approvalId } = await read(driver, 'prepare_profile_removal', args);
  return driver.invoke('apply_profile_removal', { ...args, approvalId, confirmed: true });
}

// B1.1: Local data deletion succeeds cleanly after Codex companion installation.
await journey('b1-delete-after-companion-install', async (driver, _restart, f) => {
  try {
    const workspace = dirname(f.database);
    const companionPath = join(workspace, 'companions', 'codex', MEMBER);
    const approval = await read(driver, 'prepare_provider_connection');
    assert.equal(approval.sourceKind, 'official_artifact');
    assert.equal(approval.sourceVerified, true);
    assert.equal(approval.sha256, providerDigest);
    assert.equal(sha256(await readFile(companionPath)), providerDigest);

    const deletion = await driver.invoke('delete_all_local_data', { confirmed: true });
    assert.equal(deletion.ok, true, JSON.stringify(deletion));
    assert.equal(deletion.value.storage, 'setup_required');
    await assertCleanWorkspace(f);
  } finally {
    try { await stopSecretService(f); } finally { await f.server.close(); }
  }
}, prepareReleaseAndKeyring);

// B1.2: Local data deletion succeeds cleanly when a leftover `.openusage-codex-<uuid>.tmp` exists.
await journey('b1-delete-with-leftover-archive-temp', async (driver, _restart, f) => {
  try {
    const workspace = dirname(f.database);
    const tempPath = join(workspace, '.openusage-codex-00000000-0000-4000-8000-000000000000.tmp');
    await writeFile(tempPath, 'synthetic partial download', { mode: 0o600 });

    const deletion = await driver.invoke('delete_all_local_data', { confirmed: true });
    assert.equal(deletion.ok, true, JSON.stringify(deletion));
    assert.equal(deletion.value.storage, 'setup_required');
    await absent(tempPath);
    await assertCleanWorkspace(f);
  } finally {
    try { await stopSecretService(f); } finally { await f.server.close(); }
  }
}, prepareReleaseAndKeyring);

// B1.3: Local data deletion fails closed with `local_deletion_busy` while a companion download
// holds `ProviderCoordinator::connection_lease()`, and succeeds cleanly once it finishes.
await journey('b1-delete-busy-during-download', async (driver, _restart, f) => {
  let releaseSecondHalf = () => {};
  try {
    const workspace = dirname(f.database);
    const midpoint = Math.floor(validArchive.length / 2);
    let markHalfDelivered;
    const halfDelivered = new Promise(ok => { markHalfDelivered = ok; });
    const secondHalfGate = new Promise(ok => { releaseSecondHalf = ok; });
    f.server.setHandler((_req, res) => {
      res.on('error', () => {});
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.write(validArchive.subarray(0, midpoint), () => {
        markHalfDelivered();
        secondHalfGate.then(() => {
          if (!res.destroyed) res.end(validArchive.subarray(midpoint));
        });
      });
    });

    await driver.execute(`
      window.__b1Download = null;
      window.__TAURI__.core.invoke('prepare_provider_connection').then(
        value => { window.__b1Download = { ok: true, value }; },
        error => { window.__b1Download = { ok: false, error }; },
      );
      return true;
    `);
    await Promise.race([
      halfDelivered,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for paused archive delivery')), 30000)),
    ]);
    await waitFor(
      async () => (await listRegularMatching(workspace, ARCHIVE_TEMP_RE)).length > 0,
      'in-progress archive temp file',
    );

    const busy = await driver.invoke('delete_all_local_data', { confirmed: true });
    assert.deepEqual(busy, { ok: false, error: 'local_deletion_busy' });
    assert.equal((await read(driver, 'bootstrap')).storage, 'ready');
    await absent(join(workspace, '.local-deletion.v1'));

    releaseSecondHalf();
    await waitFor(async () => Boolean(await driver.execute('return window.__b1Download;')), 'companion download completion', 45000);
    const download = await driver.execute('return window.__b1Download;');
    assert.equal(download.ok, true, JSON.stringify(download));
    assert.equal(download.value.sourceVerified, true);
    assert.equal(download.value.sha256, providerDigest);

    const deletion = await driver.invoke('delete_all_local_data', { confirmed: true });
    assert.equal(deletion.ok, true, JSON.stringify(deletion));
    assert.equal(deletion.value.storage, 'setup_required');
    await assertCleanWorkspace(f);
  } finally {
    releaseSecondHalf();
    try { await stopSecretService(f); } finally { await f.server.close(); }
  }
}, prepareReleaseAndKeyring);

// B2.1 & B2.2: Interrupted companion download (SIGTERM and SIGKILL) leaves no broken install;
// on restart, `Workspace::open` removes leftover archive/executable temps without following
// symlinks, and a subsequent download succeeds cleanly.
for (const signal of ['SIGTERM', 'SIGKILL']) {
  await journey(`b2-interrupted-${signal.toLowerCase()}`, async (driver, restart, f) => {
    try {
      const workspace = dirname(f.database);
      const codexDir = join(workspace, 'companions', 'codex');
      const finalCompanion = join(codexDir, MEMBER);
      const midpoint = Math.floor(validArchive.length / 2);
      let markHalfDelivered;
      const halfDelivered = new Promise(ok => { markHalfDelivered = ok; });
      f.server.setHandler((_req, res) => {
        res.on('error', () => {});
        res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
        res.write(validArchive.subarray(0, midpoint), () => { markHalfDelivered(); });
      });

      await driver.execute(`
        window.__TAURI__.core.invoke('prepare_provider_connection').catch(() => {});
        return true;
      `);
      await Promise.race([
        halfDelivered,
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for paused archive delivery')), 30000)),
      ]);
      await waitFor(
        async () => (await listRegularMatching(workspace, ARCHIVE_TEMP_RE)).length > 0,
        `archive temp file during download (${signal})`,
      );

      driver.kill(signal);
      await waitFor(() => !driver.groupAlive(), `${signal} driver group exit`, 10000);
      driver.session = undefined;
      try { await driver.stop(); } catch {}

      await absent(finalCompanion);
      if (signal === 'SIGKILL') {
        const archiveTempsAfterKill = await listRegularMatching(workspace, ARCHIVE_TEMP_RE);
        assert.ok(archiveTempsAfterKill.length > 0, 'SIGKILL must leave an archive temp for restart cleanup');
      }

      // Seed leftover archive/executable temps plus symlinks pointing outside workspace.
      await mkdir(codexDir, { recursive: true, mode: 0o700 });
      await chmod(join(workspace, 'companions'), 0o700);
      await chmod(codexDir, 0o700);
      const archiveTemp = join(workspace, '.openusage-codex-55555555-5555-4555-8555-555555555555.tmp');
      const exeTemp = join(codexDir, '.codex-x86_64-unknown-linux-musl.22222222-2222-4222-8222-222222222222.tmp');
      await writeFile(archiveTemp, 'synthetic partial archive', { mode: 0o600 });
      await writeFile(exeTemp, 'synthetic partial executable', { mode: 0o700 });
      const outsideArchive = join(f.root, 'outside-archive-sentinel');
      const outsideExe = join(f.root, 'outside-exe-sentinel');
      await writeFile(outsideArchive, 'retain archive sentinel', { mode: 0o600 });
      await writeFile(outsideExe, 'retain exe sentinel', { mode: 0o600 });
      const archiveLink = join(workspace, '.openusage-codex-11111111-1111-4111-8111-111111111111.tmp');
      const exeLink = join(codexDir, '.codex-x86_64-unknown-linux-musl.33333333-3333-4333-8333-333333333333.tmp');
      await symlink(outsideArchive, archiveLink);
      await symlink(outsideExe, exeLink);

      f.server.setHandler(serveFull);
      driver = await restart();

      assert.deepEqual(await listRegularMatching(workspace, ARCHIVE_TEMP_RE), [], `${signal}: restart removes leftover archive temps`);
      assert.deepEqual(await listRegularMatching(codexDir, EXE_TEMP_RE), [], `${signal}: restart removes leftover executable temps`);
      assert.equal(await readFile(outsideArchive, 'utf8'), 'retain archive sentinel');
      assert.equal(await readFile(outsideExe, 'utf8'), 'retain exe sentinel');
      await absent(finalCompanion);

      const prepared = await driver.invoke('prepare_provider_connection');
      assert.equal(prepared.ok, true, JSON.stringify(prepared));
      assert.equal(prepared.value.sourceKind, 'official_artifact');
      assert.equal(prepared.value.sourceVerified, true);
      assert.equal(prepared.value.sha256, providerDigest);
      assert.equal(sha256(await readFile(finalCompanion)), providerDigest);
      assert.deepEqual(await listRegularMatching(workspace, ARCHIVE_TEMP_RE), []);
      assert.deepEqual(await listRegularMatching(codexDir, EXE_TEMP_RE), []);
    } finally {
      await f.server.close();
    }
  }, prepareRelease);
}

// B2.3: Restart cleanup never follows a symlinked `companions` directory.
await journey('b2-symlink-companions-not-followed', async (driver, restart, f) => {
  try {
    const workspace = dirname(f.database);
    const outsideCompanions = join(f.root, 'outside-companions');
    const outsideCodex = join(outsideCompanions, 'codex');
    await mkdir(outsideCodex, { recursive: true, mode: 0o700 });
    const outsideTemp = join(outsideCodex, '.codex-x86_64-unknown-linux-musl.44444444-4444-4444-8444-444444444444.tmp');
    await writeFile(outsideTemp, 'retain outside temp', { mode: 0o600 });

    await driver.stop();
    const companionsLink = join(workspace, 'companions');
    await symlink(outsideCompanions, companionsLink);

    driver = await restart();
    assert.equal((await lstat(companionsLink)).isSymbolicLink(), true);
    assert.equal(await readFile(outsideTemp, 'utf8'), 'retain outside temp');
    const refused = await driver.invoke('prepare_provider_connection');
    assert.deepEqual(refused, { ok: false, error: 'provider_setup_unavailable' });
    assert.deepEqual(
      await listTree(outsideCompanions),
      ['codex/.codex-x86_64-unknown-linux-musl.44444444-4444-4444-8444-444444444444.tmp'],
      'nothing may be written or deleted outside the workspace through the symlink',
    );
  } finally {
    await f.server.close();
  }
}, prepareRelease);

// B3.1: Sign-out and account removal remove OS keyring secrets in Offline and AuthenticationRequired states.
for (const cause of ['offline', 'rejected']) {
  for (const action of ['disconnect', 'remove']) {
    await journey(`b3-${cause}-${action}`, async (driver, _restart, f) => {
      const server = await startFakeProviders(await loadFixtures());
      const dead = await closedPort();
      try {
        const applyAction = id => action === 'disconnect'
          ? driver.invoke('sign_out_profile', { profileId: id, provider: 'cline', confirmed: true })
          : removeProfile(driver, id);

        const onlineId = await addClineAccount(driver, server, 'online-control');
        assert.equal(await clineSecretCount(f), 1);
        const onlineResult = await applyAction(onlineId);
        assert.equal(onlineResult.ok, true, JSON.stringify(onlineResult));
        assert.equal(await clineSecretCount(f), 0);

        const targetId = await addClineAccount(driver, server, 'target-account');
        assert.equal(await clineSecretCount(f), 1);
        if (cause === 'offline') await step(driver, 'adapters', { origin: `http://127.0.0.1:${dead}` });
        else server.use('cline', 'expired');
        await step(driver, 'advance', { ms: 301000 });
        await step(driver, 'settle');

        const expectedState = cause === 'offline' ? 'offline' : 'authentication_required';
        assert.equal(await profileState(driver, targetId), expectedState);
        assert.equal(await clineSecretCount(f), 1);

        const result = await applyAction(targetId);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(await clineSecretCount(f), 0);
        if (action === 'disconnect') {
          assert.equal(await profileState(driver, targetId), 'authentication_required');
        } else {
          assert.equal(await profileState(driver, targetId), undefined);
        }
      } finally {
        try { await stopSecretService(f); } finally { await server.close?.(); }
      }
    }, prepareKeyring);
  }
}

// B3.2: Fail closed with `provider_credential_store_unavailable` and keep the account when Secret Service is down.
for (const cause of ['connected', 'offline', 'rejected']) {
  await journey(`b3-fail-closed-${cause}`, async (driver, _restart, f) => {
    const server = await startFakeProviders(await loadFixtures());
    const dead = await closedPort();
    try {
      const id = await addClineAccount(driver, server, 'fail-closed-account');
      assert.equal(await clineSecretCount(f), 1);
      if (cause === 'offline') {
        await step(driver, 'adapters', { origin: `http://127.0.0.1:${dead}` });
        await step(driver, 'advance', { ms: 301000 });
        await step(driver, 'settle');
      } else if (cause === 'rejected') {
        server.use('cline', 'expired');
        await step(driver, 'advance', { ms: 301000 });
        await step(driver, 'settle');
      }

      const expectedState = cause === 'connected'
        ? 'connected'
        : cause === 'offline' ? 'offline' : 'authentication_required';
      assert.equal(await profileState(driver, id), expectedState);

      await stopSecretService(f);
      const signOut = await driver.invoke('sign_out_profile', { profileId: id, provider: 'cline', confirmed: true });
      const remove = await removeProfile(driver, id);
      assert.deepEqual(signOut, { ok: false, error: 'provider_credential_store_unavailable' });
      assert.deepEqual(remove, { ok: false, error: 'provider_credential_store_unavailable' });
      assert.equal(await profileState(driver, id), expectedState, 'account and state must stay intact on store outage');

      await startSecretService(f);
      assert.equal(await clineSecretCount(f), 1, 'stored keyring credential must remain intact on failed removal');
    } finally {
      try { await stopSecretService(f); } finally { await server.close?.(); }
    }
  }, prepareKeyring);
}

// B3.3: `delete_all_local_data` removes all OS keyring secrets for Connected, Offline, and AuthenticationRequired accounts.
for (const cause of ['connected', 'offline', 'rejected']) {
  await journey(`b3-delete-all-${cause}`, async (driver, _restart, f) => {
    const server = await startFakeProviders(await loadFixtures());
    const dead = await closedPort();
    try {
      const id = await addClineAccount(driver, server, `delete-${cause}`);
      assert.equal(await clineSecretCount(f), 1);
      if (cause === 'offline') {
        await step(driver, 'adapters', { origin: `http://127.0.0.1:${dead}` });
        await step(driver, 'advance', { ms: 301000 });
        await step(driver, 'settle');
      } else if (cause === 'rejected') {
        server.use('cline', 'expired');
        await step(driver, 'advance', { ms: 301000 });
        await step(driver, 'settle');
      }
      const expectedState = cause === 'connected'
        ? 'connected'
        : cause === 'offline' ? 'offline' : 'authentication_required';
      assert.equal(await profileState(driver, id), expectedState);

      const deletion = await driver.invoke('delete_all_local_data', { confirmed: true });
      assert.equal(deletion.ok, true, JSON.stringify(deletion));
      assert.equal(deletion.value.storage, 'setup_required');
      assert.equal(await clineSecretCount(f), 0);
      await assertCleanWorkspace(f);
    } finally {
      try { await stopSecretService(f); } finally { await server.close?.(); }
    }
  }, prepareKeyring);
}
