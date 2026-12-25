import { expect, test, type Page } from '@playwright/test';
import { boardFaults, labelFaults, lastKeys, paints, watchBoard } from './board-watch';
import { audit, outside, unnamed } from './machine-checks';
import { accountIds, commands, openMachine, type Scenario } from './machine-fixture';
import { atRest, navigate, openDates, openScene, pictures, shownDays } from './navigation';

// SC-061 part 2: the key board, the racks, the strip and the ten views of the Overview. Synthetic IPC only.
// The owner judges the look side by side. These cases hold what must stay true for every look.
type Usage = { startDate: string; endDate: string; tools: { tool: string; totalTokens: string }[]; buckets: { startDate: string; totalTokens: string }[]; models: { model: string; totalTokens: string }[]; projects: { project: string; totalTokens: string }[] };
const names = ['Total', 'Parts', 'Days', 'Sessions', 'Map', 'Clock', 'Week', 'Year', 'Table', 'Left'] as const;
/** The pictures of Prototype 4, in its order. A view may have more after these. */
const prototype = {
  parts: ['Models', 'Tools', 'Projects', 'Token types', 'Weekdays', 'Race'], days: ['Columns', 'Ring', 'Fingerprint'], sessions: ['Days', 'One day', 'Agents', 'Blocks'],
  map: ['Models', 'Projects'], week: ['Hours', 'Review'], year: ['Calendar', 'Records'], left: ['Now', 'Forecast', 'History', 'Compare', 'Weather', 'Plans'],
} as const;
const overview = (page: Page) => page.locator('[data-overview]');
const stage = (page: Page) => page.locator('[data-stage]');
const board = (page: Page) => page.locator('[data-stage] canvas[role=img]');
const caption = (page: Page) => page.locator('.stage-caption');
const tokens = (page: Page) => page.locator('[data-overview-strip="tokens"] [data-exact-value]');
const rack = (page: Page, name: 'Models' | 'Projects' | 'Left') => overview(page).getByRole('region', { name, exact: true });
const detail = (page: Page) => page.locator('[data-detail-panel][open]');
const play = (page: Page, name: 'Replay' | 'Stop replay' = 'Replay') => overview(page).getByRole('button', { name, exact: true });
const day = (page: Page, name: 'First day' | 'Last day') => overview(page).getByRole('slider', { name, exact: true });
const read = (page: Page, args: Record<string, unknown>) => page.evaluate(args => (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core.invoke('load_local_usage', args), args) as Promise<Usage>;
const thirty = (page: Page) => read(page, { days: 30, period: 'day' });
const total = (usage: Usage) => usage.tools.reduce((sum, tool) => sum + BigInt(tool.totalTokens), 0n);
const cells = async (page: Page) => (await stage(page).locator('table tbody td').allTextContents()).map(text => /^[\d,]+$/.test(text) ? BigInt(text.replaceAll(',', '')) : 0n);
/** The exact tokens of the rows of Table. */
const tableTokens = (page: Page) => page.locator('[data-stage-panel^="table"] [data-report-table]').first().evaluate(table => {
  const at = [...table.querySelectorAll('thead th')].findIndex(head => head.textContent!.replace(/[↑↓]/g, '').trim() === 'Tokens');
  return [...table.querySelectorAll('tbody tr')].map(row => (row.children[at]?.textContent ?? '').replaceAll(',', '')).filter(text => /^\d+$/.test(text));
}).then(values => sum(values.map(BigInt)));
const sum = (values: bigint[]) => values.reduce((all, value) => all + value, 0n);
async function open(page: Page, scenario: Scenario = {}) {
  await openMachine(page, scenario);
  await expect(tokens(page)).toHaveAttribute('data-exact-value', /[1-9]/);
  await expect(stage(page)).toBeVisible();
  await watchBoard(page);
}
/** The per-day and per-hour facts of a view arrive after its first picture. `before` counts the pictures until the view opened. */
async function loaded(page: Page, scene: string, before: number) {
  if (scene === 'days') await expect(overview(page)).toHaveAttribute('data-facts', 'ready');
  await expect.poll(async () => (await paints(page)).shown, scene).toBeGreaterThan(before);
  await expect.poll(async () => (await lastKeys(page)).filter(Boolean).length, scene).toBeGreaterThan(0);
  await expect(caption(page), scene).not.toContainText(/Incomplete|Loading/);
}
/** Choices for the colours of one picture. */
const colours = (page: Page) => page.locator('.stage-options').getByRole('group', { name: 'Color by', exact: true });
/** The words and exact values of a picture. The scale beside it may show 0%. */
const said = async (page: Page) => [...await stage(page).locator('[data-stage-label]:not([data-look=axis])').allTextContents(), ...await stage(page).locator('table td').allTextContents()].join('\n');
const zero = /(^|[^\d.])0%/;
const visit = (page: Page, scene: string, option?: string) => openScene(page, scene, option);
/** The tokens of one key, as the caption says. */
const unitOf = async (page: Page) => {
  const text = await caption(page).innerText(), [, count, scale] = /One key, ([\d.]+)([KMB]?) tokens/.exec(text) ?? [];
  expect(count, `The caption names one key: ${text}`).toBeTruthy();
  return BigInt(Math.round(Number(count) * { '': 1, K: 1e3, M: 1e6, B: 1e9 }[scale as '' | 'K' | 'M' | 'B']));
};

// A control that is not there fails at once with its name, not with the time limit of the whole case.
test.use({ actionTimeout: 5000 });

test.describe('The key board', () => {
  // Total writes its number with keys, and Race compares two periods, so their keys do not add up to one total.
  const counted = [...prototype.parts.filter(option => option !== 'Race').map(option => ['parts', option]), ['days', 'Columns'], ['days', 'Ring'], ['map', 'Models'], ['map', 'Projects']] as [string, string?][];
  const placed = [...counted, ['parts', 'Race'], ['total'], ['clock'], ['week', 'Hours'], ['year', 'Calendar'], ['sessions', 'Days'], ['left', 'Now'], ['left', 'History']] as [string, string?][];
  for (const [width, height] of [[1280, 800], [768, 1024], [390, 844], [360, 640]] as const) {
    test(`every key lies on its own dark place inside the board at ${width} by ${height}`, async ({ page }) => {
      await open(page, { width, height, workbench: true });
      for (const [scene, option] of placed) {
        const where = `${scene} ${option ?? ''}`;
        const before = (await paints(page)).shown;
        await visit(page, scene, option);
        await expect.poll(async () => (await paints(page)).shown, where).toBeGreaterThan(before);
        await expect.poll(async () => { const { faults, lit, bed } = await boardFaults(page); return { faults, lit: lit > 0, dark: bed >= lit }; }, where).toEqual({ faults: [], lit: true, dark: true });
      }
    });
  }

  test('the keys of a picture add up to the exact total, and the caption names one key', async ({ page }) => {
    await open(page);
    const all = total(await thirty(page));
    await expect.poll(async () => sum(await cells(page))).toBe(all);
    await expect(caption(page)).toContainText(all.toLocaleString('en-US'));
    await expect(caption(page)).not.toContainText('One key');
    for (const [scene, option] of counted) {
      const where = `${scene} ${option ?? ''}`;
      await visit(page, scene, option);
      await expect.poll(async () => sum(await cells(page)), where).toBe(all);
      const unit = await unitOf(page), values = (await cells(page)).filter(value => value > 0n);
      const { lit } = await boardFaults(page);
      // Each part is rounded to whole keys, and a part with tokens keeps at least one.
      expect(lit, where).toBeGreaterThanOrEqual(Number(sum(values.map(value => value / unit))));
      expect(lit, where).toBeLessThanOrEqual(Number(sum(values.map(value => (value + unit - 1n) / unit))));
      expect(lit, where).toBeGreaterThan(100);
    }
  });

  test('the words on the board stay inside it and never cover each other', async ({ page }) => {
    await open(page, { workbench: true });
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844], [360, 640]] as const) {
      await page.setViewportSize({ width, height });
      for (const [scene, option] of [...placed, ['left', 'Forecast'], ['left', 'Weather'], ['left', 'Plans']] as [string, string?][]) {
        await visit(page, scene, option);
        await expect.poll(() => labelFaults(page), `${scene} ${option ?? ''} at ${width}`).toEqual([]);
      }
    }
  });

  test('the dark keys are painted again only for another view or size', async ({ page }) => {
    await open(page, { motion: 'no-preference' });
    await visit(page, 'days', 'Columns');
    await page.clock.runFor(3000);
    const rest = await paints(page), box = (await board(page).boundingBox())!;
    for (let i = 1; i < 8; i++) { await page.mouse.move(box.x + box.width * i / 8, box.y + box.height * .7); await page.clock.runFor(100); }
    await rack(page, 'Models').getByRole('button').nth(1).hover();
    await page.clock.runFor(600);
    const hovered = await paints(page);
    expect(hovered.litDraw).toBeGreaterThan(rest.litDraw);
    expect(hovered.dark).toBe(rest.dark);
    await visit(page, 'week', 'Hours');
    await page.clock.runFor(3000);
    const changed = await paints(page);
    expect(changed.darkDraw).toBeGreaterThan(hovered.darkDraw);
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect.poll(async () => (await paints(page)).darkDraw).toBeGreaterThan(changed.darkDraw);
  });

  test('a view change moves the keys and then nothing is drawn', async ({ page }) => {
    await open(page, { motion: 'no-preference' });
    for (const [scene, option] of [['parts', 'Models'], ['week', 'Hours'], ['left', 'Now'], ['total']] as [string, string?][]) {
      await page.mouse.move(1, 1);
      await page.clock.runFor(3000);
      const before = await paints(page);
      await visit(page, scene, option);
      await page.clock.runFor(700);
      const moving = await paints(page);
      expect(moving.litDraw - before.litDraw, scene).toBeGreaterThan(20);
      await page.clock.runFor(3000);
      const still = await paints(page);
      await page.clock.runFor(2000);
      expect(await paints(page), `${scene} at rest`).toEqual(still);
    }
  });

  test('a press pushes the keys under it, and reduced motion keeps every key in place', async ({ browser }) => {
    const seen: Record<string, { press: number; change: number }> = {};
    for (const motion of ['no-preference', 'reduce'] as const) {
      const page = await browser.newPage();
      await open(page, { motion });
      await visit(page, 'days', 'Columns');
      await page.clock.runFor(3000);
      const key = (await lastKeys(page)).find(target => target && target.ink !== 'empty')!, box = (await board(page).boundingBox())!;
      await page.mouse.move(box.x + key.x, box.y + key.y);
      await page.clock.runFor(1500);
      const pointed = await paints(page);
      await page.mouse.down();
      await page.clock.runFor(400);
      const pressed = await paints(page);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await page.clock.runFor(3000);
      const shown = (await paints(page)).shown, frames = await page.evaluate(() => {
        const state = { frames: 0, last: 0 }, view = window as unknown as { frames: typeof state; board: { lit: number } };
        view.frames = state;
        const count = () => { if (view.board.lit !== state.last) { state.frames++; state.last = view.board.lit; } requestAnimationFrame(count); };
        state.last = view.board.lit; requestAnimationFrame(count);
        return state.frames;
      });
      await visit(page, 'total');
      await page.clock.runFor(1500);
      expect((await paints(page)).shown).toBeGreaterThan(shown);
      seen[motion] = { press: pressed.litDraw - pointed.litDraw, change: await page.evaluate(() => (window as unknown as { frames: { frames: number } }).frames.frames) - frames };
      await page.close();
    }
    expect(seen['no-preference']!.press).toBeGreaterThan(20);
    expect(seen['no-preference']!.change).toBeGreaterThan(10);
    // Reduced motion paints the new picture at once. A few more frames may follow a new size or a late font.
    expect(seen.reduce!.press).toBe(0);
    expect(seen.reduce!.change).toBeLessThanOrEqual(4);
  });
});

