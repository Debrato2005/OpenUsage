import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { localLogToolTints } from '../../desktop/src/local-tools';
import { mockIpc } from './explore-fixture';
import { lastKeys, places, watchBoard } from './board-watch';
import { choiceOf, openScene, shownDays } from './navigation';
import { fixClock } from './fixed-inputs';

// Synthetic renderer IPC only. The fixture answers every range from one set of daily model rows.
type Call = { command: string; args: { since?: string; until?: string; days?: number; period?: string } };
type Usage = { startDate: string; endDate: string; tools: { tool: string; totalTokens: string }[]; models: { tool: string; model: string; totalTokens: string; estimatedValueUsdMicros: string | null }[]; projects: { tool: string; project: string; totalTokens: string }[]; sessions: { tool: string; endUtc: string }[]; buckets: { startDate: string; tool: string; totalTokens: string }[]; hours: { totalTokens: string }[] };
async function open(page: Page, { theme = 'dark', failRanges = false, width = 1538, height = 938, reduced = true }: { theme?: 'light' | 'dark'; failRanges?: boolean; width?: number; height?: number; reduced?: boolean; clock?: boolean } = {}) {
  await page.setViewportSize({ width, height });
  if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  // Every test starts at the fixed instant. A test that checks for silence runs the page clock forward.
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme, failRanges });
  await page.goto('/');
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { exploreCalls: Call[] }).exploreCalls);
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
const total = (usage: Usage) => usage.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
const strip = (page: Page, cell: string) => page.locator(`[data-overview-strip="${cell}"]`);
const tokens = (page: Page) => strip(page, 'tokens').locator('[data-exact-value]');
const cells = (page: Page) => page.locator('[data-stage] table tbody td').allTextContents();
const value = (text: string) => /^[\d,]+$/.test(text) ? BigInt(text.replaceAll(',', '')) : 0n;
const opus = 'model:claude:claude-opus-5-5';
const exact = new Intl.NumberFormat('en-US');

