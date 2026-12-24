import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountIds, commands, openMachine, type MachineWindow } from './machine-fixture';
import { atRest, navigate, openOptions, openPane } from './navigation';

// SC-061 part 1: the shared look, dialogs and states of the new design. Synthetic IPC only.
// The owner judges the look side by side. These cases hold what must stay true for every look.
const views = ['overview', 'accounts', 'rank', 'settings'] as const;
const overviewReady = (page: Page) => expect(page.locator('[data-overview-strip="tokens"]')).toBeVisible();
const audit = async (page: Page, where: string) => {
  await atRest(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, where).toEqual([]);
};
/** Everything a person reads or presses lies inside the window, and no button cuts its words. */
const outside = (page: Page, root = 'body') => page.evaluate(root => {
  const wrong: string[] = document.scrollingElement!.scrollWidth > innerWidth + 1 ? ['page scrolls sideways'] : [];
  for (const node of document.querySelector(root)!.querySelectorAll<HTMLElement>('h1, h2, h3, p, button, input, [role=status], [role=alert]')) {
    if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || node.closest('.sr-only, .skip-link, [aria-hidden=true]')) continue;
    const box = node.getBoundingClientRect();
    // A bar that scrolls by itself may hold more than it shows.
    let scroller = node.parentElement;
    while (scroller && !(scroller.scrollWidth > scroller.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX))) scroller = scroller.parentElement;
    if (!scroller && box.width && (box.left < -1 || box.right > innerWidth + 1)) wrong.push(`outside: ${node.textContent!.trim().slice(0, 40)}`);
    if (node.matches('button') && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') wrong.push(`cut: ${node.textContent!.trim().slice(0, 40)}`);
  }
  return wrong;
}, root);

/** Lightness from 0 to 255 of the text and of the page behind it. */
const inkAndPage = (page: Page) => page.evaluate(() => {
  const context = document.createElement('canvas').getContext('2d')!;
  return [getComputedStyle(document.body).color, getComputedStyle(document.documentElement).backgroundColor].map(colour => { context.fillStyle = '#000'; context.fillStyle = colour; context.fillRect(0, 0, 1, 1); const [r, g, b] = context.getImageData(0, 0, 1, 1).data; return r! * .2126 + g! * .7152 + b! * .0722; });
});

test.describe('Dark only at launch (OU-UI-007, SC-061 point 5)', () => {
  const surface = (page: Page) => page.evaluate(() => {
    const paint = (selector: string) => { const s = getComputedStyle(document.querySelector(selector)!); return [s.color, s.backgroundColor, s.backgroundImage, s.boxShadow, s.colorScheme]; };
    return [':root', 'body', '.workspace-header', '#main', '[data-workspace-nav="overview"]', '[data-overview-strip="tokens"]'].map(paint);
  });
  test('every saved choice and every system appearance shows the same dark look', async ({ browser }) => {
    const seen: { from: string; look: unknown }[] = [];
    for (const colorScheme of ['dark', 'light'] as const) for (const theme of ['dark', 'light', 'system'] as const) {
      const page = await browser.newPage({ colorScheme });
      await openMachine(page, { theme });
      await overviewReady(page);
      await atRest(page);
      seen.push({ from: `${theme} saved, ${colorScheme} system`, look: await surface(page) });
      // Text is light on a dark page.
      const [ink, base] = await inkAndPage(page);
      expect(ink!, seen.at(-1)!.from).toBeGreaterThan(150);
      expect(base!, seen.at(-1)!.from).toBeLessThan(80);
      await page.close();
    }
    for (const { from, look } of seen) expect(look, from).toEqual(seen[0]!.look);
  });

  test('no screen offers an appearance, and the saved value is never written', async ({ page }) => {
    await openMachine(page, { theme: 'light' });
    await overviewReady(page);
    for (const view of views) {
      await navigate(page, view);
      await expect(page.getByText(/^(Appearance|Theme)$/)).toHaveCount(0);
    }
    await expect(page.locator('[data-settings-tile="general"]')).not.toContainText(/Light|Dark|System/);
    await openPane(page, 'general');
    const general = page.locator('[data-settings-pane="general"]');
    await expect(general.getByRole('combobox')).toHaveCount(1);
    await general.getByRole('combobox', { name: 'Display scale', exact: true }).click();
    await expect(page.getByRole('option', { name: /Light|Dark|System/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    expect(await commands(page)).not.toContain('set_theme');
  });

  test('the window is dark before the program has loaded', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.route(/\.(tsx|js)(\?.*)?$/, route => route.abort());
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
  });

  test('the tray panel is dark in a light system too', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/panel.html');
    await expect(page.locator('.panel-empty')).toBeVisible();
    const look = () => page.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.color, s.backgroundColor, s.colorScheme]; });
    const dark = await look();
    expect(dark[2]).toBe('dark');
    const [ink, base] = await inkAndPage(page);
    expect(ink!).toBeGreaterThan(150);
    expect(base!).toBeLessThan(80);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    expect(await look()).toEqual(dark);
  });
});