test.describe('The ten views', () => {
  test('every view offers the pictures of Prototype 4, and each opens with the keyboard', async ({ page }) => {
    await open(page, { workbench: true });
    const tabs = page.getByRole('group', { name: 'Views', exact: true }).getByRole('button');
    await expect(tabs).toHaveText([...names]);
    for (const [scene, options] of Object.entries(prototype)) {
      await visit(page, scene);
      const choices = pictures(page).getByRole('button');
      await expect.poll(async () => (await choices.allTextContents()).slice(0, options.length), scene).toEqual([...options]);
      for (const option of options) {
        const choice = pictures(page).getByRole('button', { name: option, exact: true });
        await choice.focus();
        await page.keyboard.press('Enter');
        await expect(choice, `${scene} ${option}`).toHaveAttribute('aria-pressed', 'true');
        await expect(choice, `${scene} ${option}`).toBeFocused();
        await expect(stage(page), `${scene} ${option}`).toContainText(/\S/);
      }
    }
  });

  test('Days, Clock, Week and Year change colours without a change of any number', async ({ page }) => {
    await open(page);
    for (const [scene, option, choices] of [['days', 'Columns', ['Tools', 'Models']], ['clock', undefined, ['Tools', 'Tokens']], ['week', 'Hours', ['Tools', 'Tokens']], ['year', 'Calendar', ['Tools', 'Tokens']]] as const) {
      const before = (await paints(page)).shown;
      await visit(page, scene, option);
      await loaded(page, scene, before);
      await expect(colours(page).getByRole('button'), scene).toHaveText([...choices]);
      const looks: { values: string[]; inks: string }[] = [];
      for (const name of choices) {
        const choice = colours(page).getByRole('button', { name, exact: true });
        await choice.press('Enter');
        await expect(choice).toHaveAttribute('aria-pressed', 'true');
        looks.push({ values: await stage(page).locator('table tbody td').allTextContents(), inks: JSON.stringify((await lastKeys(page)).map(key => key && [key.ink, key.a])) });
      }
      expect(looks[1]!.values, scene).toEqual(looks[0]!.values);
      expect(looks[1]!.inks, scene).not.toBe(looks[0]!.inks);
    }
  });

  test('the measure stays closed where no estimate exists', async ({ page }) => {
    await open(page, { workbench: true });
    const value = page.getByRole('group', { name: 'Measure', exact: true }).getByRole('button', { name: 'Estimated value', exact: true });
    for (const [scene, option, closed] of [['total', undefined, false], ['days', 'Columns', false], ['week', 'Hours', true], ['year', 'Records', true], ['left', 'Now', true], ['total', undefined, false]] as const) {
      await visit(page, scene, option);
      if (closed) await expect(value, scene).toBeDisabled(); else await expect(value, scene).toBeEnabled();
    }
  });

  test('Week Review holds the seven days of this week with exact tokens', async ({ page }) => {
    await open(page);
    await visit(page, 'week', 'Review');
    const usage = await read(page, { since: '2026-12-14', until: '2026-12-20', period: 'day' });
    await expect(stage(page).locator('table tbody tr')).toHaveCount(7);
    await expect.poll(async () => sum(await cells(page))).toBe(total(usage));
  });

  test('One day steps through the days and stops at the end of the period', async ({ page }) => {
    await open(page);
    await visit(page, 'sessions', 'One day');
    const back = overview(page).getByRole('button', { name: 'Day before', exact: true }), on = overview(page).getByRole('button', { name: 'Day after', exact: true });
    await expect(on).toBeDisabled();
    const last = await stage(page).innerText();
    await back.press('Enter');
    await expect(on).toBeEnabled();
    expect(await stage(page).innerText()).not.toBe(last);
    await on.press('Enter');
    await expect.poll(() => stage(page).innerText()).toBe(last);
  });

  test('Agents says when activity is off, and shows each session with its state when it is on', async ({ browser }) => {
    for (const agents of ['off', 'on'] as const) {
      const page = await browser.newPage();
      await open(page, { agents });
      const region = page.getByRole('region', { name: 'Agent activity', exact: true });
      await expect(region).toHaveCount(0);
      await visit(page, 'sessions', 'Agents');
      if (agents === 'off') {
        await expect(stage(page).getByText('Activity is off')).toBeVisible();
        await expect(stage(page)).not.toContainText(/\b0 (working|tool calls|requests)/);
      } else {
        await expect(region).toContainText('Working');
        await expect(region).toContainText('Awaiting approval');
        await expect(region).toContainText('34 tool calls');
      }
      await page.close();
    }
  });

  test('a work block starts and ends from Blocks', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'sessions', 'Blocks');
    await overview(page).getByRole('button', { name: 'Start block', exact: true }).press('Enter');
    const end = overview(page).getByRole('button', { name: 'End block', exact: true });
    await expect(end).toBeVisible();
    await expect(stage(page)).toContainText('Running');
    await end.press('Enter');
    await expect(overview(page).getByRole('button', { name: 'Start block', exact: true })).toBeVisible();
    await expect(stage(page)).not.toContainText('Running');
  });

  test('table heads stay in view while the rows scroll', async ({ page }) => {
    await open(page, { height: 800 });
    await visit(page, 'table');
    const head = page.locator('[data-stage-panel^="table"] thead th').first();
    await expect(head).toBeInViewport();
    await page.locator('[data-stage-panel^="table"] tbody tr').last().scrollIntoViewIfNeeded();
    await expect(page.locator('[data-stage-panel^="table"] tbody tr').first()).not.toBeInViewport();
    await expect(head).toBeInViewport({ ratio: 1 });
  });
});

