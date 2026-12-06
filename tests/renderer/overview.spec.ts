import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { ProfileRecord, ProfileRemovalPreview, SavedProfileActivity, SavedProfileQuota, SavedProfileHeatmap, ReadingEvidenceTarget, ProfileReadingEvidence } from '../../desktop/src/contracts';
import { closeDetail, navigate, openOptions, openReadingDetails, openReadings, selectedCard, openActivity, openCards, openPane, openScene } from './navigation';

// Synthetic renderer fixtures. Native provider processes and encrypted storage are separate acceptance checks.
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const observedAtUtc = '2026-10-20T00:00:00.000Z';
function activity(profileId: string, lifetimeTokens: string): SavedProfileActivity {
  return { profileId, bindingId: '33333333-3333-4333-8333-333333333333', collectionRunId: '44444444-4444-4444-8444-444444444444',
    providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc, identityConfidence: 'provisional', verifiedIdentityKey: null,
    monitoring: 'stopped', accepted: true, coverage: 'unknown', scope: 'account_activity_with_unknown_application_scope', audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' }, freshness: 'unknown',
    summary: { lifetimeTokens, peakDailyTokens: '9223372036854775807', currentStreakDays: '0', longestStreakDays: null, longestRunningTurnSec: null },
    dailyState: 'unavailable', dailyUsageBuckets: [], dailyTruncated: false, dailyChart: { maxTokens: null, bars: [] } };
}
function quota(profileId: string, remaining = 0): SavedProfileQuota {
  return { profileId, bindingId: '33333333-3333-4333-8333-333333333333', collectionRunId: '55555555-5555-4555-8555-555555555555',
    providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc, identityConfidence: 'provisional', verifiedIdentityKey: null,
    monitoring: 'stopped', accepted: true, coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope', audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' }, freshness: 'unknown',
    availableResetCredits: '0', resetCreditDetails: null, limits: [{ limitId: 'codex', limitName: 'Synthetic account limit', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
      primary: { usedPercent: 100 - remaining, derivedRemainingPercent: remaining, windowDurationMins: 300, resetsAtUnix: null, label: 'Five-hour', resetState: 'expected' }, secondary: null }] };
}
function savedEvidence(reading: SavedProfileActivity | SavedProfileQuota, method: 'activity' | 'quota'): Extract<ProfileReadingEvidence, { availability: 'complete' }> {
  return {
    profileId: reading.profileId, availability: 'complete', record: {
      runId: reading.collectionRunId, method, adapterId: 'codex_app_server', adapterRevision: 7,
      sourceLevel: 'official', readingStatus: 'official', sourceKind: reading.sourceKind, providerVersion: reading.providerVersion, observedAtUtc: reading.observedAtUtc,
      projectionVersion: 1, redactedResponseHash: (method === 'activity' ? 'a' : 'c').repeat(64), formatFingerprint: (method === 'activity' ? 'b' : 'd').repeat(64),
      checkResults: [{ id: 'rpc_envelope', result: 'passed' }, { id: 'request_id', result: 'passed' }, { id: 'response_fields', result: 'passed' }],
      comparisonResult: 'not_performed', unusedFields: [],
    },
  };
}
type Pending = { profileId: string; kind: string; resolve: (value: unknown) => void };
type Fixture = { calls: string[]; deferFirst: boolean; mismatchFirst: boolean; pending: Pending[]; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null>; rejectQuota: string[]; mismatchQuota: string[]; deferQuota: string[]; removalPreview: ProfileRemovalPreview | null; removalCalls: { command: string; args: Record<string, unknown> }[]; rejectRemoval: boolean; deferRemoval: boolean; evidence: Record<string, unknown>; evidenceRequests: ReadingEvidenceTarget[]; deferEvidence: boolean; rejectEvidence: boolean };
type FixtureWindow = Window & { overviewFixture: Fixture };

