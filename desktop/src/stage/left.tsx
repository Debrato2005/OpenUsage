import { ReadingDetails } from '../overview-glance';
import { ResetCountdown } from '../reset-countdown';
import { TipRow, TipTitle } from '../viz';
import { comparisonFor } from '../workbench/comparison';
import { leading, savedLimits, unavailable, type SavedLimit } from '../workbench/limits';
import { signed, useLimitTimes } from '../workbench/use-capacity';
import type { Layout, Scope } from './scenes';
import './left.css';

const pageSize = 4;
const tone = (n: number) => n <= 10 ? 'low' : n <= 25 ? 'warn' : 'strong';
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

function Lead({ s, row }: { s: Scope; row: SavedLimit }) {
  const { clock, weekday, when } = useLimitTimes();
  const { profile, window } = row;
  const report = s.capacity?.reports[profile.id];
  const ghost = reference(s, row);
  const status = unavailable(row, s.now);
  const active = s.pin === row.key || s.pin === row.account;
  const reset = window.resetsAtUnix;
  const percent = window.derivedRemainingPercent;
  const pastDue = status === 'Reset due' || status === 'Reset unconfirmed';
  const observed = Date.parse(row.quota.observedAtUtc);
  return <div className="limits-lead" data-leading-window={row.key}>
    <div className="limits-subject">
      <div className="limits-context">
        <span>{status ?? (active ? 'Selected' : 'Lowest remaining')}</span>
        {active && <button type="button" className="unpin-limit" onClick={() => s.toggle(s.pin!)}>Unpin</button>}
      </div>
      <h2><bdi>{profile.label}</bdi> <span>{window.label}</span></h2>
      <button type="button" className="leading-number" data-tone={tone(percent)} aria-haspopup="dialog"
        aria-label={`${profile.label} ${window.label} details, ${percent}% left`} onClick={() => showReading(s, row)}>
        <b>{percent}%</b> {status ? 'last saved' : 'left'}
      </button>
    </div>
    <div className="limits-deadline">
      <strong><Schedule row={row} now={s.now} /></strong>
      {reset !== null && !pastDue && <time dateTime={new Date(reset * 1000).toISOString()}>{weekday.format(reset * 1000)} {clock.format(reset * 1000)} expected</time>}
      {Number.isFinite(observed) && <span>Saved {when(observed, s.now * 1000)}</span>}
    </div>
    {report && <div className="limits-reference">
      <label><input type="checkbox" checked={report.ghost} disabled={s.capacity?.pending}
        aria-label={`Ghost Mode for ${profile.label}`} onChange={e => void s.capacity?.change(profile.id, { kind: 'ghost', enabled: e.target.checked })} />Ghost Mode</label>
      {ghost ? <button type="button" aria-haspopup="dialog"
        onClick={() => s.open({ label: 'Usual remaining', title: <>{profile.label} · {window.label}</>, content: ghost.content })}>
        <strong>{ghost.usual}% usual</strong>
        <span>{ghost.difference === 0 ? 'At your usual level' : `${Math.abs(ghost.difference)} points ${ghost.difference < 0 ? 'below' : 'above'} usual`} ↗</span>
      </button> : <span>{!report.ghost ? 'Off for ' + profile.label : 'No comparison for this window'}</span>}
      {s.capacity?.error && <span role="alert">{s.capacity.error}</span>}
    </div>}
  </div>;
}

/** One stable grid per measured window. Selecting it changes the headline, not the
 * positions of its neighbours. Every page keeps the same one-point square unit. */
