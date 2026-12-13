import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { localUsage } from './local-usage-fixture';
import { openActivity, openCards, openScene } from './navigation';

// Synthetic renderer IPC only: one connected account with a saved quota and no saved activity, and saved local usage.
const id = '22222222-2222-4222-8222-222222222222';
const scenes = ['Total', 'Parts', 'Days', 'Sessions', 'Map', 'Clock', 'Week', 'Year', 'Table', 'Left'];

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
  await expect(page.locator('[data-scene="total"]')).toBeVisible();
}
const tabs = (page: Page) => page.getByRole('group', { name: 'Views', exact: true });
const current = (page: Page) => tabs(page).locator('[aria-pressed="true"]');

test('the tabs list every view, and the arrow keys, J, K and the digits change it', async ({ page }) => {
  await open(page);
  await expect(tabs(page).getByRole('button')).toHaveText(scenes);
  await expect(current(page)).toHaveText('Total');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const [key, name] of [['ArrowRight', 'Parts'], ['j', 'Days'], ['ArrowLeft', 'Parts'], ['k', 'Total'], ['ArrowLeft', 'Total'], ['4', 'Sessions'], ['8', 'Year'], ['9', 'Table'], ['ArrowRight', 'Left'], ['ArrowRight', 'Left'], ['1', 'Total']] as const) {
    await page.keyboard.press(key);
    await expect(current(page), key).toHaveText(name);
  }
  // A key typed into a field stays in the field.
  await page.evaluate(() => { const input = document.createElement('input'); input.id = 'typing'; document.querySelector('[data-overview]')!.append(input); });
  await page.locator('#typing').focus();
  await page.keyboard.press('j');
  await expect(current(page)).toHaveText('Total');
  await expect(page.locator('#typing')).toBeFocused();
});

test('the wheel over the stage steps one view', async ({ page }) => {
  await open(page);
  const box = (await page.locator('[data-stage]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await expect(current(page)).toHaveText('Parts');
});

for (const [width, height] of [[1538, 938], [1280, 720], [1024, 768], [695, 958]] as const) test(`no view scrolls the page at ${width} by ${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await open(page);
  for (const name of scenes) {
    await openScene(page, name.toLowerCase());
    const extra = await page.evaluate(() => ({ x: document.scrollingElement!.scrollWidth - innerWidth, y: document.scrollingElement!.scrollHeight - innerHeight, stage: document.querySelector('[data-stage]')!.clientHeight, deck: document.querySelector('[data-overview]')!.getBoundingClientRect().bottom - innerHeight }));
    expect(extra.x, name).toBeLessThanOrEqual(1); expect(extra.y, name).toBeLessThanOrEqual(1); expect(extra.deck, name).toBeLessThanOrEqual(1);
    expect(extra.stage, name).toBeGreaterThan(180);
  }
});

// The pages share styles. This checks that the order of the styles keeps the Overview as it was.
test('each number of the strip keeps its space', async ({ page }) => {
  for (const width of [1538, 1280]) {
    await page.setViewportSize({ width, height: 938 });
    await open(page);
    const pads = await page.locator('[data-overview-strip] > button').evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).paddingLeft)));
    expect(pads).toHaveLength(8);
    for (const pad of pads) expect(pad).toBeGreaterThanOrEqual(12);
  }
});

test('Account activity shows on the Accounts page with one account and no saved activity, and the facts show Not available', async ({ page }) => {
  await open(page);
  await openActivity(page);
  const activity = page.locator('[data-accounts-activity]');
  await expect(activity).toBeVisible();
  await expect(activity.locator(`[data-overview-hero] [data-activity-account="${id}"]`)).toBeVisible();
  await openCards(page);
  await page.locator(`[data-account-row="${id}"]`).click();
  const inspector = page.locator('[data-account-inspector] [data-profile-id]:not([hidden])');
  for (const fact of ['lifetime', 'peak', 'streak', 'task']) await expect(inspector.locator(`[data-account-fact="${fact}"]`)).toContainText('Not available');
});

test('the report has no horizontal page scroll at 360 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(tabs(page)).toBeVisible();
  const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-overview] *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1 && !node.parentElement!.closest('.sr-only')).map(node => `${node.tagName}.${node.className}`).slice(0, 10));
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), JSON.stringify(overflow)).toBe(true);
});

for (const theme of ['light', 'dark'] as const) {
  test(`the report has no accessibility violations in ${theme} theme`, async ({ page }) => {
    await open(page, theme);
    for (const name of scenes) {
      await openScene(page, name.toLowerCase());
      expect((await new AxeBuilder({ page }).include('[data-overview]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, name).toEqual([]);
    }
  });
}

test('Personal Replay interactive story steps across slides and hands off to Share without Axe violations', async ({ page }) => {
  await open(page, 'dark');
  await page.locator('[data-story-open]').click();
  const dialog = page.locator('.story-dialog[open]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Estimated API value');
  expect((await new AxeBuilder({ page }).include('.story-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog).toContainText('Your coding stack');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog).toContainText('Rhythm & peak output');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog.locator('.story-fingerprint')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog).toContainText('Ready to share your card');
  await dialog.getByRole('button', { name: 'Preview Wrapped card', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toBeVisible();
});
