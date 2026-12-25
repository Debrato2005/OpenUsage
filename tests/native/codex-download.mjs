// Slice 7b · AT-81, OU-DIST-003, OU-PROTO-004, OU-PROTO-005, OU-PLAT-008, OU-NFR-002, SC-066.
// Verified Codex companion download against a local synthetic release server:
// 1. A qualified installed `codex` on PATH is used without downloading or altering it.
// 2. A native-test build without OPENUSAGE_NATIVE_CODEX_RELEASE_URL fails immediately with zero
//    network requests and zero proxy CONNECT attempts (R3).
// 3. Without a bundled or qualified installed Codex (even with an unverified decoy on PATH),
//    OpenUsage follows the release URL's 302 redirect to a >= 8 MiB incompressible .tar.gz (R1),
//    checks archive and executable SHA-256 digests, rejects no-network, 404, interrupted, corrupt,
//    mismatched-executable and symlink-member failures without leaving partial files or running
//    unverified bytes, keeps list_profiles and load_tray responsive while a download is paused
//    mid-stream (R2), offers Retry in the UI, installs atomically inside XDG_DATA_HOME on retry,
//    signs in and reads quota, reuses the installed binary across restart with zero second
//    download, and detects and replaces a tampered installed companion without running it (R4).
//
// Synthetic data in private temporary homes only. No network, no sleeps, no real credentials.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { journey, read } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const providers = resolve(harness, '../../crates/openusage-codex/tests/fixtures');
const providerSource = join(providers, 'synthetic-collection-provider.py');
const MEMBER = 'codex-x86_64-unknown-linux-musl';
const MIN_ARCHIVE_BYTES = 8 * 1024 * 1024;
const RELEASE_PATH = '/releases/download/rust-v0.163.0/codex-x86_64-unknown-linux-musl.tar.gz';
const ASSET_PATH = '/assets/codex-x86_64-unknown-linux-musl.tar.gz';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Deterministic incompressible Python comment padding (~11.5 MiB raw -> >= 8 MiB gzipped, R1).
function buildPaddedProvider(baseBytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lines = 128000; // 128,000 * 92 bytes ~= 11.78 MiB raw -> ~8.9 MiB gzipped
  const lineLen = 92; // "# " + 89 base64 chars + "\n"
  const pad = Buffer.allocUnsafe(lines * lineLen);
  let state = 0x9e3779b9;
  let off = 0;
  for (let i = 0; i < lines; i++) {
    pad[off++] = 0x23; // '#'
    pad[off++] = 0x20; // ' '
    for (let j = 0; j < 89; j++) {
      state ^= (state << 13) >>> 0;
      state ^= state >>> 17;
      state ^= (state << 5) >>> 0;
      pad[off++] = alphabet.charCodeAt(state & 63);
    }
    pad[off++] = 0x0a; // '\n'
  }
  return Buffer.concat([baseBytes, Buffer.from('\n'), pad]);
}

// Minimal POSIX USTAR tar.gz builder with zero external dependencies.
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

