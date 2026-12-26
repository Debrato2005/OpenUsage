import type { ReactNode } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SubscriptionRecord } from '../contracts';
import type { Detail } from '../detail-panel';
import { Lcd } from '../machine/parts';
import { providerNames } from '../local-tools';
import { ReadingDetails } from '../overview-glance';
import { accountKey, accountTool, windowKey, windowsOf } from '../report/flow-map';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle, inked } from '../viz';
import type { Prediction, Sample } from '../workbench/contract';
import { comparisonFor, predictionFor } from '../workbench/comparison';
import { day, minute, useLimitTimes, type Capacity } from '../workbench/use-capacity';
import { weatherFor } from '../workbench/weather';
import { addDays, at, span } from './facts';
import type { Line, Place, Target } from './field';
import { bar, exact } from './kit';
import { px, rack, side } from './keys';
import { na, none, phone, sum, tint, waiting, type Hit, type Label, type Layout } from './scenes';
import './left.css';

type Times = Pick<ReturnType<typeof useLimitTimes>, 'when' | 'clock' | 'calendar' | 'weekday'>;
type Source = {
  profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; /** Milliseconds. */ now: number; stamp: (time: Date) => string;
  work: Pick<Capacity, 'reports'>; weather: Parameters<typeof weatherFor>[0]; open: (detail: Detail) => void;
};
/** Every saved limit once. The headline, the pictures and the details all read this one list. */
export function limitsOf({ profiles, quotas, now, stamp, work, weather, open }: Source) {
  return profiles.flatMap(profile => {
    const quota = quotas[profile.id];
    if (!quota) return [];
    const report = work.reports[profile.id];
    return windowsOf(quota).map(({ limit, name, window }) => {
      const role = quota.limits.find(l => l.limitId === limit)?.primary === window ? 'primary' as const : 'secondary' as const, reset = window.resetsAtUnix === null ? null : window.resetsAtUnix * 1000, passed = reset !== null && reset <= now;
      const signIn = profile.connectionState === 'authentication_required' || profile.connectionState === 'unauthorized';
      // Offline says that the provider is out of reach. It never says that the account is signed out.
      const states = [profile.connectionState === 'offline' ? 'Offline' : signIn ? 'Sign-in needed' : null, quota.monitoring === 'paused' ? 'Paused' : null, quota.freshness === 'stale' ? 'Stale' : quota.freshness !== 'fresh' ? 'Freshness unknown' : null].filter(s => s !== null);
      const status = passed || window.resetState === 'due' ? 'Reset due' : window.resetState === 'unconfirmed' ? 'Reset unconfirmed' : states[0] ?? null, value = window.derivedRemainingPercent, minutes = window.windowDurationMins;
      const comparison = !status ? comparisonFor(report, quota, limit, role, minutes) : null;
      // An earlier reset can stay unresolved while the provider already reports the next one.
      const prediction = !passed && !states.length ? predictionFor(report, quota, limit, role, minutes) : null;
      const own = report?.windows.find(r => r.window.limitId === limit && r.window.role === role && r.window.minutes === minutes) ?? null, observed = Date.parse(quota.observedAtUtc);
      const samples = (own?.changes ?? []).filter(s => Number.isFinite(observed) ? s.at <= observed : true), last = samples.at(-1);
      if (own && Number.isFinite(observed) && (!last || last.at < observed)) samples.push({ run: '', at: observed, remaining: value, reset, generation: null, eligible: true, confirmedReset: false });
      const inspect = () => open({ label: `${window.label} details`, title: <bdi>{profile.label}</bdi>, content: <dl className="detail-rows">
        <dt>Limit</dt><dd><bdi>{name}</bdi></dd><dt>Window</dt><dd>{window.label}</dd>
        <dt>Left</dt><dd>{value}%, derived from {window.usedPercent}% used</dd>
        {status && <><dt>Status</dt><dd>{[...new Set([status, ...states])].join(', ')}</dd></>}
        <dt>Resets</dt><dd>{reset === null ? na : stamp(new Date(reset))}</dd>
        <ReadingDetails quota={quota} provider={profile.provider} />
      </dl> });
      const tool = accountTool(profile);
      return { profile, quota, name, window, minutes, reset, key: windowKey(profile, limit, window.label), account: accountKey(profile), tool, ink: tool ? tint(tool) : 'other', status, signIn, passed, value, observed, samples, report: own, reserve: own?.reserve ?? null,
        ghost: comparison && { ...comparison, inspect: () => open({ label: 'Usual remaining (Ghost Mode)', title: <>{profile.label} · {window.label}</>, content: comparison.content }) },
        prediction, weather: report?.weather ? weatherFor(weather, profile.id, minutes) : null, weatherOn: !!report?.weather, inspect };
    });
  }).slice(0, 32);
}
export type Limit = ReturnType<typeof limitsOf>[number];
export type LeftScope = {
  w: number; h: number; rows: Limit[]; now: number; pin: string | null; ghost: boolean; times: Times; toggle: (key: string) => void;
  /** History: the shown time, and the moment that a replay has reached. */ span: 'day' | 'week'; cut: number | null;
  weather: { /** Null until the choice of the accounts is known. */ on: boolean | null; settled: boolean; control: ReactNode }; plans: Plan[] | null; year: LocalUsageView | null; addPlan: () => void; openPlan: (plan: Plan) => void;
};

