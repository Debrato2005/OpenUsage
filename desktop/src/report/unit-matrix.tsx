import { useLayoutEffect, useRef, useState } from 'react';
import type { LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Segmented, TipRow, TipTitle, percentText, relates, useHighlight, useTooltip } from '../viz';
import './unit-matrix.css';

const exact = new Intl.NumberFormat('en-US');

/** Shares a whole count among exact weights by the largest remainder. The parts sum to the count. */
export function apportion(weights: bigint[], count: number): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0n);
  if (total <= 0n || count <= 0) return weights.map(() => 0);
  const n = BigInt(count);
  const parts = weights.map(w => Number(w * n / total));
  let left = count - parts.reduce((sum, p) => sum + p, 0);
  const order = weights.map((w, index) => ({ index, rest: w * n % total }))
    .sort((a, b) => a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1);
  for (const { index } of order) { if (left-- <= 0) break; parts[index]!++; }
  return parts;
}

/** The smallest unit of 1, 2 or 5 times a power of ten that gives at most 400 squares. */
export function squareUnit(total: bigint) {
  for (let unit = 1n; ; unit *= 10n) {
    for (const step of [1n, 2n, 5n]) {
      const size = unit * step;
      if ((total + size / 2n) / size <= 400n) return size;
    }
  }
}

export type Mode = 'all' | 'tool' | 'model' | 'project' | 'weekday';
const modes = [['all', 'All'], ['tool', 'Tool'], ['model', 'Model'], ['project', 'Project'], ['weekday', 'Weekday']] as const;
const modeNames: Record<Mode, string> = { all: 'All', tool: 'Tool', model: 'Model', project: 'Project', weekday: 'Weekday' };
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export type Group = { key: string; name: string; tool: LocalLogTool | null; parts: Map<LocalLogTool, bigint>; members: { name: string; tokens: bigint }[] };

const add = (map: Map<LocalLogTool, bigint>, tool: LocalLogTool, tokens: bigint) => map.set(tool, (map.get(tool) ?? 0n) + tokens);
export const tokensOf = (group: Group) => [...group.parts.values()].reduce((sum, t) => sum + t, 0n);
const byTokens = <T extends { tokens: bigint; name: string }>(a: T, b: T) => a.tokens === b.tokens ? a.name.localeCompare(b.name) : a.tokens > b.tokens ? -1 : 1;

