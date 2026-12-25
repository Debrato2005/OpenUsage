export const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const number = new Intl.NumberFormat('en-US');

export function estimatedValue(micros) {
  if (micros === null) return 'Not available';
  const digits = String(micros).padStart(7, '0');
  const whole = number.format(BigInt(digits.slice(0, -6)));
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${fraction}`;
}

const SITE = 'https://openusage-web.debrato.workers.dev';
const MARK = '<svg viewBox="-2 -2 104 104" aria-hidden="true"><path d="M84 26A42 42 0 1 0 39 91" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round"/><g fill="currentColor"><rect x="52" y="65" width="12" height="35" rx="6"/><rect x="69" y="51" width="12" height="44" rx="6"/><rect x="86" y="38" width="12" height="46" rx="6"/></g></svg>';

export function publicPage(title, heading, label, stylesheet, content, cacheControl = 'no-store', meta = '') {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${meta}<title>${escape(title)}, ${escape(label)}</title><link rel="stylesheet" href="${escape(stylesheet)}"></head>
<body><main><header><a class="brand" href="${SITE}/">${MARK}OpenUsage</a><h1>${escape(heading)} <span>${escape(label)}</span></h1></header>
${content}
<footer class="attribution"><p>Local logs read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with <a href="https://github.com/Debrato2005/OpenUsage/tree/main/patches/ccusage" target="_blank" rel="noopener noreferrer">OpenUsage patches</a>. Not affiliated with any AI provider. <a href="${SITE}/privacy">Privacy</a> · <a href="${SITE}/terms">Terms</a></p></footer></main></body></html>`, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': cacheControl,
    },
  });
}