const tone = (n: number) => n <= 10 ? 'low' : n <= 25 ? 'warn' : undefined;
const read = (s: LeftScope) => { const last = Math.max(...s.rows.map(r => r.observed).filter(Number.isFinite)); return Number.isFinite(last) ? <>Read {s.times.when(last, s.now)}</> : na; };
const table = (rows: Limit[]): [string, string][] => rows.map(r => [`${r.profile.label}, ${r.name}, ${r.window.label}`, `${r.value}%`]);
/** How much of a window's own time is still left, or null when the reset is not known. */
const evenOf = (r: Limit, now: number) => r.reset === null || !r.minutes || r.passed ? null : Math.max(0, Math.min(1, (r.reset - now) / (r.minutes * minute)));
/** The accounts on the lower rim. */
const accounts = (rows: Limit[]) => <>{[...new Map(rows.map(r => [r.account, r])).values()].map(r => <span key={r.account} className="rim-name"><i className="lamp" {...inked(r.ink)} aria-hidden="true" /><b>{providerNames[r.profile.provider ?? 'codex']}</b><bdi>{r.profile.label}</bdi></span>)}</>;
const mark = (kind: string, name: string) => <><i className={`unit-${kind}`} />{name}</>;

type Spot = { x: number; y: number; w: number; h: number };
/** One place for each limit. The accounts stand side by side with their windows below, or the other way round where it is narrow. */
function spots(w: number, h: number, rows: Limit[], least: [number, number]): { at: Spot[]; need: number } {
  const ph = phone(w), edge = ph ? 10 : 20, gx = ph ? 14 : 24, gy = ph ? 10 : 16, top = ph ? 8 : 14, room = w - edge * 2, n = rows.length, most = Math.max(1, Math.min(n, Math.floor((room + gx) / (least[0] + gx))));
  const groups = [...new Set(rows.map(r => r.account))], per = n / groups.length, even = Number.isInteger(per) && groups.every(g => rows.filter(r => r.account === g).length === per);
  const need = (cols: number) => { const lines = Math.ceil(n / cols); return top * 2 + lines * least[1] + (lines - 1) * gy; }, floor = need(most), size = (cols: number) => { const lines = Math.ceil(n / cols); return { cw: (room - (cols - 1) * gx) / cols, ch: Math.max(least[1], (h - top * 2 - (lines - 1) * gy) / lines) }; };
  let cols = most, best = -1;
  for (let c = 1; c <= most; c++) {
    if (need(c) > Math.max(h, floor) || even && per > 1 && c % per && c !== groups.length && c > 1) continue;
    const { cw, ch } = size(c), score = Math.min(cw / (least[0] * 1.25), ch / least[1]) + c * .001;
    if (score > best) { best = score; cols = c; }
  }
  const across = even && per > 1 && cols === groups.length && (!ph || per !== cols), { cw, ch } = size(cols);
  return { need: floor, at: rows.map((r, i) => { const col = across ? groups.indexOf(r.account) : i % cols, line = across ? rows.filter(x => x.account === r.account).indexOf(r) : Math.floor(i / cols); return { x: edge + col * (cw + gx), y: top + line * (ch + gy), w: cw, h: ch }; }) };
}
/** The level in large digits, and whose it is. */
function heading(labels: Label[], r: Limit, { x, y, w }: Spot, value: number | null = r.value, right = 0) {
  const text = value === null ? na : `${value}%`, wide = value === null ? 78 : String(value).length * 16 + 30;
  labels.push({ id: `v:${r.key}`, x, y, look: 'window', focus: r.key, run: r.inspect, name: `${r.profile.label}, ${r.window.label}: ${value === null ? na : `${value}% ${r.status ? 'saved' : 'left'}`}`, node: <b data-tone={value === null ? undefined : tone(value)} data-none={value === null ? '' : undefined}>{text}</b> },
    { id: `n:${r.key}`, x: x + wide, y: y + 1, look: 'lane', width: Math.max(40, w - wide - right), focus: r.key, pin: r.key, name: `${r.profile.label} ${r.window.label}`, node: <><b><bdi>{r.profile.label}</bdi></b><small>{r.window.label}{r.status && `, ${r.status}`}</small></> });
}
const resetsIn = (r: Limit): ReactNode => r.passed ? 'Reset due' : r.reset === null ? 'Reset not available' : <ResetCountdown phrase resetsAtUnix={r.reset / 1000} />;
const tip = (r: Limit, s: LeftScope, more?: ReactNode) => { const even = evenOf(r, s.now); return <><TipTitle><bdi>{r.profile.label}</bdi>, {r.window.label}</TipTitle><TipRow ink={r.ink} name="Left" value={`${r.value}%`} />{r.ghost && <TipRow name="Usually" value={`${r.ghost.usual}%`} />}{even !== null && <TipRow name="Even pace" value={`${Math.round(even * 100)}%`} />}{r.status && <TipRow name="Status" value={r.status} />}<TipRow name="Resets" value={r.reset === null ? na : s.times.when(r.reset, s.now)} />{more}</>; };
/** The usual level of a window, as a caption that opens its evidence. */
const usual = (r: Limit): Pick<Label, 'name' | 'run' | 'node'> => ({ run: r.ghost!.inspect, name: `${r.profile.label} ${r.window.label} usually ${r.ghost!.usual}%`, node: <span className="ghost-caption">Usually {r.ghost!.usual}%{r.ghost!.unusual && <> <b className="unusual-badge">Unusual</b></>}</span> });

/** Predicted usage in words, with clock times in the lead. */
function predicted(p: Prediction, when: (t: number) => string) {
  if (p.kind === 'lasts') return 'Lasts until reset';
  if (p.kind === 'pace') return `At this pace, runs out ${when(p.at)}`;
  return `Runs out ${p.high === null ? `${when(p.low)} or at reset` : `${when(p.low)}–${when(p.high)}`}`;
}
/** A short time ahead of now for a small label, such as 45m, 2h30 or 3d. */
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
const forecastText = (r: Limit, now: number): Pick<Label, 'node'> => ({ node: r.prediction ? <span className="limits-prediction" data-prediction={r.prediction.kind}>{predictedShort(r.prediction, now)}</span> : r.status ?? na });

