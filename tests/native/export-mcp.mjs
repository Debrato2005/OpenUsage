// Slice 6c native acceptance journeys (AT-31, AT-42, AT-73, AT-94, AT-142, AT-148, OU-PORT-002,
// OU-UI-011, OU-DATA-016, OU-DATA-022, OU-DATA-027, OU-CRYPT-009, OU-CRYPT-014, OU-SEC-012,
// OU-SEC-018, OU-PROJ-003, OU-LOG-009, OU-SRC-007, OU-CLI-001..008, SC-048, SC-050, SC-056).
//
// Drives the real built `openusage-desktop` (`native-test`) and the real built `openusage` CLI
// (`native-test`) together on private encrypted workspaces with synthetic accounts, synthetic HTTP
// balance providers, synthetic Claude Code logs scanned by the pinned `ccusage`, and a private
// Secret Service:
// 1. export-multi-provider-and-local-usage:
//    - Multi-provider `export_saved_readings` (CSV & JSON) includes exact OpenRouter/DeepSeek
//      balance entries alongside Codex quota & empty accounts, redacts by default, and never
//      leaks API keys, prompt text, project names, paths, or `@local.invalid` sentinels.
//    - Desktop `export_local_usage` (CSV & JSON) supports preview without writing, refuses
//      unconfirmed saves and path traversal, enforces explicit overwrite confirmation (`export_file_exists`
//      then `overwrite: true`), refuses symlinks, preserves measured zero vs missing null, and omits
//      consented project names and prompt text.
//    - CLI `openusage export` agrees with desktop exports while the app runs and after it closes,
//      triggering zero provider reads and leaving database/WAL bytes untouched.
// 2. mcp-desktop-grants-live-revocation-and-restore:
//    - Starts disabled (`load_mcp_settings`), refuses unconfirmed/invalid desktop grants, and runs
//      ONE long-lived `openusage mcp` stdio server (`PATH=/nonexistent`, 0 network listeners).
//    - Desktop `save_mcp_settings` enables an account/field subset + advisory budget threshold
//      (exceeded budget warns with `advisoryOnly: true` without blocking/rerouting), excludes
//      ungranted accounts with identical generic errors for excluded/raw-UUID/unknown identifiers,
//      refuses write/control methods, leaks zero private canaries (UUIDs, labels, emails, projects,
//      paths), narrows fields live, persists across restart, drops grants immediately on
//      `apply_restore` (OU-DATA-027), denies immediately on DB/keyring lock, revokes live without
//      restarting the client, and cleanly wipes on `delete_all_local_data`.
//
// Synthetic data in private temporary homes only. No network, no sleeps, no real credentials.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { loadFixtures, startFakeProviders } from '../contract/adapters/fake-server.mjs';
import { startSecretService, stopSecretService } from './secret-service.mjs';
import { journey, read, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const BOOT = Date.parse('2026-12-19T01:00:00Z');
const MIN = 60_000;
const SPAN = 240;
const RESET = 150 * MIN;
const id = n => '62000000-0000-4000-8000-' + String(n).padStart(12, '0');
const isoAt = ms => new Date(BOOT + ms).toISOString();
const cliPath = resolve(process.env.OPENUSAGE_NATIVE_CLI ?? join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'));
const fixtures = await loadFixtures();
const BACKUP_PASSWORD = 'OpenUsage synthetic slice6c backup password 2026';
const PROMPT_CANARY = 'PROMPT_CANARY_6C_NEVER_EXPORT_OR_MCP';
const PROJECT_CANARY = 'SecretProjCanary6c';
const LOCAL_USAGE_COLUMNS = [
  'tool',
  'scope_id',
  'scope_kind',
  'local_date',
  'time_zone',
  'metric',
  'value',
  'unit',
  'observed_at_utc',
  'source',
  'source_level',
  'coverage',
  'status',
  'inclusion_rule',
];

const pin = JSON.parse(await readFile('packaging/ccusage-build.json', 'utf8')).executables['x86_64-unknown-linux-gnu'];
assert.equal(createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'), pin.sha256);

const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');

async function workspaceFiles(database) {
  const dir = dirname(database);
  const out = {};
  for (const name of (await readdir(dir)).sort()) {
    if (name.endsWith('-shm')) continue;
    try { out[name] = await hash(join(dir, name)); }
    catch (error) { if (error.code !== 'EISDIR') throw error; out[name] = 'dir'; }
  }
  return out;
}

function cliEnv(f, clockIso) {
  return {
    HOME: f.root,
    PATH: '/nonexistent',
    TZ: 'UTC',
    LC_ALL: 'C.UTF-8',
    XDG_DATA_HOME: f.dirs.data,
    XDG_CONFIG_HOME: f.dirs.config,
    XDG_CACHE_HOME: f.dirs.cache,
    XDG_RUNTIME_DIR: f.dirs.runtime,
    ...(f.environment.DBUS_SESSION_BUS_ADDRESS ? { DBUS_SESSION_BUS_ADDRESS: f.environment.DBUS_SESSION_BUS_ADDRESS } : {}),
    OPENUSAGE_NATIVE_CLOCK: clockIso,
  };
}

function runCli(f, clockIso, args) {
  return execFileSync(cliPath, args, { env: cliEnv(f, clockIso), encoding: 'utf8', timeout: 30000 });
}

function parseCsvWithHeader(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field); field = ''; rows.push(row); row = [];
    } else if (ch === '\n') {
      row.push(field); field = ''; rows.push(row); row = [];
    } else {
      field += ch;
    }
  }
  assert.equal(inQuotes, false, 'unterminated CSV quote');
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return {
    header,
    rows: body.map(cells => {
      assert.equal(cells.length, header.length, 'CSV column count');
      return Object.fromEntries(header.map((h, i) => [h, cells[i]]));
    }),
  };
}

