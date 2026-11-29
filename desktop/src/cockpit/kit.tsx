import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { localLogToolTints, type LocalLogTool } from '../local-tools';
import { Mark } from '../detail-panel';
import { prefersReducedMotion } from '../viz';
import { at, type Cube, type Dimension, type Filter, type Slice } from './cube';
import type { Game } from './game';

export type Cockpit = { cube: Cube; filter: Filter; set: (patch: Partial<Filter>) => void; sel: Slice; but: (...without: Dimension[]) => Slice; game: Game; expanded: string | null; expand: (id: string | null) => void; touched: boolean; reset: () => void };
export const CockpitContext = createContext<Cockpit | null>(null);
export const useCockpit = () => useContext(CockpitContext)!;
// One formatter and one text for each date. A drag asks for hundreds of them.
const formats = new Map<string, Intl.DateTimeFormat>(), texts = new Map<string, string>();
export function dayText(date: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  const kind = Object.values(options).join(), key = `${date}${kind}${Object.keys(options).length}`;
  let text = texts.get(key);
  if (text === undefined) { let format = formats.get(kind); if (!format) formats.set(kind, format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })); text = format.format(at(date)); if (texts.size > 4000) texts.clear(); texts.set(key, text); }
  return text;
}
export const exact = new Intl.NumberFormat('en-US');
export const share = (part: bigint, whole: bigint) => whole > 0n ? Number(part * 1_000_000n / whole) / 1_000_000 : 0;
export const named = (key: string) => key.split(':').slice(2).join(':');
/** The colour of a model, or of its tool when the model has no slot. */
export const ink = (cube: Cube, key: string | null, tool: LocalLogTool | null) => { const slot = key === null ? undefined : cube.slots.get(key); return slot !== undefined ? { 'data-model-slot': slot } : key?.startsWith('model:') ? { 'data-model-slot': 'other' } : { 'data-tint': tool ? localLogToolTints[tool] : undefined }; };

/** The size of a box, so that a chart fills its cell exactly. */
export function useBox<T extends HTMLElement>() {
  const [node, ref] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!node) return;
    setSize({ w: node.clientWidth, h: node.clientHeight });
    const observer = new ResizeObserver(entries => { const r = entries[0]!.contentRect; setSize({ w: Math.round(r.width), h: Math.round(r.height) }); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [ref, size.w, size.h, node] as const;
}

export function Panel({ id, title, aside, mark, children, label }: { id: string; title: ReactNode; aside?: ReactNode; mark?: string | null | undefined; children: ReactNode; label?: string }) {
  const { expanded, expand } = useCockpit();
  const open = expanded === id;
  return <section className="ck-panel" style={{ '--area': id } as CSSProperties} data-cockpit-panel={id} data-expanded={open || undefined} aria-labelledby={`ck-${id}`}>
    <header><h3 id={`ck-${id}`} aria-label={label}>{title}</h3>{mark && <Mark>{mark}</Mark>}<div className="ck-aside">{aside}</div><button type="button" className="ck-expand" aria-pressed={open} aria-label={`${open ? 'Shrink' : 'Enlarge'} ${label ?? (typeof title === 'string' ? title : id)}`} onClick={() => expand(open ? null : id)}>{open ? '–' : '+'}</button></header>
    <div className="ck-body">{children}</div>
  </section>;
}
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (value: T) => void }) {
  return <div className="ck-tabs" role="group" aria-label={label}>{options.map(o => <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}>{o}</button>)}</div>;
}
/** A text that flashes when its value changes, so the eye finds what the last filter moved. */
export function Flash({ value, children }: { value: string; children: ReactNode }) {
  const last = useRef(value), [beat, setBeat] = useState(0);
  useEffect(() => { if (last.current !== value) { last.current = value; setBeat(b => b + 1); } }, [value]);
  return <span key={beat} className={beat > 0 ? 'ck-flash' : undefined}>{children}</span>;
}
/** Squares that fly out of a point. They carry no data, so they end by themselves. */
export function burst(node: Element, count = 46) {
  if (prefersReducedMotion()) return;
  const box = node.getBoundingClientRect(), layer = document.createElement('div');
  layer.className = 'ck-burst'; layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i'), a = Math.PI * 2 * i / count + Math.random() * .4, r = 70 + Math.random() * 190;
    bit.dataset.modelSlot = String(i % 8); bit.style.left = `${box.left + box.width / 2}px`; bit.style.top = `${box.top + box.height / 2}px`;
    layer.append(bit);
    bit.animate([{ transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r + 60}px) rotate(${Math.random() * 540 - 270}deg)`, opacity: 0 }], { duration: 700 + Math.random() * 600, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 1400);
}
