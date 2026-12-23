import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../../desktop/src/contracts';
import { openScene } from './navigation';

// Slice 4 frozen tests. AT-139 and the AT-152 display part. OU-FLEET-001–003, OU-UI-005.
// Synthetic renderer IPC only. The pace arithmetic is in crates/openusage-storage/tests/slice4_pace.rs,
// and tests/native/roster.mjs checks that the Rust result reaches the screen and that a layout
// survives a restart. Compact roster and page cycling are Slice 6b under SC-050 item 7.
// User-defined groups are deferred under SC-050 item 10.
//
// Contract that these tests define (the build supplies it):
// - Each saved quota window may carry `pace` from the one Rust calculation:
//   { state: 'idle' | 'on_pace' | 'fast_burn' | 'not_available', evenPaceBp, rateBpPerHour, projectedUsedBp },
//   each number in basis points or null. A window without `pace` shows Not available.
// - `load_roster_layout` (no arguments) returns the saved layout or null. `save_roster_layout`
//   takes { layout } and returns it. The layout is opaque to these tests. If the load fails,
//   the view uses the defaults.
// - In [data-quota-compare]:
//   - [data-roster-count=KEY] buttons with data-count and aria-pressed for KEY in active,
//     sign_in, missing, low, high_burn and nominal. Pressing one shows its members.
//   - [data-quota-compare-provider=P] carries data-matching (shown rows) and data-total
//     (active accounts of P), and shows both numbers.
//   - Each reading cell has [data-pace=STATE] with the pace word, [data-even-pace] with
//     data-value in percent of the displayed direction when the mark exists,
//     [data-projection] with the projected used percent when one exists, and [data-pace-rate].
//   - Each row has Move up and Move down buttons. A Reset layout button restores the defaults.
//   - Choose accounts has one checkbox for each active account. Its value is the profile id.
// The renderer clock is fixed at the observation time. Every fixed window ends after it.