function parseCsv(text) {
  return parseCsvWithHeader(text).rows;
}

async function assertPrivateFile(path) {
  const meta = await lstat(path);
  assert.equal(meta.isSymbolicLink(), false, `${path} must not be a symlink`);
  assert.equal(meta.isFile(), true, `${path} must be a regular file`);
  assert.equal(meta.mode & 0o777, 0o600, `${path} must have mode 0600`);
  assert.equal(meta.nlink, 1, `${path} must have 1 hard link`);
}

async function assertNoPending(dir) {
  let names = [];
  try { names = await readdir(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  assert.equal(names.some(n => n.endsWith('.pending') || n.endsWith('.tmp')), false, `leftover temp in ${dir}: ${names}`);
}

async function assertNoNetworkListener(pid) {
  const inodes = new Set();
  for (const name of await readdir(`/proc/${pid}/fd`)) {
    try {
      const target = await readlink(`/proc/${pid}/fd/${name}`);
      const m = target.match(/^socket:\[(\d+)\]$/);
      if (m) inodes.add(m[1]);
    } catch {}
  }
  if (inodes.size === 0) return;
  for (const table of ['/proc/net/tcp', '/proc/net/tcp6', '/proc/net/udp', '/proc/net/udp6']) {
    let text = '';
    try { text = await readFile(table, 'utf8'); } catch { continue; }
    for (const line of text.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols[9] && inodes.has(cols[9])) {
        assert.fail(`OU-PORT-002 violation: openusage mcp holds socket in ${table}: ${line}`);
      }
    }
  }
  try {
    const unixText = await readFile('/proc/net/unix', 'utf8');
    for (const line of unixText.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols[6] && inodes.has(cols[6]) && cols[3] === '00010000') {
        assert.fail(`OU-PORT-002 violation: openusage mcp holds listening Unix socket: ${line}`);
      }
    }
  } catch {}
}

class McpSession {
  constructor(f, clockIso) {
    this.child = spawn(cliPath, ['mcp'], { env: cliEnv(f, clockIso), stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.lines = [];
    this.waiters = [];
    this.stderr = '';
    this.exited = new Promise(resolveExit => this.child.once('exit', (code, signal) => resolveExit({ code, signal })));
    this.child.stdout.setEncoding('utf8').on('data', chunk => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        if (this.waiters.length) this.waiters.shift().resolve(line);
        else this.lines.push(line);
      }
    });
    this.child.stderr.setEncoding('utf8').on('data', chunk => { this.stderr += chunk; });
    this.child.once('exit', () => {
      while (this.waiters.length) this.waiters.shift().reject(new Error(`openusage mcp exited early: ${this.stderr}`));
    });
  }

  async nextLine() {
    if (this.lines.length) return this.lines.shift();
    return new Promise((resolveLine, rejectLine) => {
      const timer = setTimeout(() => rejectLine(new Error(`Timed out waiting for openusage mcp response (stderr=${this.stderr})`)), 15000);
      this.waiters.push({
        resolve: v => { clearTimeout(timer); resolveLine(v); },
        reject: e => { clearTimeout(timer); rejectLine(e); },
      });
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async request(idNum, method, params = {}) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: idNum, method, params }) + '\n');
    const raw = await this.nextLine();
    return JSON.parse(raw);
  }

  async close() {
    this.child.stdin.end();
    const res = await this.exited;
    return { ...res, stderr: this.stderr };
  }

  kill() {
    try { this.child.kill('SIGKILL'); } catch {}
  }
}

