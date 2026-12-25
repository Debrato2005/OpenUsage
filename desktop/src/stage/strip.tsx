import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocalUsageView } from '../contracts';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { PlayKey } from '../machine/parts';
import { dayName, exact, monthDay, monthName } from '../usage-format';
import { TipRow, TipTitle, useTooltip } from '../viz';
import { addDays, span } from './facts';
import { bests } from './records';

type Props = {
  /** Null while there is no saved year. */ year: LocalUsageView | null; tool: LocalLogTool | null; from: string; to: string; /** The day that a replay has reached. */ cut: string | null; playing: boolean;
  onRange: (from: string, to: string) => void; onDrag: (active: boolean) => void; onReplay: () => void;
};

/** The key that replays, and the whole year in one slot. Two faders set the first and the last day, and the window between them moves. */
export function YearStrip({ year, tool, from, to, cut, playing, onRange, onDrag, onReplay }: Props) {
  return <div className="year-strip"><PlayKey on={playing} label="Replay" stop="Stop replay" onClick={onReplay} />{year?.dated && from ? <Slot year={year} tool={tool} from={from} to={to} cut={cut} onRange={onRange} onDrag={onDrag} /> : <div className="year-slot" />}</div>;
}

function Slot({ year, tool, from, to, cut, onRange, onDrag }: Omit<Props, 'year' | 'playing' | 'onReplay'> & { year: LocalUsageView }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [[w, h], setBox] = useState([0, 0]);
  const [ease, setEase] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null), tip = useTooltip(), drag = useRef<{ kind: 'window' | 'first' | 'last'; day: number; a: number; b: number } | null>(null), frame = useRef(0), pending = useRef<[number, number] | null>(null);
  useEffect(() => { if (!host) return; const measure = () => setBox([host.clientWidth, host.clientHeight]); measure(); const o = new ResizeObserver(measure); o.observe(host); return () => o.disconnect(); }, [host]);
  const n = Math.min(400, Math.max(1, span(year.startDate, year.endDate))), pad = w < 480 ? 12 : 16, wide = Math.max(0, w - pad * 2) / n, x = (i: number) => pad + i * wide, clamp = (i: number) => Math.max(0, Math.min(n - 1, i)), a = clamp(span(year.startDate, from) - 1), b = clamp(span(year.startDate, to) - 1);
  const days = useMemo(() => { const out = new Map<string, Map<LocalLogTool, bigint>>(); for (const row of year.buckets) if (!tool || row.tool === tool) { const own = out.get(row.startDate) ?? new Map<LocalLogTool, bigint>(); own.set(row.tool, (own.get(row.tool) ?? 0n) + BigInt(row.totalTokens)); out.set(row.startDate, own); } return out; }, [year, tool]);
  const totals = useMemo(() => new Map([...days].map(([date, own]) => [date, [...own.values()].reduce((s, v) => s + v, 0n)])), [days]);
  const best = useMemo(() => bests(totals, year.startDate, year.endDate), [totals, year]);
  const months = useMemo(() => Array.from({ length: n }, (_, i) => [i, addDays(year.startDate, i)] as const).filter(([, date]) => date.endsWith('-01')).map(([i, date]) => [i, monthName(date)] as const), [year.startDate, n]);
  const stop = cut ? clamp(span(year.startDate, cut) - 1) : n;
  useEffect(() => {
    const node = canvas.current;
    if (!node || !w || !h) return;
    const ratio = window.devicePixelRatio || 1, g = node.getContext('2d')!, style = getComputedStyle(document.documentElement), max = [...totals.values()].reduce((m, v) => v > m ? v : m, 1n), room = h - 9, bar = Math.max(.8, wide - .7);
    node.width = Math.round(w * ratio); node.height = Math.round(h * ratio); g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    for (const [date, own] of days) {
      const i = span(year.startDate, date) - 1; if (i < 0 || i >= n) continue;
      g.globalAlpha = i >= a && i <= b && i <= stop ? 1 : .42; let y = h - 4;
      for (const id of allTools) { const v = own.get(id) ?? 0n; if (v === 0n) continue; const high = Math.max(.8, Number(v * 10_000n / max) / 10_000 * room); g.fillStyle = style.getPropertyValue(`--lit-${localLogToolTints[id]}`); g.fillRect(x(i), y - high, bar, high); y -= high; }
    }
  }, [days, totals, a, b, stop, w, h, n]);
  const range = (i: number, j: number) => onRange(addDays(year.startDate, clamp(i)), addDays(year.startDate, clamp(j)));
  const latest = useRef(range); latest.current = range;
  // Pointer moves join to one change for each frame.
  const later = (i: number, j: number) => { pending.current = [i, j]; if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; const p = pending.current; pending.current = null; if (p) latest.current(...p); }); };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const dayAt = (clientX: number) => clamp(Math.floor((clientX - host!.getBoundingClientRect().left - pad) / Math.max(.01, wide)));
  const end = () => { if (drag.current) { drag.current = null; setEase(true); onDrag(false); } };
  const down = (event: React.PointerEvent) => {
    if (event.button !== 0 || !host) return;
    const own = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-fader], .year-window') : null, day = dayAt(event.clientX), long = b - a;
    host.setPointerCapture(event.pointerId); setEase(false); onDrag(true); tip.hide();
    if (own?.dataset.fader) { event.preventDefault(); own.focus({ preventScroll: true }); drag.current = { kind: own.dataset.fader as 'first' | 'last', day, a, b }; return; }
    // A press beside the window brings its middle to the hand.
    const first = own ? a : Math.max(0, Math.min(n - 1 - long, day - Math.round(long / 2)));
    drag.current = { kind: 'window', day, a: first, b: first + long };
    if (first !== a) range(first, first + long);
  };
  const move = (event: React.PointerEvent) => {
    const d = drag.current, day = dayAt(event.clientX);
    if (!d) {
      if (event.target instanceof Element && event.target.closest('[data-fader]')) { tip.hide(); return; }
      const date = addDays(year.startDate, day), own = days.get(date);
      tip.show(<><TipTitle>{dayName(date)}</TipTitle>{own ? <>{allTools.filter(id => (own.get(id) ?? 0n) > 0n).map(id => <TipRow key={id} tint={localLogToolTints[id]} name={localLogToolNames[id]} value={exact.format(own.get(id)!)} />)}{own.size > 1 && <TipRow strong name="Tokens" value={exact.format(totals.get(date)!)} />}</> : <TipRow name="Tokens" value="No saved usage" />}</>, { x: event.clientX, y: event.clientY });
      return;
    }
    const by = day - d.day, long = d.b - d.a;
    if (d.kind === 'first') later(Math.max(0, Math.min(d.b, d.a + by)), d.b);
    else if (d.kind === 'last') later(d.a, Math.min(n - 1, Math.max(d.a, d.b + by)));
    else { const first = Math.max(0, Math.min(n - 1 - long, d.a + by)); later(first, first + long); }
  };
  const fader = (kind: 'first' | 'last', name: string, day: number) => <span className="year-fader" data-fader={kind} role="slider" tabIndex={0} aria-label={name} aria-valuemin={kind === 'first' ? 0 : a} aria-valuemax={kind === 'first' ? b : n - 1} aria-valuenow={day} aria-valuetext={monthDay(addDays(year.startDate, day))} style={{ transform: `translateX(${kind === 'first' ? x(a) : x(b + 1)}px)` }}
    onKeyDown={event => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7, Home: -n, End: n }[event.key];
      if (!by || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (kind === 'first') range(Math.max(0, Math.min(b, a + by)), b); else range(a, Math.min(n - 1, Math.max(a, b + by)));
    }} />;
  // Flags that would lie on each other stand side by side.
  let clear = -Infinity;
  const flags = best.map(item => ({ item, x: x(span(year.startDate, item.name === 'Longest streak' ? item.to : item.from) - .5) })).sort((p, q) => p.x - q.x).map(({ item, x: want }) => { const put = Math.max(want, clear + 16); clear = put; return { item, x: put }; });
  return <div className="year-track">
    {w > 0 && flags.length > 0 && <div className="year-flags" role="group" aria-label="Records">{flags.map(({ item, x: left }) => { const when = item.from === item.to ? monthDay(item.from) : `${monthDay(item.from)} to ${monthDay(item.to)}`; return <button key={item.name} type="button" style={{ left: Math.min(left, w - 8) }} aria-label={`${item.name}, ${when}`} onClick={() => { tip.hide(); onRange(item.from, item.to); }} onMouseMove={event => tip.show(<><TipTitle>{item.name}</TipTitle><TipRow name={when} value={exact.format(item.tokens)} /></>, { x: event.clientX, y: event.clientY })} onMouseLeave={() => tip.hide()} />; })}</div>}
    <div className="year-slot" ref={setHost} role="group" aria-label="Selected days" data-year-strip={`${from}:${to}`} data-ease={ease || undefined} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={() => { if (!drag.current) tip.hide(); }}>
      <canvas ref={canvas} aria-hidden="true" />
      {w > 0 && <><span className="year-window" style={{ transform: `translateX(${x(a)}px)`, width: Math.max(2, x(b + 1) - x(a)) }} />{fader('first', 'First day', a)}{fader('last', 'Last day', b)}{cut && <span className="year-head" style={{ transform: `translateX(${x(stop + 1)}px)` }} />}</>}
    </div>
    <div className="year-months" aria-hidden="true">{w > 0 && months.filter(([i], k) => i < n - 10 && k % Math.ceil(months.length * 30 / w) === 0).map(([i, name]) => <span key={i} style={{ left: x(Math.min(n, i + 15)) }}>{name}</span>)}</div>
  </div>;
}
