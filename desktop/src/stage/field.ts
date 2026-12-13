import { prefersReducedMotion } from '../viz';

// One pool of squares draws every view. A change gives each square a new target, and a spring takes it there.
export const POOL = 640;
/** A wide target is a bar from x - s / 2. Every other target is a square around x and y. A round target is a circle, or a bar with round ends. */
export type Target = { x: number; y: number; s: number; w?: number; ink: string; a?: number; rot?: number; hollow?: boolean; dashed?: boolean; round?: boolean; hit?: number; group?: string; key?: string | null; tool?: string | null };
export type Line = { kind: 'line' | 'ring' | 'bracket'; a: [number, number]; b: [number, number]; strong?: boolean };
export type Picture = { targets: Target[]; lines: Line[] };
type Rgb = [number, number, number];
type Square = { x: number; y: number; vx: number; vy: number; s: number; w: number; a: number; rot: number; r: number; c: Rgb; lit: number; on: boolean; hold: number; t: Target | null };

const spread = (v: number) => { const s = Math.sin(v) * 43758.5453; return s - Math.floor(s); };
const REST: Rgb = [0, 0, 0];

export class Field {
  private squares: Square[];
  private picture: Picture = { targets: [], lines: [] };
  private inks = new Map<string, Rgb>();
  private g: CanvasRenderingContext2D;
  private w = 0; private h = 0; private ratio = 1; private frame = 0; private last = 0; private wave = 1; private mouse: [number, number] | null = null; private hover = -1; private fresh = true; private shape = '';
  private test: ((t: { key?: string | null; tool?: string | null; group?: string }) => boolean) | null = null;

  constructor(private canvas: HTMLCanvasElement, private resolve: (ink: string) => Rgb, private onHover: (hit: number, x: number, y: number) => void, count = POOL) {
    this.g = canvas.getContext('2d')!;
    this.squares = Array.from({ length: count }, () => ({ x: 0, y: 0, vx: 0, vy: 0, s: 0, w: 0, a: 0, rot: 0, r: 0, c: [0, 0, 0], lit: 1, on: true, hold: 0, t: null }));
  }

