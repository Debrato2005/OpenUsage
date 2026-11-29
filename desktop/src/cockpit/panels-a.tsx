import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useOpenDetail, Mark } from '../detail-panel';
import { dollars } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { DotText } from '../report/dot-number';
import { duration, minutesOf } from '../report/session-field';
import { CountUp, TipRow, TipTitle, percentText, prefersReducedMotion, useTooltip } from '../viz';
import { addDays, DAY, span, typeNames, weekdayNames, type Filter } from './cube';
import { Flash, Panel, burst, dayText, exact, ink, named, share, useBox, useCockpit } from './kit';
import { levelAt } from './game';

const na = 'Not available';
const day = dayText;
const money = (v: bigint | null) => v === null ? na : dollars(v);

/** The number of the selection, against the same number of days before it. */
export function Hero() {
  const { cube, filter, sel, but } = useCockpit();
  const open = useOpenDetail();
  const length = span(filter.from, filter.to), from = addDays(filter.from, -length);
  const before = useMemo(() => { if (from < cube.start) return null; let sum = 0n; for (const [date, tokens] of but('date').perDay) if (date >= from && date < filter.from) sum += tokens; return sum; }, [cube, filter]);
  const change = before && before > 0n ? (sel.tokens - before) * 100n / before : null;
  const tools = allTools.filter(t => (sel.perTool.get(t) ?? 0n) > 0n);
  const details = () => open({ label: 'Selected tokens', title: 'Selected tokens', content: <dl className="detail-rows"><dt>Exact value</dt><dd>{exact.format(sel.tokens)}</dd>{tools.map(t => <span className="detail-row-pair" key={t}><dt>{localLogToolNames[t]}</dt><dd>{exact.format(sel.perTool.get(t)!)}, {percentText(sel.perTool.get(t)!, sel.tokens)}</dd></span>)}<dt>Dates</dt><dd>{filter.from} to {filter.to}, days in {cube.view.timeZone}</dd><dt>{length} days before</dt><dd>{before === null ? na : exact.format(before)}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {cube.view.scannerVersions.join(', ') || na}</dd></dl> });
  return <Panel id="hero" title="Tokens" aside={<span>{day(filter.from, { month: 'short', day: 'numeric' })} – {day(filter.to, { month: 'short', day: 'numeric' })}, {length} days</span>}>
    <button type="button" className="ck-hero" aria-haspopup="dialog" aria-label={`${exact.format(sel.tokens)} tokens`} onClick={details}><DotText text={compactCount(sel.tokens)} shares={tools.map(t => ({ tint: localLogToolTints[t], weight: sel.perTool.get(t)! }))} /></button>
    <div className="ck-hero-foot"><b><CountUp value={sel.tokens} format={v => exact.format(v)} /></b>{change !== null && <span data-direction={change < 0n ? 'down' : 'up'}>{change < 0n ? '▼' : '▲'} {String(change < 0n ? -change : change)}%</span>}</div>
    <div className="ck-split" aria-hidden="true">{tools.map(t => <i key={t} data-tint={localLogToolTints[t]} style={{ flexGrow: share(sel.perTool.get(t)!, sel.tokens) }} />)}</div>
  </Panel>;
}

function Spark({ values }: { values: bigint[] }) {
  const max = values.reduce((m, v) => v > m ? v : m, 1n);
  return <svg className="ck-spark" viewBox={`0 0 ${Math.max(1, values.length)} 20`} preserveAspectRatio="none" aria-hidden="true">{values.map((v, i) => v > 0n ? <rect key={i} x={i + .12} width=".76" y={20 - share(v, max) * 20} height={share(v, max) * 20} /> : null)}</svg>;
}
function Mini({ values, tone }: { values: (bigint | null)[]; tone?: LocalLogTool | null }) {
  const max = values.reduce<bigint>((m, v) => v !== null && v > m ? v : m, 0n);
  return <svg className="ck-mini" viewBox={`0 0 ${values.length} 20`} preserveAspectRatio="none" aria-hidden="true" data-tint={tone ? localLogToolTints[tone] : undefined}>{values.map((v, i) => v ? <rect key={i} x={i + .1} width=".8" y={20 - share(v, max) * 20} height={share(v, max) * 20} /> : null)}</svg>;
}