/** The limit that matters first: the pinned one, or the least that is left. An account that needs a sign-in does not lead. */
export function leading(rows: Limit[], pin: string | null) {
  const pinned = rows.find(row => row.key === pin);
  if (pinned) return pinned;
  const account = rows.filter(row => row.account === pin), usable = rows.filter(row => !row.signIn), candidates = account.length ? account : usable.length ? usable : rows;
  // Prefer current observations. If all are old, the headline says that they are saved.
  const current = candidates.filter(row => !row.status || row.status === 'Offline');
  return (current.length ? current : candidates).reduce((a, b) => a.value <= b.value ? a : b);
}
/** The headline over the board. */
export function Lead({ rows, pin, now, onUnpin, tools, weather }: { rows: Limit[]; pin: string | null; now: number; onUnpin: () => void; tools: ReactNode; weather: (row: Limit) => { text: string; unusual: boolean } | null }) {
  const { clock, weekday, calendar, when } = useLimitTimes();
  const row = leading(rows, pin), { profile, window, value, status, ghost, prediction, reset, observed } = row, share = weather(row);
  const active = pin === row.key || pin === row.account, due = status === 'Reset due' || status === 'Reset unconfirmed';
  return <div className="limits-lead" data-leading-window={row.key}>
    <div className="limits-subject">
      <button type="button" className="leading-number" aria-haspopup="dialog" aria-label={`${profile.label} ${window.label} details, ${value}% ${status ? 'saved' : 'left'}`} onClick={row.inspect}><Lcd><b data-tone={tone(value)}>{value}%</b> {status ? 'saved' : 'left'}</Lcd></button>
      <div><h2><bdi>{profile.label}</bdi> <span>{window.label}</span></h2>
        <div className="limits-context"><span>{status ?? (active ? 'Selected' : 'Lowest remaining')}</span>{active && <button type="button" className="unpin-limit" onClick={onUnpin}>Unpin</button>}</div></div>
    </div>
    <div className="limits-deadline">
      <strong>{due ? status : reset === null ? 'Reset unknown' : <ResetCountdown phrase resetsAtUnix={reset / 1000} />}</strong>
      {reset !== null && (!due || reset > now) && <time dateTime={new Date(reset).toISOString()}>{due ? `${calendar.format(reset)} reported` : `${weekday.format(reset)} ${clock.format(reset)} expected`}</time>}
      {Number.isFinite(observed) && <span>Saved {when(observed, now)}</span>}
    </div>
    <div className="limits-reference">
      {ghost && <button type="button" aria-haspopup="dialog" onClick={ghost.inspect}><strong>{ghost.usual}% usual</strong> <span>{ghost.difference === 0 ? 'At your usual level' : `${Math.abs(ghost.difference)} points ${ghost.difference < 0 ? 'below' : 'above'} usual`}</span></button>}
      {ghost?.unusual && <span className="unusual-badge" data-unusual={ghost.unusual}>Unusual</span>}
      {prediction && <span className="limits-prediction" data-prediction={prediction.kind}>{predicted(prediction, t => when(t, now))}</span>}
      {share && <span className="limits-weather" data-weather-unusual={share.unusual}>{share.text}{share.unusual && <> · <b className="unusual-badge">Unusual</b></>}</span>}
    </div>
    <div className="limits-tools">{tools}</div>
  </div>;
}

/** What is left now. One key is 1%. An outline shows the usual level, so the keys between the two are the difference. */
export function now(s: LeftScope): Layout {
  const { w, h, rows } = s, ph = phone(w), head = ph ? 38 : 42;
  // The notes stand beside the keys or under them, where the keys are larger.
  const ways = (ph ? [true] : [false, true]).map(under => { const own = spots(w, h, rows, ph ? [138, 172] : under ? [130, 200] : [216, 150]), foot = under ? 50 : 2; return { ...own, under, pitch: (spot: Spot) => px(Math.max(4, Math.min((spot.h - head - foot) / 10, (spot.w - (under ? 4 : 126)) / 10, 40))) }; });
  const { at: places, need, under, pitch: pitchOf } = ways.reduce((a, b) => b.at[0] && b.need <= Math.max(h, a.need) && b.pitch(b.at[0]) > a.pitch(a.at[0]!) ? b : a);
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [];
  rows.forEach((r, i) => {
    const slot = places[i]!, pitch = pitchOf(slot), spot = under ? { ...slot, y: slot.y + Math.max(0, slot.h - head - 10 * pitch - 50) / 2 } : slot, { x, y } = spot, size = side(pitch), top = y + head, usually = r.ghost ? Math.round(r.ghost.usual) : null;
    heading(labels, r, spot);
    rack(bed, x, top, 10, 10, pitch);
    for (let q = 0; q < 100; q++) {
      const on = q < r.value, usual = usually !== null && (on ? q >= usually : q < usually);
      if (on || usual) targets.push({ id: `${r.key}${q}`, x: x + (q % 10 + .5) * pitch, y: top + (9 - Math.floor(q / 10) + .5) * pitch, s: size, ink: on ? r.ink : 'usual', ...(on ? {} : { hollow: true }), ...(on && usual ? { outline: 'usual' } : {}), key: r.key, tool: r.tool });
    }
    const even = evenOf(r, s.now);
    if (even !== null) { const line = top + 10 * pitch * (1 - even); lines.push({ kind: 'line', a: [x - 7, line], b: [x - 2, line], ink: 'strong', width: 2 }, { kind: 'line', a: [x + 10 * pitch + 2, line], b: [x + 10 * pitch + 7, line], ink: 'strong', width: 2 }); }
    hits.push({ area: { x: x - 3, y: top - 3, w: 10 * pitch + 6, h: 10 * pitch + 6 }, run: r.inspect, tip: () => tip(r, s) });
    const beside = x + 10 * pitch + 15, room = under ? spot.w : spot.x + spot.w - beside, notes: Label[] = [
      { id: `predict:${r.key}`, x: 0, y: 0, focus: r.key, ...forecastText(r, s.now) },
      ...(r.ghost ? [{ id: `ghost:${r.key}`, x: 0, y: 0, focus: r.key, ...usual(r) }] : []),
      { id: `r:${r.key}`, x: 0, y: 0, look: 'axis' as const, node: resetsIn(r) }];
    // An account without a forecast has no line for it, because its state is under its name.
    const own = r.prediction ? notes : notes.slice(1);
    own.forEach((note, k) => labels.push({ look: 'info', ...note, width: room, x: under ? x : beside, y: under ? top + 10 * pitch + (ph ? 3 : 6) + k * (ph ? 15.5 : 16) : top + 10 * pitch - (own.length - k) * 18 }));
  });
  return { targets, bed, lines, labels, hits, need, caption: read(s), unit: <>{mark('key', 'One key, 1%')}{rows.some(r => evenOf(r, s.now) !== null) && mark('even', 'Even pace')}{rows.some(r => r.ghost) && mark('usual', 'Usually')}</>, legend: accounts(rows), summary: 'Left on each account', head: ['Window', 'Left'], rows: table(rows) };
}

