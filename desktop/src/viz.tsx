import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from './components/ui/button';
import './viz.css';

// The interaction kit: one tooltip layer, one shared highlight, counting numbers and hatch patterns.
// A tooltip repeats a value that the page also gives in a detail panel, a name or a screen-reader table.

type At = { x: number; y: number } | DOMRect;
type Tooltip = { show: (content: ReactNode, at: At) => void; hide: () => void };
const TooltipContext = createContext<Tooltip>({ show: () => {}, hide: () => {} });

export function TooltipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ content: ReactNode; at: At } | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const api = useMemo<Tooltip>(() => ({ show: (content, at) => setTip({ content, at }), hide: () => setTip(null) }), []);
  // Places the layer 12 px from the pointer or the mark, and flips it at the viewport edges.
  useLayoutEffect(() => {
    const node = layer.current;
    if (!node || !tip) return;
    const gap = 12, box = node.getBoundingClientRect();
    const rect = 'width' in tip.at ? tip.at : null;
    const x = rect ? rect.left + rect.width / 2 : (tip.at as { x: number }).x;
    const top = rect ? rect.top : (tip.at as { y: number }).y, bottom = rect ? rect.bottom : top;
    let left = rect ? x - box.width / 2 : x + gap;
    if (left + box.width > innerWidth - 8) left = rect ? innerWidth - 8 - box.width : x - gap - box.width;
    left = Math.max(8, left);
    let y = rect ? top - gap - box.height : top + gap;
    if (rect ? y < 8 : y + box.height > innerHeight - 8) y = rect ? bottom + gap : top - gap - box.height;
    node.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(8, y))}px)`;
  }, [tip]);
  return <TooltipContext.Provider value={api}>{children}
    <div ref={layer} className="viz-tooltip" aria-hidden="true" hidden={!tip} data-viz-tooltip>{tip?.content}</div>
  </TooltipContext.Provider>;
}
export function useTooltip() { return useContext(TooltipContext); }

/** One tooltip row: a tool swatch, a name and an exact value. */
export function TipRow({ tint, name, value, strong = false }: { tint?: number | undefined; name: ReactNode; value: ReactNode; strong?: boolean }) {
  return <div className="viz-tip-row" data-strong={strong || undefined}>{tint === undefined ? <span className="viz-tip-gap" /> : <i data-tint={tint} />}<span>{name}</span><b>{value}</b></div>;
}
export function TipTitle({ children }: { children: ReactNode }) { return <div className="viz-tip-title">{children}</div>; }

// Hover lights an entity for a moment. A pin keeps it, so the whole page follows one entity.
type Highlight = { focus: string | null; pin: string | null; setFocus: (key: string | null) => void; setPin: (key: string | null) => void };
const HighlightContext = createContext<Highlight>({ focus: null, pin: null, setFocus: () => {}, setPin: () => {} });
export function HighlightProvider({ children }: { children: ReactNode }) {
  const [hover, setFocus] = useState<string | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const value = useMemo(() => ({ focus: hover ?? pin, pin, setFocus, setPin }), [hover, pin]);
  return <HighlightContext.Provider value={value}>{children}</HighlightContext.Provider>;
}
export function useHighlight() { return useContext(HighlightContext); }
/** Pins an entity, or lets it go when it is already pinned. */
export function usePin() {
  const { pin, setPin, setFocus } = useHighlight();
  return { pin, toggle: (key: string) => { setFocus(null); setPin(pin === key ? null : key); } };
}

// A key is a kind and then its place, such as tool:claude, model:claude:<name> or account:codex:<id>.
// These kinds cut across tools. They compare only with marks of the same kind.
const crossing = ['weekday', 'type', 'unit', 'hour'];
/** True when a mark belongs to the entity in focus, or when the data cannot tell them apart. */
export function relates(focus: string | null, key: string, tool: string | null | undefined) {
  if (focus === null || focus === key) return true;
  const [kind, owner] = focus.split(':'), own = key.split(':')[0];
  if (crossing.includes(kind!)) return own !== kind;
  // Other holds what has no name of its own, so a named model or project is never in it.
  if (key.startsWith('unit:other:') && kind !== 'tool') return false;
  if (kind === 'account' && own === 'window') return key.startsWith(`window${focus.slice(7)}:`);
  if (kind === 'window' && own === 'account') return focus.startsWith(`window${key.slice(7)}:`);
  return own !== kind && (!tool || tool === owner) || (kind === 'tool' && tool === owner);
}
export function matches(focus: string | null, key: string) {
  const [kind, owner] = key.split(':');
  return relates(focus, key, crossing.includes(kind!) ? null : owner);
}
/** The data-dim attribute for a mark with this key. */
export function useDim(key: string) {
  const { focus } = useHighlight();
  return matches(focus, key) ? undefined : '';
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Counts from the previous value to the new one in 450 ms. The final render is the exact value. */
export function CountUp({ value, format }: { value: bigint | null; format: (value: bigint) => ReactNode }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (value === null || start === null || start === value || prefersReducedMotion()) { setShown(value); return; }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - began) / 450);
      const eased = 1 - (1 - t) ** 3;
      // Number only steps the frame. Each frame and the last one come from BigInt arithmetic.
      setShown(t >= 1 ? value : start + (value - start) * BigInt(Math.round(eased * 1000)) / 1000n);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); setShown(value); };
  }, [value]);
  if (value === null) return <bdi>Not available</bdi>;
  return <>{format(prefersReducedMotion() ? value : shown ?? value)}</>;
}

/** Moves rows of [position, size, position, size, …] to their new values. A new row grows from its middle. */
export function useTween(target: Record<string, number[]>, ms = 520) {
  const rest = (row: number[]) => row.map((value, index) => index % 2 ? 0 : value + (row[index + 1] ?? 0) / 2);
  const shown = useRef<Record<string, number[]>>({});
  const [, render] = useState(0);
  const key = JSON.stringify(target);
  useLayoutEffect(() => {
    const from = Object.fromEntries(Object.entries(target).map(([id, row]) => [id, shown.current[id] ?? rest(row)]));
    const still = prefersReducedMotion();
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = still ? 1 : Math.min(1, Math.max(0, (now - began) / ms)), eased = 1 - (1 - t) ** 3;
      shown.current = t >= 1 ? target : Object.fromEntries(Object.entries(target).map(([id, row]) => [id, row.map((value, index) => from[id]![index]! + (value - from[id]![index]!) * eased)]));
      render(count => count + 1);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step(began);
    return () => cancelAnimationFrame(frame);
  }, [key]);
  return shown.current;
}

/** True once the node comes near the viewport. Charts with many requests wait for it. */
export function useInView<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setSeen(true); }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

/** A colour step inside one tool. Colour still means tool, and the step tells its models apart. */
export const step = (index: number) => index === 0 ? undefined : String(Math.min(2, index));

// A safe SVG id from useId, which can hold characters that url(#…) does not accept.
export const svgId = (id: string) => `viz${id.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const hatch = (id: string, slot: number) => `url(#${id}-hatch-${slot})`;
/** A 45° hatch in each tint slot. The pattern takes its colour from its own data-tint. */
export function ChartPatterns({ id }: { id: string }) {
  return <defs>{[0, 1, 2, 3, 4, 5].map(slot => <pattern key={slot} id={`${id}-hatch-${slot}`} data-tint={slot} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="5" height="5" className="viz-hatch-ground" /><line x1="0" y1="0" x2="0" y2="5" className="viz-hatch-line" />
  </pattern>)}</defs>;
}

/** Folio segmented control. Tests rely on role group, an accessible name and aria-pressed buttons. */
export function Segmented<T extends string | number>({ label, value, options, onChange, ...rest }: { label: string; value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (value: T) => void } & Record<`data-${string}`, string | undefined>) {
  return <div className="viz-segmented" role="group" aria-label={label} {...rest}>
    {options.map(([option, name]) => <Button key={String(option)} variant="ghost" aria-pressed={value === option} onClick={() => onChange(option)}>{name}</Button>)}
  </div>;
}

/** A share with one decimal, rounded from exact integers. A part above zero never shows as 0.0%. */
export function percentText(part: bigint, total: bigint) {
  if (total <= 0n) return 'Not available';
  const tenths = (part * 2000n + total) / (2n * total);
  if (tenths === 0n && part > 0n) return '<0.1%';
  return `${tenths / 10n}.${tenths % 10n}%`;
}
