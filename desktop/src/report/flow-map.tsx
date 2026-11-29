import { useId, useState, type ReactNode } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, providerConnectionFor, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Segmented, TipRow, TipTitle, percentText, relates, svgId, useHighlight, usePin, useTooltip, useTween } from '../viz';
import { groupsOf, isOther, tokensOf, type Group } from './unit-matrix';
import './explore.css';

const exact = new Intl.NumberFormat('en-US');
type Side = 'model' | 'project' | 'type' | 'weekday';
const sides = [['model', 'Models'], ['project', 'Projects'], ['type', 'Token types'], ['weekday', 'Weekdays']] as const;
const sideNames: Record<Side, string> = { model: 'Model', project: 'Project', type: 'Token type', weekday: 'Weekday' };
export const tokenTypes = [['inputTokens', 'Input'], ['outputTokens', 'Output'], ['cacheWriteTokens', 'Cache write'], ['cacheReadTokens', 'Cache read']] as const;

/** Tokens by type. A count that a tool does not report stays its own group, never zero. */
export function typeGroups(view: LocalUsageView): Group[] {
  const groups: Group[] = tokenTypes.map(([id, name]) => ({ key: `type:${id}`, name, tool: null, parts: new Map(), members: [] }));
  const unknown: Group = { key: 'type:unknown', name: 'Type not available', tool: null, parts: new Map(), members: [] };
  for (const tool of view.tools) {
    let placed = 0n;
    tokenTypes.forEach(([id], index) => { const tokens = tool[id]; if (tokens !== null && BigInt(tokens) > 0n) { groups[index]!.parts.set(tool.tool, BigInt(tokens)); placed += BigInt(tokens); } });
    const rest = BigInt(tool.totalTokens) - placed;
    if (rest > 0n) unknown.parts.set(tool.tool, rest);
  }
  return [...groups, unknown].filter(group => group.parts.size > 0);
}

export const accountKey = (tool: LocalLogTool | null, id: string) => `account:${tool ?? 'none'}:${id}`;
export const windowKey = (tool: LocalLogTool | null, id: string, limit: string, label: string) => `window:${tool ?? 'none'}:${id}:${limit}:${label}`;
export const windowsOf = (quota: SavedProfileQuota | null | undefined) => (quota?.limits ?? []).flatMap(limit => [limit.primary, limit.secondary].filter((w): w is SavedQuotaWindow => w !== null).map(window => ({ limit: limit.limitId, name: limit.limitName ?? limit.limitId, window })));
export const gatedTool = (view: LocalUsageView | null): LocalLogTool | null => view?.tools.map(t => t.tool).find(tool => providerConnectionFor(tool) !== null) ?? null;

/** Concentric arcs of what is left, the longest window inside. */
export function Rings({ windows, size = 44 }: { windows: SavedQuotaWindow[]; size?: number }) {
  return <svg className="explore-rings" viewBox="0 0 44 44" width={size} height={size} aria-hidden="true">{windows.slice(0, 3).map((window, index) => {
    const r = 19 - index * 6, c = 2 * Math.PI * r;
    return <g key={index} transform="rotate(-90 22 22)"><circle cx="22" cy="22" r={r} className="explore-ring-track" />
      <circle cx="22" cy="22" r={r} className="explore-ring" data-attention={window.derivedRemainingPercent <= 10 ? 'low' : window.derivedRemainingPercent <= 25 ? 'warn' : undefined} strokeDasharray={`${c * window.derivedRemainingPercent / 100} ${c}`} /></g>;
  })}</svg>;
}

const NODE = 12, GAP = 12, MIN = 18;
// Heights share the space by tokens, and a small node keeps enough height for its label.
function stack(weights: bigint[], height: number) {
  const tight = weights.length * (MIN + GAP) > height, MIN_ = tight ? 12 : MIN, GAP_ = tight ? 6 : GAP;
  const total = weights.reduce((sum, w) => sum + w, 0n);
  const room = Math.max(weights.length * MIN_, height - GAP_ * Math.max(0, weights.length - 1));
  const free = room - weights.length * MIN_;
  let top = 0;
  return weights.map(w => { const h = MIN_ + (total > 0n ? Number(w * 100_000n / total) / 100_000 : 0) * free, y = top; top += h + GAP_; return [y, h] as const; });
}

