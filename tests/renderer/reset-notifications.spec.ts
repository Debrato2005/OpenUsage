import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { NotificationPreferences } from '../../desktop/src/contracts';
import { navigate, openPane } from './navigation';

// Synthetic renderer IPC. Rust/native tests own persistence, permission and OS delivery.
const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const archived = '33333333-3333-4333-8333-333333333333';
const defaults: NotificationPreferences = { reset: { enabled: false, timeZone: 'Asia/Kolkata', quietEnabled: true, quietStart: '22:00', quietEnd: '08:00', profileOverrides: [] }, usage: { enabled: false, profileOverrides: [] }, authentication: { enabled: false, profileOverrides: [] }, collectionFailure: { enabled: false, profileOverrides: [] } };
type Pending = { resolve: (value: unknown) => void; reject: (error: unknown) => void };
type Fixture = { calls: { command: string; args: unknown }[]; value: NotificationPreferences; loadError: boolean; saveError: string | null; deferLoad: boolean; deferSave: boolean; loads: Pending[]; saves: Pending[] };
type FixtureWindow = Window & { resetNotificationFixture: Fixture };

async function open(page: Page, options: { loadError?: boolean; deferLoad?: boolean; deferSave?: boolean } = {}) {
  await page.addInitScript(({ first, second, archived, defaults, options }) => {
    let theme = 'light';
    const fixture: Fixture = { calls: [], value: defaults, loadError: !!options.loadError, saveError: null, deferLoad: !!options.deferLoad, deferSave: !!options.deferSave, loads: [], saves: [] };
    Object.assign(window, { resetNotificationFixture: fixture });
    const profiles = [first, second].map((id, index) => ({ id, label: index === 0 ? 'First account' : 'Second account', environment: 'native', archived: false, connectionState: 'authentication_required' }));
    profiles.push({ id: archived, label: 'Archived account', environment: 'native', archived: true, connectionState: 'authentication_required' });
    const bootstrap = () => ({ storage: 'ready', theme, schemaVersion: 8, activeProfiles: 2, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null });
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      if (command === 'load_time_zone') return { timeZone: 'UTC' } as T;
      fixture.calls.push({ command, args });
      if (command === 'bootstrap') return bootstrap() as T;
      if (command === 'set_theme') { theme = String(args.theme); return bootstrap() as T; }
      if (command === 'get_display_scale') return { percent: 100 } as T;
      if (command === 'list_profiles') return { activeProfiles: 2, profiles } as T;
      if (command === 'load_monitoring') return { state: 'stopped', readingRevision: first, profiles: [] } as T;
      if (command === 'load_profile_refresh_status') return { profileId: args.profileId, retryAfterSeconds: 0 } as T;
      if (['load_profile_quota', 'load_profile_activity', 'load_profile_heatmap'].includes(command)) return null as T;
      if (command === 'load_notification_preferences') {
        if (fixture.loadError) throw 'storage_unavailable';
        if (fixture.deferLoad) return await new Promise<unknown>((resolve, reject) => fixture.loads.push({ resolve, reject })) as T;
        return fixture.value as T;
      }
      if (command === 'save_notification_preferences') {
        if (fixture.saveError) throw fixture.saveError;
        if (fixture.deferSave) return await new Promise<unknown>((resolve, reject) => fixture.saves.push({ resolve, reject })) as T;
        fixture.value = args.preferences as NotificationPreferences;
        return fixture.value as T;
      }
      throw new Error(`Unexpected synthetic command ${command}`);
    } } };
  }, { first, second, archived, defaults, options });
  await page.goto('/');
  await navigate(page, 'settings', 'notifications');
  // The pane opens the preferences. A test closes them first, so the test controls each read.
  await expect.poll(async () => (await calls(page, 'load_notification_preferences')).length).toBeGreaterThan(0);
  await toggle(page).click(); await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => { const state = (window as unknown as FixtureWindow).resetNotificationFixture; state.calls.length = 0; state.loads.length = 0; });
}
const panel = (page: Page) => page.locator('[data-reset-notifications]');
const toggle = (page: Page) => panel(page).getByRole('button', { name: 'Notifications', exact: true });
const enabled = (page: Page) => panel(page).getByRole('checkbox', { name: 'Notify me when a quota reset is confirmed', exact: true });
const usageEnabled = (page: Page) => panel(page).getByRole('checkbox', { name: 'Notify me at 80%, 90% and 100% quota used', exact: true });
const authenticationEnabled = (page: Page) => panel(page).getByRole('checkbox', { name: 'Sign-in is required', exact: true });
const collectionFailureEnabled = (page: Page) => panel(page).getByRole('checkbox', { name: 'Three readings fail in a row', exact: true });
const saving = (page: Page) => panel(page).locator('[aria-busy="true"]');
const savedStatus = (page: Page) => panel(page).getByRole('status').filter({ hasText: /^Notification preferences saved\.$/ });
const saves = async (page: Page) => (await calls(page, 'save_notification_preferences')).map(call => (call.args as { preferences: NotificationPreferences }).preferences);
const calls = (page: Page, command: string) => page.evaluate(command => (window as unknown as FixtureWindow).resetNotificationFixture.calls.filter(call => call.command === command), command);

