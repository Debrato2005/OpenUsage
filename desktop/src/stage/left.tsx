import { Fragment } from 'react';
import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { ReadingDetails } from '../overview-glance';
import { windowKey, windowsOf } from '../report/flow-map';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle } from '../viz';
import type { Layout, Scope } from './scenes';
import './left.css';

type Reading = { key: string; profile: ProfileRecord; quota: SavedProfileQuota; window: SavedQuotaWindow; name: string; label: string };

function readingState({ profile, quota }: Reading) {
  if (profile.connectionState !== 'connected') return 'Last saved';
  if (quota.freshness === 'stale') return 'Stale';
  if (quota.freshness !== 'fresh') return 'Age unknown';
  if (quota.monitoring === 'paused') return 'Paused';
  return null;
}

function expectedTime(s: Scope, reading: Reading) {
  const { resetsAtUnix, resetState } = reading.window;
  if (resetsAtUnix === null) return 'Reset unknown';
  if (resetState === 'due' || resetState === 'unconfirmed' || resetsAtUnix <= s.now) return 'Reset unconfirmed';
  return s.when(new Date(resetsAtUnix * 1000));
}

function Countdown({ window }: { window: SavedQuotaWindow }) {
  if (window.resetsAtUnix === null) return <>Reset unknown</>;
  if (window.resetState === 'due' || window.resetState === 'unconfirmed') return <>Reset unconfirmed</>;
  return <ResetCountdown phrase resetsAtUnix={window.resetsAtUnix} />;
}

function details(s: Scope, reading: Reading) {
  const { profile, name, window, quota } = reading;
  s.open({
    label: `${window.label} details`, title: <bdi>{profile.label}</bdi>,
    content: <dl className="detail-rows">
      <dt>Limit</dt><dd><bdi>{name}</bdi></dd>
      <dt>Window</dt><dd>{window.label}</dd>
      <dt>Left</dt><dd>{window.derivedRemainingPercent}%, derived from {window.usedPercent}% used</dd>
      <dt>Expected reset</dt><dd>{window.resetsAtUnix === null ? 'Not available' : s.when(new Date(window.resetsAtUnix * 1000))}</dd>
      <dt>Status</dt><dd>{readingState(reading) ?? 'Current reading'} · <Countdown window={window} /></dd>
      <dt>Ghost Mode</dt>
      <dd>Not available. Comparing what you usually have left at this point requires matching plans and confirmed past resets. Saved history can’t verify both.</dd>
      <ReadingDetails quota={quota} />
    </dl>,
  });
}

function controls(s: Scope, count: number, start: number, size: number, missing: ProfileRecord[]) {
  const end = Math.min(start + size, count);
  const unavailable = () => s.open({
    label: 'Missing quota readings', title: 'No saved windows',
    content: <dl className="detail-rows">{missing.map(profile => <Fragment key={profile.id}>
      <dt><bdi>{profile.label}</bdi></dt>
      <dd>{s.windowPage?.failed.has(profile.id) ? 'Could not load saved quota.' : profile.connectionState === 'connected' ? 'No quota window available.' : 'Not connected.'} Check this profile in Accounts.</dd>
    </Fragment>)}</dl>,
  });
  return <div className="left-tools" role="group" aria-label="Quota windows">
    {count > size ? <>
      <button type="button" aria-label="Previous windows" disabled={!start} onClick={() => s.windowPage?.show(start - size)}>←</button>
      <span aria-live="polite" aria-atomic="true">{start + 1}–{end} of {count}</span>
      <button type="button" aria-label="Next windows" disabled={end === count} onClick={() => s.windowPage?.show(end)}>→</button>
    </> : <strong>Quota left</strong>}
    {missing.length > 0 && (s.windowPage?.pending ? <span role="status">Loading…</span> :
      <button type="button" aria-haspopup="dialog" onClick={unavailable}>{missing.length} unavailable</button>)}
  </div>;
}

