import assert from 'node:assert/strict';
import { journey, pageClock, read, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

// Slice 4 frozen tests. AT-139 restart and AT-152 wiring: the one Rust pace calculation
// (crates/openusage-storage/tests/slice4_pace.rs) reaches load_profile_quota and the Compare
// view, and a saved roster layout survives a restart. tests/renderer/roster.spec.ts covers the
// rest of AT-139 with synthetic IPC. Synthetic adapters, virtual clock, private home, UTC.
//
// Contract that this journey adds to the existing `setup` operation (no new operation):
// - An account may carry `windowMins` (default 300) and `resetAtMs`. `resetAtMs` is
//   milliseconds from boot on the virtual clock, and it gives the window a fixed end.
//   Without it the reset time stays unknown, as before.
// - An outcome may be { usedPercent: N }. That read succeeds and saves N. Later reads
//   without an outcome save the last value.
// - Each saved quota window carries `pace` as tests/renderer/roster.spec.ts defines it.
// - load_roster_layout returns the saved layout, and a change saves a different layout.

const MIN = 60_000, HOUR = 60 * MIN;
const id = n => '40000000-0000-4000-8000-' + String(n).padStart(12, '0');
const RESET = 150 * MIN, SPAN = 240;
// Fast: 45% to 60% used over 30 minutes of routine reads, 30 percentage points an hour.
const EVERY = 5 * MIN;
const fast = Array.from({ length: 7 }, (_, k) => ({ usedPercent: 45 + Math.floor(k * 2.5) }));
const account = (n, label, options) => ({ id: id(n), label, provider: 'atlas', plan: 'Pro', durationMs: 1000, usedPercent: 30, ...options });
const finishes = (state, n) => state.events.filter(e => e.kind === 'finish' && e.id === id(n)).map(e => e.atMs);

const row = n => `[data-quota-compare-account="${id(n)}"]`;
async function shown(driver) {
  return driver.execute('return [...document.querySelectorAll("[data-quota-compare] [data-quota-compare-account]")].map(n=>n.getAttribute("data-quota-compare-account"));');
}
async function openCompare(driver) {
  await driver.navigate('overview');
  await driver.openScene('left', 'Compare');
  await waitFor(async () => driver.execute('return document.querySelector("[data-quota-compare]")?.getAttribute("aria-busy")==="false";'), 'loaded Compare view');
}
async function direction(driver, value) {
  return driver.execute(`
    const field = [...document.querySelectorAll('[data-quota-compare] select')].find(el => /show quota/i.test([...el.labels].map(l => l.innerText).join(' ')));
    if (!field) return null;
    if (arguments[0] !== null) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, arguments[0]);
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return field.value;`, [value ?? null]);
}
// Each layout change must reach Rust before the next step.
async function saves(driver, change) {
  const before = JSON.stringify(await read(driver, 'load_roster_layout'));
  await change();
  await waitFor(async () => JSON.stringify(await read(driver, 'load_roster_layout')) !== before, 'saved roster layout');
}

await journey('roster-pace', async (driver, restart) => {
  await step(driver, 'setup', { accounts: [
    account(1, 'Fast', { windowMins: SPAN, resetAtMs: RESET, usedPercent: 45, outcomes: fast }),
    account(2, 'Flat', { windowMins: SPAN, resetAtMs: RESET }),
    account(3, 'Plain', { usedPercent: 20 }),
  ] });
  let state;
  for (let tick = 0; tick <= fast.length; tick++) {
    state = await step(driver, 'advance', { ms: EVERY });
    if (finishes(state, 1).length >= fast.length) break;
  }
  const reads = finishes(state, 1);
  assert.equal(reads.length, fast.length, 'Fast has a reading for each outcome');
  const observed = reads.at(-1);
  assert.ok(reads.every((at, k) => k === 0 || at - reads[k - 1] === EVERY), 'one read every five minutes');

  const pace = async (n, limit = 0) => (await read(driver, 'load_profile_quota', { profileId: id(n) })).limits[limit].primary;
  const fastWindow = await pace(1);
  assert.equal(fastWindow.usedPercent, 60);
  assert.equal(fastWindow.pace.state, 'fast_burn');
  const even = Math.round(10000 * (observed - (RESET - SPAN * MIN)) / (SPAN * MIN));
  assert.ok(Math.abs(fastWindow.pace.evenPaceBp - even) <= 10, `even pace ${fastWindow.pace.evenPaceBp} near ${even}`);
  assert.ok(Math.abs(fastWindow.pace.rateBpPerHour - 3000) <= 10, `rate ${fastWindow.pace.rateBpPerHour}`);
  const projected = 6000 + 3000 * (RESET - observed) / HOUR;
  assert.ok(Math.abs(fastWindow.pace.projectedUsedBp - projected) <= 100, `projection ${fastWindow.pace.projectedUsedBp} near ${projected}`);
  assert.equal((await pace(2)).pace.state, 'idle');
  const plain = await pace(3);
  assert.equal(plain.pace.evenPaceBp, null, 'no fabricated boundary');
  assert.equal(plain.pace.projectedUsedBp, null);

  await openCompare(driver);
  await waitFor(async () => driver.execute('const n=document.querySelector(arguments[0]+" [data-pace]");return n?.getAttribute("data-pace")==="fast_burn"&&/Fast burn/.test(n.textContent);', [row(1)]), 'Fast burn on the Fast row');
  // The displayed projection may carry decimals. It is the one percentage in its element.
  const shownProjection = await driver.execute('return document.querySelector(arguments[0]+" [data-projection]")?.textContent??"";', [row(1)]);
  const percents = [...shownProjection.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*%/g)].map(m => Number(m[1]));
  assert.equal(percents.length, 1, `one projected percentage in "${shownProjection}"`);
  assert.ok(Math.abs(percents[0] - projected / 100) <= 1, `displayed projection ${percents[0]}% near ${projected / 100}%`);
  assert.match(await driver.execute('return document.querySelector(arguments[0]+" [data-pace]")?.textContent??"";', [row(2)]), /Idle/);
  assert.equal(await driver.execute('return document.querySelector(arguments[0]+" [data-even-pace]");', [row(3)]), null);
  assert.equal(await driver.execute('return document.querySelector("[data-roster-count=high_burn]")?.getAttribute("data-count");'), '1');
  assert.deepEqual(await shown(driver), [id(1), id(2), id(3)]);

  await saves(driver, () => driver.execute(`
    const view = document.querySelector('[data-quota-compare]');
    const picker = view.querySelector('details');
    picker.open = true;
    const box = [...picker.querySelectorAll('label')].find(l => /Plain/.test(l.textContent))?.querySelector('input[type=checkbox]');
    box.click();
    return box.checked;`));
  await waitFor(async () => (await shown(driver)).length === 2, 'Plain hidden');
  await saves(driver, () => driver.execute('const b=[...document.querySelectorAll(arguments[0]+" button")].find(b=>/^Move\\b.*\\bup$/i.test(b.getAttribute("aria-label")||b.textContent.trim()));b.click();return true;', [row(2)]));
  await waitFor(async () => JSON.stringify(await shown(driver)) === JSON.stringify([id(2), id(1)]), 'Flat moved up');
  await saves(driver, () => direction(driver, 'used'));

  driver = await restart();
  await openCompare(driver);
  await waitFor(async () => JSON.stringify(await shown(driver)) === JSON.stringify([id(2), id(1)]), 'saved order and hidden account after restart');
  assert.equal(await direction(driver), 'used');
  await saves(driver, () => driver.execute('const b=[...document.querySelectorAll("[data-quota-compare] button")].find(b=>b.textContent.trim()==="Reset layout");b.click();return true;'));
  await waitFor(async () => JSON.stringify(await shown(driver)) === JSON.stringify([id(1), id(2), id(3)]), 'default layout');
  assert.equal(await direction(driver), 'left');
});

