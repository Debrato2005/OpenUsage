import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { handle, Workspace } from '../../../website/private-sync/src/worker.mjs';
import { sqliteFixture } from '../../../website/private-sync/test/support/sqlite.mjs';
import { openRefresh } from '../../../tests/support/refresh-proof.mjs';

import { handle as publicWorker } from '../../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../../website/leaderboard/test/d1.mjs';

const board = 'https://board.invalid';
const syntheticToken = 'gho_' + 'a'.repeat(36);
const root = Buffer.alloc(32, 7);
const now = Date.now();
const usageDate = new Date(now).toISOString().slice(0, 10);
const follow = new Date(now + 60 * 60 * 1000).toISOString();
const exact = '9007199254740993';

function sealed(device, revision, count, edit) {
  const timestamp = new Date(now).toISOString();
  const common = { observedAtUtc: timestamp, totalTokens: count, estimatedValueMicros: null };
  const content = {
    schemaVersion: 1, deviceId: device, revision: String(revision), capturedAtUtc: timestamp, timeZone: 'Asia/Kolkata',
    profiles: [{ accountId: '12345678-1234-4abc-9def-000000000002', alias: 'Work', provider: 'codex',
      connectionState: 'connected', archived: false, activity: null,
      quota: { sourceMethod: 'account/rateLimits/read', scope: 'account_quota_with_unknown_application_scope',
        observedAtUtc: timestamp, limits: [{ ordinal: 0, primary: { usedPercent: 31, windowDurationMins: '300',
          resetsAtUtc: follow, resetState: 'stable' }, secondary: null }] },
      subscriptions: [{ currency: 'USD', currencyScale: 2, amountMinor: '2000', intervalUnit: 'month',
        intervalCount: '1', renewalDate: null, observedAtUtc: timestamp, archived: false }] }],
    localUsage: { fromDate: usageDate, toDate: usageDate,
      grouped: [{ tool: 'codex', timeZone: 'UTC', observedAtUtc: timestamp,
        dated: [{ ...common, date: usageDate, retained: false }], datedTotal: common, unplacedTotal: null }], legacy: [] },
  };
  edit?.(content);
  const zip = gzipSync(JSON.stringify(content));
  const padded = Buffer.alloc(4096);
  padded.writeUInt32BE(zip.byteLength);
  zip.copy(padded, 4);
  const header = Buffer.alloc(22);
  header.write('OUSN');
  header[4] = header[21] = 1;
  header.writeBigUInt64BE(1n, 5);
  header.writeBigUInt64BE(BigInt(revision), 13);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', root, iv);
  cipher.setAAD(Buffer.concat([header, Buffer.from(device.replaceAll('-', ''), 'hex')]));
  return Buffer.concat([header, iv, cipher.update(padded), cipher.final(), cipher.getAuthTag()]);
}

function standings(period, metric) {
  const entries = Array.from({ length: 12 }, (_, index) => ({
    rank: String(index + 1), login: index === 0 ? 'fixture-top' : `fixture-${index}`,
    totalTokens: String(18_244_000_000 - index * 1_000_000_000), estimatedValueMicros: String(812_560_000 - index * 20_000_000),
    activeDays: '6', lastActive: usageDate,
  }));
  const start = metric === 'value' ? 1_000_000n : 100_000_000n;
  const field = Array.from({ length: 36 }, (_, index) => ({
    low: String(start + start * BigInt(index) * 8n), high: String(start + start * BigInt(index + 1) * 8n),
    count: String(1 + (index * 11 % 31)),
  }));
  return { title: 'Self-reported', period, metric, entries, field };
}

