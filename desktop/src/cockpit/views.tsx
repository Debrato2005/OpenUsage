import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { dollars } from '../local-usage';
import { LeaderboardRankAccess } from '../leaderboard';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { FlowMap, Rings, windowsOf } from '../report/flow-map';
import { duration, minutesOf, sessionKey } from '../report/session-field';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle, percentText, prefersReducedMotion, useHighlight, useTooltip } from '../viz';
import { addDays, at, span, typeNames, weekdayNames, weekdayOf } from './cube';
import type { Entry } from './records';
import { Card, Tabs, dayText, exact, named, share, useBox, useCockpit } from './kit';

const na = 'Not available';
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Weekday by hour for the selected days. A row or a cell is a weekday filter. */
function Hours() {
  const { cube, filter, set, but } = useCockpit();
  const tip = useTooltip();
  const grid = useMemo(() => { const g = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0n)); const tool = filter.tool ?? (filter.model ?? filter.project)?.split(':')[1]; for (const h of cube.hours) if (h.date >= filter.from && h.date <= filter.to && (!tool || h.tool === tool)) g[h.weekday]![h.hour]! += h.tokens; return g; }, [cube, filter.from, filter.to, filter.tool, filter.model, filter.project]);
  const max = grid.flat().reduce((m, v) => v > m ? v : m, 0n), cols = Array.from({ length: 24 }, (_, h) => grid.reduce((s, row) => s + row[h]!, 0n)), hourly = grid.flat().reduce((s, v) => s + v, 0n), rows = but('weekday').perWeekday, most = cols.reduce((m, v) => v > m ? v : m, 1n), top = rows.reduce((m, v) => v > m ? v : m, 1n);
  const [cursor, setCursor] = useState<[number, number]>([0, 12]), ref = useRef<HTMLDivElement>(null);
  const keys = (event: KeyboardEvent) => { const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key]; if (!move) return; event.preventDefault(); const next: [number, number] = [(cursor[0] + move[0]! + 7) % 7, (cursor[1] + move[1]! + 24) % 24]; setCursor(next); ref.current?.querySelector<HTMLButtonElement>(`[data-punch="${next[0]}:${next[1]}"]`)?.focus(); };
  const silent = cube.view.tools.map(t => t.tool).filter(t => !cube.hourTools.includes(t));
  return <>{silent.length > 0 && <p className="st-note">{silent.map(t => localLogToolNames[t]).join(', ')} not available</p>}{cube.hours.length === 0 && cube.loaded < cube.wanted ? <p className="st-empty">Not available</p> : <div className="st-punch" data-none={max === 0n || undefined} ref={ref} role="group" aria-label="Tokens by weekday and hour" onKeyDown={keys} onMouseLeave={tip.hide}>
      <span />{cols.map((v, h) => <span key={h} className="st-punch-col" aria-hidden="true"><i style={{ height: `${share(v, most) * 100}%` }} /></span>)}<span />
      {grid.map((row, d) => [<button key={`n${d}`} type="button" className="st-punch-day" aria-label={`${weekdayNames[d]}: ${exact.format(rows[d]!)} tokens`} aria-pressed={filter.weekday === d} data-cockpit-weekday={d} onClick={() => set({ weekday: filter.weekday === d ? null : d })}>{weekdayNames[d]!.slice(0, 3)}</button>, ...row.map((v, h) => <button key={`${d}:${h}`} type="button" className="st-punch-cell" data-punch={`${d}:${h}`} tabIndex={cursor[0] === d && cursor[1] === h ? 0 : -1} aria-label={`${weekdayNames[d]}, ${clock(h)}: ${max === 0n ? 'not available' : `${exact.format(v)} tokens`}`} style={{ '--v': v > 0n ? .08 + share(v, max) ** .8 * .92 : 0 } as CSSProperties} data-off={filter.weekday !== null && filter.weekday !== d ? '' : undefined}
        onClick={() => set({ weekday: filter.weekday === d ? null : d })} onFocus={() => setCursor([d, h])} onMouseMove={e => tip.show(<><TipTitle>{weekdayNames[d]}, {clock(h)}</TipTitle><TipRow name="Tokens" value={max === 0n ? 'Not available' : exact.format(v)} /><TipRow name="Of all hours" value={percentText(v, hourly)} /></>, { x: e.clientX, y: e.clientY })} />), <span key={`b${d}`} className="st-punch-row" aria-hidden="true"><i style={{ width: `${share(rows[d]!, top) * 100}%` }} /></span>])}
      <span />{cols.map((_, h) => <span key={h} className="st-punch-hour" aria-hidden="true">{h % 6 === 0 ? h : ''}</span>)}<span />
    </div>}</>;
}

