import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { arch, platform, release, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeDriver, waitFor } from './webdriver.mjs';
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
const onSignal = () => driver?.kill('SIGTERM');
process.once('SIGINT', onSignal);
process.once('SIGTERM', onSignal);
process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });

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
  evidence.isolation = { driverEnvironment: 'Synthetic CODEX_HOME, Downloads, and XDG directories. HOME is the private fixture.', osCredentialStore: 'Startup can query only a private session bus without activation directories. No Secret Service runs in this smoke fixture.' };
  try {
    driver = new NativeDriver(application, { ...fixture.environment, HOME: fixture.root }, join(output, 'driver.log'));
    await driver.start();
    evidence.capabilities = driver.capabilities;
    let bootstrap;
    await waitFor(async () => { bootstrap = await driver.invoke('bootstrap'); return bootstrap.ok && bootstrap.value.storage === 'ready'; }, 'workspace created without input');
    assert.deepEqual(bootstrap.value, expectedBootstrap);
    evidence.actualBootstrap = bootstrap.value;
    evidence.steps.push('Real native bootstrap reached a ready workspace with no input.');
    const workspace = join(isolated.data, 'app.openusage.desktop/workspace');
    const key = await stat(join(workspace, 'database-key.file.v1'));
    assert.equal(key.size, 32);
    assert.equal(key.mode & 0o777, 0o600);
    assert.equal((await readFile(join(workspace, 'openusage.db'))).subarray(0, 16).toString('latin1') === 'SQLite format 3\0', false);
    evidence.steps.push('The database key is a private 32-byte file, and the database stays encrypted.');
    const denied = await driver.invoke('openusage_unregistered_native_smoke');
    assert.equal(denied.ok, false, 'An unregistered native command must reject.');
    evidence.steps.push('An unregistered native command rejected.');
    assert.deepEqual(await driver.invoke('bootstrap', { unexpected: true }), { ok: false, error: 'invalid_arguments' });
    evidence.steps.push('Native bootstrap rejected an unexpected argument with invalid_arguments.');
    await waitFor(async () => Boolean(await driver.execute('return Boolean(document.querySelector(".page-heading h1"));')), 'ready workspace view');
    // An empty workspace shows no reading, so nothing can look like a number.
    const view = await driver.execute('return {heading:document.querySelector(".page-heading h1")?.textContent, startup:Boolean(document.querySelector("#startup-heading")), passwordFields:document.querySelectorAll("input[type=password]").length, meters:document.querySelectorAll("[role=meter]").length};');
    assert.deepEqual(view, { heading: 'Overview', startup: false, passwordFields: 0, meters: 0 });
    evidence.actualView = view;
    evidence.steps.push('Native launch opened Overview with no setup screen, no password field and no reading.');
    await driver.screenshot(join(output, 'startup.png'));
    evidence.screenshot = 'startup.png';
    assert.deepEqual(await readdir(isolated.codex), ['synthetic-fixture.txt']);
    assert.ok((await readFile(join(isolated.codex, 'synthetic-fixture.txt'), 'utf8')) === CODEX_SENTINEL);
    evidence.steps.push('The synthetic Codex home stayed unchanged.');
    evidence.result = 'passed';
  } finally {
    await driver?.stop();
  }
} catch (error) {
  evidence.result = 'failed';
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