test.describe('What is left', () => {
  const windows = [['Work', 'Five-hour', 62], ['Work', 'Weekly', 41], ['Personal', 'Five-hour', 8], ['Personal', 'Weekly', 77]] as const;

  test('Forecast shows the one prediction of each limit in the words of Now', async ({ page }) => {
    await open(page, { workbench: true });
    const kinds = () => stage(page).locator('[data-stage-label]:not([data-look=cover]) [data-prediction]').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.prediction).sort());
    await visit(page, 'left', 'Forecast');
    await expect.poll(kinds).toEqual(['lasts', 'lasts', 'pace', 'range']);
    for (const [account] of windows) await expect(stage(page)).toContainText(account);
    await visit(page, 'left', 'Now');
    await expect.poll(kinds).toEqual(['lasts', 'lasts', 'pace', 'range']);
  });

  test('History marks a time without a reading, and offers a day and a week', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'left', 'History');
    await expect(stage(page)).toContainText('No reading');
    const spans = page.locator('.stage-options').getByRole('group', { name: 'Time', exact: true });
    await expect(spans.getByRole('button')).toHaveText(['Day', 'Week']);
    await spans.getByRole('button', { name: 'Week', exact: true }).press('Enter');
    await expect(spans.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // The holes stay holes. No table row turns one into 0%.
    expect(await said(page)).not.toMatch(zero);
  });

  test('Weather sends nothing before consent, then shows each plan and never invents a share', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'left', 'Weather');
    await expect(stage(page)).toContainText('Weather is off');
    await expect(stage(page)).not.toContainText(/\d%/);
    const turnOn = overview(page).getByRole('button', { name: 'Turn on', exact: true });
    await expect(turnOn).toBeVisible();
    expect((await commands(page)).filter(command => ['exchange_weather', 'change_workbench'].includes(command))).toEqual([]);
    await turnOn.press('Enter');
    const question = page.getByRole('dialog', { name: 'Community Weather', exact: true });
    await expect(question.or(stage(page).getByText('35%')).first()).toBeVisible();
    if (await question.count()) await question.getByRole('button', { name: 'Turn on Weather', exact: true }).click();
    await expect(stage(page)).toContainText('35%');
    await expect(stage(page)).toContainText('Not enough reports yet');
    expect(await commands(page)).toContain('exchange_weather');
    expect(await said(page)).not.toMatch(zero);
    await overview(page).getByRole('button', { name: 'Turn off', exact: true }).press('Enter');
    await expect(stage(page)).toContainText('Weather is off');
  });

  test('Plans shows price, renewal and the days of each plan', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'left', 'Plans');
    for (const text of ['Work', 'Personal', 'Pro', 'Plus', '$20', 'Jan 1']) await expect(stage(page), text).toContainText(text);
    await expect(overview(page).getByRole('button', { name: 'Add plan', exact: true })).toBeVisible();
  });

  test('each limit has a dial that names itself and opens its details', async ({ page }) => {
    await open(page, { workbench: true });
    const dials = rack(page, 'Left').locator('[data-side-window]');
    await expect(dials).toHaveCount(4);
    for (const [i, [account, limit, left]] of windows.entries()) await expect(dials.nth(i)).toHaveAccessibleName(new RegExp(`^${account}, ${limit}, ${left}% left, resets in \\d+[dhm]`));
    const dial = dials.nth(2);
    await dial.press('Enter');
    await expect(detail(page)).toContainText('Personal');
    await expect(detail(page)).toContainText('8%');
    await expect(page.locator('[data-scene="total"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(detail(page)).toHaveCount(0);
    await expect(dial).toBeFocused();
  });

  test('a missing reading is Not available on the dials and on every picture of Left, never 0%', async ({ page }) => {
    await open(page, { readings: false });
    await expect(rack(page, 'Left')).toContainText('Not available');
    await expect(page.locator('[data-overview-strip="left"]')).toContainText('Not available');
    for (const option of prototype.left) {
      await visit(page, 'left', option);
      expect(await said(page), option).not.toMatch(zero);
      await expect(rack(page, 'Left'), option).not.toContainText(/\d%/);
      await expect(stage(page), option).toContainText(/\S/);
    }
  });
});

