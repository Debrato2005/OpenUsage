// AT-146 (approved scope). OU-AGENT-001, OU-SRC-012, OU-SRC-016, OU-DIST-012, SC-056 item 5, SC-059.
// The journeys play the part of Claude Code: they read its settings file, run the commands that
// OpenUsage added for an event, and pass the documented event on standard input. They never call an
// OpenUsage command by name. Event fields follow https://code.claude.com/docs/en/hooks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { journey, read, step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

const MIN = 60000;
const PRIVATE = 'zz-private-words';
const text = path => readFile(path, 'utf8');
const settingsOf = f => join(f.environment.OPENUSAGE_NATIVE_CLAUDE_DIR, 'settings.json');
const missing = path => access(path).then(() => false, () => true);

async function prepare(f) {
  const bin = join(f.root, 'bin');
  await mkdir(bin, { mode: 0o700 });
  f.application = join(f.root, 'desktop');
  await copyFile(process.env.OPENUSAGE_NATIVE_BINARY, f.application);
  await copyFile(join(dirname(process.env.OPENUSAGE_NATIVE_BINARY), 'openusage'), join(bin, 'openusage'));
  // A signed-in stand-in for Claude Code, for the journey that also uses the status line.
  await writeFile(join(bin, 'claude'), '#!/bin/sh\ncase "$*" in --version) echo 1.0.0;; "auth status") echo \'{"loggedIn":true}\';; *) exit 2;; esac\n', { mode: 0o700 });
  f.environment.PATH = bin + ':/usr/bin:/bin';
  f.environment.HOME = f.root;
  f.environment.OPENUSAGE_NATIVE_CLAUDE_DIR = join(f.root, '.claude');
  await mkdir(f.environment.OPENUSAGE_NATIVE_CLAUDE_DIR, { mode: 0o700 });
}
const original = '{ "theme": "dark",\n  "hooks": {"PreToolUse":[ {"matcher":"Bash","hooks":[{"type":"command","command":"/bin/true"}]} ]},\n  "permissions": {"allow":["Bash(ls)"]} }\n';
const withSettings = content => async f => { await prepare(f); await writeFile(settingsOf(f), content, { mode: 0o600 }); };

// Settings. One switch for each tool, named "<tool> activity".
const switches = d => d.execute(`return [...document.querySelectorAll('[role=switch], input[type=checkbox]')].map(s => ({
  name: (s.getAttribute('aria-label') || (s.id && document.querySelector('label[for="' + s.id + '"]')?.textContent) || s.closest('label')?.textContent || '').trim(),
  on: s.getAttribute('aria-checked') === 'true' || s.checked === true })).filter(s => / activity$/.test(s.name));`);
async function press(d) {
  await d.navigate('settings', 'tools');
  await waitFor(async () => (await switches(d)).some(s => s.name === 'Claude Code activity'), 'the switch "Claude Code activity" in Tools');
  await d.execute(`const target = [...document.querySelectorAll('[role=switch], input[type=checkbox]')].find(s =>
    (s.getAttribute('aria-label') || (s.id && document.querySelector('label[for="' + s.id + '"]')?.textContent) || s.closest('label')?.textContent || '').trim() === 'Claude Code activity');
    target.scrollIntoView({ block: 'center' }); target.focus(); target.click(); return true;`);
}
const isOn = async d => { const s = (await switches(d)).find(x => x.name === 'Claude Code activity'); return s?.on === true; };
const DIALOG = `[...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].find(n => n.getClientRects().length)`;
async function dialog(d) {
  let shown = '';
  await waitFor(async () => !!(shown = await d.execute(`return ${DIALOG}?.innerText ?? '';`)), 'the dialog with the settings change');
  return shown;
}
async function choose(d, name) {
  assert.equal(await d.execute(`const button = [...(${DIALOG}?.querySelectorAll('button') ?? [])].find(b => b.textContent.trim() === arguments[0]);
    if (!button || button.disabled) return false; button.click(); return true;`, [name]), true, `dialog button "${name}"`);
}
async function turnOn(d) {
  await press(d);
  const shown = await dialog(d);
  await choose(d, 'Turn on');
  await waitFor(() => isOn(d), 'activity on', 8000);
  return shown;
}
async function turnOff(d) {
  await press(d);
  await waitFor(async () => !await isOn(d), 'activity off', 8000);
}

