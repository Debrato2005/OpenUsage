import { useId, type KeyboardEvent } from 'react';
import type { LocalUsageDays, LocalUsageView } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { scopeView, useLocalUsage, useWidth } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { TipRow, TipTitle, matches, useHighlight, useTall, useTooltip } from '../viz';
import { RampKey, rampLevels } from './year-heatmap';
import './charts.css';

const exact = new Intl.NumberFormat('en-US');
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Monday is 0.
const weekdayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Average tokens per weekday: the sum for each weekday divided by the count of that weekday in the range. */
export function weekdayAverages(view: LocalUsageView) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d = new Date(`${view.startDate}T00:00:00Z`), end = new Date(`${view.endDate}T00:00:00Z`); d <= end; d.setUTCDate(d.getUTCDate() + 1)) counts[(d.getUTCDay() + 6) % 7]! += 1;
  const tools = view.tools.map(t => t.tool);
  const sums = weekdays.map(() => new Map<LocalLogTool, bigint>());
  for (const b of view.buckets) {
    if (b.startDate < view.startDate || b.startDate > view.endDate) continue;
    const at = sums[weekdayOf(b.startDate)]!;
    at.set(b.tool, (at.get(b.tool) ?? 0n) + BigInt(b.totalTokens));
  }
  return weekdays.map((name, index) => {
    const n = BigInt(counts[index]!), sum = sums[index]!;
    const total = [...sum.values()].reduce((s, v) => s + v, 0n);
    return { name, long: weekdayNames[index]!, days: counts[index]!, parts: tools.map(tool => ({ tool, tokens: n > 0n ? (sum.get(tool) ?? 0n) / n : null })), total: n > 0n ? total / n : null };
  });
}

/** Tokens by weekday, and by hour and weekday for 7 days. */
export function Rhythm({ view, active, days, tool }: { view: LocalUsageView; active: boolean; days: LocalUsageDays; tool: LocalLogTool | null }) {
  const scoped = scopeView(view, tool);
  return <div className="charts-rhythm" data-report-rhythm>
    <Weekdays view={scoped} />
    {days === 7 && <HourMap active={active} tool={tool} />}
  </div>;
}