test('all ten views fit a wide window, and the keyboard keeps the chosen view in sight at every width', async ({ page }) => {
  await open(page, { width: 1360, height: 840 });
  const views = page.getByRole('group', { name: 'Views', exact: true });
  const tabs = views.locator('[data-scene]');
  await expect(tabs).toHaveCount(10);
  await page.evaluate(() => document.fonts.ready);
  await tabs.first().focus();
  for (const width of [1360, 1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    // A phone scrolls the views inside their own bar (SC-061).
    if (width > 390) await expect.poll(() => views.evaluate(node => {
      const box = node.getBoundingClientRect();
      return [...node.querySelectorAll('button')].filter(tab => {
        const rect = tab.getBoundingClientRect();
        return rect.left < Math.max(0, box.left) || rect.right > Math.min(innerWidth, box.right);
      }).map(tab => tab.textContent);
    }), { message: `Clipped views at ${width}px` }).toEqual([]);
    for (const key of ['0', '1']) {
      await page.keyboard.press(key);
      const active = key === '0' ? tabs.last() : tabs.first();
      await expect(active).toHaveAttribute('aria-pressed', 'true');
      await expect(active).toBeFocused();
      await expect(active).toHaveCSS('outline-style', 'solid');
      await expect(active).toBeInViewport({ ratio: 1 });
    }
  }
});

test('each squares view names its exact values beside the canvas', async ({ page }) => {
  await open(page);
  await watchBoard(page);
  const usage = await read(page, { days: 30, period: 'day' }), all = total(usage);
  for (const [scene, option] of [['total', undefined], ['parts', 'Model'], ['parts', 'Type'], ['days', 'Squares'], ['map', 'Model'], ['map', 'Project'], ['map', 'Tool']] as const) {
    await openScene(page, scene, option);
    await expect.poll(async () => (await cells(page)).reduce((sum, text) => sum + value(text), 0n), { message: `${scene} ${option ?? ''}` }).toBe(all);
    // Total writes 6.9B in keys, and those four Prototype 4 characters have 54 (SC-061). Every other picture counts tokens.
    if (scene === 'total') await expect(page.locator('[data-stage]')).toHaveAttribute('data-stage-squares', '54');
    else expect(Number(await page.locator('[data-stage]').getAttribute('data-stage-squares')), `${scene} ${option ?? ''}`).toBeGreaterThan(100);
  }
  // A day with no saved usage is Not available, never zero.
  await openScene(page, 'days');
  await expect(page.locator('[data-stage="days"] table')).toContainText('Not available');
  // Every day of the year has one place, with or without usage.
  await openScene(page, 'year');
  await expect.poll(() => places(page)).toBe(365);
  await openScene(page, 'left');
  await expect.poll(() => places(page)).toBe(400);
  expect(await cells(page)).toEqual(['62%', '41%', '8%', '77%']);
});

test('the hours come from the tools that report them, and a silent tool is not zero', async ({ page }) => {
  await open(page);
  await openScene(page, 'clock');
  await expect(page.locator('.stage-caption')).toContainText('Codex: Not available');
  await expect(page.locator('[data-stage="clock"] table tbody tr')).toHaveCount(24);
  const clock = (await cells(page)).reduce((sum, text) => sum + value(text), 0n);
  await openScene(page, 'week');
  // The weekday rows and the hour rows hold the same tokens.
  expect((await cells(page)).reduce((sum, text) => sum + value(text), 0n)).toBe(clock);
  // The stage reads hours in weeks, and only for a view that shows them.
  const hourly = (await calls(page)).filter(call => call.command === 'load_local_usage' && call.args.period === 'hour');
  expect(hourly.length).toBeGreaterThan(0);
  expect(hourly.length).toBeLessThanOrEqual(7);
});

test('the stage reads nothing more until a view needs it', async ({ page }) => {
  await open(page, { clock: true });
  await page.clock.runFor(400);
  const single = async () => (await calls(page)).filter(call => call.command === 'load_local_usage' && call.args.since !== undefined && call.args.since === call.args.until).map(call => call.args.since!);
  expect(await single()).toEqual([]);
  await openScene(page, 'days');
  await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
  const first = await single();
  expect(first.length).toBeGreaterThan(20);
  expect(new Set(first).size).toBe(first.length);
  await openScene(page, 'parts');
  await openScene(page, 'days');
  await page.clock.runFor(300);
  expect(await single()).toEqual(first);
});

test('a pinned model filters the squares and the numbers with exact values', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' }), model = usage.models.find(m => m.model === 'claude-opus-5-5')!;
  await page.locator(`[data-side-row="${opus}"]`).click();
  await expect(page.locator('[data-entity-dock]')).toHaveAttribute('data-entity-dock', opus);
  await expect(tokens(page)).toHaveAttribute('data-exact-value', model.totalTokens);
  await expect(strip(page, 'value').locator('[data-exact-value]')).toHaveAttribute('data-exact-value', model.estimatedValueUsdMicros!);
  // The logs do not split a model by token type, so cache reads are unknown and not zero.
  await expect(strip(page, 'cache')).toContainText('Not available');
  await openScene(page, 'days');
  expect((await cells(page)).reduce((sum, text) => sum + value(text), 0n)).toBe(BigInt(model.totalTokens));
  await openScene(page, 'parts', 'Type');
  await expect(page.locator('[data-stage-label]').first()).toContainText('Token type not available');
  await openScene(page, 'parts', 'Project');
  await expect(page.locator('[data-stage-label]').first()).toContainText('Project not available');
  // The list keeps the other models, and Escape lets the page go.
  await expect(page.locator('[data-side="models"] [data-side-row]')).toHaveCount(7);
  await page.keyboard.press('Escape');
  await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(usage)));
});

