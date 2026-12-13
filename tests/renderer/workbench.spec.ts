import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { openScene } from './navigation';

async function open(page: Page, theme: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(mockIpc, { theme });
  await page.addInitScript(() => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    const id = (n: number) => String(n).padStart(8, '0') + '-4444-4444-8444-444444444444';
    const when = Date.now() - 120000;
    const iso = new Date(when).toISOString();
    const reserves = [20, 10];
    let watch = false, ghost = true;
    core.invoke = async (command, args) => {
      if (!['change_workbench', 'load_workbench', 'list_subscriptions', 'subscription_coverage'].includes(command)) return invoke(command, args);
      const profileId = String(args.profileId);
      const work = profileId.startsWith('2');
      if (command === 'list_subscriptions') {
        return { profileId, nextCursor: null, currencies: [{ code: 'USD', scale: 2 }], records: [{
          id: id(work ? 10 : 11), revision: id(3), profileId, provider: 'openai', source: 'user_confirmed', plan: work ? 'Pro' : 'Plus',
          tier: null, currency: 'USD', price: '20.00', intervalUnit: 'month', intervalCount: 1, amountMinor: '2000', currencyScale: 2, archived: false,
          startDate: '2026-01-01', endDate: null, renewalDate: '2027-01-01', cancellationDate: null, autoRenew: true,
          createdAtUtc: iso, updatedAtUtc: iso, confirmedAtUtc: iso,
        }] };
      }
      if (command === 'subscription_coverage') return { both: 4, onlyA: 2, onlyB: 1, neither: 2, unknown: 1,
        checks: ['both','both','both','both','a','a','b','neither','neither','unknown'].map((s, i) => [when - (10 - i) * 300000, s]) };
      if (command === 'change_workbench') {
        const a = args.action as { kind: string; reserve: number; enabled: boolean; window: { role: string } };
        if (a.kind === 'watch' || a.kind === 'cancel_watch') watch = a.kind === 'watch';
        if (a.kind === 'reserve') reserves[a.window.role === 'primary' ? 0 : 1] = a.reserve;
        if (a.kind === 'ghost') ghost = a.enabled;
        return null;
      }
      const windows = [300, 10080].map((minutes, i) => {
        const remaining = (work ? [62, 41] : [8, 77])[i]!;
        const reset = when + (i ? 3 * 86400000 : 45 * 60000);
        const sample = (n: number, at: number, left: number) => ({ run: id(n), at, remaining: left, reset, generation: id(9), eligible: true, confirmedReset: false });
        const current = sample(2, when, remaining);
        const changes = Array.from({ length: 24 }, (_, j) => ({ ...sample(100 + j, when - (24 - j) * 300000, Math.min(100, remaining + 24 - j)), eligible: j !== 15, confirmedReset: j === 6 }));
        return { window: { limitId: 'codex', role: i ? 'secondary' : 'primary', minutes }, current,
          available: true, reserve: reserves[i], margin: remaining - reserves[i]!, alerts: true, watched: watch,
          ghost: !ghost || i ? null : { usualTwice: 118, differenceTwice: (remaining - 59) * 2,
            matches: [46, 53, 59, 64, 72].map((v, j) => sample(20 + j, when - (j + 1) * 18000000, v)), unstable: 0, noSample: 2 },
          weekly: { samples: 24, reached: 2, gaps: 1, crossings: 1, recoveries: 1 },
          history: { above: 4, eligible: 6, excluded: 1 }, changes, movement: null,
          weather: { points: 11, usualTwice: 12, compared: 5 } };
      });
      return { profileId, bindingId: id(1), runId: id(2), windows, blocks: [], events: [], visitedAt: null, ghost, renewal: false, truncated: false };
    };
  });
  await page.goto('/');
  await expect(page.locator('[data-leading-window]')).toBeVisible();
}
async function inspect(page: Page, label: string, width: number) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (process.env.ART_OUT) await page.screenshot({ path: process.env.ART_OUT + '/' + label + width + '.png' });
  const issues = (await new AxeBuilder({ page }).include('.stage').analyze()).violations;
  expect(issues.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}
