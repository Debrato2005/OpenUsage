import { prefersReducedMotion } from '../viz';

// One pool of squares draws every view. A change gives each square a new target, and a spring takes it there.
export const POOL = 640;
/** A wide target is a bar from x - s / 2. Every other target is a square around x and y. */
export type Target = { x: number; y: number; s: number; w?: number; ink: string; a?: number; rot?: number; hollow?: boolean; hit?: number; group?: string; key?: string | null; tool?: string | null; ribbon?: number };
export type Line = { kind: 'line' | 'ring'; a: [number, number]; b: [number, number]; strong?: boolean };
export type Ribbon = { x1: number; y1: number; h1: number; x2: number; y2: number; h2: number; ink: string; end: string; key: string; tool: string };
export type Picture = { targets: Target[]; lines: Line[]; ribbons: Ribbon[] };
type Rgb = [number, number, number];
type Square = { x: number; y: number; vx: number; vy: number; s: number; w: number; a: number; rot: number; c: Rgb; lit: number; on: boolean; hold: number; t: Target | null; phase: number; lane: number; pace: number };

const spread = (v: number) => { const s = Math.sin(v) * 43758.5453; return s - Math.floor(s); };
const REST: Rgb = [0, 0, 0];

export class Field {
  private squares: Square[];
  private picture: Picture = { targets: [], lines: [], ribbons: [] };
  private inks = new Map<string, Rgb>();
  private g: CanvasRenderingContext2D;
  private w = 0; private h = 0; private ratio = 1; private frame = 0; private last = 0; private wave = 1; private mouse: [number, number] | null = null; private hover = -1; private flowUntil = 0; private fresh = true; private shape = '';
  private test: ((t: { key?: string | null; tool?: string | null; group?: string }) => boolean) | null = null;