// Use four separate lanes at most. An adjacent reset can share the same
// minute; its label must not occupy the same space as the first one.
function resetAxis(s: Scope, picture: Layout, visible: Reading[]) {
  const { w, h } = s, y = h - 84;
  const upcoming = visible.flatMap(reading => {
    const { resetsAtUnix, resetState } = reading.window;
    return !readingState(reading) && resetsAtUnix !== null && resetsAtUnix > s.now && resetState !== 'due' && resetState !== 'unconfirmed'
      ? [{ reading, hours: (resetsAtUnix - s.now) / 3600 }] : [];
  }).sort((a, b) => a.hours - b.hours);
  if (!upcoming.length) return false;
  const last = Math.max(168, ...upcoming.map(r => r.hours));
  const xAt = (hours: number) => 32 + Math.log1p(hours * 2) / Math.log1p(last * 2) * (w - 64);
  picture.labels.push({ id: 'schedule', x: 28, y: y - 132, node: <span>Expected resets</span> });
  picture.lines.push({ kind: 'line', a: [32, y], b: [w - 32, y] });
  for (const [hours, name] of [[0, 'Now'], [1, '1h'], [5, '5h'], [24, '1d'], [72, '3d'], [168, '7d']] as const) {
    const x = xAt(hours);
    picture.lines.push({ kind: 'line', a: [x, y - 3], b: [x, y + 3] });
    picture.labels.push({ id: `x${hours}`, x, y: y + 6, anchor: hours === 0 ? 0 : hours === last ? 1 : .5, look: 'axis', node: name });
  }
  // Anchor labels near the right edge inward. Place any overlapping
  // label on its own lane, including coincident times and long names.
  const placed: { l: number; r: number; lane: number }[] = [];
  upcoming.forEach(({ reading, hours }) => {
    const { key, profile, label, window } = reading;
    const x = xAt(hours), width = 176, right = x > w - width - 32;
    const l = right ? x - width : x, r = l + width;
    const lane = placed.filter(p => p.l < r && p.r > l).reduce((next, p) => Math.max(next, p.lane + 1), 0);
    placed.push({ l, r, lane });
    const top = y - 16 - lane * 23;
    picture.lines.push({ kind: 'line', a: [x, top], b: [x, y], strong: true });
    picture.labels.push({ id: `t:${key}`, x, y: top - 20, anchor: right ? 1 : 0, width, focus: key, pin: key, low: window.derivedRemainingPercent <= 10,
      name: `${profile.label}, ${label}, expected reset ${expectedTime(s, reading)}`, node: <><b><bdi>{profile.label}</bdi></b> <span>{label}</span></> });
  });
  return true;
}

/** Never round a small remainder to zero to squeeze in more profiles.
 * The pool draws 100 marks for every visible window. Browse the rest in
 * the same scale, or jump directly via a sidebar or search selection. */