test.describe('Racks and numbers', () => {
  test('a limit without a reserve and a model without a count are never shown as zero', async ({ page }) => {
    await open(page, { workbench: true, gaps: true });
    const row = rack(page, 'Models').getByRole('button', { name: /unmeasured-model/ });
    if (await row.count()) await expect(row).toContainText('Not available');
    await page.keyboard.press('Control+k');
    await page.locator('[data-find][open]').getByRole('combobox').fill('model unmeasured');
    await page.keyboard.press('Enter');
    const dock = page.locator('[data-entity-dock]');
    await expect(dock).toContainText('unmeasured-model');
    await expect(dock.locator('dt', { hasText: /^Rank$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('Not available');
    await page.keyboard.press('Escape');
    await visit(page, 'left');
    for (const option of await pictures(page).getByRole('button').allTextContents()) {
      await visit(page, 'left', option);
      const words = await overview(page).locator('[data-stage], [data-stage-panel]').filter({ visible: true }).evaluateAll(nodes => nodes.map(node => { const copy = node.cloneNode(true) as HTMLElement; copy.querySelectorAll('[data-look=axis], svg').forEach(part => part.remove()); return copy.textContent; }).join(' '));
      expect(words, option).not.toMatch(zero);
    }
  });

  test('models, projects, limits and the eight numbers stay on every view', async ({ page }) => {
    await open(page, { workbench: true });
    const exact = await tokens(page).getAttribute('data-exact-value');
    for (const name of names) {
      await visit(page, name.toLowerCase());
      for (const part of ['Models', 'Projects', 'Left'] as const) await expect(rack(page, part), `${part} on ${name}`).toBeVisible();
      await expect(page.locator('[data-overview-strip]:visible'), name).toHaveCount(8);
      await expect(tokens(page), name).toHaveAttribute('data-exact-value', exact!);
      await expect(shownDays(page), name).toBeVisible();
    }
  });

  test('one press on a row filters every number, and the same press lets it go', async ({ page }) => {
    await open(page);
    const usage = await thirty(page), model = usage.models.find(item => item.model === 'claude-opus-5-5')!, all = String(total(usage));
    const row = rack(page, 'Models').getByRole('button', { name: /claude-opus-5-5/ });
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await row.press('Enter');
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(tokens(page)).toHaveAttribute('data-exact-value', model.totalTokens);
    await row.press('Enter');
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await expect(tokens(page)).toHaveAttribute('data-exact-value', all);
  });

  test('the desktop Overview fits one screen, and the board is its largest part', async ({ page }) => {
    await open(page, { width: 1280, height: 800, workbench: true });
    for (const name of names) {
      await visit(page, name.toLowerCase());
      expect(await page.evaluate(() => [document.scrollingElement!.scrollHeight <= innerHeight + 1, document.scrollingElement!.scrollWidth <= innerWidth + 1]), name).toEqual([true, true]);
      for (const part of [stage(page), rack(page, 'Models'), rack(page, 'Projects'), rack(page, 'Left'), shownDays(page), page.locator('[data-overview-strip="tokens"]'), page.locator('[data-overview-strip="left"]')]) await expect(part, name).toBeInViewport({ ratio: .99 });
    }
    const area = async (part: ReturnType<typeof stage>) => { const box = (await part.boundingBox())!; return box.width * box.height; };
    const main = await area(stage(page));
    for (const part of [rack(page, 'Models'), rack(page, 'Projects'), rack(page, 'Left'), shownDays(page)]) expect(await area(part)).toBeLessThan(main);
  });
});

test.describe('The year and its replay', () => {
  const last = '2026-12-20';

  test('two sliders set the first and the last day with exact totals, and Escape brings the period back', async ({ page }) => {
    await open(page);
    const [first] = (await shownDays(page).getAttribute('data-year-strip'))!.split(':');
    expect(first).toBe('2026-11-21');
    await expect(day(page, 'First day')).toHaveAttribute('aria-valuetext', /Nov 21/);
    await expect(day(page, 'Last day')).toHaveAttribute('aria-valuetext', /Dec 20/);
    for (const [slider, key, range] of [['First day', 'ArrowLeft', `2026-11-20:${last}`], ['First day', 'PageUp', `2026-11-27:${last}`], ['First day', 'ArrowRight', `2026-11-28:${last}`], ['Last day', 'PageDown', '2026-11-28:2026-12-13'], ['Last day', 'ArrowLeft', '2026-11-28:2026-12-12']] as const) {
      await day(page, slider).press(key);
      await expect(shownDays(page), key).toHaveAttribute('data-year-strip', range);
      const [since, until] = range.split(':');
      await expect(tokens(page), key).toHaveAttribute('data-exact-value', String(total(await read(page, { since, until, period: 'day' }))));
      await expect(day(page, slider)).toBeFocused();
    }
    // The first day never passes the last one.
    for (let i = 0; i < 4; i++) await day(page, 'First day').press('PageUp');
    const [since, until] = (await shownDays(page).getAttribute('data-year-strip'))!.split(':');
    expect(since! <= until!).toBe(true);
    await page.keyboard.press('Escape');
    await expect(shownDays(page)).toHaveAttribute('data-year-strip', `2026-11-21:${last}`);
  });

  test('the pointer moves the shown days along the year and keeps their number', async ({ page }) => {
    await open(page);
    const box = (await shownDays(page).boundingBox())!;
    await page.mouse.move(box.x + box.width * .4, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .55, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(shownDays(page)).not.toHaveAttribute('data-year-strip', `2026-11-21:${last}`);
    const [since, until] = (await shownDays(page).getAttribute('data-year-strip'))!.split(':');
    expect((Date.parse(until!) - Date.parse(since!)) / 86_400_000).toBe(29);
    await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(await read(page, { since, until, period: 'day' }))));
  });

  test('three records of the year select their days', async ({ page }) => {
    await open(page);
    const year = await read(page, { days: 365, period: 'day' }) as Usage & { busiestDay: { date: string }; longestStreakDays: number };
    for (const name of ['Busiest day', 'Longest streak', 'Busiest seven days']) {
      await overview(page).getByRole('group', { name: 'Records', exact: true }).getByRole('button', { name: new RegExp(`^${name}`) }).press('Enter');
      await expect(shownDays(page), name).not.toHaveAttribute('data-year-strip', `2026-11-21:${last}`);
      const [since, until] = (await shownDays(page).getAttribute('data-year-strip'))!.split(':');
      const days = (Date.parse(until!) - Date.parse(since!)) / 86_400_000 + 1;
      expect(days, name).toBe({ 'Busiest day': 1, 'Longest streak': year.longestStreakDays, 'Busiest seven days': 7 }[name]);
      if (name === 'Busiest day') expect(since).toBe(year.busiestDay.date);
      await expect(tokens(page), name).toHaveAttribute('data-exact-value', String(total(await read(page, { since, until, period: 'day' }))));
      await page.keyboard.press('Escape');
      await expect(shownDays(page)).toHaveAttribute('data-year-strip', `2026-11-21:${last}`);
    }
  });

  test('a chosen range leaves Left for Days, and Table stays with the rows of that range', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'left');
    await day(page, 'First day').press('ArrowLeft');
    await expect(page.locator('[data-scene="days"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await visit(page, 'table');
    await overview(page).getByRole('group', { name: 'Table', exact: true }).getByRole('button', { name: 'Days', exact: true }).press('Enter');
    const dates = await openDates(page);
    await dates.to.fill('2026-12-10');
    await dates.from.fill('2026-12-10');
    await dates.apply.click();
    await expect(shownDays(page)).toHaveAttribute('data-year-strip', '2026-12-10:2026-12-10');
    await expect(page.locator('[data-scene="table"]')).toHaveAttribute('aria-pressed', 'true');
    const one = total(await read(page, { since: '2026-12-10', until: '2026-12-10', period: 'day' }));
    await expect.poll(() => tableTokens(page)).toBe(one);
  });

  /** Every total that the page shows from now on. */
  const follow = (page: Page) => page.evaluate(() => {
    const view = window as unknown as { totals: string[] }, seen = view.totals = [] as string[];
    const look = () => { const value = document.querySelector<HTMLElement>('[data-overview-strip="tokens"] [data-exact-value]')?.dataset.exactValue ?? 'missing'; if (seen.at(-1) !== value) seen.push(value); };
    new MutationObserver(look).observe(document.querySelector('[data-overview-strip="tokens"]')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-exact-value'] });
  });
  const totals = (page: Page) => page.evaluate(() => (window as unknown as { totals: string[] }).totals);

  for (const motion of ['no-preference', 'reduce'] as const) test(`Replay adds one day at a time and ends on the exact total, motion ${motion}`, async ({ page }) => {
    await open(page, { motion });
    await visit(page, 'days', 'Columns');
    await expect(overview(page)).toHaveAttribute('data-facts', 'ready');
    const usage = await thirty(page), all = String(total(usage)), sums = new Set<string>();
    let running = 0n;
    for (const date of [...new Set(usage.buckets.map(row => row.startDate))].sort()) { for (const row of usage.buckets) if (row.startDate === date) running += BigInt(row.totalTokens); sums.add(String(running)); }
    await follow(page);
    const asked = (await commands(page)).length;
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    await play(page).press('Enter');
    await expect(play(page, 'Stop replay')).toHaveAttribute('aria-pressed', 'true');
    await expect(play(page, 'Stop replay')).toBeFocused();
    for (let i = 0; i < 30 && await play(page, 'Stop replay').count(); i++) await page.clock.runFor(1000);
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    const steps = (await totals(page)).map(value => value === 'missing' ? 0n : BigInt(value));
    expect(new Set(steps).size).toBeGreaterThan(20);
    expect(steps.filter(value => value > 0n && !sums.has(String(value)))).toEqual([]);
    // The first step may go down from the full total. After it the total only grows.
    expect(steps.every((value, i) => i < 2 || value >= steps[i - 1]!)).toBe(true);
    await expect(tokens(page)).toHaveAttribute('data-exact-value', all);
    await expect.poll(async () => sum(await cells(page))).toBe(total(usage));
    // The page already holds every day, so a step asks for nothing.
    expect((await commands(page)).slice(asked).filter(command => command === 'load_local_usage')).toEqual([]);
  });

  test('Escape, P and the key itself stop a replay at the full picture', async ({ page }) => {
    await open(page);
    await visit(page, 'days', 'Columns');
    const all = (await tokens(page).getAttribute('data-exact-value'))!;
    for (const [start, stop] of [['p', 'p'], ['p', 'Escape'], ['p', null]] as const) {
      await page.keyboard.press(start);
      await page.clock.runFor(1000);
      await expect(tokens(page)).not.toHaveAttribute('data-exact-value', all);
      if (stop) await page.keyboard.press(stop); else await play(page, 'Stop replay').click();
      await expect(play(page), String(stop)).toBeVisible();
      await expect(tokens(page), String(stop)).toHaveAttribute('data-exact-value', all);
      await expect(shownDays(page), String(stop)).toHaveAttribute('data-year-strip', `2026-11-21:${last}`);
    }
  });

  test('another page stops the replay and nothing is drawn there', async ({ page }) => {
    await open(page, { motion: 'no-preference' });
    const all = (await tokens(page).getAttribute('data-exact-value'))!;
    await play(page).click();
    await page.clock.runFor(800);
    await navigate(page, 'accounts');
    await page.clock.runFor(1500);
    const hidden = await paints(page);
    await page.clock.runFor(4000);
    expect(await paints(page)).toEqual(hidden);
    await navigate(page, 'overview');
    await expect(play(page)).toBeVisible();
    await expect(tokens(page)).toHaveAttribute('data-exact-value', all);
  });

  test('Replay on Left plays the saved readings of History and leaves the tokens alone', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'left', 'History');
    const all = (await tokens(page).getAttribute('data-exact-value'))!;
    await play(page).press('Enter');
    await expect(play(page, 'Stop replay')).toBeVisible();
    const lit = new Set<number>();
    for (let i = 0; i < 120 && await play(page, 'Stop replay').count(); i++) { await page.clock.runFor(250); lit.add((await boardFaults(page)).lit); }
    expect(lit.size).toBeGreaterThan(5);
    await expect(play(page)).toBeVisible();
    await expect(page.locator('[data-scene="left"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(tokens(page)).toHaveAttribute('data-exact-value', all);
  });

  test('Dates asks for exact days in a dialog, and gives the focus back', async ({ page }) => {
    await open(page);
    const key = overview(page).getByRole('button', { name: 'Dates', exact: true });
    await key.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Dates', exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(key).toBeFocused();
    const dates = await openDates(page);
    await dates.to.fill('2026-12-10');
    await dates.from.fill('2026-12-01');
    await dates.apply.click();
    await expect(shownDays(page)).toHaveAttribute('data-year-strip', '2026-12-01:2026-12-10');
    await expect(key).toBeFocused();
  });
});

test.describe('The Overview on a phone', () => {
  const phone = { width: 390, height: 844 };

  test('the pages stay at the bottom, and no part ends behind them', async ({ page }) => {
    await open(page, { ...phone, workbench: true });
    const dock = page.getByRole('navigation', { name: 'Main', exact: true });
    for (const height of [844, 640]) {
      await page.setViewportSize({ width: height === 640 ? 360 : 390, height });
      for (const at of ['top', 'end']) {
        await page.evaluate(at => scrollTo(0, at === 'top' ? 0 : document.scrollingElement!.scrollHeight), at);
        await expect(dock.getByRole('link')).toHaveCount(4);
        await expect.poll(() => dock.evaluate(node => Math.round(innerHeight - node.getBoundingClientRect().bottom)), at).toBe(0);
        for (const link of await dock.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 });
      }
      const top = (await dock.boundingBox())!.y, end = (await rack(page, 'Projects').boundingBox())!;
      expect(end.y + end.height).toBeLessThanOrEqual(top);
    }
  });

  test('the head names the page and holds Scan logs and the menu', async ({ page }) => {
    await open(page, phone);
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-scan-logs]:visible')).toHaveCount(1);
    await expect(page.locator('[data-scan-logs]:visible')).toBeInViewport({ ratio: 1 });
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await menu.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Menu', exact: true });
    for (const name of [/^Find/, /^Share Story/, /^Dates/]) await expect(dialog.getByRole('button', { name })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Star.*GitHub/ }).or(dialog.getByRole('link', { name: /Star.*GitHub/ }))).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(menu).toBeFocused();
  });

  test('the parts follow in reading order', async ({ page }) => {
    await open(page, { ...phone, workbench: true });
    const parts = [page.getByRole('group', { name: 'Views', exact: true }), stage(page), shownDays(page), page.locator('[data-overview-strip="tokens"]'), rack(page, 'Left'), rack(page, 'Models'), rack(page, 'Projects')];
    const tops = await Promise.all(parts.map(async part => (await part.boundingBox())!.y));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(new Set(tops).size).toBe(tops.length);
  });

  test('the chosen view is always in sight', async ({ page }) => {
    await open(page, { ...phone, workbench: true });
    await page.locator('[data-scene="total"]').focus();
    for (const key of ['0', '1', '6', '9', '2']) {
      await page.keyboard.press(key);
      const tab = page.locator('[data-scene][aria-pressed="true"]');
      await expect(tab).toHaveText(names[(Number(key) + 9) % 10]!);
      await expect(tab, key).toBeInViewport({ ratio: 1 });
      await expect(tab, key).toBeFocused();
    }
  });

  test('two short keys switch the measure and the period', async ({ page }) => {
    await open(page, phone);
    await page.getByRole('button', { name: 'Tokens, switch to estimated value', exact: true }).press('Enter');
    const back = page.getByRole('button', { name: 'Estimated value, switch to tokens', exact: true });
    await expect(back).toBeFocused();
    await back.press('Enter');
    await page.getByRole('button', { name: '30 days', exact: true }).and(page.locator('[aria-haspopup="dialog"]')).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Period', exact: true });
    for (const name of ['7 days', '30 days', '90 days', '1 year', 'Dates']) await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '7 days', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(tokens(page)).toHaveAttribute('data-exact-value', String(total(await read(page, { days: 7, period: 'day' }))));
    await expect(page.getByRole('button', { name: '7 days', exact: true }).and(page.locator('[aria-haspopup="dialog"]'))).toBeFocused();
  });
});