/** Sixteen answers at once. Each one follows the filters and opens its detail panel. */
export function Tiles() {
  const { cube, filter, sel, game } = useCockpit();
  const open = useOpenDetail();
  const weeks = useMemo(() => { const out: bigint[] = [], bins = Math.min(28, span(filter.from, filter.to)); const size = span(filter.from, filter.to) / bins; for (let i = 0; i < bins; i++) out.push(0n); for (const [d, v] of sel.perDay) out[Math.min(bins - 1, Math.floor((span(filter.from, d) - 1) / size))]! += v; return out; }, [sel, filter]);
  const active = sel.perDay.size, all = span(filter.from, filter.to), models = [...sel.perModel].sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1), projects = [...sel.perProject].sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1);
  const sessions = sel.sessions, largest = sessions.reduce<(typeof sessions)[number] | null>((b, s) => !b || BigInt(s.totalTokens) > BigInt(b.totalTokens) ? s : b, null);
  const timed = sessions.flatMap(s => { const m = minutesOf(s); return m === null ? [] : [m]; }), minutes = timed.reduce((s, m) => s + m, 0), longest = timed.reduce((m, v) => Math.max(m, v), 0);
  const busiest = [...sel.perDay].reduce<[string, bigint] | null>((b, d) => !b || d[1] > b[1] ? d : b, null);
  const known = sel.types.every(t => t !== null), types = sel.types as bigint[], typed = known ? types.reduce((s, v) => s + v, 0n) : 0n;
  const wd = sel.perWeekday.reduce((b, v, i) => v > sel.perWeekday[b]! ? i : b, 0);
  const percent = (part: bigint, whole: bigint) => whole > 0n ? percentText(part, whole) : na;
  type Tile = [string, string, string, string, 'bars' | null];
  const tiles: Tile[] = [
    ['value', 'Estimated value', money(sel.value), 'At public API prices', null],
    ['average', 'Per active day', active ? compactCount(sel.tokens / BigInt(active)) : na, `${active} of ${all} days`, 'bars'],
    ['busiest', 'Busiest day', busiest ? compactCount(busiest[1]) : na, busiest ? day(busiest[0]) : '', null],
    ['weekday', 'Top weekday', sel.tokens > 0n ? weekdayNames[wd]!.slice(0, 3) : na, percent(sel.perWeekday[wd]!, sel.tokens), null],
    ['model', 'Top model', sel.splits.models && models[0] ? named(models[0][0]) : na, sel.splits.models && models[0] ? percent(models[0][1].tokens, sel.tokens) : '', null],
    ['project', 'Top project', sel.splits.projects && projects[0] ? named(projects[0][0]) : na, sel.splits.projects && projects[0] ? compactCount(projects[0][1].tokens) : '', null],
    ['million', 'Per million', sel.value !== null && sel.tokens > 0n ? money(sel.value * 1_000_000n / sel.tokens) : na, 'Estimated value', null],
    ['cache', 'Cache reads', known ? percent(types[3]!, typed) : na, known ? compactCount(types[3]!) : '', null],
    ['output', 'Output', known ? percent(types[1]!, typed) : na, known ? compactCount(types[1]!) : '', null],
    ['ratio', 'Read per written', known && types[1]! > 0n ? `${((types[0]! + types[3]!) / types[1]!).toString()}×` : na, 'Read per output token', null],
    // Usage without a saved session is unknown sessions, not zero sessions.
    ['sessions', 'Sessions', sel.splits.sessions && sessions.length > 0 ? exact.format(sessions.length) : na, sel.splits.sessions && active && sessions.length > 0 ? `${(sessions.length / active).toFixed(1)} per active day` : '', null],
    ['largest', 'Largest session', sel.splits.sessions && largest ? compactCount(BigInt(largest.totalTokens)) : na, sel.splits.sessions && largest?.endUtc ? day(largest.endUtc.slice(0, 10)) : '', null],
    ['longest', 'Longest session', sel.splits.sessions && timed.length ? duration(longest) : na, sel.splits.sessions && timed.length ? `${timed.length} timed` : '', null],
    ['hours', 'Session time', sel.splits.sessions && timed.length ? `${Math.round(minutes / 60)}h` : na, sel.splits.sessions && timed.length ? `${duration(Math.round(minutes / timed.length))} average` : '', null],
    ['streak', 'Streak', `${game.current}d`, `Best ${game.longest.days}d`, null],
    ['rank', 'Today', game.todayTokens === null ? na : compactCount(game.todayTokens), game.todayTokens === null ? '' : `#${game.place.get(game.today)! + 1} of ${game.count} days`, null],
  ];
  const details = ([id, name, value, sub]: Tile) => open({ label: `${name} details`, title: name, content: <dl className="detail-rows"><dt>{name}</dt><dd>{value}</dd>{sub && <><dt>Context</dt><dd>{sub}</dd></>}{id === 'value' && <><dt>Calculation</dt><dd>Tokens at public API prices, not money paid{!sel.complete && '. Some tokens have no price.'}</dd></>}{['streak', 'rank'].includes(id) ? <><dt>Scope</dt><dd>All saved days from {cube.start} to {cube.end}. The filters do not change it.</dd></> : <><dt>Scope</dt><dd>{filter.from} to {filter.to}{filter.weekday !== null && `, ${weekdayNames[filter.weekday]}s`}{filter.tool && `, ${localLogToolNames[filter.tool]}`}{filter.model && `, ${named(filter.model)}`}{filter.project && `, ${named(filter.project)}`}</dd></>}<dt>Source</dt><dd>Local logs on this device, read by ccusage {cube.view.scannerVersions.join(', ') || na}</dd></dl> });
  return <Panel id="tiles" title="Stats"><div className="ck-tiles">{tiles.map(t => <button key={t[0]} type="button" aria-haspopup="dialog" data-cockpit-tile={t[0]} onClick={() => details(t)}>
    <span>{t[1]}</span><b><Flash value={t[2]}><bdi>{t[2]}</bdi></Flash></b><small>{t[0] === 'value' && !sel.complete && sel.value !== null ? <Mark>Incomplete</Mark> : t[3]}</small>{t[4] && <Mini values={weeks} />}</button>)}</div></Panel>;
}

