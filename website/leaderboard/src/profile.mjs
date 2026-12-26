import tools from '../../../crates/openusage-locallogs/sources/tools.json' with { type: 'json' };
import { escape, estimatedValue, number, publicPage } from './public-page.mjs';
import { STANDINGS_CSS } from './standings.mjs';

export const PROFILE_DAYS = 400;

const BOARD_DAYS = 30, KEYS = 14, DAY_MS = 86_400_000;
const shift = (date, days) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
const TINTS = ['#e3bd72', '#66a8ee', '#f3a469', '#a99cf0', '#c9cb6c', '#ef93bb', '#7be3a1', '#7fe9d8', '#f2cf5b', '#8fb0ff'];
const text = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

/** Two keys for each step of a day, stacked by tool. A day without usage is a gap and never a zero. */
function board(dates) {
  const last = [...dates.keys()].sort().at(-1), first = shift(last, 1 - BOARD_DAYS);
  const days = Array.from({ length: BOARD_DAYS }, (_, index) => dates.get(shift(first, index)));
  const amount = rows => (rows ?? []).reduce((sum, row) => sum + BigInt(row.tokens), 0n);
  const most = days.reduce((most, rows) => amount(rows) > most ? amount(rows) : most, 1n), used = new Set();
  const cap = KEYS * 2;
  const keys = days.flatMap((rows, column) => {
    if (!rows) return [];
    const ordered = [...rows].sort((a, b) => tools[a.tool].order - tools[b.tool].order);
    for (const { tool } of ordered) used.add(tool);
    const items = ordered
      .filter(({ tokens }) => BigInt(tokens) > 0n)
      .map(({ tool, tokens }) => ({
        tint: tools[tool].tint,
        tokens: BigInt(tokens),
        count: Math.max(1, Number((BigInt(tokens) * BigInt(cap) + most / 2n) / most)),
      }));
    // Keep every positive tool visible inside the 28-key column even at extreme ratios.
    let allocated = items.reduce((sum, item) => sum + item.count, 0);
    while (allocated > cap) {
      let pick = -1;
      let worst = 0n;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.count <= 1) continue;
        const over = BigInt(item.count) * most - item.tokens * BigInt(cap);
        if (pick < 0 || over > worst || (over === worst && item.count > items[pick].count)) {
          pick = i;
          worst = over;
        }
      }
      if (pick < 0) break;
      items[pick].count--;
      allocated--;
    }
    const lit = [];
    for (const item of items) {
      for (let n = 0; n < item.count && lit.length < cap; n++) lit.push(item.tint);
    }
    return Array.from({ length: cap }, (_, key) =>
      `<rect x="${column * 25 + (key % 2) * 10}" y="${(KEYS - 1 - (key >> 1)) * 10}" width="8.6" height="8.6" rx="1.4"${lit[key] === undefined ? '' : ` class="t${lit[key]}"`}/>`);
  }).join('');
  const names = Object.keys(tools).filter(tool => used.has(tool)).map(tool => `<li class="t${tools[tool].tint}">${escape(tools[tool].name)}</li>`).join('');
  return `<figure class="board"><div class="well"><svg viewBox="0 0 ${BOARD_DAYS * 25 - 6} ${KEYS * 10}" aria-hidden="true">${keys}</svg></div>
<figcaption><ul>${names}</ul><span>${text.format(Date.parse(first))} to ${text.format(Date.parse(last))}</span></figcaption></figure>`;
}