test('each notification choice saves at once with all the others and preserves independent account overrides', async ({ page }) => {
  await open(page);
  expect(await calls(page, 'load_notification_preferences')).toHaveLength(0);
  await page.evaluate(archived => { const value = (window as unknown as FixtureWindow).resetNotificationFixture.value; value.reset.profileOverrides = [{ profileId: archived, enabled: true }]; value.usage.profileOverrides = [{ profileId: archived, enabled: false }]; value.authentication.profileOverrides = [{ profileId: archived, enabled: true }]; value.collectionFailure.profileOverrides = [{ profileId: archived, enabled: false }]; }, archived);
  await toggle(page).focus(); await page.keyboard.press('Enter');
  await expect(enabled(page)).not.toBeChecked();
  await expect(usageEnabled(page)).not.toBeChecked();
  await expect(authenticationEnabled(page)).not.toBeChecked();
  await expect(collectionFailureEnabled(page)).not.toBeChecked();
  expect(await calls(page, 'save_notification_preferences')).toHaveLength(0);
  await expect(page.locator('[data-settings-tile="notifications"]')).toContainText('0 of 4 on');
  // Every choice is one save of the whole record, so no save can lose an earlier choice.
  const expected: NotificationPreferences[] = [];
  let wanted = await page.evaluate(() => structuredClone((window as unknown as FixtureWindow).resetNotificationFixture.value));
  const saved = async (change: (next: NotificationPreferences) => void) => {
    wanted = structuredClone(wanted); change(wanted); expected.push(wanted);
    await expect.poll(() => saves(page)).toEqual(expected);
    await expect(savedStatus(page)).toBeVisible();
  };
  await enabled(page).check(); await saved(next => { next.reset.enabled = true; });
  await usageEnabled(page).check(); await saved(next => { next.usage.enabled = true; });
  await authenticationEnabled(page).check(); await saved(next => { next.authentication.enabled = true; });
  await collectionFailureEnabled(page).check(); await saved(next => { next.collectionFailure.enabled = true; });
  await expect(toggle(page)).toHaveAccessibleDescription('4 of 4 on by default');
  await expect(page.locator('[data-settings-tile="notifications"]')).toContainText('4 of 4 on');
  await expect(panel(page).getByRole('button', { name: /^Sav(e|ing) preferences/ })).toHaveCount(0);
  await expect(panel(page)).not.toContainText('Not saved');
  const preview = panel(page).getByRole('button', { name: 'Edit quiet hours', exact: true });
  await expect(preview).toHaveAccessibleDescription('22:00–08:00, Asia/Kolkata');
  const start = panel(page).getByLabel('Start time', { exact: true }), zone = panel(page).getByLabel('Time zone', { exact: true });
  await expect(start, 'the fields are open').toBeVisible();
  await preview.press('Enter');
  await expect(preview).not.toBeFocused();
  await expect(panel(page).locator(':focus'), 'Edit leads to the fields').toBeInViewport();
  await expect(start).toBeVisible();
  await expect(start).toHaveValue('22:00');
  await expect(panel(page).getByLabel('End time', { exact: true })).toHaveValue('08:00');
  await start.fill('23:30'); await start.blur(); await saved(next => { next.reset.quietStart = '23:30'; });
  await zone.fill('Europe/London'); await zone.blur(); await saved(next => { next.reset.timeZone = 'Europe/London'; });
  await expect(preview).toHaveAccessibleDescription('23:30–08:00, Europe/London');
  await panel(page).getByRole('button', { name: 'Account overrides', exact: true }).click();
  await panel(page).getByRole('combobox', { name: 'Reset alerts for Second account', exact: true }).click();
  await page.getByRole('option', { name: 'Off', exact: true }).click(); await saved(next => { next.reset.profileOverrides.push({ profileId: second, enabled: false }); });
  await panel(page).getByRole('combobox', { name: 'Usage alerts for First account', exact: true }).click();
  await page.getByRole('option', { name: 'On', exact: true }).click(); await saved(next => { next.usage.profileOverrides.push({ profileId: first, enabled: true }); });
  await panel(page).getByRole('combobox', { name: 'Sign-in alerts for Second account', exact: true }).click();
  await page.getByRole('option', { name: 'On', exact: true }).click(); await saved(next => { next.authentication.profileOverrides.push({ profileId: second, enabled: true }); });
  await panel(page).getByRole('combobox', { name: 'Reading failure alerts for First account', exact: true }).click();
  await page.getByRole('option', { name: 'Off', exact: true }).click(); await saved(next => { next.collectionFailure.profileOverrides.push({ profileId: first, enabled: false }); });
  await expect(toggle(page)).toHaveAccessibleDescription('4 of 4 on by default');
  await expect(page.locator('[data-settings-tile="notifications"]')).toContainText('4 of 4 on');
  const last = { reset: { ...defaults.reset, enabled: true, quietStart: '23:30', timeZone: 'Europe/London', profileOverrides: [{ profileId: archived, enabled: true }, { profileId: second, enabled: false }] }, usage: { enabled: true, profileOverrides: [{ profileId: archived, enabled: false }, { profileId: first, enabled: true }] }, authentication: { enabled: true, profileOverrides: [{ profileId: archived, enabled: true }, { profileId: second, enabled: true }] }, collectionFailure: { enabled: true, profileOverrides: [{ profileId: archived, enabled: false }, { profileId: first, enabled: false }] } };
  expect((await calls(page, 'save_notification_preferences')).at(-1)).toEqual({ command: 'save_notification_preferences', args: { preferences: last } });
  await toggle(page).click(); await toggle(page).click();
  await expect(enabled(page)).toBeChecked();
  await expect(usageEnabled(page)).toBeChecked();
  await expect(authenticationEnabled(page)).toBeChecked();
  await expect(collectionFailureEnabled(page)).toBeChecked();
  await panel(page).getByRole('button', { name: 'Account overrides', exact: true }).click();
  await expect(panel(page).getByRole('combobox', { name: 'Reset alerts for First account', exact: true })).toHaveText('Default');
  await expect(panel(page).getByRole('combobox', { name: 'Reset alerts for Second account', exact: true })).toHaveText('Off');
  await expect(panel(page).getByRole('combobox', { name: 'Usage alerts for First account', exact: true })).toHaveText('On');
  await expect(panel(page).getByRole('combobox', { name: 'Usage alerts for Second account', exact: true })).toHaveText('Default');
  await expect(panel(page).getByRole('combobox', { name: 'Sign-in alerts for First account', exact: true })).toHaveText('Default');
  await expect(panel(page).getByRole('combobox', { name: 'Sign-in alerts for Second account', exact: true })).toHaveText('On');
  await expect(panel(page).getByRole('combobox', { name: 'Reading failure alerts for First account', exact: true })).toHaveText('Off');
  await expect(panel(page).getByRole('combobox', { name: 'Reading failure alerts for Second account', exact: true })).toHaveText('Default');
  expect((await page.evaluate(() => (window as unknown as FixtureWindow).resetNotificationFixture.calls)).some(call => /^(begin_|start_profile|complete_profile|check_profile)/.test(call.command))).toBe(false);
});