/** The level, the streak and today. The emblem is a button, because a level should feel like something. */
export function Level() {
  const { game, cube } = useCockpit();
  const open = useOpenDetail();
  const tip = useTooltip();
  const l = game.level, strip = Array.from({ length: 35 }, (_, i) => addDays(cube.end, i - 34));
  return <Panel id="level" title="Level" aside={<span>{l.tier}</span>}>
    <div className="ck-level">
      <button type="button" className="ck-emblem" data-tier={l.tierIndex} aria-label={`Level ${l.level}, ${l.tier}`} onClick={event => { burst(event.currentTarget); }}>
        <svg viewBox="0 0 120 120" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => { const on = i < l.level % 10 || (i === l.level % 10 && l.part > .5), a0 = (i / 10) * 360 - 90 + 3, a1 = ((i + 1) / 10) * 360 - 90 - 3, p = (r: number, a: number) => `${60 + r * Math.cos(a * Math.PI / 180)},${60 + r * Math.sin(a * Math.PI / 180)}`; return <path key={i} d={`M${p(50, a0)}A50,50 0 0 1 ${p(50, a1)}L${p(57, a1)}A57,57 0 0 0 ${p(57, a0)}Z`} data-on={on || undefined} />; })}<path className="ck-hex" d="M60 14 99.8 37v46L60 106 20.2 83V37Z" /></svg><b>{l.level}</b></button>
      <div className="ck-level-facts"><button type="button" className="ck-xp" aria-haspopup="dialog" aria-label={`${percentText(game.all - l.low, l.high - l.low)} of level ${l.level}`} onClick={() => open({ label: 'Level', title: `Level ${l.level}, ${l.tier}`, content: <dl className="detail-rows"><dt>Tokens in the last year</dt><dd>{exact.format(game.all)}</dd><dt>Level {l.level} starts at</dt><dd>{exact.format(l.low)}</dd><dt>Level {l.level + 1} starts at</dt><dd>{exact.format(l.high)}</dd><dt>{l.next ?? 'Top tier'}</dt><dd>{l.next ? `Level ${(l.tierIndex + 1) * 10}, ${exact.format(levelAt((l.tierIndex + 1) * 10))} tokens` : 'No tier above'}</dd><dt>Calculation</dt><dd>Ten levels for every ten times more tokens. A level counts tokens only.</dd></dl> })}><span><b>{compactCount(l.high - game.all)}</b> to level {l.level + 1}</span><i><i style={{ width: `${l.part * 100}%` }} /></i></button>
        <div className="ck-flame"><b data-lit={game.totals.has(game.today) || undefined}>{game.current}</b><span>day streak<small>{game.totals.has(game.today) ? 'Today is saved' : game.current > 0 ? 'Nothing saved today yet' : `Best ${game.longest.days}`}</small></span></div></div>
    </div>
    <ul className="ck-next" aria-label="Closest badges">{[...game.badges].filter(b => !b.won).sort((a, b) => b.part - a.part).slice(0, 2).map(b => <li key={b.id}><span>{b.name}</span><i><i style={{ width: `${b.part * 100}%` }} /></i><b>{Math.floor(b.part * 100)}%</b></li>)}</ul>
    <div className="ck-strip" role="img" aria-label={`Last 35 days: ${strip.filter(d => game.totals.has(d)).length} active`}>{strip.map(d => { const r = game.rarity(d); return <i key={d} data-rarity={r ?? undefined} onMouseMove={e => tip.show(<><TipTitle>{day(d)}</TipTitle><TipRow name="Tokens" value={game.totals.has(d) ? exact.format(game.totals.get(d)!) : 'No saved usage'} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide} />; })}</div>
  </Panel>;
}