// SC-056 items 1 and 3, SC-058. A weekly limit needs a day of readings. At 1% an hour, a whole
// percent changes once an hour, so 30 minutes of readings show either no use or far too much.
// load_profile_quota (Compare) and load_workbench (Left) must give one result.
// Contract: in a native-test build load_workbench follows the workspace's virtual clock, as
// load_profile_quota does.
await journey('weekly-pace', async driver => {
  const WEEK = 7 * 24 * 60, LEFT = 72 * HOUR, DAY = 24 * HOUR;
  const used = k => 40 + Math.floor(k / 12);
  const count = 25 * 12 + 4;
  await step(driver, 'setup', { accounts: [
    account(5, 'Second', { usedPercent: 20 }), // Compare needs two accounts.
    account(4, 'Weekly', { windowMins: WEEK, resetAtMs: LEFT, usedPercent: used(0), outcomes: Array.from({ length: count }, (_, k) => ({ usedPercent: used(k) })) }),
  ] });
  let state;
  for (let hour = 0; hour < 26; hour++) {
    state = await step(driver, 'advance', { ms: HOUR });
    if (hour === 0) {
      const early = (await read(driver, 'load_profile_quota', { profileId: id(4) })).limits[0].primary.pace;
      assert.equal(early.state, 'not_available', 'one hour is not enough for a weekly limit');
    }
    if (finishes(state, 4).length >= count - 12) break;
  }
  const reads = finishes(state, 4);
  assert.ok(reads.at(-1) - reads[0] >= DAY && reads.every((at, k) => k === 0 || at - reads[k - 1] === EVERY), 'a day of readings, one every five minutes');
  const last = reads.length - 1, observed = reads[last];
  const rate = used(last) - used(last - DAY / EVERY); // Percentage points in 24 hours.
  assert.equal(rate, 24);

  const window = (await read(driver, 'load_profile_quota', { profileId: id(4) })).limits[0].primary;
  assert.equal(window.usedPercent, used(last));
  assert.ok(Math.abs(window.pace.rateBpPerHour - 100) <= 1, `rate ${window.pace.rateBpPerHour}`);
  const projected = 100 * used(last) + 100 * (LEFT - observed) / HOUR;
  assert.ok(projected > 10000);
  assert.ok(Math.abs(window.pace.projectedUsedBp - projected) <= 10, `projection ${window.pace.projectedUsedBp} near ${projected}`);
  assert.equal(window.pace.state, 'fast_burn');

  const boot = Date.parse('2026-12-19T01:00:00Z');
  const report = await read(driver, 'load_workbench', { profileId: id(4), from: boot - DAY, to: boot + 48 * HOUR, minutes: 60 });
  const left = report.windows.find(w => w.window.minutes === WEEK);
  assert.equal(left?.prediction?.kind, 'pace', 'Left shows a run-out time when Compare shows Fast burn');
  const runOut = boot + observed + (100 - used(last)) * HOUR;
  assert.ok(Math.abs(left.prediction.at - runOut) <= MIN, `run-out ${left.prediction.at} near ${runOut}`);

  await pageClock(driver, boot + state.nowMs);
  await openCompare(driver);
  await waitFor(async () => driver.execute('return document.querySelector(arguments[0]+" [data-pace]")?.getAttribute("data-pace")==="fast_burn";', [row(4)]), 'Fast burn on the weekly account');
  // OU-INS-003: the prediction stays out of alerts and of the account order.
  assert.deepEqual((await read(driver, 'load_alert_history')).events, []);
  assert.deepEqual(await shown(driver), [id(5), id(4)]);
});