export function left(s: Scope): Layout {
  const all = savedLimits(s.profiles, s.quotas, s.gate);
  const selected = leading(all, s.pin, s.now);
  const result: Layout = {
    targets: [], hits: [], labels: [], lines: [], caption: null, square: false,
    summary: 'Left on each account', head: ['Window', 'Left'],
    rows: all.map(({ profile, name, window }) => [`${profile.label}, ${name}, ${window.label}`, `${window.derivedRemainingPercent}%`])
  };
  const missing = s.profiles.filter(p => !all.some(row => row.profile.id === p.id));
  if (!selected) {
    result.caption = 'No saved quota readings';
    result.summary = 'No saved quota readings';
    return result;
  }
  const start = Math.floor(all.indexOf(selected) / pageSize) * pageSize;
  const rows = all.slice(start, start + pageSize);
  const narrow = s.w < 680, tiny = s.w < 480;
  if (s.w < 810) rows.sort((a, b) => Number(b.profile.id === s.firstAccount) - Number(a.profile.id === s.firstAccount));
  const columns = Math.min(rows.length, s.w < 304 ? 1 : s.w < 810 ? 2 : 4);
  const levels = Math.ceil(rows.length / columns);
  const gap = Math.max(14, Math.min(42, s.w * .034));
  const width = Math.min(1190, s.w - (narrow ? 32 : 88));
  const lead = tiny ? 185 : narrow ? 178 : 146;
  const foot = (missing.length ? 32 : 0) + (all.length > pageSize ? 48 : 0) + (tiny ? 58 : 40);
  const head = tiny ? 94 : 90, bottom = tiny ? 74 : 72;
  const cell = Math.floor(Math.min((width - gap * (columns - 1)) / columns, 360,
    Math.max(Math.min(190, width), (s.h - lead - foot - 32) / levels - head - bottom)));
  const step = cell / 10;
  const rowHeight = head + cell + bottom;
  result.minHeight = lead + rowHeight * levels + foot + 20;
  const y0 = Math.max(10, Math.min(62, (s.h - result.minHeight) / 3 + 12));
  const full = columns * cell + (columns - 1) * gap;
  const x0 = Math.round((s.w - full) / 2);
  const outer = Math.min(width, Math.max(full, 990));
  const mask: string[] = [];
  const cards = rows.map((row, index) => {
    const { window, profile, key, name } = row;
    const raw = window.derivedRemainingPercent;
    const status = unavailable(row, s.now);
    const ghost = reference(s, row);
    const usual = Math.round(ghost?.usual ?? raw);
    const col = index % columns, line = Math.floor(index / columns);
    const x = Math.round(x0 + col * (cell + gap));
    const top = Math.round(y0 + lead + line * rowHeight);
    const base = top + head;
    mask.push(`M${x - 2} ${base - 2}h${cell + 4}v${cell + 4}h-${cell + 4}Z`);
    const hit = result.hits.push({ run: () => s.toggle(key), tip: <>
      <TipTitle><bdi>{profile.label}</bdi></TipTitle>
      <TipRow name={name + ' · ' + window.label} value={raw + '% left'} />
      {ghost && <TipRow name="Usually" value={ghost.usual + '%'} />}
      {status && <TipRow name="Status" value={status} />}
      <TipRow name="Expected reset" value={window.resetsAtUnix === null ? 'Not available' : s.when(new Date(window.resetsAtUnix * 1000))} />
    </> }) - 1;
    for (let i = 0; i < 100; i++) {
      const filled = i < raw, different = filled !== (i < usual);
      result.targets.push({ x: x + (i % 10 + .5) * step, y: base + (9.5 - Math.floor(i / 10)) * step,
        s: step * .82, key, tool: s.gate, hit, hollow: !filled,
        ink: filled ? tone(raw) : different ? 'usual' : 'empty',
        ...(different && filled ? { outline: 'usual' } : {}) });
    }
    return <div className="limits-window" key={key} data-selected={row === selected || undefined} data-tone={tone(raw)}
      style={{ left: x, top, width: cell }}>
      <button type="button" className="limits-select" data-stage-label={'n:' + key} aria-pressed={s.pin === key}
        aria-label={`Select ${profile.label}, ${name} ${window.label}`} onClick={() => s.toggle(key)}>
        <bdi>{profile.label}</bdi> <span>{window.label}</span>
      </button>
      <button type="button" className="limits-amount" data-stage-label={'v:' + key} aria-haspopup="dialog"
        aria-label={`${profile.label}, ${window.label}: ${raw}% left`} onClick={() => showReading(s, row)}>
        <b>{raw}%</b> {status ? 'saved' : 'left'}
      </button>
      <div className="limits-window-notes" style={{ top: head + cell + 7 }}>
        <span>{status ?? <Schedule row={row} now={s.now} />}</span>
        {ghost && <button type="button" className="limits-usual" aria-haspopup="dialog" data-stage-label={'ghost:' + key}
          aria-label={`${profile.label} ${window.label} usually ${ghost.usual}%`}
          onClick={() => s.open({ label: 'Usual remaining', title: <>{profile.label} · {window.label}</>, content: ghost.content })}>
          Usually {ghost.usual}%{cell >= 194 && <> · {signed(ghost.difference)} pts</>} ↗
        </button>}
      </div>
    </div>;
  });
  const go = (offset: number) => { const next = all[start + offset]; if (next) s.toggle(next.key); };
  result.mask = `path("${mask.join(' ')}")`;
  const legend = <div className="limits-key">
    <span><i />1 filled square = 1% left</span>
    {rows.some(row => reference(s, row)) && <span><i />Blue edge = difference from usual</span>}
  </div>;
  result.overlay = <section className="limits-field" aria-label="Remaining limits">
    <div className="limits-heading" style={{ width: outer, top: y0 }}><Lead s={s} row={selected} />{narrow && legend}</div>
    {cards}
    <div className="limits-foot" style={{ width: outer, top: y0 + lead + rowHeight * levels }}>
      {!narrow && legend}
      {all.length > pageSize && <div className="limits-pages">
        <button type="button" disabled={!start} aria-label="Previous windows" onClick={() => go(-pageSize)}>←</button>
        {start + 1}–{start + rows.length} of {all.length}
        <button type="button" disabled={start + pageSize >= all.length} aria-label="Next windows" onClick={() => go(pageSize)}>→</button>
      </div>}
      {missing.length > 0 && <span className="limits-missing">Not available: {missing.map(p => p.label).join(', ')}</span>}
    </div>
  </section>;
  return result;
}
