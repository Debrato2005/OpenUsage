// Slice 8a frozen acceptance journeys:
// 1. Compare layout (`roster_layout`: hidden accounts, order, direction) survives encrypted backup
//    restore and pre-restore checkpoint undo, and clears stale layout when absent (OU-FLEET-001,
//    OU-BACKUP-001, OU-BACKUP-008).
// 2. Monitoring Pause persists across full app restarts for both Codex (real UI controls, SC-057)
//    and non-Codex scheduled adapters (`openrouter` / `deepseek`), keeps local views available,
//    keeps paused accounts eligible to resume without re-signing in, isolates explicit pause from
//    adapter enable/disable toggles, and resumes automatically after Start monitoring (OU-MON-015,
//    SC-057).
//
// Synthetic data in private temporary homes only. No network, no sleeps, no real credentials.
import assert from 'node:assert/strict';
import { chmod, copyFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixtures, startFakeProviders } from '../contract/adapters/fake-server.mjs';
import { startSecretService } from './secret-service.mjs';
import { journey, read, setAdapter, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const providers = join(dirname(fileURLToPath(import.meta.url)), '../../crates/openusage-codex/tests/fixtures');
const fixtures = await loadFixtures();
const BACKUP_PASSWORD = 'OpenUsage synthetic slice8a backup password 2026';

const home = (f, id) => join(dirname(f.database), 'profiles', id);
const monitoring = async (driver, id) =>
  (await read(driver, 'load_monitoring')).profiles.find(p => p.profileId === id);
const runId = async (driver, id) =>
  (await read(driver, 'load_profile_quota', { profileId: id }))?.collectionRunId ?? null;
const connection = async (driver, id) =>
  (await read(driver, 'list_profiles')).profiles.find(p => p.id === id).connectionState;

async function openCompare(driver) {
  await driver.navigate('overview');
  await driver.openScene('left', 'Compare');
  await waitFor(
    async () => driver.execute('return document.querySelector("[data-quota-compare]")?.getAttribute("aria-busy")==="false";'),
    'loaded Compare view',
  );
}

async function shownAccounts(driver) {
  return driver.execute(
    'return [...document.querySelectorAll("[data-quota-compare] [data-quota-compare-account]")].map(n => n.getAttribute("data-quota-compare-account"));',
  );
}

async function compareDirection(driver, value = null) {
  return driver.execute(`
    const field = [...document.querySelectorAll('[data-quota-compare] select')]
      .find(el => /show quota/i.test([...el.labels].map(l => l.innerText).join(' ')));
    if (!field) return null;
    if (arguments[0] !== null) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, arguments[0]);
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return field.value;`, [value]);
}

async function savesLayout(driver, change) {
  const before = JSON.stringify(await read(driver, 'load_roster_layout'));
  await change();
  await waitFor(
    async () => JSON.stringify(await read(driver, 'load_roster_layout')) !== before,
    'saved roster layout',
  );
  return read(driver, 'load_roster_layout');
}

async function toggleHidden(driver, label) {
  return driver.execute(`
    const view = document.querySelector('[data-quota-compare]');
    const picker = view.querySelector('details');
    picker.open = true;
    const box = [...picker.querySelectorAll('label')]
      .find(l => l.textContent.includes(arguments[0]))?.querySelector('input[type=checkbox]');
    if (!box) return null;
    box.click();
    return box.checked;`, [label]);
}

async function moveUp(driver, profileId) {
  return driver.execute(`
    const b = [...document.querySelectorAll('[data-quota-compare-account="' + arguments[0] + '"] button')]
      .find(el => /^Move\\b.*\\bup$/i.test(el.getAttribute('aria-label') || el.textContent.trim()));
    if (!b) return false;
    b.click();
    return true;`, [profileId]);
}

async function clickResetLayout(driver) {
  return driver.execute(`
    const b = [...document.querySelectorAll('[data-quota-compare] button')]
      .find(el => el.textContent.trim() === 'Reset layout');
    if (!b) return false;
    b.click();
    return true;`);
}

// 1. OU-FLEET-001, OU-BACKUP-001, OU-BACKUP-008: Compare layout in encrypted backup & checkpoint restore.
await journey('restore-roster-layout', async (driver, restart) => {
  const created = [];
  for (const label of ['Alpha', 'Beta', 'Gamma']) {
    const view = await read(driver, 'create_profile', { label });
    created.push(view.profiles.find(p => p.label === label).id);
  }
  const [alpha, beta, gamma] = created;

  // Before any Compare layout change, roster_layout is absent (null): create Backup Empty.
  assert.equal(await read(driver, 'load_roster_layout'), null);
  const backupEmpty = (await read(driver, 'create_backup', { password: BACKUP_PASSWORD })).fileName;

  await openCompare(driver);
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([alpha, beta, gamma]),
    'initial Compare rows',
  );

  // Configure Layout A: hide Gamma, move Beta above Alpha, switch direction to 'used'.
  await savesLayout(driver, () => toggleHidden(driver, 'Gamma'));
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([alpha, beta]),
    'Gamma hidden',
  );
  await savesLayout(driver, () => moveUp(driver, beta));
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([beta, alpha]),
    'Beta moved up',
  );
  const layoutA = await savesLayout(driver, () => compareDirection(driver, 'used'));
  assert.deepEqual(layoutA, { hidden: [gamma], order: [beta, alpha, gamma], direction: 'used' });

  const backupA = (await read(driver, 'create_backup', { password: BACKUP_PASSWORD })).fileName;
  assert.notEqual(backupEmpty, backupA);

  // Reset layout in UI, then configure Layout B (distinct from Layout A): hide Alpha, move Gamma above Beta, keep 'left'.
  await savesLayout(driver, () => clickResetLayout(driver));
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([alpha, beta, gamma]),
    'default layout after reset',
  );
  assert.equal(await compareDirection(driver), 'left');

  // Configure Layout B (distinct from Layout A): hide Alpha, move Gamma above Beta, keep 'left'.
  await savesLayout(driver, () => toggleHidden(driver, 'Alpha'));
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([beta, gamma]),
    'Alpha hidden',
  );
  const layoutB = await savesLayout(driver, () => moveUp(driver, gamma));
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([gamma, beta]),
    'Gamma moved up',
  );
  assert.equal(layoutB.direction, 'left');
  assert.deepEqual(layoutB.hidden, [alpha]);

  // Restore Backup A over Layout B (saves pre-restore checkpoint of Layout B).
  const previewA = await read(driver, 'prepare_restore_preview', {
    fileName: backupA,
    password: BACKUP_PASSWORD,
  });
  const checkpointB = previewA.checkpoint.id;
  await read(driver, 'apply_restore', { previewId: previewA.previewId, confirmed: true });

  // Layout A must be active in storage immediately, in Compare UI, and after restart.
  assert.deepEqual(await read(driver, 'load_roster_layout'), layoutA, 'Backup A restores Compare layout');
  driver = await restart();
  await openCompare(driver);
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([beta, alpha]),
    'Compare UI shows restored Layout A after restart',
  );
  assert.equal(await compareDirection(driver), 'used');

  // Restore Backup Empty (no saved roster_layout) over Layout A -> stale Layout A must be cleared.
  const previewEmpty = await read(driver, 'prepare_restore_preview', {
    fileName: backupEmpty,
    password: BACKUP_PASSWORD,
  });
  await read(driver, 'apply_restore', { previewId: previewEmpty.previewId, confirmed: true });
  assert.equal(await read(driver, 'load_roster_layout'), null, 'Backup without layout clears stale layout');
  driver = await restart();
  await openCompare(driver);
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([alpha, beta, gamma]),
    'Compare UI shows default layout after empty-layout restore',
  );
  assert.equal(await compareDirection(driver), 'left');

  // Checkpoint undo to checkpointB restores Layout B (and creates a checkpoint of the empty layout).
  const previewUndoB = await read(driver, 'prepare_checkpoint_restore_preview', { checkpointId: checkpointB });
  const checkpointEmpty = previewUndoB.checkpoint.id;
  await read(driver, 'apply_restore', { previewId: previewUndoB.previewId, confirmed: true });
  assert.deepEqual(await read(driver, 'load_roster_layout'), layoutB, 'Checkpoint restore restores Layout B');
  driver = await restart();
  await openCompare(driver);
  await waitFor(
    async () => JSON.stringify(await shownAccounts(driver)) === JSON.stringify([gamma, beta]),
    'Compare UI shows checkpoint Layout B after restart',
  );
  assert.equal(await compareDirection(driver), 'left');

  // Checkpoint undo to checkpointEmpty clears Layout B back to default.
  const previewUndoEmpty = await read(driver, 'prepare_checkpoint_restore_preview', { checkpointId: checkpointEmpty });
  await read(driver, 'apply_restore', { previewId: previewUndoEmpty.previewId, confirmed: true });
  assert.equal(await read(driver, 'load_roster_layout'), null, 'Empty checkpoint clears stale Layout B');
});

