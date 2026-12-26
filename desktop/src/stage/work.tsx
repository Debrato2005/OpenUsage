import { useEffect, useState, type ReactNode } from 'react';
import { AgentActivity, AgentGate, agentStates, sessionName } from '../agent-activity';
import { Button } from '../components/ui/button';
import type { AgentState, LocalSession } from '../contracts';
import { dollars, monthDay } from '../local-usage';
import { allTools, localLogToolNames, type LocalLogTool } from '../local-tools';
import { Stepper } from '../machine/parts';
import { duration, minutesOf, sessionKey } from '../report/session-field';
import { TipRow, TipTitle } from '../viz';
import type { Sample } from '../workbench/contract';
import { addDays, at, span, toolOf, weekdayOf } from './facts';
import type { Line, Place, Target } from './field';
import { bar, biggest, columns, dayName, exact, hourName, inZone, laneText, leader, short, type Bar } from './kit';
import { keysFor, larger, level, px, rack, side, unitFor } from './keys';
import { valueAt } from './left';
import { sessionsOf } from './pictures';
import { amountsOf, lastDay, na, none, noUsage, oneKey, phone, range, source, sum, tint, unitOf, waiting, type Hit, type Label, type Layout, type Part, type Scope } from './scenes';
import { shared } from './side';

