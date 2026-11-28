import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { LocalSession, LocalUsageView } from '../contracts';
import { dollars, useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Segmented, TipRow, TipTitle, percentText, relates, useHighlight, usePin, useTooltip, useTween } from '../viz';
import './charts.css';
import './explore.css';

const exact = new Intl.NumberFormat('en-US');
export const sessionKey = (s: LocalSession) => `session:${s.tool}:${s.key}`;
/** Whole minutes from start to end. Null when the log has no start or no end. */
export const minutesOf = (s: LocalSession) => s.startUtc && s.endUtc ? Math.round((Date.parse(s.endUtc) - Date.parse(s.startUtc)) / 60_000) : null;
export const duration = (minutes: number | null) => minutes === null ? 'Not available' : minutes < 1 ? 'Under 1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
type Measure = 'tokens' | 'duration' | 'value';
const measures = [['tokens', 'Tokens'], ['duration', 'Duration'], ['value', 'Estimated value']] as const;
const read: Record<Measure, (s: LocalSession) => number | null> = {
  tokens: s => Number(BigInt(s.totalTokens)), duration: s => { const m = minutesOf(s); return m === null ? null : Math.max(1, m); }, value: s => s.estimatedValueUsdMicros === null ? null : Number(BigInt(s.estimatedValueUsdMicros)),
};
/** True when a session belongs to the entity in focus. A project knows its sessions by name. */
export const sessionLit = (focus: string | null, s: LocalSession) => focus?.startsWith('project:') ? focus === `project:${s.tool}:${s.project ?? ''}` : relates(focus, sessionKey(s), s.tool);

