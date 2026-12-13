import { expect, test, type Page } from '@playwright/test';
import type { SavedProfileQuota } from '../../desktop/src/contracts';
import { mockIpc } from './explore-fixture';
import { openScene } from './navigation';

const stage = '[data-stage="left"]';
const values = '[data-stage-label^="v:window:"]';
const gauges = '[data-side-window]';
const detail = '[data-detail-panel][open]';

type Variant = 'normal' | 'many' | 'partial' | 'empty';

// Only vary the synthetic saved response. Contract validation, reading
// state, pin routing, canvas drawing and the details use production code.
function changeQuota(variant: Variant) {
  type Core = { invoke: (command: string, args: unknown) => Promise<unknown> };
  const core = (window as unknown as { __TAURI__: { core: Core } }).__TAURI__.core;
  const original = core.invoke;
  core.invoke = async (command, args) => {
    const response = await original(command, args);
    if (command !== 'load_profile_quota' || variant === 'normal') return response;
    const saved = response as SavedProfileQuota;
    const limit = saved.limits[0]!;
    if (variant === 'many') {
      saved.limits = Array.from({ length: 9 }, (_, i) => ({ ...limit, limitId: `limit-${i}`, limitName: `Limit ${i + 1}` }));
      return saved;
    }
    if (variant === 'empty' || saved.profileId.startsWith('6')) return null;
    saved.freshness = 'stale';
    Object.assign(limit.primary!, { usedPercent: 100, derivedRemainingPercent: 0, resetsAtUnix: null });
    Object.assign(limit.secondary!, { resetState: 'unconfirmed' });
    return saved;
  };
}

async function open(page: Page, variant: Variant = 'normal') {
  await page.setViewportSize({ width: 1360, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript({ content: `(${mockIpc.toString()})({ theme: 'dark' }); (${changeQuota.toString()})(${JSON.stringify(variant)});` });
  await page.goto('/');
  await expect(page.locator('[data-stage="total"]')).toBeVisible();
}

test('a sidebar window opens the correct squares, details and planning account without changing the period', async ({ page }) => {
  await open(page);
  const gauge = page.locator(gauges).nth(2);
  await expect(gauge).toHaveAccessibleName(/Personal.*Five-hour.*8%/);
  await gauge.press('Enter');
  await expect(page.locator(stage)).toHaveAttribute('data-stage-squares', '400');
  await expect(gauge).toHaveAttribute('aria-pressed', 'true');
  const number = page.locator(values).nth(2);
  await number.press('Enter');
  await expect(page.locator(detail)).toContainText('8%, derived from 92% used');
  await expect(page.locator(detail)).toContainText('Ghost Mode');
  await page.keyboard.press('Escape');
  await expect(number).toBeFocused();
  await expect(gauge).toHaveAttribute('aria-pressed', 'true');
  await openScene(page, 'left', 'Planner');
  await expect(page.getByRole('combobox', { name: 'Planning account' }).locator('option:checked')).toHaveText('Personal');
  await gauge.click();
  await expect(page.locator(stage)).toHaveAttribute('data-stage-option', 'squares');
  await expect(gauge).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(gauge).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: '30 days', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const calls = await page.evaluate(() => (window as unknown as { exploreCalls: { command: string }[] }).exploreCalls);
  expect(calls.some(call => call.command === 'load_profile_quota_history')).toBe(false);
});

test('all views remain discoverable and no quota number sits under the view selector', async ({ page }) => {
  await open(page);
  await openScene(page, 'left');
  for (const [width, height] of [[1360, 840], [1280, 720], [840, 800], [600, 700], [360, 800], [320, 620]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      const scene = document.querySelector('[data-stage="left"]')!.getBoundingClientRect();
      const options = document.querySelector('.stage-options')!.getBoundingClientRect();
      const key = document.querySelector('.left-key')!.getBoundingClientRect();
      const controls = document.querySelector('.left-tools')!.getBoundingClientRect();
      const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const clipped = [...document.querySelectorAll<HTMLElement>('[data-scene-bar] [data-scene]')].filter(el => {
        const box = el.getBoundingClientRect();
        return box.left < 0 || box.right > innerWidth || el.scrollWidth > el.clientWidth + 1;
      });
      const obstructed = [...document.querySelectorAll('[data-stage-label]')].filter(el => {
        const box = el.getBoundingClientRect();
        return overlaps(box, options) || overlaps(box, key) || overlaps(box, controls) || box.right > scene.right + 1 || box.bottom > scene.bottom + 1;
      });
      return [...clipped, ...obstructed].map(el => el.textContent);
    }), { message: `${width} × ${height}` }).toEqual([]);
  }
});

test('zero, stale, unconfirmed and missing stay distinct', async ({ page }) => {
  await open(page, 'partial');
  await openScene(page, 'left');
  await expect(page.locator(stage)).toHaveAttribute('data-stage-squares', '200');
  await expect(page.locator(values).first()).toHaveAccessibleName(/0% left, Stale/);
  await expect(page.locator(stage)).toContainText('Reset unknown');
  await expect(page.locator(stage)).toContainText('Reset unconfirmed');
  await page.getByRole('button', { name: '1 unavailable' }).click();
  await expect(page.locator(detail)).toContainText('Personal');
  await page.keyboard.press('Escape');
  await page.locator(values).first().click();
  await expect(page.locator(detail)).toContainText('0%, derived from 100% used');
});

test('an empty account presents a route to the missing details, never a full or zero waffle', async ({ page }) => {
  await open(page, 'empty');
  await openScene(page, 'left');
  await expect(page.locator(stage)).toHaveAttribute('data-stage-squares', '0');
  await expect(page.locator(values)).toHaveCount(0);
  await expect(page.locator(stage)).toContainText('No saved quota');
  await page.getByRole('button', { name: '2 unavailable' }).click();
  await expect(page.locator(detail)).toContainText('Work');
  await expect(page.locator(detail)).toContainText('Personal');
});

test('all 36 windows are reachable with one mark per point and no hidden 32-window cap', async ({ page }) => {
  await open(page, 'many');
  await openScene(page, 'left');
  await expect(page.locator(`${stage} table tbody tr`)).toHaveCount(36);
  const next = page.getByRole('button', { name: 'Next windows' });
  await next.press('Enter');
  await expect(page.locator(values).first()).toHaveAccessibleName(/Work.*Limit 3.*Five-hour/);
  await page.locator(gauges).last().click();
  await expect(page.locator(values).last()).toHaveAccessibleName(/Personal.*Limit 9.*Weekly/);
  await expect(page.locator(stage)).toHaveAttribute('data-stage-squares', '400');
  await expect(next).toBeDisabled();
  await page.getByRole('button', { name: 'Previous windows' }).click();
  await expect(page.locator(values).last()).toHaveAccessibleName(/Personal.*Limit 7.*Weekly/);
  await expect(page.locator(gauges).last()).toHaveAttribute('aria-pressed', 'false');
});
