// AT-142 and AT-143. OU-PROJ-001 to OU-PROJ-004, OU-DATA-027, OU-UI-011, SC-060.
// Synthetic logs under a private home. Token counts are worked out by hand, never read back from the app.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, readdir, rename as move, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { loginVerifierDigest, runLoginVerifier } from './login-verifier.mjs';
import { journey, read } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const pin = JSON.parse(await readFile('packaging/ccusage-build.json')).executables['x86_64-unknown-linux-gnu'];
assert.equal(createHash('sha256').update(await readFile(process.env.OPENUSAGE_NATIVE_CCUSAGE)).digest('hex'), pin.sha256);
const codexLog = await readFile('crates/openusage-locallogs/tests/fixtures/codex/sessions/2026/11/05/rollout-2026-11-05T12-00-00-22222222-bbbb-4bbb-8bbb-222222222222.jsonl', 'utf8');
const UNKNOWN = 'Unknown project';
const PASSWORD = 'OpenUsage synthetic project backup 2026';
const [D15, D16, D17, D18] = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

// Claude Code and Qwen Code name a project folder after the full path, with a dash for each other character. Pi puts two dashes on each side.
const home = f => f.environment.OPENUSAGE_NATIVE_LOG_HOME;
const encoded = path => path.replace(/[^A-Za-z0-9]/g, '-');
const enclosed = path => '--' + path.slice(1).replace(/[\\/:]/g, '-') + '--';
const session = n => `4444444${n}-dddd-4ddd-8ddd-444444444444`;
async function claude(f, project, id, ...calls) {
  const cwd = join(home(f), project), dir = join(home(f), '.claude/projects', encoded(cwd));
  await mkdir(dir, { recursive: true });
  const lines = calls.map(({ at, model = 'claude-sonnet-4-5-20250929', input, output = 0, writes = 0, reads = 0 }) => JSON.stringify({
    type: 'assistant', timestamp: at + ':00.000Z', cwd, sessionId: id, requestId: 'req_' + at, version: '2.0.0',
    message: { role: 'assistant', id: `msg_${project}_${at}`, model, usage: { input_tokens: input, output_tokens: output, cache_creation_input_tokens: writes, cache_read_input_tokens: reads } } }));
  await writeFile(join(dir, id + '.jsonl'), lines.join('\n') + '\n');
}
const piFolder = (f, project) => join(home(f), '.pi/agent/sessions', project && enclosed(join(home(f), project)));
async function piLog(dir, id, ...calls) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, calls[0][0] + 'T09-00-00-000Z_' + id + '.jsonl'), calls.map(([date, input, output = 0]) => JSON.stringify({ type: 'message', timestamp: date + 'T09:00:00.000Z',
    message: { role: 'assistant', model: 'claude-sonnet-4-20250514', usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output } } }) + '\n').join(''));
}
const pi = (f, project, date, input, output) => piLog(piFolder(f, project), session(9), [date, input, output]);
// Qwen Code names a project, but its session dates are not accepted, so no project can have its tokens.
async function qwen(f, project, date, input, output) {
  const dir = join(home(f), '.qwen/projects', encoded(join(home(f), project)), 'chats');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'session-q.jsonl'), JSON.stringify({ type: 'assistant', sessionId: 'session-q', timestamp: date + 'T09:00:00Z', model: 'qwen3-coder',
    usageMetadata: { promptTokenCount: input, candidatesTokenCount: output, cachedContentTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: input + output } }) + '\n');
}
// Each session is [id, tokens, folder].
async function zcode(f, date, sessions) {
  const dir = join(home(f), '.zcode/cli/db');
  await mkdir(dir, { recursive: true });
  execFileSync('python3', ['-I', '-c', `import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute("CREATE TABLE session(id TEXT PRIMARY KEY, directory TEXT, version TEXT)")
db.execute("CREATE TABLE model_usage(id TEXT PRIMARY KEY, session_id TEXT, started_at INTEGER, model_id TEXT, provider_id TEXT, status TEXT, input_tokens INTEGER, output_tokens INTEGER, cache_creation_input_tokens INTEGER, cache_read_input_tokens INTEGER, computed_total_tokens INTEGER)")
for key, tokens, folder in json.loads(sys.argv[3]):
    db.execute("INSERT INTO session VALUES(?,?,'1')", (key, folder))
    db.execute("INSERT INTO model_usage VALUES(?,?,?,'glm-4.6','zai','completed',?,0,0,0,?)", (key, key, int(sys.argv[2]), tokens, tokens))
db.commit()`, join(dir, 'db.sqlite'), String(Date.parse(date + 'T09:00:00Z')), JSON.stringify(sessions)], { timeout: 30000 });
}
// Codex logs give no project evidence here, so these tokens stay unknown.
async function codex(f, date, input, output) {
  const dir = join(home(f), '.codex/sessions', date.replaceAll('-', '/')), id = '22222222-bbbb-4bbb-8bbb-2222' + date.replaceAll('-', '');
  await mkdir(dir, { recursive: true });
  const records = codexLog.trim().replaceAll('2026-11-05', date).split('\n').map(JSON.parse);
  records[0].payload.id = id;
  const counts = { input_tokens: input, cached_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output };
  Object.assign(records[2].payload.info, { total_token_usage: counts, last_token_usage: counts });
  await writeFile(join(dir, `rollout-${date}T12-00-00-${id}.jsonl`), records.map(r => JSON.stringify(r)).join('\n') + '\n');
}
const logs = write => async f => {
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = join(f.root, 'logs');
  await mkdir(home(f), { mode: 0o700 });
  await write(f);
};