test('a notification choice that cannot be saved goes back, says why and can be made again', async ({ page }) => {
  await open(page, { loadError: true });
  await toggle(page).click();
  await expect(panel(page).getByRole('alert')).toContainText('Notification preferences could not be loaded.');
  await page.evaluate(() => { (window as unknown as FixtureWindow).resetNotificationFixture.loadError = false; });
  await panel(page).getByRole('button', { name: 'Retry notification preferences', exact: true }).click();
  const rules = [enabled(page), usageEnabled(page), authenticationEnabled(page), collectionFailureEnabled(page)];
  await page.evaluate(() => { (window as unknown as FixtureWindow).resetNotificationFixture.saveError = 'notification_permission_denied'; });
  for (const [index, rule] of rules.entries()) {
    await rule.click();
    await expect.poll(async () => (await saves(page)).length).toBe(index + 1);
    await expect(panel(page).getByRole('alert')).toHaveText('Allow OpenUsage notifications in your system settings, then try again.');
    await expect(rule).not.toBeChecked();
  }
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).resetNotificationFixture.value)).toEqual(defaults);
  await expect(savedStatus(page)).toHaveCount(0);
  await toggle(page).click(); await toggle(page).click();
  await expect(toggle(page)).toHaveAccessibleDescription('0 of 4 on by default');
  for (const rule of rules) await expect(rule).not.toBeChecked();
  await page.evaluate(() => { (window as unknown as FixtureWindow).resetNotificationFixture.saveError = null; });
  for (const [index, rule] of rules.entries()) {
    await rule.click();
    await expect.poll(async () => (await saves(page)).length).toBe(rules.length + index + 1);
    await expect(savedStatus(page)).toBeVisible();
    await expect(rule).toBeChecked();
  }
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  await expect(toggle(page)).toHaveAccessibleDescription('4 of 4 on by default');
});

