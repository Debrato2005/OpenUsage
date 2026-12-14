'use strict';
// Share: a 9:16 crop icon opens one dialog. Each feature has its own 1080 by 1920 print with the picture, the period,
// the handle and one number. Project names stay hidden until the dialog shows them.
const PRW = 1080, PRH = 1920, MUTED = '#9a948a', TEXT = '#d6d0c4', LINEC = '#262628', BG = '#0b0b0c', HANDLE = YOU;
const PR = { names: false, kind: null, list: [], seg: null };
const TX = (c, text, x, y, o = {}) => { c.font = `${o.w ?? 400} ${o.s ?? 32}px ${o.f === 'b' ? '"Bricolage Grotesque"' : '"DM Sans"'}`; c.fillStyle = o.c ?? BONE; c.textAlign = o.a ?? 'left'; c.letterSpacing = o.ls ?? '0px'; c.fillText(text, x, y); c.letterSpacing = '0px'; };
const fitSize = (c, text, size, max) => { c.font = `600 ${size}px "Bricolage Grotesque"`; const w = c.measureText(String(text)).width; return w > max ? Math.floor(size * max / w) : size; };
const rect = (c, x, y, w, h, col, a = 1) => { c.globalAlpha = a; c.fillStyle = col; c.fillRect(x, y, w, h); c.globalAlpha = 1; };
const hollow = (c, x, y, s, col = '#3a3a3c', dash = false, w = 2) => { c.strokeStyle = col; c.lineWidth = w; c.setLineDash(dash ? [5, 5] : []); c.strokeRect(x + w / 2, y + w / 2, s - w, s - w); c.setLineDash([]); };
function plate(c, o) {
  c.fillStyle = BG; c.fillRect(0, 0, PRW, PRH); TX(c, o.title, 72, 124, { s: 40, w: 600 }); TX(c, o.period, PRW - 72, 124, { s: 32, c: MUTED, a: 'right' });
  if (o.num !== undefined) { TX(c, o.num, 66, 392, { s: fitSize(c, o.num, 230, PRW - 132), w: 600, f: 'b', ls: '-6px' }); [].concat(o.note ?? []).forEach((t, i) => TX(c, t, 72, 462 + i * 46, { s: 36, c: MUTED })); }
  rect(c, 72, 1748, PRW - 144, 1, LINEC); TX(c, HANDLE, 72, 1836, { s: 42, w: 600 }); TX(c, 'OpenUsage', PRW - 72, 1836, { s: 32, c: MUTED, a: 'right' });
}
const range = (a, b) => a === b ? sd(START + a * DAY) : `${sd(START + a * DAY)} to ${sd(START + b * DAY)}`, orderAcc = () => [0, 1].sort((a, b) => usableOf(b) - usableOf(a) || a - b);
const leader = (c, label, value, x1, x2, y, o = {}) => { TX(c, label, x1, y, { s: o.s ?? 40, c: o.lc ?? MUTED }); TX(c, value, x2, y, { s: o.s ?? 40, w: 600, c: o.vc ?? BONE, a: 'right' }); c.font = `400 ${o.s ?? 40}px "DM Sans"`; const a = x1 + c.measureText(label).width + 16, b = x2 - c.measureText(value).width - 16; c.fillStyle = o.dc ?? '#4a4946'; for (let x = a; x < b; x += 12) c.fillRect(x, y - 6, 3, 3); };
const nameOf = i => PR.names ? PROJECTS[i] : 'Project ' + 'ABCDE'[i];