test.describe('Named colours, textures and shadows (SC-061 points 1, 3 and 5)', () => {
  /** Paints every root name in one signal colour, removes every named picture, and returns the paint that did not follow. */
  const unnamed = (page: Page, selectors: string[]) => page.evaluate(async selectors => {
    const colour = /(?:rgba?|hsla?|color|oklab|oklch|lab|lch)\([^()]*\)/g, literal = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|color|oklab|oklch|lab|lch)\([^()]*\)|\b(?:white|black)\b/gi, picture = /url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g;
    const properties = ['color', 'backgroundColor', 'backgroundImage', 'boxShadow', 'borderTopColor', 'outlineColor'] as const;
    const parts = selectors.flatMap(selector => {
      const node = [...document.querySelectorAll<HTMLElement>(selector)].find(n => n.checkVisibility());
      if (!node) throw new Error(`No visible part ${selector}`);
      return ([null, '::before', '::after', ...(node.matches('dialog') ? ['::backdrop'] : [])]).map(pseudo => ({ name: selector + (pseudo ?? ''), node, pseudo }));
    });
    const read = () => parts.map(({ node, pseudo }) => {
      const style = getComputedStyle(node, pseudo);
      if ((pseudo === '::before' || pseudo === '::after') && ['none', 'normal'].includes(style.content)) return [];
      // A border or outline without a line is not paint.
      return properties.filter(p => p === 'borderTopColor' ? style.borderTopWidth !== '0px' : p !== 'outlineColor' || style.outlineStyle !== 'none').map(p => [p, style[p]] as const);
    });
    const before = read(), names = new Set<string>();
    const collect = (rules: CSSRuleList) => { for (const rule of rules) {
      if (rule instanceof CSSStyleRule && /:root|:host|\bhtml\b/.test(rule.selectorText)) for (const name of rule.style) if (name.startsWith('--')) names.add(name);
      if ('cssRules' in rule) collect((rule as CSSGroupingRule).cssRules);
    } };
    for (const sheet of document.styleSheets) collect(sheet.cssRules);
    const root = getComputedStyle(document.documentElement);
    const changed = [...names].map(name => [name, root.getPropertyValue(name)] as const).filter(([, value]) => /url\(/.test(value) || value.search(literal) >= 0)
      .map(([name, value]) => [name, value.replace(picture, 'none').replace(literal, 'rgb(1, 254, 3)')] as const);
    for (const [name, value] of changed) document.documentElement.style.setProperty(name, value, 'important');
    const frame = () => new Promise(requestAnimationFrame);
    // WebKit can keep an inherited colour after a name changes, so every style is computed again.
    document.documentElement.style.display = 'none'; void document.documentElement.offsetHeight; document.documentElement.style.display = '';
    await frame(); await frame();
    await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null)));
    await frame();
    const after = read();
    return parts.flatMap(({ name }, i) => before[i]!.flatMap(([property, value], j) => {
      const now = after[i]![j]?.[1] ?? '';
      const old = value.replace(picture, '').match(colour) ?? [], next = now.replace(picture, '').match(colour) ?? [];
      const kept = old.length === next.length ? old.filter((c, k) => c === next[k] && !/(?:,|\/) 0\)$/.test(c)) : [];
      if (/url\(/.test(now)) kept.push('url(…)');
      return kept.map(c => `${name} ${property} ${c}`);
    }));
  }, selectors);

  test('the shell, its controls and its numbers take all their paint from names', async ({ page }) => {
    await openMachine(page, { issues: ['sign_in_required'] });
    await overviewReady(page);
    expect(await unnamed(page, [':root', 'body', '.workspace-header', '.workspace-nav a[aria-current=page]', '.workspace-nav a:not([aria-current])', '.repository-star', '[data-overview] [data-scan-logs]', '[data-overview-strip="tokens"]', '[data-overview-strip="value"] [data-mark]'])).toEqual([]);
  });

  test('an error that stays takes all its paint from names', async ({ page }) => {
    await openMachine(page, { issues: ['sign_in_required'] });
    await overviewReady(page);
    await expect(page.getByRole('alert').visible()).toHaveCount(1);
    expect(await unnamed(page, ['[role=alert]', '[role=alert] button'])).toEqual([]);
  });

  test('form controls, tiles and every kind of button take all their paint from names', async ({ page }) => {
    await openMachine(page);
    await navigate(page, 'settings');
    expect(await unnamed(page, ['[data-settings-tile="general"]'])).toEqual([]);
    await page.reload();
    await navigate(page, 'settings', 'data');
    await page.getByRole('button', { name: 'Create a backup', exact: true }).click();
    expect(await unnamed(page, ['#backup-form input[type=password]', '#backup-form #backup-records', '#backup-form button[type=submit]', '.backup-panel .secondary-button'])).toEqual([]);
    await page.reload();
    await navigate(page, 'settings', 'general');
    expect(await unnamed(page, ['#display-scale'])).toEqual([]);
  });

  test('a question and its buttons take all their paint from names', async ({ page }) => {
    await openMachine(page);
    await questions.delete.ask(page);
    await page.getByRole('alertdialog').getByRole('checkbox').or(page.getByRole('alertdialog').getByRole('switch')).first().click();
    expect(await unnamed(page, ['dialog[open]', 'dialog[open] h2', 'dialog[open] :is([role=checkbox], [role=switch])', 'dialog[open] form button:not([type=submit]):not([role=checkbox]):not([role=switch])', 'dialog[open] button[type=submit]'])).toEqual([]);
  });

  test('the start screen takes all its paint from names', async ({ page }) => {
    await openMachine(page, { startup: 'unreadable' });
    await expect(page.getByRole('status')).toHaveText('OpenUsage could not read its local state');
    expect(await unnamed(page, [':root', 'body', '.startup-panel', '.startup-panel h1', '.startup-panel p', '.startup-panel button'])).toEqual([]);
  });

  test('the approved text, page and focus colours and a texture are in use', async ({ page }) => {
    await openMachine(page);
    await overviewReady(page);
    expect(await page.evaluate(() => [getComputedStyle(document.body).color, getComputedStyle(document.documentElement).backgroundColor])).toEqual(['rgb(236, 234, 229)', 'rgb(38, 38, 37)']);
    await page.locator('[data-workspace-nav="overview"]').focus();
    await page.keyboard.press('Tab');
    await atRest(page);
    expect(await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return [s.outlineStyle, s.outlineColor]; })).toEqual(['solid', 'rgb(255, 189, 126)']);
    expect(await page.evaluate(() => [...document.querySelectorAll('html, body, .app-shell, .app-shell *')].some(node => [null, '::before', '::after'].some(pseudo => {
      const s = getComputedStyle(node, pseudo);
      return /url\(/.test(s.backgroundImage) && (!pseudo || !['none', 'normal'].includes(s.content)) && s.visibility === 'visible' && node.checkVisibility();
    })))).toBe(true);
  });
});