test('closing notification preferences discards a late load before reopening', async ({ page }) => {
  await open(page, { deferLoad: true });
  await toggle(page).click();
  await expect(panel(page).getByRole('status')).toHaveText('Loading notification preferences…');
  await toggle(page).click(); await toggle(page).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as FixtureWindow).resetNotificationFixture.loads.length)).toBe(2);
  await page.evaluate(value => { (window as unknown as FixtureWindow).resetNotificationFixture.loads[0]!.resolve({ ...value, reset: { ...value.reset, enabled: true }, usage: { ...value.usage, enabled: true }, authentication: { ...value.authentication, enabled: true }, collectionFailure: { ...value.collectionFailure, enabled: true } }); }, defaults);
  await expect(enabled(page)).toHaveCount(0);
  await expect(usageEnabled(page)).toHaveCount(0);
  await expect(authenticationEnabled(page)).toHaveCount(0);
  await expect(collectionFailureEnabled(page)).toHaveCount(0);
  await page.evaluate(value => { (window as unknown as FixtureWindow).resetNotificationFixture.loads[1]!.resolve(value); }, defaults);
  await expect(enabled(page)).not.toBeChecked();
  await expect(usageEnabled(page)).not.toBeChecked();
  await expect(authenticationEnabled(page)).not.toBeChecked();
  await expect(collectionFailureEnabled(page)).not.toBeChecked();
  expect(await calls(page, 'save_notification_preferences')).toHaveLength(0);
});

