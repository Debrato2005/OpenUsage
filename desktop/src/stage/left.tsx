import { useEffect, useRef } from 'react';
import { ReadingDetails } from '../overview-glance';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle } from '../viz';
import { comparisonFor } from '../workbench/comparison';
import { leading, savedLimits, unavailable, type SavedLimit } from '../workbench/limits';
import { useLimitTimes, type Capacity } from '../workbench/use-capacity';
import type { Layout, Scope } from './scenes';
import './left.css';

const tone = (n: number) => n <= 10 ? 'low' : n <= 25 ? 'warn' : 'strong';
const tasks = [
  ['time', 'See changes over time'], ['compare', 'Compare limits'],
  ['planner', 'Plan a work block'], ['replay', 'Replay past readings'], ['review', 'Review plan coverage']
] as const;

/** The overview answers the daily question first. Keep specialist tools available
 * by task, without presenting six parallel choices before any reading. */
export function LimitMenu({ mode, title, open, selected, state }: {
  mode: string; title: string; open: (value: string) => void; selected: SavedLimit | undefined; state: Capacity;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const report = selected && state.reports[selected.profile.id];
  const close = () => {
    const node = ref.current;
    if (!node) return;
    node.open = false;
    node.querySelector('summary')?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const node = ref.current;
      if (node?.open && !node.contains(event.target as Node)) node.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return <details ref={ref} className="limits-more" data-limits-more
    onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}
    onKeyDown={e => { if (e.key === 'Escape' && e.currentTarget.open) { e.preventDefault(); close(); } }}>
    <summary>{title} <span aria-hidden="true">⌄</span></summary>
    <div className="limits-actions">
      {tasks.map(([id, label]) => <button type="button" key={id} data-limit-view={id} aria-pressed={mode === id}
        onClick={() => { close(); open(id); }}>{label}</button>)}
      {mode === 'squares' && report && selected && <label>
        <input type="checkbox" checked={report.ghost} disabled={state.pending}
          onChange={e => void state.change(selected.profile.id, { kind: 'ghost', enabled: e.target.checked })} />
        <span>Ghost Mode <bdi>{selected.profile.label}</bdi></span>
      </label>}
    </div>
  </details>;
}

function reference(s: Scope, row: SavedLimit) {
  if (unavailable(row, s.now)) return null;
  return comparisonFor(s.capacity?.reports[row.profile.id], row.quota, row.limit, row.role, row.window.windowDurationMins);
}

function showReading(s: Scope, row: SavedLimit) {
  const { window, profile, quota, name } = row;
  const status = unavailable(row, s.now);
  s.open({ label: window.label + ' details', title: <bdi>{profile.label}</bdi>, content: <dl className="detail-rows">
    <dt>Limit</dt><dd><bdi>{name}</bdi></dd><dt>Window</dt><dd>{window.label}</dd>
    <dt>Left</dt><dd>{window.derivedRemainingPercent}%, derived from {window.usedPercent}% used</dd>
    {status && <><dt>Status</dt><dd>{status}</dd></>}
    <dt>Expected reset</dt><dd>{window.resetsAtUnix === null ? 'Not available' : s.when(new Date(window.resetsAtUnix * 1000))}</dd>
    <ReadingDetails quota={quota} />
  </dl> });
}

function Schedule({ row, now }: { row: SavedLimit; now: number }) {
  const due = row.window.resetsAtUnix;
  const state = unavailable(row, now);
  if (state === 'Reset due' || state === 'Reset unconfirmed') return <>{state}</>;
  return due === null ? <>Reset unknown</> : <ResetCountdown phrase resetsAtUnix={due} />;
}

function Reading({ s, row }: { s: Scope; row: SavedLimit }) {
  const { when } = useLimitTimes();
  const { profile, window, quota, key } = row;
  const status = unavailable(row, s.now);
  const active = s.pin === key || s.pin === row.account;
  const reset = window.resetsAtUnix;
  const percent = window.derivedRemainingPercent;
  const pastDue = status === 'Reset due' || status === 'Reset unconfirmed';
  const observed = Date.parse(quota.observedAtUtc);
  return <div className="limits-lead" data-leading-window={key} data-tone={tone(percent)}>
    <div className="limits-context">
      <bdi>{row.name}</bdi>
      {status && !pastDue && <span>{status}</span>}
      {active ? <button type="button" onClick={() => s.toggle(s.pin!)}>Show lowest</button>
        : !status && <span>Lowest remaining</span>}
    </div>
    <h2><bdi>{profile.label}</bdi> <span>· {window.label} limit</span></h2>
    <button type="button" className="leading-number" data-stage-label={'v:' + key} aria-haspopup="dialog"
      aria-label={`${profile.label}, ${window.label}: ${percent}% ${status ? 'last saved' : 'left'}`} onClick={() => showReading(s, row)}>
      <b>{percent}<span>%</span></b> {status ? 'last saved' : 'left'}
    </button>
    <div className="limits-deadline">
      <strong><Schedule row={row} now={s.now} /></strong>
      {reset !== null && !pastDue && <time dateTime={new Date(reset * 1000).toISOString()}>Expected {when(reset * 1000, s.now * 1000)}</time>}
    </div>
    {Number.isFinite(observed) && <button type="button" className="limits-saved" aria-haspopup="dialog" onClick={() => showReading(s, row)}>
      Saved {when(observed, s.now * 1000)} <span aria-hidden="true">↗</span>
    </button>}
    {s.openTask && <button type="button" data-limit-plan onClick={() => s.openTask!('planner')}>Plan a work block <span aria-hidden="true">→</span></button>}
    {s.capacity?.error && <span role="alert">{s.capacity.error}</span>}
  </div>;
}

function Key({ row, s, ghost }: { row: SavedLimit; s: Scope; ghost: ReturnType<typeof reference> }) {
  const gap = Math.abs(ghost?.difference ?? 0);
  return <div className="limits-key" data-tone={tone(row.window.derivedRemainingPercent)}>
    <span><i aria-hidden="true" />1 filled square = 1% {unavailable(row, s.now) ? 'when saved' : 'left'}</span>
    {ghost && <button type="button" className="limits-usual" aria-haspopup="dialog" data-stage-label={'ghost:' + row.key}
      aria-label={`${row.profile.label} ${row.window.label} usually ${ghost.usual}%, Ghost Mode`}
      onClick={() => s.open({ label: 'Ghost Mode', title: <>{row.profile.label} · {row.window.label}</>, content: ghost.content })}>
      {gap > 0 && <span><i aria-hidden="true" />{gap} {gap === 1 ? 'point' : 'points'} {ghost.difference < 0 ? 'below' : 'above'} usual</span>}
      <span>Usually {ghost.usual}% at this point <span aria-hidden="true">↗</span></span>
    </button>}
  </div>;
}

function OtherLimits({ rows, missing, s }: { rows: SavedLimit[]; missing: string[]; s: Scope }) {
  const list = useRef<HTMLDivElement>(null);
  const choose = (key: string) => {
    s.toggle(key);
    // Let the new reading render before announcing it. Keep the task menu
    // reachable when a lower row was selected on a scrolling phone.
    requestAnimationFrame(() => {
      const deck = list.current?.closest('[data-overview]');
      deck?.querySelector<HTMLElement>('.leading-number')?.focus({ preventScroll: true });
      deck?.querySelector('.deck-stage')?.scrollTo(0, 0);
      deck?.querySelector('[data-scene-bar]')?.scrollIntoView({ block: 'nearest' });
    });
  };
  if (!rows.length && !missing.length) return null;
  return <div className="limits-others" ref={list}>
    <header><h3>Other limits</h3>
      {s.openTask && s.profiles.length > 1 && <button type="button" data-limit-compare
        onClick={() => s.openTask!('compare')}>Compare limits <span aria-hidden="true">→</span></button>}
    </header>
    {rows.map(row => {
      const status = unavailable(row, s.now);
      return <button type="button" key={row.key} data-limit-select={row.key} data-stage-label={'n:' + row.key}
        onClick={() => choose(row.key)}>
        <span><bdi>{row.profile.label}</bdi> {row.quota.limits.length > 1 && <bdi>{row.name}</bdi>} {row.window.label}</span>
        <b>{row.window.derivedRemainingPercent}% {status ? 'saved' : 'left'}</b>
        <small>{status ?? <Schedule row={row} now={s.now} />}</small>
        <span aria-hidden="true">→</span>
      </button>;
    })}
    {missing.length > 0 && <p>No saved reading: {missing.join(', ')}</p>}
  </div>;
}

/** A single one-point grid. Selecting a different limit retargets these same 100
 * marks. Filled cells always mean the saved value, never the comparison. */
export function left(s: Scope): Layout {
  const all = savedLimits(s.profiles, s.quotas, s.gate);
  const row = leading(all, s.pin, s.now);
  const result: Layout = {
    targets: [], hits: [], labels: [], lines: [], caption: null, square: false,
    summary: 'Remaining limits', head: ['Window', 'Left'],
    rows: all.map(({ profile, name, window }) => [`${profile.label}, ${name}, ${window.label}`, `${window.derivedRemainingPercent}%`])
  };
  if (!row) {
    result.summary = 'No saved quota readings';
    result.overlay = <p className="limits-empty" role="status">{result.summary}</p>;
    return result;
  }
  const { window, profile, key, name } = row;
  const raw = window.derivedRemainingPercent;
  const status = unavailable(row, s.now);
  const ghost = reference(s, row);
  const usual = Math.round(ghost?.usual ?? raw);
  const step = Math.min(s.w, s.h) / 10;
  result.summary = `${profile.label}, ${name} ${window.label}: ${raw}% ${status ? 'last saved' : 'left'}`;
  result.hits.push({ run: () => showReading(s, row), tip: <>
    <TipTitle><bdi>{profile.label}</bdi></TipTitle>
    <TipRow name={name + ' · ' + window.label} value={raw + (status ? '% saved' : '% left')} />
    {ghost && <TipRow name="Usually" value={ghost.usual + '%'} />}
    {status && <TipRow name="Status" value={status} />}
    <TipRow name="Expected reset" value={window.resetsAtUnix === null ? 'Not available' : s.when(new Date(window.resetsAtUnix * 1000))} />
  </> });
  for (let i = 0; i < 100; i++) {
    const filled = i < raw, different = filled !== (i < usual);
    result.targets.push({ x: (i % 10 + .5) * step, y: (9.5 - Math.floor(i / 10)) * step,
      s: step * .81, key, tool: s.gate, hit: 0, hollow: !filled,
      ink: filled ? tone(raw) : different ? 'usual' : 'empty',
      ...(different && filled ? { outline: 'usual' } : {}) });
  }
  result.overlay = <section className="limits-field" aria-label="Account limits">
    <Reading row={row} s={s} />
    <Key row={row} s={s} ghost={ghost} />
    <OtherLimits s={s} rows={all.filter(other => other !== row).sort((a, b) =>
      Number(b.profile.id === profile.id) - Number(a.profile.id === profile.id))}
      missing={s.profiles.filter(p => !all.some(item => item.profile.id === p.id)).map(p => p.label)} />
  </section>;
  return result;
}