const PAGE = `
  const shown = n => !!n && n.getClientRects().length > 0;
  const plain = n => { const copy = n.cloneNode(true); copy.querySelectorAll('[aria-hidden=true]').forEach(x => x.remove()); return copy.textContent.replace(/\\s+/g, ' ').trim(); };
  const label = n => (n.getAttribute('aria-label') || (n.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map(i => document.getElementById(i)?.textContent ?? '').join(' ').trim()
    || (n.id && document.querySelector('label[for="' + n.id + '"]')?.textContent) || n.closest('label')?.textContent || plain(n)).replace(/\\s+/g, ' ').trim();
  const dialog = () => [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].filter(shown).at(-1);
  const control = (root, kinds, name) => [...(root?.querySelectorAll(kinds) ?? [])].find(n => label(n) === name);
  const press = n => { if (!n || n.disabled || n.getAttribute('aria-disabled') === 'true') return false; n.scrollIntoView({ block: 'center' }); n.focus(); n.click(); return true; };
  const rows = (root, name) => { const t = [...(root?.querySelectorAll('table') ?? [])].filter(shown).find(t => (t.caption ? plain(t.caption) : label(t)) === name); if (!t) return null;
    const heads = [...t.tHead.rows[0].cells].map(plain);
    return [...t.tBodies].flatMap(b => [...b.rows]).filter(r => r.cells.length === heads.length).map(r => Object.fromEntries([...r.cells].map((c, i) => [heads[i], plain(c)]))); };
  const on = n => n.getAttribute('aria-checked') === 'true' || n.checked === true;`;
const page = (d, script, ...args) => d.execute(PAGE + script, args);
const table = (d, name) => page(d, 'return rows(dialog() ?? document, arguments[0]);', name);
async function pressIn(d, scope, name) {
  await waitFor(() => page(d, `return press([...(${scope}?.querySelectorAll('button') ?? [])].find(n => shown(n) && label(n) === arguments[0]));`, name), `button "${name}"`, 8000);
}
const choose = (d, name) => pressIn(d, 'dialog()', name);
const closed = d => waitFor(() => page(d, 'return !dialog();'), 'closed dialog', 8000);
async function dialogText(d) {
  let text = '';
  await waitFor(async () => !!(text = await page(d, 'return dialog()?.innerText ?? "";')), 'a dialog', 8000);
  return text;
}

async function scanned(d, after = '') {
  await waitFor(async () => {
    const { scan } = await read(d, 'load_local_logs');
    assert.notEqual(scan.state, 'failed');
    return scan.state === 'idle' && !!scan.lastScanAtUtc && scan.lastScanAtUtc !== after;
  }, 'private log scan', 30000);
}
async function scan(d) {
  await read(d, 'scan_local_logs');
  await waitFor(async () => (await read(d, 'load_local_logs')).scan.state !== 'running', 'manual scan', 30000);
}
const usage = (d, from = D17, to = D18) => read(d, 'load_local_usage', { since: from, until: to, period: 'day' });
const total = async (d, from, to) => (await usage(d, from, to)).tools.reduce((sum, t) => sum + Number(t.totalTokens), 0);

// Settings: one switch for each tool that reports a project, named "<tool> projects".
const KINDS = '[role=switch], input[type=checkbox]';
async function flip(d, tool) {
  await d.navigate('settings', 'tools');
  await waitFor(() => page(d, `return !!control(document, '${KINDS}', arguments[0]);`, tool + ' projects'), `the switch "${tool} projects" in Settings`, 8000);
  assert.equal(await page(d, `return press(control(document, '${KINDS}', arguments[0]));`, tool + ' projects'), true);
}
const switches = d => page(d, `return [...document.querySelectorAll('${KINDS}')].map(n => [label(n), on(n)]).filter(([name]) => / projects$/.test(name));`);
const isOn = async (d, tool) => (await switches(d)).some(([name, on]) => name === tool + ' projects' && on);
// Waits until the logs that the app read again give `count` projects, or any project for null.
async function turnOn(d, tool, count, answer = 'Turn on', from = D17, to = D18) {
  await flip(d, tool);
  const text = await dialogText(d);
  await choose(d, answer);
  await closed(d);
  await waitFor(() => isOn(d, tool), tool + ' projects on', 8000);
  let names;
  await waitFor(async () => { names = (await usage(d, from, to)).projects.map(p => p.project); return count === null ? names.length > 0 : names.length === count; }, 'projects', 30000)
    .catch(() => assert.fail(`${count ?? 'any'} projects expected from the logs, found ${JSON.stringify(names)}`));
  return text;
}
async function turnOff(d, tool) {
  await flip(d, tool);
  await waitFor(async () => !await isOn(d, tool), tool + ' projects off', 8000);
}

