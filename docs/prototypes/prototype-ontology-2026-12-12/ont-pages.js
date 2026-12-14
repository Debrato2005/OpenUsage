'use strict';
// Plans (Accounts) and Others (Rank): the Coverage lanes and the Review grid fill their panel, the Friends board gets its shared mosaic.
const shrIcon = '<svg viewBox="0 0 16 22" aria-hidden="true"><path d="M2.500 6V2.500H6M10 2.500h3.500V6M13.500 16v3.500H10M6 19.500H2.500V16"/><rect x="4.500" y="6.500" width="7" height="9"/></svg>';
const shrBtn = (cls = 'pn') => { const b = el('button', 'shr ' + cls, shrIcon); b.dataset.share = ''; b.setAttribute('aria-label', 'Share, 9:16 print'); return b; };

// ---- Coverage: lanes with the name above, each day a block of 4 by 6 hours, the height spread over the panel ---------------
let COV = null;
function covGeo(H, n) { const gp = 6, gw = (364 - 6 * gp) / 7, pc = gw / 4, rowsH = 6 * pc, lab = 14, head = 14, gapL = Math.max(8, Math.min(24, (H - head - n * (lab + rowsH)) / Math.max(1, n - 1))); return { gp, gw, pc, lab, head, lp: lab + rowsH + gapL, cell: pc - 2, h: head + (n - 1) * (lab + rowsH + gapL) + lab + rowsH }; }
function covSVG(H) {
  const lanes = lanesOf(), all = lanes.map(a => ({ a, c: checks(a) })), vis = all.filter(l => l.a.id !== AX.hide), hid = all.find(l => l.a.id === AX.hide), g = covGeo(H, all.length), hl = new Array(168).fill(false); COV = { all, g };
  if (hid) for (let i = 0; i < 168; i++) hl[i] = hid.c[i].s === 'l' && vis.some(l => l.c[i].s === 'o');
  const cx = i => Math.floor(i / 24) * (g.gw + g.gp) + (i % 24 % 4) * g.pc + 1, cy = (i, k) => g.head + k * g.lp + g.lab + Math.floor(i % 24 / 4) * g.pc + 1, svg = [];
  for (let d = 0; d < 7; d++) svg.push(`<text x="${d * (g.gw + g.gp)}" y="9">${7 - d}d</text>`); svg.push('<text x="364" y="9" text-anchor="end">Now</text>');
  all.forEach((l, k) => { const off = l.a.id === AX.hide, y = g.head + k * g.lp, col = ACOL[l.a.id] ?? '#9a948a'; svg.push(`<rect x="0" y="${y + 2}" width="8" height="8" fill="${off ? 'none' : col}" stroke="${col}" stroke-width="${off ? 1 : 0}"/><text class="nm ${off ? 'off' : ''}" x="14" y="${y + 10}" tabindex="0" role="button" aria-pressed="${off}" data-wb="hide" data-id="${l.a.id}">${esc(l.a.name)}</text>`);
    if (off) { svg.push(`<path d="M0 ${y + g.lab + 6}H364" stroke="#262628" stroke-dasharray="2 3"/>`); return; } for (let i = 0; i < 168; i++) svg.push(cellSVG(l.c[i].s, cx(i), cy(i, k), g.cell, col, hid && !hl[i] ? .28 : 1)); });
  return { svg: `<svg viewBox="0 0 364 ${g.h}" width="364" height="${g.h}" role="group" aria-label="Hourly checks, last 7 days">${svg.join('')}</svg>`, hn: hl.filter(Boolean).length, n: covCount(vis.map(l => l.c)), hid };
}
function covHTML(H = 250) {
  if (!lanesOf().length) return '<p style="color:var(--muted)">Not set</p>'; const { svg, hn, n, hid } = covSVG(H);
  return `<div class="covsum"><span><b>${n.all}</b>All cleared</span><span><b>${n.some}</b>Some</span><span><b>${n.one}</b>Only one</span><span><b>${n.none}</b>None</span><span><b>${n.unk}</b>Unknown</span></div>${hid ? `<div class="covsum" style="margin-top:-2px"><span><b>${hn}</b>Hours the others cleared and ${esc(hid.a.name)} did not</span></div>` : ''}<div class="cvs">${svg}</div><div class="key"><span><i style="background:var(--strong)"></i>Cleared</span><span><i class="o"></i>At or below</span><span><i class="u"></i>Unknown</span></div>`;
}
function covBind(box) {
  const svg = box.querySelector('svg'); if (!svg || !COV) return; const { all, g } = COV;
  svg.onmousemove = e => { const r = svg.getBoundingClientRect(), s = 364 / r.width, x = (e.clientX - r.left) * s, y = (e.clientY - r.top) * s, k = Math.floor((y - g.head) / g.lp), d = Math.floor(x / (g.gw + g.gp)), xi = Math.floor((x - d * (g.gw + g.gp)) / g.pc), yi = Math.floor((y - g.head - k * g.lp - g.lab) / g.pc), l = all[k]; if (!l || d < 0 || d > 6 || xi < 0 || xi > 3 || yi < 0 || yi > 5 || l.a.id === AX.hide) { wbTipOff(); return; } const c = l.c[d * 24 + yi * 4 + xi]; wbTip(`<b>${esc(l.a.name)}</b><dl><dt>${asOf(c.h)}</dt><dd>${STATE[c.s]}</dd>${c.s === 'u' ? '' : `<dt>Five-hour left</dt><dd>${c.five}%</dd><dt>Weekly left</dt><dd>${c.week}%</dd>`}</dl>`, e.clientX - 215, e.clientY - 110); };
  svg.onmouseleave = wbTipOff;
}
function covFit(side) { const box = side.querySelector('.big7'), cvs = box?.querySelector('.cvs'); if (!cvs) return; const H = cvs.clientHeight; if (H < 120) return; cvs.innerHTML = covSVG(H).svg; covBind(box); }