/** The year on a canvas. Drag selects days, the window moves and resizes, and Play sweeps it through the year. */
export function Timeline() {
  const { cube, filter, set, but, touched, reset } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useTooltip();
  const [playing, setPlaying] = useState(false);
  // Colours change with the theme only. Pointer moves are joined to one filter for each frame.
  const palette = useRef<{ theme: string; colors: string[]; other: string } | null>(null), frame = useRef(0), pending = useRef<[number, number] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<{ kind: 'new' | 'move' | 'from' | 'to'; start: number; from: number; to: number } | null>(null);
  const n = span(cube.start, cube.end), x = (i: number) => i / n * w, index = (px: number) => Math.max(0, Math.min(n - 1, Math.floor(px / Math.max(1, w) * n)));
  const a = span(cube.start, filter.from) - 1, b = span(cube.start, filter.to) - 1;
  const rest = but('date'), order = useMemo(() => [...cube.slots.keys()], [cube]);
  const months = useMemo(() => { const out: [number, string][] = []; for (let i = 0; i < n; i++) { const d = addDays(cube.start, i); if (d.endsWith('-01')) out.push([i, day(d, { month: 'short' })]); } return out; }, [cube.start, n]);
  useEffect(() => {
    const node = canvas.current;
    if (!node || !w || !h) return;
    const ratio = window.devicePixelRatio || 1, theme = `${document.documentElement.dataset.theme}${matchMedia('(prefers-color-scheme: dark)').matches}`, g = node.getContext('2d')!;
    node.width = w * ratio; node.height = h * ratio; g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    if (palette.current?.theme !== theme) { const style = getComputedStyle(node); palette.current = { theme, colors: Array.from({ length: 8 }, (_, i) => style.getPropertyValue(`--m${i}`).trim()), other: style.getPropertyValue('--mo').trim() }; }
    const { colors, other } = palette.current;
    const max = [...rest.perDay.values()].reduce((m, v) => v > m ? v : m, 1n), plot = h - 16, width = Math.max(1, w / n - (w / n > 3 ? 1 : .25));
    for (const fact of rest.days) {
      const i = span(cube.start, fact.date) - 1, inside = i >= a && i <= b, total = rest.perDay.get(fact.date)!;
      let y = plot; g.globalAlpha = inside ? 1 : .22;
      const bar = (tokens: bigint, color: string) => { const height = share(tokens, max) * (plot - 4); g.fillStyle = color; g.fillRect(x(i), y - height, width, Math.max(height, .6)); y -= height; };
      if (filter.project) { bar(total, colors[(cube.slots.get(order.find(k => k.split(':')[1] === filter.project!.split(':')[1]) ?? '') ?? 0)]!); continue; }
      let placed = 0n; for (const key of order) { const m = fact.models.find(v => v.key === key); if (m && m.tokens > 0n && (!filter.model || m.key === filter.model) && (!filter.tool || m.tool === filter.tool)) { bar(m.tokens, colors[cube.slots.get(key)!]!); placed += m.tokens; } }
      if (total > placed) bar(total - placed, other);
    }
    // Days that the cube has not read yet keep their saved total as an outline.
    g.globalAlpha = .5; g.fillStyle = other; for (const [date, row] of cube.totals) if (!cube.days.has(date)) { const sum = [...row.values()].reduce((s, v) => s + v, 0n), height = share(sum, max) * (plot - 4); g.fillRect(x(span(cube.start, date) - 1), plot - height, width, height); }
  }, [cube, rest, filter, w, h]);
  useEffect(() => {
    if (!playing) return;
    const length = span(filter.from, filter.to);
    const timer = window.setTimeout(() => { if (filter.to >= cube.end) { setPlaying(false); return; } const step = Math.max(1, Math.round(n / 240)), from = addDays(filter.from, step); set({ from, to: addDays(from, length - 1) > cube.end ? cube.end : addDays(from, length - 1) }); }, 70);
    return () => window.clearTimeout(timer);
  }, [playing, filter]);
  const range = (from: number, to: number) => set({ from: addDays(cube.start, Math.max(0, Math.min(from, to))), to: addDays(cube.start, Math.min(n - 1, Math.max(from, to))) });
  const later = (from: number, to: number) => { pending.current = [from, to]; if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; const p = pending.current; pending.current = null; if (p) latest.current(...p); }); };
  const latest = useRef(range); latest.current = range;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const px = (event: { clientX: number; currentTarget: Element }) => event.clientX - event.currentTarget.getBoundingClientRect().left;
  const keys = (event: KeyboardEvent) => {
    const step = event.ctrlKey ? 7 : 1, dir = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    if (event.key === 'Escape' && touched) { reset(); event.preventDefault(); event.stopPropagation(); return; }
    if (!dir) return;
    event.preventDefault();
    if (event.shiftKey) range(a, Math.max(a, b + dir)); else { const d = Math.max(-a, Math.min(n - 1 - b, dir)); range(a + d, b + d); }
  };
  const play = () => { if (playing) { setPlaying(false); return; } if (filter.to >= cube.end) { const length = Math.min(30, span(filter.from, filter.to)); set({ from: cube.start, to: addDays(cube.start, length - 1) }); } setPlaying(true); };
  const date = hover === null ? null : addDays(cube.start, hover);
  return <Panel id="time" title="Timeline" aside={<>{cube.loaded < cube.wanted && !cube.failed && <span role="status">{cube.loaded} of {cube.wanted} days</span>}<div className="ck-tabs" role="group" aria-label="Window">{([[7, '7d'], [30, '30d'], [90, '90d'], [n, 'Year']] as const).map(([days, name]) => <button key={name} type="button" aria-pressed={filter.to === cube.end && span(filter.from, filter.to) === days} onClick={() => { setPlaying(false); set({ from: addDays(cube.end, 1 - days), to: cube.end }); }}>{name}</button>)}<button type="button" data-cockpit-play aria-pressed={playing} onClick={play}>{playing ? '■ Stop' : '▶ Play'}</button></div></>}>
    <div className="ck-time" ref={ref} role="slider" tabIndex={0} aria-label="Selected days. Arrow keys move the window, and Shift resizes it." aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={b} aria-valuetext={`${filter.from} to ${filter.to}`} onKeyDown={keys} data-cockpit-brush={`${filter.from}:${filter.to}`}
      onPointerDown={event => { setPlaying(false); const p = px(event), i = index(p), near = (v: number) => Math.abs(v - p) < 7; event.currentTarget.setPointerCapture(event.pointerId); drag.current = { kind: near(x(a)) ? 'from' : near(x(b + 1)) ? 'to' : i > a && i < b && b - a < n - 1 ? 'move' : 'new', start: i, from: a, to: b }; if (drag.current.kind === 'new') range(i, i); }}
      onPointerMove={event => { const p = px(event), i = index(p), d = drag.current; setHover(i); if (!d) { const when = addDays(cube.start, i), fact = cube.days.get(when); tip.show(<><TipTitle>{day(when, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</TipTitle>{fact ? [...fact.models].sort((m, o) => o.tokens > m.tokens ? 1 : -1).slice(0, 7).map(m => <span key={m.key} className="ck-tip" {...ink(cube, m.key, m.tool)}><TipRow tint={0} name={<bdi>{m.model}</bdi>} value={exact.format(m.tokens)} /></span>) : null}<TipRow strong name="Total" value={cube.totals.has(when) ? exact.format([...cube.totals.get(when)!.values()].reduce((s, v) => s + v, 0n)) : 'No saved usage'} /></>, { x: event.clientX, y: event.clientY }); return; }
        tip.hide(); if (d.kind === 'new') later(d.start, i); else if (d.kind === 'from') later(Math.min(i, d.to), d.to); else if (d.kind === 'to') later(d.from, Math.max(i, d.from)); else { const move = Math.max(-d.from, Math.min(n - 1 - d.to, i - d.start)); later(d.from + move, d.to + move); } }}
      onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { if (!drag.current) { setHover(null); tip.hide(); } }} onDoubleClick={reset}>
      <canvas ref={canvas} aria-hidden="true" style={{ width: w, height: h }} />
      {months.map(([i, name]) => <span key={i} className="ck-month" style={{ left: x(i) }}>{name}</span>)}
      <span className="ck-window" style={{ left: x(a), width: Math.max(3, x(b + 1) - x(a)) }}><i /><i /></span>
      {date && <span className="ck-cursor" style={{ left: x(hover!) + w / n / 2 }} />}
    </div>
  </Panel>;
}

