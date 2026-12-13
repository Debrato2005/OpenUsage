import { useEffect, useState, type CSSProperties } from 'react';
import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { localLogToolTints } from '../local-tools';
import { useDateFormat } from '../time-display';
import { formatDurationShort, formatRelativeObserved, quotaFreshness, remainingLevel } from './runway';
import './planner.css';

const HORIZON = 24 * 60; // minutes, relative to now; not a civil day across DST.
const DURATIONS = [30, 60, 90, 120, 180, 240, 360, 480, 720];

function boundary(window: SavedQuotaWindow, now: number, start: number, end: number) {
  const reset = window.resetsAtUnix;
  if (window.resetState === 'unconfirmed') return 'Unconfirmed';
  if (window.resetState === 'due' || reset !== null && reset <= now) return 'Reset due';
  if (reset === null) return 'Time unknown';
  if (reset < start) return 'Before block';
  if (reset >= end) return 'After block';
  return 'During block';
}

/** Local, read-only time selection. A scheduled boundary never adds capacity to the saved reading. */
export function CapacityPlanner({ profiles, quotas, initialProfileId, visible = true, onAccountChange }: {
  profiles: ProfileRecord[];
  quotas: Record<string, SavedProfileQuota | null | undefined>;
  initialProfileId?: string | null | undefined;
  visible?: boolean;
  onAccountChange?: (profileId: string) => void;
}) {
  const [selected, setSelected] = useState(initialProfileId);
  useEffect(() => { if (initialProfileId) setSelected(initialProfileId); }, [initialProfileId]);
  const [duration, setDuration] = useState(120);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!visible) return;
    const update = () => { if (!document.hidden) setNow(Math.floor(Date.now() / 1000)); };
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [visible]);
  const active = profiles.filter(profile => !profile.archived);
  const account = active.find(item => item.id === selected)
    ?? active.find(item => quotas[item.id] && item.connectionState === 'connected')
    ?? active[0];
  const candidate = account && quotas[account.id];
  const quota = candidate?.profileId === account?.id ? candidate : null;
  const since = formatRelativeObserved(quota?.observedAtUtc, now * 1000);
  const start = now + offset * 60;
  const end = start + duration * 60;
  const clock = useDateFormat({ year: undefined, month: undefined, day: undefined, weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const date = useDateFormat({ year: undefined, hour: 'numeric', minute: '2-digit' });
  const interval = (offset === 0 ? 'Now' : clock.format(start * 1000)) + ' – ' + clock.format(end * 1000);
  const style = { '--block-span': (100 * duration / HORIZON) + '%' } as CSSProperties;
  const rows = quota?.limits.flatMap(limit => (['primary', 'secondary'] as const).map(role => {
    const window = limit[role];
    return { limit, role, window, status: window && boundary(window, now, start, end) };
  })) ?? [];
  const count = rows.filter(item => item.status === 'During block').length;
  const hasWindows = rows.some(item => item.window);
  const known = rows.filter(({ status }) => status === 'During block' || status === 'Before block' || status === 'After block').length;
  const summary = known === 0 ? 'No known reset times'
    : `${count} ${known < rows.length ? 'known' : 'scheduled'} ${count === 1 ? 'reset' : 'resets'} in this block`;
  const freshness = quota && quotaFreshness(quota, now * 1000);
  const savedOnly = account?.connectionState !== 'connected' || freshness !== 'fresh';
  return <section className="capacity-planner" aria-label="Capacity planner" data-tint={localLogToolTints.codex} style={style}>
    <div className="planner-controls">
      {active.length === 1 && <strong className="planner-account"><bdi>{account?.label}</bdi></strong>}
      {active.length > 1 && <label>Account
        <select aria-label="Planning account" value={account?.id} onChange={event => {
          const id = event.currentTarget.value;
          setSelected(id);
          onAccountChange?.(id);
        }}>
          {active.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>}
      {hasWindows && <label>Duration
        <select aria-label="Work block duration" value={duration} onChange={event => {
          const next = Number(event.currentTarget.value);
          setDuration(next);
          setOffset(Math.min(offset, HORIZON - next));
        }}>
          {DURATIONS.map(minutes => <option key={minutes} value={minutes}>{formatDurationShort(minutes * 60)}</option>)}
        </select>
      </label>}
      {hasWindows && <strong className="planner-time">{interval}</strong>}
    </div>
    {!hasWindows ? <p className="planner-note">{account ? 'No saved windows for this account.' : 'Add an account to plan a work block.'}</p> : <>
      <div className="planner-axis">
        <div className="planner-ticks" aria-hidden="true">{['Now', '+6h', '+12h', '+18h', '+24h'].map(tick => <span key={tick}>{tick}</span>)}</div>
        <input type="range" min={0} max={HORIZON - duration} step={15} value={offset}
          aria-label="Work block start" aria-valuetext={interval}
          onChange={event => setOffset(Number(event.currentTarget.value))} />
        <span className="planner-hours" aria-hidden="true">
          {Array.from({ length: 23 }, (_, index) => <span key={index} />)}
        </span>
        {rows.map(({ limit, role, window, status }) => {
          const reset = window?.resetsAtUnix;
          if (reset == null || status === 'Unconfirmed' || status === 'Reset due' || reset > now + HORIZON * 60) return null;
          return <i key={limit.limitId + role} aria-hidden="true" data-within={status === 'During block'}
            style={{ left: (100 * (reset - now) / (HORIZON * 60)) + '%' }} />;
        })}
      </div>
      <div className="planner-summary">
        <div className="planner-step" role="group" aria-label="Move work block">
          <button type="button" aria-label="15 minutes earlier" aria-disabled={offset === 0}
            onClick={() => setOffset(value => Math.max(0, value - 15))}>−15m</button>
          <button type="button" aria-disabled={offset === 0} onClick={() => setOffset(0)}>Start now</button>
          <button type="button" aria-label="15 minutes later" aria-disabled={offset === HORIZON - duration}
            onClick={() => setOffset(value => Math.min(HORIZON - duration, value + 15))}>+15m</button>
        </div>
        <b role="status">{summary}</b>
      </div>
      <div className="planner-readings">
        {rows.map(({ limit, role, window, status }) => <div key={limit.limitId + role} className="planner-row"
          data-within={status === 'During block'} data-level={remainingLevel(window?.derivedRemainingPercent ?? null)}>
          <span>{quota && quota.limits.length > 1 && <bdi>{limit.limitName ?? limit.limitId} · </bdi>}
            {window ? <bdi>{window.label}</bdi> : role === 'primary' ? 'Primary' : 'Secondary'}
          </span>
          <span className="planner-margin" aria-hidden="true">{window && <i style={{ width: window.derivedRemainingPercent + '%' }} />}</span>
          <strong>{window ? window.derivedRemainingPercent + '% left' : 'Not available'}</strong>
          {window && <>
            <span className="planner-status">{status}</span>
            <span className="planner-date">{window.resetsAtUnix !== null && date.format(window.resetsAtUnix * 1000)}</span>
          </>}
        </div>)}
      </div>
      <p className="planner-note">
        {savedOnly && <strong>{account?.connectionState !== 'connected' ? 'Disconnected.' : freshness === 'stale' ? 'Stale reading.' : 'Freshness unknown.'} </strong>}
        {quota?.monitoring === 'paused' && <strong>Monitoring paused. </strong>}
        {quota?.audit.availability === 'legacy_gap' && <strong>Legacy reading without source details. </strong>}
        {since ? 'Saved ' + since + '. ' : 'Observation time unknown. '}
        Windows reset separately. No future refill is counted.
      </p>
    </>}
  </section>;
}
