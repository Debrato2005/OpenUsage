// Slice 7b · AT-44, AT-29, AT-30, OU-DATA-024, OU-STATE-009, OU-MON-011..014, OU-PROC-013,
// OU-NFR-005, OU-NFR-006, OU-ALERT-007, OU-ALERT-013..015, SC-066.
// Real-app journeys on the virtual clock with local synthetic HTTP providers, private Secret Service
// (so API keys and device tokens survive restart), private D-Bus notifications probe, and the
// native-test CLI binary:
// 1. offline-freshness-and-recovery: unreachable provider transitions to Offline, keeps saved
//    readings intact, labels readings Stale regardless of age across desktop IPC, desktop UI, tray,
//    and every CLI surface (suppressing live pace), suppresses immediate retries via backoff, stays
//    Stale across restart while offline, and returns to Connected + Current when online again.
// 2. sleep-wake-linux: 3-hour sleep (36 missed intervals) triggers at most 1 catch-up read per
//    eligible account, 0 for paused/archived/expired, respects 2-second same-provider spacing,
//    never replays missed intervals, fires overdue subscription renewal alert ONCE on wake, and
//    does not repeat it on a second offline wake or restart.
// 3. expired-signin-alert-and-reconnect: 401 pauses collection until reconnect, keeps prior quota
//    intact, emits ONE actionable authentication_required alert (in alert_history and D-Bus), keeps
//    other accounts polling, survives restart with zero requests and no duplicate alert, and
//    resumes polling cleanly after GitHub Copilot device-flow reconnect.
//
// Synthetic data in private temporary homes only. No network, no sleeps, no real credentials.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixtures, startFakeProviders } from '../contract/adapters/fake-server.mjs';
import { startSecretService } from './secret-service.mjs';
import { journey, read, setAdapter, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
const cliBin = resolve(process.env.OPENUSAGE_NATIVE_CLI);
const fixtures = await loadFixtures();

const keyFor = (provider, label) =>
  `ou-syn-${provider}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

async function closedOrigin() {
  const srv = createNetServer();
  await new Promise((ok, fail) => srv.once('error', fail).listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  await new Promise(ok => srv.close(ok));
  return `http://127.0.0.1:${port}`;
}

