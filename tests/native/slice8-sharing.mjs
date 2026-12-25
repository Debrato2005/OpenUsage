// Slice 8 backend native acceptance journeys (STRICTLY NON-UI / IPC + Worker + SQLCipher + Secret Service):
// 1. stop-all-sharing-and-leaving (OU-SEC-023, OU-LEAGUE-004, AT-133, R14):
//    One unified sharing list (rank, public_profile, private_sync, leagues, weather) with destinations
//    and lastSentAtMs + one confirmed stop_all_sharing action that revokes Rank/Public Profile/Private Sync,
//    deletes League memberships (recomputing standings and promoting organizer) and Weather votes cleanly,
//    and silences all outbound traffic across clock advances and app restart while preserving local data.
// 2. public-profile-controls-and-device-id (OU-BOARD-009, OU-BOARD-012, OU-BOARD-015, OU-BOARD-016, AT-110, AT-132, R15):
//    Desktop load_public_profile / set_public_profile contract, /u/<login> og:* preview card with strictly
//    OU-BOARD-003 fields, stable device ID surviving reinstall/cleared keyring while XDG_DATA_HOME stays intact,
//    and GitHub login rename following numeric GitHub ID (never email or login string).
// Synthetic data only, virtual clock, private home & Secret Service, real local HTTPS Workers, no sleeps.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startSecretService } from './secret-service.mjs';
import { journey, read, step } from './slice-fixture.mjs';
import {
  ALPHA_GITHUB_ID,
  ALPHA_GITHUB_TOKEN,
  BETA_GITHUB_TOKEN,
  runBoardOp,
  startSlice8Servers,
  syncRank,
  waitScanIdle,
  writeSyntheticClaudeLogs,
} from './slice8-harness.mjs';
import { waitFor } from './webdriver.mjs';

const pin = JSON.parse(await readFile('packaging/ccusage-build.json')).executables['x86_64-unknown-linux-gnu'];
assert.equal(
  createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'),
  pin.sha256,
  'OPENUSAGE_NATIVE_CCUSAGE digest must match packaging/ccusage-build.json',
);

const START = '2026-12-19T00:30:00Z';
const MIN = 60_000;
const HOUR = 60 * MIN;
const PROFILE_ID = '83000000-0000-4000-8000-000000000001';
const usual = k => (k % 12 === 0 ? 0 : 5 * (k % 12) + (Math.floor(k / 12) % 5));

async function prepareSlice8Fixture(fixture, { withWeather = false } = {}) {
  const home = join(fixture.root, 'home');
  const data = join(home, 'data');
  const logs = join(fixture.root, 'logs');
  await mkdir(home, { mode: 0o700 });
  await mkdir(data, { mode: 0o700 });
  await mkdir(logs, { mode: 0o700 });
  await writeSyntheticClaudeLogs(logs, 'slice8-secret-project', [
    { date: '2026-12-17', input: 4000, output: 1000 },
    { date: '2026-12-18', input: 6000, output: 1500 },
  ]);
  const servers = await startSlice8Servers(fixture.root, Date.parse(START), {
    weatherShares: withWeather ? [{ provider: 'codex', plan: 'plus', minutes: 60, yes: 15 }] : [],
  });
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
  return servers;
}

const isSnapshotPut = req => req.method === 'PUT' && /^\/api\/desktops\/[^/]+\/snapshot(?:\/parts\/\d+)?$/.test(req.path);
const isBoardUsagePost = req => req.method === 'POST' && (req.path === '/v1/sync' || req.path === '/v1/weather');

