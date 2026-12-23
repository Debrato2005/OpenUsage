import { ReadingDetails } from '../overview-glance';
import { accountKey, accountTool, windowKey, windowsOf } from '../report/flow-map';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle } from '../viz';
import { useLimitTimes } from '../workbench/use-capacity';
import { POOL, type Line, type Target } from './field';
import type { Hit, Label, Layout, Scope } from './scenes';
import type { Prediction } from '../workbench/contract';
import './left.css';

const tone = (n: number) => n <= 10 ? 'low' : n <= 25 ? 'warn' : 'strong';
const na = 'Not available';

// The headline, grid, timeline and evidence drawer all refer to the same saved windows.
function windows(s: Scope) {
  return s.profiles.flatMap(profile => {
    const quota = s.quotas[profile.id];
    if (!quota) return [];
    return windowsOf(quota).map(({ limit, name, window }) => {
      const key = windowKey(profile, limit, window.label);
      const role = quota.limits.find(l => l.limitId === limit)?.primary === window ? 'primary' : 'secondary';
      const reset = window.resetsAtUnix;
      const passed = reset !== null && reset <= s.now;
      const inactive = profile.connectionState !== 'connected' ? 'Disconnected' : quota.monitoring === 'paused' ? 'Paused'
        : quota.freshness === 'stale' ? 'Stale' : quota.freshness !== 'fresh' ? 'Freshness unknown' : null;
      const status = passed || window.resetState === 'due' ? 'Reset due'
        : window.resetState === 'unconfirmed' ? 'Reset unconfirmed' : inactive;
      const comparison = !status ? s.comparison?.(quota, limit, role, window.windowDurationMins) : null;
      // An earlier reset can stay unresolved while the provider already reports the next one.
      const prediction = !passed && !inactive ? s.prediction?.(quota, limit, role, window.windowDurationMins) ?? null : null;
      const weather = s.weather?.(quota, window.windowDurationMins) ?? null;
      const value = window.derivedRemainingPercent;
      const inspect = () => s.open({ label: window.label + ' details', title: <bdi>{profile.label}</bdi>, content: <dl className="detail-rows">
        <dt>Limit</dt><dd><bdi>{name}</bdi></dd><dt>Window</dt><dd>{window.label}</dd>
        <dt>Left</dt><dd>{value}%, derived from {window.usedPercent}% used</dd>
        {status && <><dt>Status</dt><dd>{status}</dd></>}
        <dt>Resets</dt><dd>{reset === null ? na : s.when(new Date(reset * 1000))}</dd>
        <ReadingDetails quota={quota} provider={profile.provider} />
      </dl> });
      const ghost = comparison && { ...comparison, inspect: () => s.open({
        label: 'Usual remaining (Ghost Mode)', title: <>{profile.label} · {window.label}</>, content: comparison.content
      }) };
      return { profile, quota, name, window, key, account: accountKey(profile), status, value, ghost, prediction, weather, inspect };
    });
  }).slice(0, 32);
}
type WindowRow = ReturnType<typeof windows>[number];