const day = date => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
async function show(d, from, to) {
  await d.navigate('accounts');
  await d.navigate('overview');
  // Overview draws its views again when new usage arrives.
  await waitFor(() => d.execute('return !!document.querySelector("[data-scene=table]");'), 'the Table view', 8000);
  await d.openScene('table');
  await d.click('.deck-dates summary');
  for (const [index, value] of [from, to].entries()) {
    await d.execute('const input=document.querySelectorAll(".deck-dates[open] input")[arguments[0]];' +
      'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,arguments[1]);' +
      'input.dispatchEvent(new Event("input",{bubbles:true}));return true;', [index, value]);
  }
  await d.click('.deck-dates button[type=submit]');
  const range = 'Remove ' + (from === to ? day(from) : day(from) + ' – ' + day(to));
  await waitFor(() => d.execute('return document.querySelector("[data-range-chip]")?.getAttribute("aria-label")===arguments[0]', [range]), range);
  // A page without a project breakdown can leave the button out.
  await page(d, `return press(control(document.querySelector('[role=group][aria-label=Table]'), 'button', 'Projects'));`);
}
// The rows of the Projects table as [name, tokens]. An unknown row of zero is the same as none.
const listed = async d => (await table(d, 'Projects') ?? []).map(r => [r.Project, r.Tokens]).filter(([name, tokens]) => name !== UNKNOWN || tokens !== '0').sort();
async function lists(d, from, to, expected) {
  await show(d, from, to);
  let seen;
  await waitFor(async () => JSON.stringify(seen = await listed(d)) === JSON.stringify([...expected].sort()), 'the projects', 8000)
    .catch(() => assert.deepEqual(seen, [...expected].sort(), `projects from ${from} to ${to}`));
  const sum = expected.reduce((all, [, tokens]) => all + Number(tokens.replaceAll(',', '')), 0);
  assert.equal(await total(d, from, to), sum, 'projects and unknown tokens equal the total of the logs');
}
async function openProject(d, name, tool = '') {
  assert.equal(await page(d, `const t = [...document.querySelectorAll('table')].filter(shown).find(t => t.caption && plain(t.caption) === 'Projects');
    const row = [...(t?.tBodies[0].rows ?? [])].find(r => [...r.cells].some(c => plain(c) === arguments[0]) && plain(r).includes(arguments[1]));
    return press(row && [...row.querySelectorAll('button')].find(b => label(b) === arguments[0]));`, name, tool), true, `the project "${name}" opens`);
  await waitFor(() => page(d, 'return !!dialog() && label(dialog()).includes(arguments[0]);', name), 'details of ' + name, 8000);
}
const facts = d => page(d, 'return Object.fromEntries([...(dialog()?.querySelectorAll("dt") ?? [])].map(n => [plain(n), plain(n.nextElementSibling)]));');
async function close(d) { await choose(d, 'Close'); await closed(d); }
async function rename(d, from, to) {
  await openProject(d, from);
  await choose(d, 'Rename');
  await waitFor(() => page(d, `const input = control(dialog(), 'input', 'Project name'); if (!input) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, arguments[0]); input.dispatchEvent(new Event('input', { bubbles: true })); return true;`, to), 'the field "Project name"', 8000);
  await choose(d, 'Save');
  await waitFor(() => page(d, 'return !!dialog() && label(dialog()).includes(arguments[0]);', to), 'the new name', 8000);
  await close(d);
}

// Every table of the encrypted database as text, read by a separate program.
async function stored(d, f) {
  const db = join(f.root, 'snapshot.db');
  await copyFile(f.database, db);
  try { await copyFile(f.database + '-wal', db + '-wal'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const report = JSON.parse(await runLoginVerifier(process.env.OPENUSAGE_LOGIN_VERIFIER, loginVerifierDigest(),
    ['database', db, join(dirname(f.database), 'database-key.file.v1'), '--all-tables'], { input: '{}', env: f.environment, timeout: 30000, maxBuffer: 16 * 1024 * 1024 }));
  assert.equal(report.verified, true);
  assert.ok(Object.keys(report.state.tables).includes('local_usage_sessions'));
  return JSON.stringify(report.state.tables);
}
// The separate program writes bytes as hex, so a name saved as bytes counts too.
const holds = (tables, word) => tables.includes(word) || tables.includes(Buffer.from(word).toString('hex'));
async function carrying(directory, words, found = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await carrying(path, words, found);
    else if (entry.isFile()) { const bytes = await readFile(path); if (words.some(word => bytes.includes(word))) found.push(path); }
  }
  return found;
}
// No page, reply or plain file of the app holds a word.
async function nowhere(d, f, words, from = D17, to = D18) {
  const clean = (text, place) => { for (const word of words) assert.ok(!text.includes(word), `${place} holds "${word}"`); };
  const view = await usage(d, from, to);
  assert.deepEqual([view.projects, view.sessions.filter(s => s.project !== null)], [[], []], 'the app gives the page no project');
  await show(d, from, to);
  assert.deepEqual((await listed(d)).filter(([name]) => name !== UNKNOWN), []);
  for (const [scene, option] of [['parts', 'Project'], ['map', 'Project'], ['sessions', 'Timeline'], ['table']]) {
    await d.openScene(scene);
    if (option) await page(d, `return press([...document.querySelectorAll('.stage-options button')].find(b => b.textContent === arguments[0]));`, option);
    clean(await d.execute('return document.documentElement.outerHTML;'), 'Overview, ' + scene);
  }
  for (const directory of [f.dirs.data, f.dirs.config, f.dirs.cache, f.dirs.state]) assert.deepEqual(await carrying(directory, words), []);
}
const paths = (f, ...projects) => projects.flatMap(p => [encoded(join(home(f), p)), enclosed(join(home(f), p)), join(home(f), p)]);
const exportsOf = f => join(f.dirs.downloads, 'OpenUsage');
const saved = async f => { try { return (await readdir(exportsOf(f))).sort(); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
async function newFile(f, before, note) {
  let name;
  await waitFor(async () => !!(name = (await saved(f)).find(n => !before.includes(n) && /\.(csv|json|oubackup)$/.test(n))), note, 30000);
  return name;
}

// Three tools: 100 tokens on two days. Claude Code and Pi each report a project.
const three = async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 });
  await pi(f, 'work/api', D18, 40, 10);
  await codex(f, D18, 14, 6);
};

// Folder access alone gives totals and nothing else.
const WORDS = ['work-web', 'work-api', 'work-cli', 'work/web'];
await journey('folder-access-only', async (d, _, f) => {
  await scanned(d);
  assert.equal(await total(d), 125);
  await nowhere(d, f, WORDS);
  const tables = await stored(d, f);
  for (const word of WORDS) assert.ok(!holds(tables, word), 'the database holds ' + word);
  await d.navigate('settings', 'tools');
  await waitFor(async () => (await switches(d)).length === 2, 'a switch for each tool that reports a project and its dates', 8000);
  assert.deepEqual((await switches(d)).sort(), [['Claude Code projects', false], ['Pi projects', false]]);
}, logs(async f => { await three(f); await qwen(f, 'work/cli', D18, 20, 5); }));

