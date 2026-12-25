import { expect, test, type Page } from '@playwright/test';
import { lastKeys, paints, watchBoard } from './board-watch';
import { accountIds, openMachine } from './machine-fixture';
import { navigate, openAccount, openScene } from './navigation';

// Repairs after Slice 10b: models without a price, presentation mode after a failed read, and long ranges in a narrow Days.
// Synthetic IPC only.
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Tauri = { __TAURI__: { core: { invoke: Invoke } } };
type Model = { tool: string; model: string; totalTokens: string; estimatedValueUsdMicros: string | null };
type Usage = { models: Model[]; tools: { estimatedValueUsdMicros: string | null; totalTokens: string }[]; startDate: string };
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as Tauri).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
const exact = (text: string) => /^[\d,]+$/.test(text) ? BigInt(text.replaceAll(',', '')) : 0n;
test.use({ actionTimeout: 5000 });

test.describe('A model without a price in Models over time (OU-STATE-002, OU-COST-001, AT-115)', () => {
  const luna = 'gpt-5.6-luna', haiku = 'claude-haiku-5-5', sol = 'gpt-6.1-sol', bare = '2026-12-15';
  const river = (page: Page) => page.locator('[data-model-river]');
  const ranked = (page: Page, name: string) => river(page).locator('[data-model-rank]').filter({ has: page.getByText(name, { exact: true }) });
  const show = async (page: Page, mode: 'Bars' | 'Share' | 'River' | 'Race') => {
    await river(page).getByRole('group', { name: 'Chart' }).getByRole('button', { name: mode, exact: true }).click();
    await expect(page.locator(`[data-model-river="${mode.toLowerCase()}"]`)).toBeVisible();
  };
  const nothing = /\$0(\.0+)?(?![\d.])|(^|\s)0(\.0+)?%/;

  /** Models of `unpriced` have no price. Models of `free` have a measured value of zero. On the day `bare` no model has a price. */
  async function open(page: Page, { unpriced = [], free = [], none = false }: { unpriced?: string[]; free?: string[]; none?: boolean }) {
    await openMachine(page, { width: 1280 });
    await page.addInitScript(({ unpriced, free, none, bare }) => {
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
      core.invoke = async (command, args = {}) => {
        const reply = await inner(command, args);
        if (command !== 'load_local_usage') return reply;
        const usage = reply as Usage, empty = none && args.since === bare && args.until === bare;
        const models = usage.models.map(m => ({ ...m, estimatedValueUsdMicros: empty || unpriced.includes(m.model) ? null : free.includes(m.model) ? '0' : m.estimatedValueUsdMicros ?? '1000000' }));
        return { ...usage, models, tools: usage.tools.map(t => ({ ...t, ...(empty && { estimatedValueUsdMicros: null, estimateComplete: false }) })) };
      };
    }, { unpriced, free, none, bare });
    await page.reload();
    await openScene(page, 'days', 'Models');
    await page.getByRole('group', { name: 'Measure', exact: true }).getByRole('button', { name: 'Estimated value', exact: true }).click();
    await expect(river(page).getByRole('heading')).toContainText('Estimated value by model');
    await expect(river(page).locator('[data-model-rank]').first()).toBeVisible();
  }

  test('a model that never has a price is Not available in the ranks of every picture, and keeps its place in Tokens', async ({ page }) => {
    await open(page, { unpriced: [luna], free: [sol] });
    for (const mode of ['Bars', 'Share', 'River', 'Race'] as const) {
      await show(page, mode);
      await expect(ranked(page, luna).locator('b'), mode).toHaveText('Not available');
      expect(await ranked(page, luna).innerText(), mode).not.toMatch(nothing);
      // A measured zero is a value. It stays a zero.
      await expect(ranked(page, sol).locator('b'), mode).toHaveText('$0.00');
      await expect(ranked(page, 'claude-opus-5-5').locator('b'), mode).toHaveText(/^\$[\d,.]*[1-9]/);
    }
    await expect(river(page).getByRole('heading')).toContainText('Incomplete');
    // Every day that used the model says so in the table, and none of them is a zero.
    const heads = await river(page).locator('table thead th').allTextContents();
    const cells = await river(page).locator(`table tbody tr td:nth-child(${heads.indexOf(luna) + 1})`).allTextContents();
    const { startDate } = await read(page, { days: 30, period: 'day' });
    expect(cells).toHaveLength(30);
    const used: string[] = [];
    for (const [i, cell] of cells.entries()) {
      const date = new Date(Date.parse(startDate + 'T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
      if ((await read(page, { since: date, until: date, period: 'day' })).models.some(m => m.model === luna)) used.push(cell);
    }
    expect(used.length).toBeGreaterThan(10);
    expect(new Set(used)).toEqual(new Set(['Not available']));
    await page.getByRole('group', { name: 'Measure', exact: true }).getByRole('button', { name: 'Tokens', exact: true }).click();
    await expect(ranked(page, luna).locator('b')).toHaveText(/^[\d.,]*[1-9][\d.,]*[KMB]?$/);
    await expect(river(page).getByRole('heading')).not.toContainText('Incomplete');
  });

  test('the replay never gives that model an amount, at the first, a middle and the last day', async ({ page }) => {
    await open(page, { unpriced: [luna], free: [sol] });
    await show(page, 'Race');
    const row = river(page).locator(`[data-race-row="model:codex:${luna}"]`), zero = river(page).locator(`[data-race-row="model:codex:${sol}"]`);
    const place = river(page).getByRole('slider', { name: 'Replay position' });
    const last = Number(await place.getAttribute('max'));
    expect(last).toBeGreaterThan(20);
    for (const at of [last, Math.floor(last / 2), 0]) {
      await place.fill(String(at));
      await expect(place).toHaveValue(String(at));
      await expect(row.locator('b'), `day ${at}`).toHaveText('Not available');
      await expect(zero.locator('b'), `day ${at}`).toHaveText('$0.00');
    }
  });

  test('Other is Not available when none of its models has a price, and the chart says Incomplete', async ({ page }) => {
    // Haiku is the fourth model of Claude Code, so only Other holds it.
    await open(page, { unpriced: [haiku] });
    await expect(ranked(page, haiku)).toHaveCount(0);
    for (const mode of ['Bars', 'Race'] as const) {
      await show(page, mode);
      await expect(ranked(page, 'Other').locator('b'), mode).toHaveText('Not available');
    }
    await expect(river(page).locator('[data-race-row="unit:other:models"] b')).toHaveText('Not available');
    await expect(river(page).getByRole('heading')).toContainText('Incomplete');
  });

  test('a day without any price has no amount on its key, in its tip or in its details', async ({ page }) => {
    await open(page, { none: true });
    const usage = await read(page, { since: bare, until: bare, period: 'day' });
    expect(usage.models.length).toBeGreaterThan(2);
    expect(usage.models.every(m => m.estimatedValueUsdMicros === null)).toBe(true);
    for (const mode of ['Bars', 'Share', 'River'] as const) {
      await show(page, mode);
      const key = river(page).getByRole('group', { name: 'Models over time' }).getByRole('button', { name: /Dec 15, 2026/ });
      await expect(key, mode).toHaveAccessibleName(/: Not available$/);
      await key.focus();
      const tip = page.getByRole('tooltip').or(page.locator('.viz-tooltip')).filter({ hasText: 'Total' });
      await expect(tip, mode).toContainText('Not available');
      expect(await tip.innerText(), mode).not.toMatch(nothing);
      await key.press('Enter');
      const panel = page.locator('[data-detail-panel][open]');
      await expect(panel.locator('dt', { hasText: /^Total$/ }).locator('xpath=following-sibling::dd[1]'), mode).toHaveText('Not available');
      expect(await panel.innerText(), mode).not.toMatch(nothing);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }
  });
});

test.describe('Presentation mode after a failed first read (OU-PROJ-003, SC-067 item 6)', () => {
  const email = 'owner@example.invalid', project = 'folio-site';
  type Watch = Window & { hidden: { fail: number; asked: number; seen: string[] } };

  /** The saved mode is `on`. The first `fail` reads of it are refused. Each frame looks for a private name on the page. */
  async function open(page: Page, { on, fail }: { on: boolean; fail: number }) {
    await openMachine(page);
    await page.addInitScript(({ on, fail, email, project }) => {
      const state = (window as unknown as Watch).hidden = { fail, asked: 0, seen: [] as string[] };
      const core = (window as unknown as Tauri).__TAURI__.core, inner = core.invoke;
      core.invoke = async (command, args = {}) => {
        if (command === 'load_surfaces') {
          state.asked += 1;
          if (state.fail-- > 0) throw 'unavailable';
          return { presentationMode: on, surfaces: [], summary: null };
        }
        const reply = await inner(command, args);
        if (command !== 'list_profiles') return reply;
        const view = reply as { profiles: { label: string }[] };
        return { ...view, profiles: view.profiles.map((profile, i) => i ? profile : { ...profile, label: email }) };
      };
      const look = () => {
        if (document.body) {
          const named = [...document.querySelectorAll('[aria-label],[title]')].map(node => `${node.getAttribute('aria-label')} ${node.getAttribute('title')}`).join(' ');
          for (const name of [email, project]) if (!state.seen.includes(name) && `${document.body.textContent} ${named}`.includes(name)) state.seen.push(name);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, { on, fail, email, project });
    await page.reload();
    await expect(page.locator('[data-overview-strip="tokens"] [data-exact-value]')).toHaveAttribute('data-exact-value', /[1-9]/);
  }
  const seen = (page: Page) => page.evaluate(() => (window as unknown as Watch).hidden.seen);
  const projects = (page: Page) => page.locator('[data-side="projects"]');
  /** The names that the page holds now, on the open view and on the views behind it. */
  const held = (page: Page) => page.evaluate(names => {
    const text = document.body.textContent + [...document.querySelectorAll('[aria-label],[title]')].map(node => `${node.getAttribute('aria-label')} ${node.getAttribute('title')}`).join(' ');
    return names.filter(name => text.includes(name));
  }, [email, project]);

  test('one failed read shows no private name in any frame', async ({ page }) => {
    await open(page, { on: true, fail: 1 });
    await expect(projects(page)).toContainText(/Project \d+/);
    await openAccount(page, accountIds[0]);
    await expect(page.locator(`[data-account-row="${accountIds[0]}"]`)).toContainText(/Account 22222222/);
    await expect(page.locator('[data-names-hidden]')).toHaveCount(1);
    expect(await seen(page)).toEqual([]);
  });

  test('a longer failure ends hidden, without a visit to Settings', async ({ page }) => {
    await open(page, { on: true, fail: Number.MAX_SAFE_INTEGER });
    await page.evaluate(() => { (window as unknown as Watch).hidden.fail = 0; });
    await navigate(page, 'accounts');
    await navigate(page, 'overview');
    await expect.poll(() => held(page)).toEqual([]);
    await expect(projects(page)).toContainText(/Project \d+/);
    await expect(page.locator('[data-names-hidden]')).toHaveCount(1);
  });

  test('with the mode off, a failed read does not leave the names hidden', async ({ page }) => {
    await open(page, { on: false, fail: 1 });
    await expect(projects(page)).toContainText(project);
    await openAccount(page, accountIds[0]);
    await expect(page.locator(`[data-account-row="${accountIds[0]}"]`)).toContainText(email);
    await expect(page.locator('[data-names-hidden]')).toHaveCount(0);
  });
});

test.describe('Days with many bars in a narrow window (OU-ACC-007, SC-061)', () => {
  for (const [width, period, days] of [[320, '90 days', 90], [390, '90 days', 90], [320, '1 year', 365], [390, '1 year', 365], [1100, '90 days', 90]] as const) {
    test(`${period} at ${width} px draws every picture and still answers`, async ({ page }) => {
      test.setTimeout(45_000);
      await openMachine(page, { width, height: 844 });
      const tokens = page.locator('[data-overview-strip="tokens"] [data-exact-value]');
      await expect(tokens).toHaveAttribute('data-exact-value', /[1-9]/);
      await watchBoard(page);
      await openScene(page, 'days');
      const group = page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: period, exact: true });
      if (await group.isVisible()) await group.click();
      else {
        await page.getByRole('button', { name: '30 days', exact: true }).and(page.locator('[aria-haspopup="dialog"]')).click();
        await page.getByRole('dialog', { name: 'Period', exact: true }).getByRole('button', { name: period, exact: true }).click();
      }
      const usage = await read(page, { days, period: 'day' }), total = usage.tools.reduce((sum, tool) => sum + BigInt(tool.totalTokens), 0n);
      await expect(tokens).toHaveAttribute('data-exact-value', String(total));
      await expect(page.locator('[data-overview]')).toHaveAttribute('data-facts', 'ready');
      for (const [index, picture] of ['Columns', 'Ring', 'Fingerprint', 'Columns'].entries()) {
        const before = (await paints(page)).shown;
        await openScene(page, 'days', picture);
        // Columns is open at first. Every later choice, also the way back, draws a new picture.
        if (index) await expect.poll(async () => (await paints(page)).shown, picture).toBeGreaterThan(before);
        expect((await lastKeys(page)).filter(Boolean).length, picture).toBeGreaterThan(0);
      }
      const table = await page.locator('[data-stage] table tbody td').allTextContents();
      expect(table.reduce((sum, text) => sum + exact(text), 0n)).toBe(total);
      // The bars stand inside the board, and the window has no sideways scroll.
      const room = (await page.locator('[data-stage] canvas[role=img]').boundingBox())!.width;
      const keys = (await lastKeys(page)).filter(key => key !== null);
      expect(new Set(keys.map(key => Math.round(key.x))).size).toBeGreaterThan(20);
      expect(keys.every(key => key.x >= 0 && key.x <= room)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // A frozen page cannot open the next view.
      await openScene(page, 'total');
    });
  }
});