/** Ranked models over their own ghost: the bar is the selection, and the outline is everything else the filters would allow. */
export function Models() {
  const { cube, filter, set, sel, but } = useCockpit();
  const tip = useTooltip();
  const own = but('model'), all = but('model', 'date', 'weekday', 'tool', 'project'), rows = [...all.perModel].filter(([, m]) => m.tokens > 0n).map(([key, m]) => ({ key, tool: key.split(':')[1] as LocalLogTool, all: m.tokens, now: own.perModel.get(key)?.tokens ?? 0n, value: own.perModel.get(key)?.value ?? null })).sort((a, b) => b.now > a.now ? 1 : b.now < a.now ? -1 : b.all > a.all ? 1 : -1);
  // Each row carries its own year in 40 steps, so a rise or a fall shows without a click.
  const trend = useMemo(() => { const bins = 40, size = span(cube.start, cube.end) / bins, out = new Map<string, bigint[]>(); for (const d of cube.days.values()) for (const m of d.models) { const row = out.get(m.key) ?? Array.from({ length: bins }, () => 0n); row[Math.min(bins - 1, Math.floor((span(cube.start, d.date) - 1) / size))]! += m.tokens; out.set(m.key, row); } return out; }, [cube]);
  const max = rows.reduce((m, r) => r.all > m ? r.all : m, 1n), top = rows.reduce((m, r) => r.now > m ? r.now : m, 1n), sum = rows.reduce((s, r) => s + r.now, 0n);
  return <Panel id="models" title="Models" mark={!sel.splits.models ? 'Not split' : sel.partial ? 'Incomplete' : null} aside={<span>{rows.filter(r => r.now > 0n).length} in use</span>}>
    <ol className="ck-rows" aria-label="Models">{rows.slice(0, 14).map(r => <li key={r.key} {...ink(cube, r.key, r.tool)}><button type="button" aria-pressed={filter.model === r.key} data-cockpit-model={r.key} data-dim={filter.model && filter.model !== r.key ? '' : undefined} onClick={() => set({ model: filter.model === r.key ? null : r.key, project: null })}
      onMouseMove={e => tip.show(<><TipTitle><bdi>{named(r.key)}</bdi></TipTitle><TipRow name="Selected" value={exact.format(r.now)} /><TipRow name="Share" value={percentText(r.now, sum)} /><TipRow name="Estimated value" value={money(r.value)} /><TipRow strong name="Year" value={exact.format(r.all)} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide}>
      <span className="ck-fill" style={{ width: `${share(r.now, top) * 100}%` }} /><span className="ck-ghost" style={{ width: `${share(r.all, max) * 100}%` }} /><bdi>{named(r.key)}</bdi><Spark values={trend.get(r.key) ?? []} /><b><Flash value={String(r.now)}>{compactCount(r.now)}</Flash></b><small>{percentText(r.now, sum)}</small></button></li>)}</ol>
  </Panel>;
}

/** Token types as four towers with their share written inside. */
export function Types() {
  const { cube, sel, filter } = useCockpit();
  const open = useOpenDetail();
  const known = sel.types.every(t => t !== null), types = (known ? sel.types : [0n, 0n, 0n, 0n]) as bigint[], sum = types.reduce((s, v) => s + v, 0n), max = types.reduce((m, v) => v > m ? v : m, 1n);
  return <Panel id="types" title="Token types" mark={sel.splits.types ? known ? null : 'Incomplete' : 'Not split'}><div className="ck-towers">{typeNames.map((name, i) => <button key={name} type="button" aria-haspopup="dialog" data-model-slot={[6, 2, 4, 5][i]} aria-label={`${name}: ${known ? `${exact.format(types[i]!)} tokens` : na}`} onClick={() => open({ label: `${name} details`, title: name, content: <dl className="detail-rows"><dt>Tokens</dt><dd>{known ? exact.format(types[i]!) : na}</dd><dt>Share</dt><dd>{known && sum > 0n ? percentText(types[i]!, sum) : na}</dd><dt>Dates</dt><dd>{filter.from} to {filter.to}, days in {cube.view.timeZone}</dd></dl> })}>
    <span className="ck-tower"><i style={{ height: `${known ? 8 + Math.sqrt(share(types[i]!, max)) * 92 : 8}%` }}><b>{known && sum > 0n ? percentText(types[i]!, sum) : '–'}</b></i></span><small>{name}</small></button>)}</div></Panel>;
}

/** Who wins the day: a tug of war, and the result of every contested day. */
export function Duel() {
  const { filter, set, sel, but, game } = useCockpit();
  const tip = useTooltip();
  const own = but('tool', 'model', 'project'), [one, two] = allTools.filter(t => (game.tools.get(t) ?? 0n) > 0n);
  if (!one || !two) return <Panel id="duel" title="Duel"><p className="ck-empty">{one ? localLogToolNames[one] : na} only</p></Panel>;
  const a = own.perTool.get(one) ?? 0n, b = own.perTool.get(two) ?? 0n, results = game.results.filter(r => r.date >= filter.from && r.date <= filter.to), wins = (t: string) => results.filter(r => r.winner === t).length;
  let run = 0; const last = results.at(-1)?.winner; for (let i = results.length - 1; i >= 0 && results[i]!.winner === last; i--) run++;
  const side = (tool: LocalLogTool, tokens: bigint) => <button type="button" data-tint={localLogToolTints[tool]} aria-pressed={filter.tool === tool} data-cockpit-duel={tool} onClick={() => set({ tool: filter.tool === tool ? null : tool, model: null, project: null })}><span>{localLogToolNames[tool]}</span><b><Flash value={String(wins(tool))}>{wins(tool)}</Flash></b><small>{compactCount(tokens)}</small></button>;
  return <Panel id="duel" title="Duel" aside={<span>{results.length} contested days</span>}><div className="ck-duel">{side(one, a)}<em>days won</em>{side(two, b)}</div>
    <div className="ck-tug" role="img" aria-label={`${localLogToolNames[one]} ${percentText(a, a + b)}, ${localLogToolNames[two]} ${percentText(b, a + b)}`}><i data-tint={localLogToolTints[one]} style={{ width: `${share(a, a + b) * 100}%` }} /><i data-tint={localLogToolTints[two]} style={{ width: `${share(b, a + b) * 100}%` }} /><span style={{ left: `${share(a, a + b) * 100}%` }} /></div>
    <div className="ck-results" aria-hidden="true">{results.slice(-60).map(r => <i key={r.date} data-tint={localLogToolTints[r.winner as LocalLogTool]} data-side={r.winner === one ? 'a' : 'b'} onMouseMove={e => tip.show(<><TipTitle>{day(r.date)}</TipTitle><TipRow tint={localLogToolTints[r.winner as LocalLogTool]} name="Winner" value={localLogToolNames[r.winner as LocalLogTool]} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide} />)}</div>
    {last && run > 1 && <p className="ck-note">{localLogToolNames[last as LocalLogTool]} won the last {run}</p>}{sel.tokens === 0n && <p className="ck-note">No saved usage</p>}</Panel>;
}
export const reduced = prefersReducedMotion;
export type { Filter };
export { DAY };
