import { useId, useState } from 'react';
import type { LocalUsageView } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { scopeView, useLocalUsage, useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { useUnit } from '../stage/measure';
import { ChartPatterns, TipRow, TipTitle, hatch, matches, svgId, useHighlight, useTall, useTooltip } from '../viz';
import './charts.css';

const monthLabel = (month: string, year = false) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** Tokens per month for 12 months, stacked by tool, with totals. */
export function Monthly({ active, tool, priced }: { active: boolean; tool: LocalLogTool | null; priced?: LocalUsageView | null | undefined }) {
  const { view: loaded } = useLocalUsage(active && priced === undefined, { days: 365 }, 'month');
  const view = priced === undefined ? loaded : priced;
  if (!view) return null;
  return <Months view={scopeView(view, tool)} />;
}

function Months({ view }: { view: LocalUsageView }) {
  const u = useUnit();
  const [frame, measured] = useWidth<HTMLDivElement>(900);
  const tip = useTooltip();
  const open = useOpenDetail();
  const { focus } = useHighlight();
  const heading = useId();
  const patterns = svgId(useId());
  const [hover, setHover] = useState<number | null>(null);
  const tools = view.tools.map(t => t.tool);
  const saved = new Map<string, bigint>();
  // Rust starts a month bucket on the first day of the month. Day buckets add up to the same month.
  for (const b of view.buckets) saved.set(`${b.startDate.slice(0, 7)}:${b.tool}`, (saved.get(`${b.startDate.slice(0, 7)}:${b.tool}`) ?? 0n) + BigInt(b.totalTokens));
  const months: string[] = [];
  for (const d = new Date(`${view.startDate.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 7) <= view.endDate.slice(0, 7) && months.length < 14; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const columns = months.map(month => {
    const parts = tools.map(t => ({ tool: t, tokens: saved.get(`${month}:${t}`) ?? null }));
    return { month, parts, total: parts.reduce((s, p) => s + (p.tokens ?? 0n), 0n), saved: parts.some(p => p.tokens !== null) };
  });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: view.timeZone });
  // The month that holds today is not complete, so it is hatched. The first month can start after its first day.
  const current = view.endDate >= today ? view.endDate.slice(0, 7) : null;
  const partFrom = view.startDate.slice(8) === '01' ? null : view.startDate;
  const max = columns.reduce((m, c) => c.total > m ? c.total : m, 0n);
  const width = Math.max(280, measured), height = useTall(240, 100), left = 8, bottom = 26, plotTop = 26, plot = height - bottom - plotTop;
  const slot = (width - left * 2) / Math.max(1, columns.length), bar = Math.min(48, slot * .64);
  const y = (value: bigint) => height - bottom - (max > 0n ? Number(value * 100_000n / max) / 100_000 : 0) * plot;
  const note = (month: string) => month === current ? ', so far' : partFrom && month === partFrom.slice(0, 7) ? `, from ${partFrom}` : '';
  const tipFor = (c: (typeof columns)[number]) => <>
    <TipTitle>{monthLabel(c.month, true)}{note(c.month)}</TipTitle>
    {c.parts.map(p => <TipRow key={p.tool} tint={localLogToolTints[p.tool]} name={localLogToolNames[p.tool]} value={p.tokens === null ? 'Not available' : u.exact(p.tokens)} />)}
    <TipRow strong name="Total" value={c.saved ? u.exact(c.total) : 'Not available'} />
  </>;
  const details = (c: (typeof columns)[number]) => open({ label: `${monthLabel(c.month, true)} details`, title: monthLabel(c.month, true), content: <dl className="detail-rows">
    {c.parts.map(p => <span className="detail-row-pair" key={p.tool}><dt>{localLogToolNames[p.tool]}</dt><dd>{p.tokens === null ? 'Not available' : u.exact(p.tokens)}</dd></span>)}
    <dt>Total</dt><dd>{c.saved ? u.exact(c.total) : 'Not available'}</dd>
    {c.month === current && <><dt>Month</dt><dd>This month, not complete</dd></>}
    {partFrom && c.month === partFrom.slice(0, 7) && <><dt>Dates</dt><dd>From {partFrom}</dd></>}
    <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd>
    <dt>Time zone</dt><dd>{view.timeZone}</dd>
  </dl> });
  return <section className="charts-chart charts-monthly" aria-labelledby={heading} data-report-monthly>
    <div className="charts-chart-head"><h3 id={heading}>Monthly {u.word}{u.missing && <Mark>Incomplete</Mark>}</h3></div>
    <div className="viz-plot" ref={frame}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${u.Word} per month by tool, ${view.startDate} to ${view.endDate}`}>
        <ChartPatterns id={patterns} />
        <line x1={left} x2={width - left} y1={height - bottom} y2={height - bottom} className="overview-grid" />
        {hover !== null && <g className="viz-crosshair"><rect x={left + hover * slot} y={plotTop - 20} width={slot} height={plot + 20} /></g>}
        {columns.map((c, index) => {
          const x = left + index * slot + (slot - bar) / 2;
          let base = 0n;
          return <g key={c.month} className="viz-grow" data-report-month={c.month} data-current={c.month === current ? '' : undefined}>
            {c.parts.map(p => {
              if (!p.tokens) return null;
              const y0 = y(base), y1 = y(base + p.tokens);
              base += p.tokens;
              return <rect key={p.tool} x={x} y={y1} width={bar} height={Math.max(1, y0 - y1 - (y0 - y1 > 3 ? 2 : 0))} rx={3} data-tint={localLogToolTints[p.tool]}
                className={`overview-segment viz-dimmable${c.month === current ? ' viz-today' : ''}`} style={c.month === current ? { fill: hatch(patterns, localLogToolTints[p.tool]) } : undefined}
                data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''} />;
            })}
            {c.saved && <text x={x + bar / 2} y={y(c.total) - 7} textAnchor="middle" className="overview-axis overview-axis-strong viz-knockout">{u.compact(c.total)}</text>}
            {(slot > 34 || index % 2 === 0) && <text x={x + bar / 2} y={height - 7} textAnchor="middle" className="overview-axis">{monthLabel(c.month)}</text>}
          </g>;
        })}
      </svg>
      <div className="viz-hits" role="group" aria-label="Months" onMouseLeave={() => { setHover(null); tip.hide(); }}>
        {columns.map((c, index) => <button key={c.month} type="button" aria-haspopup="dialog" data-report-month-hit={c.month}
          aria-label={`${monthLabel(c.month, true)}${note(c.month)}: ${c.saved ? `${u.exact(c.total)} ${u.word}` : 'no saved usage'}`}
          style={{ left: left + index * slot, width: slot, top: plotTop - 20, height: plot + 20 }}
          onMouseMove={event => { setHover(index); tip.show(tipFor(c), { x: event.clientX, y: event.clientY }); }}
          onFocus={event => { setHover(index); tip.show(tipFor(c), event.currentTarget.getBoundingClientRect()); }}
          onBlur={() => { setHover(null); tip.hide(); }} onClick={() => details(c)} />)}
      </div>
    </div>
    <div className="sr-only"><table><caption>{u.Word} per month</caption><thead><tr><th scope="col">Month</th>{tools.map(t => <th key={t} scope="col">{localLogToolNames[t]}</th>)}<th scope="col">Total</th></tr></thead>
      <tbody>{columns.filter(c => c.saved).map(c => <tr key={c.month}><th scope="row">{monthLabel(c.month, true)}{note(c.month)}</th>{c.parts.map(p => <td key={p.tool}>{p.tokens === null ? 'Not available' : u.exact(p.tokens)}</td>)}<td>{u.exact(c.total)}</td></tr>)}</tbody></table></div>
  </section>;
}
