import { sourceCommit } from './source-revision.mjs';
import { EXPECTED_SCHEMA_VERSION, EXPECTED_TABLE_COUNT } from './schema.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { CODEX_SENTINEL, createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';
import { loginVerifierDigest, runLoginVerifier } from './login-verifier.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const repository = resolve(process.env.OPENUSAGE_NATIVE_SOURCE_ROOT ?? join(harness, '../..'));
assert.ok(process.env.OPENUSAGE_NATIVE_BINARY && process.env.OPENUSAGE_LOGIN_VERIFIER, 'Select frozen application and oracle artifacts.');
let application = resolve(process.env.OPENUSAGE_NATIVE_BINARY);
const verifier = resolve(process.env.OPENUSAGE_LOGIN_VERIFIER);
const output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE ?? join('/tmp', `openusage-monitoring-${randomUUID()}`));
const providerPath = 'crates/openusage-codex/tests/fixtures/synthetic-collection-provider.py';
const providerSha = '53a853b737ceca311649e9f1d9ebd1341154a5f782efd8e915f7f834c819a6dc';
const verifierDigest = loginVerifierDigest();
const passphrase = 'OpenUsage synthetic native monitoring workspace 2026';
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const diagnostic = process.env.OPENUSAGE_MONITORING_STATUS_DIAGNOSTIC === '1';
const restoreRace = process.env.OPENUSAGE_MONITORING_RESTORE_RACE === '1';
const readingsExport = process.env.OPENUSAGE_NATIVE_READINGS_EXPORT === '1';
const profileRemoval = process.env.OPENUSAGE_NATIVE_PROFILE_REMOVAL === '1';
assert.ok([diagnostic, restoreRace, readingsExport, profileRemoval].filter(Boolean).length <= 1, 'Select one monitoring journey mode.');
const exportScope = 'Actual native CSV/JSON export of selected latest saved synthetic readings. GUI privacy consent, profile selection, identifier opt-in, exact numeric strings, null values, provenance, CSV quoting and refusal of a known formula prefix, private files, strict IPC refusal, forty-four-table and database/WAL/key preservation, and genuine restart. Daily/credit history is not populated; no universal spreadsheet safety, live provider, all-history export, aggregation, encryption, or platform qualification.';
const removalScope = 'Synthetic Linux native profile deletion during the first scheduled worker. Public typed commands seed accepted pairs and complete actual synthetic device-code sign-in for both profiles. Matching login completion and account validation grant runtime eligibility. GUI Start reaches pending activity. GUI Delete History consent revokes that grant and reaps the owned worker. Independent checks compare all 44 schema-14 tables, retained private homes, provider markers, and the protected key. An earlier manual receipt and deleted-profile start and refresh calls are refused. No automatic post-login read, direct replay of the hidden scheduled request, 300-second interval, real-provider, or other-platform acceptance.';
const evidence = {
  requirement: profileRemoval ? 'NATIVE-MONITORING-PROFILE-REMOVAL-001' : readingsExport ? 'NATIVE-SAVED-READINGS-EXPORT-001' : 'NATIVE-RUNTIME-MONITORING-001', result: 'failed', startedAt: new Date().toISOString(),
  scope: profileRemoval ? removalScope : readingsExport ? exportScope : 'Actual native synthetic login and explicit Start/Pause; a real 300-second scheduled interval, one accepted scheduled pair, an independent manual pair, one pending scheduled pair cancelled before COMMIT, and a restart that reads and schedules without a sign-in. Independent encrypted-copy checks cover every column in the current schema except private sync state. Runtime eligibility is not inferred from saved connection status, a provider-owned synthetic marker, or metric bindings. No live authentication, real credentials, verified identity, populated daily or credit history, sleep injection, crash durability, OS scaling, or release-platform qualification.',
  steps: [], screenshots: [], oracles: [], closes: [],
};
let fixture, driver, workspace, executable, approvalId, sequence = 0;
const homeReferences = new Map();
const home = profile => join(workspace, 'profiles', homeReferences.get(profile.id) ?? profile.id);
const startButton = profile => `[data-monitoring-start="${profile.id}"]`;
const pauseButton = profile => `[data-monitoring-pause="${profile.id}"]`;
const collectionResult = profile => `[data-collection-profile="${profile.id}"]`;
async function call(command, args = {}) { const reply = await driver.invoke(command, args); assert.equal(reply.ok, true, `${command}: ${JSON.stringify(reply)}`); return reply.value; }
async function status(profile) { const value = await call('load_monitoring'); const selected = value.profiles.find(item => item.profileId === profile.id); assert.ok(selected); return { ...selected, globalState: value.state, readingRevision: value.readingRevision }; }
async function configure(profile, mode, requireLogin = true) { const path = join(home(profile), 'synthetic-collection-config.json'); await writeFile(`${path}.next`, JSON.stringify({ mode, requireLogin }) + '\n', { mode: 0o600 }); await rename(`${path}.next`, path); }
async function observations(profile) { try { return (await readFile(join(home(profile), 'synthetic-collection-observations.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } }
async function appStarts(profile) { return (await observations(profile)).filter(row => row.kind === 'start' && row.arguments[0] === 'app-server'); }
async function reaped(child) { await waitFor(() => { try { process.kill(child.pid, 0); return false; } catch (error) { if (error.code === 'ESRCH') return true; throw error; } }, 'owned scheduled process reaped'); assert.throws(() => process.kill(-child.processGroup, 0), error => error.code === 'ESRCH'); }
async function saved(profile) { return { quota: await call('load_profile_quota', { profileId: profile.id }), activity: await call('load_profile_activity', { profileId: profile.id }) }; }
function pair(value, profile) { assert.equal(value.quota.profileId, profile.id); assert.equal(value.activity.profileId, profile.id); assert.equal(value.quota.bindingId, value.activity.bindingId); assert.notEqual(value.quota.collectionRunId, value.activity.collectionRunId); assert.equal(value.activity.summary.lifetimeTokens, '9007199254740993'); assert.equal(value.activity.summary.peakDailyTokens, '9223372036854775807'); assert.equal(value.quota.limits[0].primary.usedPercent, 25); for (const reading of Object.values(value)) { assert.equal(reading.sourceKind, 'test_fixture'); assert.equal(reading.identityConfidence, 'provisional'); assert.equal(reading.verifiedIdentityKey, null); } }
// The second account can lose authentication during either read. Its disabled
// notification shares the outbox with quota alerts and must never be attempted.
function checkOutbox(before, after, other, expired = false) {
  const prior = before.tables.operational_alert_events;
  const events = after.tables.operational_alert_events;
  const added = events.filter(event => !prior.some(row => row.id === event.id));
  assert.deepEqual(events.filter(event => !added.includes(event)), prior);
  assert.deepEqual(after.tables.alert_events, before.tables.alert_events);
  assert.deepEqual(after.tables.operational_alert_preferences, before.tables.operational_alert_preferences);
  assert.deepEqual(after.tables.operational_alert_overrides, before.tables.operational_alert_overrides);
  for (const name of ['reset_alert_preferences', 'reset_alert_overrides', 'reset_notification_receipts'])
    assert.deepEqual(after.tables[name], before.tables[name], name);
  const expected = [...before.tables.reset_notification_outbox];
  if (expired || added.length) {
    assert.equal(added.length, 1);
    const [event] = added;
    assert.equal(event.profile_id, other.id);
    assert.equal(event.kind, 'authentication_required');
    assert.equal(event.source_kind, 'test_fixture');
    const outcome = after.tables.operational_alert_outcomes.find(row => row.id === event.evidence_outcome_id);
    assert.ok(outcome && !before.tables.operational_alert_outcomes.some(row => row.id === outcome.id));
    assert.equal(outcome.profile_id, other.id);
    assert.equal(outcome.outcome, event.kind);
    assert.equal(outcome.observed_at_utc, event.evidence_at_utc);
    assert.equal(outcome.incident_id, event.incident_id);
    expected.push({ event_id: event.id, state: 'suppressed', attempt_id: null, attempted_at_utc: null, completed_at_utc: null });
  }
  assert.deepEqual(after.tables.reset_notification_outbox, expected.sort((a, b) => a.event_id.localeCompare(b.event_id)));
}
function corroboratePair(before, after, profile, reading, other) {
  const added = after.tables.collection_runs.filter(row => row.profile_id === profile.id && !before.tables.collection_runs.some(previous => previous.id === row.id));
  assert.equal(added.length, 2, 'Exactly two accepted method-specific runs must reach encrypted storage.');
  const addedEvidence = after.tables.reading_evidence.filter(row => !before.tables.reading_evidence.some(previous => previous.collection_run_id === row.collection_run_id));
  assert.equal(addedEvidence.length, 2, 'Exactly two accepted methods must add evidence.');
  assert.deepEqual(addedEvidence.map(row => row.collection_run_id).sort(), added.map(row => row.id).sort());
  assert.deepEqual(after.tables.reading_evidence_legacy, before.tables.reading_evidence_legacy, 'Accepted methods must not create or change historical evidence gaps.');
  for (const [kind, method, table] of [['quota', 'account/rateLimits/read', 'current_quota_readings'], ['activity', 'account/usage/read', 'current_activity']]) {
    const receipt = reading[kind], rows = after.tables[table].filter(row => row.profile_id === profile.id); assert.equal(rows.length, 1);
    assert.equal(rows[0].binding_id, receipt.bindingId); assert.equal(rows[0].collection_run_id, receipt.collectionRunId);
    const run = added.find(row => row.id === receipt.collectionRunId); assert.ok(run); assert.equal(run.source_method, method); assert.equal(run.outcome, 'accepted');
  }
  const summary = after.tables.activity_summaries.find(row => row.id === reading.activity.collectionRunId); assert.ok(summary);
  assert.equal(summary.lifetime_tokens, reading.activity.summary.lifetimeTokens); assert.equal(summary.peak_daily_tokens, reading.activity.summary.peakDailyTokens);
  const quota = after.tables.quota_limits.find(row => row.collection_run_id === reading.quota.collectionRunId && row.limit_id === 'codex'); assert.ok(quota); assert.equal(String(quota.primary_used_percent), '25');
  for (const name of ['collection_runs', 'reading_evidence', 'reading_evidence_legacy', 'activity_summaries', 'activity_day_history', 'quota_snapshots', 'quota_limits', 'credit_snapshots', 'quota_reset_assessments', 'alert_events']) for (const row of before.tables[name]) assert.ok(after.tables[name].some(current => JSON.stringify(current) === JSON.stringify(row)), `Immutable ${name} history must remain unchanged.`);
  checkOutbox(before, after, other);
}
async function liveHashes() { const result = {}; for (const path of [fixture.database, `${fixture.database}-wal`, join(workspace, 'database-key.file.v1')]) try { result[path] = await hash(path); } catch (error) { if (error.code !== 'ENOENT') throw error; } return result; }
async function oracle(label) {
  const original = await liveHashes(), copy = join(fixture.root, `encrypted-monitoring-oracle-${randomUUID()}`);
  await mkdir(copy, { mode: 0o700 });
  try {
    const database = join(copy, 'monitoring.db'); await copyFile(fixture.database, database); await chmod(database, 0o600);
    try { await copyFile(`${fixture.database}-wal`, `${database}-wal`); await chmod(`${database}-wal`, 0o600); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const report = JSON.parse(await runLoginVerifier(verifier, verifierDigest, ['database', database, join(workspace, 'database-key.file.v1'), '--profile-state'], { input: JSON.stringify({}), env: fixture.environment, encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024 }));
    for (const key of ['verified', 'readOnly', 'encryptedPagesAuthenticated', 'originalProtectedKeyUsed', 'inputUnchanged', 'keyEnvelopeUnchanged', 'walRecordsUnchanged']) assert.equal(report[key], true, key);
    assert.equal(report.schemaVersion, EXPECTED_SCHEMA_VERSION); assert.equal(report.plaintextDiskStaging, false); assert.equal(Object.keys(report.state.tables).length, EXPECTED_TABLE_COUNT);
    assert.deepEqual(await liveHashes(), original);
    evidence.oracles.push({ label, actualSchemaVersion: report.schemaVersion, allFortyTwoTables: Object.fromEntries(Object.entries(report.state.tables).map(([name, rows]) => [name, { rows: rows.length, sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex') }])), derivedEncryptedCopy: true, persistentStateIsNotRuntimeMonitoringStatus: true, verification: { ...report, state: undefined } });
    return report.state;
  } finally { await rm(copy, { recursive: true, force: true }); }
}
async function open(setup = false) {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${++sequence}.log`)); await driver.start();
  await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', 'unlocked monitoring workspace'); assert.equal((await call('bootstrap')).schemaVersion, EXPECTED_SCHEMA_VERSION);
}
async function ownedPid() { const queue = [driver.child.pid]; for (let count = 0; queue.length && count < 64; count++) { const pid = queue.shift(); try { if (await readlink(`/proc/${pid}/exe`) === application) return pid; queue.push(...(await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); } catch (error) { if (error.code !== 'ENOENT') throw error; } } assert.fail('No owned frozen desktop process.'); }
async function closeNormally() { const pid = await ownedPid(); evidence.closes.push(JSON.parse(execFileSync('/usr/bin/python3', [join(harness, 'x11-close.py'), String(pid)], { env: fixture.environment, encoding: 'utf8', timeout: 10000 }))); await waitFor(async () => { try { await readlink(`/proc/${pid}/exe`); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } }, 'normal native exit joins scheduler'); driver.session = undefined; await driver.stop(); driver = undefined; }
async function create(label) { await driver.openProfileCreate(); await driver.type('#profile-label', label); await driver.click('.profile-create-form button[type=submit]'); await waitFor(async () => driver.execute('const input=document.querySelector("#profile-label");return Boolean(input&&!input.disabled&&input.value==="");'), 'profile saved'); const value = (await call('list_profiles')).profiles.find(profile => profile.label === label); assert.ok(value); return value; }
async function approve(profile) {
  await driver.navigate('settings', 'connection'); if (await driver.execute('return !document.querySelector("[data-provider-settings]").closest("details").open;')) await driver.click('[data-provider-settings]');
  if (await driver.execute('return !document.querySelector("[data-provider-manual]").closest("details").open;')) await driver.click('[data-provider-manual]');
  await driver.type('#provider-executable', executable); await driver.click('.provider-inspection-form button[type=submit]');
  await waitFor(async () => driver.execute('const checkbox=document.querySelector("#provider-executable-approved");return Boolean(checkbox&&!checkbox.disabled&&checkbox.getAttribute("aria-checked")==="false");'), 'unchecked source review');
  await driver.click('#provider-executable-approved'); await waitFor(async () => driver.execute('return document.querySelector("#provider-executable-approved")?.getAttribute("aria-checked")==="true"&&!document.querySelector(".provider-approval-form button[type=submit]").disabled;'), 'source consent');
  await driver.click('.provider-approval-form button[type=submit]'); await waitFor(async () => driver.execute('return document.activeElement?.matches(".provider-approval-result")&&document.querySelector("#provider-executable")?.value===""&&!document.querySelector("#provider-executable-approved");'), 'new approval committed');
  approvalId = (await call('check_profile_connection', { profileId: profile.id })).approvalId;
}
async function login(profile) {
  await configure(profile, 'success'); await driver.openProfileOptions(profile.id);
  await waitFor(async () => driver.execute('const button=document.querySelector(arguments[0]);return Boolean(button&&!button.disabled&&button.getClientRects().length);', [`[data-login-start="${profile.id}"]`]), 'available selected sign-in');
  await driver.click(`[data-login-start="${profile.id}"]`);
  await waitFor(async () => (await status(profile)).eligible, 'matched completed login grants runtime eligibility');
  // A completed sign-in shows the connected account itself, not a separate result panel.
  await waitFor(async () => !await driver.execute('return Boolean(document.querySelector(arguments[0])||document.querySelector(arguments[1]));', [`[data-login-cancel="${profile.id}"]`, `.login-result[data-login-profile="${profile.id}"]`]) && (await call('list_profiles')).profiles.find(item => item.id === profile.id).connectionState === 'connected', 'login completed and connected');
}
async function manual(profile) { const before = await saved(profile); await driver.openProfileReadings(profile.id); await waitFor(async () => driver.execute('const button=document.querySelector(arguments[0]);return Boolean(button&&!button.disabled);', [`[data-collection-read="${profile.id}"]`]), 'available manual refresh'); await driver.click(`[data-collection-read="${profile.id}"]`); await waitFor(async () => { const value = await saved(profile); return value.quota && value.activity && value.quota.collectionRunId !== before.quota?.collectionRunId && value.activity.collectionRunId !== before.activity?.collectionRunId; }, 'manual paired COMMIT'); await waitFor(async () => driver.execute('return document.activeElement===document.querySelector(arguments[0])&&!document.querySelector(arguments[1]);', [collectionResult(profile), `[data-collection-cancel="${profile.id}"]`]), 'manual result focus'); const value = await saved(profile); pair(value, profile); return value; }
// An account that never signed in has no Refresh in the GUI, so the pre-sign-in seed uses the typed IPC the GUI calls.
async function seed(profile) {
  const before = await saved(profile);
  const receipt = await call('begin_profile_collection_read', { profileId: profile.id, approvalId }); assert.equal(receipt.accepted, false);
  const value = await call('complete_profile_collection_read', { profileId: receipt.profileId, requestId: receipt.requestId }); assert.equal(value.accepted, true);
  const after = await saved(profile); assert.ok(after.quota && after.activity && after.quota.collectionRunId !== before.quota?.collectionRunId);
  return receipt;
}
// SC-057: a sign-in starts the schedule. Start is needed only after a pause.
async function start(profile) { if ((await status(profile)).state === 'running') {
  await driver.openProfileOptions(profile.id); await waitFor(async () => driver.execute('const button=document.querySelector(arguments[0]);if(button)button.focus();return Boolean(button&&document.activeElement===button);', [pauseButton(profile)]), 'focused Pause'); return;
} await driver.openProfileOptions(profile.id); await waitFor(async () => driver.execute('const button=document.querySelector(arguments[0]);return Boolean(button&&!button.disabled&&button.getClientRects().length);', [startButton(profile)]), 'eligible Start monitoring'); await driver.click(startButton(profile)); await waitFor(async () => (await status(profile)).state === 'running', 'explicit monitoring start'); }
// OU-MON-002 starts the five-minute interval at the preceding read, even before Start.
// Include only the outstanding interval in addition to the original dispatch deadline.
async function scheduledDeadline(profile, beforeRead, dispatchMs) {
  const { nextReadInSeconds } = await status(profile);
  assert.ok(Number.isInteger(nextReadInSeconds) && nextReadInSeconds > 0 && nextReadInSeconds <= 300);
  const elapsed = process.hrtime.bigint() - beforeRead;
  assert.ok(elapsed + BigInt(nextReadInSeconds) * 1_000_000_000n >= 300_000_000_000n);
  return nextReadInSeconds * 1000 + dispatchMs;
}
function checkScheduledStart(child, beforeRead, label) {
  const elapsed = BigInt(child.monotonicNs) - beforeRead;
  assert.ok(elapsed >= 300_000_000_000n, label);
  evidence.steps.push({ label, elapsedNanoseconds: elapsed.toString() });
}

async function capture(name, selector, width = 1280, scale = 1) { for (let count = 0; count < 3; count++) { const viewport = await driver.execute('return {width:innerWidth,height:innerHeight};'); if (viewport.width === width && viewport.height === 850) break; const rect = await driver.request('GET', `/session/${driver.session}/window/rect`); await driver.request('POST', `/session/${driver.session}/window/rect`, { width: rect.width + width - viewport.width, height: rect.height + 850 - viewport.height }); } await driver.execute('document.documentElement.style.fontSize=arguments[0]===1?"":`${16*arguments[0]}px`;document.querySelector(arguments[1])?.scrollIntoView({block:"center"});return true;', [scale, selector]); await driver.screenshot(join(output, name)); evidence.screenshots.push(name); }

// Removal setup uses the real login commands without the renderer's automatic read after sign-in.
async function loginForRemoval(profile) {
  assert.equal(profileRemoval, true);
  assert.equal((await status(profile)).eligible, false);
  await configure(profile, 'success');
  const offset = (await appStarts(profile)).length;
  const begun = await call('begin_profile_login', { profileId: profile.id, approvalId, flow: 'device_code', confirmed: true });
  assert.equal(begun.profileId, profile.id); assert.equal(begun.approvalId, approvalId); assert.equal(begun.sourceKind, 'test_fixture');
  const args = { profileId: profile.id, attemptId: begun.attemptId };
  const prompt = await call('await_profile_login_prompt', args);
  assert.equal(prompt.profileId, profile.id); assert.equal(prompt.attemptId, begun.attemptId); assert.equal(prompt.sourceKind, 'test_fixture');
  assert.equal(prompt.verificationUrl, 'https://auth.openai.com/codex/device'); assert.equal(prompt.userCode, 'SYNTH-1234');
  const completed = await call('complete_profile_login', args);
  assert.equal(completed.attemptId, begun.attemptId);
  const diagnostic = completed.diagnostic;
  assert.equal(diagnostic.profileId, profile.id); assert.equal(diagnostic.approvalId, approvalId); assert.equal(diagnostic.sourceKind, 'test_fixture');
  assert.equal(diagnostic.persisted, true); assert.equal(diagnostic.authentication, 'chatgpt'); assert.equal(diagnostic.identityConfidence, 'provisional');
  const children = (await appStarts(profile)).slice(offset); assert.equal(children.length, 1);
  const events = (await observations(profile)).filter(row => row.pid === children[0].pid);
  assert.ok(events.some(row => row.kind === 'login-challenge-emitted'));
  assert.ok(events.some(row => row.kind === 'login-completion-emitted' && row.success === true));
  assert.ok(events.some(row => row.kind === 'post-login-account-read'));
  await reaped(children[0]);
  const granted = await status(profile);
  assert.equal(granted.eligible, true);
  assert.equal((await call('list_profiles')).profiles.find(item => item.id === profile.id).connectionState, 'connected');
  evidence.steps.push({ setup: 'public typed device-code login', matchingSyntheticCompletionAndAccountValidation: true, actualRuntimeGrant: true, ownedLoginChildReaped: true, automaticPostLoginReadExercised: false });
}

async function removeWhileMonitoring(first, other, earlierReceipt, initialKeyHash, initialSentinelHash) {
  async function privateDirectory(path) {
    const metadata = await lstat(path);
    assert.equal(metadata.isDirectory(), true); assert.equal(metadata.isSymbolicLink(), false);
    assert.equal(await realpath(path), path); assert.equal(metadata.uid, process.geteuid());
    assert.equal(metadata.mode & 0o777, 0o700);
    return metadata;
  }
  async function retainedHomes(excludedRuntime) {
    const snapshot = {};
    async function visit(path, name) {
      if (path === excludedRuntime) return;
      const metadata = await lstat(path); assert.equal(metadata.isSymbolicLink(), false); assert.equal(metadata.uid, process.geteuid());
      const identity = { mode: metadata.mode & 0o777, uid: metadata.uid, gid: metadata.gid, inode: metadata.ino, device: metadata.dev };
      if (metadata.isDirectory()) {
        snapshot[name] = { directory: true, ...identity };
        for (const child of (await readdir(path)).sort()) await visit(join(path, child), `${name}/${child}`);
      } else {
        assert.equal(metadata.isFile(), true); assert.equal(metadata.nlink, 1);
        snapshot[name] = { sha256: await hash(path), ...identity, links: metadata.nlink };
      }
    }
    for (const profile of [first, other]) { await privateDirectory(home(profile)); await visit(home(profile), profile.id); }
    await privateDirectory(fixture.dirs.codex);
    await visit(fixture.dirs.codex, 'synthetic-outer-codex');
    return snapshot;
  }
  function withoutProfile(state, profileId) {
    const methodRuns = new Set(state.tables.collection_runs.filter(row => row.profile_id === profileId).map(row => row.id));
    const result = structuredClone(state);
    const owned = new Set(['profile_identity_events', 'profile_bindings', 'collection_runs', 'activity_summaries', 'current_activity', 'current_activity_days', 'activity_day_history', 'quota_snapshots', 'quota_limits', 'credit_snapshots', 'current_quota_readings', 'current_quota', 'quota_reset_assessments', 'alert_events', 'operational_alert_events', 'operational_alert_outcomes', 'subscriptions', 'reset_alert_overrides', 'threshold_alert_overrides', 'operational_alert_overrides']);
    const events = new Set(['alert_events', 'operational_alert_events'].flatMap(name => state.tables[name].filter(row => row.profile_id === profileId).map(row => row.id)));
    for (const [name, rows] of Object.entries(result.tables)) {
      if (name === 'profiles') result.tables[name] = rows.filter(row => row.id !== profileId);
      else if (owned.has(name)) result.tables[name] = rows.filter(row => row.profile_id !== profileId);
      else if (['reading_evidence', 'reading_evidence_legacy'].includes(name)) result.tables[name] = rows.filter(row => !methodRuns.has(row.collection_run_id));
      else if (['reset_notification_outbox', 'threshold_alert_events'].includes(name)) result.tables[name] = rows.filter(row => !events.has(row.event_id));
      else if (name === 'notification_event_ids') result.tables[name] = rows.filter(row => !events.has(row.id));
    }
    result.profiles = result.profiles.filter(profile => profile.id !== profileId);
    return result;
  }
  pair(await saved(first), first);
  await configure(other, 'success', false); await seed(other);
  await loginForRemoval(other); pair(await saved(other), other);
  const otherStatus = (await call('load_monitoring')).profiles.find(row => row.profileId === other.id);
  assert.equal(otherStatus.eligible, true);
  await configure(first, 'activity_hang');
  const offset = (await appStarts(first)).length;
  await start(first);
  let child;
  await waitFor(async () => {
    child = (await appStarts(first))[offset];
    return Boolean(child && (await observations(first)).some(row => row.pid === child.pid && row.kind === 'activity-pending'));
  }, 'owned initial scheduled worker pending before Delete History', 45000);
  assert.equal((await appStarts(first)).length, offset + 1);
  assert.ok((await readFile(`/proc/${child.pid}/cmdline`, 'utf8')).split('\0').includes(executable));
  // The Rust session sets the owned child's working directory to its temporary sandbox.
  const scheduledRuntime = await readlink(`/proc/${child.pid}/cwd`);
  assert.equal(dirname(scheduledRuntime), home(first));
  assert.match(scheduledRuntime.slice(home(first).length + 1), /^openusage-provider-[^/]+$/);
  const runtimeMetadata = await lstat(scheduledRuntime);
  assert.equal(runtimeMetadata.isDirectory(), true); assert.equal(runtimeMetadata.isSymbolicLink(), false);
  assert.equal(await realpath(scheduledRuntime), scheduledRuntime); assert.equal(runtimeMetadata.uid, process.geteuid());
  // Sandbox::with_home requires a private managed parent. Its temporary cwd uses the default mode.
  const selectedHome = await privateDirectory(home(first)), otherHome = await privateDirectory(home(other));
  assert.notEqual(home(first), home(other));
  assert.notDeepEqual([selectedHome.dev, selectedHome.ino], [otherHome.dev, otherHome.ino]);
  assert.equal(runtimeMetadata.dev, selectedHome.dev); assert.notEqual(runtimeMetadata.ino, selectedHome.ino);
  const runtimeLeaves = ['cache', 'config', 'data', 'home', 'runtime', 'state', 'tmp'];
  assert.deepEqual((await readdir(scheduledRuntime)).sort(), runtimeLeaves);
  for (const leaf of runtimeLeaves) await privateDirectory(join(scheduledRuntime, leaf));
  const pending = await status(first);
  assert.equal(pending.state, 'running'); assert.equal(pending.eligible, true); assert.equal(pending.readingActive, true);
  const beforeDelete = await oracle('pending scheduled pair before selected-profile deletion');
  assert.ok(beforeDelete.tables.collection_runs.some(row => row.profile_id === first.id));
  assert.ok(beforeDelete.tables.collection_runs.some(row => row.profile_id === other.id));
  const homesBefore = await retainedHomes(scheduledRuntime);
  await driver.openProfileOptions(first.id);
  await driver.click(`[data-profile-id="${first.id}"] [data-profile-action="remove"]`);
  const dialog = `[data-profile-removal-dialog="${first.id}"]`;
  await waitFor(() => driver.execute('const dialog=document.querySelector(arguments[0]);return Boolean(dialog?.open&&!dialog.querySelector("[data-profile-removal-consent]").disabled);', [dialog]), 'prepared removal during scheduled collection');
  await driver.click(`${dialog} [role=radiogroup] > label:nth-child(2) [role=radio]`);
  await waitFor(() => driver.execute('const dialog=document.querySelector(arguments[0]);return Boolean(dialog.querySelectorAll("[role=radio]")[1].getAttribute("aria-checked")==="true"&&!dialog.querySelector("[data-profile-removal-consent]").disabled);', [dialog]), 'prepared Delete History choice');
  assert.deepEqual(await driver.execute('const dialog=document.querySelector(arguments[0]);return {checked:dialog.querySelector("[data-profile-removal-consent]").getAttribute("aria-checked"),disabled:dialog.querySelector("[data-profile-removal-submit]").disabled};', [dialog]), { checked: 'false', disabled: true });
  await capture('monitoring-profile-delete-pending.png', dialog, 720);
  await driver.click(`${dialog} [data-profile-removal-consent]`);
  await waitFor(() => driver.execute('return !document.querySelector(arguments[0]).querySelector("[data-profile-removal-submit]").disabled;', [dialog]), 'explicit Delete History consent');
  await driver.click(`${dialog} [data-profile-removal-submit]`);
  await waitFor(async () => !(await call('list_profiles')).profiles.some(profile => profile.id === first.id), 'selected monitored profile deleted through GUI');
  await reaped(child);
  await assert.rejects(lstat(scheduledRuntime), { code: 'ENOENT' });
  const afterMonitoring = await call('load_monitoring');
  assert.equal(afterMonitoring.profiles.some(row => row.profileId === first.id), false);
  assert.deepEqual(afterMonitoring.profiles.find(row => row.profileId === other.id), otherStatus);
  const afterDelete = await oracle('only selected records removed after scheduled worker cancellation');
  assert.deepEqual(afterDelete, withoutProfile(beforeDelete, first.id));
  // This receipt already committed, so publication consumed its coordinator entry.
  const rejected = [
    ['complete_profile_collection_read', { profileId: earlierReceipt.profileId, requestId: earlierReceipt.requestId }, 'provider_collection_not_found'],
    ['start_profile_monitoring', { profileId: first.id, approvalId }, 'monitoring_not_eligible'],
    ['load_profile_refresh_status', { profileId: first.id }, 'profile_not_found'],
    ['begin_profile_collection_read', { profileId: first.id, approvalId }, 'profile_not_found'],
  ];
  for (const [command, args, error] of rejected) assert.deepEqual(await driver.invoke(command, args), { ok: false, error });
  assert.deepEqual(await retainedHomes(), homesBefore);
  assert.deepEqual(await oracle('refused old receipt and deleted-profile calls preserve deletion'), afterDelete);
  await closeNormally(); await open();
  assert.deepEqual(await oracle('restart retains monitored-profile deletion'), afterDelete);
  assert.equal((await call('load_monitoring')).profiles.some(row => row.profileId === first.id), false);
  assert.deepEqual(await retainedHomes(), homesBefore);
  assert.equal(await hash(join(workspace, 'database-key.file.v1')), initialKeyHash);
  assert.equal(await hash(join(fixture.dirs.codex, 'synthetic-fixture.txt')), initialSentinelHash);
  assert.equal(await hash(application), evidence.application.sha256); assert.equal(await hash(verifier), verifierDigest); assert.equal(await hash(executable), providerSha);
  evidence.steps.push({ actualGuiStartAndDeleteHistory: true, initialScheduledWorkerPending: true, exactOwnedChildAndGroupReaped: true, selectedMonitoringGrantRevoked: true, otherProfileGrantAndAllRecordsPreserved: true, earlierManualReceiptRefused: true, hiddenScheduledRequestReplayed: false, deletedProfileStartAndRefreshRefused: true, completeFortyTwoTableDeletionComparison: true, onlyOwnedRuntimeExcludedFromBeforeSnapshot: true, runtimeCwdMode: runtimeMetadata.mode & 0o777, privateOwnedCanonicalManagedParent: true, privateOwnedRuntimeEnvironmentDirectories: true, retainedHomesHaveNoLinks: true, retainedHomeAndFileOwnershipAndIdentityPreserved: true, ownedRuntimeRemovedAfterCancellation: true, stablePrivateHomesAndProviderMarkersPreserved: true, protectedKeyPreserved: true, genuineRestartRetainsDeletion: true, scheduledIntervalExercised: false });
  await closeNormally();
}

function csvRecords(text, columns) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (character === '"') quoted = false;
      else field += character;
    } else if (character === '"') { assert.equal(field, ''); quoted = true; }
    else if (character === ',') { row.push(field); field = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += character;
  }
  assert.equal(quoted, false, 'The CSV must close every quoted field.');
  if (field || row.length) { row.push(field); rows.push(row); }
  assert.deepEqual(rows.shift(), columns);
  return rows.map(values => { assert.equal(values.length, columns.length); return Object.fromEntries(columns.map((column, index) => [column, values[index] === '' ? null : values[index]])); });
}

async function exportSavedReadings(first, other, initialKeyHash, initialSentinelHash) {
  evidence.requirement = 'NATIVE-SAVED-READINGS-EXPORT-001';
  evidence.scope = exportScope;
  const columns = ['profile', 'profile_id', 'profile_label', 'email', 'record_kind', 'metric', 'value', 'unit', 'provider_date', 'observed_at_utc', 'source_method', 'source_kind', 'provider_version', 'source_scope', 'raw_scope', 'identity_confidence', 'coverage', 'status', 'inclusion_rule', 'limit_id', 'window_role', 'evidence_availability', 'reading_status', 'source_level', 'adapter_id', 'adapter_revision', 'projection_version', 'redacted_response_hash', 'format_fingerprint', 'check_results', 'comparison_result', 'unused_fields'];
  const directory = join(fixture.dirs.downloads, 'OpenUsage'), maliciousLabel = '=SUM(1,2) "Synthetic"', normalLabel = 'Synthetic, "quoted" profile';
  const files = async () => { try { return (await readdir(directory)).sort(); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
  async function homes() {
    const snapshot = {};
    async function visit(path, key) {
      const metadata = await lstat(path); assert.equal(metadata.isSymbolicLink(), false);
      if (metadata.isDirectory()) { snapshot[key] = { directory: true, mode: metadata.mode & 0o777, inode: metadata.ino }; for (const name of (await readdir(path)).sort()) await visit(join(path, name), `${key}/${name}`); }
      else { assert.equal(metadata.isFile(), true); snapshot[key] = { sha256: await hash(path), mode: metadata.mode & 0o777 }; }
    }
    for (const profile of [first, other]) await visit(home(profile), profile.id);
    await visit(fixture.dirs.codex, 'synthetic-outer-codex');
    return snapshot;
  }
  async function options() {
    await driver.navigate('settings', 'data');
    if (await driver.execute('return document.querySelector("[data-export-toggle]")?.getAttribute("aria-expanded")!=="true";')) await driver.click('[data-export-toggle]');
    await waitFor(async () => driver.execute('const node=document.querySelector("#reading-export-format");return Boolean(node&&!node.disabled&&node.getClientRects().length);'), 'visible saved-reading export controls');
  }
  async function unchecked() {
    assert.deepEqual(await driver.execute('return {consent:document.querySelector("#reading-export-consent").getAttribute("aria-checked"),disabled:document.querySelector("[data-export-save]").disabled};'), { consent: 'false', disabled: true });
  }
  function records(values, identifiers, alias, count) {
    assert.ok(values.length > 0);
    for (const row of values) {
      assert.deepEqual(Object.keys(row), columns); for (const value of Object.values(row)) assert.ok(value === null || typeof value === 'string');
      assert.equal(row.inclusion_rule, 'separate_profile_no_aggregation');
      assert.equal(row.status, row.value === null ? 'unavailable' : 'available');
      assert.equal(row.provider_date, null, 'This fixture has no accepted daily bucket.');
      assert.equal(row.raw_scope, null);
      if (row.profile === alias) {
        assert.equal(row.evidence_availability, 'complete'); assert.equal(row.reading_status, 'official'); assert.equal(row.source_level, 'official');
        assert.equal(row.source_kind, 'test_fixture'); assert.equal(row.provider_version, '0.163.0'); assert.equal(row.identity_confidence, 'provisional'); assert.equal(row.coverage, 'unknown');
        assert.ok(Number.isFinite(Date.parse(row.observed_at_utc)));
        const activity = row.record_kind.startsWith('activity');
        assert.equal(row.observed_at_utc, activity ? reading.activity.observedAtUtc : reading.quota.observedAtUtc);
        assert.equal(row.source_method, activity ? 'account/usage/read' : 'account/rateLimits/read');
        assert.equal(row.source_scope, activity ? 'account_activity_with_unknown_application_scope' : 'account_quota_with_unknown_application_scope');
      } else {
        assert.equal(row.evidence_availability, 'not_available'); assert.equal(row.reading_status, null); assert.equal(row.source_level, null);
        assert.equal(count, 2); assert.equal(row.value, null); assert.equal(row.status, 'unavailable');
        for (const field of ['source_method', 'source_kind', 'provider_version', 'source_scope', 'identity_confidence', 'coverage', 'observed_at_utc']) assert.equal(row[field], null, 'An unread profile must not acquire fabricated provenance.');
      }
      if (!identifiers) for (const field of ['profile_id', 'profile_label', 'email']) assert.equal(row[field], null);
    }
    const selected = values.filter(row => row.profile === alias);
    for (const [metric, value, unit] of [['lifetime_tokens', '9007199254740993', 'tokens'], ['peak_daily_tokens', '9223372036854775807', 'tokens'], ['current_streak_days', '0', 'days']]) {
      const row = selected.find(row => row.record_kind === 'activity_summary' && row.metric === metric); assert.ok(row); assert.equal(row.value, value); assert.equal(row.unit, unit); assert.equal(row.status, 'available');
    }
    const missing = selected.find(row => row.metric === 'longest_running_turn_sec'); assert.ok(missing); assert.equal(missing.value, null); assert.equal(missing.status, 'unavailable'); assert.equal(missing.unit, 'seconds');
    const quota = selected.find(row => row.metric === 'used_percent' && row.window_role === 'primary'); assert.ok(quota); assert.equal(quota.value, '25'); assert.equal(quota.unit, 'percent'); assert.equal(quota.limit_id, 'codex');
    const secondary = selected.find(row => row.metric === 'used_percent' && row.window_role === 'secondary'); assert.ok(secondary); assert.equal(secondary.value, null); assert.equal(secondary.status, 'unavailable');
    if (count === 1) assert.deepEqual([...new Set(values.map(row => row.profile))], ['profile-1']);
    return selected;
  }
  async function renameFirst(label) {
    await driver.openProfileOptions(first.id); await driver.click(`[data-profile-id="${first.id}"] [data-profile-action="rename"]`);
    await driver.replaceText(`#profile-label-${first.id}`, label); await driver.click(`[data-profile-id="${first.id}"] .profile-rename-form button[type=submit]`);
    await waitFor(async () => (await call('list_profiles')).profiles.find(row => row.id === first.id)?.label === label, 'GUI export test label saved'); first.label = label;
  }
  const reading = await saved(first); pair(reading, first);
  await renameFirst(maliciousLabel);
  await options();
  const order = await driver.execute('return [...document.querySelectorAll("[data-export-profile]")].map(node=>({id:node.getAttribute("data-export-profile"),checked:node.getAttribute("aria-checked")}));');
  assert.equal(order.length, 2); assert.ok(order.every(row => row.checked === 'true')); assert.equal(await driver.execute('return document.querySelector("#reading-export-format").textContent.trim();'), 'CSV'); assert.equal(await driver.execute('return document.querySelector("#reading-export-identifiers").getAttribute("aria-checked");'), 'false'); await unchecked(); assert.deepEqual(await files(), []);
  await capture('readings-export-unchecked-consent.png', '[data-reading-export]');
  const before = await oracle('before read-only CSV and JSON export'), bytesBefore = await liveHashes(), homesBefore = await homes(), startsBefore = [await appStarts(first), await appStarts(other)];
  const forbidden = [reading.quota.bindingId, reading.quota.collectionRunId, reading.activity.collectionRunId, passphrase, fixture.root, home(first), home(other), 'database-key.file.v1', 'CODEX_HOME', 'synthetic-monitored-login-completed', 'SYNTH-1234', 'synthetic-monitored-attempt'];
  evidence.exports = [];
  async function save(format, count, identifiers, label) {
    await unchecked(); const previous = await files();
    await driver.click('#reading-export-consent'); await waitFor(async () => driver.execute('return !document.querySelector("[data-export-save]").disabled;'), 'explicit unencrypted-file consent'); await driver.click('[data-export-save]');
    await waitFor(async () => driver.execute('return document.activeElement===document.querySelector("[data-export-result]")&&!document.querySelector("[data-export-save]").textContent.includes("Saving");'), 'focused completed saved-reading export');
    const shown = await driver.execute('const node=document.querySelector("[data-export-result]"),paragraphs=[...node.querySelectorAll("p")];return {fileName:node.querySelector("strong").textContent,directory:node.querySelector("br").nextSibling.textContent,summary:paragraphs[2].textContent,privacy:paragraphs[3].textContent,exportedAt:node.querySelector("time").dateTime};');
    assert.equal(shown.directory, directory); assert.match(shown.fileName, new RegExp(`^openusage-readings-[A-Za-z0-9_-]{16,64}\\.${format}$`)); assert.match(shown.exportedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/); assert.ok(Number.isFinite(Date.parse(shown.exportedAt))); assert.equal(shown.privacy, identifiers ? 'Profile names and email addresses included.' : 'Profile names and email addresses omitted.');
    const summary = /^(CSV|JSON) · (\d+) profiles · (\d+) rows$/.exec(shown.summary); assert.ok(summary); assert.equal(summary[1].toLowerCase(), format); assert.equal(Number(summary[2]), count);
    const path = join(directory, shown.fileName), metadata = await lstat(path), folder = await lstat(directory); assert.equal(metadata.isFile(), true); assert.equal(metadata.isSymbolicLink(), false); assert.equal(metadata.mode & 0o777, 0o600); assert.equal(metadata.nlink, 1); assert.equal(folder.isDirectory(), true); assert.equal(folder.isSymbolicLink(), false); assert.equal(folder.mode & 0o777, 0o700);
    const text = await readFile(path, 'utf8'); for (const secret of forbidden) assert.equal(text.includes(secret), false, 'Exports must omit private paths, credentials and internal reading identifiers.');
    let rows;
    if (format === 'json') { const value = JSON.parse(text); assert.deepEqual(Object.keys(value).sort(), ['exportedAt', 'records', 'schemaVersion', 'selection']); assert.equal(value.schemaVersion, 2); assert.equal(value.exportedAt, shown.exportedAt); assert.deepEqual(value.selection, { profileCount: count, identifiersIncluded: identifiers }); rows = value.records; }
    else rows = csvRecords(text, columns);
    assert.equal(rows.length, Number(summary[3])); const selected = records(rows, identifiers, count === 1 ? 'profile-1' : `profile-${order.findIndex(row => row.id === first.id) + 1}`, count);
    if (!identifiers) for (const secret of [first.id, other.id, first.label, other.label, 'synthetic-collection@example.invalid']) assert.equal(text.includes(secret), false);
    else for (const row of selected) { assert.equal(row.profile_id, first.id); assert.equal(row.email, 'synthetic-collection@example.invalid'); assert.equal(row.profile_label, first.label); }
    if (format === 'csv' && identifiers) assert.ok(text.includes('"Synthetic, ""quoted"" profile"'), 'CSV quoting must preserve commas and double quotes without changing the source value.');
    assert.deepEqual(await files(), [...previous, shown.fileName].sort(), 'A save publishes exactly one complete file, without pending temporaries.'); await unchecked();
    await copyFile(path, join(output, `${label}.${format}`)); await chmod(join(output, `${label}.${format}`), 0o600);
    evidence.exports.push({ fileName: shown.fileName, directory: shown.directory, format, profileCount: count, rowCount: rows.length, identifiersIncluded: identifiers, exportedAt: shown.exportedAt, sha256: await hash(path), retainedSyntheticFile: `${label}.${format}` });
    await capture(`${label}.png`, '[data-export-result]');
  }
  await save('csv', 2, false, 'readings-default');
  await driver.click(`[data-export-profile="${other.id}"]`); await unchecked(); await driver.selectVisibleOption('#reading-export-format', 'JSON'); await unchecked(); await driver.click('#reading-export-identifiers'); await unchecked();
  await save('json', 1, true, 'readings-selected-identifiers');
  await driver.selectVisibleOption('#reading-export-format', 'CSV'); await unchecked(); const beforeUnsafe = await files();
  await driver.click('#reading-export-consent'); await waitFor(async () => driver.execute('return !document.querySelector("[data-export-save]").disabled;'), 'explicit consent for unsafe CSV refusal case'); await driver.click('[data-export-save]');
  await waitFor(async () => driver.execute('return document.activeElement===document.querySelector("[data-export-error]");'), 'unsafe formula-like CSV text refused with actionable GUI error');
  assert.match(await driver.execute('return document.querySelector("[data-export-error]").textContent;'), /JSON/); assert.deepEqual(await files(), beforeUnsafe, 'A refused CSV must leave no published or temporary file.'); await unchecked(); await capture('readings-unsafe-csv-refused.png', '[data-export-error]');
  assert.deepEqual(await driver.invoke('export_saved_readings', { profileIds: [first.id], format: 'csv', includeIdentifiers: true, confirmed: true }), { ok: false, error: 'export_unsafe_text' }); assert.deepEqual(await files(), beforeUnsafe);
  assert.deepEqual(await liveHashes(), bytesBefore); assert.deepEqual(await oracle('forty-four tables unchanged by default CSV, identifier JSON and unsafe CSV refusal'), before); assert.deepEqual(await homes(), homesBefore); assert.deepEqual([await appStarts(first), await appStarts(other)], startsBefore);
  await renameFirst(normalLabel); const quotedBefore = await oracle('after explicit quoted-label rename before CSV export'), quotedBytes = await liveHashes(); await options(); await unchecked();
  await save('csv', 1, true, 'readings-csv-quoted-text');
  assert.deepEqual(await liveHashes(), quotedBytes); assert.deepEqual(await oracle('all forty-four tables unchanged by quoted CSV export'), quotedBefore);
  const valid = { profileIds: [first.id], format: 'csv', includeIdentifiers: false, confirmed: true }, completedFiles = await files();
  for (const [args, error] of [
    [{ ...valid, destination: directory }, 'invalid_arguments'], [{ ...valid, confirmed: false }, 'invalid_arguments'], [{ ...valid, format: 'xml' }, 'invalid_arguments'],
    [{ ...valid, profileIds: [] }, 'invalid_export_selection'], [{ ...valid, profileIds: [first.id, first.id] }, 'invalid_export_selection'],
    [{ ...valid, profileIds: [randomUUID()] }, 'invalid_export_selection'], [{ ...valid, profileIds: ['not-a-profile-uuid'] }, 'invalid_export_selection'],
    [{ ...valid, profileIds: Array.from({ length: 11 }, () => randomUUID()) }, 'invalid_export_selection'],
  ]) {
    assert.deepEqual(await driver.invoke('export_saved_readings', args), { ok: false, error }); assert.deepEqual(await files(), completedFiles);
  }
  assert.deepEqual(await liveHashes(), quotedBytes); assert.deepEqual(await homes(), homesBefore);
  await driver.openProfileOptions(other.id); await driver.archiveProfile(other.id); await waitFor(async () => (await call('list_profiles')).profiles.find(row => row.id === other.id)?.archived, 'GUI archive of unread profile');
  const archived = await oracle('after explicit unread-profile archive'), archivedBytes = await liveHashes();
  assert.deepEqual(await driver.invoke('export_saved_readings', { ...valid, profileIds: [other.id] }), { ok: false, error: 'invalid_export_selection' }); assert.deepEqual(await files(), completedFiles); assert.deepEqual(await liveHashes(), archivedBytes);
  await closeNormally(); await open(); pair(await saved(first), first); assert.deepEqual(await oracle('genuine restart retains every saved column after export'), archived); assert.deepEqual(await homes(), homesBefore);
  await options(); await unchecked(); assert.equal(await driver.execute('return document.querySelector("#reading-export-identifiers").getAttribute("aria-checked");'), 'false'); assert.deepEqual(await files(), completedFiles); for (const item of evidence.exports) assert.equal(await hash(join(directory, item.fileName)), item.sha256);
  assert.deepEqual(await readdir(fixture.dirs.codex), ['synthetic-fixture.txt']); assert.equal(await hash(join(fixture.dirs.codex, 'synthetic-fixture.txt')), initialSentinelHash); assert.equal(await hash(join(workspace, 'database-key.file.v1')), initialKeyHash); assert.equal(await hash(application), evidence.application.sha256); assert.equal(await hash(executable), providerSha);
  await capture('readings-export-restart-private-defaults.png', '[data-reading-export]');
  evidence.steps.push({ actualGuiFiles: 3, defaultCsvOmitsIdentifiers: true, selectedJsonPreservesExactNumericStringsAndNulls: true, knownFormulaPrefixCsvRefusedWithoutOutput: true, csvQuotingPreservesSourceText: true, explicitUncheckedConsentRequired: true, invalidSelectionsCreateNoFiles: true, latestReadingsOnlyNoAggregation: true, allSchemaTablesAndLiveDatabaseWalKeyUnchangedByEachExportGroup: true, explicitGuiRenamesComparedSeparately: true, genuineRestartWithoutProviderApproval: true, privateSyntheticHomesUnchanged: true });
  await closeNormally();
}

async function restoreWhilePending(profile) {
  evidence.requirement = 'NATIVE-MONITORING-RESTORE-001';
  evidence.scope = 'Actual native synthetic login, pending paired reads, rejected cancelled/missing tokens, confirmed GUI archive restore and GUI Undo. Every column in forty-four SQLCipher tables is compared, allowing only documented restored connection state, stopped monitoring, one bounded restore timestamp, and fresh private home mappings for archive restore. Undo retains the exact saved mappings. Daily and credit-history tables are empty. No live credentials, crash durability, or release-platform qualification.';
  const password = 'OpenUsage synthetic restore race archive 2026';
  async function button(text) {
    const node = await driver.execute('return [...document.querySelectorAll("button")].find(node=>node.textContent.trim()===arguments[0]&&node.getClientRects().length);', [text]);
    assert.ok(node, `Missing visible button: ${text}`);
    await driver.request('POST', `/session/${driver.session}/element/${node['element-6066-11e4-a52e-4f735466cecf']}/click`, {});
  }
  async function pending() {
    await configure(profile, 'activity_hang');
    const offset = (await observations(profile)).length;
    await start(profile);
    let child;
    await waitFor(async () => { child = (await observations(profile)).slice(offset).find(row => row.kind === 'activity-pending'); return Boolean(child); }, 'pending scheduled activity after quota response', 45000);
    return child;
  }
  function restoredRecords(expected, actual, before, after, archive) {
    const when = actual.tables.settings[0].updated_at, millis = Date.parse(when);
    assert.ok(Number.isFinite(millis) && millis >= before - 1000 && millis <= after + 1000, 'Restore timestamp must fall within this confirmed operation, allowing timestamp precision.');
    const tables = structuredClone(expected.tables);
    tables.settings[0].monitoring = 'stopped'; tables.settings[0].updated_at = when;
    for (const row of tables.profiles) { row.connection_state = 'authentication_required'; row.updated_at = when; if (archive) row.approved_home_reference = actual.tables.profiles.find(item => item.id === row.id).approved_home_reference; }
    assert.deepEqual(actual.tables, tables, 'Every restored column must match its source except the explicit restore transformations.');
  }
  async function confirm(expected, child, label, archive = false) {
    const existingHomes = new Set(await readdir(join(workspace, 'profiles')));
    assert.deepEqual(await driver.execute('return {checked:document.querySelector("#restore-confirmed").getAttribute("aria-checked"),disabled:document.querySelector(".restore-confirmation-form button[type=submit]").disabled};'), { checked: 'false', disabled: true });
    assert.match(await driver.execute('return document.querySelector("#restore-replacement-help").textContent;'), /Restoring will stop monitoring[.]/);
    const pendingAtConsent = await status(profile); assert.equal(pendingAtConsent.state, 'running'); assert.equal(pendingAtConsent.readingActive, true);
    await capture(`${label}-preview.png`, '.restore-preview');
    const before = Date.now();
    await driver.click('#restore-confirmed');
    await waitFor(async () => driver.execute('return !document.querySelector(".restore-confirmation-form button[type=submit]").disabled;'), 'explicit replacement consent');
    await driver.click('.restore-confirmation-form button[type=submit]');
    await waitFor(async () => driver.execute('return document.activeElement?.matches(".restore-result");'), 'confirmed native restore result', 45000);
    const after = Date.now(); await reaped(child);
    const current = await status(profile);
    assert.equal(current.state, 'stopped'); assert.equal(current.eligible, false); assert.equal(current.readingActive, false);
    const actual = await oracle(`${label}: every restored column and no accepted pending half`);
    if (archive) {
      const references = actual.tables.profiles.map(row => row.approved_home_reference);
      assert.equal(new Set(references).size, references.length);
      for (const reference of references) {
        assert.match(reference, /^[0-9a-f-]{36}$/); assert.equal(existingHomes.has(reference), false);
        const directory = join(workspace, 'profiles', reference); assert.equal((await stat(directory)).mode & 0o777, 0o700);
        assert.deepEqual(await readdir(directory), [], 'Archive restore must create empty private homes without copying credentials.');
      }
    }
    restoredRecords(expected, actual, before, after, archive);
    for (const row of actual.tables.profiles) homeReferences.set(row.id, row.approved_home_reference);
    await capture(`${label}-result.png`, '.restore-result');
    evidence.steps.push({ operation: label, exactOwnedChildAndGroupReaped: true, everyRestoredColumnMatched: true, onlyExplicitRestoreTransformations: true, requiresFreshSignIn: true });
    return actual;
  }
  await driver.setAppearance('light'); await driver.navigate('settings', 'data'); await button('Create a backup');
  await driver.type('#backup-password', password); await driver.type('#backup-confirmation', password); await driver.click('#backup-records'); await driver.click('.backup-form button[type=submit]');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector(".backup-receipt strong"));'), 'authenticated GUI backup');
  const fileName = await driver.execute('return document.querySelector(".backup-receipt strong").textContent;');
  await driver.finishBackup();
  const original = await oracle('archive source A after GUI authenticated export');
  const originalHome = home(profile), homeBefore = await stat(originalHome), keyHash = await hash(join(workspace, 'database-key.file.v1'));
  const markerHash = await hash(join(home(profile), 'synthetic-monitored-login-completed'));
  const other = (await call('list_profiles')).profiles.find(item => item.id !== profile.id); assert.ok(other);
  await call('rename_profile', { id: other.id, label: 'Synthetic records before restore' }); await driver.setAppearance('dark');
  const preview = await call('prepare_restore_preview', { fileName, password });
  assert.deepEqual(await call('cancel_restore_preview', { previewId: preview.previewId }), { cancelled: true });
  const child = await pending(), before = await oracle('pending pair in state B before rejected tokens');
  const previous = await status(profile); assert.equal(previous.state, 'running'); assert.equal(previous.eligible, true); assert.equal(previous.readingActive, true);
  for (const previewId of [preview.previewId, randomUUID()]) {
    assert.deepEqual(await driver.invoke('apply_restore', { previewId, confirmed: true }), { ok: false, error: 'stale_restore_preview' });
    const after = await status(profile);
    assert.equal(after.state, 'running', 'An unknown or cancelled preview must not stop monitoring.');
    assert.equal(after.eligible, true, 'A rejected restore must not revoke the current login grant.');
    assert.equal(after.readingActive, true); assert.equal(after.readingRevision, previous.readingRevision); process.kill(child.pid, 0);
    assert.deepEqual(await oracle('rejected token preserves all forty-four tables'), before);
  }
  await capture('rejected-restore-retains-pending-read.png', pauseButton(profile));
  await driver.navigate('settings', 'data'); await button('Inspect a backup');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("#backup-file")&&!document.querySelector("#backup-file").disabled);'), 'backup catalog');
  await driver.selectVisibleOption('#backup-file', fileName); await driver.type('#backup-inspection-password', password); await driver.click('.backup-inspection-form button[type=submit]');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector(".backup-inspection-receipt"));'), 'authenticated archive inspection');
  await button('Preview restore'); await driver.type('#restore-preview-password', password); await driver.click('.restore-preview-form button[type=submit]');
  await waitFor(async () => driver.execute('return document.activeElement?.matches(".restore-preview");'), 'archive restore preview', 30000);
  const checkpointId = await driver.execute('return document.querySelector(".restore-preview").dataset.checkpointId;'); assert.match(checkpointId, /^[0-9a-f-]{36}$/);
  const checkpoint = join(workspace, 'restore-checkpoints', `${checkpointId}.sqlite`), checkpointHash = await hash(checkpoint);
  assert.equal((await stat(checkpoint)).mode & 0o777, 0o600);
  assert.equal((await readFile(checkpoint)).subarray(0, 16).equals(Buffer.from('SQLite format 3\0')), false);
  // Full checkpoint content is checked after actual Undo against all forty-four original state B tables.
  const restored = await confirm(original, child, 'archive-restore', true);
  assert.equal(await hash(checkpoint), checkpointHash);
  await approve(profile); await login(profile); const undoChild = await pending();
  await driver.navigate('settings', 'data'); await button('Undo a restore');
  await waitFor(async () => driver.execute('return Boolean(document.querySelector("#restore-checkpoint")&&!document.querySelector("#restore-checkpoint").disabled);'), 'saved copy catalog');
  const selected = (await call('list_restore_checkpoints')).checkpoints.find(item => item.id === checkpointId); assert.ok(selected);
  const label = await driver.execute('return (arguments[0]===null?"Date unavailable":new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(new Date(arguments[0]))+" UTC")+" · "+arguments[1];', [selected.modifiedAt, checkpointId]);
  await driver.selectVisibleOption('#restore-checkpoint', label); await button('Preview saved copy');
  await waitFor(async () => driver.execute('return document.activeElement?.matches(".restore-preview");'), 'checkpoint Undo preview', 30000);
  assert.equal(await driver.execute('return document.querySelector(".restore-preview").dataset.sourceCheckpointId;'), checkpointId);
  const undone = await confirm(before, undoChild, 'checkpoint-undo');
  assert.equal(await hash(checkpoint), checkpointHash);
  const startsBeforeRestart = (await appStarts(profile)).length;
  await closeNormally(); await open();
  // No Codex program is beside this app or on its path, so the restart has nothing to read with.
  assert.equal((await status(profile)).readingActive, false);
  assert.deepEqual((await oracle('genuine restart preserves recovered state B and no pending half')).tables, undone.tables);
  assert.equal((await appStarts(profile)).length, startsBeforeRestart);
  assert.equal(home(profile), originalHome); const homeAfter = await stat(originalHome); assert.equal(homeAfter.ino, homeBefore.ino); assert.equal(homeAfter.dev, homeBefore.dev);
  assert.equal(await hash(join(workspace, 'database-key.file.v1')), keyHash); assert.equal(await hash(join(home(profile), 'synthetic-monitored-login-completed')), markerHash);
  assert.equal(restored.tables.settings[0].theme, 'light'); assert.equal(undone.tables.settings[0].theme, 'dark');
  evidence.steps.push({ cancelledAndMissingTokensPreserveGrantAndPendingRead: true, selectedCheckpointUnchanged: true, archiveCreatedFreshEmptyPrivateHomes: true, undoRestoredExactSavedHomeMappings: true, originalHomeInodeAndProtectedKeyAndSyntheticMarkerPreserved: true, genuineRestartWithoutProgramReadsNothing: true, nativeExportAndRestoreAndUndoWithExplicitConsent: true });
  await closeNormally();
}

async function keyboardPause(profile) {
  await driver.openProfileOptions(profile.id); const manage = `[data-profile-id="${profile.id}"] [data-profile-action="options"]`; await driver.click(manage); await driver.click(manage);
  const focus = JSON.parse(execFileSync('/usr/bin/python3', [join(harness, 'x11-close.py'), String(await ownedPid()), 'focus'], { env: fixture.environment, encoding: 'utf8', timeout: 10000 }));
  await waitFor(async () => driver.execute('return document.hasFocus()&&document.activeElement===document.querySelector(arguments[0]);', [manage]), 'owned native window focused on Manage');
  // Pause precedes Manage profile in the inspector's keyboard order.
  let tabs = 0;
  for (; tabs < 16; tabs++) {
    if (await driver.execute('return document.activeElement===document.querySelector(arguments[0]);', [pauseButton(profile)])) break;
    await driver.execute('window.__monitorTabFrom=document.activeElement;return true;');
    await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'monitoring-tab', actions: [
      { type: 'keyDown', value: '\uE008' }, { type: 'keyDown', value: '\uE004' },
      { type: 'keyUp', value: '\uE004' }, { type: 'keyUp', value: '\uE008' },
    ] }] }); await driver.request('DELETE', `/session/${driver.session}/actions`);
    await waitFor(async () => driver.execute('return document.activeElement!==window.__monitorTabFrom;'), 'native Shift+Tab focus transition', 1500);
  }
  assert.equal(await driver.execute('return document.activeElement===document.querySelector(arguments[0]);', [pauseButton(profile)]), true, 'Real Shift+Tab must reach the selected Pause control.');
  await capture('monitoring-pending-keyboard-pause.png', pauseButton(profile));
  assert.equal(await driver.execute('return document.activeElement===document.querySelector(arguments[0]);', [pauseButton(profile)]), true);
  await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'monitoring-pause-enter', actions: [{ type: 'keyDown', value: '\uE007' }, { type: 'keyUp', value: '\uE007' }] }] }); await driver.request('DELETE', `/session/${driver.session}/actions`);
  await waitFor(async () => { const value = await status(profile); return value.state === 'paused' && !value.readingActive; }, 'keyboard pause reaps exact scheduled request', 45000);
  evidence.keyboardPause = { method: 'Native WebDriver Shift+Tab and Enter', onlyOwnedWindow: focus, tabs, exactPauseDestination: true, noSyntheticDomKeyDispatch: true };
}

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => { driver?.kill('SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  assert.equal(await hash(verifier), verifierDigest); evidence.application = { path: application, sha256: await hash(application) }; evidence.verifier = { path: verifier, sha256: verifierDigest, reusedReadOnlyQueryLogic: true };
  evidence.sourceCommit = sourceCommit(repository);
  fixture = await createFixture('runtime-monitoring'); workspace = dirname(fixture.database); executable = join(fixture.root, 'synthetic-monitored-provider');
  if (profileRemoval) { fixture.environment.HOME = join(fixture.root, 'synthetic-user-home'); await mkdir(fixture.environment.HOME, { mode: 0o700 }); }
  await copyFile(join(repository, providerPath), executable); await chmod(executable, 0o700); assert.equal(await hash(executable), providerSha); evidence.syntheticProviderSha256 = providerSha;
  const sentinel = await hash(join(fixture.dirs.codex, 'synthetic-fixture.txt')); assert.equal(await readFile(join(fixture.dirs.codex, 'synthetic-fixture.txt'), 'utf8'), CODEX_SENTINEL);
  await open(true); const protectedKeyHash = await hash(join(workspace, 'database-key.file.v1'));
  for (const [command, args] of [['load_monitoring', { unexpected: true }], ['start_profile_monitoring', { profileId: randomUUID(), approvalId: randomUUID(), confirmed: true }], ['pause_profile_monitoring', { profileId: randomUUID(), unexpected: true }]]) assert.deepEqual(await driver.invoke(command, args), { ok: false, error: 'invalid_arguments' });
  const first = await create('Synthetic monitored profile'), other = await create('Synthetic expired sign-in');
  await configure(first, 'success', false); await approve(first); const beforeSeed = process.hrtime.bigint(); const earlierReceipt = await seed(first);
  assert.equal((await status(first)).eligible, false); const seedStarts = (await appStarts(first)).length;
  assert.deepEqual(await driver.invoke('start_profile_monitoring', { profileId: first.id, approvalId }), { ok: false, error: 'monitoring_not_eligible' }); assert.equal((await appStarts(first)).length, seedStarts);
  if (profileRemoval) await loginForRemoval(first);
  else await login(first);
  if (profileRemoval) {
    await removeWhileMonitoring(first, other, earlierReceipt, protectedKeyHash, sentinel); evidence.result = 'passed';
  } else if (readingsExport) {
    await exportSavedReadings(first, other, protectedKeyHash, sentinel); evidence.result = 'passed';
  } else if (diagnostic) {
    evidence.requirement = 'NATIVE-MONITORING-STATUS-DIAGNOSTIC-001';
    evidence.scope = 'Bounded investigation of one post-login status command and the WebDriver async callback boundary. Not scheduled-monitoring acceptance.';
    const started = performance.now();
    console.log('Diagnostic: direct post-login refresh-status invocation begins.');
    try {
      const reply = await driver.invoke('load_profile_refresh_status', { profileId: first.id });
      evidence.steps.push({ directStatus: reply, elapsedMilliseconds: Math.round(performance.now() - started) });
      const idleSeconds = reply.ok ? reply.value.retryAfterSeconds : 0;
      console.log(`Diagnostic: preserving actual ${idleSeconds}s cooldown idle before the next status request.`);
      await delay(idleSeconds * 1000);
      const afterIdle = performance.now();
      try {
        const second = await driver.invoke('load_profile_refresh_status', { profileId: first.id });
        evidence.steps.push({ afterCooldownIdleStatus: second, idleSeconds, elapsedMilliseconds: Math.round(performance.now() - afterIdle) });
      } catch (error) {
        evidence.steps.push({ afterCooldownIdleStatusError: String(error), idleSeconds, elapsedMilliseconds: Math.round(performance.now() - afterIdle) });
      }
    } catch (error) {
      evidence.steps.push({ directStatusError: String(error), elapsedMilliseconds: Math.round(performance.now() - started) });
    }
    console.log('Diagnostic: independent page-side IPC probes begin.');
    await driver.execute('window.__monitorStatusProbe=[];for(const [command,args] of [["load_profile_refresh_status",{profileId:arguments[0]}],["bootstrap",{}],["load_monitoring",{}],["list_profiles",{}]]){window.__TAURI__.core.invoke(command,args).then(value=>window.__monitorStatusProbe.push({command,ok:true,retryAfterSeconds:value.retryAfterSeconds}),error=>window.__monitorStatusProbe.push({command,ok:false,error:String(error)}));}return true;', [first.id]);
    await waitFor(async () => (await driver.execute('return window.__monitorStatusProbe;')).length === 4, 'independent post-login IPC probes', 15000);
    const replies = await driver.execute('return window.__monitorStatusProbe;');
    assert.ok(replies.every(reply => reply.ok)); evidence.steps.push({ independentPageSideReplies: replies });
    await closeNormally(); evidence.result = 'passed';
  } else if (restoreRace) {
    await restoreWhilePending(first); evidence.result = 'passed';
  } else {
  // Finish the other profile's automatic login read before taking the first storage snapshot.
  // Its next scheduled read can then expire independently while the first profile is running.
  await login(other);
  await waitFor(async () => { const value = await saved(other); return Boolean(value.quota && value.activity); }, 'automatic reading for second profile', 45000);
  await driver.waitForProfileRefresh(first.id); const beforeScheduled = await saved(first), beforeScheduledOracle = await oracle('seed before explicit monitoring start'), initialRevision = (await status(first)).readingRevision, offset = (await appStarts(first)).length;
  await configure(other, 'signed_out'); await start(first);
  await waitFor(async () => { const value = await status(first); return value.readingRevision !== initialRevision && !value.readingActive; }, 'first scheduled atomic COMMIT', await scheduledDeadline(first, beforeSeed, 45000));
  const firstScheduled = await saved(first); pair(firstScheduled, first); assert.notEqual(firstScheduled.quota.collectionRunId, beforeScheduled.quota.collectionRunId);
  assert.equal((await call('bootstrap')).monitoring, 'running'); const firstStart = (await appStarts(first))[offset]; assert.ok(firstStart); await reaped(firstStart);
  checkScheduledStart(firstStart, beforeSeed, 'seed request to first scheduled process');
  await waitFor(async () => driver.execute('const quota=document.querySelector(arguments[0]),activity=document.querySelector(arguments[1]);return Boolean(quota&&activity&&quota.textContent.includes("75%")&&activity.textContent.includes("9007199254740993"));', [`[data-quota-saved="${first.id}"]`, `[data-activity-saved="${first.id}"]`]), 'background revision quietly reloads both real caches');
  assert.equal(await driver.execute('return document.activeElement===document.querySelector(arguments[0]);', [pauseButton(first)]), true, 'Background publication must not steal monitoring-control focus.');
  await driver.navigate('overview'); await capture('monitoring-running-overview-light.png', '.page-heading');
  const afterFirst = await oracle('first scheduled pair and existing history'); corroboratePair(beforeScheduledOracle, afterFirst, first, firstScheduled, other);
  const beforeManual = process.hrtime.bigint();
  await manual(first); const afterManual = await saved(first); assert.notEqual(afterManual.quota.collectionRunId, firstScheduled.quota.collectionRunId);
  const afterManualOracle = await oracle('manual pair after scheduled collection');
  corroboratePair(afterFirst, afterManualOracle, first, afterManual, other);
  const manualStart = (await appStarts(first))[offset + 1]; assert.ok(manualStart);
  const manualDelay = BigInt(manualStart.monotonicNs) - BigInt(firstStart.monotonicNs);
  assert.ok(manualDelay >= 0n && manualDelay < 30_000_000_000n, 'A scheduled read must not consume the manual cooldown.');
  evidence.steps.push({ actualManualStartAfterScheduledNanoseconds: manualDelay.toString(), scheduledDidNotConsumeManualCooldown: true });
  const beforeProfileEdits = await status(first), startsBeforeProfileEdits = (await appStarts(first)).length;
  const unrelatedView = await call('create_profile', { label: 'Synthetic unrelated profile' });
  const unrelated = unrelatedView.profiles.find(profile => profile.label === 'Synthetic unrelated profile'); assert.ok(unrelated);
  await call('rename_profile', { id: unrelated.id, label: 'Synthetic renamed profile' });
  await call('set_profile_archived', { id: unrelated.id, archived: true });
  const invalidRename = await driver.invoke('rename_profile', { id: first.id, label: '' });
  assert.equal(invalidRename.ok, false);
  const afterProfileEdits = await status(first);
  assert.equal(afterProfileEdits.state, 'running'); assert.equal(afterProfileEdits.eligible, true);
  assert.equal(afterProfileEdits.readingRevision, beforeProfileEdits.readingRevision);
  assert.equal((await appStarts(first)).length, startsBeforeProfileEdits);
  evidence.steps.push({ unrelatedCreateRenameArchiveAndFailedRenamePreserveRunningGrant: true, noProviderExecutionForProfileEdits: true });
  await configure(first, 'activity_hang');
  if ((await status(other)).issue !== 'sign_in_required') await start(other);
  await waitFor(async () => { const value = await status(other); return value.state === 'paused' && !value.eligible && !value.readingActive; }, 'invalid authentication revokes only selected eligibility', 45000);
  assert.equal((await status(first)).state, 'running'); assert.equal((await status(other)).issue, 'sign_in_required');
  await waitFor(async () => driver.execute('const panel=document.querySelector(arguments[0]);return panel?.dataset.monitoringState==="paused"&&panel.textContent.includes("Sign in again");', [`[data-monitoring-profile="${other.id}"]`]), 'renderer displays selected-profile sign-in expiry');
  await capture('monitoring-expired-sign-in-light-360.png', `[data-profile-id="${other.id}"]`, 360);
  await driver.openProfileOptions(first.id); await driver.setAppearance('dark');
  await capture('monitoring-controls-dark-360.png', pauseButton(first), 360);
  await capture('monitoring-controls-dark-text200-360.png', pauseButton(first), 360, 2);
  await driver.execute('document.documentElement.style.fontSize="";return true;'); await driver.setAppearance('light');
  const beforePending = await oracle('before second scheduled start after independent auth pause');
  checkOutbox(beforeScheduledOracle, beforePending, other, true);
  checkOutbox(afterManualOracle, beforePending, other);
  let pending; const deadline = process.hrtime.bigint() + 330_000_000_000n; let previousMinute = -1;
  while (process.hrtime.bigint() < deadline) {
    const starts = await appStarts(first);
    assert.ok(starts.length <= offset + 3, 'No replay burst or extra scheduled start.');
    const later = starts.slice(offset + 2);
    if (later.length) { const candidate = later[0]; if ((await observations(first)).some(row => row.pid === candidate.pid && row.kind === 'activity-pending')) { pending = candidate; break; } }
    const minute = Number((process.hrtime.bigint() - BigInt(firstStart.monotonicNs)) / 60_000_000_000n);
    if (minute !== previousMinute) { previousMinute = minute; console.log(`Native monitoring interval: minute ${minute}; next ${String((await status(first)).nextReadInSeconds)} seconds`); }
    await delay(1000);
  }
  assert.ok(pending, 'The second real scheduled start must reach pending activity.');
  checkScheduledStart(pending, beforeManual, 'manual request to second scheduled process');
  const delta = BigInt(pending.monotonicNs) - BigInt(firstStart.monotonicNs); assert.ok(delta >= 300_000_000_000n, `Actual app-server interval below 300 seconds: ${delta}`);
  assert.deepEqual(await oracle('pending second scheduled quota cannot publish half a pair'), beforePending); assert.equal((await status(first)).readingActive, true);
  await keyboardPause(first); await reaped(pending);
  const afterPause = await oracle('explicit pause preserves every accepted table column');
  // OU-MON-015, SC-065: the saved pause of this account is the only row that Pause adds.
  const pauseRow = row => row.adapter_id === `paused:${first.id}`;
  assert.equal(afterPause.tables.adapter_settings.filter(pauseRow).length, 1, 'Pause is saved for the restart');
  afterPause.tables.adapter_settings = afterPause.tables.adapter_settings.filter(row => !pauseRow(row));
  assert.deepEqual(afterPause, beforePending);
  evidence.steps.push({ actualScheduledAppServerIntervalNanoseconds: delta.toString(), realWaitNoClockInjection: true, firstScheduledCommitted: true, secondScheduledCancelledBeforeCommit: true });
  await capture('monitoring-paused-retained-light-360.png', `[data-profile-id="${first.id}"]`, 360); await capture('monitoring-paused-retained-text200-360.png', startButton(first), 360, 2); await driver.execute('document.documentElement.style.fontSize="";return true;');
  // OU-MON-013, SC-055, SC-057. After a restart the connected account gets one read at once and then
  // its schedule, with no approval, sign-in or Start. The reviewed program is beside the app.
  await configure(first, 'success'); await start(first);
  const beforeRestart = await saved(first), beforeRestartObservations = (await observations(first)).length;
  await closeNormally();
  const desktop = join(fixture.root, 'desktop'); await mkdir(desktop, { mode: 0o700 });
  await copyFile(application, join(desktop, 'openusage-desktop')); await chmod(join(desktop, 'openusage-desktop'), 0o700);
  await copyFile(executable, join(desktop, 'openusage-codex')); await chmod(join(desktop, 'openusage-codex'), 0o700);
  application = join(desktop, 'openusage-desktop');
  const restartRequested = process.hrtime.bigint(); await open();
  await waitFor(async () => { const value = await saved(first); return value.quota.collectionRunId !== beforeRestart.quota.collectionRunId && value.activity.collectionRunId !== beforeRestart.activity.collectionRunId; }, 'automatic reading after a restart', 45000);
  pair(await saved(first), first);
  await waitFor(async () => { const value = await status(other); return value.state !== 'running' && !value.readingActive; }, 'expired sign-in has no schedule after the restart', 45000);
  const afterRestart = await status(first); assert.equal(afterRestart.state, 'running'); assert.equal(afterRestart.globalState, 'running');
  const sinceRestart = (await observations(first)).slice(beforeRestartObservations);
  assert.equal(sinceRestart.filter(row => row.kind === 'start' && row.arguments[0] === 'app-server').length, 1, 'one read after the restart');
  assert.ok(!sinceRestart.some(row => row.kind.startsWith('login-') || row.request?.method === 'account/login/start'), 'no new sign-in');
  await driver.openProfileOptions(first.id); await capture('monitoring-after-restart-light-360.png', `[data-profile-id="${first.id}"]`, 360);
  await configure(first, 'activity_hang'); const beforeExit = await oracle('before exit cancels the pending scheduled read'), exitOffset = (await appStarts(first)).length;
  let exitChild; await waitFor(async () => { exitChild = (await appStarts(first))[exitOffset]; return Boolean(exitChild && (await observations(first)).some(row => row.pid === exitChild.pid && row.kind === 'activity-pending')); }, 'owned pending scheduled child before normal exit', await scheduledDeadline(first, restartRequested, 15000));
  checkScheduledStart(exitChild, restartRequested, 'restart to second scheduled process');
  await closeNormally(); await reaped(exitChild); assert.deepEqual(await oracle('normal exit joins scheduler without accepting pending half'), beforeExit);
  assert.deepEqual(await readdir(fixture.dirs.codex), ['synthetic-fixture.txt']); assert.equal(await hash(join(fixture.dirs.codex, 'synthetic-fixture.txt')), sentinel);
  assert.equal(await hash(join(workspace, 'database-key.file.v1')), protectedKeyHash);
  assert.equal(await hash(application), evidence.application.sha256); assert.equal(await hash(executable), providerSha);
  evidence.steps.push({ restartReadsWithoutSignInOrStart: true, invalidAuthenticationPausesOnlySelectedProfile: true, exactScheduledPauseReaped: true, normalExitReapedWorkerChild: true, encryptedDatabaseKeyUnchangedByMonitoring: true });
  evidence.result = 'passed';
  }
} catch (error) {
  evidence.error = error.stack ?? String(error); process.exitCode = 1;
  if (driver?.session) try {
    await driver.execute('window.__monitorFailureIpc={};const profileId=document.querySelector("[data-profile-id]")?.getAttribute("data-profile-id");for(const [command,args] of [["bootstrap",{}],["load_monitoring",{}],["load_profile_refresh_status",{profileId}]]){window.__monitorFailureIpc[command]={pending:true};window.__TAURI__.core.invoke(command,args).then(()=>window.__monitorFailureIpc[command]={ok:true},error=>window.__monitorFailureIpc[command]={ok:false,error:String(error)});}return true;');
    await delay(1000); evidence.failureIpc = await driver.execute('return window.__monitorFailureIpc;');
  } catch (problem) { evidence.failureIpcProbeError = String(problem); }
  if (driver?.session) try { evidence.failureView = await driver.execute('return {activeTag:document.activeElement?.tagName,activeId:document.activeElement?.id,view:document.querySelector("[data-workspace-nav][aria-current=page]")?.getAttribute("data-workspace-nav"),profileCount:document.querySelectorAll("[data-profile-id]").length};'); await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {}
} finally {
  try { await driver?.stop(); } catch (error) { evidence.cleanupError = error.message; evidence.result = 'failed'; process.exitCode = 1; }
  if (fixture) { stopGroup(fixture.bus, 'SIGKILL'); await rm(fixture.root, { recursive: true, force: true }); }
  evidence.finishedAt = new Date().toISOString(); await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 }); console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`); if (evidence.error) console.error(evidence.error);
}
