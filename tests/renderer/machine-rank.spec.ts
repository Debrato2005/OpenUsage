import { expect, test, type Page } from '@playwright/test';
import { commands, openMachine, type MachineWindow, type Scenario } from './machine-fixture';
import { audit, focusRing, focusState, helperText, moving, outside, unnamed } from './machine-checks';
import { atRest, navigate } from './navigation';
import { profileUrl } from './pages-fixture';

// SC-061 part 3: the Rank page and the public profile. Synthetic IPC only.
const rank = (page: Page) => page.locator('[data-workspace-view="rank"]');
const key = (page: Page) => rank(page).getByRole('button', { name: 'Public profile', exact: true });
const profile = (page: Page) => page.getByRole('dialog', { name: 'Public profile', exact: true });
const visible = (page: Page) => profile(page).getByRole('switch', { name: 'Public profile', exact: true });
const copy = (page: Page) => profile(page).getByRole('button', { name: 'Copy link', exact: true });
const sent = (page: Page, command: string) => page.evaluate(command => (window as unknown as MachineWindow).machine.calls.filter(call => call.command === command).map(call => call.args), command);
async function open(page: Page, scenario: Scenario = {}) {
  await openMachine(page, { pages: {}, ...scenario });
  await navigate(page, 'rank');
  await expect(rank(page).locator('[data-rank]')).toBeVisible();
  await atRest(page);
}
async function openProfile(page: Page, scenario: Scenario = {}) {
  await open(page, scenario);
  await expect(key(page)).toBeEnabled();
  await key(page).click();
  await expect(profile(page)).toBeVisible();
  await expect(visible(page)).toBeEnabled();
  await atRest(page);
}

test.describe('Public profile (OU-BOARD-011, OU-SEC-023)', () => {
  test('it starts off, shows what others would see, and sends nothing before the person turns it on', async ({ page }) => {
    await openProfile(page);
    await expect(visible(page)).toHaveAttribute('aria-checked', 'false');
    await expect(profile(page)).toContainText('synthetic-user');
    await expect(profile(page)).toContainText('46.2M');
    await expect(profile(page)).toContainText('$12.34');
    await expect(profile(page)).toContainText('12');
    await expect(profile(page)).toContainText('Self-reported');
    await expect(copy(page)).toBeDisabled();
    expect(await sent(page, 'set_public_profile')).toEqual([]);
  });

  test('it names what is never shown', async ({ page }) => {
    await openProfile(page);
    const never = profile(page).getByRole('list', { name: 'Never shown', exact: true });
    for (const name of ['Limits', 'Accounts', 'Projects', 'Prompts']) await expect(never).toContainText(name);
  });

  test('turning it on sends one request, then the link shows and copies; turning it off closes the link', async ({ page }) => {
    await page.addInitScript(() => { const copied: string[] = []; Object.assign(window, { copied }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { copied.push(text); } } }); });
    await openProfile(page);
    await visible(page).click();
    await expect(visible(page)).toHaveAttribute('aria-checked', 'true');
    expect(await sent(page, 'set_public_profile')).toEqual([{ public: true }]);
    await expect(profile(page)).toContainText(profileUrl.replace('https://', ''));
    await copy(page).click();
    expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([profileUrl]);
    await visible(page).click();
    await expect(visible(page)).toHaveAttribute('aria-checked', 'false');
    await expect(copy(page)).toBeDisabled();
    expect(await sent(page, 'set_public_profile')).toEqual([{ public: true }, { public: false }]);
  });

  test('a refused change keeps the saved state and says so', async ({ page }) => {
    await openProfile(page, { pages: { profile: { public: true, fails: true } } });
    await expect(visible(page)).toHaveAttribute('aria-checked', 'true');
    await visible(page).click();
    await expect(profile(page).getByRole('alert')).toBeVisible();
    await expect(visible(page)).toHaveAttribute('aria-checked', 'true');
    await expect(copy(page)).toBeEnabled();
  });

  test('a missing value is Not available, and a profile without uploads has no made-up numbers', async ({ page }) => {
    await openProfile(page, { pages: { profile: { withoutValue: true } } });
    await expect(profile(page)).toContainText('46.2M');
    await expect(profile(page)).toContainText('Not available');
    await expect(profile(page)).not.toContainText('$0');
    await openProfile(page, { pages: { profile: { empty: true } } });
    await expect(profile(page)).toContainText('Not available');
    expect(await profile(page).innerText()).not.toMatch(/\$0|(^|\s)0(\s|$)/);
  });

  test('a person who has not joined sees no profile controls', async ({ page }) => {
    await open(page, { pages: { member: 'not_joined' } });
    await expect(rank(page).getByRole('button', { name: 'Join with GitHub', exact: true })).toBeVisible();
    await expect(key(page)).toHaveCount(0);
  });

  test('the dialog works by keyboard alone on both sizes and gives the focus back', async ({ page }) => {
    for (const width of [1280, 360]) {
      await open(page, { width, height: 780 });
      await expect(key(page)).toBeEnabled();
      await key(page).focus();
      await page.keyboard.press('Enter');
      await expect(visible(page)).toBeEnabled();
      await atRest(page);
      expect(await outside(page, 'dialog[open]'), `${width}`).toEqual([]);
      await audit(page, `Public profile at ${width}`);
      expect(await focusRing(visible(page))).toBe(true);
      await page.keyboard.press('Space');
      await expect(visible(page)).toHaveAttribute('aria-checked', 'true');
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        expect(await profile(page).evaluate(node => document.activeElement === document.body || node.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(profile(page)).toBeHidden();
      await expect(key(page)).toBeFocused();
    }
  });
});

