import tools from '../../../crates/openusage-locallogs/sources/tools.json' with { type: 'json' };
import { escape, estimatedValue, number, publicPage } from './public-page.mjs';
import { STANDINGS_CSS } from './standings.mjs';

export const PROFILE_DAYS = 400;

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
  const totalTokens = entries.reduce((sum, entry) => sum + BigInt(entry.tokens), 0n);
  const summary = entries.length > 0
    ? `<p class="profile-summary">${escape(number.format(totalTokens))} tokens across ${dates.size} ${dates.size === 1 ? 'day' : 'days'} (last ${PROFILE_DAYS} days).</p>`
    : '';
  const content = tables ? `${summary}${tables}` : `<p class="empty results">No usage in the last ${PROFILE_DAYS} days.</p>`;
  const og = `<meta property="og:type" content="profile"><meta property="og:title" content="${escape(`@${login} on OpenUsage`)}"><meta property="og:description" content="${escape(`${title} usage summary for the last ${PROFILE_DAYS} days.`)}">`;
  return publicPage(`@${login} on OpenUsage`, `@${login}`, title, '/u/profile.css', content, 'no-store', og);
}

export const PROFILE_CSS = STANDINGS_CSS + `
h1 { overflow-wrap: anywhere; }
.profile-day { margin: 0 0 1.5rem; }
.profile-day h2 { margin: 0 0 .5rem; font-size: 1rem; }
.profile-tokens { width: 30%; }
.profile-value { width: 39%; }
@media (max-width: 30rem) {
  .profile-tokens { width: 34%; }
  .profile-value { width: 45%; }
  .profile-day th, .profile-day td { padding-inline: .375rem; }
  .profile-day tbody th { font-size: .875rem; }
}
`;