async function enableAllFiveSharing(driver, servers) {
  // 1. Seed local usage + a live Codex profile with 10 complete windows so Weather can vote.
  await read(driver, 'save_local_log_consent', { tools: ['claude'], withdrawn: [] });
  await waitScanIdle(driver);
  const localBefore = await read(driver, 'load_local_usage', { days: 30, period: 'day' });
  assert.equal(localBefore.tools.find(t => t.tool === 'claude')?.totalTokens, '12500');

  await step(driver, 'setup', {
    accounts: [{
      id: PROFILE_ID,
      label: 'Synthetic Codex Sharing',
      provider: 'codex',
      plan: 'Plus',
      durationMs: 1000,
      windowMins: 60,
      resetAtMs: HOUR,
      renews: true,
      usedPercent: usual(0),
      outcomes: Array.from({ length: 160 }, (_, k) => ({ usedPercent: usual(k) })),
    }],
  });
  let elapsed = 0;
  const advanceToReading = async k => {
    const target = 5 * MIN * k + 3000;
    while (elapsed < target) {
      const ms = Math.min(5 * MIN, target - elapsed);
      servers.at(Date.parse(START) + elapsed + ms);
      await step(driver, 'advance', { ms });
      elapsed += ms;
    }
  };
  await advanceToReading(132);
  const expectedSentAtMs = servers.now();

  // 2. Enable all 5 sharing services: Rank, Leagues (multi-member), Public Profile, Weather, Private Sync.
  const joined = await runBoardOp(driver, 'join');
  assert.equal(joined.operation.outcome.state, 'joined');
  const boardToken = servers.board.lastToken();
  assert.ok(boardToken, 'Board join must issue a device token');

  await syncRank(driver, 30);

  // Create a multi-member League and have synthetic friend beta join and sync this week.
  const created = await read(driver, 'league_request', { action: 'create', name: 'Slice8 Crew', alias: 'Alpha' });
  const leagueId = created.league.id;
  const invite = await read(driver, 'league_request', { action: 'invite', league: leagueId });
  const betaDevice = '22222222-2222-4222-8222-222222222222';
  const betaJoin = await servers.board.call('POST', '/v1/join', { 'content-type': 'application/json' }, JSON.stringify({
    githubToken: BETA_GITHUB_TOKEN,
    deviceId: betaDevice,
    listed: false,
  }));
  assert.equal(betaJoin.status, 200);
  const betaToken = (await betaJoin.json()).token;
  const today = new Date(servers.now()).toISOString().slice(0, 10);
  assert.equal((await servers.board.call('POST', '/v1/sync', {
    authorization: `Bearer ${betaToken}`,
    'content-type': 'application/json',
  }, JSON.stringify({
    deviceId: betaDevice,
    rows: [{ date: today, tool: 'codex', model: 'synthetic-model', totalTokens: 5000, estimatedValueMicros: 10000 }],
  }))).status, 200);
  assert.equal((await servers.board.call('POST', '/v1/invites/accept', {
    authorization: `Bearer ${betaToken}`,
    'content-type': 'application/json',
  }, JSON.stringify({ code: invite.code, alias: 'Beta' }))).status, 200);
  const standingsBefore = await read(driver, 'league_request', { action: 'standings', league: leagueId });
  assert.equal(standingsBefore.members.length, 2);

  // Turn on Public Profile via desktop IPC.
  const profileOn = await read(driver, 'set_public_profile', { public: true });
  assert.equal(profileOn.public, true);
  assert.equal((await servers.board.call('GET', '/u/synthetic-user')).status, 200);

  // Opt into Community Weather and submit a vote in the active 3-hour block.
  await read(driver, 'change_workbench', { profileId: PROFILE_ID, action: { kind: 'weather', enabled: true } });
  const weatherView = await read(driver, 'exchange_weather');
  assert.equal(weatherView.voted, true, 'Weather vote must be accepted before checking sharing overview');
  assert.deepEqual(servers.board.savedWeatherVotes(ALPHA_GITHUB_ID), { 'codex|plus|60': false });

  // Link Private Sync, explicitly Start sharing, trigger revision 1 synchronously, and link a browser.
  await read(driver, 'begin_private_sync_link');
  await waitFor(async () => (await read(driver, 'load_private_sync')).state === 'linked', 'private sync linked', 30000);
  await read(driver, 'set_private_sync_sharing', { hiddenAccounts: [], hiddenTools: [], hideLeagues: false });
  await step(driver, 'syncTick');
  await waitFor(async () => (await read(driver, 'load_private_sync')).lastSyncAtMs !== null, 'private sync revision 1', 30000);
  const { desktopId, token: syncDesktopToken } = servers.sync.lastDesktop();
  assert.ok(desktopId && syncDesktopToken);
  await read(driver, 'show_private_sync_qr');
  const linkCode = servers.sync.issuedLinkCodes().at(-1);
  assert.ok(linkCode, 'show_private_sync_qr must issue a link code');
  const redeemed = await servers.sync.call('/api/browsers', {
    method: 'POST',
    headers: { origin: servers.sync.origin, 'content-type': 'application/json' },
    body: JSON.stringify({ code: linkCode }),
  });
  assert.equal(redeemed.status, 201);
  const browserCookie = redeemed.headers.get('set-cookie').split(';')[0];
  assert.equal((await servers.sync.call(`/api/desktops/${desktopId}/snapshot`, { headers: { cookie: browserCookie } })).status, 200);

  return { expectedSentAtMs, boardToken, betaToken, leagueId, desktopId, syncDesktopToken, browserCookie, linkCode };
}

