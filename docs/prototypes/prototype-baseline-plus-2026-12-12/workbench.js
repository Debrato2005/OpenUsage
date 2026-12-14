'use strict';
// Workbench additions. Ten features, each on a surface that already exists.
// Part 1: Overview (Left, Live, Ghost, Weather, Replay, Records, Ring, Share).
const CORAL = '#ef7a68', AMBER = '#d9a650', HOLE = '#3a3a3c';
const sgn = n => (n < 0 ? '−' : n > 0 ? '+' : '') + Math.abs(n);
const med = l => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const qtl = (l, q) => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const wbTip = (html, x, y) => { const n = $('.tip'); n.innerHTML = html; n.classList.add('on'); n.style.transform = `translate(${Math.max(8, Math.min(innerWidth - 230, x))}px, ${Math.max(8, Math.min(innerHeight - 110, y))}px)`; }, wbTipOff = () => $('.tip').classList.remove('on');
const isField = t => !!t?.closest?.('input, textarea, select, [contenteditable]');
const atKey = (e, ...k) => k.includes(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey;

// ---- Live Workbench (WB-20): a reading moves only what changed --------------------------------
const WIN = ACCOUNTS.flatMap(([name], ai) => ACCOUNTS[ai][2].map((w, wi) => ({ k: ai * 2 + wi, ai, wi, name, kind: wi ? 'week' : 'five', label: w[0], a5: A5.find(x => x.name === name) })));
const val = k => ACCOUNTS[WIN[k].ai][2][WIN[k].wi][1];
const setVal = (k, v) => { const w = WIN[k], arr = w.kind === 'five' ? w.a5.five : w.a5.week; ACCOUNTS[w.ai][2][w.wi][1] = v; arr[0] = v; const last = w.a5.pts.find(p => p.h === 0); if (last) last[w.kind] = v; };
const LIVE = { n: 0, paused: /[?&]paused/.test(location.search) };
function tickRead(a) { const now = performance.now(); if (a._r === undefined || a.read !== a._r) { a._b = a.read; a._t = now; } const s = a._b * 60 + Math.floor((now - a._t) / 1000); a._r = a.read = Math.floor(s / 60); return s; }
const readText = s => s < 5 ? 'Read just now' : s < 60 ? `Read ${s}s ago` : `Read ${ago(Math.floor(s / 60))}`;
function rollPct(node, v) { if (!node.dataset.r) { node.textContent = ''; node.dataset.r = 1; node.classList.add('rl'); } roll(node, v + '%'); const l = node.lastElementChild; if (l && l.className !== 'roll') l.style.color = 'inherit'; }
$('#left').innerHTML = ACCOUNTS.flatMap(([a, , w]) => w.map(([n, v, r]) => `<button class="gauge" data-left><svg viewBox="0 0 38 38"><circle cx="19" cy="19" r="16"/><circle class="v ${v <= 10 ? 'low' : ''}" cx="19" cy="19" r="16" stroke-dasharray="100.5" stroke-dashoffset="${100.5 * (1 - v / 100)}"/></svg><span><b>${a}<i></i></b>${n}, ${r}</span><strong class="${v <= 10 ? 'low' : ''}">${v}%</strong></button>`)).join('');
document.querySelectorAll('[data-left]').forEach(n => { n.onclick = () => setPage('accounts'); });
const rings = () => [...document.querySelectorAll('#left .gauge')];
function paintRing(k) { const g = rings()[k], v = val(k); rollPct(g.querySelector('strong'), v); g.querySelector('strong').classList.toggle('low', v <= 10); g.querySelector('.v').classList.toggle('low', v <= 10); g.querySelector('.v').style.strokeDashoffset = 100.5 * (1 - v / 100); }
function paintRead() { WIN.forEach((w, k) => { const s = w.a5.on ? tickRead(w.a5) : 0; const i = rings()[k]?.querySelector('b i'); if (i) i.textContent = readText(s); }); A5.forEach(a => { if (a.on && !WIN.some(w => w.a5 === a)) tickRead(a); const st = document.querySelector(`[data-acc="${a.id}"] .st`); if (st && S.page === 'accounts') st.textContent = a.busy ? 'Refreshing…' : a.on ? `Connected, ${ago(a.read)}` : `Signed out, ${ago(a.read)}`; }); }
function squareAim(k, j, v) { const g = window.leftGeo, p = P[k * 100 + j], x = g.x0 + (k % g.gc) * (10 * g.c + g.gap), y = g.y0 + Math.floor(k / g.gc) * g.bh, px = x + (j % 10 + .5) * g.c, py = y + 88 + (9 - Math.floor(j / 10) + .5) * g.c; if (j < v) aim(p, px, py, g.c * .84, v <= 10 ? CORAL : BONE); else aim(p, px, py, g.c * .84, HOLE, 1, 0, 1); return p; }
function moveSquares(k, o, v) { if (S.page !== 'overview' || S.scene !== 'left' || !window.leftGeo) return; const g = window.leftGeo, lo = Math.min(o, v), hi = Math.max(o, v); for (let j = 0; j < 100; j++) { if (j >= lo && j < hi) { const p = squareAim(k, j, v); p.hold = 0; if (!still) { p.y += (v < o ? -1 : 1) * g.c * 1.15; p.vy = 0; } } else if (j < lo && (o <= 10) !== (v <= 10)) squareAim(k, j, v); } }
function newReading() {
  const n = ++LIVE.n, ai = n % 2 ? 0 : 1, kf = ai * 2, kw = kf + 1, ch = [];
  const df = val(kf) > 3 ? 1 + (n * 7) % 3 : 0, dw = n % 3 === 0 && val(kw) > 5 ? 1 : 0;
  for (const [k, d] of [[kf, df], [kw, dw]]) if (d) { const o = val(k); setVal(k, o - d); ch.push([k, o, o - d]); }
  const a = WIN[kf].a5; a.read = 0; tickRead(a); paintRead();
  if (S.page === 'accounts') aPage();
  for (const [k, o, v] of ch) { paintRing(k); moveSquares(k, o, v); if (S.page === 'overview' && S.scene === 'left') { const b = labelNodes.get('l' + k)?.firstChild; if (b) { rollPct(b, v); b.classList.toggle('low', v <= 10); } } if (GD.open === k) detail(); }
  if (ch.length) { const b = statNodes[7].querySelector('strong'), l = LL(); roll(b, l[0]); statNodes[7].querySelector('small').textContent = l[1]; statNodes[7].className = parseInt(l[0]) <= 10 ? 'low' : ''; }
}
setInterval(() => { if (!LIVE.paused && !document.hidden && !RP.on) newReading(); }, 20000); setInterval(paintRead, 5000);

// ---- Ghost Mode (WB-21): the usual value at the same point in earlier windows ----------------
const GHOST_MIN = 2, WK = { Work: [6, [10, 40], [.9, 1.5]], Personal: [5, [5, 25], [.6, 1]] };
function earlier(w) {
  const a = w.a5, list = [];
  if (w.kind === 'five') { for (let k = 1; 5 * k <= 168; k++) { const p = a.pts.find(q => q.h === 5 * k); if (p) list.push(p.five); } return list; }
  const t = (168 - a.week[1]) / 168, [n, [e0, e1], [g0, g1]] = WK[w.name]; for (let i = 0; i < n; i++) { const end = e0 + hash('we' + w.name + i) * (e1 - e0), g = g0 + hash('wg' + w.name + i) * (g1 - g0); list.push(Math.round(100 - (100 - end) * t ** g)); } return list;
}
const GH = WIN.map(w => { const list = earlier(w); return list.length < GHOST_MIN ? null : { list, n: list.length, usual: Math.max(1, Math.min(100, Math.round(med(list)))) }; });
const GD = { open: null };
function ghostLabels() {
  const g = window.leftGeo, out = []; if (!g) return out;
  GH.forEach((gh, k) => { if (!gh) return; const x = g.x0 + (k % g.gc) * (10 * g.c + g.gap), y = g.y0 + Math.floor(k / g.gc) * g.bh, row = Math.max(0, Math.min(9, Math.floor((gh.usual - 1) / 10))), d = val(k) - gh.usual, open = () => ghostOpen(k);
    out.push({ id: 'gb' + k, x: x - 12, y: y + 88 + (9 - row) * g.c, cls: 'gh', html: `<span class="gbx" style="width:${10 * g.c + 24}px;height:${g.c}px"><i class="gb l"></i><i class="gb r"></i></span>`, click: open, aria: `${WIN[k].name} ${WIN[k].label}, usually ${gh.usual}% left, ${Math.abs(d)} points ${d < 0 ? 'below' : 'above'} usual. Open comparison` },
      { id: 'gt' + k, x: x + 10 * g.c, y: y + 55, anchor: 1, cls: 'gt', html: `<span>Usually </span><b>${gh.usual}%</b>`, click: open });
  }); return out;
}
const left0 = layouts.left;
layouts.left = () => { const out = left0(); out.labels.forEach(l => { const m = /^l(\d)$/.exec(l.id); if (m) l.html = `<b class="big rl${val(+m[1]) <= 10 ? ' low' : ''}"></b>`; }); out.labels.push(...ghostLabels()); return out; };
const draw0 = draw; draw = function (list) { draw0(list); if (S.page !== 'overview') return; if (S.scene === 'left') for (let k = 0; k < 4; k++) { const b = labelNodes.get('l' + k)?.firstChild; if (b) rollPct(b, val(k)); } for (const l of list) if (l.aria) labelNodes.get(l.id)?.setAttribute('aria-label', l.aria); };
function ghostOpen(k) { GD.open = GD.open === k ? null : k; detail(); if (GD.open !== null) document.querySelector('#odetail .x')?.focus(); }
function ghostClose(refocus) { const k = GD.open; GD.open = null; detail(); if (refocus && k !== null) labelNodes.get('gb' + k)?.focus(); }
function wbLit(p) {
  if (S.scene === 'left') return GD.open === null ? undefined : p.i < 400 && Math.floor(p.i / 100) === GD.open;
  if (PIN.a !== null) { if (S.scene === 'year') return p.day === undefined ? true : p.day >= PIN.a && p.day <= PIN.b; const s = p.ses ?? p.u?.s; if (s) return s.d >= PIN.a && s.d <= PIN.b; }
  if (S.scene === 'days' && WB.days === 'ring' && hover && hover.bin !== undefined) return p.bin === hover.bin;
  return undefined;
}
function wbUnpin() { PIN.a = PIN.b = null; sync(); }

// ---- Capacity Weather (WB-29): quota per token against your usual range -----------------------
const CODEX = Array(365).fill(0); for (const s of sessions) if (s.tool) CODEX[s.d] += s.tokens;
const WX = [5.2, .9, 7.1, 1.3];
function weather(k) {
  const mk = d => CODEX[d] ? WX[k] * (1 + (hash('wx' + k + d) - .5) * .5 + (k === 2 && d >= 362 ? .55 : 0)) : null, hist = []; for (let d = 291; d < 351; d++) { const v = mk(d); if (v !== null) hist.push(v); }
  const days = []; for (let d = 351; d <= 364; d++) days.push({ d, v: mk(d) }); return { lo: qtl(hist, .1), hi: qtl(hist, .9), days };
}
function weatherSVG(k) {
  const wx = weather(k), w = 264, x0 = 30, x1 = w - 6, top = 6, base = 78, top2 = Math.max(wx.hi * 1.2, ...wx.days.map(d => d.v ?? 0)) * 1.06, y = v => base - v / top2 * (base - top), step = (x1 - x0 - 9) / 13, X = i => x0 + 4.5 + i * step;
  return `<svg viewBox="0 0 ${w} 104" role="img" aria-label="Quota per token, last 14 days, against your usual range"><rect x="${x0}" y="${y(wx.hi)}" width="${x1 - x0}" height="${y(wx.lo) - y(wx.hi)}" fill="rgb(236 230 218 / .07)"/><line x1="${x0}" x2="${x1}" y1="${base + .5}" y2="${base + .5}" stroke="#262628"/>`
    + `<text x="${x0 - 6}" y="${base + 4}" text-anchor="end">0</text><text x="${x0 - 6}" y="${top + 4}" text-anchor="end">${top2.toFixed(top2 < 10 ? 1 : 0)}</text>`
    + wx.days.map((d, i) => d.v === null ? `<rect x="${X(i) - 2.5}" y="${base + 5}" width="5" height="5" fill="none" stroke="#4a4946"/>` : `<rect class="wd" data-i="${i}" x="${X(i) - 4.5}" y="${y(d.v) - 4.5}" width="9" height="9" fill="${BONE}"/>`).join('')
    + `<text x="${x0}" y="102">${sd(START + 351 * DAY)}</text><text x="${x1}" y="102" text-anchor="end">${sd(START + 364 * DAY)}</text></svg>`;
}
function weatherBind(k) {
  const svg = document.querySelector('#odetail .wxs svg'); if (!svg) return; const wx = weather(k), lo = wx.lo.toFixed(1), hi = wx.hi.toFixed(1);
  svg.onmousemove = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(13, Math.round(((e.clientX - r.left) / r.width * 264 - 34.5) / ((258 - 30 - 9) / 13)))), d = wx.days[i]; wbTip(`<b>${sd(START + d.d * DAY)}</b><dl>${d.v === null ? '<dt>Codex tokens</dt><dd>No saved usage</dd>' : `<dt>Points per 100M tokens</dt><dd>${d.v.toFixed(1)}</dd><dt>Your usual range</dt><dd>${lo} to ${hi}</dd>`}</dl>`, e.clientX - 215, e.clientY - 90); };
  svg.onmouseleave = wbTipOff;
}
function dotsSVG(k) {
  const gh = GH[k], w = 264, x = v => 4 + v / 100 * (w - 8), cols = new Map(), cur = val(k); let hi = 1; for (const v of gh.list) { const c = Math.round(v / 4); cols.set(c, (cols.get(c) ?? 0) + 1); hi = Math.max(hi, cols.get(c)); }
  const sq = Math.min(8, 40 / hi), out = []; for (const [c, n] of cols) for (let j = 0; j < n; j++) out.push(`<rect x="${x(c * 4) - sq / 2}" y="${46 - (j + 1) * (sq + 1)}" width="${sq}" height="${sq}" fill="#6b6862"/>`);
  return `<svg viewBox="0 0 ${w} 64" role="img" aria-label="${gh.n} earlier windows at this point"><line x1="4" x2="${w - 4}" y1="47.500" y2="47.500" stroke="#262628"/>${out.join('')}<path d="M${x(gh.usual)} 6V47" stroke="${BONE}"/><rect x="${x(cur) - 4.5}" y="50" width="9" height="9" fill="${cur <= 10 ? CORAL : BONE}"/><text x="4" y="62">0</text><text x="${w - 4}" y="62" text-anchor="end">100%</text></svg>`;
}
function detail() {
  const box = $('#odetail'), side = $('#oside'), k = GD.open; side.classList.toggle('detail', k !== null); box.hidden = k === null; if (k === null) { box.innerHTML = ''; delete box.dataset.k; return; }
  const w = WIN[k], gh = GH[k], v = val(k), d = v - gh.usual, fresh = box.dataset.k !== String(k); box.dataset.k = k;
  if (fresh || !box.querySelector('#gnum')) box.innerHTML = `<div class="ins"><h2><span>${w.name}, ${w.label}</span><button class="x" data-wb="close">Close</button></h2><div class="num"><span id="gnum"></span> <small>left now</small></div><dl><dt>Current</dt><dd id="gcur"></dd><dt>Usually</dt><dd>${gh.usual}%</dd><dt>Difference</dt><dd id="gdif"></dd><dt>Earlier windows</dt><dd>${gh.n}</dd></dl></div><div class="ins"><h2>Earlier windows<span class="m">at this point</span></h2>${dotsSVG(k)}</div><div class="ins wxs"><h2>Quota per token vs your usual range<span class="m"></span></h2>${weatherSVG(k)}<p class="cm"><span class="proto">Example</span>12% of 214 users, ${sd(START + 351 * DAY)} to ${new Date(START + 364 * DAY).getUTCDate()}, ±4 pts</p></div>`;
  rollPct($('#gnum'), v); $('#gcur').textContent = v + '%'; $('#gdif').textContent = sgn(d) + ' pts'; if (fresh) weatherBind(k);
}
$('#oside').append(Object.assign(el('div', 'odetail'), { id: 'odetail', hidden: true }));
document.addEventListener('click', e => { if (e.target.closest('[data-wb="close"]')) ghostClose(true); });

