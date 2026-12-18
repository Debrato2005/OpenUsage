export const escape = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const number = new Intl.NumberFormat('en-US');

export function estimatedValue(micros) {
  if (micros === null) return 'Not available';
  const digits = String(micros).padStart(7, '0');
  const whole = number.format(BigInt(digits.slice(0, -6)));
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${fraction}`;
}

export function publicPage(title, heading, label, stylesheet, content, cacheControl = 'no-store') {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}, ${escape(label)}</title><link rel="stylesheet" href="${escape(stylesheet)}"></head>
<body><main><header><p class="brand">OpenUsage</p><h1>${escape(heading)} <span>${escape(label)}</span></h1></header>
${content}</main></body></html>`, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': cacheControl,
    },
  });
}