test.describe('The page', () => {
  test('membership, upload preview, sharing the card and leaving stay reachable on a phone', async ({ page }) => {
    await open(page, { width: 360, height: 780 });
    await rank(page).locator('[data-rank-member]').click();
    const membership = page.getByRole('dialog', { name: 'Membership', exact: true });
    await expect(membership).toBeVisible();
    for (const name of ['Preview upload', 'Leave the leaderboard']) await expect(membership.getByRole('button', { name, exact: true }), name).toBeVisible();
    await atRest(page);
    expect(await outside(page, 'dialog[open]')).toEqual([]);
    await audit(page, 'Membership at 360');
  });

  for (const member of ['joined', 'not_joined', 'no_service'] as const) test(`every view fits and passes the accessibility rules, ${member}`, async ({ page }) => {
    for (const width of [1280, 360]) {
      await open(page, { pages: { member }, width, height: 780 });
      for (const view of ['Board', 'Field', 'Leagues']) {
        await rank(page).getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: view, exact: true }).click();
        await atRest(page);
        expect(await outside(page, '[data-workspace-view="rank"]'), `${view} at ${width}`).toEqual([]);
        expect((await rank(page).innerText()).trim().length, `${view} is blank`).toBeGreaterThan(20);
      }
      await audit(page, `Rank at ${width}`);
    }
  });

  test('a first run without the service stays usable and holds no made-up numbers (OU-UI-033)', async ({ page }) => {
    for (const member of ['not_joined', 'no_service'] as const) {
      await open(page, { accounts: 'none', logs: 'none', pages: { member } });
      if (member === 'no_service') await expect(rank(page)).toContainText('Leaderboard not available');
      else await expect(rank(page).getByRole('button', { name: 'Join with GitHub', exact: true })).toBeEnabled();
      expect(await rank(page).innerText()).not.toMatch(/\$0|\b0 tokens\b|#0\b/);
      await expect(page.locator('[data-workspace-nav="settings"]')).toBeEnabled();
    }
  });

  test('no helper text on any state (AT-85, OU-DES-003)', async ({ page }) => {
    // What an upload holds is a fact for consent (OU-DES-008).
    const consent = [/^Sends /, /^You see the exact upload/, /^Only members see/];
    for (const member of ['joined', 'not_joined', 'no_service'] as const) {
      await open(page, { pages: { member } });
      for (const view of ['Board', 'Field', 'Leagues']) {
        await rank(page).getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: view, exact: true }).click();
        expect(await helperText(page, '[data-workspace-view="rank"]', consent), `${member}, ${view}`).toEqual([]);
      }
    }
    await openProfile(page);
    expect(await helperText(page, 'dialog[open]')).toEqual([]);
  });

  test('the line under the views follows the chosen view, also after a resize', async ({ page }) => {
    await open(page);
    const views = rank(page).getByRole('group', { name: 'Views', exact: true });
    const gap = () => views.evaluate(node => { const line = node.querySelector('i')!.getBoundingClientRect(), on = node.querySelector('[aria-pressed=true]')!.getBoundingClientRect(); return Math.max(Math.abs(line.left - on.left), Math.abs(line.right - on.right)); });
    for (const width of [1280, 360, 900]) {
      await page.setViewportSize({ width, height: 780 });
      for (const view of ['Leagues', 'Field', 'Board']) {
        await views.getByRole('button', { name: view, exact: true }).click();
        await atRest(page);
        await expect.poll(gap, `${view} at ${width}`).toBeLessThanOrEqual(2);
      }
    }
  });

  test('its parts take every colour from the shared names, and reduced motion moves nothing', async ({ page }) => {
    await open(page, { theme: 'light' });
    expect(await unnamed(page, ['[data-rank] .deck-bar', '[data-rank-member]', '[data-rank] [aria-label="Period"] [aria-pressed=true]', '[data-rank] [aria-label="Views"] [aria-pressed=true]'])).toEqual([]);
    for (const view of ['Field', 'Leagues', 'Board']) {
      await rank(page).getByRole('group', { name: 'Views', exact: true }).getByRole('button', { name: view, exact: true }).click();
      expect(await moving(page), view).toEqual([]);
    }
    expect(await focusState(page)).toBe('shown');
    expect(await commands(page)).not.toContain('set_public_profile');
  });
});
