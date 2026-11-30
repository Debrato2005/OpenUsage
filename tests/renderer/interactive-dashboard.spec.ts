import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { localUsage } from './local-usage-fixture';
import { openCards, openScene } from './navigation';

// Synthetic renderer IPC only: one connected account with a saved quota, and saved local usage.
const catalog = JSON.parse(readFileSync(new URL('../../crates/openusage-locallogs/sources/tools.json', import.meta.url), 'utf8')) as Record<string, { tint: number; providerConnection?: string }>;
const codexTint = String(Object.values(catalog).find(tool => tool.providerConnection === 'codex')!.tint);
const exact = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const id = '22222222-2222-4222-8222-222222222222';

async function open(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript(({ id, month, week, theme }) => {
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
        return (args.days === 7 ? week : month) as T;
      }
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { id, month: localUsage(30), week: { ...localUsage(7), busiestDay: { date: '2026-11-07', totalTokens: '6912345' } }, theme });
  await page.goto('/');
  await expect(page.locator('[data-scene="total"]')).toBeVisible();
}
const strip = (page: Page, cell: string) => page.locator(`[data-overview-strip="${cell}"]`);
const total = (usage: ReturnType<typeof localUsage>) => usage.tools.reduce((sum, tool) => sum + BigInt(tool.totalTokens), 0n);

test('hovering a daily column shows that day with its exact total', async ({ page }) => {
  await open(page);
  await openScene(page, 'days', 'Bars');
  const date = '2026-11-07';
  const day = localUsage(30).buckets.filter(bucket => bucket.startDate === date).reduce((sum, bucket) => sum + BigInt(bucket.totalTokens), 0n);
  await page.locator(`[data-local-overview] [data-local-column="${date}"]`).hover();
  const tooltip = page.locator('[data-viz-tooltip]');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('Sat, Nov 7, 2026');
  await expect(tooltip).toContainText(`Total${exact.format(day)}`);
  // Arrow keys move the focus and the tooltip to the next column.
  await page.locator(`[data-local-overview] [data-local-column="${date}"]`).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-local-overview] [data-local-column="2026-11-08"]')).toBeFocused();
  await expect(tooltip).toContainText('Sun, Nov 8, 2026');
});

test('choosing one tool sets Tokens used to that tool\'s exact total', async ({ page }) => {
  await open(page);
  const usage = localUsage(30);
  await expect(strip(page, 'tokens').locator('[data-exact-value]')).toHaveAttribute('data-exact-value', String(total(usage)));
  await page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: 'Codex', exact: true }).click();
  const codex = usage.tools.find(tool => tool.tool === 'codex')!.totalTokens;
  await expect(strip(page, 'tokens').locator('[data-exact-value]')).toHaveAttribute('data-exact-value', codex);
  await strip(page, 'tokens').getByRole('button').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(`Exact value${exact.format(BigInt(codex))}`);
  await page.keyboard.press('Escape');
  await openCards(page);
  // The account card stays usable but steps back only when its tool is out of scope.
  await expect(page.locator(`[data-overview-account-card="${id}"]`)).not.toHaveAttribute('data-out-of-scope');
  await page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: 'Claude Code', exact: true }).click();
  await expect(page.locator(`[data-overview-account-card="${id}"]`)).toHaveAttribute('data-out-of-scope', 'true');
});

// Parts groups the squares of the selection. The table beside the canvas carries the exact values.
test('Parts regroups by project and keeps every square', async ({ page }) => {
  await open(page);
  await openScene(page, 'parts', 'Model');
  const stage = page.locator('[data-stage="parts"]'), count = await stage.getAttribute('data-stage-squares');
  await expect(stage.locator('[data-stage-label="model:model:codex:gpt-5-codex"]')).toBeVisible();
  await openScene(page, 'parts', 'Project');
  await expect(stage.locator('[data-stage-label="model:model:codex:gpt-5-codex"]')).toHaveCount(0);
  await expect(stage.locator('[data-stage-label="project:project:claude:-home-dev-alpha"]')).toBeVisible();
  await expect(stage.locator('[data-stage-label="project:project:claude:"]')).toContainText('Claude Code, no project');
  await expect(stage).toHaveAttribute('data-stage-squares', count!);
});

test('the project list leaves out the start that every name shares, and the title keeps the full name', async ({ page }) => {
  await open(page);
  const row = page.locator('[data-side-row="project:claude:-home-dev-alpha"]');
  await expect(row.locator('bdi')).toHaveText('alpha');
  await expect(row).toHaveAttribute('title', '-home-dev-alpha: 3,400,000 tokens');
});

test('with reduced motion the stat strip shows the final value at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const week = total(localUsage(7));
  await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '7 days', exact: true }).click();
  const value = strip(page, 'tokens').locator('[data-exact-value]');
  await expect(value).toHaveAttribute('data-exact-value', String(week));
  // The same frame that carries the new exact value already shows its final text.
  expect(await value.textContent()).toBe(compact.format(week));
});

test('the account card and its avatar use the tint of the Codex tool', async ({ page }) => {
  await open(page);
  await openScene(page, 'days', 'Bars');
  const background = await page.locator('[data-local-overview] [data-local-tool="codex"]').evaluate(node => getComputedStyle(node).backgroundColor);
  await openCards(page);
  const card = page.locator(`[data-overview-account-card="${id}"]`);
  await expect(card).toHaveAttribute('data-tint', codexTint);
  await expect(card.locator('.overview-avatar')).toHaveAttribute('data-tint', codexTint);
  expect(await card.evaluate(node => getComputedStyle(node).backgroundColor)).toBe(background);
});

for (const theme of ['light', 'dark'] as const) {
  test(`the new Overview has no accessibility violations in ${theme} theme`, async ({ page }) => {
    await open(page, theme);
    await expect(page.locator('[data-stage="total"]')).toBeVisible();
    await expect(strip(page, 'left')).toContainText('75%');
    // Axe checks the settled colours, so the stage labels finish their fade first.
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null))));
    expect((await new AxeBuilder({ page }).include('[data-overview]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  });
}

test('the new Overview has no horizontal page scroll at 360 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
  const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-overview] *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1 && !node.parentElement!.closest('.sr-only')).map(node => `${node.tagName}.${node.className}`).slice(0, 10));
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1), JSON.stringify(overflow)).toBe(true);
});
