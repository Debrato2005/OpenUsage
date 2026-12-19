import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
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