// ---- Personal Replay (WB-22): the selected range plays forward, one day at a time --------------
const RP = { on: false, play: false, at: 0, from: 0, to: 0, timer: 0 };
const rpBtn = Object.assign(el('button', 'rp'), { title: 'Replay' }), rpc = el('i', 'rpc'); rpBtn.setAttribute('aria-label', 'Replay'); rpBtn.setAttribute('aria-pressed', 'false'); $('.time').append(rpBtn, rpc);
const mostOf = () => { const len = S.to - S.from + 1, step = len > 100 ? 7 : 1, n = Math.ceil(len / step), b = Array(n).fill(0); units.forEach(u => { b[Math.min(n - 1, Math.floor((u.s.d - S.from) / step))]++; }); return Math.max(1, ...b); };
const side0 = side; side = function () { if (!RP.on) side0(); };
function rpCursor() { const bw = tc.clientWidth / 365; rpc.style.display = RP.on ? 'block' : 'none'; rpc.style.left = 20 + (RP.at + 1) * bw + 'px'; rpc.classList.toggle('gap', RP.on && !CODEX_ALL[RP.at]); }
const CODEX_ALL = Array(365).fill(0); for (const s of sessions) CODEX_ALL[s.d] += s.tokens;
function rpFrame() {
  WB.cur = RP.at; update(0); if (!still) P.forEach(p => { if (p.ta > 0 && p.a < .02) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0; p.s = 0; } }); const d = RP.at, v = CODEX_ALL[d] && sessions.some(s => s.d === d && match(s)) ? sum(sessions.filter(s => s.d === d && match(s)), s => s.tokens) : 0;
  $('.caption span').textContent = `${fmt(START + d * DAY, { weekday: 'short', month: 'short', day: 'numeric' })}, ${v ? short(v) + ' tokens' : 'no saved usage'}`; $('.caption i').style.display = 'none'; rpBtn.setAttribute('aria-pressed', RP.play); rpCursor();
}
function rpStart() { if (RP.on || S.from === S.to) return; RP.on = true; WB.unit = unit; WB.most = mostOf(); RP.from = S.from; RP.to = S.to; RP.at = RP.from; rpFrame(); }
function rpStop() { RP.play = false; clearInterval(RP.timer); rpBtn.setAttribute('aria-pressed', 'false'); }
function rpEnd() { rpStop(); if (!RP.on) return; RP.on = false; WB.cur = null; WB.unit = null; WB.most = null; update(200); rpCursor(); }
function rpStep(d) { if (!RP.on) rpStart(); if (!RP.on) return; rpStop(); RP.at = Math.max(RP.from, Math.min(RP.to, RP.at + d)); rpFrame(); }
function rpToggle() {
  if (!RP.on) rpStart(); if (!RP.on) return; if (RP.play) { rpStop(); rpFrame(); return; } if (RP.at >= RP.to) { RP.at = RP.from; rpFrame(); }
  if (still) { rpStep(1); return; } RP.play = true; const ms = Math.max(70, Math.min(240, 7000 / (RP.to - RP.from + 1))); rpFrame();
  RP.timer = setInterval(() => { if (RP.at >= RP.to) { rpStop(); rpFrame(); return; } RP.at++; rpFrame(); }, ms);
}
rpBtn.onpointerdown = e => e.stopPropagation(); rpBtn.onclick = rpToggle;
const setRange0 = setRange; setRange = function (a, b, ease) { if (RP.on) rpEnd(); setRange0(a, b, ease); };
$('.time').addEventListener('pointerdown', e => { if (!RP.on || e.target === rpBtn || e.target.closest('.rk')) return; e.stopImmediatePropagation(); const b = tc.getBoundingClientRect(); const sc = ev => { RP.at = Math.max(RP.from, Math.min(RP.to, Math.floor((ev.clientX - b.left) / b.width * 365))); rpStop(); rpFrame(); }; sc(e); const mv = ev => sc(ev), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); }, true);

