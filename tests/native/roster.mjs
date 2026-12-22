import assert from 'node:assert/strict';
import { journey, read, step } from './slice-fixture.mjs';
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
