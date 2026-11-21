import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createServer } from 'node:net';
import { arch, platform, release, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { CODEX_SENTINEL, createFixture, stopGroup } from './private-fixture.mjs';
import { EXPECTED_SCHEMA_VERSION } from './schema.mjs';

// Native Linux WebDriver test. No renderer mocks or provider account access.
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sourceRepository = resolve(process.env.OPENUSAGE_NATIVE_SOURCE_ROOT ?? repository);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY ?? join(repository, 'target/debug/openusage-desktop'));
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join(tmpdir(), `openusage-native-evidence-${randomUUID()}`));
// Launch needs no input: without a key store the app saves its key in a private file (SC-032).
const expectedBootstrap = {
  storage: 'ready', theme: 'system', schemaVersion: EXPECTED_SCHEMA_VERSION,
  activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured',
  keyProtection: 'key_file', storageIssue: null,
};
const evidence = {
  requirement: 'NATIVE-SMOKE-001',
  startedAt: new Date().toISOString(),
  platform: { os: platform(), release: release(), architecture: arch() },
  nodeVersion: process.versions.node,
  fixtureType: 'Native Tauri binary with empty application directories and synthetic CODEX_HOME',
  expectedResult: { bootstrap: expectedBootstrap, unknownCommandRejected: true, invalidArgumentsRejected: true, emptyWorkspaceShowsNoReading: true, privateKeyFile: true },
  result: 'failed',
  steps: [],
};
let fixture;
let driver;
let driverFailure;
let session;
let endpoint;

