import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { ProfileRecord, QuotaHistoryEntry, SavedProfileActivity, SavedProfileQuota } from '../../desktop/src/contracts';
import { atRest, navigate } from './navigation';

// Synthetic renderer IPC. Real provider execution, SQLCipher persistence and native layout remain separate.
const ids = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
] as const;

const bindingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const approvalId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function openAccounts(page: Page, scenario: 'default' | 'limits' | 'gaps' = 'default') {
  await page.addInitScript(({ ids, bindingId, approvalId, scenario }) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nowIso = (offsetSec: number) => new Date((nowSec + offsetSec) * 1000).toISOString();
    const profiles: ProfileRecord[] = [
      { id: ids[0], label: 'Work', environment: 'native', archived: false, connectionState: 'connected' },
      { id: ids[1], label: 'Personal', environment: 'native', archived: false, connectionState: 'connected' },
      { id: ids[2], label: 'Client A', environment: 'native', archived: false, connectionState: 'connected' },
      { id: ids[3], label: 'Side project', environment: 'native', archived: false, connectionState: 'authentication_required' },
    ];
    const quotas: Record<string, SavedProfileQuota | null> = {
      [ids[0]]: {
        profileId: ids[0], bindingId, collectionRunId: '10000000-0000-4000-8000-000000000001',
        providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: nowIso(-120),
        identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running', accepted: true,
        coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh', availableResetCredits: '0', resetCreditDetails: null,
        limits: [{
          limitId: 'codex', limitName: 'ChatGPT Pro', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 38, derivedRemainingPercent: 62, windowDurationMins: 300, resetsAtUnix: nowSec + 2 * 3600, label: 'Five-hour', resetState: 'expected' },
          secondary: { usedPercent: 59, derivedRemainingPercent: 41, windowDurationMins: 10080, resetsAtUnix: nowSec + 78 * 3600, label: 'Weekly', resetState: 'expected' },
        }],
      },
      [ids[1]]: {
        profileId: ids[1], bindingId, collectionRunId: '10000000-0000-4000-8000-000000000002',
        providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: nowIso(-120),
        identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running', accepted: true,
        coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh', availableResetCredits: '0', resetCreditDetails: null,
        limits: [{
          limitId: 'codex', limitName: 'ChatGPT Plus', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 92, derivedRemainingPercent: 8, windowDurationMins: 300, resetsAtUnix: nowSec + 40 * 60, label: 'Five-hour', resetState: 'expected' },
          secondary: { usedPercent: 23, derivedRemainingPercent: 77, windowDurationMins: 10080, resetsAtUnix: nowSec + 122 * 3600, label: 'Weekly', resetState: 'expected' },
        }],
      },
      [ids[2]]: {
        profileId: ids[2], bindingId, collectionRunId: '10000000-0000-4000-8000-000000000003',
        providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: nowIso(-360),
        identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'stopped', accepted: true,
        coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
        limits: [{
          limitId: 'codex', limitName: 'ChatGPT Business', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 6, derivedRemainingPercent: 94, windowDurationMins: 300, resetsAtUnix: nowSec + 4.5 * 3600, label: 'Five-hour', resetState: 'expected' },
          secondary: { usedPercent: 12, derivedRemainingPercent: 88, windowDurationMins: 10080, resetsAtUnix: nowSec + 146 * 3600, label: 'Weekly', resetState: 'expected' },
        }],
      },
      [ids[3]]: null,
    };
    const activities: Record<string, SavedProfileActivity | null> = {
      [ids[1]]: {
        profileId: ids[1], bindingId, collectionRunId: '20000000-0000-4000-8000-000000000002',
        providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: nowIso(-120),
        identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running', accepted: true,
        coverage: 'unknown', scope: 'account_activity_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
        freshness: 'fresh',
        summary: { lifetimeTokens: '96100000000', peakDailyTokens: '2400000000', currentStreakDays: '9', longestStreakDays: '12', longestRunningTurnSec: '45' },
        dailyState: 'empty', dailyUsageBuckets: [], dailyTruncated: false, dailyChart: { maxTokens: null, bars: [] },
      },
    };
    const historyEntry = (id: string, ordinal: number, hoursAgo: number, fiveLeft: number, weekLeft: number): QuotaHistoryEntry => ({
      profileId: id,
      bindingId,
      collectionRunId: `30000000-0000-4000-8000-${String(ordinal).padStart(12, '0')}`,
      observedAtUtc: nowIso(-hoursAgo * 3600),
      sourceKind: 'test_fixture',
      providerVersion: '0.163.0',
      audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' },
      limits: [{
        limitId: 'codex', limitName: null,
        primary: { usedPercent: 100 - fiveLeft, derivedRemainingPercent: fiveLeft, windowDurationMins: 300, resetsAtUnix: null, label: 'Five-hour' },
        secondary: { usedPercent: 100 - weekLeft, derivedRemainingPercent: weekLeft, windowDurationMins: 10080, resetsAtUnix: null, label: 'Weekly' },
      }],
    });
    const histories: Record<string, QuotaHistoryEntry[]> = {
      [ids[2]]: [
        historyEntry(ids[2], 1, 1, 94, 88),
        historyEntry(ids[2], 2, 3, 100, 88),
        historyEntry(ids[2], 3, 5, 51, 89),
        historyEntry(ids[2], 4, 80, 72, 93),
      ],
      [ids[1]]: [
        historyEntry(ids[1], 5, 0.5, 8, 77),
        historyEntry(ids[1], 6, 2, 48, 78),
        historyEntry(ids[1], 7, 4, 89, 79),
        historyEntry(ids[1], 8, 48, 95, 81),
      ],
      [ids[3]]: [],
    };
    if (scenario === 'limits') {
      const work = quotas[ids[0]]!;
      work.limits.push({
        ...work.limits[0]!, limitId: 'second', limitName: 'Research',
        primary: { usedPercent: 58, derivedRemainingPercent: 42, windowDurationMins: 300, resetsAtUnix: nowSec + 30 * 60, label: 'Five-hour', resetState: 'expected' },
        secondary: { usedPercent: 92, derivedRemainingPercent: 8, windowDurationMins: 10080, resetsAtUnix: nowSec + 72 * 3600, label: 'Weekly', resetState: 'expected' },
      });
      const personal = quotas[ids[1]]!;
      personal.freshness = 'stale';
      personal.observedAtUtc = nowIso(-3600);
      personal.limits[0]!.primary!.resetsAtUnix = null;
      personal.limits[0]!.secondary = null;
      quotas[ids[2]]!.limits[0]!.primary!.resetState = 'unconfirmed';
    }
    if (scenario === 'gaps') {
      // This binding and this other duration must not silently become one continuous history.
      histories[ids[1]]![1]!.bindingId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      histories[ids[1]]![2]!.limits[0]!.primary!.windowDurationMins = 600;
    }
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    Object.assign(window, { accountsFixtureCalls: calls });
    let theme = 'light';
    const bootstrap = () => ({ storage: 'ready', theme, schemaVersion: 8, activeProfiles: 4, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null });
    const metadata = { path: '/synthetic/codex', fileBytes: '100', sha256: 'a'.repeat(64), testedVersion: '0.163.0', versionChecked: false, sourceVerified: true, sourceKind: 'official_artifact', sourceUrl: 'https://github.com/openai/codex/releases/tag/rust-v0.163.0' };
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      calls.push({ command, args });
      switch (command) {
        case 'bootstrap': return bootstrap() as T;
        case 'set_theme': theme = String(args.theme); return bootstrap() as T;
        case 'get_display_scale': return { percent: 100 } as T;
        case 'list_profiles': return { activeProfiles: profiles.length, profiles } as T;
        case 'load_monitoring': return { state: 'running', readingRevision: bindingId, profiles: profiles.map(p => ({ profileId: p.id, state: p.id === ids[0] || p.id === ids[1] ? 'running' : 'stopped', eligible: p.connectionState === 'connected', issue: p.connectionState === 'connected' ? null : 'sign_in_required', nextReadInSeconds: p.id === ids[0] ? 120 : null, readingActive: false })) } as T;
        case 'load_local_logs': return { consentRequired: false, tools: [{ tool: 'codex', detected: true, granted: true }, { tool: 'claude', detected: true, granted: true }], scan: { status: 'idle', updatedAtUtc: nowIso(-60) }, connections: [{ tool: 'codex', connection: 'codex' }] } as T;
        case 'load_profile_refresh_status': return { profileId: args.profileId, retryAfterSeconds: args.profileId === ids[2] ? 20 : 0 } as T;
        case 'load_profile_quota': return (quotas[String(args.profileId)] ?? null) as T;
        case 'load_profile_activity': return (activities[String(args.profileId)] ?? null) as T;
        case 'load_profile_plan': return { profileId: args.profileId, bindingId: args.bindingId, plan: 'plus' } as T;
        case 'load_activity_dashboard': return { view: args.view, status: 'unavailable', mode: args.mode, periodStart: args.startDate, periodEnd: args.endDate, sourceKind: 'unverified', observedAtUtc: null, scopeVerified: false, totalTokens: null, knownContributions: 0, expectedContributions: 0, scaleMaximum: null, members: [], exclusions: (args.profileIds as string[]).map(profileId => ({ profileId, reason: 'activity_unavailable' })), cells: [] } as T;
        case 'load_profile_quota_history': return { profileId: args.profileId, entries: histories[String(args.profileId)] ?? [], nextBeforeRunId: null } as T;
        case 'load_profile_activity_history': return { profileId: args.profileId, entries: [], nextBeforeRunId: null } as T;
        case 'prepare_provider_connection': return { ...metadata, approvalId } as T;
        case 'begin_profile_collection_read': return { profileId: args.profileId, approvalId, requestId: `req-${args.profileId}`, sourceKind: 'official_artifact', monitoring: 'running', accepted: false } as T;
        case 'complete_profile_collection_read': return { profileId: args.profileId, approvalId, requestId: args.requestId, providerVersion: '0.163.0', sourceKind: 'official_artifact', identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running', accepted: true, quota: null, activity: null } as T;
        default: throw new Error(`Unexpected accounts fixture command ${command}`);
      }
    } } };
  }, { ids, bindingId, approvalId, scenario });
  await page.goto('/');
  await navigate(page, 'accounts');
}

