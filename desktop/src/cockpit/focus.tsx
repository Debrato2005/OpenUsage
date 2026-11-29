import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../components/ui/button';
import { Mark, useOpenDetail } from '../detail-panel';
import { dollars } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { TipRow, TipTitle, percentText, useTooltip } from '../viz';
import { addDays, span, weekdayOf, type DayFact } from './cube';
import { Card, dayText, exact, ink, named, share, useBox, useCockpit } from './kit';

const na = 'Not available';
const money = (v: bigint | null) => v === null ? na : dollars(v);
const short = (d: string) => dayText(d, { month: 'short', day: 'numeric' });

/** The eight answers of the selection, in one hairline grid. Each number opens its detail panel. */
export function Stats() {
  const { cube, filter, sel, but, records } = useCockpit();
  const open = useOpenDetail();
  const length = span(filter.from, filter.to), from = addDays(filter.from, -length);
  const before = useMemo(() => { if (from < cube.start) return null; let sum = 0n; for (const [date, tokens] of but('date').perDay) if (date >= from && date < filter.from) sum += tokens; return sum; }, [cube, filter]);
  const change = before && before > 0n ? (sel.tokens - before) * 100n / before : null;
  const active = sel.perDay.size, models = [...sel.perModel].sort((a, b) => b[1].tokens > a[1].tokens ? 1 : -1), busiest = [...sel.perDay].reduce<[string, bigint] | null>((b, d) => !b || d[1] > b[1] ? d : b, null);
  const known = sel.types.every(t => t !== null), types = sel.types as bigint[], typed = known ? types.reduce((s, v) => s + v, 0n) : 0n, sessions = sel.splits.sessions && sel.sessions.length > 0 ? sel.sessions.length : null;
  const cells: { id: string; name: string; value: string; note: string; mark?: boolean; more?: [string, string][] }[] = [
    { id: 'tokens', name: 'Tokens', value: compactCount(sel.tokens), note: change === null ? `${length} days` : `${change < 0n ? '↓' : '↑'} ${change < 0n ? -change : change}%, prior ${length === 1 ? 'day' : `${length} days`}`, more: [['Exact value', exact.format(sel.tokens)], ...allTools.filter(t => (sel.perTool.get(t) ?? 0n) > 0n).map((t): [string, string] => [localLogToolNames[t], `${exact.format(sel.perTool.get(t)!)}, ${percentText(sel.perTool.get(t)!, sel.tokens)}`]), [`${length} days before`, before === null ? na : exact.format(before)]] },
    { id: 'value', name: 'Estimated value', value: money(sel.value), note: 'At public API prices', mark: !sel.complete && sel.value !== null, more: [['Calculation', 'Tokens at public API prices, not money paid'], ['Per million tokens', sel.value !== null && sel.tokens > 0n ? money(sel.value * 1_000_000n / sel.tokens) : na]] },
    { id: 'sessions', name: 'Sessions', value: sessions === null ? na : exact.format(sessions), note: sessions !== null && active ? `${(sessions / active).toFixed(1)} per active day` : '' },
    { id: 'active', name: 'Active days', value: String(active), note: `Of ${length}` },
    { id: 'model', name: 'Top model', value: sel.splits.models && models[0] ? named(models[0][0]) : na, note: sel.splits.models && models[0] && sel.tokens > 0n ? percentText(models[0][1].tokens, sel.tokens) : '' },
    { id: 'cache', name: 'Cache reads', value: known && typed > 0n ? percentText(types[3]!, typed) : na, note: known && typed > 0n ? `${compactCount(types[3]!)} tokens` : '' },
    { id: 'busiest', name: 'Busiest day', value: busiest ? compactCount(busiest[1]) : na, note: busiest ? dayText(busiest[0]) : '' },
    { id: 'streak', name: 'Streak', value: `${records.current} ${records.current === 1 ? 'day' : 'days'}`, note: `Longest ${records.longest.days}` },
  ];
  return <div className="st-stats" role="group" aria-label="Summary">{cells.map(c => <button key={c.id} type="button" aria-haspopup="dialog" data-cockpit-stat={c.id} data-exact-value={c.id === 'tokens' ? String(sel.tokens) : undefined} aria-label={`${c.name}: ${c.id === 'tokens' ? exact.format(sel.tokens) : c.value}`}
    onClick={() => open({ label: `${c.name} details`, title: c.name, content: <dl className="detail-rows"><dt>{c.name}</dt><dd>{c.value}</dd>{c.more?.map(([k, v]) => <span className="detail-row-pair" key={k}><dt>{k}</dt><dd>{v}</dd></span>)}<dt>Scope</dt><dd>{c.id === 'streak' ? `All saved days from ${cube.start} to ${cube.end}` : `${filter.from} to ${filter.to}, days in ${cube.view.timeZone}`}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {cube.view.scannerVersions.join(', ') || na}</dd></dl> })}>
    <span>{c.name}</span><b><bdi>{c.value}</bdi></b><small>{c.mark ? <Mark>Incomplete</Mark> : c.note}</small></button>)}</div>;
}

