// Slice 8 backend native acceptance journeys (STRICTLY NON-UI / IPC + Worker + SQLCipher + Secret Service):
// 1. fresh-link-silent-and-change-only-keepalive (OU-SYNC-004/006/010/021, OU-PROJ-003, AT-98/99/124/134/142, SC-049, P4, P9, P10, V24):
//    - Fresh Private Sync link uploads nothing before explicit Start sharing (set_private_sync_sharing).
//    - Real AES-256-GCM decrypted snapshot obeys strict privacy allowlist (excludes unchecked accounts/tools,
//      consented Slice 5d project names, renamed project aliases, file paths, emails, raw IDs).
//    - Exact cross-surface backend parity across desktop load_local_usage, load_profile_quota, load_tray,
//      load_share_image, and decrypted Private Snapshot (including Rust-computed window pace per SC-049).
//    - Change-only upload on virtual clock: unchanged data sends 0 uploads across 6 days, sends 1 keepalive
//      past 7 days, and uploads immediately on a real data change.
//    - Refresh polling (POST /refresh/claim) runs ONLY while at least one linked browser socket is open.
// 2. multipart-upload-drop-retry-and-incompatibility (OU-SCALE-002, OU-SYNC-008, SRS §17, AT-138 sync part):
//    - Large 365-day high-entropy snapshot (>1 MiB compressed) uploads as v2 multipart without silently
//      shortening the 365-day period to 90 or 30 days.
//    - Dropped part leaves previous revision intact and pending across app restart; retry commits full revision
//      and browser reassembles exact 365-day snapshot.
//    - Pause aborts staged parts via DELETE /api/desktops/<id>/snapshot/parts without touching committed state.
//    - Incompatibility (server returns 404 on multipart part route) retains prior revision, reports issue,
//      and sends 0 shortened v1 fallback uploads.
// Synthetic data only, virtual clock, private home & Secret Service, real local HTTPS Workers, no sleeps.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sealRefresh } from '../support/refresh-proof.mjs';
import { startSecretService } from './secret-service.mjs';
import { journey, read, step } from './slice-fixture.mjs';
import {
  ALPHA_GITHUB_ID,
  decryptV1Packet,
  decryptV2Parts,
  parseBrowserLink,
  readClipboard,
  runBoardOp,
  startSecretReadMonitor,
  startSlice8Servers,
  waitScanIdle,
  writeSyntheticClaudeLogs,
  writeSyntheticCodexLog,
} from './slice8-harness.mjs';
import { waitFor } from './webdriver.mjs';

const pin = JSON.parse(await readFile('packaging/ccusage-build.json')).executables['x86_64-unknown-linux-gnu'];
assert.equal(
  createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'),
  pin.sha256,
  'OPENUSAGE_NATIVE_CCUSAGE digest must match packaging/ccusage-build.json',
);

const START = '2026-12-19T08:00:00Z';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const PROFILE_SHARED = '84000000-0000-4000-8000-000000000001';
const PROFILE_HIDDEN = '84000000-0000-4000-8000-000000000002';

async function prepareSyncFixture(fixture, { withLogs = true } = {}) {
  const home = join(fixture.root, 'home');
  const data = join(home, 'data');
  const logs = join(fixture.root, 'logs');
  await mkdir(home, { mode: 0o700 });
  await mkdir(data, { mode: 0o700 });
  await mkdir(logs, { mode: 0o700 });
  if (withLogs) {
    await writeSyntheticClaudeLogs(logs, 'canary-secret-project-alpha', [
      { date: '2026-12-01', input: 1000, output: 200 },
      { date: '2026-12-17', input: 5000, output: 1000, reads: 500, writes: 200 },
      { date: '2026-12-18', input: 7000, output: 2000, reads: 300, writes: 100 },
      { date: '2026-12-19', time: '06:00:00', input: 1000, output: 200, reads: 50, writes: 25 },
    ]);
    await writeSyntheticCodexLog(logs, '2026-12-18', 3000, 600);
  }
  const servers = await startSlice8Servers(fixture.root, Date.parse(START));
  Object.assign(fixture, { home, clock: START });
  Object.assign(fixture.environment, {
    XDG_DATA_HOME: data,
    OPENUSAGE_NATIVE_FIXTURE_ROOT: fixture.root,
    OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root,
    OPENUSAGE_NATIVE_LOG_HOME: logs,
    OPENUSAGE_NATIVE_BOARD_ORIGIN: servers.board.origin,
    OPENUSAGE_NATIVE_WEB_ORIGIN: servers.sync.origin,
  });
  await startSecretService(fixture);
  const secretMonitor = await startSecretReadMonitor(fixture);
  return { servers, secretMonitor };
}

const isSnapshotPut = req => req.method === 'PUT' && /^\/api\/desktops\/[^/]+\/snapshot(?:\/parts\/\d+)?$/.test(req.path);