const rowNames = (page: Page) => page.locator('[data-workspace-view="accounts"] .account-row-name').allTextContents();

test('Accounts sorts by Most left, Next reset and Name while preserving missing values cleanly', async ({ page }) => {
  await openAccounts(page);
  await expect.poll(() => rowNames(page)).toEqual(['Client A', 'Work', 'Personal', 'Side project']);
  await expect(page.locator(`[data-account-row="${ids[3]}"] .account-row-usable`)).toHaveText('Not available');
  await expect(page.locator(`[data-row-signin="${ids[3]}"]`)).toBeVisible();
  await expect(page.locator(`[data-account-inspector] [data-profile-id="${ids[2]}"]`)).toBeVisible();
  await expect(page.locator(`[data-account-inspector] .inspector-history-chart svg`)).toBeVisible();
  await page.getByRole('button', { name: 'Next reset', exact: true }).click();
  await expect.poll(() => rowNames(page)).toEqual(['Personal', 'Work', 'Client A', 'Side project']);
  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await expect.poll(() => rowNames(page)).toEqual(['Client A', 'Personal', 'Side project', 'Work']);
});

test('Inspector shows real Left over time ranges, six factual stats, keyboard row movement, and Refresh all respects cooldowns', async ({ page }) => {
  await openAccounts(page);
  await expect(page.locator(`[data-account-row="${ids[2]}"]`)).toBeVisible();
  await page.locator(`[data-account-row="${ids[2]}"]`).focus();
  await page.keyboard.press('ArrowDown');
  await page.locator(`[data-account-row="${ids[1]}"]`).click();
  await expect(page.locator(`[data-profile-id="${ids[1]}"]`)).toBeVisible();
  const inspector = page.locator(`[data-profile-id="${ids[1]}"]`);
  await expect(inspector.locator('.inspector-facts')).toContainText('96.1B');
  await expect(inspector.locator('.inspector-facts')).toContainText('2.4B');
  await expect(inspector.locator('.inspector-facts')).toContainText('9 days');
  await expect(inspector.locator('.inspector-facts')).toContainText('0');
  await inspector.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(inspector.locator('.inspector-chart-frame svg')).toBeVisible();
  await inspector.locator('.inspector-chart-hit').click();
  await expect(page.locator('[data-detail-panel][open]')).toHaveAttribute('aria-label', 'Saved reading');
  await page.keyboard.press('Escape');

  await page.locator(`[data-account-row="${ids[3]}"]`).click();
  await expect(page.locator(`[data-profile-id="${ids[3]}"] .inspector-history-chart`)).toContainText('No saved quota history yet.');
  await expect(page.locator(`[data-profile-id="${ids[3]}"] .inspector-facts`)).toContainText('Not available');

  await page.locator('[data-account-refresh-all]').click();
  await expect.poll(async () => {
    const calls = await page.evaluate(() => (window as unknown as { accountsFixtureCalls: { command: string; args: Record<string, unknown> }[] }).accountsFixtureCalls);
    return calls.filter(c => c.command === 'begin_profile_collection_read').map(c => c.args.profileId).sort();
  }).toEqual([ids[0], ids[1]]);
});

