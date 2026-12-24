// Slice 7b · AT-81, OU-DIST-003, OU-PROTO-004, OU-PROTO-005, OU-PLAT-008, SC-066.
// Verified Codex companion download against a local synthetic release server:
// 1. A qualified installed `codex` on PATH is used without downloading or altering it.
// 2. Without a bundled or qualified installed Codex (even with an unverified decoy on PATH),
//    OpenUsage downloads the pinned .tar.gz from its release URL, checks archive and executable
//    SHA-256 digests, rejects corrupt, interrupted, unsupported/unsafe and no-network failures
//    without leaving partial files or running unverified bytes, offers Retry in the UI, installs
//    atomically inside XDG_DATA_HOME on retry, signs in and reads quota, and reuses the installed
//    binary across restart with zero second download.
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

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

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
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(1024, 0)]));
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

async function startReleaseServer() {
  let handler = (_req, res) => { res.writeHead(404); res.end('missing'); };
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: { ...req.headers } });
    handler(req, res);
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return {
    port: server.address().port,
    url: `http://127.0.0.1:${server.address().port}/codex-x86_64-unknown-linux-musl.tar.gz`,
    requests,
    setHandler(fn) { handler = fn; },
    close: () => new Promise(ok => server.close(ok)),
  };
}

const providerBytes = await readFile(providerSource);
const providerDigest = sha256(providerBytes);
const validArchive = makeTarGz([tarEntry(MEMBER, providerBytes)]);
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
  await copyFile(providerSource, f.installedCodex);
  await chmod(f.installedCodex, 0o700);
  await writeFile(join(pathBin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  f.environment.PATH = `${pathBin}:/usr/bin:/bin`;
  f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = f.server.url;
  f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
  f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
});

// 2. No bundled or qualified installed Codex (plus an unverified decoy on PATH):
//    replay no-network, unsupported 404, interrupted stream, corrupt archive, unsafe symlink
//    member, and valid archive with wrong executable digest. Each failure leaves zero partial
//    files, never executes unverified bytes, and offers Retry in the UI. Retry with the valid
//    pinned release installs atomically in XDG_DATA_HOME, signs in, reads quota, and survives
//    restart with zero second download.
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

    // Restart pointing at the live local synthetic release server to test server-side failure modes.
    f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = f.server.url;
    driver = await restart();
    await driver.navigate('accounts');

    // (b) Unsupported / 404 release.
    f.server.setHandler((_req, res) => { res.writeHead(404); res.end('not found'); });
    const unsupported = await driver.invoke('prepare_provider_connection');
    assert.equal(unsupported.ok, false, '404 release must fail');
    await assertNoPartialFiles('http-404');
    await assertDecoyUntouched('http-404');

    // (c) Interrupted / truncated download mid-stream.
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.write(validArchive.subarray(0, Math.floor(validArchive.length / 2)));
      res.destroy();
    });
    const interrupted = await driver.invoke('prepare_provider_connection');
    assert.equal(interrupted.ok, false, 'interrupted download must fail');
    await assertNoPartialFiles('interrupted');
    await assertDecoyUntouched('interrupted');

    // (d) Corrupt archive (wrong archive SHA-256).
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

    // (e) Valid archive digest matching a tar.gz whose executable member has a mismatched executable SHA-256
    //     (proving BOTH archive digest AND executable digest are verified independently!).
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

    // (f) Archive containing a symlink member at the expected member name must be refused.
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

    // (g) UI failure -> Retry succeeds when server switches to the valid pinned release!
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

    // Now serve the valid pinned archive and click Retry connection in the UI.
    f.server.setHandler((_req, res) => {
      res.writeHead(200, { 'content-length': String(validArchive.length), 'content-type': 'application/gzip' });
      res.end(validArchive);
    });
    const reqsBeforeRetry = f.server.requests.length;
    await driver.execute(`
      const btn = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /Retry connection/i.test(b.textContent));
      btn.click();
    `);
    await waitFor(
      async () => Boolean((await read(driver, 'load_profile_quota', { profileId }))?.collectionRunId),
      'Retry connection downloads verified Codex, signs in, and saves first quota reading',
      45000,
    );
    assert.equal(f.server.requests.length, reqsBeforeRetry + 1, 'Retry downloads the pinned archive once');

    const approval = await read(driver, 'prepare_provider_connection');
    assert.equal(approval.sourceKind, 'official_artifact');
    assert.equal(approval.sourceVerified, true);
    assert.equal(approval.sha256, providerDigest);
    assert.ok(approval.path.startsWith(f.dirs.data + '/'), `downloaded Codex must live in XDG_DATA_HOME: ${approval.path}`);
    assert.equal(f.server.requests.length, reqsBeforeRetry + 1, 're-preparing reuses installed companion with zero extra download');
    const dataFiles = await listTree(f.dirs.data);
    assert.deepEqual(dataFiles.filter(p => /\.tmp|\.part/i.test(p)), [], 'atomic install leaves no temp files');
    await assertDecoyUntouched('after-valid-download');

    const firstRunId = (await read(driver, 'load_profile_quota', { profileId })).collectionRunId;

    // Restart: automatic restart read (SC-057) reuses the installed companion with ZERO second download.
    const reqsBeforeRestart = f.server.requests.length;
    driver = await restart();
    await waitFor(
      async () => {
        const q = await read(driver, 'load_profile_quota', { profileId });
        return Boolean(q?.collectionRunId && q.collectionRunId !== firstRunId);
      },
      'automatic restart read using downloaded Codex',
      45000,
    );
    assert.equal(f.server.requests.length, reqsBeforeRestart, 'restart reuses verified installed Codex without re-downloading');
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
  f.environment.OPENUSAGE_NATIVE_CODEX_RELEASE_URL = `http://127.0.0.1:${deadPort}/codex-x86_64-unknown-linux-musl.tar.gz`;
  f.environment.OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256 = validArchiveDigest;
  f.environment.OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256 = providerDigest;
});