/** Each limit from its start to its reset: what was left, then the range that this pace leads to. */
export function forecast(s: LeftScope): Layout {
  const { w, h, rows } = s, ph = phone(w), { at: places, need } = spots(w, h, rows, ph ? [138, 140] : [216, 148]), head = ph ? 38 : 44, foot = 21;
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [];
  rows.forEach((r, i) => {
    const spot = places[i]!, { x, y } = spot, pitch = px(Math.max(4, Math.min((spot.h - head - foot) / 10, spot.w / (ph ? 10 : 16), 40))), size = side(pitch), across = Math.max(6, Math.floor(spot.w / pitch)), top = y + head, length = (r.minutes ?? 0) * minute, start = r.reset === null || r.passed || !length ? null : r.reset - length;
    const rowOf = (v: number) => Math.max(0, Math.min(10, Math.round(v / 10))), put = (k: number, q: number, a: number) => targets.push({ id: `${r.key}${k},${q}`, x: x + (k + .5) * pitch, y: top + (10 - q - .5) * pitch, s: size, ink: r.ink, a, key: r.key, tool: r.tool });
    heading(labels, r, spot, r.value, r.ghost?.unusual && !ph ? 62 : 0);
    if (r.ghost?.unusual && !ph) labels.push({ id: `u:${r.key}`, x: x + across * pitch, y: y + 6, ax: 1, look: 'info', node: <b className="unusual-badge">Unusual</b> });
    rack(bed, x, top, across, 10, pitch);
    if (start === null) { const most = Math.max(r.value > 0 ? 1 : 0, rowOf(r.value)); for (let q = 0; q < most; q++) put(0, q, 1); }
    else {
      const step = length / across, here = Math.max(0, Math.min(across - 1, Math.floor((s.now - start) / step))), p = r.prediction, level = (t: number, out: number) => Math.max(0, r.value * (1 - (t - s.now) / Math.max(1, out - s.now)));
      for (let k = 0; k < across; k++) {
        const t = start + (k + .5) * step;
        if (k <= here) { const v = k === here ? r.value : valueAt(r.samples, start + (k + 1) * step, Infinity)?.remaining ?? null, most = v === null ? 0 : Math.max(v > 0 ? 1 : 0, rowOf(v)); for (let q = 0; q < most; q++) put(k, q, k === here ? 1 : .62); continue; }
        if (!p) continue;
        const [low, high] = p.kind === 'pace' ? [level(t, p.at), level(t, p.at)] : p.kind === 'range' ? [level(t, p.low), level(t, p.high ?? r.reset!)] : [level(t, r.reset!), r.value], from = rowOf(low), to = Math.max(rowOf(high), from + (high > 0 ? 1 : 0)), middle = Math.max(from, Math.min(to - 1, rowOf((low + high) / 2)));
        for (let q = from; q < to && q < 10; q++) put(k, q, q === middle ? .4 : .16);
      }
      lines.push({ kind: 'line', a: [x, top], b: [x + across * pitch, top + 10 * pitch], ink: 'strong', width: 1.2, dash: [4, 4] });
      const line = x + (here + 1) * pitch; lines.push({ kind: 'line', a: [line, top - 4], b: [line, top + 10 * pitch + 4], ink: 'strong', width: 2 });
    }
    hits.push({ area: { x: x - 3, y: top - 3, w: across * pitch + 6, h: 10 * pitch + 6 }, run: r.inspect, tip: () => tip(r, s, r.prediction && <TipRow name="Forecast" value={predicted(r.prediction, t => s.times.when(t, s.now))} />) });
    const below = top + 10 * pitch + 6;
    labels.push({ id: `predict:${r.key}`, x, y: below, look: 'info', width: ph ? spot.w : spot.w * .5, focus: r.key, ...forecastText(r, s.now) });
    if (!ph && r.reset !== null) labels.push({ id: `z:${r.key}`, x: x + across * pitch, y: below, ax: 1, look: 'axis', width: spot.w * .48, node: `${r.passed ? 'Reset due' : 'Resets'} ${s.times.when(r.reset, s.now)}` });
  });
  return { targets, bed, lines, labels, hits, need, caption: read(s), unit: <>{mark('key', 'One key, 10%')}{rows.some(r => r.prediction) && mark('pace', 'At this pace')}{mark('dash', 'Even pace')}</>, legend: accounts(rows), summary: 'Forecast of each limit', head: ['Window', 'Forecast'], rows: rows.map(r => [`${r.profile.label}, ${r.name}, ${r.window.label}`, r.prediction ? predicted(r.prediction, t => s.times.when(t, s.now)) : na]) };
}

