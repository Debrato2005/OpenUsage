import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { localUsage } from './local-usage-fixture';

// Synthetic renderer IPC only: one connected account with a saved quota and no saved activity, and saved local usage.
const id = '22222222-2222-4222-8222-222222222222';
const sections = ['Cockpit', 'Summary', 'Map', 'Limits', 'Daily', 'Models', 'Token types', 'Rhythm', 'Year', 'Months', 'Sessions', 'Index', 'Account activity'];

async function open(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript(({ id, month, theme }) => {
    const ready = { storage: 'ready', theme, schemaVersion: 10, activeProfiles: 1, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null };
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      if (command === 'bootstrap') return ready as T;
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'list_profiles') return { activeProfiles: 1, profiles: [{ id, label: 'Account A', environment: 'native', archived: false, connectionState: 'connected' }] } as T;
      if (command === 'load_profile_refresh_status') return { profileId: id, retryAfterSeconds: 0 } as T;
      if (command === 'load_profile_plan') return { profileId: id, bindingId: args.bindingId, plan: 'plus' } as T;
      if (command === 'load_profile_quota') return {
        profileId: id, bindingId: '33333333-3333-4333-8333-333333333333', collectionRunId: '44444444-4444-4444-8444-444444444444',
        providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: '2026-11-08T08:00:00.000Z', identityConfidence: 'provisional', verifiedIdentityKey: null,
        monitoring: 'stopped', accepted: true, coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope', audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' }, freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
        limits: [{ limitId: 'codex', limitName: 'Codex', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 25, derivedRemainingPercent: 75, windowDurationMins: 300, resetsAtUnix: null, label: 'Five-hour', resetState: 'expected' }, secondary: null }],
      } as T;
      if (command === 'load_activity_dashboard') return { view: args.view, status: 'unavailable', mode: args.mode, periodStart: args.startDate, periodEnd: args.endDate, sourceKind: 'unverified', observedAtUtc: null, scopeVerified: false, totalTokens: null, knownContributions: 0, expectedContributions: 0, scaleMaximum: null, members: [], exclusions: [{ profileId: id, reason: 'activity_unavailable' }], cells: [] } as T;
      if (command === 'load_profile_activity' || command === 'load_profile_heatmap') return null as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] } as T;
      if (command === 'load_local_logs') return { consentRequired: false, tools: [{ tool: 'claude', detected: true, granted: true }, { tool: 'codex', detected: true, granted: true }], scan: { state: 'idle', lastScanAtUtc: null }, connections: [] } as T;
      if (command === 'load_local_usage') {
        if ('until' in args) throw 'local_usage_unavailable';
        return month as T;
      }
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { id, month: localUsage(30), theme });
  await page.goto('/');
  await expect(page.locator('[data-local-overview] [data-local-bars]')).toBeVisible();
}
const pager = (page: Page) => page.getByRole('navigation', { name: 'Report sections', exact: true });
const current = (page: Page) => pager(page).locator('[aria-current="true"]');

test('the pager lists every section, and J and K move the current section', async ({ page }) => {
  await open(page);
  const pages = pager(page).getByRole('button');
  await expect(pages).toHaveCount(sections.length);
  for (const [index, name] of sections.entries()) await expect(pages.nth(index)).toHaveAccessibleName(`${String(index + 1).padStart(2, '0')} ${name}`);
  await expect(current(page)).toHaveText('01');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('j');
  await expect(current(page)).toHaveText('02');
  await expect(page.locator('#report-summary-heading')).toBeFocused();
  await page.keyboard.press('j');
  await expect(current(page)).toHaveText('03');
  await expect(page.locator('#report-map-heading')).toBeFocused();
  await expect(page.locator('[data-report-current]')).toHaveText('03Map');
  await page.keyboard.press('k');
  await expect(current(page)).toHaveText('02');
  // A key typed into a field stays in the field.
  await page.evaluate(() => { const input = document.createElement('input'); input.id = 'typing'; document.querySelector('[data-overview]')!.append(input); });
  await page.locator('#typing').focus();
  await page.keyboard.press('j');
  await expect(current(page)).toHaveText('02');
  await expect(page.locator('#typing')).toBeFocused();
});

test('a pager number scrolls to its section and moves the focus to its heading', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await pager(page).getByRole('button', { name: '13 Account activity', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Account activity', exact: true })).toBeFocused();
  await expect(current(page)).toHaveText('13');
  // The section starts just under the sticky bar, unless the page ends first.
  const place = await page.evaluate(() => ({ top: document.getElementById('report-activity')!.getBoundingClientRect().top, bar: document.querySelector('[data-report-bar]')!.getBoundingClientRect().bottom,
    end: scrollY + innerHeight >= document.scrollingElement!.scrollHeight - 2 }));
  expect(place.top).toBeGreaterThanOrEqual(place.bar - 1);
  if (!place.end) expect(place.top - place.bar).toBeLessThan(24);
  await pager(page).getByRole('button', { name: '05 Daily', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Used on this device', exact: true })).toBeFocused();
  await expect(page.locator('#report-daily')).toBeInViewport();
});

test('Account activity shows with one account and no saved activity, and the card stats show Not available', async ({ page }) => {
  await open(page);
  const activity = page.locator('[data-overview-account-activity]');
  await expect(activity).toBeVisible();
  await expect(activity.locator(`[data-overview-hero] [data-activity-account="${id}"]`)).toBeVisible();
  const card = page.locator(`[data-overview-account-card="${id}"]`);
  for (const stat of ['lifetime', 'peak', 'streak', 'task']) await expect(card.locator(`[data-overview-stat="${stat}"]`)).toContainText('Not available');
});

test('the report has no horizontal page scroll at 360 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(pager(page)).toBeVisible();
  const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-overview] *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1 && !node.parentElement!.closest('.sr-only')).map(node => `${node.tagName}.${node.className}`).slice(0, 10));
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), JSON.stringify(overflow)).toBe(true);
});

for (const theme of ['light', 'dark'] as const) {
  test(`the report has no accessibility violations in ${theme} theme`, async ({ page }) => {
    await open(page, theme);
    await expect(page.locator('[data-unit-matrix] [data-unit-square]').first()).toBeAttached();
    // Axe checks the settled colours, so the unit matrix labels finish their fade first.
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null))));
    await expect(pager(page)).toBeVisible();
    expect((await new AxeBuilder({ page }).include('[data-overview]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  });
}
