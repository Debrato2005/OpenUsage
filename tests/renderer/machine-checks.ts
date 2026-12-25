import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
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