// ---- Review: the hourly grid takes the rest of the panel by opening a gap between the days --------------------------------
function reviewSVG(a, cks, H) {
  const x0 = 46, pc = (364 - x0) / 12, cell = pc - 3.5, days = 8, gapD = H ? Math.max(0, Math.min(24, (H - 16 - days * 2 * pc) / (days - 1))) : 0, Y = (d, half) => 16 + d * (2 * pc + gapD) + half * pc, col = ACOL[a.id] ?? '#9a948a', svg = [];
  [0, 3, 6, 9].forEach(h => svg.push(`<text x="${x0 + h * pc}" y="9">${String(h).padStart(2, '0')}</text>`)); const day0 = Math.floor((NOW - 167 * HOUR) / DAY);
  for (let r = 0; r < days; r++) svg.push(`<text x="0" y="${Y(r, 0) + cell - 5}">${sd((day0 + r) * DAY)}</text><text x="0" y="${Y(r, 1) + cell - 5}" style="fill:#4a4946">12:00</text>`);
  for (const c of cks) { const t = NOW - c.h * HOUR, r = Math.floor(t / DAY) - day0, hr = new Date(t).getUTCHours(); svg.push(`<g class="rc" data-h="${c.h}">${cellSVG(c.s, x0 + hr % 12 * pc, Y(r, hr >= 12 ? 1 : 0), cell, col)}</g>`); }
  const hh = Y(days - 1, 1) + pc; return `<svg viewBox="0 0 364 ${hh}" width="364" height="${hh}" role="group" aria-label="Hourly checks, last 7 days">${svg.join('')}</svg>`;
}
function reviewGrid(a, cks) { return `<div class="rg">${reviewSVG(a, cks, 0)}</div><div class="cov"><div class="key"><span><i style="background:var(--strong)"></i>Cleared</span><span><i class="o"></i>At or below</span><span><i class="u"></i>Unknown</span></div></div>`; }
function fitReview(s2, a, f) { const rg = s2.querySelector('.rg'); if (!rg) return; const H = rg.clientHeight; if (H > 200) rg.innerHTML = reviewSVG(a, f.cks, H); }

// ---- The Accounts panel: the chart modes fill the panel, and the panel carries the share crop ------------------------------
const aSide2 = aSide; aSide = function () {
  aSide2(); const side = document.querySelector('.ains'); if (!side) return; const cov = AX.mode === 'cov' && !AX.review; side.classList.toggle('cov', cov);
  const head = side.querySelector('header'); if (head && !head.querySelector('.shr')) head.append(shrBtn());
  if (cov) covFit(side);
};
new ResizeObserver(() => { if (S.page === 'accounts' && (AX.mode === 'cov' || AX.review)) aSide(); }).observe(stage);

// ---- Rank, Friends: one tile for each friend on each day, the group at a glance ----------------------------------------------
function friendsMosaic() {
  const bd = $('#rank .bd'); if (!bd) return; let m = bd.querySelector('.fmos'); if (R.aud !== 'friends') { m?.remove(); return; }
  if (!m) { m = el('section', 'fmos'); bd.append(m); m.onmouseover = e => { const t = e.target.closest('i[data-who]'); if (!t) return; wbTip(`<b>${t.dataset.name}</b><dl><dt>${fmt(START + Number(t.dataset.d) * DAY, { weekday: 'short', month: 'short', day: 'numeric' })}</dt><dd>${t.classList.contains('o') ? 'No activity' : 'Active'}</dd></dl>`, e.clientX + 12, e.clientY - 70); }; m.onmouseout = e => { if (e.target.closest('i[data-who]')) wbTipOff(); }; }
  const list = board(), n = list.length, on = list.map(p => DAYS7.map(d => active(String(p.i), d))), per = DAYS7.map((d, j) => on.filter(r => r[j]).length), avg = per.reduce((a, b) => a + b, 0) / 7;
  m.innerHTML = `<div class="fh"><b>Last 7 days</b><span class="proto">Example</span><span class="av">${avg.toFixed(1)} of ${n} active on an average day</span></div><div class="fr lt"><span class="mos2">${DAYS7.map(d => `<em>${fmt(START + d * DAY, { weekday: 'narrow' })}</em>`).join('')}</span></div>${list.map((p, i) => `<div class="fr${p.me ? ' me' : ''}" data-p="${p.i}"><span class="r">${p.r}</span><span class="nm">${p.me ? YOU : p.n}</span><span class="mos2">${DAYS7.map((d, j) => `<i class="${on[i][j] ? '' : 'o'}" data-who="${p.i}" data-name="${p.me ? YOU : p.n}" data-d="${d}"></i>`).join('')}</span><span class="c7">${on[i].filter(Boolean).length} of 7</span></div>`).join('')}<div class="fr tt"><span class="nm">Active</span><span class="mos2">${per.map(v => `<em>${v}</em>`).join('')}</span></div>`;
}
const rPage3 = rPage; rPage = function () { rPage3(); friendsMosaic(); const you = $('#rank .you'); if (you && !you.querySelector('.shr')) you.append(shrBtn('')); };
document.addEventListener('mouseover', e => { const r = e.target.closest?.('.bd[data-aud="friends"] .br, .fmos .fr[data-p]'), m = document.querySelector('.fmos'); if (!m) return; const id = r?.dataset.p ?? null; m.querySelectorAll('.fr[data-p]').forEach(t => t.classList.toggle('dim', id !== null && t.dataset.p !== id)); });
new ResizeObserver(() => { if (S.page === 'rank') friendsMosaic(); }).observe(stage);