function Weekdays({ view }: { view: LocalUsageView }) {
  const [frame, measured] = useWidth<HTMLDivElement>(560);
  const tip = useTooltip();
  const open = useOpenDetail();
  const { focus, setFocus } = useHighlight();
  const heading = useId();
  const rows = weekdayAverages(view);
  const max = rows.reduce((m, r) => r.total !== null && r.total > m ? r.total : m, 0n);
  const width = Math.max(260, measured), height = useTall(300, 100), left = 8, bottom = 24, plotTop = 22, plot = height - bottom - plotTop;
  const slot = (width - left * 2) / 7, bar = Math.min(56, slot * .62);
  const y = (value: bigint) => height - bottom - (max > 0n ? Number(value * 100_000n / max) / 100_000 : 0) * plot;
  const tipFor = (row: (typeof rows)[number]) => <>
    <TipTitle>{row.long}, average of {row.days} days</TipTitle>
    {row.parts.map(p => <TipRow key={p.tool} tint={localLogToolTints[p.tool]} name={localLogToolNames[p.tool]} value={p.tokens === null ? 'Not available' : exact.format(p.tokens)} />)}
    <TipRow strong name="Average" value={row.total === null ? 'Not available' : exact.format(row.total)} />
  </>;
  const details = (row: (typeof rows)[number]) => open({ label: `${row.long} average`, title: `${row.long} average`, content: <dl className="detail-rows">
    {row.parts.map(p => <span className="detail-row-pair" key={p.tool}><dt>{localLogToolNames[p.tool]}</dt><dd>{p.tokens === null ? 'Not available' : exact.format(p.tokens)}</dd></span>)}
    <dt>Average</dt><dd>{row.total === null ? 'Not available' : exact.format(row.total)}</dd>
    <dt>Calculation</dt><dd>Saved tokens on each {row.long} divided by {row.days} {row.long}s, rounded down</dd>
    <dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd>
  </dl> });
  return <section className="charts-chart charts-weekdays" aria-labelledby={heading} data-report-weekdays>
    <div className="charts-chart-head"><h3 id={heading}>Average tokens per weekday</h3></div>
    <div className="viz-plot" ref={frame}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Average tokens per weekday by tool, ${view.startDate} to ${view.endDate}`}>
        <line x1={left} x2={width - left} y1={height - bottom} y2={height - bottom} className="overview-grid" />
        {rows.map((row, index) => {
          const x = left + index * slot + (slot - bar) / 2;
          let base = 0n;
          return <g key={row.name} className="viz-grow">
            {row.parts.map(p => {
              if (!p.tokens) return null;
              const y0 = y(base), y1 = y(base + p.tokens);
              base += p.tokens;
              return <rect key={p.tool} x={x} y={y1} width={bar} height={Math.max(1, y0 - y1 - (y0 - y1 > 3 ? 2 : 0))} rx={3} data-tint={localLogToolTints[p.tool]}
                className="overview-segment viz-dimmable" data-dim={matches(focus, `tool:${p.tool}`) ? undefined : ''} />;
            })}
            {row.total !== null && row.total > 0n && <text x={x + bar / 2} y={y(row.total) - 6} textAnchor="middle" className="overview-axis overview-axis-strong">{compactCount(row.total)}</text>}
            <text x={x + bar / 2} y={height - 6} textAnchor="middle" className="overview-axis">{row.name}</text>
          </g>;
        })}
      </svg>
      <div className="viz-hits" role="group" aria-label="Weekdays" onMouseLeave={() => { tip.hide(); setFocus(null); }}>
        {rows.map((row, index) => <button key={row.name} type="button" data-report-weekday={row.name} aria-haspopup="dialog"
          aria-label={`${row.long}: ${row.total === null ? 'Not available' : `${exact.format(row.total)} tokens on average`}`}
          style={{ left: left + index * slot, width: slot, top: plotTop, height: plot }}
          onMouseMove={event => tip.show(tipFor(row), { x: event.clientX, y: event.clientY })}
          onFocus={event => tip.show(tipFor(row), event.currentTarget.getBoundingClientRect())} onBlur={() => tip.hide()} onClick={() => details(row)} />)}
      </div>
    </div>
    <div className="sr-only"><table data-report-weekday-table><caption>Average tokens per weekday</caption>
      <thead><tr><th scope="col">Weekday</th>{view.tools.map(t => <th key={t.tool} scope="col">{localLogToolNames[t.tool]}</th>)}<th scope="col">Average</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.name}><th scope="row">{row.long}</th>{row.parts.map(p => <td key={p.tool}>{p.tokens === null ? 'Not available' : exact.format(p.tokens)}</td>)}<td>{row.total === null ? 'Not available' : exact.format(row.total)}</td></tr>)}</tbody></table></div>
  </section>;
}

function HourMap({ active, tool }: { active: boolean; tool: LocalLogTool | null }) {
  const { view: loaded } = useLocalUsage(active, { days: 7 }, 'hour');
  const tip = useTooltip();
  const open = useOpenDetail();
  const heading = useId();
  if (!loaded) return null;
  const view = scopeView(loaded, tool);
  const tools = view.hourTools;
  const missing = view.tools.map(t => t.tool).filter(t => !tools.includes(t));
  // Each saved UTC hour falls in one local weekday and hour of the pinned zone.
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: view.timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
  const cells = new Map<string, { first: string; tokens: Map<LocalLogTool, bigint> }>();
  for (const h of view.hours) {
    if (!tools.includes(h.tool)) continue;
    const p = parts.formatToParts(new Date(h.startUtc));
    const key = `${weekdays.indexOf(p.find(x => x.type === 'weekday')!.value)}:${Number(p.find(x => x.type === 'hour')!.value) % 24}`;
    const cell = cells.get(key) ?? { first: h.startUtc, tokens: new Map<LocalLogTool, bigint>() };
    cell.tokens.set(h.tool, (cell.tokens.get(h.tool) ?? 0n) + BigInt(h.totalTokens));
    if (h.startUtc < cell.first) cell.first = h.startUtc;
    cells.set(key, cell);
  }
  const totalOf = (key: string) => { const c = cells.get(key); return c ? [...c.tokens.values()].reduce((s, v) => s + v, 0n) : null; };
  const ramp = rampLevels([...cells.keys()].map(key => totalOf(key)!));
  const when = (utc: string) => new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hourName = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
  const label = (row: number, hour: number) => { const c = cells.get(`${row}:${hour}`); return c ? when(c.first) : `${weekdayNames[row]}, ${hourName(hour)}`; };
  const rows = (key: string) => tools.map(t => ({ tool: t, tokens: cells.get(key)?.tokens.get(t) ?? null }));
  const tipFor = (row: number, hour: number) => { const key = `${row}:${hour}`, total = totalOf(key); return <>
    <TipTitle>{label(row, hour)}</TipTitle>
    {rows(key).map(r => <TipRow key={r.tool} tint={localLogToolTints[r.tool]} name={localLogToolNames[r.tool]} value={r.tokens === null ? 'Not available' : exact.format(r.tokens)} />)}
    <TipRow strong name="Total" value={total === null ? 'Not available' : exact.format(total)} />
  </>; };
  const details = (row: number, hour: number) => { const key = `${row}:${hour}`, total = totalOf(key); open({ label: `${label(row, hour)} details`, title: label(row, hour), content: <dl className="detail-rows">
    {rows(key).map(r => <span className="detail-row-pair" key={r.tool}><dt>{localLogToolNames[r.tool]}</dt><dd>{r.tokens === null ? 'Not available' : exact.format(r.tokens)}</dd></span>)}
    <dt>Total</dt><dd>{total === null ? 'Not available' : exact.format(total)}</dd>
    <dt>Time zone</dt><dd>{view.timeZone}</dd>
  </dl> }); };
  // One tab stop. Arrow keys move between hours and weekdays.
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    const at = (event.target as HTMLElement).dataset.reportHour?.split(':').map(Number);
    if (!move || !at) return;
    event.preventDefault();
    const next = `${Math.max(0, Math.min(6, at[0]! + move[0]!))}:${Math.max(0, Math.min(23, at[1]! + move[1]!))}`;
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-report-hour="${next}"]`)?.focus();
  };
  return <section className="charts-chart charts-hours charts-ramp" aria-labelledby={heading} data-report-hours>
    <div className="charts-chart-head"><h3 id={heading}>Tokens by hour, last 7 days</h3>
      {missing.length > 0 && <ul className="overview-key" aria-label="Tools without hours">{missing.map(t => <li key={t} data-report-no-hours={t}><i data-tint={localLogToolTints[t]} aria-hidden="true" />{localLogToolNames[t]}<Mark>Not available</Mark></li>)}</ul>}
    </div>
    <div className="charts-hours-frame" onKeyDown={keys}>
      <span aria-hidden="true" />
      <div className="charts-hours-axis" aria-hidden="true">{Array.from({ length: 24 }, (_, hour) => <span key={hour}>{hour % 6 === 0 ? hourName(hour) : ''}</span>)}</div>
      {weekdays.map((name, row) => <div className="charts-hours-row" key={name}>
        <span className="charts-hours-day" aria-hidden="true">{name}</span>
        <div className="charts-hours-cells" role="group" aria-label={weekdayNames[row]} onMouseLeave={() => tip.hide()}>
          {Array.from({ length: 24 }, (_, hour) => {
            const total = totalOf(`${row}:${hour}`), level = ramp.level(total);
            return <button key={hour} type="button" className="charts-year-cell" data-report-hour={`${row}:${hour}`} tabIndex={row === 0 && hour === 0 ? 0 : -1} data-level={level ?? 'none'} data-empty={level === null ? '' : undefined} aria-haspopup="dialog"
              aria-label={total === null ? `${label(row, hour)}: no saved usage` : `${label(row, hour)}: ${exact.format(total)} tokens`}
              onMouseEnter={event => tip.show(tipFor(row, hour), event.currentTarget.getBoundingClientRect())}
              onFocus={event => tip.show(tipFor(row, hour), event.currentTarget.getBoundingClientRect())} onBlur={() => tip.hide()} onClick={() => details(row, hour)} />;
          })}
        </div>
      </div>)}
    </div>
    <div className="charts-chart-foot"><span className="overview-dim">Hours in {view.timeZone}</span><RampKey /></div>
    <div className="sr-only"><table><caption>Tokens by hour with saved usage</caption><thead><tr><th scope="col">Hour</th>{tools.map(t => <th key={t} scope="col">{localLogToolNames[t]}</th>)}</tr></thead>
      <tbody>{[...cells.entries()].sort((a, b) => a[1].first < b[1].first ? -1 : 1).map(([key, c]) => <tr key={key}><th scope="row">{when(c.first)}</th>{rows(key).map(r => <td key={r.tool}>{r.tokens === null ? 'Not available' : exact.format(r.tokens)}</td>)}</tr>)}</tbody></table></div>
  </section>;
}
