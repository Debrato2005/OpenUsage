import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { Frame, Lcd } from '../machine/parts';
import { Segmented, Tall, useHighlight, usePin, useTooltip } from '../viz';
import { oneScreen } from './bar';
import { Field, type Area, type Rgb } from './field';
import { lit, type Hit, type Label, type Layout } from './scenes';

const names: Record<string, string> = { 'unlit-high': '--unlit-high', 'unlit-low': '--unlit-low', gap: '--unlit-gap', shine: '--shine', tick: '--tick', other: '--lit-other', usual: '--lit-usual', peak: '--lit-peak', low: '--lit-low', warn: '--lit-warn', strong: '--text-strong', line: '--line', edge: '--control-border' };
const steps = ['', '-high', '-low', '-mid'];
/** The canvas takes its colours from the names of the theme, so the theme has one home. */
function resolver() {
  const style = getComputedStyle(document.documentElement);
  return (ink: string): Rgb => {
    const [slot, step] = ink.split(':'), hex = style.getPropertyValue(names[ink] ?? `--lit-${slot}${steps[Number(step ?? 0)] ?? ''}`).trim();
    const value = parseInt(hex.slice(1), 16);
    return Number.isNaN(value) ? [233, 226, 211] : [value >> 16 & 255, value >> 8 & 255, value & 255];
  };
}
const inside = (area: Area, x: number, y: number) => {
  if (!('cx' in area)) return x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
  const r = Math.hypot(x - area.cx, y - area.cy);
  if (r < area.r0 || r > area.r1) return false;
  const full = Math.PI * 2, a = Math.atan2(y - area.cy, x - area.cx) - (area.twist ?? 0) * Math.log(r / area.r0);
  return ((a - area.a0) % full + full) % full < area.a1 - area.a0;
};

type Props = {
  /** Null when a panel inside has a board of its own. */ id: string | null; option: string; /** Builds the picture for the size of the board. */ make: ((w: number, h: number) => Layout) | null; hidden: boolean;
  /** True while a hand or a replay moves the numbers, so nothing waits or flies. */ flow?: boolean;
  options?: readonly (readonly [string, ReactNode])[]; onOption?: (value: string) => void; /** More switches beside the picture names. */ extra?: ReactNode;
  head?: ReactNode; legend?: (layout: Layout | null) => ReactNode; /** What the display says while a chart or a table fills the frame. */ note?: ReactNode; /** A picture without the metal frame, for a panel that has its own. */ bare?: boolean; /** The height on a phone. */ room?: 'mid' | 'tall' | undefined;
  /** A panel under the board, in the same frame. */ below?: ReactNode; children?: ReactNode; handle?: MutableRefObject<Field | null>; onDrawn?: () => void;
};

