export const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const number = new Intl.NumberFormat('en-US');

export function estimatedValue(micros) {
  if (micros === null) return 'Not available';
  const digits = String(micros).padStart(7, '0');
  const whole = number.format(BigInt(digits.slice(0, -6)));
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${fraction}`;
}

export function publicPage(title, heading, label, stylesheet, content, cacheControl = 'no-store', meta = '') {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${meta}<title>${escape(title)}, ${escape(label)}</title><link rel="stylesheet" href="${escape(stylesheet)}"></head>
<body><main><header><p class="brand">OpenUsage</p><h1>${escape(heading)} <span>${escape(label)}</span></h1></header>
${content}
<footer class="attribution"><p>Local logs read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with <a href="https://github.com/Debrato2005/OpenUsage/tree/main/patches/ccusage" target="_blank" rel="noopener noreferrer">OpenUsage patches</a>. Not affiliated with any AI provider. <a href="https://openusage-web.debrato.workers.dev/privacy">Privacy</a> · <a href="https://openusage-web.debrato.workers.dev/terms">Terms</a></p></footer></main></body></html>`, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': cacheControl,
    },
  });
}
