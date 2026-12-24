// Slice 6a native acceptance journey (AT-147 bar part, AT-151 bar part, OU-PORT-001, OU-PORT-004,
// OU-PORT-006, OU-UI-029, OU-CLI-002, SC-049, SC-064).
//
// Drives the real built `openusage-desktop` (`native-test`) and the real built `openusage` CLI
// (`native-test`) on one private encrypted workspace with virtual time, synthetic accounts and a
// synthetic Claude Code log scanned by the pinned `ccusage`. Proves that Waybar, tmux
// (`openusage statusline`), Plasma panel text / GNOME panel entry (`openusage widget`) and
// `openusage status --json` agree with desktop saved values, timestamps and pace, honor tray
// preferences and independent scoped instances, keep missing values missing, leak no private
// identifiers, trigger zero provider reads, and keep working read-only after the app closes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { journey, read, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const BOOT = Date.parse('2026-12-19T01:00:00Z');
const MIN = 60_000;
const EVERY = 5 * MIN;
const SPAN = 240;
const RESET = 150 * MIN;
const id = n => '61000000-0000-4000-8000-' + String(n).padStart(12, '0');
const fastOutcomes = [48, 50, 52, 54, 56, 58, 60].map(usedPercent => ({ usedPercent }));
const finishes = (state, n) => state.events.filter(e => e.kind === 'finish' && e.id === id(n)).map(e => e.atMs);
const fmtBp = bp => Number((bp / 100).toFixed(2)).toString();
const isoAt = ms => new Date(BOOT + ms).toISOString();
const cliPath = resolve(process.env.OPENUSAGE_NATIVE_CLI ?? join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'));

const pin = JSON.parse(await readFile('packaging/ccusage-build.json', 'utf8')).executables['x86_64-unknown-linux-gnu'];
assert.equal(createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'), pin.sha256);

const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
async function workspaceFiles(database) {
  const dir = dirname(database);
  const out = {};
  for (const name of (await readdir(dir)).sort()) {
    if (name.endsWith('-shm')) continue; // SC-020: SQLite WAL shared index may update on read-only open.
    try { out[name] = await hash(join(dir, name)); } catch (error) { if (error.code !== 'EISDIR') throw error; out[name] = 'dir'; }
  }
  return out;
}

// Run the CLI with PATH=/nonexistent and no D-Bus address: it cannot launch any provider, scanner
// or external process and reads the private key-file workspace strictly read-only.
function cliEnv(f, clockIso) {
  return {
    HOME: f.root,
    PATH: '/nonexistent',
    TZ: 'UTC',
    LC_ALL: 'C.UTF-8',
    XDG_DATA_HOME: f.dirs.data,
    XDG_CONFIG_HOME: f.dirs.config,
    XDG_CACHE_HOME: f.dirs.cache,
    OPENUSAGE_NATIVE_CLOCK: clockIso,
  };
}
function runCli(f, clockIso, args) {
  return execFileSync(cliPath, args, { env: cliEnv(f, clockIso), encoding: 'utf8', timeout: 30000 });
}
const runJson = (f, clockIso, args) => JSON.parse(runCli(f, clockIso, args));

async function prepare(f) {
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  const dir = join(f.root, 'logs/.claude/projects/-home-synth-work');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const line = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-19T01:05:00.000Z',
    cwd: '/home/synth/work',
    sessionId: 'bar-session-1',
    requestId: 'req-bar-1',
    version: '2.0.0',
    message: {
      role: 'assistant',
      id: 'msg-bar-1',
      model: 'claude-sonnet-4-5-20250929',
      usage: { input_tokens: 1000, output_tokens: 250, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  });
  await writeFile(join(dir, 'bar-session-1.jsonl'), line + '\n', { mode: 0o600 });
}

await journey('bars-and-terminal', async (driver, _restart, f) => {
  await waitFor(async () => {
    const { scan } = await read(driver, 'load_local_logs');
    assert.notEqual(scan.state, 'failed');
    return scan.state === 'idle' && Boolean(scan.lastScanAtUtc);
  }, 'initial local log scan', 45000);

  const canaryCodex = 'native-bar-codex@example.invalid';
  const canaryClaude = 'native-bar-claude@example.invalid';
  await step(driver, 'setup', {
    accounts: [
      { id: id(1), label: 'Fast Codex', provider: 'codex', plan: 'Pro', durationMs: 1000, windowMins: SPAN, resetAtMs: RESET, usedPercent: 48, outcomes: fastOutcomes, email: canaryCodex },
      { id: id(2), label: 'Quiet Claude', provider: 'claude', plan: 'Pro', durationMs: 1000, windowMins: SPAN, resetAtMs: RESET, usedPercent: 30, email: canaryClaude },
    ],
  });
  const missingCreated = await read(driver, 'create_profile', { label: 'Missing Bar' });
  const missingId = missingCreated.profiles.find(p => p.label === 'Missing Bar').id;

  let state;
  for (let tick = 0; tick <= fastOutcomes.length + 1; tick++) {
    state = await step(driver, 'advance', { ms: EVERY });
    if (finishes(state, 1).length >= fastOutcomes.length) break;
  }
  assert.equal(finishes(state, 1).length, fastOutcomes.length, 'Fast Codex completed 30 min of reads');
  assert.ok(finishes(state, 2).length >= fastOutcomes.length, 'Quiet Claude completed 30 min of reads');

  // Desktop ground truth from IPC.
  const fastDesktop = await read(driver, 'load_profile_quota', { profileId: id(1) });
  const claudeDesktop = await read(driver, 'load_profile_quota', { profileId: id(2) });
  const localDesktop = await read(driver, 'load_local_usage', { since: '2026-12-19', until: '2026-12-19', period: 'day' });
  const desktopClaudeTokens = localDesktop.tools.find(t => t.tool === 'claude')?.totalTokens;
  assert.equal(desktopClaudeTokens, '1250', 'desktop scanned synthetic Claude Code logs');

  const fastWin = fastDesktop.limits[0].primary;
  const claudeWin = claudeDesktop.limits[0].primary;
  assert.equal(fastWin.usedPercent, 60);
  assert.equal(fastWin.pace.state, 'fast_burn');
  assert.ok(fastWin.pace.projectedUsedBp > 10000);
  assert.equal(claudeWin.usedPercent, 30);
  assert.equal(claudeWin.pace.state, 'idle');
  assert.equal(claudeWin.pace.projectedUsedBp, null);

  const nowIso = isoAt(state.nowMs);
  const eventsBefore = state.events.length;
  const evenRem = fmtBp(10000 - fastWin.pace.evenPaceBp);
  const evenUsed = fmtBp(fastWin.pace.evenPaceBp);
  const projPct = fmtBp(fastWin.pace.projectedUsedBp);

  function assertSurfacesAgree(when) {
    const statusJson = runJson(f, nowIso, ['status', '--json']);
    assert.equal(statusJson.schemaVersion, 2, when);
    assert.equal(statusJson.observedAtUtc, nowIso, when);

    const cliFast = statusJson.profiles.find(p => p.id === id(1));
    const cliClaude = statusJson.profiles.find(p => p.id === id(2));
    const cliMissing = statusJson.profiles.find(p => p.id === missingId);
    assert.ok(cliFast && cliClaude && cliMissing, `${when}: all three profiles present`);

    // Values, timestamps, provider provenance and exact Rust pace match desktop IPC.
    assert.equal(cliFast.provider, 'codex', when);
    assert.equal(cliFast.quota.observedAtUtc, fastDesktop.observedAtUtc, when);
    const jFast = cliFast.quota.windows[0];
    assert.equal(jFast.usedPercent, fastWin.usedPercent, when);
    assert.equal(jFast.remainingPercent, fastWin.derivedRemainingPercent, when);
    assert.equal(jFast.durationMins, fastWin.windowDurationMins, when);
    assert.equal(jFast.resetsAtUtc, new Date(fastWin.resetsAtUnix * 1000).toISOString().replace('.000Z', 'Z'), when);
    assert.equal(jFast.resetState, fastWin.resetState, when);
    assert.deepEqual(jFast.pace, {
      state: fastWin.pace.state,
      evenPaceBp: fastWin.pace.evenPaceBp,
      rateBpPerHour: fastWin.pace.rateBpPerHour,
      projectedUsedBp: fastWin.pace.projectedUsedBp,
    }, `${when}: Fast Codex pace matches desktop`);

    assert.equal(cliClaude.provider, 'claude', when);
    assert.equal(cliClaude.quota.source.includes('codex app-server'), false, `${when}: Claude must not claim codex app-server`);
    assert.equal(cliClaude.quota.observedAtUtc, claudeDesktop.observedAtUtc, when);
    const jClaude = cliClaude.quota.windows[0];
    assert.equal(jClaude.remainingPercent, claudeWin.derivedRemainingPercent, when);
    assert.deepEqual(jClaude.pace, {
      state: claudeWin.pace.state,
      evenPaceBp: claudeWin.pace.evenPaceBp,
      rateBpPerHour: claudeWin.pace.rateBpPerHour,
      projectedUsedBp: claudeWin.pace.projectedUsedBp,
    }, `${when}: Quiet Claude pace matches desktop`);

    assert.equal(cliMissing.quota.state, 'not_available', when);
    assert.deepEqual(cliMissing.quota.windows, [], when);

    const claudeScope = statusJson.local.scopes.find(s => s.tool === 'claude');
    assert.equal(claudeScope?.metrics.totalTokens.value, desktopClaudeTokens, `${when}: local tokens agree with desktop`);

    // Terminal text, tmux statusline, Plasma/GNOME widget and Waybar JSON.
    const statusText = runCli(f, nowIso, ['status']);
    const tmuxText = runCli(f, nowIso, ['statusline']);
    const widgetText = runCli(f, nowIso, ['widget']);
    const waybarJson = runJson(f, nowIso, ['widget', '--waybar']);

    assert.equal(tmuxText.trimEnd().split('\n').length, 1, `${when}: tmux stays one line`);
    assert.equal(widgetText.trimEnd().split('\n').length, 1, `${when}: widget stays one line`);
    for (const [surface, text] of [['status', statusText], ['statusline', tmuxText], ['widget', widgetText]]) {
      assert.ok(text.includes('40%'), `${when} ${surface}: ${text}`);
      assert.ok(text.includes('Fast burn'), `${when} ${surface}: ${text}`);
      assert.ok(text.includes(`even ${evenRem}%`), `${when} ${surface}: ${text}`);
      assert.ok(text.includes(`${projPct}% projected`), `${when} ${surface}: ${text}`);
    }
    assert.equal(waybarJson.percentage, 40, when);
    assert.equal(waybarJson.class, 'low', when);
    assert.ok(waybarJson.text.includes('40%') && waybarJson.text.includes('Fast burn'), `${when} waybar text: ${waybarJson.text}`);
    assert.ok(waybarJson.tooltip.includes('Fast burn') && waybarJson.tooltip.includes(`even ${evenRem}%`) && waybarJson.tooltip.includes(`${projPct}% projected`), `${when} waybar tooltip: ${waybarJson.tooltip}`);
    assert.ok(waybarJson.tooltip.includes('Quiet Claude') && waybarJson.tooltip.includes('Idle'), `${when} waybar tooltip: ${waybarJson.tooltip}`);

    // Independent scoped instances & display/pace controls (OU-PORT-004, OU-PORT-006, SC-049).
    const wbClaude = runJson(f, nowIso, ['widget', '--waybar', '--provider', 'claude']);
    assert.equal(wbClaude.percentage, 70, when);
    assert.equal(wbClaude.class, 'plenty', when);
    assert.ok(wbClaude.text.includes('Idle') && !wbClaude.tooltip.includes('Fast Codex'), `${when} scoped Claude`);

    const wbMissing = runJson(f, nowIso, ['widget', '--waybar', '--profile', missingId]);
    assert.equal(wbMissing.text, '—', when);
    assert.equal(wbMissing.class, 'unavailable', when);
    assert.ok(wbMissing.percentage === undefined || wbMissing.percentage === null, `${when}: missing never 0`);

    const wbUsed = runJson(f, nowIso, ['widget', '--waybar', '--profile', id(1), '--direction', 'used']);
    assert.equal(wbUsed.percentage, 60, when);
    assert.equal(wbUsed.class, 'low', `${when}: OU-FLEET-003 threshold uses remaining (40%), not used (60%)`);
    assert.ok(wbUsed.tooltip.includes(`even ${evenUsed}%`), `${when} used mark`);

    const tmuxHidden = runCli(f, nowIso, ['statusline', '--profile', id(1), '--pace-state', 'hide', '--pace-mark', 'hide', '--pace-projection', 'hide']);
    assert.ok(tmuxHidden.includes('40%'), when);
    assert.equal(tmuxHidden.includes('Fast burn') || tmuxHidden.includes('even ') || tmuxHidden.includes('projected'), false, `${when}: hidden pace stayed hidden`);

    // Privacy (OU-PORT-006): no email or local fixture root in any surface output.
    const combined = [JSON.stringify(statusJson), statusText, tmuxText, widgetText, JSON.stringify(waybarJson), JSON.stringify(wbClaude), JSON.stringify(wbUsed), tmuxHidden].join('\n');
    for (const secret of [canaryCodex, canaryClaude, f.root]) {
      assert.equal(combined.includes(secret), false, `${when}: leaked ${secret}`);
    }
  }

  // 1. Check agreement while the desktop app is open.
  assertSurfacesAgree('app open');

  // 2. Desktop tray preferences (`tray.v1.json`) flow directly to `openusage widget` without starting a read.
  const trayState = await read(driver, 'load_tray');
  const fastKey = `${id(1)}/codex/primary`;
  const claudeKey = `${id(2)}/claude/primary`;
  await read(driver, 'save_tray_preferences', {
    preferences: { ...trayState.preferences, icon: claudeKey, hidden: [fastKey] },
  });
  const wbAfterTray = runJson(f, nowIso, ['widget', '--waybar']);
  assert.equal(wbAfterTray.percentage, 70, 'tray preference switched widget to Quiet Claude');
  assert.ok(wbAfterTray.text.includes('Idle'));
  assert.equal(wbAfterTray.tooltip.includes('Fast Codex'), false, 'hidden limit stayed out of default widget');
  // Explicit --limit still lets a second bar instance show Fast Codex independently.
  const wbSecondInstance = runJson(f, nowIso, ['widget', '--waybar', '--limit', fastKey]);
  assert.equal(wbSecondInstance.percentage, 40, 'second bar instance kept independent scope');
  // Reset preferences back to default: saved readings and history remain intact (AT-147).
  await read(driver, 'save_tray_preferences', {
    preferences: { ...trayState.preferences, icon: 'tightest', hidden: [], order: [] },
  });
  assert.equal(runJson(f, nowIso, ['widget', '--waybar']).percentage, 40);

  // 3. OU-PORT-001 / OU-UI-029: none of the bar/terminal redraws triggered a provider read.
  const settled = await step(driver, 'settle');
  assert.equal(settled.events.length, eventsBefore, 'bar and terminal reads must start zero provider collections');

  // 4. Close the desktop app completely: bar/terminal surfaces keep working read-only with zero DB/WAL writes.
  await driver.stop();
  const filesBefore = await workspaceFiles(f.database);
  assertSurfacesAgree('app closed');

  // 5. Past reset deadline without provider confirmation: time alone never resets quota (OU-QUOTA-015).
  const pastResetIso = isoAt(RESET + MIN);
  const pastJson = runJson(f, pastResetIso, ['status', '--json', '--profile', id(1)]);
  assert.equal(pastJson.profiles[0].quota.windows[0].remainingPercent, 40, 'time passing must not confirm reset');
  assert.equal(pastJson.profiles[0].quota.windows[0].resetState, 'due');
  assert.equal(pastJson.profiles[0].quota.windows[0].pace.state, 'not_available');
  const pastWb = runJson(f, pastResetIso, ['widget', '--waybar', '--profile', id(1)]);
  assert.equal(pastWb.class, 'marked');
  assert.equal(pastWb.percentage, 40);
  assert.ok(!pastWb.text.includes('Fast burn') && pastWb.tooltip.includes('Reset time passed'));

  assert.deepEqual(await workspaceFiles(f.database), filesBefore, 'CLI left database, WAL and file set unchanged');
}, prepare);
