import { expect, test, type Locator, type Page } from '@playwright/test';
import { key, openSettings, pane, sent, type SettingsScenario, type SettingsWindow } from './settings-p4-fixture';

// SC-061 point 1 and OU-ALERT-001: the two levels of the alerts. Synthetic IPC only.
// These cases say nothing about the alerts that go out. tests/native/alert-levels.mjs proves the same two fields in the app, and both must pass together.
const names = { low: 'Low', veryLow: 'Very low' } as const;
const range = { low: [11, 50], veryLow: [1, 24] } as const;
type Level = keyof typeof names;
const slider = (page: Page, level: Level) => pane(page, 'notifications').getByRole('slider', { name: names[level], exact: true });
type Usage = { enabled: boolean; profileOverrides: unknown[]; lowPercentLeft?: number; veryLowPercentLeft?: number };
const saves = async (page: Page) => (await sent(page, 'save_notification_preferences')).map(args => args.preferences as { usage: Usage } & Record<string, unknown>);
/** The pair that a save means. A field that is absent means its default, and nothing else does. */
const pair = (usage: Usage) => ['lowPercentLeft' in usage ? usage.lowPercentLeft : 20, 'veryLowPercentLeft' in usage ? usage.veryLowPercentLeft : 10];
const shown = async (page: Page) => [Number(await slider(page, 'low').inputValue()), Number(await slider(page, 'veryLow').inputValue())];

async function open(page: Page, levels: SettingsScenario['levels'] = {}, more: SettingsScenario = {}) {
  await openSettings(page, { levels, ...more });
  await key(page, 'notifications').click();
  await expect(slider(page, 'low')).toBeVisible();
}
const says = (page: Page, left: number) => expect(pane(page, 'notifications').locator('output').filter({ hasText: new RegExp(`^${left}% left$`) })).toBeVisible();
async function press(control: Locator, name: string) { await control.focus(); await control.press(name); }

test.use({ actionTimeout: 5_000 });

test('SP-40 without saved levels the sliders stand at 80% and 90% used', async ({ page }) => {
  await open(page);
  await expect(pane(page, 'notifications').getByRole('slider')).toHaveCount(2);
  expect(await shown(page)).toEqual([20, 10]);
  for (const level of ['low', 'veryLow'] as const) {
    await expect(slider(page, level)).toHaveAttribute('min', String(range[level][0]));
    await expect(slider(page, level)).toHaveAttribute('max', String(range[level][1]));
  }
  await says(page, 20);
  await says(page, 10);
  expect(await saves(page), 'opening saves nothing').toEqual([]);
});

for (const levels of [{ lowPercentLeft: 35, veryLowPercentLeft: 5 }, { lowPercentLeft: 30 }, { veryLowPercentLeft: 3 }]) test(`SP-40 saved levels load as they are: ${JSON.stringify(levels)}`, async ({ page }) => {
  await open(page, levels);
  expect(await shown(page)).toEqual([levels.lowPercentLeft ?? 20, levels.veryLowPercentLeft ?? 10]);
  await says(page, levels.lowPercentLeft ?? 20);
  await says(page, levels.veryLowPercentLeft ?? 10);
  expect(await saves(page)).toEqual([]);
});

for (const [level, other, name, next, both] of [['low', 'veryLow', 'ArrowRight', 36, [36, 5]], ['low', 'veryLow', 'ArrowLeft', 34, [34, 5]], ['veryLow', 'low', 'ArrowRight', 6, [35, 6]], ['veryLow', 'low', 'ArrowLeft', 4, [35, 4]]] as const) {
  test(`SP-40 ${names[level]} takes ${name}, saves once and leaves ${names[other]} alone`, async ({ page }) => {
    await open(page, { lowPercentLeft: 35, veryLowPercentLeft: 5 });
    const start = await shown(page);
    await press(slider(page, level), name);
    await expect(slider(page, level)).toHaveValue(String(next));
    await expect(slider(page, other)).toHaveValue(String(start[other === 'low' ? 0 : 1]));
    await says(page, next);
    await expect.poll(async () => (await saves(page)).length).toBe(1);
    // Leaving the control and the section writes the same level no second time.
    await slider(page, level).press('Tab');
    await key(page, 'general').click();
    await key(page, 'notifications').click();
    await expect(slider(page, level)).toHaveValue(String(next));
    const all = await saves(page);
    expect(all).toHaveLength(1);
    expect(pair(all[0]!.usage)).toEqual(both);
    expect(all[0]!.usage).toMatchObject({ enabled: true, profileOverrides: [] });
    expect(all[0]!.reset, 'the other alerts stay').toEqual({ enabled: true, profileOverrides: [], timeZone: 'Asia/Kolkata', quietEnabled: true, quietStart: '22:00', quietEnd: '07:00' });
  });
}