test.describe('Bundled fonts', () => {
  test('every font comes with the app, loads, and brings its licence', async ({ page }) => {
    const foreign: string[] = [];
    page.on('request', request => { if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') foreign.push(request.url()); });
    await openMachine(page);
    await overviewReady(page);
    const faces = await page.evaluate(async () => {
      const all = [...document.fonts];
      await Promise.all(all.map(face => face.load()));
      const sources: string[] = [];
      const collect = (rules: CSSRuleList) => { for (const rule of rules) { if (rule instanceof CSSFontFaceRule) sources.push(rule.style.getPropertyValue('src')); else if ('cssRules' in rule) collect((rule as CSSGroupingRule).cssRules); } };
      for (const sheet of document.styleSheets) collect(sheet.cssRules);
      return { states: all.map(face => `${face.family} ${face.status}`), sources, text: getComputedStyle(document.body).fontFamily };
    });
    expect(faces.states.length).toBeGreaterThan(0);
    expect(faces.states.filter(state => !state.endsWith(' loaded'))).toEqual([]);
    expect(faces.text).toMatch(/^"?DM Sans"?,/);
    expect(foreign).toEqual([]);
    // A font inside the style sheet would hide from the licence check below.
    expect(faces.sources.filter(source => /url\("?data:/.test(source))).toEqual([]);

    const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const walk = (path: string): string[] => readdirSync(path, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(path, entry.name)) : [join(path, entry.name)]);
    const files = ['desktop/public', 'desktop/src'].flatMap(path => walk(resolve(import.meta.dirname, '../..', path)));
    const licences = files.filter(path => path.startsWith(resolve(import.meta.dirname, '../../desktop/public')) && /OFL\.txt$/.test(path) && /SIL OPEN FONT LICENSE/i.test(readFileSync(path, 'utf8'))).map(path => plain(basename(path).replace(/-?OFL\.txt$/, '')));
    const fonts = files.filter(path => /\.(ttf|otf|woff2?)$/.test(path)).map(path => basename(path));
    expect(fonts.filter(font => !licences.some(name => plain(font).startsWith(name)))).toEqual([]);
  });
});

test.describe('Press feel', () => {
  const feel = (part: Locator) => part.evaluate(node => { const s = getComputedStyle(node); return { shift: [s.transform, s.translate, s.scale, s.top].join(), shadow: s.boxShadow }; });
  /** Presses a control, lets go elsewhere so that nothing happens, and returns what the press looked like. */
  async function press(page: Page, part: Locator) {
    await part.scrollIntoViewIfNeeded();
    await part.hover();
    await atRest(page);
    const rest = await feel(part);
    await page.mouse.down();
    await atRest(page);
    const down = await feel(part);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await page.mouse.move(2, 2);
    await part.hover();
    await atRest(page);
    return { rest, down, back: await feel(part) };
  }
  const parts: { name: string; at: (page: Page) => Promise<Locator> }[] = [
    { name: 'page key', at: async page => page.locator('[data-workspace-nav="accounts"]') },
    { name: 'small key', at: async page => page.locator('.repository-star') },
    { name: 'page action', at: async page => page.locator('[data-overview] [data-scan-logs]') },
    { name: 'plain button', at: async page => { await navigate(page, 'settings', 'data'); return page.getByRole('button', { name: 'Create a backup', exact: true }); } },
    { name: 'quiet button', at: async page => { await navigate(page, 'accounts'); await openOptions(page, accountIds[0]); return page.locator(`[data-profile-id="${accountIds[0]}"]`).getByRole('button', { name: 'Remove profile' }); } },
    { name: 'Settings key', at: async page => { await navigate(page, 'settings'); return page.locator('[data-settings-tile="time"]'); } },
  ];
  for (const motion of ['no-preference', 'reduce'] as const) test(`every kind of button sinks under the pointer and comes back, motion ${motion}`, async ({ page }) => {
    await openMachine(page, { motion });
    await overviewReady(page);
    for (const { name, at } of parts) {
      const { rest, down, back } = await press(page, await at(page));
      expect(down, `${name} looks the same when pressed`).not.toEqual(rest);
      expect(back, `${name} stays down`).toEqual(rest);
    }
  });

  test('a disabled button does not move', async ({ page }) => {
    await openMachine(page);
    await questions.delete.ask(page);
    const submit = page.getByRole('alertdialog').locator('button[type=submit]');
    await expect(submit).toBeDisabled();
    const box = (await submit.boundingBox())!, rest = await feel(submit);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    expect(await feel(submit)).toEqual(rest);
    await page.mouse.up();
  });

  test('reduced motion stops every movement of the shared parts', async ({ page }) => {
    await openMachine(page, { motion: 'reduce' });
    await overviewReady(page);
    const moving = () => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && Number(a.effect?.getComputedTiming().activeDuration) > 1).map(a => `${(a.effect as KeyframeEffect).target?.className}: ${'transitionProperty' in a ? a.transitionProperty : 'animationName' in a ? a.animationName : 'script'}`));
    for (const view of ['accounts', 'settings', 'overview'] as const) {
      await page.locator(`[data-workspace-nav="${view}"]`).click();
      expect(await moving(), view).toEqual([]);
    }
    await page.locator('.repository-star').hover();
    await page.mouse.down();
    expect(await moving(), 'press').toEqual([]);
    await page.mouse.up();
    await page.locator('[data-overview-strip="tokens"]').click();
    await expect(page.locator('[data-detail-panel][open]')).toBeVisible();
    expect(await moving(), 'detail panel').toEqual([]);
    await page.keyboard.press('Escape');
    await questions.delete.ask(page);
    expect(await moving(), 'question').toEqual([]);
  });
});

/** The five questions of SC-061. Each one opens its question from the control that asks it. */
const questions = {
  remove: { action: 'Remove', subject: 'Work', sends: 'apply_profile_removal', ask: async (page: Page) => {
    await navigate(page, 'accounts');
    await openOptions(page, accountIds[0]);
    const from = page.locator(`[data-profile-id="${accountIds[0]}"]`).getByRole('button', { name: 'Remove profile' });
    await from.click(); return from;
  } },
  signOut: { action: 'Sign out', subject: 'Work', sends: 'sign_out_profile', ask: async (page: Page) => {
    await navigate(page, 'settings', 'connection');
    await page.locator('[data-provider-manual]').click();
    await page.getByLabel('Codex executable', { exact: true }).fill('/synthetic/reviewed-codex');
    await page.getByRole('button', { name: 'Inspect executable', exact: true }).click();
    await page.getByLabel('Allow Codex to sign in and read usage.').check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ready to sign in', exact: true })).toBeVisible();
    await navigate(page, 'accounts');
    await openOptions(page, accountIds[0]);
    const from = page.locator(`[data-account-signout-open="${accountIds[0]}"]`);
    await from.click(); return from;
  } },
  unlink: { action: 'Unlink', subject: 'desktop', sends: 'unlink_private_sync', ask: async (page: Page) => {
    await navigate(page, 'settings');
    await page.locator('[data-settings-tile="website"]').click();
    const from = page.locator('#settings-website').getByRole('button', { name: 'Unlink', exact: true });
    await from.click(); return from;
  } },
  leave: { action: 'Leave', subject: 'leaderboard', sends: 'begin_leaderboard', ask: async (page: Page) => {
    await navigate(page, 'rank');
    await page.evaluate(() => (document.querySelector('dialog.rank-member') as HTMLDialogElement).showModal());
    const from = page.locator('[data-leaderboard]').getByRole('button', { name: 'Leave the leaderboard', exact: true });
    await from.click(); return from;
  } },
  delete: { action: 'Delete', subject: 'local data', sends: 'delete_all_local_data', ask: async (page: Page) => {
    await navigate(page, 'settings', 'privacy');
    const from = page.getByRole('button', { name: 'Delete all local data', exact: true });
    await from.click(); return from;
  } },
} satisfies Record<string, { action: string; subject: string; sends: string; ask: (page: Page) => Promise<Locator> }>;
const armed = ['remove', 'leave', 'delete'];

test.describe('Questions before remove, sign out, unlink, leave and delete', () => {
  for (const [id, { action, subject, sends, ask }] of Object.entries(questions)) {
    test(`${id}: the question names what goes and what stays, and a way out changes nothing`, async ({ page }) => {
      await openMachine(page);
      await overviewReady(page);
      const from = await ask(page), dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate(node => node.matches(':modal'))).toBe(true);
      await expect(dialog).toHaveAccessibleName(new RegExp(`${action}.*${subject}`, 'i'));
      const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
      await expect(cancel).toBeFocused();
      // Two named lists: what goes or stops, and what stays (OU-DES-008).
      const lists = dialog.getByRole('list');
      await expect(lists).toHaveCount(2);
      for (const list of await lists.all()) {
        await expect(list).toHaveAccessibleName(/\S/);
        expect(await list.getByRole('listitem').count()).toBeGreaterThan(0);
      }
      const confirm = dialog.getByRole('button').last();
      await expect(confirm).toHaveAccessibleName(new RegExp(action === 'Remove' ? 'Remove|Archive|Delete' : action, 'i'));
      if (armed.includes(id)) await expect(confirm).toBeDisabled();
      else await expect(confirm).toBeEnabled();
      // Tab stays inside the question.
      for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('[role=alertdialog]'))).toBe(true); }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(from).toBeFocused();
      await from.press('Enter');
      await expect(dialog).toBeVisible();
      await cancel.click();
      await expect(dialog).toBeHidden();
      await expect(from).toBeFocused();
      expect(await commands(page)).not.toContain(sends);
    });

    test(`${id}: the question fits a phone with large text`, async ({ page }) => {
      await openMachine(page, { width: 360, height: 800 });
      await overviewReady(page);
      await ask(page);
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await atRest(page);
      for (const size of ['100%', '200%']) {
        await page.evaluate(size => { document.documentElement.style.fontSize = size; }, size);
        await expect.poll(() => outside(page, '[role=alertdialog]'), size).toEqual([]);
        expect(await dialog.evaluate(node => { const box = node.getBoundingClientRect(); return node.scrollWidth <= node.clientWidth + 1 && box.top >= 0 && box.bottom <= innerHeight; }), size).toBe(true);
        await dialog.getByRole('button').last().scrollIntoViewIfNeeded();
        await expect(dialog.getByRole('button').last()).toBeInViewport({ ratio: .9 });
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      await audit(page, id);
    });
  }

  test('all five questions are one part', async ({ page }) => {
    await openMachine(page);
    await overviewReady(page);
    const looks: Record<string, unknown> = {};
    for (const [id, { ask }] of Object.entries(questions)) {
      await ask(page);
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      // Every confirm button is compared ready to press, and Remove in its Delete form.
      if (id === 'remove') await dialog.getByRole('radio', { name: 'Delete History', exact: true }).check();
      if (armed.includes(id)) await dialog.getByRole('checkbox').or(dialog.getByRole('switch')).first().check();
      await expect(dialog.getByRole('button').last()).toBeEnabled();
      await page.mouse.move(1, 1);
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
      await atRest(page);
      looks[id] = await dialog.evaluate(node => {
        const paint = (n: Element) => { const s = getComputedStyle(n); return [s.color, s.backgroundColor, s.backgroundImage, s.boxShadow, s.borderRadius, s.fontSize, s.fontWeight]; };
        const buttons = [...node.querySelectorAll('button')];
        return { frame: paint(node).slice(0, 5), title: paint(document.getElementById(node.getAttribute('aria-labelledby')!)!), cancel: paint(buttons.find(b => b.textContent === 'Cancel')!), confirm: paint(buttons.at(-1)!) };
      });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      if (id === 'leave') await page.evaluate(() => (document.querySelector('dialog.rank-member') as HTMLDialogElement).close());
    }
    for (const [id, look] of Object.entries(looks)) expect(look, id).toEqual(looks.remove);
  });
});