const id = (n: number) => `a${String(n).padStart(7, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const observedAtUtc = '2026-10-20T00:00:00.000Z';
const signedOutAtUtc = '2026-10-19T20:00:00.000Z';
const observedUnix = Date.parse(observedAtUtc) / 1000;
const bindingId = '55555555-5555-4555-8555-555555555555', collectionRunId = '66666666-6666-4666-8666-666666666666';
type Pace = NonNullable<SavedQuotaWindow['pace']>;
const pace = (state: Pace['state'], evenPaceBp: number | null = null, rateBpPerHour: number | null = null, projectedUsedBp: number | null = null): Pace => ({ state, evenPaceBp, rateBpPerHour, projectedUsedBp });
// A fixed window ends at the observation plus its time left. The even-pace mark gives the
// elapsed share, so time left is duration × (1 − mark). Without a mark the window is at halfway.
const windowOf = (usedPercent: number, windowDurationMins: number | null, label: string, windowPace: Pace = pace('not_available')): SavedQuotaWindow => {
  const leftMins = windowDurationMins === null ? null : windowDurationMins * (10000 - (windowPace.evenPaceBp ?? 5000)) / 10000;
  return { usedPercent, derivedRemainingPercent: 100 - usedPercent, windowDurationMins, resetsAtUnix: leftMins === null ? null : observedUnix + leftMins * 60, label, resetState: 'expected', pace: windowPace };
};
type Limit = { limitId: string; limitName: string; primary: SavedQuotaWindow | null; secondary?: SavedQuotaWindow | null };
function quota(profileId: string, limits: Limit[], overrides: Partial<SavedProfileQuota> = {}): SavedProfileQuota {
  return { profileId, bindingId, collectionRunId, providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc, identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running', accepted: true, coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope', audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' }, freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
    limits: limits.map(limit => ({ reachedType: null, monthlyCreditLimit: null, spendControlReached: null, secondary: null, ...limit })), ...overrides };
}
const codex = (primary: SavedQuotaWindow | null, secondary: SavedQuotaWindow | null = null): Limit[] => [{ limitId: 'codex', limitName: 'Codex', primary, secondary }];
const claude = (primary: SavedQuotaWindow | null): Limit[] => [{ limitId: 'claude', limitName: 'Claude', primary }];
const four = (used: number, p?: Pace) => windowOf(used, 240, 'Four-hour', p);
const five = (used: number, p?: Pace) => windowOf(used, 300, 'Five-hour', p);
const week = (used: number, p?: Pace) => windowOf(used, 10080, 'Seven-day', p);

type Row = { alias: string; provider: 'codex' | 'claude'; connection?: ProfileRecord['connectionState']; quota: (profileId: string) => SavedProfileQuota | null; paused?: boolean; failOnce?: boolean };
// Each projection is the used percent plus the rate for the time left: 60% + 25 × 2 h = 110%.
const rows: Row[] = [
  // 0: two fast windows on one account: High burn counts it once. The primary is not low and
  // the secondary has exactly 25% left, so the account is Low.
  { alias: 'Work', provider: 'codex', quota: p => quota(p, codex(four(60, pace('fast_burn', 5000, 2500, 11000)), week(75, pace('fast_burn', 2500, 50, 13800)))) },
  // 1: duplicate alias, fresh, with two low windows: Low counts it once.
  { alias: 'Work', provider: 'codex', quota: p => quota(p, codex(four(80, pace('on_pace', 5000, 1000, 10000)), week(90, pace('idle', 2500, 0, null)))) },
  // 2: the same alias in another case and provider.
  { alias: 'work', provider: 'claude', quota: p => quota(p, claude(five(30, pace('on_pace', 5000, 1500, 6750)))) },
  { alias: 'Personal', provider: 'codex', quota: p => quota(p, codex(four(10, pace('idle', 5000, 0, null)), week(5, pace('idle', 2500, 0, null)))) },
  // 4: stale and low. It is not Low, because Low needs a fresh valid window.
  { alias: 'Old work', provider: 'codex', quota: p => quota(p, codex(four(95)), { freshness: 'stale' }) },
  { alias: 'Missing', provider: 'codex', quota: () => null },
  // 6: measured zero left is a reading, not a missing value.
  { alias: 'Zero left', provider: 'codex', quota: p => quota(p, codex(four(100))) },
  // 7: signed out with a stale saved reading that keeps its observation time and has no forecast.
  { alias: 'Signed out', provider: 'codex', connection: 'authentication_required', quota: p => quota(p, codex(four(50)), { freshness: 'stale', observedAtUtc: signedOutAtUtc }) },
  { alias: 'Expired key', provider: 'claude', connection: 'unauthorized', quota: () => null },
  { alias: 'Failed', provider: 'claude', failOnce: true, quota: p => quota(p, claude(five(45, pace('on_pace', 5000, 500, 5750)))) },
  // 10 and 13: two unknown windows with the same provider, limit and label stay apart.
  { alias: 'Paused', provider: 'claude', paused: true, quota: p => quota(p, [{ limitId: 'claude', limitName: 'Claude', primary: windowOf(35, null, 'Session') }]) },
  // 11 and 12: a shared team pool is a separate limit from the independent Claude limit.
  { alias: 'Team A', provider: 'claude', quota: p => quota(p, [{ limitId: 'team', limitName: 'Team', primary: five(70, pace('on_pace', 5000, 200, 7500)) }]) },
  { alias: 'Team B', provider: 'claude', quota: p => quota(p, [{ limitId: 'team', limitName: 'Team', primary: five(70, pace('on_pace', 5000, 200, 7500)) }]) },
  { alias: 'Unknown span', provider: 'claude', quota: p => quota(p, [{ limitId: 'claude', limitName: 'Claude', primary: windowOf(15, null, 'Session') }]) },
];
const ids = rows.map((_, n) => id(n));
const profiles: ProfileRecord[] = rows.map((row, n) => ({ id: ids[n]!, label: row.alias, environment: 'native', archived: false, connectionState: row.connection ?? 'connected', provider: row.provider }));
const savedQuotas = Object.fromEntries(rows.map((row, n) => [ids[n]!, row.quota(ids[n]!)]));
const failOnce = rows.flatMap((row, n) => row.failOnce ? [ids[n]!] : []);
const paused = rows.flatMap((row, n) => row.paused ? [ids[n]!] : []);
const of = (...indexes: number[]) => indexes.map(n => ids[n]!);

async function open(page: Page, overrides: Record<string, SavedProfileQuota | null> = {}) {
  await page.clock.setFixedTime(new Date(observedAtUtc));
  const quotas = { ...savedQuotas, ...overrides };
  await page.addInitScript(({ profiles, quotas, failOnce, paused }) => {
    const calls: string[] = [];
    Object.assign(window, { rosterCalls: calls });
    const store = (key: string, value?: string) => { try { if (value === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, value); } catch { return null; } return value; };
    const failed = new Set<string>();
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      calls.push(command);
      const profileId = String(args.profileId);
      const answers: Record<string, unknown> = {
        bootstrap: { storage: 'ready', theme: 'light', schemaVersion: 9, activeProfiles: profiles.length, monitoring: 'running', provider: 'not_configured', keyProtection: 'key_file', storageIssue: null },
        get_display_scale: { percent: 100 }, load_time_zone: { timeZone: 'UTC' },
        list_profiles: { activeProfiles: profiles.length, profiles },
        load_monitoring: { state: 'running', readingRevision: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', profiles: profiles.map(p => ({ profileId: p.id, state: paused.includes(p.id) ? 'paused' : 'running', eligible: !paused.includes(p.id), issue: null, nextReadInSeconds: paused.includes(p.id) ? null : 300, readingActive: false })) },
        load_profile_refresh_status: { profileId, retryAfterSeconds: 0 },
        load_profile_plan: { profileId, bindingId: args.bindingId, plan: 'plus' },
        list_subscriptions: { profileId, records: [], nextCursor: null, currencies: [{ code: 'USD', scale: 2 }] },
        load_alert_history: { events: [], truncated: false },
        load_notification_preferences: { reset: { enabled: false, timeZone: 'UTC', quietEnabled: true, quietStart: '22:00', quietEnd: '08:00', profileOverrides: [] }, usage: { enabled: false, profileOverrides: [] }, authentication: { enabled: false, profileOverrides: [] }, collectionFailure: { enabled: false, profileOverrides: [] } },
      };
      if (command === 'load_profile_quota') {
        if (failOnce.includes(profileId) && !failed.has(profileId)) { failed.add(profileId); throw 'provider_quota_load_failed'; }
        return (quotas[profileId] ?? null) as T;
      }
      if (command === 'load_roster_layout') { const saved = store('roster-layout'); return (saved === null ? null : JSON.parse(saved)) as T; }
      if (command === 'save_roster_layout') {
        store('roster-layout', JSON.stringify(args.layout ?? null));
        store('roster-saves', String(Number(store('roster-saves') ?? '0') + 1));
        return (args.layout ?? null) as T;
      }
      if (command === 'load_activity_dashboard') return { view: args.view, status: 'unavailable', mode: args.mode, periodStart: args.startDate, periodEnd: args.endDate, sourceKind: 'unverified', observedAtUtc: null, scopeVerified: false, totalTokens: null, knownContributions: 0, expectedContributions: 0, scaleMaximum: null, members: [], exclusions: (args.profileIds as string[]).map(profileId => ({ profileId, reason: 'activity_unavailable' })), cells: [] } as T;
      if (command === 'load_profile_heatmap' || command === 'load_profile_activity') return null as T;
      if (command in answers) return answers[command] as T;
      throw new Error(`Unexpected roster fixture command: ${command}`);
    } } };
  }, { profiles, quotas, failOnce, paused });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Usage overview', exact: true })).toBeVisible();
  await openScene(page, 'left', 'Compare');
  await expect(compare(page)).toHaveAttribute('aria-busy', 'false');
}

const compare = (page: Page) => page.locator('[data-quota-compare]');
const row = (page: Page, n: number) => compare(page).locator(`[data-quota-compare-account="${ids[n]}"]`);
const count = (page: Page, key: string) => compare(page).locator(`[data-roster-count="${key}"]`);
const group = (page: Page, provider: string) => compare(page).locator(`[data-quota-compare-provider="${provider}"]`);
const shown = (page: Page, provider?: string) => (provider ? group(page, provider) : compare(page)).locator('[data-quota-compare-account]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-quota-compare-account')));
const search = (page: Page) => compare(page).getByRole('searchbox', { name: 'Find account' });
const direction = (page: Page) => compare(page).getByRole('combobox', { name: 'Show quota' });
const saves = (page: Page) => page.evaluate(() => Number(sessionStorage.getItem('roster-saves') ?? '0'));
// A layout change is saved before the next step. A debounced save still counts.
async function saved(page: Page, change: () => Promise<void>) {
  const before = await saves(page);
  await change();
  await expect.poll(() => saves(page)).toBeGreaterThan(before);
}
const sorted = (list: (string | null)[]) => [...list].sort();
const MUTATING = /^(set_|start_|pause_|stop_|remove_|delete_|archive|refresh|begin_|cancel_|create_|complete_|import_|restore_|update_)/;

test('AT-139 counts each account once per category, and a pressed count shows exactly its members', async ({ page }) => {
  await open(page);
  await expect(compare(page).locator('[data-quota-compare-account]')).toHaveCount(14);
  const expected: Record<string, string[]> = { active: ids, sign_in: of(7, 8), missing: of(5, 8), low: of(0, 1, 6), high_burn: of(0) };
  for (const [key, members] of Object.entries(expected)) {
    await expect(count(page, key), key).toHaveAttribute('data-count', String(members.length));
    await expect(count(page, key), key).toContainText(String(members.length));
    await count(page, key).click();
    await expect(count(page, key)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => sorted(await shown(page)), key).toEqual(sorted(members));
    await count(page, key).click();
    await expect(count(page, key)).toHaveAttribute('aria-pressed', 'false');
    await expect(compare(page).locator('[data-quota-compare-account]')).toHaveCount(14);
  }
  // Nominal needs complete current evidence and no attention state. Its count matches its rows.
  const nominal = Number(await count(page, 'nominal').getAttribute('data-count'));
  await count(page, 'nominal').click();
  const members = await shown(page);
  expect(members).toHaveLength(nominal);
  expect(members).toContain(ids[3]);
  for (const n of [0, 1, 4, 5, 6, 7, 8, 9]) expect(members, rows[n]!.alias).not.toContain(ids[n]);
});

test('AT-139 keeps each state separate: stale low, missing, measured zero, signed out, failed and paused', async ({ page }) => {
  await open(page);
  // Stale low keeps its value with the Stale mark, and it is not Low.
  await expect(row(page, 4)).toContainText('Stale');
  await expect(row(page, 4)).toContainText('5% left');
  // Missing is Not available, never zero.
  await expect(row(page, 5)).toContainText('Not available');
  await expect(row(page, 5).getByRole('meter')).toHaveCount(0);
  await expect(row(page, 5)).not.toContainText('0%');
  // Measured zero is a reading.
  await expect(row(page, 6)).toContainText('0% left');
  await expect(row(page, 6).getByRole('meter')).toHaveAttribute('aria-valuenow', '0');
  // A signed-out account keeps the observation time of its saved reading and offers sign-in.
  await expect(row(page, 7)).toContainText('Sign-in needed');
  await expect(row(page, 7).locator('time').first()).toHaveAttribute('datetime', signedOutAtUtc);
  await expect(row(page, 7).getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(row(page, 8).getByRole('button', { name: 'Reconnect', exact: true })).toBeVisible();
  // A failed load stays visible and offers Retry. Retry loads that account again.
  await expect(row(page, 9)).toContainText('Could not load saved quota');
  await expect(row(page, 9)).not.toContainText('0%');
  const loads = () => page.evaluate(() => (window as unknown as { rosterCalls: string[] }).rosterCalls.filter(c => c === 'load_profile_quota').length);
  const before = await loads();
  await row(page, 9).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.poll(loads).toBeGreaterThan(before);
  await expect(row(page, 9)).toContainText('55% left');
  await expect(row(page, 9)).not.toContainText('Could not load saved quota');
  await expect(row(page, 10)).toContainText('Paused');
});

test('AT-139 search, provider and count filters intersect, and clearing them restores every row', async ({ page }) => {
  await open(page);
  await direction(page).selectOption({ label: 'Used' });
  // A trimmed query matches inside an alias as a case-insensitive substring and keeps duplicate aliases.
  await search(page).fill('  oR ');
  await expect.poll(async () => sorted(await shown(page))).toEqual(sorted(of(0, 1, 2, 4)));
  await expect(group(page, 'codex')).toHaveAttribute('data-matching', '3');
  await expect(group(page, 'codex')).toHaveAttribute('data-total', '7');
  await expect(group(page, 'claude')).toHaveAttribute('data-matching', '1');
  await expect(group(page, 'claude')).toHaveAttribute('data-total', '7');
  await expect(group(page, 'codex')).toContainText('3');
  await expect(group(page, 'codex')).toContainText('7');
  await compare(page).getByRole('combobox', { name: 'Provider' }).selectOption({ label: 'Codex' });
  await expect.poll(async () => sorted(await shown(page))).toEqual(sorted(of(0, 1, 4)));
  // Stale low is not Low.
  await count(page, 'low').click();
  await expect.poll(async () => sorted(await shown(page))).toEqual(sorted(of(0, 1)));
  // Account selection is part of the intersection.
  await compare(page).getByText('Choose accounts', { exact: true }).click();
  await compare(page).locator(`input[type="checkbox"][value="${ids[0]}"]`).uncheck();
  await expect.poll(() => shown(page)).toEqual(of(1));
  // Counts describe the roster, not the current filter.
  await expect(count(page, 'low')).toHaveAttribute('data-count', '3');
  await expect(count(page, 'active')).toHaveAttribute('data-count', '14');
  await compare(page).getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(compare(page).locator('[data-quota-compare-account]')).toHaveCount(14);
  await expect.poll(() => shown(page, 'codex')).toEqual(of(0, 1, 3, 4, 5, 6, 7));
  await expect.poll(() => shown(page, 'claude')).toEqual(of(2, 8, 9, 10, 11, 12, 13));
  await expect(compare(page).locator(`input[type="checkbox"][value="${ids[0]}"]`)).toBeChecked();
  await expect(search(page)).toHaveValue('');
  await expect(count(page, 'low')).toHaveAttribute('aria-pressed', 'false');
  await expect(direction(page)).toHaveValue('used');
  await expect(row(page, 1)).toContainText('80% used');
  // A search uses local aliases only. No email is in these records, and none appears.
  await expect(compare(page)).not.toContainText('@');
  const calls = await page.evaluate(() => (window as unknown as { rosterCalls: string[] }).rosterCalls);
  expect(calls.filter(c => MUTATING.test(c))).toEqual([]);
});

test('AT-139 direction changes the display only, and Low still uses remaining quota', async ({ page }) => {
  await open(page);
  // Low means at most 25% left in any fresh window. Each account counts once.
  const low = sorted(of(0, 1, 6));
  await expect(row(page, 1)).toContainText('20% left');
  await expect(count(page, 'low')).toHaveAttribute('data-count', '3');
  await count(page, 'low').click();
  await expect.poll(async () => sorted(await shown(page))).toEqual(low);
  await count(page, 'low').click();
  await direction(page).selectOption({ label: 'Used' });
  await expect(row(page, 1)).toContainText('80% used');
  await expect(row(page, 1).getByRole('meter').first()).toHaveAttribute('aria-valuenow', '80');
  await expect(count(page, 'low')).toHaveAttribute('data-count', '3');
  await count(page, 'low').click();
  await expect.poll(async () => sorted(await shown(page))).toEqual(low);
});

test('AT-152 shows the pace word, the even-pace mark, the rate and a projection apart from the capped meter', async ({ page }) => {
  await open(page);
  const fast = row(page, 0);
  await expect(fast.locator('[data-pace]').first()).toHaveAttribute('data-pace', 'fast_burn');
  await expect(fast.locator('[data-pace]').first()).toContainText('Fast burn');
  await expect(fast.locator('[data-projection]').first()).toContainText('110%');
  await expect(fast.locator('[data-pace-rate]').first()).toContainText('25');
  await expect(fast.getByRole('meter').first()).toHaveAttribute('aria-valuenow', '40');
  // The even-pace mark reverses in remaining mode. The four-hour window is at its halfway point.
  await expect(fast.locator('[data-even-pace]').nth(0)).toHaveAttribute('data-value', '50');
  await expect(fast.locator('[data-even-pace]').nth(1)).toHaveAttribute('data-value', '75');
  await direction(page).selectOption({ label: 'Used' });
  await expect(fast.locator('[data-even-pace]').nth(1)).toHaveAttribute('data-value', '25');
  await expect(fast.getByRole('meter').first()).toHaveAttribute('aria-valuenow', '60');
  await expect(fast.locator('[data-projection]').first()).toContainText('110%');
  // Exactly 100% is On pace. A measured flat interval is Idle.
  await expect(row(page, 1).locator('[data-pace]').first()).toHaveAttribute('data-pace', 'on_pace');
  await expect(row(page, 1).locator('[data-pace]').first()).toContainText('On pace');
  await expect(row(page, 3).locator('[data-pace]').first()).toContainText('Idle');
  // Missing evidence is Not available, never Idle. No projection and no mark appear without bounds.
  await expect(row(page, 4).locator('[data-pace]').first()).toHaveAttribute('data-pace', 'not_available');
  await expect(row(page, 4).locator('[data-pace]').first()).toContainText('Not available');
  await expect(row(page, 4).locator('[data-projection]')).toHaveCount(0);
  await expect(row(page, 13).locator('[data-even-pace]')).toHaveCount(0);
  await expect(row(page, 13).locator('[data-projection]')).toHaveCount(0);
  // Two fast windows on one account count once.
  await expect(count(page, 'high_burn')).toHaveAttribute('data-count', '1');
});

test('AT-152 pace never reorders accounts or providers', async ({ page }) => {
  // No fast window in the first provider. The fast evidence is on later rows of the second.
  const teamFast = (p: string) => quota(p, [{ limitId: 'team', limitName: 'Team', primary: five(70, pace('fast_burn', 5000, 1500, 10750)) }]);
  await open(page, {
    [ids[0]!]: quota(ids[0]!, codex(four(60, pace('on_pace', 5000, 2000, 10000)), week(75, pace('on_pace', 2500, 10, 8760)))),
    [ids[11]!]: teamFast(ids[11]!),
    [ids[12]!]: teamFast(ids[12]!),
  });
  await expect(count(page, 'high_burn')).toHaveAttribute('data-count', '2');
  await expect.poll(() => shown(page, 'codex')).toEqual(of(0, 1, 3, 4, 5, 6, 7));
  await expect.poll(() => shown(page, 'claude')).toEqual(of(2, 8, 9, 10, 11, 12, 13));
  const providers = await compare(page).locator('[data-quota-compare-provider]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-quota-compare-provider')));
  expect(providers).toEqual(['codex', 'claude']);
  await count(page, 'high_burn').click();
  await expect.poll(() => shown(page)).toEqual(of(11, 12));
});

// SC-058, answer 2: past windows warn while the measured pace lasts. 60% + 15 × 2 h is 90%, which
// would contradict Fast burn, so Compare gets no projection.
test('a warning from past windows shows Fast burn and the measured rate without a projection', async ({ page }) => {
  await open(page, { [ids[3]!]: quota(ids[3]!, codex(four(60, pace('fast_burn', 5000, 1500, null)))) });
  const warned = row(page, 3);
  await expect(warned.locator('[data-pace]')).toHaveAttribute('data-pace', 'fast_burn');
  await expect(warned.locator('[data-pace]')).toContainText('Fast burn');
  await expect(warned.locator('[data-pace-rate]')).toContainText('15');
  await expect(warned.locator('[data-projection]')).toHaveCount(0);
  await expect(count(page, 'high_burn')).toHaveAttribute('data-count', '2');
  await count(page, 'high_burn').click();
  await expect.poll(() => shown(page)).toEqual(of(0, 3));
});

test('AT-139 shared pools, independent limits and unknown durations stay in separate columns and are never summed', async ({ page }) => {
  await open(page);
  const heads = group(page, 'claude').getByRole('columnheader');
  await expect(heads.filter({ hasText: 'Team · Five-hour' })).toHaveCount(1);
  await expect(heads.filter({ hasText: 'Claude · Five-hour' })).toHaveCount(1);
  await expect(heads.filter({ hasText: 'duration unknown' })).toHaveCount(2);
  // Two unknown windows share provider, limit and label. Each value is only in its own column.
  const unknownCells = (n: number) => row(page, n).evaluate(tr => {
    const table = tr.closest('table')!;
    const titles = [...table.tHead!.rows[0]!.cells].map(cell => cell.textContent ?? '');
    return [...(tr as HTMLTableRowElement).cells].flatMap((cell, k) => /duration unknown/.test(titles[k] ?? '') ? [{ column: k, text: cell.textContent ?? '' }] : []);
  });
  const paused = await unknownCells(10), span = await unknownCells(13);
  expect(paused.map(c => c.column)).toEqual(span.map(c => c.column));
  const pausedColumn = paused.find(c => c.text.includes('65% left'))?.column;
  const spanColumn = span.find(c => c.text.includes('85% left'))?.column;
  expect(pausedColumn).toBeDefined();
  expect(spanColumn).toBeDefined();
  expect(pausedColumn).not.toBe(spanColumn);
  for (const cell of paused) if (cell.column !== pausedColumn) { expect(cell.text).toContain('Not available'); expect(cell.text).not.toContain('85%'); }
  for (const cell of span) if (cell.column !== spanColumn) { expect(cell.text).toContain('Not available'); expect(cell.text).not.toContain('65%'); }
  await expect(row(page, 11)).toContainText('30% left');
  await expect(row(page, 12)).toContainText('30% left');
  await expect(row(page, 11)).toContainText('Not available');
  await expect(group(page, 'claude')).not.toContainText('60% left');
  await expect(group(page, 'claude')).not.toContainText('140%');
});

test('AT-139 hide, reorder and direction save locally, survive a reload and reset to defaults', async ({ page }) => {
  await open(page);
  const codexOrder = of(0, 1, 3, 4, 5, 6, 7);
  await saved(page, async () => {
    await compare(page).getByText('Choose accounts', { exact: true }).click();
    await compare(page).getByRole('checkbox', { name: /Personal/ }).uncheck();
  });
  await expect(row(page, 3)).toHaveCount(0);
  // Hiding is presentation only.
  await expect(count(page, 'active')).toHaveAttribute('data-count', '14');
  await expect(group(page, 'codex')).toHaveAttribute('data-total', '7');
  await expect(group(page, 'codex')).toHaveAttribute('data-matching', '6');
  await saved(page, () => row(page, 1).getByRole('button', { name: /^Move\b.*\bup$/i }).click());
  await expect.poll(() => shown(page, 'codex')).toEqual(of(1, 0, 4, 5, 6, 7));
  await saved(page, async () => { await direction(page).selectOption({ label: 'Used' }); });
  await page.reload();
  await expect(page.getByRole('region', { name: 'Usage overview', exact: true })).toBeVisible();
  await openScene(page, 'left', 'Compare');
  await expect(compare(page)).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => shown(page, 'codex')).toEqual(of(1, 0, 4, 5, 6, 7));
  await expect(direction(page)).toHaveValue('used');
  await expect(row(page, 1)).toContainText('80% used');
  await saved(page, () => compare(page).getByRole('button', { name: 'Reset layout', exact: true }).click());
  await expect.poll(() => shown(page, 'codex')).toEqual(codexOrder);
  await expect(direction(page)).toHaveValue('left');
  await page.reload();
  await openScene(page, 'left', 'Compare');
  await expect(compare(page)).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => shown(page, 'codex')).toEqual(codexOrder);
  const calls = await page.evaluate(() => (window as unknown as { rosterCalls: string[] }).rosterCalls);
  expect(calls.filter(c => MUTATING.test(c))).toEqual([]);
});

test('AT-139 counts and rows work by keyboard, reflow at 360 pixels and have no accessibility violations', async ({ page }) => {
  await open(page);
  await count(page, 'sign_in').focus();
  await page.keyboard.press('Enter');
  await expect(count(page, 'sign_in')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => sorted(await shown(page))).toEqual(sorted(of(7, 8)));
  await page.keyboard.press('Space');
  await expect(count(page, 'sign_in')).toHaveAttribute('aria-pressed', 'false');
  await row(page, 1).getByRole('button', { name: /^Move\b.*\bup$/i }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => shown(page, 'codex')).toEqual(of(1, 0, 3, 4, 5, 6, 7));
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
  const audit = await new AxeBuilder({ page }).include('[data-quota-compare]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
});

test('AT-139 Compare retains the focused filter and saved rows while a new revision loads', async ({ page }) => {
  await open(page);
  await search(page).focus();
  await expect(row(page, 1)).toContainText('20% left');
  await page.evaluate(() => {
    const core = window.__TAURI__!.core, invoke = core.invoke;
    const pending = new Promise<void>(resolve => Object.assign(window, { releaseRoster: resolve }));
    core.invoke = async <T>(command: string, args?: Record<string, unknown>) => {
      const value = await invoke<T>(command, args);
      if (command === 'load_monitoring') return { ...value, readingRevision: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' };
      if (command === 'load_profile_quota') {
        Object.assign(window, { rosterPending: true });
        await pending;
      }
      return value;
    };
  });
  await expect.poll(() => page.evaluate(() => 'rosterPending' in window)).toBe(true);
  await expect(search(page)).toBeFocused();
  await expect(row(page, 1)).toBeVisible();
  await expect(row(page, 1)).toContainText('20% left');
  await page.evaluate(() => (window as unknown as { releaseRoster(): void }).releaseRoster());
  await expect(compare(page)).toHaveAttribute('aria-busy', 'false');
  await expect(search(page)).toBeFocused();
  await expect(row(page, 1)).toContainText('20% left');
});

test('AT-139 keyboard users can reach the last Compare column at 360 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  const region = group(page, 'codex').getByRole('region');
  await region.focus();
  await expect(region).toBeFocused();
  const last = region.locator('thead th').last();
  await expect(last).toBeVisible();
  const steps = await region.evaluate(e => Math.ceil(e.scrollWidth / 32));
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => last.evaluate(e => {
    const box = e.getBoundingClientRect(), right = Math.min(innerWidth, e.closest('[role=region]')!.getBoundingClientRect().right);
    return box.right <= right + 1 && box.left >= 0;
  })).toBe(true);
});
