import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { levelAt, levelOf } from '../../desktop/src/cockpit/game';
import { mockIpc } from './explore-fixture';

// Synthetic renderer IPC only. The fixture answers every range from one set of daily rows, so a filter has one right answer.
type Call = { command: string; args: { since?: string; until?: string; days?: number; period?: string } };
type Usage = { startDate: string; endDate: string; tools: { tool: string; totalTokens: string }[]; models: { tool: string; model: string; totalTokens: string }[]; projects: { tool: string; project: string; totalTokens: string }[]; buckets: { startDate: string; tool: string; totalTokens: string }[] };
async function open(page: Page, { theme = 'dark', failRanges = false, width = 1538, motion = false }: { theme?: 'light' | 'dark'; failRanges?: boolean; width?: number; motion?: boolean } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: motion ? 'no-preference' : 'reduce' });
  await page.addInitScript(mockIpc, { theme, failRanges });
  await page.goto('/');
  await expect(page.locator(failRanges ? '[data-cockpit]' : '[data-cockpit-ready]')).toBeVisible({ timeout: 20_000 });
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { exploreCalls: Call[] }).exploreCalls);
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
const panel = (page: Page, id: string) => page.locator(`[data-cockpit-panel="${id}"]`);
const hero = async (page: Page) => BigInt((await panel(page, 'hero').locator('.ck-hero').getAttribute('aria-label'))!.replace(/[^\d]/g, ''));
const sum = (rows: { totalTokens: string }[]) => rows.reduce((total, row) => total + BigInt(row.totalTokens), 0n);
const brush = (page: Page) => page.locator('[data-cockpit-brush]');
const range = async (page: Page) => (await brush(page).getAttribute('data-cockpit-brush'))!.split(':') as [string, string];
const reset = (page: Page) => page.locator('[data-cockpit-reset]');

test('a drag on the timeline gives the exact total that Rust gives for the same days', async ({ page }) => {
  await open(page);
  const box = (await brush(page).boundingBox())!, y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * .5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .6, y, { steps: 4 });
  await page.mouse.move(box.x + box.width * .7, y, { steps: 4 });
  await page.mouse.up();
  const [since, until] = await range(page);
  expect(since < until).toBe(true);
  const usage = await read(page, { since, until, period: 'day' });
  await expect.poll(() => hero(page)).toBe(sum(usage.tools));
  // The report under the cockpit follows the same days.
  await expect(page.locator('[data-dot-number]')).toHaveAttribute('data-exact-value', String(sum(usage.tools)));
  await reset(page).click();
  await expect.poll(() => hero(page)).toBe(sum((await read(page, { days: 30, period: 'day' })).tools));
});

test('the timeline works from the keyboard', async ({ page }) => {
  await open(page);
  const [from, to] = await range(page);
  await brush(page).focus();
  await page.keyboard.press('Control+ArrowLeft');
  const back = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  expect(await range(page)).toEqual([back(from, 7), back(to, 7)]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await range(page)).toEqual([back(from, 7), back(to, 8)]);
  await page.keyboard.press('Escape');
  expect(await range(page)).toEqual([from, to]);
});

test('a model filters every panel, and a table that the logs do not split says so', async ({ page }) => {
  await open(page);
  const usage = await read(page, { days: 30, period: 'day' }), model = usage.models.find(m => m.model === 'gpt-6-astra')!;
  await page.locator('[data-cockpit-model="model:codex:gpt-6-astra"]').click();
  await expect.poll(() => hero(page)).toBe(BigInt(model.totalTokens));
  for (const id of ['types', 'projects', 'dots']) await expect(panel(page, id).locator('[data-mark]')).toHaveText('Not split');
  await expect(page.locator('[data-cockpit-tile="cache"]')).toContainText('Not available');
  // Two filters meet: the model on one weekday.
  await page.locator('[data-cockpit-weekday="2"]').click();
  const [since, until] = await range(page);
  let expected = 0n;
  for (let t = Date.parse(`${since}T00:00:00Z`); t <= Date.parse(`${until}T00:00:00Z`); t += 86_400_000) if (new Date(t).getUTCDay() === 3) { const date = new Date(t).toISOString().slice(0, 10); expected += sum((await read(page, { since: date, until: date, period: 'day' })).models.filter(m => m.model === 'gpt-6-astra')); }
  await expect.poll(() => hero(page)).toBe(expected);
  await page.locator('[data-cockpit-chip="model"]').click();
  await page.locator('[data-cockpit-chip="weekday"]').click();
  await expect.poll(() => hero(page)).toBe(sum(usage.tools));
});