export function left(s: Scope): Layout {
  const { w, h } = s;
  const missing: ProfileRecord[] = [];
  const readings: Reading[] = [];
  for (const profile of s.profiles) {
    const quota = s.quotas[profile.id];
    const entries = windowsOf(quota);
    if (!quota || !entries.length || quota.profileId !== profile.id) { missing.push(profile); continue; }
    const multiple = quota.limits.length > 1;
    for (const { window, name, limit } of entries) {
      const key = windowKey(s.gate, profile.id, limit, window.label);
      readings.push({ profile, quota, name, window, key, label: multiple ? `${name} · ${window.label}` : window.label });
    }
  }
  const n = readings.length;
  const head = w < 660 ? 92 : 56, foot = 48;
  const across = Math.max(1, Math.min(4, Math.floor((w - 16) / 145)));
  const down = Math.max(1, Math.floor((h - head - foot) / 182));
  const size = Math.min(4, across * down);
  const selected = readings.findIndex(r => r.key === s.pin);
  const index = selected < 0 ? Math.max(0, Math.min(n - 1, s.windowPage?.start ?? 0)) : selected;
  const start = Math.floor(index / size) * size;
  const visible = readings.slice(start, start + size);
  const picture: Layout = {
    targets: [], hits: [], labels: [], lines: [], square: false,
    tools: controls(s, n, start, size, missing),
    summary: n ? 'Left on each account' : s.windowPage?.pending ? 'Loading saved quota' : 'No saved quota readings', head: ['Window', 'Left'],
    rows: readings.map(r => [`${r.profile.label}, ${r.name}, ${r.window.label}${readingState(r) ? `, ${readingState(r)}` : ''}`, `${r.window.derivedRemainingPercent}%`]),
    caption: <span className="left-key">
      {n > 0 && <span className="left-legend"><b>Left</b><b>Used</b>1 square = 1%</span>}
      {n > 0 && <span className="left-hint">Select a percentage for details or a square to pin.</span>}
    </span>,
  };
  if (!n) {
    picture.labels.push({ id: 'unavailable', x: w / 2, y: h / 2 - 12, anchor: .5, width: w - 24, node: s.windowPage?.pending ? 'Loading saved quota…' : 'No saved quota. Check Accounts for readings.' });
    return picture;
  }

  const cols = Math.min(across, visible.length), rows = Math.ceil(visible.length / cols);
  const axis = rows === 1 && h >= 500 && w >= 680 && resetAxis(s, picture, visible);
  const room = h - head - foot - (axis ? 170 : 0);
  const pad = w < 660 ? 14 : 24, gap = w < 660 ? 14 : Math.min(36, w * .035);
  const cell = Math.min(270, (w - 2 * pad - (cols - 1) * gap) / cols);
  const x0 = (w - cols * cell - (cols - 1) * gap) / 2;
  const stride = room / rows;
  const pitch = Math.max(0, Math.min(cell, stride - 104) / 10);
  const top = head + Math.max(0, (stride - 10 * pitch - 90) / 2);
  visible.forEach((reading, k) => {
    const { key, profile, window, name, label } = reading;
    const inset = Math.max(0, (cell - Math.max(134, pitch * 10)) / 2);
    const x = x0 + k % cols * (cell + gap) + inset, y = top + Math.floor(k / cols) * stride;
    const v = window.derivedRemainingPercent, state = readingState(reading);
    const level = v <= 10 ? 'low' : v <= 25 ? 'warn' : 'strong';
    const hint = `${profile.label}, ${label}: ${v}% left${state ? `, ${state}` : ''}`;
    const hit = picture.hits.push({
      run: () => s.toggle(key),
      tip: <><TipTitle><bdi>{profile.label}</bdi></TipTitle><TipRow name="Limit" value={<bdi>{name}</bdi>} /><TipRow name={window.label} value={`${v}% left · ${window.usedPercent}% used`} />
        {state && <TipRow name="Reading" value={state} />}<TipRow name="Expected reset" value={expectedTime(s, reading)} /></>,
    }) - 1;
    for (let j = 0; j < 100; j++) picture.targets.push({
      x: x + (j % 10 + .5) * pitch, y: y + 88 + (9.5 - Math.floor(j / 10)) * pitch, s: pitch * .84, hit, key, tool: s.gate,
      ...(j < v ? { ink: level } : { ink: 'empty', hollow: true }),
    });
    picture.labels.push(
      { id: `n:${key}`, x, y, width: cell - inset, focus: key, pin: key, name: `Pin ${hint}`, node: <><b><bdi>{profile.label}</bdi></b> <span>{label}</span></> },
      { id: `v:${key}`, x, y: y + 20, width: cell - inset, low: v <= 10, node: <><b>{v}%</b> <span>{state ?? 'left'}</span></>, focus: key, name: `${hint}. View details`, run: () => details(s, reading) },
      { id: `r:${key}`, x, y: y + 60, width: cell - inset, node: <Countdown window={window} /> },
    );
  });
  return picture;
}
