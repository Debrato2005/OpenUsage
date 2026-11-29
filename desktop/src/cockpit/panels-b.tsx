import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { ProfileRecord, SavedProfileQuota } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { dollars } from '../local-usage';
import { LeaderboardRankAccess } from '../leaderboard';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Rings, windowsOf } from '../report/flow-map';
import { duration, minutesOf, sessionKey } from '../report/session-field';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle, percentText, prefersReducedMotion, useHighlight, useTooltip } from '../viz';
import { addDays, at, span, weekdayNames, weekdayOf } from './cube';
import { likes, rarities, type Entry } from './game';
import { Flash, Panel, Tabs, burst, dayText, exact, named, share, useBox, useCockpit } from './kit';

const day = dayText;
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Weekday by hour for the selected days. A cell, a row or a column is a filter. */
export function Punch() {
  const { cube, filter, set, but } = useCockpit();
  const tip = useTooltip();
  const grid = useMemo(() => { const g = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0n)); const tool = filter.tool ?? (filter.model ?? filter.project)?.split(':')[1]; for (const h of cube.hours) if (h.date >= filter.from && h.date <= filter.to && (!tool || h.tool === tool)) g[h.weekday]![h.hour]! += h.tokens; return g; }, [cube, filter.from, filter.to, filter.tool, filter.model, filter.project]);
  const max = grid.flat().reduce((m, v) => v > m ? v : m, 0n), cols = Array.from({ length: 24 }, (_, h) => grid.reduce((s, row) => s + row[h]!, 0n)), hourly = grid.flat().reduce((s, v) => s + v, 0n), rows = but('weekday').perWeekday, most = cols.reduce((m, v) => v > m ? v : m, 1n), top = rows.reduce((m, v) => v > m ? v : m, 1n);
  const [cursor, setCursor] = useState<[number, number]>([0, 12]), ref = useRef<HTMLDivElement>(null);
  const keys = (event: KeyboardEvent) => { const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key]; if (!move) return; event.preventDefault(); const next: [number, number] = [(cursor[0] + move[0]! + 7) % 7, (cursor[1] + move[1]! + 24) % 24]; setCursor(next); ref.current?.querySelector<HTMLButtonElement>(`[data-punch="${next[0]}:${next[1]}"]`)?.focus(); };
  const silent = cube.view.tools.map(t => t.tool).filter(t => !cube.hourTools.includes(t));
  return <Panel id="punch" title="Hours" mark={silent.length ? `${silent.map(t => localLogToolNames[t]).join(', ')} not available` : null} aside={<span>{max > 0n ? `Peak ${clock(cols.indexOf(most))}` : ''}</span>}>
    {cube.hours.length === 0 && cube.loaded < cube.wanted ? <p className="ck-empty">Not available</p> : <div className="ck-punch" data-none={max === 0n || undefined} ref={ref} role="group" aria-label="Tokens by weekday and hour" onKeyDown={keys} onMouseLeave={tip.hide}>
      <span />{cols.map((v, h) => <span key={h} className="ck-punch-col" aria-hidden="true"><i style={{ height: `${share(v, most) * 100}%` }} /></span>)}<span />
      {grid.map((row, d) => [<button key={`n${d}`} type="button" className="ck-punch-day" aria-label={`${weekdayNames[d]}: ${exact.format(rows[d]!)} tokens`} aria-pressed={filter.weekday === d} data-cockpit-weekday={d} onClick={() => set({ weekday: filter.weekday === d ? null : d })}>{weekdayNames[d]!.slice(0, 1)}</button>, ...row.map((v, h) => <button key={`${d}:${h}`} type="button" className="ck-punch-cell" data-punch={`${d}:${h}`} tabIndex={cursor[0] === d && cursor[1] === h ? 0 : -1} aria-label={`${weekdayNames[d]}, ${clock(h)}: ${max === 0n ? 'not available' : `${exact.format(v)} tokens`}`} style={{ '--v': v > 0n ? .08 + share(v, max) ** .8 * .92 : 0 } as CSSProperties} data-off={filter.weekday !== null && filter.weekday !== d ? '' : undefined}
        onClick={() => set({ weekday: filter.weekday === d ? null : d })} onFocus={() => setCursor([d, h])} onMouseMove={e => tip.show(<><TipTitle>{weekdayNames[d]}, {clock(h)}</TipTitle><TipRow name="Tokens" value={max === 0n ? 'Not available' : exact.format(v)} /><TipRow name="Of all hours" value={percentText(v, hourly)} /></>, { x: e.clientX, y: e.clientY })} />), <span key={`b${d}`} className="ck-punch-row" aria-hidden="true"><i style={{ width: `${share(rows[d]!, top) * 100}%` }} /></span>])}
      <span />{cols.map((_, h) => <span key={h} className="ck-punch-hour" aria-hidden="true">{h % 6 === 0 ? h : ''}</span>)}<span />
    </div>}
  </Panel>;
}