// ---- Personal Records (WB-26): milestone days above the year strip -----------------------------
function records() {
  const tot = Array(365).fill(0); for (const s of sessions) tot[s.d] += s.tokens; let bi = 0, run = 0, best = 0, be = 0;
  for (let d = 0; d < 365; d++) { if (tot[d] > tot[bi]) bi = d; run = tot[d] ? run + 1 : 0; if (run > best) { best = run; be = d; } }
  const list = [{ d: bi, name: 'Busiest day', val: short(tot[bi]) }, { d: be - best + 1, name: 'Longest streak starts', val: `${best} days` }, { d: be, name: 'Longest streak ends', val: `${best} days` }];
  TOOLS.forEach(([n], t) => { const s = sessions.find(x => x.tool === t); if (s) list.push({ d: s.d, name: `First ${n} day`, val: '' }); }); return { list, streak: [be - best + 1, be] };
}
const REC_ = records(), rks = Object.assign(el('div', 'rks'), { id: 'rks' }); $('.time').append(rks);
const recDays = [...REC_.list.reduce((m, r) => m.set(r.d, [...(m.get(r.d) ?? []), r]), new Map())];
recDays.forEach(([d, rs]) => { const b = el('button', 'rk'); b.dataset.d = d; b.setAttribute('aria-label', rs.map(r => `${r.name}, ${sd(START + d * DAY)}${r.val ? ', ' + r.val : ''}`).join('. ')); b.setAttribute('aria-pressed', 'false');
  const show = () => { const r = b.getBoundingClientRect(); wbTip(`<b>${rs.map(x => x.name).join('</b><b>')}</b><dl><dt>${fmt(START + d * DAY, { month: 'short', day: 'numeric', year: 'numeric' })}</dt><dd>${rs.map(x => x.val).filter(Boolean).join(', ') || ''}</dd></dl>`, r.left - 80, r.top - 74); };
  b.onmouseenter = b.onfocus = show; b.onmouseleave = b.onblur = wbTipOff; b.onpointerdown = e => e.stopPropagation();
  b.onclick = () => { if (S.from === d && S.to === d && RP.back) { const [x, y] = RP.back; RP.back = null; setRange(x, y, true); } else { if (!(S.from === S.to)) RP.back = [S.from, S.to]; setRange(d, d, true); } };
  b.onkeydown = e => { if (atKey(e, 'ArrowLeft', 'ArrowRight')) { e.stopPropagation(); e.preventDefault(); const l = [...rks.querySelectorAll('.rk')], i = l.indexOf(b) + (e.key === 'ArrowLeft' ? -1 : 1); l[i]?.focus(); } };
  rks.append(b); });