/** Predicted usage in words, with clock times in the lead. */
function predicted(p: Prediction, when: (t: number) => string) {
  if (p.kind === 'lasts') return 'Lasts until reset';
  if (p.kind === 'pace') return `At this pace, runs out ${when(p.at)}`;
  return `Runs out ${p.high === null ? `${when(p.low)} or at reset` : `${when(p.low)}–${when(p.high)}`}`;
}
/** A short time ahead of now for a grid cell, such as 45m, 2h30 or 3d. */
function ahead(t: number, now: number) {
  const m = Math.max(1, Math.round((t - now) / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h >= 48 ? `${Math.round(h / 24)}d` : `${h}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
}
function predictedShort(p: Prediction, now: number) {
  if (p.kind === 'lasts') return 'Lasts to reset';
  if (p.kind === 'pace') return `Out in ~${ahead(p.at, now)}`;
  return `Out in ${ahead(p.low, now)}${p.high === null ? '+' : `–${ahead(p.high, now)}`}`;
}

function leading(rows: WindowRow[], pin: string | null) {
  const pinned = rows.find(row => row.key === pin);
  if (pinned) return pinned;
  const account = rows.filter(row => row.account === pin);
  const candidates = account.length ? account : rows;
  // Prefer current observations. If all are stale, the headline explicitly says "saved".
  const current = candidates.filter(row => !row.status);
  return (current.length ? current : candidates).reduce((a, b) => a.value <= b.value ? a : b);
}

function Lead({ s, row }: { s: Scope; row: WindowRow }) {
  const { clock, weekday, calendar, when } = useLimitTimes();
  const { profile, window, value, status, ghost, prediction, weather } = row;
  const active = s.pin === row.key || s.pin === row.account;
  const reset = window.resetsAtUnix;
  const pastDue = status === 'Reset due' || status === 'Reset unconfirmed';
  const observed = Date.parse(row.quota.observedAtUtc);
  return <div className="limits-lead" data-leading-window={row.key}>
    <div className="limits-subject">
      <div className="limits-context">
        <span>{status ?? (active ? 'Selected' : 'Lowest remaining')}</span>
        {active && <button type="button" className="unpin-limit" onClick={() => s.toggle(s.pin!)}>Unpin</button>}
      </div>
      <h2><bdi>{profile.label}</bdi> <span>{window.label}</span></h2>
      <button type="button" className="leading-number" data-tone={tone(value)} aria-haspopup="dialog"
        aria-label={`${profile.label} ${window.label} details, ${value}% ${status ? 'saved' : 'left'}`} onClick={row.inspect}>
        <b>{value}%</b> {status ? 'saved' : 'left'}
      </button>
    </div>
    <div className="limits-deadline">
      <strong>{pastDue ? status : reset === null ? 'Reset unknown' : <ResetCountdown phrase resetsAtUnix={reset} />}</strong>
      {reset !== null && (!pastDue || reset > s.now) && <time dateTime={new Date(reset * 1000).toISOString()}>{pastDue ? `${calendar.format(reset * 1000)} reported` : `${weekday.format(reset * 1000)} ${clock.format(reset * 1000)} expected`}</time>}
      {Number.isFinite(observed) && <span>Saved {when(observed, s.now * 1000)}</span>}
    </div>
    <div className="limits-reference">
      {s.ghostToggle}{s.weatherToggle}
      {ghost && <button type="button" aria-haspopup="dialog" onClick={ghost.inspect}>
        <strong>{ghost.usual}% usual</strong>
        <span>{ghost.difference === 0 ? 'At your usual level' : `${Math.abs(ghost.difference)} points ${ghost.difference < 0 ? 'below' : 'above'} usual`}</span>
      </button>}
      {ghost?.unusual && <span className="unusual-badge" data-unusual={ghost.unusual}>Unusual</span>}
      {prediction && <span className="limits-prediction" data-prediction={prediction.kind}>{predicted(prediction, t => when(t, s.now * 1000))}</span>}
      {weather && <span className="limits-weather" data-weather-unusual={weather.unusual}>{weather.text}{weather.unusual && <> · <b className="unusual-badge">Unusual</b></>}</span>}
    </div>
  </div>;
}

/** Pins change the subject, never the order of the grids. The pool still adapts to
 * every measured window, including accounts beyond the first four. */
export function left(s: Scope): Layout {
  const { w, h, now } = s;
  const own = windows(s), n = own.length;
  const targets: Target[] = [], hits: Hit[] = [], labels: Label[] = [], lines: Line[] = [];
  if (!n) return { targets, hits, labels, lines, square: false, caption: <>{na} {s.ghostToggle}</>,
    summary: na, head: ['Window', 'Left'], rows: [] };
  const selected = leading(own, s.pin);
  const each = [100, 50, 25, 20, 10].find(v => v * n <= POOL) ?? 10;
  const percent = 100 / each, gridW = each >= 50 ? 10 : 5, gridH = each / gridW;
  const narrow = w < 680, compact = h < 720;
  const width = Math.min(1190, w - (narrow ? 32 : 88));
  const gap = Math.max(14, Math.min(42, w * .034));
  const capacity = Math.max(1, Math.floor((width + gap) / (134 + gap)));
  const cols = Math.min(n, capacity, w < 810 ? 2 : n === 7 || n === 8 ? 4 : 8);
  const rows = Math.ceil(n / cols);
  const refRows =
    (s.ghostToggle ? 1 : 0) +
    (s.weatherToggle ? 1 : 0) +
    (selected.ghost ? 2 : 0) +
    (selected.ghost?.unusual ? 1 : 0) +
    (selected.prediction ? 2 : 0) +
    (selected.weather ? 2 : 0);
  const refHeight = refRows * 22 + (refRows > 0 ? 18 : 0);
  const lead = Math.max(narrow ? 178 : compact ? 116 : 146, narrow ? refHeight + 92 : refHeight + 24);
  const head = compact ? 78 : 90, bottom = compact ? 64 : 72;
  const maxCell = Math.min(360, (width - gap * (cols - 1)) / cols);
  const minCell = Math.min(maxCell, 144);
  const minHeight = 12 + lead + rows * (head + minCell * gridH / gridW + bottom) + 46;
  const axis = n <= 8 && h >= Math.max(420, minHeight + 128);
  const axisLabels: Label[] = [];
  let foot = 46;
  const ahead = own.flatMap(o => o.window.resetsAtUnix === null ? [] : [{ o, hours: (o.window.resetsAtUnix - now) / 3600 }]).filter(r => r.hours > 0).sort((a, b) => a.hours - b.hours);
  if (axis && ahead.length) {
    const ay = h - 66, last = Math.max(168, ...ahead.map(r => r.hours)), px = (hours: number) => 40 + Math.log10(1 + hours * 2) / Math.log10(1 + last * 2) * (w - 80);
    lines.push({ kind: 'line', a: [40, ay], b: [w - 40, ay] });
    for (const [hours, name] of [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']] as const) { lines.push({ kind: 'line', a: [px(hours), ay - 3], b: [px(hours), ay + 3] }); axisLabels.push({ id: `x${hours}`, x: px(hours), y: ay + 8, anchor: hours === 0 ? 0 : hours === 168 && last === 168 ? 1 : .5, look: 'axis', node: name }); }
    // A name takes the lowest level where it meets no other name and no other line.
    const taken: { l: number; r: number; x: number; level: number }[] = [];
    ahead.forEach(r => { const x = px(r.hours), side = x > w - 150 ? 1 : x < 110 ? 0 : .5, wide = 16 + (r.o.profile.label.length + r.o.window.label.length) * 6.6, l = x - wide * side, e = x + wide * (1 - side), clash = (level: number) => taken.some(t => t.level === level && l < t.r && t.l < e || t.level > level && t.x > l && t.x < e || level > t.level && x > t.l && x < t.r), level = [0, 1, 2, 3].find(v => !clash(v)) ?? 3, up = 18 + level * 19; foot = Math.max(foot, 66 + up + 31); taken.push({ l, r: e, x, level }); lines.push({ kind: 'line', a: [x, ay - up], b: [x, ay], strong: true }); axisLabels.push({ id: `t:${r.o.key}`, x, y: ay - up - 19, anchor: side, focus: r.o.key, pin: r.o.key, low: r.o.window.derivedRemainingPercent <= 10, node: <><b><bdi>{r.o.profile.label}</bdi></b> <span>{r.o.window.label}</span></> }); });
  }
  const cell = Math.floor(Math.min(maxCell, Math.max(minCell, ((h - lead - foot - 12) / rows - head - bottom) * gridW / gridH)));
  const c = cell / gridW, rowHeight = head + c * gridH + bottom;
  const full = cols * cell + (cols - 1) * gap;
  const x0 = Math.round((w - full) / 2);
  const y0 = Math.max(12, Math.min(112, h - lead - foot - rows * rowHeight));
  const outer = Math.min(width, Math.max(full, 990));
  labels.push({ id: 'leading', look: 'cover', x: (w - outer) / 2, y: y0, width: outer, node: <Lead s={s} row={selected} /> });
  own.forEach((o, k) => {
    const x = Math.round(x0 + k % cols * (cell + gap)), y = Math.round(y0 + lead + Math.floor(k / cols) * rowHeight);
    const notes = y + head + c * gridH + 7;
    const v = o.value, level = tone(v), full = v === 0 ? 0 : Math.max(1, Math.round(v / percent)), reset = o.window.resetsAtUnix;
    labels.push(
      { id: 'n:' + o.key, x, y, width: cell, focus: o.key, pin: o.key,
        node: <span className="limits-select" style={{ width: cell }} data-selected={o === selected || undefined} data-tone={level}>
          <b><bdi>{o.profile.label}</bdi></b> <span>{o.window.label}</span>
        </span> },
      { id: 'v:' + o.key, x, y: y + (compact ? 31 : 36), width: cell, focus: o.key, run: o.inspect,
        name: `${o.profile.label}, ${o.window.label}: ${v}% ${o.status ? 'saved' : 'left'}`,
        node: <span className="limits-amount" data-tone={level}><b style={{ fontSize: Math.max(23, Math.min(41.6, .14 * cell)) }}>{v}%</b> {o.status ? 'saved' : 'left'}</span> },
      { id: 'r:' + o.key, x, y: notes, look: 'axis', width: cell,
        node: o.status ?? (reset === null ? na : <ResetCountdown phrase resetsAtUnix={reset} />) });
    let reference = full;
    if (o.ghost) {
      const { usual, difference, inspect } = o.ghost;
      reference = Math.max(0, Math.min(each, Math.round(usual / percent)));
      const signWord = difference > 0 ? `+${difference} pts ahead` : difference < 0 ? `−${Math.abs(difference)} pts below` : 'on usual pace';
      labels.push({ id: 'ghost:' + o.key, x, y: notes + 21, width: cell, run: inspect, focus: o.key,
        name: o.profile.label + ' ' + o.window.label + ' usually ' + usual + '%',
        node: <span className="ghost-caption">Usually {usual}%{o.ghost.unusual ? <> · <b className="unusual-badge">Unusual</b></> : cell >= 194 && <> · {signWord}</>}</span> });
    }
    if (o.prediction) labels.push({ id: 'predict:' + o.key, x, y: notes + (o.ghost ? 42 : 21), width: cell, look: 'axis', focus: o.key,
      node: <span className="limits-prediction" data-prediction={o.prediction.kind}>{predictedShort(o.prediction, now * 1000)}</span> });
    const hit = hits.push({ run: () => s.toggle(o.key), tip: <>
      <TipTitle><bdi>{o.profile.label}</bdi></TipTitle><TipRow name="Limit" value={<bdi>{o.name}</bdi>} />
      <TipRow name={o.window.label + ' left'} value={v + '%'} />
      {o.status && <TipRow name="Status" value={o.status} />}
      <TipRow name="Resets" value={reset === null ? na : s.when(new Date(reset * 1000))} />
    </> }) - 1;
    for (let j = 0; j < each; j++) {
      const filled = j < full, different = filled !== (j < reference);
      targets.push({
        x: x + (j % gridW + .5) * c, y: y + head + (gridH - 1 - Math.floor(j / gridW) + .5) * c,
        s: c * .82, hit, key: o.key, tool: accountTool(o.profile),
        hollow: !filled, ink: filled ? level : different ? 'usual' : 'empty',
        ...(different && filled ? { outline: 'usual' } : {}),
      });
    }
  });
  labels.push(...axisLabels);
  return { minHeight, targets, hits, labels, lines, square: true, caption: <>One square, <b>{percent}%</b> left</>,
    summary: 'Left on each account', head: ['Window', 'Left'],
    rows: own.map(o => [`${o.profile.label}, ${o.name}, ${o.window.label}`, `${o.value}%`]) };
}
