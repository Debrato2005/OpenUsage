/** One key. Its brightness is `a`: a dim key is a deep shade of its own colour, never a see-through one.
 * A wide target is a bar from x - s / 2, and a round one is a circle or a bar with round ends. */
export type Target = { id?: string; x: number; y: number; s: number; w?: number; ink: string; a?: number; rot?: number; hollow?: boolean; outline?: string; round?: boolean; hit?: number; group?: string; key?: string | null; tool?: string | null;
  /** A second colour from this share of the width on, for a key that two tools fill. */ split?: { ink: string; at: number } };
export type Place = { x: number; y: number; s: number; rot?: number };
export type Line = { kind: 'line' | 'ring'; a: [number, number]; b: [number, number]; ink?: string; width?: number; dash?: [number, number] };
/** `bed` lists the dark keys. They have their own canvas, and only another view or size paints them again. */
export type Picture = { targets: (Target | undefined)[]; lines: Line[]; bed?: Place[] };
/** What a pointer finds: a rectangle, or a sector around a middle. */
export type Area = { x: number; y: number; w: number; h: number } | { cx: number; cy: number; r0: number; r1: number; a0: number; a1: number; /** How far a spoke of a spiral turns. */ twist?: number };
/** `view` brings another picture, `same` new numbers in it, and `flow` one step of a replay. */
export type How = 'view' | 'same' | 'flow';
export type Rgb = [number, number, number];
type Test = ((t: { key?: string | null; tool?: string | null; group?: string }) => boolean) | null;
/** `plain` and `faces` keep what the paint looks like, so a frame only looks it up. */
type Paint = { ink: string; b: number; split?: string; at?: number; edge?: string; hollow?: boolean; plain?: string; faces?: Map<number, [Sprite, Sprite | null]> };
type Key = { x: number; y: number; vx: number; vy: number; s: number; w: number; a: number; rot: number; tx: number; ty: number; ts: number; tw: number; ta: number; tr: number; paint: Paint; from: Paint | null; k: number; pace: number; hold: number; rest: boolean; leaves: boolean; t: Target | null; id: string };
type Sprite = HTMLCanvasElement & { pad?: number };

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: Rgb, alpha = 1) => alpha >= 1 ? `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})` : `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
const same = (a: Paint, b: Paint) => a.ink === b.ink && a.b === b.b && a.split === b.split && a.at === b.at && a.edge === b.edge && a.hollow === b.hollow;
const QUARTER = Math.PI / 2;
/** WebKit keeps the pixels of a dropped canvas until it next collects garbage, and a board of keys is megabytes. */
const empty = (canvas: HTMLCanvasElement) => { canvas.width = canvas.height = 0; };
const discard = (cover: Element) => { cover.querySelectorAll('canvas').forEach(empty); cover.remove(); };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function grouped<T>(list: T[], name: (item: T) => string) { const out = new Map<string, T[]>(); for (const item of list) { const own = out.get(name(item)); if (own) own.push(item); else out.set(name(item), [item]); } return out; }

/** The board. Lit keys fly on springs between the pictures, and each one lands on a dark key. */
export class Field {
  private keys: Key[] = [];
  private lines: Line[] = [];
  private inks = new Map<string, Rgb>();
  private sprites = new Map<string, Sprite>();
  private g: CanvasRenderingContext2D;
  private w = 0; private h = 0; private ratio = 1; private frame = 0; private last = 0; private draw = 1; private seed = 7;
  private first = true; private test: Test = null; private hot: Area | null = null;
  private places = ''; private laying: { bed: Place[]; at: number; cover: HTMLElement; g: CanvasRenderingContext2D; wipe: boolean; since: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private resolve: (ink: string) => Rgb, private dark?: HTMLElement | null) { this.g = canvas.getContext('2d')!; }

  /** The next picture is made for this size. */
  size(w: number, h: number) {
    // Two pixels for each point are sharp enough on every screen, and a third one doubles the paint of a frame.
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && ratio === this.ratio) return;
    if (ratio !== this.ratio || this.sprites.size > 1200) { this.sprites.clear(); for (const { paint, from } of this.keys) { delete paint.faces; delete from?.faces; } }
    this.w = w; this.h = h; this.ratio = ratio; this.places = ''; this.laying = null;
    this.canvas.width = Math.round(w * ratio); this.canvas.height = Math.round(h * ratio);
  }

  show(picture: Picture, how: How) {
    if (!this.w) return;
    const now = performance.now(), quick = still(), targets = picture.targets.flatMap((t, i) => t ? [{ t, id: t.id ?? `#${i}` }] : []);
    this.layBed(picture.bed ?? [], how === 'view' && !quick && !this.first, now);
    this.lines = picture.lines; this.draw = quick || how !== 'view' ? 1 : -.45;
    const reach = quick || how === 'flow' ? 0 : this.first ? 700 : 320;
    const wait = (t: Target) => now + (t.x / this.w * .75 + this.chance() * .25) * reach;
    const live = this.keys.filter(k => k.ta > 0 && !k.leaves), out = this.keys.filter(k => !(k.ta > 0 && !k.leaves));
    const aim = (key: Key, { t, id }: { t: Target; id: string }) => {
      Object.assign(key, { t, id, tx: t.x, ty: t.y, ts: t.s, tw: t.w ?? t.s, ta: 1, tr: t.rot ?? 0, leaves: false });
      // Turn the short way round.
      while (key.tr - key.rot > QUARTER / 2) key.tr -= QUARTER;
      while (key.tr - key.rot < -QUARTER / 2) key.tr += QUARTER;
      this.colour(key, this.paintOf(t), 4.5);
      if (quick) this.settle(key); else { key.hold = wait(t); key.rest = false; }
      return key;
    };
    const fall = (n: { t: Target; id: string }) => aim(this.born(n.t, n.t.y - (how === 'flow' ? 46 : this.first ? 30 + this.chance() * this.h * .7 : 28 + this.chance() * 50)), n);
    const drop = (key: Key) => { key.ta = 0; key.ts = key.s * .4; key.hold = now + (quick ? 0 : this.chance() * 90); key.rest = false; if (!quick) out.push(key); };
    const across = (a: Key, b: Key) => a.x - b.x || a.y - b.y, along = (a: { t: Target }, b: { t: Target }) => a.t.x - b.t.x || a.t.y - b.t.y;
    let keep: Key[] = [];
    if (!live.length) keep = targets.map(fall);
    else if (how !== 'view') {
      const held = new Map(live.map(key => [key.id, key])), fresh: typeof targets = [];
      for (const n of targets) { const key = held.get(n.id); if (key) { held.delete(n.id); keep.push(aim(key, n)); } else fresh.push(n); }
      const free = how === 'flow' ? [] : [...held.values()].sort(across);
      if (how !== 'flow') fresh.sort(along);
      fresh.forEach((n, i) => keep.push(i < free.length ? aim(free[i]!, n) : fall(n)));
      (how === 'flow' ? [...held.values()] : free.slice(fresh.length)).forEach(drop);
    } else {
      // Keys keep their colour, or at least their tool, when both pictures have it.
      const seen = new Set(live.map(key => key.t?.ink)), by = targets.every(n => seen.has(n.t.ink)) ? (t: Target | null) => t?.ink ?? '' : (t: Target | null) => t?.tool ?? '';
      const a = grouped(live, key => by(key.t)), b = grouped(targets, n => by(n.t)), spare = [...a].filter(([name]) => !b.has(name)).flatMap(([, own]) => own);
      for (const [name, wanted] of b) {
        wanted.sort(along);
        const own = (a.get(name) ?? spare.splice(0)).sort(across);
        if (!own.length) keep.push(...wanted.map(fall));
        else if (own.length >= wanted.length) {
          const used = new Set<number>();
          wanted.forEach((n, j) => { const i = Math.floor((j + .5) * own.length / wanted.length); used.add(i); keep.push(aim(own[i]!, n)); });
          own.forEach((key, i) => { if (!used.has(i)) { aim(key, wanted[Math.min(wanted.length - 1, Math.floor(i * wanted.length / own.length))]!); key.leaves = true; key.id = ''; if (!quick) out.push(key); } });
        } else own.forEach((key, i) => {
          // One key splits into as many as the new picture needs.
          const part = wanted.slice(Math.ceil(i * wanted.length / own.length), Math.ceil((i + 1) * wanted.length / own.length)), z = Math.ceil(Math.sqrt(part.length)), { x, y, s } = key;
          part.forEach((n, e) => { const copy = e ? { ...key } : key; copy.x = x + ((Math.floor(e / z) + .5) / z - .5) * s; copy.y = y + ((e % z + .5) / z - .5) * s; copy.s = copy.w = s / z * .92; keep.push(copy); aim(copy, n); });
        });
      }
      spare.forEach(drop);
    }
    this.keys = quick ? keep : [...out, ...keep];
    this.first &&= !targets.length; this.relight(quick); this.wake();
  }

  /** A pan moves every key with the hand, so nothing lags behind it. */
  shift(dx: number) { for (const key of this.keys) key.x += dx; this.wake(); }
  /** Dims every key that fails the test. Null lights them all. */
  light(test: Test) { this.test = test; this.relight(still()); this.wake(); }
  /** The part under the pointer gets an edge. */
  point(area: Area | null) { if (this.hot !== area) { this.hot = area; this.wake(); } }
  /** A press pushes the keys around it, and their springs bring them back. */
  push(x: number, y: number) {
    if (still()) return;
    const reach = Math.min(190, this.w * .24);
    for (const key of this.keys) { const dx = key.x - x, dy = key.y - y, d = Math.hypot(dx, dy); if (d < reach) { const f = (1 - d / reach) ** 2 * 520 / (d + 6); key.vx += dx * f; key.vy += dy * f; key.rest = false; } }
    this.wake();
  }
  destroy() { cancelAnimationFrame(this.frame); this.frame = 0; this.w = 0; empty(this.canvas); for (const cover of [...this.dark?.children ?? []]) discard(cover); }

  private chance() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff; }
  private paintOf(t: Target): Paint { return { ink: t.ink, b: t.a ?? 1, ...(t.split ? { split: t.split.ink, at: t.split.at } : {}), ...(t.outline ? { edge: t.outline } : {}), ...(t.hollow ? { hollow: true } : {}) }; }
  private born(t: Target, y: number): Key { return { x: t.x, y, vx: 0, vy: 0, s: t.s, w: t.w ?? t.s, a: 0, rot: t.rot ?? 0, tx: t.x, ty: t.y, ts: t.s, tw: t.w ?? t.s, ta: 1, tr: t.rot ?? 0, paint: this.paintOf(t), from: null, k: 1, pace: 5, hold: 0, rest: false, leaves: false, t, id: '' }; }
  private settle(key: Key) { Object.assign(key, { x: key.tx, y: key.ty, s: key.ts, w: key.tw, a: key.ta, rot: key.tr, vx: 0, vy: 0, k: 1, from: null, hold: 0, rest: true }); }
  private colour(key: Key, paint: Paint, pace: number) { if (same(key.paint, paint)) return; key.from = key.k < .5 && key.from ? key.from : key.paint; key.paint = paint; key.k = 0; key.pace = pace; key.rest = false; }
  private relight(quick: boolean) {
    for (const key of this.keys) if (key.t && key.ta) {
      const own = this.paintOf(key.t), { edge: _, ...plain } = own, off = !!this.test && !this.test(key.t);
      this.colour(key, off ? { ...plain, b: own.b * .17 } : own, 10);
      if (quick) { key.k = 1; key.from = null; key.rest = true; }
    }
  }
  private wake() { if (this.w && !this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.step); } }
  private ink(name: string): Rgb { let c = this.inks.get(name); if (!c) { c = this.resolve(name); this.inks.set(name, c); } return c; }
  private radius(w: number) { return Math.max(1, Math.min(7 * this.ratio, w * .14)); }
  private sheet(w: number, h = w): Sprite { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  private sprite(name: string, make: () => Sprite) { let s = this.sprites.get(name); if (!s) { s = make(); this.sprites.set(name, s); } return s; }
  private grain() {
    return this.sprite('grain', () => {
      const c = this.sheet(96), g = c.getContext('2d')!, d = g.createImageData(96, 96); let s = 9;
      for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; d.data[i] = d.data[i + 1] = d.data[i + 2] = (s >> 16) % 256; d.data[i + 3] = 4; }
      g.putImageData(d, 0, 0); return c;
    });
  }
  /** A dark key. Light falls from the top left, so the keys get darker toward the bottom right. */
  private unlit(w: number, tone: number) {
    return this.sprite(`dark${w}:${tone}`, () => {
      const r = this.ratio, big = w > 9 * r, o = big ? r : r * .6, p = Math.ceil(3 * r), radius = this.radius(w), c = this.sheet(w + p * 2), g = c.getContext('2d')!, body = mix(this.ink('unlit-high'), this.ink('unlit-low'), tone / 16), lift = this.ink('shine');
      g.fillStyle = css(this.ink('gap'), .92); g.beginPath(); g.roundRect(p - o, p - o, w + o * 2.7, w + o * 3.1, radius + o); g.fill();
      const f = g.createLinearGradient(p, p, p + w, p + w); f.addColorStop(0, css(mix(body, [0, 0, 0], .05))); f.addColorStop(1, css(mix(body, lift, .015)));
      g.fillStyle = f; g.beginPath(); g.roundRect(p, p, w, w, radius); g.fill();
      if (big) {
        g.fillStyle = g.createPattern(this.grain(), 'repeat')!; g.fill();
        const e = g.createLinearGradient(p, p, p + w * .55, p + w * .55); e.addColorStop(0, css(lift, .15)); e.addColorStop(.6, css(lift, .075)); e.addColorStop(1, css(lift, 0));
        g.lineWidth = r; g.strokeStyle = e; g.beginPath(); g.roundRect(p + r * .5, p + r * .5, w - r, w - r, Math.max(0, radius - r * .5)); g.stroke();
      }
      c.pad = p; return c;
    });
  }
  private face(g: CanvasRenderingContext2D, name: string, b: number, x: number, w: number, h: number) {
    const c = this.ink(name), light = (c[0] * .3 + c[1] * .59 + c[2] * .11) / 255, deep = mix([0, 0, 0], c, .27), shade = (v: Rgb) => b >= 1 ? v : mix(deep, v, Math.max(0, b) ** .85);
    const core = shade(mix(c, [255, 252, 236], light < .45 ? .2 : .4)), body = shade(c), q = g.createRadialGradient(h / 2, h / 2, 0, h / 2, h / 2, h * .68);
    q.addColorStop(0, css(core)); q.addColorStop(.16, css(core)); q.addColorStop(.46, css(mix(core, body, .55))); q.addColorStop(.72, css(body)); q.addColorStop(1, css(shade(mix(c, [0, 0, 0], .13))));
    g.fillStyle = q; g.fillRect(x, 0, w, h);
  }
  private lit(p: Paint, w: number) {
    return this.sprite(`${p.ink}|${p.b.toFixed(2)}|${p.split ?? ''}|${p.at?.toFixed(2) ?? ''}|${p.edge ?? ''}|${p.hollow ?? ''}|${w}`, () => {
      const c = this.sheet(w), g = c.getContext('2d')!, r = this.ratio, radius = this.radius(w);
      const ring = (ink: string) => { const l = Math.max(r, Math.min(2 * r, w * .09)); g.lineWidth = l; g.strokeStyle = css(this.ink(ink)); g.beginPath(); g.roundRect(l / 2, l / 2, w - l, w - l, Math.max(0, radius - l / 2)); g.stroke(); };
      if (p.hollow) { ring(p.ink); return c; }
      g.save(); g.beginPath(); g.roundRect(0, 0, w, w, radius); g.clip();
      if (p.split) { const z = Math.round(w * (p.at ?? .5)); this.face(g, p.ink, p.b, 0, z, w); this.face(g, p.split, p.b, z, w - z, w); } else this.face(g, p.ink, p.b, 0, w, w);
      g.restore();
      if (w > 9 * r) { const lift = this.ink('shine'), q = g.createLinearGradient(0, 0, 0, w); q.addColorStop(0, css(lift, .34)); q.addColorStop(1, css(lift, .12)); g.lineWidth = r; g.strokeStyle = q; g.beginPath(); g.roundRect(r * 1.2, r * 1.2, w - r * 2.4, w - r * 2.4, Math.max(0, radius - r * 1.2)); g.stroke(); }
      if (p.edge) ring(p.edge);
      return c;
    });
  }
  /** A short spill of light around a key at full brightness. */
  private halo(p: Paint, w: number) {
    return this.sprite(`halo${p.ink}:${w}`, () => {
      const n = Math.round(Math.min(7 * this.ratio, w * .2)), pad = n * 2, c = this.sheet(w + pad * 2), g = c.getContext('2d')!;
      g.shadowColor = css(mix(this.ink(p.ink), [0, 0, 0], .3), .5); g.shadowBlur = n * 1.5; g.shadowOffsetX = 4000; g.fillStyle = '#000'; g.beginPath(); g.roundRect(pad - 4000, pad, w, w, this.radius(w)); g.fill();
      c.pad = pad; return c;
    });
  }

  /** Another view gets its dark keys in frames of their own, and then the lit keys fly. */
  private layBed(bed: Place[], wipe: boolean, now: number) {
    if (!this.dark) return;
    const places = `${bed.length}:${bed.length ? JSON.stringify(bed) : ''}`;
    if (places === this.places) return;
    this.places = places; if (this.laying) discard(this.laying.cover);
    const cover = document.createElement('div'), next = this.sheet(this.canvas.width, this.canvas.height);
    cover.hidden = true; cover.append(next); this.dark.append(cover);
    this.laying = { bed, at: 0, cover, g: next.getContext('2d')!, wipe: wipe && this.dark.childElementCount > 1, since: now };
    if (!wipe) { this.lay(Infinity); this.reveal(); }
  }
  /** Paints dark keys for at most this many milliseconds. True when all are there. */
  private lay(time: number) {
    const own = this.laying!, { bed, g } = own, r = this.ratio, end = performance.now() + time;
    for (; own.at < bed.length && (own.at % 32 || performance.now() < end); own.at++) {
      const { x, y, s, rot } = bed[own.at]!, w = Math.max(1, Math.round(s * r)), u = clamp(x / this.w), v = clamp(y / this.h), tone = Math.round(clamp(v * .72 + u * .36 * (1 - v * .6)) * 16), k = this.unlit(w, tone), pad = k.pad!;
      if (rot) { g.save(); g.translate(x * r, y * r); g.rotate(rot); g.drawImage(k, -w / 2 - pad, -w / 2 - pad); g.restore(); } else g.drawImage(k, Math.round((x - s / 2) * r) - pad, Math.round((y - s / 2) * r) - pad);
    }
    return own.at >= bed.length;
  }
  /** The new dark keys come in from left to right over the old ones. The page moves them and not the canvas, so the wipe costs no paint. */
  private reveal() {
    const { cover, wipe } = this.laying!, old = [...this.dark!.children].filter(node => node !== cover), clear = () => { for (const node of old) discard(node); delete cover.dataset.wipe; };
    this.laying = null; cover.hidden = false;
    if (!wipe) { clear(); return; }
    cover.dataset.wipe = '';
    const time = { duration: 480, easing: 'cubic-bezier(.4, 0, .6, 1)' }, still = { transform: 'none' };
    cover.firstElementChild!.animate([{ transform: 'translateX(140%)' }, still], time);
    cover.animate([{ transform: 'translateX(-100%)' }, still], time).onfinish = clear;
  }

  /** The face of a key at rest, and its spill of light when it is at full brightness. */
  private faces(p: Paint, w: number) {
    let own = (p.faces ??= new Map()).get(w);
    if (!own) { own = [this.lit(p, w), p.b >= 1 && !p.hollow && w > 13 * this.ratio ? this.halo(p, w) : null]; p.faces.set(w, own); }
    return own;
  }
  private plain(p: Paint) { return p.plain ??= css(p.b >= 1 ? this.ink(p.ink) : mix(mix([0, 0, 0], this.ink(p.ink), .27), this.ink(p.ink), p.b ** .85)); }
  private put(key: Key) {
    const { g, ratio: r } = this, a = clamp(key.a), t = key.t;
    if (a < .01 || key.s < .4) return;
    if (t && (t.round || t.w)) {
      const s = key.s * r;
      g.globalAlpha = a; g.fillStyle = this.plain(key.paint); g.beginPath(); g.roundRect((key.x - key.s / 2) * r, (key.y - key.s / 2) * r, Math.max(s, key.w * r), s, s / 2); g.fill();
      return;
    }
    const w = Math.max(1, Math.round(key.ts * r)), size = key.leaves || !key.ta ? Math.max(1, Math.round(key.s * r)) : w;
    // A key that flies lifts from the board and throws a shadow. It is one plain colour until it slows down, because a face costs three times the paint.
    const up = Math.min(1, Math.hypot(key.vx, key.vy) / 650), s = key.s * (1 + .12 * up) * r, x = key.x * r, y = (key.y - up * Math.min(6, key.s * .3)) * r;
    if (up > .06 && key.s > 6) { g.globalAlpha = .42 * up * a; g.fillStyle = css(this.ink('gap')); g.fillRect(x - s / 2 + 2 * r * up, y - s / 2 + up * Math.min(9, key.s * .5) * r + r, s, s); }
    const turned = Math.abs(key.rot) > .001;
    if (turned) { g.save(); g.translate(x, y); g.rotate(key.rot); }
    const at = turned ? [-s / 2, -s / 2] as const : [x - s / 2, y - s / 2] as const;
    g.globalAlpha = a;
    if (up > .15 && !key.paint.hollow) { g.fillStyle = this.plain(key.k < .5 && key.from ? key.from : key.paint); g.fillRect(at[0], at[1], s, s); }
    else {
      if (key.k < 1 && key.from) { g.drawImage(this.faces(key.from, size)[0], at[0], at[1], s, s); g.globalAlpha = a * key.k; }
      g.drawImage(this.faces(key.paint, size)[0], at[0], at[1], s, s);
    }
    if (turned) g.restore();
  }
  /** A key at rest lies on whole pixels. All spills of light are under all faces. */
  private rest(keys: Key[]) {
    const { g, ratio: r } = this;
    g.globalAlpha = 1;
    for (const face of [1, 0] as const) for (const key of keys) {
      const w = Math.max(1, Math.round(key.ts * r)), image = this.faces(key.paint, w)[face];
      if (!image) continue;
      const pad = face ? image.pad! : 0;
      if (key.rot) { g.save(); g.translate(key.x * r, key.y * r); g.rotate(key.rot); g.drawImage(image, -w / 2 - pad, -w / 2 - pad); g.restore(); } else g.drawImage(image, Math.round((key.x - key.s / 2) * r) - pad, Math.round((key.y - key.s / 2) * r) - pad);
    }
  }

  private step = (now: number) => {
    this.frame = 0;
    const { g, ratio: r } = this, dt = clamp((now - this.last) / 1000, .001, .034);
    this.last = now;
    if (this.laying) {
      const { since } = this.laying;
      if (this.laying.at >= this.laying.bed.length) { this.reveal(); for (const key of this.keys) if (key.hold >= since) key.hold += now - since; } else this.lay(8);
      this.frame = requestAnimationFrame(this.step);
      return;
    }
    let moving = false, gone = false;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.draw < 1) { this.draw = Math.min(1, this.draw + dt * 2); moving = true; }
    const half = dt / 2, ease = 1 - Math.exp(-dt * 9), rise = 1 - Math.exp(-dt * 14);
    for (const key of this.keys) {
      if (key.rest) continue;
      if (now < key.hold) { moving = true; continue; }
      for (let q = 0; q < 2; q++) { key.vx += ((key.tx - key.x) * 105 - key.vx * 15.5) * half; key.vy += ((key.ty - key.y) * 105 - key.vy * 15.5) * half; key.x += key.vx * half; key.y += key.vy * half; }
      key.s += (key.ts - key.s) * ease; key.w += (key.tw - key.w) * ease; key.a += (key.ta - key.a) * (key.ta ? rise : ease * 1.3); key.rot += (key.tr - key.rot) * ease; key.k = Math.min(1, key.k + dt * key.pace);
      if (Math.abs(key.vx) + Math.abs(key.vy) < 3 && Math.abs(key.tx - key.x) + Math.abs(key.ty - key.y) < .12 && Math.abs(key.ts - key.s) < .12 && Math.abs(key.tw - key.w) < .2 && Math.abs(key.tr - key.rot) < .01 && key.k >= 1 && (key.ta ? key.a > .98 : key.a < .02)) {
        this.settle(key);
        if (key.leaves || !key.ta) { key.t = null; gone = true; }
      } else moving = true;
    }
    if (gone) this.keys = this.keys.filter(key => key.t);
    const shapes = (key: Key) => !!(key.t?.round || key.t?.w);
    this.rest(this.keys.filter(key => key.rest && key.s >= .4 && !shapes(key)));
    g.imageSmoothingEnabled = false;
    for (const key of this.keys) if (!key.rest || shapes(key)) this.put(key);
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 1;
    const e = this.draw >= 1 ? 1 : this.draw <= 0 ? 0 : 1 - (1 - this.draw) ** 3;
    if (e) for (const { kind, a, b, ink, width = 1, dash } of this.lines) {
      g.strokeStyle = css(this.ink(ink ?? 'tick')); g.lineWidth = width * r; g.setLineDash(dash ? dash.map(v => v * r) : []); g.beginPath();
      if (kind === 'ring') g.arc(a[0] * r, a[1] * r, b[0] * r, -QUARTER, -QUARTER + Math.PI * 2 * e);
      else { const flat = a[1] === b[1] ? .5 : 0; g.moveTo(a[0] * r, Math.round(a[1] * r) + flat); g.lineTo((a[0] + (b[0] - a[0]) * e) * r, Math.round((a[1] + (b[1] - a[1]) * e) * r) + flat); }
      g.stroke();
    }
    g.setLineDash([]);
    if (this.hot) {
      const h = this.hot; g.lineWidth = 1.5 * r; g.strokeStyle = css(this.ink('shine'), .8); g.beginPath();
      if ('cx' in h) { g.arc(h.cx * r, h.cy * r, h.r1 * r, h.a0, h.a1); g.arc(h.cx * r, h.cy * r, h.r0 * r, h.a1, h.a0, true); g.closePath(); } else g.roundRect(h.x * r, h.y * r, h.w * r, h.h * r, Math.min(6, h.w * .2) * r);
      g.stroke();
    }
    if (moving && this.w) this.frame = requestAnimationFrame(this.step);
  };
}