test('a save reply from a previous Settings visit cannot replace a new choice or clear its busy state', async ({ page }) => {
  await open(page, { deferSave: true });
  // Rust stores a save and answers with what it now holds. Returns how many saves were out just before this reply.
  const reply = (index: number) => page.evaluate(index => {
    const state = (window as unknown as FixtureWindow).resetNotificationFixture, sent = state.saves.length;
    state.value = (state.calls.filter(call => call.command === 'save_notification_preferences')[index]!.args as { preferences: NotificationPreferences }).preferences;
    state.saves[index]!.resolve(state.value);
    return sent;
  }, index);
  await toggle(page).click(); await enabled(page).click();
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  await expect(enabled(page), 'the choice shows while its save runs').toBeChecked();
  await expect(saving(page)).not.toHaveCount(0);
  await navigate(page, 'overview'); await navigate(page, 'settings', 'notifications');
  await usageEnabled(page).click();
  await expect(usageEnabled(page), 'the new choice shows while it waits').toBeChecked();
  await expect(saving(page)).not.toHaveCount(0);
  await expect(savedStatus(page)).toHaveCount(0);
  // A save carries every preference, so the second one waits for the first and keeps its choice.
  expect(await reply(0), 'one save at a time').toBe(1);
  await expect.poll(async () => (await saves(page)).length).toBe(2);
  await expect(enabled(page), 'the first choice is saved').toBeChecked();
  await expect(usageEnabled(page), 'the first reply does not hold the new choice').toBeChecked();
  await expect(authenticationEnabled(page)).not.toBeChecked();
  await expect(collectionFailureEnabled(page)).not.toBeChecked();
  await expect(saving(page)).not.toHaveCount(0);
  await expect(savedStatus(page)).toHaveCount(0);
  await reply(1);
  await expect(savedStatus(page)).toBeVisible();
  await expect(saving(page)).toHaveCount(0);
  for (const rule of [enabled(page), usageEnabled(page)]) { await expect(rule).toBeChecked(); await expect(rule).toBeEnabled(); }
  await expect(authenticationEnabled(page)).not.toBeChecked();
  await expect(collectionFailureEnabled(page)).not.toBeChecked();
  const kept = { ...defaults, reset: { ...defaults.reset, enabled: true } };
  expect(await saves(page)).toEqual([kept, { ...kept, usage: { ...defaults.usage, enabled: true } }]);
});

test('notification settings remain readable and keyboard accessible at 360 pixels with enlarged text', async ({ page }) => {
  await open(page); await toggle(page).click();
  for (const name of ['Start time', 'End time', 'Time zone']) await expect(panel(page).getByLabel(name, { exact: true })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Account overrides', exact: true }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => { const sizes = [...document.querySelectorAll<HTMLElement>('body *')].map(node => ({ node, size: getComputedStyle(node).fontSize })); for (const { node, size } of sizes) node.style.fontSize = `${parseFloat(size) * 2}px`; });
  await enabled(page).focus(); await page.keyboard.press('Space'); await expect(enabled(page)).toBeChecked();
  await usageEnabled(page).focus(); await page.keyboard.press('Space'); await expect(usageEnabled(page)).toBeChecked();
  await authenticationEnabled(page).focus(); await page.keyboard.press('Space'); await expect(authenticationEnabled(page)).toBeChecked();
  await collectionFailureEnabled(page).focus(); await page.keyboard.press('Space'); await expect(collectionFailureEnabled(page)).toBeChecked();
  await openPane(page, 'general');
  await openPane(page, 'notifications');
  await enabled(page).focus(); await expect(enabled(page)).toBeFocused();
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth + 1)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(audit.violations, '360px and 200% text').toEqual([]);
});