let servers1;
await journey('stop-all-sharing-and-leaving', async (driver, restart) => {
  try {
    const {
      expectedSentAtMs,
      boardToken,
      betaToken,
      leagueId,
      desktopId,
      syncDesktopToken,
      browserCookie,
      linkCode,
    } = await enableAllFiveSharing(driver, servers1);

    // 3. OU-SEC-023: Unified sharing overview lists all 5 services with destinations and exact fixture-clock send times.
    assert.deepEqual(await driver.invoke('load_sharing_overview', { extra: true }), { ok: false, error: 'invalid_arguments' });
    const overview = await read(driver, 'load_sharing_overview');
    const byId = Object.fromEntries(overview.services.map(item => [item.id, item]));
    assert.deepEqual(Object.keys(byId).sort(), ['leagues', 'private_sync', 'public_profile', 'rank', 'weather']);
    for (const id of ['rank', 'public_profile', 'private_sync', 'leagues', 'weather']) {
      assert.equal(byId[id].enabled, true, `${id} must be enabled in load_sharing_overview`);
      assert.equal(
        byId[id].lastSentAtMs,
        expectedSentAtMs,
        `${id} lastSentAtMs must match exact fixture clock ${expectedSentAtMs}`,
      );
    }
    assert.equal(byId.rank.destination, servers1.board.origin);
    assert.equal(byId.leagues.destination, servers1.board.origin);
    assert.equal(byId.weather.destination, servers1.board.origin);
    assert.equal(byId.public_profile.destination, `${servers1.board.origin}/u/synthetic-user`);
    assert.equal(byId.private_sync.destination, servers1.sync.origin);
    const overviewJson = JSON.stringify(overview);
    for (const secret of [ALPHA_GITHUB_TOKEN, boardToken, syncDesktopToken, linkCode]) {
      assert.equal(overviewJson.includes(secret), false, 'sharing overview must never leak credentials');
    }

    // 4. Fail-closed confirmation checks on stop_all_sharing.
    const boardBeforeRefusal = servers1.board.requests().length;
    const syncBeforeRefusal = servers1.sync.requests().length;
    assert.equal((await driver.invoke('stop_all_sharing', { confirmed: false })).ok, false);
    assert.equal((await driver.invoke('stop_all_sharing', { confirmed: true, extra: 1 })).ok, false);
    assert.equal(servers1.board.requests().length, boardBeforeRefusal, 'refused stop_all_sharing sends 0 board requests');
    assert.equal(servers1.sync.requests().length, syncBeforeRefusal, 'refused stop_all_sharing sends 0 sync requests');

    // 5. Execute stop_all_sharing (OU-SEC-023, OU-LEAGUE-004, AT-133, R14).
    const stopped = await read(driver, 'stop_all_sharing', { confirmed: true });
    assert.equal(stopped.stopped, true);
    assert.ok(stopped.services.every(s => s.enabled === false), 'stop_all_sharing must disable every service');

    const overviewAfter = await read(driver, 'load_sharing_overview');
    assert.ok(overviewAfter.services.every(s => s.enabled === false), 'load_sharing_overview must show all services off');
    assert.equal((await read(driver, 'load_leaderboard')).enrollment, 'not_joined');
    assert.equal((await read(driver, 'load_private_sync')).state, 'not_linked');

    // Remote Board Worker state: user deleted, league membership gone & Beta promoted, weather votes deleted, profile 404.
    assert.equal(servers1.board.db.prepare('SELECT count(*) AS n FROM users WHERE github_id = ?').get(ALPHA_GITHUB_ID).n, 0);
    assert.equal(servers1.board.db.prepare('SELECT count(*) AS n FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE l.handle = ?').get(leagueId).n, 1);
    assert.deepEqual(servers1.board.savedWeatherVotes(ALPHA_GITHUB_ID), {});
    assert.equal((await servers1.board.call('GET', '/u/synthetic-user')).status, 404);
    assert.equal((await servers1.board.call('GET', '/v1/listing', { authorization: `Bearer ${boardToken}` })).status, 401);
    const betaLeague = await servers1.board.call('GET', `/v1/leagues/${leagueId}`, { authorization: `Bearer ${betaToken}` });
    assert.equal(betaLeague.status, 200);
    const betaBody = await betaLeague.json();
    assert.equal(betaBody.members.length, 1);
    assert.equal(betaBody.members[0].alias, 'Beta');
    assert.equal(betaBody.members[0].rank, 1);
    assert.equal(betaBody.members[0].organizer, true, 'OU-LEAGUE-004: remaining member promoted to organizer');

    // Remote Private Sync Worker state: desktop token and browser cookie both revoked (401).
    assert.equal((await servers1.sync.call(`/api/desktops/${desktopId}/state`, {
      headers: { authorization: `Bearer ${syncDesktopToken}` },
    })).status, 401);
    assert.equal((await servers1.sync.call('/api/browsers/session', { headers: { cookie: browserCookie } })).status, 401);
    assert.equal((await servers1.sync.call(`/api/desktops/${desktopId}/snapshot`, { headers: { cookie: browserCookie } })).status, 401);

    // 6. Silence trace: advance virtual clock 4h, run syncTick & exchange_weather, restart app -> ZERO outbound requests.
    const boardAfterStop = servers1.board.requests().length;
    const syncAfterStop = servers1.sync.requests().length;
    servers1.at(servers1.now() + 4 * HOUR);
    await step(driver, 'advance', { ms: 4 * HOUR });
    await step(driver, 'syncTick');
    await read(driver, 'exchange_weather');
    assert.equal(servers1.board.requests().length, boardAfterStop, 'zero Board requests after stop_all_sharing');
    assert.equal(servers1.sync.requests().length, syncAfterStop, 'zero Sync requests after stop_all_sharing');

    driver = await restart();
    await read(driver, 'exchange_weather');
    await step(driver, 'syncTick');
    assert.equal(servers1.board.requests().length, boardAfterStop, 'zero Board requests after restart');
    assert.equal(servers1.sync.requests().length, syncAfterStop, 'zero Sync requests after restart');

    // 7. All local data stays intact after Stop all sharing.
    const profilesAfter = await read(driver, 'list_profiles');
    assert.ok(profilesAfter.profiles.some(p => p.id === PROFILE_ID), 'local profiles stay intact');
    const localAfter = await read(driver, 'load_local_usage', { days: 30, period: 'day' });
    assert.equal(localAfter.tools.find(t => t.tool === 'claude')?.totalTokens, '12500', 'local usage stays intact');
    assert.equal(servers1.board.error(), null);
    assert.equal(servers1.sync.error(), null);
  } finally {
    await servers1?.close();
  }
}, async fixture => {
  servers1 = await prepareSlice8Fixture(fixture, { withWeather: true });
});