test.describe('Shared states', () => {
  test('loading is announced, shows no number and offers no page', async ({ page }) => {
    await openMachine(page, { hold: ['bootstrap'] });
    await expect(page.getByRole('status')).toHaveText('Checking local storage…');
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#main')).not.toContainText(/\d|Not available/);
  });

  test('usage that is still loading is never shown as zero or as missing', async ({ page }) => {
    await openMachine(page, { hold: ['load_local_usage'] });
    await expect(page.locator('[data-workspace-view="overview"]')).toBeVisible();
    await expect(page.locator('[data-workspace-view="overview"]').locator('[aria-busy="true"], [role="status"]').filter({ visible: true }).first()).toBeVisible();
    const tokens = page.locator('[data-overview-strip="tokens"]');
    if (await tokens.count()) { await expect(tokens).not.toContainText(/(^|\D)0(\D|$)/); await expect(tokens).not.toContainText('Not available'); }
  });

  for (const [startup, text, action] of [['unreadable', 'OpenUsage could not read its local state', 'Check desktop connection'], ['locked', 'Welcome back', 'Check workspace'], ['recovery_required', 'Your local data needs recovery', 'Check workspace']] as const) {
    test(`${startup}: the screen says what happened, holds one action and works on every width`, async ({ page }) => {
      await openMachine(page, { startup });
      await expect(page.getByRole('status')).toHaveText(text);
      const act = page.getByRole('button', { name: action, exact: true });
      for (const width of [1280, 768, 390, 360]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(() => outside(page), String(width)).toEqual([]);
        await expect(act).toBeInViewport({ ratio: 1 });
      }
      await audit(page, startup);
      // The action answers the keyboard, and the state comes back when nothing changed.
      const before = (await commands(page)).filter(c => c === 'bootstrap').length;
      await act.focus();
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await commands(page)).filter(c => c === 'bootstrap').length).toBeGreaterThan(before);
      await expect(page.getByRole('status')).toHaveText(text);
    });
  }

  test('logs without an account show their totals, and Left offers the first account', async ({ page }) => {
    await openMachine(page, { accounts: 'none' });
    await expect(page.locator('[data-overview-strip="tokens"] [data-exact-value]')).toBeVisible();
    const left = page.locator('[data-overview-strip="left"]');
    await expect(left).toContainText('Not available');
    await expect(left).toContainText('No accounts');
    await page.locator('[data-workspace-view="overview"]').getByRole('button', { name: 'Add account', exact: true }).first().click();
    await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
  });

  test('a first run without logs and accounts leaves no page blank and invents no number', async ({ page }) => {
    await openMachine(page, { accounts: 'none', logs: 'none' });
    const overview = page.locator('[data-workspace-view="overview"]');
    await expect(overview.getByRole('heading', { name: 'No usage found yet', exact: true })).toBeVisible();
    await expect(overview.getByRole('button', { name: 'Add account', exact: true }).first()).toBeVisible();
    await expect(overview.getByRole('button', { name: /scan/i }).first()).toBeVisible();
    await expect(overview.locator('[data-exact-value="0"]')).toHaveCount(0);
    for (const width of [1280, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      for (const view of views) {
        await navigate(page, view);
        const shown = page.locator(`[data-workspace-view="${view}"]`);
        await expect(shown).toContainText(/\S/);
        await expect(shown.getByRole('button').first()).toBeVisible();
        await expect.poll(() => outside(page), `${view} at ${width}`).toEqual([]);
      }
    }
    await navigate(page, 'overview');
    await audit(page, 'first run');
  });

  test('one mark, one look: Stale and Incomplete stand beside their numbers and open the reason (OU-DES-006)', async ({ page }) => {
    await openMachine(page, { stale: true });
    await overviewReady(page);
    const mark = (cell: string, word: string) => page.locator(`[data-overview-strip="${cell}"] [data-mark]`).filter({ hasText: new RegExp(`^${word}$`) });
    await expect(mark('value', 'Incomplete')).toHaveCount(1);
    await expect(mark('left', 'Stale')).toHaveCount(1);
    const look = (part: Locator) => part.evaluate(node => { const s = getComputedStyle(node); return [s.color, s.backgroundColor, s.borderRadius, s.fontSize, s.fontWeight]; });
    const incomplete = await look(mark('value', 'Incomplete'));
    expect(await look(mark('left', 'Stale'))).toEqual(incomplete);
    // A mark is a filled label. Its word does not rely on colour alone.
    expect(incomplete[1]).not.toMatch(/, 0\)$/);
    await page.locator('[data-overview-strip="left"]').click();
    await expect(page.locator('[data-detail-panel][open]')).toContainText('FreshnessStale');
    await page.keyboard.press('Escape');
    await audit(page, 'marks');
  });
});

