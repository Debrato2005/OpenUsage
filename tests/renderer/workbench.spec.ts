import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { openScene } from './navigation';

async function open(page: Page, theme: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(mockIpc, { theme });
  await page.goto('/');
  await expect(page.locator('[data-side-window]').first()).toBeVisible();
  await page.evaluate(() => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    const id = (n: number) => String(n).padStart(8, '0') + '-4444-4444-8444-444444444444';
    const when = Date.now() - 120000;
    const iso = new Date(when).toISOString();
    const reserves = [20, 10];
    let watch = false, ghost = true, weather = false;
    const seen = new Set<string>();
    core.invoke = async (command, args) => {
      if (command === 'exchange_weather') return { voted: false, groups: weather ? [...seen].map(profileId => profileId.startsWith('2')
        ? { provider: 'codex', plan: 'pro', minutes: 300, profileIds: [profileId], report: { status: 'not_enough' } }
        : { provider: 'codex', plan: 'plus', minutes: 300, profileIds: [profileId], report: { status: 'reported', blockStart: new Date(when).toISOString(), sharePercent: 35, unusual: true } }) : [] };
      if (!['change_workbench', 'load_workbench', 'list_subscriptions', 'subscription_coverage'].includes(command)) return invoke(command, args);
      const profileId = String(args.profileId);
      seen.add(profileId);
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
        if (a.kind === 'weather') weather = a.enabled;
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
            matches: [46, 53, 59, 64, 72].map((v, j) => sample(20 + j, when - (j + 1) * 18000000, v)), unstable: 0, noSample: 2,
            unusual: remaining < 46 ? 'below' : null },
          weekly: { samples: 24, reached: 2, gaps: 1, crossings: 1, recoveries: 1 },
          history: { above: 4, eligible: 6, excluded: 1 }, changes, movement: null,
          prediction: i ? { kind: 'lasts', windows: 3 } : work ? { kind: 'pace', at: when + 92 * 60000, windows: 3 }
            : { kind: 'range', low: when + 20 * 60000, high: when + 35 * 60000, windows: 12 } };
      });
      return { profileId, bindingId: id(1), runId: id(2), windows, blocks: [], events: [], visitedAt: null, ghost, renewal: false, weather, truncated: false };
    };
  });
}
async function inspect(page: Page, label: string, width: number) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (process.env.ART_OUT) await page.screenshot({ path: process.env.ART_OUT + '/' + label + width + '.png' });
  const issues = (await new AxeBuilder({ page }).include('.stage').analyze()).violations;
  expect(issues.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}
for (const [theme, width] of [['dark', 1366], ['light', 320]] as const) {
  test('Left, ghost evidence, margin, watch, replay and coverage at ' + width, async ({ page }) => {
    await open(page, theme, width);
    await page.locator('[data-side-window]').first().click();
    const ghost = page.getByRole('button', { name: 'Work Five-hour usually 59%' });
    await expect(ghost).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ghost Mode: On' })).toBeVisible();
    await page.getByRole('button', { name: 'How Ghost Mode works' }).click();
    await expect(page.getByText('A filled square with a blue edge is above usual. An empty one with a blue edge is below usual.')).toBeVisible();
    await page.keyboard.press('Escape');
    await inspect(page, 'left', width);
    await ghost.press('Enter');
    await expect(page.getByText('+3 percentage points')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ghost).toBeFocused();
    await openScene(page, 'left', 'Plan');
    const reserve = page.getByLabel('Five-hour reserve');
    await expect(reserve).toHaveValue('20');
    await inspect(page, 'plan', width);
    await reserve.fill('70');
    await reserve.press('Enter');
    await expect(page.getByText('−8', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Notify once' }).click();
    await expect(page.getByRole('button', { name: 'Cancel watch' })).toBeVisible();
    await page.getByLabel('Block start').press('End');
    await expect(page.getByText('Reset in block')).toHaveCount(0);
    await openScene(page, 'left', 'History');
    await page.getByRole('slider', { name: 'Replay observation' }).press('Home');
    await expect(page.locator('.work-replay output')).toHaveText('1 / 48');
    await page.locator('.work-replay .frame').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.work-replay output')).toHaveText('1 / 48');
    await page.getByLabel('Compare plan').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Hide Work' }).click();
    await expect(page.getByText('2 checks lose their only qualifying plan')).toBeVisible();
    await expect(page.locator('[data-check]')).toHaveCount(10);
    await inspect(page, 'history', width);
    await page.getByRole('button', { name: 'Restore both' }).click();
    await expect(page.locator('[data-check=unknown]')).toHaveCount(1);
  });
}

test('Left follows the tightest window until the user pins a different one', async ({ page }) => {
  await open(page, 'dark', 1538);
  await openScene(page, 'left', 'Squares');
  const lead = page.locator('[data-leading-window]');
  const grids = page.locator('[data-stage-label^="n:window:"]');
  await expect(grids).toHaveCount(4);
  await expect(lead).toContainText('Lowest remaining');
  await expect(lead).toContainText('Personal');
  await expect(lead).toContainText('8% left');
  await expect(lead).toContainText('59% usual');
  await expect(lead.locator('.unusual-badge')).toHaveText('Unusual');
  await expect(lead.locator('[data-prediction=range]')).toContainText('Runs out');
  await expect(page.locator('[data-stage-label^="predict:"] [data-prediction=pace]')).toHaveText('Out in ~1h30');
  await expect(page.locator('[data-stage-label^="predict:"] [data-prediction=lasts]')).toHaveCount(2);
  await expect(lead.locator('.limits-weather')).toHaveCount(0);
  await lead.getByRole('button', { name: 'Community Weather: Off' }).click();
  await expect(lead.locator('.limits-weather')).toHaveText('Weather: 35% of plus users see unusual drain · Unusual');
  await lead.getByRole('button', { name: /59% usual/ }).press('Enter');
  await expect(page.getByText('Less left than in 9 of 10 matched windows, two readings in a row')).toBeVisible();
  await expect(page.getByText('−51 percentage points')).toBeVisible();
  await page.keyboard.press('Escape');
  await grids.first().press('Enter');
  await expect(lead).toContainText('Work');
  await expect(lead).toContainText('62% left');
  await expect(lead.locator('.limits-weather')).toHaveText('Weather: not enough reports yet');
  await lead.getByRole('button', { name: 'Ghost Mode: On' }).click();
  await expect(page.locator('[data-stage-label^="ghost:"]')).toHaveCount(0);
  await expect(lead).not.toContainText('59% usual');
  await lead.getByRole('button', { name: 'Unpin' }).click();
  await expect(lead).toContainText('8% left');
  await lead.getByRole('button', { name: 'Ghost Mode: Off' }).click();
  await expect(page.locator('[data-stage-label^="ghost:"]')).toHaveCount(2);
  await expect(page.locator('[data-stage="left"]')).toHaveAttribute('data-stage-squares', '400');
});