const gap = 10 * minute;
/** The last accepted reading before this moment, when it is at most `reach` old. */
export function valueAt(samples: Sample[], before: number, reach: number): Sample | null {
  for (let i = samples.length - 1; i >= 0; i--) { const s = samples[i]!; if (s.at <= before && s.eligible) return before - s.at <= reach ? s : null; }
  return null;
}
/** The moments of the shown time that have a reading. A replay goes from one to the next. */
export function moments(rows: Limit[], from: number, to: number) { return [...new Set(rows.flatMap(r => r.samples.filter(s => s.eligible && s.at >= from && s.at <= to).map(s => s.at)))].sort((a, b) => a - b); }
export const spanOf = (span: 'day' | 'week') => span === 'day' ? day : 7 * day;
/** Saved readings. A hole in the board is a time without a reading. It is never a zero. */
export function history(s: LeftScope): Layout {
  const { w, h, rows } = s, ph = phone(w), { at: places, need } = spots(w, h, rows, ph ? [138, 134] : [216, 140]), head = ph ? 38 : 44, foot = 21, long = spanOf(s.span), from = s.now - long, cut = s.cut ?? s.now;
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], corner = (t: number) => s.span === 'day' ? s.times.clock.format(t) : s.times.weekday.format(t);
  let deepest = 10;
  rows.forEach((r, i) => {
    const spot = places[i]!, { x, y } = spot, deep = !ph && spot.w / 24 * 10 < (spot.h - head - foot) * .78 ? 20 : 10, pitch = px(Math.max(3.5, Math.min((spot.h - head - foot) / deep, spot.w / (ph ? 16 : deep > 10 ? 28 : 24), 40))), size = side(pitch), across = Math.floor(spot.w / pitch), top = y + head, step = long / across, here = Math.min(across - 1, Math.floor((cut - from) / step));
    deepest = Math.max(deepest, deep);
    for (let k = 0; k < across; k++) {
      const t0 = from + k * step, t1 = k === across - 1 ? s.now : t0 + step, whole = valueAt(r.samples, t1, step + gap), seen = k > here ? null : valueAt(r.samples, Math.min(t1, cut), step + gap), cx = x + (k + .5) * pitch;
      if (whole) rack(bed, x + k * pitch, top, 1, deep, pitch);
      if (seen && whole) { const v = seen.remaining, most = Math.max(v > 0 ? 1 : 0, Math.round(v / 100 * deep)); for (let q = 0; q < most; q++) targets.push({ id: `${r.key}${k},${q}`, x: cx, y: top + (deep - q - .5) * pitch, s: size, ink: r.reserve !== null && v <= r.reserve ? 'low' : r.ink, a: k === here ? 1 : .62, key: r.key, tool: r.tool }); }
      hits.push({ area: { x: x + k * pitch, y: top, w: pitch, h: deep * pitch }, quiet: true, run: r.inspect, tip: () => <><TipTitle><bdi>{r.profile.label}</bdi>, {r.window.label}</TipTitle><TipRow {...(whole ? { ink: r.ink } : {})} name={s.times.when(whole?.at ?? t1, s.now)} value={whole ? `${whole.remaining}%` : 'No reading'} /></> });
    }
    for (const q of r.samples) if (q.confirmedReset && q.at >= from && q.at <= cut) { const line = x + (q.at - from) / long * across * pitch; lines.push({ kind: 'line', a: [line, top - 6], b: [line, top - 1], ink: 'strong', width: 2 }); }
    if (s.cut !== null) { const line = x + (here + 1) * pitch; lines.push({ kind: 'line', a: [line, top - 4], b: [line, top + deep * pitch + 4], ink: 'strong', width: 2 }); }
    heading(labels, r, spot, s.cut === null ? r.value : valueAt(r.samples, cut, Infinity)?.remaining ?? null);
    labels.push({ id: `o:${r.key}`, x, y: top + deep * pitch + 5, look: 'axis', node: corner(from) }, { id: `z:${r.key}`, x: x + across * pitch, y: top + deep * pitch + 5, ax: 1, look: 'axis', node: s.cut === null ? 'Now' : s.times.when(cut, s.now) });
  });
  return { targets, bed, lines, labels, hits, need, sort: s.span, caption: s.cut === null ? read(s) : s.times.when(cut, s.now), unit: <>{mark('key', `One key, ${100 / deepest}%`)}{mark('reset', 'Reset')}{mark('hole', 'No reading')}</>, legend: accounts(rows), summary: `Saved readings of the last ${s.span === 'day' ? 'day' : 'seven days'}`, head: ['Window', 'Left'], rows: table(rows) };
}

