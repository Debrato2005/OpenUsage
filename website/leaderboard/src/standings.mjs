import { escape, estimatedValue, number, publicPage } from './public-page.mjs';

export const PERIODS = { '7d': '7 days', '30d': '30 days', all: 'All time' };
export const METRICS = { tokens: 'Tokens', value: 'Estimated value' };

function filters(label, options, selected, href) {
  const links = Object.entries(options).map(([value, text]) =>
    `<a href="${escape(href(value))}"${value === selected ? ' aria-current="true"' : ''}>${text}</a>`).join('');
  return `<nav aria-label="${label}"><span aria-hidden="true">${label}</span><div class="options">${links}</div></nav>`;
}

export function standingsPage(title, entries, period, metric) {
  const url = (range, order) => `/leaderboard?period=${range}&metric=${order}`;
  const rows = entries.map(entry => {
    const value = metric === 'value' ? estimatedValue(entry.estimatedValueMicros) : number.format(entry.totalTokens);
    return `<tr><td>${entry.rank}</td><th scope="row">${escape(entry.login)}</th><td class="value">${escape(value)}</td><td class="value">${escape(number.format(entry.activeDays))}</td><td class="date">${escape(entry.lastActive)}</td></tr>`;
  }).join('');
  const results = rows
    ? `<table aria-label="Rankings"><colgroup><col class="rank-column"><col><col class="value-column"><col class="days-column"><col class="date-column"></colgroup><thead><tr><th scope="col">Rank</th><th scope="col">GitHub login</th><th scope="col" class="value">${METRICS[metric]}</th><th scope="col" class="value">Active days</th><th scope="col">Last active</th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="empty">No entries in this period.</p>';
  return publicPage('OpenUsage leaderboard', 'Leaderboard', title, '/leaderboard.css', `<div class="filters">
${filters('Period', PERIODS, period, value => url(value, metric))}
${filters('Rank by', METRICS, metric, value => url(period, value))}
</div>
<div class="results">${results}</div>`, 'public, max-age=60, s-maxage=300');
}

// The colours are the ones of desktop/src/theme.css. These pages load no other file.
export const STANDINGS_CSS = `
:root {
  color-scheme: dark;
  --text: #eceae5;
  --strong: #f8f6f1;
  --muted: #bfbcb6;
  --focus: #ffbd7e;
  --plate-shadow: 0 0 0 1px #131312, 0 0 0 2px rgb(255 255 255 / .05), 0 5px 10px rgb(0 0 0 / .35), inset 0 1px 0 rgb(255 255 255 / .14);
  --display: linear-gradient(180deg, #15110e, #1d1713);
  --display-ink: #f8c08a;
  --display-shadow: 0 0 0 1px #0d0d0c, 0 1px 0 1.5px rgb(255 255 255 / .08), inset 0 1px 3px rgb(0 0 0 / .8);
  background: #262625;
  color: var(--text);
  font: 14px / 1.45 "DM Sans", system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { position: relative; margin: 0; isolation: isolate; }
body::before { content: ''; position: fixed; inset: 0; z-index: -1; background: linear-gradient(100deg, transparent 30%, rgb(0 0 0 / .3) 78%), linear-gradient(180deg, #4f4f4e, #484847 14%, #393938 42%, #2d2d2c 68%, #282827); }
main { display: flex; flex-direction: column; max-width: 66rem; min-height: 100vh; margin: auto; padding: 0 clamp(.875rem, 3vw, 1.75rem); }
a { color: inherit; text-underline-offset: .18em; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.brand { display: inline-flex; align-items: center; gap: .75rem; min-height: 66px; color: #f1ece2; font-size: 1.0625rem; font-weight: 600; text-decoration: none; }
.brand svg { width: 1.875rem; height: 1.875rem; }
h1 { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .75rem; margin: 1rem 0 1.125rem; color: var(--strong); font-size: 1.75rem; font-weight: 600; line-height: 1.2; letter-spacing: -.02em; overflow-wrap: anywhere; }
h1 span { color: var(--muted); font-size: .875rem; font-weight: 400; letter-spacing: 0; }
.filters { display: flex; flex-wrap: wrap; gap: .75rem 1.25rem; margin-bottom: 1.25rem; }
nav { display: flex; align-items: center; gap: .625rem; }
nav span { color: var(--muted); font-size: .8125rem; }
.options { display: flex; border-radius: .375rem; background: linear-gradient(180deg, #474746, #3b3b3a); box-shadow: 0 0 0 1.5px #121211, 0 0 0 2.5px rgb(255 255 255 / .1), inset 0 1px 0 rgb(255 255 255 / .14); }
.options a { position: relative; display: inline-flex; align-items: center; min-height: 2.375rem; padding: 0 .875rem 5px; color: #dedbd5; font-size: .8125rem; font-weight: 500; text-decoration: none; white-space: nowrap; box-shadow: inset -1px 0 0 #1b1b1a; }
.options a:first-child { border-radius: .375rem 0 0 .375rem; }
.options a:last-child { border-radius: 0 .375rem .375rem 0; box-shadow: none; }
.options a:hover { color: #fff; }
.options a::before { content: ''; position: absolute; bottom: 4px; left: 50%; width: 16px; height: 2.5px; margin-left: -8px; border-radius: 2px; background: #1c1c1b; }
.options a[aria-current] { background: linear-gradient(180deg, #2b2b2a, #343433); box-shadow: inset 0 2px 4px rgb(0 0 0 / .55); color: #fff3e4; }
.options a[aria-current]::before { background: linear-gradient(180deg, #ffc691, #ee9650); }
.options a:focus-visible { outline-offset: -2px; z-index: 1; }
.results { overflow: hidden; border-radius: 9px; background: linear-gradient(180deg, rgb(255 255 255 / .028), rgb(0 0 0 / .05)); box-shadow: var(--plate-shadow); }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.rank-column { width: 5.5rem; }
.value-column { width: 26%; }
.days-column { width: 7rem; }
.date-column { width: 8rem; }
th, td { padding: .625rem clamp(.45rem, 2vw, 1.375rem); text-align: left; overflow-wrap: anywhere; }
thead th { background: #373736; color: var(--muted); font-size: .8125rem; font-weight: 500; }
tbody th { color: var(--strong); font-weight: 600; }
tbody td, tbody th { border-top: 1px solid #1b1b1a; }
tbody tr:hover { background: rgb(255 255 255 / .045); }
.value { text-align: right; }
.empty { margin: 0; padding: 1.25rem; color: var(--muted); }
.attribution { margin-top: auto; padding: 2rem 0 .5rem; color: var(--muted); font-size: .75rem; }
.attribution a:hover { color: var(--text); }
@media (max-width: 30rem) {
  .options a { min-height: 2.75rem; }
  th, td { padding-inline: .375rem; }
  .rank-column { width: 2.875rem; }
  .value-column { width: 28%; }
  .days-column { width: 3.25rem; }
  .date-column { width: 5.25rem; }
  tbody .value, tbody .date { font-size: .8125rem; }
}
@media (forced-colors: active) {
  .options, .results { border: 1px solid CanvasText; }
  .options a[aria-current] { text-decoration: underline; }
}
`;
