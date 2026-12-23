import { useId, useState } from 'react';
import type { LocalToolTotals, LocalUsageView, MoneyAmount } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Segmented, TipRow, TipTitle, percentText, svgId, useHighlight, useTooltip } from '../viz';
import { monthDay } from '../local-usage';
import { apportion } from './groups';
import './token-types.css';

const exact = new Intl.NumberFormat('en-US');
type Type = 'input' | 'output' | 'cacheWrite' | 'cacheRead' | 'reasoning';
type Pattern = 'solid' | 'dense' | 'sparse' | 'outline' | 'dots';
const types: { type: Type; name: string; pattern: Pattern }[] = [
  { type: 'input', name: 'Input', pattern: 'solid' },
  { type: 'output', name: 'Output', pattern: 'dense' },
  { type: 'cacheWrite', name: 'Cache write', pattern: 'sparse' },
  { type: 'cacheRead', name: 'Cache read', pattern: 'outline' },
  { type: 'reasoning', name: 'Reasoning', pattern: 'dots' },
];
const big = (value: string | null) => value === null ? null : BigInt(value);

// Reasoning is part of output, so Output here counts output without reasoning and the five types do not overlap.
function tokensOf(t: LocalToolTotals, type: Type): bigint | null {
  if (type === 'input') return big(t.inputTokens);
  if (type === 'cacheWrite') return big(t.cacheWriteTokens);
  if (type === 'cacheRead') return big(t.cacheReadTokens);
  if (type === 'reasoning') return big(t.reasoningTokens);
  const output = big(t.outputTokens);
  return output === null ? null : output - (big(t.reasoningTokens) ?? 0n);
}

/** The extra fills next to the kit's ChartPatterns: a dense hatch, a sparse hatch and dots in each tint slot. */
function TypePatterns({ id }: { id: string }) {
  return <defs>{[0, 1, 2, 3, 4, 5].map(slot => <g key={slot}>
    <pattern id={`${id}-dense-${slot}`} data-tint={slot} width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="2.6" height="2.6" className="token-types-ground" /><line x1="0" y1="0" x2="0" y2="2.6" className="token-types-line" /></pattern>
    <pattern id={`${id}-sparse-${slot}`} data-tint={slot} width="5.5" height="5.5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <rect width="5.5" height="5.5" className="token-types-ground" /><line x1="0" y1="0" x2="0" y2="5.5" className="token-types-line" /></pattern>
    <pattern id={`${id}-dots-${slot}`} data-tint={slot} width="2.8" height="2.8" patternUnits="userSpaceOnUse">
      <rect width="2.8" height="2.8" className="token-types-ground" /><circle cx="1.4" cy="1.4" r=".75" className="token-types-dot" /></pattern>
  </g>)}</defs>;
}

function formatMoney(amount: MoneyAmount): string {
  const micros = BigInt(amount.micros);
  const whole = micros / 1_000_000n;
  const frac = micros % 1_000_000n;
  let decimals = frac.toString().padStart(6, '0').replace(/0+$/, '');
  if (decimals.length < 2) decimals = decimals.padEnd(2, '0');
  return `${amount.currency} ${whole}.${decimals}`;
}

function sumOptional(rows: LocalToolTotals[], pick: (t: LocalToolTotals) => string | null): bigint | null {
  let sum = 0n;
  for (const row of rows) {
    const value = pick(row);
    if (value === null) return null;
    sum += BigInt(value);
  }
  return rows.length ? sum : null;
}

function cacheSummary(rows: LocalToolTotals[], selection: LocalUsageView | LocalToolTotals) {
  const uncached = sumOptional(rows, t => t.inputTokens);
  const reads = sumOptional(rows, t => t.cacheReadTokens);
  const writes = sumOptional(rows, t => t.cacheWriteTokens);
  const output = sumOptional(rows, t => t.outputTokens);
  const reasoning = rows.some(t => t.reasoningTokens !== null) ? sumOptional(rows, t => t.reasoningTokens) : null;
  return { uncached, reads, writes, output, reasoning,
    rate: selection.inputCacheHitPercent ?? null, reason: selection.cacheHitReason ?? null };
}

const channelNames: Record<string, string> = {
  direct: 'Direct',
  subscription: 'Subscription',
  bedrock: 'Bedrock',
  vertex: 'Vertex',
  unknown: 'Unknown',
};

