import { useId, useState } from 'react';
import type { LocalUsageView } from './contracts';
import { useOpenDetail } from './detail-panel';
import { localLogToolNames } from './local-logs';
import { localLogToolTints as toolTint, type LocalLogTool } from './local-tools';
import { dollars } from './local-usage';
import { compactCount } from './overview-charts';
import { ChartPatterns, Segmented, TipRow, TipTitle, hatch, matches, percentText, svgId, useHighlight, useTooltip } from './viz';
import './usage-mix.css';

type Mode = 'models' | 'projects';
type Group = { key: string; tool: LocalLogTool; name: string; tokens: bigint; estimate: string | null };
type Part = { key: string; name: string; tool: LocalLogTool | null; style: 'solid' | 'hatch' | 'other'; tokens: bigint; members: Group[]; squares: number };
const exact = new Intl.NumberFormat('en-US');
const modes = [['models', 'Models'], ['projects', 'Projects']] as const;

// Models with a saved total, or projects plus one group per tool for its tokens outside any project.
function groupsOf(view: LocalUsageView, mode: Mode): Group[] {
  if (mode === 'models') return view.models.filter(m => m.totalTokens !== null && BigInt(m.totalTokens) > 0n)
    .map(m => ({ key: `model:${m.tool}:${m.model}`, tool: m.tool, name: m.model, tokens: BigInt(m.totalTokens!), estimate: m.estimatedValueUsdMicros }));
  const groups: Group[] = view.projects.filter(p => BigInt(p.totalTokens) > 0n)
    .map(p => ({ key: `project:${p.tool}:${p.project}`, tool: p.tool, name: p.project, tokens: BigInt(p.totalTokens), estimate: null }));
  for (const totals of view.tools) {
    const rest = BigInt(totals.totalTokens) - view.projects.filter(p => p.tool === totals.tool).reduce((sum, p) => sum + BigInt(p.totalTokens), 0n);
    if (rest > 0n) groups.push({ key: `project:${totals.tool}:`, tool: totals.tool, name: `${localLogToolNames[totals.tool]}, no project`, tokens: rest, estimate: null });
  }
  return groups;
}

// At most six named groups and two per tool (solid, then hatched). The rest join Other.
// Largest-remainder rounding makes the squares sum to exactly 100.
function mix(groups: Group[]) {
  const ranked = [...groups].sort((a, b) => a.tokens === b.tokens ? a.name.localeCompare(b.name) : a.tokens > b.tokens ? -1 : 1);
  const perTool = new Map<LocalLogTool, number>();
  const parts: Part[] = [], other: Group[] = [];
  for (const group of ranked) {
    const used = perTool.get(group.tool) ?? 0;
    if (parts.length < 6 && used < 2) { perTool.set(group.tool, used + 1); parts.push({ key: group.key, name: group.name, tool: group.tool, style: used ? 'hatch' : 'solid', tokens: group.tokens, members: [group], squares: 0 }); }
    else other.push(group);
  }
  if (other.length) parts.push({ key: 'other', name: 'Other', tool: null, style: 'other', tokens: other.reduce((sum, g) => sum + g.tokens, 0n), members: other, squares: 0 });
  const total = parts.reduce((sum, p) => sum + p.tokens, 0n);
  if (total === 0n) return { parts, total };
  const remainders = parts.map((part, index) => { part.squares = Number(part.tokens * 100n / total); return { index, rest: part.tokens * 100n % total }; });
  let left = 100 - parts.reduce((sum, p) => sum + p.squares, 0);
  for (const { index } of remainders.sort((a, b) => a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1)) { if (left-- <= 0) break; parts[index]!.squares++; }
  return { parts, total };
}