type Part = { key: string | null; tool: LocalLogTool; tokens: bigint };
/** The models of a day in a fixed order. Tokens without a named model come last, in the colour of their tool. */
function partsOf(fact: DayFact, order: string[], f: { model: string | null; project: string | null; tool: LocalLogTool | null }, total: bigint): Part[] {
  if (f.project) return [{ key: null, tool: f.project.split(':')[1] as LocalLogTool, tokens: total }];
  const out: Part[] = [];
  for (const tool of allTools) {
    if (f.tool && tool !== f.tool || f.model && f.model.split(':')[1] !== tool) continue;
    const whole = f.model ? fact.models.filter(m => m.key === f.model).reduce((s, m) => s + m.tokens, 0n) : fact.tools.find(t => t.tool === tool)?.tokens ?? 0n;
    let placed = 0n;
    for (const key of order) { const m = fact.models.find(v => v.key === key && v.tool === tool); if (m && m.tokens > 0n && (!f.model || m.key === f.model)) { out.push({ key, tool, tokens: m.tokens }); placed += m.tokens; } }
    if (whole > placed) out.push({ key: fact.partial ? null : 'model:other', tool, tokens: whole - placed });
  }
  return out;
}

/** The selected days, large. Days up to a quarter, then weeks. The other columns step back under the pointer. */
export function Focus() {
  const { cube, filter, sel, set } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const tip = useTooltip();
  const [hover, setHover] = useState<number | null>(null), [cursor, setCursor] = useState<number | null>(null), hits = useRef<HTMLDivElement>(null);
  const order = useMemo(() => [...cube.slots.keys()], [cube]), n = span(filter.from, filter.to), weekly = n > 92;
  const columns = useMemo(() => { const out: { from: string; to: string; parts: Part[]; total: bigint; saved: boolean }[] = []; for (let from = weekly ? addDays(filter.from, -weekdayOf(filter.from)) : filter.from; from <= filter.to; from = addDays(from, weekly ? 7 : 1)) { const to = weekly ? addDays(from, 6) : from, sums = new Map<string, Part>(); let total = 0n; for (let d = from; d <= to; d = addDays(d, 1)) { const own = sel.perDay.get(d), fact = cube.days.get(d); if (!own || !fact) continue; total += own; for (const p of partsOf(fact, order, filter, own)) { const k = `${p.tool}${p.key}`, seen = sums.get(k); if (seen) seen.tokens += p.tokens; else sums.set(k, { ...p }); } } out.push({ from: from < filter.from ? filter.from : from, to: to > filter.to ? filter.to : to, parts: [...sums.values()], total, saved: total > 0n }); } return out; }, [cube, filter, sel]);
  const max = columns.reduce((m, c) => c.total > m ? c.total : m, 1n), rough = Number(max) / 4, power = 10 ** Math.floor(Math.log10(Math.max(1, rough))), tick = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map(m => m * power).find(m => m >= rough) ?? rough, top = BigInt(Math.max(1, Math.round(tick * 4)));
  const left = 48, bottom = 22, plot = Math.max(1, h - bottom - 8), slot = Math.max(1, (w - left) / columns.length), bar = Math.max(1, Math.min(30, slot * .78)), y = (v: bigint) => 8 + plot - share(v, top) * plot, every = Math.max(1, Math.ceil(64 / slot)), shown = hover ?? cursor;
  const name = (c: (typeof columns)[number]) => c.from === c.to ? dayText(c.from, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : `${short(c.from)} – ${short(c.to)}`;
  const tipFor = (c: (typeof columns)[number]) => <><TipTitle>{name(c)}</TipTitle>{[...c.parts].sort((a, b) => b.tokens > a.tokens ? 1 : -1).map(p => <span key={`${p.tool}${p.key}`} className="st-tip" {...ink(cube, p.key, p.tool)}><TipRow tint={localLogToolTints[p.tool]} name={<bdi>{p.key && cube.slots.has(p.key) ? named(p.key) : p.key ? `${localLogToolNames[p.tool]}, other` : localLogToolNames[p.tool]}</bdi>} value={exact.format(p.tokens)} /></span>)}<TipRow strong name="Total" value={c.saved ? exact.format(c.total) : 'No saved usage'} /></>;
  const keys = (e: KeyboardEvent) => { const at = cursor ?? columns.length - 1, next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: columns.length - 1 }[e.key]; if (next === undefined) return; e.preventDefault(); hits.current?.querySelectorAll<HTMLButtonElement>('button')[Math.max(0, Math.min(columns.length - 1, next))]?.focus(); };
  return <div className="st-focus" ref={ref} data-cockpit-focus={weekly ? 'week' : 'day'}>{w > 0 && <><svg width={w} height={h} role="img" aria-label={`Tokens per ${weekly ? 'week' : 'day'} by model, ${filter.from} to ${filter.to}`}>
    {[0n, 1n, 2n, 3n, 4n].map(i => <g key={String(i)}><line x1={left} x2={w} y1={y(top * i / 4n)} y2={y(top * i / 4n)} className="overview-grid" /><text x={left - 10} y={y(top * i / 4n) + 4} textAnchor="end" className="overview-axis">{i === 0n ? '0' : compactCount(top * i / 4n)}</text></g>)}
    {columns.map((c, i) => { let base = 0n; return <g key={c.from} className="st-column" data-faded={shown !== null && shown !== i || undefined}>{c.parts.map(p => { const y0 = y(base), y1 = y(base + p.tokens); base += p.tokens; return <rect key={`${p.tool}${p.key}`} {...ink(cube, p.key, p.tool)} x={left + i * slot + (slot - bar) / 2} width={bar} y={y1} height={Math.max(.5, y0 - y1 - (y0 - y1 > 3 ? 1 : 0))} rx={Math.min(1.5, bar / 4)} />; })}</g>; })}
    {columns.map((c, i) => i % every === 0 && <text key={c.from} x={left + i * slot + slot / 2} y={h - 5} textAnchor={i === 0 ? 'start' : 'middle'} className="overview-axis">{short(c.from)}</text>)}</svg>
    <div className="viz-hits" ref={hits} role="group" aria-label={`Tokens per ${weekly ? 'week' : 'day'}`} onKeyDown={keys} onMouseLeave={() => { setHover(null); tip.hide(); }}>{columns.map((c, i) => <button key={c.from} type="button" tabIndex={i === Math.min(columns.length - 1, cursor ?? columns.length - 1) ? 0 : -1} data-cockpit-column={c.from} aria-label={`${name(c)}: ${c.saved ? `${exact.format(c.total)} tokens` : 'no saved usage'}`} style={{ left: left + i * slot, width: slot, top: 8, height: plot }}
      onMouseMove={e => { setHover(i); tip.show(tipFor(c), { x: e.clientX, y: e.clientY }); }} onFocus={e => { setCursor(i); tip.show(tipFor(c), e.currentTarget.getBoundingClientRect()); }} onBlur={() => { setCursor(null); tip.hide(); }} onClick={() => { tip.hide(); setHover(null); set({ from: c.from, to: c.to }); }} />)}</div></>}</div>;
}