// The groups of one grouping. Each tool's tokens are fully placed, so every square of the tool has a group.
export function groupsOf(view: LocalUsageView, mode: Mode): Group[] {
  const tools = view.tools.map(t => ({ tool: t.tool, total: BigInt(t.totalTokens) }));
  if (mode === 'all') return [{ key: 'unit:all', name: 'All tools', tool: null, parts: new Map(tools.map(t => [t.tool, t.total])), members: [] }];
  if (mode === 'tool') return tools.map(t => ({ key: `tool:${t.tool}`, name: localLogToolNames[t.tool], tool: t.tool, parts: new Map([[t.tool, t.total]]), members: [] }));
  const groups: Group[] = [];
  const other: Group = { key: `unit:other:${mode}`, name: 'Other', tool: null, parts: new Map(), members: [] };
  if (mode === 'weekday') {
    const days = weekdays.map((name, index) => ({ key: `weekday:${index}`, name, tool: null, parts: new Map<LocalLogTool, bigint>(), members: [] }));
    for (const bucket of view.buckets) add(days[(new Date(`${bucket.startDate}T00:00:00Z`).getUTCDay() + 6) % 7]!.parts, bucket.tool, BigInt(bucket.totalTokens));
    groups.push(...days);
    // Tokens without a saved day stay visible as their own group.
    for (const t of tools) {
      const dated = days.reduce((sum, day) => sum + (day.parts.get(t.tool) ?? 0n), 0n);
      if (t.total > dated) groups.push({ key: `weekday:none:${t.tool}`, name: `${localLogToolNames[t.tool]}, no day`, tool: t.tool, parts: new Map([[t.tool, t.total - dated]]), members: [] });
    }
    return groups.filter(g => tokensOf(g) > 0n);
  }
  const named = mode === 'model'
    ? view.models.filter(m => m.totalTokens !== null && BigInt(m.totalTokens) > 0n).map(m => ({ key: `model:${m.tool}:${m.model}`, name: m.model, tool: m.tool, tokens: BigInt(m.totalTokens!) }))
    : view.projects.filter(p => BigInt(p.totalTokens) > 0n).map(p => ({ key: `project:${p.tool}:${p.project}`, name: p.project, tool: p.tool, tokens: BigInt(p.totalTokens) }));
  named.sort(byTokens);
  named.forEach((entry, index) => {
    if (index < 6) groups.push({ key: entry.key, name: entry.name, tool: entry.tool, parts: new Map([[entry.tool, entry.tokens]]), members: [] });
    else { add(other.parts, entry.tool, entry.tokens); other.members.push({ name: entry.name, tokens: entry.tokens }); }
  });
  for (const t of tools) {
    const placed = named.filter(n => n.tool === t.tool).reduce((sum, n) => sum + n.tokens, 0n);
    if (t.total <= placed) continue;
    // Projects keep one group per tool for tokens outside projects. Models put unnamed tokens in Other.
    if (mode === 'project') groups.push({ key: `project:${t.tool}:`, name: `${localLogToolNames[t.tool]}, no project`, tool: t.tool, parts: new Map([[t.tool, t.total - placed]]), members: [] });
    else { add(other.parts, t.tool, t.total - placed); other.members.push({ name: `${localLogToolNames[t.tool]}, no model`, tokens: t.total - placed }); }
  }
  if (other.parts.size) groups.push(other);
  return groups;
}

type Square = { id: string; tool: LocalLogTool; group: number };
// Each tool shares its fixed squares among its groups, so a square id exists in every grouping.
function place(groups: Group[], toolSquares: Map<LocalLogTool, number>, order: LocalLogTool[]) {
  const members: Square[][] = groups.map(() => []);
  for (const tool of order) {
    const own = groups.map((g, index) => ({ index, tokens: g.parts.get(tool) ?? 0n })).filter(g => g.tokens > 0n);
    const counts = apportion(own.map(g => g.tokens), toolSquares.get(tool) ?? 0);
    let next = 0;
    own.forEach((g, i) => { for (let k = 0; k < counts[i]!; k++) members[g.index]!.push({ id: `${tool}:${next++}`, tool, group: g.index }); });
  }
  return members;
}

export const isOther = (group: Group) => group.key.startsWith('unit:other:');
// A group without a square has no place of its own. It joins Other, and Other shows only when it has squares.
function settle(listed: Group[], mode: Mode, toolSquares: Map<LocalLogTool, number>, order: LocalLogTool[]) {
  let groups = listed, members = place(groups, toolSquares, order);
  const folded: Group[] = [];
  for (let pass = 0; pass < 8; pass++) {
    const empty = groups.filter((group, index) => !isOther(group) && members[index]!.length === 0);
    if (!empty.length) break;
    const old = groups.find(isOther);
    const other: Group = { key: `unit:other:${mode}`, name: 'Other', tool: null, parts: new Map(old?.parts ?? []), members: [...(old?.members ?? [])] };
    for (const group of empty) { for (const [tool, tokens] of group.parts) add(other.parts, tool, tokens); other.members.push({ name: group.name, tokens: tokensOf(group) }); folded.push(group); }
    groups = [...groups.filter(group => !isOther(group) && !empty.includes(group)), other];
    members = place(groups, toolSquares, order);
  }
  return { groups, members, folded };
}