test.describe('States of the Overview', () => {
  const signedOut = /Disconnected|Signed out|Sign-in needed|Sign in/;

  test('an offline account keeps its reading, says Offline and Stale, and still leads (AT-44, OU-DATA-024)', async ({ page }) => {
    await open(page, { connections: ['connected', 'offline'], workbench: true });
    const least = page.locator('[data-overview-strip="left"]');
    await expect(least).toContainText('8%');
    await expect(least).toContainText('Personal');
    await expect(least.locator('[data-mark]')).toHaveText('Stale');
    const dial = rack(page, 'Left').getByRole('button', { name: /^Personal, Five-hour, 8% left/ });
    await expect(dial).toHaveAccessibleName(/Offline|Stale/);
    await expect(rack(page, 'Left')).toContainText('Offline');
    await dial.press('Enter');
    await expect(detail(page)).toContainText('8%');
    await expect(detail(page)).toContainText('Offline');
    await expect(detail(page)).toContainText('Stale');
    // The last accepted reading, 03:30 UTC in the zone of the fixture.
    await expect(detail(page)).toContainText(/Dec 20.*9:00\sAM/);
    await page.keyboard.press('Escape');
    for (const option of ['Now', 'Forecast', 'History', 'Compare']) {
      await visit(page, 'left', option);
      await expect(stage(page), option).toContainText('Personal');
      if (option !== 'Compare') { await expect(overview(page), option).not.toContainText(signedOut); continue; }
      // Compare always offers the filter "Sign-in needed". It counts nobody, and the account's own row does not say it.
      const row = overview(page).locator(`[data-quota-compare-account="${accountIds[1]}"]`);
      await expect(row).toContainText('Personal');
      await expect(row).not.toContainText(signedOut);
      await expect(overview(page).locator('[data-roster-count="sign_in"]')).toHaveAttribute('data-count', '0');
    }
    await visit(page, 'left', 'Now');
    await expect(stage(page)).toContainText('8%');
    await expect(stage(page)).toContainText(/Offline|Stale/);
  });

  test('an account that must sign in again keeps its reading and does not lead', async ({ page }) => {
    await open(page, { connections: ['connected', 'authentication_required'], workbench: true });
    const least = page.locator('[data-overview-strip="left"]');
    await expect(least).toContainText('41%');
    await expect(least).not.toContainText('Personal');
    await visit(page, 'left', 'Now');
    await expect(stage(page)).toContainText('Personal');
    await expect(stage(page)).toContainText('8%');
    await expect(stage(page)).not.toContainText('Offline');
    const lead = page.locator('[data-leading-window]');
    if (await lead.count()) {
      await expect(lead).toContainText('Work');
      await expect(lead).toContainText('41%');
      await expect(lead).not.toContainText('Personal');
    }
  });

  for (const [width, height] of [[1280, 800], [390, 844]] as const) test(`an error stands between the controls and the board, with its details, at ${width}`, async ({ page }) => {
    await open(page, { width, height, issues: ['sign_in_required'] });
    const bar = page.getByRole('alert').filter({ visible: true }), at = (await bar.boundingBox())!;
    const views = (await page.getByRole('group', { name: 'Views', exact: true }).boundingBox())!, picture = (await stage(page).boundingBox())!;
    expect(at.y).toBeGreaterThanOrEqual(views.y + views.height - 1);
    expect(at.y + at.height).toBeLessThanOrEqual(picture.y + 1);
    const details = bar.getByRole('button', { name: 'Details', exact: true });
    await details.press('Enter');
    await expect(detail(page)).toContainText('Work');
    await expect(detail(page)).toContainText('Last good reading');
    await page.keyboard.press('Escape');
    await expect(details).toBeFocused();
  });

  test('a first run keeps the dark board, lists the tools it looked for and invents no number', async ({ page }) => {
    await openMachine(page, { accounts: 'none', logs: 'none' });
    await expect(overview(page).getByRole('heading', { name: 'No usage found yet', exact: true })).toBeVisible();
    const tools = overview(page).getByRole('list', { name: 'Tools', exact: true });
    for (const name of ['Claude Code', 'Codex']) await expect(tools.getByRole('listitem').filter({ hasText: name })).toContainText('Not found');
    await expect(page.locator('[data-overview-strip]')).toHaveCount(8);
    for (const cell of await page.locator('[data-overview-strip]').all()) { await expect(cell).toContainText('Not available'); await expect(cell).not.toContainText(/\d/); }
    await expect(page.locator('[data-stage] canvas').first()).toBeVisible();
  });

  test('a loading Overview shows the board without a number, then the first picture in the same place', async ({ page, browser }) => {
    await openMachine(page, { hold: ['load_local_usage'] });
    await expect(page.locator('[data-stage] canvas').first()).toBeVisible();
    await expect(overview(page).getByRole('status').filter({ visible: true }).first()).toBeVisible();
    await expect(stage(page)).not.toContainText(/\d|Not available/);
    const waiting = (await stage(page).boundingBox())!;
    const loaded = await browser.newPage();
    await openMachine(loaded);
    await expect(tokens(loaded)).toHaveAttribute('data-exact-value', /[1-9]/);
    const ready = (await stage(loaded).boundingBox())!;
    await loaded.close();
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(ready[side] - waiting[side]), side).toBeLessThanOrEqual(1);
  });

  test('no page offers the showcase of the prototype', async ({ page }) => {
    await openMachine(page);
    await expect(tokens(page)).toBeVisible();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const view of ['overview', 'accounts', 'rank', 'settings'] as const) { await navigate(page, view); await expect(page.getByText('New screens')).toHaveCount(0); }
    }
  });
});