/** The whole year in one strip. Drag selects, the window moves and resizes, and Play sweeps it. */
export function Strip() {
  const { cube, filter, set, but, touched, reset } = useCockpit();
  const [ref, w, h] = useBox<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useTooltip();
  const [playing, setPlaying] = useState(false);
  // Colours change with the theme only. Pointer moves are joined to one filter for each frame.
  const palette = useRef<{ theme: string; on: string; off: string } | null>(null), frame = useRef(0), pending = useRef<[number, number] | null>(null), drag = useRef<{ kind: 'new' | 'move' | 'from' | 'to'; start: number; from: number; to: number } | null>(null);
  const n = span(cube.start, cube.end), x = (i: number) => i / n * w, index = (px: number) => Math.max(0, Math.min(n - 1, Math.floor(px / Math.max(1, w) * n))), a = span(cube.start, filter.from) - 1, b = span(cube.start, filter.to) - 1, rest = but('date');
  const months = useMemo(() => { const out: [number, string][] = []; for (let i = 0; i < n; i++) { const d = addDays(cube.start, i); if (d.endsWith('-01')) out.push([i, dayText(d, { month: 'short' })]); } return out; }, [cube.start, n]);
  useEffect(() => {
    const node = canvas.current;
    if (!node || !w || !h) return;
    const ratio = window.devicePixelRatio || 1, theme = `${document.documentElement.dataset.theme}${matchMedia('(prefers-color-scheme: dark)').matches}`, g = node.getContext('2d')!, plot = h - 16;
    node.width = w * ratio; node.height = h * ratio; g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    if (palette.current?.theme !== theme) { const style = getComputedStyle(node); palette.current = { theme, on: style.getPropertyValue('--text-strong').trim(), off: style.getPropertyValue('--control-border').trim() }; }
    const max = [...rest.perDay.values()].reduce((m, v) => v > m ? v : m, 1n), width = Math.max(1, w / n - (w / n > 3 ? 1 : .25));
    for (const [date, total] of rest.perDay) { const i = span(cube.start, date) - 1, inside = i >= a && i <= b, height = Math.max(1, Math.sqrt(share(total, max)) * (plot - 2)); g.fillStyle = inside ? palette.current.on : palette.current.off; g.globalAlpha = inside ? .9 : .55; g.fillRect(x(i), plot - height, width, height); }
  }, [cube, rest, filter, w, h]);
  useEffect(() => {
    if (!playing) return;
    const length = span(filter.from, filter.to);
    const timer = window.setTimeout(() => { if (filter.to >= cube.end) { setPlaying(false); return; } const from = addDays(filter.from, Math.max(1, Math.round(n / 240))), to = addDays(from, length - 1); set({ from, to: to > cube.end ? cube.end : to }); }, 70);
    return () => window.clearTimeout(timer);
  }, [playing, filter]);
  const range = (from: number, to: number) => set({ from: addDays(cube.start, Math.max(0, Math.min(from, to))), to: addDays(cube.start, Math.min(n - 1, Math.max(from, to))) });
  const latest = useRef(range); latest.current = range;
  const later = (from: number, to: number) => { pending.current = [from, to]; if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; const p = pending.current; pending.current = null; if (p) latest.current(...p); }); };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const px = (e: { clientX: number; currentTarget: Element }) => e.clientX - e.currentTarget.getBoundingClientRect().left;
  const keys = (e: KeyboardEvent) => { const step = e.ctrlKey ? 7 : 1, dir = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0; if (e.key === 'Escape' && touched) { reset(); e.preventDefault(); e.stopPropagation(); return; } if (!dir) return; e.preventDefault(); if (e.shiftKey) range(a, Math.max(a, b + dir)); else { const d = Math.max(-a, Math.min(n - 1 - b, dir)); range(a + d, b + d); } };
  const play = () => { if (playing) { setPlaying(false); return; } if (filter.to >= cube.end) set({ from: cube.start, to: addDays(cube.start, Math.min(30, span(filter.from, filter.to)) - 1) }); setPlaying(true); };
  return <div className="st-strip-row"><Button variant="ghost" data-cockpit-play aria-pressed={playing} onClick={play}>{playing ? 'Pause' : 'Play'}</Button><div className="st-strip" ref={ref} role="slider" tabIndex={0} aria-label="Selected days. Arrow keys move the window, and Shift resizes it." aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={b} aria-valuetext={`${filter.from} to ${filter.to}`} onKeyDown={keys} data-cockpit-brush={`${filter.from}:${filter.to}`}
    onPointerDown={e => { setPlaying(false); const p = px(e), i = index(p), near = (v: number) => Math.abs(v - p) < 7; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { kind: near(x(a)) ? 'from' : near(x(b + 1)) ? 'to' : i > a && i < b && b - a < n - 1 ? 'move' : 'new', start: i, from: a, to: b }; if (drag.current.kind === 'new') range(i, i); }}
    onPointerMove={e => { const i = index(px(e)), d = drag.current; if (!d) { const when = addDays(cube.start, i); tip.show(<><TipTitle>{dayText(when, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</TipTitle><TipRow name="Tokens" value={rest.perDay.has(when) ? exact.format(rest.perDay.get(when)!) : 'No saved usage'} /></>, { x: e.clientX, y: e.clientY }); return; } tip.hide(); if (d.kind === 'new') later(d.start, i); else if (d.kind === 'from') later(Math.min(i, d.to), d.to); else if (d.kind === 'to') later(d.from, Math.max(i, d.from)); else { const move = Math.max(-d.from, Math.min(n - 1 - d.to, i - d.start)); later(d.from + move, d.to + move); } }}
    onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { if (!drag.current) tip.hide(); }} onDoubleClick={reset}>
    <canvas ref={canvas} aria-hidden="true" style={{ width: w, height: h }} />{months.map(([i, name]) => <span key={i} className="st-month" style={{ left: x(i) }}>{name}</span>)}<span className="st-window" style={{ left: x(a), width: Math.max(4, x(b + 1) - x(a)) }}><i /><i /></span></div></div>;
}

