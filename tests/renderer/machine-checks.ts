import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { atRest } from './navigation';

// Checks that every part of the new design shares (SC-061).
export const audit = async (page: Page, where: string) => {
  await atRest(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations, where).toEqual([]);
};
/** Everything a person reads or presses lies inside the window, and no button cuts its words. */
export const outside = (page: Page, root = 'body') => page.evaluate(root => {
  const wrong: string[] = document.scrollingElement!.scrollWidth > innerWidth + 1 ? ['page scrolls sideways'] : [];
  for (const node of document.querySelector(root)!.querySelectorAll<HTMLElement>('h1, h2, h3, p, button, input, [role=status], [role=alert]')) {
    if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || node.closest('.sr-only, .skip-link, [aria-hidden=true]')) continue;
    const box = node.getBoundingClientRect();
    // A bar that scrolls by itself may hold more than it shows.
    let scroller = node.parentElement;
    while (scroller && !(scroller.scrollWidth > scroller.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX))) scroller = scroller.parentElement;
    if (!scroller && box.width && (box.left < -1 || box.right > innerWidth + 1)) wrong.push(`outside: ${node.textContent!.trim().slice(0, 40)}`);
    // A long name on the board may end in an ellipsis. The table beside the board holds it in full.
    if (node.matches('[data-stage-label], [data-stage-label] *') && getComputedStyle(node).textOverflow === 'ellipsis') continue;
    if (node.matches('button') && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') wrong.push(`cut: ${node.textContent!.trim().slice(0, 40)}`);
  }
  return wrong;
}, root);

/** Paints every root name in one signal colour, removes every named picture, and returns the paint that did not follow. */
export const unnamed = (page: Page, selectors: string[]) => page.evaluate(async selectors => {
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

/** Where the focus is: 'shown' when a person can see and use the control, or what is wrong with it. */
export const focusState = (page: Page) => page.evaluate(() => {
  const node = document.activeElement as HTMLElement | null;
  if (!node || node === document.body) return 'lost';
  if (node.closest('[inert], [hidden], [aria-hidden=true]')) return `closed: ${node.outerHTML.slice(0, 80)}`;
  const box = node.getBoundingClientRect();
  const shown = node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box.width > 0 && box.right > 0 && box.left < innerWidth;
  return shown ? 'shown' : `out of view: ${node.outerHTML.slice(0, 80)}`;
});

/** True when a control that gets the focus from the keyboard has a line or a glow that it does not have at rest. */
export async function focusRing(control: Locator) {
  const paint = () => control.evaluate(async node => {
    await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => null)));
    // A field can carry the line for the control inside it.
    return [node, node.parentElement!].map(part => { const s = getComputedStyle(part); return s.outlineStyle === 'none' || s.outlineWidth === '0px' ? s.boxShadow : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.boxShadow}`; }).join('|');
  });
  await control.evaluate((node: HTMLElement) => node.blur());
  const rest = await paint();
  // Tab away and back, because WebKit draws the line only for a focus that a key moved.
  await control.focus();
  await control.page().keyboard.press('Tab');
  await control.page().keyboard.press('Shift+Tab');
  await expect(control).toBeFocused();
  return await paint() !== rest;
}

/** What still moves. With reduced motion the list is empty. */
export const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && Number(a.effect?.getComputedTiming().activeDuration) > 1).map(a => ((a.effect as KeyframeEffect).target as HTMLElement | null)?.className ?? ''));

/** Full sentences that explain a screen (OU-DES-003). Errors, live results, questions and facts about consent are not helper text (OU-DES-008), so `allowed` names the facts of a page. */
export const helperText = (page: Page, root: string, allowed: RegExp[] = []) => page.evaluate(([root, allowed]) => {
  const facts = allowed.map(source => new RegExp(source));
  const found = new Set<string>();
  for (const node of document.querySelectorAll<HTMLElement>(`${root} :is(p, small, li, dd, dt, span, figcaption)`)) {
    if (!node.checkVisibility({ visibilityProperty: true }) || node.closest('[role=alert], [role=status], [role=alertdialog], button, .sr-only, [data-fate]')) continue;
    const own = [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent).join(' ').replace(/\s+/g, ' ').trim();
    for (const sentence of own.match(/[^.]+\.(?=\s|$)/g) ?? []) {
      const words = sentence.trim();
      if (words.split(' ').length >= 4 && !facts.some(fact => fact.test(words))) found.add(words);
    }
  }
  return [...found];
}, [root, allowed.map(fact => fact.source)] as const);
