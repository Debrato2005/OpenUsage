import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { handle } from '../../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../../website/leaderboard/test/d1.mjs';

test('SC-061 Field has no module dependencies', async () => {
  const source = await readFile(new URL('../../../desktop/src/stage/field.ts', import.meta.url), 'utf8');
  expect(source).toMatch(/export class Field\b/);
  expect(ts.preProcessFile(source, true, true).importedFiles).toEqual([]);
});

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

test('OU-BOARD-004 public pages, assets and cacheable standings isolate private fields', async ({ page }) => {
  const origin = 'https://board.invalid';
  const now = new Date('2026-12-18T12:00:00Z');
  const DB = d1();
  page.once('close', () => DB.raw.close());
  const env = { DB, JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const secrets = {
    message: 'orchid-message-951', path: '/home/fixture/secret-951', project: 'orchid-worktree-951',
    email: 'orchid951@example.invalid', token: 'private-session-951', providerAccountId: 'orchid-account-951',
  };
  const deps = { fetchGitHubUser: async () => ({ id: 87461951, login: 'public-finch', email: secrets.email }) };
  const githubToken = 'gho_' + 'z'.repeat(36);
  const deviceId = '12345678-1111-4111-8111-111111111111';
  const post = (path, body, token) => handle(new Request(origin + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
  }), env, deps, now);
  const join = await post('/v1/join', { githubToken, deviceId });
  expect(join.ok).toBe(true);
  const { token } = await join.json();
  const row = { date: '2026-12-18', tool: 'codex', model: 'fixture', totalTokens: 67890, estimatedValueMicros: null };
  const forbidden = [...Object.values(secrets), githubToken, deviceId, token, '87461951'];
  function clean(text) {
    for (const value of forbidden) {
      expect(text).not.toContain(value);
      expect(text).not.toContain(encodeURIComponent(value));
    }
  }
  for (const [key, value] of Object.entries(secrets)) {
    const result = await post('/v1/sync', { deviceId, rows: [{ ...row, [key]: value }] }, token);
    expect(result.status).toBe(400);
    clean(await result.text());
  }
  expect(DB.raw.prepare('SELECT count(*) AS n FROM days').get().n).toBe(0);
  expect((await post('/v1/sync', { deviceId, rows: [row] }, token)).ok).toBe(true);
  expect((await post('/v1/profile', { public: true }, token)).ok).toBe(true);
  const external = [];
  const get = async url => {
    const response = await handle(new Request(url, { headers: {
      cookie: 'session=' + secrets.token, 'x-private': secrets.email,
    } }), env, deps, now);
    const headers = Object.fromEntries(response.headers);
    const body = await response.text();
    clean(JSON.stringify(headers) + body);
    expect(headers).not.toHaveProperty('set-cookie');
    return { status: response.status, headers, body };
  };
  await page.route('**/*', async route => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin || request.method() !== 'GET') {
      external.push(request.url());
      return route.abort();
    }
    await route.fulfill(await get(request.url()));
  });
  const api = await get(origin + '/v1/leaderboard?period=7d&metric=tokens');
  expect(api.status).toBe(200);
  expect(api.body).toContain('public-finch');
  for (const path of ['/', '/leaderboard', '/u/public-finch']) {
    const response = await page.goto(origin + path);
    expect(response.status()).toBe(200);
    const policy = response.headers()['content-security-policy'];
    expect(policy).toMatch(/default-src 'none'/);
    expect(policy).not.toMatch(/unsafe-|\*|https?:|script-src (?!'none')/);
    await expect(page.locator('script, iframe, object, embed')).toHaveCount(0);
    await expect(page.getByRole('main')).toContainText('67,890');
    await expect(page.getByRole('main')).toContainText('Self-reported');
    await expect(page.locator('footer')).toContainText(/not affiliated/i);
    for (const name of ['Privacy', 'Terms']) {
      const link = page.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', new RegExp('/' + name.toLowerCase() + '$'));
      await link.focus();
      await expect(link).toBeFocused();
    }
    clean(await page.content());
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.getByRole('table')).toContainText('Not available');
  expect(external).toEqual([]);
  expect((await post('/v1/profile', { public: false }, token)).ok).toBe(true);
  const removed = await page.reload();
  expect(removed.status()).toBe(404);
  expect(await page.content()).not.toMatch(/67,890|og:description/);
});