/** Ranked models. A row is a filter. */
export function Rank() {
  const { cube, filter, set, sel, but } = useCockpit();
  const tip = useTooltip();
  const own = but('model'), rows = [...own.perModel].filter(([, m]) => m.tokens > 0n).map(([key, m]) => ({ key, tool: key.split(':')[1] as LocalLogTool, ...m })).sort((a, b) => b.tokens > a.tokens ? 1 : -1), sum = rows.reduce((s, r) => s + r.tokens, 0n), top = rows[0]?.tokens ?? 1n;
  return <Card id="models" title="Models" mark={!sel.splits.models ? 'Not split' : sel.partial > 0 ? 'Incomplete' : null}><ol className="st-rows">{rows.slice(0, 10).map((r, i) => <li key={r.key} {...ink(cube, r.key, r.tool)}><button type="button" aria-pressed={filter.model === r.key} data-cockpit-model={r.key} data-dim={filter.model && filter.model !== r.key ? '' : undefined} onClick={() => set({ model: filter.model === r.key ? null : r.key, project: null })}
    onMouseMove={e => tip.show(<><TipTitle><bdi>{named(r.key)}</bdi></TipTitle><TipRow name="Tokens" value={exact.format(r.tokens)} /><TipRow name="Estimated value" value={money(r.value)} /></>, { x: e.clientX, y: e.clientY })} onMouseLeave={tip.hide}><span>{i + 1}</span><i aria-hidden="true" /><bdi>{named(r.key)}</bdi><b>{compactCount(r.tokens)}</b><small>{percentText(r.tokens, sum)}</small><em aria-hidden="true"><i style={{ width: `${share(r.tokens, top) * 100}%` }} /></em></button></li>)}</ol>{rows.length === 0 && <p className="st-empty">{sel.partial > 0 ? na : 'No saved usage'}</p>}</Card>;
}