const boards = ['Days', 'Weeks', 'Months', 'Sessions', 'Everyone'] as const;
/** The board you can always win: you against yourself. A row sets the timeline to what it ranks. */
export function Board() {
  const { game, filter, set, cube } = useCockpit();
  const { setPin } = useHighlight();
  const [kind, setKind] = useState<(typeof boards)[number]>('Days');
  if (kind === 'Everyone') return <Panel id="board" title="Leaderboard" label="Leaderboard"><div className="ck-boardtabs"><Tabs label="Board" value={kind} options={boards} onChange={setKind} /></div><div className="ck-everyone"><b>Self-reported</b><LeaderboardRankAccess disabled={false} /></div></Panel>;
  const list = game.boards[kind], top = list[0]?.tokens ?? 1n, podium = [list[1], list[0], list[2]], mine = kind === 'Days' ? list.findIndex(e => e.id === cube.end) : kind === 'Weeks' ? list.findIndex(e => e.id === addDays(cube.end, -weekdayOf(cube.end))) : kind === 'Months' ? list.findIndex(e => e.id.slice(0, 7) === cube.end.slice(0, 7)) : -1;
  const pick = (e: Entry, node: Element | null) => { set({ from: e.from < cube.start ? cube.start : e.from, to: e.to > cube.end ? cube.end : e.to, weekday: null }); if (kind === 'Sessions') setPin(e.id); if (node && list.indexOf(e) < 3) burst(node, 28); };
  const on = (e: Entry) => filter.from === e.from && filter.to === e.to;
  const name = { Days: 'Today', Weeks: 'This week', Months: 'This month', Sessions: '' }[kind];
  return <Panel id="board" title="Leaderboard" label="Personal leaderboard" aside={mine >= 0 ? <span>{name} #{mine + 1} of {list.length}</span> : <span>{list.length}</span>}>
    <div className="ck-boardtabs"><Tabs label="Board" value={kind} options={boards} onChange={setKind} /></div>
    <div className="ck-podium">{podium.map((e, i) => { const rank = [2, 1, 3][i]!; return e ? <button key={rank} type="button" data-rank={rank} aria-pressed={on(e)} aria-label={`Rank ${rank}: ${e.name}, ${exact.format(e.tokens)} tokens`} onClick={event => pick(e, event.currentTarget)}><small><bdi>{e.name}</bdi></small><span style={{ height: `${22 + share(e.tokens, top) * 78}%` }}><b>{rank}</b></span><em>{compactCount(e.tokens)}</em></button> : <span key={rank} />; })}</div>
    <ol className="ck-board" start={4} aria-label={`${kind} by tokens`}>{list.slice(3, 25).map((e, i) => <li key={e.id}><button type="button" aria-pressed={on(e)} data-mine={i + 3 === mine || undefined} onClick={() => pick(e, null)}><span>{i + 4}</span><bdi>{e.name}</bdi>{e.note && <small>{e.note}</small>}<b>{compactCount(e.tokens)}</b><i style={{ width: `${share(e.tokens, top) * 100}%` }} /></button></li>)}</ol>
    {mine >= 0 && <button type="button" className="ck-mine" onClick={() => pick(list[mine]!, null)}><span>{name}</span><b>#{mine + 1}</b><small>{mine === 0 ? 'Record' : `${compactCount(list[mine - 1]!.tokens - list[mine]!.tokens)} to #${mine}`}</small></button>}
  </Panel>;
}

/** This month against the ghosts of last month and the best month. It compares the same day, and it predicts nothing. */
export function Ghost() {
  const { game } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const { now, before, best, names } = game.race, lines = [{ id: 'best', name: names.best, v: best }, { id: 'before', name: names.before, v: before }, { id: 'now', name: names.now, v: now }].filter(l => l.v.length > 0);
  const max = lines.flatMap(l => l.v).reduce((m, v) => v > m ? v : m, 1n), x = (i: number) => 6 + i / 30 * (w - 12), y = (v: bigint) => h - 6 - share(v, max) * (h - 16), d = now.length - 1, rival = before[Math.min(d, before.length - 1)] ?? null, mine = now[d] ?? 0n;
  const gap = rival !== null && rival > 0n ? (mine - rival) * 100n / rival : null;
  const [hover, setHover] = useState<number | null>(null), i = hover ?? d;
  return <Panel id="ghost" title="Ghost race" aside={gap !== null ? <span data-direction={gap < 0n ? 'down' : 'up'}>{gap < 0n ? '▼' : '▲'} {String(gap < 0n ? -gap : gap)}% on {names.before}</span> : null}>
    <div className="ck-ghosts" ref={ref} role="img" aria-label={`Tokens so far: ${lines.map(l => `${l.name} ${exact.format(l.v[Math.min(d, l.v.length - 1)] ?? 0n)} by day ${d + 1}`).join(', ')}`} onMouseMove={e => { const box = e.currentTarget.getBoundingClientRect(), at = Math.max(0, Math.min(30, Math.round((e.clientX - box.left - 6) / Math.max(1, w - 12) * 30))); setHover(at); tip.show(<><TipTitle>Day {at + 1}</TipTitle>{lines.map(l => <TipRow key={l.id} name={l.name} value={l.v[at] === undefined ? '–' : exact.format(l.v[at]!)} />)}</>, { x: e.clientX, y: e.clientY }); }} onMouseLeave={() => { setHover(null); tip.hide(); }}>
      {w > 0 && <svg width={w} height={h} aria-hidden="true">{lines.map(l => <g key={l.id} data-ghost={l.id}><polyline points={l.v.map((v, k) => `${x(k)},${y(v)}`).join(' ')} />{l.v[i] !== undefined && <circle cx={x(i)} cy={y(l.v[i]!)} r={l.id === 'now' ? 5 : 3} />}</g>)}<line className="ck-cross" x1={x(i)} x2={x(i)} y1="2" y2={h - 4} /></svg>}</div>
    <ul className="ck-legend">{[...lines].reverse().map(l => <li key={l.id} data-ghost={l.id}><i />{l.name}<b>{l.v[i] === undefined ? '–' : compactCount(l.v[i]!)}</b></li>)}</ul></Panel>;
}

/** The year as loot. Rarity is the place of a day among your own days. */
export function Calendar() {
  const { cube, game, filter, set } = useCockpit();
  const tip = useTooltip();
  const [only, setOnly] = useState<number | null>(null);
  const anchor = useRef<string | null>(null);
  const first = addDays(cube.start, -weekdayOf(cube.start)), weeks = Math.ceil(span(first, cube.end) / 7), counts = [0, 0, 0, 0];
  for (const d of game.dates) counts[game.rarity(d)!]!++;
  const [cursor, setCursor] = useState(cube.end), ref = useRef<HTMLDivElement>(null);
  const keys = (event: KeyboardEvent) => { const move = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key]; if (!move) return; event.preventDefault(); const next = addDays(cursor, move); if (next < cube.start || next > cube.end) return; setCursor(next); ref.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus(); };
  const go = useRef(set); go.current = set;
  // The cells do not depend on the selection, so a drag never renders them. A veil covers the days outside it.
  const cells = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => { const d = addDays(first, i); if (d < cube.start || d > cube.end) return <span key={d} />; const r = game.rarity(d), v = game.totals.get(d);
    return <button key={d} type="button" data-day={d} tabIndex={d === cursor ? 0 : -1} data-rarity={r ?? 'none'} data-off={only !== null && only !== r || undefined} aria-label={`${day(d)}: ${v ? `${exact.format(v)} tokens, ${rarities[r!]}` : 'no saved usage'}`}
      onClick={e => { if (e.shiftKey && anchor.current) go.current(anchor.current < d ? { from: anchor.current, to: d } : { from: d, to: anchor.current }); else { anchor.current = d; go.current({ from: d, to: d }); if (r === 3) burst(e.currentTarget, 24); } }} onFocus={() => setCursor(d)}
      onMouseMove={e => tip.show(<><TipTitle>{day(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</TipTitle><TipRow name="Tokens" value={v ? exact.format(v) : 'No saved usage'} />{v && <><TipRow name="Rarity" value={rarities[r!]} /><TipRow name="Rank" value={`#${game.place.get(d)! + 1} of ${game.count}`} /></>}</>, { x: e.clientX, y: e.clientY })} />; }), [game, only, cursor, tip]);
  const place = (d: string) => { const i = span(first, d) - 1; return [Math.floor(i / 7), i % 7] as const; }, [c0, r0] = place(filter.from), [c1, r1] = place(filter.to);
  const veil = `M0,0H${c0 + 1}V${r0}H${c0}V7H0Z M${weeks},0V7H${c1}V${r1 + 1}H${c1 + 1}V0Z`;
  return <Panel id="year" title="Year" aside={<div className="ck-tabs ck-rarity" role="group" aria-label="Rarity">{rarities.map((name, r) => <button key={name} type="button" aria-pressed={only === r} data-rarity={r} onClick={() => setOnly(only === r ? null : r)}><i />{name} {counts[r]}</button>)}</div>}>
    <div className="ck-year" ref={ref} style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }} role="group" aria-label="Days by rarity" onKeyDown={keys} onMouseLeave={tip.hide}>{cells}<svg className="ck-veil" viewBox={`0 0 ${weeks} 7`} preserveAspectRatio="none" aria-hidden="true"><path d={veil} /></svg></div></Panel>;
}