async function request(method, path, body) {
  const response = await fetch(`${endpoint}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`WebDriver ${method} ${path}: ${payload.value?.message ?? response.status}`);
  }
  return payload.value;
}

const execute = script => request('POST', `/session/${session}/execute/sync`, { script, args: [] });

async function waitUntil(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    if (driverFailure) throw driverFailure;
    if (await check()) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

async function unusedPort() {
  const server = createServer();
  await new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePort);
  });
  const port = server.address().port;
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return port;
}

function stopDriver(signal = 'SIGTERM') {
  if (!driver?.pid) return;
  try { process.kill(-driver.pid, signal); } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

const onSignal = () => stopDriver();
process.once('SIGINT', onSignal);
process.once('SIGTERM', onSignal);
process.once('exit', () => { stopDriver('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });

await mkdir(output, { recursive: true, mode: 0o700 });
try {
  assert.equal(platform(), 'linux', 'This external-driver smoke supports Linux only. Other platforms need separate native evidence.');
  assert.ok(Number(process.versions.node.split('.')[0]) >= 22, 'Use the pinned Node 22 toolchain.');
  await access(application, constants.X_OK);
  evidence.application = { path: application, sha256: createHash('sha256').update(await readFile(application)).digest('hex') };
  evidence.sourceVersion = JSON.parse(await readFile(join(sourceRepository, 'package.json'), 'utf8')).version;
  evidence.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRepository, encoding: 'utf8' }).trim();
  evidence.dirtyPaths = execFileSync('git', ['status', '--porcelain'], { cwd: sourceRepository, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  fixture = await createFixture('smoke');
  const isolated = fixture.dirs;
  const [driverPort, nativePort] = await Promise.all([unusedPort(), unusedPort()]);
  endpoint = `http://127.0.0.1:${driverPort}`;
  const driverArgs = ['--port', String(driverPort), '--native-port', String(nativePort), '--native-host', '127.0.0.1'];
  if (process.env.WEBKIT_WEBDRIVER) driverArgs.push('--native-driver', resolve(process.env.WEBKIT_WEBDRIVER));
  const logs = [];
  driver = spawn(process.env.TAURI_DRIVER ?? 'tauri-driver', driverArgs, {
    cwd: fixture.root,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: fixture.environment,
  });
  driver.stdout.on('data', chunk => logs.push(chunk));
  driver.stderr.on('data', chunk => logs.push(chunk));
  driver.once('error', error => { driverFailure = error; });
  driver.once('exit', (code, signal) => { driverFailure = new Error(`tauri-driver exited: ${code ?? signal}`); });
  evidence.isolation = { driverEnvironment: 'Synthetic CODEX_HOME, Downloads, and XDG directories. HOME stays unchanged.', osCredentialStore: 'Startup can query only a private session bus without activation directories. No Secret Service runs in this smoke fixture.' };
  try {
    await waitUntil(async () => {
      try { return (await request('GET', '/status')).ready === true; } catch { return false; }
    }, 'native WebDriver readiness');
    const created = await request('POST', '/session', {
      capabilities: { alwaysMatch: { 'tauri:options': { application } } },
    });
    session = created.sessionId;
    assert.equal(typeof session, 'string', 'The native driver must create a real session.');
    evidence.capabilities = created.capabilities;
    await request('POST', `/session/${session}/timeouts`, { script: 15000, pageLoad: 30000, implicit: 0 });
    await waitUntil(async () => Boolean(await execute('return Boolean(window.__TAURI__?.core?.invoke);')), 'Tauri bridge');
    const nativeBootstrap = () => request('POST', `/session/${session}/execute/async`, {
      script: 'const done = arguments[arguments.length - 1]; window.__TAURI__.core.invoke("bootstrap").then(value => done({ok:true,value}), error => done({ok:false,error:String(error)}));',
      args: [],
    });
    let bootstrap;
    await waitUntil(async () => { bootstrap = await nativeBootstrap(); return bootstrap.ok && bootstrap.value.storage === 'ready'; }, 'workspace created without input');
    assert.deepEqual(bootstrap.value, expectedBootstrap);
    evidence.actualBootstrap = bootstrap.value;
    evidence.steps.push('Real native bootstrap reached a ready workspace with no input.');
    const workspace = join(isolated.data, 'app.openusage.desktop/workspace');
    const key = await stat(join(workspace, 'database-key.file.v1'));
    assert.equal(key.size, 32);
    assert.equal(key.mode & 0o777, 0o600);
    assert.equal((await readFile(join(workspace, 'openusage.db'))).subarray(0, 16).toString('latin1') === 'SQLite format 3\0', false);
    evidence.steps.push('The database key is a private 32-byte file, and the database stays encrypted.');
    const denied = await request('POST', `/session/${session}/execute/async`, {
      script: 'const done = arguments[arguments.length - 1]; window.__TAURI__.core.invoke("openusage_unregistered_native_smoke").then(() => done(false), () => done(true));',
      args: [],
    });
    assert.equal(denied, true, 'An unregistered native command must reject.');
    evidence.steps.push('An unregistered native command rejected.');
    const invalidArguments = await request('POST', `/session/${session}/execute/async`, {
      script: 'const done = arguments[arguments.length - 1]; window.__TAURI__.core.invoke("bootstrap", {unexpected:true}).then(() => done({rejected:false}), error => done({rejected:true,error}));',
      args: [],
    });
    assert.deepEqual(invalidArguments, { rejected: true, error: 'invalid_arguments' });
    evidence.steps.push('Native bootstrap rejected an unexpected argument with invalid_arguments.');
    await waitUntil(async () => Boolean(await execute('return Boolean(document.querySelector(".page-heading h1"));')), 'ready workspace view');
    // An empty workspace shows no reading, so nothing can look like a number.
    const view = await execute('return {heading:document.querySelector(".page-heading h1")?.textContent, startup:Boolean(document.querySelector("#startup-heading")), passwordFields:document.querySelectorAll("input[type=password]").length, meters:document.querySelectorAll("[role=meter]").length};');
    assert.deepEqual(view, { heading: 'Overview', startup: false, passwordFields: 0, meters: 0 });
    evidence.actualView = view;
    evidence.steps.push('Native launch opened Overview with no setup screen, no password field and no reading.');
    await request('POST', `/session/${session}/execute/async`, {
      script: 'const done = arguments[arguments.length - 1]; document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => done(true))));',
      args: [],
    });
    const screenshot = await request('GET', `/session/${session}/screenshot`);
    await writeFile(join(output, 'startup.png'), Buffer.from(screenshot, 'base64'), { mode: 0o600 });
    evidence.screenshot = 'startup.png';
    assert.deepEqual(await readdir(isolated.codex), ['synthetic-fixture.txt']);
    assert.ok((await readFile(join(isolated.codex, 'synthetic-fixture.txt'), 'utf8')) === CODEX_SENTINEL);
    evidence.steps.push('The synthetic Codex home stayed unchanged.');
    evidence.result = 'passed';
  } finally {
    if (session) {
      try { await request('DELETE', `/session/${session}`); } catch (error) {
        evidence.cleanupError = error.message;
        evidence.result = 'failed';
        process.exitCode = 1;
      }
    }
    stopDriver();
    await delay(300);
    stopDriver('SIGKILL');
    await writeFile(join(output, 'driver.log'), Buffer.concat(logs), { mode: 0o600 });
  }
} catch (error) {
  evidence.error = error.message;
  process.exitCode = 1;
} finally {
  if (fixture) {
    stopGroup(fixture.bus, 'SIGKILL');
    await rm(fixture.root, { recursive: true, force: true });
  }
  evidence.finishedAt = new Date().toISOString();
  await writeFile(join(output, 'result.json'), `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`);
  if (evidence.error) console.error(evidence.error);
}
