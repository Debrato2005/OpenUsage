import { useId, useState } from 'react';
import type { LocalSession, LocalUsageView } from '../contracts';
import { Mark } from '../detail-panel';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { useUnit } from '../stage/measure';
import { TipRow, TipTitle, percentText, relates, useHighlight, useTooltip, useTween } from '../viz';
import './charts.css';
import './explore.css';

export const sessionKey = (s: LocalSession) => `session:${s.tool}:${s.key}`;
/** Whole minutes from start to end. Null when the log has no start or no end. */
export const minutesOf = (s: LocalSession) => s.startUtc && s.endUtc ? Math.round((Date.parse(s.endUtc) - Date.parse(s.startUtc)) / 60_000) : null;
export const duration = (minutes: number | null) => minutes === null ? 'Not available' : minutes < 1 ? 'Under 1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
/** True when a session belongs to the entity in focus. A project knows its sessions by name. */
export const sessionLit = (focus: string | null, s: LocalSession) => focus?.startsWith('project:') ? focus === `project:${s.tool}:${s.project ?? ''}` : relates(focus, sessionKey(s), s.tool);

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
  const u = useUnit();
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
    <div className="charts-chart-head"><h3 id={heading}>Tools, projects and sessions{u.missing && <Mark>Incomplete</Mark>}</h3></div>
    <div className="sunburst-body"><div className="sunburst-field"><svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} role="group" aria-label={`${u.Word} by tool, project and session`} onMouseLeave={() => { setFocus(null); tip.hide(); }}>
      {placed.map(node => { const [start, share, ring] = moved[node.key] ?? arcs[node.key]!; if (share! < .0008 || ring! > 2.5) return null;
        return <path key={node.key} d={arc(start!, share!, ring!)} className="sunburst-arc viz-dimmable" data-tint={localLogToolTints[node.tool]} data-depth={node.depth} data-sunburst-arc={node.key} data-dim={relates(focus, node.key, node.tool) || all.some(n => n.key === focus && (n.children.includes(node) || node.children.includes(n))) ? undefined : ''}
          onMouseMove={event => { setFocus(node.key); tip.show(<><TipTitle><bdi>{node.name}</bdi></TipTitle><TipRow tint={localLogToolTints[node.tool]} name={kind(node)} value={u.exact(node.tokens)} /><TipRow strong name="Share" value={percentText(node.tokens, grand)} /></>, { x: event.clientX, y: event.clientY }); }} onClick={() => pick(node)} />; })}
    </svg>
      <button type="button" className="sunburst-center" disabled={!root} onClick={out} aria-label={root ? `Back to ${parent?.name ?? 'all tools'}` : 'All tools'}><b>{u.compact(tokens)}</b><small><bdi>{center.name}</bdi></small></button></div>
    <ul className="sunburst-list" aria-label={root ? root.name : 'Tools'}>{(root ? root.children : tree).slice().sort((a, b) => a.tokens > b.tokens ? -1 : 1).slice(0, 9).map(node => <li key={node.key}><button type="button" className="viz-dimmable" data-tint={localLogToolTints[node.tool]} data-dim={relates(focus, node.key, node.tool) ? undefined : ''}
      onMouseEnter={() => setFocus(node.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(node.key)} onBlur={() => setFocus(null)} onClick={() => pick(node)}><i aria-hidden="true" /><bdi>{node.name}</bdi><b>{u.compact(node.tokens)}</b><small>{percentText(node.tokens, grand)}</small></button></li>)}</ul></div>
  </section>;
}