// Release server mirrors GitHub's 302 redirect flow: RELEASE_PATH -> 302 Location: ASSET_PATH (R1).
// Tracks archive deliveries separately from redirect requests.
async function startReleaseServer() {
  let handler = (_req, res) => { res.writeHead(404); res.end('missing'); };
  let port = 0;
  const state = {
    redirects: 0,
    deliveries: 0,
    requests: [],
  };
  const server = createServer((req, res) => {
    state.requests.push({ method: req.method, url: req.url });
    if (req.url === RELEASE_PATH) {
      state.redirects += 1;
      res.writeHead(302, { location: `http://127.0.0.1:${port}${ASSET_PATH}` });
      res.end();
      return;
    }
    if (req.url === ASSET_PATH) {
      state.deliveries += 1;
      handler(req, res);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  port = server.address().port;
  return {
    port,
    url: `http://127.0.0.1:${port}${RELEASE_PATH}`,
    get redirects() { return state.redirects; },
    get deliveries() { return state.deliveries; },
    get requests() { return state.requests; },
    setHandler(fn) { handler = fn; },
    close: () => new Promise(ok => { server.closeAllConnections?.(); server.close(ok); }),
  };
}

async function startProxyTrap() {
  const hits = [];
  const server = createServer((req, res) => {
    hits.push({ event: 'request', method: req.method, url: req.url });
    res.writeHead(502);
    res.end('blocked');
  });
  server.on('connect', (req, socket) => {
    hits.push({ event: 'connect', url: req.url });
    socket.destroy();
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    hits,
    close: () => new Promise(ok => { server.closeAllConnections?.(); server.close(ok); }),
  };
}

const baseProviderBytes = await readFile(providerSource);
const providerBytes = buildPaddedProvider(baseProviderBytes);
const providerDigest = sha256(providerBytes);
const validArchive = makeTarGz([tarEntry(MEMBER, providerBytes)]);
assert.ok(
  validArchive.length >= MIN_ARCHIVE_BYTES,
  `R1: valid archive must be >= 8 MiB incompressible (got ${validArchive.length} bytes)`,
);
const validArchiveDigest = sha256(validArchive);

// 1. Qualified installed Codex on PATH is used directly: zero download requests, binary untouched.
await journey('codex-installed-qualified', async (driver, _restart, f) => {
  try {
    const filesBefore = await listTree(f.dirs.data);
    const approval = await read(driver, 'prepare_provider_connection');
    assert.equal(approval.sourceKind, 'official_artifact');
    assert.equal(approval.sourceVerified, true);
    assert.equal(approval.sha256, providerDigest);
    assert.equal(approval.path, f.installedCodex, 'must use qualified installed Codex on PATH');
    assert.equal(f.server.requests.length, 0, 'qualified installed Codex must make zero download requests');
    assert.equal(f.server.deliveries, 0, 'qualified installed Codex must receive zero archive deliveries');
    assert.equal(sha256(await readFile(f.installedCodex)), providerDigest, 'OU-PLAT-008: installed binary untouched');
    const filesAfter = await listTree(f.dirs.data);
    assert.deepEqual(
      filesAfter.filter(p => !filesBefore.includes(p) && /codex|companion|tmp|part/i.test(p)),
      [],
      'no companion download should be written when qualified Codex is already installed',
    );
  } finally {
    await f.server.close();
  }
}, async f => {
  await copyAppWithoutCompanion(f);
  f.server = await startReleaseServer();
  const pathBin = join(f.root, 'path-bin');
  await mkdir(pathBin, { mode: 0o700 });
  f.installedCodex = join(pathBin, 'codex');
  await writeFile(f.installedCodex, providerBytes, { mode: 0o700 });
  await writeFile(join(pathBin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  f.environment.PATH = `${pathBin}:/usr/bin:/bin`;
  f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = f.server.url;
  f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
  f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
});

// 2. R3 (OU-DIST-003, no network in CI): a native-test build without OPENUSAGE_NATIVE_CODEX_RELEASE_URL
//    fails prepare_provider_connection immediately and sends zero HTTP or proxy CONNECT requests.
await journey('codex-native-test-no-url-no-network', async (driver, _restart, f) => {
  try {
    const res = await driver.invoke('prepare_provider_connection');
    assert.equal(res.ok, false, 'prepare_provider_connection without release URL must fail in native-test');
    assert.deepEqual(f.proxy.hits, [], `R3: native-test without release URL must make zero requests/CONNECT: ${JSON.stringify(f.proxy.hits)}`);
  } finally {
    await f.proxy.close();
  }
}, async f => {
  await copyAppWithoutCompanion(f);
  f.proxy = await startProxyTrap();
  const pathBin = join(f.root, 'path-bin');
  await mkdir(pathBin, { mode: 0o700 });
  await writeFile(join(pathBin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  f.environment.PATH = `${pathBin}:/usr/bin:/bin`;
  delete f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL;
  delete f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256;
  delete f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256;
  f.environment.HTTPS_PROXY = f.proxy.url;
  f.environment.https_proxy = f.proxy.url;
  f.environment.ALL_PROXY = f.proxy.url;
  // Keep local WebDriver traffic (127.0.0.1) off the proxy while catching any external HTTPS/CONNECT attempt.
  f.environment.NO_PROXY = '127.0.0.1,localhost';
  f.environment.no_proxy = '127.0.0.1,localhost';
});

// 3. No bundled or qualified installed Codex (plus an unverified decoy on PATH):
//    replay no-network, 302->404, 302->interrupted, 302->corrupt archive, 302->mismatched exe,
//    302->symlink member, and UI 302->503 -> Retry with paused >=8 MiB stream (checking that
//    list_profiles and load_tray stay responsive while held, R2) -> atomic install in XDG_DATA_HOME,
//    sign-in, quota read, restart reusing installed companion with 0 second delivery, and R4
//    tampering detection/replacement without executing tampered bytes.
await journey('codex-download-failures-and-retry', async (driver, restart, f) => {
  const assertNoPartialFiles = async label => {
    const files = await listTree(f.dirs.data);
    const bad = files.filter(p => /codex|companion|\.tmp|\.part|download/i.test(p));
    assert.deepEqual(bad, [], `${label}: no partial or companion files may remain: ${bad.join(', ')}`);
  };
  const assertDecoyUntouched = async label => {
    await assert.rejects(lstat(f.decoySentinel), { code: 'ENOENT' }, `${label}: unverified decoy must never execute`);
    assert.equal(sha256(await readFile(f.decoyCodex)), f.decoyDigest, `${label}: OU-PLAT-008 decoy must not be modified`);
  };
  const retryButton = () => driver.execute(`
    const btn = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /Retry connection/i.test(b.textContent));
    return btn ? { disabled: btn.disabled, text: btn.textContent.trim() } : null;
  `);

  try {
    // (a) No network (closed loopback port) triggered via Add account + Connect UI.
    const created = await read(driver, 'create_profile', { label: 'Codex Download' });
    const profileId = created.profiles.find(p => p.label === 'Codex Download').id;
    await driver.navigate('accounts');
    await driver.openProfileReadings(profileId);
    await driver.click(`[data-profile-connect="${profileId}"]`);
    await waitFor(
      async () => Boolean(await retryButton()) && !(await retryButton()).disabled,
      'Retry connection button offered after no-network failure',
      30000,
    );
    const alertText = await driver.execute('return [...document.querySelectorAll("[role=alert]")].map(n => n.textContent).join(" ");');
    assert.match(alertText, /could not|not available|unable|failed/i, 'visible error alert on no-network failure');
    await assertNoPartialFiles('no-network');
    await assertDecoyUntouched('no-network');

    // Restart pointing at the live local synthetic release server (302 -> ASSET_PATH).
    f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = f.server.url;
    driver = await restart();
    await driver.navigate('accounts');

    // (b) 302 -> Unsupported / 404 asset.
    f.server.setHandler((_req, res) => { res.writeHead(404); res.end('not found'); });
    const unsupported = await driver.invoke('prepare_provider_connection');
    assert.equal(unsupported.ok, false, '404 release must fail');
    await assertNoPartialFiles('http-404');
    await assertDecoyUntouched('http-404');

    // (c) 302 -> Interrupted / truncated download mid-stream.
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.write(validArchive.subarray(0, Math.floor(validArchive.length / 2)));
      res.destroy();
    });
    const interrupted = await driver.invoke('prepare_provider_connection');
    assert.equal(interrupted.ok, false, 'interrupted download must fail');
    await assertNoPartialFiles('interrupted');
    await assertDecoyUntouched('interrupted');

    // (d) 302 -> Corrupt archive (wrong archive SHA-256).
    const corruptBytes = Buffer.from(validArchive);
    corruptBytes[corruptBytes.length - 1] ^= 0xff;
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(corruptBytes.length), 'content-type': 'application/gzip' });
      res.end(corruptBytes);
    });
    const corruptArchive = await driver.invoke('prepare_provider_connection');
    assert.equal(corruptArchive.ok, false, 'corrupt archive digest must fail');
    await assertNoPartialFiles('corrupt-archive');
    await assertDecoyUntouched('corrupt-archive');

    // (e) 302 -> Valid archive digest matching a tar.gz whose executable member has a mismatched SHA-256.
    const wrongExe = Buffer.from('#!/bin/sh\necho tampered > "' + f.decoySentinel + '"\nexit 0\n');
    const wrongExeArchive = makeTarGz([tarEntry(MEMBER, wrongExe)]);
    f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = sha256(wrongExeArchive);
    f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(wrongExeArchive.length), 'content-type': 'application/gzip' });
      res.end(wrongExeArchive);
    });
    driver = await restart();
    const mismatchExe = await driver.invoke('prepare_provider_connection');
    assert.equal(mismatchExe.ok, false, 'mismatched executable SHA-256 inside archive must fail');
    await assertNoPartialFiles('mismatched-exe');
    await assertDecoyUntouched('mismatched-exe');

    // (f) 302 -> Archive containing a symlink member at the expected member name must be refused.
    const symlinkArchive = makeTarGz([tarEntry(MEMBER, Buffer.alloc(0), { typeflag: '2', linkname: '/bin/sh' })]);
    f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = sha256(symlinkArchive);
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(symlinkArchive.length), 'content-type': 'application/gzip' });
      res.end(symlinkArchive);
    });
    driver = await restart();
    const symlinkRes = await driver.invoke('prepare_provider_connection');
    assert.equal(symlinkRes.ok, false, 'symlink member inside release archive must be refused');
    await assertNoPartialFiles('symlink-member');

    // (g) UI 302 -> 503 failure -> Retry with >= 8 MiB valid archive held mid-stream to prove
    //     prepare_provider_connection does not hold the workspace lock during download (R2).
    f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
    f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
    driver = await restart();
    f.server.setHandler((_req, res) => { res.writeHead(503); res.end('try later'); });
    await driver.navigate('accounts');
    await driver.openProfileReadings(profileId);
    await driver.click(`[data-profile-connect="${profileId}"]`);
    await waitFor(
      async () => Boolean(await retryButton()) && !(await retryButton()).disabled,
      'Retry connection offered after server error',
      30000,
    );
    await assertNoPartialFiles('ui-503');

    // Configure synthetic Codex profile before Retry so the UI's auto-start sign-in completes cleanly.
    const profileHome = join(dirname(f.database), 'profiles', profileId);
    const configPath = join(profileHome, 'synthetic-collection-config.json');
    await writeFile(configPath + '.next', JSON.stringify({ mode: 'success', requireLogin: true }), { mode: 0o600 });
    await rename(configPath + '.next', configPath);

    // Hold the second half of the >= 8 MiB archive until list_profiles and load_tray both answer (R2).
    let markHalfDelivered;
    const halfDelivered = new Promise(resolve => { markHalfDelivered = resolve; });
    let releaseSecondHalf;
    const secondHalfGate = new Promise(resolve => { releaseSecondHalf = resolve; });
    const midpoint = Math.floor(validArchive.length / 2);
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.write(validArchive.subarray(0, midpoint), () => {
        markHalfDelivered();
        secondHalfGate.then(() => {
          res.end(validArchive.subarray(midpoint));
        });
      });
    });

    const deliveriesBeforeRetry = f.server.deliveries;
    const redirectsBeforeRetry = f.server.redirects;
    await driver.execute(`
      const btn = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /Retry connection/i.test(b.textContent));
      btn.click();
    `);
    try {
      await Promise.race([
        halfDelivered,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for half-delivered archive (R2)')), 30000)),
      ]);
      const midProfiles = await read(driver, 'list_profiles');
      assert.ok(midProfiles.profiles.some(p => p.id === profileId), 'R2: list_profiles must answer while download is in progress');
      const midTray = await read(driver, 'load_tray');
      assert.ok(midTray && midTray.summary, 'R2: load_tray must answer while download is in progress');
    } finally {
      releaseSecondHalf();
    }

    await waitFor(
      async () => Boolean((await read(driver, 'load_profile_quota', { profileId }))?.collectionRunId),
      'Retry connection downloads verified Codex, signs in, and saves first quota reading',
      60000,
    );
    assert.equal(f.server.redirects, redirectsBeforeRetry + 1, 'R1: Retry followed the 302 redirect once');
    assert.equal(f.server.deliveries, deliveriesBeforeRetry + 1, 'R1: Retry received exactly one archive delivery');

    const approval = await read(driver, 'prepare_provider_connection');
    assert.equal(approval.sourceKind, 'official_artifact');
    assert.equal(approval.sourceVerified, true);
    assert.equal(approval.sha256, providerDigest);
    assert.ok(approval.path.startsWith(f.dirs.data + '/'), `downloaded Codex must live in XDG_DATA_HOME: ${approval.path}`);
    assert.equal(f.server.deliveries, deliveriesBeforeRetry + 1, 're-preparing reuses installed companion with zero extra delivery');
    const dataFiles = await listTree(f.dirs.data);
    assert.deepEqual(dataFiles.filter(p => /\.tmp|\.part/i.test(p)), [], 'atomic install leaves no temp files');
    await assertDecoyUntouched('after-valid-download');

    const firstRunId = (await read(driver, 'load_profile_quota', { profileId })).collectionRunId;

    // Serve full valid archive without hold for any later check.
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.end(validArchive);
    });

    // Restart: automatic restart read (SC-057) reuses the installed companion with ZERO second delivery.
    const deliveriesBeforeRestart = f.server.deliveries;
    driver = await restart();
    await waitFor(
      async () => {
        const q = await read(driver, 'load_profile_quota', { profileId });
        return Boolean(q?.collectionRunId && q.collectionRunId !== firstRunId);
      },
      'automatic restart read using downloaded Codex',
      45000,
    );
    assert.equal(f.server.deliveries, deliveriesBeforeRestart, 'restart reuses verified installed Codex without re-downloading');

    // (h) R4 (AT-81, OU-PROTO-005): stop app, tamper with installed companion, start again.
    //     Tampered bytes must never execute; prepare_provider_connection must download once and replace it.
    const tamperSentinel = join(f.root, 'tampered-companion-executed');
    const deliveriesBeforeTamper = f.server.deliveries;
    await driver.stop();
    await writeFile(approval.path, `#!/bin/sh\necho tampered > "${tamperSentinel}"\nexit 88\n`, { mode: 0o700 });
    driver = await restart();
    await assert.rejects(lstat(tamperSentinel), { code: 'ENOENT' }, 'R4: tampered companion must never execute on restart');
    const repaired = await read(driver, 'prepare_provider_connection');
    assert.equal(repaired.sourceKind, 'official_artifact');
    assert.equal(repaired.sourceVerified, true);
    assert.equal(repaired.sha256, providerDigest, 'R4: prepare_provider_connection must restore pinned digest');
    assert.equal(f.server.deliveries, deliveriesBeforeTamper + 1, 'R4: one fresh archive delivery replaces tampered companion');
    assert.equal(sha256(await readFile(repaired.path)), providerDigest, 'R4: installed file on disk matches pinned digest');
    await assert.rejects(lstat(tamperSentinel), { code: 'ENOENT' }, 'R4: tampered companion never ran');
  } finally {
    await f.server.close();
  }
}, async f => {
  await copyAppWithoutCompanion(f);
  f.server = await startReleaseServer();
  const deadPort = await closedPort();
  // Unverified decoy `codex` on PATH must never be executed or overwritten (OU-PROTO-005, OU-PLAT-008).
  const pathBin = join(f.root, 'path-bin');
  await mkdir(pathBin, { mode: 0o700 });
  f.decoySentinel = join(f.root, 'decoy-executed');
  f.decoyCodex = join(pathBin, 'codex');
  await writeFile(f.decoyCodex, `#!/bin/sh\necho ran > "${f.decoySentinel}"\nexit 77\n`, { mode: 0o700 });
  f.decoyDigest = sha256(await readFile(f.decoyCodex));
  await writeFile(join(pathBin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  f.environment.PATH = `${pathBin}:/usr/bin:/bin`;
  f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = `http://127.0.0.1:${deadPort}${RELEASE_PATH}`;
  f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
  f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
});