const PRINTS = {
  // Live: the four windows right now, in the order of the rings
  live: { name: 'Right now', draw(c) {
    const ord = orderAcc(), best = ord[0], ks = ord.flatMap(ai => [ai * 2, ai * 2 + 1]); plate(c, { title: 'Right now', period: at2(NOW), num: usableOf(best) + '%', note: `${WIN[best * 2].name} can use this` });
    ks.forEach((k, i) => { const x = 112 + i % 2 * 456, y = 560 + Math.floor(i / 2) * 555, v = val(k), low = v <= 10; TX(c, v + '%', x, y + 70, { s: 84, w: 600, f: 'b', c: low ? CORAL : BONE, ls: '-3px' }); TX(c, `${WIN[k].name}, ${WIN[k].label}`, x + 400, y + 66, { s: 28, c: MUTED, a: 'right' });
      for (let j = 0; j < 100; j++) { const sx = x + j % 10 * 40, sy = y + 100 + (9 - Math.floor(j / 10)) * 40; j < v ? rect(c, sx, sy, 34, 34, low ? CORAL : BONE) : hollow(c, sx, sy, 34); } });
  } },
  // Ghost: one window, with your usual as a dashed row
  ghost: { name: 'Ghost', draw(c) {
    const k = GD.open ?? orderAcc()[0] * 2, w = WIN[k], gh = GH[k], v = val(k), low = v <= 10, x0 = 90, y0 = 600, cs = 72; plate(c, { title: 'Ghost', period: 'Now and your usual', num: v + '%', note: `${w.name}, ${w.label}. Usually ${gh.usual}%, ${sgn(v - gh.usual)} pts` });
    for (let j = 0; j < 100; j++) { const sx = x0 + j % 10 * cs, sy = y0 + (9 - Math.floor(j / 10)) * cs; j < v ? rect(c, sx, sy, cs - 6, cs - 6, low ? CORAL : BONE) : hollow(c, sx, sy, cs - 6); }
    const row = Math.max(0, Math.min(9, Math.floor((gh.usual - 1) / 10))), ry = y0 + (9 - row) * cs; c.strokeStyle = BONE; c.lineWidth = 2; c.setLineDash([8, 7]); c.strokeRect(x0 - 8, ry - 5, cs * 10 + 4, cs + 4); c.setLineDash([]); TX(c, `Usually ${gh.usual}%`, x0 + cs * 10 + 14, ry + cs / 2 + 8, { s: 30, c: MUTED });
  } },
  // Predicted: a cone of half-tone squares from the level now to empty. It is an estimate.
  predicted: { name: 'Predicted', draw(c) {
    const pr = predAll().filter(p => p.state === 'show'), p = pr.find(q => q.k === GD.open) ?? pr.sort((a, b) => (b.end - b.t20) / b.reset - (a.end - a.t20) / a.reset)[0], w = WIN[p.k], t50 = Math.sqrt(p.t20 * p.t80);
    plate(c, { title: 'Predicted', period: 'Estimate', num: inH(p.t20), note: [`${w.name}, ${w.label}, could run out in ${inH(p.t20)},`, `before its reset in ${inH(p.reset)}`] });
    const x0 = 72, x1 = PRW - 72, y0 = 620, y1 = 1500, cols = 36, px = (x1 - x0) / cols, rows = 22, py = (y1 - y0) / rows, col = p.v <= 10 ? CORAL : BONE;
    for (let j = 0; j < cols; j++) { const t = (j + .5) / cols * p.reset, fast = p.v * Math.max(0, 1 - t / p.t20), slow = p.v * Math.max(0, 1 - t / p.t80), mid = p.v * Math.max(0, 1 - t / t50);
      for (let r = 0; r < rows; r++) { const lo = r / rows * p.v, hi = (r + 1) / rows * p.v, sx = x0 + j * px + 2, sy = y1 - (r + 1) * py + 2; if (hi > fast && lo < slow + p.v / rows * .5) rect(c, sx, sy, px - 4, py - 4, col, .3); if (mid >= lo && mid < hi) rect(c, sx, sy, px - 4, py - 4, col); } }
    rect(c, x0, y1 + 8, x1 - x0, 1, '#4a4946'); TX(c, 'Now', x0, y1 + 52, { s: 30, c: MUTED }); TX(c, `Resets in ${inH(p.reset)}`, x1, y1 + 52, { s: 30, c: MUTED, a: 'right' }); TX(c, p.v + '% left now', x0, y0 - 34, { s: 30, c: MUTED }); TX(c, `Estimate from ${p.n} sessions`, x1, y0 - 34, { s: 30, c: MUTED, a: 'right' });
  } },
  // Race: this period solid, the other slice as a ghost outline
  race: { name: 'Race', draw(c) {
    const b = RACE.on ? RACE.b : raceSlice(), len = S.to - S.from + 1, A = raceBins(S.from, len), B = raceBins(b.from, b.to - b.from + 1), tA = upto(A, len - 1), tB = upto(B, B.length - 1), d = tB ? Math.round((tA - tB) / tB * 100) : 0;
    const x0 = 72, x1 = PRW - 72, cw = (x1 - x0) / len, gp = cw > 14 ? 3 : cw > 5 ? 2 : 1, cs = Math.max(2, Math.min(34, cw - gp)), pitch = cs + gp, lh = 400, u = raceUnit(A, B, Math.floor((lh - 10) / pitch)), top = [610, 610 + lh + 110];
    plate(c, { title: 'Race', period: range(S.from, S.to), num: (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d) + '%', note: `${short(tA)} against ${short(tB)}, ${d > 0 ? 'ahead' : d < 0 ? 'behind' : 'level'}` });
    [[A, 'This period', tA, S.from], [B, 'Before', tB, b.from]].forEach(([bins, name, tot, from], l) => { const base = top[l] + lh; TX(c, name, x0, top[l] - 30, { s: 34, w: 600, c: l ? MUTED : BONE }); TX(c, `${sd(START + from * DAY)} to ${sd(START + (from + bins.length - 1) * DAY)}`, x0 + (l ? 150 : 250), top[l] - 30, { s: 28, c: MUTED }); TX(c, short(tot), x1, top[l] - 30, { s: 34, w: 600, c: l ? MUTED : BONE, a: 'right' }); rect(c, x0, base + 1, x1 - x0, 1, '#3d3c39');
      bins.forEach((v, i) => { const [n0, n1] = raceCnt(v, u), x = x0 + i * cw + (cw - cs) / 2; if (l) { const m = n0 + n1; if (m) { c.strokeStyle = BONE; c.lineWidth = 1.5; c.setLineDash([5, 5]); c.strokeRect(x, base - m * pitch + gp / 2, cs, m * pitch - gp); c.setLineDash([]); } } else for (let j = 0; j < n0 + n1; j++) rect(c, x, base - (j + 1) * pitch + gp / 2, cs, cs, TOOLS[j < n0 ? 0 : 1][1]); }); });
    const step = [1, 2, 5, 7, 10, 15, 20, 30, 50, 100].find(q => len / q <= 9) ?? 100; for (let i = 0; i < len; i += step) TX(c, i ? String(i + 1) : 'Day 1', x0 + (i + .5) * cw, top[1] + lh + 44, { s: 26, c: MUTED, a: i ? 'center' : 'left' }); TX(c, `One square, ${short(u)}`, x0, top[1] + lh + 100, { s: 26, c: MUTED });
  } },
  // Records: the busiest day as a dot-matrix plaque
  records: { name: 'Records', draw(c) {
    const r0 = REC_.list[0]; plate(c, { title: 'Records', period: 'One year' }); c.strokeStyle = BONE; c.lineWidth = 2; c.strokeRect(72, 220, PRW - 144, 700); c.lineWidth = 1; c.strokeRect(86, 234, PRW - 172, 672);
    TX(c, r0.name, PRW / 2, 330, { s: 44, c: MUTED, a: 'center' }); const text = r0.val, wd = [...text].map(ch => ch === '.' ? 2 : 5), cols = wd.reduce((a, b) => a + b + 1, -1), cs = Math.min(38, (PRW - 260) / cols); let cx = 0, x0 = (PRW - cols * cs) / 2;
    for (const ch of text) { if (ch === '.') for (const [x, y] of [[0, 5], [1, 5], [0, 6], [1, 6]]) rect(c, x0 + (cx + x) * cs + 2, 410 + y * cs + 2, cs - 4, cs - 4, BONE); else for (let i = 0; i < 35; i++) if (GLYPH[ch]?.[i] === '1') rect(c, x0 + (cx + i % 5) * cs + 2, 410 + Math.floor(i / 5) * cs + 2, cs - 4, cs - 4, BONE); cx += (ch === '.' ? 2 : 5) + 1; }
    TX(c, fmt(START + r0.d * DAY, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), PRW / 2, 800, { s: 46, a: 'center' });
    const L = REC_.list, rows = [['Longest streak', L[1].val], ['Streak from', sd(START + L[1].d * DAY)], ['Streak to', sd(START + L[2].d * DAY)], ...L.slice(3).map(r => [r.name, sd(START + r.d * DAY)])]; rows.forEach(([a, b], i) => leader(c, a, b, 72, PRW - 72, 1060 + i * 100));
  } },
  // Fingerprint: the days of the period around a ring
  fingerprint: { name: 'Fingerprint', draw(c) {
    plate(c, { title: 'Fingerprint', period: range(S.from, S.to), num: short(total), note: WB.usd ? 'Estimated value' : 'Tokens' }); const m = ringModel(468, 550, 14); c.save(); c.translate(72, 540); c.scale(2, 2);
    for (const it of m.items) { c.save(); c.translate(it.x, it.y); c.rotate(it.rot); c.fillStyle = it.color; c.fillRect(-it.s / 2, -it.s / 2, it.s, it.s); c.restore(); } c.strokeStyle = '#6b6862'; c.lineWidth = 1; c.beginPath(); c.moveTo(m.cx, m.cy - m.r0 + 8); c.lineTo(m.cx, m.cy - m.R - 8); c.stroke(); c.restore();
  } },
  // Planner Gantt: scheduled resets on the reset axis, with the interval you planned
  planner: { name: 'Planner', draw(c) {
    const iv = AX.plan ?? { a: 1, b: 8 }, a0 = A5.find(x => x.id === X.sel && x.five) ?? A5.find(x => x.five), rows = lanesOf().filter(a => a.five).flatMap(a => [[a, 'five', 'Five-hour', 0], [a, 'week', 'Weekly', 1]]), x0 = 72, x1 = PRW - 72, X0 = h => x0 + Math.log10(1 + 2 * h) / LG * (x1 - x0), rh = Math.min(150, 960 / Math.max(1, rows.length));
    const inside = resetsOf(a0).filter(r => r.h >= iv.a && r.h <= iv.b).length; plate(c, { title: 'Planner', period: `${a0.name}, next 7 days`, num: inH(iv.b - iv.a), note: `${inside} scheduled resets inside. They add no capacity` });
    rect(c, X0(iv.a), 560, Math.max(6, X0(iv.b) - X0(iv.a)), rh * rows.length + 40, BONE, .09); rect(c, X0(iv.a), 560, 2, rh * rows.length + 40, BONE); rect(c, Math.max(X0(iv.a) + 4, X0(iv.b)), 560, 2, rh * rows.length + 40, BONE);
    rows.forEach(([a, k, n, wk], i) => { const y = 600 + i * rh, v = a[k][0], m = v - AX.res[wk]; TX(c, `${a.name}, ${n}`, x0, y + 28, { s: 28, c: MUTED }); TX(c, `${v}% left, ${sgn(m)} pts`, x1, y + 28, { s: 28, w: 600, c: m < 0 ? CORAL : BONE, a: 'right' }); rect(c, x0, y + 70, x1 - x0, 1, '#3d3c39');
      for (const r of resetsOf(a).filter(r => r.w === wk)) { const x = X0(r.h), on = r.h >= iv.a && r.h <= iv.b; if (wk) { hollow(c, x - 11, y + 59, 22, on ? BONE : '#6b6862', false, 3); } else if (r.h === a.five[1]) rect(c, x - 11, y + 59, 22, 22, on ? BONE : '#6b6862'); else rect(c, x - 1, y + 60, 3, 20, on ? BONE : '#6b6862'); } });
    const ay = 600 + rows.length * rh; [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']].forEach(([h, n], i) => { rect(c, X0(h) - 1, ay - 20, 2, 12, '#4a4946'); TX(c, n, X0(h), ay + 24, { s: 28, c: MUTED, a: i === 0 ? 'left' : i === 5 ? 'right' : 'center' }); });
  } },
  // Coverage: one lane for each plan, a block of squares for each day
  coverage: { name: 'Coverage', draw(c) {
    const lanes = lanesOf(), all = lanes.map(a => ({ a, c: checks(a) })), n = covCount(all.map(l => l.c)); plate(c, { title: 'Coverage', period: 'Last 7 days', num: String(n.all), note: 'hours that every plan cleared its reserve' });
    const cs = 32, lh = 270;
    all.forEach((l, k) => { const y = 560 + k * (lh + 12), col = ACOL[l.a.id] ?? '#9a948a', cleared = l.c.filter(x => x.s === 'o').length; rect(c, 72, y + 4, 22, 22, col); TX(c, l.a.name, 108, y + 26, { s: 34, w: 600 }); TX(c, `${cleared} h`, PRW - 72, y + 26, { s: 34, c: MUTED, a: 'right' });
      l.c.forEach((x, i) => { const sx = 72 + i % 24 * (cs + 4), sy = y + 44 + Math.floor(i / 24) * (cs - 5 + 4); x.s === 'o' ? rect(c, sx, sy, cs, cs - 5, col) : x.s === 'l' ? hollow(c, sx, sy, cs - 5, CORAL, false, 2.5) : hollow(c, sx, sy, cs - 5, '#4a4946', false, 2); }); });
  } },
  // Review receipt: what was recorded, and one estimated-value-to-price ratio. No advice.
  review: { name: 'Review', draw(c) {
    const a = A5.find(x => x.id === X.sel && x.cost) ?? A5.find(x => x.cost), f = reviewFacts(a), price = parseFloat(String(a.cost).replace(/[$,]/g, '')), per = a.per ?? 'Monthly', cost = per === 'Yearly' ? price / 12 : price, lanes = lanesOf().length || 1, value = sum(sessions.filter(s => s.d > 334 && s.tool === 1), s => s.tokens / 1e6 * PRICE[s.model]) / lanes, ratio = value / cost;
    plate(c, { title: 'Review', period: `${a.name}, 30 days`, num: ratio.toFixed(1) + '×', note: 'Estimated value against the price of the plan' });
    const x = 120, w = PRW - 240, y = 560, h = 1090; rect(c, x, y, w, h, '#ece6da'); for (let i = 0; i < w; i += 28) { rect(c, x + i, y - 1, 14, 14, BG); rect(c, x + i + 14, y + h - 13, 14, 14, BG); }
    TX(c, 'Subscription review', x + 48, y + 90, { s: 44, w: 600, c: BG }); TX(c, `${a.name}, ${a.plan}`, x + 48, y + 142, { s: 32, c: '#4a4946' }); rect(c, x + 48, y + 176, w - 96, 2, BG);
    [['Price', `${a.cost} ${per.toLowerCase()}`], ['Renews', a.renew ?? 'Not set'], ['Recorded days', `${f.days} of 30`], ['Limit events', String(f.ev)], ['No reading', `${f.unk} h`], ['Cleared alone', f.alone === null ? 'Not available' : f.alone + ' h'], ['Plans compared', String(f.plans)]].forEach(([l, v], i) => leader(c, l, v, x + 48, x + w - 48, y + 262 + i * 84, { s: 38, lc: '#4a4946', vc: BG, dc: '#8a857b' }));
    rect(c, x + 48, y + 800, w - 96, 2, BG); leader(c, 'Estimated value, 30 days', '$' + full(value), x + 48, x + w - 48, y + 880, { s: 38, lc: '#4a4946', vc: BG, dc: '#8a857b' }); leader(c, 'Plan price', '$' + full(cost), x + 48, x + w - 48, y + 964, { s: 38, lc: '#4a4946', vc: BG, dc: '#8a857b' }); TX(c, ratio.toFixed(1) + '×', x + w - 48, y + 1050, { s: 84, w: 600, f: 'b', c: BG, a: 'right', ls: '-3px' });
  } },
  // Friends: seven tiles for each friend
  mosaic: { name: 'Friends', draw(c) {
    const was = R.aud; R.aud = 'friends'; const list = board(); R.aud = was; const on = list.map(p => DAYS7.map(d => active(String(p.i), d))), tot = on.flat().filter(Boolean).length, rh = 124;
    plate(c, { title: 'Friends', period: 'Last 7 days', num: `${tot} of ${list.length * 7}`, note: 'Example, tiles active in seven days' });
    list.forEach((p, i) => { const y = 560 + i * rh; if (p.me) rect(c, 72, y, PRW - 144, rh - 10, BONE); TX(c, String(p.r), 96, y + 72, { s: 40, w: 600, c: p.me ? BG : MUTED }); TX(c, p.me ? YOU : p.n, 160, y + 72, { s: 38, w: 600, c: p.me ? BG : BONE, ls: '0px' });
      on[i].forEach((a, j) => { const sx = 420 + j * 84, sy = y + 18; a ? rect(c, sx, sy, 72, 72, p.me ? BG : TEXT) : hollow(c, sx, sy, 72, p.me ? '#8a857b' : '#4a4946', false, 2); }); });
  } },
  // Leaderboard: you and the four people around you
  slice: { name: 'Leaderboard', draw(c) {
    const list = board(), me = list.find(p => p.me), i0 = Math.max(0, Math.min(list.length - 5, me.r - 3)), rows = list.slice(i0, i0 + 5), top = list[0].v, m = mine(R.period), share = m[0] ? m[2] / m[0] : 1;
    plate(c, { title: 'Leaderboard', period: PN[R.period], num: '#' + me.r, note: `of ${full(list.length)} ${R.aud === 'friends' ? 'friends' : 'people'}` });
    rows.forEach((p, i) => { const y = 560 + i * 214, h = 196; if (p.me) rect(c, 72, y, PRW - 144, h, BONE); const ink = p.me ? BG : BONE, dim = p.me ? '#4a4946' : MUTED; TX(c, String(p.r), 100, y + 100, { s: 88, w: 600, f: 'b', c: ink, ls: '-3px' }); TX(c, p.me ? YOU : p.n, 270, y + 78, { s: 50, w: 600, c: ink }); TX(c, rv(p.v), PRW - 100, y + 78, { s: 50, w: 600, c: ink, a: 'right' });
      const n = Math.max(1, Math.round(p.v / top * 28)); for (let j = 0; j < n; j++) rect(c, 270 + j * 26, y + 112, 21, 21, p.me ? TOOLS[j < n * share ? 0 : 1][1] : TEXT, p.me ? 1 : .8); });
  } },
  // Weekly recap: the last seven days as columns of squares
  recap: { name: 'Weekly recap', draw(c) {
    const days = [358, 359, 360, 361, 362, 363, 364], per = days.map(d => [0, 1].map(t => sum(sessions.filter(s => s.d === d && s.tool === t && match(s)), wt))), tot = sum(per.flat(), x => x), mx = Math.max(...per.map(p => p[0] + p[1]), 1), u = (WB.usd ? NICEU : NICE).find(n => mx / n <= 13) ?? 1, usual = usualPeriod(358, 7), ch = usual ? Math.round((tot - usual) / usual * 100) : null;
    plate(c, { title: 'Weekly recap', period: range(358, 364), num: short(tot), note: ch === null ? (WB.usd ? 'Estimated value' : 'Tokens') : `${ch > 0 ? '+' : ch < 0 ? '−' : ''}${Math.abs(ch)}% against your usual week` });
    per.forEach(([a, b], i) => { const x = 72 + i * 134 + 20, n0 = Math.round(a / u), n1 = Math.round(b / u); for (let j = 0; j < n0 + n1; j++) rect(c, x, 1560 - (j + 1) * 74, 66, 66, TOOLS[j < n0 ? 0 : 1][1]); TX(c, short(a + b), x + 33, 1560 - (n0 + n1) * 74 - 14, { s: 26, c: MUTED, a: 'center' }); TX(c, fmt(START + days[i] * DAY, { weekday: 'short' }), x + 33, 1612, { s: 30, c: MUTED, a: 'center' }); });
  } },
};

// ---- The picture itself: the layout runs again at 9:16 and its squares, lines and labels are drawn into the print -------------------
function labelLines(l) {
  let html = l.html; if (!PR.names) PROJECTS.forEach((n, i) => { html = html.split(n).join('Project ' + 'ABCDE'[i]); }); const d = document.createElement('div'), out = []; d.innerHTML = html; let cur = []; const big = l.cls?.includes('stack') || false;
  d.childNodes.forEach(n => { if (n.nodeType === 3) cur.push({ t: n.textContent, c: TEXT, w: 400 }); else if (n.tagName === 'B') { const sw = n.querySelector('i.sw'); if (sw) cur.push({ sw: sw.style.background, w: 400, c: TEXT }); cur.push({ t: n.textContent, c: n.classList.contains('low') ? CORAL : BONE, w: 600, big: n.classList.contains('big') }); } else if (n.tagName === 'SPAN') cur.push({ t: n.textContent, c: MUTED, w: 400 }); else if (n.tagName === 'I') return; if (big && n.nodeType === 1 && n.tagName !== 'I') { out.push(cur); cur = []; } }); if (cur.length) out.push(cur); return out.filter(r => r.length);
}
function snapshot(pw, ph) {
  const keep = { W, H }; W = pw; H = ph; lines = []; ghosts = []; year = null; P.forEach(p => { p.f = null; p.ses = null; p.day = undefined; p.u = units[p.i] ?? null; });
  try { const out = layouts[raceKey() || S.scene](); return { out, sq: P.filter(p => p.ta > .02 && p.ts > .2).map(p => ({ x: p.tx, y: p.ty, s: p.ts, w: p.tw, a: p.ta, c: `rgb(${p.tr | 0} ${p.tg | 0} ${p.tb | 0})`, rot: p.trot, o: p.o })), lines: lines.slice(), ghosts: ghosts.slice() }; } finally { W = keep.W; H = keep.H; go(0); }
}
function drawPicture(c) {
  const p = pic(), name = PICS.find(q => q[0] === p)[1], f = 2, pw = 468, ph = p === 'total' ? 640 : 570, oy = p === 'total' ? 520 : 560, ox = 72, snap = snapshot(pw, ph); plate(c, { title: name, period: range(S.from, S.to), ...(p === 'total' ? {} : { num: short(total), note: WB.usd ? 'Estimated value' : 'Tokens' }) });
  const ys = [...snap.sq.flatMap(q => [q.y - q.s / 2, q.y + q.s / 2]), ...snap.out.labels.filter(l => l.html || l.cls?.includes('axis')).flatMap(l => [l.y, l.y + (l.cls?.includes('stack') ? 34 : 17)]), ...snap.lines.flatMap(l => l[3] === 'c' ? [l[1] - l[2], l[1] + l[2]] : [l[1], l[3]])].filter(Number.isFinite), top = Math.min(...ys), bot = Math.max(...ys), band = [540, 1700], oy2 = p === 'total' ? oy : Math.max(band[0] - top * f, Math.min(band[1] - bot * f, (band[0] + band[1]) / 2 - (top + bot) / 2 * f));
  c.save(); c.translate(ox, oy2); c.scale(f, f); c.strokeStyle = LINEC; c.lineWidth = 1 / f;
  for (const l of snap.lines) { c.beginPath(); if (l[3] === 'c') c.arc(l[0], l[1], l[2], 0, 7); else { c.strokeStyle = l[4] ? '#6b6862' : LINEC; c.moveTo(l[0], l[1]); c.lineTo(l[2], l[3]); } c.stroke(); }
  c.strokeStyle = BONE; c.setLineDash([3, 3]); for (const g of snap.ghosts) c.strokeRect(g.x, g.y, g.w, g.h); c.setLineDash([]);
  for (const q of snap.sq) { c.globalAlpha = q.a; c.fillStyle = q.c; if (Math.abs(q.rot) > .01) { c.save(); c.translate(q.x, q.y); c.rotate(q.rot); c.fillRect(-q.s / 2, -q.s / 2, q.s, q.s); c.restore(); } else if (q.o) { c.strokeStyle = q.c; c.lineWidth = 1; if (q.o === 2) c.setLineDash([2, 2]); c.strokeRect(q.x - q.s / 2 + .5, q.y - q.s / 2 + .5, q.s - 1, q.s - 1); c.setLineDash([]); } else { const w = Math.max(q.s, q.w); c.fillRect(w > q.s + 1 ? q.x : q.x - q.s / 2, q.y - q.s / 2, w, q.s); } } c.globalAlpha = 1;
  for (const l of snap.out.labels) { const rows = labelLines(l); let y = l.y; for (const row of rows) { const big = row.some(r => r.big), fs = (big ? 34 : l.cls?.includes('axis') ? 11 : 13), W2 = row.reduce((a, r) => { if (r.sw) return a + 17; c.font = `${r.w} ${r.big ? 34 : fs}px ${r.big ? '"Bricolage Grotesque"' : '"DM Sans"'}`; return a + c.measureText(r.t).width; }, 0); let x = l.x - (l.anchor ?? 0) * W2; c.textAlign = 'left'; for (const r of row) { if (r.sw) { c.fillStyle = r.sw; c.fillRect(x, y + 3, 9, 9); x += 17; continue; } c.font = `${r.w} ${r.big ? 34 : fs}px ${r.big ? '"Bricolage Grotesque"' : '"DM Sans"'}`; c.fillStyle = r.c; if (l.cls?.includes('axis') && r.c === TEXT) c.fillStyle = MUTED; c.fillText(r.t, x, y + (big ? 30 : 11)); x += c.measureText(r.t).width; } y += big ? 36 : 17; } }
  c.restore();
}
PRINTS.picture = { name: 'Picture', draw: drawPicture };

// ---- The dialog ------------------------------------------------------------------------------------------------------------------------------------------------
let shareBox = null;
function shareClose() { shareBox?.remove(); shareBox = null; }
const usesNames = () => S.page === 'overview' && PR.kind === 'picture' && (pic() === 'parts' && S.by === 'project' || pic() === 'map' && M.row === 'project' || pic() === 'sessions' && M.ses === 'time');
function shareContext() {
  if (S.page === 'accounts') return { list: ['planner', 'coverage', 'review'], def: AX.review ? 'review' : AX.mode === 'cov' ? 'coverage' : 'planner' };
  if (S.page === 'rank') return { list: ['mosaic', 'slice'], def: R.aud === 'friends' ? 'mosaic' : 'slice' };
  const p = pic(); if (p === 'left') return { list: ['live', 'ghost', 'predicted'], def: GD.open !== null ? 'ghost' : 'live' };
  if (p === 'ring') return { list: ['fingerprint', 'picture', 'recap'], def: 'fingerprint' }; if (p === 'year') return { list: ['picture', 'records', 'recap'], def: 'picture' };
  if (p === 'days') return { list: ['picture', 'race', 'recap'], def: RP.on && RACE.on ? 'race' : 'picture' }; return { list: ['picture', 'recap'], def: 'picture' };
}
const shAvail = k => k === 'predicted' ? predAll().some(p => p.state === 'show') : k === 'race' ? !!(RACE.on ? RACE.b : S.from !== S.to && raceSlice()) : k === 'review' ? A5.some(a => a.cost) : true;
function shareRender(canvas) { const off = document.createElement('canvas'); off.width = PRW; off.height = PRH; const c = off.getContext('2d'); PRINTS[PR.kind].draw(c); if (canvas) { const g2 = canvas.getContext('2d'); g2.clearRect(0, 0, canvas.width, canvas.height); g2.imageSmoothingQuality = 'high'; g2.drawImage(off, 0, 0, canvas.width, canvas.height); } return off; }
function sharePaint() {
  if (!shareBox) return; const ctx = shareContext(); 
  const seg = shareBox.querySelector('#skind'); seg.hidden = ctx.list.length < 2; seg.querySelectorAll('button').forEach(b => { b.disabled = !shAvail(b.dataset.k); }); mark(seg, b => b.dataset.k === PR.kind);
  const nm = shareBox.querySelector('[data-share="names"]'); nm.hidden = !usesNames(); nm.textContent = PR.names ? 'Project names shown' : 'Project names hidden'; shareRender(shareBox.querySelector('canvas'));
}
function shareOpen() {
  if (shareBox) { shareClose(); return; } if (S.page !== 'overview') compute(); const ctx = shareContext(); PR.kind = shAvail(ctx.def) ? ctx.def : ctx.list.find(shAvail); PR.names = false;
  shareBox = el('div', 'share', `<h2><b>Share</b><span>1080 \u00d7 1920 PNG</span></h2><div class="seg sm" id="skind" role="group" aria-label="Print"><i></i>${shareContext().list.map(k => `<button data-k="${k}">${PRINTS[k].name}</button>`).join('')}</div><canvas width="540" height="960"></canvas><div class="acts"><button class="btn solid" data-share="save">Save image</button><button class="btn" data-share="close">Close</button><button class="btn" data-share="names" hidden></button></div>`); shareBox.setAttribute('role', 'dialog'); shareBox.setAttribute('aria-label', 'Share');
  document.body.append(shareBox); sharePaint(); shareBox.querySelector('[data-share="save"]').focus();
  shareBox.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.k) { PR.kind = b.dataset.k; sharePaint(); } else if (b.dataset.share === 'close') shareClose(); else if (b.dataset.share === 'names') { PR.names = !PR.names; sharePaint(); } else if (b.dataset.share === 'save') shareRender(null).toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = `openusage-${PR.kind}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }); };
}
document.addEventListener('click', e => { if (e.target.closest('nav [data-act="share"], .shr')) { e.stopPropagation(); shareOpen(); } else if (shareBox && !e.target.closest('.share')) shareClose(); }, true);