test('SP-40 each slider reaches both ends of its own range', async ({ page }) => {
  await open(page, { lowPercentLeft: 35, veryLowPercentLeft: 5 });
  for (const [level, name, value] of [['low', 'End', 50], ['veryLow', 'End', 24], ['veryLow', 'Home', 1], ['low', 'Home', 11]] as const) {
    await press(slider(page, level), name);
    await expect(slider(page, level)).toHaveValue(String(value));
    await says(page, value);
    await expect.poll(async () => pair((await saves(page)).at(-1)!.usage)).toEqual(await shown(page));
  }
  // The fixture refuses a level outside its range, so four saves that stand are four good ones.
  expect(await saves(page)).toHaveLength(4);
  await expect(pane(page, 'notifications').getByRole('alert')).toHaveCount(0);
});

test('SP-40 Very low stays under Low, and each pair on the way is one that the app accepts', async ({ page }) => {
  await open(page, { lowPercentLeft: 20, veryLowPercentLeft: 18 });
  for (const [level, name, times] of [['veryLow', 'ArrowRight', 4], ['low', 'ArrowLeft', 4], ['low', 'Home', 1], ['veryLow', 'End', 1]] as const) {
    for (let i = 0; i < times; i++) await press(slider(page, level), name);
    const [low, veryLow] = await shown(page);
    expect(veryLow!, `${names[level]} ${name}`).toBeLessThan(low!);
  }
  const all = (await saves(page)).map(save => pair(save.usage) as [number, number]);
  await expect.poll(async () => pair((await saves(page)).at(-1)!.usage)).toEqual(await shown(page));
  for (const [low, veryLow] of all) {
    expect(Number.isInteger(low) && low >= 11 && low <= 50, `low ${low}`).toBe(true);
    expect(Number.isInteger(veryLow) && veryLow >= 1 && veryLow <= 24, `very low ${veryLow}`).toBe(true);
    expect(veryLow).toBeLessThan(low);
  }
  for (const [i, now] of all.slice(1).entries()) expect(now, 'no pair goes out twice in a row').not.toEqual(all[i]);
  await expect(pane(page, 'notifications').getByRole('alert')).toHaveCount(0);
});

test('SP-40 a drag with a pointer ends in one saved pair', async ({ page }) => {
  await open(page, { lowPercentLeft: 20, veryLowPercentLeft: 5 });
  await slider(page, 'low').scrollIntoViewIfNeeded();
  const box = (await slider(page, 'low').boundingBox())!, y = box.y + box.height / 2, at = (value: number) => box.x + box.width * (value - 11) / 39;
  await page.mouse.move(at(20), y);
  await page.mouse.down();
  await page.mouse.move(at(30), y, { steps: 5 });
  await page.mouse.move(at(42), y, { steps: 5 });
  await page.mouse.up();
  const [low] = await shown(page);
  expect(low!).toBeGreaterThan(35);
  await expect.poll(async () => pair((await saves(page)).at(-1)!.usage)).toEqual([low, 5]);
  expect(await saves(page), 'the places on the way are not saved').toHaveLength(1);
});

for (const level of ['low', 'veryLow'] as const) test(`SP-40 a level of ${names[level]} that cannot be saved goes back, and the next one is saved`, async ({ page }) => {
  await open(page, { lowPercentLeft: 35, veryLowPercentLeft: 5 }, { refuse: ['save_notification_preferences'] });
  const start = await shown(page);
  await press(slider(page, level), 'ArrowRight');
  await expect(pane(page, 'notifications').getByRole('alert')).toHaveText(/\S/);
  await expect.poll(() => shown(page)).toEqual(start);
  await says(page, start[level === 'low' ? 0 : 1]!);
  await page.evaluate(() => { (window as unknown as SettingsWindow).settings.refuse.length = 0; });
  await press(slider(page, level), 'ArrowRight');
  await expect.poll(async () => (await saves(page)).length).toBe(2);
  expect(await shown(page)).toEqual(start.map((value, i) => i === (level === 'low' ? 0 : 1) ? value + 1 : value));
  await expect(pane(page, 'notifications').getByRole('alert')).toHaveCount(0);
});

test('SP-40 the switch of the alerts keeps the levels', async ({ page }) => {
  await open(page, { lowPercentLeft: 35, veryLowPercentLeft: 5 });
  await page.locator('#usage-notifications-enabled').click();
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  const { usage } = (await saves(page))[0]!;
  expect(usage.enabled).toBe(false);
  expect(pair(usage)).toEqual([35, 5]);
  expect(await shown(page)).toEqual([35, 5]);
});