  size(w: number, h: number) {
    this.w = w; this.h = h; this.ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * this.ratio); this.canvas.height = Math.round(h * this.ratio);
    if (this.fresh && w > 0) { this.fresh = false; this.squares.forEach((p, i) => { p.x = w / 2 + (spread(i * 3.1) - .5) * w; p.y = h + 30 + spread(i * 7.7) * 220; }); }
    this.wake();
  }
  /** A wave crosses the pool from left to right, so a change reads as one movement. */
  show(picture: Picture, stagger: number, changed: boolean) {
    const now = performance.now(), still = prefersReducedMotion(), shape = JSON.stringify(picture.lines), same = !changed && shape === this.shape;
    // Long fingerprints can exceed the normal pool. Grow only on demand.
    while (this.squares.length < picture.targets.length) {
      this.squares.push({ x: this.w / 2, y: this.h / 2, vx: 0, vy: 0, s: 0, w: 0, a: 0, rot: 0, r: 0, c: [0, 0, 0], lit: 1, on: true, hold: 0, t: null });
    }
    this.picture = picture; this.shape = shape; this.hover = -1;
    if (!same) this.wave = still || stagger === 0 ? 1 : 0;
    this.squares.forEach((p, i) => { const t = picture.targets[i] ?? null;
      // A square that was not visible appears in its place. It does not cross the stage.
      if (t && !changed && p.a < .02) { p.x = t.x; p.y = t.y; p.vx = p.vy = 0; p.s = t.s * .5; p.w = t.s * .5; p.r = t.round ? 1 : 0; }
      p.t = t; p.hold = now + (still || !p.t ? 0 : (p.t.x / Math.max(1, this.w) * .75 + (i % 17) / 17 * .25) * stagger); });
    this.relight(); this.wake();
  }
  /** A pan moves every square with the hand, so nothing lags behind it. */
  shift(dx: number) { for (const p of this.squares) p.x += dx; this.wake(); }
  light(test: ((t: { key?: string | null; tool?: string | null; group?: string }) => boolean) | null) { this.test = test; this.relight(); this.wake(); }
  private relight() { for (const p of this.squares) p.on = !this.test || !p.t || this.test(p.t); }
  pointer(at: [number, number] | null) { this.mouse = at; this.wake(); }
  recolour() { this.inks.clear(); this.wake(); }
  destroy() { cancelAnimationFrame(this.frame); this.frame = 0; }
  private ink(name: string): Rgb { let c = this.inks.get(name); if (!c) { c = this.resolve(name); this.inks.set(name, c); } return c; }
  private wake() { if (!this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.step); } }

  private step = (now: number) => {
    const { g, w, h, picture } = this, still = prefersReducedMotion(), dt = Math.min(.032, Math.max(.001, (now - this.last) / 1000));
    this.last = now; this.wave = Math.min(1, this.wave + dt * 2.4);
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); g.clearRect(0, 0, w, h);
    let moving = this.wave < 1;
    const css = (c: Rgb) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    g.lineWidth = 1; g.globalAlpha = this.wave;
    for (const l of picture.lines) {
      if (l.kind === 'bracket') {
        const [cx, cy] = l.a, [r, arm] = l.b;
        g.save();
        g.lineWidth = 1.75;
        g.strokeStyle = css(this.ink(l.strong ? 'usual' : 'edge'));
        g.beginPath();
        g.moveTo(cx - r + arm, cy - r); g.lineTo(cx - r, cy - r); g.lineTo(cx - r, cy + r); g.lineTo(cx - r + arm, cy + r);
        g.moveTo(cx + r - arm, cy - r); g.lineTo(cx + r, cy - r); g.lineTo(cx + r, cy + r); g.lineTo(cx + r - arm, cy + r);
        g.stroke();
        g.restore();
        continue;
      }
      g.strokeStyle = css(this.ink(l.strong ? 'edge' : 'line')); g.beginPath();
      if (l.kind === 'ring') g.arc(l.a[0], l.a[1], l.b[0], 0, Math.PI * 2);
      else { const x = l.a[0] + (l.b[0] - l.a[0]) * this.wave; g.moveTo(Math.round(l.a[0]) + .5, Math.round(l.a[1]) + .5); g.lineTo(Math.round(x) + .5, Math.round(l.b[1]) + .5); }
      g.stroke();
    }
    let near = -1, distance = Infinity;
    const k = 1 - Math.exp(-dt * 8.5), fade = 1 - Math.exp(-dt * 12), half = dt / 2;
    for (const p of this.squares) {
      const t = p.t;
      const tx = t ? t.x : p.x, ty = t ? t.y : p.y, ta = t ? t.a ?? 1 : 0;
      const ts = t ? t.s : 0, tw = t ? t.w ?? t.s : 0, tr = t?.rot ?? 0, tround = t?.round ? 1 : 0, tc = t ? this.ink(t.ink) : REST;
      if (!still && now < p.hold) moving = true;
      else if (still) { p.x = tx; p.y = ty; p.s = ts; p.w = tw; p.a = ta; p.rot = tr; p.r = tround; if (t) p.c = [...tc]; p.lit = p.on ? 1 : .14; }
      else {
        for (let q = 0; q < 2; q++) { p.vx += ((tx - p.x) * 92 - p.vx * 16.5) * half; p.vy += ((ty - p.y) * 92 - p.vy * 16.5) * half; p.x += p.vx * half; p.y += p.vy * half; }
        p.s += (ts - p.s) * k; p.w += (tw - p.w) * k; p.a += (ta - p.a) * k; p.rot += (tr - p.rot) * k; p.r += (tround - p.r) * k;
        if (t) { p.c[0] += (tc[0] - p.c[0]) * k; p.c[1] += (tc[1] - p.c[1]) * k; p.c[2] += (tc[2] - p.c[2]) * k; }
        const lit = p.on ? 1 : .14; p.lit += (lit - p.lit) * fade;
        if (Math.abs(tx - p.x) + Math.abs(ty - p.y) > .12 || Math.abs(p.vx) + Math.abs(p.vy) > 1.5 || Math.abs(ta - p.a) > .008 || Math.abs(ts - p.s) > .04 || Math.abs(tw - p.w) > .2 || Math.abs(tr - p.rot) > .002 || Math.abs(tround - p.r) > .01 || Math.abs(lit - p.lit) > .01 || t && Math.abs(tc[0] - p.c[0]) + Math.abs(tc[1] - p.c[1]) + Math.abs(tc[2] - p.c[2]) > 2) moving = true;
      }
      if (p.a < .01 || p.s < .2) continue;
      g.globalAlpha = p.a * p.lit;
      const s = p.s;
      if (p.rot > .01 || p.rot < -.01) { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = css(p.c); g.fillRect(-s / 2, -s / 2, s, s); g.restore(); }
      else if (t?.hollow) {
        g.save();
        if (t.dashed) g.setLineDash([Math.max(2, s * .18), Math.max(2, s * .16)]);
        g.strokeStyle = css(p.c);
        g.strokeRect(p.x - s / 2 + .5, p.y - s / 2 + .5, s - 1, s - 1);
        g.restore();
      }
      // A square turns into a circle while it moves, so the change of shape reads as one movement.
      else if (p.r > .01) { g.fillStyle = css(p.c); g.beginPath(); g.roundRect(p.x - s / 2, p.y - s / 2, Math.max(s, p.w), s, p.r * s / 2); g.fill(); }
      else { g.fillStyle = css(p.c); g.fillRect(p.x - s / 2, p.y - s / 2, Math.max(s, p.w), s); }
      if (this.mouse && t?.hit !== undefined) { const d = Math.hypot(Math.max(0, p.x - this.mouse[0], this.mouse[0] - (p.x + Math.max(0, p.w - s))), p.y - this.mouse[1]); if (d < Math.max(9, s * .75) && d < distance) { distance = d; near = t.hit; } }
    }
    g.globalAlpha = 1;
    if (near !== this.hover) { this.hover = near; this.onHover(near, this.mouse?.[0] ?? 0, this.mouse?.[1] ?? 0); }
    this.frame = moving ? requestAnimationFrame(this.step) : 0;
  };
}