// One source. Its names appear, leave at once with the switch, and go for good with Delete.
await journey('consent', async (d, _, f) => {
  await scanned(d);
  await flip(d, 'Claude Code');
  await dialogText(d);
  await choose(d, 'Cancel');
  await closed(d);
  assert.equal(await isOn(d, 'Claude Code'), false);
  const text = await turnOn(d, 'Claude Code', 1);
  assert.match(text, /project names?/i, 'the dialog names the fields');
  assert.match(text, /sessions?/i);
  assert.match(text, /this (?:computer|device)/i, 'the dialog says where they stay');
  assert.deepEqual((await switches(d)).filter(([, on]) => on), [['Claude Code projects', true]], 'consent covers one tool');
  await lists(d, D17, D18, [['work-web', '30'], [UNKNOWN, '70']]);
  let tables = await stored(d, f);
  for (const path of [...paths(f, 'work/web', 'work/api'), 'work-api']) assert.ok(!holds(tables, path), 'the database holds ' + path);
  await rename(d, 'work-web', 'Zebra site');
  await lists(d, D17, D18, [['Zebra site', '30'], [UNKNOWN, '70']]);

  await turnOff(d, 'Claude Code');
  await nowhere(d, f, ['Zebra', 'work-web']);
  await claude(f, 'work/new', session(2), { at: D18 + 'T11:00', input: 5 });
  await scan(d);
  assert.equal(await total(d), 105, 'the totals go on');
  assert.ok(!holds(await stored(d, f), 'work-new'), 'no new names while the switch is off');

  await d.navigate('settings', 'tools');
  await pressIn(d, 'document', 'Delete Claude Code project names');
  const warning = await dialogText(d);
  assert.match(warning, /export/i, 'earlier exports keep the names');
  assert.match(warning, /backup/i, 'earlier backups keep the names');
  await choose(d, 'Delete');
  await closed(d);
  await waitFor(() => page(d, `return !control(document, 'button', 'Delete Claude Code project names');`), 'nothing left to delete', 8000);
  tables = await stored(d, f);
  for (const word of ['Zebra', 'work-web']) assert.ok(!holds(tables, word), 'the database still holds ' + word);
  assert.equal(await total(d), 105, 'deleted names leave the totals');
  await turnOn(d, 'Claude Code', 2);
  await lists(d, D17, D18, [['work-web', '30'], ['work-new', '5'], [UNKNOWN, '70']]);
}, logs(three));

// The switch goes off while a finished report with project names waits to be saved.
await journey('revoke-mid-scan', async (d, _, f) => {
  const dir = join(home(f), '.claude');
  await scanned(d);
  await writeFile(join(dir, 'synthetic-scanner-mode'), 'hold');
  await flip(d, 'Claude Code');
  await choose(d, 'Turn on');
  await waitFor(async () => (await readFile(join(dir, 'synthetic-scanner-events.jsonl'), 'utf8')).includes('"held"'), 'a report with project names', 30000);
  await turnOff(d, 'Claude Code');
  await writeFile(join(dir, 'synthetic-scanner-release'), '');
  await waitFor(async () => (await read(d, 'load_local_logs')).scan.state !== 'running', 'the end of the scan', 30000);
  await nowhere(d, f, ['work-web']);
  assert.ok(!holds(await stored(d, f), 'work-web'), 'the late report saved a name');
  await writeFile(join(dir, 'synthetic-scanner-mode'), 'real');
  await scan(d);
  await nowhere(d, f, ['work-web']);
  assert.equal(await total(d), 30);
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 });
  f.environment.OPENUSAGE_NATIVE_SCANNER_FIXTURE = join(f.root, 'synthetic-scanner');
  await copyFile('tests/native/fixtures/synthetic-scanner.py', f.environment.OPENUSAGE_NATIVE_SCANNER_FIXTURE);
  await chmod(f.environment.OPENUSAGE_NATIVE_SCANNER_FIXTURE, 0o700);
  await writeFile(join(home(f), '.claude/synthetic-scanner-binary'), process.env.OPENUSAGE_NATIVE_CCUSAGE);
  await writeFile(join(home(f), '.claude/synthetic-scanner-mode'), 'real');
}));

// AT-143. Two projects named app stay two until the person links them.
await journey('link', async (d, restart, f) => {
  const split = [['app', '30'], ['app', '50'], [UNKNOWN, '20']], linked = [['app', '80'], [UNKNOWN, '20']];
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await turnOn(d, 'Pi', 2);
  await lists(d, D17, D18, split);
  await scan(d);
  await lists(d, D17, D18, split);
  await openProject(d, 'app', 'Claude Code');
  await choose(d, 'Link with app, Pi');
  await waitFor(() => page(d, `return !!control(dialog(), 'button', 'Unlink app, Pi');`), 'the linked project', 8000);
  assert.doesNotMatch(await dialogText(d), /quota|remaining|\bleft\b|\blimit/i, 'no quota for a project');
  await close(d);
  await lists(d, D17, D18, linked);
  await lists(d, D18, D18, [['app', '50'], [UNKNOWN, '20']]);
  await lists(d, D17, D17, [['app', '30']]);
  d = await restart();
  await scan(d);
  await lists(d, D17, D18, linked);
  await openProject(d, 'app');
  await choose(d, 'Unlink app, Pi');
  await waitFor(() => page(d, `return !control(dialog(), 'button', 'Unlink app, Pi');`), 'the unlinked project', 8000);
  await close(d);
  await lists(d, D17, D18, split);
}, logs(async f => {
  await claude(f, 'app', session(1), { at: D17 + 'T10:00', input: 30 });
  await claude(f, 'app', session(2), { at: D17 + 'T10:00', input: 30 }); // The same message again.
  await pi(f, 'app', D18, 40, 10);
  await codex(f, D18, 14, 6);
}));

// One session file in two project folders does not say which project it belongs to.
await journey('ambiguous', async d => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await lists(d, D17, D18, [['work-web', '60'], [UNKNOWN, '40']]);
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 60 });
  await claude(f, 'one', session(2), { at: D18 + 'T10:00', input: 40 });
  const from = join(home(f), '.claude/projects', encoded(join(home(f), 'one'))), to = from.replace(/one$/, 'two');
  await mkdir(to);
  await copyFile(join(from, session(2) + '.jsonl'), join(to, session(2) + '.jsonl'));
}));

