import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Mark } from '../detail-panel';
import { useLocalUsage } from '../local-usage';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { TipRow, TipTitle, relates, useHighlight, useInView, useTooltip, useTween } from '../viz';
import './charts.css';
import './explore.css';

const exact = new Intl.NumberFormat('en-US');
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** The last seven days folded onto one clock face. Only tools that report hours take part (SC-021). */
export function DayClock({ active, tool }: { active: boolean; tool: LocalLogTool | null }) {
  const [card, seen] = useInView<HTMLElement>();
  const { view, failed } = useLocalUsage(active && seen, { days: 7 }, 'hour', 'combined', true);
  const { focus } = useHighlight();
  const tip = useTooltip();
  const heading = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const zone = view?.timeZone ?? 'UTC';
  const hourIn = (time: number) => Number(new Date(time).toLocaleString('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' })) % 24;
  const tools = (view?.tools ?? []).map(t => t.tool).filter(t => tool === null || t === tool);
  const told = tools.filter(t => view?.hourTools.includes(t)), silent = tools.filter(t => !view?.hourTools.includes(t));
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, parts: told.map(t => ({ tool: t, tokens: 0n })) }));
  for (const row of view?.hours ?? []) { const part = hours[hourIn(Date.parse(row.startUtc))]!.parts.find(p => p.tool === row.tool); if (part) part.tokens += BigInt(row.totalTokens); }
  const sums = hours.map(h => h.parts.reduce((sum, p) => sum + p.tokens, 0n));
  const max = sums.reduce((m, v) => v > m ? v : m, 0n), peak = sums.findIndex(v => v === max && v > 0n);
  const R = 54, LONG = 104;
  const target: Record<string, number[]> = {};
  for (const h of hours) { let base = 0; for (const part of h.parts) { const size = max > 0n ? Number(part.tokens * 100_000n / max) / 100_000 * LONG : 0; target[`${h.hour}:${part.tool}`] = [base, size]; base += size; } }
  const moved = useTween(target);
  const wedge = (hour: number, from: number, to: number) => {
    const a0 = (hour / 24) * 2 * Math.PI - Math.PI / 2 + .018, a1 = ((hour + 1) / 24) * 2 * Math.PI - Math.PI / 2 - .018, p = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
    return `M${p(R + from, a0)}L${p(R + to, a0)}A${R + to},${R + to} 0 0 1 ${p(R + to, a1)}L${p(R + from, a1)}A${R + from},${R + from} 0 0 0 ${p(R + from, a0)}Z`;
  };
  const tipFor = (hour: number) => <><TipTitle>{clock(hour)} to {clock((hour + 1) % 24)}, 7 days</TipTitle>{hours[hour]!.parts.map(p => <TipRow key={p.tool} tint={localLogToolTints[p.tool]} name={localLogToolNames[p.tool]} value={exact.format(p.tokens)} />)}<TipRow strong name="Total" value={exact.format(sums[hour]!)} /></>;
  const keys = (event: KeyboardEvent<Element>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: 23, ArrowUp: 23 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = ((cursor ?? -1) + step + 24) % 24;
    setCursor(next); tip.show(tipFor(next), event.currentTarget.getBoundingClientRect());
  };
  const minutes = (() => { const parts = new Date(now).toLocaleTimeString('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).split(':').map(Number); return (parts[0]! % 24) * 60 + parts[1]!; })();
  const hand = minutes / 1440 * 2 * Math.PI - Math.PI / 2;
  const shown = cursor ?? (peak >= 0 ? peak : null);
  return <section ref={card} className="explore-card day-clock" aria-labelledby={heading} data-day-clock>
    <div className="charts-chart-head"><h3 id={heading}>Hours, last 7 days</h3>{silent.map(t => <span key={t} className="explore-silent" data-tint={localLogToolTints[t]}><i aria-hidden="true" />{localLogToolNames[t]}<Mark>Not available</Mark></span>)}</div>
    {failed && !view ? <p className="overview-error" role="alert">Hours: Not available</p> : !view ? <p className="overview-dim" role="status">Loading…</p> : told.length === 0 ? null : <div className="day-clock-field">
      <svg viewBox="-180 -180 360 360" role="group" tabIndex={0} aria-label="Tokens by hour of the day. Use the arrow keys." onKeyDown={keys} onBlur={() => { setCursor(null); tip.hide(); }} onMouseLeave={() => { setCursor(null); tip.hide(); }}>
        {[.5, 1].map(part => <circle key={part} r={R + LONG * part} className="day-clock-ring" />)}
        {hours.map(h => <g key={h.hour} data-faded={cursor !== null && cursor !== h.hour || undefined} data-clock-hour={h.hour}>
          {h.parts.map(part => { const [base, size] = moved[`${h.hour}:${part.tool}`] ?? [0, 0]; return size! > .2 ? <path key={part.tool} d={wedge(h.hour, base!, base! + size!)} className="explore-fill viz-dimmable" data-tint={localLogToolTints[part.tool]} data-dim={relates(focus, `tool:${part.tool}`, part.tool) ? undefined : ''} /> : null; })}
          <path d={wedge(h.hour, 0, LONG + 8)} className="day-clock-hit" onMouseMove={event => { setCursor(h.hour); tip.show(tipFor(h.hour), { x: event.clientX, y: event.clientY }); }} />
        </g>)}
        {[0, 6, 12, 18].map(hour => { const a = hour / 24 * 2 * Math.PI - Math.PI / 2; return <text key={hour} x={172 * Math.cos(a)} y={172 * Math.sin(a) + 4} textAnchor="middle" className="overview-axis">{String(hour).padStart(2, '0')}</text>; })}
        <line className="day-clock-hand" x1={(R - 12) * Math.cos(hand)} y1={(R - 12) * Math.sin(hand)} x2={(R + LONG) * Math.cos(hand)} y2={(R + LONG) * Math.sin(hand)} />
        {shown !== null && <g aria-hidden="true"><text className="day-clock-value" textAnchor="middle" y="4">{compactCount(sums[shown]!)}</text><text className="overview-axis" textAnchor="middle" y="24">{clock(shown)}</text></g>}
      </svg></div>}
    {view && told.length > 0 && <div className="sr-only"><table><caption>Tokens by hour of the day, last 7 days</caption><thead><tr><th scope="col">Hour</th>{told.map(t => <th key={t} scope="col">{localLogToolNames[t]}</th>)}</tr></thead><tbody>{hours.map(h => <tr key={h.hour}><th scope="row">{clock(h.hour)}</th>{h.parts.map(p => <td key={p.tool}>{exact.format(p.tokens)}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}