type Props = { view: LocalUsageView; profiles?: ProfileRecord[]; quotas?: Record<string, SavedProfileQuota | null | undefined>; dense?: number; slots?: Map<string, number>; start?: Side };
/** The ontology as one picture: an account gates a tool, and the tokens of the tool flow to what they were. */
export function FlowMap(props: Props) {
  return props.view.tools.some(t => BigInt(t.totalTokens) > 0n) ? <Field {...props} /> : null;
}

function Field({ view, profiles = [], quotas = {}, dense, slots, start = 'model' }: Props) {
  const [side, setSide] = useState<Side>(start);
  const [frame, measured] = useWidth<HTMLDivElement>(960);
  const { focus, setFocus } = useHighlight();
  const { pin, toggle } = usePin();
  const tip = useTooltip();
  const heading = useId(), clip = svgId(useId());
  const tools = view.tools.filter(t => BigInt(t.totalTokens) > 0n);
  const total = tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
  const groups = (side === 'type' ? typeGroups(view) : groupsOf(view, side)).filter(group => tokensOf(group) > 0n);
  const gate = gatedTool(view);
  const accounts = profiles.filter(profile => !profile.archived);
  // Models without a colour of their own share the neutral one.
  const slotOf = (key: string) => slots && side === 'model' ? slots.get(key) ?? 'other' : undefined;
  const narrow = measured < 620;
  const accountWidth = accounts.length === 0 || narrow ? 0 : Math.min(230, measured * .24);
  // In the cockpit the map fits its panel. Elsewhere it takes the height that its rows need.
  const row = dense ? 60 : 86, card = dense ? 46 : 72;
  const height = dense ? Math.max(dense, groups.length * (dense < 240 ? 23 : 32), accountWidth ? accounts.length * row : 0) : Math.max(380, groups.length * 48, accountWidth ? accounts.length * 84 : 0);
  const toolX = accountWidth ? accountWidth + measured * .11 : 0;
  const labelWidth = Math.min(250, measured * (narrow ? .42 : .25));
  const groupX = measured - labelWidth - NODE;
  const toolSpots = stack(tools.map(t => BigInt(t.totalTokens)), height), groupSpots = stack(groups.map(tokensOf), height);

  // Each node splits its own height among its ribbons, so a ribbon always meets both nodes exactly.
  const leftAt = tools.map(() => 0), rightAt = groups.map(() => 0);
  const ribbons = tools.flatMap((tool, i) => groups.flatMap((group, j) => {
    const tokens = group.parts.get(tool.tool);
    if (!tokens) return [];
    // The ribbons of a tool share its whole bar, also when a grouping counts more than the daily total.
    const own = groups.reduce((sum, g) => sum + (g.parts.get(tool.tool) ?? 0n), 0n);
    const lh = toolSpots[i]![1] * Number(tokens * 100_000n / own) / 100_000, rh = groupSpots[j]![1] * Number(tokens * 100_000n / tokensOf(group)) / 100_000;
    const row = { tool: tool.tool, group, tokens, j, at: [toolSpots[i]![0] + leftAt[i]!, lh, groupSpots[j]![0] + rightAt[j]!, rh] };
    leftAt[i]! += lh; rightAt[j]! += rh;
    return [row];
  }));
  const moved = useTween({
    ...Object.fromEntries(tools.map((tool, i) => [`t:${tool.tool}`, [...toolSpots[i]!]])),
    ...Object.fromEntries(groups.map((_, j) => [`g:${j}`, [...groupSpots[j]!]])),
    ...Object.fromEntries(ribbons.map(r => [`r:${r.tool}:${r.j}`, r.at])),
  });
  const spot = (id: string) => moved[id] ?? [0, 0, 0, 0];
  const clear = () => { setFocus(null); tip.hide(); };
  const tipFor = (title: ReactNode, rows: [LocalLogTool, bigint][]) => {
    const sum = rows.reduce((s, [, t]) => s + t, 0n);
    return <><TipTitle>{title}</TipTitle>{rows.map(([tool, tokens]) => <TipRow key={tool} tint={localLogToolTints[tool]} name={localLogToolNames[tool]} value={exact.format(tokens)} />)}<TipRow strong name="Share" value={percentText(sum, total)} /></>;
  };
  const hover = (key: string, content: ReactNode) => ({
    onMouseEnter: (event: { currentTarget: Element }) => { setFocus(key); tip.show(content, event.currentTarget.getBoundingClientRect()); }, onMouseLeave: clear,
    onFocus: (event: { currentTarget: Element }) => { setFocus(key); tip.show(content, event.currentTarget.getBoundingClientRect()); }, onBlur: clear,
  });
  const path = ([y0, h0, y1, h1]: number[]) => {
    const x0 = toolX + NODE + 1, x1 = groupX - 1, mid = (x0 + x1) / 2;
    return `M${x0},${y0}C${mid},${y0} ${mid},${y1} ${x1},${y1}L${x1},${y1! + h1!}C${mid},${y1! + h1!} ${mid},${y0! + h0!} ${x0},${y0! + h0!}Z`;
  };
  const gateSpot = gate ? spot(`t:${gate}`) : null;
  // The accounts stand beside the tool that they gate, and stay inside the picture.
  const block = accounts.length * card + (accounts.length - 1) * (row - card), middle = gateSpot ? gateSpot[0]! + gateSpot[1]! / 2 : height / 2;
  const accountY = (index: number) => Math.max(0, Math.min(height - block, middle - block / 2)) + index * row;

  return <section className="explore-card flow-map" aria-labelledby={heading} data-flow-map={dense ? undefined : side} data-flow-dense={dense ? side : undefined}>
    <div className="charts-chart-head"><h3 id={heading}>Tool to {sideNames[side].toLowerCase()}</h3><Segmented label="Map by" value={side} options={sides} onChange={value => { clear(); setSide(value); }} /></div>
    <div className="flow-map-columns" aria-hidden="true">
      {accountWidth > 0 && <span style={{ left: 0 }}>Account</span>}<span style={{ left: toolX }}>Tool</span><span style={{ left: groupX }}>{sideNames[side]}</span>
    </div>
    <div className="flow-map-field" ref={frame} style={{ height }} onMouseLeave={clear}>
      <svg width={measured} height={height} viewBox={`0 0 ${measured} ${height}`} role="img" aria-label={`Tokens from each tool to each ${sideNames[side].toLowerCase()}, ${view.startDate} to ${view.endDate}`}>
        <defs><clipPath id={clip}><rect width={measured} height={height} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          {accountWidth > 0 && gateSpot && accounts.map((profile, index) => {
            const y = accountY(index) + card / 2, to = gateSpot[0]! + gateSpot[1]! * (index + 1) / (accounts.length + 1), mid = (accountWidth + toolX) / 2, key = accountKey(gate, profile.id);
            return <path key={profile.id} className="flow-map-gate viz-dimmable" data-on={focus !== null && (focus === key || focus.startsWith(`window${key.slice(7)}:`)) || undefined} data-dim={relates(focus, key, gate) ? undefined : ''} data-tint={localLogToolTints[gate!]} d={`M${accountWidth + 4},${y}C${mid},${y} ${mid},${to} ${toolX - 5},${to}`} />;
          })}
          {ribbons.map(r => {
            const on = focus !== null && relates(focus, r.group.key, r.tool) && relates(focus, `tool:${r.tool}`, r.tool);
            return <path key={`${r.tool}:${r.j}`} d={path(spot(`r:${r.tool}:${r.j}`))} className="flow-map-ribbon" data-tint={slots && side === 'model' ? undefined : localLogToolTints[r.tool]} data-model-slot={slotOf(r.group.key)} data-on={on || undefined} data-dim={focus === null || on ? undefined : ''} data-flow-ribbon={`${r.tool}>${r.group.key}`}
              onMouseMove={event => { setFocus(r.group.key); tip.show(tipFor(<>{localLogToolNames[r.tool]} → <bdi>{r.group.name}</bdi></>, [[r.tool, r.tokens]]), { x: event.clientX, y: event.clientY }); }} onMouseLeave={clear} onClick={() => { if (!isOther(r.group)) toggle(r.group.key); }} />;
          })}
          {tools.map(tool => { const [y, h] = spot(`t:${tool.tool}`); return <rect key={tool.tool} x={toolX} y={y} width={NODE} height={Math.max(0, h!)} className="flow-map-node viz-dimmable" data-tint={localLogToolTints[tool.tool]} data-dim={relates(focus, `tool:${tool.tool}`, tool.tool) ? undefined : ''} />; })}
          {groups.map((group, j) => { const [y, h] = spot(`g:${j}`); let top = y!; const sum = tokensOf(group);
            return <g key={j} className="viz-dimmable" data-dim={relates(focus, group.key, group.tool) ? undefined : ''}>{[...group.parts].map(([tool, tokens]) => { const part = h! * Number(tokens * 100_000n / sum) / 100_000, at = top; top += part; return <rect key={tool} x={groupX} y={at} width={NODE} height={Math.max(0, part)} className="flow-map-node" data-tint={slots && side === 'model' ? undefined : localLogToolTints[tool]} data-model-slot={slotOf(group.key)} />; })}</g>; })}
        </g>
      </svg>
      {accountWidth > 0 && accounts.map((profile, index) => {
        const windows = windowsOf(quotas[profile.id]), key = accountKey(gate, profile.id);
        return <button key={profile.id} type="button" className="flow-map-account viz-dimmable" style={{ top: accountY(index), width: accountWidth }} data-dim={relates(focus, key, gate) ? undefined : ''} aria-pressed={pin === key} data-flow-account={profile.id} onClick={() => toggle(key)}
          {...hover(key, <><TipTitle><bdi>{profile.label}</bdi></TipTitle>{windows.map(({ window }, i) => <TipRow key={i} name={`${window.label} left`} value={`${window.derivedRemainingPercent}%`} />)}{windows.length === 0 && <TipRow name="Left" value="Not available" />}</>)}>
          <Rings windows={windows.map(w => w.window)} /><span><b><bdi>{profile.label}</bdi></b>{windows.length ? windows.slice(0, 2).map(({ window }, i) => <small key={i}>{window.label} {window.derivedRemainingPercent}%</small>) : <small>Not available</small>}</span>
        </button>;
      })}
      {tools.map(tool => {
        const [y, h] = spot(`t:${tool.tool}`), key = `tool:${tool.tool}`;
        return <button key={tool.tool} type="button" className="flow-map-label viz-dimmable" data-tint={localLogToolTints[tool.tool]} style={{ left: toolX + NODE + 8, top: y! + h! / 2, maxWidth: Math.max(90, groupX - toolX - 60) }} data-dim={relates(focus, key, tool.tool) ? undefined : ''} aria-pressed={pin === key} data-flow-node={key} onClick={() => toggle(key)}
          {...hover(key, tipFor(localLogToolNames[tool.tool], [[tool.tool, BigInt(tool.totalTokens)]]))}><b>{localLogToolNames[tool.tool]}</b><small>{compactCount(BigInt(tool.totalTokens))}, {percentText(BigInt(tool.totalTokens), total)}</small></button>;
      })}
      {groups.map((group, j) => {
        const [y, h] = spot(`g:${j}`), other = isOther(group) || group.key === 'type:unknown' || group.key.endsWith(':');
        const body = <><b><bdi>{group.name}</bdi></b><small>{compactCount(tokensOf(group))}, {percentText(tokensOf(group), total)}</small></>;
        const shared = { className: 'flow-map-label viz-dimmable', style: { left: groupX + NODE + 8, top: y! + h! / 2, maxWidth: labelWidth - 8 }, 'data-dim': relates(focus, group.key, group.tool) ? undefined : '', 'data-flow-node': group.key };
        return <button key={`${side}:${j}`} type="button" {...shared} aria-pressed={pin === group.key} disabled={other} onClick={() => toggle(group.key)} {...hover(group.key, tipFor(<bdi>{group.name}</bdi>, [...group.parts]))}>{body}</button>;
      })}
    </div>
    <div className="sr-only"><table><caption>Tokens by tool and {sideNames[side].toLowerCase()}</caption><thead><tr><th scope="col">Tool</th><th scope="col">{sideNames[side]}</th><th scope="col">Tokens</th></tr></thead>
      <tbody>{ribbons.map(r => <tr key={`${r.tool}:${r.j}`}><th scope="row">{localLogToolNames[r.tool]}</th><td><bdi>{r.group.name}</bdi></td><td>{exact.format(r.tokens)}</td></tr>)}</tbody></table></div>
  </section>;
}
