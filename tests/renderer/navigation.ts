import { expect, type Page } from '@playwright/test';

export async function closeDetail(page: Page) {
  const detail = page.locator('[data-detail-panel][open]');
  if (await detail.count()) {
    await detail.locator('[data-detail-panel-close]').click();
    await expect(detail).toHaveCount(0);
  }
}

// Panels fade in and buttons change colour. A check that reads colours or sizes starts when they rest.
export const atRest = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null)))).then(() => {});

// Opens one view of the Overview, and one picture of that view.
export async function openScene(page: Page, scene: string, option?: string) {
  await closeDetail(page);
  const tab = page.locator(`[data-scene="${scene}"]`);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  if (option) { const choice = page.locator('.stage-options').getByRole('button', { name: option, exact: true }); await choice.click(); await expect(choice).toHaveAttribute('aria-pressed', 'true'); }
  await atRest(page);
}
export const openActivity = (page: Page) => openScene(page, 'accounts', 'Activity');
export const openCards = (page: Page) => openScene(page, 'accounts', 'Accounts');

// Selects one account in the activity chips; its card is marked selected and the charts follow it.
export async function openAccount(page: Page, profileId: string) {
  await openActivity(page);
  await page.locator(`[data-overview-hero] [data-activity-account="${profileId}"]`).click();
  await openCards(page);
  await expect(page.locator(`[data-overview-account-card="${profileId}"][data-selected]`)).toBeVisible();
}

// The card of the account chosen in the Overview chips, or the only account.
export const selectedCard = (page: Page) => page.locator('[data-overview-account-card][data-selected]');

// Source, time, connection and identity for the selected account live in its Reading details panel.
export async function openReadingDetails(page: Page) {
  await closeDetail(page);
  await selectedCard(page).locator('[data-overview-reading-details]').click();
  const panel = page.locator('[data-detail-panel][open]');
  await expect(panel).toHaveAttribute('aria-label', 'Reading details');
  return panel;
}

type Pane = 'general' | 'time' | 'accounts' | 'tools' | 'notifications' | 'data' | 'connection' | 'privacy';
// Opens one pane of Settings. A small window shows the tiles again only after the pane closes.
export async function openPane(page: Page, pane: Pane) {
  const section = page.locator(`[data-settings-pane="${pane}"]`);
  if (!await section.isVisible()) {
    const close = page.locator('[data-settings-close]');
    if (await close.isVisible()) await close.click();
    await page.locator(`[data-settings-tile="${pane}"]`).click();
  }
  await expect(section).toBeVisible();
  await atRest(page);
}

export async function navigate(page: Page, view: 'overview' | 'accounts' | 'usage' | 'rank' | 'settings', pane?: Pane) {
  await closeDetail(page);
  // Legacy test requests open account management from Settings; Accounts is not a route.
  const dialog = page.locator('[data-account-panel]');
  if (await dialog.isVisible()) {
    await dialog.locator('[data-account-panel-close]').click();
    await expect(dialog).not.toHaveAttribute('open');
    await expect(dialog).toBeHidden();
  }
  const destination = view === 'accounts' ? 'settings' : view;
  const navigation = page.getByRole('navigation', { name: 'Main', exact: true });
  await expect(navigation.locator('[data-workspace-nav="accounts"]')).toHaveCount(0);
  const link = navigation.locator(`[data-workspace-nav="${destination}"]`);
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
  await expect(page.locator(`[data-workspace-view="${destination}"]`)).toBeVisible();
  for (const other of ['overview', 'usage', 'rank', 'settings'].filter(item => item !== destination)) {
    await expect(page.locator(`[data-workspace-view="${other}"]`)).toBeHidden();
  }
  if (view === 'accounts') {
    await openPane(page, 'accounts');
    await page.locator('[data-account-manager-open]').click();
    await expect(dialog).toHaveAttribute('open');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.accounts-section')).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
  } else {
    await expect(dialog).toBeHidden();
    if (pane) await openPane(page, pane);
  }
}

export async function openReadings(page: Page, profileId: string) {
  const trigger = page.locator(`[data-profile-id="${profileId}"] [data-profile-action="readings"]`);
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}


export async function openOptions(page: Page, profileId: string) {
  await openReadings(page, profileId);
  const trigger = page.locator(`[data-profile-id="${profileId}"] [data-profile-action="options"]`);
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}
