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
// Each request needs an answer that is due: new in its block, refused before, or changed. It can carry the
// other current answers too, so one request for all groups and one for each group both pass, in any order.

const START = '2026-12-19T00:30:00Z';
const MIN = 60_000, HOUR = 60 * MIN, WEEK = 7 * 24 * 60;
const id = n => '50000000-0000-4000-8000-' + String(n).padStart(12, '0');
// Reading k comes 5k minutes after the start at 00:30. An hourly window holds twelve readings, and its
// first reading confirms the reset. The first window has no reset before it, so ten windows are complete
// from reading 132, at 11:30. New blocks start at 12:00 with reading 138 and at 15:00 with reading 174.
// Codex runs high from reading 148 to the end of that window. The second high reading changes its answer.
const usual = k => k % 12 === 0 ? 0 : 5 * (k % 12) + Math.floor(k / 12) % 5;
const drained = k => k >= 148 && k < 156 ? 70 + 2 * (k - 148) : usual(k);
const weekly = k => k < 12 ? 80 : 5 + Math.floor((k - 12) / 12);
const account = (n, label, provider, windowMins, used) => ({
  id: id(n), label, provider, plan: 'Plus', durationMs: 1000, windowMins, resetAtMs: HOUR, renews: true,
  usedPercent: used(0), outcomes: Array.from({ length: 200 }, (_, k) => ({ usedPercent: used(k) })),
});
const CLAUDE = 'claude|plus|60', CODEX = 'codex|plus|60';
const group = vote => [vote.provider, vote.plan, vote.minutes].join('|');

let board;
await journey('weather-votes', async driver => {
  let elapsed = 0;
  const reading = async k => {
    // Three seconds later each account has finished this reading. One reading at a time, so a vote that
    // should not exist arrives before the check at the end.
    const target = 5 * MIN * k + 3000;
    while (elapsed < target) {
      const ms = Math.min(5 * MIN, target - elapsed);
      board.at(Date.parse(START) + elapsed + ms); // Before the step, so no vote reaches the old block.
      await step(driver, 'advance', { ms }); elapsed += ms;
    }
    await pageClock(driver, Date.parse(START) + elapsed);
  };
  let seen = 0;
  const held = new Map(); // `block group` to the last answer that the service accepted.
  const quiet = why => assert.deepEqual(board.votes().slice(seen), [], why);
  // Waits for each `due` group and checks every vote since the last step. `answers` is the current answer of each group.
  const voted = async (due, answers, status, why) => {
    let votes;
    await waitFor(() => {
      votes = board.votes().slice(seen);
      return votes.every(vote => vote.status !== null) && due.every(name => votes.some(vote => vote.body.votes.some(answer => group(answer) === name)));
    }, why, 30000);
    for (const vote of votes) {
      assert.equal(vote.status, status, why); assert.equal(vote.authorization, 'bearer', why);
      assert.deepEqual(vote.query, [], why); assert.deepEqual(Object.keys(vote.body), ['votes'], why);
      const groups = vote.body.votes.map(group);
      assert.equal(new Set(groups).size, groups.length, `${why}: each group once in a request`);
      for (const answer of vote.body.votes) {
        assert.deepEqual(Object.keys(answer).sort(), ['minutes', 'plan', 'provider', 'unusual'], why);
        assert.equal(answer.unusual, answers[group(answer)], `${why}: answer of ${group(answer)}`);
      }
      const slot = answer => `${vote.block} ${group(answer)}`;
      assert.ok(vote.body.votes.some(answer => held.get(slot(answer)) !== answer.unusual), `${why}: no answer was due`);
      if (status === 200) for (const answer of vote.body.votes) held.set(slot(answer), answer.unusual);
    }
    seen += votes.length;
  };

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
  for (const share of shares) assert.deepEqual(share.query.map(([name]) => name), ['minutes', 'plan', 'provider'], 'a public share names only its group');
  assert.deepEqual([...new Set(shares.map(share => group(Object.fromEntries(share.query))))].sort(), [CLAUDE, 'codex|plus|10080', CODEX]);

  // 2. Ten windows complete while the person is on another page.
  const calm = { [CLAUDE]: false, [CODEX]: false }, high = { [CLAUDE]: false, [CODEX]: true };
  await driver.navigate('accounts');
  await reading(131);
  quiet('nine windows are no vote');
  await reading(132);
  await voted([CLAUDE, CODEX], calm, 200, 'first votes after the tenth window');
  assert.deepEqual(board.saved(), calm);

  // 3. The next block needs both answers again, although neither changed.
  await reading(137);
  quiet('no repeat before the block ends');
  assert.deepEqual(board.saved(), calm);
  await reading(138);
  await voted([CLAUDE, CODEX], calm, 200, 'the same answers in the next block');
  assert.deepEqual(board.saved(), calm);

  // 4. Codex changes its answer inside the block. The service refuses it twice.
  await reading(148);
  quiet('one high reading changes nothing');
  board.refuseVotes = true;
  await reading(149);
  await voted([CODEX], high, 503, 'the changed answer');
  await reading(150);
  await voted([CODEX], high, 503, 'the next reading sends it again');
  assert.deepEqual(board.saved(), calm);
  board.refuseVotes = false;
  await reading(151);
  await voted([CODEX], high, 200, 'the service accepts it');
  assert.deepEqual(board.saved(), high);

  // 5. The next window starts without unusual use, so the answer changes back without a refusal.
  await reading(155);
  quiet('no repeat of an accepted answer');
  await reading(156);
  await voted([CODEX], calm, 200, 'the answer changed back');
  assert.deepEqual(board.saved(), calm);

  // 6. After the person leaves, a new block has no vote. The next one follows a new consent.
  await reading(158);
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await leaveWeather(driver);
  await driver.navigate('accounts');
  await reading(180);
  quiet('no repeat, and no vote after leaving');
  assert.deepEqual(board.saved(), {});
  await driver.navigate('overview'); await driver.openScene('left', 'Squares');
  await acceptWeather(driver, board);
  await reading(181);
  await voted([CLAUDE, CODEX], calm, 200, 'votes after a new consent');
  assert.equal(board.error, null);
}, async fixture => {
  // The private credential store needs a home inside the fixture, and the virtual clock needs the data inside that home.
  const home = join(fixture.root, 'home'), data = join(home, 'data');
  await mkdir(home, { mode: 0o700 }); await mkdir(data, { mode: 0o700 });
  board = await weatherBoard(fixture.root, [
    { provider: 'codex', plan: 'plus', minutes: 60, yes: 12 },
    { provider: 'claude', plan: 'plus', minutes: 60, yes: 24 },
  ], Date.parse(START));
  Object.assign(fixture, { home, clock: START });
  Object.assign(fixture.environment, { XDG_DATA_HOME: data, OPENUSAGE_NATIVE_FIXTURE_ROOT: fixture.root, OPENUSAGE_PRIVATE_KEYRING_FIXTURE: fixture.root, OPENUSAGE_NATIVE_BOARD_ORIGIN: board.origin });
  await startSecretService(fixture);
});
board?.close();
