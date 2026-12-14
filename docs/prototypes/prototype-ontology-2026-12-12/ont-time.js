'use strict';
// Time is one axis: the year strip. The past is history, the bone line is now, and the hatched zone is the future.
// Scrub reads a range or the future. Ghost on Days. Race plays the strip against a second slice.

// ---- The hatched future: the next seven days on the same axis as the reset line of Left -------------------------------------
const fut = el('div', 'fut', '<canvas id="tf"></canvas><span class="nw">Now</span><span class="sd">7d</span>'); fut.tabIndex = 0; fut.setAttribute('role', 'slider'); fut.setAttribute('aria-label', 'The next seven days. Scrub to read the estimate'); $('.time').append(fut);
const tf = $('#tf'), tfg = tf.getContext('2d'), FUT = { x: null }, fl = el('i', 'fl'); $('.labels').after(fl);
const fx2 = (h, w) => 6 + Math.log10(1 + 2 * h) / Math.log10(337) * (w - 12), fh = (x, w) => (10 ** (Math.max(0, Math.min(1, (x - 6) / (w - 12))) * Math.log10(337)) - 1) / 2;
function futurePaint() {
  const w = tf.clientWidth, h = tf.clientHeight, r = devicePixelRatio || 1; if (!w || !h) return; tf.width = w * r; tf.height = h * r; tfg.setTransform(r, 0, 0, r, 0, 0);
  tfg.strokeStyle = '#242427'; tfg.lineWidth = 1; tfg.beginPath(); for (let x = -h; x < w; x += 7) { tfg.moveTo(x, h); tfg.lineTo(x + h, 0); } tfg.stroke();
  for (const p of predAll()) { const y = 8 + p.k * 10; tfg.fillStyle = '#6b6862'; tfg.fillRect(Math.round(fx2(p.reset, w)), y - 3, 1, 7);
    if (p.state === 'show') { const xa = fx2(p.t20, w), xb = fx2(p.end, w), n = Math.max(1, Math.round((xb - xa) / 6.5)); tfg.fillStyle = p.v <= 10 ? CORAL : BONE; tfg.globalAlpha = .5; for (let j = 0; j < n; j++) tfg.fillRect(Math.round(xa + j * (xb - xa) / n), y - 2, 5, 5); tfg.globalAlpha = 1; } }
  if (FUT.x !== null) { tfg.fillStyle = BONE; tfg.fillRect(Math.round(FUT.x), 0, 1, h); }
}
const futRows = hrs => predAll().map(p => { const w = WIN[p.k], txt = p.state === 'fresh' ? 'Fresh window' : p.state === 'few' ? 'Needs 3 sessions' : hrs >= p.reset ? 'Reset first' : p.state === 'clears' ? 'Likely clears reset' : hrs < p.t20 ? 'Not yet' : hrs <= p.t80 ? 'Possibly empty' : 'Likely empty'; return `<dt>${w.name}, ${w.label}</dt><dd>${txt}</dd>`; }).join('');
function futLine(hrs) { const g = window.leftGeo, on = hrs !== null && S.page === 'overview' && S.scene === 'left' && g; fl.style.opacity = on ? 1 : 0; if (on) { fl.style.transform = `translateX(${g.x0 + Math.log10(1 + hrs * 2) / Math.log10(337) * g.gw}px)`; fl.style.top = g.ax - 70 + 'px'; fl.style.height = '140px'; } }
function futScrub(x, cx, cy) { const w = tf.clientWidth, hrs = fh(x, w); FUT.x = Math.max(0, Math.min(w, x)); futurePaint(); futLine(hrs); wbTip(`<b>In ${hrs < .02 ? '0m' : inH(hrs)}, estimate</b><dl>${futRows(hrs)}</dl>`, cx - 250, cy - 150); fut.setAttribute('aria-valuetext', `In ${inH(hrs)}`); }
function futClear() { FUT.x = null; futurePaint(); futLine(null); wbTipOff(); }
let futDown = false; const futX = e => e.clientX - tf.getBoundingClientRect().left;
fut.addEventListener('pointerdown', e => { e.stopPropagation(); futDown = true; fut.setPointerCapture(e.pointerId); futScrub(futX(e), e.clientX, e.clientY); });
fut.addEventListener('pointermove', e => futScrub(futX(e), e.clientX, e.clientY));
fut.addEventListener('pointerup', e => { futDown = false; if (!fut.matches(':hover')) futClear(); }); fut.addEventListener('pointerleave', () => { if (!futDown) futClear(); });
fut.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); const r = fut.getBoundingClientRect(), x = (FUT.x ?? 0) + (e.key === 'ArrowLeft' ? -8 : 8); futScrub(Math.max(0, Math.min(tf.clientWidth, x)), r.left + x, r.top); } else if (e.key === 'Escape' && FUT.x !== null) { e.stopPropagation(); futClear(); } });
fut.addEventListener('blur', () => futClear());
new ResizeObserver(futurePaint).observe(fut);

