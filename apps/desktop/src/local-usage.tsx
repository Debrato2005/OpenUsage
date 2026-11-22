import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from './components/ui/button';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './components/ui/select';
import { invoke, type LocalSavedScope, type LocalToolTotals, type LocalUsageDays, type LocalUsagePeriod, type LocalUsageRange, type LocalUsageView } from './contracts';
import { DetailLink, Mark, useOpenDetail } from './detail-panel';
import { BigNumber, compactCount } from './overview-charts';
import { localLogToolNames } from './local-logs';
import { ShareButton } from './share';
import './local-usage.css';
import { localLogToolTints as toolTint, providerConnectionFor, providerConnectionNames, type LocalLogTool } from './local-tools';
import { ChartPatterns, HighlightProvider, TipRow, TipTitle, TooltipProvider, hatch, matches, percentText, svgId, useHighlight, useTooltip } from './viz';

const exact = new Intl.NumberFormat('en-US');
const count = (value: string | null) => value === null ? 'Not available' : exact.format(BigInt(value));
// Rounds millionths of a dollar to cents for display. The stored value keeps every digit.
export const dollars = (micros: string | bigint) => {
  const cents = (BigInt(micros) + 5_000n) / 10_000n;
  return `$${exact.format(cents / 100n)}.${String(cents % 100n).padStart(2, '0')}`;
};
const day = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);
export const monthDay = (date: string) => day(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (date: string) => day(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Saved local totals. A background scan can add days, so the view reloads while it is shown.
 * With keep, the last view stays on screen while a new range loads, so motion runs from old to new values. */
export function useLocalUsage(active: boolean, range: LocalUsageRange | null, period: LocalUsagePeriod, scope = 'combined', keep = false) {
  const [view, setView] = useState<LocalUsageView | null>(null);
  const [failed, setFailed] = useState(false);
  const key = range && JSON.stringify(range);
  useEffect(() => {
    if (!active || !key) return;
    let current = true, loaded = false;
    if (!keep) setView(null);
    const load = () => void invoke('load_local_usage', { ...(JSON.parse(key) as LocalUsageRange), period, ...(scope === 'combined' ? {} : { scope }) })
      .then(value => { if (value.scope !== scope) throw new Error('Mismatched saved scope'); if (current) { loaded = true; setView(value); setFailed(false); } })
      // A kept view belongs to the last range, so it never stands in for a range that failed to load.
      .catch(() => { if (current) { setFailed(true); if (keep && !loaded) setView(null); } });
    load();
    const timer = window.setInterval(load, 15_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [active, key, period, scope]);
  return { view, failed };
}

function Estimate({ totals }: { totals: LocalToolTotals }) {
  if (totals.estimatedValueUsdMicros === null) return <>Estimated value Not available</>;
  return <>Estimated {dollars(totals.estimatedValueUsdMicros)}{!totals.estimateComplete && <Mark>Incomplete</Mark>}</>;
}

function ToolDetails({ totals, view }: { totals: LocalToolTotals; view: LocalUsageView }) {
  const differences = view.differences.filter(d => d.tool === totals.tool);
  const connection = providerConnectionFor(totals.tool);
  return <dl className="detail-rows">
    <dt>Input</dt><dd>{count(totals.inputTokens)}</dd>
    <dt>Output</dt><dd>{count(totals.outputTokens)}</dd>
    <dt>Cache write</dt><dd>{count(totals.cacheWriteTokens)}</dd>
    <dt>Cache read</dt><dd>{count(totals.cacheReadTokens)}</dd>
    <dt>Reasoning</dt><dd>{count(totals.reasoningTokens)}</dd>
    <dt>Total</dt><dd>{exact.format(BigInt(totals.totalTokens))}</dd>
    <dt>Estimated value</dt><dd>{totals.estimatedValueUsdMicros === null ? 'Not available' : `${dollars(totals.estimatedValueUsdMicros)} at public API prices, not money paid`}{!totals.estimateComplete && totals.estimatedValueUsdMicros !== null && '. Some models have no price.'}</dd>
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Quota connection</dt><dd>{connection ? providerConnectionNames[connection] : 'Unsupported'}</dd>
    <dt>Dates</dt><dd>{view.dated ? `${view.startDate} to ${view.endDate}, days in ${view.timeZone}` : 'Not available'}</dd>
    {view.scopes.filter(s => s.id === view.scope && s.folder !== null).map(s => <span className="detail-row-pair" key={s.id}><dt>Folder history</dt><dd><bdi>{s.folder}</bdi></dd></span>)}
    {differences.length > 0 && <><dt>Logs gone</dt><dd><ul className="local-differences">{differences.map((d, index) => <li key={`${d.date}:${d.model}:${d.scanAtUtc}:${index}`}>{d.date ?? 'Not available'}, {d.model ?? 'Total'}: saved {exact.format(BigInt(d.savedTotalTokens))}, a later scan read {exact.format(BigInt(d.newTotalTokens))}</li>)}</ul></dd></>}
  </dl>;
}

// A tool card is also the legend: hover or focus lights that tool in every chart.
export function ToolCard({ totals, view }: { totals: LocalToolTotals; view: LocalUsageView }) {
  const open = useOpenDetail();
  const { focus, setFocus } = useHighlight();
  const name = localLogToolNames[totals.tool];
  const key = `tool:${totals.tool}`;
  const light = () => setFocus(key), clear = () => setFocus(null);
  return <article className="local-tool-card viz-dimmable" data-tint={toolTint[totals.tool]} data-local-tool={totals.tool} aria-labelledby={`local-tool-${totals.tool}`}
    data-dim={matches(focus, key) ? undefined : ''} onMouseEnter={light} onMouseLeave={clear} onFocus={light} onBlur={clear}>
    <h3 id={`local-tool-${totals.tool}`}><i aria-hidden="true" />{name}</h3>
    <button type="button" className="local-tool-total" aria-haspopup="dialog" aria-label={`${name}: ${exact.format(BigInt(totals.totalTokens))} tokens`} data-local-tool-total={totals.totalTokens}
      onClick={() => open({ label: `${name} details`, title: `${name} tokens`, content: <ToolDetails totals={totals} view={view} /> })}>
      <BigNumber value={BigInt(totals.totalTokens)} /><span className="local-tool-unit">tokens</span>
    </button>
    <p className="local-tool-context"><Estimate totals={totals} /></p>
  </article>;
}

// Every slot from start to end, so a day with no saved usage shows as a gap, not as zero.
function slots(view: LocalUsageView, period: LocalUsagePeriod) {
  const result: string[] = [];
  const end = day(view.endDate);
  const cursor = day(view.buckets.reduce((min, b) => b.startDate < min ? b.startDate : min, view.startDate));
  while (cursor <= end && result.length < 400) {
    result.push(iso(cursor));
    if (period === 'day') cursor.setUTCDate(cursor.getUTCDate() + 1);
    else if (period === 'week') cursor.setUTCDate(cursor.getUTCDate() + 7);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
  }
  return result;
}

function useWidth(fallback: number) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(entries => { const next = Math.round(entries[0]!.contentRect.width); if (next > 0) setWidth(next); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Tokens per day, week or month, one stacked segment per tool. */
// Every UTC hour that starts in the range. In a zone with a half-hour offset, hours start at :30 local (SC-021).
function hourSlots(view: LocalUsageView) {
  const result: string[] = [];
  if (!view.startUtc || !view.endUtc) return result;
  const end = Date.parse(view.endUtc);
  for (let t = Math.ceil(Date.parse(view.startUtc) / 3_600_000) * 3_600_000; t < end && result.length < 24 * 8; t += 3_600_000) result.push(new Date(t).toISOString());
  return result;
}

// Days with saved usage, the longest run of them and the busiest one, for one tool's daily buckets.
function dailyRecords(buckets: LocalUsageView['buckets']) {
  const days = buckets.filter(b => BigInt(b.totalTokens) > 0n).sort((a, b) => a.startDate < b.startDate ? -1 : 1);
  let longest = 0, run = 0, last: string | null = null;
  for (const b of days) {
    const next = last && iso(new Date(day(last).getTime() + 86_400_000)) === b.startDate;
    run = next ? run + 1 : 1; last = b.startDate; longest = Math.max(longest, run);
  }
  const busiest = days.reduce<(typeof days)[number] | null>((best, b) => !best || BigInt(b.totalTokens) > BigInt(best.totalTokens) ? b : best, null);
  return { activeDays: days.length, longestStreakDays: longest, busiestDay: busiest && { date: busiest.startDate, totalTokens: busiest.totalTokens } };
}

/** The view for one tool, or the full view for all tools. Records for one tool come from its daily buckets. */
export function scopeView(view: LocalUsageView, tool: LocalLogTool | null): LocalUsageView {
  if (tool === null) return view;
  const own = <T extends { tool: LocalLogTool }>(rows: T[]) => rows.filter(row => row.tool === tool);
  const buckets = own(view.buckets);
  return { ...view, tools: own(view.tools), models: own(view.models), buckets, differences: own(view.differences), sessions: own(view.sessions), projects: own(view.projects),
    hours: own(view.hours), hourTools: view.hourTools.filter(t => t === tool), ...(view.activeDays === null ? {} : dailyRecords(buckets)) };
}

// On Overview the share bar above names each tool, so the chart there has no legend.
export function LocalBars({ view, period, legend = true }: { view: LocalUsageView; period: LocalUsagePeriod; legend?: boolean }) {
  const [frame, measured] = useWidth(960);
  const tip = useTooltip();
  const open = useOpenDetail();
  const { focus, setFocus } = useHighlight();
  const patterns = svgId(useId());
  const hits = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const hourly = period === 'hour';
  const tools = view.tools.map(t => t.tool).filter(tool => !hourly || view.hourTools.includes(tool));
  const missing = hourly ? view.tools.map(t => t.tool).filter(tool => !view.hourTools.includes(tool)) : [];
  const totals = hourly
    ? new Map(view.hours.map(h => [`${h.startUtc}:${h.tool}`, BigInt(h.totalTokens)]))
    : new Map(view.buckets.map(b => [`${b.startDate}:${b.tool}`, BigInt(b.totalTokens)]));
  const local = (utc: string, options: Intl.DateTimeFormatOptions) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, ...options });
  const when = (start: string) => hourly ? local(start, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : start;
  const columns = (hourly ? hourSlots(view) : slots(view, period)).map(start => {
    const parts = tools.map(tool => ({ tool, tokens: totals.get(`${start}:${tool}`) ?? null }));
    return { start, parts, total: parts.reduce((sum, p) => sum + (p.tokens ?? 0n), 0n), saved: parts.some(p => p.tokens !== null) };
  });
  const max = columns.reduce((m, c) => c.total > m ? c.total : m, 0n);
  let unit = 1n; while (unit * 10n <= max / 4n + 1n) unit *= 10n;
  const step = [1n, 2n, 5n, 10n].map(m => m * unit).find(s => s * 4n >= max) ?? unit * 10n;
  const top = step * 4n, ticks = [0n, step, step * 2n, step * 3n, top];
  const width = Math.max(280, measured), height = width < 520 ? 210 : 250, left = 44, bottom = 26, plotTop = 22, plot = height - bottom - plotTop;
  const slot = (width - left - 4) / Math.max(1, columns.length), bar = Math.max(1.5, Math.min(26, slot - (slot > 6 ? 3 : 1)));
  const y = (value: bigint) => height - bottom - (top > 0n ? Number(value * 100_000n / top) / 100_000 : 0) * plot;
  const labelEvery = Math.max(1, Math.ceil(64 / slot));
  // A long hourly range labels the first hour of each local day with its date.
  const dayOf = (utc: string) => new Date(utc).toLocaleDateString('en-CA', { timeZone: view.timeZone });
  const dayLabels = hourly && columns.length > 48;
  const labelled = (index: number) => dayLabels ? index === 0 || dayOf(columns[index]!.start) !== dayOf(columns[index - 1]!.start) : index % labelEvery === 0;
  const label = (start: string) => hourly ? dayLabels ? local(start, { month: 'short', day: 'numeric' }) : local(start, { hour: 'numeric', minute: '2-digit' }) : period === 'month' ? monthName(start) : monthDay(start);
  const name = hourly ? 'hour' : period === 'day' ? 'day' : period === 'week' ? 'week' : 'month';
  // Today is not complete, so its column is hatched.
  const today = period === 'day' && view.endDate === new Date().toLocaleDateString('en-CA', { timeZone: view.timeZone }) ? view.endDate : null;
  const saved = columns.filter(c => c.saved);
  const average = saved.length ? saved.reduce((sum, c) => sum + c.total, 0n) / BigInt(saved.length) : null;
  const peak = columns.reduce<number | null>((best, c, index) => c.total > 0n && (best === null || c.total > columns[best]!.total) ? index : best, null);
  const long = (start: string) => hourly ? local(start, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : period === 'day' ? day(start).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : period === 'week' ? `Week of ${monthDay(start)}` : monthName(start);
  const tipFor = (column: (typeof columns)[number]) => <>
    <TipTitle>{long(column.start)}{column.start === today && ', so far'}</TipTitle>
    {column.parts.map(p => <TipRow key={p.tool} tint={toolTint[p.tool]} name={localLogToolNames[p.tool]} value={p.tokens === null ? 'Not available' : exact.format(p.tokens)} />)}
    <TipRow strong name="Total" value={column.saved ? exact.format(column.total) : 'Not available'} />
  </>;
  const shown = hover ?? cursor;
  const focusColumn = (index: number) => { setCursor(index); hits.current?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus(); };
  const keys = (event: KeyboardEvent) => {
    const at = cursor ?? columns.length - 1;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: columns.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusColumn(Math.max(0, Math.min(columns.length - 1, next)));
  };
  const details = (column: (typeof columns)[number]) => open({ label: `${long(column.start)} details`, title: long(column.start), content: <dl className="detail-rows">
    {column.parts.map(p => <span className="detail-row-pair" key={p.tool}><dt>{localLogToolNames[p.tool]}</dt><dd>{p.tokens === null ? 'Not available' : exact.format(p.tokens)}</dd></span>)}
    <dt>Total</dt><dd>{column.saved ? exact.format(column.total) : 'Not available'}</dd>
    {column.start === today && <><dt>Day</dt><dd>Today, not complete</dd></>}
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Time zone</dt><dd>{view.timeZone}</dd>
  </dl> });
  const roving = cursor ?? columns.length - 1;
  return <figure className="overview-chart local-bars" ref={frame} data-local-bars={period}>
    {legend && <ul className="overview-key" aria-label="Tools">{tools.map(tool => <li key={tool} className="viz-dimmable" data-dim={matches(focus, `tool:${tool}`) ? undefined : ''} onMouseEnter={() => setFocus(`tool:${tool}`)} onMouseLeave={() => setFocus(null)}><i data-tint={toolTint[tool]} aria-hidden="true" />{localLogToolNames[tool]}</li>)}
      {missing.map(tool => <li key={tool} data-local-no-hours={tool}><i data-tint={toolTint[tool]} aria-hidden="true" />{localLogToolNames[tool]}<Mark>Not available</Mark></li>)}</ul>}
    <div className="viz-plot">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Tokens per ${name} by tool, ${view.startDate} to ${view.endDate}`}>
        <ChartPatterns id={patterns} />
        {ticks.map(tick => <g key={String(tick)}><line x1={left} x2={width - 4} y1={y(tick)} y2={y(tick)} className="overview-grid" /><text x={left - 10} y={y(tick) + 4} textAnchor="end" className="overview-axis">{tick === 0n ? '0' : compactCount(tick)}</text></g>)}
        {shown !== null && columns[shown] && <g className="viz-crosshair"><rect x={left + shown * slot} y={plotTop} width={slot} height={plot} />{columns[shown]!.saved && <line x1={left} x2={width - 4} y1={y(columns[shown]!.total)} y2={y(columns[shown]!.total)} />}</g>}
        <g key={`${view.startDate}:${view.endDate}:${period}`}>
          {columns.map((column, index) => {
            const x = left + index * slot + (slot - bar) / 2;
            let base = 0n;
            return <g key={column.start} className="viz-grow"><title>{column.saved ? `${when(column.start)}: ${exact.format(column.total)} tokens` : `${when(column.start)}: no saved usage`}</title>
              {column.parts.map(({ tool, tokens }) => {
                if (!tokens) return null;
                const y0 = y(base), y1 = y(base + tokens);
                base += tokens;
                return <rect key={tool} x={x} y={y1} width={bar} height={Math.max(1, y0 - y1 - (y0 - y1 > 3 ? 1.5 : 0))} rx={Math.min(3, bar / 2)} data-tint={toolTint[tool]}
                  className={`overview-segment viz-dimmable${column.start === today ? ' viz-today' : ''}`} style={column.start === today ? { fill: hatch(patterns, toolTint[tool]) } : undefined} data-dim={matches(focus, `tool:${tool}`) ? undefined : ''} />;
              })}
            </g>;
          })}
        </g>
        {average !== null && <g className="viz-average"><line x1={left} x2={width - 4} y1={y(average)} y2={y(average)} /><text x={width - 4} y={y(average) - 5} textAnchor="end" className="overview-axis viz-knockout">Avg {compactCount(average)}</text></g>}
        {peak !== null && <text x={Math.min(width - 4, Math.max(left, left + peak * slot + slot / 2))} y={y(columns[peak]!.total) - 6} textAnchor="middle" className="overview-axis overview-axis-strong viz-knockout" data-local-peak>{compactCount(columns[peak]!.total)}</text>}
        {columns.map((column, index) => labelled(index) && <text key={`label:${column.start}`} x={left + index * slot} y={height - 6} className="overview-axis">{label(column.start)}</text>)}
      </svg>
      <div className="viz-hits" ref={hits} role="group" aria-label={`Tokens per ${name}`} onKeyDown={keys} onMouseLeave={() => { setHover(null); tip.hide(); }}>
        {columns.map((column, index) => <button key={column.start} type="button" tabIndex={index === roving ? 0 : -1} data-local-column={column.start}
          aria-label={column.saved ? `${long(column.start)}: ${exact.format(column.total)} tokens` : `${long(column.start)}: no saved usage`} aria-haspopup="dialog"
          style={{ left: left + index * slot, width: slot, top: plotTop, height: plot }}
          onMouseMove={event => { setHover(index); tip.show(tipFor(column), { x: event.clientX, y: event.clientY }); }}
          onFocus={event => { setCursor(index); tip.show(tipFor(column), event.currentTarget.getBoundingClientRect()); }}
          onBlur={() => { setCursor(null); tip.hide(); }} onClick={() => details(column)} />)}
      </div>
    </div>
    <table className="sr-only"><caption>Tokens per {name}</caption><thead><tr><th scope="col">Start</th>{tools.map(tool => <th key={tool} scope="col">{localLogToolNames[tool]}</th>)}</tr></thead>
      <tbody>{columns.filter(c => c.parts.some(p => p.tokens !== null)).map(c => <tr key={c.start}><th scope="row">{when(c.start)}</th>{c.parts.map(p => <td key={p.tool}>{p.tokens === null ? 'Not available' : exact.format(p.tokens)}</td>)}</tr>)}</tbody></table>
  </figure>;
}

/** The part of each tool in the tokens in scope, with leader labels above the bar. */
function ShareBar({ view }: { view: LocalUsageView }) {
  const tip = useTooltip();
  const { focus, setFocus } = useHighlight();
  const parts = view.tools.map(t => ({ tool: t.tool, tokens: BigInt(t.totalTokens) })).filter(p => p.tokens > 0n);
  const total = parts.reduce((sum, p) => sum + p.tokens, 0n);
  if (total === 0n) return null;
  let at = 0;
  const placed = parts.map(p => {
    // Geometry only: basis points of the bar width.
    const width = Number(p.tokens * 10_000n / total) / 100, start = at;
    at += width;
    return { ...p, start, width, share: percentText(p.tokens, total) };
  });
  return <div className="local-share" data-local-share role="img" aria-label={`Share of tokens by tool: ${placed.map(p => `${localLogToolNames[p.tool]} ${p.share}`).join(', ')}`}>
    <div className="local-share-labels">{placed.map(p => {
      const right = p.start > 50;
      return <span key={p.tool} className="local-share-label viz-dimmable" data-right={right || undefined} data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''}
        style={right ? { right: `${100 - p.start - p.width}%` } : { left: `${p.start}%` }}>
        <b>{localLogToolNames[p.tool]}</b> {compactCount(p.tokens)} · {p.share}</span>;
    })}</div>
    <div className="local-share-bar">{placed.map(p => <span key={p.tool} data-tint={toolTint[p.tool]} className="viz-dimmable" style={{ flexGrow: p.width }} data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''}
      onMouseMove={event => { setFocus(`tool:${p.tool}`); tip.show(<><TipTitle>Share of tokens</TipTitle><TipRow tint={toolTint[p.tool]} name={localLogToolNames[p.tool]} value={exact.format(p.tokens)} /><TipRow strong name="Share" value={p.share} /></>, { x: event.clientX, y: event.clientY }); }}
      onMouseLeave={() => { setFocus(null); tip.hide(); }} />)}</div>
  </div>;
}

/** Personal records for the chosen dates. Each number opens the detail panel (OU-DES-007). */
function Records({ view }: { view: LocalUsageView }) {
  if (view.activeDays === null || view.longestStreakDays === null) return null;
  const where = <><dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd><dt>Source</dt><dd>Saved local log totals on this device</dd></>;
  const busiest = view.busiestDay;
  return <section className="local-records" aria-label="Records" data-local-records>
    <DetailLink className="local-record" label={`Active days: ${view.activeDays}`} details={<dl className="detail-rows"><dt>Active days</dt><dd>{view.activeDays}, the days with saved usage</dd>{where}</dl>}>
      <span>Active days</span><strong>{view.activeDays}</strong></DetailLink>
    <DetailLink className="local-record" label={`Longest streak: ${view.longestStreakDays} days`} details={<dl className="detail-rows"><dt>Longest streak</dt><dd>{view.longestStreakDays} days in a row with saved usage</dd>{where}</dl>}>
      <span>Longest streak</span><strong>{view.longestStreakDays} days</strong></DetailLink>
    <DetailLink className="local-record" label={busiest ? `Busiest day: ${busiest.date}, ${exact.format(BigInt(busiest.totalTokens))} tokens` : 'Busiest day: Not available'} details={<dl className="detail-rows"><dt>Busiest day</dt><dd>{busiest ? `${busiest.date}, ${exact.format(BigInt(busiest.totalTokens))} tokens` : 'Not available'}</dd>{where}</dl>}>
      <span>Busiest day</span><strong>{busiest ? monthDay(busiest.date) : 'Not available'}</strong>{busiest && <small>{compactCount(BigInt(busiest.totalTokens))} tokens</small>}</DetailLink>
  </section>;
}

function Models({ view }: { view: LocalUsageView }) {
  return <section className="local-models" aria-labelledby="local-models-heading">
    <h3 id="local-models-heading">Models</h3>
    <table><thead><tr><th scope="col">Model</th><th scope="col">Tool</th><th scope="col">Tokens</th><th scope="col">Estimated value</th></tr></thead>
      <tbody>{view.models.map(m => <tr key={`${m.tool}:${m.model}`}><th scope="row"><bdi>{m.model}</bdi></th><td>{localLogToolNames[m.tool]}</td><td>{count(m.totalTokens)}</td><td>{m.estimatedValueUsdMicros === null ? 'Not available' : dollars(m.estimatedValueUsdMicros)}</td></tr>)}</tbody></table>
  </section>;
}

function Projects({ view }: { view: LocalUsageView }) {
  if (view.projects.length === 0) return null;
  return <section className="local-models" aria-labelledby="local-projects-heading" data-local-projects>
    <h3 id="local-projects-heading">Projects</h3>
    <table><thead><tr><th scope="col">Project</th><th scope="col">Tool</th><th scope="col">Sessions</th><th scope="col">Tokens</th></tr></thead>
      <tbody>{view.projects.map(p => <tr key={`${p.tool}:${p.project}`}><th scope="row"><bdi>{p.project}</bdi></th><td>{localLogToolNames[p.tool]}</td><td>{p.sessions}</td><td>{exact.format(BigInt(p.totalTokens))}</td></tr>)}</tbody></table>
  </section>;
}

/** Sessions that ended in the range, newest first. A tool that reports no start or reasoning shows it as missing (SC-021). */
function Sessions({ view }: { view: LocalUsageView }) {
  if (view.sessions.length === 0) return null;
  const when = (utc: string) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <section className="local-models" aria-labelledby="local-sessions-heading" data-local-sessions>
    <h3 id="local-sessions-heading">Sessions</h3>
    <table><thead><tr><th scope="col">Ended</th><th scope="col">Tool</th><th scope="col">Project</th><th scope="col">Started</th><th scope="col">Tokens</th><th scope="col">Reasoning</th></tr></thead>
      <tbody>{view.sessions.map((s, index) => <tr key={`${s.tool}:${s.key}:${index}`} data-local-session={s.tool}><th scope="row">{s.endUtc === null ? 'Not available' : <time dateTime={s.endUtc}>{when(s.endUtc)}</time>}</th><td>{localLogToolNames[s.tool]}</td>
        <td>{s.project === null ? 'Not available' : <bdi>{s.project}</bdi>}</td><td>{s.startUtc === null ? 'Not available' : <time dateTime={s.startUtc}>{when(s.startUtc)}</time>}</td>
        <td>{exact.format(BigInt(s.totalTokens))}</td><td>{s.reasoningTokens === null ? 'Not available' : exact.format(BigInt(s.reasoningTokens))}</td></tr>)}</tbody></table>
  </section>;
}

function scopeName(scope: LocalSavedScope, scopes: LocalSavedScope[]) {
  if (scope.kind === 'combined') return 'Combined history';
  const name = scope.tool === null ? '' : localLogToolNames[scope.tool];
  if (scope.kind === 'unplaced') return `${name} · Undated`;
  if (scope.kind === 'grouped') return `${name} · Dated`;
  const folders = scopes.filter(s => s.kind === 'legacy' && s.tool === scope.tool);
  return `${name} · Folder ${folders.findIndex(s => s.id === scope.id) + 1}`;
}

function ScopeChoice({ view, scope, onChange }: { view: LocalUsageView; scope: string; onChange: (value: string) => void }) {
  if (view.scopes.length < 2) return null;
  const items = Object.fromEntries(view.scopes.map(s => [s.id, scopeName(s, view.scopes)]));
  return <Select modal={false} value={scope} items={items} onValueChange={value => { if (typeof value === 'string') onChange(value); }}>
    <SelectTrigger aria-label="Saved history"><SelectValue /></SelectTrigger>
    <SelectPopup alignItemWithTrigger={false}>{view.scopes.map(s => <SelectItem key={s.id} value={s.id}>{items[s.id]}</SelectItem>)}</SelectPopup>
  </Select>;
}

export function UnavailableHistory({ view }: { view: LocalUsageView }) {
  return <DetailLink className="local-record" label="Combined history: Not available" details={<dl className="detail-rows">
    {view.scopes.filter(s => s.kind !== 'combined').map(s => <div className="detail-row-pair" key={s.id}><dt>{scopeName(s, view.scopes)}</dt><dd>{count(s.totalTokens)}{s.timeZone && <><br />{view.startDate} to {view.endDate} · {s.timeZone}</>}{s.folder && <><br /><bdi>{s.folder}</bdi></>}</dd></div>)}
  </dl>}><span>Combined history</span><strong>Not available</strong></DetailLink>;
}

const ranges: [LocalUsageDays, string][] = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'Year']];
const periods: [LocalUsagePeriod, string][] = [['hour', 'Hourly'], ['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];

/** The This device scope in Usage (OU-LOG-016, OU-LOG-017). */
// A custom range is complete when both dates are set, in order, and at most 366 days apart.
function customRange(start: string, end: string): LocalUsageRange | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return null;
  return (day(end).getTime() - day(start).getTime()) / 86_400_000 < 366 ? { since: start, until: end } : null;
}

export function LocalUsagePanel({ active }: { active: boolean }) {
  return <TooltipProvider><HighlightProvider><DevicePanel active={active} /></HighlightProvider></TooltipProvider>;
}

function DevicePanel({ active }: { active: boolean }) {
  const [days, setDays] = useState<LocalUsageDays | 'custom'>(30);
  const [custom, setCustom] = useState({ start: '', end: '' });
  const [period, setPeriod] = useState<LocalUsagePeriod>('day');
  const [scope, setScope] = useState('combined');
  const range = days === 'custom' ? customRange(custom.start, custom.end) : { days };
  // Hours cover at most 7 days. A longer range falls back to days (SC-021).
  const hourlyAllowed = !!range && ('days' in range ? range.days === 7 : (day(range.until).getTime() - day(range.since).getTime()) / 86_400_000 < 7);
  const shown = period === 'hour' && !hourlyAllowed ? 'day' : period;
  const { view, failed } = useLocalUsage(active, range, shown, scope);
  const openCustom = () => { if (view && !custom.start) setCustom({ start: view.startDate, end: view.endDate }); setDays('custom'); };
  return <section className="local-usage" aria-label="This device" data-local-usage>
    <div className="overview-hero-controls">
      {view && <ScopeChoice view={view} scope={scope} onChange={setScope} />}
      {!scope.startsWith('unplaced:') && <><div className="overview-chips" role="group" aria-label="Dates">{ranges.map(([value, label]) => <Button key={value} variant="ghost" aria-pressed={days === value} disabled={scope.startsWith('unplaced:')} onClick={() => setDays(value)}>{label}</Button>)}
        <Button variant="ghost" aria-pressed={days === 'custom'} disabled={scope.startsWith('unplaced:')} onClick={openCustom} data-local-custom>Custom</Button></div>
      <div className="overview-chips" role="group" aria-label="Grouping">{periods.map(([value, label]) => <Button key={value} variant="ghost" aria-pressed={shown === value} disabled={scope.startsWith('unplaced:') || (value === 'hour' && !hourlyAllowed)} onClick={() => setPeriod(value)}>{label}</Button>)}</div></>}
      {view && view.available && view.dated && view.tools.length > 0 && <ShareButton scope={view.scope} />}
    </div>
    {days === 'custom' && !scope.startsWith('unplaced:') && <div className="local-date-range" role="group" aria-label="Custom dates">
      <label>From<input type="date" value={custom.start} max={custom.end || undefined} onChange={e => setCustom({ ...custom, start: e.target.value })} /></label>
      <label>To<input type="date" value={custom.end} min={custom.start || undefined} onChange={e => setCustom({ ...custom, end: e.target.value })} /></label>
      {!range && <p className="operation-error" role="alert">Choose a start and an end at most 366 days apart.</p>}
    </div>}
    {failed && <p className="operation-error" role="alert">OpenUsage could not read saved local usage. Try again.</p>}
    {!view ? !failed && <p className="overview-dim" role="status">Loading…</p> : !view.available ? <UnavailableHistory view={view} /> : view.tools.length === 0 && view.sessions.length === 0 ? <div className="empty-state"><h3>{view.dated ? 'No saved local usage for these dates' : 'No saved undated usage'}</h3></div> : <>
      <div className="local-tool-grid">{view.tools.map(totals => <ToolCard key={totals.tool} totals={totals} view={view} />)}</div>
      {view.dated && <><Records view={view} /><div className="overview-days"><LocalBars view={view} period={shown} /></div></>}
      <Models view={view} />
      <Projects view={view} />
      <Sessions view={view} />
    </>}
  </section>;
}

/** Used on Overview: tool cards as the legend, the share bar and the daily chart (OU-UI-025). */
export function LocalUsed({ view, range, onOpen }: { view: LocalUsageView; range: string; onOpen: () => void }) {
  return <section className="local-overview" aria-labelledby="local-overview-heading" data-local-overview>
    <div className="overview-section-heading"><h2 id="local-overview-heading">Used on this device</h2><span className="local-overview-range">{range}</span><Button variant="outline" onClick={onOpen} data-local-overview-open>Open in Usage</Button></div>
    {view.available ? <><div className="local-tool-grid">{view.tools.map(totals => <ToolCard key={totals.tool} totals={totals} view={view} />)}</div>
    {view.tools.length > 0 && <div className="overview-days local-used-chart"><ShareBar view={view} /><LocalBars view={view} period="day" legend={false} /></div>}</> : <UnavailableHistory view={view} />}
  </section>;
}