async function installExecutable(source, target) {
  await copyFile(source, target);
  await chmod(target, 0o700);
  return target;
}

async function prepareCodex(f) {
  f.clock = null;
  const desktop = join(f.root, 'desktop');
  await mkdir(desktop, { mode: 0o700 });
  f.application = await installExecutable(process.env.OPENUSAGE_NATIVE_BINARY, join(desktop, 'openusage-desktop'));
  await installExecutable(join(providers, 'synthetic-collection-provider.py'), join(desktop, 'openusage-codex'));
  f.collection = await installExecutable(join(providers, 'synthetic-collection-provider.py'), join(f.root, 'collection-provider'));
}

async function observedCodex(f, id) {
  const rows = [];
  try {
    rows.push(
      ...(await readFile(join(home(f, id), 'synthetic-collection-observations.jsonl'), 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map(JSON.parse),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return {
    starts: rows.filter(r => r.kind === 'start' && r.arguments[0] === 'app-server').length,
    reads: rows.filter(r => r.kind === 'request' && r.request.method === 'account/rateLimits/read').length,
  };
}

async function signInCodex(driver, f, label, approvalId) {
  const profileId = (await read(driver, 'create_profile', { label })).profiles.find(p => p.label === label).id;
  const config = join(home(f, profileId), 'synthetic-collection-config.json');
  await writeFile(config + '.next', JSON.stringify({ mode: 'success', requireLogin: true }), { mode: 0o600 });
  await rename(config + '.next', config);
  const { attemptId } = await read(driver, 'begin_profile_login', {
    profileId,
    approvalId,
    flow: 'device_code',
    confirmed: true,
  });
  await read(driver, 'await_profile_login_prompt', { profileId, attemptId });
  await read(driver, 'complete_profile_login', { profileId, attemptId });
  assert.equal(await connection(driver, profileId), 'connected');
  return profileId;
}

async function waitForReading(driver, id, previous, label) {
  await waitFor(async () => {
    const current = await runId(driver, id);
    return current !== null && current !== previous && !(await monitoring(driver, id)).readingActive;
  }, label, 45000);
  return runId(driver, id);
}

const present = (driver, selector) => driver.execute(
  'const n=document.querySelector(arguments[0]);return Boolean(n&&!n.disabled&&n.getClientRects().length);',
  [selector],
);

// 2. OU-MON-015, SC-057: Codex Pause persists across restart, keeps local viewing working,
//    stays eligible to resume without re-sign-in, survives adapter off/on toggle, and clears on Start monitoring.
await journey('pause-persists-codex', async (driver, restart, f) => {
  const candidate = await read(driver, 'inspect_provider_executable', { path: f.collection });
  assert.equal(candidate.sourceKind, 'test_fixture');
  const { approvalId } = await read(driver, 'approve_provider_executable', {
    candidateId: candidate.candidateId,
    confirmed: true,
  });

  const paused = await signInCodex(driver, f, 'Paused Codex', approvalId);
  const running = await signInCodex(driver, f, 'Running Codex', approvalId);
  const pausedFirst = await waitForReading(driver, paused, null, 'initial reading for Paused Codex');
  const runningFirst = await waitForReading(driver, running, null, 'initial reading for Running Codex');

  // Pause via the real UI button.
  await driver.openProfileOptions(paused);
  await waitFor(() => present(driver, `[data-monitoring-pause="${paused}"]`), 'Pause button');
  await driver.click(`[data-monitoring-pause="${paused}"]`);
  await waitFor(async () => (await monitoring(driver, paused)).state === 'paused', 'Paused Codex paused');
  assert.equal((await monitoring(driver, paused)).nextReadInSeconds, null);
  assert.equal((await monitoring(driver, paused)).issue, null);

  await driver.stop();
  const beforePaused = await observedCodex(f, paused);
  const beforeRunning = await observedCodex(f, running);

  // Restart 1: Running Codex reads automatically; Paused Codex stays paused with zero reads,
  // retains local viewing, and remains eligible for Start monitoring.
  driver = await restart();
  const runningSecond = await waitForReading(driver, running, runningFirst, 'Running Codex automatic restart read');
  await waitFor(
    async () => (await monitoring(driver, running)).nextReadInSeconds <= 290,
    'ten seconds after Running Codex restart read',
    30000,
  );
  assert.deepEqual(
    await observedCodex(f, running),
    { starts: beforeRunning.starts + 1, reads: beforeRunning.reads + 1 },
    'Running Codex gets its single automatic restart read',
  );
  assert.deepEqual(
    await observedCodex(f, paused),
    beforePaused,
    'Paused Codex must not start or read after restart',
  );
  const pausedAfter = await monitoring(driver, paused);
  assert.equal(pausedAfter.state, 'paused', 'Paused Codex stays paused after restart');
  assert.equal(pausedAfter.nextReadInSeconds, null);
  assert.equal(pausedAfter.issue, null);
  assert.equal(pausedAfter.eligible, true, 'Paused Codex remains eligible for Start monitoring after restart');

  // OU-MON-015: local viewing still works while paused after restart.
  assert.equal(await runId(driver, paused), pausedFirst, 'saved reading stays intact');
  await driver.openProfileReadings(paused);
  await waitFor(
    () => driver.execute(
      'return Boolean(document.querySelector(arguments[0])?.textContent.includes("75%"));',
      [`[data-quota-saved="${paused}"]`],
    ),
    'saved reading visible on screen while paused',
  );

  // Toggling the provider switch in Settings must not silently unpause an explicitly paused account.
  await setAdapter(driver, 'Codex app-server', false);
  await setAdapter(driver, 'Codex app-server', true);
  assert.equal((await monitoring(driver, paused)).state, 'paused', 'adapter toggle preserves explicit pause');
  assert.deepEqual(await observedCodex(f, paused), beforePaused, 'adapter toggle triggers no read on paused account');

  // Clicking Start monitoring resumes immediately without re-approving or re-signing in.
  await driver.openProfileOptions(paused);
  await waitFor(() => present(driver, `[data-monitoring-start="${paused}"]`), 'enabled Start monitoring button');
  await driver.click(`[data-monitoring-start="${paused}"]`);
  const pausedResumed = await waitForReading(driver, paused, pausedFirst, 'reading after Start monitoring');
  assert.equal((await monitoring(driver, paused)).state, 'running');
  assert.deepEqual(
    await observedCodex(f, paused),
    { starts: beforePaused.starts + 1, reads: beforePaused.reads + 1 },
  );

  // Restart 2: once unpaused via Start monitoring, the account resumes automatically on restart.
  await driver.stop();
  const beforeRestart2 = await observedCodex(f, paused);
  driver = await restart();
  const pausedRestart2 = await waitForReading(driver, paused, pausedResumed, 'automatic read after unpaused restart');
  assert.equal((await monitoring(driver, paused)).state, 'running');
  assert.deepEqual(
    await observedCodex(f, paused),
    { starts: beforeRestart2.starts + 1, reads: beforeRestart2.reads + 1 },
  );

  // Edge case: when ALL connected Codex accounts are paused, restart still prepares the companion so
  // Start monitoring remains enabled while performing zero reads.
  await read(driver, 'pause_profile_monitoring', { profileId: paused });
  await read(driver, 'pause_profile_monitoring', { profileId: running });
  await waitFor(
    async () => !(await monitoring(driver, running)).readingActive
      && !(await monitoring(driver, paused)).readingActive,
    'paused accounts idle before all-paused restart',
    20000,
  );
  const runningBeforeAllPaused = await runId(driver, running);
  await driver.stop();
  const beforeAllPaused = [await observedCodex(f, paused), await observedCodex(f, running)];
  driver = await restart();
  await waitFor(
    async () => (await monitoring(driver, paused)).eligible === true
      && (await monitoring(driver, running)).eligible === true,
    'all-paused Codex accounts become eligible after companion preparation',
    20000,
  );
  for (const id of [paused, running]) {
    const st = await monitoring(driver, id);
    assert.equal(st.state, 'paused');
    assert.equal(st.nextReadInSeconds, null);
    assert.equal(st.issue, null);
  }
  assert.deepEqual(
    [await observedCodex(f, paused), await observedCodex(f, running)],
    beforeAllPaused,
    'zero Codex reads when all accounts are paused at launch',
  );
  await driver.openProfileOptions(paused);
  await waitFor(() => present(driver, `[data-monitoring-start="${paused}"]`), 'Start monitoring enabled when all paused');
  await driver.click(`[data-monitoring-start="${paused}"]`);
  await waitForReading(driver, paused, pausedRestart2, 'reading after resuming from all-paused restart');
  assert.equal(await runId(driver, running), runningBeforeAllPaused, 'second paused account stays untouched');
  assert.deepEqual(await observedCodex(f, running), beforeAllPaused[1]);

  // SC-065 point 4 (R3): a fresh sign-in clears any prior pause for that profile, also after the next restart.
  const freshCandidate = await read(driver, 'inspect_provider_executable', { path: f.collection });
  assert.equal(freshCandidate.sourceKind, 'test_fixture');
  const { approvalId: freshApproval } = await read(driver, 'approve_provider_executable', {
    candidateId: freshCandidate.candidateId,
    confirmed: true,
  });
  const { attemptId } = await read(driver, 'begin_profile_login', {
    profileId: running,
    approvalId: freshApproval,
    flow: 'device_code',
    confirmed: true,
  });
  await read(driver, 'await_profile_login_prompt', { profileId: running, attemptId });
  await read(driver, 'complete_profile_login', { profileId: running, attemptId });
  const runningAfterSignIn = await waitForReading(
    driver,
    running,
    runningBeforeAllPaused,
    'reading after fresh sign-in on paused account',
  );
  assert.equal((await monitoring(driver, running)).state, 'running', 'fresh sign-in resumes paused account');

  await driver.stop();
  const beforeSignInRestart = await observedCodex(f, running);
  driver = await restart();
  await waitForReading(
    driver,
    running,
    runningAfterSignIn,
    'automatic read after restart following fresh sign-in',
  );
  assert.equal((await monitoring(driver, running)).state, 'running', 'fresh sign-in cleared persisted pause');
  assert.deepEqual(
    await observedCodex(f, running),
    { starts: beforeSignInRestart.starts + 1, reads: beforeSignInRestart.reads + 1 },
  );
}, prepareCodex);

// 3. OU-MON-015, SC-057 ("Today the other tools resume"): non-Codex scheduled adapter Pause
//    persists across restart, keeps local balance readable, survives adapter off/on toggle,
//    and resumes via start_profile_monitoring (clearing persisted pause for the next restart).
await journey('pause-persists-adapter', async (driver, restart, f) => {
  const server = await startFakeProviders(fixtures);
  try {
    await step(driver, 'adapters', { origin: server.origin });
    server.use('openrouter', 'valid');
    server.use('deepseek', 'valid');

    const addKeyed = async (provider, label) => {
      const view = await read(driver, 'create_profile', {
        provider,
        label,
        apiKey: `ou8a-synthetic-${provider}-${label.toLowerCase().replace(/\s+/g, '-')}-key`,
      });
      return view.profiles.find(p => p.label === label).id;
    };
    const paused = await addKeyed('openrouter', 'Paused OpenRouter');
    const running = await addKeyed('deepseek', 'Running DeepSeek');

    await step(driver, 'settle');
    const savedBalance = await read(driver, 'load_profile_balance', { profileId: paused });
    assert.ok(savedBalance?.entries?.length > 0, 'initial OpenRouter balance saved');

    await read(driver, 'pause_profile_monitoring', { profileId: paused });
    const pausedBefore = await monitoring(driver, paused);
    assert.equal(pausedBefore.state, 'paused');
    assert.equal(pausedBefore.nextReadInSeconds, null);
    assert.equal(pausedBefore.issue, null);

    // Advance 10 minutes before restart: only deepseek reads.
    const countBefore = server.requests.filter(r => r.provider === 'openrouter').length;
    await step(driver, 'advance', { ms: 600_000 });
    assert.equal(
      server.requests.filter(r => r.provider === 'openrouter').length,
      countBefore,
      'paused OpenRouter sends no scheduled requests before restart',
    );

    // Restart 1: OpenRouter must stay paused with zero requests while DeepSeek resumes at t=0.
    f.clock = '2026-12-19T03:00:00Z';
    driver = await restart();
    const sentAtRestart = server.requests.length;
    const afterBoot = await step(driver, 'adapters', { origin: server.origin });
    const bootStarts = afterBoot.events.filter(e => e.kind === 'start').map(e => [e.id, e.atMs]);
    assert.deepEqual(bootStarts, [[running, 0]], 'only the running adapter starts on restart');

    await step(driver, 'advance', { ms: 600_000 });
    assert.deepEqual(
      server.requests.slice(sentAtRestart).filter(r => r.provider === 'openrouter'),
      [],
      'paused non-Codex adapter sends zero requests across restart and two intervals',
    );
    assert.ok(
      server.requests.slice(sentAtRestart).filter(r => r.provider === 'deepseek').length >= 3,
      'unpaused adapter keeps its 5-minute schedule after restart',
    );

    const pausedStatus = await monitoring(driver, paused);
    assert.equal(pausedStatus.state, 'paused', 'non-Codex adapter remains paused after restart');
    assert.equal(pausedStatus.nextReadInSeconds, null);
    assert.equal(pausedStatus.issue, null);
    assert.equal(pausedStatus.eligible, true, 'paused non-Codex adapter is eligible to resume');
    assert.deepEqual(
      await read(driver, 'load_profile_balance', { profileId: paused }),
      savedBalance,
      'OU-MON-015: local saved balance remains viewable while paused after restart',
    );

    // Toggling the tool switch in Settings must not unpause an explicitly paused account.
    await setAdapter(driver, 'OpenRouter', false);
    await setAdapter(driver, 'OpenRouter', true);
    await step(driver, 'advance', { ms: 300_000 });
    assert.equal((await monitoring(driver, paused)).state, 'paused');
    assert.deepEqual(
      server.requests.slice(sentAtRestart).filter(r => r.provider === 'openrouter'),
      [],
      'adapter off/on toggle keeps explicit pause intact',
    );

    // Resuming via start_profile_monitoring (without Codex approvalId) restarts scheduled reads.
    const resumed = await read(driver, 'start_profile_monitoring', { profileId: paused });
    assert.equal(resumed.profiles.find(p => p.profileId === paused)?.state, 'running');
    await step(driver, 'advance', { ms: 300_000 });
    const afterResumeCount = server.requests.slice(sentAtRestart).filter(r => r.provider === 'openrouter').length;
    assert.ok(afterResumeCount >= 2, `expected immediate + scheduled OpenRouter reads after resume, got ${afterResumeCount}`);

    // Restart 2: once unpaused, OpenRouter starts automatically on restart again.
    f.clock = '2026-12-19T05:00:00Z';
    driver = await restart();
    const afterRestart2 = await step(driver, 'adapters', { origin: server.origin });
    const startedIds = new Set(afterRestart2.events.filter(e => e.kind === 'start').map(e => e.id));
    assert.ok(startedIds.has(paused), 'unpaused non-Codex adapter resumes automatically on next restart');
    assert.ok(startedIds.has(running), 'other running adapter still starts on next restart');
  } finally {
    await server.close();
  }
}, startSecretService);