async function startDbusProbe(f) {
  const child = spawn(python, [join(harness, 'dbus-probe.py'), f.root], {
    env: f.environment,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  await waitFor(() => {
    if (err && !out.includes('dbus-probe-ready')) throw new Error(`dbus-probe failed: ${err}`);
    return out.includes('dbus-probe-ready');
  }, 'dbus-probe-ready', 15000);
  return {
    child,
    async notifications() {
      try {
        return (await readFile(join(f.dirs.control, 'notifications.jsonl'), 'utf8'))
          .trim().split('\n').filter(Boolean).map(JSON.parse);
      } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    },
    stop() {
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    },
  };
}

function runCli(f, clockIso, args) {
  return execFileSync(cliBin, args, {
    env: {
      HOME: f.root,
      XDG_DATA_HOME: f.dirs.data,
      XDG_CONFIG_HOME: f.dirs.config,
      XDG_CACHE_HOME: f.dirs.cache,
      XDG_RUNTIME_DIR: f.dirs.runtime,
      DBUS_SESSION_BUS_ADDRESS: f.environment.DBUS_SESSION_BUS_ADDRESS,
      PATH: '/nonexistent',
      TZ: 'UTC',
      OPENUSAGE_NATIVE_CLOCK: clockIso,
    },
    encoding: 'utf8',
    timeout: 15000,
  });
}

const connection = async (driver, id) =>
  (await read(driver, 'list_profiles')).profiles.find(p => p.id === id).connectionState;
const monitoringOf = async (driver, id) =>
  (await read(driver, 'load_monitoring')).profiles.find(p => p.profileId === id);

async function addKeyProfile(driver, provider, label) {
  const view = await read(driver, 'create_profile', {
    provider,
    label,
    apiKey: keyFor(provider, label),
  });
  return view.profiles.filter(p => p.provider === provider && p.label === label).at(-1).id;
}

async function addCopilotProfile(driver, server, label) {
  const view = await read(driver, 'create_profile', { provider: 'github-copilot', label });
  const id = view.profiles.filter(p => p.provider === 'github-copilot' && p.label === label).at(-1).id;
  await read(driver, 'start_provider_cli_login', { profileId: id, confirmed: true, mode: 'no_browser' });
  await step(driver, 'advance', { ms: 20000 });
  await step(driver, 'settle');
  assert.equal(await connection(driver, id), 'connected', 'Copilot sign-in must connect');
  return id;
}

// 1. Offline freshness (OU-DATA-024, OU-STATE-009), backoff suppression (OU-MON-012) and recovery.
await journey('offline-freshness-and-recovery', async (driver, restart, f) => {
  const server = await startFakeProviders(fixtures);
  const dead = await closedOrigin();
  try {
    await step(driver, 'adapters', { origin: server.origin });
    await setAdapter(driver, 'Cline', true);
    server.use('cline', 'valid');
    server.use('deepseek', 'valid');

    const clineId = await addKeyProfile(driver, 'cline', 'Cline Online');
    const deepseekId = await addKeyProfile(driver, 'deepseek', 'DeepSeek Online');
    await step(driver, 'settle');

    // Advance 30 minutes with steady readings every 5 minutes so Cline has a measured pace ('idle').
    await step(driver, 'advance', { ms: 30 * 60000 });
    await step(driver, 'settle');

    const onlineClock = '2026-12-19T01:30:00Z';
    const onlineQuota = await read(driver, 'load_profile_quota', { profileId: clineId });
    assert.equal(await connection(driver, clineId), 'connected');
    assert.equal(onlineQuota.freshness, 'fresh');
    assert.equal(onlineQuota.limits[0].primary.usedPercent, 13);
    assert.equal(onlineQuota.limits[0].primary.pace.state, 'idle', 'online pace must be active (idle)');
    const onlineBalance = await read(driver, 'load_profile_balance', { profileId: deepseekId });
    assert.ok(onlineBalance?.entries?.length > 0, 'DeepSeek balance saved');
    const onlineTray = await read(driver, 'load_tray');
    const clineTrayOnline = onlineTray.summary.limits.find(l => l.profileId === clineId);
    assert.equal(clineTrayOnline.mark, null, 'fresh online tray limit has no stale mark');
    const onlineCli = JSON.parse(runCli(f, onlineClock, ['status', '--json', '--profile', clineId]));
    assert.equal(onlineCli.profiles[0].quota.state, 'current');
    assert.notEqual(onlineCli.profiles[0].quota.windows[0].pace.state, 'not_available');

    // Go offline (closed loopback port -> connection refused) and advance one 5-min interval.
    await step(driver, 'adapters', { origin: dead });
    await step(driver, 'advance', { ms: 5 * 60000 });
    const afterOffline = await step(driver, 'settle');

    // Saved reading is only 5 minutes old (< 10-minute freshness window), yet Offline MUST force Stale everywhere!
    const offlineClock = '2026-12-19T01:35:00Z';
    assert.equal(await connection(driver, clineId), 'offline', 'unreachable provider must transition to offline');
    assert.equal(await connection(driver, deepseekId), 'offline', 'balance provider must transition to offline');

    // Prior accepted quota and balance survive unchanged (OU-MON-012, OU-NFR-006).
    const offlineQuota = await read(driver, 'load_profile_quota', { profileId: clineId });
    assert.equal(offlineQuota.collectionRunId, onlineQuota.collectionRunId);
    assert.equal(offlineQuota.observedAtUtc, onlineQuota.observedAtUtc);
    assert.equal(offlineQuota.limits[0].primary.usedPercent, 13);
    assert.equal(offlineQuota.freshness, 'stale', 'OU-DATA-024: offline desktop quota must be Stale even at 5 min old');
    assert.equal(offlineQuota.limits[0].primary.pace.state, 'not_available', 'stale offline quota must suppress live pace');
    assert.equal(offlineQuota.limits[0].primary.pace.projectedUsedBp, null);
    const offlineBalance = await read(driver, 'load_profile_balance', { profileId: deepseekId });
    assert.equal(offlineBalance.observedAtUtc, onlineBalance.observedAtUtc, 'R7: prior balance observation time stays intact');
    assert.deepEqual(offlineBalance.entries, onlineBalance.entries, 'R7: prior balance entries stay intact');

    // Desktop UI shows Offline and Stale, never Current, for the offline account.
    await driver.navigate('accounts');
    await driver.openProfileReadings(clineId);
    await waitFor(
      async () => {
        const text = await driver.execute('return document.body.innerText;');
        return /Offline/.test(text) && /Stale/.test(text);
      },
      'desktop UI shows Offline and Stale for offline account',
    );

    // Tray marks the 5-minute-old offline reading as Stale.
    const offlineTray = await read(driver, 'load_tray');
    const clineTrayOffline = offlineTray.summary.limits.find(l => l.profileId === clineId);
    assert.equal(clineTrayOffline.mark, 'stale', 'OU-DATA-024: tray must mark offline reading Stale');

    // CLI surfaces (status --json, status, statusline, widget, widget --waybar) all report Stale + Offline with no pace.
    const cliJson = JSON.parse(runCli(f, offlineClock, ['status', '--json', '--profile', clineId]));
    assert.equal(cliJson.profiles[0].connectionState, 'offline');
    assert.equal(cliJson.profiles[0].quota.state, 'stale');
    assert.equal(cliJson.profiles[0].quota.windows[0].pace.state, 'not_available');
    for (const cmd of [['status', '--profile', clineId], ['statusline', '--profile', clineId], ['widget', '--profile', clineId]]) {
      const out = runCli(f, offlineClock, cmd);
      assert.ok(out.includes('Stale') && out.includes('Offline'), `${cmd.join(' ')}: ${out}`);
      assert.ok(!/Fast burn|On pace|Idle|projected/.test(out), `${cmd.join(' ')} must hide pace while offline/stale: ${out}`);
    }
    const waybar = JSON.parse(runCli(f, offlineClock, ['widget', '--waybar', '--profile', clineId]));
    assert.equal(waybar.class, 'marked');
    assert.ok(waybar.tooltip.includes('Stale') && waybar.tooltip.includes('Offline'), waybar.tooltip);

    // Immediate repeated requests are suppressed while in offline backoff (OU-MON-012, OU-MON-007/008).
    assert.ok(afterOffline.retryAtMs[clineId] > afterOffline.nowMs, 'offline failure sets backoff retryAtMs');
    const startsBeforeManual = afterOffline.events.filter(e => e.kind === 'start' && e.id === clineId).length;
    await driver.invoke('refresh_provider_quota', { profileId: clineId });
    const afterManual = await step(driver, 'advance', { ms: 1000 });
    assert.equal(
      afterManual.events.filter(e => e.kind === 'start' && e.id === clineId).length,
      startsBeforeManual,
      'OU-MON-012: immediate retry during offline backoff is suppressed',
    );

    // Restart while still offline (2 minutes later -> reading is 7 min old, still < 10 min!):
    // must remain Offline and Stale (never Unknown or Fresh).
    f.clock = '2026-12-19T01:37:00Z';
    driver = await restart();
    await step(driver, 'adapters', { origin: dead });
    assert.equal(await connection(driver, clineId), 'offline');
    const restartedOfflineQuota = await read(driver, 'load_profile_quota', { profileId: clineId });
    assert.equal(restartedOfflineQuota.freshness, 'stale', 'OU-DATA-024: offline reading stays Stale across restart');
    assert.equal(restartedOfflineQuota.limits[0].primary.usedPercent, 13);

    // Come back online -> advance one scheduled cycle past backoff -> Connected + Fresh everywhere!
    await step(driver, 'adapters', { origin: server.origin });
    server.use('cline', 'valid');
    server.use('deepseek', 'valid');
    await step(driver, 'advance', { ms: 5 * 60000 });
    await step(driver, 'settle');

    assert.equal(await connection(driver, clineId), 'connected', 'recovers to connected when online');
    assert.equal(await connection(driver, deepseekId), 'connected', 'balance provider recovers when online');
    const recoveredQuota = await read(driver, 'load_profile_quota', { profileId: clineId });
    assert.equal(recoveredQuota.freshness, 'fresh');
    assert.notEqual(recoveredQuota.collectionRunId, onlineQuota.collectionRunId);
    const recoveredTray = await read(driver, 'load_tray');
    assert.equal(recoveredTray.summary.limits.find(l => l.profileId === clineId).mark, null);
    const recoveredCli = JSON.parse(runCli(f, '2026-12-19T01:42:00Z', ['status', '--json', '--profile', clineId]));
    assert.equal(recoveredCli.profiles[0].connectionState, 'connected');
    assert.equal(recoveredCli.profiles[0].quota.state, 'current');
  } finally {
    await server.close();
  }
}, startSecretService);

// 2. Sleep and wake on Linux (AT-44, OU-MON-013, OU-MON-014, OU-PROC-013, OU-NFR-005, OU-ALERT-014/015).
await journey('sleep-wake-linux', async (driver, restart, f) => {
  const server = await startFakeProviders(fixtures);
  const dead = await closedOrigin();
  const probe = await startDbusProbe(f);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    await setAdapter(driver, 'Cline', true);
    server.use('cline', 'valid');
    server.use('deepseek', 'valid');
    server.use('openrouter', 'valid');
    server.use('kimi', 'expired');

    const clineA = await addKeyProfile(driver, 'cline', 'Cline Wake A');
    const clineB = await addKeyProfile(driver, 'cline', 'Cline Wake B');
    const deepseek = await addKeyProfile(driver, 'deepseek', 'DeepSeek Wake');
    const paused = await addKeyProfile(driver, 'openrouter', 'OpenRouter Paused');
    const archived = await addKeyProfile(driver, 'deepseek', 'DeepSeek Archived');
    const expired = await addKeyProfile(driver, 'kimi', 'Kimi Expired');
    await step(driver, 'advance', { ms: 5000 });
    await step(driver, 'settle');

    await read(driver, 'pause_profile_monitoring', { profileId: paused });
    await read(driver, 'set_profile_archived', { id: archived, archived: true });
    assert.equal(await connection(driver, expired), 'authentication_required');

    // Create a subscription renewing on 2026-12-21 and enable renewal reminders.
    // Clock is 2026-12-19T23:00:00Z (today=12-19, tomorrow=12-20), so 2026-12-21 is NOT due yet.
    await read(driver, 'create_subscription', {
      profileId: clineA,
      input: {
        plan: 'Pro',
        tier: null,
        currency: 'USD',
        price: '20.00',
        intervalUnit: 'month',
        intervalCount: 1,
        startDate: '2026-11-21',
        renewalDate: '2026-12-21',
        endDate: null,
        cancellationDate: null,
        autoRenew: true,
      },
    });
    await read(driver, 'change_workbench', { profileId: clineA, action: { kind: 'renewal', enabled: true } });
    // Pin UTC timezone and disable quiet hours so 23:00Z -> 02:00Z wake delivers the overdue renewal deterministically.
    const prefs = await read(driver, 'load_notification_preferences');
    prefs.reset.timeZone = 'UTC';
    prefs.reset.quietEnabled = false;
    await read(driver, 'save_notification_preferences', { preferences: prefs });
    await step(driver, 'settle');
    const isRenewalNotif = n => /Subscription date 2026-12-21|renew/i.test(n.title + ' ' + n.body);
    assert.equal((await probe.notifications()).filter(isRenewalNotif).length, 0, 'renewal not due before sleep');

    // Sleep 3 hours across midnight (23:00Z -> 02:00Z next day = 36 missed 5-min intervals).
    const reqsBeforeWake = server.requests.length;
    const wakeState = await step(driver, 'event', { kind: 'wake', id: clineA, gapMs: 3 * 3600 * 1000 });
    // Allow 2-second same-provider spacing for the second Cline account, still well under 5 min.
    const afterWake = await step(driver, 'advance', { ms: 5000 });
    const wakeReqs = server.requests.slice(reqsBeforeWake);

    // At most ONE catch-up read per eligible connected profile (3 total, NOT 36 * 3!).
    assert.equal(wakeReqs.filter(r => r.provider === 'cline').length, 2, 'exactly 1 catch-up read per connected Cline profile');
    assert.equal(wakeReqs.filter(r => r.provider === 'deepseek').length, 1, 'exactly 1 catch-up read for connected DeepSeek (0 for archived)');
    assert.equal(wakeReqs.filter(r => r.provider === 'openrouter').length, 0, '0 wake reads for paused profile');
    assert.equal(wakeReqs.filter(r => r.provider === 'kimi').length, 0, '0 wake reads for expired profile');

    // Same-provider starts on wake respect 2-second spacing (OU-MON-002).
    const wakeClineStarts = afterWake.events
      .filter(e => e.kind === 'start' && (e.id === clineA || e.id === clineB) && e.atMs >= wakeState.nowMs)
      .map(e => e.atMs);
    assert.equal(wakeClineStarts.length, 2);
    assert.ok(wakeClineStarts[1] - wakeClineStarts[0] >= 2000, `same-provider wake spacing >= 2s: ${wakeClineStarts}`);

    // Overdue subscription renewal deadline is rechecked ONCE on wake (OU-ALERT-014).
    const notifsAfterFirstWake = (await probe.notifications()).filter(isRenewalNotif);
    assert.equal(notifsAfterFirstWake.length, 1, 'OU-ALERT-014: overdue renewal alert fires once on wake');

    // No missed-interval replay: advancing 294,999 ms (just shy of 5m after wake) sends ZERO requests;
    // advancing 1 ms starts the next routine 5-minute cycle (OU-MON-014, OU-NFR-005).
    const reqsAfterFirstWake = server.requests.length;
    await step(driver, 'advance', { ms: 294999 });
    assert.equal(server.requests.length, reqsAfterFirstWake, 'no catch-up burst before next 5-min interval');
    await step(driver, 'advance', { ms: 2001 });
    assert.ok(server.requests.length > reqsAfterFirstWake, 'normal 5-min cycle resumes after wake');

    // Second wake while OFFLINE (2-hour sleep): old readings stay visible and become Stale (AT-44, OU-DATA-024),
    // and the already-delivered renewal alert is NOT repeated (OU-ALERT-015).
    const savedBeforeSecondSleep = await read(driver, 'load_profile_quota', { profileId: clineA });
    await step(driver, 'adapters', { origin: dead });
    await step(driver, 'event', { kind: 'wake', id: clineA, gapMs: 2 * 3600 * 1000 });
    await step(driver, 'advance', { ms: 5000 });
    const afterOfflineWake = await read(driver, 'load_profile_quota', { profileId: clineA });
    assert.equal(afterOfflineWake.collectionRunId, savedBeforeSecondSleep.collectionRunId, 'old reading survives offline wake');
    assert.equal(afterOfflineWake.freshness, 'stale', 'offline wake marks old reading Stale');
    assert.equal(
      (await probe.notifications()).filter(isRenewalNotif).length,
      1,
      'OU-ALERT-015: past-due renewal reminder must not repeat on second wake',
    );

    // Restart while online: at most 1 immediate read per eligible profile, 0 for paused/archived/expired,
    // and renewal alert still NOT repeated (OU-MON-013, OU-ALERT-013).
    const reqsBeforeRestart = server.requests.length;
    f.clock = '2026-12-20T05:00:00Z';
    driver = await restart();
    await step(driver, 'adapters', { origin: server.origin });
    await step(driver, 'advance', { ms: 5000 });
    const restartReqs = server.requests.slice(reqsBeforeRestart);
    assert.equal(restartReqs.filter(r => r.provider === 'cline').length, 2, '1 restart read per connected Cline');
    assert.equal(restartReqs.filter(r => r.provider === 'deepseek').length, 1, '1 restart read for connected DeepSeek');
    assert.equal(restartReqs.filter(r => r.provider === 'openrouter').length, 0, '0 restart reads for paused');
    assert.equal(restartReqs.filter(r => r.provider === 'kimi').length, 0, '0 restart reads for expired');
    assert.equal(
      (await probe.notifications()).filter(isRenewalNotif).length,
      1,
      'OU-ALERT-013: renewal reminder must not repeat across restart',
    );
  } finally {
    probe.stop();
    await server.close();
  }
}, async f => {
  f.clock = '2026-12-19T23:00:00Z';
  await startSecretService(f);
});

// 3. Expired sign-in (OU-MON-011, OU-ALERT-007, OU-ALERT-013, OU-NFR-006, AT-29, AT-30).
await journey('expired-signin-alert-and-reconnect', async (driver, restart, f) => {
  const server = await startFakeProviders(fixtures);
  const probe = await startDbusProbe(f);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    await setAdapter(driver, 'GitHub Copilot', true);
    server.use('github-copilot', 'valid');
    server.use('deepseek', 'valid');

    // Pin UTC, enable authentication alerts, and disable quiet hours so the 01:05 UTC auth alert delivers immediately to D-Bus too.
    const prefs = await read(driver, 'load_notification_preferences');
    prefs.reset.timeZone = 'UTC';
    prefs.reset.quietEnabled = false;
    prefs.authentication.enabled = true;
    await read(driver, 'save_notification_preferences', { preferences: prefs });

    const copilotId = await addCopilotProfile(driver, server, 'Copilot Expiring');
    const deepseekId = await addKeyProfile(driver, 'deepseek', 'DeepSeek Healthy');
    await step(driver, 'settle');

    const priorQuota = await read(driver, 'load_profile_quota', { profileId: copilotId });
    assert.ok(priorQuota?.limits?.length > 0, 'Copilot has an accepted quota reading before expiry');

    // Expire Copilot credentials (401); DeepSeek remains valid.
    server.use('github-copilot', 'expired');
    await step(driver, 'advance', { ms: 5 * 60000 });
    await step(driver, 'settle');

    assert.equal(await connection(driver, copilotId), 'authentication_required');
    const copilotMon = await monitoringOf(driver, copilotId);
    assert.equal(copilotMon.state, 'paused');
    assert.equal(copilotMon.issue, 'sign_in_required');
    assert.equal(copilotMon.nextReadInSeconds, null);

    // Prior accepted quota survives expired credentials unchanged (OU-NFR-006).
    const keptQuota = await read(driver, 'load_profile_quota', { profileId: copilotId });
    assert.equal(keptQuota.collectionRunId, priorQuota.collectionRunId);
    assert.equal(keptQuota.limits[0].primary.usedPercent, priorQuota.limits[0].primary.usedPercent);

    // Exactly ONE actionable authentication_required alert in alert_history and D-Bus (OU-ALERT-007).
    const alertsAfterExpire = (await read(driver, 'load_alert_history')).events
      .filter(e => e.profileId === copilotId && e.kind === 'authentication_required');
    assert.equal(alertsAfterExpire.length, 1, 'OU-ALERT-007: expired sign-in produces one auth alert in alert history');
    const dbusAuthAlerts = (await probe.notifications()).filter(n => /Copilot Expiring.*sign-in required/i.test(n.title));
    assert.equal(dbusAuthAlerts.length, 1, 'OU-ALERT-007: expired sign-in delivers one D-Bus auth alert');

    // Repeated intervals and manual Refresh send ZERO requests for expired Copilot while DeepSeek continues (OU-MON-011, AT-30).
    const copilotReqsAtPause = server.requests.filter(r => r.provider === 'github-copilot' && r.path.includes('copilot_internal')).length;
    const deepseekReqsBefore = server.requests.filter(r => r.provider === 'deepseek').length;
    await step(driver, 'advance', { ms: 15 * 60000 });
    await driver.invoke('refresh_provider_quota', { profileId: copilotId });
    await step(driver, 'settle');
    assert.equal(
      server.requests.filter(r => r.provider === 'github-copilot' && r.path.includes('copilot_internal')).length,
      copilotReqsAtPause,
      'OU-MON-011: expired profile sends zero requests until reconnect',
    );
    assert.ok(
      server.requests.filter(r => r.provider === 'deepseek').length >= deepseekReqsBefore + 3,
      'AT-30: healthy profile continues polling normally',
    );

    // Across restart: expired Copilot stays paused with 0 requests and no duplicate alert (OU-ALERT-013);
    // DeepSeek gets its automatic restart read.
    const deepseekReqsBeforeRestart = server.requests.filter(r => r.provider === 'deepseek').length;
    f.clock = '2026-12-19T02:00:00Z';
    driver = await restart();
    await step(driver, 'adapters', { origin: server.origin });
    await step(driver, 'advance', { ms: 5000 });
    assert.equal(await connection(driver, copilotId), 'authentication_required');
    const monAfterRestart = await monitoringOf(driver, copilotId);
    assert.ok(['paused', 'stopped'].includes(monAfterRestart.state), `expired profile must not run after restart: ${monAfterRestart.state}`);
    assert.equal(monAfterRestart.nextReadInSeconds, null);
    assert.equal(
      server.requests.filter(r => r.provider === 'github-copilot' && r.path.includes('copilot_internal')).length,
      copilotReqsAtPause,
      'expired profile sends zero requests after restart',
    );
    assert.equal(
      (await read(driver, 'load_alert_history')).events
        .filter(e => e.profileId === copilotId && e.kind === 'authentication_required').length,
      1,
      'OU-ALERT-013: restart does not duplicate auth alert',
    );
    assert.ok(
      server.requests.filter(r => r.provider === 'deepseek').length > deepseekReqsBeforeRestart,
      'healthy profile resumes automatically after restart',
    );

    // Reconnect Copilot with valid sign-in -> returns to Connected, resumes polling, gets fresh reading (OU-MON-011).
    server.use('github-copilot', 'valid');
    await read(driver, 'start_provider_cli_login', { profileId: copilotId, confirmed: true, mode: 'no_browser' });
    await step(driver, 'advance', { ms: 20000 });
    await step(driver, 'settle');
    assert.equal(await connection(driver, copilotId), 'connected', 'reconnected Copilot returns to connected');
    const resumedMon = await monitoringOf(driver, copilotId);
    assert.equal(resumedMon.state, 'running');
    assert.equal(resumedMon.issue, null);
    const refreshedQuota = await read(driver, 'load_profile_quota', { profileId: copilotId });
    assert.notEqual(refreshedQuota.collectionRunId, priorQuota.collectionRunId, 'fresh reading after reconnect');
    const reqsAfterReconnect = server.requests.filter(r => r.provider === 'github-copilot' && r.path.includes('copilot_internal')).length;
    await step(driver, 'advance', { ms: 5 * 60000 });
    assert.equal(
      server.requests.filter(r => r.provider === 'github-copilot' && r.path.includes('copilot_internal')).length,
      reqsAfterReconnect + 1,
      'normal 5-minute schedule resumes after reconnect',
    );
  } finally {
    probe.stop();
    await server.close();
  }
}, startSecretService);