test('a pinned project counts its own tokens and its own sessions', async ({ page }) => {
  await open(page);
  const key = 'project:claude:openusage';
  await page.locator(`[data-side-row="${key}"]`).click();
  await expect(page.locator('[data-entity-dock]')).toHaveAttribute('data-entity-dock', key);
  const usage = await read(page, { days: 30, period: 'day' });
  let sum = 0n; for (const date of new Set(usage.buckets.map(b => b.startDate))) sum += BigInt((await read(page, { since: date, until: date, period: 'day' })).projects.find(p => p.project === 'openusage')?.totalTokens ?? 0);
  await expect(tokens(page)).toHaveAttribute('data-exact-value', String(sum));
  await openScene(page, 'parts', 'Model');
  await expect(page.locator('[data-stage-label]').first()).toContainText('Model not available');
});

test('the year strip selects days, and every number follows with exact Rust totals', async ({ page }) => {
  await open(page);
  const field = shownDays(page), box = (await field.boundingBox())!, start = (await field.getAttribute('data-year-strip'))!;
  await page.mouse.move(box.x + box.width * .3, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .5, box.y + 20, { steps: 12 });
  await page.mouse.up();
  // The strip joins pointer moves to one change for each frame.
  const range = async () => (await field.getAttribute('data-year-strip'))!.split(':') as [string, string];
  await expect(field).not.toHaveAttribute('data-year-strip', start);
  await expect.poll(async () => { const [a, b] = await range(); return a < b; }).toBe(true);
  const [since, until] = await range();
  const usage = await read(page, { since, until, period: 'day' });
  await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(usage)));
  await expect(page.locator('[data-stage-label="number"]')).toHaveAttribute('data-exact-value', String(total(usage)));
  await page.keyboard.press('Escape');
  await expect(field).toHaveAttribute('data-year-strip', start);
  await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(await read(page, { days: 30, period: 'day' }))));
});

test('a click on a day of the year selects it, and Escape goes back', async ({ page }) => {
  await open(page);
  const start = (await shownDays(page).getAttribute('data-year-strip'))!;
  await watchBoard(page);
  await openScene(page, 'year');
  // The top day of the last column.
  const days = (await lastKeys(page)).filter(day => !!day).filter(day => day.hit !== undefined && !day.hollow);
  const right = Math.max(...days.map(day => day.x)), day = days.filter(item => item.x > right - 1).sort((a, b) => a.y - b.y)[0]!, canvas = (await page.locator('[data-stage] canvas[role=img]').boundingBox())!;
  const point = { x: canvas.x + day.x, y: canvas.y + day.y };
  await page.mouse.move(point.x, point.y);
  await expect(page.locator('[data-viz-tooltip]')).toContainText('Tokens');
  await page.mouse.click(point.x, point.y);
  await expect(shownDays(page)).toHaveAttribute('data-year-strip', /^(\S+):\1$/);
  await page.keyboard.press('Escape');
  await expect(shownDays(page)).toHaveAttribute('data-year-strip', start);
});

test('a number on the stage opens its detail panel', async ({ page }) => {
  await open(page);
  await openScene(page, 'left');
  await page.locator('[data-stage-label^="v:window:"]').first().click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText('62%, derived from 38% used');
  await page.keyboard.press('Escape');
  await openScene(page, 'days');
  const usage = await read(page, { days: 30, period: 'day' }), perDay = new Map<string, bigint>();
  for (const b of usage.buckets) perDay.set(b.startDate, (perDay.get(b.startDate) ?? 0n) + BigInt(b.totalTokens));
  const peak = [...perDay.values()].reduce((m, v) => v > m ? v : m, 0n);
  await page.locator('[data-stage-label="peak"]').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText(exact.format(peak));
});

test('a failed day read keeps the exact totals and marks what is missing', async ({ page }) => {
  await open(page, { failRanges: true });
  const usage = await read(page, { days: 30, period: 'day' });
  await openScene(page, 'days');
  await expect.poll(async () => (await cells(page)).reduce((sum, text) => sum + value(text), 0n)).toBe(total(usage));
  await openScene(page, 'clock');
  await expect(page.locator('.stage-caption')).toContainText('Not available');
  await page.locator(`[data-side-row="${opus}"]`).click();
  // The model cannot be split from the totals, so the numbers stay whole and the model is only highlighted.
  await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(usage)));
});