let servers3;
await journey('stop-all-sharing-board-503', async (driver, restart) => {
  try {
    const { desktopId, syncDesktopToken, browserCookie } = await enableAllFiveSharing(driver, servers3);
    let sawLeave503 = false;
    servers3.board.setFault(entry => {
      if (entry.method === 'POST' && (entry.path === '/v1/leave' || entry.path === '/v1/leave/github')) {
        sawLeave503 = true;
        return { status: 503, body: { error: 'unavailable' } };
      }
      return null;
    });

    const result = await driver.invoke('stop_all_sharing', { confirmed: true });
    assert.equal(sawLeave503, true, 'Board leave 503 fault must be hit during stop_all_sharing');
    assert.equal(
      result.ok === true && result.value?.stopped === true,
      false,
      'OU-SEC-023 / AT-133: stop_all_sharing must not claim full success when Board returns 503',
    );

    // The OTHER services (Private Sync and Weather opt-in) must still stop cleanly.
    assert.equal((await read(driver, 'load_private_sync')).state, 'not_linked');
    assert.equal((await servers3.sync.call(`/api/desktops/${desktopId}/state`, {
      headers: { authorization: `Bearer ${syncDesktopToken}` },
    })).status, 401);
    assert.equal((await servers3.sync.call('/api/browsers/session', { headers: { cookie: browserCookie } })).status, 401);
    const overviewAfter = Object.fromEntries((await read(driver, 'load_sharing_overview')).services.map(s => [s.id, s]));
    assert.equal(overviewAfter.private_sync.enabled, false, 'Private Sync must stop even when Board returns 503');
    assert.equal(overviewAfter.weather.enabled, false, 'Weather must stop even when Board returns 503');

    // Clear fault and verify NO usage/vote leaves afterwards across clock advance and restart.
    servers3.board.setFault(null);
    const boardUsageBefore = servers3.board.requests().filter(isBoardUsagePost).length;
    const syncPutsBefore = servers3.sync.requests().filter(isSnapshotPut).length;
    servers3.at(servers3.now() + 4 * HOUR);
    await step(driver, 'advance', { ms: 4 * HOUR });
    await step(driver, 'syncTick');
    await read(driver, 'exchange_weather');
    driver = await restart();
    await step(driver, 'syncTick');
    await read(driver, 'exchange_weather');
    assert.equal(
      servers3.board.requests().filter(isBoardUsagePost).length,
      boardUsageBefore,
      'no Board usage or weather vote may leave after partial-failure stop_all_sharing',
    );
    assert.equal(
      servers3.sync.requests().filter(isSnapshotPut).length,
      syncPutsBefore,
      'no Private Sync snapshot may leave after partial-failure stop_all_sharing',
    );

    const localAfter = await read(driver, 'load_local_usage', { days: 30, period: 'day' });
    assert.equal(localAfter.tools.find(t => t.tool === 'claude')?.totalTokens, '12500', 'local usage stays intact');
    assert.equal(servers3.board.error(), null);
    assert.equal(servers3.sync.error(), null);
  } finally {
    await servers3?.close();
  }
}, async fixture => {
  servers3 = await prepareSlice8Fixture(fixture, { withWeather: true });
});

