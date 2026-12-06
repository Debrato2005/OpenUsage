import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocalUsageView } from '../contracts';
import type { LocalLogTool } from '../local-tools';
import { TipRow, TipTitle, useTooltip } from '../viz';
import { addDays, at, span } from './facts';

const exact = new Intl.NumberFormat('en-US');
const text = (date: string, options: Intl.DateTimeFormatOptions) => new Date(at(date)).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });

/** The whole year in one strip. Drag selects days, and the window moves and resizes. */
export function YearStrip({ year, tool, from, to, onRange, onDrag, onReset }: { year: LocalUsageView; tool: LocalLogTool | null; from: string; to: string; onRange: (from: string, to: string) => void; onDrag: (active: boolean) => void; onReset: () => void }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [[w, h], setBox] = useState([0, 0]);
  const [ease, setEase] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null), tip = useTooltip(), drag = useRef<{ kind: 'new' | 'move' | 'from' | 'to'; start: number; a: number; b: number } | null>(null), frame = useRef(0), pending = useRef<[number, number] | null>(null);
  useEffect(() => { if (!host) return; const measure = () => setBox([host.clientWidth, host.clientHeight]); measure(); const o = new ResizeObserver(measure); o.observe(host); return () => o.disconnect(); }, [host]);
  const n = Math.min(400, Math.max(1, span(year.startDate, year.endDate))), x = (i: number) => i / n * w, clamp = (i: number) => Math.max(0, Math.min(n - 1, i)), a = clamp(span(year.startDate, from) - 1), b = clamp(span(year.startDate, to) - 1);
  const totals = useMemo(() => { const out = new Map<string, bigint>(); for (const row of year.buckets) if (!tool || row.tool === tool) out.set(row.startDate, (out.get(row.startDate) ?? 0n) + BigInt(row.totalTokens)); return out; }, [year, tool]);
  const months = useMemo(() => Array.from({ length: n }, (_, i) => [i, addDays(year.startDate, i)] as const).filter(([i, d]) => d.endsWith('-01') && i < n - 12).map(([i, d]) => [i, text(d, { month: 'short' })] as const), [year.startDate, n]);
  const [theme, setTheme] = useState(0);
  useEffect(() => { const again = () => setTheme(t => t + 1), o = new MutationObserver(again), scheme = matchMedia('(prefers-color-scheme: dark)'); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); scheme.addEventListener('change', again); return () => { o.disconnect(); scheme.removeEventListener('change', again); }; }, []);
  useEffect(() => {
    const node = canvas.current;
    if (!node || !w || !h) return;
    const ratio = window.devicePixelRatio || 1, g = node.getContext('2d')!, style = getComputedStyle(node), on = style.getPropertyValue('--text-strong').trim(), off = style.getPropertyValue('--control-border').trim(), plot = h - 15;
    node.width = Math.round(w * ratio); node.height = Math.round(h * ratio); g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    const max = [...totals.values()].reduce((m, v) => v > m ? v : m, 1n), width = Math.max(1, w / n - (w / n > 3 ? 1 : .25));
    for (const [date, tokens] of totals) { const i = span(year.startDate, date) - 1; if (i < 0 || i >= n || tokens === 0n) continue; const height = Math.max(1, Math.sqrt(Number(tokens * 10_000n / max) / 10_000) * (plot - 3)), inside = i >= a && i <= b; g.globalAlpha = inside ? .92 : .5; g.fillStyle = inside ? on : off; g.fillRect(x(i), plot - height, width, height); }
  }, [totals, a, b, w, h, n, theme]);
  const range = (i: number, j: number) => onRange(addDays(year.startDate, clamp(Math.min(i, j))), addDays(year.startDate, clamp(Math.max(i, j))));
  const latest = useRef(range); latest.current = range;
  // Pointer moves join to one change for each frame.
  const later = (i: number, j: number) => { pending.current = [i, j]; if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; const p = pending.current; pending.current = null; if (p) latest.current(...p); }); };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const px = (e: React.PointerEvent | React.MouseEvent) => e.clientX - e.currentTarget.getBoundingClientRect().left, index = (p: number) => clamp(Math.floor(p / Math.max(1, w) * n));
  const keys = (e: React.KeyboardEvent) => { const step = e.ctrlKey ? 7 : 1, dir = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0; if (!dir) return; e.preventDefault(); if (e.shiftKey) range(a, Math.max(a, b + dir)); else { const move = Math.max(-a, Math.min(n - 1 - b, dir)); range(a + move, b + move); } };
  const end = () => { if (drag.current) { drag.current = null; setEase(true); onDrag(false); } };
  return <div className="year-strip"><div className="year-strip-field" ref={setHost} role="slider" tabIndex={0} aria-label="Selected days" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={b} aria-valuetext={`${from} to ${to}`} data-year-strip={`${from}:${to}`} data-ease={ease || undefined} onKeyDown={keys} onDoubleClick={onReset}
    onPointerDown={e => { if (e.button !== 0) return; const p = px(e), i = index(p), near = (v: number) => Math.abs(v - p) < 8; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { kind: near(x(a)) ? 'from' : near(x(b + 1)) ? 'to' : i > a && i < b && b - a < n - 1 ? 'move' : 'new', start: i, a, b }; setEase(false); onDrag(true); tip.hide(); if (drag.current.kind === 'new') range(i, i); }}
    onPointerMove={e => { const i = index(px(e)), d = drag.current; if (!d) { const date = addDays(year.startDate, i); tip.show(<><TipTitle>{text(date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</TipTitle><TipRow name="Tokens" value={totals.has(date) ? exact.format(totals.get(date)!) : 'No saved usage'} /></>, { x: e.clientX, y: e.clientY }); return; } if (d.kind === 'new') later(d.start, i); else if (d.kind === 'from') later(Math.min(i, d.b), d.b); else if (d.kind === 'to') later(d.a, Math.max(i, d.a)); else { const move = Math.max(-d.a, Math.min(n - 1 - d.b, i - d.start)); later(d.a + move, d.b + move); } }}
    onPointerUp={end} onPointerCancel={end} onPointerLeave={() => { if (!drag.current) tip.hide(); }}>
    <canvas ref={canvas} aria-hidden="true" />{months.filter((_, k) => k % Math.ceil(months.length * 28 / Math.max(1, w)) === 0).map(([i, name]) => <span key={i} className="year-strip-month" style={{ left: x(i) }} aria-hidden="true">{name}</span>)}<span className="year-strip-window" style={{ transform: `translateX(${x(a)}px)`, width: Math.max(5, x(b + 1) - x(a)) }}><i /><i /></span></div></div>;
}