// The same for Pi. A log outside every project folder has no project either, whatever the scanner calls it.
await journey('unclear-folders', async d => {
  await scanned(d);
  await turnOn(d, 'Pi', null);
  await lists(d, D17, D18, [['work-api', '20'], [UNKNOWN, '91']]);
  await turnOn(d, 'ZCode', null);
  await waitFor(async () => (await usage(d)).projects.some(p => p.tool === 'zcode'), 'the ZCode project', 30000);
  await lists(d, D17, D18, [['work-api', '20'], ['work-zed', '11'], [UNKNOWN, '80']]);
}, logs(async f => {
  await pi(f, 'work/api', D18, 20, 0);
  await piLog(piFolder(f, 'one'), session(1), [D18, 30]);
  await piLog(piFolder(f, 'two'), session(1), [D18, 20]);
  await zcode(f, D18, [['a', 11, join(home(f), 'work/zed')], ['b', 13, null]]);
  await piLog(piFolder(f, ''), session(2), [D18, 17]);
}));

// Claude Code keeps the logs of a workflow helper in a folder below the session. They belong to the project of the first folder.
await journey('workflow-helper', async d => {
  await scanned(d);
  await turnOn(d, 'Claude Code', null);
  await lists(d, D17, D18, [['work-web', '35'], ['work-api', '9']]);
  const names = (await usage(d)).sessions.map(s => s.project);
  assert.deepEqual(names.filter(name => !['work-web', 'work-api'].includes(name)), [], 'every session has the name of its project');
  await openProject(d, 'work-web');
  const tokens = (await table(d, 'Sessions') ?? []).map(r => Number(r.Tokens));
  assert.equal(tokens.reduce((sum, n) => sum + n, 0), 35, `the sessions ${tokens.join(' + ')} of the project hold its tokens`);
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 });
  await claude(f, 'work/api', session(2), { at: D17 + 'T12:00', input: 9 });
  await claude(f, 'work/web', 'agent-b1', { at: D17 + 'T11:00', input: 5 });
  const folder = join(home(f), '.claude/projects', encoded(join(home(f), 'work/web'))), helper = join(folder, session(1), 'subagents/workflows/wf_abc123');
  await mkdir(helper, { recursive: true });
  await move(join(folder, 'agent-b1.jsonl'), join(helper, 'agent-b1.jsonl'));
}));

// Claude Code removes old logs. The saved total stays, and so does the project that it belongs to.
await journey('removed-log', async (d, _, f) => {
  const split = [['work-web', '30'], ['work-api', '20'], [UNKNOWN, '40']];
  await scanned(d);
  await turnOn(d, 'Claude Code', 2);
  await lists(d, D17, D18, split);
  await rm(join(home(f), '.claude/projects', encoded(join(home(f), 'work/web')), session(1) + '.jsonl'));
  await scan(d);
  await lists(d, D17, D18, split);
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 });
  await claude(f, 'work/api', session(3), { at: D17 + 'T11:00', input: 20 });
  await claude(f, 'one', session(2), { at: D17 + 'T12:00', input: 40 });
  const from = join(home(f), '.claude/projects', encoded(join(home(f), 'one'))), to = from.replace(/one$/, 'two');
  await mkdir(to);
  await copyFile(join(from, session(2) + '.jsonl'), join(to, session(2) + '.jsonl'));
}));

// OU-PROJ-004. One session runs over two days, so its days must come from day counts, not from the session total.
await journey('drill-down', async d => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 2);
  await lists(d, D18, D18, [['work-web', '2,300'], ['work-api', '5,200']]);
  let web = (await table(d, 'Projects')).find(r => r.Project === 'work-web');
  assert.match(web.Change, /^[-−–]\s*10,200\b.*81\.6\s*%/, '2,300 after 12,500 the day before');
  await lists(d, D17, D18, [['work-web', '14,800'], ['work-api', '5,200'], [UNKNOWN, '5,000']]);
  const rows = await table(d, 'Projects');
  web = rows.find(r => r.Project === 'work-web');
  const api = rows.find(r => r.Project === 'work-api');
  assert.deepEqual([web.Share, api.Share, rows.find(r => r.Project === UNKNOWN).Share], ['59.2%', '20.8%', '20.0%'], 'shares of the whole total');
  assert.match(web['Estimated value'], /\$0\.11/);
  assert.match(web.Change, /^\+\s*4,800\b.*48\.0\s*%/, '14,800 after 10,000 in the two days before');
  assert.match(api.Change, /^\+\s*5,200\b/);
  assert.doesNotMatch(api.Change, /%/, 'no percentage from zero');

  const order = async () => (await table(d, 'Projects')).map(r => r.Project).filter(name => name !== UNKNOWN);
  assert.deepEqual(await order(), ['work-web', 'work-api'], 'most tokens first');
  await page(d, `return press([...document.querySelectorAll('table')].filter(shown).find(t => t.caption && plain(t.caption) === 'Projects').tHead.querySelector('th button'));`);
  await waitFor(async () => (await order())[0] === 'work-api', 'projects by name', 8000);
  const search = words => page(d, `const input = [...document.querySelectorAll('input')].filter(shown).find(n => label(n) === 'Search projects'); if (!input) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, arguments[0]); input.dispatchEvent(new Event('input', { bubbles: true })); return true;`, words);
  assert.equal(await search('WEB'), true, 'the field "Search projects"');
  await waitFor(async () => (await order()).join() === 'work-web', 'one match', 8000);
  await search('');
  await waitFor(async () => (await order()).length === 2, 'all projects', 8000);

  await openProject(d, 'work-web');
  const fact = await facts(d);
  for (const [name, value] of Object.entries({ Tokens: /^14,800$/, 'Uncached input': /^4,500$/, Output: /^2,000$/, 'Cache writes': /^300$/, 'Cache reads': /^8,000$/,
    'Estimated value': /\$0\.11/, Share: /^59\.2%$/, Change: /^\+\s*4,800\b/ })) assert.match(fact[name] ?? '', value, name);
  const pairs = async (name, key) => (await table(d, name) ?? []).map(r => [r[key], r.Tokens]);
  assert.deepEqual(await pairs('Tools', 'Tool'), [['Claude Code', '14,800']]);
  assert.deepEqual(await pairs('Models', 'Model'), [['claude-sonnet-4-5-20250929', '12,500'], ['claude-opus-4-1-20250805', '2,300']]);
  assert.deepEqual((await table(d, 'Sessions') ?? []).map(r => r.Tokens), ['14,800']);
  const days = await pairs('Days', 'Date');
  assert.deepEqual(days.map(([, tokens]) => tokens).sort(), ['12,500', '2,300']);
  assert.match(days.find(([, tokens]) => tokens === '2,300')[0], /Dec 18|2026-12-18/);
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D15 + 'T10:00', input: 4000 }, { at: D16 + 'T10:00', input: 6000 });
  await claude(f, 'work/web', session(2), { at: D17 + 'T10:00', input: 3000, output: 1300, writes: 200, reads: 8000 },
    { at: D18 + 'T10:00', model: 'claude-opus-4-1-20250805', input: 1500, output: 700, writes: 100 });
  await claude(f, 'work/api', session(3), { at: D18 + 'T12:00', input: 5200 });
  await codex(f, D17, 4000, 1000);
}));