// Claude Code: https://code.claude.com/docs/en/hooks#matcher-patterns and #common-input-fields.
const MATCHED = { PreToolUse: 'tool_name', PermissionRequest: 'tool_name', PostToolUse: 'tool_name', PostToolUseFailure: 'tool_name',
  Notification: 'notification_type', SubagentStart: 'agent_type', SubagentStop: 'agent_type', SessionStart: 'source', SessionEnd: 'reason',
  StopFailure: 'error', Interrupt: 'source' };
const matches = (matcher, value) => !matcher || matcher === '*' || new RegExp(/^[\w\s,|-]+$/.test(matcher) ? `^(?:${matcher.replaceAll(/\s*[,|]\s*/g, '|')})$` : matcher).test(value ?? '');
function handlers(settings, event, input) {
  return (settings.hooks?.[event] ?? []).filter(g => matches(g.matcher, input?.[MATCHED[event]])).flatMap(g => g.hooks).filter(h => h.command !== '/bin/true');
}
// Every group that OpenUsage added, whether or not a sample event would match it.
function added(settings, before = JSON.parse(original)) {
  return Object.entries(settings.hooks ?? {}).flatMap(([name, groups]) => {
    const kept = [...(before.hooks?.[name] ?? [])];
    return groups.filter(group => {
      const index = kept.findIndex(old => isDeepStrictEqual(old, group));
      if (index >= 0) kept.splice(index, 1);
      return index < 0;
    }).map(group => ({ name, group }));
  });
}
const flat = words => words.replace(/\s+/g, ' ').trim();
// The dialog gives the event, the matcher and the command of every added group. Arguments keep their boundaries.
function previews(shown, groups) {
  const words = flat(shown);
  for (const { name, group } of groups) {
    assert.match(words, new RegExp(`\\b${name}\\b`), 'the dialog lists ' + name);
    if (group.matcher) assert.ok(words.includes(flat(group.matcher)), `the dialog shows the matcher of ${name}`);
    for (const { command, args } of group.hooks) {
      const whole = !args ? command : args.some(a => a === '' || /[\s"'\\]/.test(a)) ? null : [command, ...args].join(' ');
      assert.ok(words.includes(flat(command)) && (whole === null ? words.includes(flat(JSON.stringify(args))) : words.includes(flat(whole)) || words.includes(flat(JSON.stringify(args)))), `the dialog shows the command of ${name}`);
    }
  }
}
function runHook(f, handler, input) {
  assert.equal(handler.type, 'command', 'OpenUsage opens no network listener for events');
  const options = { cwd: f.root, encoding: 'utf8', input, timeout: 10000, env: { PATH: f.environment.PATH, HOME: f.root, TZ: 'UTC',
    XDG_DATA_HOME: f.dirs.data, XDG_CONFIG_HOME: f.dirs.config, XDG_STATE_HOME: f.dirs.state, XDG_CACHE_HOME: f.dirs.cache, XDG_RUNTIME_DIR: f.dirs.runtime } };
  const result = handler.args ? spawnSync(handler.command, handler.args, options) : spawnSync('/bin/sh', ['-c', handler.command], options);
  // Exit 2 blocks a tool call, and output on success becomes context or a decision. OpenUsage only watches.
  assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', ''], 'the hook must not change the session');
}
let serial = 0;
const event = (session, name, extra = {}) => ({
  session_id: session, transcript_path: `/home/dev/${PRIVATE}/t.jsonl`, cwd: `/home/dev/${PRIVATE}`, permission_mode: 'default', hook_event_name: name,
  ...(/Tool|Permission/.test(name) ? { tool_name: 'mcp__' + PRIVATE + '__run', tool_input: { command: PRIVATE, description: PRIVATE } } : {}),
  ...(/ToolUse/.test(name) ? { tool_use_id: 'toolu_' + ++serial } : {}),
  ...(name === 'SessionStart' ? { source: 'startup' } : {}), ...(name === 'SessionEnd' ? { reason: 'other' } : {}),
  ...(name === 'UserPromptSubmit' ? { prompt: PRIVATE } : {}), ...(name === 'PostToolUse' ? { tool_response: { output: PRIVATE } } : {}),
  ...(name === 'PostToolUseFailure' ? { error: PRIVATE, is_interrupt: false } : {}),
  ...(name === 'Stop' || name === 'SubagentStop' ? { stop_hook_active: false, last_assistant_message: PRIVATE, background_tasks: [], session_crons: [] } : {}),
  ...(name === 'StopFailure' ? { error: 'rate_limit', error_details: PRIVATE, last_assistant_message: PRIVATE } : {}),
  ...(name === 'Notification' ? { notification_type: 'permission_prompt', title: PRIVATE, message: PRIVATE } : {}),
  ...(name === 'Interrupt' ? { source: 'user', reason: 'stop', via: 'terminal' } : {}),
  ...extra,
});
async function deliver(f, ...events) {
  const settings = JSON.parse(await text(settingsOf(f)));
  for (const input of events) for (const handler of handlers(settings, input.hook_event_name, input)) runHook(f, handler, JSON.stringify(input));
}
async function send(d, f, ...events) {
  await deliver(f, ...events);
  await step(d, 'settle');
}
// One tool call: Claude Code reports its start and its end with the same tool_use_id.
function call(session, extra = {}, end = 'PostToolUse') {
  const start = event(session, 'PreToolUse', extra);
  return [start, event(session, end, { ...extra, tool_use_id: start.tool_use_id })];
}
const id = n => `7777777${n}-dddd-4ddd-8ddd-777777777777`;

// Overview, region "Agent activity". Prototype 4 shows it in Sessions, Agents (SC-061). Without saved usage there is
// no Sessions view, and the region stands on the Overview itself. Each session is a list item. Its subagents are list items inside it.
const rows = d => d.execute(`
  const region = [...document.querySelectorAll('section, [role=region]')].find(n => n.getClientRects().length &&
    (n.getAttribute('aria-label') || (n.getAttribute('aria-labelledby') ?? '').split(/\\s+/).map(i => document.getElementById(i)?.textContent ?? '').join(' ')).trim() === 'Agent activity');
  if (!region) {
    const tab = document.querySelector('[data-overview] [data-scene=sessions]'), agents = [...document.querySelectorAll('[data-overview] .stage-options button')].find(b => b.textContent.trim() === 'Agents');
    if (agents) { if (agents.getAttribute('aria-pressed') !== 'true') agents.click(); } else if (tab && tab.getAttribute('aria-pressed') !== 'true') tab.click();
    return null;
  }
  const items = [...region.querySelectorAll('li, [role=listitem]')], parent = n => n.parentElement.closest('li, [role=listitem]');
  const own = n => { const copy = n.cloneNode(true); copy.querySelectorAll('ul, ol, [role=list]').forEach(x => x.remove());
    copy.style.cssText = 'position:absolute'; region.append(copy); const words = copy.innerText; copy.remove(); return words.replace(/\\s+/g, ' ').trim(); };
  const row = n => ({ text: own(n), children: items.filter(c => parent(c) === n).map(row) });
  return items.filter(n => !region.contains(parent(n))).map(row);`);
const STATES = ['Working', 'Awaiting approval', 'Idle', 'Finished', 'Unknown'];
const stateOf = row => STATES.filter(s => new RegExp('\\b' + s + '\\b', 'i').test(row.text)).join('+');
const count = (row, noun) => Number(row.text.match(new RegExp('(\\d+)\\s+' + noun + 's?\\b', 'i'))?.[1] ?? 0);
// `calls` is the total of the tool calls. A new total proves that the page read the states again.
async function until(d, expected, note, calls = null) {
  let seen;
  await waitFor(async () => { seen = await rows(d); return seen && JSON.stringify(seen.map(stateOf).sort()) === JSON.stringify([...expected].sort())
    && (calls === null || seen.reduce((sum, row) => sum + count(row, 'tool call'), 0) === calls); }, note, 8000)
    .catch(error => { throw new Error(`${error.message}: expected ${expected.join(', ')}${calls === null ? '' : ` with ${calls} calls`}; the page shows ${JSON.stringify(seen)}`); });
  return seen;
}
// One session with its state and [requests, tool calls, failures]. The counts prove that the page took in the last events.
async function settled(d, state, counts, note) {
  let seen;
  await waitFor(async () => { seen = await rows(d); return seen?.length === 1 && stateOf(seen[0]) === state &&
    isDeepStrictEqual([count(seen[0], 'request'), count(seen[0], 'tool call'), count(seen[0], 'failure')], counts); }, note, 8000)
    .catch(error => { throw new Error(`${error.message}: expected ${state} with ${counts}; the page shows ${JSON.stringify(seen)}`); });
  return seen[0];
}
async function files(directory, found = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await files(path, found); else if (entry.isFile()) found.push(path);
  }
  return found;
}
async function carrying(f, words) {
  const found = [];
  for (const path of await files(f.root)) if ((await readFile(path)).includes(words)) found.push(path);
  return found;
}

// Off by default. The dialog shows the exact change first. Each state needs its own event.
await journey('states', async (d, _, f) => {
  const account = { id: '10000000-0000-4000-8000-000000000001', label: 'Fixture', provider: 'atlas', durationMs: 1000, plan: 'Pro', usedPercent: 25 };
  await step(d, 'setup', { accounts: [account] });
  await step(d, 'advance', { ms: MIN });
  await d.navigate('overview');
  assert.equal(await rows(d), null, 'no activity region while every tool is off');
  await press(d);
  assert.ok((await switches(d)).every(s => !s.on), 'every tool starts off');
  const shown = await dialog(d);
  assert.equal(await text(settingsOf(f)), original, 'no change before consent');
  await choose(d, 'Cancel');
  await waitFor(async () => !await d.execute(`return !!${DIALOG};`), 'closed dialog');
  assert.equal(await isOn(d), false);
  assert.equal(await text(settingsOf(f)), original, 'Cancel changes nothing');
  const confirmed = await turnOn(d);
  assert.deepEqual((await switches(d)).filter(s => s.on).map(s => s.name), ['Claude Code activity'], 'consent covers one tool');
  const settings = JSON.parse(await text(settingsOf(f)));
  const before = JSON.parse(original);
  assert.deepEqual([settings.theme, settings.permissions], [before.theme, before.permissions]);
  assert.ok(settings.hooks.PreToolUse.some(g => isDeepStrictEqual(g, before.hooks.PreToolUse[0])), 'the existing hook stays');
  assert.ok(shown.includes(settingsOf(f)), 'the dialog names the file');
  assert.ok(confirmed.includes(settingsOf(f)), 'the confirming dialog names the file');
  assert.ok(added(settings).length, 'hooks were added');
  previews(shown, added(settings));
  previews(confirmed, added(settings));
  const quota = await read(d, 'load_profile_quota', { profileId: account.id });
  await d.navigate('overview');
  const s = id(1);
  await send(d, f, event(s, 'SessionStart'), event(s, 'UserPromptSubmit'));
  await until(d, ['Working'], 'a prompt starts work');
  await send(d, f, ...call(s));
  const ask = event(s, 'PreToolUse');
  await send(d, f, ask, event(s, 'PermissionRequest'));
  await until(d, ['Awaiting approval'], 'a permission request waits');
  assert.equal(await d.execute(`return [...document.querySelectorAll('button')].some(b => b.getClientRects().length && /\\b(approve|allow|deny)\\b/i.test(b.textContent));`), false, 'OpenUsage never answers an approval');
  await send(d, f, event(s, 'PostToolUse', { tool_use_id: ask.tool_use_id }));
  await until(d, ['Working'], 'the approved tool ran');
  await send(d, f, ...call(s, {}, 'PostToolUseFailure'));
  const working = await settled(d, 'Working', [1, 3, 1], 'a failed tool does not end the turn');
  assert.match(working.text, /Claude Code/);
  // A sandboxed command that asks for network access has only the notification.
  const network = event(s, 'PreToolUse');
  await send(d, f, network);
  await settled(d, 'Working', [1, 4, 1], 'a fourth tool call');
  await send(d, f, event(s, 'Notification'));
  await settled(d, 'Awaiting approval', [1, 4, 1], 'an approval notification alone waits');
  await send(d, f, event(s, 'PostToolUse', { tool_use_id: network.tool_use_id }));
  await settled(d, 'Working', [1, 4, 1], 'the result ends the wait');
  await send(d, f, event(s, 'Stop'));
  await until(d, ['Idle'], 'the turn ended, the session did not');
  await send(d, f, event(s, 'UserPromptSubmit'), event(s, 'Stop'), event(s, 'Notification', { notification_type: 'idle_prompt' }));
  await settled(d, 'Idle', [2, 4, 1], 'another notification is no approval');
  await send(d, f, event(s, 'UserPromptSubmit'), event(s, 'PreToolUse'), event(s, 'PermissionRequest'), event(s, 'Interrupt'));
  await settled(d, 'Idle', [3, 5, 1], 'an interrupt ends the wait for approval');
  await send(d, f, event(s, 'UserPromptSubmit'), event(s, 'StopFailure'));
  await settled(d, 'Idle', [4, 5, 2], 'an API error ends the turn and does not finish the session');
  await send(d, f, event(s, 'SessionEnd'));
  await until(d, ['Finished'], 'only the end of the session finishes it');
  assert.deepEqual(await read(d, 'load_profile_quota', { profileId: account.id }), quota, 'activity never changes quota or pace');
}, withSettings(original));

// AT-146: a stalled source. Time alone gives Unknown, never Finished or Idle.
await journey('silence', async (d, restart, f) => {
  await turnOn(d);
  await d.navigate('overview');
  const started = Date.parse('2026-12-19T01:00:00Z'); // The default start time of the fixture.
  await send(d, f, event(id(1), 'UserPromptSubmit'), event(id(2), 'UserPromptSubmit'), event(id(2), 'PermissionRequest'),
    event(id(3), 'UserPromptSubmit'), event(id(3), 'Stop'), event(id(4), 'UserPromptSubmit'), event(id(4), 'SessionEnd'));
  await until(d, ['Working', 'Awaiting approval', 'Idle', 'Finished'], 'four sessions');
  await step(d, 'advance', { ms: 5 * MIN });
  // The fifth session proves that the page read the states again after the five minutes.
  await send(d, f, event(id(5), 'UserPromptSubmit'));
  await until(d, ['Working', 'Awaiting approval', 'Idle', 'Finished', 'Working'], 'five quiet minutes keep the last state');
  await step(d, 'advance', { ms: 9 * MIN });
  await send(d, f, ...call(id(5)));
  await until(d, ['Working', 'Awaiting approval', 'Idle', 'Finished', 'Working'], 'fourteen quiet minutes keep the last state', 1);
  await step(d, 'advance', { ms: 2 * MIN });
  await send(d, f, ...call(id(5)));
  await until(d, ['Unknown', 'Unknown', 'Unknown', 'Finished', 'Working'], 'sixteen quiet minutes', 2);
  await step(d, 'advance', { ms: 20 * MIN });
  await until(d, ['Unknown', 'Unknown', 'Unknown', 'Unknown', 'Finished'], 'every session is quiet');
  await send(d, f, ...call(id(1)));
  await until(d, ['Working', 'Unknown', 'Unknown', 'Unknown', 'Finished'], 'a new event ends the silence', 3);
  // The app was closed for two hours. It saw nothing, so it claims nothing.
  f.clock = '2026-12-19T03:30:00Z';
  d = await restart();
  await d.navigate('settings', 'tools');
  await waitFor(() => isOn(d), 'consent stays after a restart');
  await d.navigate('overview');
  await step(d, 'settle');
  await until(d, ['Unknown', 'Unknown', 'Unknown', 'Unknown', 'Finished'], 'a restart keeps every session and claims no live state', 3);
  // Five minutes before the first session is a day old. The sixth session proves that the page read the list again.
  await step(d, 'advance', { ms: started + 24 * 60 * MIN - 5 * MIN - Date.parse(f.clock) });
  await send(d, f, event(id(6), 'UserPromptSubmit'));
  await until(d, ['Unknown', 'Unknown', 'Unknown', 'Unknown', 'Finished', 'Working'], 'every session stays for a day', 3);
  await step(d, 'advance', { ms: 25 * 60 * MIN });
  await waitFor(async () => (await rows(d))?.length === 0, 'an empty region after the last session is a day old', 8000);
}, withSettings(original));

// Subagents. A session counts each call once, also when it belongs to a subagent or arrives twice.
await journey('subagents', async (d, _, f) => {
  await turnOn(d);
  await d.navigate('overview');
  const s = id(1), a = { agent_id: 'agent-a', agent_type: PRIVATE }, b = { agent_id: 'agent-b', agent_type: 'Explore' };
  const first = call(s, a), other = call(id(2));
  await send(d, f, event(s, 'UserPromptSubmit'), ...call(s), event(s, 'SubagentStart', a), event(s, 'SubagentStart', b), ...first, ...first, ...call(s, a), ...call(s, b),
    event(id(2), 'UserPromptSubmit'), ...other);
  // One snapshot has every session with its state and calls, and the same for its subagents.
  const tree = async (expected, note) => {
    const shape = row => [stateOf(row), count(row, 'tool call'), row.children.map(c => [stateOf(c), count(c, 'tool call')]).sort()];
    let seen;
    await waitFor(async () => { seen = await rows(d); return seen && isDeepStrictEqual(seen.map(shape).sort(), expected); }, note, 8000)
      .catch(error => { throw new Error(`${error.message}; the page shows ${JSON.stringify(seen)}`); });
  };
  // One own call and three subagent calls, each once. The other session stays separate.
  await tree([['Working', 1, []], ['Working', 4, [['Working', 1], ['Working', 2]]]], 'two subagents in their own session');
  // Claude Code also reports the end of helpers that never started. They are not subagents of the person's work.
  await send(d, f, event(s, 'SubagentStop', a), event(s, 'SubagentStop', { agent_id: 'agent-helper', agent_type: '' }));
  await tree([['Working', 1, []], ['Working', 4, [['Finished', 2], ['Working', 1]]]], 'one subagent finished');
  await send(d, f, event(s, 'Stop'));
  await tree([['Idle', 4, [['Finished', 2], ['Working', 1]]], ['Working', 1, []]], 'the background subagent goes on');
}, withSettings(original));

// The hook stays silent and harmless in every case, and keeps private text out of every file.
await journey('hook-safety', async (d, restart, f) => {
  await turnOn(d);
  const settings = JSON.parse(await text(settingsOf(f))), cli = join(f.root, 'bin/openusage');
  const installed = added(settings).flatMap(({ name, group }) => group.hooks.map(h => [h, event(id(1), name)]));
  assert.ok(installed.some(([, input]) => input.hook_event_name === 'Notification'), 'a handler for the approval notification');
  assert.ok(installed.length >= 7, 'handlers for the events that the states need');
  await d.stop();
  for (const [handler, input] of installed) runHook(f, handler, JSON.stringify(input));
  assert.deepEqual(await carrying(f, PRIVATE), [], 'no message, command, path or tool name is written');
  for (const [handler, input] of installed) for (const broken of ['{ "session_id": ', '', '[]', JSON.stringify({ ...input, padding: 'x'.repeat(2 << 20) })]) runHook(f, handler, broken);
  await rename(cli, cli + '.away');
  for (const [handler, input] of installed) runHook(f, handler, JSON.stringify(input));
  await rename(cli + '.away', cli);
  d = await restart();
  await d.navigate('overview');
  await step(d, 'settle');
  await deliver(f, event(id(2), 'UserPromptSubmit', { session_title: PRIVATE }), event(id(2), 'SubagentStart', { agent_id: 'agent-a', agent_type: PRIVATE }));
  await step(d, 'settle');
  await waitFor(async () => (await rows(d))?.some(r => r.children.length), 'a session after the restart', 8000);
  assert.equal(await d.execute('return document.documentElement.outerHTML.includes(arguments[0]);', [PRIVATE]), false);
  assert.deepEqual(await carrying(f, PRIVATE), []);
}, withSettings(original));

// Turning activity off restores the file, drops everything and refuses a session that still runs the old hook.
await journey('withdraw', async (d, _, f) => {
  await turnOn(d);
  await d.navigate('overview');
  await send(d, f, event(id(1), 'UserPromptSubmit'));
  await until(d, ['Working'], 'one session');
  const old = JSON.parse(await text(settingsOf(f)));
  await deliver(f, event(id(3), 'UserPromptSubmit'));
  await turnOff(d);
  assert.equal(await text(settingsOf(f)), original, 'the original file, byte for byte');
  await d.navigate('overview');
  await waitFor(async () => await rows(d) === null, 'no activity region');
  const late = event(id(2), 'UserPromptSubmit');
  for (const handler of handlers(old, late.hook_event_name, late)) runHook(f, handler, JSON.stringify(late));
  await step(d, 'settle');
  for (const session of [id(1), id(2), id(3)]) assert.deepEqual(await carrying(f, session), [], 'no event stays after withdrawal');
  await turnOn(d);
  await d.navigate('overview');
  await send(d, f, event(id(4), 'UserPromptSubmit'));
  await until(d, ['Working'], 'only the new session');
  // A later change by the person survives Undo.
  const edited = JSON.parse(await text(settingsOf(f)));
  await writeFile(settingsOf(f), JSON.stringify({ ...edited, theme: 'light', language: 'fr' }));
  await turnOff(d);
  assert.deepEqual(JSON.parse(await text(settingsOf(f))), { ...JSON.parse(original), theme: 'light', language: 'fr' });
}, withSettings(original));

await journey('no-settings-file', async (d, _, f) => {
  await turnOn(d);
  assert.ok(Object.keys(JSON.parse(await text(settingsOf(f))).hooks).length);
  await turnOff(d);
  assert.equal(await missing(settingsOf(f)), true, 'no file before, no file after');
  // A file that OpenUsage cannot read safely stays as it is.
  await writeFile(settingsOf(f), '{ "theme": "dark", // mine\n}');
  await press(d);
  await d.execute(`[...(${DIALOG}?.querySelectorAll('button') ?? [])].find(b => b.textContent.trim() === 'Turn on')?.click(); return true;`);
  await waitFor(() => d.execute(`return [...document.querySelectorAll('[role=alert]')].some(n => n.getClientRects().length && n.innerText.trim());`), 'a visible error', 8000);
  assert.equal(await isOn(d), false);
  assert.equal(await text(settingsOf(f)), '{ "theme": "dark", // mine\n}');
}, prepare);

// The status line and the activity hooks share one settings file. Removing either leaves the other.
for (const first of ['status line', 'activity']) {
  await journey('with-status-line-' + first.replace(' ', '-'), async (d, _, f) => {
    const view = await read(d, 'create_profile', { provider: 'claude', label: 'Shared' });
    const profileId = view.profiles.find(p => p.label === 'Shared').id;
    const install = async () => assert.equal((await read(d, 'install_claude_statusline_hook', { profileId, scope: 'default', confirmed: true })).hookInstalled, true);
    if (first === 'activity') { await turnOn(d); await install(); await turnOff(d); }
    else { await install(); await turnOn(d); await read(d, 'uninstall_claude_statusline_hook', { profileId }); }
    const now = JSON.parse(await text(settingsOf(f)));
    if (first === 'activity') {
      assert.match(now.statusLine.command, /openusage/);
      assert.deepEqual(now.hooks, JSON.parse(original).hooks);
      await read(d, 'uninstall_claude_statusline_hook', { profileId });
    } else {
      assert.equal(now.statusLine, undefined);
      await d.navigate('overview');
      await send(d, f, event(id(1), 'UserPromptSubmit'));
      await until(d, ['Working'], 'activity still works');
      await turnOff(d);
    }
    assert.deepEqual(JSON.parse(await text(settingsOf(f))), JSON.parse(original));
  }, withSettings(original));
}

// OU-DIST-012. The uninstall command removes the activity hooks too.
await journey('uninstall', async (d, _, f) => {
  await turnOn(d);
  await d.stop();
  const result = spawnSync(join(f.root, 'bin/openusage'), ['uninstall', '--integrations'], { encoding: 'utf8', timeout: 20000,
    env: { PATH: f.environment.PATH, HOME: f.root, TZ: 'UTC', XDG_DATA_HOME: f.dirs.data, XDG_CONFIG_HOME: f.dirs.config, XDG_STATE_HOME: f.dirs.state, XDG_CACHE_HOME: f.dirs.cache, XDG_RUNTIME_DIR: f.dirs.runtime } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await text(settingsOf(f)), original);
}, withSettings(original));