async function open(page: Page, options: { empty?: boolean; deferFirst?: boolean; chart?: boolean; count?: number; freshQuotas?: boolean; deferSecond?: boolean; year?: boolean; aggregation?: boolean; activities?: Record<string, SavedProfileActivity | null>; quotas?: Record<string, SavedProfileQuota | null>; evidence?: Record<string, unknown> } = {}) {
  const chartActivity = activity(first, '0');
  if (options.chart) {
    chartActivity.dailyState = 'returned';
    const { bindingId, collectionRunId, providerVersion, sourceKind, audit } = chartActivity;
    const observation = { bindingId, collectionRunId, providerVersion, sourceKind, audit };
    chartActivity.dailyUsageBuckets = [
      { ...observation, date: '2026-10-01', tokens: '0', observedAtUtc, freshness: 'stale' },
      { ...observation, date: '2026-10-03', tokens: '9007199254740993', observedAtUtc, freshness: 'fresh' },
    ];
    chartActivity.dailyChart = { maxTokens: '9007199254740993', bars: [{ date: '2026-10-01', heightBasisPoints: 0 }, { date: '2026-10-03', heightBasisPoints: 10000 }] };
  }
  const ids = [first, second, ...Array.from({ length: Math.max(0, (options.count ?? 2) - 2) }, (_, index) => `${String(index + 3).padStart(8, '0')}-6666-4666-8666-666666666666`)];
  const readings = { ...Object.fromEntries(ids.map(id => [id, id === first ? chartActivity : activity(id, '9223372036854775807')])), ...options.activities };
  const quotas = { ...Object.fromEntries(ids.map((id, index) => {
    const value = quota(id, index === 0 ? 0 : index === 1 ? 75 : index * 10);
    if (options.freshQuotas) value.freshness = 'fresh';
    return [id, value];
  })), ...options.quotas };
  const heatmap: SavedProfileHeatmap = { profileId: first, bindingId: chartActivity.bindingId, collectionRunId: chartActivity.collectionRunId, sourceKind: 'test_fixture', scope: chartActivity.scope, coverage: 'unknown', observedAtUtc, mode: 'daily', periodStart: '2026-10-01', periodEnd: '2026-10-03', scaleMaximum: '9007199254740993', cells: [
    { startDate: '2026-10-01', endDate: '2026-10-01', tokens: '0', level: 0, knownDays: 1, expectedDays: 1, observedAtUtc, freshness: 'stale' },
    { startDate: '2026-10-02', endDate: '2026-10-02', tokens: null, level: 0, knownDays: 0, expectedDays: 1, observedAtUtc: null, freshness: 'unknown' },
    { startDate: '2026-10-03', endDate: '2026-10-03', tokens: '9007199254740993', level: 4, knownDays: 1, expectedDays: 1, observedAtUtc, freshness: 'fresh' },
  ] };
  if (options.year) {
    heatmap.periodStart = '2025-10-23'; heatmap.periodEnd = '2026-10-22'; heatmap.scaleMaximum = '364';
    heatmap.cells = Array.from({ length: 365 }, (_, index) => {
      const date = new Date(Date.UTC(2025, 9, 23 + index)).toISOString().slice(0, 10);
      return { startDate: date, endDate: date, tokens: index % 10 === 0 ? null : String(index), level: index % 10 === 0 ? 0 : 3, knownDays: index % 10 === 0 ? 0 : 1, expectedDays: 1, observedAtUtc: index % 10 === 0 ? null : observedAtUtc, freshness: 'unknown' as const };
    });
  }
  if (options.aggregation) { heatmap.cells[2]!.tokens = '30'; heatmap.scaleMaximum = '30'; }
  await page.addInitScript(({ first, second, ids, readings, quotas, options, heatmap }) => {
    const observedAtUtc = heatmap.observedAtUtc;
    const fixture: Fixture = { calls: [], deferFirst: options.deferFirst ?? false, mismatchFirst: false, pending: [], profiles: ids.map((id, index) => ({ id, label: index === 0 ? 'Zero fixture' : index === 1 ? 'Large fixture' : `Fixture ${index + 1}`, environment: 'native', archived: false, connectionState: options.aggregation ? 'connected' : 'authentication_required' })), quotas, rejectQuota: [], mismatchQuota: [], deferQuota: options.deferSecond ? [second] : [], removalPreview: null, removalCalls: [], rejectRemoval: false, deferRemoval: false, evidence: options.evidence ?? {}, evidenceRequests: [], deferEvidence: false, rejectEvidence: false };
    Object.assign(window, { overviewFixture: fixture });
    let theme = 'light';
    let removalSequence = 1;
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      fixture.calls.push(command);
      if (command === 'load_profile_reading_evidence') {
        const target = { profileId: String(args.profileId), runId: String(args.runId), method: String(args.method) } as ReadingEvidenceTarget;
        fixture.evidenceRequests.push(target);
        if (fixture.deferEvidence) return await new Promise<unknown>(resolve => fixture.pending.push({ profileId: target.profileId, kind: `evidence:${target.method}`, resolve })) as T;
        if (fixture.rejectEvidence) throw 'provider_evidence_load_failed';
        return structuredClone(fixture.evidence[`${target.profileId}:${target.method}:${target.runId}`] ?? null) as T;
      }
      if (command === 'load_time_zone') return { timeZone: localStorage.getItem('fixture-zone') ?? 'UTC' } as T;
      if (command === 'set_time_zone') { localStorage.setItem('fixture-zone', String(args.timeZone)); return { timeZone: args.timeZone } as T; }
      if (command === 'load_combined_heatmap') return { status: 'unavailable', includedProfileIds: [], exclusions: (args.profileIds as string[]).map(profileId => ({ profileId, reason: 'not_connected' })) } as T;
      if (command === 'load_activity_dashboard') {
        const selected = args.profileIds as string[], view = String(args.view), mode = String(args.mode);
        const start = String(args.startDate), end = String(args.endDate), days = Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
        const included = selected.filter(id => options.chart && (id === first || options.aggregation) && view !== 'verified' && (view === 'individual' || fixture.profiles.find(p => p.id === id)?.connectionState === 'connected'));
        const members = included.map(id => {
          const rows = heatmap.cells.filter(c => c.startDate >= start && c.startDate <= end && (id === first ? c.tokens !== null : c.startDate === '2026-10-03'));
          const total = rows.length ? rows.reduce((n,c) => n+BigInt(id === first ? c.tokens! : '10'),0n).toString() : null;
          return { profileId:id,label:fixture.profiles.find(p => p.id===id)!.label,tokens:total,shareBasisPoints:null as number|null,knownDays:rows.length,sourceKind:'test_fixture',scope:heatmap.scope,observedAtUtc,bindingId:heatmap.bindingId,collectionRunId:heatmap.collectionRunId };
        });
        const total = members.some(m => m.tokens!==null) ? members.reduce((n,m)=>n+BigInt(m.tokens??'0'),0n) : null;
        let assigned=0;
        if (total!==null && total>0n) for (const m of members) if (m.tokens!==null) { m.shareBasisPoints=Number(BigInt(m.tokens)*10000n/total);assigned+=m.shareBasisPoints; }
        if (assigned && assigned<10000) members.find(m=>m.shareBasisPoints!==null)!.shareBasisPoints!+=10000-assigned;
        const daily = heatmap.cells.filter(c=>c.startDate>=start&&c.startDate<=end).map(c=> {
          const reporting=members.filter(m=>m.profileId===first?c.tokens!==null:c.startDate==='2026-10-03');
          const tokens=reporting.length?reporting.reduce((n,m)=>n+BigInt(m.profileId===first?c.tokens!:'10'),0n).toString():null;
          return {...c,tokens,level:tokens===null||tokens==='0'?0:4,knownDays:tokens===null?0:1,expectedDays:1,observedAtUtc:tokens===null?null:observedAtUtc,knownContributions:reporting.length,expectedContributions:members.length};
        });
        let cells = daily;
        if (mode==='weekly' && daily.length) cells=[{...daily[0]!,startDate:'2026-09-28',endDate:'2026-10-04',tokens:total?.toString()??null,level:total===null||total===0n?0:4,knownDays:daily.filter(c=>c.tokens!==null).length,expectedDays:7,observedAtUtc:total===null?null:observedAtUtc,knownContributions:members.reduce((n,m)=>n+m.knownDays,0),expectedContributions:7*members.length}];
        if (mode==='cumulative') { let sum:bigint|null=null,known=0,contributions=0;cells=daily.map((c,index)=> {if(c.tokens!==null){sum=(sum??0n)+BigInt(c.tokens);known++;} contributions+=c.knownContributions;return {...c,tokens:sum===null?null:String(sum),level:sum===null||sum===0n?0:4,knownDays:known,expectedDays:index+1,observedAtUtc:sum===null?null:observedAtUtc,knownContributions:contributions,expectedContributions:(index+1)*members.length};}); }
        return { view,status:members.length?'available':'unavailable',mode,periodStart:start,periodEnd:end,sourceKind:members.length?'test_fixture':'unverified',observedAtUtc:members.length?observedAtUtc:null,scopeVerified:false,totalTokens:total?.toString()??null,knownContributions:members.reduce((n,m)=>n+m.knownDays,0),expectedContributions:days*members.length,scaleMaximum:heatmap.scaleMaximum,members,exclusions:selected.filter(id=>!included.includes(id)).map(profileId=>({profileId,reason:fixture.profiles.find(p=>p.id===profileId)?.connectionState!=='connected'&&view!=='individual'?'not_connected':view==='verified'?'identity_unverified':'activity_unavailable'})),cells:members.length?cells:[] } as T;
      }
      if (command === 'load_profile_heatmap') {
        if (!options.chart || args.profileId !== first) return null as T;
        if (args.mode === 'weekly') return { ...heatmap, mode: 'weekly', cells: [{ ...heatmap.cells[2], startDate: '2026-09-28', endDate: '2026-10-04', knownDays: 2, expectedDays: 7 }] } as T;
        if (args.mode === 'cumulative') return { ...heatmap, mode: 'cumulative', cells: heatmap.cells.map((cell, index) => ({ ...cell, tokens: index < 2 ? '0' : cell.tokens, knownDays: index < 2 ? 1 : 2, expectedDays: index + 1, observedAtUtc, freshness: 'stale' })) } as T;
        return heatmap as T;
      }
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', profiles: [] } as T;
      if (command === 'bootstrap') return { storage: 'ready', theme, schemaVersion: 4, activeProfiles: fixture.profiles.filter(profile => !profile.archived).length, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'key_file', storageIssue: null } as T;
      if (command === 'list_profiles') return { activeProfiles: fixture.profiles.filter(profile => !profile.archived).length, profiles: fixture.profiles } as T;
      if (['prepare_profile_removal', 'apply_profile_removal', 'cancel_profile_removal'].includes(command)) {
        fixture.removalCalls.push({ command, args: structuredClone(args) });
        if (command === 'prepare_profile_removal') {
          const profile = fixture.profiles.find(profile => profile.id === args.profileId);
          if (!profile) throw 'profile_not_found';
          const preview: ProfileRemovalPreview = { approvalId: `dddddddd-dddd-4ddd-8ddd-${String(removalSequence++).padStart(12, '0')}`, profileId: profile.id, label: profile.label, history: args.history as 'archive' | 'delete' };
          fixture.removalPreview = preview;
          if (fixture.deferRemoval) {
            fixture.deferRemoval = false;
            return await new Promise<unknown>(resolve => fixture.pending.push({ profileId: profile.id, kind: 'removal', resolve })) as T;
          }
          return structuredClone(preview) as T;
        }
        if (command === 'cancel_profile_removal') {
          const cancelled = fixture.removalPreview?.approvalId === args.approvalId;
          if (cancelled) fixture.removalPreview = null;
          return { cancelled } as T;
        }
        const preview = fixture.removalPreview;
        fixture.removalPreview = null;
        if (!preview || preview.approvalId !== args.approvalId || preview.profileId !== args.profileId || preview.history !== args.history || args.confirmed !== true || fixture.rejectRemoval) throw 'stale_profile_removal';
        if (preview.history === 'archive') fixture.profiles = fixture.profiles.map(profile => profile.id === preview.profileId ? { ...profile, archived: true } : profile);
        else fixture.profiles = fixture.profiles.filter(profile => profile.id !== preview.profileId);
        return structuredClone({ activeProfiles: fixture.profiles.filter(profile => !profile.archived).length, profiles: fixture.profiles }) as T;
      }
      if (command === 'set_profile_archived') {
        fixture.profiles.find(profile => profile.id === args.id)!.archived = args.archived === true;
        return { activeProfiles: fixture.profiles.filter(profile => !profile.archived).length, profiles: fixture.profiles } as T;
      }
      if (command === 'set_theme') { theme = String(args.theme); return { storage: 'ready', theme, schemaVersion: 4, activeProfiles: fixture.profiles.filter(profile => !profile.archived).length, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'key_file', storageIssue: null } as T; }
      if (command === 'load_profile_refresh_status') return { profileId: args.profileId, retryAfterSeconds: 0 } as T;
      if (command === 'load_profile_activity' || command === 'load_profile_quota') {
        const id = String(args.profileId), kind = command === 'load_profile_activity' ? 'activity' : 'quota';
        if (kind === 'quota' && fixture.rejectQuota.includes(id)) throw 'provider_quota_load_failed';
        if (fixture.deferFirst && id === first || kind === 'quota' && fixture.deferQuota.includes(id)) return await new Promise<unknown>(resolve => fixture.pending.push({ profileId: id, kind, resolve })) as T;
        if (options.empty) return null as T;
        const selected = fixture.mismatchFirst && id === first ? second : kind === 'quota' && fixture.mismatchQuota.includes(id) ? first : id;
        const values: Record<string, SavedProfileActivity | SavedProfileQuota | null> = kind === 'activity' ? readings : fixture.quotas;
        return structuredClone(values[selected]) as T;
      }
      throw new Error(`Unexpected overview fixture command: ${command}`);
    } } };
  }, { first, second, ids, readings, quotas, options, heatmap });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Usage overview', exact: true })).toBeVisible();
}
const dashboard = (page: Page) => page.getByRole('region', { name: 'Usage overview', exact: true });
async function choose(page: Page, label: string) {
  await openActivity(page);
  await dashboard(page).locator('[data-overview-hero] [role="group"][aria-label="Accounts shown"]').getByRole('button', { name: label, exact: true }).click();
  await openCards(page);
  await expect(selectedCard(page)).toContainText(label);
}
const exactLarge = '9,223,372,036,854,775,807';

