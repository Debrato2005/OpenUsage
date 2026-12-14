'use strict';
// Ontology layer. Three nouns (Used, Plans, Others), one time axis (the year strip), five gestures
// (Scroll, Scrub, Pin, Ghost, Share). This file holds Scroll (chapters and pips), Pin (facts and
// the record day), Ghost on Left (rings and grids), predicted usage and the Left detail panel.

// ---- Scroll: the pips of the current chapter -----------------------------------------------------------
const pipsBox = $('#pips'); let lastPic = null, sayT = 0;
function pipsPaint() {
  if (lastPic !== pic()) { lastPic = pic(); pipsBox.classList.add('say'); clearTimeout(sayT); sayT = setTimeout(() => pipsBox.classList.remove('say'), 2200); }
  const c = chapOf(), list = PICS.filter(p => p[2] === c); pipsBox.hidden = list.length < 2;
  if (pipsBox.dataset.c !== c) { pipsBox.dataset.c = c; pipsBox.innerHTML = list.map(([k, n]) => `<button data-pic="${k}" aria-label="${n}"><i></i><span>${n}</span></button>`).join(''); }
  pipsBox.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.pic === pic()));
}
pipsBox.onclick = e => { const b = e.target.closest('[data-pic]'); if (b) setScene(b.dataset.pic); };
const sync0 = sync; sync = function () { sync0(); pipsPaint(); };

// ---- Pin: a click on the record day, the ring, or a spoke holds one day or one range --------------------
const pinTo = (a, b) => { if (PIN.a === a && PIN.b === b) PIN.a = PIN.b = null; else { PIN.a = a; PIN.b = b; } stats(); sync(); };
wbUnpin = function () { PIN.a = PIN.b = null; stats(); sync(); };
const unroll0 = unroll; unroll = function (a, b) { unroll0(a, b); stats(); };
const factPin = statNodes[2]; factPin.tabIndex = 0; factPin.setAttribute('role', 'button');
factPin.onclick = () => { if (factDay !== null) pinTo(factDay, factDay); };
factPin.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); factPin.click(); } };

// ---- Ghost on the rings: your usual is a dashed arc behind the solid one -----------------------------------
const usableOf = ai => Math.min(val(ai * 2), val(ai * 2 + 1));
function ringArc(k) {
  const gh = GH[k]; if (!gh) return ''; const r = 19.6, t = Math.min(.9995, gh.usual / 100) * Math.PI * 2;
  return `<path class="gh" d="M${19 + r} 19A${r} ${r} 0 ${t > Math.PI ? 1 : 0} 1 ${(19 + r * Math.cos(t)).toFixed(2)} ${(19 + r * Math.sin(t)).toFixed(2)}"/>`;
}
$('#left').innerHTML = WIN.map((w, k) => { const [label, v, r] = ACCOUNTS[w.ai][2][w.wi], low = v <= 10 ? 'low' : '';
  return `<button class="gauge" data-left data-k="${k}"><svg viewBox="0 0 38 38"><circle cx="19" cy="19" r="16"/>${ringArc(k)}<circle class="v ${low}" cx="19" cy="19" r="16" stroke-dasharray="100.5" stroke-dashoffset="${100.5 * (1 - v / 100)}"/></svg><span><b>${w.name}<i></i></b>${label}, ${r}</span><strong class="${low}">${v}%</strong></button>`; }).join('');
document.querySelectorAll('[data-left]').forEach(n => {
  n.onclick = () => setPage('accounts');
  const k = Number(n.dataset.k), show = e => { const gh = GH[k]; if (!gh) return; const b = n.getBoundingClientRect(); wbTip(`<b>Usually ${gh.usual}%</b><dl><dt>${WIN[k].name}, ${WIN[k].label}</dt><dd>${val(k)}% now</dd></dl>`, b.left - 220, b.top - 6); };
  n.onmouseenter = n.onfocus = show; n.onmouseleave = n.onblur = wbTipOff;
});
// Rings sort by what the account can still use: the lower of its five-hour and weekly window. The first one wears a marker.
function orderRings() { const g = rings(), rh = g[0]?.offsetHeight || 48; [0, 1].sort((a, b) => usableOf(b) - usableOf(a) || a - b).flatMap(ai => [ai * 2, ai * 2 + 1]).forEach((k, i) => { g[k].style.transform = `translateY(${i * rh}px)`; g[k].toggleAttribute('data-first', i === 0); }); $('#left').style.height = g.length * rh + 'px'; }
const side1 = side; side = function () { side1(); orderRings(); };
const paintRing0 = paintRing; paintRing = function (k) { paintRing0(k); orderRings(); };
orderRings();