// ---- Race: the strip plays the selected range against a second slice, in two lanes on the stage ---------------------------
// The second slice is a range pinned with Shift and a drag on the strip, or the period just before this one.
const RACE = { on: false, b: null, pin: null, n: [0, 0] };
const raceKey = () => RP.on && RACE.on ? 'race' : null;
function raceSlice() { const len = S.to - S.from + 1; let b = RACE.pin ? { ...RACE.pin } : { from: S.from - len, to: S.from - 1 }; b.to = Math.min(b.to, b.from + len - 1); if (b.from < 0 || (b.from === S.from && b.to === S.to)) return null; return b; }
const winB = el('i', 'winb'); $('.time').append(winB);
function placeB() { const b = RP.on && RACE.on ? RACE.b : RACE.pin, bw = tc.clientWidth / 365; winB.style.display = b ? 'block' : 'none'; if (b) { winB.style.left = 20 + b.from * bw + 'px'; winB.style.width = Math.max(4, (b.to - b.from + 1) * bw) + 'px'; } }
const time2 = time; time = function () { time2(); placeB(); futurePaint(); };
// Race geometry: two lanes of day columns on one day axis. The current period is solid in tool colours, the compared period is a dashed bone outline.
const raceBins = (from, n) => Array.from({ length: n }, (_, i) => { const v = [0, 0]; for (const s of sessions) if (s.d === from + i && match(s)) v[s.tool] += wt(s); return v; });
const raceCnt = (v, u) => { const a = Math.round(v[0] / u), b = Math.round(v[1] / u); return a + b === 0 && v[0] + v[1] > 0 ? (v[0] >= v[1] ? [1, 0] : [0, 1]) : [a, b]; };
function raceUnit(A, B, rows, cap = 480) { const list = WB.usd ? NICEU : NICE; return list.find(u => { const all = [...A, ...B].map(v => raceCnt(v, u)); return Math.max(...all.map(q => q[0] + q[1])) <= rows && A.reduce((t, v) => t + raceCnt(v, u).reduce((x, y) => x + y), 0) <= cap; }) ?? list[list.length - 1]; }
function raceGeo() { const lenA = S.to - S.from + 1, x0 = W < 700 ? 120 : 200, x1 = W - (W < 700 ? 80 : 132), ax = 40, gap = 52, lh = Math.min(250, (H - 52 - ax - gap) / 2), top = Math.max(52, (H - 2 * lh - gap - ax) / 2 - 8), cw = (x1 - x0) / lenA, g = cw > 14 ? 3 : cw > 5 ? 2 : 1, c = Math.max(2, Math.min(34, cw - g)), pitch = c + g; return { lenA, x0, x1, top, ax, gap, lh, cw, g, c, pitch, rows: Math.max(1, Math.floor((lh - 12) / pitch)), laneTop: [top, top + lh + gap] }; }
rpStart = function () {
  if (RP.on || S.from === S.to) return; const b = raceSlice(); RP.on = true; RACE.on = !!b; RACE.b = b;
  if (b) { const G = raceGeo(); RACE.A = raceBins(S.from, G.lenA); RACE.B = raceBins(b.from, b.to - b.from + 1); RACE.u = raceUnit(RACE.A, RACE.B, G.rows); }
  WB.unit = RACE.on ? RACE.u : unit; WB.most = mostOf(); RP.from = S.from; RP.to = S.to; RP.at = RP.from; placeB(); rpFrame();
};
const rpEnd1 = rpEnd; rpEnd = function () { RACE.on = false; rpEnd1(); placeB(); };
const upto = (bins, i) => bins.slice(0, i + 1).reduce((t, v) => t + v[0] + v[1], 0);
layouts.race = () => {
  const G = raceGeo(), { x0, x1, lh, cw, c, pitch, g: gp, laneTop } = G, u = RACE.u, cut = Math.min(RP.at - RP.from, G.lenA - 1), labels = []; P.forEach(hide); RACE.hit = [];
  let k = 0; for (let i = 0; i <= cut; i++) { const [n0, n1] = raceCnt(RACE.A[i], u), x = x0 + (i + .5) * cw, base = laneTop[0] + lh; for (let j = 0; j < n0 + n1 && k < 1000; j++, k++) { aim(P[k], x, base - (j + .5) * pitch, c, TOOLS[j < n0 ? 0 : 1][1]); RACE.hit[k] = i; }
    if (RACE.B[i]) { const m = raceCnt(RACE.B[i], u).reduce((a, b) => a + b, 0); if (m) ghosts.push({ k: 'rect', x: x - c / 2, y: laneTop[1] + lh - m * pitch + gp / 2, w: c, h: m * pitch - gp }); } }
  [0, 1].forEach(l => lines.push([x0, laneTop[l] + lh + .5, x1, laneTop[l] + lh + .5])); const px = Math.round(x0 + (cut + .5) * cw) + .5; lines.push([px, laneTop[0] - 6, px, laneTop[1] + lh + 6, 2]);
  const tA = upto(RACE.A, cut), tB = upto(RACE.B, Math.min(cut, RACE.B.length - 1)), d = tB ? Math.round((tA - tB) / tB * 100) : null, b = RACE.b;
  [0, 1].forEach(l => { const a = l ? b : { from: RP.from, to: RP.to }; labels.push({ id: 'rl' + l, x: 24, y: laneTop[l] + lh - 40, cls: 'stack', html: `<b${l ? ' style="color:var(--muted)"' : ''}>${l ? 'Before' : 'This period'}</b><span>${sd(START + a.from * DAY)} to ${sd(START + a.to * DAY)}</span>` });
    labels.push({ id: 're' + l, x: x1 + 14, y: laneTop[l] + lh - 30, cls: 'stack', html: `<b class="big" style="font-size:26px;${l ? 'color:var(--muted)' : ''}">${short(l ? tB : tA)}</b>` }); });
  if (d !== null && cut > 0) labels.push({ id: 'rd', x: x1 + 14, y: laneTop[0] + lh + G.gap / 2 - 9, html: `<b>${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}%</b> ${d > 0 ? 'ahead' : d < 0 ? 'behind' : 'level'}` });
  const step = [1, 2, 5, 7, 10, 15, 20, 30, 50, 100].find(q => G.lenA / q <= 9) ?? 100; for (let i = 0; i < G.lenA; i += step) labels.push({ id: 'rx' + i, x: x0 + (i + .5) * cw, y: laneTop[1] + lh + 10, anchor: .5, cls: 'axis', html: i ? String(i + 1) : 'Day 1' });
  labels.push({ id: 'rn', x: x0, y: 20, cls: 'axis', html: `Day ${cut + 1} of ${G.lenA}` });
  return { caption: sq(), labels };
};
const tip2 = tip; tip = function () {
  if (!(S.page === 'overview' && raceKey())) { tip2(); return; } const n = $('.tip'); if (!hover || !mouse || RACE.hit[hover.i] === undefined) { n.classList.remove('on'); return; } const i = RACE.hit[hover.i], box = canvas.getBoundingClientRect(), A = RACE.A[i], B = RACE.B[i], tot = v => v[0] + v[1];
  n.innerHTML = `<b>Day ${i + 1}</b><dl><dt>${sd(START + (RP.from + i) * DAY)}</dt><dd>${short(tot(A))}</dd><dt>${B ? sd(START + (RACE.b.from + i) * DAY) : 'Before'}</dt><dd>${B ? short(tot(B)) : 'None'}</dd></dl>`; n.classList.add('on'); n.style.transform = `translate(${Math.min(innerWidth - 230, box.left + hover.x + 16)}px, ${Math.min(innerHeight - 120, box.top + hover.y + 14)}px)`;
};
// Shift and a drag on the strip pins the second slice. Shift and a click without a drag clears it.
$('.time').addEventListener('pointerdown', e => {
  if (!e.shiftKey || RP.on || e.target.closest('.fut, .rk') || e.target === rpBtn) return; e.stopImmediatePropagation(); e.preventDefault(); const b = tc.getBoundingClientRect(), at = ev => Math.max(0, Math.min(364, Math.floor((ev.clientX - b.left) / b.width * 365))), a = at(e); let moved = false;
  const mv = ev => { const i = at(ev); if (Math.abs(i - a) > 0) moved = true; RACE.pin = { from: Math.min(a, i), to: Math.max(a, i) }; placeB(); }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (!moved) RACE.pin = null; placeB(); sync(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}, true);
const sync2 = sync; sync = function () { sync2(); document.querySelector('.chips .rb')?.remove(); if (RACE.pin) { const q = RACE.pin, b = el('button', 'rb', `<i></i><bdi>vs ${q.from === q.to ? sd(START + q.from * DAY) : `${sd(START + q.from * DAY)} – ${sd(START + q.to * DAY)}`}</bdi><span aria-hidden="true">×</span>`); b.setAttribute('aria-label', 'Remove the second slice'); b.onclick = () => { RACE.pin = null; placeB(); sync(); }; $('.chips').append(b); } };

// ---- Ghost on Days: the tip adds your usual for that column ------------------------------------------------------------------
const tip3 = tip; tip = function () { tip3(); const n = $('.tip'); if (S.page !== 'overview' || S.scene !== 'days' || WB.days !== 'cols' || !hover?.u || !n.classList.contains('on') || !window.daysGhost) return; const g = window.daysGhost, u = g.us[Math.floor((hover.u.s.d - S.from) / g.step)]; if (u !== null && u !== undefined) n.innerHTML = n.innerHTML.replace('</dl>', `<dt>Usually ${g.step > 1 ? 'a week' : 'a day'}</dt><dd>${short(u)}</dd></dl>`); };