/** Squarified tiles. A tile is a filter. */
function Projects() {
  const { filter, set, but } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const own = but('project'), items = [...own.perProject].filter(([, p]) => p.tokens > 0n).sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1).slice(0, 24), total = items.reduce((s, [, p]) => s + p.tokens, 0n);
  const tiles = useMemo(() => { const out: { key: string; x: number; y: number; w: number; h: number }[] = []; if (!w || !h || total === 0n) return out; const rest = items.map(([key, p]) => ({ key, area: share(p.tokens, total) * w * h })); let x = 0, y = 0, rw = w, rh = h;
    while (rest.length) { const side = Math.min(rw, rh); let row: typeof rest = [], best = Infinity; while (rest.length) { const next = [...row, rest[0]!], sum = next.reduce((s, t) => s + t.area, 0), worst = Math.max(...next.map(t => Math.max(side * side * t.area / (sum * sum), sum * sum / (side * side * Math.max(.01, t.area))))); if (worst > best) break; best = worst; row = next; rest.shift(); }
      const sum = row.reduce((s, t) => s + t.area, 0), thick = sum / Math.max(1, side); let at = 0; for (const t of row) { const len = t.area / Math.max(.01, thick); out.push(rw >= rh ? { key: t.key, x, y: y + at, w: thick, h: len } : { key: t.key, x: x + at, y, w: len, h: thick }); at += len; } if (rw >= rh) { x += thick; rw -= thick; } else { y += thick; rh -= thick; } row = []; }
    return out; }, [items.map(([k, p]) => `${k}${p.tokens}`).join(), w, h]);
  return <div className="st-tree" ref={ref}>{items.length === 0 ? <p className="st-empty">Not available</p> : tiles.map(t => { const p = own.perProject.get(t.key)!, tool = t.key.split(':')[1] as LocalLogTool, rank = items.findIndex(([k]) => k === t.key);
    return <button key={t.key} type="button" data-tint={localLogToolTints[tool]} aria-pressed={filter.project === t.key} data-cockpit-project={t.key} data-dim={filter.project && filter.project !== t.key ? '' : undefined} aria-label={`${named(t.key)}: ${exact.format(p.tokens)} tokens`} style={{ left: t.x, top: t.y, width: t.w, height: t.h, '--shade': `${64 - Math.min(44, rank * 8)}%` } as CSSProperties} onClick={() => set({ project: filter.project === t.key ? null : t.key, model: null })}
      onMouseMove={e => tip.show(<><TipTitle><bdi>{named(t.key)}</bdi></TipTitle><TipRow tint={localLogToolTints[tool]} name="Tokens" value={exact.format(p.tokens)} /><TipRow name="Share" value={percentText(p.tokens, total)} /><TipRow name="Sessions" value={p.sessions} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide}>{t.w > 46 && t.h > 26 && <><bdi>{named(t.key)}</bdi>{t.h > 44 && <b>{compactCount(p.tokens)}</b>}</>}</button>; })}</div>;
}

