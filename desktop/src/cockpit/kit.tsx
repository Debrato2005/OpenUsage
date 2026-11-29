import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { localLogToolTints, type LocalLogTool } from '../local-tools';
import { Mark } from '../detail-panel';
import { at, type Cube, type Dimension, type Filter, type Slice } from './cube';
import type { Records } from './records';

export type Cockpit = { cube: Cube; filter: Filter; set: (patch: Partial<Filter>) => void; sel: Slice; but: (...without: Dimension[]) => Slice; records: Records; touched: boolean; reset: () => void };
export const CockpitContext = createContext<Cockpit | null>(null);
export const useCockpit = () => useContext(CockpitContext)!;
// One formatter and one text for each date. A drag asks for hundreds of them.
const formats = new Map<string, Intl.DateTimeFormat>(), texts = new Map<string, string>();
export function dayText(date: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  const kind = JSON.stringify(options), key = date + kind;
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
  return [ref, size.w, size.h] as const;
}

export function Card({ id, title, mark, aside, children }: { id: string; title: string; mark?: string | null | undefined; aside?: ReactNode; children: ReactNode }) {
  return <section className="st-card" data-cockpit-panel={id} aria-labelledby={`ck-${id}`}><header><h3 id={`ck-${id}`}>{title}</h3>{mark && <Mark>{mark}</Mark>}{aside}</header>{children}</section>;
}
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (value: T) => void }) {
  return <div className="st-tabs" role="group" aria-label={label}>{options.map(o => <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}>{o}</button>)}</div>;
}