/** One board of keys in its frame, with the display and the switches under it. */
export function Stage({ id, option, make, hidden, flow = false, options = [], onOption, extra, head, legend, note, bare = false, room, below, children, handle, onDrawn }: Props) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), dark = useRef<HTMLDivElement>(null), field = useRef<Field | null>(null);
  // On a phone each view has a height of its own. A view that was open before keeps its known size, so its picture is made once.
  const view = `${id}:${option}`, place = `${view}:${window.innerWidth}:${window.innerHeight}`, sizes = useRef(new Map<string, [number, number]>()), stale = useRef(false);
  const [seenBox, setSeenBox] = useState<{ view: string; box: [number, number] }>({ view: '', box: [0, 0] }), box = seenBox.view === view ? seenBox.box : sizes.current.get(place) ?? seenBox.box;
  const used = useRef({ view, place, box }); used.current = { view, place, box };
  const measure = useRef(() => {
    const w = host.current?.clientWidth ?? 0, h = host.current?.clientHeight ?? 0, { view, place, box } = used.current;
    if (w <= 0 || h <= 0) return false;
    const other = box[0] !== w || box[1] !== h, next: [number, number] = other ? [w, h] : box;
    sizes.current.set(place, next);
    if (other) setSeenBox({ view, box: next });
    return other;
  });
  const [over, setOver] = useState<Hit | null>(null);
  const { focus, pin, setFocus } = useHighlight();
  const { toggle } = usePin();
  const tip = useTooltip();
  const layout = useMemo(() => box[0] <= 0 || box[1] <= 0 || !make || hidden ? null : make(box[0], box[1]), [make, box, hidden]);
  // A chart may fill the stage only while the window, and not the chart, sets the height of the stage.
  const [fits, setFits] = useState(() => matchMedia(oneScreen).matches);
  useEffect(() => { const media = matchMedia(oneScreen), change = () => setFits(media.matches); change(); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  const tall = fits && box[1] > 0 ? box[1] - (bare ? 38 : 28) : null;
  useLayoutEffect(() => {
    const node = host.current!, engine = new Field(canvas.current!, resolver(), dark.current);
    field.current = engine; if (handle) handle.current = engine;
    const observer = new ResizeObserver(() => measure.current()); observer.observe(node);
    return () => { observer.disconnect(); engine.destroy(); field.current = null; if (handle) handle.current = null; };
  }, []);
  useLayoutEffect(() => { stale.current = !hidden && !sizes.current.has(place) && measure.current(); }, [place, hidden]);
  // A known size may be old, for example when a message came above the board.
  useEffect(() => { measure.current(); }, [place, hidden]);
  const shown = useRef('');
  useLayoutEffect(() => {
    // The new size makes another picture before anything is painted.
    if (stale.current && layout) { stale.current = false; return; }
    stale.current = false;
    if (layout) field.current?.size(box[0], box[1]);
    const key = `${id}:${option}:${hidden}:${layout?.sort ?? ''}`, changed = shown.current !== key;
    field.current?.show(layout ?? { targets: [], lines: [], bed: [] }, changed ? 'view' : flow ? 'flow' : 'same');
    if (layout) shown.current = key;
    leave();
  }, [layout]);
  const drawn = !!layout && layout.targets.length > 0;
  useEffect(() => { if (layout && !layout.waits) onDrawn?.(); }, [drawn, !layout?.waits]);
  useEffect(() => { field.current?.light(id === 'left' || id === 'waiting' ? null : lit(focus)); }, [id, focus]);
  const now = useRef<Hit | null>(null);
  function leave() { if (!now.current) return; now.current = null; setOver(null); field.current?.point(null); tip.hide(); if (host.current) host.current.style.cursor = ''; }
  /** The part under the pointer, or the nearest key that has one. */
  const find = (x: number, y: number) => {
    if (!layout) return null;
    for (let i = layout.hits.length - 1; i >= 0; i--) { const { area } = layout.hits[i]!; if (area && inside(area, x, y)) return layout.hits[i]!; }
    let best: Hit | null = null, least = Infinity;
    for (const t of layout.targets) if (t && t.hit !== undefined) { const wide = t.w ?? t.s, dx = Math.max(0, Math.abs(x - (t.x - t.s / 2 + wide / 2)) - wide / 2), d = Math.hypot(dx, t.y - y); if (d < Math.max(9, t.s * .75) && d < least) { least = d; best = layout.hits[t.hit] ?? null; } }
    return best;
  };
  const spot = (event: { clientX: number; clientY: number }) => { const rect = canvas.current!.getBoundingClientRect(); return [event.clientX - rect.left, event.clientY - rect.top] as const; };
  const onButton = (target: EventTarget | null) => target instanceof Element && (!!target.closest('button:not([data-look="cover"]), input, select, a') || !!target.closest('.stage-panel, .stage-side'));
  const move = (event: React.MouseEvent) => {
    const hit = !layout || onButton(event.target) ? null : find(...spot(event));
    if (!hit) { leave(); return; }
    if (hit !== now.current) { now.current = hit; setOver(hit); field.current?.point(hit.quiet ? null : hit.area ?? null); if (host.current) host.current.style.cursor = hit.run ? 'pointer' : ''; }
    tip.show(typeof hit.tip === 'function' ? hit.tip() : hit.tip, { x: event.clientX, y: event.clientY });
  };
  const press = (event: React.PointerEvent) => { if (layout && event.button === 0 && !onButton(event.target)) field.current?.push(...spot(event)); };
  const click = (event: React.MouseEvent) => { if (!layout || event.target instanceof Element && event.target.closest('button') || onButton(event.target)) return; const hit = find(...spot(event)); leave(); hit?.run?.(); };
  const label = (l: Label) => {
    const run = l.run ?? (l.pin ? () => toggle(l.pin!) : undefined), shared = { className: 'stage-label', 'data-look': l.look, 'data-low': l.low || undefined, 'data-stage-label': l.id, 'data-exact-value': l.exact,
      style: { transform: `translate(${Math.round(l.x)}px, ${Math.round(l.y)}px) translate(${-(l.ax ?? 0) * 100}%, ${-(l.ay ?? 0) * 100}%)`, maxWidth: l.look === 'cover' ? undefined : l.width, width: l.look === 'cover' ? l.width : undefined, height: l.height } };
    const hover = l.focus ? { onMouseEnter: () => setFocus(l.focus!), onMouseLeave: () => setFocus(null), onFocus: () => setFocus(l.focus!), onBlur: () => setFocus(null) } : {};
    const node = typeof l.node === 'function' ? l.node(over) : l.node;
    return run ? <button key={l.id} type="button" {...shared} {...hover} aria-label={l.name} aria-haspopup={l.run ? 'dialog' : undefined} aria-pressed={l.pin && !l.run ? pin === l.pin : undefined} onClick={() => { setFocus(null); tip.hide(); run(); }}>{node}</button>
      : <div key={l.id} {...shared} {...hover} aria-hidden={l.look === 'axis' || undefined}>{node}</div>;
  };
  const seen = layout && !layout.waits, rim = layout?.legend ?? legend?.(layout);
  const picture = <>
    <div className="stage-bed" ref={dark} aria-hidden="true" />
    <canvas ref={canvas} role="img" aria-label={seen ? layout.summary || 'Not available' : undefined} aria-hidden={seen ? undefined : true} />
    {layout && <div className="stage-labels" key={`${id}:${option}`} data-still={flow || undefined}>{layout.labels.map(label)}</div>}
    {seen && layout.rows.length > 0 && <div className="sr-only"><table><caption>{layout.summary}</caption><thead><tr>{layout.head.map((n, i) => <th key={i} scope="col">{n}</th>)}</tr></thead><tbody>{layout.rows.map(([n, v], i) => <tr key={i}><th scope="row">{n}</th><td>{v}</td></tr>)}</tbody></table></div>}
  </>;
  const inner = <Tall.Provider value={tall}>{children}</Tall.Provider>;
  const caption = layout?.waits ? layout.caption && <div className="stage-caption" role="status"><Lcd>{layout.caption}</Lcd></div> : seen && (layout.caption || layout.unit) ? <div className="stage-caption">{layout.caption && <Lcd>{layout.caption}</Lcd>}{layout.unit && <span className="stage-unit">{layout.unit}</span>}</div> : hidden && note ? <div className="stage-caption"><Lcd>{note}</Lcd></div> : null;
  const switches = <>{layout?.extra}{extra}{options.length > 1 && <Segmented label="Show as" value={option} options={options} onChange={value => onOption?.(value)} />}</>;
  const shell = { 'data-stage': id ?? undefined, 'data-stage-option': option, 'data-stage-squares': layout?.targets.filter(Boolean).length ?? 0, 'data-flat': hidden || undefined, 'data-room': room, style: { '--tall': `${tall ?? 420}px`, '--need': `${Math.ceil(layout?.need ?? 0)}px` } as CSSProperties };
  const pointer = { onMouseMove: move, onMouseLeave: leave, onPointerDown: press, onClick: click };
  const size = layout?.need ? { minHeight: `${Math.ceil(layout.need)}px` } : undefined;
  if (bare) return <div className="stage stage-bare" {...shell}><div className="stage-host" ref={host} style={size} {...pointer}>{picture}</div>{caption}{inner}</div>;
  return <div className="stage" {...shell}>
    {head}
    <Frame rim={rim}><div className="stage-scroll" data-below={below ? '' : undefined}><div className="stage-host" ref={host} style={size} {...pointer}>{picture}</div>{layout?.side && <div className="stage-side" data-kind={layout.side.kind} data-at={layout.side.at} style={{ '--side': `${layout.side.width ?? 0}px` } as CSSProperties}>{layout.side.node}</div>}{below}{inner}</div></Frame>
    <div className="stage-readout">{caption}<div className="stage-options">{switches}</div></div>
  </div>;
}