async function prepareWithLogsAndKeyring(f) {
  f.environment.OPENUSAGE_PRIVATE_KEYRING_FIXTURE = dirname(f.root);
  await startSecretService(f);
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  const dir = join(f.root, 'logs/.claude/projects/-home-synth-secret-proj');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Include a user prompt canary and assistant response with exact token counts (AT-73, OU-PROJ-003).
  const userLine = JSON.stringify({
    type: 'user',
    timestamp: '2026-12-19T01:04:00.000Z',
    cwd: '/home/synth/secret-proj',
    sessionId: 'sess-6c-1',
    message: { role: 'user', content: PROMPT_CANARY },
  });
  const assistantLine = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-19T01:05:00.000Z',
    cwd: '/home/synth/secret-proj',
    sessionId: 'sess-6c-1',
    requestId: 'req-6c-1',
    version: '2.0.0',
    message: {
      role: 'assistant',
      id: 'msg-6c-1',
      model: 'claude-sonnet-4-5-20250929',
      usage: { input_tokens: 1000, output_tokens: 250, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  });
  await writeFile(join(dir, 'sess-6c-1.jsonl'), `${userLine}\n${assistantLine}\n`, { mode: 0o600 });
}

async function waitScanIdle(driver) {
  await waitFor(async () => {
    const { scan } = await read(driver, 'load_local_logs');
    assert.notEqual(scan.state, 'failed');
    return scan.state === 'idle' && Boolean(scan.lastScanAtUtc);
  }, 'local log scan idle', 45000);
}