const rkl = el('i', 'rkl'); rks.append(rkl);
function placeRecords() { rpCursor(); const bw = tc.clientWidth / 365; rks.querySelectorAll('.rk').forEach(b => { b.style.left = 20 + (Number(b.dataset.d) + .5) * bw + 'px'; b.setAttribute('aria-pressed', S.from === S.to && S.from === Number(b.dataset.d)); }); rkl.style.left = 20 + (REC_.streak[0] + .5) * bw + 'px'; rkl.style.width = (REC_.streak[1] - REC_.streak[0]) * bw + 'px'; }
new ResizeObserver(placeRecords).observe($('.time')); const time0 = time; time = function () { time0(); placeRecords(); };

// ---- Usage Fingerprint (WB-27): the days of the period curled around a ring ----------------------
function ringModel(Wd, Hd, pad, cyOff = 0) {
  const len = S.to - S.from + 1, step = len > 100 ? 7 : 1, n = Math.ceil(len / step), bins = Array.from({ length: n }, () => []); units.forEach((u, i) => bins[Math.min(n - 1, Math.floor((u.s.d - S.from) / step))].push(i));
  const most = Math.max(1, WB.most ?? 0, ...bins.map(b => b.length)), cx = Math.round(Wd / 2), cy = Math.round(Hd / 2 + cyOff), R = Math.min(Wd / 2 - pad, Hd / 2 - pad - 12), dth = Math.PI * 2 / (n + 1); let best = { c: 0, m: 1, r0: R * .3 };
  for (let m = 1; m <= 8; m++) { const rows = Math.ceil(most / m); for (let r0 = R * .1; r0 <= R * .6; r0 += 2) { const c = Math.min((R - r0) / rows, r0 * dth * .94 / m, 16); if (c > best.c + 1e-6) best = { c, m, r0 }; } }
  const { c, m, r0 } = best, items = []; bins.forEach((b, bi) => { const th = -Math.PI / 2 + dth * (bi + 1), cs = Math.cos(th), sn = Math.sin(th); b.forEach((ui, j) => { const row = Math.floor(j / m), inRow = Math.min(m, b.length - row * m), off = j % m - (inRow - 1) / 2, rad = r0 + (row + .5) * c; items.push({ i: ui, bin: bi, x: cx + cs * rad - sn * off * c, y: cy + sn * rad + cs * off * c, s: c * .84, rot: th, color: TOOLS[units[ui].s.tool][1] }); }); });
  return { items, cx, cy, R, r0, c, n, step, dth, len };
}
const days0 = layouts.days;
layouts.days = () => {
  if (WB.days !== 'ring') return days0(); const mdl = ringModel(W, H, 54, -4), { cx, cy, R, r0, n, step, len } = mdl; P.forEach(hide); mdl.items.forEach(it => { const p = P[it.i]; p.bin = it.bin; aim(p, it.x, it.y, it.s, it.color, 1, it.rot); });
  lines = [[cx, cy, r0 - 8, 'c'], [cx, cy - r0 + 8, cx, cy - R - 14, 1]]; const labels = [{ id: 'rs', x: cx + 8, y: cy - R - 34, cls: 'axis', html: sd(START + S.from * DAY) }, { id: 're', x: cx - 8, y: cy - R - 34, anchor: 1, cls: 'axis', html: sd(START + S.to * DAY) }, { id: 'rc', x: cx, y: cy - 26, anchor: .5, cls: 'stack', html: `<b class="big">${short(total)}</b><span style="text-align:center">${len} days</span>` }];
  for (let i = 0; i < n; i++) { const a = S.from + i * step, b = Math.min(S.to, a + step - 1), th = -Math.PI / 2 + mdl.dth * (i + 1), rr = R + 4; labels.push({ id: 'sp' + i, x: cx + Math.cos(th) * rr, y: cy + Math.sin(th) * rr, cls: 'sp', html: '', click: () => unroll(a, b), aria: `${sd(START + a * DAY)}${b > a ? ' to ' + sd(START + b * DAY) : ''}, ${short(sum(sessions.filter(s => s.d >= a && s.d <= b && match(s)), s => s.tokens))} tokens. Unroll to Days` }); }
  return { caption: `One square, ${short(unit)} tokens`, labels };
};
function unroll(a, b) { PIN.a = a; PIN.b = b; WB.days = 'cols'; sync(); go(380); }
const tip0 = tip; tip = function () {
  if (S.page !== 'overview' || S.scene !== 'days' || WB.days !== 'ring') { tip0(); return; } const n = $('.tip'); if (!hover || !mouse || hover.bin === undefined) { n.classList.remove('on'); return; }
  const step = S.to - S.from + 1 > 100 ? 7 : 1, a = S.from + hover.bin * step, b = Math.min(S.to, a + step - 1), l = sessions.filter(s => s.d >= a && s.d <= b && match(s)), t = sum(l, s => s.tokens), box = canvas.getBoundingClientRect();
  n.innerHTML = `<b>${sd(START + a * DAY)}${b > a ? ' to ' + sd(START + b * DAY) : ''}</b><dl><dt>Tokens</dt><dd>${t ? full(t) : 'No saved usage'}</dd>${t ? TOOLS.map(([nm], i) => `<dt>${nm}</dt><dd>${pct(sum(l.filter(s => s.tool === i), s => s.tokens) / t)}</dd>`).join('') : ''}</dl>`; n.classList.add('on'); n.style.transform = `translate(${Math.min(innerWidth - 230, box.left + hover.x + 16)}px, ${Math.min(innerHeight - 120, box.top + hover.y + 14)}px)`;
};
stage.addEventListener('click', e => { if (S.page !== 'overview' || S.scene !== 'days' || WB.days !== 'ring' || e.target.closest('button') || !hover || hover.bin === undefined) return; e.stopPropagation(); const step = S.to - S.from + 1 > 100 ? 7 : 1, a = S.from + hover.bin * step; unroll(a, Math.min(S.to, a + step - 1)); }, true);