// ---- Predicted usage (prototype only, an estimate) -------------------------------------------------------------
// A burn rate from the elapsed part of the window, a spread of rates, then P20 and P80 of the time to empty.
// Hidden with fewer than three sessions behind it, with the window above 92% left, or with a range wider than the time to reset.
const sessionsBehind = () => sessions.filter(s => s.tool === 1 && s.at > NOW - 168 * HOUR && s.at <= NOW).length;
function predict(k) {
  const w = WIN[k], five = w.kind === 'five', reset = (five ? w.a5.five : w.a5.week)[1], len = five ? 5 : 168, v = val(k), n = sessionsBehind(), base = { k, n, v, reset };
  if (v > 92) return { ...base, state: 'fresh' }; if (n < 3) return { ...base, state: 'few' };
  const el = Math.max(.25, len - reset), rate = Math.max(.05, (100 - v) / el), t20 = v / (rate * (1.28 + .3 * hash('ph' + k))), t80 = v / (rate * (.62 + .2 * hash('pl' + k)));
  return { ...base, state: t80 - t20 > reset || t20 >= reset ? 'clears' : 'show', t20, t80, end: Math.min(t80, reset) };
}
const predAll = () => WIN.map((_, k) => predict(k)), predRange = p => `${inH(p.t20)} to ${p.t80 >= p.reset ? 'reset' : inH(p.t80)}`;
const predHTML = p => { const w = WIN[p.k]; return p.state === 'clears' ? `<b>${w.name}, ${w.label}</b><dl><dt>Estimate</dt><dd>Likely clears reset</dd></dl>` : `<b>${w.name}, ${w.label}</b><dl><dt>Runs out in</dt><dd>${predRange(p)}</dd><dt>Estimate</dt><dd>P20 to P80</dd><dt>From</dt><dd>${p.n} sessions</dd></dl>`; };
const predTip = h => { const p = h.pred !== undefined ? predict(h.pred) : null; return p ? predHTML(p) : ''; };
const predRefresh = () => { if (S.page === 'overview' && S.scene === 'left' && !RP.on) go(0); if (typeof futurePaint === 'function') futurePaint(); };

