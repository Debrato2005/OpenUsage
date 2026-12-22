import assert from 'node:assert/strict';
import { journey, read, step } from './slice-fixture.mjs';

const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const account = (n, options = {}) => ({
  id: id(n), label: 'Fixture ' + n, provider: n % 2 ? 'atlas' : 'birch',
  durationMs: 10000, plan: n % 2 ? 'Pro' : 'Team', usedPercent: 25, ...options,
});
const starts = state => state.events.filter(e => e.kind === 'start').map(e => [e.id, e.atMs]);
const advance = (driver, ms) => step(driver, 'advance', { ms });
const event = (driver, kind, n = 1, extra = {}) => step(driver, 'event', { kind, id: id(n), ...extra });
const setup = (driver, accounts) => step(driver, 'setup', { accounts });

// Saved measurements stay fixed. OU-FLEET-003 evaluates pace at the time of each view.
function expectedSavedQuota(prior, elapsedMs) {
  const expected = structuredClone(prior);
  assert.ok(expected.limits[0].primary.pace);
  for (const limit of expected.limits) {
    for (const window of [limit.primary, limit.secondary]) {
      if (!window) continue;
      assert.ok(Number.isSafeInteger(window.pace.evaluatedAtMs));
      window.pace.evaluatedAtMs += elapsedMs;
    }
  }
  return expected;
}

// AT-02, AT-04, AT-138. OU-MON-003/004, OU-NFR-004, OU-SCALE-001.
// Deliberately reverse insertion order. The extra two entries never occupy slots.
await journey('two-slots', async driver => {
  for (const size of [10, 14, 50, 100]) {
    const accounts = Array.from({ length: size }, (_, i) => account(size - i));
    const initial = await setup(driver, [account(0, { archived: true }), account(101, { blocked: true }), ...accounts]);
    assert.deepEqual(starts(initial), [[id(1), 0], [id(2), 0]]);
    for (const n of [1, 1, size, size]) {
      const requested = await event(driver, 'manual', n);
      assert.deepEqual([...requested.pending].sort(), accounts.slice(0, -2).map(a => a.id).sort());
    }
    if (size === 100) {
      await driver.navigate('accounts');
      const row = () => driver.execute(`return [...document.querySelectorAll('button,[role=button]')]
        .find(el => el.getClientRects().length && el.innerText.includes('Fixture 100'))?.innerText;`);
      const queued = await row();
      assert.match(queued, /Queued/i);
      assert.match(queued, /75%|25%/);
      const prior = await read(driver, 'load_profile_quota', { profileId: id(size) });
      assert.ok(prior?.observedAtUtc);
      await advance(driver, 300001);
      const delayed = await row();
      assert.match(delayed, /Delayed/i);
      assert.match(delayed, /75%|25%/);
      assert.deepEqual(await read(driver, 'load_profile_quota', { profileId: id(size) }), expectedSavedQuota(prior, 300001));
    }
    const finish = 10000 * Math.ceil(size / 2);
    const state = await advance(driver, finish - (size === 100 ? 300001 : 0));
    const expected = accounts.reverse().map((p, i) => [p.id, Math.floor(i / 2) * 10000]);
    assert.deepEqual(starts(state).filter(([, at]) => at < finish), expected);
    assert.deepEqual(state.events.filter(e => e.kind === 'finish').map(e => [e.id, e.atMs])
      .sort(), expected.map(([key, at]) => [key, at + 10000]).sort());
    const live = new Set();
    for (const e of state.events) {
      if (e.kind === 'start') {
        assert.ok(!live.has(e.id) && live.size < 2);
        live.add(e.id);
      } else if (e.kind === 'finish') assert.ok(live.delete(e.id));
    }
    assert.equal(new Set(state.pending).size, state.pending.length);
    assert.ok(state.pending.every(key => accounts.some(a => a.id === key) && !live.has(key)));
    if (size === 100) assert.deepEqual(starts(state).slice(size), [[id(1), finish], [id(2), finish]]);
  }
});