let servers4;
await journey('stop-all-sharing-sync-503', async (driver, restart) => {
  try {
    const { boardToken, betaToken, leagueId, desktopId } = await enableAllFiveSharing(driver, servers4);
    let sawRevoke503 = false;
    servers4.sync.setFault(entry => {
      if (entry.method === 'DELETE' && entry.path === `/api/desktops/${desktopId}`) {
        sawRevoke503 = true;
        return { status: 503, body: { error: 'unavailable' } };
      }
      return null;
    });

    const result = await driver.invoke('stop_all_sharing', { confirmed: true });
    assert.equal(sawRevoke503, true, 'Private Sync revoke 503 fault must be hit during stop_all_sharing');
    assert.equal(
      result.ok === true && result.value?.stopped === true,
      false,
      'OU-SEC-023 / AT-133: stop_all_sharing must not claim full success when Sync returns 503',
    );

    // The OTHER services (Board: Rank, Public Profile, Leagues, Weather) must still stop cleanly.
    assert.equal((await read(driver, 'load_leaderboard')).enrollment, 'not_joined');
    assert.equal(servers4.board.db.prepare('SELECT count(*) AS n FROM users WHERE github_id = ?').get(ALPHA_GITHUB_ID).n, 0);
    assert.equal(servers4.board.db.prepare('SELECT count(*) AS n FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE l.handle = ?').get(leagueId).n, 1);
    assert.deepEqual(servers4.board.savedWeatherVotes(ALPHA_GITHUB_ID), {});
    assert.equal((await servers4.board.call('GET', '/u/synthetic-user')).status, 404);
    assert.equal((await servers4.board.call('GET', '/v1/listing', { authorization: `Bearer ${boardToken}` })).status, 401);
    const betaLeague = await (await servers4.board.call('GET', `/v1/leagues/${leagueId}`, { authorization: `Bearer ${betaToken}` })).json();
    assert.equal(betaLeague.members[0].organizer, true, 'OU-LEAGUE-004: remaining member promoted despite Sync 503');
    const overviewAfter = Object.fromEntries((await read(driver, 'load_sharing_overview')).services.map(s => [s.id, s]));
    for (const id of ['rank', 'public_profile', 'leagues', 'weather']) {
      assert.equal(overviewAfter[id].enabled, false, `${id} must stop even when Private Sync returns 503`);
    }

    // Clear fault and verify NO usage leaves afterwards across clock advance and restart.
    servers4.sync.setFault(null);
    const boardAfterStop = servers4.board.requests().length;
    const syncPutsBefore = servers4.sync.requests().filter(isSnapshotPut).length;
    servers4.at(servers4.now() + 4 * HOUR);
    await step(driver, 'advance', { ms: 4 * HOUR });
    await step(driver, 'syncTick');
    await read(driver, 'exchange_weather');
    driver = await restart();
    await step(driver, 'syncTick');
    await read(driver, 'exchange_weather');
    assert.equal(servers4.board.requests().length, boardAfterStop, 'zero Board requests after partial-failure stop_all_sharing');
    assert.equal(
      servers4.sync.requests().filter(isSnapshotPut).length,
      syncPutsBefore,
      'no Private Sync snapshot may leave after partial-failure stop_all_sharing',
    );

    const localAfter = await read(driver, 'load_local_usage', { days: 30, period: 'day' });
    assert.equal(localAfter.tools.find(t => t.tool === 'claude')?.totalTokens, '12500', 'local usage stays intact');
    assert.equal(servers4.board.error(), null);
    assert.equal(servers4.sync.error(), null);
  } finally {
    await servers4?.close();
  }
}, async fixture => {
  servers4 = await prepareSlice8Fixture(fixture, { withWeather: true });
});