/** Every session as a point: when it ended, and how large it was. The sessions of one project join into a line. */
export function SessionField({ view }: { view: LocalUsageView }) {
  const [measure, setMeasure] = useState<Measure>('tokens');
  const [floor, setFloor] = useState(0);
  const [frame, measured] = useWidth<HTMLDivElement>(900);
  const { focus, setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const tip = useTooltip();
  const heading = useId();
  const field = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const timed = view.sessions.filter(s => s.endUtc !== null).sort((a, b) => a.endUtc! < b.endUtc! ? -1 : 1);
  const points = timed.map(s => ({ s, key: sessionKey(s), value: read[measure](s) })).filter((p): p is { s: LocalSession; key: string; value: number } => p.value !== null && p.value > 0);
  const width = Math.max(280, measured), height = 360, left = 56, right = 18, top = 16, bottom = 28;
  const times = timed.map(s => Date.parse(s.endUtc!)), from = Math.min(...times), until = Math.max(...times), span = Math.max(3_600_000, until - from);
  const logs = points.map(p => Math.log10(p.value)), low = logs.length ? Math.floor(Math.min(...logs)) : 0, high = logs.length ? Math.max(low + 1, Math.ceil(Math.max(...logs))) : 1;
  const x = (s: LocalSession) => left + 14 + (Date.parse(s.endUtc!) - from) / span * (width - left - right - 28);
  const y = (v: number) => height - bottom - (Math.log10(v) - low) / (high - low) * (height - top - bottom);
  const biggest = Math.max(1, ...timed.map(read.tokens).map(v => v ?? 0));
  const radius = (s: LocalSession) => 4 + Math.sqrt((read.tokens(s) ?? 0) / biggest) * 12;
  const moved = useTween(Object.fromEntries(points.map(p => [p.key, [x(p.s), 0, y(p.value), radius(p.s)]])));
  if (timed.length === 0) return null;
  const limit = 10 ** (low + (high - low) * floor / 100);
  const passes = (p: { value: number }) => floor === 0 || p.value >= limit;
  const label = (v: number) => measure === 'tokens' ? compactCount(BigInt(Math.round(v))) : measure === 'value' ? dollars(BigInt(Math.round(v))) : duration(Math.round(v));
  const when = (utc: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, ...options });
  const tipFor = (s: LocalSession) => <><TipTitle>{when(s.endUtc!)}</TipTitle><TipRow tint={localLogToolTints[s.tool]} name={localLogToolNames[s.tool]} value={exact.format(BigInt(s.totalTokens))} />
    <TipRow name="Project" value={s.project === null ? 'Not available' : <bdi>{s.project}</bdi>} /><TipRow name="Duration" value={duration(minutesOf(s))} /><TipRow name="Estimated value" value={s.estimatedValueUsdMicros === null ? 'Not available' : dollars(s.estimatedValueUsdMicros)} /></>;
  const clear = () => { setFocus(null); tip.hide(); };
  const keys = (event: KeyboardEvent) => {
    const buttons = [...field.current!.querySelectorAll<HTMLButtonElement>('button')], now = Math.max(0, buttons.findIndex(b => b === document.activeElement));
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus();
  };
  // The line of the project in focus, also when the focus is one of its sessions.
  const held = points.find(p => p.key === focus)?.s;
  const line = focus?.startsWith('project:') ? focus : held?.project ? `project:${held.tool}:${held.project}` : null;
  const trail = line ? points.filter(p => `project:${p.s.tool}:${p.s.project ?? ''}` === line) : [];
  const days = Math.max(1, Math.round(span / 86_400_000)), ticks = Math.min(6, days + 1);
  const counted = points.filter(passes).length;
  return <section className="explore-card session-field" aria-labelledby={heading} data-session-field={measure}>
    <div className="charts-chart-head"><h3 id={heading}>{view.sessions.length === 100 ? 'Latest 100 sessions' : `${view.sessions.length} sessions`}</h3>
      <div className="explore-controls"><label className="charts-threshold">At least<input type="range" min={0} max={100} step={5} value={floor} aria-valuetext={floor === 0 ? 'All sessions' : label(limit)} onChange={event => setFloor(Number(event.target.value))} /><output>{floor === 0 ? 'All' : label(limit)}, {counted} of {view.sessions.length}</output></label>
        <Segmented label="Measure" value={measure} options={measures} onChange={setMeasure} /></div></div>
    <div className="viz-plot" ref={frame}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Sessions by end time and ${measure}`}>
        {Array.from({ length: high - low + 1 }, (_, i) => low + i).map(power => <g key={power}><line x1={left} x2={width - right} y1={y(10 ** power)} y2={y(10 ** power)} className="overview-grid" /><text x={left - 10} y={y(10 ** power) + 4} textAnchor="end" className="overview-axis">{label(10 ** power)}</text></g>)}
        {floor > 0 && <line className="explore-crosshair" x1={left} x2={width - right} y1={y(limit)} y2={y(limit)} />}
        {Array.from({ length: ticks }, (_, i) => { const t = from + span * i / Math.max(1, ticks - 1); return <text key={i} x={left + 14 + (width - left - right - 28) * i / Math.max(1, ticks - 1)} y={height - 8} textAnchor={i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle'} className="overview-axis">{when(new Date(t).toISOString(), days < 2 ? { hour: 'numeric' } : { month: 'short', day: 'numeric' })}</text>; })}
        {trail.length > 1 && <polyline className="session-field-line" data-tint={localLogToolTints[trail[0]!.s.tool]} points={trail.map(p => `${x(p.s)},${y(p.value)}`).join(' ')} />}
        {[...points].sort((a, b) => radius(b.s) - radius(a.s)).map(p => { const [cx, , cy, r] = moved[p.key] ?? [x(p.s), 0, y(p.value), radius(p.s)]; return <circle key={p.key} cx={cx} cy={cy} r={Math.max(0, r!)} className="explore-dot viz-dimmable" data-tint={localLogToolTints[p.s.tool]} data-on={focus === p.key || pin === p.key || undefined} data-dim={passes(p) && sessionLit(focus, p.s) ? undefined : ''} />; })}
      </svg>
      <div className="viz-hits" ref={field} role="group" aria-label="Sessions" onKeyDown={keys} onMouseLeave={clear}>{points.map((p, i) => <button key={p.key} type="button" data-session-point={p.s.key} tabIndex={p.key === (cursor ?? points.at(-1)!.key) ? 0 : -1} aria-pressed={pin === p.key}
        aria-label={`${localLogToolNames[p.s.tool]} session, ${when(p.s.endUtc!)}: ${exact.format(BigInt(p.s.totalTokens))} tokens`} style={{ left: x(p.s) - 12, top: y(p.value) - 12, width: 24, height: 24, zIndex: i }}
        onMouseEnter={event => { setFocus(p.key); tip.show(tipFor(p.s), event.currentTarget.getBoundingClientRect()); }} onMouseLeave={clear} onFocus={event => { setCursor(p.key); setFocus(p.key); tip.show(tipFor(p.s), event.currentTarget.getBoundingClientRect()); }} onBlur={clear} onClick={() => toggle(p.key)} />)}</div>
    </div>
    {points.length < view.sessions.length && <p className="overview-meta">{view.sessions.length - points.length} of {view.sessions.length}: Not available</p>}
  </section>;
}

type Node = { key: string; name: string; tool: LocalLogTool; tokens: bigint; depth: number; children: Node[] };
/** Tool, then project, then session. The part of a parent that has no saved child stays an empty arc. */
export function treeOf(view: LocalUsageView): Node[] {
  const ended = (s: LocalSession) => s.endUtc === null ? 'Not available' : new Date(s.endUtc).toLocaleString('en-US', { timeZone: view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return view.tools.filter(t => BigInt(t.totalTokens) > 0n).map(t => {
    const projects = view.projects.filter(p => p.tool === t.tool && BigInt(p.totalTokens) > 0n).map((p): Node => ({
      key: `project:${t.tool}:${p.project}`, name: p.project, tool: t.tool, tokens: BigInt(p.totalTokens), depth: 1,
      children: view.sessions.filter(s => s.tool === t.tool && s.project === p.project && BigInt(s.totalTokens) > 0n).map(s => ({ key: sessionKey(s), name: ended(s), tool: t.tool, tokens: BigInt(s.totalTokens), depth: 2, children: [] })),
    }));
    const loose = view.sessions.filter(s => s.tool === t.tool && s.project === null && BigInt(s.totalTokens) > 0n).map((s): Node => ({ key: sessionKey(s), name: ended(s), tool: t.tool, tokens: BigInt(s.totalTokens), depth: 2, children: [] }));
    if (loose.length) projects.push({ key: `project:${t.tool}:`, name: `${localLogToolNames[t.tool]}, no project`, tool: t.tool, tokens: loose.reduce((sum, s) => sum + s.tokens, 0n), depth: 1, children: loose });
    return { key: `tool:${t.tool}`, name: localLogToolNames[t.tool], tool: t.tool, tokens: BigInt(t.totalTokens), depth: 0, children: projects };
  });
}
// A parent spans at least its children: sessions and days are separate saved counts (SC-021).
const span = (node: Node): bigint => { const inner = node.children.reduce((sum, child) => sum + span(child), 0n); return inner > node.tokens ? inner : node.tokens; };

/** The tree of what was used, as rings. A click goes one level in, and the middle goes back out. */
export function Sunburst({ view }: { view: LocalUsageView }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const { focus, setFocus } = useHighlight();
  const { setPin } = useHighlight();
  const tip = useTooltip();
  const heading = useId();
  const tree = treeOf(view);
  const all: Node[] = []; const walk = (node: Node) => { all.push(node); node.children.forEach(walk); }; tree.forEach(walk);
  const root = all.find(node => node.key === zoom) ?? null;
  const parent = root ? all.find(node => node.children.includes(root)) ?? null : null;
  const total = root ? span(root) : tree.reduce((sum, node) => sum + span(node), 0n);
  const arcs: Record<string, number[]> = {}; const placed: Node[] = [];
  const place = (node: Node, start: number, share: number, base: number) => {
    arcs[node.key] = [start, share, node.depth - base, 0]; placed.push(node);
    const whole = span(node); let at = start;
    for (const child of [...node.children].sort((a, b) => a.tokens > b.tokens ? -1 : 1)) { const part = whole > 0n ? share * Number(span(child) * 1_000_000n / whole) / 1_000_000 : 0; place(child, at, part, base); at += part; }
  };
  if (root) { let at = 0; for (const child of root.children) { const part = total > 0n ? Number(span(child) * 1_000_000n / total) / 1_000_000 : 0; place(child, at, part, root.depth + 1); at += part; } }
  else { let at = 0; for (const node of tree) { const part = total > 0n ? Number(span(node) * 1_000_000n / total) / 1_000_000 : 0; place(node, at, part, 0); at += part; } }
  const moved = useTween(arcs, 600);
  if (tree.every(node => node.children.length === 0)) return null;
  const R = 50, RING = 44;
  const arc = (start: number, share: number, ring: number) => {
    const pad = Math.min(.0015, share / 4), a0 = (start + pad) * 2 * Math.PI - Math.PI / 2, a1 = (start + Math.min(share, .9999) - pad) * 2 * Math.PI - Math.PI / 2, r0 = R + ring * RING + 1.5, r1 = R + (ring + 1) * RING - .5, big = share > .5 ? 1 : 0;
    const p = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
    return `M${p(r0, a0)}L${p(r1, a0)}A${r1},${r1} 0 ${big} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0},${r0} 0 ${big} 0 ${p(r0, a0)}Z`;
  };
  const shown = all.find(node => node.key === focus && arcs[node.key]) ?? root;
  const center = shown ?? { name: 'All tools', tokens: tree.reduce((sum, node) => sum + node.tokens, 0n) };
  const tokens = center.tokens, grand = tree.reduce((sum, node) => sum + node.tokens, 0n);
  const kind = (node: Node) => node.depth === 0 ? 'Tool' : node.depth === 1 ? 'Project' : 'Session';
  const pick = (node: Node) => { tip.hide(); if (!node.key.endsWith(':')) setPin(node.key); if (node.children.length) setZoom(node.key); };
  const out = () => { const next = parent?.key ?? null; setZoom(next); setPin(next); };
  const size = (R + RING * 3) * 2 + 8;
  return <section className="explore-card sunburst" aria-labelledby={heading} data-sunburst={zoom ?? 'root'}>
    <div className="charts-chart-head"><h3 id={heading}>Tools, projects and sessions</h3></div>
    <div className="sunburst-body"><div className="sunburst-field"><svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} role="group" aria-label="Tokens by tool, project and session" onMouseLeave={() => { setFocus(null); tip.hide(); }}>
      {placed.map(node => { const [start, share, ring] = moved[node.key] ?? arcs[node.key]!; if (share! < .0008 || ring! > 2.5) return null;
        return <path key={node.key} d={arc(start!, share!, ring!)} className="sunburst-arc viz-dimmable" data-tint={localLogToolTints[node.tool]} data-depth={node.depth} data-sunburst-arc={node.key} data-dim={relates(focus, node.key, node.tool) || all.some(n => n.key === focus && (n.children.includes(node) || node.children.includes(n))) ? undefined : ''}
          onMouseMove={event => { setFocus(node.key); tip.show(<><TipTitle><bdi>{node.name}</bdi></TipTitle><TipRow tint={localLogToolTints[node.tool]} name={kind(node)} value={exact.format(node.tokens)} /><TipRow strong name="Share" value={percentText(node.tokens, grand)} /></>, { x: event.clientX, y: event.clientY }); }} onClick={() => pick(node)} />; })}
    </svg>
      <button type="button" className="sunburst-center" disabled={!root} onClick={out} aria-label={root ? `Back to ${parent?.name ?? 'all tools'}` : 'All tools'}><b>{compactCount(tokens)}</b><small><bdi>{center.name}</bdi></small></button></div>
    <ul className="sunburst-list" aria-label={root ? root.name : 'Tools'}>{(root ? root.children : tree).slice().sort((a, b) => a.tokens > b.tokens ? -1 : 1).slice(0, 9).map(node => <li key={node.key}><button type="button" className="viz-dimmable" data-tint={localLogToolTints[node.tool]} data-dim={relates(focus, node.key, node.tool) ? undefined : ''}
      onMouseEnter={() => setFocus(node.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(node.key)} onBlur={() => setFocus(null)} onClick={() => pick(node)}><i aria-hidden="true" /><bdi>{node.name}</bdi><b>{compactCount(node.tokens)}</b><small>{percentText(node.tokens, grand)}</small></button></li>)}</ul></div>
  </section>;
}
