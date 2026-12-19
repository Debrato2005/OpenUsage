import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { handle } from '../../../website/private-sync/src/worker.mjs';

const origin = 'https://web.invalid';
const now = Date.parse('2026-12-19T12:00:00Z');
const ASSETS = {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', ttf: 'font/ttf' };
    const body = await readFile(new URL('../dist' + path, import.meta.url));
    return new Response(body, { headers: { 'content-type': types[path.split('.').pop()] } });
  },
};

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

for (const path of ['/', '/accounts', '/rank', '/link', '/privacy', '/terms']) {
  test('AT-130 AT-136 hosted disclosures and resource isolation on ' + path, async ({ page }) => {
    const external = [];
    await page.clock.setFixedTime(new Date(now));
    // Exercise the Worker and built assets in process, including its actual response headers.
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push(url.origin);
        return route.abort();
      }
      const response = await handle(new Request(url), { ASSETS }, async () => new Response(null, { status: 503 }), now);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    });
    const response = await page.goto(origin + path);
    expect(response.status()).toBe(200);
    const policy = response.headers()['content-security-policy'];
    expect(policy).toMatch(/default-src 'none'/);
    expect(policy).toMatch(/script-src 'self'/);
    expect(policy).not.toMatch(/unsafe-inline|'unsafe-eval'|\*|https?:/);
    const footer = page.getByRole('contentinfo');
    await expect(footer).toContainText(/not affiliated/i);
    await expect(footer).toContainText(/MIT.*modified/i);
    await expect(footer.getByRole('link', { name: 'ccusage' })).toHaveAttribute('href', /^https:\/\/github.com\/ryoppippi\/ccusage\/?$/);
    await expect(footer.getByRole('link', { name: /patches/i })).toHaveAttribute('href', /\/patches\/ccusage/);
    for (const name of ['Privacy', 'Terms']) {
      const link = footer.getByRole('link', { name });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', '/' + name.toLowerCase());
      await link.focus();
      await expect(link).toBeFocused();
    }
    if (path === '/privacy') {
      const policyText = page.getByRole('article');
      for (const term of [/90 days/i, /12 months/i, /delet/i, /contact/i, /sync/i, /rank|leaderboard/i]) {
        await expect(policyText).toContainText(term);
      }
    }
    if (path === '/terms') await expect(page.getByRole('article')).toContainText(/terms/i);
    // Check the public contact while the page is already open.
    if (path === '/privacy' || path === '/terms') {
      const article = page.getByRole('article');
      await expect(article).toBeVisible();
      expect(await article.innerText()).toMatch(/[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i);
      await expect(article).not.toContainText(/placeholder/i);
    }
    expect(external).toEqual([]);
  });
}
