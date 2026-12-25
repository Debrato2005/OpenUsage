import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Field, type Picture, type Place, type Target } from '../stage/field';
import { pixels } from '../stage/glyphs';
import { resolver } from '../stage/inks';
import { px, rack, side } from '../stage/keys';
import { letters } from '../stage/letters';

/** A small board of keys inside a panel. `make` must keep its identity while the picture is the same. */
export function KeyBoard({ label, make, flow = false, className = '', children }: { /** Null when the text beside the board already says what it shows. */ label: string | null; make: (w: number, h: number) => Picture; flow?: boolean; className?: string; children?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), dark = useRef<HTMLDivElement>(null), field = useRef<Field | null>(null), draw = useRef(() => {});
  draw.current = () => {
    const w = host.current?.clientWidth ?? 0, h = host.current?.clientHeight ?? 0;
    if (w <= 0 || h <= 0 || !field.current) return;
    field.current.size(w, h); field.current.show(make(w, h), flow ? 'flow' : 'same');
  };
  useLayoutEffect(() => {
    field.current = new Field(canvas.current!, resolver(), dark.current);
    const observer = new ResizeObserver(() => draw.current()); observer.observe(host.current!);
    return () => { observer.disconnect(); field.current?.destroy(); field.current = null; };
  }, []);
  useLayoutEffect(() => draw.current(), [make]);
  return <div className={`key-well ${className}`} ref={host}>
    <div className="key-well-bed" ref={dark} aria-hidden="true" /><canvas ref={canvas} role={label === null ? undefined : 'img'} aria-label={label ?? undefined} aria-hidden={label === null || undefined} />{children}
  </div>;
}

const drawn = (text: string) => pixels(text, letters).out;
/** True when the board has keys for every character of the text. */
export const spells = (text: string) => [...text].every(character => drawn(character).length > 0);
/** Writes a short text in lit keys over the whole board. */
export function spelled(text: string, ink: (share: number) => string, w: number, h: number, light = 1): Picture {
  const { out, columns } = pixels(text, letters), pitch = px(Math.max(2, Math.min((w - 8) / (columns + 2), (h - 8) / 9))), across = Math.max(columns, Math.floor((w - 8) / pitch)), rows = Math.max(7, Math.floor((h - 8) / pitch));
  const x = (w - across * pitch) / 2, y = (h - rows * pitch) / 2, left = Math.floor((across - columns) / 2), top = Math.floor((rows - 7) / 2), bed: Place[] = [], s = side(pitch);
  rack(bed, x, y, across, rows, pitch);
  const targets: Target[] = out.filter(p => p.on).map((p, i) => ({ id: `${i}`, x: x + (left + p.x + .5) * pitch, y: y + (top + p.y + .5) * pitch, s, ink: ink(p.x / Math.max(1, columns)), a: light }));
  return { targets, bed, lines: [] };
}