let servers2;
await journey('public-profile-controls-and-device-id', async (driver, restart) => {
  try {
    await read(driver, 'save_local_log_consent', { tools: ['claude'], withdrawn: [] });
    await waitScanIdle(driver);

    // 1. Before joining Rank: load_public_profile reports not joined, set_public_profile fails closed with 0 requests.
    const beforeRequests = servers2.board.requests().length;
    assert.deepEqual(await driver.invoke('load_public_profile', { extra: 1 }), { ok: false, error: 'invalid_arguments' });
    const unjoined = await read(driver, 'load_public_profile');
    assert.deepEqual(unjoined, { joined: false, public: false, login: null, url: null, preview: null });
    assert.deepEqual(await driver.invoke('set_public_profile', { public: true }), { ok: false, error: 'not_joined' });
    assert.equal(servers2.board.requests().length, beforeRequests, 'unjoined public profile checks make 0 requests');

    // 2. Join Rank -> public profile defaults to OFF, /u/synthetic-user is 404.
    const joined = await runBoardOp(driver, 'join');
    assert.equal(joined.operation.outcome.state, 'joined');
    const firstDeviceId = servers2.board.joins()[0];
    assert.match(firstDeviceId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const joinedOff = await read(driver, 'load_public_profile');
    assert.equal(joinedOff.joined, true);
    assert.equal(joinedOff.public, false);
    assert.equal(joinedOff.login, 'synthetic-user');
    assert.equal(joinedOff.url, `${servers2.board.origin}/u/synthetic-user`);
    assert.equal((await servers2.board.call('GET', '/u/synthetic-user')).status, 404);

    // 3. Sync local usage, toggle Public Profile ON -> preview and /u/synthetic-user carry strictly OU-BOARD-003 fields.
    await syncRank(driver, 30);
    const enabled = await read(driver, 'set_public_profile', { public: true });
    assert.equal(enabled.joined, true);
    assert.equal(enabled.public, true);
    assert.equal(enabled.url, `${servers2.board.origin}/u/synthetic-user`);
    assert.ok(enabled.preview, 'preview data contract must be populated after Rank sync');
    assert.deepEqual(Object.keys(enabled.preview).sort(), ['activeDays', 'days', 'estimatedValueMicros', 'lastActive', 'login', 'totalTokens', 'windowEnd']);
    assert.equal(enabled.preview.windowEnd, START.slice(0, 10));
    assert.deepEqual(enabled.preview.days, [
      { date: '2026-12-17', totalTokens: '5000' },
      { date: '2026-12-18', totalTokens: '7500' },
    ]);
    assert.deepEqual((await read(driver, 'load_public_profile')).preview, enabled.preview);
    assert.equal(enabled.preview.login, 'synthetic-user');
    assert.equal(enabled.preview.totalTokens, '12500');
    assert.equal(enabled.preview.activeDays, '2');
    assert.equal(enabled.preview.lastActive, '2026-12-18');

    const profileRes = await servers2.board.call('GET', '/u/synthetic-user');
    assert.equal(profileRes.status, 200);
    const html = await profileRes.text();
    assert.match(html, /property="og:type"/);
    assert.match(html, /property="og:title"/);
    assert.match(html, /property="og:description"/);
    assert.match(html, /@synthetic-user/);
    assert.match(html, /12,500/);
    for (const forbidden of ['claude-sonnet', 'slice8-secret-project', firstDeviceId, ALPHA_GITHUB_TOKEN, '@example']) {
      assert.equal(html.includes(forbidden), false, `public profile HTML must never contain ${forbidden}`);
    }

    // 4. Toggle Public Profile OFF -> /u/synthetic-user returns 404 while Rank standings remain intact.
    const disabled = await read(driver, 'set_public_profile', { public: false });
    assert.equal(disabled.public, false);
    assert.equal((await servers2.board.call('GET', '/u/synthetic-user')).status, 404);
    const boardAfterOff = await (await servers2.board.call('GET', '/v1/leaderboard?period=30d&metric=tokens')).json();
    assert.equal(boardAfterOff.entries.some(e => e.login === 'synthetic-user'), true, 'disabling public profile keeps Rank standings');

    // 5. OU-BOARD-009 / AT-132: Stable device ID survives reinstall/cleared credential while XDG_DATA_HOME stays intact.
    const forgot = await runBoardOp(driver, 'forget');
    assert.equal(forgot.operation.outcome.state, 'forgotten');
    driver = await restart();
    assert.equal((await read(driver, 'load_leaderboard')).enrollment, 'not_joined');
    const rejoined = await runBoardOp(driver, 'join');
    assert.equal(rejoined.operation.outcome.state, 'joined');
    assert.equal(
      servers2.board.joins().at(-1),
      firstDeviceId,
      'OU-BOARD-009 / AT-132: rejoining after cleared credential/reinstall must reuse the same stable device ID',
    );

    // 6. OU-BOARD-016 / AT-132: GitHub login rename follows numeric GitHub user ID (never email or login string).
    servers2.setAlphaLogin('renamed-user');
    const reconnected = await runBoardOp(driver, 'reconnect');
    assert.equal(reconnected.operation.outcome.state, 'joined');
    assert.equal(reconnected.operation.outcome.login, 'renamed-user');
    assert.equal(servers2.board.joins().at(-1), firstDeviceId);

    const renamedPublic = await read(driver, 'set_public_profile', { public: true });
    assert.equal(renamedPublic.login, 'renamed-user');
    assert.equal(renamedPublic.url, `${servers2.board.origin}/u/renamed-user`);
    assert.equal((await servers2.board.call('GET', '/u/synthetic-user')).status, 404, 'old login URL must 404 after rename');
    const renamedHtml = await (await servers2.board.call('GET', '/u/renamed-user')).text();
    assert.match(renamedHtml, /@renamed-user/);
    assert.match(renamedHtml, /12,500/, 'synced history must follow GitHub numeric ID across login rename');
    assert.equal(servers2.board.error(), null);
  } finally {
    await servers2?.close();
  }
}, async fixture => {
  servers2 = await prepareSlice8Fixture(fixture, { withWeather: false });
});