test.describe('Errors that stay', () => {
  const change = (page: Page, next: Partial<MachineWindow['machine']>) => page.evaluate(next => { Object.assign((window as unknown as MachineWindow).machine, next); }, next);
  const fault = (page: Page, text: string | RegExp) => page.getByRole('alert').filter({ hasText: text }).filter({ visible: true });

  test('an expired sign-in stays on every page until it is fixed', async ({ page }) => {
    await openMachine(page, { issues: ['sign_in_required'] });
    await overviewReady(page);
    for (const view of views) {
      await navigate(page, view);
      await expect(fault(page, 'Work'), view).toHaveCount(1);
      await expect(fault(page, 'Work').getByRole('button', { name: /dismiss|close|hide/i }), view).toHaveCount(0);
    }
    await navigate(page, 'overview');
    await fault(page, 'Work').getByRole('button', { name: 'Sign in', exact: true }).press('Enter');
    await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
    await expect(page.locator(`[data-profile-id="${accountIds[0]}"]`)).toBeVisible();
    await change(page, { issues: [] });
    await page.clock.runFor(3000);
    await expect(fault(page, 'Work')).toHaveCount(0);
  });

  test('a failed log scan stays until a scan succeeds', async ({ page }) => {
    await openMachine(page, { scanFailed: true });
    await overviewReady(page);
    for (const view of ['accounts', 'rank', 'overview'] as const) {
      await navigate(page, view);
      await expect(fault(page, 'Codex'), view).toHaveCount(1);
    }
    await change(page, { scanFailed: false });
    await fault(page, 'Codex').getByRole('button', { name: /again/i }).click();
    await expect.poll(() => commands(page)).toContain('scan_local_logs');
    await page.clock.runFor(3000);
    await expect(fault(page, 'Codex')).toHaveCount(0);
  });

  test('several errors share one bar and one list, each with its own action', async ({ page }) => {
    await openMachine(page, { issues: ['sign_in_required', 'provider_error'], scanFailed: true });
    await overviewReady(page);
    const bar = page.getByRole('alert').filter({ visible: true });
    await expect(bar).toHaveCount(1);
    await bar.getByRole('button', { name: '2 more', exact: true }).click();
    const list = page.getByRole('dialog').filter({ visible: true });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    for (const [i, text] of ['Work', 'Personal', 'Codex'].entries()) {
      const item = list.getByRole('listitem').filter({ hasText: text }).first();
      await expect(item, String(i)).toBeVisible();
      expect(await item.getByRole('button').count(), text).toBeGreaterThan(0);
    }
    await page.keyboard.press('Escape');
    await expect(bar.getByRole('button', { name: '2 more', exact: true })).toBeFocused();
    for (const width of [768, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => outside(page), String(width)).toEqual([]);
      await expect(bar).toBeInViewport({ ratio: 1 });
    }
    await audit(page, 'errors');
  });
});