/** Only limits of the same length share a scale. One key is 1%. */
export function compare(s: LeftScope): Layout {
  const { w, h, rows } = s, ph = phone(w), l = ph ? 12 : 168, right = ph ? 12 : 176, lengths = [...new Map([...rows].sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity)).map(r => [r.window.label, r])).keys()], groups = lengths.map(name => ({ name, own: rows.filter(r => r.window.label === name).sort((a, b) => Number(a.signIn) - Number(b.signIn) || b.value - a.value) }));
  const top = ph ? 10 : 18, head = ph ? 22 : 28, between = ph ? 8 : 16, least = ph ? 40 : 34, need = top * 2 + groups.length * head + (groups.length - 1) * between + rows.length * least, high = Math.min(ph ? 52 : 64, Math.max(least, (h - top * 2 - groups.length * head - (groups.length - 1) * between) / rows.length)), pitch = px(Math.min((w - l - right) / 50, (high - (ph ? 22 : 8)) / 2, ph ? 9 : 17)), x = l + (w - l - right - 50 * pitch) / 2;
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [];
  let y = Math.max(top, (h - (groups.length * head + (groups.length - 1) * between + rows.length * high)) / 2);
  groups.forEach(g => {
    labels.push({ id: `g:${g.name}`, x: ph ? 12 : x, y: y + (ph ? 2 : 6), look: 'info', node: <b>{g.name}</b> });
    if (!ph) for (const q of [50, 100]) labels.push({ id: `s:${g.name}${q}`, x: x + q / 100 * 50 * pitch, y: y + 8, ax: q === 100 ? 1 : .5, look: 'axis', node: `${q}%` });
    y += head;
    g.own.forEach(r => {
      const line = y + (ph ? 20 : (high - 2 * pitch) / 2), even = evenOf(r, s.now), middle = line + pitch;
      bar({ targets, bed }, { id: r.key, x, y: line, pitch, across: 50, deep: 2, value: r.value, was: r.ghost?.usual ?? null, ink: r.ink, low: r.value <= 10, key: r.key, tool: r.tool });
      if (even !== null) lines.push({ kind: 'line', a: [x + 50 * pitch * even, line - 4], b: [x + 50 * pitch * even, line + 2 * pitch + 4], ink: 'strong', width: 2 });
      hits.push({ area: { x: x - 3, y: line - 4, w: 50 * pitch + 6, h: 2 * pitch + 8 }, run: r.inspect, tip: () => tip(r, s) });
      if (ph) labels.push({ id: `n:${r.key}`, x: 12, y: line - 18, look: 'info', width: w * .5, focus: r.key, pin: r.key, name: `${r.profile.label} ${r.window.label}`, node: <b><bdi>{r.profile.label}</bdi></b> }, { id: `v:${r.key}`, x: w - 12, y: line - 18, ax: 1, look: 'info', focus: r.key, run: r.inspect, name: `${r.profile.label}, ${r.window.label}: ${r.value}% ${r.status ? 'saved' : 'left'}`, node: <><b data-tone={tone(r.value)}>{r.value}%</b>{r.status && ` ${r.status}`}</> });
      else labels.push({ id: `n:${r.key}`, x: x - 14, y: middle, ax: 1, ay: .5, look: 'lane', width: x - 26, focus: r.key, pin: r.key, name: `${r.profile.label} ${r.window.label}`, node: <><b><bdi>{r.profile.label}</bdi></b><small>{providerNames[r.profile.provider ?? 'codex']}</small></> }, { id: `v:${r.key}`, x: x + 50 * pitch + 12, y: middle, ay: .5, look: 'window', focus: r.key, run: r.inspect, name: `${r.profile.label}, ${r.window.label}: ${r.value}% ${r.status ? 'saved' : 'left'}`, node: <b data-tone={tone(r.value)}>{r.value}%</b> },
        { id: `r:${r.key}`, x: x + 50 * pitch + 14 + String(r.value).length * 16 + 28, y: middle, ay: .5, look: 'axis', width: w - (x + 50 * pitch + 14 + String(r.value).length * 16 + 28) - 8, node: r.status ?? resetsIn(r) });
      y += high;
    });
    y += between;
  });
  return { targets, bed, lines, labels, hits, need, caption: read(s), unit: <>{mark('key', 'One key, 1%')}{rows.some(r => evenOf(r, s.now) !== null) && mark('even', 'Even pace')}{rows.some(r => r.ghost) && mark('usual', 'Usually')}</>, legend: accounts(rows), summary: 'Limits of the same length side by side', head: ['Window', 'Left'], rows: table(rows) };
}