test('a project filter counts that project and marks the models as not split', async ({ page }) => {
  await open(page);
  const [since, until] = await range(page);
  let expected = 0n;
  for (let t = Date.parse(`${since}T00:00:00Z`); t <= Date.parse(`${until}T00:00:00Z`); t += 86_400_000) { const date = new Date(t).toISOString().slice(0, 10); expected += sum((await read(page, { since: date, until: date, period: 'day' })).projects.filter(p => p.project === 'openusage')); }
  await page.locator('[data-cockpit-project="project:claude:openusage"]').click();
  await expect.poll(() => hero(page)).toBe(expected);
  await expect(panel(page, 'models').locator('[data-mark]')).toHaveText('Not split');
  await page.keyboard.press('Escape');
  await expect(reset(page)).toHaveCount(0);
});

test('the tool of the page and the tool of the duel are one filter', async ({ page }) => {
  await open(page);
  const claude = (await read(page, { days: 30, period: 'day' })).tools.find(t => t.tool === 'claude')!;
  await page.locator('[data-cockpit-duel="claude"]').click();
  await expect.poll(() => hero(page)).toBe(BigInt(claude.totalTokens));
  await expect(page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: 'Claude Code', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Tool', exact: true }).getByRole('button', { name: 'All tools', exact: true }).click();
  await expect(page.locator('[data-cockpit-duel="claude"]')).toHaveAttribute('aria-pressed', 'false');
});

test('each saved day and each week of hours is read once', async ({ page }) => {
  await open(page);
  const list = (await calls(page)).filter(call => call.command === 'load_local_usage' && call.args.since !== undefined).map(call => `${call.args.since}:${call.args.until}:${call.args.period}`);
  expect(new Set(list).size).toBe(list.length);
  const year = await read(page, { days: 365, period: 'day' });
  expect(list.filter(key => /^(\S+):\1:day$/.test(key)).length).toBe(new Set(year.buckets.map(b => b.startDate)).size);
});

test('failed day reads keep the exact saved total and never show a zero', async ({ page }) => {
  await open(page, { failRanges: true });
  expect(await hero(page)).toBe(sum((await read(page, { days: 30, period: 'day' })).tools));
  for (const id of ['models', 'types', 'projects', 'dots']) await expect(panel(page, id).locator('[data-mark]')).toHaveText('Incomplete');
  await expect(page.locator('[data-cockpit-tile="cache"]')).toContainText('Not available');
  await expect(page.locator('[data-cockpit-tile="sessions"]')).toContainText('Not available');
  await expect(panel(page, 'punch')).toContainText('Not available');
});

test('the board ranks your own days, and a place sets the days it ranks', async ({ page }) => {
  await open(page);
  const year = await read(page, { days: 365, period: 'day' }), days = new Map<string, bigint>();
  for (const b of year.buckets) days.set(b.startDate, (days.get(b.startDate) ?? 0n) + BigInt(b.totalTokens));
  const [best, most] = [...days].sort((a, b) => b[1] > a[1] ? 1 : -1)[0]!;
  await panel(page, 'board').locator('[data-rank="1"]').click();
  expect(await range(page)).toEqual([best, best]);
  expect(await hero(page)).toBe(most);
  for (const kind of ['Weeks', 'Months', 'Sessions']) { await panel(page, 'board').getByRole('button', { name: kind, exact: true }).click(); await expect(panel(page, 'board').locator('[data-rank="1"]')).toBeVisible(); }
});

test('Everyone asks the service only after its own button', async ({ page }) => {
  await open(page);
  await panel(page, 'board').getByRole('button', { name: 'Everyone', exact: true }).click();
  await expect(panel(page, 'board').locator('.ck-everyone')).toContainText('Self-reported');
  expect((await calls(page)).some(call => call.command.includes('leaderboard'))).toBe(false);
});

test('levels follow one exact rule', () => {
  expect(levelOf(0n).level).toBe(0);
  expect(levelOf(1_000_000n)).toMatchObject({ level: 30, tier: 'Flame', next: 'Blaze' });
  expect(levelOf(999_999n).level).toBe(29);
  expect(levelOf(10_000_000_000n).level).toBe(70);
  for (const level of [1, 17, 42, 88]) { expect(levelOf(levelAt(level)).level).toBe(level); expect(levelOf(levelAt(level) - 1n).level).toBe(level - 1); }
});

test('badges state what was counted, and a locked badge shows how far it is', async ({ page }) => {
  await open(page);
  const badges = page.locator('[data-cockpit-badge]');
  const won = await badges.evaluateAll(nodes => nodes.filter(node => node.hasAttribute('data-won')).length);
  await expect(panel(page, 'badges')).toContainText(`${won} of ${await badges.count()}`);
  const total = sum((await read(page, { days: 365, period: 'day' })).tools);
  await page.locator('[data-cockpit-badge="total11"]').click();
  const detail = page.locator('[data-detail-panel][open]');
  await expect(detail).toContainText(new Intl.NumberFormat('en-US').format(total));
  await expect(detail).toContainText('%');
});

test('a rough comparison names its rule', async ({ page }) => {
  await open(page);
  await page.locator('[data-cockpit-spin]').click();
  await panel(page, 'scale').locator('.ck-scale > button').click();
  await expect(page.locator('[data-detail-panel][open]')).toContainText('Rule of thumb');
});

test('the calendar filters one day, and Shift selects a range', async ({ page }) => {
  await open(page);
  const [, end] = await range(page), day = (n: number) => new Date(Date.parse(`${end}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  await page.locator(`[data-day="${day(40)}"]`).click();
  expect(await range(page)).toEqual([day(40), day(40)]);
  await page.locator(`[data-day="${day(20)}"]`).click({ modifiers: ['Shift'] });
  expect(await range(page)).toEqual([day(40), day(20)]);
});

test('Play sweeps the window through the year and stops on request', async ({ page }) => {
  await open(page);
  await page.locator('[data-cockpit-play]').click();
  await expect.poll(async () => (await range(page))[0]).not.toBe((await read(page, { days: 365, period: 'day' })).startDate);
  await page.locator('[data-cockpit-play]').click();
  const stopped = await range(page);
  await page.waitForTimeout(400);
  expect(await range(page)).toEqual(stopped);
});

test('a panel enlarges over the grid, and Escape shrinks it', async ({ page }) => {
  await open(page);
  const before = (await panel(page, 'ghost').boundingBox())!;
  await page.getByRole('button', { name: 'Enlarge Ghost race' }).click();
  expect((await panel(page, 'ghost').boundingBox())!.width).toBeGreaterThan(before.width * 2);
  await page.keyboard.press('Escape');
  await expect(panel(page, 'ghost')).not.toHaveAttribute('data-expanded', 'true');
});

for (const width of [1538, 1280, 695]) test(`every panel fits its cell at ${width} pixels`, async ({ page }) => {
  await open(page, { width });
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ck-panel')].filter(p => p.scrollHeight > p.clientHeight + 2 || p.scrollWidth > p.clientWidth + 2).map(p => p.dataset.cockpitPanel))).toEqual([]);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ck-tiles b')].filter(b => b.scrollHeight > b.clientHeight + 4).map(b => b.textContent))).toEqual([]);
  // A title row never cuts the start of a number.
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ck-aside')].filter(a => [...a.children].some(c => c.getBoundingClientRect().width > 0 && c.getBoundingClientRect().left < a.getBoundingClientRect().left - 1)).map(a => a.closest<HTMLElement>('.ck-panel')!.dataset.cockpitPanel))).toEqual([]);
  // A half tile still shows at least eight panels on its first screen, and a full window at least nine.
  await page.setViewportSize({ width, height: 958 });
  expect(await page.evaluate(() => [...document.querySelectorAll('.ck-panel')].filter(p => { const r = p.getBoundingClientRect(); return r.top + Math.min(60, r.height / 2) < innerHeight; }).length)).toBeGreaterThanOrEqual(width < 1000 ? 8 : 9);
});

for (const theme of ['light', 'dark'] as const) for (const width of [1538, 695, 360]) {
  test(`the cockpit has no accessibility violations or page scroll in ${theme} at ${width}`, async ({ page }) => {
    await open(page, { theme, width });
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
    expect((await new AxeBuilder({ page }).include('[data-cockpit]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map(v => ({ id: v.id, nodes: v.nodes.slice(0, 6).map(n => `${n.html.slice(0, 150)} ${n.any[0]?.message ?? ''}`) }))).toEqual([]);
  });
}
