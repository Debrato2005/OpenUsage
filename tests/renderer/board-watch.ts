import type { Page } from '@playwright/test';

// Watches the key board from outside (SC-061). `Field.show` in desktop/src/stage/field.ts receives every picture,
// so its last argument says where each key rests. `bed` lists the places of the dark keys.
type Key = { x: number; y: number; s: number; w?: number; rot?: number; ink?: string; a?: number; hollow?: boolean; hit?: number; tool?: string | null };
export type Picture = { targets: (Key | null)[]; bed?: Key[] };
type Watched = Window & { board: { last: Picture | null; shown: number; lit: number; dark: number; any: number; litDraw: number; darkDraw: number } };

export async function watchBoard(page: Page) {
  await page.evaluate(async source => {
    const state = (window as unknown as Watched).board = { last: null, shown: 0, lit: 0, dark: 0, any: 0, litDraw: 0, darkDraw: 0 };
    const { Field } = await import(source) as { Field: { prototype: { show: (picture: Picture, ...rest: unknown[]) => unknown } } };
    const show = Field.prototype.show;
    Field.prototype.show = function (picture, ...rest) { Object.assign(state, { last: picture, shown: state.shown + 1 }); return show.call(this, picture, ...rest); };
    const g = CanvasRenderingContext2D.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ['clearRect', 'fillRect', 'drawImage', 'fill', 'stroke']) {
      const paint = g[name]!;
      g[name] = function (this: CanvasRenderingContext2D, ...args) {
        if (this.canvas.isConnected) {
          state.any++;
          if (this.canvas.closest('[data-stage]')) {
            const kind = this.canvas.getAttribute('role') === 'img' ? 'lit' : 'dark';
            state[kind]++;
            if (name !== 'clearRect') state[`${kind}Draw`]++;
          }
        }
        return paint.apply(this, args);
      };
    }
  }, '/src/stage/field.ts');
}
/** How many paint calls the board and the page have made. `litDraw` and `darkDraw` leave out clearing. */
export const paints = (page: Page) => page.evaluate(() => { const { lit, dark, any, shown, litDraw, darkDraw } = (window as unknown as Watched).board; return { lit, dark, any, shown, litDraw, darkDraw }; });
/** How many places the last picture has, with or without a lit key. A picture without dark keys lists every place itself. */
export const places = (page: Page) => page.evaluate(() => { const last = (window as unknown as Watched).board.last; return (last?.bed ?? last?.targets.filter(Boolean) ?? []).length; });
/** Where the keys of the last picture rest. A picture also holds page parts that cannot leave the browser. */
export const lastKeys = (page: Page) => page.evaluate(() => ((window as unknown as Watched).board.last?.targets ?? []).map(key => key && { x: key.x, y: key.y, s: key.s, ink: key.ink, a: key.a, hit: key.hit, hollow: key.hollow }));

