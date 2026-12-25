import { expect, type Locator, type Page } from '@playwright/test';

export async function closeDetail(page: Page) {
  const detail = page.locator('[data-detail-panel][open]');
  if (await detail.count()) {
    await detail.locator('[data-detail-panel-close]').click();
    await expect(detail).toHaveCount(0);
  }
}

// Panels fade in and buttons change colour. A check that reads colours or sizes starts when they rest.
export const atRest = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null)))).then(() => {});

// Prototype 4 renames some pictures (SC-061). A case may use the earlier name. The new name comes first.
const renamed: Record<string, Record<string, string[]>> = {
  parts: { Model: ['Models'], Tool: ['Tools'], Project: ['Projects'], Type: ['Token types'], Weekday: ['Weekdays'] },
  days: { Squares: ['Columns'] }, map: { Model: ['Models'], Project: ['Projects'], Tool: ['Tools'] },
  week: { Squares: ['Hours'] }, year: { Squares: ['Calendar'] }, left: { Squares: ['Now'], Plan: ['Plan', 'Forecast'], Coverage: ['Plans', 'History'] },
  columns: { Weekday: ['Weekdays'], Week: ['Weeks'], Month: ['Months'] },
};
/** The button of one choice in a group, under its Prototype 4 name or its earlier one. */
export async function choiceOf(group: Locator, kind: string, name: string) {
  await expect(group).toBeVisible();
  for (const now of [...renamed[kind]?.[name] ?? [], name]) {
    const choice = group.getByRole('button', { name: now, exact: true });
    if (await choice.count()) return choice;
  }
  return group.getByRole('button', { name, exact: true });
}
export const pictures = (page: Page) => page.locator('.stage-options').getByRole('group', { name: 'Show as', exact: true });
// Opens one view of the Overview, and one picture of that view.
export async function openScene(page: Page, scene: string, option?: string) {
  await closeDetail(page);
  const tab = page.locator(`[data-scene="${scene}"]`);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  if (option) { const choice = await choiceOf(pictures(page), scene, option); await choice.click(); await expect(choice).toHaveAttribute('aria-pressed', 'true'); }
  await atRest(page);
}
/** The days that every number of the Overview counts, as `first:last`. */
export const shownDays = (page: Page) => page.locator('[data-year-strip]');
/** Opens the question for exact dates. */
export async function openDates(page: Page) {
  await page.locator('summary, button').filter({ hasText: /^Dates$/ }).filter({ visible: true }).click();
  const form = page.getByRole('dialog', { name: 'Dates', exact: true }).or(page.getByRole('form', { name: 'Dates', exact: true })).first();
  await expect(form).toBeVisible();
  return { from: form.getByLabel(/^(From|First day)$/), to: form.getByLabel(/^(To|Last day)$/), apply: form.getByRole('button', { name: 'Apply', exact: true }) };
}
// Opens one view of the Accounts page.
async function openAccountsView(page: Page, name: 'Accounts' | 'Activity') {
  await navigate(page, 'accounts');
  const choice = page.getByRole('group', { name: 'Accounts view', exact: true }).getByRole('button', { name, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await atRest(page);
}
export const openActivity = (page: Page) => openAccountsView(page, 'Activity');
export const openCards = (page: Page) => openAccountsView(page, 'Accounts');

// Selects one account in the Accounts page: its row is marked and its inspector opens.
export async function openAccount(page: Page, profileId: string) {
  await openCards(page);
  await openReadings(page, profileId);
  await expect(page.locator(`[data-account-row="${profileId}"]`)).toHaveAttribute('aria-pressed', 'true');
}

// The inspector of the selected account.
export const selectedCard = (page: Page) => page.locator('[data-account-inspector] [data-profile-id]:not([hidden])');

// Source, time, connection and identity for the selected account live in its Reading details panel.
export async function openReadingDetails(page: Page) {
  await closeDetail(page);
  await selectedCard(page).locator('.inspector-facts-actions').getByRole('button', { name: 'Reading details', exact: true }).click();
  const panel = page.locator('[data-detail-panel][open]');
  await expect(panel).toHaveAttribute('aria-label', 'Reading details');
  return panel;
}

type Pane = 'general' | 'time' | 'accounts' | 'tools' | 'notifications' | 'data' | 'connection' | 'sharing' | 'website' | 'tray' | 'privacy';
// Opens one section of Settings from the list.
export async function openPane(page: Page, pane: Pane) {
  const section = page.locator(`[data-settings-pane="${pane}"]`);
  if (!await section.isVisible()) await page.locator(`[data-settings-tile="${pane}"]`).click();
  await expect(section).toBeVisible();
  await atRest(page);
}

export async function navigate(page: Page, view: 'overview' | 'accounts' | 'rank' | 'settings', pane?: Pane) {
  await closeDetail(page);
  const navigation = page.getByRole('navigation', { name: 'Main', exact: true });
  await expect(navigation.locator('[data-workspace-nav="usage"]')).toHaveCount(0);
  const link = navigation.locator(`[data-workspace-nav="${view}"]`);
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
  await expect(page.locator(`[data-workspace-view="${view}"]`)).toBeVisible();
  for (const other of ['overview', 'accounts', 'rank', 'settings'].filter(item => item !== view)) {
    await expect(page.locator(`[data-workspace-view="${other}"]`)).toBeHidden();
  }
  if (view === 'settings' && pane) await openPane(page, pane);
}

export async function openReadings(page: Page, profileId: string) {
  const panel = page.locator(`[data-profile-id="${profileId}"]`);
  if (await panel.isVisible()) return;
  const back = page.locator('[data-profile-id]:not([hidden]) [data-inspector-close]');
  if (await back.isVisible()) await back.click();
  const row = page.locator(`[data-account-row="${profileId}"]`);
  if (!await row.isVisible()) {
    const archived = page.locator('.archived-profiles');
    if (await archived.count() && !await archived.evaluate(node => (node as HTMLDetailsElement).open)) {
      await archived.locator('> summary').click();
    }
  }
  await row.click();
  await expect(panel).toBeVisible();
}


export async function openOptions(page: Page, profileId: string) {
  await openReadings(page, profileId);
  const trigger = page.locator(`[data-profile-id="${profileId}"] [data-profile-action="options"]`);
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}