// The container width, measured so the squares can be placed in pixels.
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (node.clientWidth > 0) setWidth(node.clientWidth);
    const observer = new ResizeObserver(entries => { const next = Math.round(entries[0]!.contentRect.width); if (next > 0) setWidth(next); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const SIZE = 11, PITCH = 14, LABEL = 32, ROW_GAP = 22, COL_GAP = 28;

/** The Folio unit matrix: one square is a fixed number of tokens, and the squares fly to each grouping. */
export function UnitMatrix({ view }: { view: LocalUsageView }) {
  const [mode, setMode] = useState<Mode>('all');
  const [frame, width] = useWidth();
  const { focus, setFocus } = useHighlight();
  const tip = useTooltip();
  const open = useOpenDetail();
  const order = view.tools.map(t => t.tool);
  const total = view.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
  const unit = squareUnit(total);
  const count = Number((total + unit / 2n) / unit);
  const toolSquares = new Map(order.map((tool, i) => [tool, apportion(view.tools.map(t => BigInt(t.totalTokens)), count)[i]!]));
  const { groups, members, folded } = settle(groupsOf(view, mode), mode, toolSquares, order);
  const visible = groups.flatMap((_, index) => members[index]!.length ? [index] : []);

  // Small multiples sit in two columns, or one when the frame is narrow. All fills the whole width.
  const columns = mode === 'all' || width < 380 ? 1 : 2;
  const cellWidth = columns === 1 ? width : (width - COL_GAP) / 2;
  const perRow = Math.max(1, Math.floor((cellWidth + PITCH - SIZE) / PITCH));
  const at = new Map<string, { x: number; y: number }>();
  const labels: { group: Group; index: number; x: number; y: number }[] = [];
  let top = 0;
  for (let row = 0; row * columns < visible.length; row++) {
    let tallest = 0;
    for (let col = 0; col < columns; col++) {
      const index = visible[row * columns + col];
      if (index === undefined) continue;
      const group = groups[index]!;
      const x0 = col * (cellWidth + COL_GAP);
      labels.push({ group, index, x: x0, y: top });
      const squares = members[index]!;
      squares.forEach((square, i) => at.set(square.id, { x: x0 + (i % perRow) * PITCH, y: top + LABEL + Math.floor(i / perRow) * PITCH }));
      tallest = Math.max(tallest, LABEL + Math.ceil(squares.length / perRow) * PITCH);
    }
    top += tallest + ROW_GAP;
  }
  // Before the first measurement there is no column count, so the field keeps a short height.
  const height = width > 0 ? Math.max(0, top - ROW_GAP) : 180;
  // Every square in a stable order, so the same element moves between groupings.
  const all = order.flatMap(tool => Array.from({ length: toolSquares.get(tool) ?? 0 }, (_, i) => ({ id: `${tool}:${i}`, tool })));
  const groupOf = new Map(members.flatMap(list => list.map(square => [square.id, square.group])));

  const lit = (group: Group, tool: LocalLogTool | null) => relates(focus, group.key, tool ?? group.tool);
  const shareText = (group: Group) => percentText(tokensOf(group), total);
  const toolNames = (group: Group) => [...group.parts.keys()].map(t => localLogToolNames[t]).join(', ');
  const tipFor = (group: Group, tool: LocalLogTool | null) => <><TipTitle><bdi>{group.name}</bdi></TipTitle>
    {[...group.parts].filter(([t]) => tool === null || t === tool || group.parts.size > 1).map(([t, tokens]) => <TipRow key={t} tint={localLogToolTints[t]} name={localLogToolNames[t]} value={exact.format(tokens)} />)}
    {group.parts.size > 1 && <TipRow strong name="Total" value={exact.format(tokensOf(group))} />}
    <TipRow strong={group.parts.size < 2} name="Share" value={shareText(group)} /></>;
  const details = (group: Group) => open({ label: `${group.name} details`, title: <bdi>{group.name}</bdi>, content: <dl className="detail-rows">
    <dt>Tokens</dt><dd>{exact.format(tokensOf(group))}</dd>
    <dt>Share</dt><dd>{shareText(group)} of {exact.format(total)}</dd>
    <dt>Tool</dt><dd>{toolNames(group)}</dd>
    {group.parts.size > 1 && [...group.parts].map(([t, tokens]) => <span className="detail-row-pair" key={t}><dt>{localLogToolNames[t]}</dt><dd>{exact.format(tokens)}</dd></span>)}
    {group.members.length > 0 && <><dt>Groups</dt><dd><ul className="local-differences">{group.members.map(m => <li key={m.name}><bdi>{m.name}</bdi>: {exact.format(m.tokens)}</li>)}</ul></dd></>}
    <dt>Squares</dt><dd>{exact.format(members[groups.indexOf(group)]!.length)}, one square for {exact.format(unit)} tokens</dd>
    <dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
  </dl> });
  const clear = () => { setFocus(null); tip.hide(); };

  if (total === 0n) return null;
  return <section className="unit-matrix" aria-label="Unit matrix of tokens" data-unit-matrix={mode} data-unit-size={String(unit)}>
    <div className="unit-matrix-head"><Segmented label="Group by" value={mode} options={modes} onChange={value => { clear(); setMode(value); }} /></div>
    <div className="unit-matrix-field" ref={frame} style={{ height }} onMouseLeave={clear}>
      {width > 0 && labels.map(({ group, x, y }) => <button key={`${mode}:${group.key}`} type="button" className="unit-matrix-label viz-dimmable" aria-haspopup="dialog" data-unit-group={group.key}
        data-dim={lit(group, null) ? undefined : ''} style={{ transform: `translate(${x}px, ${y}px)`, maxWidth: cellWidth }}
        onMouseEnter={event => { setFocus(group.key); tip.show(tipFor(group, null), event.currentTarget.getBoundingClientRect()); }} onMouseLeave={clear}
        onFocus={event => { setFocus(group.key); tip.show(tipFor(group, null), event.currentTarget.getBoundingClientRect()); }} onBlur={clear} onClick={() => details(group)}>
        {group.tool !== null && <i data-tint={localLogToolTints[group.tool]} aria-hidden="true" />}<bdi>{group.name}</bdi><span> · {compactCount(tokensOf(group))} ({shareText(group)})</span>
      </button>)}
      <div className="unit-matrix-squares" aria-hidden="true"
        onMouseMove={event => {
          const id = (event.target as HTMLElement).dataset.unitSquare;
          if (!id) return;
          const group = groups[groupOf.get(id) ?? -1];
          if (!group) return;
          setFocus(group.key);
          tip.show(tipFor(group, id.split(':')[0] as LocalLogTool), { x: event.clientX, y: event.clientY });
        }}>
        {width > 0 && all.map((square, i) => {
          const spot = at.get(square.id) ?? { x: 0, y: 0 };
          const group = groups[groupOf.get(square.id) ?? -1];
          return <span key={square.id} className="unit-matrix-square viz-dimmable" data-unit-square={square.id} data-tint={localLogToolTints[square.tool]} data-other={group && isOther(group) ? '' : undefined}
            data-dim={!group || lit(group, square.tool) ? undefined : ''} style={{ transform: `translate(${spot.x}px, ${spot.y}px)`, transitionDelay: `${(i * 1.5).toFixed(1)}ms, 0ms` }} />;
        })}
      </div>
    </div>
    <p className="unit-matrix-caption">One square = {unit === 1n ? '1 token' : `${compactCount(unit)} tokens`}</p>
    <div className="sr-only"><table><caption>Tokens by {modeNames[mode].toLowerCase()}, one square for {exact.format(unit)} tokens</caption>
      <thead><tr><th scope="col">{modeNames[mode]}</th><th scope="col">Tool</th><th scope="col">Tokens</th><th scope="col">Share</th><th scope="col">Squares</th></tr></thead>
      <tbody>{groups.map((group, index) => <tr key={group.key}><th scope="row"><bdi>{group.name}</bdi></th><td>{toolNames(group)}</td><td>{exact.format(tokensOf(group))}</td><td>{shareText(group)}</td><td>{members[index]!.length}</td></tr>)}
        {folded.map(group => <tr key={group.key}><th scope="row"><bdi>{group.name}</bdi></th><td>{toolNames(group)}</td><td>{exact.format(tokensOf(group))}</td><td>{shareText(group)}</td><td>0, counted in Other</td></tr>)}</tbody></table></div>
  </section>;
}
