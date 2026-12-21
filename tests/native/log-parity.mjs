import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, copyFile, cp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { journey, read, step } from './slice-fixture.mjs';
import { loginVerifierDigest, runLoginVerifier } from './login-verifier.mjs';
import { waitFor } from './webdriver.mjs';

const fixtures = 'crates/openusage-locallogs/tests/fixtures';
const scanner = process.env.OPENUSAGE_NATIVE_CCUSAGE;
const pin = JSON.parse(await readFile('packaging/ccusage-build.json')).executables['x86_64-unknown-linux-gnu'];
assert.equal(createHash('sha256').update(await readFile(scanner)).digest('hex'), pin.sha256);
const parent = '22222222-bbbb-4bbb-8bbb-222222222222';
const child = '33333333-bbbb-4bbb-8bbb-333333333333';
const original = await readFile(join(fixtures, 'codex/sessions/2026/11/05/rollout-2026-11-05T12-00-00-' + parent + '.jsonl'), 'utf8');
const home = f => join(f.root, 'logs');
const codex = f => join(home(f), '.codex');
const prepare = build => async f => {
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = home(f);
  await mkdir(home(f), { mode: 0o700 });
  await build(f);
};
async function log(f, rows, id = parent, folder = 'sessions') {
  const dir = join(codex(f), folder, recent.replaceAll('-', '/'));
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'rollout-' + recent + 'T12-00-00-' + id + '.jsonl');
  await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  return file;
}
// The slice fixture boots on December 19 UTC. Settings must use the same clock.
const recent = '2026-12-18';
const records = () => original.trim().replaceAll('2026-11-05', recent).split('\n').map(JSON.parse);
async function scanned(d) {
  await waitFor(async () => {
    const { scan } = await read(d, 'load_local_logs');
    return scan.state === 'failed' || (scan.state === 'idle' && !!scan.lastScanAtUtc);
  }, 'scan completed', 30000);
}
const usage = (d, date = recent) => read(d, 'load_local_usage', { since: date, until: date, period: 'day' });