test('saved reading evidence loads only on request and stays with its selected method', async ({ page }) => {
  const savedActivity = activity(first, '9007199254740993'), savedQuota = quota(first);
  const activityEvidence = savedEvidence(savedActivity, 'activity'), quotaEvidence = savedEvidence(savedQuota, 'quota');
  activityEvidence.record.unusedFields = [{ location: 'activity_summary', fieldCount: 2 }];
  quotaEvidence.record.unusedFields = [{ location: 'quota_window', fieldCount: 3 }];
  await open(page, { activities: { [first]: savedActivity }, evidence: {
    [`${first}:activity:${savedActivity.collectionRunId}`]: activityEvidence,
    [`${first}:quota:${savedQuota.collectionRunId}`]: quotaEvidence,
  } });
  await choose(page, 'Zero fixture');
  await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
  let detail = page.getByRole('dialog', { name: 'Lifetime details', exact: true });
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.evidenceRequests)).toEqual([]);
  await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
  const row = (label: string) => detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
  await expect(row('Reading status')).toHaveText('Official');
  await expect(row('Adapter revision')).toHaveText('7');
  await expect(row('Response hash')).toHaveText('a'.repeat(64));
  await expect(row('Format fingerprint')).toHaveText('b'.repeat(64));
  await expect(row('Unused fields')).toHaveText('Activity summary: 2');
  await expect(row('Exact value')).toHaveText('9,007,199,254,740,993');
  await detail.getByRole('button', { name: 'Hide evidence', exact: true }).click();
  await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.evidenceRequests)).toHaveLength(1);
  await closeDetail(page); await selectedCard(page).locator('[data-overview-reading-details]').click();
  detail = page.getByRole('dialog', { name: 'Reading details', exact: true });
  await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
  await expect(row('Response hash')).toHaveText('c'.repeat(64));
  await expect(row('Unused fields')).toHaveText('Quota window: 3');
  await expect(row('Scope')).toHaveText('Account quota; application scope unknown');
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.evidenceRequests)).toEqual([
    { profileId: first, runId: savedActivity.collectionRunId, method: 'activity' },
    { profileId: first, runId: savedQuota.collectionRunId, method: 'quota' },
  ]);
});

test('historical unavailable and rejected evidence preserve the selected saved value', async ({ page }) => {
  const reading = activity(first, '9007199254740993'), good = savedEvidence(reading, 'activity');
  const key = `${first}:activity:${reading.collectionRunId}`;
  const gap: ProfileReadingEvidence = { profileId: first, availability: 'legacy_gap', runId: reading.collectionRunId, method: 'activity' };
  await open(page, { activities: { [first]: reading } }); await choose(page, 'Zero fixture');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9007199254740993');
  for (const [reply, reason] of [
    [gap, 'Historical reading'], [null, null],
    [{ ...good, record: { ...good.record, providerVersion: '0.164.0' } }, 'Reading changed'],
    [{ ...good, record: { ...good.record, email: 'synthetic-private@example.invalid' } }, 'Read failed'],
  ] as const) {
    await page.evaluate(({ key, reply }) => { (window as unknown as FixtureWindow).overviewFixture.evidence[key] = reply; }, { key, reply });
    await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
    const detail = page.getByRole('dialog', { name: 'Lifetime details', exact: true });
    const row = (label: string) => detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
    await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
    await expect(row('Evidence status')).toContainText('Not available');
    if (reason) await expect(row('Reason')).toHaveText(reason);
    else await expect(row('Reason')).toHaveCount(0);
    await expect(row('Reading status')).toHaveCount(0); await expect(row('Response hash')).toHaveCount(0);
    await expect(row('Exact value')).toHaveText('9,007,199,254,740,993');
    await expect(detail).not.toContainText('synthetic-private@example.invalid');
    await closeDetail(page);
  }
  await page.evaluate(() => { (window as unknown as FixtureWindow).overviewFixture.rejectEvidence = true; });
  await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
  const detail = page.getByRole('dialog', { name: 'Lifetime details', exact: true });
  await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
  await expect(detail.getByRole('alert')).toHaveText('Not available');
  await page.evaluate(({ key, good }) => { const fixture = (window as unknown as FixtureWindow).overviewFixture; fixture.rejectEvidence = false; fixture.evidence[key] = good; }, { key, good });
  await detail.getByRole('button', { name: 'Retry evidence', exact: true }).click();
  await expect(detail.locator('dt').filter({ hasText: /^Reading status$/ }).locator('+ dd')).toHaveText('Official');
  await expect(detail.locator('dt').filter({ hasText: /^Exact value$/ }).locator('+ dd')).toHaveText('9,007,199,254,740,993');
});

test('a closed evidence request cannot replace another profiles selected record', async ({ page }) => {
  const firstReading = activity(first, '9007199254740993');
  const secondReading = { ...activity(second, '9223372036854775807'), collectionRunId: '66666666-6666-4666-8666-666666666666' };
  const firstReply = savedEvidence(firstReading, 'activity'), secondReply = savedEvidence(secondReading, 'activity');
  secondReply.record.redactedResponseHash = 'e'.repeat(64); secondReply.record.adapterRevision = 19;
  await open(page, { activities: { [first]: firstReading, [second]: secondReading } }); await choose(page, 'Zero fixture');
  await page.evaluate(() => { (window as unknown as FixtureWindow).overviewFixture.deferEvidence = true; });
  await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
  await page.getByRole('dialog', { name: 'Lifetime details', exact: true }).getByRole('button', { name: 'Show evidence', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.pending.filter(item => item.kind === 'evidence:activity').length)).toBe(1);
  await closeDetail(page); await choose(page, 'Large fixture');
  await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
  const detail = page.getByRole('dialog', { name: 'Lifetime details', exact: true });
  await detail.getByRole('button', { name: 'Show evidence', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.pending.filter(item => item.kind === 'evidence:activity').length)).toBe(2);
  await page.evaluate(({ second, reply }) => { const pending = (window as unknown as FixtureWindow).overviewFixture.pending; pending.splice(pending.findIndex(item => item.profileId === second && item.kind === 'evidence:activity'), 1)[0]!.resolve(reply); }, { second, reply: secondReply });
  const hash = detail.locator('dt').filter({ hasText: /^Response hash$/ }).locator('+ dd');
  await expect(hash).toHaveText('e'.repeat(64));
  await page.evaluate(({ first, reply }) => { const pending = (window as unknown as FixtureWindow).overviewFixture.pending; pending.splice(pending.findIndex(item => item.profileId === first && item.kind === 'evidence:activity'), 1)[0]!.resolve(reply); }, { first, reply: firstReply });
  await expect(hash).toHaveText('e'.repeat(64));
  await expect(detail.locator('dt').filter({ hasText: /^Adapter revision$/ }).locator('+ dd')).toHaveText('19');
  await expect(detail.locator('dt').filter({ hasText: /^Exact value$/ }).locator('+ dd')).toHaveText(exactLarge);
});