// ---- The Left picture: four windows, the reset axis, the usual as a dashed row, the predicted band ----------------
layouts.left = () => {
  const gc = 4, gap = W < 700 ? 22 : 40, top = 24, foot = W < 700 ? 118 : 150, c = Math.min((W - 48 - gap * (gc - 1)) / gc / 10, (H - top - 40 - foot - 88) / 10), gw = gc * 10 * c + (gc - 1) * gap, x0 = (W - gw) / 2, bh = 10 * c + 88, y0 = Math.max(top, (H - 40 - foot - bh) / 2), ax = y0 + bh + (W < 700 ? 74 : 92), labels = [], pr = predAll();
  window.leftGeo = { x0, y0, c, gap, bh, gc, ax, gw }; const px = h => x0 + Math.log10(1 + h * 2) / Math.log10(1 + 168 * 2) * gw; P.forEach(p => { p.pred = undefined; });
  lines.push([x0, ax, x0 + gw, ax]); for (const [h, n] of [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']]) { lines.push([px(h), ax - 3, px(h) + .5, ax + 3]); labels.push({ id: 'x' + h, x: px(h), y: ax + 10, anchor: h === 0 ? 0 : h === 168 ? 1 : .5, cls: 'axis', html: n }); }
  pr.map(p => ({ p, h: p.reset })).sort((a, b) => a.h - b.h).forEach(({ p }, i) => { const w = WIN[p.k], up = i % 2 ? 44 : 22; lines.push([px(p.reset), ax - up, px(p.reset), ax, 1]); labels.push({ id: 'r' + p.k, x: px(p.reset), y: ax - up - 20, anchor: i === 3 ? 1 : .5, cls: p.state === 'clears' ? 'tp' : '', html: `<b class="${val(p.k) <= 10 ? 'low' : ''}">${w.name}</b> <span>${w.label}</span>`, tip: p.state === 'clears' ? predHTML(p) : null }); });
  const used = []; let at = 400;
  WIN.forEach((w, k) => { const gx = x0 + k * (10 * c + gap), gy = y0, v = val(k), low = v <= 10, gh = GH[k], [label, , r] = ACCOUNTS[w.ai][2][w.wi];
    for (let j = 0; j < 100; j++) { const p = P[k * 100 + j], sx = gx + (j % 10 + .5) * c, sy = gy + 88 + (9 - Math.floor(j / 10) + .5) * c; j < v ? aim(p, sx, sy, c * .84, low ? '#ef7a68' : BONE) : aim(p, sx, sy, c * .84, '#3a3a3c', 1, 0, 1); }
    labels.push({ id: 'l' + k, x: gx, y: gy - 2, html: `<b class="big rl ${low ? 'low' : ''}"></b>` }, { id: 'm' + k, x: gx, y: gy + 36, html: `<b>${w.name}</b> <span>${label}</span>` }, { id: 'n' + k, x: gx, y: gy + 55, html: `<span>Resets in ${r}</span>` });
    if (gh) { const row = Math.max(0, Math.min(9, Math.floor((gh.usual - 1) / 10))), ry = gy + 88 + (9 - row) * c; ghosts.push({ k: 'rect', x: gx - 3, y: ry - 1, w: 10 * c + 6, h: c + 2 });
      labels.push({ id: 'gb' + k, x: gx - 3, y: ry - 1, cls: 'gh', html: `<span class="gbx" style="width:${10 * c + 6}px;height:${c + 2}px"></span>`, click: () => ghostOpen(k), tip: `<b>Usually ${gh.usual}%</b><dl><dt>${w.name}, ${w.label}</dt><dd>${v}% now</dd></dl>`, aria: `${w.name} ${w.label}, usually ${gh.usual}% left, ${Math.abs(v - gh.usual)} points ${v < gh.usual ? 'below' : 'above'} usual. Open comparison` }); }
    const p = pr[k]; if (p.state === 'show') { const xa = px(p.t20), xb = px(p.end), by = ax + 40 + k * 13, n = Math.max(1, Math.round((xb - xa) / 8)); for (let j = 0; j < n && at < 1000; j++, at++) { const q = P[at]; q.pred = k; aim(q, xa + (j + .5) * (xb - xa) / n, by, 6, v <= 10 ? '#ef7a68' : BONE, .42); used.push(q); }
      const right = xa < W / 2; labels.push({ id: 'pl' + k, x: right ? xb + 10 : xa - 10, y: by - 8, anchor: right ? 0 : 1, cls: 'axis', html: `<b>${w.name}</b> ${predRange(p)}` }); } });
  for (let i = at; i < 1000; i++) hide(P[i]);
  return { caption: 'One square, 1%', labels };
};
// Labels may carry a hover tip and an aria text. The base draw already handles the rest.
const draw1 = draw; draw = function (list) { draw1(list); for (const l of list) { const n = labelNodes.get(l.id); if (!n) continue; if (l.tip) { n.classList.add('tp'); n.onmouseenter = e => { const b = n.getBoundingClientRect(); wbTip(l.tip, b.left + 10, b.top - 80); }; n.onmouseleave = wbTipOff; if (n.tagName === 'BUTTON') n.onfocus = n.onmouseenter, n.onblur = wbTipOff; } } };

// ---- The Left detail: you against your usual, then your plan today ---------------------------------------------------------
const OTHERS = [12, 4, 26, 9];
function planToday(k) {
  const n = 214, hit = Math.round(n * OTHERS[k] / 100), cols = 25, s = 8, pitch = 10.56, rows = Math.ceil(n / cols), out = [];
  for (let i = 0; i < n; i++) out.push(`<rect x="${(i % cols) * pitch}" y="${Math.floor(i / cols) * pitch}" width="${s}" height="${s}" fill="${i < hit ? BONE : '#2c2c2e'}"/>`);
  return `<svg viewBox="0 0 264 ${rows * pitch}" role="img" aria-label="${hit} of ${n} users hit their cap earlier today">${out.join('')}</svg>`;
}
function detail() {
  const box = $('#odetail'), side = $('#oside'), k = GD.open; side.classList.toggle('detail', k !== null); box.hidden = k === null; if (k === null) { box.innerHTML = ''; delete box.dataset.k; return; }
  const w = WIN[k], gh = GH[k], v = val(k), d = v - gh.usual, fresh = box.dataset.k !== String(k); box.dataset.k = k;
  if (fresh || !box.querySelector('#gnum')) box.innerHTML = `<div class="ins"><h2><span>${w.name}, ${w.label}</span><button class="x" data-wb="close">Close</button></h2><div class="num"><span id="gnum"></span> <small>left now</small></div></div>
<div class="ins"><h2>You against your usual<span class="m">${gh.n} earlier windows</span></h2><dl><dt>Usually</dt><dd>${gh.usual}%</dd><dt>Difference</dt><dd id="gdif"></dd></dl><p class="dsub">At this point in the window</p>${dotsSVG(k)}<p class="dsub">Quota per token, 14 days</p><div class="wxs">${weatherSVG(k)}</div></div>
<div class="ins"><h2>Your plan today<span class="m"><i class="proto">Example</i></span></h2>${planToday(k)}<p class="cm">${OTHERS[k]}% of 214 on your plan hit their cap before reset, ±4 pts</p></div>`;
  rollPct($('#gnum'), v); $('#gdif').textContent = sgn(d) + ' pts'; if (fresh) weatherBind(k);
}