/** Squarified tiles of projects. The outline row under them keeps the tokens that have no project. */
export function Projects() {
  const { cube, filter, set, sel, but } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const own = but('project'), items = [...own.perProject].filter(([, p]) => p.tokens > 0n).sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1).slice(0, 24), total = items.reduce((s, [, p]) => s + p.tokens, 0n);
  const tiles = useMemo(() => { const out: { key: string; x: number; y: number; w: number; h: number }[] = []; if (!w || !h || total === 0n) return out; const rest = items.map(([key, p]) => ({ key, area: share(p.tokens, total) * w * h })); let x = 0, y = 0, rw = w, rh = h;
    while (rest.length) { const side = Math.min(rw, rh); let row: typeof rest = [], best = Infinity; while (rest.length) { const next = [...row, rest[0]!], sum = next.reduce((s, t) => s + t.area, 0), worst = Math.max(...next.map(t => Math.max(side * side * t.area / (sum * sum), sum * sum / (side * side * Math.max(.01, t.area))))); if (worst > best) break; best = worst; row = next; rest.shift(); }
      const sum = row.reduce((s, t) => s + t.area, 0), thick = sum / Math.max(1, side); let at = 0; for (const t of row) { const len = t.area / Math.max(.01, thick); out.push(rw >= rh ? { key: t.key, x, y: y + at, w: thick, h: len } : { key: t.key, x: x + at, y, w: len, h: thick }); at += len; } if (rw >= rh) { x += thick; rw -= thick; } else { y += thick; rh -= thick; } row = []; }
    return out; }, [items.map(([k, p]) => `${k}${p.tokens}`).join(), w, h]);
  return <Panel id="projects" title="Projects" mark={!sel.splits.projects ? 'Not split' : sel.partial ? 'Incomplete' : null} aside={<span>{items.length}</span>}><div className="ck-tree" ref={ref}>{items.length === 0 ? <p className="ck-empty">Not available</p> : tiles.map(t => { const p = own.perProject.get(t.key)!, tool = t.key.split(':')[1] as LocalLogTool, rank = items.findIndex(([k]) => k === t.key);
    return <button key={t.key} type="button" data-tint={localLogToolTints[tool]} aria-pressed={filter.project === t.key} data-cockpit-project={t.key} data-dim={filter.project && filter.project !== t.key ? '' : undefined} aria-label={`${named(t.key)}: ${exact.format(p.tokens)} tokens`} style={{ left: t.x, top: t.y, width: t.w, height: t.h, '--shade': `${100 - Math.min(62, rank * 11)}%` } as CSSProperties} onClick={() => set({ project: filter.project === t.key ? null : t.key, model: null })}
      onMouseMove={e => tip.show(<><TipTitle><bdi>{named(t.key)}</bdi></TipTitle><TipRow tint={localLogToolTints[tool]} name="Tokens" value={exact.format(p.tokens)} /><TipRow name="Share" value={percentText(p.tokens, total)} /><TipRow name="Sessions" value={p.sessions} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide}>{t.w > 46 && t.h > 26 && <><bdi>{named(t.key)}</bdi>{t.h > 44 && <b>{compactCount(p.tokens)}</b>}</>}</button>; })}</div><span className="sr-only">{cube.view.timeZone}</span></Panel>;
}