/** How many people on the same plan have less left than usual. One key is 1% of them. */
export function weather(s: LeftScope): Layout {
  const { w, h, rows } = s;
  if (s.weather.on === null) return { ...waiting(w, h), legend: accounts(rows) };
  if (!s.weather.on) return { ...none(w, h, null), legend: accounts(rows), side: { kind: 'gate', node: <><h2>Weather is off</h2><p>Shows how many people on your plan see unusual use right now.</p>{s.weather.control}</> } };
  const shown = rows.filter(r => r.weatherOn), ph = phone(w), { at: places, need } = spots(w, h, shown, ph ? [138, 150] : [216, 150]), head = ph ? 38 : 44, foot = ph ? 20 : 2;
  const targets: Target[] = [], bed: Place[] = [], labels: Label[] = [], hits: Hit[] = [], said = (r: Limit) => { const report = r.weather?.report; return !report ? s.weather.settled ? na : 'Loading…' : report.status === 'not_enough' ? 'Not enough reports yet' : `${report.sharePercent}%`; };
  shown.forEach((r, i) => {
    const spot = places[i]!, { x, y } = spot, pitch = px(Math.max(4, Math.min((spot.h - head - foot) / 10, (spot.w - (ph ? 4 : 96)) / 10, 40))), size = side(pitch), top = y + head, report = r.weather?.report, share = report?.status === 'reported' ? report.sharePercent : null, wide = share === null ? 0 : String(share).length * 16 + 30;
    rack(bed, x, top, 10, 10, pitch);
    for (let q = 0; q < (share ?? 0); q++) targets.push({ id: `${r.key}${q}`, x: x + (q % 10 + .5) * pitch, y: top + (9 - Math.floor(q / 10) + .5) * pitch, s: size, ink: r.ink, key: r.key, tool: r.tool });
    if (share !== null) labels.push({ id: `v:${r.key}`, x, y, look: 'window', node: <b>{share}%</b> });
    labels.push({ id: `n:${r.key}`, x: x + wide, y: y + 1, look: 'lane', width: spot.w - wide, focus: r.key, pin: r.key, name: `${r.profile.label} ${r.window.label}`, node: <><b><bdi>{r.profile.label}</bdi></b><small>{r.window.label}{r.weather && `, ${r.weather.plan}`}</small></> });
    const yes = report?.status === 'reported' ? report.unusual : null;
    labels.push({ id: `i:${r.key}`, x: ph ? x : x + 10 * pitch + 13, y: ph ? top + 10 * pitch + 3 : top + 10 * pitch, ay: ph ? 0 : 1, look: 'info', width: ph ? spot.w : spot.w - 10 * pitch - 13, node: share === null ? <span className="info-wrap">{said(r)}</span> : yes === null ? 'See unusual use' : ph ? `You: ${yes ? 'unusual' : 'as usual'}` : <span className="info-wrap">You: {yes ? 'unusual' : 'as usual'}</span> });
    hits.push({ area: { x: x - 3, y: top - 3, w: 10 * pitch + 6, h: 10 * pitch + 6 }, tip: () => <><TipTitle><bdi>{r.profile.label}</bdi>, {r.window.label}</TipTitle><TipRow name={share === null ? said(r) : 'See unusual use'} value={share === null ? '' : `${share}%`} /></> });
  });
  return { targets, bed, lines: [], labels, hits, need: shown.length ? need : 0, caption: 'Unusual use now', extra: s.weather.control, unit: mark('key', 'One key, 1% of people on the plan'), legend: accounts(shown), summary: 'People on the same plan who see unusual use', head: ['Window', 'Share'], rows: shown.map(r => [`${r.profile.label}, ${r.name}, ${r.window.label}`, said(r)]) };
}

