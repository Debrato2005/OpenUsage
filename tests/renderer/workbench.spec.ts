import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockIpc } from './explore-fixture';
import { openScene } from './navigation';
import { FIXED_NOW, fixClock } from './fixed-inputs';

async function open(page: Page, theme: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page);
  await page.addInitScript(mockIpc, { theme });
  await page.goto('/');
  await expect(page.locator('[data-side-window]').first()).toBeVisible();
  await page.evaluate(now => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    const id = (n: number) => String(n).padStart(8, '0') + '-4444-4444-8444-444444444444';
    const when = now - 120000;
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
            matches: [46, 49, 53, 56, 59, 59, 62, 64, 69, 72].map((v, j) => sample(20 + j, when - (j + 1) * 18000000, v)), unstable: 0, noSample: 2,
            unusual: remaining < 46 ? 'below' : null },
          weekly: { samples: 24, reached: 2, gaps: 1, crossings: 1, recoveries: 1 },
          history: { above: 4, eligible: 6, excluded: 1 }, changes, movement: null,
          prediction: i ? { kind: 'lasts', windows: 3 } : work ? { kind: 'pace', at: when + 92 * 60000, windows: 3 }
            : { kind: 'range', low: when + 20 * 60000, high: when + 35 * 60000, windows: 12 } };
      });
      return { profileId, bindingId: id(1), runId: id(2), windows, blocks: [], events: [], visitedAt: null, ghost, renewal: false, weather, truncated: false };
    };
  }, FIXED_NOW);
}
/** SC-056 item 3: turning Weather on first explains what is shared. */
async function turnOnWeather(page: Page) {
  await page.locator('[data-leading-window]').getByRole('button', { name: 'Community Weather: Off' }).click();
  await page.getByRole('dialog', { name: 'Community Weather' }).getByRole('button', { name: 'Turn on Weather' }).click();
  await expect(page.getByRole('dialog', { name: 'Community Weather' })).toHaveCount(0);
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
  await turnOnWeather(page);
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
  await expect(lead.locator('.limits-weather')).toHaveText('Weather: not enough reports yet');
  await lead.getByRole('button', { name: 'Unpin' }).click();
  await expect(lead).toContainText('8% left');
  await lead.getByRole('button', { name: 'Ghost Mode: Off' }).click();
  await expect(page.locator('[data-stage-label^="ghost:"]')).toHaveCount(2);
  await expect(page.locator('[data-stage="left"]')).toHaveAttribute('data-stage-squares', '400');
});

// SC-056 item 2: five windows are enough for the usual value and not for the badge.
test('five finished windows show the usual value without a badge', async ({ page }) => {
  await open(page, 'dark', 1366);
  await page.evaluate(() => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: unknown) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    core.invoke = async (command, args) => {
      const value = await invoke(command, args);
      if (command === 'load_workbench') for (const { ghost } of (value as { windows: { ghost: { matches: unknown[]; unusual: unknown } | null }[] }).windows) {
        if (ghost) Object.assign(ghost, { matches: [0, 2, 4, 7, 9].map(n => ghost.matches[n]), unusual: null });
      }
      return value;
    };
  });
  await openScene(page, 'left', 'Squares');
  const lead = page.locator('[data-leading-window]');
  await expect(lead).toContainText('8% left');
  await expect(lead).toContainText('59% usual');
  await expect(lead).toContainText('51 points below usual');
  await expect(page.locator('[data-stage-label^="ghost:"]')).toHaveCount(2);
  await expect(page.locator('.unusual-badge')).toHaveCount(0);
});