async function fixture(page, publicService) {
  const directory = await mkdtemp(join(tmpdir(), 'openusage-web-'));
  const certFile = join(directory, 'test.pem'), keyFile = join(directory, 'test.key');
  let tls;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', keyFile, '-out', certFile],
      { stdio: 'ignore', timeout: 5_000 });
    tls = { cert: await readFile(certFile), key: await readFile(keyFile) };
  } finally { await rm(directory, { recursive: true, force: true }); }

  let cleanup;
  const { state } = sqliteFixture({ after: fn => { cleanup = fn; } });
  const sockets = new Set();
  state.getWebSockets = () => [...sockets];
  state.acceptWebSocket = socket => sockets.add(socket);
  const workspace = new Workspace(state);
  const env = {
    BOARD_ORIGIN: board,
    PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
    PRIVATE_WORKSPACES: { getByName: () => workspace },
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', ttf: 'font/ttf' };
        const contentType = types[path.split('.').at(-1)];
        try {
          return new Response(await readFile(new URL(`../dist${path}`, import.meta.url)), { headers: { 'content-type': contentType } });
        } catch { return new Response(null, { status: 404 }); }
      },
    },
  };
  const request = (path, init = {}, time = now) => handle(new Request(new URL(path, web), init), env, async (url, options) => {
    if (String(url) === 'https://api.github.com/user') return Response.json({ id: 101, login: 'synthetic' });
    const endpoint = new URL(url);
    if (endpoint.origin === board && endpoint.pathname === '/v1/leaderboard') {
      if (publicService) return publicService(new Request(url, options));
      return Response.json(standings(endpoint.searchParams.get('period'), endpoint.searchParams.get('metric')));
    }
    return new Response(null, { status: 404 });
  }, time);

  const privateCalls = [];
  let browserHash;
  let linkedBrowser;
  const server = createServer(tls, async (incoming, outgoing) => {
    try {
      const path = new URL(incoming.url, web);
      const method = incoming.method;
      const body = method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : Readable.toWeb(incoming);
      if (path.pathname.startsWith('/api/') && !path.pathname.startsWith('/api/public/')) privateCalls.push(path.pathname);
      const response = await request(path, { method, headers: incoming.headers, body, duplex: 'half' });
      const cookie = response.headers.get('set-cookie');
      if (cookie && response.status === 201) {
        const token = cookie.split(';')[0].split('=')[1];
        browserHash = createHash('sha256').update(token).digest('hex');
        const linked = await response.clone().json();
        linkedBrowser = linked.browserId;
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const web = `https://127.0.0.1:${port}`;
  env.WEB_ORIGIN = web;
  page.once('close', () => {
    server.close();
    server.closeAllConnections();
    cleanup();
  });

  await page.routeWebSocket(`wss://127.0.0.1:${port}/api/browsers/updates`, socket => {
    let hash;
    const peer = {
      serializeAttachment(value) { hash = value; },
      deserializeAttachment() { return hash; },
      send: message => socket.send(message),
      close: (code, reason) => { socket.close({ code, reason }); sockets.delete(peer); },
    };
    socket.onClose(() => sockets.delete(peer));
    workspace.subscribe(browserHash, () => ({ 0: socket, 1: peer }), () => {});
  });

  async function enroll() {
    const response = await request('/api/desktops', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ githubToken: syntheticToken }),
    });
    const desktop = await response.json();
    const offer = await request('/api/links', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${desktop.token}` },
      body: JSON.stringify({ desktopId: desktop.desktopId, keyEpoch: desktop.keyEpoch }),
    });
    const { code } = await offer.json();
    return {
      url: `${web}/link#ou1.${desktop.desktopId}.1.${root.toString('base64url')}.${code}`,
      async revoke() {
        const result = await request(`/api/desktops/${desktop.desktopId}/browsers/${linkedBrowser}`, {
          method: 'DELETE', headers: { authorization: `Bearer ${desktop.token}` },
        });
        expect(result.status).toBe(204);
      },
      /** A new link after a revocation. The desktop then has the next epoch and another key. */
      async relink(epoch, key) {
        const offer = await request('/api/links', {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${desktop.token}` },
          body: JSON.stringify({ desktopId: desktop.desktopId, keyEpoch: epoch }),
        });
        expect(offer.status).toBe(201);
        return `${web}/link#ou1.${desktop.desktopId}.${epoch}.${key.toString('base64url')}.${(await offer.json()).code}`;
      },
      async claim() {
        const result = await request(`/api/desktops/${desktop.desktopId}/refresh/claim`, {
          method: 'POST', headers: { authorization: `Bearer ${desktop.token}` },
        });
        return (await result.json()).requested;
      },
      async report(ran) {
        const result = await request(`/api/desktops/${desktop.desktopId}/refresh/result`, {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${desktop.token}` },
          body: JSON.stringify({ ran }),
        });
        expect(result.status).toBe(204);
      },
      async upload(revision, count = exact, corrupt = false, edit) {
        const packet = sealed(desktop.desktopId, revision, count, edit);
        if (corrupt) packet[packet.byteLength - 1] ^= 1;
        const response = await request(`/api/desktops/${desktop.desktopId}/snapshot`, {
          method: 'PUT', headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${desktop.token}` },
          body: packet,
        }, now + revision * 21_000);
        expect(response.status).toBe(200);
      },
    };
  }

  return { web, enroll, privateCalls };
}

async function fits(page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function screenshot(page, testInfo, view) {
  const directory = process.env.OPENUSAGE_WEB_SCREENSHOTS;
  if (directory && testInfo.project.name.startsWith('chromium-')) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(directory, `${view}-${testInfo.project.name}.png`) });
  }
}

