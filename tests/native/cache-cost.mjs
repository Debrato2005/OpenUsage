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
const days = ['2026-12-17', '2026-12-18'];
const usage = (d, since = days[0]) => read(d, 'load_local_usage', { since, until: days[1], period: 'day' });
const prepare = (tool, rows) => async f => {
  const home = f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  for (const [i, [input, reads, writes]] of rows.entries()) {
    const date = days[i];
    const id = '22222222-bbbb-4bbb-8bbb-22222222222' + i;
    if (tool === 'codex') {
      const dir = join(home, '.codex/sessions', date.replaceAll('-', '/'));
      await mkdir(dir, { recursive: true });
      const records = codex.trim().replaceAll('2026-11-05', date).split('\n').map(JSON.parse);
      records[0].payload.id = id;
      const counts = { input_tokens: input, cached_input_tokens: reads, output_tokens: 6,
        reasoning_output_tokens: 2, total_tokens: (input ?? 10) + 6 };
      Object.assign(records[2].payload.info, { total_token_usage: counts, last_token_usage: counts });
      await writeFile(join(dir, 'rollout-' + date + 'T12-00-00-' + id + '.jsonl'), records.map(r => JSON.stringify(r)).join('\n') + '\n');
    } else {
      const dir = join(home, '.claude/projects/-home-dev-alpha');
      await mkdir(dir, { recursive: true });
      const record = JSON.parse(claude.split('\n')[0]);
      Object.assign(record, { timestamp: date + 'T12:00:00.000Z', sessionId: id, uuid: id, requestId: 'req_' + i });
      record.message.id = 'msg_' + i;
      record.message.usage = { input_tokens: input, cache_read_input_tokens: reads,
        cache_creation_input_tokens: writes, output_tokens: 6 };
      await writeFile(join(dir, id + '.jsonl'), JSON.stringify(record) + '\n');
    }
  }
};
async function scanned(d) {
  await waitFor(async () => {
    const { scan } = await read(d, 'load_local_logs');
    assert.notEqual(scan.state, 'failed');
    return scan.state === 'idle' && !!scan.lastScanAtUtc;
  }, 'private log scan', 30000);
}
async function visible(d, section) {
  await d.navigate('overview');
  await d.openScene('parts', 'Waffle');
  const selector = '[data-usage-breakdown="' + section + '"]';
  await waitFor(() => d.execute('return !!document.querySelector(arguments[0])?.getClientRects().length', [selector]),
    'visible ' + section + ' breakdown', 5000);
  return d.execute('return document.querySelector(arguments[0]).innerText', [selector]);
}

// AT-144. Two different days exercise date selection as well as weighted aggregation.
for (const [tool, rows, uncached, writes] of [
  ['codex', [[10, 9], [90, 9]], '82', '0'],
  ['claude', [[0, 9, 1], [78, 9, 3]], '78', '4'],
]) {
  await journey('weighted-' + tool, async d => {
    await scanned(d);
    const { tools } = await usage(d);
    assert.equal(tools.length, 1);
    const t = tools[0];
    assert.deepEqual([t.tool, t.inputTokens, t.cacheReadTokens, t.cacheWriteTokens, t.outputTokens, t.totalTokens],
      [tool, uncached, '18', writes, '12', '112']);
    assert.equal(t.reasoningTokens, tool === 'codex' ? '4' : null);
    assert.equal(t.inputCacheHitPercent, '18');
    assert.equal((await usage(d, days[1])).tools[0].inputCacheHitPercent, '10');
    const text = await visible(d, 'cache');
    assert.match(text, /input cache hit rate\s+18%/i);
    assert.doesNotMatch(text, /request hit rate/i);
    for (const [label, count] of [['Uncached input', uncached], ['Cache reads?', 18], ['Cache writes?', writes],
      ['Output', 12], ...(tool === 'codex' ? [['Reasoning', 4]] : [])]) {
      assert.match(text, new RegExp(label + '\\s+' + count + '\\b', 'i'));
    }
  }, prepare(tool, rows));
}

for (const [name, input, reads, reason] of [
  ['measured-zero', 10, 0, null], ['zero-input', 0, 0, /no input|zero input/i],
  ['missing-input', undefined, 3, /input.*(missing|unavailable|unknown)/i],
  ['missing-reads', 10, undefined, /reads?.*(missing|unavailable|unknown)/i],
  ['excess-reads', 10, 11, /reads?.*(greater|exceed|more than)/i],
]) {
  await journey(name, async d => {
    await scanned(d);
    const [t] = (await usage(d)).tools;
    assert.equal(t?.totalTokens, String((input ?? 10) + 6), 'retain reported total');
    if (input === undefined || reads > input) assert.equal(t.inputTokens, null);
    if (reads === undefined) assert.equal(t.cacheReadTokens, null);
    assert.equal(t.inputCacheHitPercent, reason ? null : '0');
    const text = await visible(d, 'cache');
    assert.match(text, /input cache hit rate/i);
    if (reason) {
      assert.doesNotMatch(text, /\d\s*%/);
      assert.match(text, reason);
    } else assert.match(text, /input cache hit rate\s+0%/i);
  }, prepare('codex', [[input, reads]]));
}