// SC-056 item 3 and OU-INS-005. The person reads what is shared, then decides.
test('Weather explains what it shares before it turns on, and closing the explanation sends nothing', async ({ page }) => {
  await open(page, 'dark', 1366);
  await page.evaluate(() => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    const sent: string[] = [];
    Object.assign(window, { weatherCalls: sent });
    core.invoke = (command, args) => {
      if (command === 'exchange_weather') sent.push(command);
      if (command === 'change_workbench') sent.push(JSON.stringify(args.action));
      return invoke(command, args);
    };
  });
  const calls = () => page.evaluate(() => (window as unknown as { weatherCalls: string[] }).weatherCalls);
  await openScene(page, 'left', 'Squares');
  const lead = page.locator('[data-leading-window]');
  const off = lead.getByRole('button', { name: 'Community Weather: Off' });
  const dialog = page.getByRole('dialog', { name: 'Community Weather' });
  await off.press('Enter');
  await expect(dialog).toBeVisible();
  for (const fact of [
    /yes or no/i, // One answer for each limit, not an amount.
    /unusual/i, // What the answer says.
    /provider/i, /plan/i, /window/i, // The group of the answer.
    /(three|3)[ -]hours?/i,
    /(24 hours|one day|a day)/i, // When the service deletes the answer.
    /Rank/, // An answer needs a Rank sign-in.
  ]) await expect(dialog).toContainText(fact);
  expect((await new AxeBuilder({ page }).include('dialog[open], [role=dialog]').analyze()).violations.map(v => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(off).toBeFocused();
  expect(await calls()).toEqual([]);

  await turnOnWeather(page);
  await expect(lead.getByRole('button', { name: 'Community Weather: On' })).toBeVisible();
  await expect(lead.getByRole('button', { name: 'Ghost Mode: On' })).toBeVisible();
  const changes = (await calls()).filter(call => call !== 'exchange_weather').map(call => JSON.parse(call) as unknown);
  expect(changes.length).toBeGreaterThan(0);
  for (const change of changes) expect(change).toEqual({ kind: 'weather', enabled: true });
  // Leaving is immediate.
  await lead.getByRole('button', { name: 'Community Weather: On' }).click();
  await expect(off).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

type InsightsOptions = {
  nowIso: string;
  zone: string;
  weeklyResetIso?: string;
  weeklyResetState?: 'expected' | 'due' | 'unconfirmed' | 'confirmed';
  weeklyAvailable?: boolean;
  weatherMode?: 'empty' | 'reject';
  predictionOffsetsMs?: [number, number | null];
  multiScope?: boolean;
};

async function openFixed(page: Page, options: InsightsOptions) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(options.nowIso));
  await page.addInitScript(mockIpc, { theme: 'dark' });
  await page.addInitScript(opts => {
    const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
    const invoke = core.invoke;
    const id = (n: number) => String(n).padStart(8, '0') + '-4444-4444-8444-444444444444';
    const profileId = '22222222-2222-4222-8222-222222222222';
    const nowMs = Date.parse(opts.nowIso);
    const nowSec = Math.floor(nowMs / 1000);
    const observedMs = nowMs - 120_000;
    const observedIso = new Date(observedMs).toISOString();
    const primaryResetSec = nowSec + 3 * 3600;
    const weeklyResetSec = Math.floor(Date.parse(opts.weeklyResetIso ?? new Date(nowMs + 22 * 3600_000).toISOString()) / 1000);
    const weeklyState = opts.weeklyResetState ?? 'expected';
    const weeklyAvailable = opts.weeklyAvailable ?? true;
    const [lowOffset, highOffset] = opts.predictionOffsetsMs ?? [46 * 60_000, 59 * 60_000];
    let weather = false;
    core.invoke = async (command, args) => {
      if (command === 'load_time_zone') return { timeZone: opts.zone };
      if (command === 'list_profiles') return { activeProfiles: 1, profiles: [{ id: profileId, label: 'Personal', environment: 'native', archived: false, connectionState: 'connected' }] };
      if (command === 'load_profile_quota') return {
        profileId, bindingId: id(1), collectionRunId: id(2), providerVersion: '0.163.0', sourceKind: 'test_fixture',
        observedAtUtc: observedIso, identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'running',
        accepted: true, coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope',
        audit: { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' }, freshness: 'fresh',
        availableResetCredits: null, resetCreditDetails: null,
        limits: [{
          limitId: 'codex', limitName: 'Codex', reachedType: null, monthlyCreditLimit: null, spendControlReached: null,
          primary: { usedPercent: 52, derivedRemainingPercent: 48, windowDurationMins: 300, resetsAtUnix: primaryResetSec, label: 'Five-hour', resetState: 'confirmed' },
          secondary: { usedPercent: 40, derivedRemainingPercent: 60, windowDurationMins: 10080, resetsAtUnix: weeklyResetSec, label: 'Weekly', resetState: weeklyState },
        }],
      };
      if (command === 'exchange_weather') {
        if (opts.weatherMode === 'reject') throw new Error('unavailable');
        return { voted: false, groups: [] };
      }
      if (command === 'change_workbench') {
        const action = args.action as { kind: string; enabled: boolean };
        if (action.kind === 'weather') weather = action.enabled;
        return null;
      }
      if (command === 'load_local_usage' && opts.multiScope) {
        const result = await invoke(command, args) as { scopes?: unknown[] };
        return {
          ...result,
          scopes: [
            { id: 'combined', kind: 'combined', tool: null, timeZone: null, folder: null, totalTokens: null },
            { id: 'grouped:claude', kind: 'grouped', tool: 'claude', timeZone: 'Asia/Kolkata', folder: null, totalTokens: '60' },
            { id: 'unplaced:codex', kind: 'unplaced', tool: 'codex', timeZone: null, folder: null, totalTokens: '40' },
          ],
        };
      }
      if (command === 'load_workbench') {
        const sample = (at: number, remaining: number, reset: number) => ({ run: id(2), at, remaining, reset, generation: id(9), eligible: true, confirmedReset: false });
        return {
          profileId, bindingId: id(1), runId: id(2), blocks: [], events: [], visitedAt: null, ghost: true, renewal: false, weather, truncated: false,
          windows: [
            {
              window: { limitId: 'codex', role: 'primary', minutes: 300 },
              current: sample(observedMs, 48, primaryResetSec * 1000), available: true, reserve: 20, margin: 28, alerts: false, watched: false,
              ghost: null, weekly: { samples: 1, reached: 0, gaps: 0, crossings: 0, recoveries: 0 }, history: { above: null, eligible: 0, excluded: 0 },
              changes: [sample(observedMs, 48, primaryResetSec * 1000)], movement: null,
              prediction: { kind: 'range', low: nowMs + lowOffset, high: highOffset === null ? null : nowMs + highOffset, windows: 12 },
            },
            {
              window: { limitId: 'codex', role: 'secondary', minutes: 10080 },
              current: { ...sample(observedMs, 60, weeklyResetSec * 1000), eligible: weeklyAvailable },
              available: weeklyAvailable, reserve: null, margin: null, alerts: false, watched: false,
              ghost: null, weekly: { samples: 1, reached: 0, gaps: 0, crossings: 0, recoveries: 0 }, history: { above: null, eligible: 0, excluded: 0 },
              changes: [{ ...sample(observedMs, 60, weeklyResetSec * 1000), eligible: weeklyAvailable }], movement: null, prediction: null,
            },
          ],
        };
      }
      return invoke(command, args);
    };
  }, options);
  await page.goto('/');
  await expect(page.locator('[data-side-window]').first()).toBeVisible();
}

test.describe('reset-due consistency, Weather fallback and midnight ranges', () => {
  test.use({ timezoneId: 'Asia/Kolkata' });

  for (const weeklyAvailable of [false, true]) {
    test(`overdue unconfirmed weekly reset stays consistent between Squares and Plan (available=${weeklyAvailable})`, async ({ page }) => {
      await openFixed(page, {
        nowIso: '2026-12-18T23:20:00.000Z',
        zone: 'Asia/Kolkata',
        weeklyResetIso: '2026-12-19T21:42:00.000Z',
        weeklyResetState: 'due',
        weeklyAvailable,
      });
      await openScene(page, 'left', 'Squares');
      await page.locator('[data-stage-label^="n:window:"]').nth(1).press('Enter');
      const lead = page.locator('[data-leading-window]');
      await expect(lead).toContainText('Weekly');
      await expect(lead.locator('.limits-deadline strong')).toHaveText('Reset due');
      await expect(lead.locator('.limits-deadline time')).toHaveText(/Dec 20, 3:12\sAM reported/);

      await openScene(page, 'left', 'Plan');
      const weekly = page.getByRole('region', { name: 'codex · Weekly' });
      await expect(weekly.locator('.rule-reset span')).toHaveText('Reset due');
      await expect(weekly.locator('.rule-reset b')).toHaveText(/Dec 20, 2026, 3:12\sAM/);
      await page.getByLabel('Block duration').getByRole('button', { name: '8h' }).click();
      await page.getByLabel('Block start').press('End');
      await expect(page.locator('.block-result')).toContainText('0 resets in block');
      await expect(weekly).not.toHaveAttribute('data-reset-inside', 'true');
    });
  }

  for (const weatherMode of ['empty', 'reject'] as const) {
    test(`opted-in Weather shows Weather unavailable when exchange returns ${weatherMode}`, async ({ page }) => {
      await openFixed(page, { nowIso: '2026-12-18T23:20:00.000Z', zone: 'Asia/Kolkata', weatherMode });
      await openScene(page, 'left', 'Squares');
      const lead = page.locator('[data-leading-window]');
      await expect(lead.locator('.limits-weather')).toHaveCount(0);
      await turnOnWeather(page);
      await expect(lead.locator('.limits-weather')).toHaveText('Weather unavailable');
      await lead.getByRole('button', { name: 'Community Weather: On' }).click();
      await expect(lead.locator('.limits-weather')).toHaveCount(0);
    });
  }

  test('prediction range includes the next calendar date when crossing midnight in Asia/Kolkata', async ({ page }) => {
    await openFixed(page, { nowIso: '2026-12-18T17:40:00.000Z', zone: 'Asia/Kolkata' });
    await openScene(page, 'left', 'Squares');
    await expect(page.locator('[data-leading-window] [data-prediction=range]')).toHaveText(/Runs out 11:56\sPM–Dec 19, 12:09\sAM/);
  });

  test('Scan local logs and Combined history match the square hairline toolbar geometry', async ({ page }) => {
    await openFixed(page, { nowIso: '2026-12-18T23:20:00.000Z', zone: 'Asia/Kolkata', multiScope: true });
    const scan = page.locator('.deck-tools [data-scan-logs]');
    await expect(scan).toBeVisible();
    const scanStyle = await scan.evaluate(el => {
      const style = getComputedStyle(el);
      const sibling = document.querySelector('.deck-tools .viz-segmented .coss-button');
      return { radius: style.borderRadius, height: style.height, siblingHeight: sibling ? getComputedStyle(sibling).height : null };
    });
    expect(scanStyle.radius).toBe('0px');
    expect(scanStyle.height).toBe(scanStyle.siblingHeight);

    await openScene(page, 'sessions');
    const trigger = page.locator('.ledger-tools [data-slot="select-trigger"]');
    await expect(trigger).toBeVisible();
    const triggerStyle = await trigger.evaluate(el => {
      const style = getComputedStyle(el);
      const search = document.querySelector('.ledger-tools .ledger-search');
      return { radius: style.borderRadius, height: style.height, searchHeight: search ? getComputedStyle(search).height : null };
    });
    expect(triggerStyle.radius).toBe('0px');
    expect(triggerStyle.height).toBe(triggerStyle.searchHeight);

    await openScene(page, 'table');
    const tableTrigger = page.locator('.ledger-rows-head [data-slot="select-trigger"]');
    await expect(tableTrigger).toBeVisible();
    const tableTriggerStyle = await tableTrigger.evaluate(el => {
      const style = getComputedStyle(el);
      const sibling = document.querySelector('.ledger-rows-head .viz-segmented .coss-button');
      return { radius: style.borderRadius, height: style.height, siblingHeight: sibling ? getComputedStyle(sibling).height : null };
    });
    expect(tableTriggerStyle.radius).toBe('0px');
    expect(tableTriggerStyle.height).toBe(tableTriggerStyle.siblingHeight);
  });
});

test.describe('midnight range in UTC', () => {
  test.use({ timezoneId: 'UTC' });

  test('prediction range includes the next calendar date when crossing midnight in UTC', async ({ page }) => {
    await openFixed(page, { nowIso: '2026-12-18T23:26:00.000Z', zone: 'UTC' });
    await openScene(page, 'left', 'Squares');
    await expect(page.locator('[data-leading-window] [data-prediction=range]')).toHaveText(/Runs out Dec 19, 12:12\sAM–Dec 19, 12:25\sAM/);
  });

  // SC-058, answer 2: most past windows ran out and some lasted.
  test('a range that reaches the reset shows its start and "or at reset"', async ({ page }) => {
    await openFixed(page, { nowIso: '2026-12-18T10:00:00.000Z', zone: 'UTC', predictionOffsetsMs: [46 * 60_000, null] });
    await openScene(page, 'left', 'Squares');
    await expect(page.locator('[data-leading-window] [data-prediction=range]')).toHaveText(/^Runs out 10:46\sAM or at reset$/);
  });
});