/** Sessions by end and size. Drag a box to keep only its days. */
export function Dots() {
  const { cube, sel, filter, set } = useCockpit();
  const { pin, setPin } = useHighlight();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const [box, setBox] = useState<{ a: number; b: number } | null>(null);
  const list = useMemo(() => sel.sessions.filter(s => s.endUtc && BigInt(s.totalTokens) > 0n).map(s => ({ s, key: sessionKey(s), t: Date.parse(s.endUtc!), v: Math.log10(Number(BigInt(s.totalTokens))) })).sort((a, b) => a.t - b.t).slice(-700), [sel]);
  const from = at(filter.from), until = at(addDays(filter.to, 1)), low = Math.floor(Math.min(...list.map(p => p.v), 9)), high = Math.max(low + 1, Math.ceil(Math.max(...list.map(p => p.v), 1)));
  const x = (t: number) => 30 + Math.max(0, Math.min(1, (t - from) / Math.max(1, until - from))) * (w - 38), y = (v: number) => h - 8 - (v - low) / (high - low) * (h - 16);
  const near = (px: number, py: number) => list.reduce<(typeof list)[number] | null>((b, p) => { const d = (x(p.t) - px) ** 2 + (y(p.v) - py) ** 2; return d < 500 && (!b || d < (x(b.t) - px) ** 2 + (y(b.v) - py) ** 2) ? p : b; }, null);
  const [lit, setLit] = useState<string | null>(null);
  const pos = (e: { clientX: number; clientY: number; currentTarget: Element }) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const date = (px: number) => { const t = from + Math.max(0, Math.min(1, (px - 30) / Math.max(1, w - 38))) * (until - from); const d = new Date(t).toISOString().slice(0, 10); return d > filter.to ? filter.to : d; };
  const held = list.find(p => p.key === (lit ?? pin))?.s, trail = held?.project ? list.filter(p => p.s.project === held.project && p.s.tool === held.tool) : [];
  return <Panel id="dots" title="Sessions" mark={!sel.splits.sessions ? 'Not split' : sel.partial ? 'Incomplete' : null} aside={<span>{sel.splits.sessions ? exact.format(sel.sessions.length) : ''}</span>}><div className="ck-dots" ref={ref} role="img" aria-label={`${list.length} sessions by end time and tokens`}
    onPointerDown={e => { const [px] = pos(e); e.currentTarget.setPointerCapture(e.pointerId); setBox({ a: px, b: px }); }} onPointerMove={e => { const [px, py] = pos(e); if (box) { setBox({ ...box, b: px }); return; } const p = near(px, py); setLit(p?.key ?? null); if (p) tip.show(<><TipTitle>{new Date(p.t).toLocaleString('en-US', { timeZone: cube.view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</TipTitle><TipRow tint={localLogToolTints[p.s.tool]} name={localLogToolNames[p.s.tool]} value={exact.format(BigInt(p.s.totalTokens))} /><TipRow name="Project" value={p.s.project ? <bdi>{p.s.project}</bdi> : 'Not available'} /><TipRow name="Duration" value={duration(minutesOf(p.s))} /><TipRow name="Estimated value" value={p.s.estimatedValueUsdMicros === null ? 'Not available' : dollars(p.s.estimatedValueUsdMicros)} /></>, { x: e.clientX, y: e.clientY }); else tip.hide(); }}
    onPointerUp={e => { const [px, py] = pos(e); if (box && Math.abs(box.a - box.b) > 8) set({ from: date(Math.min(box.a, box.b)), to: date(Math.max(box.a, box.b)) }); else { const p = near(px, py); if (p) setPin(pin === p.key ? null : p.key); } setBox(null); }} onPointerLeave={() => { setLit(null); tip.hide(); }}>
    {w > 0 && <svg width={w} height={h} aria-hidden="true">{Array.from({ length: high - low + 1 }, (_, i) => low + i).map(p => <g key={p}><line x1="30" x2={w - 4} y1={y(p)} y2={y(p)} /><text x="26" y={y(p) + 3} textAnchor="end">{compactCount(BigInt(Math.round(10 ** p)))}</text></g>)}{trail.length > 1 && <polyline data-tint={localLogToolTints[held!.tool]} points={trail.map(p => `${x(p.t)},${y(p.v)}`).join(' ')} />}{list.map(p => <circle key={p.key} cx={x(p.t)} cy={y(p.v)} r={p.key === lit || p.key === pin ? 6 : 2 + (p.v - low) / (high - low) * 3.2} data-tint={localLogToolTints[p.s.tool]} data-dim={trail.length > 1 && !trail.includes(p) ? '' : undefined} />)}</svg>}
    {box && <span className="ck-box" style={{ left: Math.min(box.a, box.b), width: Math.abs(box.a - box.b) }} />}</div></Panel>;
}

/** How large your days and sessions are. The outline is the year, and the fill is the selection. */
export function Histogram() {
  const { sel, but, cube } = useCockpit();
  const tip = useTooltip();
  const [kind, setKind] = useState<'Days' | 'Sessions'>('Days');
  const values = (s: typeof sel) => kind === 'Days' ? [...s.perDay.values()] : s.sessions.map(x => BigInt(x.totalTokens)).filter(v => v > 0n), all = values(but('date', 'weekday')), now = values(sel), log = (v: bigint) => Math.log10(Number(v));
  const low = all.length ? Math.floor(Math.min(...all.map(log)) * 4) : 0, high = all.length ? Math.ceil(Math.max(...all.map(log)) * 4 + .001) : 1, bins = Math.max(1, high - low), count = (list: bigint[]) => { const out = Array.from({ length: bins }, () => 0); for (const v of list) out[Math.min(bins - 1, Math.floor(log(v) * 4) - low)]!++; return out; }, A = count(all), N = count(now), max = Math.max(1, ...A);
  const sorted = [...now].sort((a, b) => a < b ? -1 : 1), median = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null, edge = (i: number) => compactCount(BigInt(Math.round(10 ** ((low + i) / 4))));
  return <Panel id="sizes" title="Sizes" aside={<><span>{median !== null ? `Median ${compactCount(median)}` : ''}</span><Tabs label="Sizes of" value={kind} options={['Days', 'Sessions'] as const} onChange={setKind} /></>}><div className="ck-hist" role="img" aria-label={`${now.length} ${kind.toLowerCase()} by size${median !== null ? `, median ${exact.format(median)} tokens` : ''}`} onMouseLeave={tip.hide}>{A.map((v, i) => <span key={i} onMouseMove={e => tip.show(<><TipTitle>{edge(i)} to {edge(i + 1)}</TipTitle><TipRow name="Selected" value={N[i]!} /><TipRow name="Year" value={v} /></>, { x: e.clientX, y: e.clientY })}><i style={{ height: `${v / max * 100}%` }} /><i style={{ height: `${N[i]! / max * 100}%` }} /></span>)}</div><span className="ck-axis" aria-hidden="true"><small>{edge(0)}</small><small>{edge(bins)}</small></span><span className="sr-only">{cube.end}</span></Panel>;
}

/** Every badge, won or not, with how far it is. */
export function Badges() {
  const { game } = useCockpit();
  const tip = useTooltip();
  const open = useOpenDetail();
  const won = game.badges.filter(b => b.won).length;
  return <Panel id="badges" title="Badges" aside={<span>{won} of {game.badges.length}</span>}><div className="ck-badges">{[...game.badges].sort((a, b) => Number(b.won) - Number(a.won) || b.part - a.part).map(b => <button key={b.id} type="button" aria-haspopup="dialog" data-won={b.won || undefined} data-cockpit-badge={b.id} aria-label={`${b.name}: ${b.won ? 'won' : `${exact.format(b.have)} of ${exact.format(b.goal)}`}`} style={{ '--p': `${b.part * 100}%` } as CSSProperties}
    onMouseMove={e => tip.show(<><TipTitle>{b.name}</TipTitle><TipRow name={b.unit} value={`${compactCount(b.have)} of ${compactCount(b.goal)}`} />{b.date && <TipRow name="Won" value={day(b.date, { month: 'short', day: 'numeric', year: 'numeric' })} />}</>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide}
    onClick={e => { if (b.won) burst(e.currentTarget, 22); open({ label: `${b.name} badge`, title: b.name, content: <dl className="detail-rows"><dt>Counted</dt><dd>{exact.format(b.have)}</dd><dt>Goal</dt><dd>{exact.format(b.goal)} {b.unit}</dd><dt>State</dt><dd>{b.won ? b.date ? `Won on ${b.date}` : 'Won' : `${Math.floor(b.part * 100)}%`}</dd><dt>Scope</dt><dd>Saved usage of the last year on this device</dd></dl> }); }}><b>{b.mark}</b><small>{b.name}</small></button>)}</div></Panel>;
}

/** The same tokens as something you can picture. Spin stops on the next one. */
export function Scale() {
  const { sel } = useCockpit();
  const open = useOpenDetail();
  const [i, setI] = useState(0), [spin, setSpin] = useState(0);
  useEffect(() => { if (spin <= 0) return; const t = window.setTimeout(() => { setI(v => (v + 1) % likes.length); setSpin(s => s - 1); }, 50 + (14 - spin) * 14); return () => window.clearTimeout(t); }, [spin]);
  const read = (k: number) => { const l = likes[k]!, tenths = sel.tokens * l.each[0] * 10n / l.each[1]; return tenths >= 100n ? compactCount(tenths / 10n) : `${tenths / 10n}.${tenths % 10n}`; };
  const l = likes[i]!;
  return <Panel id="scale" title="That is about" aside={<button type="button" className="ck-link" disabled={spin > 0} data-cockpit-spin onClick={() => setSpin(prefersReducedMotion() ? 1 : 9 + Math.floor(Math.random() * 5))}>Spin</button>}><div className="ck-scale" data-spinning={spin > 0 || undefined}>{[0].map(() => { const k = i; return <button key="now" type="button" aria-haspopup="dialog" onClick={() => open({ label: 'About this number', title: `About ${read(k)} ${likes[k]!.name}`, content: <dl className="detail-rows"><dt>Tokens</dt><dd>{exact.format(sel.tokens)}</dd><dt>Rule of thumb</dt><dd>{likes[k]!.rule}</dd><dt>Accuracy</dt><dd>Incomplete. The rule is a rough average, not a count from your logs.</dd></dl> })}><b><Flash value={read(k)}>{read(k)}</Flash></b><span>{l.name}</span></button>; })}<ul>{likes.map((x, k) => <li key={x.name} data-now={k === i || undefined}><b>{read(k)}</b>{x.name}</li>)}</ul></div></Panel>;
}

/** What is left, on every account. */
export function Left({ profiles, quotas, onAccounts }: { profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; onAccounts: () => void }) {
  return <Panel id="left" title="Left" label="Left on your accounts">{profiles.length === 0 ? <button type="button" className="ck-link ck-empty" onClick={onAccounts}>Add account</button> : <ul className="ck-left">{profiles.map(p => { const windows = windowsOf(quotas[p.id]); return <li key={p.id}><button type="button" onClick={() => document.getElementById('report-limits')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}><Rings windows={windows.map(x => x.window)} size={38} /><bdi>{p.label}</bdi><span>{windows.length === 0 ? 'Not available' : windows.slice(0, 2).map(({ window: x }, i) => <span key={i} data-attention={x.derivedRemainingPercent <= 10 ? 'low' : x.derivedRemainingPercent <= 25 ? 'warn' : undefined}><b>{x.derivedRemainingPercent}%</b> {x.label}<small><ResetCountdown phrase resetsAtUnix={x.resetsAtUnix} /></small></span>)}</span></button></li>; })}</ul>}</Panel>;
}

/** Records on a tape. It stops under the pointer and under focus. */
export function Ticker() {
  const { game, set, cube } = useCockpit();
  const items: [string, string, (() => void) | null][] = [];
  const to = (e: Entry | undefined) => e ? () => set({ from: e.from, to: e.to, weekday: null }) : null, b = game.boards;
  if (b.Days[0]) items.push(['Best day', `${b.Days[0].name} ${compactCount(b.Days[0].tokens)}`, to(b.Days[0])]);
  if (b.Weeks[0]) items.push(['Best week', `${b.Weeks[0].name.replace('Week of ', '')} ${compactCount(b.Weeks[0].tokens)}`, to(b.Weeks[0])]);
  if (b.Months[0]) items.push(['Best month', `${b.Months[0].name} ${compactCount(b.Months[0].tokens)}`, to(b.Months[0])]);
  if (b.Sessions[0]) items.push(['Largest session', `${b.Sessions[0].name} ${compactCount(b.Sessions[0].tokens)}`, to(b.Sessions[0])]);
  if (game.longest.days) items.push(['Longest streak', `${game.longest.days} days`, () => set({ from: addDays(game.longest.end, 1 - game.longest.days), to: game.longest.end, weekday: null })]);
  if (game.marathon) items.push(['Longest session', duration(game.marathon.minutes), () => set({ from: game.marathon!.date, to: game.marathon!.date, weekday: null })]);
  for (const [tool, n] of game.wins) items.push([`${localLogToolNames[tool as LocalLogTool]} won`, `${n} days`, null]);
  items.push(['Active', `${game.count} of ${span(cube.start, cube.end)} days`, null], ['Models', String(game.models), null], ['Projects', String(game.projects), null], ['Badges', `${game.badges.filter(x => x.won).length} of ${game.badges.length}`, null]);
  const row = (copy: boolean) => <ul aria-hidden={copy || undefined}>{items.map(([name, value, run]) => <li key={name}>{run && !copy ? <button type="button" onClick={run}><span>{name}</span><b>{value}</b></button> : <span><span>{name}</span><b>{value}</b></span>}</li>)}</ul>;
  return <div className="ck-ticker" data-cockpit-ticker><div>{row(false)}{row(true)}</div></div>;
}
