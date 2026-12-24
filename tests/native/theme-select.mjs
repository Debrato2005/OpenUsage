import { sourceCommit } from './source-revision.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODEX_SENTINEL, createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const repository = resolve(process.env.OPENUSAGE_NATIVE_SOURCE_ROOT ?? join(harness, '../..'));
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY ?? join(repository, 'target/debug/openusage-desktop'));
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join(tmpdir(), `openusage-theme-select-${randomUUID()}`));
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = { requirement: 'NATIVE-DARK-ONLY-001', result: 'failed', startedAt: new Date().toISOString(), scope: 'SC-061 and OU-UI-007 in the native window: no Appearance choice, a dark window for every saved value, and the saved value untouched in SQLCipher storage across restarts. Fresh synthetic workspace and private bus only.', steps: [], screenshots: [], focus: [], closes: [] };
let fixture, driver, sequence = 0;

async function desktopPid() {
  const queue = [driver.child.pid];
  for (let count = 0; queue.length && count < 64; count++) {
    const pid = queue.shift();
    try { if (await readlink(`/proc/${pid}/exe`) === application) return pid; queue.push(...(await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  assert.fail('The owned native application was not found.');
}
async function open() {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${++sequence}.log`)); await driver.start();
  const pid = await desktopPid(); evidence.focus.push(JSON.parse(execFileSync('/usr/bin/python3', [join(harness, 'x11-close.py'), String(pid), 'focus'], { env: fixture.environment, encoding: 'utf8', timeout: 10000 })));
  await waitFor(async () => await driver.execute('return document.hasFocus();'), 'owned native document focus');
}
async function closeNormally() {
  const pid = await desktopPid(); evidence.closes.push(JSON.parse(execFileSync('/usr/bin/python3', [join(harness, 'x11-close.py'), String(pid)], { env: fixture.environment, encoding: 'utf8', timeout: 10000 })));
  await waitFor(async () => { try { await readlink(`/proc/${pid}/exe`); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } }, 'native window exit'); driver.session = undefined; await driver.stop(); driver = undefined;
}
async function liveHashes() {
  const result = {}; for (const path of [fixture.database, `${fixture.database}-wal`, join(dirname(fixture.database), 'database-key.file.v1')]) try { result[path] = await hash(path); } catch (error) { if (error.code !== 'ENOENT') throw error; } return result;
}
const look = () => driver.execute(`const lightness = colour => Math.max(...colour.match(/[0-9.]+/g).slice(0, 3).map(Number));
  return { page: lightness(getComputedStyle(document.documentElement).backgroundColor), text: lightness(getComputedStyle(document.body).color),
    control: Boolean(document.querySelector('#theme')), words: document.querySelector('[data-workspace-view=settings]').textContent };`);
async function dark(value) {
  await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'open encrypted workspace');
  await driver.navigate('settings', 'general');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("#display-scale"));'), 'General settings');
  const { words, ...view } = await look();
  evidence.steps.push({ saved: value, ...view });
  assert.equal(view.control, false, 'Settings must not show an Appearance control until Light exists.');
  assert.doesNotMatch(words, /Appearance/);
  assert.ok(view.page < 96 && view.text > 160, `A saved ${value} value must show light text on a dark page: ${JSON.stringify(view)}`);
  assert.equal((await driver.invoke('bootstrap')).value.theme, value, 'The saved value must stay as it was.');
}

await mkdir(output, { recursive: true, mode: 0o700 }); process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  evidence.application = { path: application, sha256: await hash(application) }; evidence.sourceCommit = sourceCommit(repository);
  fixture = await createFixture('theme-select'); const syntheticHome = join(fixture.root, 'synthetic-home'); await mkdir(syntheticHome, { mode: 0o700 }); fixture.environment.HOME = syntheticHome;
  await open(); await dark('system');
  for (const value of ['light', 'dark', 'system', 'light']) {
    await driver.setAppearance(value);
    await closeNormally(); await open(); await dark(value);
  }
  await driver.screenshot(join(output, 'saved-light-shows-dark.png')); evidence.screenshots.push('saved-light-shows-dark.png');
  const before = await liveHashes();
  assert.deepEqual(await driver.invoke('set_theme', { theme: 'unsupported' }), { ok: false, error: 'invalid_arguments' });
  assert.deepEqual(await liveHashes(), before, 'A refused value must not change the records.');
  assert.equal(await readFile(join(fixture.dirs.codex, 'synthetic-fixture.txt'), 'utf8'), CODEX_SENTINEL); assert.deepEqual(await readdir(fixture.dirs.codex), ['synthetic-fixture.txt']);
  await closeNormally(); assert.equal(await hash(application), evidence.application.sha256); evidence.result = 'passed';
} catch (error) { evidence.error = error.stack ?? String(error); process.exitCode = 1; if (driver?.session) try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {} }
finally { try { await driver?.stop(); } catch (error) { evidence.cleanupError = error.message; evidence.result = 'failed'; process.exitCode = 1; } if (fixture) { stopGroup(fixture.bus, 'SIGKILL'); await rm(fixture.root, { recursive: true, force: true }); } evidence.finishedAt = new Date().toISOString(); await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 }); console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`); if (evidence.error) console.error(evidence.error); }