// ---- Share offers the ring image; saving is a separate action ---------------------------------------
let shareBox = null;
function shareClose() { shareBox?.remove(); shareBox = null; }
function shareOpen() {
  if (shareBox) { shareClose(); return; } if (S.page !== 'overview') compute();
  const draw2 = (cv, size) => { cv.width = cv.height = size; const c = cv.getContext('2d'), k = size / 238, mdl = ringModel(238, 238, 16); c.fillStyle = '#0b0b0c'; c.fillRect(0, 0, size, size); c.scale(k, k); for (const it of mdl.items) { c.save(); c.translate(it.x, it.y); c.rotate(it.rot); c.fillStyle = it.color; c.fillRect(-it.s / 2, -it.s / 2, it.s, it.s); c.restore(); } c.strokeStyle = '#6b6862'; c.beginPath(); c.moveTo(mdl.cx, mdl.cy - mdl.r0 + 8); c.lineTo(mdl.cx, mdl.cy - mdl.R - 6); c.stroke(); c.fillStyle = '#ece6da'; c.font = '600 22px "Bricolage Grotesque"'; c.textAlign = 'center'; c.fillText(short(total), mdl.cx, mdl.cy + 6); };
  shareBox = el('div', 'share', `<h2>Usage fingerprint<span>${sd(START + S.from * DAY)} to ${sd(START + S.to * DAY)}</span></h2><canvas></canvas><div class="acts"><button class="btn solid" data-share="save">Save image</button><button class="btn" data-share="close">Close</button></div>`); shareBox.setAttribute('role', 'dialog'); shareBox.setAttribute('aria-label', 'Share');
  draw2(shareBox.querySelector('canvas'), 476); shareBox.querySelector('canvas').style.width = '238px'; document.body.append(shareBox); shareBox.querySelector('[data-share="save"]').focus();
  shareBox.onclick = e => { const b = e.target.closest('[data-share]'); if (!b) return; if (b.dataset.share === 'close') shareClose(); else { const big = document.createElement('canvas'); draw2(big, 1080); big.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = 'openusage-fingerprint.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }); } };
}
document.addEventListener('click', e => { if (e.target.closest('nav [data-act="share"]')) shareOpen(); else if (shareBox && !e.target.closest('.share')) shareClose(); }, true);

// ---- Keys: Space plays, Escape returns, arrows step inside a replay or between spokes --------------
document.addEventListener('keydown', e => {
  if (isField(e.target)) return;
  if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) { newReading(); return; }
  if (S.page !== 'overview' && e.key !== 'Escape') return;
  if (e.key === 'Escape') { if (shareBox) { shareClose(); } else if (S.page !== 'overview') return; else if (RP.on) rpEnd(); else if (GD.open !== null) ghostClose(true); else if (PIN.a !== null) wbUnpin(); else return; e.stopImmediatePropagation(); e.preventDefault(); return; }
  if (e.key === ' ' && (e.target === document.body || e.target.closest('.time'))) { e.preventDefault(); e.stopImmediatePropagation(); rpToggle(); return; }
  if (RP.on && atKey(e, 'ArrowLeft', 'ArrowRight')) { e.preventDefault(); e.stopImmediatePropagation(); rpStep(e.key === 'ArrowLeft' ? -1 : 1); return; }
  if (e.target.classList?.contains('sp') && atKey(e, 'ArrowLeft', 'ArrowRight')) { e.preventDefault(); e.stopImmediatePropagation(); const l = [...document.querySelectorAll('.labels .sp')], i = l.indexOf(e.target) + (e.key === 'ArrowLeft' ? -1 : 1); l[(i + l.length) % l.length].focus(); }
}, true);
document.addEventListener('keyup', e => { if (e.key === ' ' && (e.target === document.body || e.target.closest?.('.time')) && !isField(e.target)) e.preventDefault(); }, true);

// ---- Part 2: Accounts (Planner, Coverage, Review) --------------------------------------------------
const AX = { mode: 'time', review: false, plan: null, res: [20, 10], hide: null }, ACOL = { client: '#9fcaf8', work: '#4d86c4', personal: '#f5b68a', lab: '#c9b48f', side: '#a9b4c2' }, priced = a => !!a.cost, OUT = '#6b6862';
const lanesOf = () => orderA().filter(priced), asOf = h => at2(NOW - h * HOUR);
// An hourly check: cleared when both windows hold more than their reserve. A missing reading stays unknown.
function checks(a) { const m = new Map(a.pts.map(p => [p.h, p])), out = []; for (let h = 167; h >= 0; h--) { const p = m.get(h), gap = h > 0 && a.on && hash(a.id + 'g' + Math.floor(h / 6)) < .1; out.push(!p || gap ? { h, s: 'u' } : { h, s: p.five >= AX.res[0] && p.week >= AX.res[1] ? 'o' : 'l', five: p.five, week: p.week }); } return out; }
function covCount(cks) { const r = { all: 0, some: 0, one: 0, none: 0, unk: 0 }; for (let i = 0; i < 168; i++) { const known = cks.map(c => c[i]).filter(c => c.s !== 'u'); r.unk += cks.length - known.length; if (!known.length) continue; const ok = known.filter(c => c.s === 'o').length; if (!ok) r.none++; else if (ok === known.length && known.length > 1) r.all++; else if (ok === 1) r.one++; else r.some++; } return r; }
const cellSVG = (s, x, y, c, col, o = 1) => s === 'o' ? `<rect x="${x}" y="${y}" width="${c}" height="${c}" fill="${col}" opacity="${o}"/>` : s === 'l' ? `<rect x="${x + .5}" y="${y + .5}" width="${c - 1}" height="${c - 1}" fill="none" stroke="${CORAL}" opacity="${o}"/>` : `<rect x="${x + .5}" y="${y + .5}" width="${c - 1}" height="${c - 1}" fill="none" stroke="${OUT}" opacity="${o}"/><path d="M${x + .5} ${y + c - .5}L${x + c - .5} ${y + .5}" stroke="${OUT}" opacity="${o}"/>`;
const STATE = { o: 'Cleared', l: 'At or below reserve', u: 'No reading' };
function covHTML() {
  const lanes = lanesOf(); if (!lanes.length) return '<p style="color:var(--muted)">Not set</p>';
  const all = lanes.map(a => ({ a, c: checks(a) })), vis = all.filter(l => l.a.id !== AX.hide), hid = all.find(l => l.a.id === AX.hide), n = covCount(vis.map(l => l.c)), x0 = 80, gp = 4, gw = (364 - x0 - 6 * gp) / 7, pc = gw / 6, cell = pc - 1, lp = 4 * pc + 7, hl = new Array(168).fill(false);
  if (hid) for (let i = 0; i < 168; i++) hl[i] = hid.c[i].s === 'l' && vis.some(l => l.c[i].s === 'o');
  const cx = i => x0 + Math.floor(i / 24) * (gw + gp) + (i % 24 % 6) * pc, cy = (i, k) => 16 + k * lp + Math.floor(i % 24 / 6) * pc, svg = [];
  for (let g = 0; g < 7; g++) svg.push(`<text x="${x0 + g * (gw + gp)}" y="9">${7 - g}d</text>`); svg.push(`<text x="364" y="9" text-anchor="end">Now</text>`);
  all.forEach((l, k) => { const off = l.a.id === AX.hide, y = 16 + k * lp; svg.push(`<rect x="0" y="${y + 1}" width="7" height="7" fill="${off ? 'none' : ACOL[l.a.id] ?? '#9a948a'}" stroke="${ACOL[l.a.id] ?? '#9a948a'}" stroke-width="${off ? 1 : 0}"/><text class="nm ${off ? 'off' : ''}" x="12" y="${y + 9}" tabindex="0" role="button" aria-pressed="${off}" data-wb="hide" data-id="${l.a.id}">${esc(l.a.name)}</text>`);
    if (off) { svg.push(`<path d="M${x0} ${y + 4}H364" stroke="#262628" stroke-dasharray="2 3"/>`); return; } for (let i = 0; i < 168; i++) svg.push(cellSVG(l.c[i].s, cx(i), cy(i, k), cell, ACOL[l.a.id] ?? '#9a948a', hid && !hl[i] ? .28 : 1)); });
  const hn = hl.filter(Boolean).length;
  return `<div class="covsum"><span><b>${n.all}</b>All cleared</span><span><b>${n.some}</b>Some</span><span><b>${n.one}</b>Only one</span><span><b>${n.none}</b>None</span><span><b>${n.unk}</b>Unknown</span></div>${hid ? `<div class="covsum" style="margin-top:-2px"><span><b>${hn}</b>Hours the others cleared and ${esc(hid.a.name)} did not</span></div>` : ''}<svg viewBox="0 0 364 ${16 + all.length * lp}" height="${16 + all.length * lp}" role="group" aria-label="Hourly checks, last 7 days">${svg.join('')}</svg><div class="key"><span><i style="background:var(--strong)"></i>Cleared</span><span><i class="o"></i>At or below</span><span><i class="u"></i>Unknown</span></div>`;
}
function covBind(box) {
  const svg = box.querySelector('svg'); if (!svg) return; const lanes = lanesOf(), all = lanes.map(a => ({ a, c: checks(a) })), x0 = 80, gp = 4, gw = (364 - x0 - 6 * gp) / 7, pc = gw / 6, lp = 4 * pc + 7;
  svg.onmousemove = e => { const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 364, y = (e.clientY - r.top) / r.width * 364, k = Math.floor((y - 16) / lp), g = Math.floor((x - x0) / (gw + gp)), xi = Math.floor(((x - x0) - g * (gw + gp)) / pc), yi = Math.floor(((y - 16) - k * lp) / pc), l = all[k]; if (!l || g < 0 || g > 6 || xi < 0 || xi > 5 || yi < 0 || yi > 3 || l.a.id === AX.hide) { wbTipOff(); return; } const c = l.c[g * 24 + yi * 6 + xi]; wbTip(`<b>${esc(l.a.name)}</b><dl><dt>${asOf(c.h)}</dt><dd>${STATE[c.s]}</dd>${c.s === 'u' ? '' : `<dt>Five-hour left</dt><dd>${c.five}%</dd><dt>Weekly left</dt><dd>${c.week}%</dd>`}</dl>`, e.clientX - 215, e.clientY - 110); };
  svg.onmouseleave = wbTipOff;
}
// Capacity Planner: the reset axis, a dragged work interval, margins for the readings now.
const PX = { a: 6, b: 358 }, LG = Math.log10(337), xh = h => PX.a + Math.log10(1 + 2 * h) / LG * (PX.b - PX.a), hx = x => (10 ** (Math.max(0, Math.min(1, (x - PX.a) / (PX.b - PX.a))) * LG) - 1) / 2, snap = h => Math.round(h * 4) / 4;
const resetsOf = a => { const r = []; if (a.five) for (let h = a.five[1]; h <= 168; h += 5) r.push({ h, w: 0 }); if (a.week) r.push({ h: a.week[1], w: 1 }); return r; };
function planSVG(a) {
  const iv = AX.plan, inn = h => iv && h >= iv.a && h <= iv.b, o = [], y = 56;
  if (iv) { const xa = xh(iv.a), xb = Math.max(xa + 2, xh(iv.b)); o.push(`<rect x="${xa}" y="16" width="${xb - xa}" height="58" fill="rgb(236 230 218 / .07)"/><path d="M${xa} 16V74M${xb} 16V74" stroke="${BONE}"/><rect x="${xa - 2.5}" y="36" width="5" height="18" fill="${BONE}"/><rect x="${xb - 2.5}" y="36" width="5" height="18" fill="${BONE}"/><text class="b" x="${(xa + xb) / 2}" y="10" text-anchor="middle">${iv.a < .01 ? 'Now' : inH(iv.a)} to ${inH(iv.b)}</text>`); }
  o.push(`<path d="M${PX.a} ${y}H${PX.b}" stroke="#3d3c39"/>`); [[0, 'Now', 0], [1, '1h', .5], [5, '5h', .5], [24, '1d', .5], [72, '3d', .5], [168, '7d', 1]].forEach(([h, n, an]) => o.push(`<path d="M${xh(h)} ${y - 3}V${y + 3}" stroke="#3d3c39"/><text x="${xh(h)}" y="${y + 24}" text-anchor="${an === 0 ? 'start' : an === 1 ? 'end' : 'middle'}">${n}</text>`));
  let first = true; for (const r of resetsOf(a)) { const x = xh(r.h), i = inn(r.h); if (r.w) o.push(`<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" fill="var(--bg)" stroke="${i ? BONE : OUT}" stroke-width="1.5"><title>Scheduled weekly reset in ${inH(r.h)}. It adds no capacity.</title></rect>`); else if (first) { first = false; o.push(`<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" fill="${i ? BONE : OUT}"><title>Scheduled five-hour reset in ${inH(r.h)}. It adds no capacity.</title></rect>`); } else o.push(`<path d="M${x} ${y - (i ? 6 : 4)}V${y + (i ? 6 : 4)}" stroke="${i ? BONE : OUT}"><title>Scheduled five-hour reset in ${inH(r.h)}. It adds no capacity.</title></path>`); }
  if (a.five) { const x = xh(a.five[1]), e = x > 250; o.push(`<text x="${x}" y="${y - 12}" text-anchor="${e ? 'end' : 'start'}" transform="translate(${e ? 5 : -4} 0)"><tspan class="b">${inH(a.five[1])}</tspan> Five-hour</text>`); }
  if (a.week) { const x = xh(a.week[1]); o.push(`<text x="${x}" y="${y - 28}" text-anchor="end" transform="translate(5 0)">Weekly <tspan class="b">${inH(a.week[1])}</tspan></text>`); }
  return o.join('');
}
function planRows(a) { return [['five', 'Five-hour', 0], ['week', 'Weekly', 1]].map(([k, n, i]) => `<div class="prow" data-w="${i}"><span>${n}</span>${a[k] ? `<b>${a[k][0]}%</b><label class="res"><input type="number" min="0" max="100" step="1" value="${AX.res[i]}" aria-label="${n} reserve" data-res="${i}"><span>%</span></label><b class="mg"></b><span class="rs"></span>` : '<b style="grid-column: 2 / -1; color: var(--muted); font-weight: 400">Not available</b>'}</div>`).join(''); }
function planFill(box, a) {
  const iv = AX.plan, rs = resetsOf(a); box.querySelectorAll('.prow').forEach(r => { const i = Number(r.dataset.w), w = i ? a.week : a.five, mg = r.querySelector('.mg'); if (!w || !mg) return; const m = w[0] - AX.res[i]; mg.textContent = `${sgn(m)} pts`; mg.classList.toggle('neg', m < 0); const n = iv ? rs.filter(x => x.w === i && x.h >= iv.a && x.h <= iv.b).length : null, c = r.querySelector('.rs'); c.innerHTML = n === null ? '' : `<i class="${i ? 'w' : ''}"></i>${n}`; c.setAttribute('aria-label', n === null ? '' : `${n} scheduled resets in the interval`); });
}
function planPaint(box, a) { box.querySelector('svg').innerHTML = planSVG(a); planFill(box, a); axPaint(); }
function planBind(box, a) {
  const svg = box.querySelector('svg'); let drag = null; const X = e => { const r = svg.getBoundingClientRect(); return (e.clientX - r.left) / r.width * 364; };
  svg.onpointerdown = e => { svg.style.outline = '0'; const x = X(e), iv = AX.plan; svg.setPointerCapture(e.pointerId); const near = v => Math.abs(xh(v) - x) < 8; drag = iv && near(iv.a) ? { k: 'a' } : iv && near(iv.b) ? { k: 'b' } : iv && x > xh(iv.a) && x < xh(iv.b) ? { k: 'm', x, a: iv.a, b: iv.b } : { k: 'n', h: snap(hx(x)) }; if (drag.k === 'n') { AX.plan = { a: drag.h, b: drag.h }; planPaint(box, a); } };
  svg.onpointermove = e => { if (!drag) return; const x = X(e), h = snap(hx(x)), iv = AX.plan; if (drag.k === 'n') AX.plan = { a: Math.min(drag.h, h), b: Math.max(drag.h, h) }; else if (drag.k === 'a') AX.plan = { a: Math.min(h, iv.b), b: iv.b }; else if (drag.k === 'b') AX.plan = { a: iv.a, b: Math.max(h, iv.a) }; else { const wa = xh(drag.a), wb = xh(drag.b), d = Math.max(PX.a - wa, Math.min(PX.b - wb, x - drag.x)); AX.plan = { a: snap(hx(wa + d)), b: snap(hx(wb + d)) }; } planPaint(box, a); };
  svg.onpointerup = svg.onpointercancel = () => { if (drag && AX.plan && AX.plan.b - AX.plan.a < .25) { if (drag.k === 'n') AX.plan = null; else AX.plan.b = AX.plan.a + .25; planPaint(box, a); } drag = null; };
  svg.onkeydown = e => { svg.style.outline = ''; if (!atKey(e, 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape')) return; e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { AX.plan = null; } else if (!AX.plan || e.key === 'Enter') AX.plan = AX.plan ? null : { a: 1, b: 8 }; else { const d = (e.key === 'ArrowLeft' ? -1 : 1) * 5, mv = h => snap(hx(xh(h) + d)); AX.plan = e.shiftKey ? { a: AX.plan.a, b: Math.max(AX.plan.a + .25, mv(AX.plan.b)) } : { a: mv(AX.plan.a), b: mv(AX.plan.b) }; } planPaint(box, a); };
  box.addEventListener('input', e => { const i = e.target.dataset?.res; if (i === undefined) return; const v = Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))); AX.res[Number(i)] = v; planFill(box, a); });
}
function axPaint() { const ax = document.querySelector('.ahead2 .ax'); if (!ax) return; if (AX.mode === 'plan') ax.innerHTML = AX.plan ? '<button data-wb="planclear">Clear</button>' : ''; else if (AX.mode === 'cov') ax.innerHTML = AX.hide ? '<button data-wb="restore">Restore</button>' : ''; }
// Subscription Review: the entered plan, what was recorded and what this plan alone cleared.
function reviewFacts(a) {
  const cks = checks(a), lanes = lanesOf(), all = lanes.map(checks); let ev = 0, prev = 'x', unk = 0; for (const c of cks) { if (c.s === 'l' && prev !== 'l') ev++; if (c.s === 'u') unk++; prev = c.s; }
  let days = 0; for (let d = 335; d < 365; d++) if (CODEX[d] && hash(a.id + 'ad' + d) > .12 && (a.on || d < 361)) days++;
  const idx = lanes.indexOf(a); let alone = null; if (idx >= 0) { alone = 0; for (let i = 0; i < 168; i++) if (all[idx][i].s === 'o' && all.every((c, j) => j === idx || c[i].s === 'l')) alone++; }
  return { days, ev, unk, alone, plans: lanes.length, cks };
}
function reviewGrid(a, cks) {
  const x0 = 46, pc = (364 - x0) / 12, cell = pc - 3.5, rows = 16, svg = [], col = ACOL[a.id] ?? '#9a948a'; [0, 3, 6, 9].forEach(h => svg.push(`<text x="${x0 + h * pc}" y="9">${String(h).padStart(2, '0')}</text>`));
  const day0 = Math.floor((NOW - 167 * HOUR) / DAY); for (let r = 0; r < 8; r++) svg.push(`<text x="0" y="${16 + 2 * r * pc + cell - 5}">${sd((day0 + r) * DAY)}</text><text x="0" y="${16 + (2 * r + 1) * pc + cell - 5}" style="fill:#4a4946">12:00</text>`);
  for (const c of cks) { const t = NOW - c.h * HOUR, r = Math.floor(t / DAY) - day0, hr = new Date(t).getUTCHours(); svg.push(`<g class="rc" data-h="${c.h}">${cellSVG(c.s, x0 + hr % 12 * pc, 16 + (2 * r + (hr >= 12 ? 1 : 0)) * pc, cell, col)}</g>`); }
  return `<svg viewBox="0 0 364 ${16 + rows * pc}" height="${16 + rows * pc}" role="group" aria-label="Hourly checks, last 7 days">${svg.join('')}</svg><div class="cov"><div class="key"><span><i style="background:var(--strong)"></i>Cleared</span><span><i class="o"></i>At or below</span><span><i class="u"></i>Unknown</span></div></div>`;
}
function reviewPaint(side, a) {
  const f = reviewFacts(a), per = a.per ?? 'Monthly';
  const s1 = el('section', 'rev', `<h4>Subscription review<span><button data-wb="back">Back</button></span></h4><div class="inrow"><span>Price</span><input id="rprice" value="${esc(a.cost ?? '')}" placeholder="Not set" aria-label="Plan price"><div class="seg sm" id="rper" role="group" aria-label="Billing period"><button data-wb="per" data-v="Monthly">Monthly</button><button data-wb="per" data-v="Yearly">Yearly</button><i></i></div></div><div class="facts"><div><span>Renews</span><b>${a.renew ?? 'Not set'}</b></div><div title="Days with recorded usage, last 30"><span>Recorded days</span><b>${f.days} of 30</b></div><div title="Observed limit events, last 7 days"><span>Limit events</span><b>${f.ev}</b></div><div title="Hours with no reading, last 7 days"><span>No reading</span><b>${f.unk} h</b></div><div title="Hours this plan alone cleared its reserves"><span>Cleared alone</span><b>${f.alone === null ? 'Not available' : f.alone + ' h'}</b></div><div><span>Plans compared</span><b>${f.plans}</b></div></div>`);
  const s2 = el('section', 'rev revgrid', `<h4>Hourly checks<span style="color:var(--muted);font-weight:400">7 days</span></h4>${reviewGrid(a, f.cks)}`);
  side.append(s1, s2); mark(s1.querySelector('#rper'), b => b.dataset.v === per);
  s2.querySelector('svg').onmousemove = e => { const g = e.target.closest('.rc'); if (!g) { wbTipOff(); return; } const c = f.cks.find(x => x.h === Number(g.dataset.h)); wbTip(`<b>${esc(a.name)}</b><dl><dt>${asOf(c.h)}</dt><dd>${STATE[c.s]}</dd>${c.s === 'u' ? '' : `<dt>Five-hour left</dt><dd>${c.five}%</dd><dt>Weekly left</dt><dd>${c.week}%</dd>`}</dl>`, e.clientX - 215, e.clientY - 110); }; s2.querySelector('svg').onmouseleave = wbTipOff;
}
const aSide0 = aSide;
aSide = function () {
  aSide0(); const side = document.querySelector('.ains'), a = A5.find(x => x.id === X.sel) ?? A5[0]; if (!side || !a || !side.querySelector('.big7')) return; side.classList.toggle('review', AX.review);
  const facts = side.querySelector('.facts'); [0, 1].forEach(i => { const d = facts.children[i], b = el('button', 'fc', d.innerHTML); b.dataset.wb = 'review'; b.setAttribute('aria-label', `${i ? 'Plan cost' : 'Renews'}. Open subscription review`); d.replaceWith(b); });
  if (AX.review) { reviewPaint(side, a); return; }
  const box = side.querySelector('.big7'), h4 = box.parentElement.querySelector('h4'), span = h4.querySelector('span');
  const head = el('div', 'ahead2', `<div class="seg sm" id="amode" role="group" aria-label="Chart"><button data-wb="mode" data-v="time">Over time</button><button data-wb="mode" data-v="plan">Plan</button><button data-wb="mode" data-v="cov">Coverage</button><i></i></div><span class="ax"></span>`); h4.replaceWith(head);
  mark(head.querySelector('#amode'), b => b.dataset.v === AX.mode); if (AX.mode === 'time') { head.querySelector('.ax').innerHTML = span.innerHTML; return; }
  box.classList.add('free'); box.onmousemove = box.onmouseleave = null;
  if (AX.mode === 'plan') { box.innerHTML = `<div class="plan"><svg viewBox="0 0 364 92" tabindex="0" role="group" aria-label="Work interval on the reset axis. Drag it, or use the arrow keys"></svg>${planRows(a)}</div>`; planBind(box, a); planPaint(box, a); }
  else { box.innerHTML = `<div class="cov">${covHTML()}</div>`; covBind(box); axPaint(); }
};
document.addEventListener('click', e => {
  if (S.page !== 'accounts') return; const b = e.target.closest('[data-wb]'); if (!b) return; const k = b.dataset.wb;
  if (k === 'mode') { AX.mode = b.dataset.v; aSide(); } else if (k === 'planclear') { AX.plan = null; aSide(); } else if (k === 'hide') { AX.hide = AX.hide === b.dataset.id ? null : b.dataset.id; aSide(); } else if (k === 'restore') { AX.hide = null; aSide(); }
  else if (k === 'review') { AX.review = true; aSide(); document.querySelector('.rev [data-wb="back"]')?.focus(); } else if (k === 'back') { AX.review = false; aSide(); document.querySelector('.ains .facts .fc')?.focus(); } else if (k === 'per') { (A5.find(x => x.id === X.sel)).per = b.dataset.v; mark(b.closest('.seg'), x => x.dataset.v === b.dataset.v); }
});
document.addEventListener('keydown', e => { if (S.page !== 'accounts') return; if (e.target.matches?.('.cov svg .nm') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopImmediatePropagation(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; } if (e.key === 'Escape' && !isField(e.target) || e.key === 'Escape' && e.target.matches?.('.res input, #rprice')) { if (AX.review) AX.review = false; else if (AX.plan) AX.plan = null; else if (AX.hide) AX.hide = null; else return; e.stopImmediatePropagation(); aSide(); } }, true);
document.addEventListener('input', e => { if (e.target.id !== 'rprice' || S.page !== 'accounts') return; const a = A5.find(x => x.id === X.sel); a.cost = e.target.value.trim() || null; });
new ResizeObserver(() => { if (S.page === 'accounts') document.querySelector('#amode') && mark(document.querySelector('#amode'), b => b.dataset.v === AX.mode); }).observe(stage);

// ---- Part 3: Rank, Friends and Leagues ---------------------------------------------------------------
R.aud = 'all'; const FR = ['mira', 'oka', 'jun', 'tess', 'bo', 'ravi', 'nell'], DAYS7 = [358, 359, 360, 361, 362, 363, 364], MINE = new Set(sessions.filter(s => s.d >= 358).map(s => s.d));
const board0 = board; board = function () {
  if (R.aud !== 'friends') return board0(); const m = mine(R.period), k = R.metric ? 'value' : 'tokens', list = [{ i: 0, n: 'you', me: true, tokens: m[0], value: m[1] }, ...FR.map((n, i) => { const t = m[0] * (.35 + hash('fr' + i) * 1.25); return { i: 'f' + i, n, tokens: t, value: t / 1e6 * (.2 + hash('fp' + i) * .6) }; })];
  list.sort((a, b) => b[k] - a[k]); list.forEach((p, r) => { p.r = r + 1; p.v = p[k]; }); return list;
};
const active = (id, d) => id === '0' ? MINE.has(d) : hash('act' + id + d) < .4 + hash('pa' + id) * .5;
function friendsDecor() {
  const box = $('#rank'), bd = box.querySelector('.bd'); if (!bd) return; const fr = R.aud === 'friends'; bd.dataset.aud = R.aud; box.querySelector('.you').dataset.aud = R.aud;
  const head = bd.querySelector('.bhead'); if (!head.querySelector('.mosh')) head.append(el('span', 'mosh', 'Last 7 days'));
  if (fr) bd.querySelectorAll('.br').forEach(n => { let m = n.querySelector('.mos'); if (!m) { m = el('span', 'mos'); n.append(m); } const key = n.dataset.p; if (m.dataset.k !== key) { m.dataset.k = key; m.innerHTML = DAYS7.map(d => `<i class="${active(key, d) ? '' : 'o'}" data-d="${d}"></i>`).join(''); } });
  if (fr) { const p = box.querySelector('.you .s1 p:last-child'); if (p) p.innerHTML = p.innerHTML.replace('people', 'friends'); }
}
const rPage1 = rPage; rPage = function () { rPage1(); friendsDecor(); };
const bars1 = BARS.rank; BARS.rank = () => bars1().replace('<div class="seg" id="rperiod">', '<div class="seg" id="raud" role="group" aria-label="Audience"><button data-v="all">Everyone</button><button data-v="friends">Friends</button><i></i></div><span class="proto" id="rexample" hidden>Example</span><div class="seg" id="rperiod">');
const barSync1 = barSync; barSync = function () { barSync1(); if (S.page === 'rank' && $('#raud')) { mark($('#raud'), b => b.dataset.v === R.aud); $('#rexample').hidden = R.aud !== 'friends'; } };
document.addEventListener('click', e => { const b = e.target.closest('#raud button'); if (!b || S.page !== 'rank') return; R.aud = b.dataset.v; rPage(); barSync(); });
document.addEventListener('mouseover', e => { const i = e.target.closest?.('.mos i'); if (!i) return; const d = Number(i.dataset.d), who = i.parentElement.dataset.k; wbTip(`<b>${fmt(START + d * DAY, { weekday: 'short', month: 'short', day: 'numeric' })}</b><dl><dt>${who === '0' ? 'You' : 'Friend'}</dt><dd>${i.classList.contains('o') ? 'No activity' : 'Active'}</dd></dl>`, e.clientX + 12, e.clientY + 14); });
document.addEventListener('mouseout', e => { if (e.target.closest?.('.mos i')) wbTipOff(); });
