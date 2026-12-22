import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startSecretService } from './secret-service.mjs';
import { journey, pageClock, step } from './slice-fixture.mjs';
import { acceptWeather, leaveWeather, signInToRank, weatherBoard } from './weather-board.mjs';
import { waitFor } from './webdriver.mjs';

// Slice 4 frozen test. SC-056 items 2 and 3, OU-INS-005, OU-INS-006: who votes, for which group, and
// when, with the Left view closed. limit-insights.mjs covers the real provider program and real time.
// Synthetic accounts, virtual clock, private home, UTC. The Weather service is the real Worker.
//
// Contract that this journey adds to the `setup` operation (no new operation):
// - An account whose `provider` is `codex` or `claude` belongs to that provider in storage too. Other
//   names stay names for a schedule group, as before.
// - With `renews: true`, `resetAtMs` moves on by `windowMins` each time it passes.
// And in a native-test build:
// - A running synthetic account counts as live for the Left view and for votes.
// - The three-hour block of a vote follows the virtual clock.
// A vote may repeat only in a new block, after a refusal, or when the answer changed.

const START = '2026-12-19T00:30:00Z';
const MIN = 60_000, HOUR = 60 * MIN, WEEK = 7 * 24 * 60;
const id = n => '50000000-0000-4000-8000-' + String(n).padStart(12, '0');
// Reading k comes 5k minutes after the start at 00:30. An hourly window holds twelve readings, and its
// first reading confirms the reset. The first window has no reset before it, so ten windows are complete
// from reading 132, at 11:30. The next block starts at 12:00, with reading 138.
const usual = k => k % 12 === 0 ? 0 : 5 * (k % 12) + Math.floor(k / 12) % 5;
const drained = k => k >= 137 && k < 144 ? 70 + 2 * (k - 137) : usual(k);
const weekly = k => k < 12 ? 80 : 5 + Math.floor((k - 12) / 12);
const account = (n, label, provider, windowMins, used) => ({
  id: id(n), label, provider, plan: 'Plus', durationMs: 1000, windowMins, resetAtMs: HOUR, renews: true,
  usedPercent: used(0), outcomes: Array.from({ length: 200 }, (_, k) => ({ usedPercent: used(k) })),
});
const answers = codex => ({ votes: [
  { provider: 'claude', plan: 'plus', minutes: 60, unusual: false },
  { provider: 'codex', plan: 'plus', minutes: 60, unusual: codex },
] });

let board;
await journey('weather-votes', async driver => {
  let elapsed = 0;
  const reading = async k => {
    // Three seconds later each account has finished this reading.
    const target = 5 * MIN * k + 3000;
    while (elapsed < target) {
      const ms = Math.min(HOUR, target - elapsed);
      await step(driver, 'advance', { ms }); elapsed += ms;
    }
    await pageClock(driver, Date.parse(START) + elapsed);
  };
  const vote = (index, status, codex, why) => waitFor(() => board.votes().length > index && board.votes()[index].status !== null, why, 30000).then(() => {
    const votes = board.votes();
    assert.equal(votes.length, index + 1, `${why}: no other vote`);
    assert.deepEqual(votes[index].body, answers(codex), why);
    assert.equal(votes[index].status, status, why);
    assert.equal(votes[index].authorization, 'bearer');
  });

  await step(driver, 'setup', { accounts: [
    account(1, 'Synthetic Codex', 'codex', 60, drained),
    account(2, 'Synthetic Claude', 'claude', 60, usual),
    account(3, 'Synthetic weekly', 'codex', WEEK, weekly),
  ] });
  await reading(14);

  // 1. Consent on Left. Each account shows the share of its own provider, plan and window.
  await signInToRank(driver);
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await waitFor(() => driver.execute('return document.querySelectorAll("[data-stage-label^=\\"n:window:\\"]").length===3;'), 'three windows on Left');
  assert.deepEqual(board.weather(), [], 'no Weather request before consent');
  await acceptWeather(driver, board);
  for (const [n, text] of [[1, 'Weather: 40% of plus users see unusual drain'], [2, 'Weather: 80% of plus users see unusual drain'], [3, 'Weather: not enough reports yet']]) {
    await driver.click(`[data-stage-label^="n:window:"][data-stage-label*="${id(n)}"]`);
    await waitFor(() => driver.execute('return document.querySelector(arguments[0])?.textContent===arguments[1];', [`[data-leading-window*="${id(n)}"] .limits-weather`, text]), `${text} for account ${n}`);
  }
  const shares = board.shares();
  assert.ok(shares.every(share => share.authorization === 'none'), 'a public share needs no token');
  assert.deepEqual([...new Set(shares.map(share => share.url))].sort(), [
    '/v1/weather?provider=claude&plan=plus&minutes=60', '/v1/weather?provider=codex&plan=plus&minutes=10080', '/v1/weather?provider=codex&plan=plus&minutes=60',
  ]);

  // 2. Ten windows complete while the person is on another page.
  await driver.navigate('accounts');
  await reading(131);
  assert.deepEqual(board.votes(), [], 'nine windows are no vote');
  await reading(132);
  await vote(0, 200, false, 'first vote after the tenth window');

  // 3. More readings in the same block add no vote. The service refuses the vote of the next block.
  await reading(136);
  board.refuseVotes = true;
  await reading(137);
  await reading(138);
  await vote(1, 503, true, 'one vote in the next block');
  await reading(139);
  await vote(2, 503, true, 'the next reading sends it again');
  board.refuseVotes = false;
  await reading(140);
  await vote(3, 200, true, 'the service accepts it');
  assert.deepEqual(board.saved(), { 'claude|plus|60': false, 'codex|plus|60': true });

  // 4. After the person leaves, a new block has no vote. The next one follows a new consent.
  await reading(142);
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await leaveWeather(driver);
  await driver.navigate('accounts');
  await reading(180);
  assert.equal(board.votes().length, 4, 'no repeat, and no vote after leaving');
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await acceptWeather(driver, board);
  await vote(4, 200, false, 'vote after a new consent');
  assert.equal(board.error, null);
}, async fixture => {
  // The private credential store needs a home inside the fixture, and the virtual clock needs the data inside that home.
  const home = join(fixture.root, 'home'), data = join(home, 'data');
  await mkdir(home, { mode: 0o700 }); await mkdir(data, { mode: 0o700 });
  board = await weatherBoard(fixture.root, [
    { provider: 'codex', plan: 'plus', minutes: 60, yes: 12 },
    { provider: 'claude', plan: 'plus', minutes: 60, yes: 24 },
  ]);
  Object.assign(fixture, { home, clock: START });
  Object.assign(fixture.environment, { XDG_DATA_HOME: data, OPENUSAGE_NATIVE_FIXTURE_ROOT: fixture.root, OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root, OPENUSAGE_NATIVE_BOARD_ORIGIN: board.origin });
  await startSecretService(fixture);
});
board?.close();
