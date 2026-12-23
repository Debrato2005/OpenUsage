// AT-146 (approved scope). OU-RATE-001, SC-056 item 4, SC-059.
// Average tokens per minute = deduplicated saved tokens / minutes that the logs cover.
// Every rate below is worked out by hand from the synthetic log rows, never from the app.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { journey, read, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const pin = JSON.parse(await readFile('packaging/ccusage-build.json')).executables['x86_64-unknown-linux-gnu'];
assert.equal(createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'), pin.sha256);
const fixtures = 'crates/openusage-locallogs/tests/fixtures';
const codex = await readFile(join(fixtures, 'codex/sessions/2026/11/05/rollout-2026-11-05T12-00-00-22222222-bbbb-4bbb-8bbb-222222222222.jsonl'), 'utf8');
const claude = await readFile(join(fixtures, 'home/.claude/projects/-home-dev-alpha/11111111-aaaa-4aaa-8aaa-111111111111.jsonl'), 'utf8');
const SECTION = '[data-usage-breakdown="rate"]';

// A Codex row: `input` includes `reads`. The total is input + output.
async function codexDay(f, date, { input, reads, output }, time = '10:00:00') {
  const dir = join(f.environment.OPENUSAGE_NATIVE_LOG_HOME, '.codex/sessions', date.replaceAll('-', '/'));
  await mkdir(dir, { recursive: true });
  const id = '22222222-bbbb-4bbb-8bbb-2222' + date.replaceAll('-', '');
  const records = codex.trim().replaceAll('2026-11-05T12:00', date + 'T' + time.slice(0, 5)).replaceAll('2026-11-05', date).split('\n').map(JSON.parse);
  records[0].payload.id = id;
  const counts = { input_tokens: input, cached_input_tokens: reads, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output };
  Object.assign(records[2].payload.info, { total_token_usage: counts, last_token_usage: counts });
  await writeFile(join(dir, `rollout-${date}T${time.replaceAll(':', '-')}-${id}.jsonl`), records.map(r => JSON.stringify(r)).join('\n') + '\n');
}
// A Claude row: input, reads, writes and output are separate counts. `copies` repeats the same message in more session files.
async function claudeDay(f, date, { input, reads, writes, output }, copies = 1) {
  const dir = join(f.environment.OPENUSAGE_NATIVE_LOG_HOME, '.claude/projects/-home-dev-alpha');
  await mkdir(dir, { recursive: true });
  const record = JSON.parse(claude.split('\n')[0]);
  Object.assign(record, { timestamp: date + 'T10:00:00.000Z', requestId: 'req_' + date });
  record.message.id = 'msg_' + date;
  record.message.usage = { input_tokens: input, cache_read_input_tokens: reads, cache_creation_input_tokens: writes, output_tokens: output };
  for (let i = 0; i < copies; i++) {
    const id = `3333333${i}-cccc-4ccc-8ccc-3333${date.replaceAll('-', '')}`;
    await writeFile(join(dir, id + '.jsonl'), JSON.stringify({ ...record, sessionId: id, uuid: id }) + '\n');
  }
}
const logs = write => async f => {
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  await mkdir(f.environment.OPENUSAGE_NATIVE_LOG_HOME, { mode: 0o700 });
  await write(f);
};

async function scanned(d) {
  await waitFor(async () => {
    const { scan } = await read(d, 'load_local_logs');
    assert.notEqual(scan.state, 'failed');
    return scan.state === 'idle' && !!scan.lastScanAtUtc;
  }, 'private log scan', 30000);
}
const label = date => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
async function show(d, from, to, tool = 'All tools') {
  await d.navigate('overview');
  await d.openScene('parts', 'Waffle');
  const summary = '.deck-dates summary';
  await waitFor(() => d.execute('return !!document.querySelector(arguments[0])?.getClientRects().length', [summary]), 'Dates control');
  await d.click(summary);
  for (const [index, value] of [from, to].entries()) {
    await d.execute('const input=document.querySelectorAll(".deck-dates[open] input")[arguments[0]];' +
      'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,arguments[1]);' +
      'input.dispatchEvent(new Event("input",{bubbles:true}));return true;', [index, value]);
  }
  await d.click('.deck-dates button[type=submit]');
  const range = from === to ? label(from) : label(from) + ' – ' + label(to);
  await waitFor(() => d.execute('const chip=document.querySelector("[data-range-chip]");' +
    'return !!chip?.getClientRects().length && chip.getAttribute("aria-label")===arguments[0]', ['Remove ' + range]), range);
  if (tool === null) return;
  await waitFor(() => d.execute(`const button=[...document.querySelectorAll('[aria-label="Token types for"] button, [aria-label="Token types for"] [role=radio]')]
    .find(n => n.textContent.trim() === arguments[0]); if (!button) return false; button.click(); return true;`, [tool]), 'Token types for ' + tool);
}
const section = d => d.execute('const node=document.querySelector(arguments[0]);return node?.getClientRects().length ? node.innerText : "";', [SECTION]);
const number = value => value.replace('.', '\\.') + (value.includes('.') ? '' : '(?:\\.0)?');
const UNIT = '\\s*(?:tokens?\\s*(?:\\/|per)\\s*min(?:ute)?)';
// The visible average with its interval and coverage. Waits, because the page reads after the range changes.
async function average(d, perMinute, covered, days) {
  let text = '';
  const rate = new RegExp('(?<![\\d.,<])' + number(perMinute) + UNIT, 'i');
  const coverage = new RegExp(`\\b${covered}\\s+of\\s+${days}\\s+days?\\b`, 'i');
  await waitFor(async () => rate.test(text = await section(d)) && coverage.test(text), `${perMinute} tokens per minute, ${covered} of ${days} days`, 8000)
    .catch(error => { throw new Error(`${error.message}. The page shows: ${text || 'no rate'}`); });
  assert.match(text, /average/i);
  assert.doesNotMatch(text, /\b(?:live|now|current|speed)\b/i, 'a saved average is not a live rate');
  assert.doesNotMatch(text, /%/, 'a token rate is not a share of a quota');
  return text;
}
// After a rate for `days` days, the new dates have no evidence: no number and no covered day.
async function noRate(d, days) {
  await waitFor(async () => !new RegExp(`\\d\\s+of\\s+${days}\\s+days`, 'i').test(await section(d))
    && await d.execute('return document.querySelector("[data-overview]")?.getAttribute("aria-busy") !== "true";'), 'the new dates');
  const text = await section(d);
  assert.doesNotMatch(text, new RegExp('\\d' + UNIT, 'i'), 'no evidence is not a rate of zero');
  assert.doesNotMatch(text, /[1-9]\d*\s+of\s+\d+\s+days?/i, 'a day without evidence is not covered');
}
function parts(text, expected) {
  for (const [name, value] of Object.entries(expected)) {
    assert.match(text, new RegExp(name + '\\s+' + (value === null ? 'Not available' : number(value)) + '(?![\\d.])', 'i'), name);
  }
}
const CODEX = { input: 14400, reads: 10080, output: 2880 }; // 17,280 a day, 12 a minute.
const CLAUDE = { input: 2880, reads: 11520, writes: 1440, output: 1440 }; // 17,280 a day, 12 a minute.

// Two whole days are 2,880 minutes. Both tools have saved evidence for both days. A repeated message counts once.
await journey('two-tools', async d => {
  await scanned(d);
  await show(d, '2026-12-17', '2026-12-18');
  // (17,280 + 17,280 + 12,960 + 4,320) / 2,880.
  const text = await average(d, '18', 2, 2);
  assert.match(text, /Dec 17/);
  assert.match(text, /Dec 18/);
  parts(text, { 'Uncached input': '4', 'Cache reads?': '11', 'Cache writes?': '0.5', Output: '2.5' });
  await show(d, '2026-12-17', '2026-12-18', 'Claude Code');
  parts(await average(d, '6', 2, 2), { 'Uncached input': '1', 'Cache reads?': '4', 'Cache writes?': '0.5', Output: '0.5' });
  await show(d, '2026-12-17', '2026-12-18', 'Codex');
  await average(d, '12', 2, 2);
  await show(d, '2026-12-17', '2026-12-17');
  await average(d, '21', 1, 1); // (17,280 + 12,960) / 1,440.
}, logs(async f => {
  await codexDay(f, '2026-12-17', CODEX);
  await codexDay(f, '2026-12-18', CODEX);
  await claudeDay(f, '2026-12-17', { input: 2160, reads: 8640, writes: 1080, output: 1080 }, 3);
  await claudeDay(f, '2026-12-18', { input: 720, reads: 2880, writes: 360, output: 360 });
}));

// A day without saved evidence between two saved days. Its minutes pass, but it is never covered or a rate of zero.
await journey('missing-day', async d => {
  await scanned(d);
  await show(d, '2026-12-16', '2026-12-18');
  await average(d, '8', 2, 3); // 34,560 / 4,320.
  await show(d, '2026-12-16', '2026-12-18', 'Codex');
  await average(d, '8', 2, 3);
  await show(d, '2026-12-17', '2026-12-17', null);
  await noRate(d, 3);
}, logs(async f => {
  await codexDay(f, '2026-12-16', CODEX);
  await codexDay(f, '2026-12-18', CODEX);
}));

// A day before the first saved log is no evidence. It adds no minutes and never shows as zero.
await journey('first-evidence', async d => {
  await scanned(d);
  await show(d, '2026-12-15', '2026-12-18', 'Codex');
  await average(d, '12', 2, 4);
  // Claude Code starts one day later. The sum of the two own averages, 24, would mix two intervals.
  await show(d, '2026-12-15', '2026-12-18');
  await average(d, '18', 1, 4);
  await show(d, '2026-12-15', '2026-12-18', 'Claude Code');
  await average(d, '12', 1, 4);
  await show(d, '2026-12-14', '2026-12-15', null);
  await noRate(d, 4);
}, logs(async f => {
  await codexDay(f, '2026-12-17', CODEX);
  await codexDay(f, '2026-12-18', CODEX);
  await claudeDay(f, '2026-12-18', CLAUDE);
}));

// Today has only the minutes up to the last finished scan. Time that passes without a scan is not covered.
await journey('partial-day', async (d, restart, f) => {
  await scanned(d);
  await show(d, '2026-12-18', '2026-12-18');
  await average(d, '24', 1, 1); // 17,280 / 720.
  await step(d, 'advance', { ms: 6 * 3600000 });
  await read(d, 'scan_local_logs');
  await waitFor(async () => (await read(d, 'load_local_logs')).scan.lastScanAtUtc?.startsWith('2026-12-18T18:'), 'a second scan at 18:00', 30000);
  f.clock = '2026-12-18T21:00:00Z';
  f.environment.OPENUSAGE_NATIVE_CCUSAGE = join(f.root, 'no-scanner');
  d = await restart();
  await show(d, '2026-12-18', '2026-12-18');
  await average(d, '16', 1, 1); // 17,280 / 1,080. By the time of day it would be 13.7.
}, logs(async f => {
  f.clock = '2026-12-18T12:00:00Z';
  await codexDay(f, '2026-12-18', CODEX);
}));

// 1 November 2026 has 25 hours in New York: 18,000 / 1,500. The later day only fills the default period of Overview.
await journey('long-day', async d => {
  await scanned(d);
  await show(d, '2026-11-01', '2026-11-01');
  await average(d, '12', 1, 1);
}, logs(async f => {
  f.timeZone = 'America/New_York';
  await codexDay(f, '2026-11-01', { input: 15000, reads: 0, output: 3000 }, '17:00:00');
  await codexDay(f, '2026-12-17', CODEX, '17:00:00');
}));

// A missing part stays missing beside a measured total. A tiny rate is not zero.
await journey('missing-cache', async d => {
  await scanned(d);
  await show(d, '2026-12-17', '2026-12-17');
  parts(await average(d, '12', 1, 1), { 'Uncached input': null, 'Cache reads?': null, Output: '2' });
  await show(d, '2026-12-18', '2026-12-18');
  await waitFor(async () => new RegExp('<\\s*0\\.1' + UNIT, 'i').test(await section(d)), 'less than 0.1 tokens per minute');
}, logs(async f => {
  await codexDay(f, '2026-12-17', { input: 14400, reads: undefined, output: 2880 });
  await codexDay(f, '2026-12-18', { input: 10, reads: 0, output: 6 });
}));