// 1. Local CSV & JSON export across multi-provider balances, quota, missing readings, and local usage.
await journey('export-multi-provider-and-local-usage', async (driver, _restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await waitScanIdle(driver);
    // Enable Claude project attribution and rename project to prove hidden/consented project names
    // NEVER leak into readings export or local-usage export (OU-PROJ-003, OU-UI-011).
    await read(driver, 'save_project_switch', { tool: 'claude', on: true });
    await read(driver, 'scan_local_logs', {});
    await waitScanIdle(driver);
    const projects = await read(driver, 'load_projects', { since: '2026-12-19', until: '2026-12-19' });
    const detected = projects.projects.find(p => p.id !== null);
    assert.ok(detected, 'detected Claude project after consent');
    await read(driver, 'rename_project', { id: detected.id, alias: PROJECT_CANARY });

    // Virtual-clock Codex account FIRST (because `setup` resets monitoring state),
    // then synthetic HTTP balance providers (OpenRouter + DeepSeek with canary scenario) + empty account.
    const codexEmail = 'export-codex-6c@example.invalid';
    await step(driver, 'setup', {
      accounts: [
        { id: id(1), label: 'Export Codex', provider: 'codex', plan: 'Pro', durationMs: 1000, windowMins: SPAN, resetAtMs: RESET, usedPercent: 60, email: codexEmail },
      ],
    });
    await step(driver, 'adapters', { origin: server.origin });
    server.use('openrouter', 'canary');
    server.use('deepseek', 'canary');

    const keyFor = name => `ou-syn-6c-${name}`;
    const openrouterKey = keyFor('openrouter-export');
    const deepseekKey = keyFor('deepseek-export');
    const orCreated = await read(driver, 'create_profile', { provider: 'openrouter', label: 'Export OpenRouter', apiKey: openrouterKey });
    const orId = orCreated.profiles.find(p => p.label === 'Export OpenRouter').id;
    const dsCreated = await read(driver, 'create_profile', { provider: 'deepseek', label: 'Export DeepSeek', apiKey: deepseekKey });
    const dsId = dsCreated.profiles.find(p => p.label === 'Export DeepSeek').id;
    const emptyCreated = await read(driver, 'create_profile', { label: 'Export Empty' });
    const emptyId = emptyCreated.profiles.find(p => p.label === 'Export Empty').id;

    // Advance virtual clock so all providers complete at least one accepted reading.
    await step(driver, 'settle');
    const state = await step(driver, 'advance', { ms: 6 * MIN });
    await step(driver, 'settle');

    const orBal = await read(driver, 'load_profile_balance', { profileId: orId });
    const dsBal = await read(driver, 'load_profile_balance', { profileId: dsId });
    assert.ok(orBal?.entries?.some(e => e.unit === 'USD' && e.amount === '19.75'), `OpenRouter balance: ${JSON.stringify(orBal)}`);
    assert.ok(dsBal?.entries?.some(e => e.unit === 'USD' && e.amount === '50.00'), `DeepSeek balance: ${JSON.stringify(dsBal)}`);
    const codexQuota = await read(driver, 'load_profile_quota', { profileId: id(1) });
    assert.equal(codexQuota.limits[0].primary.usedPercent, 60);

    const reqCountBeforeExports = server.requests.length;
    const eventsBeforeExports = state.events.length;
    const exportDir = join(f.dirs.downloads, 'OpenUsage');

    // (a) Desktop `export_saved_readings` CSV & JSON with multi-provider balances + quota + empty.
    const profileIds = [id(1), orId, dsId, emptyId];
    const rJsonReceipt = await read(driver, 'export_saved_readings', {
      profileIds, format: 'json', includeIdentifiers: false, confirmed: true,
    });
    const rCsvReceipt = await read(driver, 'export_saved_readings', {
      profileIds, format: 'csv', includeIdentifiers: false, confirmed: true,
    });
    const rJsonPath = join(rJsonReceipt.directory, rJsonReceipt.fileName);
    const rCsvPath = join(rCsvReceipt.directory, rCsvReceipt.fileName);
    await assertPrivateFile(rJsonPath);
    await assertPrivateFile(rCsvPath);
    await assertNoPending(exportDir);

    const rJsonText = await readFile(rJsonPath, 'utf8');
    const rCsvText = await readFile(rCsvPath, 'utf8');
    const rDoc = JSON.parse(rJsonText);
    assert.equal(rDoc.schemaVersion, 2);
    assert.equal(rDoc.selection.profileCount, 4);
    assert.equal(rDoc.selection.identifiersIncluded, false);
    assert.deepEqual(
      parseCsv(rCsvText),
      rDoc.records.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v ?? '']))),
      'desktop readings CSV and JSON must match row-for-row',
    );
    assert.ok(rDoc.records.some(r => r.record_kind === 'balance' && r.unit === 'USD' && r.value === '19.75' && r.source_method === 'openrouter/balance' && r.status === 'available'));
    assert.ok(rDoc.records.some(r => r.record_kind === 'balance' && r.unit === 'USD' && r.value === '50.00' && r.source_method === 'deepseek/balance' && r.status === 'available'));
    assert.ok(rDoc.records.some(r => r.record_kind === 'quota_window' && r.metric === 'used_percent' && r.value === '60'));
    assert.ok(rDoc.records.some(r => r.profile === 'profile-4' && r.record_kind === 'quota_summary' && r.value === null && r.status === 'unavailable'));

    for (const secret of [
      openrouterKey, deepseekKey, codexEmail, ...profileIds,
      'Export Codex', 'Export OpenRouter', 'Export DeepSeek', 'Export Empty',
      PROJECT_CANARY, PROMPT_CANARY, 'canary.person.3b@example.com', 'ou3b-canary-token-5f1e9c',
      'OU3B CANARY PROMPT', 'ou3b_canary_code', f.root,
    ]) {
      assert.equal(rJsonText.includes(secret), false, `readings JSON leaked ${secret}`);
      assert.equal(rCsvText.includes(secret), false, `readings CSV leaked ${secret}`);
    }

    // (b) Desktop `export_local_usage`: preview, refusal, named CSV/JSON save, overwrite confirmation, symlink refusal.
    const preview = await read(driver, 'export_local_usage', {
      format: 'json', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.json', previewOnly: true, confirmed: false,
    });
    assert.equal(preview.preview, true);
    assert.equal(preview.directory, exportDir);
    assert.equal(preview.fileName, 'local-usage-6c.json');
    assert.equal(preview.fileExists, false);
    assert.equal(preview.format, 'json');
    assert.deepEqual(preview.period, { since: '2026-12-19', until: '2026-12-19' });
    assert.deepEqual(preview.fields, LOCAL_USAGE_COLUMNS);
    assert.ok(preview.rowCount > 0);
    assert.equal(preview.redactions.projectNamesIncluded, false);
    assert.equal(preview.redactions.pathsIncluded, false);
    assert.equal(preview.redactions.secretsIncluded, false);
    assert.equal(preview.unencryptedWarning, true);
    await assert.rejects(lstat(join(exportDir, 'local-usage-6c.json')), { code: 'ENOENT' });

    for (const bad of [
      { format: 'json', fileName: 'local-usage-6c.json', confirmed: false },
      { format: 'json', fileName: '../escape.json', confirmed: true },
      { format: 'json', fileName: '/tmp/abs.json', confirmed: true },
      { format: 'csv', fileName: 'wrong-ext.json', confirmed: true },
    ]) {
      const res = await driver.invoke('export_local_usage', bad);
      assert.equal(res.ok, false, `bad export_local_usage should fail: ${JSON.stringify(bad)}`);
    }

    const lJsonReceipt = await read(driver, 'export_local_usage', {
      format: 'json', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.json', confirmed: true,
    });
    const lCsvReceipt = await read(driver, 'export_local_usage', {
      format: 'csv', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.csv', confirmed: true,
    });
    const lJsonPath = join(lJsonReceipt.directory, lJsonReceipt.fileName);
    const lCsvPath = join(lCsvReceipt.directory, lCsvReceipt.fileName);
    await assertPrivateFile(lJsonPath);
    await assertPrivateFile(lCsvPath);
    await assertNoPending(exportDir);

    const lJsonText = await readFile(lJsonPath, 'utf8');
    const lCsvText = await readFile(lCsvPath, 'utf8');
    const lDoc = JSON.parse(lJsonText);
    assert.equal(lDoc.schemaVersion, 2);
    assert.equal(lDoc.kind, 'local_usage');
    assert.equal(lDoc.selection.projectNamesIncluded, false);
    const lCsv = parseCsvWithHeader(lCsvText);
    assert.deepEqual(
      lCsv.header,
      LOCAL_USAGE_COLUMNS,
      'desktop local_usage CSV header must match exact 14-column order',
    );
    const sortedLocalCols = [...LOCAL_USAGE_COLUMNS].sort();
    for (const [idx, rec] of lDoc.records.entries()) {
      assert.deepEqual(
        Object.keys(rec).sort(),
        sortedLocalCols,
        `desktop local_usage JSON record[${idx}] keys must match exact 14-column schema`,
      );
    }
    assert.deepEqual(
      lCsv.rows,
      lDoc.records.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v ?? '']))),
      'desktop local_usage CSV and JSON must match row-for-row',
    );
    assert.ok(
      lDoc.records
        .filter(r => r.scope_kind !== 'legacy')
        .every(r => typeof r.observed_at_utc === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.observed_at_utc)),
      'non-legacy desktop local_usage rows must carry non-null UTC observed_at_utc',
    );
    const claudeTotal = lDoc.records.find(
      r => r.tool === 'claude' && r.scope_kind === 'legacy' && r.local_date === '2026-12-19' && r.metric === 'total_tokens',
    );
    assert.ok(claudeTotal, `missing Claude 2026-12-19 total_tokens row: ${JSON.stringify(lDoc.records)}`);
    assert.ok(typeof claudeTotal.scope_id === 'string' && claudeTotal.scope_id.length > 0);
    assert.equal(claudeTotal.time_zone, 'UTC');
    assert.equal(claudeTotal.value, '1250');
    assert.equal(claudeTotal.unit, 'tokens');
    assert.equal(claudeTotal.observed_at_utc, null);
    assert.equal(claudeTotal.source, 'ccusage 20.0.48');
    assert.equal(claudeTotal.source_level, 'local_log');
    assert.equal(claudeTotal.coverage, 'complete');
    assert.equal(claudeTotal.status, 'available');
    assert.equal(claudeTotal.inclusion_rule, 'separate_scope_no_aggregation');
    assert.ok(lDoc.records.some(r => r.tool === 'claude' && r.local_date === '2026-12-19' && r.metric === 'cache_read_tokens' && r.value === '0' && r.status === 'available'));
    assert.ok(lDoc.records.some(r => r.tool === 'claude' && r.local_date === '2026-12-19' && r.metric === 'reasoning_tokens' && r.value === null && r.status === 'unavailable'));
    for (const secret of [PROJECT_CANARY, PROMPT_CANARY, openrouterKey, deepseekKey, f.root]) {
      assert.equal(lJsonText.includes(secret), false, `local JSON leaked ${secret}`);
      assert.equal(lCsvText.includes(secret), false, `local CSV leaked ${secret}`);
    }

    // Explicit overwrite confirmation: refused without overwrite=true, succeeds with overwrite=true.
    const existingHash = await hash(lJsonPath);
    const conflict = await driver.invoke('export_local_usage', {
      format: 'json', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.json', confirmed: true,
    });
    assert.deepEqual(conflict, { ok: false, error: 'export_file_exists' });
    assert.equal(await hash(lJsonPath), existingHash);
    await assertNoPending(exportDir);

    const previewExists = await read(driver, 'export_local_usage', {
      format: 'json', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.json', previewOnly: true, confirmed: false,
    });
    assert.equal(previewExists.fileExists, true);

    await read(driver, 'export_local_usage', {
      format: 'json', since: '2026-12-19', until: '2026-12-19', fileName: 'local-usage-6c.json', overwrite: true, confirmed: true,
    });
    await assertPrivateFile(lJsonPath);
    await assertNoPending(exportDir);

    // Symlink target inside Downloads/OpenUsage MUST be refused even with overwrite=true.
    const victim = join(f.root, 'victim.txt');
    await writeFile(victim, 'untouched', { mode: 0o600 });
    await symlink(victim, join(exportDir, 'symlink-target.json'));
    const symRes = await driver.invoke('export_local_usage', {
      format: 'json', fileName: 'symlink-target.json', overwrite: true, confirmed: true,
    });
    assert.equal(symRes.ok, false);
    assert.equal(await readFile(victim, 'utf8'), 'untouched');
    await assertNoPending(exportDir);

    // (c) Zero provider reads triggered by any export.
    const settled = await step(driver, 'settle');
    assert.equal(server.requests.length, reqCountBeforeExports, 'exports must trigger zero HTTP adapter calls');
    assert.equal(settled.events.length, eventsBeforeExports, 'exports must trigger zero virtual-clock collections');

    // (d) Close desktop app: CLI `openusage export` works read-only and agrees with desktop exports.
    const clockIso = isoAt(settled.nowMs);
    await driver.stop();
    const filesBeforeCli = await workspaceFiles(f.database);
    const cliLocalPath = join(f.root, 'cli-local.json');
    const cliReadingsPath = join(f.root, 'cli-readings.json');
    runCli(f, clockIso, ['export', '--format', 'json', '--scope', 'local', '--since', '2026-12-19', '--until', '2026-12-19', '--output', cliLocalPath, '--yes']);
    runCli(f, clockIso, ['export', '--format', 'json', '--scope', 'readings', '--output', cliReadingsPath, '--yes']);
    assert.deepEqual(JSON.parse(await readFile(cliLocalPath, 'utf8')).records, lDoc.records, 'CLI and desktop local usage export records must agree');
    const cliReadings = JSON.parse(await readFile(cliReadingsPath, 'utf8')).records;
    assert.ok(cliReadings.some(r => r.record_kind === 'balance' && r.value === '19.75' && r.unit === 'USD'));
    assert.ok(cliReadings.some(r => r.record_kind === 'balance' && r.value === '50.00' && r.unit === 'USD'));
    assert.deepEqual(await workspaceFiles(f.database), filesBeforeCli, 'CLI export must leave DB and WAL unchanged');
  } finally {
    await server.close();
  }
}, prepareWithLogsAndKeyring);