// Rust sends one decimal place, so only the whole part needs grouping.
const rateText = (value: string | null) => {
  if (value === null) return 'Not available';
  const [whole, tenth] = value.split('.');
  return value.startsWith('<') ? value : `${exact.format(BigInt(whole!))}.${tenth}`;
};
const countText = (value: bigint | null) => value === null ? 'Not available' : exact.format(value);

/** The Folio waffle of token types: one square is 1% of the typed tokens. Colour is the tool, the fill is the type. */
export function TokenTypes({ view }: { view: LocalUsageView }) {
  const [choice, setScope] = useState<LocalLogTool | 'all'>('all');
  const { focus, setFocus } = useHighlight();
  const tip = useTooltip();
  const open = useOpenDetail();
  const id = svgId(useId());
  // A tool that leaves the view falls back to all tools.
  const scope = choice !== 'all' && view.tools.some(t => t.tool === choice) ? choice : 'all';
  const shown = scope === 'all' ? view.tools : view.tools.filter(t => t.tool === scope);
  const cells = types.flatMap(t => shown.map(tool => ({ ...t, tool: tool.tool, tokens: tokensOf(tool, t.type) })));
  const counted = cells.filter(c => c.tokens !== null && c.tokens > 0n);
  const total = counted.reduce((sum, c) => sum + c.tokens!, 0n);
  const incomplete = cells.some(c => c.tokens === null);
  const cache = shown.length > 0 ? cacheSummary(shown, scope === 'all' ? view : shown[0]!) : null;
  const rate = view.tokenRates?.find(r => r.tool === (shown.length === 1 ? shown[0]!.tool : null)) ?? null;
  const cost = view.cost ?? null;
  if (total === 0n && !cache && !cost) return null;
  const squares = total > 0n ? apportion(counted.map(c => c.tokens!), 100).flatMap((n, i) => Array.from({ length: n }, () => counted[i]!)) : [];
  const typeTotal = (type: Type) => {
    const parts = cells.filter(c => c.type === type && c.tokens !== null);
    return parts.length ? parts.reduce((sum, c) => sum + c.tokens!, 0n) : null;
  };
  const focused = focus?.startsWith('ttype:') ? focus.slice(6) as Type : null;
  const has = (type: Type) => (typeTotal(type) ?? 0n) > 0n;
  const lead = total > 0n ? (types.find(t => t.type === focused && has(t.type)) ?? types.find(t => t.type === 'cacheRead' && has(t.type)) ?? types.find(t => has(t.type))!) : null;
  const leadTokens = lead ? typeTotal(lead.type)! : 0n;
  const fill = (pattern: Pattern, tool: LocalLogTool) => pattern === 'solid' || pattern === 'outline' ? undefined : `url(#${id}-${pattern}-${localLogToolTints[tool]})`;
  const lit = (type: Type, tool: LocalLogTool) => focus === null || focus === `ttype:${type}` || focus === `tool:${tool}`;
  const details = (t: typeof types[number]) => open({ label: `${t.name} tokens details`, title: `${t.name} tokens`, content: <dl className="detail-rows">
    <dt>Tokens</dt><dd>{typeTotal(t.type) === null ? 'Not available' : exact.format(typeTotal(t.type)!)}</dd>
    <dt>Share</dt><dd>{typeTotal(t.type) === null ? 'Not available' : `${percentText(typeTotal(t.type)!, total)} of ${exact.format(total)} typed tokens`}</dd>
    {shown.map(tool => { const v = tokensOf(tool, t.type); return <span className="detail-row-pair" key={tool.tool}><dt>{localLogToolNames[tool.tool]}</dt><dd>{v === null ? 'Not available, not reported by this tool' : exact.format(v)}</dd></span>; })}
    {t.type === 'output' && <><dt>Calculation</dt><dd>Output tokens without reasoning tokens</dd></>}
    <dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
  </dl> });
  const tipFor = (t: typeof types[number], tool: LocalLogTool, tokens: bigint) => <><TipTitle>{t.name}</TipTitle>
    <TipRow tint={localLogToolTints[tool]} name={localLogToolNames[tool]} value={exact.format(tokens)} /><TipRow strong name="Share" value={percentText(tokens, total)} /></>;
  const swatch = (pattern: Pattern, tool: LocalLogTool) => <rect x=".75" y=".75" width="8.5" height="8.5" rx=".75" data-tint={localLogToolTints[tool]} className={`token-types-square token-types-${pattern}`} style={{ fill: fill(pattern, tool) }} />;
  const options = [['all', 'All tools'], ...view.tools.map(t => [t.tool, <><i data-tint={localLogToolTints[t.tool]} aria-hidden="true" />{localLogToolNames[t.tool]}</>] as const)] as const;

  return <section className="token-types" aria-label="Token types" data-token-types={scope}>
    {view.tools.length > 0 && <div className="token-types-head">
      <Segmented label="Token types for" value={scope} options={options} onChange={value => { setFocus(null); setScope(value); }} />
      {incomplete && <Mark>Incomplete</Mark>}
    </div>}
    {total > 0n && lead && <div className="token-types-body">
      <svg className="token-types-grid" viewBox="0 0 100 100" aria-hidden="true" onMouseLeave={() => { setFocus(null); tip.hide(); }}>
        <TypePatterns id={id} />
        <g key={scope}>{squares.map((cell, i) => <rect key={i} x={Math.floor(i / 10) * 10 + .75} y={(i % 10) * 10 + .75} width={8.5} height={8.5} rx={.75}
          data-token-square={cell.type} data-tint={localLogToolTints[cell.tool]} className={`token-types-square token-types-${cell.pattern} viz-dimmable`}
          data-dim={lit(cell.type, cell.tool) ? undefined : ''} style={{ fill: fill(cell.pattern, cell.tool), animationDelay: `${i * 7}ms` }}
          onMouseMove={event => { setFocus(`ttype:${cell.type}`); tip.show(tipFor(cell, cell.tool, cell.tokens!), { x: event.clientX, y: event.clientY }); }} />)}</g>
      </svg>
      <button type="button" className="token-types-lead" aria-haspopup="dialog" aria-label={`${lead.name}: ${percentText(leadTokens, total)} of tokens`} data-token-types-lead={lead.type} onClick={() => details(lead)}>
        <span className="token-types-share">{percentText(leadTokens, total)}</span>
        <span className="token-types-context">{lead.name}, {compactCount(leadTokens)} tokens</span>
      </button>
      <ul className="token-types-legend" aria-label="Token types">{types.map(t => { const tokens = typeTotal(t.type); return <li key={t.type}>
        <button type="button" className="viz-dimmable" aria-haspopup="dialog" data-token-type={t.type} data-dim={focus === null || focus === `ttype:${t.type}` || focus.startsWith('tool:') ? undefined : ''}
          onMouseEnter={() => setFocus(`ttype:${t.type}`)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(`ttype:${t.type}`)} onBlur={() => setFocus(null)} onClick={() => details(t)}>
          <svg className="token-types-swatches" viewBox={`0 0 ${shown.length * 11} 10`} style={{ width: `${shown.length * .6875}rem` }} aria-hidden="true">
            {shown.map((tool, i) => <g key={tool.tool} transform={`translate(${i * 11} 0)`}>{swatch(t.pattern, tool.tool)}</g>)}</svg>
          <span className="token-types-name">{t.name}</span>
          <span>{tokens === null ? <bdi>Not available</bdi> : compactCount(tokens)}</span>
          <span>{tokens === null ? '' : percentText(tokens, total)}</span>
        </button></li>; })}</ul>
    </div>}
    {cache && <div className="token-breakdown" data-usage-breakdown="cache">
      <div className="token-breakdown-head">
        <span className="token-breakdown-title">Input cache hit rate</span>
        <span className="token-breakdown-rate">{cache.rate !== null ? `${cache.rate}%` : (cache.reason ?? 'Unavailable')}</span>
      </div>
      <dl className="token-breakdown-grid">
        <div><dt>Uncached input</dt><dd>{countText(cache.uncached)}</dd></div>
        <div><dt>Cache reads</dt><dd>{countText(cache.reads)}</dd></div>
        <div><dt>Cache writes</dt><dd>{countText(cache.writes)}</dd></div>
        <div><dt>Output</dt><dd>{countText(cache.output)}</dd></div>
        {cache.reasoning !== null && <div><dt>Reasoning</dt><dd>{countText(cache.reasoning)}</dd></div>}
      </dl>
    </div>}
    {rate && <div className="token-breakdown" data-usage-breakdown="rate">
      <div className="token-breakdown-head">
        <span className="token-breakdown-title">Average tokens per minute</span>
        <span className="token-breakdown-rate">{rateText(rate.total)} tokens/min</span>
      </div>
      <dl className="token-breakdown-grid">
        <div><dt>Uncached input</dt><dd>{rateText(rate.input)}</dd></div>
        <div><dt>Cache reads</dt><dd>{rateText(rate.cacheRead)}</dd></div>
        <div><dt>Cache writes</dt><dd>{rateText(rate.cacheWrite)}</dd></div>
        <div><dt>Output</dt><dd>{rateText(rate.output)}</dd></div>
      </dl>
      <p className="token-breakdown-dates">{rate.startDate === rate.endDate ? monthDay(rate.startDate) : `${monthDay(rate.startDate)} – ${monthDay(rate.endDate)}`} · {rate.coveredDays} of {rate.days} {rate.days === 1 ? 'day' : 'days'}</p>
    </div>}
    {cost && <div className="token-breakdown" data-usage-breakdown="cost">
      <div className="token-breakdown-head">
        <span className="token-breakdown-title">Cost scope</span>
      </div>
      <div className="token-cost-list">
        {cost.subscriptionPrice && <div className="token-cost-row" data-cost-row="price">
          <span className="token-cost-name">Subscription price</span>
          <span className="token-cost-value">{formatMoney(cost.subscriptionPrice)}</span>
        </div>}
        {cost.reportedBalance && <div className="token-cost-row" data-cost-row="balance">
          <span className="token-cost-name">Reported balance</span>
          <span className="token-cost-value">{formatMoney(cost.reportedBalance)}</span>
        </div>}
        {cost.meteredUsage && <div className="token-cost-row" data-cost-row="metered">
          <span className="token-cost-name">Metered usage</span>
          <span className="token-cost-value">{formatMoney(cost.meteredUsage)}</span>
        </div>}
        {cost.channels.map(ch => {
          const key = ch.channel ?? 'unknown';
          const partial = BigInt(ch.unpricedTokens) > 0n;
          return <div className="token-cost-row token-cost-channel" data-cost-row={key} key={key}>
            <span className="token-cost-name">{channelNames[key] ?? key}</span>
            <span className="token-cost-detail">Equivalent API value {ch.equivalentApi.length ? ch.equivalentApi.map(formatMoney).join(' · ') : 'Unavailable'}</span>
            {partial && <span className="token-cost-detail"><Mark>Partial</Mark> Priced {exact.format(BigInt(ch.pricedTokens))} · Unpriced {exact.format(BigInt(ch.unpricedTokens))}</span>}
            <span className="token-cost-detail">Estimated cache savings {ch.estimatedCacheSavings ? formatMoney(ch.estimatedCacheSavings) : 'Unavailable'}</span>
          </div>;
        })}
        {cost.priceTableDate && <div className="token-cost-row" data-cost-row="prices">
          <span className="token-cost-name">Price table</span>
          <span className="token-cost-value">{new Date(`${cost.priceTableDate}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })}</span>
        </div>}
        {cost.scannerEstimates.length > 0 && <div className="token-cost-row" data-cost-row="scanner">
          <span className="token-cost-name">Scanner estimate</span>
          <span className="token-cost-value">{cost.scannerEstimates.map(formatMoney).join(' · ')}</span>
        </div>}
      </div>
    </div>}
    {total > 0n && <div className="sr-only"><table><caption>Token types, {scope === 'all' ? 'all tools' : localLogToolNames[scope]}</caption>
      <thead><tr><th scope="col">Type</th>{shown.map(t => <th scope="col" key={t.tool}>{localLogToolNames[t.tool]}</th>)}<th scope="col">Share</th></tr></thead>
      <tbody>{types.map(t => <tr key={t.type}><th scope="row">{t.name}</th>{shown.map(tool => { const v = tokensOf(tool, t.type); return <td key={tool.tool}>{v === null ? 'Not available' : exact.format(v)}</td>; })}
        <td>{typeTotal(t.type) === null ? 'Not available' : percentText(typeTotal(t.type)!, total)}</td></tr>)}</tbody></table></div>}
  </section>;
}