/** Sessions by end and size. Drag a box to keep only its days. */
function Sessions() {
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
  return <div className="st-dots" ref={ref} role="img" aria-label={`${list.length} sessions by end time and tokens`}
    onPointerDown={e => { const [px] = pos(e); e.currentTarget.setPointerCapture(e.pointerId); setBox({ a: px, b: px }); }} onPointerMove={e => { const [px, py] = pos(e); if (box) { setBox({ ...box, b: px }); return; } const p = near(px, py); setLit(p?.key ?? null); if (p) tip.show(<><TipTitle>{new Date(p.t).toLocaleString('en-US', { timeZone: cube.view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</TipTitle><TipRow tint={localLogToolTints[p.s.tool]} name={localLogToolNames[p.s.tool]} value={exact.format(BigInt(p.s.totalTokens))} /><TipRow name="Project" value={p.s.project ? <bdi>{p.s.project}</bdi> : 'Not available'} /><TipRow name="Duration" value={duration(minutesOf(p.s))} /><TipRow name="Estimated value" value={p.s.estimatedValueUsdMicros === null ? 'Not available' : dollars(p.s.estimatedValueUsdMicros)} /></>, { x: e.clientX, y: e.clientY }); else tip.hide(); }}
    onPointerUp={e => { const [px, py] = pos(e); if (box && Math.abs(box.a - box.b) > 8) set({ from: date(Math.min(box.a, box.b)), to: date(Math.max(box.a, box.b)) }); else { const p = near(px, py); if (p) setPin(pin === p.key ? null : p.key); } setBox(null); }} onPointerLeave={() => { setLit(null); tip.hide(); }}>
    {w > 0 && <svg width={w} height={h} aria-hidden="true">{Array.from({ length: high - low + 1 }, (_, i) => low + i).map(p => <g key={p}><line x1="30" x2={w - 4} y1={y(p)} y2={y(p)} /><text x="26" y={y(p) + 3} textAnchor="end">{compactCount(BigInt(Math.round(10 ** p)))}</text></g>)}{trail.length > 1 && <polyline data-tint={localLogToolTints[held!.tool]} points={trail.map(p => `${x(p.t)},${y(p.v)}`).join(' ')} />}{list.map(p => <circle key={p.key} cx={x(p.t)} cy={y(p.v)} r={p.key === lit || p.key === pin ? 6 : 2 + (p.v - low) / (high - low) * 3.2} data-tint={localLogToolTints[p.s.tool]} data-dim={trail.length > 1 && !trail.includes(p) ? '' : undefined} />)}</svg>}
    {box && <span className="st-box" style={{ left: Math.min(box.a, box.b), width: Math.abs(box.a - box.b) }} />}</div>;
}

/** How large your days and sessions are. The outline is the year, and the fill is the selection. */
function Sizes() {
  const { sel, but } = useCockpit();
  const tip = useTooltip();
  const [kind, setKind] = useState<'Days' | 'Sessions'>('Days');
  const values = (s: typeof sel) => kind === 'Days' ? [...s.perDay.values()] : s.sessions.map(x => BigInt(x.totalTokens)).filter(v => v > 0n), all = values(but('date', 'weekday')), now = values(sel), log = (v: bigint) => Math.log10(Number(v));
  const low = all.length ? Math.floor(Math.min(...all.map(log)) * 4) : 0, high = all.length ? Math.ceil(Math.max(...all.map(log)) * 4 + .001) : 1, bins = Math.max(1, high - low), count = (list: bigint[]) => { const out = Array.from({ length: bins }, () => 0); for (const v of list) out[Math.min(bins - 1, Math.floor(log(v) * 4) - low)]!++; return out; }, A = count(all), N = count(now), max = Math.max(1, ...A);
  const sorted = [...now].sort((a, b) => a < b ? -1 : 1), median = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null, edge = (i: number) => compactCount(BigInt(Math.round(10 ** ((low + i) / 4))));
  return <><div className="st-sub"><Tabs label="Sizes of" value={kind} options={['Days', 'Sessions'] as const} onChange={setKind} />{median !== null && <span>Median {compactCount(median)}</span>}</div><div className="st-hist" role="img" aria-label={`${now.length} ${kind.toLowerCase()} by size${median !== null ? `, median ${exact.format(median)} tokens` : ''}`} onMouseLeave={tip.hide}>{A.map((v, i) => <span key={i} onMouseMove={e => tip.show(<><TipTitle>{edge(i)} to {edge(i + 1)}</TipTitle><TipRow name="Selected" value={N[i]!} /><TipRow name="Year" value={v} /></>, { x: e.clientX, y: e.clientY })}><i style={{ height: `${v / max * 100}%` }} /><i style={{ height: `${N[i]! / max * 100}%` }} /></span>)}</div><span className="st-axis" aria-hidden="true"><small>{edge(0)}</small><small>{edge(bins)}</small></span></>;
}

/** This month against last month and the best month, on the same day. It predicts nothing. */
function Pace() {
  const { records } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const { now, before, best, names } = records.pace, lines = [{ id: 'best', name: names.best, v: best }, { id: 'before', name: names.before, v: before }, { id: 'now', name: names.now, v: now }].filter(l => l.v.length > 0);
  const max = lines.flatMap(l => l.v).reduce((m, v) => v > m ? v : m, 1n), x = (i: number) => 6 + i / 30 * (w - 12), y = (v: bigint) => h - 6 - share(v, max) * (h - 16), d = now.length - 1, rival = before[Math.min(d, before.length - 1)] ?? null, mine = now[d] ?? 0n;
  const gap = rival !== null && rival > 0n ? (mine - rival) * 100n / rival : null;
  const [hover, setHover] = useState<number | null>(null), i = hover ?? d;
  return <><div className="st-sub"><ul className="st-legend">{[...lines].reverse().map(l => <li key={l.id} data-pace={l.id}><i />{l.name}<b>{l.v[i] === undefined ? '–' : compactCount(l.v[i]!)}</b></li>)}</ul>{gap !== null && <span>{gap < 0n ? '↓' : '↑'} {String(gap < 0n ? -gap : gap)}% against {names.before} on the same day</span>}</div>
    <div className="st-pace" ref={ref} role="img" aria-label={`Tokens so far: ${lines.map(l => `${l.name} ${exact.format(l.v[Math.min(d, l.v.length - 1)] ?? 0n)} by day ${d + 1}`).join(', ')}`} onMouseMove={e => { const box = e.currentTarget.getBoundingClientRect(), at = Math.max(0, Math.min(30, Math.round((e.clientX - box.left - 6) / Math.max(1, w - 12) * 30))); setHover(at); tip.show(<><TipTitle>Day {at + 1}</TipTitle>{lines.map(l => <TipRow key={l.id} name={l.name} value={l.v[at] === undefined ? '–' : exact.format(l.v[at]!)} />)}</>, { x: e.clientX, y: e.clientY }); }} onMouseLeave={() => { setHover(null); tip.hide(); }}>
      {w > 0 && <svg width={w} height={h} aria-hidden="true">{lines.map(l => <g key={l.id} data-pace={l.id}><polyline points={l.v.map((v, k) => `${x(k)},${y(v)}`).join(' ')} />{l.v[i] !== undefined && <circle cx={x(i)} cy={y(l.v[i]!)} r={l.id === 'now' ? 5 : 3} />}</g>)}<line className="st-cross" x1={x(i)} x2={x(i)} y1="2" y2={h - 4} /></svg>}</div>
  </>;
}


/** The year by day. Darker is a larger day. Shift selects a range. */
function Year() {
  const { cube, records, filter, set } = useCockpit();
  const tip = useTooltip();
  const anchor = useRef<string | null>(null), ref = useRef<HTMLDivElement>(null), go = useRef(set); go.current = set;
  const first = addDays(cube.start, -weekdayOf(cube.start)), weeks = Math.ceil(span(first, cube.end) / 7), max = [...records.totals.values()].reduce((m, v) => v > m ? v : m, 1n);
  const [cursor, setCursor] = useState(cube.end);
  const keys = (event: KeyboardEvent) => { const move = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key]; if (!move) return; event.preventDefault(); const next = addDays(cursor, move); if (next < cube.start || next > cube.end) return; setCursor(next); ref.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus(); };
  // The cells do not depend on the selection, so a drag never renders them. A veil covers the days outside it.
  const cells = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => { const d = addDays(first, i); if (d < cube.start || d > cube.end) return <span key={d} />; const v = records.totals.get(d);
    return <button key={d} type="button" data-day={d} tabIndex={d === cursor ? 0 : -1} data-none={v ? undefined : ''} style={{ '--v': v ? .16 + Math.sqrt(share(v, max)) * .84 : 0 } as CSSProperties} aria-label={`${dayText(d)}: ${v ? `${exact.format(v)} tokens` : 'no saved usage'}`}
      onClick={e => { if (e.shiftKey && anchor.current) go.current(anchor.current < d ? { from: anchor.current, to: d } : { from: d, to: anchor.current }); else { anchor.current = d; go.current({ from: d, to: d }); } }} onFocus={() => setCursor(d)}
      onMouseMove={e => tip.show(<><TipTitle>{dayText(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</TipTitle><TipRow name="Tokens" value={v ? exact.format(v) : 'No saved usage'} />{v && <TipRow name="Rank" value={`${records.place.get(d)! + 1} of ${records.count}`} />}</>, { x: e.clientX, y: e.clientY })} />; }), [records, cursor, tip]);
  const place = (d: string) => { const i = span(first, d) - 1; return [Math.floor(i / 7), i % 7] as const; }, [c0, r0] = place(filter.from), [c1, r1] = place(filter.to);
  return <div className="st-year" ref={ref} style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }} role="group" aria-label="Days of the year" onKeyDown={keys} onMouseLeave={tip.hide}>{cells}<svg className="st-veil" viewBox={`0 0 ${weeks} 7`} preserveAspectRatio="none" aria-hidden="true"><path d={`M0,0H${c0 + 1}V${r0}H${c0}V7H0Z M${weeks},0V7H${c1}V${r1 + 1}H${c1 + 1}V0Z`} /></svg></div>;
}