test('links, opens encrypted revisions, preserves exact counts and forgets the browser', async ({ page }, testInfo) => {
  const { web, enroll, privateCalls } = await fixture(page);
  const desktop = await enroll();
  await page.goto(web);
  await expect(page.getByRole('heading', { name: 'Link website' })).toBeVisible();
  expect(privateCalls).toEqual([]);
  await fits(page);
  await page.route('**/api/browsers', async route => {
    expect(Object.keys(route.request().postDataJSON())).toEqual(['code']);
    expect(await page.evaluate(() => location.hash)).toBe('');
    await route.continue();
  });
  await page.goto(desktop.url);
  await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
  await expect(page).toHaveURL(web + '/');

  await desktop.upload(1);
  await expect(page.getByLabel('Token total').getByText('9,007,199,254,740,993')).toBeVisible();
  await expect(page.getByText('Not available').first()).toBeVisible();
  await fits(page);
  await page.getByRole('button', { name: 'Days', exact: true }).click();
  await expect(page.getByLabel('Token history').getByText('9,007,199,254,740,993')).toBeVisible();

  await desktop.upload(2, '5', true);
  await expect(page.getByText('Updates unavailable')).toBeVisible();
  await expect(page.getByLabel('Token history').getByText('9,007,199,254,740,993')).toBeVisible();
  await desktop.upload(3, '9007199254740994');
  await expect(page.getByLabel('Token history').getByText('9,007,199,254,740,994')).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();
  await expect(page.getByText('69%')).toBeVisible();
  await expect(page.locator('.quota-reading .progress')).toHaveAttribute('width', '69');
  await page.getByText('Subscriptions', { exact: true }).click();
  await expect(page.getByText('USD 20.00')).toBeVisible();
  await fits(page);
  await screenshot(page, testInfo, 'accounts');
  await page.getByRole('button', { name: 'Forget' }).click();
  await expect(page.getByText('Browser forgotten')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Link website' })).toBeVisible();
});

test('Overview adds every tool together by default and keeps each tool as a filter', async ({ page }) => {
  const { web, enroll } = await fixture(page);
  const desktop = await enroll();
  await page.goto(desktop.url);
  await expect(page).toHaveURL(web + '/');
  await desktop.upload(1, '1000', false, content => {
    const [codex] = content.localUsage.grouped;
    const tool = (name, tokens) => ({ ...codex, tool: name,
      dated: [{ ...codex.dated[0], totalTokens: tokens }], datedTotal: { ...codex.datedTotal, totalTokens: tokens } });
    content.localUsage.grouped = [codex, tool('claude', '2000'), tool('gemini', '300')];
  });
  const tools = page.getByRole('group', { name: 'Tools' });
  await expect(page.getByRole('heading', { name: 'All tools' })).toBeVisible();
  await expect(page.getByLabel('Token total').getByText('3,300')).toBeVisible();
  await expect(page.getByText('3 sources combined')).toBeVisible();
  // Leave Gemini out: Codex and Claude Code stay combined.
  await tools.getByRole('button', { name: 'Gemini' }).click();
  await expect(tools.getByRole('button', { name: 'Gemini' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Token total').getByText('3,000')).toBeVisible();
  // Leave Codex out too: Claude Code alone. The last tool cannot be removed.
  await tools.getByRole('button', { name: 'Codex' }).click();
  await expect(page.getByLabel('Token total').getByText('2,000')).toBeVisible();
  await tools.getByRole('button', { name: 'Claude Code' }).click();
  await expect(tools.getByRole('button', { name: 'Claude Code' })).toHaveAttribute('aria-pressed', 'true');
  await fits(page);
});

test('removes displayed readings when the desktop revokes this browser', async ({ page }) => {
  const { enroll } = await fixture(page);
  const desktop = await enroll();
  await page.goto(desktop.url);
  await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
  await desktop.upload(1);
  await expect(page.getByLabel('Token total')).toBeVisible();
  await desktop.revoke();
  await expect(page.getByRole('heading', { name: 'Link website' })).toBeVisible();
  await expect(page.getByLabel('Token total')).toHaveCount(0);
});

test('Refresh asks the linked desktop and shows whether it ran', async ({ page }) => {
  const { enroll, privateCalls } = await fixture(page);
  const desktop = await enroll();
  await page.goto(desktop.url);
  await desktop.upload(1);
  await expect(page.getByLabel('Token total')).toBeVisible();
  expect(await desktop.claim()).toBe(false);
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Refresh requested')).toBeVisible();
  expect(privateCalls.filter(path => path.endsWith('/refresh'))).toHaveLength(1);
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Asked less than a minute ago')).toBeVisible();
  expect(await desktop.claim()).toBe(true);
  await desktop.report(true);
  await page.reload();
  await expect(page.getByText('Desktop refreshed')).toBeVisible();
  await expect(page.getByLabel('Token total')).toBeVisible();
});

test('AT-108 OU-SYNC-018 each Refresh carries a new proof from the browser key, also after a reload', async ({ page }) => {
  const { enroll } = await fixture(page);
  const desktop = await enroll();
  const desktopId = desktop.url.split('.').find(part => /^[0-9a-f-]{36}$/.test(part));
  const sent = [];
  page.on('request', request => { sent.push({ path: new URL(request.url()).pathname, method: request.method(), text: request.url() + '\n' + (request.postData() ?? '') }); });
  await page.goto(desktop.url);
  await desktop.upload(1);
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
  await expect(page.getByLabel('Token total')).toBeVisible();

  const before = Date.now();
  await refresh.click();
  await expect(page.getByText('Refresh requested')).toBeVisible();
  // The key stays in this browser, so the page can still prove a request without a new link.
  await page.reload();
  await expect(page.getByLabel('Token total')).toBeVisible();
  await refresh.click();
  await expect(page.getByText('Asked less than a minute ago')).toBeVisible();
  const after = Date.now();

  const asked = sent.filter(({ path, method }) => method === 'POST' && path === `/api/desktops/${desktopId}/refresh`);
  expect(asked).toHaveLength(2);
  const opened = asked.map(({ text }) => {
    const body = JSON.parse(text.slice(text.indexOf('\n') + 1) || '{}');
    expect(Object.keys(body)).toEqual(['proof']);
    return openRefresh(body.proof, { desktopId, epoch: 1, key: root });
  });
  for (const { atMs } of opened) {
    expect(atMs).toBeGreaterThanOrEqual(before);
    expect(atMs).toBeLessThanOrEqual(after);
  }
  expect(opened[0].atMs).toBeLessThan(opened[1].atMs);
  expect(opened[0].nonce).not.toBe(opened[1].nonce);

  // OU-SYNC-019: no request has the key, and no script can read it back from the browser.
  const api = sent.filter(({ path }) => path.startsWith('/api/'));
  expect(api.length).toBeGreaterThan(2);
  for (const form of ['base64', 'base64url', 'hex']) expect(api.some(({ text }) => text.includes(root.toString(form)))).toBe(false);
  const saved = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('openusage-browser');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('keys').objectStore('keys').getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => resolve(all.result.flatMap(entry => Object.values(entry)).filter(value => value && typeof value === 'object')
        .map(value => value instanceof CryptoKey && !value.extractable));
    };
  }));
  expect(saved.length).toBeGreaterThan(0);
  expect(saved.every(Boolean)).toBe(true);
});

test('OU-SYNC-018 OU-SYNC-020 a browser that links again after a revocation proves with the new key and epoch', async ({ page }) => {
  const { web, enroll } = await fixture(page);
  const desktop = await enroll();
  const desktopId = desktop.url.split('.').find(part => /^[0-9a-f-]{36}$/.test(part));
  await page.goto(desktop.url);
  await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
  await desktop.revoke();
  await expect(page.getByRole('heading', { name: 'Link website' })).toBeVisible();

  // This browser still has the key of epoch 1 beside the new one.
  const key = Buffer.alloc(32, 9);
  await page.goto(await desktop.relink('2', key));
  await expect(page).toHaveURL(web + '/');
  await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
  const asked = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith(`/api/desktops/${desktopId}/refresh`));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const { proof } = JSON.parse((await asked).postData() ?? '{}');
  expect(typeof proof).toBe('string');
  expect(Math.abs(Date.now() - openRefresh(proof, { desktopId, epoch: 2, key }).atMs)).toBeLessThan(60_000);
});

