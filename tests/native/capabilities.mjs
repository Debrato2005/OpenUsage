// Slice 3a. OU-FLEET-005 (one capability record in the desktop and the CLI), OU-FLEET-006
// (a user can disable an adapter), OU-SRC-004 and AT-61 (an Unofficial adapter stays off and
// Unverified until the user enables it). The record contract is in
// crates/openusage-cli/tests/slice3a_capabilities.rs.
//
// Settings shows a table with the accessible name "Provider capabilities". It has one row for
// each provider in `openusage capabilities --json`, in the same order. The row header is the
// provider name. The columns are Quota, Balance, Activity, Cost, History and Sign-in. A cell
// starts with "Yes", "Not available" or "Unsupported". An available cell from an untested
// source also shows "Unverified". An unavailable cell shows its detail sentence, as cell text
// or as the cell's accessible description. Each adapter that is not a local log has a switch in
// its provider row with the accessible name "Use " + the adapter's tool.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { journey } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const run = promisify(execFile);
const COLUMNS = ['Quota', 'Balance', 'Activity', 'Cost', 'History', 'Sign-in'];
const KEYS = ['quota', 'balance', 'activity', 'cost', 'history', 'signIn'];

async function prepare(f) {
  const bin = join(f.root, 'bin');
  await mkdir(bin, { mode: 0o700 });
  f.application = join(f.root, 'desktop');
  await copyFile(process.env.OPENUSAGE_NATIVE_BINARY, f.application);
  f.cli = join(bin, 'openusage');
  await copyFile(join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'), f.cli);
  f.environment.PATH = bin + ':/usr/bin:/bin';
  f.environment.HOME = f.root;
}

async function record(f) {
  const { stdout } = await run(f.cli, ['capabilities', '--json'], { env: f.environment, timeout: 15000, maxBuffer: 4 << 20 });
  const value = JSON.parse(stdout);
  assert.equal(value.schemaVersion, 1);
  return value;
}

// Reads the table through roles and accessible names only.
const READ_TABLE = `
  const name = node => {
    const label = node.getAttribute('aria-label');
    if (label) return label.trim();
    const ids = node.getAttribute('aria-labelledby');
    if (ids) return ids.split(/\\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    return (node.querySelector(':scope > caption')?.textContent ?? '').trim();
  };
  const description = node => (node.getAttribute('aria-describedby') ?? '').split(/\\s+/).filter(Boolean)
    .map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  const tables = [...document.querySelectorAll('table, [role=table], [role=grid]')].filter(t => name(t) === 'Provider capabilities');
  if (tables.length !== 1) return { count: tables.length };
  const table = tables[0];
  const rows = [...table.querySelectorAll('tr, [role=row]')];
  const cells = row => [...row.querySelectorAll(':scope > th, :scope > td, :scope > [role=cell], :scope > [role=rowheader], :scope > [role=columnheader], :scope > [role=gridcell]')];
  const header = rows.find(row => cells(row).every(c => c.tagName === 'TH' && !c.matches('[scope=row]') || c.getAttribute('role') === 'columnheader'));
  const switchName = node => (node.getAttribute('aria-label') || (node.id && document.querySelector('label[for="' + node.id + '"]')?.textContent) || node.closest('label')?.textContent || '').trim();
  return {
    count: 1,
    visible: table.getClientRects().length > 0,
    columns: header ? cells(header).map(c => c.textContent.trim()) : [],
    rows: rows.filter(row => row !== header).map(row => {
      const all = cells(row);
      const head = all.find(c => c.matches('th[scope=row], [role=rowheader]')) ?? all[0];
      return {
        name: head?.textContent.trim() ?? '',
        cells: all.filter(c => c !== head).map(c => ({ text: c.textContent.replace(/\\s+/g, ' ').trim(), description: description(c) })),
        switches: [...row.querySelectorAll('[role=switch], input[type=checkbox]')].map(s => ({
          name: switchName(s), checked: s.getAttribute('aria-checked') === 'true' || s.checked === true,
        })),
      };
    }),
  };`;

async function table(driver) {
  await driver.navigate('settings', 'connection');
  let value;
  await waitFor(async () => (value = await driver.execute(READ_TABLE)).count === 1, 'one Provider capabilities table in Connection');
  return value;
}

function compare(view, json) {
  assert.equal(view.visible, true, 'the table is visible');
  assert.deepEqual(view.columns.slice(-COLUMNS.length), COLUMNS);
  assert.deepEqual(view.rows.map(r => r.name), json.providers.map(p => p.name), 'one row per provider, in record order');
  for (const [index, provider] of json.providers.entries()) {
    const row = view.rows[index];
    const cells = row.cells.slice(-COLUMNS.length);
    assert.equal(cells.length, COLUMNS.length, provider.name + ': six capability cells');
    for (const [column, key] of KEYS.entries()) {
      const cap = provider.capabilities[key];
      const cell = cells[column];
      const where = `${provider.name} ${COLUMNS[column]}`;
      if (cap.state === 'available') {
        assert.match(cell.text, /^Yes\b/, where);
        if (cap.mark === 'Unverified') assert.match(cell.text, /\bUnverified\b/, where);
      } else {
        assert.match(cell.text, cap.state === 'unsupported' ? /^Unsupported\b/ : /^Not available\b/, where);
        assert.ok((cell.text + ' ' + cell.description).includes(cap.detail), `${where}: shows the reason "${cap.detail}"`);
      }
    }
  }
}

function adapterSwitch(view, json, providerId, tool) {
  const index = json.providers.findIndex(p => p.id === providerId);
  const found = view.rows[index].switches.filter(s => s.name === 'Use ' + tool);
  assert.equal(found.length, 1, `one "Use ${tool}" switch in the ${providerId} row`);
  return found[0];
}

async function toggle(driver, label) {
  const clicked = await driver.execute(`
    const table = [...document.querySelectorAll('table, [role=table], [role=grid]')].find(t =>
      (t.getAttribute('aria-label') ?? '').trim() === 'Provider capabilities' ||
      (t.querySelector(':scope > caption')?.textContent ?? '').trim() === 'Provider capabilities' ||
      (t.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim() === 'Provider capabilities');
    const target = [...table.querySelectorAll('[role=switch], input[type=checkbox]')].find(s =>
      (s.getAttribute('aria-label') || (s.id && document.querySelector('label[for="' + s.id + '"]')?.textContent) || s.closest('label')?.textContent || '').trim() === arguments[0]);
    if (!target) return false;
    target.scrollIntoView({ block: 'center' });
    target.focus();
    target.click();
    return true;`, [label]);
  assert.equal(clicked, true, label);
}

await journey('capabilities', async (driver, restart, f) => {
  const json = await record(f);
  const before = await table(driver);
  compare(before, json);

  // AT-61, OU-SRC-004: each adapter starts in its declared default. Unofficial means off.
  for (const provider of json.providers) {
    for (const adapter of provider.adapters.filter(a => a.level !== 'local_log')) {
      const control = adapterSwitch(before, json, provider.id, adapter.tool);
      assert.equal(control.checked, adapter.defaultEnabled, `${adapter.id} starts ${adapter.defaultEnabled ? 'on' : 'off'}`);
      if (adapter.level === 'unofficial') assert.equal(control.checked, false, `${adapter.id} is Unofficial and starts off`);
    }
  }

  // OU-FLEET-006: the user turns one adapter on and another off. Both choices survive a restart.
  const antigravity = json.providers.find(p => p.id === 'antigravity').adapters.find(a => a.signIn === 'provider_cli');
  const codex = json.providers.find(p => p.id === 'codex').adapters.find(a => a.level !== 'local_log');
  await toggle(driver, 'Use ' + antigravity.tool);
  await toggle(driver, 'Use ' + codex.tool);
  await waitFor(async () => {
    const view = await driver.execute(READ_TABLE);
    return adapterSwitch(view, json, 'antigravity', antigravity.tool).checked === !antigravity.defaultEnabled
      && adapterSwitch(view, json, 'codex', codex.tool).checked === !codex.defaultEnabled;
  }, 'both switches change');
  const again = await table(await restart());
  compare(again, json);
  assert.equal(adapterSwitch(again, json, 'antigravity', antigravity.tool).checked, !antigravity.defaultEnabled, 'Antigravity choice survives restart');
  assert.equal(adapterSwitch(again, json, 'codex', codex.tool).checked, !codex.defaultEnabled, 'Codex choice survives restart');

  // One record: the switches change what runs, never what the record says.
  assert.deepEqual(await record(f), json, 'the capability record does not change with a user choice');
}, prepare);
