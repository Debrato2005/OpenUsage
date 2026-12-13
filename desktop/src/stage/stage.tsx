import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { Segmented, Tall, useHighlight, useTooltip } from '../viz';
import { oneScreen } from './bar';
import { Field } from './field';
import { draw, lit, type Label, type Layout, type Scope, type SceneId } from './scenes';

type Rgb = [number, number, number];
const vars: Record<string, string> = { usual: '--focus', strong: '--text-strong', other: '--control-border', empty: '--stage-empty', low: '--error', warn: '--warning-chart', line: '--line', edge: '--control-border' };
// The canvas takes its colours from the same tokens as the page, so the theme has one home.
function resolver(probe: HTMLElement) {
  return (ink: string): Rgb => {
    const [slot, step] = ink.split(':');
    if (vars[ink]) { delete probe.dataset.tint; delete probe.dataset.step; probe.style.color = `var(${vars[ink]})`; }
    else { probe.dataset.tint = slot; if (step && step !== '0') probe.dataset.step = step; else delete probe.dataset.step; probe.style.color = 'var(--tint)'; }
    const parts = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? [128, 128, 128];
    return [parts[0]!, parts[1]!, parts[2]!];
  };
}

/** Nine pictures of one pool of squares. The picture changes, and the squares fly. */
export function Stage({ id, scope, hidden, drag, option, options, onOption, children, pool, handle, make }: { id: Exclude<SceneId, 'accounts' | 'table'> | null; scope: Omit<Scope, 'w' | 'h'> | null; hidden: boolean; drag: boolean; option: string; options: readonly (readonly [string, ReactNode])[]; onOption: (value: string) => void; children?: ReactNode; pool?: number; handle?: MutableRefObject<Field | null>; make?: (w: number, h: number) => Layout }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), probe = useRef<HTMLSpanElement>(null), field = useRef<Field | null>(null);
  const [box, setBox] = useState<[number, number]>([0, 0]);
  const { focus, pin, setFocus } = useHighlight();
  const tip = useTooltip();
  const layout = useMemo(() => box[0] <= 0 || box[1] <= 0 ? null : make ? make(box[0], box[1]) : id && scope ? draw[id]({ ...scope, w: box[0], h: box[1] }) : null, [id, scope, box, make]);
  // A chart may fill the stage only while the window, and not the chart, sets the height of the stage.
  const [fits, setFits] = useState(() => matchMedia(oneScreen).matches);
  useEffect(() => { const media = matchMedia(oneScreen), change = () => setFits(media.matches); change(); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  const tall = fits && box[1] > 0 ? box[1] - (options.length > 1 ? 76 : 38) : null;
  const hovered = useRef(-1);
  const latest = useRef({ layout, tip, hidden }); latest.current = { layout, tip, hidden };
  useLayoutEffect(() => {
    const node = host.current!, c = canvas.current!;
    const engine = new Field(c, resolver(probe.current!), (hit, x, y) => {
      const { layout, tip } = latest.current, over = hit < 0 ? undefined : layout?.hits[hit], rect = c.getBoundingClientRect();
      node.style.cursor = over?.run ? 'pointer' : ''; hovered.current = hit;
      if (over) tip.show(typeof over.tip === 'function' ? over.tip() : over.tip, { x: rect.left + x, y: rect.top + y }); else tip.hide();
    }, pool);
    field.current = engine; if (handle) handle.current = engine;
    // Limits puts the same field beside its verdict. Measure the drawable
    // area, not the combined height of the chart, text and account rows.
    const measure = () => { const w = c.clientWidth, h = c.clientHeight; if (w > 0 && h > 0) { engine.size(w, h); setBox(now => now[0] === w && now[1] === h ? now : [w, h]); } };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(c);
    const recolour = () => engine.recolour(), theme = new MutationObserver(recolour), scheme = matchMedia('(prefers-color-scheme: dark)');
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); scheme.addEventListener('change', recolour);
    return () => { observer.disconnect(); theme.disconnect(); scheme.removeEventListener('change', recolour); engine.destroy(); field.current = null; if (handle) handle.current = null; };
  }, []);
  const shown = useRef('');
  useLayoutEffect(() => {
    const picture = layout && !hidden ? layout : { targets: [], lines: [] }, key = `${id}:${option}:${hidden}`, changed = shown.current !== key;
    field.current?.show(picture, changed ? shown.current ? 340 : 700 : drag ? 0 : 190, changed);
    if (layout) shown.current = key;
    if (changed) tip.hide();
  }, [layout, hidden]);
  useEffect(() => { field.current?.light(id === 'left' ? null : lit(focus)); }, [id, focus]);
  const point = (event: { clientX: number; clientY: number; target: EventTarget | null }) => { const rect = canvas.current!.getBoundingClientRect(); field.current?.pointer(hidden || event.target instanceof Element && event.target.closest('button:not([data-look="cover"])') ? null : [event.clientX - rect.left, event.clientY - rect.top]); };
  const press = (event: React.MouseEvent) => {
    if (hidden || event.target instanceof Element && event.target.closest('button') || !layout) return;
    const rect = canvas.current!.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
    // The square under the pointer, or the nearest one when there is no pointer.
    let best: { hit: number; d: number } | null = hovered.current >= 0 ? { hit: hovered.current, d: 0 } : null;
    for (const t of layout.targets) if (t && t.hit !== undefined) { const d = Math.hypot(t.x - x, t.y - y); if (d < Math.max(9, t.s * .75) && (!best || d < best.d)) best = { hit: t.hit, d }; }
    tip.hide(); if (best) layout.hits[best.hit]?.run?.();
  };
  const label = (l: Label) => {
    const run = l.run ?? (l.pin ? () => scope!.toggle(l.pin!) : undefined), shared = { className: 'stage-label', 'data-look': l.look, 'data-low': l.low || undefined, 'data-stage-label': l.id, 'data-exact-value': l.exact,
      style: { transform: `translate(${Math.round(l.x)}px, ${Math.round(l.y)}px) translateX(${-(l.anchor ?? 0) * 100}%)`, maxWidth: l.look === 'cover' ? undefined : l.width, width: l.look === 'cover' ? l.width : undefined, height: l.height } };
    const hover = l.focus ? { onMouseEnter: () => setFocus(l.focus!), onMouseLeave: () => setFocus(null), onFocus: () => setFocus(l.focus!), onBlur: () => setFocus(null) } : {};
    return run ? <button key={l.id} type="button" {...shared} {...hover} aria-label={l.name} aria-haspopup={l.run ? 'dialog' : undefined} aria-pressed={l.pin && !l.run ? pin === l.pin : undefined} onClick={() => { setFocus(null); tip.hide(); run(); }}>{l.node}</button>
      : <div key={l.id} {...shared} {...hover} aria-hidden={l.look === 'axis' || undefined}>{l.node}</div>;
  };
  return <div className="stage" ref={host} data-stage={id ?? (make ? option : 'none')} data-stage-option={option} data-stage-squares={layout && !hidden ? layout.targets.filter(Boolean).length : 0} data-flat={hidden || undefined} style={{ minHeight: layout?.minHeight, '--tall': `${tall ?? 420}px` } as CSSProperties} onMouseMove={point} onMouseLeave={() => { field.current?.pointer(null); tip.hide(); }} onClick={press}>
    <span ref={probe} hidden aria-hidden="true" />
    <canvas ref={canvas} role="img" aria-label={layout && !hidden ? layout.summary || 'Not available' : undefined} aria-hidden={layout && !hidden ? undefined : true} />
    {layout && !hidden && <>
      <div className="stage-labels" key={id}>{layout.labels.map(label)}</div>
      {layout.overlay}
      {layout.caption != null && <p className="stage-caption">{layout.square && <i aria-hidden="true" />}<span>{layout.caption}</span></p>}
      {layout.rows.length > 0 && <div className="sr-only"><table><caption>{layout.summary}</caption><thead><tr>{layout.head.map(n => <th key={n} scope="col">{n}</th>)}</tr></thead><tbody>{layout.rows.map(([n, v], i) => <tr key={i}><th scope="row">{n}</th><td>{v}</td></tr>)}</tbody></table></div>}
    </>}
    <Tall.Provider value={tall}>{children}</Tall.Provider>
    {options.length > 1 && <div className="stage-options"><Segmented label="Show as" value={option} options={options} onChange={onOption} /></div>}
  </div>;
}