/** The four token types as one bar and one row each. */
function Types() {
  const { cube, sel, filter } = useCockpit();
  const open = useOpenDetail();
  const known = sel.types.every(t => t !== null), types = (known ? sel.types : [0n, 0n, 0n, 0n]) as bigint[], sum = types.reduce((s, v) => s + v, 0n), shade = (i: number) => ({ '--shade': `${[38, 100, 62, 18][i]}%` }) as CSSProperties;
  if (!known) return <p className="st-empty">{na}</p>;
  return <div className="st-types"><div className="st-typebar" aria-hidden="true">{types.map((v, i) => <i key={i} style={{ ...shade(i), flexGrow: Math.max(.002, share(v, sum)) }} />)}</div><ul>{typeNames.map((name, i) => <li key={name}><button type="button" aria-haspopup="dialog" onClick={() => open({ label: `${name} details`, title: name, content: <dl className="detail-rows"><dt>Tokens</dt><dd>{exact.format(types[i]!)}</dd><dt>Share</dt><dd>{sum > 0n ? percentText(types[i]!, sum) : na}</dd><dt>Dates</dt><dd>{filter.from} to {filter.to}, days in {cube.view.timeZone}</dd></dl> })}><i aria-hidden="true" style={shade(i)} /><span>{name}</span><b>{exact.format(types[i]!)}</b><small>{sum > 0n ? percentText(types[i]!, sum) : na}</small></button></li>)}</ul></div>;
}

