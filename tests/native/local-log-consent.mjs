import { EXPECTED_SCHEMA_VERSION } from './schema.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, cp, mkdir, readFile, readdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';
import { loginVerifierDigest, runLoginVerifier } from './login-verifier.mjs';

// First launch with synthetic Claude Code logs in a private home: no consent screen, and a real scan by the
// pinned ccusage binary of every detected tool (SC-032). Codex logs that appear later are read by default until Settings turns them off (OU-LOG-001).
for (const name of ['OPENUSAGE_NATIVE_BINARY', 'OPENUSAGE_NATIVE_EVIDENCE', 'OPENUSAGE_LOGIN_VERIFIER']) assert.ok(process.env[name], name);
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE), verifier = resolve(process.env.OPENUSAGE_LOGIN_VERIFIER);
const ccusage = join(repository, 'desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu');
// OpenUsage's own scanner build (packaging/ccusage-build.json).
const ccusageDigest = JSON.parse(await readFile(join(repository, 'packaging/ccusage-build.json'), 'utf8')).executables['x86_64-unknown-linux-gnu'].sha256;
const verifierDigest = loginVerifierDigest();
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = {
  requirement: 'NATIVE-LOCAL-LOG-CONSENT-001', result: 'failed', startedAt: new Date().toISOString(),
  scope: 'Actual Linux Tauri native-test build, a private SQLCipher 4 key file workspace, synthetic Claude Code and Codex logs in a private home, and the real pinned ccusage 20.0.48. The first provider profile uses an approved synthetic executable and stays signed out. No real logs or provider account.',
  expectedResult: ['Launch shows no consent screen and grants every detected tool.', 'Only the detected tool is scanned. The next scan reads a tool detected later, and Settings turns it off for good.', 'With no account, Overview shows the saved Claude Code total (AT-91).', 'Adding the first signed-out provider profile preserves local totals, estimates, and their detail panel (OU-UI-028 partial).', 'The scan saves each Claude Code session with its project and times (SC-021).', 'A restart asks no second consent and a second scan gives the same totals.', 'The synthetic logs stay unchanged.'],
  steps: [], oracles: [],
};
let fixture, driver, sequence = 0;
const call = async (command, args) => { const response = await driver.invoke(command, args); assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`); return response.value; };
async function key(value) {
  await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'local-log-keyboard', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }] });
  await driver.request('DELETE', `/session/${driver.session}/actions`);
}
async function activate(selector, value = '') {
  await waitFor(() => driver.execute('const n=document.querySelector(arguments[0]);return Boolean(n&&!n.disabled&&n.getClientRects().length);', [selector]), `available ${selector}`);
  assert.equal(await driver.execute('const n=document.querySelector(arguments[0]);n.scrollIntoView({block:"nearest",inline:"nearest"});n.focus({preventScroll:true});return document.activeElement===n;', [selector]), true);
  await key(value);
}
async function open() {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${++sequence}.log`)); await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready local log workspace');
  assert.equal((await call('bootstrap')).schemaVersion, EXPECTED_SCHEMA_VERSION);
  assert.equal(await driver.execute('return document.querySelector(".startup-panel")===null&&document.querySelector(".local-log-dialog")===null;'), true, 'Launch shows no setup or consent screen.');
}
async function scanned(after, tools = [{ tool: 'claude', detected: true, granted: true }]) {
  let view;
  await waitFor(async () => { view = await call('load_local_logs'); return view.scan.state === 'idle' && view.scan.lastScanAtUtc !== null && view.scan.lastScanAtUtc > after; }, 'a finished local log scan', 90000);
  assert.equal(view.consentRequired, false);
  assert.deepEqual(view.tools, tools);
  assert.equal(await driver.execute('return document.querySelector(".local-log-dialog")===null;'), true, 'A saved choice asks no second consent.');
  return view;
}
async function close() {
  const queue = [driver.child.pid]; let owned;
  for (let count = 0; queue.length && count < 64; count++) {
    const pid = queue.shift();
    try { if (await readlink(`/proc/${pid}/exe`) === application) { owned = pid; break; } queue.push(...(await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  assert.ok(owned, 'The native app must be an owned process.');
  execFileSync('/usr/bin/python3', [join(repository, 'tests/native/x11-close.py'), String(owned)], { env: fixture.environment, encoding: 'utf8', timeout: 10000 });
  await waitFor(async () => { try { await readlink(`/proc/${owned}/exe`); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } }, 'genuine native close');
  driver.session = undefined; await driver.stop(); driver = undefined;
}
async function oracle(label) {
  const temporary = join(fixture.root, `local-log-oracle-${randomUUID()}`); await mkdir(temporary, { mode: 0o700 });
  try {
    const database = join(temporary, 'database.db'); await copyFile(fixture.database, database); await chmod(database, 0o600);
    try { await copyFile(`${fixture.database}-wal`, `${database}-wal`); await chmod(`${database}-wal`, 0o600); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const report = JSON.parse(await runLoginVerifier(verifier, verifierDigest, ['database', database, join(dirname(fixture.database), 'database-key.file.v1'), '--profile-state'], { input: JSON.stringify({}), encoding: 'utf8', env: fixture.environment, timeout: 30000, maxBuffer: 8 * 1024 * 1024 }));
    assert.equal(report.verified, true); assert.equal(Number(report.schemaVersion), EXPECTED_SCHEMA_VERSION);
    const tables = report.state.tables;
    const sources = tables.log_sources.map(s => ({ tool: s.tool, consent: s.consent, zone: s.time_zone }));
    const days = tables.local_usage_days.map(d => ({ date: d.local_date, tool: d.tool, model: d.model, total: d.total_tokens, value: d.estimated_value_usd_micros, coverage: d.coverage, scanner: d.scanner_version }))
      .sort((a, b) => `${a.date}${a.model}`.localeCompare(`${b.date}${b.model}`));
    evidence.oracles.push({ label, sources, days, differences: tables.local_usage_differences.length });
    return { sources, days, differences: tables.local_usage_differences.length };
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
async function treeHashes(root) {
  const result = {};
  async function walk(dir) { for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) { const path = join(dir, entry.name); if (entry.isDirectory()) await walk(path); else result[path.slice(root.length)] = await hash(path); } }
  await walk(root); return result;
}

try {
  await mkdir(output, { recursive: true, mode: 0o700 });
  assert.equal(await hash(ccusage), ccusageDigest);
  evidence.applicationSha256 = await hash(application);
  fixture = await createFixture('local-log-consent');
  fixture.environment.HOME = join(fixture.root, 'synthetic-home');
  await mkdir(fixture.environment.HOME, { mode: 0o700 });
  const logs = join(fixture.root, 'logs home café');
  await cp(join(repository, 'crates/openusage-locallogs/tests/fixtures/home/.claude'), join(logs, '.claude'), { recursive: true });
  // The Overview shows the last 30 days, so the synthetic Claude Code days move to the two days before today (UTC).
  const shifted = offset => { const d = new Date(); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); };
  const [older, newer] = [shifted(2), shifted(1)];
  const claudeLogs = join(logs, '.claude/projects/-home-dev-alpha');
  for (const name of readdirSync(claudeLogs)) {
    const path = join(claudeLogs, name);
    const shiftedLogs = (await readFile(path, 'utf8')).replace(/2026-11-0([45])T/g, (_, day) => `${day === '4' ? older : newer}T`);
    const rows = shiftedLogs.trim().split('\n').map((line, index) => {
      const row = JSON.parse(line);
      row.costUSD = name.startsWith('1') && index === 0 ? 0 : 999;
      return JSON.stringify(row);
    });
    await writeFile(path, `${rows.join('\n')}\n`, { mode: 0o600 });
  }
  evidence.steps.push(`The synthetic Claude Code days moved to ${older} and ${newer}, with stored charges of 0 and 999 dollars.`);
  evidence.steps.push('The synthetic home path contains spaces and Unicode.');
  const logsBefore = await treeHashes(logs);
  Object.assign(fixture.environment, { OPENUSAGE_NATIVE_LOG_HOME: logs, OPENUSAGE_NATIVE_CCUSAGE: ccusage });

  await open();
  const first = await scanned('');
  evidence.steps.push('Launch created the workspace and granted Claude Code with no screen.');
  evidence.steps.push(`The first scan finished at ${first.scan.lastScanAtUtc}.`);
  // First launch reaches local history with no sign-in (OU-UI-025, AT-91).
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-scene=days]"));'), 'the Overview views', 30000);
  await driver.openScene('days', 'Bars');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-local-overview] [data-local-tool=claude]"));'), 'the This device section on Overview', 30000);
  assert.deepEqual(await driver.execute('return [...document.querySelectorAll("[data-local-overview] [data-local-tool-total]")].map(n=>n.getAttribute("aria-label"));'), ['Claude Code: 14,950 tokens']);
  await driver.openScene('map', 'Tool');
  await waitFor(() => driver.execute('return document.querySelector(\'[data-stage-label="tool:tool:claude"]\')?.getAttribute("aria-label") === "Claude Code: 14,950 tokens";'), 'saved tokens in the Map');
  await driver.openScene('sessions', 'Timeline');
  await waitFor(() => driver.execute('return Number(document.querySelector(\'[data-stage="timeline"]\')?.dataset.stageSquares) > 0;'), 'saved sessions in the timeline');
  await driver.openScene('table');
  await waitFor(() => driver.execute('return Boolean(document.querySelector(\'[data-report-table="Sessions"] [data-local-session="claude"]\'));'), 'saved sessions in the table');
  evidence.steps.push('Overview Map, Sessions and Table showed the saved local readings.');
  assert.equal(await driver.execute('return Boolean(document.querySelector("[data-overview-add-account]"));'), true);
  evidence.steps.push('With no account, Overview showed Claude Code: 14,950 tokens and one add action.');
  const executable = join(fixture.root, 'synthetic-provider.py');
  await copyFile(join(repository, 'crates/openusage-codex/tests/fixtures/synthetic-collection-provider.py'), executable);
  await chmod(executable, 0o700);
  await driver.navigate('settings', 'connection'); await driver.click('[data-provider-settings]'); await driver.click('[data-provider-manual]');
  await driver.type('#provider-executable', executable); await driver.click('.provider-inspection-form button[type=submit]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("#provider-executable-approved")&&!document.querySelector("#provider-executable-approved").disabled);'), 'synthetic provider review');
  await driver.click('#provider-executable-approved'); await driver.click('.provider-approval-form button[type=submit]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector(".provider-approval-result"));'), 'synthetic provider approval');
  await driver.navigate('overview'); await driver.openScene('days', 'Bars');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-local-overview] [data-local-tool-total]"));'), 'saved local value before account creation');
  const profile = await driver.addCodexAccount('Account A');
  assert.equal((await call('list_profiles')).activeProfiles, 1);
  assert.equal(profile.connectionState, 'authentication_required');
  await driver.navigate('accounts');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-account-row]"));'), 'the signed-out account');
  await driver.navigate('overview');
  await driver.openScene('days', 'Bars');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-local-overview] [data-local-tool-total]"));'), 'local value beside the signed-out account');
  assert.deepEqual(await driver.execute('return [...document.querySelectorAll("[data-local-overview] [data-local-tool-total]")].map(n=>n.getAttribute("aria-label"));'), ['Claude Code: 14,950 tokens']);
  assert.match(await driver.execute('return document.querySelector("[data-local-overview] .local-tool-context").textContent;'), /Estimated \$0\.11Incomplete/);
  assert.match(await driver.execute('return document.querySelector("[data-overview-strip=left]").textContent;'), /Not available/);
  await driver.execute('scrollTo(0,0);return true;'); await driver.screenshot(join(output, 'first-account-local-value.png'));
  await driver.click('[data-local-overview] [data-local-tool-total]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-detail-panel][open]"));'), 'local value detail panel');
  const details = await driver.execute('return document.querySelector("[data-detail-panel][open]").textContent;');
  assert.match(details, /Total14,950/);
  assert.match(details, /Estimated value\$0\.11 at public API prices, not money paid\. Some models have no price\./);
  assert.match(details, /Local logs on this device, read by ccusage 20\.0\.48/);
  await driver.screenshot(join(output, 'local-value-details.png'));
  await driver.closeDetail();
  evidence.steps.push('Adding the first signed-out provider profile preserved the 14,950 local tokens, the incomplete $0.11 API-price estimate, and exact local details. Provider capacity stayed Not available.');
  // The same scan saved the Claude Code sessions, and no reasoning count (SC-021). Folder access gives no project (OU-PROJ-001, SC-060).
  const usage = await call('load_local_usage', { days: 30, period: 'day' });
  assert.deepEqual(usage.sessions.map(s => [s.tool, s.key, s.project, s.startUtc, s.endUtc, s.totalTokens, s.reasoningTokens]), [
    ['claude', '33333333-cccc-4ccc-8ccc-333333333333', null, `${newer}T13:00:00.000Z`, `${newer}T13:00:00.000Z`, '150', null],
    ['claude', '11111111-aaaa-4aaa-8aaa-111111111111', null, `${older}T09:00:00.000Z`, `${newer}T11:00:00.000Z`, '14800', null],
  ]);
  assert.deepEqual(usage.projects, []);
  evidence.steps.push('The scan saved two Claude Code sessions, 14,950 tokens in all, and no project name.');
  // The same scan saved the Claude Code hours, and Codex reports none (SC-021).
  const hourly = await call('load_local_usage', { days: 7, period: 'hour' });
  assert.deepEqual(hourly.hours.map(h => [h.startUtc, h.tool, h.totalTokens]), [
    [`${older}T09:00:00.000Z`, 'claude', '12500'], [`${newer}T11:00:00.000Z`, 'claude', '2300'], [`${newer}T13:00:00.000Z`, 'claude', '150'],
  ]);
  assert.deepEqual(hourly.hourTools, ['claude']);
  evidence.steps.push('The hourly view held three Claude Code hours with 12,500, 2,300 and 150 tokens.');
  await close();
  const saved = await oracle('after first launch');
  assert.deepEqual(saved.sources.map(s => [s.tool, s.consent]).sort(), [['claude', 'granted']]);
  assert.ok(saved.sources.find(s => s.tool === 'claude').zone, 'The first scan pins the zone.');
  assert.deepEqual(saved.days.map(d => [d.date, d.tool, d.model, d.total]), [
    [older, 'claude', 'claude-sonnet-4-5-20250929', '12500'],
    [newer, 'claude', 'claude-opus-4-1-20250805', '2300'],
    [newer, 'claude', 'totally-unknown-model-x', '150'],
  ]);
  assert.deepEqual(saved.days.map(d => d.value), ['31650', '76875', null], 'API-price estimates ignore stored charges, and an unknown model stays unavailable (OU-LOG-013, OU-LOG-014).');
  evidence.steps.push('Saved API-price estimates stayed 31,650 and 76,875 USD millionths. The unknown model kept no estimate.');
  assert.ok(saved.days.every(d => d.coverage === 'complete' && d.scanner === '20.0.48'));
  assert.equal(saved.differences, 0);

  await open();
  const cached = await scanned('');
  assert.equal(cached.scan.lastScanAtUtc, first.scan.lastScanAtUtc, 'Unchanged logs retain the original observation after restart.');
  evidence.steps.push('The restart reused the original observation time without a consent prompt.');
  assert.equal((await call('scan_local_logs')).scan.state, 'running');
  const second = await scanned(first.scan.lastScanAtUtc);
  evidence.steps.push(`The manual scan finished at ${second.scan.lastScanAtUtc}.`);
  await close();
  const again = await oracle('after restart and second scan');
  assert.deepEqual(again, saved, 'The same logs give the same totals (OU-LOG-012).');
  assert.deepEqual(await treeHashes(logs), logsBefore, 'The scan leaves the synthetic logs unchanged.');

  // A saved root that now resolves elsewhere must fail without replacing saved usage.
  const selected = join(logs, '.claude'), retained = join(fixture.root, 'consented-claude'), unselected = join(fixture.root, 'unselected-claude');
  const selectedBefore = await treeHashes(selected);
  await rename(selected, retained);
  await cp(retained, unselected, { recursive: true });
  const unselectedBefore = await treeHashes(unselected);
  await symlink(unselected, selected, 'dir');
  await open();
  await waitFor(async () => (await call('load_local_logs')).scan.state === 'failed', 'the replaced root to fail safely', 30000);
  assert.equal((await call('bootstrap')).storage, 'ready');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-scene=days]"));'), 'the Overview views', 30000);
  await driver.openScene('days', 'Bars');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-local-overview] [data-local-tool-total]"));'), 'saved local value after a refused root');
  assert.deepEqual(await driver.execute('return [...document.querySelectorAll("[data-local-overview] [data-local-tool-total]")].map(n=>n.getAttribute("aria-label"));'), ['Claude Code: 14,950 tokens']);
  await close();
  assert.deepEqual(await oracle('after refusing a replaced root'), saved);
  assert.deepEqual(await treeHashes(retained), selectedBefore);
  assert.deepEqual(await treeHashes(unselected), unselectedBefore);
  assert.equal(await readlink(selected), unselected);
  evidence.steps.push('A saved root replaced with a link to an unselected folder failed. The workspace stayed ready, the saved usage stayed unchanged, and both synthetic folders stayed unchanged.');

  // Connection suggestions use saved consent, not a tool or model as account identity.
  // Codex logs appear after the first launch. The launch scan reads them by default, and Settings turns them off (OU-LOG-001, OU-LOG-002).
  await rm(selected); await rename(retained, selected);
  await cp(join(repository, 'crates/openusage-locallogs/tests/fixtures/codex'), join(logs, '.codex'), { recursive: true });
  const logsWithCodex = await treeHashes(logs);
  const both = [{ tool: 'claude', detected: true, granted: true }, { tool: 'codex', detected: true, granted: true }];
  await open();
  const withCodex = await scanned('', both);
  // Each detected tool with a supported connection is suggested (OU-ACCT-021, OU-ACCT-022).
  assert.deepEqual(withCodex.connections?.map(hint => hint.connection), ['claude', 'codex']);
  await driver.openScene('days', 'Bars');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-local-overview] [data-local-tool-total]"));'), 'retained local usage');
  await driver.click('[data-local-overview] [data-local-tool-total]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-detail-panel][open]"));'), 'connection details');
  assert.match(await driver.execute('return document.querySelector("[data-detail-panel][open]").textContent;'), /Quota connectionAnthropic/);
  await driver.closeDetail();
  await driver.navigate('settings', 'tools');
  await waitFor(() => driver.execute('return document.querySelector(".local-log-settings #local-log-codex")?.getAttribute("aria-checked")==="true";'), 'Codex on by default in Settings');
  await driver.navigate('overview');
  await waitFor(() => driver.execute('return document.querySelector("[data-connection-suggestion=claude]")?.textContent.trim()==="Connect Anthropic";'), 'one explicit connection action');
  assert.equal(await driver.execute('return document.querySelectorAll("[data-overview-add-account]").length;'), 1);
  const profilesBeforeSuggestion = await call('list_profiles');
  await driver.click('[data-connection-suggestion=claude]');
  await waitFor(() => driver.execute('return document.querySelector("nav[aria-label=Main] [data-workspace-nav=accounts]")?.getAttribute("aria-current")==="page" && Boolean(document.querySelector("[data-workspace-view=accounts]:not([hidden]) .accounts-section"));'), 'accounts view opened from suggestion');
  await waitFor(() => driver.execute('const n=document.querySelector("#profile-provider");return Boolean(n?.getClientRects().length)&&n.value==="claude";'), 'provider form with the suggested tool');
  assert.deepEqual(await call('list_profiles'), profilesBeforeSuggestion, 'A suggestion does not create, sign in, or associate a profile.');
  assert.equal((await call('list_profiles')).profiles[0].connectionState, 'authentication_required');
  await driver.screenshot(join(output, 'connection-suggestion.png'));
  await driver.navigate('settings', 'tools');
  await activate('.local-log-settings #local-log-codex', '\ue00d');
  await driver.click('.local-log-settings button:not([role=checkbox])');
  try {
    await waitFor(async () => (await call('load_local_logs')).connections?.map(hint => hint.connection).join() === 'claude', 'withdrawn Codex suggestion');
  } catch (error) {
    // Say what the app holds when the saved choice never shows, so a CI failure explains itself without dumping huge payloads.
    const bound = (value, limit = 512) => {
      const text = JSON.stringify(value) ?? String(value);
      return text.length <= limit ? text : `${text.slice(0, limit)}…(+${text.length - limit} chars)`;
    };
    const view = await call('load_local_logs');
    const page = await driver.execute('const s=document.querySelector(".local-log-settings");return {status:s?.querySelector("[role=status]")?.textContent??null,alert:s?.querySelector("[role=alert]")?.textContent??null,codex:s?.querySelector("#local-log-codex")?.getAttribute("aria-checked")??null,save:s?.querySelector("button:not([role=checkbox])")?.textContent??null};');
    throw new Error(`${error.message}. tools=${bound(view.tools)} scan=${bound(view.scan)} page=${bound(page)}`);
  }
  await driver.navigate('overview');
  assert.deepEqual(await driver.execute('return [...document.querySelectorAll("[data-connection-suggestion]")].map(n=>n.dataset.connectionSuggestion);'), ['claude']);
  assert.deepEqual(await call('list_profiles'), profilesBeforeSuggestion);
  await close();
  // Detection alone does not change a saved choice, so a restart and a new scan keep Codex off.
  await open();
  const off = await scanned('', [{ tool: 'claude', detected: true, granted: true }, { tool: 'codex', detected: true, granted: false }]);
  assert.deepEqual(off.connections?.map(hint => hint.connection), ['claude']);
  await close();
  assert.deepEqual(await treeHashes(logs), logsWithCodex);
  evidence.steps.push('The launch scan read Codex logs that appeared after the first launch, and Settings showed Codex on. Both tools were suggested. Overview offered one Connect Anthropic action, which opened the provider form without changing profiles or signing in. Turning Codex off in Settings withdrew its suggestion, and a restart and a new scan kept Codex off. Synthetic logs stayed unchanged.');
  assert.equal(await hash(application), evidence.applicationSha256);
  evidence.result = 'passed';
} catch (error) { evidence.error = error.stack ?? String(error); process.exitCode = 1; }
finally {
  try { await driver?.stop(); } finally {
    stopGroup(fixture?.bus, 'SIGKILL'); if (fixture) await rm(fixture.root, { recursive: true, force: true });
    evidence.finishedAt = new Date().toISOString();
    await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
    console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`);
    // The evidence folder stays on the runner, so the log must carry the reason.
    if (evidence.error) console.error(evidence.error);
  }
}