test('the squares rest after a change, and a hidden animation frame loop stops', async ({ page }) => {
  await open(page, { reduced: false, clock: true });
  await page.evaluate(() => { const w = window as unknown as { frames: number }; w.frames = 0; const g = CanvasRenderingContext2D.prototype, clear = g.clearRect; g.clearRect = function (...args) { if (this.canvas.closest('[data-stage]')) w.frames++; return clear.apply(this, args); }; });
  const frames = () => page.evaluate(() => (window as unknown as { frames: number }).frames);
  await openScene(page, 'parts');
  await expect.poll(frames).toBeGreaterThan(5);
  await page.clock.runFor(2500);
  const rest = await frames();
  await page.clock.runFor(500);
  expect(await frames()).toBe(rest);
  // The map rests as the other views do.
  await openScene(page, 'map');
  await page.mouse.move(1, 1);
  await page.clock.runFor(2500);
  const still = await frames();
  await page.clock.runFor(500);
  expect(await frames()).toBe(still);
});

test('a pinned model and the dock have no accessibility violations', async ({ page }) => {
  await open(page);
  await page.locator(`[data-side-row="${opus}"]`).click();
  await expect(page.locator('[data-entity-dock]')).toBeVisible();
  for (const include of ['[data-entity-dock]', '[data-scene-bar]', '.deck-stats', '[data-stage]']) expect((await new AxeBuilder({ page }).include(include).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, include).toEqual([]);
});

test('a click on a square of the map pins its row, and a hover names the row and the column', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Model');
  const box = (await page.locator('[data-stage]').boundingBox())!, row = (await page.locator(`[data-stage-label="model:${opus}"]`).boundingBox())!, tip = page.locator('[data-viz-tooltip]');
  for (let i = 0; i < 80 && !(await tip.isVisible()); i++) await page.mouse.move(box.x + box.width * (.22 + i * .003), row.y + row.height / 2 + (i % 5) * 4 - 8);
  await expect(tip).toContainText(/claude-opus-5-5, (Mon|Tue)/);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('[data-entity-dock]')).toHaveAttribute('data-entity-dock', opus);
});

test('the map splits its rows by weekday, week or month, and each split holds every token', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Tool');
  const columns = page.getByRole('group', { name: 'Columns', exact: true }), all = total(await read(page, { days: 30, period: 'day' }));
  const heads = () => page.locator('[data-stage-label^="c:"]').allTextContents();
  for (const name of ['Weekday', 'Week', 'Month']) {
    await (await choiceOf(columns, 'columns', name)).click();
    await expect.poll(async () => (await cells(page)).reduce((sum, text) => sum + value(text), 0n), { message: name }).toBe(all);
  }
  await (await choiceOf(columns, 'columns', 'Week')).click();
  expect((await heads()).length).toBe(5);
  // A year has too many weeks for columns of squares.
  await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '1 year', exact: true }).click();
  await expect(columns.getByRole('button', { name: /^Weeks?$/ })).toHaveCount(0);
  await expect(columns.getByRole('button', { name: /^Weekdays?$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await heads()).join()).toBe('Mon,Tue,Wed,Thu,Fri,Sat,Sun');
});

test('tokens that name no project have their own row, so the map loses nothing', async ({ page }) => {
  await open(page);
  await openScene(page, 'map', 'Project');
  await expect(page.locator('[data-stage-label="project:unit:unknown:codex"]')).toContainText('Project not available');
  await expect(page.locator('button[data-stage-label="project:unit:unknown:codex"]')).toHaveCount(0);
});


test('the charts give each tool its own colour', async ({ page }) => {
  await open(page);
  const palette = await page.evaluate(slots => {
    const sample = document.createElement('i');
    document.body.append(sample);
    const colours = slots.map(slot => {
      sample.dataset.tint = String(slot);
      return getComputedStyle(sample).getPropertyValue('--tint').trim();
    });
    sample.remove();
    return colours;
  }, [localLogToolTints.claude, localLogToolTints.codex, localLogToolTints.gemini]);
  expect(palette.every(Boolean), palette.join()).toBe(true);
  expect(new Set(palette).size, palette.join()).toBe(palette.length);
});