// SC-060. Change needs two complete counts. The table and the dialog say the same.
async function noChange(d, from, to, name, why) {
  await show(d, from, to);
  await waitFor(async () => (await table(d, 'Projects') ?? []).some(r => r.Project === name), name, 8000);
  assert.equal((await table(d, 'Projects')).find(r => r.Project === name).Change, 'Not available', why);
  await openProject(d, name);
  assert.equal((await facts(d)).Change, 'Not available', why + ', in the dialog');
  await close(d);
}
await journey('change-no-earlier-days', async d => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await noChange(d, D17, D18, 'work-web', 'the first saved day is later than the first earlier day');
}, logs(f => claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 })));

await journey('change-unknown-earlier-tokens', async (d, _, f) => {
  await scanned(d);
  await rm(join(home(f), '.claude/projects', encoded(join(home(f), 'work/web')), session(1) + '.jsonl'));
  await claude(f, 'work/web', session(2), { at: D17 + 'T10:00', input: 50 });
  await scan(d);
  await turnOn(d, 'Claude Code', 1);
  await lists(d, D15, D16, [[UNKNOWN, '1,000']]);
  await noChange(d, D17, D18, 'work-web', 'the earlier days have tokens without a project');
}, logs(f => claude(f, 'work/web', session(1), { at: D15 + 'T10:00', input: 1000 })));

await journey('change-session-past-the-range', async d => {
  await scanned(d);
  await turnOn(d, 'Pi', 1);
  await lists(d, D17, D17, [['app', '20'], [UNKNOWN, '500']]);
  await noChange(d, D17, D17, 'app', 'a session that ends later has tokens without a project');
  assert.match((await table(d, 'Projects')).find(r => r.Project === UNKNOWN).Change, /^\+\s*500$/, 'Unknown project compares with a known zero');
}, logs(async f => {
  await piLog(piFolder(f, 'app'), session(5), [D16, 100]);
  await piLog(piFolder(f, 'app'), session(6), [D17, 20]);
  await piLog(piFolder(f, 'app'), session(7), [D17, 500], [D18, 1]);
}));

// Names leave the app only in a file that the person asked to hold them.
function csv(text) {
  const lines = text.trim().split(/\r?\n/).map(line => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1] ?? m[2]).replaceAll('""', '"')));
  return lines.slice(1).map(cells => Object.fromEntries(lines[0].map((name, i) => [name, cells[i]])));
}
const FORMULA = '=SUM(1;1) Zebra';
async function exportAll(d, f, names, kept = false) {
  const before = await saved(f);
  await d.navigate('settings', 'data');
  if (await d.execute('return document.querySelector("[data-application-export-toggle]").getAttribute("aria-expanded") !== "true";')) await d.click('[data-application-export-toggle]');
  const box = `control(document.querySelector('[data-application-export]'), '[role=checkbox], input[type=checkbox]', 'Include project names')`;
  // The form can keep the box from the export before.
  if (names) assert.equal(await page(d, `const n = ${box}; if (!n) return false; return on(n) ? arguments[0] : press(n);`, kept), true, '"Include project names" is off until chosen');
  await d.click('#application-export-consent');
  await waitFor(() => d.execute('return !document.querySelector("[data-application-export-save]").disabled;'), 'export consent');
  await d.click('[data-application-export-save]');
  return readFile(join(exportsOf(f), await newFile(f, before, 'application export')), 'utf8');
}
await journey('export', async (d, _, f) => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await show(d, D17, D18);
  await rename(d, 'work-web', FORMULA);
  await lists(d, D17, D18, [[FORMULA, '30'], [UNKNOWN, '70']]);
  await pressIn(d, 'document', 'Export projects');
  const preview = await dialogText(d);
  assert.match(preview, /Dec 17[\s\S]*Dec 18/, 'the period');
  assert.match(preview, /project names?/i, 'the fields');
  assert.match(preview, /not encrypted/i);
  assert.match(preview, /Downloads/, 'the destination');
  await choose(d, 'Cancel');
  await closed(d);
  assert.deepEqual(await saved(f), [], 'Cancel writes no file');
  for (const kind of ['CSV', 'JSON']) {
    const before = await saved(f);
    await pressIn(d, 'document', 'Export projects');
    await choose(d, 'Save ' + kind);
    const name = await newFile(f, before, kind), text = await readFile(join(exportsOf(f), name), 'utf8');
    assert.ok(name.endsWith('.' + kind.toLowerCase()));
    for (const path of paths(f, 'work/web', 'work/api')) assert.ok(!text.includes(path), 'the file holds a path');
    if (kind === 'CSV') {
      assert.deepEqual(csv(text).map(r => [r.project, r.total_tokens]).sort(), [["'" + FORMULA, '30'], [UNKNOWN, '70']].sort(), 'a formula is text');
    } else {
      const file = JSON.parse(text);
      assert.deepEqual([file.startDate, file.endDate, file.timeZone], [D17, D18, 'UTC']);
      assert.deepEqual(file.projects.map(p => [p.project, p.totalTokens]).sort(), [[FORMULA, '30'], [UNKNOWN, '70']].sort());
    }
    if (await page(d, 'return !!dialog();')) await close(d);
  }
  assert.ok(!(await exportAll(d, f, false)).includes('Zebra'), 'the full export leaves names out');
  assert.ok((await exportAll(d, f, true)).includes('Zebra'), 'the full export holds the chosen names');
  await turnOff(d, 'Claude Code');
  assert.ok(!(await exportAll(d, f, true, true)).includes('Zebra'), 'hidden names stay hidden, also when asked for');
}, logs(three));