// Native-only source boundary. Feed raw observations to production normalization,
// persistence and pricing. No precomputed rates, costs or view models enter setup.
const observation = { tool: 'codex', model: 'fixture-model', date: days[1], input: '10', reads: '3',
  writes: '0', output: '6', reasoning: '2', total: '16', inputIncludesReads: true,
  inputIncludesWrites: true, outputIncludesReasoning: true, scope: 'session' };
for (const [name, changes, reason] of [
  ['unknown-overlap', { inputIncludesReads: null }, /overlap/i],
  ['different-scopes', { readScope: 'account' }, /scope/i],
]) {
  await journey(name, async (d, restart) => {
    await step(d, 'usageEvidence', { observations: [{ ...observation, ...changes }] });
    d = await restart();
    const [t] = (await usage(d)).tools;
    assert.deepEqual([t.totalTokens, t.inputTokens, t.inputCacheHitPercent], ['16', null, null]);
    const text = await visible(d, 'cache');
    assert.match(text, reason);
    assert.doesNotMatch(text, /\d\s*%/);
  });
}

// AT-145, SC-050. Synthetic bundled rates in micros per million tokens.
// One tool, same model, independent channels. No local override or FX conversion.
const money = (currency, micros) => ({ currency, micros });
const price = (date, component, micros, currency = 'USD') =>
  ({ model: observation.model, date, component, ...money(currency, micros) });
const event = (channel, date = days[1], extra = {}) => ({ ...observation, channel, date,
  input: '1000000', reads: '250000', output: '100000', reasoning: '0', total: '1100000', ...extra });
await journey('effective-prices', async (d, restart) => {
  await step(d, 'usageEvidence', {
    observations: [event('direct', days[0], { scannerEstimate: money('USD', '8123456') }),
      event('direct'), event('subscription'), event('bedrock'), event('vertex'), event(null)],
    prices: [price(days[0], 'input', '2000000'), price(days[1], 'input', '4000000'),
      price(days[0], 'read', '1000000'), price(days[0], 'output', '5000000', 'EUR')],
    subscriptionPrice: money('USD', '20000000'), reportedBalance: money('USD', '7000000'),
    meteredUsage: money('USD', '9000000'),
  });
  d = await restart();
  const { cost } = await usage(d);
  assert.deepEqual([cost.subscriptionPrice, cost.reportedBalance, cost.meteredUsage],
    ['20000000', '7000000', '9000000'].map(n => money('USD', n)));
  assert.equal(cost.combinedMicros, null);
  assert.deepEqual(cost.scannerEstimates, [money('USD', '8123456')]);
  assert.deepEqual(cost.channels.map(c => c.channel).sort(), ['direct', 'subscription', 'bedrock', 'vertex', null].sort());
  for (const c of cost.channels) {
    const direct = c.channel === 'direct';
    assert.deepEqual(c.equivalentApi.map(x => [x.currency, x.micros]).sort(),
      [['EUR', direct ? '1000000' : '500000'], ['USD', direct ? '5000000' : '3250000']]);
    assert.deepEqual(c.estimatedCacheSavings, money('USD', direct ? '1000000' : '750000'));
  }
  const today = (await usage(d, days[1])).cost.channels.find(c => c.channel === 'direct');
  assert.equal(today.equivalentApi.find(x => x.currency === 'USD').micros, '3250000');
  const text = await visible(d, 'cost');
  for (const label of [/subscription price\s+USD 20\b/i, /balance\s+USD 7\b/i, /metered usage\s+USD 9\b/i,
    /equivalent API value/i, /direct/i, /bedrock/i, /vertex/i, /unknown|unattributed/i,
    /EUR 1\b/, /USD 5\b/, /estimated cache savings/i]) assert.match(text, label);
  assert.doesNotMatch(text, /paid|saved on (a )?subscription/i);
});

await journey('partial-price', async (d, restart) => {
  await step(d, 'usageEvidence', { observations: [event('direct')], prices: [
    price(days[0], 'input', '2000000'), price(days[0], 'output', '5000000')] });
  d = await restart();
  const [c] = (await usage(d)).cost.channels;
  assert.deepEqual(c.equivalentApi, [money('USD', '2000000')]);
  assert.deepEqual([c.pricedTokens, c.unpricedTokens, c.estimatedCacheSavings], ['850000', '250000', null]);
  const text = (await visible(d, 'cost')).replaceAll(',', '');
  assert.match(text, /partial/i);
  assert.match(text, /\bpriced\s+850000\b/i);
  assert.match(text, /unpriced\s+250000\b/i);
  assert.match(text, /USD 2\b/);
  assert.doesNotMatch(text, /savings\s+(USD|\$|\d)/i);
});