let servers1;
let secretMonitor1;
await journey('fresh-link-silent-and-change-only-keepalive', async (driver, _restart, fixture) => {
  try {
    // 1. Seed 2 accounts (one shared with 16 sequential pace readings, one hidden) + Claude & Codex logs + Slice 5d project.
    await read(driver, 'save_local_log_consent', { tools: ['claude', 'codex'], withdrawn: [] });
    await waitScanIdle(driver);
    const scanBeforeProject = (await read(driver, 'load_local_logs')).scan.lastScanAtUtc;
    // Advance virtual clock by 5 s so the re-scan after enabling projects gets a distinct wall-clock timestamp.
    servers1.at(Date.parse(START) + 5000);
    await step(driver, 'advance', { ms: 5000 });
    await read(driver, 'save_project_switch', { tool: 'claude', on: true });
    await waitScanIdle(driver, scanBeforeProject);
    const projects = await read(driver, 'load_projects', { since: '2026-12-17', until: '2026-12-18' });
    const secretProject = projects.projects.find(p => p.id && p.alias.includes('canary-secret-project-alpha'));
    assert.ok(secretProject, 'consented Slice 5d project must exist locally before testing sync privacy');
    await read(driver, 'rename_project', { id: secretProject.id, alias: 'Renamed Canary Secret Project' });

    // 16 readings at 5m intervals over 80m of a 240m window (40 -> 55 usedPercent) so Rust computes live window pace.
    await step(driver, 'setup', {
      accounts: [
        {
          id: PROFILE_SHARED,
          label: 'Synthetic Shared Codex',
          provider: 'codex',
          plan: 'Plus',
          durationMs: 1000,
          windowMins: 240,
          resetAtMs: 4 * HOUR,
          renews: true,
          email: 'canary-email@example.invalid',
          usedPercent: 40,
          outcomes: Array.from({ length: 20 }, (_, k) => ({ usedPercent: Math.min(95, 41 + k) })),
        },
        {
          id: PROFILE_HIDDEN,
          label: 'Synthetic Hidden Claude',
          provider: 'claude',
          plan: 'Pro',
          durationMs: 1000,
          windowMins: 240,
          resetAtMs: 4 * HOUR,
          renews: true,
          email: 'hidden-canary@example.invalid',
          usedPercent: 25,
          outcomes: [{ usedPercent: 25 }],
        },
      ],
    });
    let elapsed = 0;
    for (let k = 1; k <= 16; k++) {
      const target = 5 * MIN * k + 2000;
      const ms = target - elapsed;
      servers1.at(Date.parse(START) + target);
      await step(driver, 'advance', { ms });
      elapsed = target;
    }
    // Pause scheduled reads on both accounts so advancing 7 virtual days produces zero synthetic quota mutations.
    await read(driver, 'pause_profile_monitoring', { profileId: PROFILE_SHARED });
    await read(driver, 'pause_profile_monitoring', { profileId: PROFILE_HIDDEN });

    // 2. P10 / OU-SYNC-004 / AT-98: Fresh link uploads NOTHING before explicit Start sharing.
    await read(driver, 'begin_private_sync_link');
    await waitFor(async () => (await read(driver, 'load_private_sync')).state === 'linked', 'private sync linked', 30000);
    const linked = await read(driver, 'load_private_sync');
    assert.equal(linked.sharing.reviewed, false, 'fresh link must start unreviewed');
    assert.equal(linked.lastSyncAtMs, null, 'fresh link must have no upload timestamp');

    await read(driver, 'sync_private_now');
    await step(driver, 'syncTick');
    assert.deepEqual(
      servers1.sync.requests().filter(isSnapshotPut),
      [],
      'P10 / OU-SYNC-004: zero snapshot uploads allowed before explicit set_private_sync_sharing',
    );

    // 3. Explicit Start sharing (exclude PROFILE_HIDDEN, codex tool, and leagues).
    await read(driver, 'set_private_sync_sharing', {
      hiddenAccounts: [PROFILE_HIDDEN],
      hiddenTools: ['codex'],
      hideLeagues: true,
    });
    await step(driver, 'syncTick');
    await waitFor(async () => (await read(driver, 'load_private_sync')).lastSyncAtMs !== null, 'revision 1 uploaded', 30000);
    const putsAfterRev1 = servers1.sync.requests().filter(isSnapshotPut);
    assert.equal(putsAfterRev1.length, 1, 'exactly one snapshot upload after Start sharing');

    // Obtain real browser link via copy_private_sync_link + private GTK clipboard, redeem browser, fetch & decrypt.
    await read(driver, 'copy_private_sync_link');
    const link = parseBrowserLink(readClipboard(fixture));
    const redeemed = await servers1.sync.call('/api/browsers', {
      method: 'POST',
      headers: { origin: servers1.sync.origin, 'content-type': 'application/json' },
      body: JSON.stringify({ code: link.code }),
    });
    assert.equal(redeemed.status, 201);
    const browserCookie = redeemed.headers.get('set-cookie').split(';')[0];
    const snapRes = await servers1.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    });
    assert.equal(snapRes.status, 200);
    const { revision: rev1, snapshot: snap1 } = decryptV1Packet(
      link.desktopId,
      link.epoch,
      link.key,
      await snapRes.arrayBuffer(),
    );
    assert.equal(rev1, 1n);

    // 4. P9 / OU-SYNC-006 / OU-PROJ-003 / AT-99 / AT-142: Strict privacy allowlist & zero canary leaks.
    assert.equal(snap1.profiles.length, 1, 'hidden account must be excluded from private snapshot');
    const groupedClaude = snap1.localUsage.grouped.filter(g => g.tool === 'claude');
    const legacyClaude = snap1.localUsage.legacy.filter(l => l.tool === 'claude');
    const allSnapTools = [...snap1.localUsage.grouped, ...snap1.localUsage.legacy].map(entry => entry.tool);
    assert.equal(allSnapTools.includes('codex'), false, 'hidden tool (codex) must be excluded from both grouped and legacy');
    assert.ok(groupedClaude.length + legacyClaude.length >= 1, 'shared tool (claude) must be present in grouped or legacy');
    assert.deepEqual([...new Set(allSnapTools)], ['claude'], 'only shared tool (claude) may appear in private snapshot');
    assert.equal('leagues' in snap1, false, 'hidden leagues must be omitted');
    const rawSnap1 = JSON.stringify(snap1);
    for (const canary of [
      'canary-email@example.invalid',
      'hidden-canary@example.invalid',
      'canary-secret-project-alpha',
      'Renamed Canary Secret Project',
      PROFILE_SHARED,
      PROFILE_HIDDEN,
      'Synthetic Shared Codex',
      'Synthetic Hidden Claude',
      fixture.root,
    ]) {
      assert.equal(rawSnap1.includes(canary), false, `P9: decrypted private snapshot must never contain ${canary}`);
    }

    // 5. AT-134 / OU-SYNC-010 / SC-049 / P4: Exact cross-surface backend parity including today, this week, tray, and Rust-computed pace.
    const today = '2026-12-19';
    const weekStart = '2026-12-14'; // Monday of the week containing 2026-12-19 (Saturday)
    const desktopUsage = await read(driver, 'load_local_usage', { days: 365, period: 'day' });
    const claudeDesktop = desktopUsage.tools.find(t => t.tool === 'claude');
    assert.ok(claudeDesktop);
    const todayUsage = await read(driver, 'load_local_usage', { since: today, until: today, period: 'day' });
    const claudeToday = todayUsage.tools.find(t => t.tool === 'claude');
    assert.ok(claudeToday, 'today usage must include synthetic claude entry on 2026-12-19');
    const weekUsage = await read(driver, 'load_local_usage', { since: weekStart, until: today, period: 'day' });
    const claudeWeek = weekUsage.tools.find(t => t.tool === 'claude');
    assert.ok(claudeWeek, 'this-week usage must include claude entries');
    assert.notEqual(claudeToday.totalTokens, claudeWeek.totalTokens, 'fixture keeps today distinct from this week');
    assert.notEqual(claudeWeek.totalTokens, claudeDesktop.totalTokens, 'fixture keeps this week distinct from 365-day total');

    const sumTokens = rows => rows.reduce((sum, d) => sum + BigInt(d.totalTokens), 0n).toString();
    const sumEstimate = rows => (rows.length > 0 && rows.every(d => d.estimatedValueMicros !== null)
      ? rows.reduce((sum, d) => sum + BigInt(d.estimatedValueMicros), 0n).toString()
      : null);
    const snapClaudeRows = [...groupedClaude.flatMap(g => g.dated), ...legacyClaude.flatMap(l => l.days)];
    if (groupedClaude.length === 1 && legacyClaude.length === 0) {
      assert.equal(groupedClaude[0].datedTotal.totalTokens, claudeDesktop.totalTokens);
      assert.equal(groupedClaude[0].datedTotal.estimatedValueMicros, claudeDesktop.estimatedValueUsdMicros);
    } else {
      assert.equal(sumTokens(snapClaudeRows), claudeDesktop.totalTokens, 'AT-134: snapshot 365-day tokens must match desktop');
      assert.equal(sumEstimate(snapClaudeRows), claudeDesktop.estimatedValueUsdMicros, 'AT-134: snapshot 365-day estimate must match desktop');
    }
    const snapTodayRows = snapClaudeRows.filter(d => d.date === today);
    assert.ok(snapTodayRows.length > 0, 'AT-134: snapshot must contain today row');
    assert.equal(sumTokens(snapTodayRows), claudeToday.totalTokens, 'AT-134: snapshot today tokens must match desktop');
    assert.equal(sumEstimate(snapTodayRows), claudeToday.estimatedValueUsdMicros, 'AT-134: snapshot today estimate must match desktop');
    const snapWeekRows = snapClaudeRows.filter(d => d.date >= weekStart && d.date <= today);
    assert.ok(snapWeekRows.length > 0, 'AT-134: snapshot must contain this-week rows');
    assert.equal(sumTokens(snapWeekRows), claudeWeek.totalTokens, 'AT-134: snapshot this-week tokens must match desktop');
    assert.equal(sumEstimate(snapWeekRows), claudeWeek.estimatedValueUsdMicros, 'AT-134: snapshot this-week estimate must match desktop');

    const quotaDesktop = await read(driver, 'load_profile_quota', { profileId: PROFILE_SHARED });
    const quotaHidden = await read(driver, 'load_profile_quota', { profileId: PROFILE_HIDDEN });
    assert.ok(quotaDesktop);
    assert.ok(quotaHidden);
    const snapPrimary = snap1.profiles[0].quota.limits[0].primary;
    const deskPrimary = quotaDesktop.limits[0].primary;
    assert.equal(snapPrimary.usedPercent, deskPrimary.usedPercent);
    assert.equal(snapPrimary.windowDurationMins, String(deskPrimary.windowDurationMins));
    assert.ok(
      snapPrimary.pace && typeof snapPrimary.pace === 'object',
      'SC-049 / AT-134: PrivateSnapshot quota window must include Rust-computed pace object',
    );
    assert.deepEqual(
      Object.keys(snapPrimary.pace).sort(),
      ['evenPaceBp', 'projectedUsedBp', 'rateBpPerHour', 'state'],
    );
    const trayState = await read(driver, 'load_tray');
    assert.ok(trayState && trayState.summary, 'tray backend must report summary');
    const trayClaude = trayState.summary.tools.find(t => t.tool === 'claude');
    assert.ok(trayClaude, 'AT-134: tray summary.tools must report today claude tokens');
    assert.equal(trayClaude.date, today);
    assert.equal(trayClaude.tokens, claudeToday.totalTokens, 'AT-134: tray summary.tools[].tokens must match desktop today');
    const trayShared = trayState.summary.limits.find(l => l.profileId === PROFILE_SHARED && l.key.endsWith('/primary'));
    assert.ok(trayShared, 'AT-134: tray summary.limits must include shared profile primary limit');
    assert.equal(
      trayShared.remainingPercent,
      100 - Math.min(100, deskPrimary.usedPercent),
      'AT-134: tray shared remainingPercent must match desktop quota',
    );
    const trayHidden = trayState.summary.limits.find(l => l.profileId === PROFILE_HIDDEN && l.key.endsWith('/primary'));
    assert.ok(trayHidden, 'AT-134: tray summary.limits must include hidden profile primary limit');
    assert.equal(
      trayHidden.remainingPercent,
      100 - Math.min(100, quotaHidden.limits[0].primary.usedPercent),
      'AT-134: tray hidden remainingPercent must match desktop quota',
    );
    const shareWrapped = await read(driver, 'load_share_image', { kind: 'wrapped', branding: true });
    assert.equal(
      BigInt(shareWrapped.details.totalTokens),
      desktopUsage.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n),
      'share card total must equal exact sum of consented local tools',
    );

    // 6. V24 / OU-SYNC-021 / AT-124: Change-only uploads on virtual clock (6 days silence -> 7d keepalive -> immediate change).
    const countPuts = () => servers1.sync.requests().filter(isSnapshotPut).length;
    const beforeSilence = countPuts();
    for (let day = 1; day <= 6; day++) {
      elapsed += DAY;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: DAY });
      await step(driver, 'syncTick');
      assert.equal(
        countPuts(),
        beforeSilence,
        `V24 / OU-SYNC-021: unchanged snapshot must send 0 uploads on day ${day} (< 7 days)`,
      );
    }
    // Cross 7-day keepalive threshold -> exactly 1 keepalive upload (revision 2).
    elapsed += DAY + 60_000;
    servers1.at(Date.parse(START) + elapsed);
    await step(driver, 'advance', { ms: DAY + 60_000 });
    await step(driver, 'syncTick');
    assert.equal(countPuts(), beforeSilence + 1, 'V24 / OU-SYNC-021: keepalive upload must fire once past 7 days');

    // Resume Account 1 and advance 5 minutes for a real reading change -> immediate upload (revision 3).
    await step(driver, 'event', { kind: 'reconnect', id: PROFILE_SHARED });
    elapsed += 5 * MIN + 2000;
    servers1.at(Date.parse(START) + elapsed);
    await step(driver, 'advance', { ms: 5 * MIN + 2000 });
    await read(driver, 'pause_profile_monitoring', { profileId: PROFILE_SHARED });
    await step(driver, 'syncTick');
    assert.equal(countPuts(), beforeSilence + 2, 'V24 / OU-SYNC-021: real data change must upload immediately');

    // 7. V24 / OU-SYNC-021 / OU-NFR-017/018: Refresh polling, /state backoff (>60s), and 0-browser Rank/league HTTP silence.
    const claimCount = () => servers1.sync.requests().filter(r => r.path.endsWith('/refresh/claim')).length;
    const resultCount = () => servers1.sync.requests().filter(r => r.path.endsWith('/refresh/result')).length;
    const stateCount = () => servers1.sync.requests()
      .filter(r => r.method === 'GET' && /^\/api\/desktops\/[^/]+\/state$/.test(r.path)).length;
    const leagueCount = () => servers1.board.requests().filter(r => r.path.startsWith('/v1/leagues')).length;
    // Sync desktop's browser presence (1 linked browser, 0 open sockets).
    await read(driver, 'load_private_sync_browsers');
    const claimsZero = claimCount();
    const stateZero = stateCount();
    // (a) With openBrowsers == 0, /state polling must back off strictly >60s while STILL polling at least
    // once within 390s (1..=3 calls across 6 x 65s, never 0 and never 6).
    for (let i = 0; i < 6; i++) {
      elapsed += 65_000;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 65_000 });
      await step(driver, 'syncTick');
    }
    assert.equal(claimCount(), claimsZero, 'OU-SYNC-021: 0 refresh/claim polls while 0 browser sockets are open');
    const statePollsZero = stateCount() - stateZero;
    assert.ok(
      statePollsZero >= 1 && statePollsZero <= 3,
      `OU-SYNC-017/OU-NFR-017/018: /state poll must run 1..=3 times in 390s when openBrowsers == 0 (got ${statePollsZero})`,
    );

    // Open a browser WebSocket (openBrowsers = 1) WITHOUT calling load_private_sync_browsers, submit POST /refresh,
    // and require the desktop to detect the open browser and claim the refresh on its own within 390s.
    const stateBeforeOpen = stateCount();
    const sock = servers1.sync.attachBrowserSocket(ALPHA_GITHUB_ID, browserCookie);
    assert.equal((await servers1.sync.call(`/api/desktops/${link.desktopId}/refresh`, {
      method: 'POST',
      headers: { origin: servers1.sync.origin, cookie: browserCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ proof: sealRefresh({ desktopId: link.desktopId, epoch: link.epoch, key: link.key, atMs: servers1.now() }) }),
    })).status, 202);
    // The scan time moves only when a log changed. Codex is hidden from sync, so these logs change no upload.
    const newLog = date => writeSyntheticCodexLog(join(fixture.root, 'logs'), date, 700, 70);
    await newLog('2026-12-16');
    const scanBeforeRefresh = (await read(driver, 'load_local_logs')).scan.lastScanAtUtc;
    for (let i = 0; i < 6; i++) {
      elapsed += 65_000;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 65_000 });
      await step(driver, 'syncTick');
      if (claimCount() > claimsZero && resultCount() >= 1) break;
    }
    assert.ok(
      stateCount() > stateBeforeOpen,
      'OU-SYNC-017/021: desktop must detect the open browser via its own /state poll (no manual load_private_sync_browsers)',
    );
    assert.ok(claimCount() > claimsZero, 'OU-SYNC-021: desktop must claim refresh within 390s after browser opens');
    assert.ok(resultCount() >= 1, 'desktop must report refresh result');
    assert.equal((await read(driver, 'load_private_sync')).lastRefresh?.result, 'ran');
    await waitScanIdle(driver, scanBeforeRefresh);

    // OU-SYNC-018 / AT-108: the service itself claims that a browser asked. Without a proof nothing runs and nothing is scanned.
    const ranBefore = (await read(driver, 'load_private_sync')).lastRefresh;
    const scanBeforeForgery = (await read(driver, 'load_local_logs')).scan.lastScanAtUtc;
    await newLog('2026-12-15');
    const forgedReports = [];
    let forgeries = 0;
    servers1.sync.setFault((entry, body) => {
      if (entry.path.endsWith('/refresh/claim') && forgeries === 0) {
        forgeries += 1;
        return { status: 200, body: { requested: true, openBrowsers: 1 } };
      }
      if (entry.path.endsWith('/refresh/result')) forgedReports.push(JSON.parse(body.toString('utf8')));
      return null;
    });
    for (let i = 0; i < 2; i++) {
      elapsed += 5_000;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 5_000 });
      await step(driver, 'syncTick');
    }
    servers1.sync.setFault(null);
    assert.equal(forgeries, 1, 'the desktop must take the forged claim');
    assert.equal(forgedReports.some(report => report.ran), false, 'OU-SYNC-018: a claim without a proof must not run');
    const afterForgery = (await read(driver, 'load_private_sync')).lastRefresh;
    assert.equal(afterForgery?.result === 'ran' && afterForgery.atMs !== ranBefore.atMs, false, 'OU-SYNC-018: the desktop must not record a forged refresh as run');
    // A scan starts on its own thread, so watch for a moment. The proved request above scanned a new log of the same size.
    for (const until = Date.now() + 2_000; Date.now() < until;) {
      const { scan } = await read(driver, 'load_local_logs');
      assert.equal(scan.state, 'idle', 'OU-SYNC-018: a forged claim must not start a log scan');
      assert.equal(scan.lastScanAtUtc, scanBeforeForgery, 'OU-SYNC-018: a forged claim must not read new logs');
    }

    // Close browser WebSocket (openBrowsers = 0) -> one tick observes openBrowsers: 0, then 0 further claims and
    // 1..=3 backed-off /state polls across 390s (6 x 65s).
    servers1.sync.detachBrowserSocket(ALPHA_GITHUB_ID, sock);
    elapsed += 65_000;
    servers1.at(Date.parse(START) + elapsed);
    await step(driver, 'advance', { ms: 65_000 });
    await step(driver, 'syncTick');
    const claimsAfterClose = claimCount();
    const stateAfterClose = stateCount();
    for (let i = 0; i < 6; i++) {
      elapsed += 65_000;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 65_000 });
      await step(driver, 'syncTick');
    }
    assert.equal(claimCount(), claimsAfterClose, 'OU-SYNC-021: refresh/claim polling must stop after last browser closes');
    const statePollsAfterClose = stateCount() - stateAfterClose;
    assert.ok(
      statePollsAfterClose >= 1 && statePollsAfterClose <= 3,
      `OU-SYNC-017/OU-NFR-017/018: /state poll must run 1..=3 times in 390s after last browser closes (got ${statePollsAfterClose})`,
    );

    // (b) With openBrowsers == 0 or browsers == [] and unchanged local data, periodic 5-min upload ticks
    // must send 0 Board /v1/leagues* HTTP requests AND 0 Secret Service keyring reads, and must resume
    // when a browser opens (without forced sync) as well as on forced sync_private_now.
    const joinedRank = await runBoardOp(driver, 'join');
    assert.equal(joinedRank.operation.outcome.state, 'joined');
    await read(driver, 'set_private_sync_sharing', {
      hiddenAccounts: [PROFILE_HIDDEN],
      hiddenTools: ['codex'],
      hideLeagues: false,
    });
    const prevSyncAt = (await read(driver, 'load_private_sync')).lastSyncAtMs;
    await step(driver, 'syncTick');
    await waitFor(async () => (await read(driver, 'load_private_sync')).lastSyncAtMs !== prevSyncAt, 'leagues-enabled upload finished', 30000);
    await secretMonitor1.flush();
    const leaguesIdleStart = leagueCount();
    const secretsIdleStart = secretMonitor1.count();
    assert.ok(secretsIdleStart > 0, 'dbus-monitor must observe real Secret Service reads before asserting idle silence');
    for (let i = 0; i < 2; i++) {
      elapsed += 5 * MIN;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 5 * MIN });
      await step(driver, 'syncTick');
    }
    await secretMonitor1.flush();
    assert.equal(
      leagueCount(),
      leaguesIdleStart,
      'OU-NFR-017/018: periodic 5-min ticks must send 0 Board /v1/leagues* requests when openBrowsers == 0 and local data is unchanged',
    );
    assert.equal(
      secretMonitor1.count(),
      secretsIdleStart,
      'OU-NFR-017/018: periodic 5-min ticks must perform 0 Secret Service keyring reads when openBrowsers == 0',
    );

    // Browser-open resume: attach a socket WITHOUT calling sync_private_now or load_private_sync_browsers;
    // League reads must resume automatically within 2 periodic 5-min ticks (600s).
    const leaguesBeforeOpen = leagueCount();
    const sock2 = servers1.sync.attachBrowserSocket(ALPHA_GITHUB_ID, browserCookie);
    for (let i = 0; i < 2; i++) {
      elapsed += 5 * MIN;
      servers1.at(Date.parse(START) + elapsed);
      await step(driver, 'advance', { ms: 5 * MIN });
      await step(driver, 'syncTick');
      if (leagueCount() > leaguesBeforeOpen) break;
    }
    assert.ok(
      leagueCount() > leaguesBeforeOpen,
      'OU-SYNC-010: Board /v1/leagues* reads must resume automatically when a browser opens (without forced sync)',
    );
    servers1.sync.detachBrowserSocket(ALPHA_GITHUB_ID, sock2);

    // Revoke the sole browser (browsers == []), let the post-revoke forced sync finish, then verify 5-min idle silence
    // for both HTTP and Secret Service keyring reads.
    const linkedBrowserId = (await read(driver, 'load_private_sync_browsers')).browsers[0];
    assert.ok(linkedBrowserId, 'expected linked browser before revoke check');
    await read(driver, 'revoke_private_sync_browser', { browserId: linkedBrowserId });
    await step(driver, 'syncTick');
    await secretMonitor1.flush();
    const leaguesAfterRevoke = leagueCount();
    const secretsAfterRevoke = secretMonitor1.count();
    elapsed += 5 * MIN;
    servers1.at(Date.parse(START) + elapsed);
    await step(driver, 'advance', { ms: 5 * MIN });
    await step(driver, 'syncTick');
    await secretMonitor1.flush();
    assert.equal(
      leagueCount(),
      leaguesAfterRevoke,
      'OU-NFR-017/018: periodic 5-min tick must send 0 Board /v1/leagues* requests when browsers == []',
    );
    assert.equal(
      secretMonitor1.count(),
      secretsAfterRevoke,
      'OU-NFR-017/018: periodic 5-min tick must perform 0 Secret Service keyring reads when browsers == []',
    );

    // Forced upload resumes Board /v1/leagues* immediately.
    await read(driver, 'sync_private_now');
    await step(driver, 'syncTick');
    assert.ok(
      leagueCount() > leaguesAfterRevoke,
      'Board /v1/leagues* requests must resume immediately on forced sync_private_now',
    );

    assert.equal(servers1.board.error(), null);
    assert.equal(servers1.sync.error(), null);
  } finally {
    secretMonitor1?.stop();
    await servers1?.close();
  }
}, async fixture => {
  ({ servers: servers1, secretMonitor: secretMonitor1 } = await prepareSyncFixture(fixture, { withLogs: true }));
});

