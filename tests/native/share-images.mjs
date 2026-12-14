import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

// Share images from saved synthetic local totals: a preview, an explicit save as PNG and SVG,
// no private field in either file, and missing days kept distinct (AT-82, OU-SHARE-001 to OU-SHARE-010).
for (const name of ['OPENUSAGE_NATIVE_BINARY', 'OPENUSAGE_NATIVE_EVIDENCE']) assert.ok(process.env[name], name);
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const ccusage = join(repository, 'desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu');
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const evidence = {
  requirement: 'NATIVE-SHARE-IMAGES-001', result: 'failed', startedAt: new Date().toISOString(),
  scope: 'Actual Linux Tauri desktop build, a private SQLCipher 4 key file workspace, synthetic Claude Code and Codex logs in a private home, and the real pinned ccusage 20.0.48. No network check, no real logs and no account.',
  expectedResult: ['Share shows a preview and saves nothing before an explicit save.', 'The PNG is a PNG at twice the image size.', 'Only the receipt shows the exact total. All three portraits omit private labels and require their own preview.'],
  steps: [], files: [],
};
let fixture, driver;
const call = async (command, args) => { const response = await driver.invoke(command, args); assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`); return response.value; };
async function key(value) {
  await driver.request('POST', `/session/${driver.session}/actions`, { actions: [{ type: 'key', id: 'share-keyboard', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }] });
  await driver.request('DELETE', `/session/${driver.session}/actions`);
}
async function activate(selector, value = '\uE007') {
  await waitFor(() => driver.execute('const n=document.querySelector(arguments[0]);return Boolean(n&&!n.disabled&&n.getClientRects().length);', [selector]), `available ${selector}`);
  assert.equal(await driver.execute('const n=document.querySelector(arguments[0]);n.scrollIntoView({block:"nearest"});n.focus({preventScroll:true});return document.activeElement===n;', [selector]), true);
  await key(value);
}
const shareDir = () => join(fixture.dirs.downloads, 'OpenUsage');
async function saved() { try { return (await readdir(shareDir())).sort(); } catch (error) { if (error.code !== 'ENOENT') throw error; return []; } }

try {
  await mkdir(output, { recursive: true, mode: 0o700 });
  evidence.applicationSha256 = await hash(application);
  fixture = await createFixture('share-images');
  const logs = join(fixture.root, 'logs-home');
  const fixtures = join(repository, 'crates/openusage-locallogs/tests/fixtures');
  await cp(join(fixtures, 'home', '.claude'), join(logs, '.claude'), { recursive: true });
  // Codex samples are tracked without a leading dot; copy them into the private
  // test home instead of relying on ignored files in the source checkout.
  await cp(join(fixtures, 'codex'), join(logs, '.codex'), { recursive: true, force: false, errorOnExist: true });
  const shifted = offset => { const d = new Date(); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); };
  const [older, newer, codexDate] = [shifted(2), shifted(1), shifted(40)];
  const claudeLogs = join(logs, '.claude/projects/-home-dev-alpha');
  for (const name of readdirSync(claudeLogs)) {
    const path = join(claudeLogs, name);
    await writeFile(path, (await readFile(path, 'utf8')).replace(/2026-11-0([45])T/g, (_, day) => `${day === '4' ? older : newer}T`), { mode: 0o600 });
  }
  const events = [{ date: older, tokens: 12_500 }, { date: newer, tokens: 2450 }, { date: codexDate, tokens: 4600 }];
  for (const [index, offset] of [6, 7, 29, 30].entries()) {
    const date = shifted(offset), tokens = (index + 2) * 10;
    const sessionId = `77777777-7777-4777-8777-${String(index).padStart(12, '0')}`;
    await writeFile(join(claudeLogs, `${sessionId}.jsonl`), JSON.stringify({ timestamp: `${date}T12:00:00.000Z`, sessionId,
      message: { role: 'assistant', id: `msg_share_${index}`, model: 'totally-unknown-model-x', usage: { input_tokens: tokens, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
      requestId: `req_share_${index}`, version: '2.0.0' }) + '\n', { mode: 0o600 });
    events.push({ date, tokens });
  }
  const codexOriginal = join(logs, '.codex/sessions/2026/11/05/rollout-2026-11-05T12-00-00-22222222-bbbb-4bbb-8bbb-222222222222.jsonl');
  await writeFile(codexOriginal, (await readFile(codexOriginal, 'utf8')).replaceAll('2026-11-05T', `${codexDate}T`), { mode: 0o600 });
  const codexFolder = join(logs, '.codex/sessions', ...codexDate.split('-'));
  await mkdir(codexFolder, { recursive: true, mode: 0o700 });
  await rename(codexOriginal, join(codexFolder, `rollout-${codexDate}T12-00-00-22222222-bbbb-4bbb-8bbb-222222222222.jsonl`));
  Object.assign(fixture.environment, { HOME: logs, OPENUSAGE_NATIVE_LOG_HOME: logs, OPENUSAGE_NATIVE_CCUSAGE: ccusage, TZ: 'UTC' });

  driver = new NativeDriver(application, fixture.environment, join(output, 'driver.log')); await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready share workspace');
  await waitFor(async () => (await call('load_local_logs')).scan.lastScanAtUtc !== null, 'the first local log scan', 90000);
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-share-open]"));'), 'Share on Overview', 30000);
  evidence.steps.push('The app scanned the synthetic Claude Code logs, and Overview showed Share.');

  assert.equal((await call('bootstrap')).activeProfiles, 0);
  for (const location of ['overview', 'settings']) {
    if (location === 'settings') await driver.navigate('settings', 'tools');
    const selector = `[data-workspace-view="${location}"] [data-scan-logs]`;
    const before = (await call('load_local_logs')).scan.lastScanAtUtc;
    await activate(selector);
    await waitFor(async () => {
      const { scan } = await call('load_local_logs');
      return scan.state === 'idle' && scan.lastScanAtUtc !== before;
    }, `manual scan from ${location}`, 60000);
    await waitFor(() => driver.execute('return document.querySelector(arguments[0])?.textContent === "Scanned";', [selector]), 'scan feedback');
    await driver.screenshot(join(output, `scan-${location}.png`));
  }
  await driver.navigate('overview');
  evidence.steps.push('Overview and Settings scanned enabled logs without an account.');
  await waitFor(() => driver.execute(`const labels = [...document.querySelectorAll('#workspace-tools button')].map(b => b.textContent.trim());
    return labels.filter(label => label === 'Share Story').length === 1 && !labels.includes('Story') && !labels.includes('Share');`), 'single Share Story action');
  await activate('#workspace-tools [data-share-open]');
  await waitFor(() => driver.execute('return Boolean(document.querySelector("[data-share-portrait] img"));'), 'Share Story opens the portrait directly');
  await activate('[data-share-period] button:nth-child(3)');
  await waitFor(() => driver.execute(`const img=document.querySelector('[data-share-portrait] img');
    return img?.complete && img.naturalWidth===540 &&
      document.querySelector('[data-share-style] [aria-pressed=true]')?.textContent.includes('Grid') &&
      document.querySelector('[data-share-period] [aria-pressed=true]')?.textContent.includes('30 days');`), 'Share Story lets you select a thirty-day Grid portrait');
  await key('\uE00C');
  await waitFor(() => driver.execute('return !document.querySelector("[data-share-dialog]") && document.activeElement.matches("[data-share-open]");'), 'Escape returns focus to Share Story');
  await activate('[data-share-open]');
  await waitFor(() => driver.execute(`const img=document.querySelector('[data-share-portrait] img');
    return img?.complete && img.naturalWidth===540 &&
      document.querySelector('[data-share-style] [aria-pressed=true]')?.textContent.includes('Grid') &&
      document.querySelector('[data-share-palette] [aria-pressed=true]')?.textContent.includes('Cool') &&
      document.querySelector('[data-share-period] [aria-pressed=true]')?.textContent.includes('365 days') &&
      document.querySelector('[data-share-customize]')?.getAttribute('aria-expanded')==='true';`), 'annual Cool Grid default');
  await driver.screenshot(join(output, 'share-default.png'));
  await activate('[data-share-dialog] [role=group][aria-label=Layout] button:first-child');
  await waitFor(() => driver.execute('const i=document.querySelector("[data-share-dialog] img");return Boolean(i&&i.complete&&i.naturalWidth===1200);'), 'the Wrapped preview');
  assert.deepEqual(await saved(), [], 'A preview saves nothing.');
  const annual = await call('load_share_image', { kind: 'wrapped', branding: true });
  assert.equal(annual.details.range, 'year');
  assert.equal(annual.details.totalTokens, '19690');
  const expected = range => {
    const end = annual.details.endDate, date = new Date(`${end}T00:00:00Z`);
    if (range === 'month') date.setUTCDate(1); else date.setUTCDate(date.getUTCDate() - (range === '7d' ? 6 : 29));
    const start = date.toISOString().slice(0, 10), included = events.filter(event => event.date >= start && event.date <= end);
    const savedDays = new Set(included.map(event => event.date)).size;
    return { start, end, tokens: savedDays ? String(included.reduce((sum, event) => sum + event.tokens, 0)) : null, savedDays,
      missingDays: (new Date(`${end}T00:00:00Z`) - date) / 86400_000 + 1 - savedDays };
  };
  for (const range of ['7d', '30d', 'month']) {
    const image = await call('load_share_image', { kind: 'wrapped', branding: false, range });
    const wanted = expected(range);
    assert.equal(image.details.range, range);
    assert.equal(image.details.startDate, wanted.start);
    assert.equal(image.details.endDate, wanted.end);
    assert.equal(image.details.totalTokens, wanted.tokens);
    assert.equal(image.details.savedDays, wanted.savedDays);
    assert.equal(image.details.missingDays, wanted.missingDays);
    assert.equal(image.details.activeDays, wanted.savedDays || null);
    assert.equal(image.details.estimateComplete, false);
    if (!wanted.savedDays) {
      assert.equal(image.details.estimatedValueUsdMicros, null);
      assert.ok(image.svg.includes('Not available') && !image.svg.includes('0 tokens'));
    }
    assert.equal(image.details.pricingBasis, 'Stored scanner estimates at public API prices');
    assert.ok(image.svg.includes('Estimated API value') && image.svg.includes(`${wanted.start} to ${wanted.end}`));
    assert.ok(image.svg.includes(`${wanted.missingDays} days without saved usage`));
    assert.ok(!image.svg.includes('OpenUsage') && !image.svg.includes('github.com/'));
  }
  await activate('[data-share-period] button:nth-child(2)');
  await waitFor(() => driver.execute('const s=document.querySelector("[data-share-period] button:nth-child(2)"), i=document.querySelector("[data-share-dialog] img");return s?.getAttribute("aria-pressed")==="true"&&Boolean(i&&i.complete&&i.naturalWidth===1200);'), 'the selected seven-day receipt');
  await driver.screenshot(join(output, 'share-receipt-7d.png'));
  await activate('[data-share-details] summary');
  await waitFor(() => driver.execute('return document.querySelector("[data-share-details]")?.open;'), 'the receipt details');
  await driver.execute('const n=document.querySelector("[data-share-dialog]");n.scrollTop=n.scrollHeight;return true;');
  await driver.screenshot(join(output, 'share-receipt-details.png'));
  evidence.steps.push('Seven-day, thirty-day, and current-month receipts retain exact selected totals, missing dates, stored estimates, and their source zone.');
  const saveButton = label => `[data-share-dialog] .share-actions button:nth-child(${label === 'png' ? 1 : 2})`;
  await activate(saveButton('png'));
  await waitFor(async () => (await saved()).some(name => name.endsWith('.png')), 'the saved PNG');
  await activate(saveButton('svg'));
  await waitFor(async () => (await saved()).some(name => name.endsWith('.svg')), 'the saved SVG');
  evidence.steps.push('Save PNG and Save SVG each wrote one file in Downloads/OpenUsage.');

  const names = await saved();
  assert.equal(names.length, 2);
  for (const name of names) assert.match(name, /^openusage-wrapped-[A-Za-z0-9_-]{16,64}\.(png|svg)$/);
  const pngName = names.find(n => n.endsWith('.png')), svgName = names.find(n => n.endsWith('.svg'));
  const png = await readFile(join(shareDir(), pngName));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2400, 1260]);
  const svg = await readFile(join(shareDir(), svgName), 'utf8');
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes(`${Number(expected('7d').tokens).toLocaleString('en-US')} tokens`), 'The exact selected-period total appears.');
  for (const secret of [logs, fixture.root, 'dev-alpha', '-home-dev', '/home/', 'synthetic share workspace']) assert.ok(!svg.includes(secret), `The SVG holds no ${secret}`);
  assert.ok(!png.includes(Buffer.from('dev-alpha')) && !png.includes(Buffer.from(fixture.root)));
  for (const name of names) evidence.files.push({ name, bytes: (await readFile(join(shareDir(), name))).length, sha256: await hash(join(shareDir(), name)) });
  evidence.steps.push('The PNG is 2400 by 1260 pixels. The SVG retains the seven-day total and no path or project name.');

  const portraitArgs = { kind: 'wrapped', layout: 'portrait', branding: true, range: '7d' };
  const legacy = await call('load_share_image', portraitArgs);
  const defaults = { palette: 'original', showTokens: true, showStreak: true };
  const styles = ['orbit', 'signal', 'grid'], previews = [];
  for (const style of styles) {
    const args = { ...portraitArgs, style };
    const image = await call('load_share_image', args);
    assert.deepEqual([image.width, image.height], [540, 960]);
    assert.match(image.previewFingerprint, /^[a-f0-9]{64}$/);
    assert.equal(image.details.totalTokens, expected('7d').tokens);
    assert.deepEqual(image.details, legacy.details);
    assert.deepEqual(image, await call('load_share_image', { ...args, ...defaults }));
    if (style === 'orbit') assert.deepEqual(image, legacy);
    for (const privateText of [logs, fixture.root, 'dev-alpha', 'totally-unknown-model-x', '/home/']) {
      assert.ok(!image.svg.includes(privateText) && !image.summary.includes(privateText) && !svg.includes(privateText));
    }
    for (const text of [image.details.totalTokens, Number(image.details.totalTokens).toLocaleString('en-US'), 'Estimated API value', '<title>']) {
      assert.ok(!image.svg.includes(text) && !image.summary.includes(text), 'Portrait and alt text omit exact receipt data.');
    }
    previews.push(image);
  }
  assert.equal(new Set(previews.map(p => p.svg)).size, styles.length);
  assert.equal(new Set(previews.map(p => p.previewFingerprint)).size, styles.length);
  const customArgs = { ...portraitArgs, style: 'grid', palette: 'warm', showTokens: false, showStreak: false };
  const custom = await call('load_share_image', customArgs);
  assert.deepEqual(custom.details, legacy.details);
  assert.doesNotMatch(custom.summary, /tokens|streak/i);
  assert.doesNotMatch(custom.svg, /tokens|streak|15K|2 days/i);
  assert.notEqual(custom.previewFingerprint, previews[2].previewFingerprint);
  for (const args of [
    ...['unknown', 'Orbit', '', null, 1, { grid: null }].map(style => ({ ...portraitArgs, style })),
    ...[{ palette: null }, { palette: 'Cool' }, { showTokens: null }, { showTokens: 1 }, { showStreak: 'false' }]
      .map(invalid => ({ ...portraitArgs, ...invalid })),
    ...['wrapped', 'fingerprint', 'heatmap', 'badge'].flatMap(kind =>
      [{ style: 'orbit' }, { palette: 'original' }, { showTokens: true }, { showStreak: false }]
        .map(option => ({ kind, branding: false, ...option }))),
    { kind: 'fingerprint', branding: false, layout: 'portrait', style: 'grid' },
  ]) {
    const rejected = { ok: false, error: 'invalid_arguments' };
    assert.deepEqual(await driver.invoke('load_share_image', args), rejected);
    assert.deepEqual(await driver.invoke('save_share_image', { ...args, format: 'svg', png: null }), rejected);
  }
  for (const args of [
    portraitArgs,
    { ...portraitArgs, previewFingerprint: '0'.repeat(64) },
    { ...portraitArgs, range: '30d', previewFingerprint: legacy.previewFingerprint },
    { ...portraitArgs, branding: false, previewFingerprint: legacy.previewFingerprint },
    ...styles.map((style, i) => ({ ...portraitArgs, style, previewFingerprint: previews[(i + 1) % styles.length].previewFingerprint })),
    ...[{ palette: 'cool' }, { showTokens: true }, { showStreak: true }]
      .map(change => ({ ...customArgs, ...change, previewFingerprint: custom.previewFingerprint })),
  ]) {
    assert.deepEqual(await driver.invoke('save_share_image', { ...args, format: 'svg', png: null }), { ok: false, error: 'stale_share_preview' });
  }
  assert.deepEqual(await saved(), names);
  async function savePortrait(before, style, preview) {
    assert.deepEqual(await saved(), before);
    for (const format of ['png', 'svg']) {
      await activate(saveButton(format));
      const find = async () => (await saved()).find(n => !before.includes(n) && n.endsWith('.' + format));
      await waitFor(find, `saved ${style} portrait ${format}`);
      const name = await find();
      const contents = await readFile(join(shareDir(), name));
      if (format === 'svg') assert.equal(contents.toString(), preview.svg);
      else assert.deepEqual([contents.readUInt32BE(16), contents.readUInt32BE(20)], [1080, 1920]);
      evidence.files.push({ name, bytes: contents.length, sha256: await hash(join(shareDir(), name)) });
    }
    assert.equal((await saved()).length, before.length + 2);
  }
  await activate('[data-share-dialog] [role=group][aria-label=Layout] button:nth-child(2)');
  await activate('[data-share-palette] button:first-child');
  for (const [i, style] of styles.entries()) {
    const before = await saved();
    const selector = `[data-share-style] button:nth-child(${i + 1})`;
    await activate(selector);
    await waitFor(() => driver.execute('const i=document.querySelector("[data-share-portrait] img"); return document.querySelector(arguments[0])?.getAttribute("aria-pressed")==="true" && Boolean(i?.complete && i.naturalWidth===540 && i.naturalHeight===960);', [selector]), style + ' portrait preview');
    await driver.screenshot(join(output, i === 0 ? 'share-wrapped-portrait.png' : `share-wrapped-${style}.png`));
    await savePortrait(before, style, previews[i]);
  }
  const beforeCustomize = await saved();
  await activate('[data-share-palette] button:nth-child(3)');
  for (const toggle of ['[data-share-tokens]', '[data-share-streak]']) {
    await activate(toggle, ' ');
    await waitFor(() => driver.execute('return document.querySelector(arguments[0])?.getAttribute("aria-checked")==="false"', [toggle]), 'hidden ' + toggle);
  }
  await waitFor(() => driver.execute('const img=document.querySelector("[data-share-portrait] img"); return Boolean(img?.complete && img.naturalWidth===540 && !/tokens|streak/i.test(img.alt));'), 'custom portrait with both figures hidden');
  await driver.screenshot(join(output, 'share-wrapped-grid-warm.png'));
  await savePortrait(beforeCustomize, 'warm grid', custom);
  const withPortrait = await saved();
  evidence.steps.push('Orbit, Stripes, Grid and warm Grid with both optional figures hidden retained the selected scope. Invalid or stale options wrote nothing. Explicit saves preserved the preview SVG and produced 1080 × 1920 PNGs.');

  await activate('[data-share-dialog] [role=group][aria-label=Image] button:nth-child(3)');
  await waitFor(() => driver.execute('const img=document.querySelector("[data-share-preview=fingerprint] img");return Boolean(img?.complete && img.naturalWidth===960);'), 'fingerprint preview');
  const artwork = await call('load_share_image', { kind: 'fingerprint', range: '7d', branding: true });
  assert.equal(artwork.svg, (await call('load_share_image', { kind: 'fingerprint', range: '7d', branding: true })).svg);
  assert.deepEqual(await saved(), withPortrait);
  await driver.screenshot(join(output, 'fingerprint.png'));
  for (const format of ['png', 'svg']) {
    await activate(saveButton(format));
    const find = async () => (await saved()).find(n => n.startsWith('openusage-fingerprint-') && n.endsWith('.' + format));
    await waitFor(find, 'saved fingerprint ' + format);
    const name = await find();
    const contents = await readFile(join(shareDir(), name));
    if (format === 'svg') assert.equal(contents.toString(), artwork.svg);
    else assert.deepEqual([contents.readUInt32BE(16), contents.readUInt32BE(20)], [1920, 1920]);
    for (const secret of [logs, fixture.root, 'dev-alpha', '/home/', 'synthetic share workspace']) assert.ok(!contents.includes(secret));
    evidence.files.push({ name, bytes: contents.length, sha256: await hash(join(shareDir(), name)) });
  }
  evidence.steps.push('Fingerprint is deterministic, redacted and saved separately as PNG and SVG.');
  const usage = await call('load_local_usage', { days: 365, period: 'day' });
  const claudeScope = usage.scopes.find(s => s.kind === 'legacy' && s.tool === 'claude');
  assert.ok(claudeScope);
  const selected = await call('load_share_image', { kind: 'wrapped', branding: false, scope: claudeScope.id });
  assert.ok(selected.svg.includes('15,090 tokens') && !selected.svg.includes('19,690 tokens'));
  for (const privateText of [claudeScope.folder, logs, fixture.root, 'dev-alpha']) assert.ok(!selected.svg.includes(privateText));
  for (const scope of ['grouped:unknown', 'unplaced:claude', 'legacy:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']) {
    assert.equal((await driver.invoke('load_share_image', { kind: 'wrapped', branding: false, scope })).ok, false);
  }
  const codexScope = usage.scopes.find(s => s.kind === 'legacy' && s.tool === 'codex');
  assert.ok(codexScope);
  const empty = await call('load_share_image', { kind: 'wrapped', branding: false, scope: codexScope.id, range: '7d' });
  assert.equal(empty.details.totalTokens, null);
  assert.equal(empty.details.estimatedValueUsdMicros, null);
  assert.equal(empty.details.activeDays, null);
  assert.equal(empty.details.savedDays, 0);
  assert.equal(empty.details.missingDays, 7);
  assert.ok(empty.svg.includes('Not available') && !empty.svg.includes('0 tokens'));
  const beforeRefusal = await saved();
  for (const args of [{ kind: 'wrapped', range: 'custom' }, { kind: 'heatmap', range: '7d' }, { kind: 'badge', range: 'month' }]) {
    assert.equal((await driver.invoke('load_share_image', { ...args, branding: true })).ok, false);
    assert.equal((await driver.invoke('save_share_image', { ...args, branding: true, format: 'svg', png: null })).ok, false);
  }
  assert.deepEqual(await saved(), beforeRefusal);
  for (const kind of ['heatmap', 'badge']) {
    const image = await call('load_share_image', { kind, branding: true });
    assert.equal(image.details, null);
    assert.ok(image.svg.includes(kind === 'heatmap' ? annual.details.startDate : '365 days'));
  }
  evidence.steps.push('The selected Claude Code folder produced 15,090 annual tokens without a path. The empty recent Codex period stayed unavailable. Invalid ranges and non-year Heatmap/Badge requests saved nothing.');
  // Discover an additional tool after setup. Its daily accounting cannot be added to legacy counts.
  await key('\uE00C');
  const chat = 'project/chats/session-a.json';
  const gemini = JSON.parse(await readFile(join(fixtures, 'remaining-tools/inputs.json'), 'utf8')).gemini.files[chat];
  const path = join(logs, '.gemini/tmp', chat);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(gemini), { mode: 0o600 });
  await activate('[data-overview-header] [data-scan-logs]');
  await waitFor(() => driver.execute(`return Boolean(document.querySelector('[data-overview-header] [aria-label="Saved history"]') &&
    document.querySelector('[data-overview-strip="tokens"] [data-exact-value]'));`), 'separate history with visible usage', 35000);
  await driver.screenshot(join(output, 'scan-mixed.png'));
  evidence.steps.push('A newly discovered accounting source kept visible totals and a history selector.');
  assert.equal(await hash(application), evidence.applicationSha256);
  evidence.result = 'passed';
} catch (error) { evidence.error = error.stack ?? String(error); process.exitCode = 1; }
finally {
  try { await driver?.stop(); } finally {
    stopGroup(fixture?.bus, 'SIGKILL'); if (fixture) await rm(fixture.root, { recursive: true, force: true });
    evidence.finishedAt = new Date().toISOString();
    await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
    console.log(`${evidence.requirement}: ${evidence.result}. Evidence: ${output}`);
  }
}