// Names on, and still none on a surface that other people or programs see.
await journey('outbound', async (d, _, f) => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await show(d, D17, D18);
  await rename(d, 'work-web', 'Zebra site');
  const words = ['Zebra', 'work-web', ...paths(f, 'work/web')];
  const clean = (text, place) => { assert.ok(text.length > 20, place + ' is empty'); for (const word of words) assert.ok(!text.includes(word), `${place} holds "${word}"`); };
  for (const layout of [undefined, 'portrait']) clean((await read(d, 'load_share_image', { kind: 'wrapped', branding: true, range: '7d', ...(layout && { layout }) })).svg, 'the shared image');
  await d.navigate('settings', 'tools');
  await d.execute('window.copied="";navigator.clipboard.writeText=async text=>{window.copied=text;};return true;');
  await page(d, `return press([...document.querySelectorAll('button')].find(b => label(b) === 'Report a problem'));`);
  await waitFor(() => d.execute('return window.copied.length>0;'), 'copied diagnostics', 8000);
  clean(await d.execute('return window.copied;'), 'the diagnostics');
  const cli = join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage');
  const status = execFileSync(cli, ['status', '--json'], { env: { ...f.environment, HOME: f.root, TZ: 'UTC' }, encoding: 'utf8', timeout: 30000 });
  assert.ok(JSON.parse(status).local.scopes.length > 0);
  clean(status, 'openusage status --json');
}, logs(three));

// OU-DATA-027. A backup leaves names out unless chosen. A restore never turns a switch on.
async function backup(d, f, names) {
  const before = await saved(f);
  await d.navigate('settings', 'data');
  await pressIn(d, 'document.querySelector("[data-settings-pane=data]")', 'Create a backup');
  await waitFor(() => d.execute('const n=document.querySelector("#backup-records");return !!n&&!n.disabled;'), 'backup form');
  await d.type('#backup-password', PASSWORD);
  await d.type('#backup-confirmation', PASSWORD);
  await d.click('#backup-records');
  const box = `control(document.querySelector('.backup-form'), '[role=checkbox], input[type=checkbox]', 'Include project names')`;
  assert.equal(await page(d, `const n = ${box}; return !!n && !on(n);`), true, '"Include project names" starts off');
  if (names) assert.equal(await page(d, `return press(${box});`), true);
  await waitFor(() => d.execute('return !document.querySelector(".backup-form button[type=submit]").disabled;'), 'backup consent');
  await d.click('.backup-form button[type=submit]');
  return newFile(f, before, 'encrypted backup');
}
async function restore(d, fileName) {
  await d.navigate('settings', 'data');
  await pressIn(d, 'document.querySelector("[data-settings-pane=data]")', 'Inspect a backup');
  await waitFor(() => d.execute('const n=document.querySelector("#backup-file");return !!n&&!n.disabled;'), 'list of backups');
  await d.selectVisibleOption('#backup-file', fileName);
  await d.type('#backup-inspection-password', PASSWORD);
  await d.click('.backup-inspection-form button[type=submit]');
  await waitFor(() => d.execute('return !!document.querySelector(".backup-inspection-receipt");'), 'inspected backup', 30000);
  await pressIn(d, 'document.querySelector("[data-settings-pane=data]")', 'Preview restore');
  await waitFor(() => d.execute('return !!document.querySelector("#restore-preview-password");'), 'preview form');
  await d.type('#restore-preview-password', PASSWORD);
  await d.click('.restore-preview-form button[type=submit]');
  await waitFor(() => d.execute('const n=document.querySelector("#restore-confirmed");return !!n&&!n.disabled;'), 'restore preview', 30000);
  const preview = await d.execute('return document.querySelector(".restore-preview").innerText;');
  await d.click('#restore-confirmed');
  await waitFor(() => d.execute('return !document.querySelector(".restore-confirmation-form button[type=submit]").disabled;'), 'confirmed restore');
  await d.click('.restore-confirmation-form button[type=submit]');
  await waitFor(() => d.execute('return !!document.querySelector(".restore-result");'), 'restored workspace', 30000);
  return preview;
}
for (const names of [true, false]) await journey(names ? 'backup-with-names' : 'backup-without-names', async (d, restart, f) => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await turnOn(d, 'Pi', 2);
  await show(d, D17, D18);
  await rename(d, 'work-web', 'Zebra site');
  await show(d, D17, D18);
  await openProject(d, 'Zebra site');
  await choose(d, 'Link with work-api, Pi');
  await waitFor(() => page(d, `return !!control(dialog(), 'button', 'Unlink work-api, Pi');`), 'the linked project', 8000);
  await close(d);
  const file = await backup(d, f, names);
  for (const tool of ['Claude Code', 'Pi']) {
    await turnOff(d, tool);
    await pressIn(d, 'document', `Delete ${tool} project names`);
    await choose(d, 'Delete');
    await closed(d);
  }
  const preview = await restore(d, file);
  if (names) assert.match(preview, /project names?/i, 'the preview says that names come back');
  else assert.doesNotMatch(preview, /project names?/i);
  await d.navigate('settings', 'tools');
  assert.deepEqual((await switches(d)).filter(([, on]) => on), [], 'a restore grants no consent');
  await nowhere(d, f, ['Zebra', 'work-web', 'work-api']);
  d = await restart();
  await scan(d);
  await nowhere(d, f, ['Zebra', 'work-web', 'work-api']);
  assert.equal(await total(d), 100);
  if (names) {
    await turnOn(d, 'Claude Code', 1, 'Keep saved names');
    await lists(d, D17, D18, [['Zebra site', '30'], [UNKNOWN, '70']]);
    await turnOn(d, 'Pi', 2, 'Keep saved names');
    await lists(d, D17, D18, [['Zebra site', '80'], [UNKNOWN, '20']]);
  } else {
    assert.ok(!holds(await stored(d, f), 'Zebra'), 'a backup without names brought one back');
    await turnOn(d, 'Claude Code', 1);
    await lists(d, D17, D18, [['work-web', '30'], [UNKNOWN, '70']]);
  }
}, logs(three));