type Clock = { date: string; hour: number };
const clocks = new Map<string, Clock>();
/** A moment as a day and a decimal hour in the zone of the logs. */
function clockOf(time: number, zone: string): Clock {
  const key = `${zone}${time}`; let out = clocks.get(key);
  if (!out) {
    const p = Object.fromEntries(inZone(zone, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(time).map(x => [x.type, x.value]));
    if (clocks.size > 20_000) clocks.clear();
    clocks.set(key, out = { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 + Number(p.minute) / 60 });
  }
  return out;
}
const minuteText = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round(hour % 1 * 60)).padStart(2, '0')}`;
type Timed = { x: LocalSession; from: Clock; to: Clock; amount: bigint };
/** The sessions that have a time and an amount. The rest is counted, and never drawn at a guessed place. */
function timed(s: Scope, list: LocalSession[]) {
  const { view, measure } = s, out: Timed[] = []; let untimed = 0, unpriced = 0;
  for (const x of list) {
    const amount = measure === 'value' ? x.estimatedValueUsdMicros === null ? null : BigInt(x.estimatedValueUsdMicros) : BigInt(x.totalTokens), end = x.endUtc ?? x.startUtc;
    if (amount === null) unpriced++; else if (end === null) untimed++; else { const to = clockOf(Date.parse(end), view.timeZone); out.push({ x, amount, to, from: x.startUtc === null ? to : clockOf(Date.parse(x.startUtc), view.timeZone) }); }
  }
  const note = <>{unpriced > 0 && <span className="stage-note">{exact.format(unpriced)}: value not available</span>}{untimed > 0 && <span className="stage-note">{exact.format(untimed)}: time not available</span>}</>;
  return { list: out.sort((a, b) => a.from.date === b.from.date ? a.from.hour - b.from.hour : a.from.date < b.from.date ? -1 : 1), note };
}
const inkOf = (s: Scope, tool: LocalLogTool) => s.pin?.startsWith('model:') ? s.ink(s.pin) : tint(tool);
const toolsIn = (list: Timed[]) => amountsOf(list.map(e => new Map([[e.x.tool, e.amount]])));
const count = (n: number) => `${exact.format(n)} ${n === 1 ? 'session' : 'sessions'}`;
const mixed = (s: Scope) => s.pin?.startsWith('model:') && <span className="stage-note">All of {localLogToolNames[toolOf(s.pin)]}</span>;
const sessionRow = ({ x, from, to }: Timed, u: { exact: (v: bigint) => string }, amount: bigint) => <TipRow key={sessionKey(x)} ink={tint(x.tool)} name={<><bdi>{x.project ?? localLogToolNames[x.tool]}</bdi>, {x.startUtc === null ? minuteText(to.hour) : `${minuteText(from.hour)} to ${minuteText(to.hour)}`}</>} value={u.exact(amount)} />;

type Cell = { tools: Map<LocalLogTool, bigint>; list: Timed[] };
/** When you worked: a day in each column and the hours from top to bottom. A brighter key holds more. */
export function grid(s: Scope): Layout {
  const { w, h, view } = s, u = unitOf(s), { list, note } = timed(s, sessionsOf(s));
  if (!list.length) return none(w, h, s.facts.daysReady || s.facts.failed ? view.sessions.length ? <>{na}{note}</> : noUsage : 'Loading…');
  const length = span(view.startDate, view.endDate), step = length > 62 ? 7 : 1, n = Math.ceil(length / step), ph = phone(w), l = ph ? 40 : 52, right = 14, t = 14, b = 26, W = w - l - right, H = h - t - b;
  let best = { per: 1, pitch: 1, fill: 0 };
  for (const per of [1, 2, 3]) { const pitch = px(Math.min(W / n, H / (24 * per))), fill = pitch * pitch * n * per; if (fill > best.fill * 1.02) best = { per, pitch, fill }; }
  const { per, pitch } = best, rows = 24 * per, size = side(pitch), x0 = l + (W - n * pitch) / 2, y0 = t + (H - rows * pitch) / 2, cells = new Map<number, Cell>();
  const place = (c: Clock) => ((span(view.startDate, c.date) - 1) * 24 + c.hour) * per;
  for (const e of list) {
    const a = Math.floor(place(e.from)), z = Math.max(a + 1, Math.ceil(place(e.to))), share = e.amount / BigInt(z - a);
    for (let k = Math.max(0, a); k < Math.min(z, length * rows); k++) {
      const id = Math.floor(Math.floor(k / rows) / step) * rows + k % rows, cell: Cell = cells.get(id) ?? { tools: new Map(), list: [] };
      cell.tools.set(e.x.tool, (cell.tools.get(e.x.tool) ?? 0n) + share); if (cell.list.at(-1) !== e) cell.list.push(e); cells.set(id, cell);
    }
  }
  const most = Number(s.hold('sessions', biggest([...cells.values()].map(c => sum(c.tools.values())))) || 1n), targets: Target[] = [], bed: Place[] = [], labels: Label[] = [], hits: Hit[] = [], totals = new Map<string, bigint>();
  rack(bed, x0, y0, n, rows, pitch);
  for (const [id, cell] of cells) {
    const j = Math.floor(id / rows), i = id % rows, x = x0 + j * pitch, y = y0 + i * pitch, from = addDays(view.startDate, j * step), to = lastDay(from, step, view.endDate), lead = leader(cell.tools)!;
    targets.push({ id: `${j},${i}`, x: x + pitch / 2, y: y + pitch / 2, s: size, ink: inkOf(s, lead), a: level(Math.max(.001, Math.sqrt(Number(sum(cell.tools.values())) / most))), key: `tool:${lead}`, tool: lead });
    hits.push({ area: { x, y, w: pitch, h: pitch }, run: () => step === 1 ? s.go('sessions', 'day', from) : s.select(from, to), tip: () => <><TipTitle>{step === 1 ? dayName(from) : range(from, to)}</TipTitle>{cell.list.slice(0, 4).map(e => sessionRow(e, u, e.amount))}{cell.list.length > 4 && <TipRow name={`${cell.list.length - 4} more`} value="" />}</> });
  }
  for (let hour = 0; hour <= 24; hour += 3) labels.push({ id: `y${hour}`, x: x0 - 9, y: y0 + hour * per * pitch, ax: 1, ay: .5, look: 'axis', node: hourName(hour % 24) });
  const stride = Math.max(1, Math.ceil(56 / pitch)); for (let j = 0; j < n; j += stride) if (!j || j < n - stride * .4) labels.push({ id: `x${j}`, x: x0 + (j + .5) * pitch, y: y0 + rows * pitch + 6, ax: j ? .5 : .2, look: 'axis', node: monthDay(addDays(view.startDate, j * step)) });
  for (const e of list) totals.set(e.to.date, (totals.get(e.to.date) ?? 0n) + e.amount);
  return { targets, bed, lines: [], labels, hits, sort: 'grid', amounts: toolsIn(list), caption: <><b>{count(list.length)}</b>, {u.exact(sum(list.map(e => e.amount)))} {u.word}{mixed(s)}{note}</>, unit: <><i className="unit-key" />One key, {per === 1 ? '1 hour' : `${60 / per} min`}{step > 1 && ', by week'}</>, summary: `${u.Word} of the sessions by day and hour`, head: ['Day', u.Word], rows: [...totals].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([date, v]) => [date, u.exact(v)]) };
}

/** The sessions of one day, each project in its own lane. The keys of two sessions at one time stand on each other. */
export function oneDay(s: Scope): Layout {
  const { w, h, view, facts } = s, u = unitOf(s), date = s.day ?? view.endDate, step = <Stepper label="Day" text={dayName(date).replace(/, \d{4}$/, '')} back={['Day before', date > view.startDate]} on={['Day after', date < view.endDate]} onStep={by => s.go('sessions', 'day', addDays(date, by))} />;
  const kept = new Set(sessionsOf(s).map(sessionKey)), { list, note } = timed(s, (facts.days.get(date)?.sessions ?? []).filter(x => kept.has(sessionKey(x))));
  if (!list.length) return { ...none(w, h, facts.days.has(date) ? <><b>{count(0)}</b>, {monthDay(date)}{note}</> : facts.failed || facts.daysReady ? <>{facts.failed ? na : 'No saved usage'}, {monthDay(date)}</> : 'Loading…'), amounts: new Map(), extra: step };
  const lane = (x: LocalSession) => x.project === null ? `tool:${x.tool}` : `project:${x.tool}:${x.project}`, lanes = [...new Set(list.map(e => lane(e.x)))].sort((a, b) => sum(list.filter(e => lane(e.x) === b).map(e => e.amount)) > sum(list.filter(e => lane(e.x) === a).map(e => e.amount)) ? 1 : -1), n = lanes.length, cut = shared(lanes.filter(k => k.startsWith('project:')).map(k => k.split(':').slice(2).join(':')));
  const ph = phone(w), l = ph ? 100 : 140, right = 16, t = 16, b = 28, W = w - l - right, H = h - t - b, per = [4, 3, 2].find(p => px(W / (24 * p)) >= (ph ? 7 : 8)) ?? 1, pitch = px(Math.min(W / (24 * per), 30)), across = 24 * per, gap = ph ? 10 : 16, deep = Math.max(2, Math.floor((H - (n - 1) * gap) / n / pitch)), need = t + b + n * 2 * pitch + (n - 1) * gap, x0 = l + (W - across * pitch) / 2, y0 = t + Math.max(0, H - n * deep * pitch - (n - 1) * gap) / 2, size = side(pitch);
  const blocks = list.map(e => { const a = Math.max(0, Math.min(across - 1, Math.floor((e.from.date < date ? 0 : e.from.hour) * per))), z = Math.min(across, Math.max(a + 1, Math.ceil((e.to.date > date ? 24 : e.to.hour) * per))); return { e, a, z, row: lanes.indexOf(lane(e.x)) }; });
  // Every key takes the lowest free place in the time of its session. Where a time is full, a session takes the place beside it.
  const fill = (unit: bigint, spill: boolean) => {
    const heights = lanes.map(() => new Array<number>(across).fill(0)), out: { block: number; column: number; row: number }[] = [];
    for (const [i, { e, a, z, row }] of blocks.entries()) for (let k = keysFor(e.amount, unit), from = a, to = z; k > 0;) {
      const own = heights[row]!; let column = from; for (let c = from; c < to; c++) if (own[c]! < own[column]!) column = c;
      if (own[column]! < deep) { out.push({ block: i, column, row: own[column]!++ }); k--; } else if (!spill) return null; else if (from === 0 && to === across) break; else { from = Math.max(0, from - 1); to = Math.min(across, to + 1); }
    }
    return out;
  };
  let unit = unitFor(sum(list.map(e => e.amount)) || 1n, 900), keys = fill(unit, false); for (let round = 0; !keys && round < 40; round++) { const next = larger(unit); keys = fill(next, false); if (keys || blocks.every(x => keysFor(x.e.amount, next) === 1)) { unit = next; break; } unit = next; } keys ??= fill(unit, true)!;
  const bed: Place[] = [], labels: Label[] = [], tall = deep * pitch, y = (row: number) => y0 + row * (tall + gap);
  lanes.forEach((key, i) => {
    rack(bed, x0, y(i), across, deep, pitch);
    const known = key.startsWith('project:'), name = known ? key.split(':').slice(2).join(':').slice(cut) : localLogToolNames[toolOf(key)], all = sum(list.filter(e => lane(e.x) === key).map(e => e.amount));
    labels.push({ id: `lane:${key}`, x: 14, y: y(i) + tall / 2, ay: .5, look: 'lane', width: l - 24, focus: key, pin: key, node: laneText(name, known ? u.compact(all) : 'Project not available', tall + gap, u.compact(all)) });
  });
  const hits: Hit[] = blocks.map(({ e }) => ({ run: () => s.toggle(sessionKey(e.x)), tip: () => <><TipTitle><bdi>{e.x.project ?? localLogToolNames[e.x.tool]}</bdi></TipTitle><TipRow ink={tint(e.x.tool)} name={localLogToolNames[e.x.tool]} value={u.exact(e.amount)} /><TipRow name="Time" value={e.x.startUtc === null ? `Ended ${minuteText(e.to.hour)}` : `${minuteText(e.from.hour)} to ${minuteText(e.to.hour)}`} /><TipRow name="Duration" value={duration(minutesOf(e.x))} />{!u.value && <TipRow name="Estimated value" value={e.x.estimatedValueUsdMicros === null ? na : dollars(e.x.estimatedValueUsdMicros)} />}</> }));
  const targets = keys.map(({ block, column, row }, i): Target => { const { e, row: own } = blocks[block]!; return { id: `${sessionKey(e.x)}${i}`, x: x0 + (column + .5) * pitch, y: y(own) + tall - (row + .5) * pitch, s: size, ink: inkOf(s, e.x.tool), hit: block, key: sessionKey(e.x), group: lane(e.x), tool: e.x.tool }; });
  for (let hour = 0; hour <= 24; hour += ph ? 6 : 3) labels.push({ id: `x${hour}`, x: x0 + hour * per * pitch, y: y(n - 1) + tall + 7, ax: hour === 24 ? 1 : hour ? .5 : 0, look: 'axis', node: hourName(hour % 24) });
  return { targets, bed, lines: [], labels, hits, need, sort: date, amounts: toolsIn(list), extra: step, caption: <><b>{count(list.length)}</b>, {u.exact(sum(list.map(e => e.amount)))} {u.word}, {monthDay(date)}{mixed(s)}{note}</>, unit: oneKey(unit, u), summary: `Sessions of ${date}`, head: ['Session', u.Word], rows: list.map(e => [`${e.x.project ?? localLogToolNames[e.x.tool]}, ${minuteText(e.from.hour)}`, u.exact(e.amount)]) };
}

const glow: Record<AgentState, number> = { working: 1, awaiting_approval: 1, idle: .32, finished: .54, unknown: .22 };
/** The tool calls of each session. A white lane is a session that waits for you. */
export function agents(s: Scope): Layout {
  const { w, h } = s, view = s.agents?.view;
  if (!view) return waiting(w, h);
  if (!view.enabled) return { ...none(w, h, null), legend: <></>, side: { kind: 'gate', node: <AgentGate onChange={s.agents!.set} /> } };
  const card = { kind: 'list' as const, at: 'end' as const, width: 282, node: <AgentActivity view={view} /> };
  if (!view.sessions.length) return { ...none(w, h, 'No sessions'), legend: <></>, side: card };
  const lanes = view.sessions.flatMap(x => [{ id: x.id, name: sessionName(x.id), state: x.state, calls: x.toolCalls, failed: x.failures, sub: false }, ...x.agents.map((a, i) => ({ id: `${x.id}/${a.id}`, name: `Subagent ${i + 1}`, state: a.state, calls: a.toolCalls, failed: a.failures, sub: true }))]);
  const ph = phone(w), l = ph ? 104 : 142, right = ph ? 12 : 304, t = ph ? 12 : 22, n = lanes.length, W = w - l - right, H = h - 2 * t, gap = ph ? 8 : 14, deep = (sub: boolean) => sub ? 2 : 4, all = sum(lanes.map(x => BigInt(deep(x.sub)))), rows = Number(all), least = ph ? 7 : 8, need = 2 * t + rows * least + (n - 1) * gap, pitch = px(Math.max(least, Math.min((H - (n - 1) * gap) / rows, W / 24, 20))), across = Math.floor(W / pitch), size = side(pitch), most = Math.max(1, ...lanes.map(x => x.calls / deep(x.sub)));
  let unit = 1; while (most / unit > across) unit = unit === 1 ? 2 : unit === 2 ? 5 : unit * 2;
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = []; let y = Math.max(t, (h - rows * pitch - (n - 1) * gap) / 2), parent = 0;
  for (const x of lanes) {
    const d = deep(x.sub), high = d * pitch, keys = x.calls ? Math.max(1, Math.round(x.calls / unit)) : 0;
    rack(bed, l, y, across, d, pitch);
    for (let i = 0; i < keys; i++) targets.push({ id: `${x.id}${i}`, x: l + (Math.floor(i / d) + .5) * pitch, y: y + (d - i % d - .5) * pitch, s: size, ink: x.state === 'awaiting_approval' ? 'other' : tint('claude'), a: glow[x.state] });
    if (x.sub) lines.push({ kind: 'line', a: [20, parent], b: [20, y + high / 2], width: 1.2 }, { kind: 'line', a: [20, y + high / 2], b: [28, y + high / 2], width: 1.2 }); else parent = y + high / 2 + 10;
    labels.push({ id: `lane:${x.id}`, x: x.sub ? 33 : 14, y: y + high / 2, ay: .5, look: 'lane', width: l - (x.sub ? 40 : 22), node: x.sub ? x.name : <b>{x.name}</b> });
    hits.push({ area: { x: l - 2, y: y - 3, w: across * pitch + 4, h: high + 6 }, tip: () => <><TipTitle>{x.name}</TipTitle><TipRow name={agentStates[x.state]} value="" /><TipRow ink={tint('claude')} name="Tool calls" value={exact.format(x.calls)} /><TipRow name="Failed" value={exact.format(x.failed)} /></> });
    y += high + gap;
  }
  const waits = lanes.filter(x => x.state === 'awaiting_approval').length, works = lanes.filter(x => x.state === 'working').length;
  return { targets, bed, lines, labels, hits, need, side: card, caption: [works && `${works} working`, waits && `${waits} awaiting approval`].filter(Boolean).join(', ') || 'No session works now', unit: <><i className="unit-key" />One key, {unit === 1 ? '1 tool call' : `${unit} tool calls`}{waits > 0 && <><i className="unit-key" data-ink="other" />Awaiting approval</>}</>,
    legend: <>{Object.entries(agentStates).flatMap(([state, name]) => { const own = lanes.filter(x => x.state === state).length; return own ? [<span key={state} className="rim-name">{name} <b>{own}</b></span>] : []; })}</>, summary: 'Tool calls of each session', head: ['Session', 'Tool calls'], rows: lanes.map(x => [`${x.name}, ${agentStates[x.state]}`, exact.format(x.calls)]) };
}

type Block = { key: string; start: number; end: number | null; own: { profile: string; id: string }[] };
const near = (a: number | null, b: number | null) => a === b || a !== null && b !== null && Math.abs(a - b) < 60_000;
/** The work blocks of every account. Blocks that start and end together are one. */
function blocksOf(s: Scope): Block[] {
  const all = Object.entries(s.work?.reports ?? {}).flatMap(([profile, report]) => report.blocks.map(b => ({ profile, ...b }))).sort((a, b) => b.start - a.start), out: Block[] = [];
  for (const b of all) { const last = out.find(x => near(x.start, b.start) && near(x.end, b.end)); if (last) last.own.push({ profile: b.profile, id: b.id }); else out.push({ key: b.id, start: b.start, end: b.end, own: [{ profile: b.profile, id: b.id }] }); }
  return out;
}
const long = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
/** The time since a block started, one step each second. */
function Running({ since }: { since: number }) {
  const [now, set] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => set(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <>{[s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':')}</>;
}
const moved = (out: Pick<Layout, 'targets' | 'bed' | 'lines' | 'labels' | 'hits'>, dx: number, dy: number) => ({
  targets: out.targets.map(t => t && { ...t, x: t.x + dx, y: t.y + dy }), bed: (out.bed ?? []).map(p => ({ ...p, x: p.x + dx, y: p.y + dy })), lines: out.lines.map((l): Line => ({ ...l, a: [l.a[0] + dx, l.a[1] + dy], b: l.kind === 'line' ? [l.b[0] + dx, l.b[1] + dy] : l.b })),
  labels: out.labels.map(l => ({ ...l, x: l.x + dx, y: l.y + dy })), hits: out.hits.map(hit => hit.area && !('cx' in hit.area) ? { ...hit, area: { ...hit.area, x: hit.area.x + dx, y: hit.area.y + dy } } : hit),
});
/** What each limit had at the start and at the end of a work block, and the tokens of its hours. */
export function blocks(s: Scope): Layout {
  const { w, h, view, facts, work, limits = [] } = s, now = s.now ?? Date.now(), u = unitOf(s), list = blocksOf(s), live = list.find(b => b.end === null), zone = view.dated ? view.timeZone : 'UTC', stamp = (t: number, o: Intl.DateTimeFormatOptions) => inZone(zone, o).format(t), hm: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  const bound = Object.values(work?.reports ?? {}).filter(r => r.bindingId);
  const act = async () => { if (!work) return; if (live) for (const b of live.own) await work.change(b.profile, { kind: 'end', id: b.id }); else for (const r of bound) await work.change(r.profileId, { kind: 'start', bindingId: r.bindingId! }); };
  const extra = <Button className="stage-key" variant="outline" disabled={!work || work.pending || !live && !bound.length} onClick={() => { void act(); }}>{live ? 'End block' : 'Start block'}</Button>;
  const b = list.find(x => x.own.some(o => o.id === s.spot?.block)) ?? list[0];
  const card = { kind: 'list' as const, at: 'start' as const, width: 244, node: <><h2>Blocks</h2><div className="side-list">{list.map(x => <button key={x.key} type="button" aria-pressed={x === b} onClick={() => s.put?.({ block: x.key })}><span>{x.end === null ? 'Running' : stamp(x.start, { month: 'short', day: 'numeric' })}<small>{x.end === null ? `Started ${stamp(x.start, hm)}` : `${stamp(x.start, hm)} to ${stamp(x.end, hm)}`}</small></span><b>{x.end === null ? <Running since={x.start} /> : long(x.end - x.start)}</b></button>)}</div></> };
  if (!b) return { ...none(w, h, work && Object.keys(work.reports).length ? 'No work blocks' : 'Loading…'), amounts: new Map(), extra };
  const end = b.end ?? now, ph = phone(w), l = ph ? 12 : 268, right = ph ? 12 : 22, W = w - l - right, two = !ph, gap = 34, lane = two ? (W - gap) / 2 : W, across = 25, pitch = px(Math.min(lane / across, ph ? 11 : 15)), line = 2 * pitch + (ph ? 21 : 32), top = ph ? 24 : 36, rows = Math.ceil(limits.length / (two ? 2 : 1));
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], table: [string, string][] = [];
  limits.forEach((r, i) => {
    const x = l + (two ? i % 2 * (lane + gap) : (lane - across * pitch) / 2), y = top + Math.floor(i / (two ? 2 : 1)) * line, before = valueAt(r.samples, b.start, Infinity)?.remaining ?? null, after = valueAt(r.samples, end, Infinity)?.remaining ?? null, risen = before !== null && after !== null && r.samples.some(q => q.confirmedReset && q.at > b.start && q.at <= end), used = before !== null && after !== null && !risen ? before - after : 0;
    if (after === null) rack(bed, x, y, across, 2, pitch); else bar({ targets, bed }, { id: r.key, x, y, pitch, across, deep: 2, value: after, was: before !== null && before > after && !risen ? before : null, ink: r.ink, key: r.key, tool: r.tool });
    labels.push({ id: `n:${r.key}`, x, y: y - (ph ? 18 : 21), look: 'info', width: across * pitch * .52, focus: r.key, pin: r.key, name: `${r.profile.label} ${r.window.label}`, node: <><b><bdi>{r.profile.label}</bdi></b> {r.window.label.toLowerCase()}</> },
      { id: `v:${r.key}`, x: x + across * pitch, y: y - (ph ? 18 : 21), ax: 1, look: 'info', width: across * pitch * .48, node: after === null ? 'No reading' : risen ? <>Reset <b>{after}%</b></> : before === null || used === 0 ? <b>{after}%</b> : <>{before}% to <b>{after}%</b></> });
    hits.push({ area: { x: x - 2, y: y - 2, w: across * pitch + 4, h: 2 * pitch + 4 }, run: r.inspect, tip: () => <><TipTitle><bdi>{r.profile.label}</bdi>, {r.window.label}</TipTitle><TipRow name="At the start" value={before === null ? na : `${before}%`} /><TipRow ink={r.ink} name={b.end === null ? 'Now' : 'At the end'} value={after === null ? na : `${after}%`} /></> });
    table.push([`${r.profile.label}, ${r.window.label}`, `${before === null ? na : `${before}%`} to ${after === null ? na : `${after}%`}`]);
  });
  // The logs give whole hours, so the first and the last hour hold tokens from outside the block too.
  const hour = 3_600_000, hours = Array.from({ length: Math.max(1, Math.min(168, Math.ceil(end / hour) - Math.floor(b.start / hour))) }, (_, k) => clockOf(Math.floor(b.start / hour) * hour + k * hour, zone)), reported = new Set(facts.hours.map(x => x.tool)), silent = view.tools.map(t => t.tool).filter(t => !reported.has(t)), y = top + rows * line + (ph ? 14 : 18);
  const bars = hours.map((c, k): Bar => { const own = facts.hours.filter(x => x.date === c.date && x.hour === Math.floor(c.hour) && view.tools.some(t => t.tool === x.tool)), parts = allTools.flatMap((tool): Part[] => { const v = sum(own.filter(x => x.tool === tool).map(x => x.tokens)); return v ? [{ key: `tool:${tool}`, name: localLogToolNames[tool], tool, tokens: v, ink: tint(tool) }] : []; }); return { id: `u${k}`, name: `${monthDay(c.date)}, ${hourName(Math.floor(c.hour))} to ${hourName((Math.floor(c.hour) + 1) % 24)}`, axis: hourName(Math.floor(c.hour)), parts, total: sum(parts.map(p => p.tokens)) }; }), all = sum(bars.map(x => x.total));
  const chart = moved(columns({ ...s, w: W + (ph ? 24 : 26), h: Math.max(ph ? 150 : 130, h - y) }, u, bars, { left: ph ? 40 : 44, peak: bar => () => s.open({ label: 'Busiest hour details', title: bar.name, content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(bar.total)}</dd>{source(view)}</dl> }) }), ph ? 0 : l - 4, y);
  labels.push({ id: 'hours', x: l, y: y - (ph ? 6 : 4), look: 'info', node: <b>Tokens by hour</b> });
  return { targets: [...targets, ...chart.targets], bed: [...bed, ...chart.bed], lines: [...lines, ...chart.lines], labels: [...labels, ...chart.labels], hits: [...hits, ...chart.hits], need: y + (ph ? 150 : 130), sort: b.key, amounts: amountsOf(bars.map(x => new Map(x.parts.map(p => [p.tool, p.tokens])))), extra, side: card,
    caption: <>{b.end === null ? 'Block running' : <><b>{long(b.end - b.start)}</b>, {stamp(b.start, { month: 'short', day: 'numeric', ...hm })} to {stamp(b.end, hm)}</>}{all > 0n && <>, {u.exact(all)} {u.word} in its hours</>}{silent.length > 0 && facts.hoursReady && <span className="stage-note">{silent.map(t => localLogToolNames[t]).join(', ')}: {na}</span>}</>, unit: <><i className="unit-key" />One key, 2%<i className="unit-usual" />Used in the block</>, summary: 'Limits at the start and at the end of a work block', head: ['Limit', 'Left'], rows: table };
}

/** One Monday to Sunday week against the same days before it, and the least that each limit had on each day. */
export function review(s: Scope): Layout {
  const { w, h, view, year, limits = [], spot, facts } = s, u = unitOf(s), last = view.endDate;
  if (!year?.available || !year.buckets.length) return none(w, h, noUsage);
  const back = spot?.week ?? 0, first = addDays(last, -weekdayOf(last) - 7 * back), end = addDays(first, 6), dates = Array.from({ length: 7 }, (_, k) => addDays(first, k)), today = year.endDate, passed = (d: string) => at(d) <= at(today), tools = new Set(view.tools.map(t => t.tool)), only = s.tool ? [s.tool] : null, per = new Map<string, Map<LocalLogTool, bigint>>();
  for (const x of year.buckets) { if (only ? !only.includes(x.tool) : s.pin && ['model', 'project', 'tool'].includes(s.pin.split(':')[0]!) && !tools.has(x.tool)) continue; const own = per.get(x.startDate) ?? new Map<LocalLogTool, bigint>(); own.set(x.tool, (own.get(x.tool) ?? 0n) + BigInt(x.totalTokens)); per.set(x.startDate, own); }
  const dayTotal = (d: string) => sum(per.get(d)?.values() ?? []), usual = dates.map(d => { const before = Array.from({ length: 8 }, (_, k) => addDays(d, -7 * (k + 1))).filter(x => x >= year.startDate); return before.length ? sum(before.map(dayTotal)) / BigInt(before.length) : 0n; });
  const ph = phone(w), l = ph ? 42 : 150, right = ph ? 10 : 252, shown = limits.slice(0, 8), row = ph ? 27 : 24, mat = shown.length ? shown.length * row + (ph ? 24 : 18) : 0, deep = Math.max(ph ? 170 : 150, h - mat), dw = (w - l - right) / 7, civil = new Intl.DateTimeFormat('en-CA', { timeZone: year.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const bars = dates.map((d, j): Bar => { const parts = allTools.flatMap((tool): Part[] => { const v = per.get(d)?.get(tool); return v ? [{ key: `tool:${tool}`, name: localLogToolNames[tool], tool, tokens: v, ink: tint(tool) }] : []; }); return { id: d, name: dayName(d), axis: ph ? short[j]! : `${short[j]} ${Number(d.slice(-2))}`, parts, total: sum(parts.map(p => p.tokens)), ...(passed(d) ? { run: () => { s.select(d, d); s.go('days'); } } : { note: 'Not yet' }) }; }), all = sum(bars.map(x => x.total));
  const chart = columns({ ...s, colour: 'tools', h: deep }, u, bars, { every: 1, left: l, right, usual: dates.map((d, j) => passed(d) ? usual[j]! : 0n), hole: j => !passed(dates[j]!), peak: x => () => s.open({ label: 'Busiest day details', title: x.name, content: <dl className="detail-rows"><dt>{u.Word}</dt><dd>{u.exact(x.total)}</dd>{x.parts.map(p => <span className="detail-row-pair" key={p.key}><dt>{p.name}</dt><dd>{u.exact(p.tokens)}</dd></span>)}{source(year)}</dl> }) });
  const targets = [...chart.targets], bed = [...chart.bed ?? []], labels = [...chart.labels], hits = [...chart.hits], across = ph ? 5 : 10, pitch = px(Math.min(dw * .86 / across, ph ? 8 : 14)), size = side(pitch); let held = false, under = 0, missing = 0, checks = 0, resets = 0;
  shown.forEach((r, i) => {
    const y = deep + (ph ? 18 : 6) + i * row, own = new Map<string, Sample>(); held ||= r.reserve !== null;
    for (const q of r.samples) { const d = civil.format(q.at); if (!dates.includes(d)) continue; if (q.confirmedReset) resets++; if (q.eligible && q.remaining < (own.get(d)?.remaining ?? 101)) own.set(d, q); }
    dates.forEach((d, j) => {
      const x = l + dw * j + (dw - across * pitch) / 2, low = own.get(d), later = !passed(d), red = !!low && r.reserve !== null && low.remaining <= r.reserve;
      if (!later) { checks++; if (!low) missing++; if (red) under++; }
      if (low) { rack(bed, x, y, across, 1, pitch); const keys = low.remaining > 0 ? Math.max(1, Math.round(low.remaining / 100 * across)) : 0; for (let e = 0; e < keys; e++) targets.push({ id: `${r.key}${j},${e}`, x: x + (e + .5) * pitch, y: y + pitch / 2, s: size, ink: red ? 'low' : r.ink, a: red ? 1 : .77, key: r.key, tool: r.tool }); }
      hits.push({ area: { x, y: y - 2, w: across * pitch, h: pitch + 5 }, quiet: true, tip: () => <><TipTitle><bdi>{r.profile.label}</bdi>, {r.window.label}</TipTitle><TipRow {...(low ? { ink: r.ink } : {})} name={low ? `Lowest, ${monthDay(d)}` : later ? 'Not yet' : 'No reading'} value={low ? `${low.remaining}%` : ''} /></> });
    });
    labels.push(ph ? { id: `q:${r.key}`, x: l, y: y - 15, look: 'info', width: w - l - right, focus: r.key, node: <><b><bdi>{r.profile.label}</bdi></b> {r.window.label.toLowerCase()}</> } : { id: `q:${r.key}`, x: l - 12, y: y + pitch / 2, ax: 1, ay: .5, look: 'info', width: l - 22, focus: r.key, node: <><b><bdi>{r.profile.label}</bdi></b> {r.window.label.toLowerCase()}</> });
  });
  const past = dates.filter(passed), saved = past.some(d => per.has(d)), active = past.filter(d => dayTotal(d) > 0n), base = sum(past.map(d => usual[dates.indexOf(d)]!)), change = base > 0n ? Number((all - base) * 100n / base) : null, idle = past.filter(d => dayTotal(d) === 0n), weekModels = (from: string) => { const out = new Map<string, bigint>(); for (let k = 0; k < 7; k++) { const d = addDays(from, k), fact = facts.days.get(d); if (!fact) { if (passed(d) && dayTotal(d) > 0n) return null; continue; } for (const m of fact.models) if (!only || only.includes(m.tool)) out.set(m.key, (out.get(m.key) ?? 0n) + m.tokens); } return out; };
  const mine = weekModels(first), before = weekModels(addDays(first, -7)), size7 = (v: bigint) => v < 0n ? -v : v, largest = mine && before ? [...new Set([...mine.keys(), ...before.keys()])].map(key => [key, (mine.get(key) ?? 0n) - (before.get(key) ?? 0n)] as const).sort((a, b) => size7(b[1]) > size7(a[1]) ? 1 : -1)[0] : undefined;
  const stats: [string, ReactNode, ReactNode, boolean?][] = [['Tokens', saved ? u.compact(all) : na, !saved ? 'No saved usage' : change === null ? 'No earlier week' : `${change < 0 ? '↓' : '↑'} ${Math.abs(change)}% on your usual week`], ['Active days', saved ? `${active.length} of ${past.length}` : na, !saved ? 'No saved usage' : idle.length ? `Without usage: ${idle.map(d => short[weekdayOf(d)]).join(', ')}` : 'Every day'], ['At or below your reserve', !held ? na : under ? `${under} ${under === 1 ? 'time' : 'times'}` : 'None', held ? 'Lowest level of a day' : 'No reserve is set', under > 0],
    ['Confirmed resets', shown.length ? String(resets) : na, 'Saved readings'], ['Largest change', largest && largest[1] !== 0n ? `${largest[1] < 0n ? '−' : '+'}${u.compact(size7(largest[1]))}` : na, largest ? <bdi>{largest[0].split(':').slice(2).join(':')}</bdi> : 'Models of two weeks'], ['No reading', !shown.length ? na : missing ? `${missing} of ${checks}` : 'None', 'Daily checks']];
  const name = range(first, end);
  return { targets, bed, lines: chart.lines, labels, hits, need: (ph ? 200 : 150) + mat, sort: first, amounts: amountsOf(bars.map(x => new Map(x.parts.map(p => [p.tool, p.tokens])))), caption: saved ? <><b>{u.exact(all)}</b> {u.word}, {name}</> : <>No saved usage, {name}</>, unit: <>{chart.unit}<i className="unit-even" />Usual{held && <><i className="unit-key" data-ink="low" />At or below your reserve</>}</>,
    extra: <Stepper label="Week" text={name} back={['Week before', addDays(first, -7) >= year.startDate]} on={['Week after', back > 0]} onStep={by => s.put?.({ week: back - by })} />,
    side: { kind: 'stats', at: 'end', width: 214, node: <dl>{stats.map(([label, value, note, low]) => <div key={label}><dt>{label}</dt><dd><b data-tone={low ? 'low' : undefined}>{value}</b><small>{note}</small></dd></div>)}</dl> },
    summary: `${u.Word} of each day, ${first} to ${end}`, head: ['Day', u.Word], rows: bars.map((x, j) => [`${short[j]} ${x.id}`, per.has(x.id) ? u.exact(x.total) : na]) };
}