// R3. AT-04, OU-CAP-003. A person archives a queued account. Its scheduled work stops.
// Reactivation returns the same ID to the queue.
await journey('archive-queued', async driver => {
  const accounts = [1, 2, 3, 4].map(n => account(n));
  const initial = await setup(driver, accounts);
  assert.deepEqual(starts(initial), [[id(1), 0], [id(2), 0]]);
  assert.ok(initial.pending.includes(id(4)), 'the fourth account waits for a slot');
  await read(driver, 'set_profile_archived', { id: id(4), archived: true });
  const archived = await step(driver, 'settle');
  assert.ok(!archived.pending.includes(id(4)), 'archiving removes the account from pending');
  const later = await advance(driver, 610000);
  assert.ok(!later.events.some(e => e.kind === 'start' && e.id === id(4)), 'an archived account never starts');
  assert.ok(!later.pending.includes(id(4)));
  assert.ok(starts(later).some(([key, at]) => key === id(3) && at > 0), 'the other accounts keep their schedule');
  await read(driver, 'set_profile_archived', { id: id(4), archived: false });
  const back = await step(driver, 'settle');
  const queued = back.pending.includes(id(4)) || back.events.some(e => e.kind === 'start' && e.id === id(4) && e.atMs === back.nowMs);
  assert.ok(queued, 'reactivation returns the same ID to the queue');
  assert.equal((await read(driver, 'list_profiles')).profiles.find(p => p.id === id(4))?.archived, false);
});

// OU-MON-001/002/005/006/013/014, OU-NFR-003.
await journey('cadence', async driver => {
  const one = account(1, { durationMs: 1000 });
  const check = (state, ...times) => assert.deepEqual(starts(state), times.map(t => [id(1), t]));
  check(await setup(driver, [one]), 0);
  check(await advance(driver, 299999), 0);
  check(await advance(driver, 1), 0, 300000);
  for (const kind of ['manual', 'update']) {
    await setup(driver, [one]);
    // A scheduled start resets the interval, but only early reads share the manual cooldown.
    await advance(driver, 10000);
    check(await event(driver, kind), 0, 10000);
    check(await event(driver, kind), 0, 10000);
    await advance(driver, 29999);
    for (const trigger of ['manual', 'update']) check(await event(driver, trigger), 0, 10000);
    await advance(driver, 1);
    const other = kind === 'manual' ? 'update' : 'manual';
    check(await event(driver, other), 0, 10000, 40000);
    check(await event(driver, other), 0, 10000, 40000);
    check(await advance(driver, 299999), 0, 10000, 40000);
    check(await advance(driver, 1), 0, 10000, 40000, 340000);
  }
  for (const kind of ['wake', 'restart']) {
    await setup(driver, [one]);
    await advance(driver, 1000);
    check(await event(driver, kind, 1, { gapMs: 3599000 }), 0, 3600000);
    check(await advance(driver, 299999), 0, 3600000);
  }
  await setup(driver, [one, account(3), account(2, { durationMs: 45000 })]);
  assert.deepEqual(starts(await advance(driver, 2000)), [[id(1), 0], [id(2), 0], [id(3), 2000]]);
  // A floor equal to the interval does not delay Refresh Now (SC-057).
  for (const kind of ['manual', 'update']) {
    await setup(driver, [account(1, { durationMs: 1000, floorMs: 300000 })]);
    await advance(driver, 30000);
    check(await event(driver, kind), 0, 30000);
  }
  await setup(driver, [account(1, { floorMs: 600000 })]);
  check(await advance(driver, 599999), 0);
  for (const kind of ['manual', 'update']) check(await event(driver, kind), 0);
  check(await advance(driver, 1), 0, 600000);
  await driver.navigate('accounts');
  await driver.openProfileReadings(id(1));
  assert.match(await driver.execute('return document.body.innerText;'), /10 min|600 sec/i);
});