test.describe('Screen rules for the new parts (AT-85, OU-UI-012, OU-UI-013)', () => {
  test('every control reached with Tab shows a solid outline and has a name', async ({ page }) => {
    await openMachine(page, { issues: ['sign_in_required'] });
    await overviewReady(page);
    for (const view of views) {
      await navigate(page, view);
      await page.locator(`[data-workspace-nav="${view}"]`).focus();
      const start = await page.evaluateHandle(() => document.activeElement);
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        await atRest(page);
        const stop = await page.evaluate(start => {
          const node = document.activeElement as HTMLElement;
          if (node === document.body || node === start) return null;
          const ring = [node, node.parentElement!].map(n => getComputedStyle(n)).find(s => s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 2 && !/, 0\)$/.test(s.outlineColor));
          return { ring: !!ring, part: node.outerHTML.slice(0, 120) };
        }, start);
        if (!stop) break;
        expect(stop.ring, `${view}: ${stop.part}`).toBe(true);
      }
      await audit(page, view);
    }
  });

  test('numbers on Overview keep one name and at most one short line', async ({ page }) => {
    await openMachine(page, { stale: true });
    await overviewReady(page);
    const cells = await page.locator('[data-overview-strip]').evaluateAll(nodes => nodes.map(node => ({ id: (node as HTMLElement).dataset.overviewStrip, lines: (node as HTMLElement).innerText.split('\n').map(line => line.trim()).filter(Boolean), marks: [...node.querySelectorAll('[data-mark], .overview-strip-low')].map(m => m.textContent!.trim()) })));
    expect(cells).toHaveLength(8);
    for (const { id, lines, marks } of cells) {
      expect(marks.length, id).toBeLessThanOrEqual(1);
      const plain = lines.filter(line => !marks.includes(line));
      expect(plain.length, `${id}: ${plain.join(' | ')}`).toBeLessThanOrEqual(3);
      expect(plain.every(line => line.length <= 48), `${id}: ${plain.join(' | ')}`).toBe(true);
    }
  });

  for (const width of [360, 390, 768, 1280]) test(`the shell and General fit ${width} pixels`, async ({ page }) => {
    await openMachine(page, { width, height: 800, issues: ['sign_in_required'] });
    await overviewReady(page);
    for (const view of views) { await navigate(page, view); await atRest(page); await expect.poll(() => outside(page), view).toEqual([]); }
    await openPane(page, 'general');
    await expect.poll(() => outside(page), 'general').toEqual([]);
    await audit(page, `general at ${width}`);
  });
});