export type Plan = { profile: ProfileRecord; terms: SubscriptionRecord };
const units = { day: 0, week: 0, month: 1, year: 12 } as const;
/** The first day of the paid period that ends with this renewal. */
function periodStart({ renewalDate, intervalUnit, intervalCount }: SubscriptionRecord): string | null {
  if (!renewalDate || !intervalUnit || intervalUnit === 'once' || !intervalCount) return null;
  if (intervalUnit === 'day' || intervalUnit === 'week') return addDays(renewalDate, -intervalCount * (intervalUnit === 'week' ? 7 : 1));
  const [y, m, d] = renewalDate.split('-').map(Number) as [number, number, number], month = y * 12 + m - 1 - units[intervalUnit] * intervalCount, last = new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(Math.floor(month / 12), month % 12, Math.min(d, last))).toISOString().slice(0, 10);
}
export function priceOf(terms: SubscriptionRecord) {
  if (terms.price === null) return null;
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: terms.currency, ...(/^\d+(\.0+)?$/.test(terms.price) ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) }).format(Number(terms.price)); } catch { return `${terms.currency} ${terms.price}`; }
}
const dateName = (date: string) => new Date(at(date)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** One paid period in each lane, a day in each column. A red key is a day at or below the reserve. */
export function plans(s: LeftScope): Layout {
  const { w, h, plans: list, year } = s, today = year?.dated ? year.endDate : new Date(s.now).toISOString().slice(0, 10), add = <button type="button" className="rim-tool" onClick={s.addPlan}>Add plan</button>;
  if (!list?.length) return { ...none(w, h, list === null ? 'Loading…' : 'No saved plan'), legend: add };
  const ph = phone(w), l = ph ? 12 : 150, right = ph ? 12 : 160, head = ph ? 40 : 12, foot = 24, top = ph ? 6 : 14, least = ph ? 128 : 100, high = Math.min(210, Math.max(least, (h - top * 2) / list.length)), need = top * 2 + list.length * least, start = Math.max(top, (h - high * list.length) / 2);
  const targets: Target[] = [], bed: Place[] = [], lines: Line[] = [], labels: Label[] = [], hits: Hit[] = [], rows: [string, string][] = [], zone = year?.dated ? year.timeZone : 'UTC', civil = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  let reserved = false;
  list.forEach((plan, k) => {
    const { profile, terms } = plan, tool = accountTool(profile), renews = terms.renewalDate, from = periodStart(terms) ?? addDays(today, -30), to = periodStart(terms) ? addDays(renews!, -1) : today, days = Math.max(1, span(from, to)), group = Math.ceil(days / 31), across = Math.ceil(days / group), own = s.rows.filter(r => r.profile.id === profile.id), held = own.some(r => r.reserve !== null);
    reserved ||= held;
    const lowest = new Map<string, { value: number; low: boolean }>();
    for (const r of own) for (const q of r.samples) if (q.eligible) { const date = civil.format(q.at), seen = lowest.get(date); if (!seen || q.remaining < seen.value || r.reserve !== null && q.remaining <= r.reserve) lowest.set(date, { value: Math.min(q.remaining, seen?.value ?? 100), low: seen?.low || r.reserve !== null && q.remaining <= r.reserve }); }
    const tokens = new Map<string, bigint>(); if (tool) for (const b of year?.buckets ?? []) if (b.tool === tool) tokens.set(b.startDate, (tokens.get(b.startDate) ?? 0n) + BigInt(b.totalTokens));
    const cells = Array.from({ length: across }, (_, j) => { const a = addDays(from, j * group), dates = Array.from({ length: Math.min(group, days - j * group) }, (_, i) => addDays(a, i)), lows = dates.flatMap(d => lowest.get(d) ?? []), counts = dates.flatMap(d => tokens.get(d) ?? []); return { a, b: dates.at(-1)!, later: a > today, tokens: counts.length ? sum(counts) : null, least: lows.length ? Math.min(...lows.map(v => v.value)) : null, low: lows.some(v => v.low) }; });
    const deep = 5, pitch = px(Math.max(3, Math.min((w - l - right) / across, (high - head - foot) / (deep + (held ? 1.5 : 0)), 22))), size = side(pitch), x = ph ? l + (w - l - right - across * pitch) / 2 : l + (w - l - right - across * pitch) / 2, y = start + k * high + head, under = y + deep * pitch + 5, most = cells.reduce((m, c) => c.tokens !== null && c.tokens > m ? c.tokens : m, 1n), known = !!tool && !!year?.available, passed = Array.from({ length: Math.max(0, Math.min(days, span(from, today))) }, (_, i) => addDays(from, i)), used = passed.filter(d => (tokens.get(d) ?? 0n) > 0n).length, left = renews && renews >= today ? span(today, renews) - 1 : null, bottom = held ? under + pitch : y + deep * pitch, name = <><b><bdi>{profile.label}</bdi></b><small>{terms.plan}</small></>, price = priceOf(terms), rest = <span>{left !== null && <b>{left === 0 ? 'Today' : `in ${left} ${left === 1 ? 'day' : 'days'}`}</b>}{!ph && known && <small>{used} of {passed.length} days used</small>}</span>, cost = <><b data-none={price === null ? '' : undefined}>{price ?? na}</b>{rest}</>;
    cells.forEach((c, j) => {
      const cx = x + (j + .5) * pitch, count = c.tokens ? Math.max(1, Math.round(Number(c.tokens * 100n / most) / 100 * deep)) : 0;
      rack(bed, x + j * pitch, y, 1, deep, pitch); if (held) rack(bed, x + j * pitch, under, 1, 1, pitch);
      for (let q = 0; q < count; q++) targets.push({ id: `${terms.id}${j},${q}`, x: cx, y: y + (deep - q - .5) * pitch, s: size, ink: tool ? tint(tool) : 'other', key: tool ? `tool:${tool}` : null, tool });
      if (held && c.low) targets.push({ id: `${terms.id}${j},low`, x: cx, y: under + pitch / 2, s: size, ink: 'low' });
      hits.push({ area: { x: x + j * pitch, y, w: pitch, h: bottom - y }, run: () => s.openPlan(plan), tip: () => <><TipTitle>{c.a === c.b ? dateName(c.a) : `${dateName(c.a)} to ${dateName(c.b)}`}</TipTitle>{c.later ? <TipRow name="Not yet" value="" /> : <><TipRow {...(tool ? { ink: tint(tool) } : {})} name="Tokens" value={!known ? na : c.tokens === null ? 'No saved usage' : exact.format(c.tokens)} /><TipRow name="Lowest left" value={c.least === null ? na : `${c.least}%`} /></>}</> });
    });
    const past = Math.min(across, Math.ceil(span(from, today) / group)), line = x + past * pitch, end = renews ? `${terms.autoRenew === false ? 'Ends' : 'Renews'} ${dateName(renews)}` : `Renewal ${na.toLowerCase()}`;
    if (today >= from && today <= to) lines.push({ kind: 'line', a: [line, y - 5], b: [line, bottom + 4], ink: 'strong', width: 2 });
    labels.push({ id: `f:${terms.id}`, x, y: bottom + 5, look: 'axis', node: dateName(from) }, { id: `e:${terms.id}`, x: x + across * pitch, y: bottom + 5, ax: 1, look: 'info', node: end });
    if (ph) labels.push({ id: `a:${terms.id}`, x, y: y - 37, look: 'lane', width: w * .55, run: () => s.openPlan(plan), name: `${profile.label}, ${terms.plan}`, node: name }, { id: `p:${terms.id}`, x: x + across * pitch, y: y - 34, ax: 1, look: 'price', node: cost });
    else labels.push({ id: `a:${terms.id}`, x: x - 14, y: y + deep * pitch / 2, ax: 1, ay: .5, look: 'lane', width: x - 26, run: () => s.openPlan(plan), name: `${profile.label}, ${terms.plan}`, node: name }, { id: `p:${terms.id}`, x: x + across * pitch + 14, y: y + deep * pitch / 2, ay: .5, look: 'price', node: cost });
    if (!ph && held) labels.push({ id: `w:${terms.id}`, x: x - 14, y: under + pitch / 2, ax: 1, ay: .5, look: 'axis', node: 'Reserve' });
    if (today >= from && today <= to && past * pitch > 62 && (across - past) * pitch > 100) labels.push({ id: `t:${terms.id}`, x: line, y: bottom + 5, ax: .5, look: 'axis', node: 'Today' });
    rows.push([`${profile.label}, ${terms.plan}`, [price ?? na, end].join(', ')]);
  });
  const next = list.map(p => p.terms.renewalDate).filter((d): d is string => !!d && d >= today).sort()[0];
  const due = list.filter(p => p.terms.renewalDate === next);
  return { targets, bed, lines, labels, hits, need, caption: next ? <>Next renewal {dateName(next)}{due.length === 1 && <>, <bdi>{due[0]!.profile.label}</bdi></>}</> : <>Next renewal: {na}</>, unit: <>{mark('key', 'Tokens of the day')}{reserved && mark('low', 'At or below your reserve')}</>, legend: <><span className="rim-name"><b>{list.length} {list.length === 1 ? 'plan' : 'plans'}</b></span>{add}</>, summary: 'Paid period of each plan', head: ['Plan', 'Price and renewal'], rows };
}
/** No limit has been read yet. */
export const empty = (w: number, h: number): Layout => ({ ...none(w, h, na), rows: [] });