  constructor(private canvas: HTMLCanvasElement, private resolve: (ink: string) => Rgb, private onHover: (hit: number, x: number, y: number) => void, count = POOL) {
    this.g = canvas.getContext('2d')!;
    this.squares = Array.from({ length: count }, (_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, s: 0, w: 0, a: 0, rot: 0, c: [0, 0, 0], lit: 1, on: true, hold: 0, t: null, phase: spread(i * 12.9898), lane: spread(i * 78.233), pace: .75 + .5 * spread(i * 37.719) }));
  }

  size(w: number, h: number) {
    this.w = w; this.h = h; this.ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * this.ratio); this.canvas.height = Math.round(h * this.ratio);
    if (this.fresh && w > 0) { this.fresh = false; this.squares.forEach((p, i) => { p.x = w / 2 + (spread(i * 3.1) - .5) * w; p.y = h + 30 + spread(i * 7.7) * 220; }); }
    this.wake();
  }
  /** A wave crosses the pool from left to right, so a change reads as one movement. */
  show(picture: Picture, stagger: number, changed: boolean) {
    const now = performance.now(), still = prefersReducedMotion(), shape = JSON.stringify([picture.lines, picture.ribbons]), same = !changed && shape === this.shape;
    this.picture = picture; this.shape = shape; this.hover = -1;
    if (!same) this.wave = still || stagger === 0 ? 1 : 0;
    // The flow of the map runs for a few seconds, and again while the pointer moves over it.
    if (!same) this.flowUntil = picture.ribbons.length && !still ? now + 4200 : 0;
    this.squares.forEach((p, i) => { const t = picture.targets[i] ?? null;
      // A square that was not visible appears in its place. It does not cross the stage.
      if (t && !changed && p.a < .02 && t.ribbon === undefined) { p.x = t.x; p.y = t.y; p.vx = p.vy = 0; p.s = t.s * .5; p.w = t.s * .5; }
      p.t = t; p.hold = now + (still || !p.t ? 0 : (p.t.x / Math.max(1, this.w) * .75 + (i % 17) / 17 * .25) * stagger); });
    this.relight(); this.wake();
  }
  /** A pan moves every square with the hand, so nothing lags behind it. */
  shift(dx: number) { for (const p of this.squares) p.x += dx; this.wake(); }
  light(test: ((t: { key?: string | null; tool?: string | null; group?: string }) => boolean) | null) { this.test = test; this.relight(); this.wake(); }
  private relight() { for (const p of this.squares) p.on = !this.test || !p.t || this.test(p.t); }
  pointer(at: [number, number] | null) { this.mouse = at; if (at && this.picture.ribbons.length && !prefersReducedMotion()) this.flowUntil = Math.max(this.flowUntil, performance.now() + 2600); this.wake(); }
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
    for (const l of picture.lines) { g.strokeStyle = css(this.ink(l.strong ? 'edge' : 'line')); g.beginPath(); if (l.kind === 'ring') g.arc(l.a[0], l.a[1], l.b[0], 0, Math.PI * 2); else { const x = l.a[0] + (l.b[0] - l.a[0]) * this.wave; g.moveTo(Math.round(l.a[0]) + .5, Math.round(l.a[1]) + .5); g.lineTo(Math.round(x) + .5, Math.round(l.b[1]) + .5); } g.stroke(); }
    for (const r of picture.ribbons) {
      const on = !this.test || this.test(r), mid = (r.x1 + r.x2) / 2;
      g.globalAlpha = this.wave * (on ? .24 : .06); g.fillStyle = css(this.ink(r.ink)); g.beginPath(); g.moveTo(r.x1, r.y1); g.bezierCurveTo(mid, r.y1, mid, r.y2, r.x2, r.y2); g.lineTo(r.x2, r.y2 + r.h2); g.bezierCurveTo(mid, r.y2 + r.h2, mid, r.y1 + r.h1, r.x1, r.y1 + r.h1); g.fill();
      g.globalAlpha = this.wave * (on ? 1 : .25); g.fillRect(r.x2, r.y2, 8, Math.max(.5, r.h2)); g.fillStyle = css(this.ink(r.end)); g.fillRect(r.x1 - 8, r.y1, 8, r.h1 + .5);
    }
    const energy = Math.min(1, Math.max(0, (this.flowUntil - now) / 1400));
    if (energy > 0) moving = true;
    let near = -1, distance = Infinity;
    const k = 1 - Math.exp(-dt * 8.5), fade = 1 - Math.exp(-dt * 12), half = dt / 2;
    for (const p of this.squares) {
      const t = p.t;
      let tx = t ? t.x : p.x, ty = t ? t.y : p.y, ta = t ? t.a ?? 1 : 0;
      const ribbon = t?.ribbon === undefined ? null : picture.ribbons[t.ribbon];
      if (ribbon) {
        p.phase += dt * .12 * p.pace * energy;
        if (p.phase > 1) { p.phase -= 1; p.x = ribbon.x1; p.y = ribbon.y1 + ribbon.h1 * p.lane; p.vx = p.vy = 0; p.a = 0; }
        const e = p.phase * p.phase * (3 - 2 * p.phase), ya = ribbon.y1 + ribbon.h1 * (.1 + .8 * p.lane), yb = ribbon.y2 + ribbon.h2 * (.1 + .8 * p.lane);
        tx = ribbon.x1 + (ribbon.x2 - ribbon.x1) * p.phase; ty = ya + (yb - ya) * e; ta = Math.min(1, p.phase * 14, (1 - p.phase) * 14);
      }
      const ts = t ? t.s : 0, tw = t ? t.w ?? t.s : 0, tr = t?.rot ?? 0, tc = t ? this.ink(t.ink) : REST;
      if (now < p.hold) moving = true;
      else if (still) { p.x = tx; p.y = ty; p.s = ts; p.w = tw; p.a = ta; p.rot = tr; if (t) p.c = [...tc]; p.lit = p.on ? 1 : .14; }
      else {
        for (let q = 0; q < 2; q++) { p.vx += ((tx - p.x) * 92 - p.vx * 16.5) * half; p.vy += ((ty - p.y) * 92 - p.vy * 16.5) * half; p.x += p.vx * half; p.y += p.vy * half; }
        p.s += (ts - p.s) * k; p.w += (tw - p.w) * k; p.a += (ta - p.a) * k; p.rot += (tr - p.rot) * k;
        if (t) { p.c[0] += (tc[0] - p.c[0]) * k; p.c[1] += (tc[1] - p.c[1]) * k; p.c[2] += (tc[2] - p.c[2]) * k; }
        const lit = p.on ? 1 : .14; p.lit += (lit - p.lit) * fade;
        if (Math.abs(tx - p.x) + Math.abs(ty - p.y) > .12 || Math.abs(p.vx) + Math.abs(p.vy) > 1.5 || Math.abs(ta - p.a) > .008 || Math.abs(ts - p.s) > .04 || Math.abs(tw - p.w) > .2 || Math.abs(lit - p.lit) > .01 || t && Math.abs(tc[0] - p.c[0]) + Math.abs(tc[1] - p.c[1]) + Math.abs(tc[2] - p.c[2]) > 2) moving = true;
      }
      if (p.a < .01 || p.s < .2) continue;
      g.globalAlpha = p.a * p.lit;
      const s = p.s;
      if (p.rot > .01 || p.rot < -.01) { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = css(p.c); g.fillRect(-s / 2, -s / 2, s, s); g.restore(); }
      else if (t?.hollow) { g.strokeStyle = css(p.c); g.strokeRect(p.x - s / 2 + .5, p.y - s / 2 + .5, s - 1, s - 1); }
      else { g.fillStyle = css(p.c); g.fillRect(p.x - s / 2, p.y - s / 2, Math.max(s, p.w), s); }
      if (this.mouse && t?.hit !== undefined) { const d = Math.hypot(Math.max(0, p.x - this.mouse[0], this.mouse[0] - (p.x + Math.max(0, p.w - s))), p.y - this.mouse[1]); if (d < Math.max(9, s * .75) && d < distance) { distance = d; near = t.hit; } }
    }
    g.globalAlpha = 1;
    if (near !== this.hover) { this.hover = near; this.onHover(near, this.mouse?.[0] ?? 0, this.mouse?.[1] ?? 0); }
    this.frame = moving ? requestAnimationFrame(this.step) : 0;
  };
}