const views = ['Map', 'Projects', 'Sessions', 'Hours', 'Token types', 'Year', 'Month pace', 'Sizes'] as const;
/** Every other picture of the selection, one at a time and at full size. */
export function Explore({ view, profiles, quotas }: { view: LocalUsageView; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined> }) {
  const { cube, sel, filter } = useCockpit();
  const [kind, setKind] = useState<(typeof views)[number]>('Map');
  const [ref, , height] = useBox<HTMLDivElement>();
  const split = { Map: sel.splits.models, Projects: sel.splits.projects, Sessions: sel.splits.sessions, 'Token types': sel.splits.types }[kind as string], mark = split === false ? 'Not split' : split !== undefined && sel.partial > 0 ? 'Incomplete' : null;
  const body = { Map: () => view.tools.length > 0 ? <div className="st-map" ref={ref}><FlowMap key={sel.splits.models ? 'model' : 'project'} start={sel.splits.models ? 'model' : 'project'} view={view} profiles={profiles} quotas={quotas} dense={Math.max(260, height - 56)} slots={cube.slots} /></div> : <p className="st-empty">No saved usage</p>, Projects: () => <Projects />, Sessions: () => <Sessions />, Hours: () => <Hours />, 'Token types': () => <Types />, Year: () => <Year />, 'Month pace': () => <Pace />, Sizes: () => <Sizes /> }[kind];
  return <Card id="explore" title="Explore" mark={mark} aside={<Tabs label="View" value={kind} options={views} onChange={setKind} />}><div className="st-view" data-cockpit-view={kind} key={kind} data-filter={filter.tool ?? undefined}>{body()}</div></Card>;
}