test('Inspector keeps the plan, longest task, reading details and View usage, and Activity is the second view', async ({ page }) => {
  await openAccounts(page);
  await page.locator(`[data-account-row="${ids[1]}"]`).click();
  const inspector = page.locator(`[data-profile-id="${ids[1]}"]`);
  await expect(inspector.locator('.inspector-facts')).toContainText('ChatGPT Plus');
  await expect(inspector.locator('[data-account-fact="task"]')).toBeVisible();
  await inspector.locator('.inspector-facts-actions').getByRole('button', { name: 'Reading details', exact: true }).click();
  const detail = page.locator('[data-detail-panel][open]');
  await expect(detail).toHaveAttribute('aria-label', 'Reading details');
  await expect(detail).toContainText('Plan');
  await expect(detail).toContainText('Connection');
  await page.keyboard.press('Escape');
  await inspector.getByRole('button', { name: 'View usage', exact: true }).click();
  const activity = page.locator('[data-accounts-activity]');
  await expect(activity).toBeVisible();
  await expect(activity.locator(`[data-activity-account="${ids[1]}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-account-inspector]')).toBeHidden();
  await atRest(page);
  expect((await new AxeBuilder({ page }).include('[data-accounts-activity]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('group', { name: 'Accounts view', exact: true }).getByRole('button', { name: 'Accounts', exact: true }).click();
  await expect(activity).toHaveCount(0);
  await expect(page.locator(`[data-profile-id="${ids[1]}"]`)).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`Accounts stays accessible without horizontal overflow in ${theme} theme at wide and narrow viewports`, async ({ page }) => {
    await openAccounts(page);
    await navigate(page, 'settings', 'general');
    await page.getByRole('combobox', { name: 'Appearance', exact: true }).click();
    await page.getByRole('option', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
    await navigate(page, 'accounts');
    await atRest(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, `${theme} 1280`).toEqual([]);

    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator(`[data-account-row="${ids[1]}"]`).click();
    await expect(page.locator('[data-account-inspector].open')).toBeVisible();
    await atRest(page);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, `${theme} 360 inspector`).toEqual([]);

    await page.locator(`[data-profile-id="${ids[1]}"] [data-inspector-close]`).click();
    await expect(page.locator('[data-account-inspector].open')).toHaveCount(0);
    await expect(page.locator(`[data-account-row="${ids[1]}"]`)).toBeFocused();
    await atRest(page);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, `${theme} 360 list`).toEqual([]);
  });
}

test('Accounts shows the actual limiting pair and opens its exact reset without provider work', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T15:00:00Z'));
  await openAccounts(page, 'limits');
  const row = page.locator(`[data-account-row="${ids[0]}"]`);
  await expect(row.locator('.account-row-usable')).toHaveText('8%');
  await expect(row.locator('.account-row-limit')).toContainText('Weekly');
  await expect(row.locator('.account-row-scope')).toContainText('Research');
  await expect(row.locator('.account-row-win').first()).toContainText('42%');
  await expect(row.locator('.account-row-win').last()).toContainText('3d');
  await row.click();
  const current = page.getByRole('region', { name: 'Saved windows' });
  await expect(current).toContainText('Research');
  const weekly = current.getByRole('button', { name: /Weekly, 8% left/ });
  await expect(weekly).toContainText('Reset in 3d');
  await expect(current.getByRole('button', { name: /Five-hour, 42% left/ })).toContainText('Reset in 30m');
  await weekly.press('Enter');
  const details = page.locator('[data-detail-panel][open]');
  await expect(details).toContainText('8%, derived from 92% used');
  await expect(details).toContainText('Research');
  await expect(details.locator('time').first()).toHaveAttribute('datetime', '2026-12-13T15:00:00.000Z');
  await page.keyboard.press('Escape');
  await expect(weekly).toBeFocused();
  const calls = await page.evaluate(() => (window as unknown as { accountsFixtureCalls: { command: string }[] }).accountsFixtureCalls);
  expect(calls.some(call => call.command === 'begin_profile_collection_read')).toBe(false);
});

test('Absent and unconfirmed resets stay distinct from zero and never appear as upcoming markers', async ({ page }) => {
  await openAccounts(page, 'limits');
  const personal = page.locator(`[data-account-row="${ids[1]}"]`);
  await expect(personal.locator('.account-row-age')).toContainText('Stale');
  await expect(personal.locator('.account-row-win').last()).toContainText('Not available');
  await expect(personal.locator('.accounts-reset-pin')).toHaveCount(0);
  await personal.click();
  const current = page.getByRole('region', { name: 'Saved windows' });
  await expect(current).toContainText('Stale');
  await expect(current).toContainText('Reset unknown');
  await expect(current.locator('svg')).toHaveCount(1);
  const client = page.locator(`[data-account-row="${ids[2]}"]`);
  await client.click();
  await expect(current).toContainText('Unconfirmed');
  await expect(client.locator('[data-role="primary"] .accounts-reset-pin')).toHaveCount(0);
  await expect(client.locator('[data-role="secondary"] .accounts-reset-pin')).toHaveCount(1);
});

test('Keyboard history inspection keeps prior bindings and other window durations out of the series', async ({ page }) => {
  await openAccounts(page, 'gaps');
  await page.locator(`[data-account-row="${ids[1]}"]`).click();
  const chart = page.locator(`[data-profile-id="${ids[1]}"] .inspector-history-chart`);
  const hit = chart.locator('.inspector-chart-hit');
  await hit.press('Home');
  await expect(chart.locator('.inspector-chart-key')).toContainText('Not available');
  await expect(chart.locator('.inspector-chart-key')).toContainText('79%');
  await hit.press('ArrowRight');
  await expect(chart.locator('.inspector-chart-key')).toContainText('77%');
  await hit.press('ArrowLeft');
  await hit.press('Enter');
  const detail = page.locator('[data-detail-panel][open]');
  await expect(detail).toContainText('79%');
  await expect(detail).not.toContainText('89%');
  await page.keyboard.press('Escape');
  await expect(hit).toBeFocused();
  await expect(chart.locator('.inspector-chart-key')).toContainText('79%');
  await hit.press('End');
  await expect(chart.locator('.inspector-chart-key')).toContainText('8%');
  await chart.getByRole('button', { name: 'Previous reading' }).click();
  await expect(chart.locator('.inspector-chart-key')).toContainText('79%');
  await chart.getByRole('button', { name: 'Next reading' }).click();
  await expect(chart.locator('.inspector-chart-key')).toContainText('77%');
});

test('A narrow keyboard journey keeps the limiting window and returns to the same account', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAccounts(page);
  const row = page.locator(`[data-account-row="${ids[1]}"]`);
  await row.focus();
  const scroll = await page.evaluate(() => { window.scrollTo(0, 130); return window.scrollY; });
  expect(scroll).toBeGreaterThan(0);
  await row.press('Enter');
  const back = page.getByRole('button', { name: 'Back to accounts' });
  await expect(back).toBeFocused();
  await expect(page.locator('[data-accounts-bar]')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Accounts', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await expect(page.locator('[data-accounts-bar]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  await row.press('Enter');
  await expect(back).toBeFocused();
  const current = page.getByRole('region', { name: 'Saved windows' });
  const short = current.getByRole('button', { name: /Five-hour, 8% left/ });
  await expect(short).toBeInViewport();
  await expect(short).toContainText('Reset in 40m');
  await expect(current.getByRole('button', { name: /Weekly, 77% left/ })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Manage profile', exact: true })).toBeInViewport({ ratio: 1 });
  await short.press('Enter');
  await expect(page.locator('[data-detail-panel][open]')).toContainText('8%, derived from 92% used');
  await page.keyboard.press('Escape');
  await expect(short).toBeFocused();
  await page.locator(`[data-account-view-usage="${ids[1]}"]`).click();
  await expect(page.locator(`[data-activity-account="${ids[1]}"]`)).toBeFocused();
  await page.getByRole('group', { name: 'Accounts view' }).getByRole('button', { name: 'Accounts', exact: true }).click();
  await expect(back).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('A sliding account inspector accepts focus from the first frame and Escape returns to its row', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openAccounts(page);
  const panel = page.locator('[data-account-inspector]');
  await expect(panel).toHaveCSS('visibility', 'hidden');

  // Sample the opening style at the class change, before an animation frame can mask the race.
  const opening = await panel.evaluateHandle(element => {
    const frame = { visibility: '' };
    const observer = new MutationObserver(() => {
      if (!element.classList.contains('open')) return;
      frame.visibility = getComputedStyle(element).visibility;
      observer.disconnect();
    });
    observer.observe(element, { attributeFilter: ['class'] });
    return frame;
  });
  const row = page.locator(`[data-account-row="${ids[1]}"]`);
  await row.press('Enter');
  await expect(panel).toHaveClass(/\bopen\b/);
  expect(await opening.jsonValue()).toEqual({ visibility: 'visible' });
  await expect(page.getByRole('button', { name: 'Back to accounts' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
});