/** Where it went: a 10 by 10 waffle, one square for 1% of the tokens in scope. */
export function UsageMix({ view }: { view: LocalUsageView }) {
  const [mode, setMode] = useState<Mode>('models');
  const { focus, setFocus } = useHighlight();
  const tip = useTooltip();
  const open = useOpenDetail();
  const patterns = svgId(useId());
  const { parts, total } = mix(groupsOf(view, mode));
  if (total === 0n) return null;
  const lead = parts.find(p => p.key === focus) ?? parts[0]!;
  const squares = parts.flatMap((part, index) => Array.from({ length: part.squares }, () => index));
  const toolName = (part: Part) => part.tool ? localLogToolNames[part.tool] : [...new Set(part.members.map(m => localLogToolNames[m.tool]))].join(', ');
  const fill = (part: Part) => part.style === 'hatch' ? hatch(patterns, toolTint[part.tool!]) : undefined;
  const estimate = (part: Part) => part.members.every(m => m.estimate !== null) && mode === 'models' ? part.members.reduce((sum, m) => sum + BigInt(m.estimate!), 0n) : null;
  const details = (part: Part) => open({ label: `${part.name} details`, title: <bdi>{part.name}</bdi>, content: <dl className="detail-rows">
    <dt>Tokens</dt><dd>{exact.format(part.tokens)}</dd>
    <dt>Share</dt><dd>{percentText(part.tokens, total)} of {exact.format(total)}</dd>
    {estimate(part) !== null && <><dt>Estimated value</dt><dd>{dollars(estimate(part)!)} at public API prices, not money paid</dd></>}
    <dt>Tool</dt><dd>{toolName(part)}</dd>
    {part.style === 'other' && <><dt>Groups</dt><dd><ul className="local-differences">{part.members.map(m => <li key={m.key}><bdi>{m.name}</bdi>: {exact.format(m.tokens)}</li>)}</ul></dd></>}
    <dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
  </dl> });
  const light = (part: Part) => setFocus(part.key), clear = () => setFocus(null);
  const swatch = (part: Part) => part.style === 'other' ? <i className="usage-mix-swatch" data-other aria-hidden="true" />
    : <svg className="usage-mix-swatch" viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" data-tint={toolTint[part.tool!]} className="usage-mix-solid" style={{ fill: fill(part) }} /></svg>;
  return <section className="usage-mix" aria-labelledby="usage-mix-heading" data-usage-mix={mode}>
    <div className="overview-section-heading"><h2 id="usage-mix-heading">Where it went</h2><Segmented label="Group by" value={mode} options={modes} onChange={setMode} /></div>
    <div className="usage-mix-body">
      <svg className="usage-mix-grid" viewBox="0 0 100 100" aria-hidden="true" onMouseLeave={() => { clear(); tip.hide(); }}>
        <ChartPatterns id={patterns} />
        {squares.map((index, i) => {
          const part = parts[index]!;
          return <rect key={i} x={(i % 10) * 10 + .75} y={Math.floor(i / 10) * 10 + .75} width={8.5} height={8.5} rx={.75} data-mix-square={part.key}
            data-tint={part.tool === null ? undefined : toolTint[part.tool]} className={`usage-mix-square usage-mix-${part.style === 'other' ? 'other' : 'solid'} viz-dimmable`} data-dim={matches(focus, part.key) ? undefined : ''} style={{ fill: fill(part), transitionDelay: `${i * 6}ms` }}
            onMouseMove={event => { light(part); tip.show(<><TipTitle><bdi>{part.name}</bdi></TipTitle><TipRow tint={part.tool === null ? undefined : toolTint[part.tool]} name={toolName(part)} value={exact.format(part.tokens)} /><TipRow strong name="Share" value={percentText(part.tokens, total)} /></>, { x: event.clientX, y: event.clientY }); }} />;
        })}
      </svg>
      <div className="usage-mix-side">
        <p className="usage-mix-lead" data-usage-mix-lead={lead.key}><span className="usage-mix-share">{percentText(lead.tokens, total)}</span><span className="usage-mix-context"><bdi>{lead.name}</bdi>, {compactCount(lead.tokens)} tokens</span></p>
        <ul className="usage-mix-legend" aria-label={mode === 'models' ? 'Models' : 'Projects'}>{parts.map(part => <li key={part.key}>
          <button type="button" className="viz-dimmable" aria-haspopup="dialog" data-usage-mix-group={part.key} data-dim={matches(focus, part.key) ? undefined : ''}
            onMouseEnter={() => light(part)} onMouseLeave={clear} onFocus={() => light(part)} onBlur={clear} onClick={() => details(part)}>
            {swatch(part)}<bdi>{part.name}</bdi><span className="usage-mix-tokens">{compactCount(part.tokens)}</span><span>{percentText(part.tokens, total)}</span>
          </button></li>)}</ul>
      </div>
    </div>
    {/* A table keeps its content width, so a wrapper clips it. */}
    <div className="sr-only"><table><caption>Tokens by {mode === 'models' ? 'model' : 'project'}</caption><thead><tr><th scope="col">{mode === 'models' ? 'Model' : 'Project'}</th><th scope="col">Tool</th><th scope="col">Tokens</th><th scope="col">Share</th></tr></thead>
      <tbody>{parts.map(part => <tr key={part.key}><th scope="row"><bdi>{part.name}</bdi></th><td>{toolName(part)}</td><td>{exact.format(part.tokens)}</td><td>{percentText(part.tokens, total)}</td></tr>)}</tbody></table></div>
  </section>;
}