test('renders the public Field and Board at the viewport width with keyboard access', async ({ page }, testInfo) => {
  const { web, privateCalls } = await fixture(page);
  await page.goto(web + '/rank');
  await expect(page.getByRole('heading', { name: 'People in the field' })).toBeVisible();
  const bins = page.getByRole('group', { name: 'People by range' });
  const first = bins.getByRole('button').first();
  await first.focus();
  await first.press('ArrowRight');
  await expect(bins.getByRole('button').nth(1)).toBeFocused();
  await fits(page);
  await page.getByRole('heading', { name: 'Rank' }).click();
  await screenshot(page, testInfo, 'field');
  await page.getByRole('combobox', { name: 'Range', exact: true }).selectOption('100000000');
  await expect(page.getByText('No listed people', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Range', exact: true }).selectOption('17700000000');
  await expect(bins.getByRole('button', { name: /17\.7B/ }).last()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Show on Board' }).click();
  await expect(page.getByRole('heading', { name: 'Board', exact: true })).toBeFocused();
  const table = page.getByRole('table', { name: 'Rank board' });
  const member = table.getByRole('button', { name: 'fixture-top' });
  await expect(member).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(page).toHaveURL(/view=board&band=17700000000$/);
  await page.reload();
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear range' }).click();
  await expect(table.getByRole('row')).toHaveCount(13);
  await expect(table.getByRole('columnheader', { name: 'Tokens' })).toHaveAttribute('aria-sort', 'descending');
  await fits(page);
  await screenshot(page, testInfo, 'board');
  const search = page.getByRole('searchbox', { name: 'Find a person' });
  await search.fill('no-match');
  await expect(page.getByText('No matching people')).toBeVisible();
  await search.fill('TURE-TOP');
  await expect(table.getByRole('row')).toHaveCount(2);
  await search.fill('');
  if (testInfo.project.name.endsWith('phone')) await page.getByRole('combobox', { name: 'Rank by' }).selectOption('value');
  else await page.getByRole('button', { name: 'Estimated value', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Estimated value' })).toHaveAttribute('aria-sort', 'descending');
  await expect(table.getByRole('cell', { name: '$812.56', exact: true })).toBeVisible();
  await member.press('Enter');
  const duel = page.getByRole('region', { name: 'Head to head' });
  await duel.getByRole('button', { name: 'Tokens' }).press('Enter');
  await expect(duel).toContainText('tokens');
  await fits(page);
  await screenshot(page, testInfo, 'duel');
  await expect(page.getByRole('dialog', { name: 'fixture-top' })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('$812.560000', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(member).toBeFocused();
  expect(privateCalls).toEqual([]);
});

test('serves numeric v1 standings through both Workers, including unpriced and measured zero', async ({ page }) => {
  const DB = d1();
  const db = DB.raw;
  page.once('close', () => db.close());
  const publicHeaders = [];
  const { web, privateCalls } = await fixture(page, request => {
    publicHeaders.push([...request.headers.keys()]);
    return publicWorker(request, { DB }, {}, new Date(now));
  });
  // The aggregate reaches MAX_SAFE_INTEGER without exceeding the per-row ceiling.
  db.exec(`INSERT INTO users(id,github_id,login,created_at) VALUES(1,1,'boundary','2026-01-01');
    INSERT INTO devices VALUES(1,'11111111-1111-4111-8111-111111111111',printf('%064d',1),'2026-01-01');
    WITH RECURSIVE seq(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM seq WHERE i < 9007)
    INSERT INTO days(user_id,device_id,date,tool,model,total_tokens)
    SELECT 1,'11111111-1111-4111-8111-111111111111','${usageDate}','codex','model-'||i,
      min(1000000000000,9007199254740991-i*1000000000000) FROM seq;`);
  await page.context().addCookies([{ name: 'private-test', value: 'synthetic', url: web }]);
  const requests = [];
  page.on('request', request => {
    if (request.url().includes('/api/public/')) requests.push(request);
  });
  for (const period of ['7d', '30d', 'all']) {
    for (const metric of ['tokens', 'value']) {
      await page.goto(web + '/rank?period=' + period + '&metric=' + metric);
      if (metric === 'value') await expect(page.getByText('No estimates in this period')).toBeVisible();
      else await expect(page.getByRole('heading', { name: 'People in the field' })).toBeVisible();
      await page.getByRole('button', { name: 'Board', exact: true }).click();
      await page.getByRole('table').getByRole('button', { name: 'boundary' }).click();
      const details = page.getByRole('dialog');
      await expect(details.getByText('9,007,199,254,740,991')).toBeVisible();
      await expect(details.getByText('Not available')).toBeVisible();
      await page.keyboard.press('Escape');
      await fits(page);
    }
  }
  db.exec('UPDATE days SET estimated_value_micros = 0');
  await page.goto(web + '/rank?metric=value');
  await expect(page.getByRole('heading', { name: 'People in the field' })).toBeVisible();
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await page.getByRole('table').getByRole('button', { name: 'boundary' }).click();
  await expect(page.getByRole('dialog').getByText('$0.000000')).toBeVisible();
  expect(publicHeaders).toEqual(Array(7).fill(['accept']));
  for (const request of requests) expect(Object.keys(await request.allHeaders())).not.toContain('cookie');
  expect(privateCalls).toEqual([]);
});

test('compares source days across DST, unfolds artwork and suppresses gaps', async ({ page }, testInfo) => {
  const { enroll } = await fixture(page);
  const desktop = await enroll();
  await page.goto(desktop.url);
  await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
  const send = (revision, overrides = {}) => desktop.upload(revision, exact, false, snapshot => {
    const usage = snapshot.localUsage;
    usage.fromDate = '2026-03-02';
    usage.toDate = '2026-03-15';
    const source = usage.grouped[0];
    source.timeZone = 'America/New_York';
    source.dated = Array.from({ length: 14 }, (_, i) => ({
      ...source.dated[0], date: '2026-03-' + String(i + 2).padStart(2, '0'),
      totalTokens: String(i < 7 ? i === 0 ? exact : 0 : i === 7 ? '18014398509481986' : 0),
      ...overrides[i],
    }));
    source.datedTotal = { ...source.datedTotal, totalTokens: String(source.dated.reduce((n, d) => n + BigInt(d.totalTokens), 0n)) };
  });
  await send(1);
  const tab = name => page.getByRole('button', { name, exact: true });
  await tab('Compare').click();
  const comparison = page.getByRole('region', { name: 'Period comparison' });
  await expect(comparison.getByText('100.0%', { exact: false })).toBeVisible();
  await expect(comparison.getByText('+9,007,199,254,740,993', { exact: false })).toBeVisible();
  await expect(comparison.getByText('7 of 7 days · America/New_York')).toHaveCount(2);
  await fits(page);
  await screenshot(page, testInfo, 'compare');
  await tab('Fingerprint').click();
  await expect(page.getByRole('img', { name: 'Usage fingerprint' })).toBeVisible();
  await fits(page);
  await page.getByLabel('Fingerprint day').selectOption({ index: 1 });
  await tab('Open day').press('Enter');
  await expect(page.getByLabel('Token history').getByText('9,007,199,254,740,993')).toBeVisible();
  await tab('Back to Fingerprint').click();
  await tab('Records').click();
  await expect(page.getByLabel('Personal record', { exact: true })).toBeVisible();
  await tab('Compare').click();
  await send(2, { 0: { totalTokens: '0' } });
  await expect(comparison.getByText('+18,014,398,509,481,986')).toBeVisible();
  await expect(comparison.getByText(/%/)).toHaveCount(0);
  await send(3, { 3: { retained: true } });
  await expect(comparison.getByText('6 of 7 days · America/New_York')).toBeVisible();
  await expect(comparison.getByText('Not available')).toBeVisible();
  await expect(comparison.getByText(/%/)).toHaveCount(0);
  await comparison.getByLabel('Duration').selectOption('1');
  await comparison.getByLabel('Earlier start').fill('2026-03-15');
  await expect(comparison.getByText('Two separate periods required')).toBeVisible();
});

test('every page offers the OnlyChai support link with keyboard access', async ({ page }) => {
  const { web } = await fixture(page);
  for (const path of ['/', '/accounts', '/rank']) {
    await page.goto(web + path);
    const navigation = page.getByRole('navigation', { name: 'Workspace' });
    const support = navigation.getByRole('link', { name: 'Support OpenUsage on OnlyChai', exact: true });
    await expect(support).toBeVisible();
    await expect(support).toHaveText('Support');
    await expect(support).toHaveAttribute('href', 'https://onlychai.neocities.org/support?name=debrato&upi=debrato2005%40oksbi');
    await expect(support).toHaveAttribute('rel', 'noopener noreferrer');
    await support.focus();
    await expect(support).toBeFocused();
    await fits(page);
  }
});

test('every page offers a GitHub star link to the repository with keyboard access', async ({ page }) => {
  const { web, privateCalls } = await fixture(page);
  for (const path of ['/', '/accounts', '/rank']) {
    await page.goto(web + path);
    const navigation = page.getByRole('navigation', { name: 'Workspace' });
    const star = navigation.getByRole('link', { name: 'Star OpenUsage on GitHub', exact: true });
    await expect(star).toBeVisible();
    await expect(star).toHaveText('Star');
    await expect(star).toHaveAttribute('href', 'https://github.com/Debrato2005/OpenUsage');
    await expect(star).toHaveAttribute('rel', 'noopener noreferrer');
    await star.focus();
    await expect(star).toBeFocused();
    await fits(page);
  }
  expect(privateCalls).toEqual([]);
});

test.describe('Slice 8 web', () => {
  test.use({ timezoneId: 'UTC', reducedMotion: 'reduce', serviceWorkers: 'block' });

  async function linked(page, edit) {
    const service = await fixture(page);
    const desktop = await service.enroll();
    await page.goto(desktop.url);
    await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
    await desktop.upload(1, exact, false, edit);
    await expect(page.getByLabel('Token total')).toBeVisible();
    return { ...service, desktop };
  }

  test('AT-134 UTC desktop and card fixture retains amounts by period and quota separately', async ({ page }) => {
    await page.clock.setFixedTime(new Date(now));
    // Same two rows as desktop_usage_and_share_card_backend_agree_exactly_at134.
    await linked(page, snapshot => {
      snapshot.timeZone = 'UTC';
      const usage = snapshot.localUsage;
      const source = usage.grouped[0];
      const today = source.dated[0];
      usage.fromDate = new Date(now - 86400000).toISOString().slice(0, 10);
      source.tool = 'claude';
      source.dated = [
        { ...today, date: usage.fromDate, totalTokens: '12345', estimatedValueMicros: '500000' },
        { ...today, totalTokens: '67890', estimatedValueMicros: '1250000' },
      ];
      source.datedTotal = { ...source.datedTotal, totalTokens: '80235', estimatedValueMicros: '1750000' };
      Object.assign(snapshot.profiles[0].quota.limits[0].primary, {
        usedPercent: 35, resetsAtUtc: new Date(now + 7200000).toISOString(),
      });
    });
    for (const [name, tokens, value] of [
      [/^Today$/i, '67,890', /^\$1\.250{0,4}$/],
      [/^(7 days|Last 7 days)$/i, '80,235', /^\$1\.750{0,4}$/],
    ]) {
      const period = page.getByRole('button', { name });
      await expect(period).toBeVisible();
      await period.press('Enter');
      await expect(page.getByLabel('Token total').getByText(tokens, { exact: true })).toBeVisible();
      await expect(page.locator('dt').filter({ hasText: /^Estimated value$/ }).locator('..').locator('dd')).toHaveText(value);
      await fits(page);
    }
    await page.getByRole('link', { name: 'Accounts' }).click();
    await expect(page.getByText('65%', { exact: true })).toBeVisible();
  });

  function withPace(state, evenPaceBp, rateBpPerHour, projectedUsedBp) {
    return snapshot => Object.assign(snapshot.profiles[0].quota.limits[0].primary, {
      usedPercent: 60, windowDurationMins: '240', resetsAtUtc: new Date(now + 7200000).toISOString(),
      pace: { state, evenPaceBp, rateBpPerHour, projectedUsedBp },
    });
  }
  const fast = withPace('fast_burn', 5000, 2500, 11000);
  const fields = [/Fast burn/, /even 50%/i, /110% projected/i];

  test('SC-049 Rust pace follows accepted revisions and clears obsolete projections', async ({ page }) => {
    const { desktop } = await linked(page, fast);
    await page.getByRole('link', { name: 'Accounts' }).click();
    const account = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Work' }) }).last();
    await expect(account).toContainText('40%');
    for (const field of fields) await expect(account).toContainText(field);
    await fits(page);
    await desktop.upload(2, exact, false, withPace('on_pace', 5000, 1000, 8000));
    await expect(account).toContainText('On pace');
    await expect(account).toContainText(/80% projected/i);
    await expect(account).not.toContainText(/Fast burn|110%/);
    await desktop.upload(3, exact, false, withPace('idle', 5000, 0, null));
    await expect(account).toContainText('Idle');
    await expect(account).not.toContainText(/projected|On pace/i);
    await desktop.upload(4, exact, false, withPace('not_available', null, null, null));
    await expect(account).toContainText('Not available');
    await expect(account).not.toContainText(/Idle|even 50%|projected/i);
    await expect(account).toContainText('40%');
  });

  test('SC-056 all twelve providers survive one encrypted revision', async ({ page }) => {
    const providers = {
      codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI', antigravity: 'Antigravity',
      'github-copilot': 'GitHub Copilot', kiro: 'Kiro', openrouter: 'OpenRouter', glm: 'GLM',
      deepseek: 'DeepSeek', kimi: 'Kimi', minimax: 'MiniMax', cline: 'Cline',
    };
    await linked(page, snapshot => {
      snapshot.profiles = Object.keys(providers).map((provider, i) => ({
        ...snapshot.profiles[0], provider, alias: null, quota: null, subscriptions: [],
        accountId: '12345678-1234-4abc-9def-' + String(i + 1).padStart(12, '0'),
      }));
    });
    await page.getByRole('link', { name: 'Accounts' }).click();
    for (const name of Object.values(providers)) {
      await expect(page.getByRole('heading', { name: new RegExp('^' + name + ' \\d+$') })).toBeVisible();
    }
    await fits(page);
  });

  test('OU-SYNC-011 a stale quota retains its reading without live pace', async ({ page }) => {
    await page.clock.setFixedTime(new Date(now));
    await linked(page, fast);
    await page.getByRole('link', { name: 'Accounts' }).click();
    await expect(page.getByText(/Fast burn/)).toBeVisible();
    await page.clock.setFixedTime(new Date(now + 7200000));
    await page.reload();
    await expect(page.getByText(/Stale/)).toBeVisible();
    await expect(page.getByText('40%', { exact: true })).toBeVisible();
    await expect(page.getByText(/Fast burn|110% projected/i)).toHaveCount(0);
    await page.getByText('Reading details').click();
    await expect(page.getByText('account/rateLimits/read')).toBeVisible();
    await expect(page.getByText('account quota with unknown application scope')).toBeVisible();
  });

  test('SC-049 local pace preferences persist independently', async ({ page }) => {
    await linked(page, fast);
    await page.getByRole('link', { name: 'Accounts' }).click();
    const names = [/pace state/i, /even.pace mark/i, /projection/i];
    for (const [index, name] of names.entries()) {
      const toggle = page.getByRole('checkbox', { name });
      await expect(toggle).toBeChecked();
      await toggle.press('Space');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();
      await expect(toggle).not.toBeChecked();
      for (const [other, field] of fields.entries()) {
        const text = page.getByText(field);
        if (other === index) await expect(text).toBeHidden();
        else await expect(text).toBeVisible();
      }
      await toggle.press('Space');
      await expect(page.getByText(fields[index])).toBeVisible();
    }
  });

  test('SC-056 private Friends and Leagues vanish after the source is excluded', async ({ page }) => {
    const { web, desktop } = await linked(page, snapshot => {
      const monday = now - ((new Date(now).getUTCDay() + 6) % 7) * 86400000;
      const day = offset => new Date(monday + offset * 86400000).toISOString().slice(0, 10);
      snapshot.leagues = [{
        name: 'Copper Circle', weekStart: day(0), weekEnd: day(6),
        members: [{ alias: 'Copper Finch', organizer: true, you: true, rank: '1',
          totalTokens: exact, estimatedValueMicros: null, activeDays: '1', tiles: [usageDate] }],
      }];
    });
    await page.goto(web + '/rank');
    const leagues = page.getByRole('button', { name: 'Leagues', exact: true });
    await leagues.press('Enter');
    const standings = page.getByRole('table', { name: 'Copper Circle standings' });
    await expect(standings).toContainText('Copper Finch');
    await expect(standings.getByTitle('9,007,199,254,740,993')).toBeVisible();
    await expect(standings).toContainText('Not available');
    await fits(page);
    await desktop.upload(2, '5');
    await page.goto(web);
    await expect(page.getByLabel('Token total')).toContainText('5');
    await page.goto(web + '/rank');
    await leagues.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: /no league snapshot/i })).toBeVisible();
    expect(await page.content()).not.toMatch(/Copper Circle|Copper Finch/);
  });

  test('SC-056 Weather reads only the chosen aggregate and drops it on a thin group', async ({ page }) => {
    const { web } = await linked(page, fast);
    const DB = d1();
    const db = DB.raw;
    page.once('close', () => db.close());
    const block = Math.floor(now / 10800000);
    db.exec(`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<25)
      INSERT INTO users(id,github_id,login,created_at) SELECT i,i,'cloud-'||i,'2026-01-01' FROM seq;
      INSERT INTO weather_votes(user_id,grp,block,unusual) SELECT id,'codex|plus|300',${block},id<=9 FROM users;
      INSERT INTO weather_votes(user_id,grp,block,unusual) SELECT id,'codex|plus|10080',${block},id<=9 FROM users WHERE id<25;`);
    const reads = [], violations = [];
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== web || request.method() !== 'GET') {
        violations.push(request.method() + ' ' + url.pathname);
        return route.abort();
      }
      if (url.pathname !== '/api/public/weather') return route.continue();
      const headers = await request.allHeaders();
      if (headers.cookie || headers.authorization) violations.push('credential');
      reads.push([...url.searchParams].sort());
      const response = await handle(new Request(url), { BOARD_ORIGIN: board },
        (target, init) => publicWorker(new Request(target, init), { DB }, {}, new Date(now)), now);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    await page.getByRole('link', { name: 'Accounts' }).click();
    const weather = page.getByRole('button', { name: 'Weather', exact: true });
    await expect(weather).toBeVisible();
    await weather.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(weather).toBeFocused();
    expect(await weather.evaluate(element => {
      const style = getComputedStyle(element);
      return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
    })).toBe(true);
    await weather.press('Enter');
    const panel = page.getByRole('region', { name: /Community Weather/i });
    const select = (name, value) => panel.getByRole('combobox', { name }).selectOption(value);
    await select('Provider', 'codex');
    await select('Plan', 'plus');
    await select('Window', '300');
    await expect(panel.getByText(/\b35%/)).toBeVisible();
    expect(await panel.evaluate(element => element.getAnimations({ subtree: true })
      .filter(animation => animation.playState === 'running' && animation.effect.getTiming().iterations === Infinity).length)).toBe(0);
    await expect(panel).not.toContainText(/cloud-|outage|throttl|provider changed/i);
    await fits(page);
    await select('Window', '10080');
    await expect(panel.getByText('Not enough reports yet')).toBeVisible();
    await expect(panel).not.toContainText(/\d+%|cloud-|24 reports/i);
    for (const minutes of ['300', '10080']) {
      expect(reads).toContainEqual([['minutes', minutes], ['plan', 'plus'], ['provider', 'codex']]);
    }
    for (const query of reads) expect(query.map(([key]) => key)).toEqual(['minutes', 'plan', 'provider']);
    expect(violations).toEqual([]);
    await fits(page);
  });
});

test.describe('Audit Wave 2 website', () => {
  test.use({ timezoneId: 'UTC', reducedMotion: 'reduce', serviceWorkers: 'block' });
  /** A linked browser with one synced snapshot. It does not wait for the picture, because a broken page never answers. */
  async function synced(page, edit) {
    const desktop = await (await fixture(page)).enroll();
    await page.goto(desktop.url);
    await expect(page.getByText('Waiting for the desktop to sync')).toBeVisible();
    await desktop.upload(1, exact, false, edit);
    return desktop;
  }

  test('F-01 OU-WEB-005 the Link website picture stays finite in every small room', async () => {
    // The loop runs in its own process with a limit, so a failure cannot fill the memory of this runner.
    const run = spawnSync('bun', ['-e', `
      globalThis.window = { devicePixelRatio: Number(process.argv[1]) };
      const push = Array.prototype.push;
      Array.prototype.push = function (...items) { if (this.length > 200000) throw new Error('more than 200000 keys'); return push.apply(this, items); };
      const { linkBoard } = await import(process.argv[2]);
      const bad = [], sizes = [1, 2, 8, 15, 16, 17, 24, 36, 37, 38, 48, 61, 62, 63, 80, 120, 208, 400];
      for (const w of sizes) for (const h of sizes) {
        try {
          const { bed, targets } = linkBoard(w, h);
          if (![...bed, ...targets].every(key => [key.x, key.y, key.s].every(Number.isFinite) && key.s > 0)) bad.push(w + 'x' + h + ' not a place');
        } catch (error) { bad.push(w + 'x' + h + ' ' + error.message); }
      }
      const { bed, targets } = linkBoard(300, 208);
      console.log(JSON.stringify({ bad, normal: targets.length > 100 && bed.length >= targets.length && targets.every(key => key.x > 0 && key.x < 300 && key.y > 0 && key.y < 208) }));
    `, String(test.info().project.name.endsWith('phone') ? 3 : 1), join(import.meta.dirname, '../src/boards.ts')], { encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' });
    expect(run.error?.message ?? run.signal, 'the script ends within 5 seconds').toBeNull();
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({ bad: [], normal: true });
  });

  test('F-01 OU-WEB-005 the Link website page stays when its picture has a very small room', async ({ page }) => {
    const { web } = await fixture(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const push = Array.prototype.push;
      Array.prototype.push = function (...items) { if (this.length > 200_000) throw new Error('more than 200000 keys'); return push.apply(this, items); };
    });
    for (const path of ['/', '/link']) {
      await page.goto(web + path);
      const heading = page.getByRole('heading', { name: 'Link website' }), board = page.locator('.stage-board');
      await expect(heading).toBeVisible();
      // The page is never narrower than 320 px, so the test makes the room of the picture small itself.
      for (const [width, height] of [[60, 208], [40, 208], [16, 16], [272, 30], [272, 208]]) {
        await board.evaluate((node, [width, height]) => Object.assign(node.style, { width: `${width}px`, height: `${height}px` }), [width, height]);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        expect.soft(errors, `${path} at ${width} by ${height}`).toEqual([]);
        errors.length = 0;
        await expect(heading).toBeVisible();
      }
    }
  });

  test('F-02 a synced day 9999-12-31 does not stop the workspace', async ({ page }) => {
    await synced(page, snapshot => {
      const usage = snapshot.localUsage;
      Object.assign(usage, { fromDate: '9999-12-25', toDate: '9999-12-31' });
      usage.grouped[0].dated[0].date = '9999-12-31';
    });
    /** The poll ends at its limit also when the page never answers. The runner then ends the process of that page. */
    const shows = (selector, wanted, what) => expect.poll(() => page.evaluate(selector => document.querySelector(selector)?.textContent ?? '', selector), { message: what, timeout: 5000 }).toMatch(wanted);
    await shows('[aria-label="Token total"]', /9,007,199,254,740,993/, 'Usage');
    const last = /9999-12-31/, count = /9,007,199,254,740,993/;
    for (const [view, results] of [
      ['Days', [['.reading-list', last], ['.reading-list', count]]],
      ['Fingerprint', [['[aria-label="Fingerprint day"]', last], ['table', /Usage fingerprint[^]*9999-12-31\s*9,007,199,254,740,993/]]],
      ['Records', [['[aria-label="Personal record"]', last], ['table', /Personal records in this period[^]*9999-12-31\s*[A-Z]/]]],
      ['Compare', [['[aria-label="Period comparison"]', /Dec 31 to Dec 31/], ['[aria-label="Period comparison"] .displays', count]]],
    ]) {
      await page.getByRole('button', { name: view, exact: true }).click({ noWaitAfter: true });
      for (const [selector, wanted] of results) await shows(selector, wanted, `${view}, ${selector}`);
    }
  });

  /** A desktop snapshot with one reading. The times are in seconds after the first reading. */
  const quota = (used, observed, reset) => snapshot => {
    const time = seconds => new Date(now + seconds * 1000).toISOString(), [profile] = snapshot.profiles;
    snapshot.capturedAtUtc = profile.quota.observedAtUtc = time(observed);
    Object.assign(profile.quota.limits[0].primary, { usedPercent: used, windowDurationMins: '240', resetsAtUtc: time(reset),
      pace: { state: 'fast_burn', evenPaceBp: 5000, rateBpPerHour: 2500, projectedUsedBp: 11000 } });
  };
  async function accounts(page) {
    await page.clock.install({ time: new Date(now) });
    const desktop = await synced(page, quota(60, 0, 120));
    await page.getByRole('link', { name: 'Accounts' }).click();
    const reading = page.locator('.quota-reading');
    await expect(reading).toContainText('40%');
    await expect(reading).toContainText('Resets');
    return { desktop, reading, stale: page.locator('.account').getByText(/Stale/) };
  }

  test('INV-10 OU-QUOTA-015 OU-DES-006 an open page says Reset due until a reading has a new window', async ({ page }) => {
    const { desktop, reading, stale } = await accounts(page);
    await expect(reading).not.toContainText('Reset due');
    await expect(reading).toContainText('Fast burn');
    // The reset passes while the page is open. The reading is three minutes old, so it is not stale.
    await page.clock.fastForward(180_000);
    await expect(reading).toContainText('Reset due');
    await expect(reading.getByText('40%', { exact: true })).toBeVisible();
    await expect(reading).not.toContainText(/Scheduled reset|Resets|Fast burn|even 50%|projected/i);
    await expect(stale).toHaveCount(0);
    await fits(page);
    // A later reading of the same window does not confirm a new one.
    await desktop.upload(2, exact, false, quota(61, 170, 120));
    await expect(reading.getByText('39%', { exact: true })).toBeVisible();
    await expect(reading).toContainText('Reset due');
    await expect(stale).toHaveCount(0);
    await page.clock.fastForward(60_000);
    await expect(reading).toContainText('Reset due');
    await desktop.upload(3, exact, false, quota(3, 230, 14_400));
    await expect(reading.getByText('97%', { exact: true })).toBeVisible();
    await expect(reading).toContainText('Resets');
    await expect(reading).not.toContainText('Reset due');
    await expect(stale).toHaveCount(0);
  });

  test('INV-10 OU-QUOTA-015 OU-DES-006 OU-SYNC-011 an old reading keeps one mark, and the account says Stale', async ({ page }) => {
    const { desktop, reading, stale } = await accounts(page);
    await page.clock.fastForward(3_600_000);
    // Reset due is the mark of the number. That the data is old belongs to the account.
    await expect(reading).toContainText('Reset due');
    await expect(reading).not.toContainText(/Stale|Scheduled reset|Fast burn/);
    await expect(reading.getByText('40%', { exact: true })).toBeVisible();
    await expect(stale).toBeVisible();
    await desktop.upload(2, exact, false, quota(3, 3_590, 14_400));
    await expect(reading.getByText('97%', { exact: true })).toBeVisible();
    await expect(reading).not.toContainText('Reset due');
    await expect(stale).toHaveCount(0);
    // Old again, now before its reset.
    await page.clock.fastForward(1_200_000);
    await expect(stale).toBeVisible();
    await expect(reading).not.toContainText('Reset due');
  });
});