export function profilePage(title, login, entries) {
  const dates = Map.groupBy(entries, entry => entry.date);
  const tables = Array.from(dates, ([date, rows]) => {
    const cells = rows.map(({ tool, tokens, value }) =>
      `<tr><th scope="row">${escape(tools[tool].name)}</th><td class="value">${escape(number.format(tokens))}</td><td class="value">${escape(estimatedValue(value))}</td></tr>`).join('');
    return `<section class="profile-day">
<h2 id="day-${escape(date)}"><time datetime="${escape(date)}">${escape(date)}</time></h2>
<div class="results"><table aria-labelledby="day-${escape(date)}"><colgroup><col><col class="profile-tokens"><col class="profile-value"></colgroup>
<thead><tr><th scope="col">Tool</th><th scope="col" class="value">Tokens</th><th scope="col" class="value">Estimated value</th></tr></thead><tbody>${cells}</tbody></table></div>
</section>`;
  }).join('');
  const activeDays = Array.from(dates.values()).filter(rows => rows.reduce((sum, entry) => sum + BigInt(entry.tokens), 0n) > 0n).length;
  const totalTokens = entries.reduce((sum, entry) => sum + BigInt(entry.tokens), 0n);
  const summary = entries.length > 0
    ? `<dl class="profile-summary"><div><dt>Tokens, last ${PROFILE_DAYS} days</dt><dd>${escape(number.format(totalTokens))}</dd></div>
<div><dt>Estimated value</dt><dd>${escape(estimatedValue(entries.some(entry => entry.value === null) ? null : entries.reduce((sum, entry) => sum + BigInt(entry.value), 0n)))}</dd></div>
<div><dt>Active days</dt><dd>${activeDays}</dd></div></dl>${board(dates)}`
    : '';
  const content = tables ? `${summary}${tables}` : `<p class="empty results">No usage in the last ${PROFILE_DAYS} days.</p>`;
  const og = `<meta property="og:type" content="profile"><meta property="og:title" content="${escape(`@${login} on OpenUsage`)}"><meta property="og:description" content="${escape(`${title} usage summary for the last ${PROFILE_DAYS} days.`)}">`;
  return publicPage(`@${login} on OpenUsage`, `@${login}`, title, '/u/profile.css', content, 'no-store', og);
}

export const PROFILE_CSS = STANDINGS_CSS + `
.profile-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .875rem 1.125rem; margin: 0 0 1.25rem; padding: .875rem 1.125rem 1.125rem; border-radius: 9px; box-shadow: var(--plate-shadow); }
.profile-summary dt { margin-bottom: .5rem; color: #cfccc6; font-size: .8125rem; }
.profile-summary dd { margin: 0; padding: .4375rem .8125rem; border-radius: .25rem; background: var(--display); box-shadow: var(--display-shadow); color: var(--display-ink); font-size: 1.375rem; font-weight: 500; overflow-wrap: anywhere; }
.board { margin: 0 0 1.75rem; padding: 14px 14px 0; border-radius: 12px; background: linear-gradient(100deg, transparent 12%, rgb(0 0 0 / .3) 58%, rgb(0 0 0 / .42)), linear-gradient(180deg, #d2d3ce, #bbbcb7 16%, #9d9e99 40%, #7e7e7c 60%, #666664 80%, #585856); box-shadow: 0 0 0 1px #1a1a19, 0 6px 14px rgb(0 0 0 / .42), inset 0 1px 0 rgb(255 255 255 / .55); }
.well { padding: 14px; border-radius: 7px; background: linear-gradient(180deg, #414140, #2b2b2a); box-shadow: 0 0 0 1px rgb(20 20 19 / .85), inset 1px 3px 5px rgb(0 0 0 / .6); }
.well svg { display: block; width: 100%; height: auto; }
.well rect { fill: #333332; stroke: #161615; stroke-width: .6; }
.board figcaption { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .25rem 1.25rem; padding: .5rem .25rem; color: #f1eee8; font-size: .78125rem; text-shadow: 0 1px 1px rgb(0 0 0 / .6); }
.board ul { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; margin: 0; padding: 0; list-style: none; }
.board li::before { content: ''; display: inline-block; width: .5rem; height: .5rem; margin-right: .4375rem; border-radius: 50%; background: var(--lamp); box-shadow: 0 0 0 1px rgb(0 0 0 / .55); }
${TINTS.map((colour, tint) => `.t${tint} { --lamp: ${colour}; } .well rect.t${tint} { fill: ${colour}; }`).join('\n')}
.profile-day { margin: 0 0 1.25rem; }
.profile-day h2 { margin: 0 0 .5rem; font-size: .9375rem; font-weight: 600; }
.profile-tokens { width: 30%; }
.profile-value { width: 39%; }
@media (max-width: 30rem) {
  .profile-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; padding: .875rem; }
  .profile-summary div:first-child { grid-column: 1 / -1; }
  .profile-summary dd { padding-inline: .625rem; font-size: 1.125rem; }
  .board { padding: 10px 10px 0; } .well { padding: 8px; }
  .profile-tokens { width: 32%; }
  .profile-value { width: 34%; }
  .profile-day th, .profile-day td { padding-inline: .375rem; }
  .profile-day tbody th { font-size: .875rem; }
}
`;