const boards = ['Days', 'Weeks', 'Months', 'Sessions', 'Everyone'] as const;
/** Your own days, weeks, months and sessions by size. Everyone contacts the service only after its own button. */
export function Board() {
  const { records, filter, set, cube } = useCockpit();
  const { setPin } = useHighlight();
  const [kind, setKind] = useState<(typeof boards)[number]>('Days');
  const tabs = <Tabs label="Board" value={kind} options={boards} onChange={setKind} />;
  if (kind === 'Everyone') return <Card id="board" title="Leaderboard" aside={tabs}><div className="st-everyone"><b>Self-reported</b><LeaderboardRankAccess disabled={false} /></div></Card>;
  const list = records.boards[kind], top = list[0]?.tokens ?? 1n, now = { Days: cube.end, Weeks: addDays(cube.end, -weekdayOf(cube.end)), Months: `${cube.end.slice(0, 8)}01`, Sessions: '' }[kind], mine = list.findIndex(e => e.id === now);
  const pick = (e: Entry) => { set({ from: e.from < cube.start ? cube.start : e.from, to: e.to > cube.end ? cube.end : e.to, weekday: null }); if (kind === 'Sessions') setPin(e.id); };
  const row = (e: Entry, i: number) => <li key={e.id}><button type="button" aria-pressed={filter.from === e.from && filter.to === e.to} data-rank={i + 1} data-mine={i === mine || undefined} onClick={() => pick(e)}><span>{i + 1}</span><bdi>{i === mine ? { Days: 'Today', Weeks: 'This week', Months: 'This month', Sessions: e.name }[kind] : e.name}</bdi><b>{compactCount(e.tokens)}</b><small>{e.note ?? ''}</small><em aria-hidden="true"><i style={{ width: `${share(e.tokens, top) * 100}%` }} /></em></button></li>;
  // Today keeps its row when its place is below the list.
  return <Card id="board" title="Leaderboard" aside={tabs}><ol className="st-rows" aria-label={`${kind} by tokens`}>{list.slice(0, mine >= 10 ? 9 : 10).map(row)}{mine >= 10 && row(list[mine]!, mine)}</ol>{list.length === 0 && <p className="st-empty">{na}</p>}</Card>;
}

/** What is left, on every account. */
export function Left({ profiles, quotas, onAccounts }: { profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; onAccounts: () => void }) {
  const go = () => document.getElementById('report-limits')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  return <Card id="left" title="Left">{profiles.length === 0 ? <button type="button" className="st-link" onClick={onAccounts}>Add account</button> : <ul className="st-left">{profiles.map(p => { const windows = windowsOf(quotas[p.id]); return <li key={p.id}><button type="button" onClick={go}><Rings windows={windows.map(x => x.window)} size={40} /><span><bdi>{p.label}</bdi>{windows.length === 0 ? <small>{na}</small> : windows.slice(0, 2).map(({ window: x }, i) => <small key={i} data-attention={x.derivedRemainingPercent <= 10 ? 'low' : x.derivedRemainingPercent <= 25 ? 'warn' : undefined}><b>{x.derivedRemainingPercent}%</b> {x.label} <ResetCountdown phrase resetsAtUnix={x.resetsAtUnix} /></small>)}</span></button></li>; })}</ul>}</Card>;
}