// OU-MON-001, SC-055. Automatic refresh has one fixed interval. Neither the Settings page nor its panes offer another.
await journey('fixed-interval', async driver => {
  await driver.navigate('settings');
  const panes = await driver.execute('return [...document.querySelectorAll("[data-settings-pane]")].map(el => el.getAttribute("data-settings-pane"));');
  assert.ok(panes.length > 0);
  const choices = new Set();
  for (const pane of [null, ...panes]) {
    if (pane) await driver.openPane(pane);
    for (const label of await driver.execute(`
      return [...document.querySelectorAll('input,select,button,[role=combobox],[role=slider],[role=spinbutton],[role=radio]')]
        .filter(el => el.getClientRects().length)
        .map(el => [el.getAttribute('aria-label'), ...(el.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map(id => document.getElementById(id)?.textContent),
          ...Array.from(el.labels ?? [], l => l.innerText)].filter(Boolean).join(' '));`)) {
      if (/(collection|refresh|reading|provider|poll).*(interval|frequency|every|minute)/i.test(label)) choices.add(label.split('\n')[0]);
    }
  }
  assert.deepEqual([...choices], [], 'Settings offers no refresh interval');
  await setup(driver, [account(1, { durationMs: 1000 })]);
  // The command that saved another interval either is gone or has no effect.
  await driver.invoke('collection_minutes', { minutes: 60 });
  assert.deepEqual(starts(await advance(driver, 299999)), [[id(1), 0]]);
  assert.deepEqual(starts(await advance(driver, 1)), [[id(1), 0], [id(1), 300000]]);
});

// OU-MON-002/005/006. An early request waits for the provider spacing. Its cooldown and the
// next routine read count from the moment when it starts.
await journey('queued-early', async driver => {
  for (const kind of ['manual', 'update']) {
    const check = (state, ...times) => assert.deepEqual(starts(state), times.map(t => [id(1), t]));
    check(await setup(driver, [account(1, { durationMs: 1000 })]), 0);
    check(await advance(driver, 1000), 0);
    check(await event(driver, kind), 0);
    check(await advance(driver, 999), 0);
    check(await advance(driver, 1), 0, 2000);
    check(await advance(driver, 29999), 0, 2000);
    check(await event(driver, kind), 0, 2000);
    check(await advance(driver, 1), 0, 2000);
    check(await event(driver, kind), 0, 2000, 32000);
    check(await advance(driver, 299999), 0, 2000, 32000);
    check(await advance(driver, 1), 0, 2000, 32000, 332000);
  }
});

// OU-MON-007–012. Inspect real adapter starts, including manual and event bypass attempts.
await journey('retry-precedence', async driver => {
  const delays = [30, 60, 120, 240, 480, 960, 1920, 3600];
  const failing = account(1, { durationMs: 30000, outcomes: delays.map(() => 'transient') });
  await setup(driver, [failing]);
  const offsets = [];
  for (const [index, seconds] of delays.entries()) {
    const state = await advance(driver, 30000);
    const delay = state.retryAtMs[id(1)] - state.nowMs;
    assert.ok(delay >= seconds * 800 && delay <= seconds * 1200);
    offsets.push(delay - seconds * 1000);
    await advance(driver, delay - 1);
    for (const kind of ['manual', 'update']) assert.equal(starts(await event(driver, kind)).length, index + 1);
    await advance(driver, 1);
    assert.equal(starts(await event(driver, 'manual')).length, index + 2);
  }
  assert.ok(offsets.some(x => x !== 0), 'jitter must be applied');
  await setup(driver, [account(1, { outcomes: [{ retryAtMs: 720000 }] })]);
  await advance(driver, 719999);
  for (const kind of ['manual', 'update']) assert.equal(starts(await event(driver, kind)).length, 1);
  assert.deepEqual(starts(await advance(driver, 1)), [[id(1), 0], [id(1), 720000]]);
  for (const reason of ['invalid_auth', 'offline']) {
    await setup(driver, [account(1, { outcomes: [reason, reason] })]);
    const prior = await read(driver, 'load_profile_quota', { profileId: id(1) });
    assert.ok(prior?.observedAtUtc);
    await advance(driver, 31000);
    assert.equal(starts(await event(driver, 'manual')).length, 1);
    assert.deepEqual(await read(driver, 'load_profile_quota', { profileId: id(1) }), expectedSavedQuota(prior, 31000));
    if (reason === 'invalid_auth') {
      assert.equal(starts(await advance(driver, 86400000)).length, 1);
      await event(driver, 'reconnect');
      assert.equal(starts(await event(driver, 'manual')).length, 2);
    }
  }
});