// SC-058, answer 2. The limit runs out if the pace or most qualified past windows say so, and
// Compare (load_profile_quota) gives the same result as Left (load_workbench).
await journey('history-pace', async driver => {
  // Hourly windows with a reading every five minutes, so a window has twelve. Eleven finish. The first
  // has no reset before it, so ten count. The last reading comes 30 minutes into the twelfth.
  const PAST = 11, LAST = PAST * 12 + 6;
  const climb = (from, to, start, end) => k => Math.min(100, Math.round(from + (to - from) * (k - start) / (end - start)));
  // Use at reading `k` of a window: 42% halfway, 84 points an hour, 84% at the reset.
  const steady = climb(0, 42, 0, 6), out = at => k => k <= 6 ? steady(k) : climb(42, 100, 6, at)(k);
  // 60% halfway at 120 points an hour, 120% at the reset. Earlier windows slowed down and lasted.
  const fastNow = climb(0, 60, 0, 6), slowed = k => k <= 6 ? fastNow(k) : 60 + 2 * (k - 6);
  const uses = (current, past) => k => {
    const window = Math.floor(k / 12);
    return (window < PAST ? past(window) : current)(k % 12);
  };
  const hourly = (n, label, used) => account(n, label, { windowMins: 60, resetAtMs: HOUR, renews: true, usedPercent: used(0), outcomes: Array.from({ length: LAST + 1 }, (_, k) => ({ usedPercent: used(k) })) });
  await step(driver, 'setup', { accounts: [
    // Today's pace has 11 minutes to spare after the reset. Three ran out after 40 minutes, four after
    // 45, and three lasted.
    hourly(6, 'Late', uses(steady, w => [out(9), out(8), steady, out(9), out(9), out(8), steady, out(9), out(8), steady][w % 10])),
    // Five ran out after 45 minutes and five lasted.
    hourly(7, 'Tie', uses(steady, w => w % 2 ? out(9) : steady)),
    hourly(8, 'Slowed', uses(fastNow, () => slowed)),
    hourly(9, 'Resting', uses(() => 10, () => out(9))),
    // All ran out, five after 40 minutes and five after 45.
    hourly(10, 'Early', uses(steady, w => out(w % 2 ? 8 : 9))),
    // The same earlier windows with half of the use today.
    hourly(11, 'Light', uses(climb(0, 21, 0, 6), w => out(w % 2 ? 8 : 9))),
  ] });
  let state;
  for (let hour = 0; hour < PAST; hour++) state = await step(driver, 'advance', { ms: HOUR });
  // One provider reads its accounts one after another, so the last reading needs a few seconds more.
  state = await step(driver, 'advance', { ms: 30 * MIN + 30_000 });
  for (const n of [6, 7, 8, 9, 10, 11]) assert.equal(finishes(state, n).length, LAST + 1, 'one read every five minutes');

  const boot = Date.parse('2026-12-19T01:00:00Z'), reset = boot + (PAST + 1) * HOUR;
  const near = (actual, expected, by, why) => assert.ok(Math.abs(actual - expected) <= by, `${why}: ${actual} near ${expected}`);
  const views = async n => {
    const { pace } = (await read(driver, 'load_profile_quota', { profileId: id(n) })).limits[0].primary;
    const report = await read(driver, 'load_workbench', { profileId: id(n), from: boot, to: boot + state.nowMs, minutes: 60 });
    return { pace, left: report.windows[0].prediction };
  };
  const late = await views(6), tie = await views(7), slowedNow = await views(8), resting = await views(9), early = await views(10), light = await views(11);
  assert.equal(late.left.kind, 'range', 'past windows warn on Left');
  assert.equal(late.left.windows, 10);
  near(late.left.low, reset - 20 * MIN, MIN, 'start of the range');
  assert.equal(late.left.high, null, 'some of them lasted');
  assert.equal(late.pace.state, 'fast_burn', 'Compare warns too');
  near(late.pace.rateBpPerHour, 8400, 30, 'the measured rate stays');
  assert.equal(late.pace.projectedUsedBp, null, '84% would contradict Fast burn');

  assert.equal(early.left.kind, 'range');
  assert.equal(early.left.windows, 10);
  near(early.left.low, reset - 20 * MIN, MIN, 'start of the closed range');
  near(early.left.high, reset - 15 * MIN, MIN, 'end of the closed range');
  assert.equal(early.pace.state, 'fast_burn', 'Compare warns for a closed range too');
  near(early.pace.rateBpPerHour, 8400, 30, 'the measured rate stays');
  assert.equal(early.pace.projectedUsedBp, null);

  assert.deepEqual(light.left, { kind: 'lasts', windows: 10 }, 'heavier earlier windows add no warning to a light one');
  assert.equal(light.pace.state, 'on_pace');
  near(light.pace.projectedUsedBp, 4200, 100, 'projection of a light window');

  assert.deepEqual(tie.left, { kind: 'lasts', windows: 10 });
  assert.equal(tie.pace.state, 'on_pace');
  near(tie.pace.projectedUsedBp, 8400, 100, 'projection of a tie');

  assert.equal(slowedNow.left.kind, 'pace', 'past windows never remove a warning');
  assert.equal(slowedNow.pace.state, 'fast_burn');
  near(slowedNow.pace.projectedUsedBp, 12000, 100, 'projection of a measured Fast burn');

  assert.equal(resting.left, null);
  assert.equal(resting.pace.state, 'idle');

  await pageClock(driver, boot + state.nowMs);
  await driver.navigate('accounts'); // Overview takes the time when it opens.
  await driver.navigate('overview');
  await driver.openScene('left', 'Squares');
  await driver.click(`[data-stage-label^="n:window:"][data-stage-label*="${id(6)}"]`);
  await waitFor(async () => /^Runs out 12:4[01]\sPM or at reset$/.test(await driver.execute('return document.querySelector(arguments[0])?.textContent??"";', [`[data-leading-window*="${id(6)}"] [data-prediction=range]`])), 'the warning on Left');

  await openCompare(driver);
  const compared = n => driver.execute(`
    const row = document.querySelector(arguments[0]);
    return row && { word: row.querySelector('[data-pace]')?.textContent, rate: row.querySelector('[data-pace-rate]') !== null, projection: row.querySelector('[data-projection]') !== null };`, [row(n)]);
  await waitFor(async () => /Fast burn/.test((await compared(6))?.word), 'Fast burn on Late');
  for (const [n, word, projection] of [[6, 'Fast burn', false], [7, 'On pace', true], [8, 'Fast burn', true], [10, 'Fast burn', false], [11, 'On pace', true]]) {
    const cell = await compared(n);
    assert.ok(cell.word.includes(word), `account ${n}: ${cell.word}`);
    assert.equal(cell.rate, true, `account ${n}: rate`);
    assert.equal(cell.projection, projection, `account ${n}: projection`);
  }
  assert.match((await compared(9)).word, /Idle/);
  assert.equal(await driver.execute('return document.querySelector("[data-roster-count=high_burn]")?.getAttribute("data-count");'), '3');
  // OU-INS-003: the warning stays out of alerts and of the account order. Earlier windows reached
  // zero and reset, so only the time after the last reset counts.
  const { events } = await read(driver, 'load_alert_history');
  assert.deepEqual(events.filter(event => Date.parse(event.evidenceAtUtc) > reset - HOUR + MIN), []);
  assert.deepEqual(await shown(driver), [6, 7, 8, 9, 10, 11].map(id));
});