test.describe('The first Overview comes first (SC-061 point 4)', () => {
  test('no hidden page exists before the first Overview is painted', async ({ page }) => {
    await page.addInitScript(() => {
      const look = () => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-stage="total"] canvas'), total = document.querySelector<HTMLElement>('[data-overview-strip="tokens"] [data-exact-value]');
        if (canvas?.width && total) Object.assign(window, { firstPaint: Object.fromEntries(['accounts', 'rank', 'settings'].map(view => [view, document.querySelectorAll(`[data-workspace-view="${view}"] *`).length])) });
      };
      const watch = new MutationObserver(() => { if (!('firstPaint' in window)) look(); });
      watch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['width', 'data-exact-value'] });
    });
    await openMachine(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { firstPaint?: unknown }).firstPaint)).toEqual({ accounts: 0, rank: 0, settings: 0 });
    // The accounts are on Overview although nobody has opened their page.
    await expect(page.locator('[data-overview-strip="left"]')).toContainText('Personal');
    await expect(page.getByRole('region', { name: 'Left', exact: true })).toContainText('Work');
  });

  for (const [view, sign] of [['accounts', `[data-account-row="${accountIds[0]}"]`], ['settings', '[data-settings-tile="general"]']] as const) test(`${view} opens at once when it is pressed during the start`, async ({ page }) => {
    await openMachine(page);
    await page.locator(`[data-workspace-nav="${view}"]`).click();
    await expect(page.locator(sign)).toBeVisible();
    await expect(page.locator('[data-workspace-view="overview"]')).toBeHidden();
  });

  test('an account action from Overview arrives when Accounts was never opened', async ({ page }) => {
    await openMachine(page, { accounts: 'none' });
    await page.locator('[data-overview-add-account]').click();
    await expect(page.locator('[data-workspace-view="accounts"]')).toBeVisible();
    await expect(page.locator('#profile-provider')).toBeVisible();
  });
});