let servers2;
let secretMonitor2;
await journey('multipart-upload-drop-retry-and-incompatibility', async (driver, restart, fixture) => {
  try {
    // 1. Start with a small v1 revision 1 cleanly uploaded and readable by a linked browser.
    await read(driver, 'save_local_log_consent', { tools: ['claude'], withdrawn: [] });
    await waitScanIdle(driver);
    await read(driver, 'begin_private_sync_link');
    await waitFor(async () => (await read(driver, 'load_private_sync')).state === 'linked', 'private sync linked', 30000);
    await read(driver, 'set_private_sync_sharing', { hiddenAccounts: [], hiddenTools: [], hideLeagues: true });
    await step(driver, 'syncTick');
    await waitFor(async () => (await read(driver, 'load_private_sync')).lastSyncAtMs !== null, 'v1 rev 1 uploaded', 30000);

    await read(driver, 'copy_private_sync_link');
    const link = parseBrowserLink(readClipboard(fixture));
    const redeemed = await servers2.sync.call('/api/browsers', {
      method: 'POST',
      headers: { origin: servers2.sync.origin, 'content-type': 'application/json' },
      body: JSON.stringify({ code: link.code }),
    });
    assert.equal(redeemed.status, 201);
    const browserCookie = redeemed.headers.get('set-cookie').split(';')[0];
    const rev1Res = await servers2.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    });
    assert.equal(rev1Res.status, 200);
    assert.equal(decryptV1Packet(link.desktopId, link.epoch, link.key, await rev1Res.arrayBuffer()).revision, 1n);

    // 2. Seed a large 365-day high-entropy dataset (>1 MiB compressed, <4 MiB plaintext) via native-test step.
    const seeded = await step(driver, 'seedBulkLocalUsage', { tool: 'claude', days: 365, modelsPerDay: 42 });
    const expectedFromDate = seeded.fromDate;
    assert.match(expectedFromDate, /^\d{4}-\d{2}-\d{2}$/);

    // Inject transient 503 failure on part 1 of the first multipart attempt.
    let droppedPart1 = false;
    servers2.sync.setFault(entry => {
      if (!droppedPart1 && entry.method === 'PUT' && entry.path.endsWith('/snapshot/parts/1')) {
        droppedPart1 = true;
        return { status: 503, body: { error: 'unavailable' } };
      }
      return null;
    });
    // Advance past MIN_UPLOAD_INTERVAL_MS (20 s) so rev 2 multipart does not hit legitimate 429 rate limiting.
    servers2.at(servers2.now() + 30_000);
    await step(driver, 'advance', { ms: 30_000 });
    await step(driver, 'syncTick');
    assert.equal(droppedPart1, true, 'multipart upload must attempt PUT .../snapshot/parts/1');
    const part0Staged = servers2.sync.requests().some(r => r.method === 'PUT' && r.path.endsWith('/snapshot/parts/0') && r.status === 202);
    assert.equal(part0Staged, true, 'part 0 must stage with 202 before part 1 fails');

    // While rev 2 is dropped mid-flight: browser still reads intact v1 rev 1, and desktop keeps pending=true across restart.
    const stillRev1 = await servers2.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    });
    assert.equal(stillRev1.status, 200);
    assert.equal(stillRev1.headers.get('content-type'), 'application/octet-stream');
    assert.equal(decryptV1Packet(link.desktopId, link.epoch, link.key, await stillRev1.arrayBuffer()).revision, 1n);
    assert.equal((await read(driver, 'load_private_sync')).pending, true, 'pending multipart upload recorded before restart');

    driver = await restart();
    assert.equal((await read(driver, 'load_private_sync')).pending, true, 'pending multipart upload survives app restart');

    // 3. Clear fault, advance past backoff, retry -> rev 2 commits as v2 multipart with FULL 365-day period!
    servers2.sync.setFault(null);
    servers2.at(servers2.now() + 2 * HOUR);
    await step(driver, 'advance', { ms: 2 * HOUR });
    await step(driver, 'syncTick');
    assert.equal((await read(driver, 'load_private_sync')).pending, false, 'pending clears once multipart commits');

    const manifestRes = await servers2.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    });
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type'), /application\/json/);
    const manifest = await manifestRes.json();
    assert.equal(manifest.format, 2);
    assert.equal(manifest.revision, '2');
    assert.ok(manifest.partCount >= 2 && manifest.partCount <= 16);

    const fetchedParts = [];
    for (let i = 0; i < manifest.partCount; i++) {
      const partRes = await servers2.sync.call(
        `/api/desktops/${link.desktopId}/snapshot/revisions/${manifest.revision}/parts/${i}`,
        { headers: { cookie: browserCookie } },
      );
      assert.equal(partRes.status, 200);
      assert.ok(Number(partRes.headers.get('content-length') ?? 0) <= 1_048_576, 'every part <= 1 MiB');
      fetchedParts.push(await partRes.arrayBuffer());
    }
    const snap2 = decryptV2Parts(link.desktopId, link.epoch, 2n, manifest.snapshotId, link.key, fetchedParts);
    assert.equal(
      snap2.localUsage.fromDate,
      expectedFromDate,
      'OU-SCALE-002 / SRS §17: multipart snapshot must preserve full 365-day period without silently shortening to 90 or 30 days',
    );
    assert.equal(snap2.localUsage.grouped[0].dated.length, 365);

    // 4. Pause invalidates staged parts via DELETE /api/desktops/<id>/snapshot/parts without touching committed rev 2.
    await step(driver, 'seedBulkLocalUsage', { tool: 'claude', days: 365, modelsPerDay: 43 });
    servers2.sync.setFault(entry => (entry.method === 'PUT' && entry.path.endsWith('/snapshot/parts/1')
      ? { status: 503, body: { error: 'unavailable' } }
      : null));
    servers2.at(servers2.now() + HOUR);
    await step(driver, 'advance', { ms: HOUR });
    await step(driver, 'syncTick');
    await read(driver, 'set_private_sync_paused', { paused: true });
    assert.equal(
      servers2.sync.requests().some(r => r.method === 'DELETE' && r.path.endsWith('/snapshot/parts') && r.status === 204),
      true,
      'SRS §17: pausing during staged multipart upload must abort staged parts on the server',
    );
    const stillRev2 = await (await servers2.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    })).json();
    assert.equal(stillRev2.revision, '2', 'committed rev 2 remains intact after aborting staged rev 3');

    // 5. Peer incompatibility (SRS §17): server rejects multipart routes with 404 -> keep rev 2, report issue, 0 v1 fallback!
    const v1PutsBefore = servers2.sync.requests().filter(r => r.method === 'PUT' && r.path.endsWith('/snapshot')).length;
    servers2.sync.setFault(entry => (entry.method === 'PUT' && /\/snapshot\/parts\/\d+$/.test(entry.path)
      ? { status: 404, body: { error: 'not_found' } }
      : null));
    await read(driver, 'set_private_sync_paused', { paused: false });
    servers2.at(servers2.now() + HOUR);
    await step(driver, 'advance', { ms: HOUR });
    await step(driver, 'syncTick');
    const viewIncompat = await read(driver, 'load_private_sync');
    assert.notEqual(viewIncompat.issue, null, 'SRS §17: multipart incompatibility must report an explicit issue');
    assert.equal(
      servers2.sync.requests().filter(r => r.method === 'PUT' && r.path.endsWith('/snapshot')).length,
      v1PutsBefore,
      'SRS §17: must NEVER fall back to silently shortening snapshot into v1 PUT /snapshot',
    );
    const afterIncompat = await (await servers2.sync.call(`/api/desktops/${link.desktopId}/snapshot`, {
      headers: { cookie: browserCookie },
    })).json();
    assert.equal(afterIncompat.revision, '2', 'prior rev 2 remains intact when peer lacks multipart support');
    assert.equal(servers2.board.error(), null);
    assert.equal(servers2.sync.error(), null);
  } finally {
    secretMonitor2?.stop();
    await servers2?.close();
  }
}, async fixture => {
  ({ servers: servers2, secretMonitor: secretMonitor2 } = await prepareSyncFixture(fixture, { withLogs: true }));
});
