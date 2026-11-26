export const PERIODS = { '7d': '7 days', '30d': '30 days', all: 'All time' };
export const METRICS = { tokens: 'Tokens', value: 'Estimated value' };

const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const number = new Intl.NumberFormat('en-US');

function estimatedValue(micros) {
  if (micros === null) return 'Not available';
  const digits = String(micros).padStart(7, '0');
  const whole = number.format(BigInt(digits.slice(0, -6)));
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${fraction}`;
}

function filters(label, options, selected, href) {
  const links = Object.entries(options).map(([value, text]) =>
    `<a href="${escape(href(value))}"${value === selected ? ' aria-current="true"' : ''}>${text}</a>`).join('');
  return `<nav aria-label="${label}"><span aria-hidden="true">${label}</span><div class="options">${links}</div></nav>`;
}

export function standingsPage(title, entries, period, metric) {
  const url = (range, order) => `/leaderboard?period=${range}&metric=${order}`;
  const rows = entries.map(entry => {
    const value = metric === 'value' ? estimatedValue(entry.estimatedValueMicros) : number.format(entry.totalTokens);
    return `<tr><td>${entry.rank}</td><th scope="row">${escape(entry.login)}</th><td class="value">${escape(value)}</td></tr>`;
  }).join('');
  const results = rows
    ? `<table aria-label="Rankings"><colgroup><col class="rank-column"><col><col class="value-column"></colgroup><thead><tr><th scope="col">Rank</th><th scope="col">GitHub login</th><th scope="col" class="value">${METRICS[metric]}</th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="empty">No entries in this period.</p>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenUsage leaderboard, ${escape(title)}</title><link rel="stylesheet" href="/leaderboard.css"></head>
<body><main><header><p class="brand">OpenUsage</p><h1>Leaderboard <span>${escape(title)}</span></h1></header>
<div class="filters">
${filters('Period', PERIODS, period, value => url(value, metric))}
${filters('Rank by', METRICS, metric, value => url(period, value))}
</div>
<div class="results">${results}</div></main></body></html>`;
}

export const STANDINGS_CSS = `
:root {
  color-scheme: light dark;
  --background: #e8e2d6;
  --surface: #f5f0e7;
  --text: #201c17;
  --muted: #5d554c;
  --rule: #b8ad9d;
  --accent: #6f3e21;
  --selection: #d9cbb8;
  font: 100% / 1.5 system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #0b0b0c;
    --surface: #171513;
    --text: #ece6da;
    --muted: #bfb5a6;
    --rule: #544c41;
    --accent: #e2a775;
    --selection: #3d3027;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--background); color: var(--text); }
main { max-width: 62rem; margin: auto; padding: clamp(1rem, 4vw, 3rem); }
header { margin: 0 0 2rem; }
.brand { margin: 0 0 .75rem; font-weight: 700; letter-spacing: -.02em; color: var(--accent); }
h1 { margin: 0; font-size: clamp(2.25rem, 7vw, 4.5rem); line-height: 1.05; letter-spacing: -.055em; }
h1 span { display: block; margin-top: .65rem; font-size: .95rem; font-weight: 600; letter-spacing: 0; color: var(--muted); }
.filters { display: flex; flex-wrap: wrap; gap: 1rem 2rem; margin-bottom: 1.5rem; }
nav span { display: block; margin-bottom: .35rem; font-size: .875rem; font-weight: 650; }
.options { display: flex; flex-wrap: wrap; gap: .35rem; }
.options a {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: .4rem .75rem;
  border: 1px solid var(--rule);
  border-radius: .25rem;
  color: inherit;
  text-decoration: none;
}
.options a:hover { text-decoration: underline; }
.options a[aria-current] { border-color: var(--accent); background: var(--selection); font-weight: 700; }
.options a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.results { overflow: hidden; border: 1px solid var(--rule); border-radius: .35rem; background: var(--surface); }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.rank-column { width: 5rem; }
.value-column { width: 38%; }
th, td { padding: .75rem clamp(.45rem, 2vw, 1.25rem); text-align: left; overflow-wrap: anywhere; }
thead th { background: var(--selection); font-size: .875rem; }
tbody th { font-weight: 650; }
tbody td, tbody th { border-top: 1px solid var(--rule); }
tbody td { font-variant-numeric: tabular-nums; }
.value { text-align: right; }
.empty { margin: 0; padding: 1.25rem; color: var(--muted); }
@media (max-width: 30rem) {
  .rank-column { width: 3.15rem; }
  .value-column { width: 48%; }
  tbody .value { font-size: .875rem; }
}
@media (forced-colors: active) {
  .options a[aria-current] { text-decoration: underline; }
  .options a:focus-visible { outline-color: Highlight; }
}
`;
