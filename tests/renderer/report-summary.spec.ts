import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { localUsage } from './local-usage-fixture';

// Synthetic renderer IPC only: one connected account with a saved quota, and saved local usage.
const exact = new Intl.NumberFormat('en-US');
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
  await expect(page.locator('[data-local-overview] [data-local-bars]')).toBeVisible();
}
const strip = (page: Page, cell: string) => page.locator(`[data-overview-strip="${cell}"]`);
const usage = localUsage(30);
const total = usage.tools.reduce((sum, tool) => sum + BigInt(tool.totalTokens), 0n);

test('the stat grid shows eight cells and the exact cache read share', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-overview-strip-group] [data-overview-strip]')).toHaveCount(8);
  for (const cell of ['tokens', 'value', 'model', 'days', 'streak', 'busiest', 'cache', 'left']) await expect(strip(page, cell)).toHaveCount(1);
  const reads = usage.tools.reduce((sum, tool) => sum + BigInt(tool.cacheReadTokens), 0n);
  const tenths = (reads * 2000n + total) / (2n * total);
  await expect(strip(page, 'cache').locator('.overview-strip-value')).toHaveText(`${tenths / 10n}.${tenths % 10n}%`);
  await expect(strip(page, 'cache').locator('[data-exact-value]')).toHaveAttribute('data-exact-value', String(reads));
  await strip(page, 'cache').getByRole('button').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(`Cache reads${exact.format(reads)}`);
  await page.keyboard.press('Escape');
  const top = [...usage.models].sort((a, b) => BigInt(b.totalTokens) > BigInt(a.totalTokens) ? 1 : -1)[0]!;
  await expect(strip(page, 'model')).toContainText(top.model);
});

test('the unit matrix keeps every square when the grouping changes', async ({ page }) => {
  await open(page);
  const matrix = page.locator('[data-unit-matrix]');
  const squares = matrix.locator('[data-unit-square]');
  await expect(squares.first()).toBeVisible();
  const ids = async () => (await squares.evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.unitSquare!))).sort();
  const first = await ids();
  expect(first.length).toBeGreaterThan(0);
  expect(first.length).toBeLessThanOrEqual(400);
  const group = matrix.getByRole('group', { name: 'Group by', exact: true });
  for (const mode of ['Tool', 'Model', 'Project', 'Weekday', 'All']) {
    await group.getByRole('button', { name: mode, exact: true }).click();
    await expect(matrix).toHaveAttribute('data-unit-matrix', mode.toLowerCase());
    expect(await ids()).toEqual(first);
  }
  // A model too small for one square has no label of its own. It joins Other and stays in the table.
  await group.getByRole('button', { name: 'Model', exact: true }).click();
  await expect(matrix.locator('[data-unit-group="model:claude:totally-unknown-model-x"]')).toHaveCount(0);
  await expect(matrix.locator('.sr-only')).toContainText('totally-unknown-model-x');
  await group.getByRole('button', { name: 'Tool', exact: true }).click();
  await expect(matrix.locator('[data-unit-group]')).toHaveCount(2);
  await expect(matrix.locator('[data-unit-group="tool:claude"]')).toContainText('Claude Code');
  await expect(matrix.locator('[data-unit-group="tool:codex"]')).toContainText('Codex');
  await matrix.locator('[data-unit-group="tool:codex"]').click();
  const codex = usage.tools.find(tool => tool.tool === 'codex')!.totalTokens;
  await expect(page.locator('[data-detail-panel][open]')).toContainText(`Tokens${exact.format(BigInt(codex))}`);
});

test('the token type waffle has 100 squares for all tools and for one tool', async ({ page }) => {
  await open(page);
  const waffle = page.locator('[data-token-types]');
  await expect(waffle.locator('[data-token-square]')).toHaveCount(100);
  await waffle.getByRole('group', { name: 'Token types for', exact: true }).getByRole('button', { name: 'Codex', exact: true }).click();
  await expect(waffle).toHaveAttribute('data-token-types', 'codex');
  await expect(waffle.locator('[data-token-square]')).toHaveCount(100);
  await expect(waffle.locator('[data-token-types-lead]')).toHaveAttribute('data-token-types-lead', 'cacheRead');
});

test('the dot-matrix number names the exact total', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-dot-number]').getByRole('img')).toHaveAttribute('aria-label', `${exact.format(total)} tokens`);
});

for (const theme of ['light', 'dark'] as const) {
  test(`the report summary has no accessibility violations in ${theme} theme`, async ({ page }) => {
    await open(page, theme);
    await expect(page.locator('[data-unit-square]').first()).toBeVisible();
    await expect(page.locator('[data-token-square]')).toHaveCount(100);
    // Fades end before the contrast check, so it reads the final colours.
    await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
    expect((await new AxeBuilder({ page }).include('[data-overview]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  });
}
