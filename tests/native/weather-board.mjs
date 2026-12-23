// The real leaderboard Worker and schema in memory, behind HTTPS on this computer, for the journeys
// that use community Weather. No outside network. Synthetic people, tokens and GitHub accounts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { waitFor } from './webdriver.mjs';
import { handle, weatherBlock } from '../../website/leaderboard/src/worker.mjs';
import { d1 } from '../../website/leaderboard/test/d1.mjs';

const FORWARDED = { 'cf-connecting-ip': '203.0.113.9' };

// `shares`: { provider, plan, minutes, yes } for each group. 30 people answer, and `yes` of them say yes.
// The service keeps one time until `at` moves it, so a block that ends during the journey cannot hide the
// seeded answers.
export async function weatherBoard(root, shares, start = Date.now()) {
  const env = { DB: d1(), JOIN_LIMITER: { limit: async () => ({ success: true }) } };
  const accounts = new Map(), deps = { fetchGitHubUser: async token => accounts.get(token) ?? null };
  let now = new Date(start);
  const ask = (method, path, headers, body) => handle(new Request(`https://board.invalid${path}`, { method, headers, body }), env, deps, now);
  for (let i = 0; i < 30; i++) {
    const githubToken = `gho_synthetic_weather_${String(i).padStart(6, '0')}`;
    accounts.set(githubToken, { id: 7000 + i, login: `weather${i}` });
    const joined = await ask('POST', '/v1/join', FORWARDED, JSON.stringify({ githubToken, deviceId: `${String(i).padStart(8, '0')}-2222-4222-8222-222222222222` }));
    assert.equal(joined.status, 200);
    const votes = shares.map(({ yes, ...group }) => ({ ...group, unusual: i < yes }));
    assert.equal((await ask('POST', '/v1/weather', { authorization: `Bearer ${(await joined.json()).token}` }, JSON.stringify({ votes }))).status, 200);
  }
  // The person who signs in to Rank in the app, through a synthetic GitHub device flow.
  const appToken = 'gho_synthetic_member_token_000000';
  accounts.set(appToken, { id: 9001, login: 'synthetic-member' });

  const requests = [], board = { refuseVotes: false, error: null };
  const certificate = join(root, 'board-ca.pem'), key = join(root, 'board-key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', key, '-out', certificate], { timeout: 15000, stdio: 'ignore' });
  const server = createServer({ cert: await readFile(certificate), key: await readFile(key) }, async (request, response) => {
    try {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const answer = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
      if (request.url === '/login/device/code') return answer(200, { device_code: 'a'.repeat(40), user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 });
      if (request.url === '/login/oauth/access_token') return answer(200, { access_token: appToken, token_type: 'bearer', scope: '' });
      const { pathname: path, searchParams } = new URL(request.url, 'https://board.invalid');
      const vote = request.method === 'POST' && path === '/v1/weather';
      // The query is every name and value in a fixed order, so a repeated or an extra one stays visible.
      // Evidence keeps the kind of authorization, never its value.
      const sent = request.headers.authorization;
      const entry = { method: request.method, path, query: [...searchParams].sort(), block: weatherBlock(now), authorization: sent === undefined ? 'none' : /^Bearer \S+$/.test(sent) ? 'bearer' : 'other', body: vote ? JSON.parse(body) : null, status: null };
      requests.push(entry);
      if (vote && board.refuseVotes) { entry.status = 503; return answer(503, { error: 'unavailable' }); }
      const headers = Object.fromEntries(['authorization', 'content-type'].filter(name => request.headers[name]).map(name => [name, request.headers[name]]));
      const reply = await ask(request.method, request.url, { ...headers, ...FORWARDED }, body);
      const bytes = Buffer.from(await reply.arrayBuffer());
      entry.status = reply.status;
      response.writeHead(reply.status, { 'content-type': reply.headers.get('content-type'), 'content-length': bytes.length }); response.end(bytes);
    } catch (error) { board.error = error.stack ?? String(error); response.destroy(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  // Copies, so that evidence shows a request as it was at that step.
  const all = () => structuredClone(requests);
  const weather = () => all().filter(entry => entry.path === '/v1/weather');
  return Object.assign(board, {
    origin: `https://127.0.0.1:${server.address().port}`,
    requests: all,
    weather,
    votes: () => weather().filter(entry => entry.method === 'POST'),
    shares: () => weather().filter(entry => entry.method === 'GET'),
    at: ms => { now = new Date(ms); },
    // What the service holds for the person of the app in this block: { group: yes }.
    saved: () => Object.fromEntries(env.DB.raw.prepare('SELECT grp, unusual FROM weather_votes WHERE block = ? AND user_id = (SELECT id FROM users WHERE github_id = 9001) ORDER BY grp').all(weatherBlock(now)).map(row => [row.grp, Boolean(row.unusual)])),
    close: () => server.close(),
  });
}

const TOGGLE = on => `[data-leading-window] [aria-label="Community Weather: ${on ? 'On' : 'Off'}"]`;
const shown = (driver, selector) => driver.execute('return Boolean(document.querySelector(arguments[0]));', [selector]);
const press = async (driver, selector) => {
  await waitFor(() => driver.execute('return document.querySelector(arguments[0])?.disabled===false;', [selector]), `${selector} ready`);
  await driver.click(selector);
};
const DIALOG = '[...document.querySelectorAll("dialog[open], [role=dialog]")].find(d=>d.getClientRects().length&&[...d.querySelectorAll("button")].some(b=>b.textContent.trim()==="Turn on Weather"))';

// SC-056 item 3: the explanation comes first. Reading it and closing it send nothing.
export async function acceptWeather(driver, board) {
  const before = board.weather().length;
  const open = async () => {
    await press(driver, TOGGLE(false));
    await waitFor(() => driver.execute(`return Boolean(${DIALOG});`), 'explanation of Community Weather');
  };
  await open();
  assert.equal(board.weather().length, before, 'no Weather request while the explanation is open');
  const escape = [{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }];
  await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'weather-escape', actions: escape }] });
  await driver.request('DELETE', `/session/${driver.session}/actions`);
  await waitFor(async () => !await driver.execute(`return Boolean(${DIALOG});`), 'closed explanation');
  assert.ok(await shown(driver, TOGGLE(false)), 'closing the explanation leaves Weather off');
  await open();
  assert.equal(board.weather().length, before, 'no Weather request after the explanation was closed');
  await driver.execute(`[...${DIALOG}.querySelectorAll("button")].find(b=>b.textContent.trim()==="Turn on Weather").click();return true;`);
  await waitFor(() => shown(driver, TOGGLE(true)), 'Weather on');
}
export async function leaveWeather(driver) {
  await press(driver, TOGGLE(true));
  await waitFor(() => shown(driver, TOGGLE(false)), 'Weather off');
}
// Waits on the page, as a person does. A status read of the journey can reach the service just before
// the sign-in starts, and the service then refuses the sign-in as busy.
export async function joinedRank(driver) {
  await waitFor(() => driver.execute('return document.querySelector("dialog.rank-member [data-leaderboard]")?.textContent.includes("Joined as @")===true;'), 'joined Rank', 30000);
  assert.equal((await driver.invoke('load_leaderboard')).value?.enrollment, 'joined');
}
// A Rank sign-in without a public profile.
export async function signInToRank(driver) {
  await driver.navigate('rank'); await driver.click('[data-rank] [data-scene="leagues"]');
  await waitFor(() => shown(driver, '[data-leagues=signed-out] [data-league-signin]'), 'Rank sign-in');
  await driver.click('[data-league-signin]');
  await joinedRank(driver);
  await driver.execute('document.querySelector("dialog.rank-member")?.close();return true;');
}