// 2. Conditional read-only stdio MCP: desktop grants, live revocation, restore clearing, lock & deletion.
await journey('mcp-desktop-grants-live-revocation-and-restore', async (driver, restart, f) => {
  let mcp;
  try {
    await waitScanIdle(driver);
    await read(driver, 'save_project_switch', { tool: 'claude', on: true });
    await read(driver, 'scan_local_logs', {});
    await waitScanIdle(driver);
    const projects = await read(driver, 'load_projects', { since: '2026-12-19', until: '2026-12-19' });
    const detected = projects.projects.find(p => p.id !== null);
    assert.ok(detected);
    await read(driver, 'rename_project', { id: detected.id, alias: PROJECT_CANARY });

    const emailA = 'mcp-alpha-6c@example.invalid';
    const emailB = 'mcp-beta-6c@example.invalid';
    await step(driver, 'setup', {
      accounts: [
        { id: id(1), label: 'MCP Secret Alpha', provider: 'codex', plan: 'Pro', durationMs: 1000, windowMins: SPAN, resetAtMs: RESET, usedPercent: 85, email: emailA },
        { id: id(2), label: 'MCP Excluded Beta', provider: 'claude', plan: 'Pro', durationMs: 1000, windowMins: SPAN, resetAtMs: RESET, usedPercent: 25, email: emailB },
      ],
    });
    const emptyCreated = await read(driver, 'create_profile', { label: 'MCP Empty Gamma' });
    const emptyId = emptyCreated.profiles.find(p => p.label === 'MCP Empty Gamma').id;

    const state = await step(driver, 'advance', { ms: 6 * MIN });
    await step(driver, 'settle');
    const clockIso = isoAt(state.nowMs);
    const desktopAlpha = await read(driver, 'load_profile_quota', { profileId: id(1) });
    assert.equal(desktopAlpha.limits[0].primary.usedPercent, 85);

    // 1. Starts disabled by default (OU-LOG-009, OU-PORT-002).
    const initial = await read(driver, 'load_mcp_settings');
    assert.deepEqual(initial, { enabled: false, accounts: [], fields: [] });

    // Refuses unconfirmed enablement and invalid grants (raw UUID handle, email handle, bad budget, unknown account).
    for (const bad of [
      { enabled: true, accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 75 }], fields: ['status'], confirmed: false },
      { enabled: true, accounts: [{ profileId: id(1), handle: id(1), budgetWarnPercent: 75 }], fields: ['status'], confirmed: true },
      { enabled: true, accounts: [{ profileId: id(1), handle: 'user@host', budgetWarnPercent: 75 }], fields: ['status'], confirmed: true },
      { enabled: true, accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 0 }], fields: ['status'], confirmed: true },
      { enabled: true, accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 101 }], fields: ['status'], confirmed: true },
      { enabled: true, accounts: [{ profileId: '62000000-0000-4000-8000-999999999999', handle: 'ghost', budgetWarnPercent: null }], fields: ['status'], confirmed: true },
      { enabled: true, accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: null }], fields: ['project_names'], confirmed: true },
    ]) {
      const res = await driver.invoke('save_mcp_settings', bad);
      assert.equal(res.ok, false, `invalid save_mcp_settings must fail: ${JSON.stringify(bad)}`);
    }

    // Spawn ONE long-lived `openusage mcp` process while disabled.
    mcp = new McpSession(f, clockIso);
    const initResp = await mcp.request(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'native-slice6c', version: '1.0' },
    });
    assert.equal(initResp.result.serverInfo.name, 'openusage');
    mcp.notify('notifications/initialized');

    const toolsResp = await mcp.request(2, 'tools/list');
    assert.deepEqual(toolsResp.result.tools.map(t => t.name), ['get_usage_status', 'get_account_status']);

    const disabledCall = await mcp.request(3, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(disabledCall.result.isError, true);
    assert.equal(JSON.parse(disabledCall.result.content[0].text).error.code, 'mcp_disabled');
    await assertNoNetworkListener(mcp.child.pid);

    // 2. Enable subset (Alpha with 75% budget + Empty, EXCLUDING Beta) via desktop IPC.
    const eventsBeforeMcp = (await step(driver, 'settle')).events.length;
    const saved = await read(driver, 'save_mcp_settings', {
      enabled: true,
      accounts: [
        { profileId: id(1), handle: 'alpha', budgetWarnPercent: 75 },
        { profileId: emptyId, handle: 'empty', budgetWarnPercent: 50 },
      ],
      fields: ['status', 'quota_windows', 'observation_times', 'source_states', 'budget_thresholds'],
      confirmed: true,
    });
    assert.equal(saved.enabled, true);
    assert.equal(saved.accounts.length, 2);

    // Same running MCP process immediately serves approved subset only.
    const statusCall = await mcp.request(4, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(statusCall.result.isError, false, JSON.stringify(statusCall));
    const statusRaw = JSON.stringify(statusCall);
    for (const canary of [
      id(1), id(2), emptyId, 'MCP Secret Alpha', 'MCP Excluded Beta', 'MCP Empty Gamma',
      emailA, emailB, PROJECT_CANARY, PROMPT_CANARY, f.root,
    ]) {
      assert.equal(statusRaw.includes(canary), false, `MCP leaked ${canary}`);
    }
    const statusBody = JSON.parse(statusCall.result.content[0].text);
    assert.deepEqual(statusBody.accounts.map(a => a.account), ['alpha', 'empty']);
    const alpha = statusBody.accounts[0];
    assert.equal(alpha.provider, 'codex');
    assert.equal(alpha.observedAtUtc, desktopAlpha.observedAtUtc);
    assert.equal(alpha.quotaWindows[0].usedPercent, desktopAlpha.limits[0].primary.usedPercent);
    assert.equal(alpha.quotaWindows[0].remainingPercent, desktopAlpha.limits[0].primary.derivedRemainingPercent);
    assert.equal(alpha.budgetThresholds.warnAtUsedPercent, 75);
    assert.equal(alpha.budgetThresholds.warningTriggered, true);
    assert.equal(alpha.budgetThresholds.advisoryOnly, true);
    assert.equal(statusBody.accounts[1].quotaState, 'not_available');
    assert.equal(statusBody.accounts[1].observedAtUtc, null);
    assert.equal(statusBody.accounts[1].budgetThresholds.warningTriggered, null);

    // 3. Excluded account, raw UUIDs, and unknown handle return identical generic error; write/control refused.
    const deniedReplies = [];
    for (const [idx, candidate] of [id(2), id(1), 'beta', 'unknown-999'].entries()) {
      const r = await mcp.request(10 + idx, 'tools/call', { name: 'get_account_status', arguments: { account: candidate } });
      assert.equal(r.result.isError, true);
      const txt = r.result.content[0].text;
      assert.equal(JSON.parse(txt).error.code, 'account_not_authorized');
      assert.equal(txt.includes('alpha'), false);
      deniedReplies.push(txt);
    }
    assert.ok(deniedReplies.every(t => t === deniedReplies[0]), 'excluded and unknown accounts must match identically');

    const badMethod = await mcp.request(20, 'account/switch', { account: 'alpha' });
    assert.equal(badMethod.error.code, -32601);
    const badTool = await mcp.request(21, 'tools/call', { name: 'refresh_now', arguments: {} });
    assert.equal(badTool.error.code, -32602);

    // 4. Live field narrowing & live revocation WITHOUT restarting `openusage mcp`.
    await read(driver, 'save_mcp_settings', {
      enabled: true,
      accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 75 }],
      fields: ['status'],
      confirmed: true,
    });
    const narrowCall = await mcp.request(30, 'tools/call', { name: 'get_usage_status', arguments: {} });
    const narrowBody = JSON.parse(narrowCall.result.content[0].text);
    assert.equal(narrowBody.observedAtUtc, undefined);
    assert.equal(narrowBody.accounts[0].quotaWindows, undefined);
    assert.equal(narrowBody.accounts[0].budgetThresholds, undefined);

    await read(driver, 'save_mcp_settings', { enabled: false, accounts: [], fields: [], confirmed: true });
    const revokedCall = await mcp.request(31, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(revokedCall.result.isError, true);
    assert.equal(JSON.parse(revokedCall.result.content[0].text).error.code, 'mcp_disabled');

    // 5. Re-enable, verify persistence across desktop restart, zero provider reads, and exclusion from application export.
    await read(driver, 'save_mcp_settings', {
      enabled: true,
      accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 75 }],
      fields: ['status', 'quota_windows', 'observation_times'],
      confirmed: true,
    });
    assert.equal((await step(driver, 'settle')).events.length, eventsBeforeMcp, 'MCP must trigger zero provider reads');

    const appExport = await read(driver, 'export_application_data', { confirmed: true });
    const appExportText = await readFile(join(appExport.directory, appExport.fileName), 'utf8');
    assert.equal(appExportText.includes('mcp-grants'), false);

    // Backup while MCP is enabled, then restart desktop and confirm MCP settings persisted.
    const backup = await read(driver, 'create_backup', { password: BACKUP_PASSWORD });
    driver = await restart();
    const afterRestart = await read(driver, 'load_mcp_settings');
    assert.equal(afterRestart.enabled, true);
    assert.equal(afterRestart.accounts[0].handle, 'alpha');

    // 6. Restore NEVER restores MCP grants (OU-DATA-027) and disables the running MCP client at once!
    const preview = await read(driver, 'prepare_restore_preview', { fileName: backup.fileName, password: BACKUP_PASSWORD });
    await read(driver, 'apply_restore', { previewId: preview.previewId, confirmed: true });
    assert.deepEqual(await read(driver, 'load_mcp_settings'), { enabled: false, accounts: [], fields: [] });
    const afterRestoreCall = await mcp.request(40, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(afterRestoreCall.result.isError, true);
    assert.equal(JSON.parse(afterRestoreCall.result.content[0].text).error.code, 'mcp_disabled');

    // 7. Re-enable, close desktop to prove read-only MCP while app is closed (0 DB/WAL writes)
    // and live DB lock (`locked` without cached data), then restart and prove `delete_all_local_data`
    // cleanly removes `mcp-grants.v1.json` (OU-DATA-025, OU-CLI-002, OU-PORT-002).
    await read(driver, 'save_mcp_settings', {
      enabled: true,
      accounts: [{ profileId: id(1), handle: 'alpha', budgetWarnPercent: 75 }],
      fields: ['status'],
      confirmed: true,
    });
    await driver.stop();
    const filesClosed = await workspaceFiles(f.database);
    const okClosed = await mcp.request(41, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(okClosed.result.isError, false);
    assert.deepEqual(await workspaceFiles(f.database), filesClosed, 'MCP must leave DB and WAL unchanged while app is closed');

    // Database lock via password-key marker immediately returns `locked` (no cached data).
    const lockMarker = join(dirname(f.database), 'database-key.v1');
    await writeFile(lockMarker, 'locked', { mode: 0o600 });
    const lockedCall = await mcp.request(42, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(lockedCall.result.isError, true);
    assert.equal(JSON.parse(lockedCall.result.content[0].text).error.code, 'locked');
    assert.equal(JSON.stringify(lockedCall).includes('alpha'), false);
    await rm(lockMarker);

    // Local deletion must cleanly remove `mcp-grants.v1.json` alongside managed files (OU-DATA-025).
    driver = await restart();
    await read(driver, 'delete_all_local_data', { confirmed: true });
    await assert.rejects(lstat(join(dirname(f.database), 'mcp-grants.v1.json')), { code: 'ENOENT' });
    const afterDeleteCall = await mcp.request(43, 'tools/call', { name: 'get_usage_status', arguments: {} });
    assert.equal(afterDeleteCall.result.isError, true);
    assert.equal(JSON.parse(afterDeleteCall.result.content[0].text).error.code, 'mcp_disabled');

    await assertNoNetworkListener(mcp.child.pid);
    const closed = await mcp.close();
    assert.equal(closed.code, 0, `openusage mcp clean exit: ${JSON.stringify(closed)}`);
    await stopSecretService(f);
  } finally {
    mcp?.kill();
  }
}, prepareWithLogsAndKeyring);