test('account activity summary details use their own saved source and observation', async ({ page }) => {
  const savedActivity: SavedProfileActivity = {
    ...activity(first, '9223372036854775807'), sourceKind: 'official_artifact', providerVersion: '0.190.0',
    observedAtUtc: '2026-10-19T12:30:00.000Z', freshness: 'stale',
  };
  const savedQuota: SavedProfileQuota = { ...quota(first), freshness: 'fresh' };
  await open(page, { activities: { [first]: savedActivity }, quotas: { [first]: savedQuota } });
  await choose(page, 'Zero fixture');
  for (const [id, name] of [['lifetime', 'Lifetime'], ['peak', 'Peak day'], ['streak', 'Streak'], ['task', 'Longest task']]) {
    await test.step(name!, async () => {
      await selectedCard(page).locator(`[data-overview-stat="${id}"]`).click();
      const detail = page.getByRole('dialog', { name: `${name} details`, exact: true });
      const row = (label: string) => detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
      await expect(row('Source')).toHaveText('Codex app-server · 0.190.0');
      await expect(row('Observed').locator('time')).toHaveAttribute('datetime', '2026-10-19T12:30:00.000Z');
      await expect(row('Freshness')).toHaveText('Stale');
      await expect(row('Scope')).toHaveText('Account activity; application scope unknown');
      await expect(row('Coverage')).toHaveText('Unknown');
      await expect(row('Identity')).toHaveText('Provisional');
      if (id === 'lifetime' || id === 'peak') await expect(row('Exact value')).toHaveText(exactLarge);
      if (id === 'streak') {
        await expect(row('Current streak')).toHaveText('0 days');
        await expect(row('Longest streak')).toHaveText('Not available');
      }
      if (id === 'task') await expect(row('Longest task')).toHaveText('Not available');
      await closeDetail(page);
    });
  }
});

test('missing account activity stays unavailable while quota details retain quota provenance', async ({ page }) => {
  const savedQuota: SavedProfileQuota = { ...quota(first), freshness: 'fresh', availableResetCredits: '3' };
  await open(page, { activities: { [first]: null }, quotas: { [first]: savedQuota } });
  await choose(page, 'Zero fixture');
  for (const [id, name] of [['lifetime', 'Lifetime'], ['peak', 'Peak day'], ['streak', 'Streak'], ['task', 'Longest task']]) {
    await selectedCard(page).locator(`[data-overview-stat="${id}"]`).click();
    const detail = page.getByRole('dialog', { name: `${name} details`, exact: true });
    const row = (label: string) => detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
    await expect(row('Source')).toHaveText('Not available');
    await expect(row('Observed')).toHaveText('Not available');
    await expect(row('Freshness')).toHaveText('Freshness unknown');
    await expect(row('Scope')).toHaveText('Account activity; application scope unknown');
    await expect(row('Coverage')).toHaveText('Unknown');
    await expect(row('Identity')).toHaveText('Not available');
    await expect(detail.locator('time')).toHaveCount(0);
    await expect(detail).not.toContainText('0.163.0');
    await expect(detail).not.toContainText('Provisional');
    for (const label of id === 'streak' ? ['Current streak', 'Longest streak'] : [id === 'task' ? 'Longest task' : 'Exact value']) {
      await expect(row(label)).toHaveText('Not available');
    }
    await closeDetail(page);
  }
  for (const resetCredits of [false, true]) {
    if (resetCredits) await selectedCard(page).getByRole('button', { name: '3 reset credits', exact: true }).click();
    else await openReadingDetails(page);
    const detail = page.getByRole('dialog', { name: resetCredits ? 'Reset credits details' : 'Reading details', exact: true });
    const row = (label: string) => detail.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
    await expect(row('Source')).toHaveText('Synthetic test data · 0.163.0');
    await expect(row('Observed').locator('time')).toHaveAttribute('datetime', '2026-10-20T00:00:00.000Z');
    await expect(row('Freshness')).toHaveText('Current');
    await expect(row('Scope')).toHaveText('Account quota; application scope unknown');
    await expect(row('Identity')).toHaveText('Provisional');
    await expect(row('Reset credits')).toHaveText('3');
    await closeDetail(page);
  }
});

test('reset countdowns update locally and never treat elapsed time as a quota reset', async ({ page }) => {
  await page.clock.install({ time: new Date(observedAtUtc) });
  await open(page);
  await page.evaluate(({ first }) => {
    const fixture = (window as unknown as FixtureWindow).overviewFixture;
    const primary = fixture.quotas[first]!.limits[0]!.primary!;
    primary.resetsAtUnix = Math.floor(Date.now() / 1000) + 90;
    fixture.quotas[first]!.limits[0]!.secondary = { ...primary, label: 'Seven-day', windowDurationMins: 10080, resetsAtUnix: Math.floor(Date.now() / 1000) + 2 * 86400 + 3600 };
  }, { first });
  await choose(page, 'Large fixture');
  await choose(page, 'Zero fixture');
  const countdowns = selectedCard(page).locator('[data-overview-window] [data-reset-countdown]');
  await expect(countdowns).toHaveText(['Resets in 2m', 'Resets in 2d 1h']);
  await expect(selectedCard(page).locator('[data-overview-window] .overview-window-reset').first()).toHaveAttribute('title', /Z$/);
  await page.clock.runFor(30_000);
  await expect(countdowns.first()).toHaveText('Resets in 1m');
  await page.clock.runFor(60_000);
  await expect(countdowns.first()).toHaveText('Awaiting reset confirmation');
  await expect(selectedCard(page).getByRole('meter').first()).toHaveAttribute('aria-valuenow', '0');
  await navigate(page, 'accounts');
  await openReadings(page, first);
  await expect(page.locator('[data-quota-saved] [data-reset-countdown]').first()).toHaveText('Awaiting reset confirmation');
  await expect(page.locator('[data-quota-saved]').getByRole('meter').first()).toHaveAttribute('aria-valuenow', '0');
  const saved = await page.evaluate(({ first }) => {
    const fixture = (window as unknown as FixtureWindow).overviewFixture;
    return { window: fixture.quotas[first]!.limits[0]!.primary, operations: fixture.calls.filter(command => /^(begin_|collect_|start_)/.test(command)) };
  }, { first });
  expect(saved.window?.resetState).toBe('expected');
  expect(saved.window?.usedPercent).toBe(100);
  expect(saved.operations).toEqual([]);
});

test('reset countdowns stay account-specific and missing timestamps stay unavailable', async ({ page }) => {
  await page.clock.install({ time: new Date(observedAtUtc) });
  await open(page);
  await expect(dashboard(page).locator('[data-overview-account-card] [data-reset-countdown]')).toHaveCount(0);
  await page.evaluate(({ first }) => { (window as unknown as FixtureWindow).overviewFixture.quotas[first]!.limits[0]!.primary!.resetsAtUnix = 0; }, { first });
  await choose(page, 'Large fixture');
  await expect(selectedCard(page).locator('[data-reset-countdown]')).toHaveCount(0);
  await choose(page, 'Zero fixture');
  await expect(selectedCard(page).locator('[data-reset-countdown]')).toHaveText('Awaiting reset confirmation');
  await choose(page, 'Large fixture');
  await expect(selectedCard(page).locator('[data-reset-countdown]')).toHaveCount(0);
  await expect(selectedCard(page).locator('[data-overview-window]')).toContainText('Reset time not available');
});

test('renderer Overview keeps missing values unavailable and navigates through real Accounts controls', async ({ page }) => {
  await open(page, { empty: true });
  await choose(page, 'Zero fixture');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveText('Not available');
  await expect(selectedCard(page).getByRole('meter')).toHaveCount(0);
  await expect(dashboard(page).locator('[data-overview-quota-chart]')).toHaveCount(0);
  await navigate(page, 'accounts');
  await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
  await expect(page.locator('#profile-label')).toBeHidden();
  await page.getByRole('button', { name: 'Add with a name', exact: true }).click();
  await expect(page.getByLabel('Profile label', { exact: true })).toBeVisible();
  await navigate(page, 'accounts');
  await navigate(page, 'overview');
  const calls = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.calls);
  expect(calls.some(command => /^(begin_|complete_|check_profile|inspect_provider|approve_provider)/.test(command))).toBe(false);
});