// The project that names a group leaves it. The others stay linked, in the app and in a backup that holds names.
const tokensOf = async d => (await listed(d)).map(([, tokens]) => tokens).sort();
async function linkedPi(d, note) {
  await show(d, D17, D18);
  await waitFor(async () => (await tokensOf(d)).join() === '30,50', note, 8000).catch(async () => assert.deepEqual(await tokensOf(d), ['30', '50'], note + ': ' + JSON.stringify(await listed(d))));
  const name = (await listed(d)).map(([alias]) => alias).find(alias => alias !== UNKNOWN);
  assert.ok(['app', 'app-two'].includes(name), `the group has the name "${name}" of a project that is still in it`);
  assert.equal(await total(d), 80);
}
await journey('linked-group-loses-its-first', async (d, _, f) => {
  await scanned(d);
  await turnOn(d, 'Claude Code', 1);
  await turnOn(d, 'Pi', 3);
  await show(d, D17, D18);
  await openProject(d, 'work-web');
  for (const name of ['app', 'app-two']) {
    await choose(d, `Link with ${name}, Pi`);
    await waitFor(() => page(d, 'return !!control(dialog(), "button", arguments[0]);', `Unlink ${name}, Pi`), 'the linked project', 8000);
  }
  await close(d);
  await lists(d, D17, D18, [['work-web', '80']]);
  await turnOff(d, 'Claude Code');
  await linkedPi(d, 'the group while Claude Code is off');
  const file = await backup(d, f, true);
  await d.navigate('settings', 'tools');
  await pressIn(d, 'document', 'Delete Claude Code project names');
  await choose(d, 'Delete');
  await closed(d);
  await waitFor(() => page(d, `return !control(document, 'button', 'Delete Claude Code project names');`), 'nothing left to delete', 8000);
  await linkedPi(d, 'the group after Delete');
  await restore(d, file);
  await turnOn(d, 'Pi', null, 'Keep saved names');
  await linkedPi(d, 'the group from the backup');
  assert.ok(!holds(await stored(d, f), 'work-web'), 'the backup held the name of a tool that was off');
}, logs(async f => {
  await claude(f, 'work/web', session(1), { at: D17 + 'T10:00', input: 30 });
  await piLog(piFolder(f, 'app'), session(7), [D18, 40]);
  await piLog(piFolder(f, 'app-two'), session(8), [D18, 10]);
}));

// A workspace from before project consent holds raw names in two tables. Its log files are gone, so only the saved names can give a project.
const [OLD, NEW] = ['2026-11-04', '2026-11-05'];
for (const keep of [true, false]) await journey(keep ? 'upgrade-keep' : 'upgrade-delete', async (d, _, f) => {
  assert.equal(await total(d, OLD, NEW), 15007, 'the old totals stay');
  await nowhere(d, f, ['home-dev'], OLD, NEW);
  await flip(d, 'Claude Code');
  await dialogText(d);
  await choose(d, 'Cancel');
  await closed(d);
  await nowhere(d, f, ['home-dev'], OLD, NEW);
  const answer = keep ? 'Keep saved names' : 'Delete saved names';
  await turnOn(d, 'Claude Code', keep ? 1 : 0, answer, OLD, NEW);
  await lists(d, OLD, NEW, keep ? [['home-dev-alpha', '14,950'], [UNKNOWN, '57']] : [[UNKNOWN, '15,007']]);
  await turnOn(d, 'Pi', keep ? 2 : 0, answer, OLD, NEW);
  await lists(d, OLD, NEW, keep ? [['home-dev-alpha', '14,950'], ['home-dev-beta', '50'], [UNKNOWN, '7']] : [[UNKNOWN, '15,007']]);
  // The kept sessions have no day counts, so a day inside a session cannot name its project.
  if (keep) await lists(d, NEW, NEW, [['home-dev-alpha', '150'], ['home-dev-beta', '50'], [UNKNOWN, '2,307']]);
  // Qwen Code has no switch, so its old name can only go.
  await d.navigate('settings', 'tools');
  await pressIn(d, 'document', 'Delete Qwen Code project names');
  await choose(d, 'Delete');
  await closed(d);
  await waitFor(() => page(d, `return !control(document, 'button', 'Delete Qwen Code project names');`), 'nothing left to delete', 8000);
  assert.equal(await total(d, OLD, NEW), 15007);
  assert.ok(!holds(await stored(d, f), keep ? '-home-dev' : 'home-dev'), 'the database holds a raw name');
}, logs(async f => {
  f.clock = '2026-11-06T01:00:00Z';
  for (const folder of ['.claude/projects', '.pi/agent/sessions', '.qwen/projects']) await mkdir(join(home(f), folder), { recursive: true });
  const workspace = dirname(f.database);
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  await chmod(dirname(workspace), 0o755);
  execFileSync(process.env.OPENUSAGE_NATIVE_PROJECTS_FIXTURE, [workspace, home(f), resolve('crates/openusage-storage/src')], { timeout: 30000 });
}));