/** What a person sees at rest: every key inside the board, no key on another key, every lit key on a dark place of its size and turn. */
export const boardFaults = (page: Page) => page.evaluate(() => {
  const picture = (window as unknown as Watched).board.last, canvas = document.querySelector<HTMLCanvasElement>('[data-stage] canvas[role=img]');
  if (!picture || !canvas) return { faults: ['no picture'], lit: 0, bed: 0 };
  const W = canvas.clientWidth, H = canvas.clientHeight, wrong: string[] = [];
  type Shape = { name: string; points: [number, number][] };
  const shape = (key: Key, name: string): Shape => {
    const l = -key.s / 2, r = key.w ? l + key.w : key.s / 2, t = -key.s / 2, c = Math.cos(key.rot ?? 0), n = Math.sin(key.rot ?? 0);
    return { name, points: ([[l, t], [r, t], [r, -t], [l, -t]] as const).map(([x, y]) => [key.x + x * c - y * n, key.y + x * n + y * c]) };
  };
  const bounds = ({ points }: Shape) => [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))] as const;
  /** The smallest distance that parts two shapes along one of their sides. Above zero they overlap. */
  const overlap = (a: Shape, b: Shape) => Math.min(...[a, b].flatMap(({ points }) => [0, 1].map(i => {
    const [x0, y0] = points[i]!, [x1, y1] = points[i + 1]!, size = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (y1 - y0) / size, ny = (x0 - x1) / size;
    const span = (s: Shape) => { const at = s.points.map(([x, y]) => x * nx + y * ny); return [Math.min(...at), Math.max(...at)] as const; };
    const [p, q] = span(a), [u, v] = span(b);
    return Math.min(q, v) - Math.max(p, u);
  })));
  const inspect = (keys: Key[], kind: string) => {
    const shapes = keys.map((key, i) => shape(key, `${kind} key ${i} at ${Math.round(key.x)},${Math.round(key.y)}`)), boxes = shapes.map(bounds);
    shapes.forEach((a, i) => {
      const [l, t, r, b] = boxes[i]!;
      if (l < -.6 || t < -.6 || r > W + .6 || b > H + .6) wrong.push(`${a.name} leaves the board of ${W} by ${H}`);
      for (let j = i + 1; j < shapes.length; j++) {
        const [l2, t2, r2, b2] = boxes[j]!;
        if (l2 < r - .6 && l < r2 - .6 && t2 < b - .6 && t < b2 - .6 && overlap(a, shapes[j]!) > .6) wrong.push(`${a.name} lies on ${shapes[j]!.name}`);
      }
    });
  };
  const drawn = picture.targets.filter((key): key is Key => !!key && key.s > 0 && (key.a ?? 1) > 0), lit = drawn.filter(key => key.ink !== 'empty' && !key.hollow), bed = picture.bed ?? [];
  inspect(drawn, 'lit'); inspect(bed, 'dark');
  if (bed.length) for (const key of lit) if (!bed.some(place => Math.hypot(place.x - key.x, place.y - key.y) < Math.max(1, place.s * .25) && Math.abs(place.s - key.s) <= Math.max(1, place.s * .25) && Math.abs(Math.sin(2 * ((place.rot ?? 0) - (key.rot ?? 0)))) < .05)) wrong.push(`the lit key at ${Math.round(key.x)},${Math.round(key.y)} has no dark place`);
  return { faults: wrong.slice(0, 5), lit: lit.length, bed: bed.length };
});

/** Words that leave the board or cover other words. A part that hides its overflow counts only for what it shows. */
export const labelFaults = (page: Page) => page.locator('[data-stage]').evaluate(stage => {
  const board = stage.getBoundingClientRect(), wrong: string[] = [];
  const labels = [...stage.querySelectorAll<HTMLElement>('[data-stage-label]:not([data-look=cover])')].filter(label => label.innerText.trim() && label.checkVisibility()).map(label => {
    const seen = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }, texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      if (!text.textContent!.trim()) continue;
      range.selectNodeContents(text);
      let { left, top, right, bottom } = range.getBoundingClientRect();
      for (let part = text.parentElement; part && label.contains(part); part = part.parentElement) if (getComputedStyle(part).overflowX !== 'visible') {
        const box = part.getBoundingClientRect();
        left = Math.max(left, box.left); top = Math.max(top, box.top); right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
      }
      if (right > left && bottom > top) Object.assign(seen, { left: Math.min(seen.left, left), top: Math.min(seen.top, top), right: Math.max(seen.right, right), bottom: Math.max(seen.bottom, bottom) });
    }
    return { name: label.innerText.trim().replace(/\s+/g, ' ').slice(0, 30), ...seen };
  });
  labels.forEach((a, i) => {
    if (a.left < board.left - 1 || a.right > board.right + 1 || a.top < board.top - 1 || a.bottom > board.bottom + 1) wrong.push(`"${a.name}" leaves the board`);
    for (const b of labels.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) wrong.push(`"${a.name}" covers "${b.name}"`);
  });
  return wrong.slice(0, 4);
});