test('renderer Overview preserves exact zero and large values and rejects stale or mismatched profile readings', async ({ page }) => {
  await open(page);
  await expect(dashboard(page).locator('[data-overview-account-share]')).toHaveCount(0);
  await openScene(page, 'left', 'Compare');
  await expect(page.locator('[data-overview-quota-donut]').first()).toHaveAttribute('data-remaining', '0');
  await openActivity(page);
  await dashboard(page).getByRole('button', { name: 'All accounts', exact: true }).click();
  await expect(dashboard(page).getByText('Select at least one account.', { exact: true })).toBeVisible();
  await expect(dashboard(page).locator('[data-overview-account-share]')).toHaveCount(0);
  await dashboard(page).locator('[data-overview-hero] [data-activity-account]').first().click();
  await expect(dashboard(page).locator('[data-overview-account-share]')).toHaveCount(0);
  await choose(page, 'Zero fixture');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveText('0');
  await expect(selectedCard(page).getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
  await choose(page, 'Large fixture');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
  await page.evaluate(() => { const fixture = (window as unknown as FixtureWindow).overviewFixture; fixture.deferFirst = true; });
  await choose(page, 'Zero fixture');
  await expect(selectedCard(page)).toHaveAttribute('aria-busy', 'true');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).not.toContainText('9223372036854775807');
  await expect.poll(() => page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.pending.length)).toBeGreaterThan(0);
  await choose(page, 'Large fixture');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
  await page.evaluate(({ reading, savedQuota }) => { const fixture = (window as unknown as FixtureWindow).overviewFixture; fixture.deferFirst = false; fixture.mismatchFirst = true; for (const pending of fixture.pending.splice(0)) pending.resolve(pending.kind === 'activity' ? reading : savedQuota); }, { reading: activity(first, '0'), savedQuota: quota(first) });
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
  await choose(page, 'Zero fixture');
  await expect(dashboard(page).getByText('Saved activity could not be loaded. Try Refresh.', { exact: true })).toBeVisible();
  // A mismatched reply is refused: the account keeps only its own last reading, marked unknown, never the other account's.
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveText('0');
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).not.toHaveAttribute('data-exact-value', '9223372036854775807');
  await expect(selectedCard(page)).toContainText('Freshness unknown');
});

