import { expect, test, type Page } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { navigate, openScene } from './navigation';
import { fixClock } from './fixed-inputs';

// Synthetic renderer IPC only. The fixture of the stage, and one change: a day read whose date ends in 5 has tokens and no estimate.
async function open(page: Page) {
  await page.setViewportSize({ width: 1538, height: 938 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme: 'dark', failRanges: false });
  await page.addInitScript(() => {
    const tauri = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__;
    const inner = tauri.core.invoke;
    tauri.core.invoke = async (command, args) => {
      const read = await inner(command, args) as Record<string, unknown>;
      if (command !== 'load_local_usage' || typeof args.since !== 'string' || args.since !== args.until || !args.since.endsWith('5') || args.period !== 'day') return read;
      const none = (rows: unknown) => (rows as Record<string, unknown>[]).map(row => ({ ...row, estimatedValueUsdMicros: null }));
      return { ...read, tools: (read.tools as Record<string, unknown>[]).map(t => ({ ...t, estimatedValueUsdMicros: null, estimateComplete: false })), models: none(read.models), sessions: none(read.sessions) };
    };
  });
  await page.goto('/');
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
}
const measure = (page: Page) => page.getByRole('group', { name: 'Measure', exact: true });
const choose = async (page: Page, name: 'Tokens' | 'Estimated value') => { await measure(page).getByRole('button', { name, exact: true }).click(); await expect(measure(page).getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true'); };
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<{ buckets: { startDate: string; totalTokens: string }[] }> } } }).__TAURI__.core.invoke('load_local_usage', args), args);

test('the switch counts tokens or estimated value, and the days chart follows it', async ({ page }) => {
  await open(page);
  await expect(measure(page).getByRole('button')).toHaveText(['Tokens', 'Estimated value']);
  await openScene(page, 'days', 'Bars');
  const columns = page.locator('[data-local-overview] [data-local-column]');
  await expect(columns.last()).toHaveAttribute('aria-label', /[\d,]+ tokens$/);
  await expect(page.locator('[data-local-overview] .overview-axis').first()).not.toContainText('$');
  await choose(page, 'Estimated value');
  await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
  const priced = page.locator('[data-local-overview] [data-local-column][aria-label*="estimated value"]');
  await expect.poll(() => priced.count()).toBeGreaterThan(10);
  await expect(priced.first()).toHaveAttribute('aria-label', /: \$[\d,]+\.\d\d estimated value$/);
  await expect(page.locator('[data-local-overview] .overview-axis').nth(1)).toContainText('$');
  await expect(page.locator('[data-local-overview] [data-local-column]').first()).not.toHaveAttribute('aria-label', /tokens/);
  // The squares of the same days count in dollars too.
  await openScene(page, 'days', 'Squares');
  await expect(page.locator('.stage-caption')).toContainText('estimated value');
  await expect(page.locator('[data-stage="days"] table')).toContainText('$');
  await choose(page, 'Tokens');
  await expect(page.locator('.stage-caption')).toContainText('tokens');
});

test('a day with tokens and no estimate is not drawn as zero dollars', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' });
  const gap = [...new Set(usage.buckets.map(b => b.startDate))].sort().find(date => date.endsWith('5') && usage.buckets.some(b => b.startDate === date && BigInt(b.totalTokens) > 0n));
  expect(gap).toBeTruthy();
  await openScene(page, 'days', 'Bars');
  await choose(page, 'Estimated value');
  await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
  const column = page.locator(`[data-local-overview] [data-local-column="${gap}"]`);
  await expect(column).toHaveAttribute('aria-label', /: Not available$/);
  await expect(column).not.toHaveAttribute('aria-label', /\$0\.00/);
  await expect(page.locator(`[data-local-overview] [data-local-stack="${gap}"] rect`)).toHaveCount(0);
  await expect(page.locator('[data-local-overview]')).toContainText('Incomplete');
  // The squares view names the same day as not available and says that the numbers are incomplete.
  await openScene(page, 'days', 'Squares');
  await expect(page.locator('.stage-caption')).toContainText('Incomplete');
  await expect(page.locator('[data-stage="days"] table')).toContainText('Not available');
  await expect(page.locator('[data-stage="days"] table')).not.toContainText('$0.00');
});

test('the hour and token type pictures keep tokens and disable the estimated value', async ({ page }) => {
  await open(page);
  await choose(page, 'Estimated value');
  await openScene(page, 'clock');
  await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true })).toBeDisabled();
  await expect(measure(page).getByRole('button', { name: 'Tokens', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.stage-caption')).toContainText('tokens');
  await openScene(page, 'parts', 'Type');
  await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true })).toBeDisabled();
  await openScene(page, 'parts', 'Model');
  await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true })).toBeEnabled();
  await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.stage-caption')).toContainText('estimated value');
});

test('the choice stays after a visit to another page', async ({ page }) => {
  await open(page);
  await choose(page, 'Estimated value');
  await navigate(page, 'accounts');
  await navigate(page, 'overview');
  await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await openScene(page, 'total');
  await expect(page.locator('[data-stage-label="number"]')).toHaveAttribute('aria-label', /^\$[\d,]+\.\d\d estimated value$/);
});

test('every picture with prices draws in dollars without an error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await choose(page, 'Estimated value');
  for (const [scene, option] of [['total', undefined], ['parts', 'Model'], ['parts', 'Tool'], ['parts', 'Project'], ['parts', 'Weekday'], ['parts', 'Sunburst'], ['days', 'Squares'], ['days', 'Models'], ['map', 'Model'], ['map', 'Project'], ['map', 'Tool'], ['year', 'Squares'], ['year', 'Months'], ['sessions', 'Value'], ['sessions', 'Duration'], ['sessions', 'Timeline']] as const) {
    await openScene(page, scene, option);
    await expect(measure(page).getByRole('button', { name: 'Estimated value', exact: true }), `${scene} ${option ?? ''}`).toHaveAttribute('aria-pressed', 'true');
    const panel = page.locator('[data-stage-panel]');
    if (await panel.count()) await expect(panel.first()).not.toContainText('Tokens per');
    else await expect.poll(async () => Number(await page.locator('[data-stage]').first().getAttribute('data-stage-squares')), `${scene} ${option ?? ''}`).toBeGreaterThan(0);
  }
  // The size of a session follows the switch, and the separate Value choice is gone.
  await openScene(page, 'sessions', 'Timeline');
  await expect(page.locator('.stage-options').getByRole('button', { name: 'Value', exact: true })).toHaveCount(1);
  await choose(page, 'Tokens');
  await expect(page.locator('.stage-options').getByRole('button', { name: 'Value', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