for (const [theme, width] of [['dark',1366],['light',320]] as const) {
  test('Left, ghost evidence, margin, watch, replay and coverage at ' + width, async ({ page }) => {
    await open(page, theme, width);
    await openScene(page, 'total');
    await page.locator('[data-side-window]').first().click();
    const ghost = page.getByRole('button', { name: 'Work Five-hour usually 59%' });
    await expect(ghost).toBeVisible();
    await inspect(page, 'left', width);
    await ghost.press('Enter');
    await expect(page.getByText('+3 percentage points')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ghost).toBeFocused();
    await openScene(page, 'left', 'Planner');
    const reserve = page.getByLabel('Five-hour reserve');
    await expect(reserve).toHaveValue('20');
    await inspect(page, 'planner', width);
    await reserve.fill('70');
    await reserve.press('Enter');
    await expect(page.getByText('−8', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Notify once' }).click();
    await expect(page.getByRole('button', { name: 'Cancel watch' })).toBeVisible();
    await page.getByLabel('Block start').press('End');
    await expect(page.getByText('Reset in block')).toHaveCount(0);
    await openScene(page, 'left', 'Replay');
    await page.getByRole('slider', { name: 'Replay observation' }).press('Home');
    await expect(page.locator('.work-replay output')).toHaveText('1 / 48');
    await inspect(page, 'replay', width);
    await page.locator('.work-replay .frame').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.work-replay output')).toHaveText('1 / 48');
    await openScene(page, 'left', 'Review');
    await page.getByLabel('Compare plan').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Hide Work' }).click();
    await expect(page.getByText('2 checks lose their only qualifying plan')).toBeVisible();
    await expect(page.locator('[data-check]')).toHaveCount(10);
    await inspect(page, 'review', width);
    await page.getByRole('button', { name: 'Restore both' }).click();
    await expect(page.locator('[data-check=unknown]')).toHaveCount(1);
  });
}

test('Left keeps the selected limit readable and follows its account between tasks', async ({ page }) => {
  await open(page, 'light', 360);
  const lead = page.locator('[data-leading-window]');
  await expect(lead).toContainText('Personal');
  await expect(lead).toContainText('8%');
  await expect(page.locator('.limits-usual')).toContainText('Usually 59% at this point');
  await expect(page.locator('.limits-key')).toBeInViewport();
  const work = page.locator('[data-limit-select]').filter({ hasText: 'Work Weekly' });
  await work.press('Enter');
  await expect(lead).toContainText('41%');
  await expect(lead).not.toContainText('Lowest remaining');
  const exact = page.getByRole('button', { name: 'Work, Weekly: 41% left' });
  await expect(exact).toBeFocused();
  await expect(page.locator('[data-limits-more] summary')).toBeInViewport();
  await exact.press('Enter');
  await expect(page.getByText('41%, derived from 59% used')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(exact).toBeFocused();
  await openScene(page, 'left', 'Over time');
  await expect(page.locator('[aria-label="History account"] option:checked')).toHaveText('Work');
  await expect(page.locator('[data-quota-lines] .quota-lines-path')).toHaveCount(2);
  await openScene(page, 'left', 'Compare');
  await expect(page.locator('.spread-heading')).toContainText('36 points');
  await page.getByLabel('Compare window').selectOption({ index: 0 });
  await expect(page.locator('.spread-heading')).toContainText('54 points');
  await expect(page.locator('[data-spread-row] bdi')).toHaveText(['Work', 'Personal']);
  await page.getByRole('button', { name: 'Plan with Personal' }).click();
  const account = page.locator('select[aria-label="Workbench account"]');
  await expect(account.locator('option:checked')).toHaveText('Personal');
  await expect(page.locator('.block-result')).toContainText('Five-hour reset expected');
  await page.getByRole('button', { name: '3h', exact: true }).click();
  const start = page.getByLabel('Block start');
  await start.press('End');
  await expect(start).toHaveValue('1260');
  await expect(page.locator('.block-result')).toContainText('No scheduled reset');
  await start.press('Home');
  await expect(page.locator('.block-result')).toContainText('Five-hour reset expected');
  await openScene(page, 'left', 'Review');
  await account.selectOption({ label: 'Work' });
  await account.selectOption({ label: 'Personal' });
  await page.getByRole('button', { name: 'Replay week' }).click();
  await expect(page.locator('.work-replay output')).toHaveText('48 / 48');
  await expect(account.locator('option:checked')).toHaveText('Personal');
});

test('a paused Replay retains its evidence while a newer run is accepted on that binding', async ({ page }) => {
  await open(page, 'dark', 1360);
  await page.locator('[data-limit-select]').filter({ hasText: 'Work Five-hour' }).click();
  await openScene(page, 'left', 'Replay');
  await page.getByRole('slider', { name: 'Replay observation' }).press('Home');
  const position = page.locator('.work-replay output');
  await expect(position).toHaveText('1 / 48');
  await expect(page.locator('.work-replay .frame')).toContainText('86%');
  type Session = {
    __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } };
    refresh: { quota: boolean; waiting: boolean; done: boolean; release: () => void };
  };
  await page.evaluate(() => {
    const browser = window as unknown as Session;
    const core = browser.__TAURI__.core, invoke = core.invoke;
    const run = '00000930-4444-4444-8444-444444444444';
    const at = Date.now() - 30_000;
    const wait = new Promise<void>(release => {
      browser.refresh = { quota: false, waiting: false, done: false, release };
    });
    core.invoke = async (command, args) => {
      const response = await invoke(command, args);
      if (command === 'load_monitoring') return { ...response as object, readingRevision: '00000931-4444-4444-8444-444444444444' };
      if (!String(args?.profileId).startsWith('2')) return response;
      if (command === 'load_profile_quota') {
        const quota = response as import('../../desktop/src/contracts').SavedProfileQuota;
        quota.collectionRunId = run;
        quota.observedAtUtc = new Date(at).toISOString();
        for (const w of [quota.limits[0]!.primary!, quota.limits[0]!.secondary!]) {
          w.usedPercent++; w.derivedRemainingPercent--;
        }
        browser.refresh.quota = true;
      }
      if (command === 'load_workbench') {
        const report = response as import('../../desktop/src/workbench/contract').Report;
        report.runId = run;
        for (const w of report.windows) {
          const sample = { ...w.current!, run, at, remaining: w.current!.remaining - 1 };
          w.current = sample; w.changes.push(sample);
          if (w.margin !== null) w.margin--;
          if (w.ghost?.differenceTwice != null) w.ghost.differenceTwice -= 2;
        }
        browser.refresh.waiting = true;
        await wait;
        browser.refresh.done = true;
      }
      return response;
    };
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(() => {
    const { refresh } = window as unknown as Session;
    return refresh.quota && refresh.waiting;
  });
  await expect(position).toHaveText('1 / 48');
  await page.evaluate(() => (window as unknown as Session).refresh.release());
  await page.waitForFunction(() => (window as unknown as Session).refresh.done);
  await expect(position).toHaveText('1 / 48');
  await expect(page.locator('.work-replay .frame')).toContainText('86%');
  await page.getByRole('button', { name: 'Now', exact: true }).click();
  await expect(position).toHaveText('50 / 50');
  await expect(page.locator('.work-replay .frame')).toContainText('40%');
});

test('first use shows one limit, keeps the reset and planner in view, and returns by keyboard', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T13:34:00.000Z'));
  await open(page, 'dark', 1280);
  await expect(page.locator('[data-scene-bar] [data-scene]')).toHaveText(['Limits', 'Usage']);
  const hero = page.locator('[data-leading-window]');
  const plan = page.getByRole('button', { name: 'Plan a work block', exact: true });
  const menu = page.locator('[data-limits-more] summary');
  const back = page.getByRole('button', { name: 'Back to Limits' });
  await expect(hero).toContainText('Personal');
  await expect(hero).toContainText('Five-hour limit');
  await expect(hero.locator('.leading-number')).toContainText('8% left');
  await expect(hero.locator('.limits-deadline')).toContainText('Resets in 40m');
  await expect(hero.locator('time')).toContainText('7:44 PM');
  await expect(page.locator('.limits-usual')).toContainText('51 points below usual');
  await expect(page.locator('[data-limit-select]')).toHaveCount(3);
  await expect(page.locator('[data-limit-select]').first()).toContainText('Personal Weekly');
  await expect(page.locator('[data-stage=left]')).toHaveAttribute('data-stage-squares', '100');
  await expect(page.locator('[data-limit-view=review]')).toBeHidden();
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const item of [hero, plan, page.locator('.limits-key'), page.locator('[data-stage=left] canvas')]) {
      await expect(item).toBeInViewport({ ratio: .99 });
    }
    // A large Ghost gap must not turn its hollow cells into extra capacity.
    await expect.poll(() => page.locator('[data-stage=left] canvas').evaluate(node => {
      const canvas = node as HTMLCanvasElement;
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
      let filled = 0;
      for (let i = 0; i < 100; i++) {
        const x = Math.floor((i % 10 + .5) * width / 10);
        const y = Math.floor((Math.floor(i / 10) + .5) * height / 10);
        if (pixels[(y * width + x) * 4 + 3]! > 128) filled++;
      }
      return filled;
    })).toBe(8);
    if (process.env.ART_OUT) await page.screenshot({ path: process.env.ART_OUT + '/start-' + width + '.png' });
  }

  await plan.press('Enter');
  const picker = page.getByRole('combobox', { name: 'Workbench account' });
  await expect(picker).toBeFocused();
  await expect(picker.locator('option:checked')).toHaveText('Personal');
  await expect(page.locator('.block-result')).toContainText('Five-hour reset expected');
  await back.press('Enter');
  await expect(plan).toBeFocused();
  await menu.press('Enter');
  await expect(page.locator('[data-limit-view=time]')).toBeVisible();
  await menu.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.locator('[data-limit-view=time]')).toBeHidden();
  await menu.press('Enter');
  await page.locator('[data-limit-view=time]').press('Enter');
  await expect(page.getByRole('combobox', { name: 'History account' })).toBeFocused();
  await back.press('Enter');
  await expect(hero.locator('.leading-number')).toBeFocused();
  await page.locator('[data-limit-compare]').press('Enter');
  await expect(page.locator('.spread-heading')).toContainText('54 points');
  await back.press('Enter');
  await menu.press('Enter');
  await page.getByRole('checkbox', { name: /Ghost Mode/ }).uncheck();
  await expect(page.locator('.limits-usual')).toHaveCount(0);
  await expect(hero.locator('.leading-number')).toContainText('8% left');
  await page.getByRole('checkbox', { name: /Ghost Mode/ }).check();
  await expect(page.locator('.limits-usual')).toContainText('Usually 59% at this point');
  await menu.press('Escape');
  await page.locator('[data-scene="left"]').press('ArrowRight');
  await expect(page.locator('[data-scene="total"]')).toBeFocused();
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
});