test('bundled DM Sans serves interface and exact readings with tabular digits', async ({ page }) => {
  const requestedFonts: string[] = [];
  page.on('request', request => { if (request.resourceType() === 'font') requestedFonts.push(request.url()); });
  await open(page); await choose(page, 'Large fixture');
  await selectedCard(page).locator('[data-overview-stat="lifetime"]').click();
  const rendered = await page.evaluate(async () => {
    const faces = await Promise.all([400, 500, 600].map(weight => document.fonts.load(`${weight} 14px "DM Sans"`)));
    await document.fonts.ready;
    const ui = getComputedStyle(document.body), reading = document.querySelector<HTMLElement>('[data-detail-panel][open] .tabular-digits')!;
    const numeric = getComputedStyle(reading);
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute;visibility:hidden;font-family:${numeric.fontFamily};font-size:${numeric.fontSize};font-weight:${numeric.fontWeight};font-variant-numeric:tabular-nums;white-space:pre`;
    document.body.append(probe);
    const widths = ['0000000000', '1111111111', '9999999999'].map(text => { probe.textContent = text; return probe.getBoundingClientRect().width; });
    probe.remove();
    return { faces: faces.map(loaded => loaded.map(face => ({ family: face.family.replace(/["']/g, ''), status: face.status }))), ui: ui.fontFamily.split(',')[0]!.replace(/["']/g, ''), reading: numeric.fontFamily.split(',')[0]!.replace(/["']/g, ''), digits: numeric.fontVariantNumeric, widths };
  });
  expect(rendered.faces).toEqual(['DM Sans', 'DM Sans', 'DM Sans'].map(family => [{ family, status: 'loaded' }]));
  expect(rendered.ui).toBe('DM Sans'); expect(rendered.reading).toBe('DM Sans');
  expect(rendered.digits).toContain('tabular-nums');
  expect(rendered.widths[0]).toBeGreaterThan(0);
  expect(Math.max(...rendered.widths) - Math.min(...rendered.widths)).toBeLessThan(0.1);
  expect(requestedFonts.length).toBeGreaterThan(0);
  const bundled = ['/fonts/DMSans-Variable.ttf', '/fonts/BricolageGrotesque-Variable.ttf'].map(path => new URL(path, page.url()).href);
  expect(requestedFonts).toContain(bundled[0]);
  expect(requestedFonts.every(url => bundled.includes(url))).toBe(true);
  await closeDetail(page);
  await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
});

for (const scale of [1, 2]) test(`Overview account detail shows exact values by keyboard at 360px and ${scale * 100}% text`, async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await openActivity(page);
  await page.keyboard.press('Tab');
  const link = dashboard(page).locator(`[data-overview-hero] [data-activity-account="${second}"]`);
  await link.focus();
  expect(await link.evaluate(node => getComputedStyle(node).outlineStyle !== 'none')).toBe(true);
  await page.keyboard.press('Enter');
  await openCards(page);
  // Enter selects the account; its card shows the exact numbers, and each number opens its detail.
  const card = page.locator(`[data-overview-account-card="${second}"]`);
  await expect(card).toBeVisible();
  if (scale === 2) await page.evaluate(() => {
    const sizes = [...document.querySelectorAll<HTMLElement>('body *')].map(node => ({ node, size: getComputedStyle(node).fontSize }));
    for (const { node, size } of sizes) node.style.fontSize = `${parseFloat(size) * 2}px`;
  });
  await expect(card.locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
  await expect(card.locator('[data-overview-stat="peak"] [data-exact-value]')).toHaveAttribute('data-exact-value', '9223372036854775807');
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  const tile = card.locator('[data-overview-stat="lifetime"]');
  await tile.focus();
  await page.keyboard.press('Enter');
  const detail = page.locator('[data-detail-panel][open]');
  await expect(detail).toContainText(`Exact value${exactLarge}`);
  await expect(detail.locator('dt').filter({ hasText: /^Coverage$/ }).locator('+ dd')).toHaveText('Unknown');
  expect(await detail.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  await expect(tile).toBeFocused();
});

test('renderer Overview remains accessible in both themes at 360 pixels and enlarged text', async ({ page }) => {
  await open(page);
  await choose(page, 'Large fixture');
  await page.setViewportSize({ width: 360, height: 800 });
  for (const theme of ['light', 'dark']) {
    await navigate(page, 'settings', 'general');
    await page.getByRole('combobox', { name: 'Appearance', exact: true }).click();
    await page.getByRole('option', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    if (theme === 'dark') expect(await page.evaluate(() => ({ background: getComputedStyle(document.documentElement).backgroundColor, header: getComputedStyle(document.querySelector('.workspace-header')!).backgroundColor }))).toEqual({ background: 'rgb(11, 11, 12)', header: 'rgb(11, 11, 12)' });
    await navigate(page, 'overview');
    await choose(page, 'Large fixture');
    for (const scale of [1, 2]) {
      await page.evaluate(scale => { for (const node of document.querySelectorAll<HTMLElement>('body *')) { const baseline = node.dataset.testFontSize ?? getComputedStyle(node).fontSize; node.dataset.testFontSize = baseline; node.style.fontSize = `${parseFloat(baseline) * scale}px`; } }, scale);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.token-heatmap, .token-heatmap > *, .activity-scope-controls, .activity-scope-controls > *, .activity-scope-controls button, .overview-panel')].map(node => ({ tag: node.className, width: node.getBoundingClientRect().width, right: node.getBoundingClientRect().right, minWidth: getComputedStyle(node).minWidth }))))).toBe(true);
      await expect(selectedCard(page).locator('[data-overview-lifetime]')).toHaveAttribute('data-exact-value', '9223372036854775807');
      const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(audit.violations, `${theme}, ${scale * 100}% test text`).toEqual([]);
      if (scale === 2) {
        await navigate(page, 'accounts');
        const visibleInspector = page.locator('[data-workspace-view="accounts"] [data-profile-id]:not([hidden])');
        if (!await visibleInspector.locator('.profile-connection-state').isVisible()) {
          await page.locator('[data-workspace-view="accounts"] [data-account-row]').first().click();
        }
        const status = page.locator('[data-workspace-view="accounts"] [data-profile-id]:not([hidden]) .profile-connection-state').first();
        await expect(status).toBeVisible();
        await status.scrollIntoViewIfNeeded();
        const word = await status.evaluate(node => {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const text = walker.currentNode, index = text.textContent?.indexOf('connected') ?? -1;
            if (index < 0) continue;
            const range = document.createRange();
            range.setStart(text, index); range.setEnd(text, index + 'connected'.length);
            const rectangles = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
            return { text: range.toString(), rectangles: rectangles.length, lines: new Set(rectangles.map(rect => Math.round(rect.top))).size };
          }
          return null;
        });
        expect(word?.text).toBe('connected');
        expect(word?.rectangles).toBeGreaterThan(0);
        expect(word?.lines, `${theme}: Connection status must remain one rendered word at 360px and 200% text`).toBe(1);
      }
    }
  }
});


test('Overview heatmap distinguishes missing dates, zero and exact counts without bar geometry', async ({ page }) => {
  await open(page, { chart: true });
  await openActivity(page);
  const chart = dashboard(page).locator('[data-token-heatmap]');
  await expect(chart.locator('[data-heatmap-cell]')).toHaveCount(3);
  await expect(chart.locator('[data-heatmap-cell="2026-10-02"]')).toHaveAttribute('data-value', 'missing');
  await expect(chart.locator('[data-heatmap-cell="2026-10-01"]')).toHaveAttribute('data-value', 'zero');
  const cell = chart.locator('[data-heatmap-cell="2026-10-03"]');
  await cell.focus();
  await expect(cell).toHaveAttribute('data-exact-value', '9007199254740993');
  await expect(cell).toHaveAttribute('aria-label', /9,007,199,254,740,993 reported tokens/);
  await expect(chart.locator('[data-heatmap-selected] bdi')).toHaveText('9.01E15');
  await expect(chart.locator('[data-heatmap-selected] bdi')).toHaveAttribute('title', '9,007,199,254,740,993');
  await chart.locator('[data-heatmap-values-toggle]').click();
  await expect(page.locator('[data-detail-panel][open] table')).toContainText('9,007,199,254,740,993');
  await choose(page, 'Large fixture');
  await openActivity(page);
  await expect(chart).toContainText('No eligible saved activity for this selection.');
});

for (const scale of [1, 2]) test(`Heatmap values stay exact and locally scrollable at 360px and ${scale * 100}% text`, async ({ page }) => {
  await open(page, { chart: true }); await page.setViewportSize({ width: 360, height: 800 });
  await openActivity(page);
  const chart = dashboard(page).locator('[data-token-heatmap]');
  await chart.locator('[data-heatmap-values-toggle]').click();
  if (scale === 2) await page.evaluate(() => { const sizes = [...document.querySelectorAll<HTMLElement>('body *')].map(node => ({ node, size: getComputedStyle(node).fontSize })); for (const { node, size } of sizes) node.style.fontSize = `${parseFloat(size) * 2}px`; });
  await expect(page.locator('[data-detail-panel][open] table')).toContainText('9,007,199,254,740,993');
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.token-heatmap, .token-heatmap > *, .activity-scope-controls, .activity-scope-controls > *, .activity-scope-controls button, .overview-panel')].map(node => ({ tag: node.className, width: node.getBoundingClientRect().width, right: node.getBoundingClientRect().right, minWidth: getComputedStyle(node).minWidth }))))).toBe(true);
});


const accountRow = (page: Page, id: string) => dashboard(page).locator(`[data-overview-account="${id}"]`);

test('Overview shows saved quota and freshness for all ten accounts without selecting each or contacting a provider', async ({ page }) => {
  await open(page, { count: 10, freshQuotas: true });
  const rows = dashboard(page).locator('[data-overview-account]');
  await expect(rows).toHaveCount(10);
  const ids = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.profiles.map(profile => profile.id));
  for (const [index, id] of ids.entries()) {
    const row = accountRow(page, id);
    await expect(row.locator('[data-overview-account-quota]')).toContainText(`${index === 0 ? 0 : index === 1 ? 75 : index * 10}%Five-hour left`);
    await expect(row.locator('[data-overview-account-quota] [role=meter]')).toHaveAttribute('aria-valuenow', String(index === 0 ? 0 : index === 1 ? 75 : index * 10));
    await expect(row.locator('[data-overview-account-quota] [role=meter]')).toHaveAttribute('aria-label', /remaining \(derived\)/);
    await expect(row).not.toContainText('Freshness unknown');
  }
  await expect(accountRow(page, second).locator('[data-overview-account-quota]')).toHaveAttribute('data-window', /\S/);
  await expect(dashboard(page).locator('.overview-fixture-label')).toHaveText('Synthetic test data');
  await choose(page, 'Large fixture');
  await expect((await openReadingDetails(page)).locator(`time[datetime="${observedAtUtc}"]`)).toBeVisible();
  await closeDetail(page);
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.calls.some(command => /^(begin_|complete_|check_profile|inspect_provider|approve_provider)/.test(command)))).toBe(false);
});

for (const failure of ['rejected', 'mismatched'] as const) test(`Overview retains only the same account saved quota with unknown freshness after a ${failure} reload`, async ({ page }) => {
  await open(page, { freshQuotas: true, aggregation: true });
  const row = accountRow(page, second);
  await expect(row.locator('[data-overview-account-quota]')).toContainText('75%Five-hour left');
  await expect(row).not.toContainText('Could not reload saved quota');
  await navigate(page, 'accounts');
  await page.evaluate(({ second, failure }) => {
    const f = (window as unknown as FixtureWindow).overviewFixture;
    if (failure === 'rejected') f.rejectQuota = [second]; else f.mismatchQuota = [second];
  }, { second, failure });
  await navigate(page, 'overview');
  await expect(row.locator('[data-overview-account-quota]')).toContainText('75%Five-hour left');
  await expect(row).toContainText('Freshness unknown');
  await expect(row).toContainText('Saved quotas could not be loaded. Try Refresh.');
  await expect(accountRow(page, first).locator('[data-overview-account-quota]')).toContainText('0%Five-hour left');
});

test('a successful missing-cache result clears the prior row instead of showing zero or an old quota', async ({ page }) => {
  await open(page);
  await expect(accountRow(page, second).locator('[data-overview-account-quota]')).toContainText('75%Five-hour left');
  await navigate(page, 'accounts');
  await page.evaluate(second => { (window as unknown as FixtureWindow).overviewFixture.quotas[second] = null; }, second);
  await navigate(page, 'overview');
  await expect(accountRow(page, second)).toContainText('Connect to view usage');
  await expect(accountRow(page, second).getByRole('meter')).toHaveCount(0);
  await choose(page, 'Large fixture');
  await expect(await openReadingDetails(page)).toContainText('ObservedNot available');
  await closeDetail(page);
  await expect(selectedCard(page).getByRole('meter')).toHaveCount(0);
  await expect(accountRow(page, first).locator('[data-overview-account-quota]')).toContainText('0%Five-hour left');
});

test('profile removal offers both history choices and Cancel preserves the account', async ({ page }) => {
  await open(page);
  await navigate(page, 'accounts');
  await openOptions(page, first);
  const trigger = page.locator(`[data-profile-id="${first}"]`).getByRole('button', { name: 'Remove profile', exact: true });
  await expect(trigger).toBeVisible({ timeout: 2000 });
  await trigger.click();
  const dialog = page.locator(`[data-profile-removal-dialog="${first}"]`);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Archive History', exact: true })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'Delete History', exact: true })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  const profiles = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.profiles);
  expect(profiles).toHaveLength(2);
  expect(profiles.every(profile => !profile.archived)).toBe(true);
});

test('profile removal requires delete consent and preserves the other account', async ({ page }) => {
  await open(page);
  await navigate(page, 'accounts'); await openOptions(page, first);
  await page.locator(`[data-profile-id="${first}"] [data-profile-action="remove"]`).click();
  const dialog = page.locator(`[data-profile-removal-dialog="${first}"]`);
  await expect(dialog.getByRole('button', { name: 'Archive History', exact: true })).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Delete History', exact: true }).check();
  const submit = dialog.getByRole('button', { name: 'Delete History', exact: true });
  await expect(submit).toBeDisabled();
  await expect(dialog).toContainText('provider subscriptions stay unchanged');
  await expect(dialog).toContainText('Earlier backups can restore deleted history');
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.removalCalls.filter(call => call.command === 'apply_profile_removal'))).toHaveLength(0);
  await dialog.getByRole('checkbox').check();
  await expect(submit).toBeEnabled(); await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.profiles.map(profile => profile.id))).toEqual([second]);
  const calls = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.removalCalls.filter(call => call.command === 'apply_profile_removal'));
  expect(calls).toHaveLength(1);
  expect(calls[0]!.args).toMatchObject({ profileId: first, history: 'delete', confirmed: true });
  await expect(page.locator(`[data-profile-id="${second}"] [data-profile-action="options"]`)).toBeFocused();
});

test('profile removal requires a new review after stale confirmation', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { (window as unknown as FixtureWindow).overviewFixture.rejectRemoval = true; });
  await navigate(page, 'accounts'); await openOptions(page, first);
  await page.locator(`[data-profile-id="${first}"] [data-profile-action="remove"]`).click();
  const dialog = page.locator(`[data-profile-removal-dialog="${first}"]`);
  await dialog.getByRole('radio', { name: 'Delete History', exact: true }).check();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Delete History', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The profile changed. Review removal again.');
  await expect(dialog.getByRole('button', { name: 'Delete History', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.profiles.length)).toBe(2);
  await page.evaluate(() => { (window as unknown as FixtureWindow).overviewFixture.rejectRemoval = false; });
  await dialog.getByRole('button', { name: 'Review again', exact: true }).click();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Delete History', exact: true }).click();
  const calls = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.removalCalls.filter(call => call.command === 'apply_profile_removal'));
  expect(calls).toHaveLength(2);
  expect(calls[0]!.args.approvalId).not.toBe(calls[1]!.args.approvalId);
});

test('a late removal preview cannot replace another account confirmation', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { (window as unknown as FixtureWindow).overviewFixture.deferRemoval = true; });
  await navigate(page, 'accounts'); await openOptions(page, first);
  await page.locator(`[data-profile-id="${first}"] [data-profile-action="remove"]`).click();
  const firstDialog = page.locator(`[data-profile-removal-dialog="${first}"]`);
  await expect(firstDialog.getByRole('button', { name: 'Preparing…', exact: true })).toBeDisabled();
  const delayed = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.removalPreview!);
  await page.keyboard.press('Escape');
  await expect(firstDialog).toBeHidden();
  await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
  await openOptions(page, second);
  await page.locator(`[data-profile-id="${second}"] [data-profile-action="remove"]`).click();
  const secondDialog = page.locator(`[data-profile-removal-dialog="${second}"]`);
  await expect(secondDialog.getByRole('checkbox')).toBeEnabled();
  await page.evaluate(({ first, delayed }) => {
    const fixture = (window as unknown as FixtureWindow).overviewFixture;
    const pending = fixture.pending.find(value => value.profileId === first && value.kind === 'removal');
    pending!.resolve(delayed);
  }, { first, delayed });
  await expect.poll(() => page.evaluate(approvalId => (window as unknown as FixtureWindow).overviewFixture.removalCalls.some(call => call.command === 'cancel_profile_removal' && call.args.approvalId === approvalId), delayed.approvalId)).toBe(true);
  await secondDialog.getByRole('checkbox').check();
  await secondDialog.getByRole('button', { name: 'Archive History', exact: true }).click();
  const profiles = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.profiles);
  expect(profiles.find(profile => profile.id === first)!.archived).toBe(false);
  expect(profiles.find(profile => profile.id === second)!.archived).toBe(true);
});

test('archival removes the account and its late quota response cannot replace a restored row', async ({ page }) => {
  await open(page, { deferSecond: true });
  await expect(accountRow(page, second).locator('[data-overview-loading]')).toHaveText('Loading saved readings…');
  await expect.poll(() => page.evaluate(second => (window as unknown as FixtureWindow).overviewFixture.pending.filter(pending => pending.profileId === second).length, second)).toBeGreaterThan(0);
  await navigate(page, 'accounts'); await openOptions(page, second);
  await page.locator(`[data-profile-id="${second}"] [data-profile-action="remove"]`).click();
  const removal = page.locator(`[data-profile-removal-dialog="${second}"]`);
  await removal.getByRole('checkbox').check();
  await removal.getByRole('button', { name: 'Archive History', exact: true }).click();
  await expect(page.getByText('Archived profiles (1)', { exact: true })).toBeVisible();
  await navigate(page, 'overview');
  await expect(accountRow(page, second)).toHaveCount(0);
  await expect(dashboard(page).locator('[data-overview-account]')).toHaveCount(1);
  await page.evaluate(({ second, value }) => {
    const f = (window as unknown as FixtureWindow).overviewFixture;
    f.deferQuota = []; f.quotas[second] = value;
  }, { second, value: quota(second, 30) });
  await navigate(page, 'accounts');
  await page.getByText('Archived profiles (1)', { exact: true }).click();
  await openReadings(page, second);
  await page.locator(`[data-profile-id="${second}"] [data-profile-action="restore"]`).click();
  await navigate(page, 'overview');
  await expect(accountRow(page, second).locator('[data-overview-account-quota]')).toContainText('30%Five-hour left');
  await page.evaluate(async value => {
    const f = (window as unknown as FixtureWindow).overviewFixture;
    for (const pending of f.pending.splice(0)) pending.resolve(value);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, quota(second, 75));
  await expect(accountRow(page, first).locator('[data-overview-account-quota]')).toContainText('0%Five-hour left');
  await expect(accountRow(page, second).locator('[data-overview-account-quota]')).toContainText('30%Five-hour left');
  await expect(dashboard(page).locator('[data-overview-account]')).toHaveCount(2);
});


test('Overview preserves the verified gate and offers labeled profile sums', async ({ page }) => {
  await open(page, { chart: true });
  await openActivity(page);
  await dashboard(page).getByRole('button', { name: 'Verified only', exact: true }).click();
  await dashboard(page).getByRole('checkbox', { name: 'Include Zero fixture', exact: true }).check();
  await expect(dashboard(page).locator('[data-combined-availability]')).toContainText('Verified totals are unavailable');
  await dashboard(page).getByText('1 excluded', { exact:true }).click();
  await expect(dashboard(page)).toContainText('Not connected');
  await expect(dashboard(page).locator('[data-heatmap-cell]')).toHaveCount(0);
  await dashboard(page).locator('[data-overview-hero] [data-activity-account]').first().click();
  await expect(dashboard(page).locator('[data-token-heatmap]')).toContainText('Zero fixture');
  await dashboard(page).locator('[data-heatmap-mode=weekly]').click();
  await expect(dashboard(page).locator('[data-token-heatmap]')).toHaveAttribute('data-mode', 'weekly');
  const calls = await page.evaluate(() => (window as unknown as FixtureWindow).overviewFixture.calls);
  expect(calls.some(command => /^(begin_|complete_|check_profile)/.test(command))).toBe(false);
});

test('account choice and period drive the share donut while the heatmap keeps its own modes and dates', async ({page}) => {
  await open(page,{chart:true,aggregation:true});
  await openActivity(page);
  await dashboard(page).getByRole('button',{name:'All accounts',exact:true}).click();
  await dashboard(page).getByRole('group',{name:'Period',exact:true}).getByRole('button',{name:'1 year',exact:true}).click();
  const share = dashboard(page).locator('[data-overview-account-share]');
  await expect(share.locator('.overview-donut-total')).toHaveText('40');
  await expect(share.locator(`[data-share-profile="${first}"]`)).toContainText('75%');
  await expect(share.locator(`[data-share-profile="${second}"]`)).toContainText('25%');
  const chart = dashboard(page).locator('[data-token-heatmap]');
  await expect(chart.locator('[data-heatmap-cell="2026-10-03"]')).toHaveAttribute('data-exact-value','40');
  await expect(dashboard(page).locator('.activity-sum-notice')).toContainText('Unverified');
  await dashboard(page).getByRole('checkbox',{name:'Include Large fixture',exact:true}).uncheck();
  await expect(share.locator('.overview-donut-total')).toHaveText('30');
  await expect(share.locator(`[data-share-profile="${first}"]`)).toContainText('100%');
  await chart.locator('[data-heatmap-mode=weekly]').click();
  await expect(chart.locator('[data-heatmap-cell]')).toHaveCount(1);
  await expect(share.locator('.overview-donut-total')).toHaveText('30');
  await chart.locator('[data-heatmap-mode=cumulative]').click();
  await expect(chart.locator('[data-heatmap-cell="2026-10-03"]')).toHaveAttribute('data-exact-value','30');
  await dashboard(page).locator('.activity-date-range summary').click();
  await dashboard(page).getByLabel('Activity from',{exact:true}).fill('2026-10-01');
  await dashboard(page).getByLabel('Activity to',{exact:true}).fill('2026-10-01');
  await expect(chart.locator('[data-heatmap-cell]')).toHaveCount(1);
  await expect(chart.locator('[data-heatmap-cell]')).toHaveAttribute('data-exact-value','0');
  await expect(share.locator('.overview-donut-total')).toHaveText('30');
});

test('all provider-reported quota windows stay visible and missing windows are never inferred from plan names', async ({ page }) => {
  await open(page);
  await page.evaluate(first => {
    const fixture = (window as unknown as FixtureWindow).overviewFixture;
    fixture.quotas[first]!.limits[0]!.secondary = { usedPercent: 40, derivedRemainingPercent: 60, windowDurationMins: 10080, resetsAtUnix: null, label: 'Seven-day', resetState: 'expected' };
  }, first);
  await navigate(page, 'accounts'); await navigate(page, 'overview');
  await choose(page, 'Zero fixture');
  const selected = selectedCard(page);
  await expect(selected.getByRole('meter')).toHaveCount(2);
  await expect(selected.getByRole('meter').nth(0)).toHaveAttribute('aria-label', 'Five-hour: 0% remaining (derived)');
  await expect(selected.getByRole('meter').nth(1)).toHaveAttribute('aria-label', 'Seven-day: 60% remaining (derived)');
  await expect(selected.locator('[data-overview-window="Primary window"]')).toContainText('100% used');
  await expect(selected.locator('[data-overview-window="Secondary window"]')).toContainText('40% used');
  await expect(selected.getByRole('combobox', { name: 'Quota window', exact: true })).toHaveCount(0);
  await page.evaluate(first => {
    const fixture = (window as unknown as FixtureWindow).overviewFixture;
    fixture.quotas[first]!.limits[0]!.primary = null;
  }, first);
  await navigate(page, 'accounts'); await navigate(page, 'overview');
  await choose(page, 'Zero fixture');
  await expect(selected.getByRole('meter')).toHaveCount(1);
  await expect(selected.getByRole('meter')).toHaveAttribute('aria-label', 'Seven-day: 60% remaining (derived)');
  await expect(selected.locator('[data-overview-window="Primary window"]')).toHaveCount(0);
});

test('View usage returns to its account after choosing another account in Accounts', async ({ page }) => {
  await open(page);
  const view = selectedCard(page).getByRole('button', { name: 'View usage', exact: true });
  await choose(page, 'Zero fixture');
  await view.click();
  await expect(page.locator('[data-account-inspector] [data-profile-id]:not([hidden]) .profile-label')).toHaveText('Zero fixture');
  await page.locator('[data-account-row]').filter({ hasText: 'Large fixture' }).click();
  await expect(page.locator('[data-account-inspector] [data-profile-id]:not([hidden]) .profile-label')).toHaveText('Large fixture');
  await navigate(page, 'overview'); await choose(page, 'Zero fixture'); await view.click();
  await expect(page.locator('[data-account-inspector] [data-profile-id]:not([hidden]) .profile-label')).toHaveText('Zero fixture');
});


test('the sidebar keeps all four pages reachable, and narrow windows switch to a top bar', async ({ page }) => {
  await open(page);
  const navigation = page.getByRole('navigation', { name: 'Main', exact: true });
  await expect(navigation.getByRole('link')).toHaveText(['Overview', 'Accounts', 'Rank', 'Settings']);
  for (const width of [1440, 1024, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.evaluate(() => {
      const header = document.querySelector('.workspace-header')!.getBoundingClientRect();
      const main = document.querySelector('main')!.getBoundingClientRect();
      const links = [...document.querySelectorAll('[data-workspace-nav]')].map(node => node.getBoundingClientRect());
      return { headerBottom: header.bottom, headerRight: header.right, mainTop: main.top, mainLeft: main.left, mainWidth: main.width, viewport: innerWidth,
        navTops: links.map(rect => Math.round(rect.top)), targets: links.map(rect => ({ width: rect.width, height: rect.height })),
        overflow: document.scrollingElement!.scrollWidth > innerWidth + 1 };
    });
    if (width > 760) {
      // Wide windows: the sidebar sits beside the page, with one link per row.
      expect(layout.mainLeft).toBeGreaterThanOrEqual(layout.headerRight);
      expect(layout.mainLeft + layout.mainWidth).toBeLessThanOrEqual(layout.viewport + 1);
      expect(new Set(layout.navTops).size).toBe(4);
    } else {
      expect(layout.mainTop).toBeGreaterThanOrEqual(layout.headerBottom);
      expect(layout.mainLeft).toBe(0);
      expect(layout.mainWidth).toBe(layout.viewport);
      expect(new Set(layout.navTops).size).toBe(1);
    }
    expect(layout.targets.every(rect => rect.width >= 44 && rect.height >= 44)).toBe(true);
    expect(layout.overflow).toBe(false);
    await navigation.getByRole('link', { name: 'Settings', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-workspace-view="settings"]')).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page');
    await openPane(page, 'privacy');
    const privacy = page.getByRole('button', { name: 'Privacy details', exact: true });
    await expect(privacy).toBeVisible();
    await privacy.click();
    await expect(page.getByRole('heading', { name: 'Privacy and local storage' })).toBeVisible();
    await navigation.getByRole('link', { name: 'Accounts', exact: true }).click();
    await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
    await expect(page.locator('.settings-privacy, #privacy-details')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Privacy and local storage' })).toHaveCount(0);
    await navigation.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(dashboard(page)).toBeVisible();
    // Close the remembered disclosure on the next Settings visit.
    await navigate(page, 'settings', 'privacy');
    await page.getByRole('button', { name: 'Privacy details', exact: true }).click();
    await navigate(page, 'overview');
  }
});


test('saved India time zone updates timestamps without moving activity dates', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-20T00:00:00Z') });
  await open(page, { chart: true });
  await navigate(page, 'settings', 'time');
  await page.getByRole('combobox', { name: 'Time zone', exact: true }).click();
  await page.getByRole('option', { name: 'India · Kolkata (UTC+05:30)', exact: true }).click();
  await navigate(page, 'overview');
  await choose(page, 'Zero fixture');
  await expect((await openReadingDetails(page)).locator('time').first()).toContainText('05:30');
  await openActivity(page);
  await expect(page.locator('[data-heatmap-cell]').first()).toBeAttached();
  const counts = await page.locator('[data-heatmap-cell]').evaluateAll(nodes => nodes.map(n => [n.getAttribute('data-start-date'), n.getAttribute('data-exact-value')]));
  await page.reload();
  await openActivity(page);
  await expect(page.locator('[data-heatmap-cell]')).toHaveCount(counts.length);
  expect(await page.locator('[data-heatmap-cell]').evaluateAll(nodes => nodes.map(n => [n.getAttribute('data-start-date'), n.getAttribute('data-exact-value')]))).toEqual(counts);
  await navigate(page, 'settings', 'time');
  await page.getByRole('combobox', { name: 'Time zone', exact: true }).click();
  await page.getByRole('option', { name: 'New York', exact: true }).click();
  await navigate(page, 'overview');
  await choose(page, 'Zero fixture');
  await expect((await openReadingDetails(page)).locator('time').first()).toContainText('8:00');
  await closeDetail(page);
  await navigate(page, 'settings', 'time');
  await page.getByRole('button', { name: 'Use system time', exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fixture-zone'))).toBe(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone));

});


test('wide Account activity opens a full-year calendar that fills its panel without changing missing days', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.clock.setFixedTime('2026-10-22T06:00:00Z');
  await open(page, { chart: true, year: true });
  await choose(page, 'Zero fixture');
  await openActivity(page);
  const calendar = dashboard(page).locator('[data-token-heatmap]');
  await expect(calendar).toHaveAttribute('data-period-days', '365');
  await expect(calendar.locator('[data-heatmap-cell]')).toHaveCount(365);
  await expect(calendar.locator('[data-heatmap-padding]')).toHaveCount(6);
  expect(await calendar.locator('.react-activity-calendar svg rect').count()).toBe(371);
  await expect(calendar.locator('[data-heatmap-padding][role="button"]')).toHaveCount(0);
  const weekdayLabels = await calendar.locator('.react-activity-calendar svg text').allTextContents();
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) expect(weekdayLabels).toContain(day);
  await calendar.locator('[data-heatmap-values-toggle]').click();
  const values = page.locator('[data-detail-panel][open]');
  await expect(values.locator('[data-heatmap-coverage]')).toContainText('328 of 365 profile-days reported');
  expect(await values.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await closeDetail(page);
  const sizes = await calendar.evaluate(node => ({ panel: node.clientWidth, plot: node.querySelector('.react-activity-calendar svg')!.getBoundingClientRect().width }));
  expect(sizes.plot).toBeGreaterThan(sizes.panel * .75);
  await expect(calendar.locator('[data-heatmap-cell][data-value="missing"]')).toHaveCount(37);
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
