import { expect, test, type Page } from '@playwright/test';
import { navigate } from './navigation';

// Synthetic IPC only. The native worker, GitHub and the service are separate checks.
const browser = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const base = { configured: true, authorizing: null, lastSyncAtMs: null, pending: false, retryAtMs: null, browsers: null, issue: null, lastRefresh: null, sharing: null };
const account = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function open(page: Page, configured = true) {
  await page.addInitScript(({ base, browser, configured, account }) => {
    const choices = (reviewed: boolean, hiddenAccounts: string[] = [], hiddenTools: string[] = [], hideLeagues = false) => ({ reviewed, leagues: !hideLeagues,
      accounts: [{ id: account, label: 'Work account', shared: !hiddenAccounts.includes(account) }],
      tools: [{ id: 'codex', label: 'Codex', shared: !hiddenTools.includes('codex') }] });
    const calls: { command: string; args: unknown }[] = [];
    let state: Record<string, unknown> = { ...base, configured, state: 'not_linked' };
    Object.assign(window, { websiteCalls: calls });
    window.__TAURI__ = { core: { invoke: async <T>(command: string, args: Record<string, unknown> = {}) => {
      calls.push({ command, args });
      const answers: Record<string, unknown> = {
        bootstrap: { storage: 'ready', theme: 'light', schemaVersion: 9, activeProfiles: 0, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'key_file', storageIssue: null },
        get_display_scale: { percent: 100 }, load_time_zone: { timeZone: 'UTC' },
        list_profiles: { activeProfiles: 0, profiles: [] },
        load_monitoring: { state: 'stopped', readingRevision: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', profiles: [] },
        load_alert_history: { events: [], truncated: false },
      };
      if (command === 'begin_private_sync_link') state = { ...state, state: 'linking', authorizing: { userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresInSeconds: 900 } };
      if (command === 'cancel_private_sync_link') state = { ...base, state: 'not_linked' };
      if (command === 'open_private_sync_login_page') {
        state = { ...base, state: 'linked', browsers: [browser], sharing: choices(false) };
        return null as T;
      }
      if (command === 'set_private_sync_sharing') state = { ...state, sharing: choices(true, args.hiddenAccounts as string[], args.hiddenTools as string[], args.hideLeagues as boolean),
        lastSyncAtMs: Date.UTC(2026, 11, 17, 12), lastRefresh: { result: 'ran', atMs: Date.UTC(2026, 11, 17, 12, 1) } };
      if (command === 'set_private_sync_paused') state = { ...state, state: args.paused ? 'paused' : 'linked' };
      if (command === 'revoke_private_sync_browser') state = { ...state, browsers: [] };
      if (command === 'unlink_private_sync') state = { ...base, state: 'not_linked' };
      if (command === 'show_private_sync_qr') return { expiresAtMs: Date.UTC(2026, 11, 17, 12, 10), qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>' } as T;
      if (command === 'copy_private_sync_link') return { expiresAtMs: Date.UTC(2026, 11, 17, 12, 10), qrSvg: null } as T;
      if (command.includes('private_sync')) return state as T;
      if (command in answers) return answers[command] as T;
      throw new Error(`Unexpected website fixture command: ${command}`);
    } } };
  }, { base, browser, configured, account });
  await page.goto('/');
  await navigate(page, 'settings');
  await page.locator('[data-settings-tile="website"]').click();
  await expect(page.locator('#settings-website')).toBeVisible();
}
const sharingArgs = (page: Page) => page.evaluate(() => (window as unknown as { websiteCalls: { command: string; args: unknown }[] }).websiteCalls
  .filter(call => call.command === 'set_private_sync_sharing').map(call => call.args));
const calls = (page: Page) => page.evaluate(() => (window as unknown as { websiteCalls: { command: string; args: unknown }[] }).websiteCalls.map(call => call.command));

test('Website links through GitHub, shows a QR code and controls linked browsers', async ({ page }) => {
  await open(page);
  const pane = page.locator('#settings-website');
  await expect(page.locator('[data-settings-tile="website"]')).toContainText('Not linked');
  await pane.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await expect(pane.getByLabel('GitHub code')).toHaveText('ABCD-1234');
  await pane.getByRole('button', { name: 'Open GitHub', exact: true }).click();
  // Nothing uploads until the user reviews what the website gets.
  await expect(pane).toContainText('Waiting for your choice');
  await expect(pane).toContainText('Share with the website');
  await expect(pane).toContainText('Combined usage of all 1 tools and 1 accounts');
  await expect(pane.getByRole('checkbox', { name: 'Codex' })).toBeHidden();
  await pane.getByText('Leave something out').click();
  await expect(pane).toContainText('Quota used and reset times');
  await pane.getByRole('checkbox', { name: 'Codex' }).uncheck();
  await pane.getByRole('button', { name: 'Start sharing', exact: true }).click();
  expect(await sharingArgs(page)).toEqual([{ hiddenAccounts: [], hiddenTools: ['codex'], hideLeagues: false }]);
  await expect(pane).toContainText('Shared with the website');
  await expect(pane.getByRole('checkbox', { name: 'Codex' })).not.toBeChecked();
  await expect(pane.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await pane.getByRole('checkbox', { name: 'Work account' }).uncheck();
  await pane.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await sharingArgs(page))[1]).toEqual({ hiddenAccounts: [account], hiddenTools: ['codex'], hideLeagues: false });
  // Leagues is one more source in the same review. Unchecked, the snapshot leaves it out.
  await expect(pane.getByRole('checkbox', { name: 'Leagues' })).toBeChecked();
  await pane.getByRole('checkbox', { name: 'Leagues' }).uncheck();
  await pane.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await sharingArgs(page))[2]).toEqual({ hiddenAccounts: [account], hiddenTools: ['codex'], hideLeagues: true });
  await expect(pane.getByRole('checkbox', { name: 'Leagues' })).not.toBeChecked();
  await expect(pane.getByRole('button', { name: 'Show QR code', exact: true })).toBeVisible();
  await expect(pane).toContainText('Up to date');
  await expect(pane).toContainText('Browser 1');
  await expect(pane).toContainText('Website refresh');

  await pane.getByRole('button', { name: 'Show QR code', exact: true }).click();
  await expect(pane.getByRole('img', { name: 'QR code that links a browser to this desktop' })).toBeVisible();
  await pane.getByRole('button', { name: 'Copy link', exact: true }).click();
  await expect(pane).toContainText('Link copied.');

  await pane.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(pane.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Show QR code', exact: true })).toBeDisabled();
  await pane.getByRole('button', { name: 'Resume', exact: true }).click();

  await pane.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(pane.locator('.website-browsers')).toHaveCount(0);
  await pane.getByRole('button', { name: 'Unlink', exact: true }).click();
  await pane.getByRole('button', { name: 'Confirm unlink', exact: true }).click();
  await expect(pane.getByRole('button', { name: 'Sign in with GitHub', exact: true })).toBeVisible();
  const sent = await calls(page);
  expect(sent).toContain('copy_private_sync_link');
  expect(sent).toContain('revoke_private_sync_browser');
  expect(sent).toContain('unlink_private_sync');
});

test('An unconfigured build says so and offers no sign-in', async ({ page }) => {
  await open(page, false);
  const pane = page.locator('#settings-website');
  await expect(pane).toContainText('This build has no website configured.');
  await expect(pane.getByRole('button')).toHaveCount(0);
  expect(new Set((await calls(page)).filter(command => command.includes('private_sync')))).toEqual(new Set(['load_private_sync']));
});