test.describe('Screen rules for the Overview (AT-85, OU-UI-012, OU-UI-013)', () => {
  const all = names.flatMap(name => { const scene = name.toLowerCase(); return (prototype[scene as keyof typeof prototype] ?? [undefined]).map(option => [scene, option] as const); });
  for (const width of [1280, 390]) test(`every picture passes the accessibility audit at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, { width, height: 844, workbench: true, agents: 'on' });
    for (const [scene, option] of all) { await visit(page, scene, option); await audit(page, `${scene} ${option ?? ''}`); }
  });

  for (const [width, size] of [[360, '100%'], [360, '200%'], [768, '100%'], [1280, '200%']] as const) test(`every picture fits ${width} pixels with ${size} text`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, { width, height: 800, workbench: true, agents: 'on' });
    await page.evaluate(size => { document.documentElement.style.fontSize = size; }, size);
    for (const [scene, option] of all) { await visit(page, scene, option); await expect.poll(() => outside(page, '[data-overview]'), `${scene} ${option ?? ''}`).toEqual([]); }
  });

  test('every control of the Overview shows its focus and has a name', async ({ page }) => {
    await open(page, { workbench: true });
    await page.locator('[data-scene="total"]').focus();
    // A ring that shows only after a key press must show from the first stop on.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      await atRest(page);
      const stop = await page.evaluate(() => {
        const node = document.activeElement as HTMLElement;
        if (!node.closest('[data-overview]')) return null;
        const ring = [node, node.parentElement!].map(part => getComputedStyle(part)).some(style => style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2 && !/, 0\)$/.test(style.outlineColor));
        const named = (node.getAttribute('aria-labelledby') ?? '').split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim();
        return { ring, name: named || (node.getAttribute('aria-label') ?? node.innerText.trim()), part: node.outerHTML.slice(0, 140) };
      });
      if (!stop) break;
      expect(stop.ring, stop.part).toBe(true);
      expect(stop.name, stop.part).not.toBe('');
      seen.add(stop.name);
      await page.keyboard.press('Tab');
    }
    for (const name of ['Replay', 'First day', 'Last day']) expect([...seen]).toContain(name);
  });

  test('the new parts take all their paint from names', async ({ page }) => {
    await open(page, { workbench: true });
    await visit(page, 'parts', 'Models');
    await rack(page, 'Models').getByRole('button').nth(1).click();
    await atRest(page);
    expect(await unnamed(page, ['[data-stage]', '.stage-caption', '.stage-options button[aria-pressed=true]', '[data-side="models"]', '[data-side="models"] [data-side-row][aria-pressed=true]', '[data-side="models"] [data-side-row][aria-pressed=false]', '[data-side="projects"]', '[data-side="left"]', '[data-side-window]', '[data-year-strip]', '[data-overview] button[aria-label="Replay"]', '[data-overview] :is([role=slider], input[type=range])[aria-label="First day"]', '[data-overview] [role=group][aria-label="Records"] button']).catch((error: Error) => [error.message.split('\n')[0]])).toEqual([]);
  });
});