// AT-114. Read a private SQLCipher snapshot independently of renderer aggregation.
await journey('daily-parity', async (d, restart, f) => {
  await scanned(d);
  const db = join(f.root, 'snapshot.db');
  await copyFile(f.database, db);
  try { await copyFile(f.database + '-wal', db + '-wal'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const report = JSON.parse(await runLoginVerifier(process.env.OPENUSAGE_LOGIN_VERIFIER, loginVerifierDigest(),
    ['database', db, join(dirname(f.database), 'database-key.file.v1'), '--profile-state'],
    { input: '{}', env: f.environment, timeout: 30000 }));
  assert.equal(report.verified, true);
  const tables = report.state.tables;
  assert.deepEqual(tables.log_sources.map(s => s.time_zone), ['UTC', 'UTC']);
  const saved = tables.local_usage_days.map(r => [r.local_date, r.tool, r.model, r.input_tokens, r.output_tokens,
    r.cache_write_tokens, r.cache_read_tokens, r.total_tokens, r.estimated_value_usd_micros]);
  const { daily } = JSON.parse(await readFile(join(fixtures, 'ccusage-20.0.48-daily-by-agent.json')));
  const expected = daily.flatMap(day => day.agents.flatMap(a => a.modelBreakdowns.map(m => {
    const counts = [m.inputTokens, m.outputTokens, m.cacheCreationTokens, m.cacheReadTokens];
    return [day.period, a.agent, m.modelName, ...counts.map(String), String(counts.reduce((x,y) => x+y)),
      m.missingPricing ? null : String(Math.round(m.cost * 1e6))];
  })));
  assert.deepEqual(saved.sort(), expected.sort());
  const sessions = (await usage(d, '2026-11-05')).sessions.filter(s => s.tool === 'codex');
  assert.deepEqual(sessions.map(s => [s.totalTokens, s.reasoningTokens]), [['4600', '200']]);
}, prepare(async f => {
  await cp(join(fixtures, 'home/.claude'), join(home(f), '.claude'), { recursive: true });
  await cp(join(fixtures, 'codex'), codex(f), { recursive: true });
}));

// AT-65. Each transformation preserves the single billed event in the recorded daily report.
for (const kind of ['copy', 'fork', 'replay', 'compaction']) {
  await journey(kind, async d => {
    await scanned(d);
    const view = await usage(d);
    assert.deepEqual(view.models.map(m => [m.tool, m.model, m.totalTokens, m.estimatedValueUsdMicros]),
      [['codex', 'gpt-5-codex', '4600', '9875']]);
  }, prepare(async f => {
    const rows = records();
    if (kind === 'copy' || kind === 'fork') {
      await log(f, rows);
      if (kind === 'fork') Object.assign(rows[0].payload, { id: child, forked_from_id: parent });
      await log(f, rows, child);
    } else {
      if (kind === 'compaction') rows.push({ timestamp: rows[2].timestamp, type: 'compacted', payload: { message: 'Summary' } });
      rows.push(rows[2]);
      await log(f, rows);
    }
  }));
}

async function tools(d, mark) {
  await d.navigate('settings', 'tools');
  await waitFor(async () => (await d.execute('return document.body.innerText')).includes(mark), mark, 5000);
  return d.execute('return document.body.innerText');
}
for (const kind of ['archived', 'unreadable']) {
  await journey(kind, async d => {
    await scanned(d);
    await tools(d, 'Codex');
    await waitFor(async () => d.execute(`
      const entry = document.querySelector('#local-log-codex')?.closest('.tool-list > div');
      return !!entry?.getClientRects().length && /\\bIncomplete\\b/.test(entry.innerText);
    `), 'Codex marked Incomplete', 5000);
  }, prepare(async f => {
    await log(f, records());
    const rows = records();
    rows[0].payload.id = child;
    const file = await log(f, rows, child, kind === 'archived' ? 'archived_sessions' : 'sessions');
    if (kind === 'unreadable') await chmod(file, 0);
    else {
      // The pinned scanner reads plain archived_sessions files successfully.
      await writeFile(file + '.gz', gzipSync(await readFile(file)));
      await rm(file);
    }
  }));
}

await journey('folder-change', async (d, restart, f) => {
  await scanned(d);
  assert.equal((await usage(d)).tools[0].totalTokens, '4600');
  assert.match(await tools(d, 'Tokens · Last 30 days'), /4[,. ]?600|4[.]6\s*k/i);
  await rename(codex(f), join(f.root, 'saved'));
  await cp(join(f.root, 'saved'), join(f.root, 'other'), { recursive: true });
  await symlink(join(f.root, 'other'), codex(f));
  const next = await restart();
  await scanned(next);
  const text = await tools(next, 'Folder changed');
  assert.doesNotMatch(text, /4[,. ]?600|4[.]6\s*k/i);
}, prepare(f => log(f, records())));

// Native-test contract. setup injects synthetic official readings at the adapter boundary.
// settle exposes the production combined account view and saved log allocation. It must
// never group accounts or allocate tokens inside the test adapter. IDs stay fixture-only.
const id = n => '50000000-0000-4000-8000-' + String(n).padStart(12, '0');
const email = 'shared@example.invalid';
function account(n, verifiedAccountId, provider = 'openai') {
  return { id: id(n), label: 'Ledger ' + n, provider, plan: 'Pro', durationMs: 1000, usedPercent: 30,
    source: 'adapter-' + n, email, verifiedAccountId, activityTokens: '271' };
}
const setup = (d, accounts) => step(d, 'setup', { intervalMs: 60000, accounts });

const openAIReadings = () => [
  account(1, 'alpha'), account(2, 'alpha'), { ...account(4, 'beta'), activityTokens: '113' },
];

await journey('verified-once', async d => {
  await setup(d, openAIReadings());
  const { verifiedActivityTokens } = await step(d, 'settle');
  assert.equal(verifiedActivityTokens, '384', 'AT-07 combined verified provider activity');
});

await journey('two-sources', async d => {
  await setup(d, [...openAIReadings(), account(3, 'alpha', 'other')]);
  const { combinedAccounts } = await step(d, 'settle');
  assert.ok(Array.isArray(combinedAccounts), 'AT-63 combined accounts missing');
  assert.deepEqual(combinedAccounts.map(a => [a.provider, a.sources.slice().sort()]).sort(),
    [['openai', ['adapter-1', 'adapter-2']], ['openai', ['adapter-4']], ['other', ['adapter-3']]]);
});

for (const [name, ids] of [['distinct', ['alpha', 'beta']], ['provisional', [null, null]]]) {
  await journey('same-email-' + name, async d => {
    await setup(d, ids.map((key, i) => account(i + 1, key)));
    await d.navigate('overview');
    await d.openScene('left', 'Compare');
    await waitFor(async () => {
      const text = await d.execute('return document.body.innerText');
      return text.includes('Ledger 1') && text.includes('Ledger 2');
    }, 'both same-email accounts visible', 5000);
    await waitFor(async () => d.execute(`
      const rows = [...document.querySelectorAll('tr,[role="row"]')]
        .filter(row => row.getClientRects().length).map(row => row.innerText);
      const labels = ['Ledger 1', 'Ledger 2'];
      return labels.every((label, i) => rows.some(text =>
        text.includes(label) && !text.includes(labels[1 - i]) && text.includes('Duplicate?')));
    `), 'AT-64 visible Duplicate? mark on each account', 5000);
  });
}

// OQ-1. Equal timestamps and email, distinct counts. Neither an unknown ID, a missing
// ID nor a verified ID at another provider can borrow the matching OpenAI profile.
await journey('log-attribution', async d => {
  await setup(d, [account(1, 'alpha'), account(2, null), account(3, 'other-id', 'other')]);
  await scanned(d);
  await read(d, 'scan_local_logs');
  await scanned(d);
  const view = await usage(d);
  assert.deepEqual(view.tools.map(t => [t.tool, t.totalTokens]), [['codex', '19000']]);
  const { logAllocations } = await step(d, 'settle');
  assert.ok(Array.isArray(logAllocations), 'OQ-1 saved profile and Unattributed totals missing');
  assert.deepEqual(logAllocations.map(a => [a.tool, a.profileId, a.totalTokens]).sort(),
    [['codex', id(1), '4600'], ['codex', null, '14400']].sort());
}, prepare(async f => {
  for (const [i, key] of ['alpha', undefined, 'unknown', 'other-id'].entries()) {
    const rows = records();
    Object.assign(rows[0].payload, { id: id(i + 5), creator_account_id: key, email });
    const info = rows[2].payload.info;
    for (const counts of [info.total_token_usage, info.last_token_usage]) {
      counts.input_tokens += i * 100;
      counts.total_tokens += i * 100;
    }
    await log(f, rows, rows[0].payload.id);
  }
}));