for (const scenario of ['stale', 'delayed'] as const) {
  test('the opening scene respects ' + (scenario === 'stale' ? 'stale or unverified readings' : 'Usage interaction before limits arrive'), async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(mockIpc, { theme: 'light' });
    await page.addInitScript(scenario => {
      const core = (window as unknown as { __TAURI__: { core: { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
      const invoke = core.invoke;
      const release = new Promise<void>(resolve => window.addEventListener('show-readings', () => resolve(), { once: true }));
      core.invoke = async (cmd, args) => {
        const value = await invoke(cmd, args);
        if (cmd !== 'load_profile_quota') return value;
        if (scenario === 'delayed') { await release; return value; }
        // An unmatched Work reading must not mask a stale Personal reading.
        return String(args.profileId).startsWith('2')
          ? { ...value as object, profileId: '33333333-3333-4333-8333-333333333333' }
          : { ...value as object, freshness: 'stale' };
      };
    }, scenario);
    await page.goto('/');
    const dashboard = page.locator('[data-overview]');
    if (scenario === 'delayed') {
      await expect(dashboard).toHaveAttribute('aria-busy', 'true');
      await page.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: '7 days' }).click();
      await page.evaluate(() => window.dispatchEvent(new Event('show-readings')));
    }
    await expect(dashboard).toHaveAttribute('aria-busy', 'false');
    await expect(dashboard).toHaveAttribute('data-overview-scene', 'total');
    if (scenario === 'delayed') await expect(page.getByRole('button', { name: '7 days', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await openScene(page, 'left');
    const hero = page.locator('[data-leading-window]');
    await expect(hero).toContainText('Personal');
    await expect(hero.locator('.leading-number')).toContainText(scenario === 'stale' ? '8% last saved' : '8% left');
    await expect(page.locator('.limits-usual')).toHaveCount(0);
  });
}
