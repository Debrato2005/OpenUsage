import { useState } from 'react';
import { Meter, MeterIndicator, MeterTrack } from './components/ui/meter';
import { AccountDonut } from './account-donut';
import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from './contracts';
import type { Reading as ProfileReading } from './accounts/readings';
import { DetailLink } from './detail-panel';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { DisplayTime } from './time-display';
import { unavailable } from './workbench/limits';
import './quota-compare.css';

// Windows align only when limit ID, role and duration all match. Percentages are never summed.
export function comparableWindows(limits: SavedProfileQuota['limits']) {
  return limits.flatMap(limit => ([['primary', limit.primary], ['secondary', limit.secondary]] as const)
    .flatMap(([role, window]) => window ? [{
      key: `${limit.limitId}\u0000${role}\u0000${window.windowDurationMins ?? 'unknown'}`,
      title: `${limit.limitName ?? limit.limitId} · ${window.label}`, window, role,
    }] : []));
}
type Entry = ReturnType<typeof comparableWindows>[number];
type Row = { profile: ProfileRecord; quota: SavedProfileQuota | null; failed: boolean; windows: Map<string, Entry> };

function Reading({ label, value, quota, status }: { label: string; value: SavedQuotaWindow; quota: SavedProfileQuota; status: string | null }) {
  const level = value.derivedRemainingPercent <= 10 ? 'low' : value.derivedRemainingPercent <= 25 ? 'warn' : undefined;
  return <div className="quota-compare-reading" data-attention={level}>
    <DetailLink label={`${label} details`} details={<dl className="detail-rows">
      <dt>Window</dt><dd>{value.label}</dd><dt>Calculation</dt><dd>100% − {value.usedPercent}% used</dd>
      <dt>Expected reset</dt><dd>{value.resetsAtUnix === null ? 'Not available' : <DisplayTime value={new Date(value.resetsAtUnix * 1000).toISOString()} />}</dd>
      <ReadingDetails quota={quota} /></dl>}><strong>{value.derivedRemainingPercent}% left</strong></DetailLink>
    <Meter min={0} max={100} value={value.derivedRemainingPercent} aria-label={`${label}: ${value.derivedRemainingPercent}% remaining (derived)`}>
      <MeterTrack><MeterIndicator /></MeterTrack>
    </Meter>
    <span className="quota-compare-reset">{status ?? (value.resetsAtUnix === null ? 'Reset unknown' : <ResetCountdown detached phrase resetsAtUnix={value.resetsAtUnix} />)}</span>
  </div>;
}

function live(row: Row, entry: Entry, now: number) {
  return !!row.quota && entry.window.windowDurationMins !== null &&
    !unavailable({ quota: row.quota, profile: row.profile, window: entry.window }, now);
}

function Spread({ rows, columns, now, selection, plan }: {
  rows: Row[]; columns: Entry[]; now: number; selection: SavedQuotaWindow | undefined; plan: (id: string) => void;
}) {
  const [choice, select] = useState<string | null>(null);
  const valid = columns.map(entry => {
    const points = rows.flatMap(row => {
      const value = row.windows.get(entry.key);
      return value && live(row, value, now) ? [{ profile: row.profile, window: value.window, left: value.window.derivedRemainingPercent }] : [];
    });
    return { entry, points };
  }).filter(group => group.points.length >= 2);
  const group = valid.find(g => g.entry.key === choice) ?? valid.find(g => g.points.some(p => p.window === selection)) ?? valid[0];
  if (!group) return <p className="quota-compare-note">No matching current windows across accounts.</p>;
  const { points } = group;
  const ranked = [...points].sort((a, b) => a.left - b.left);
  const low = ranked[0]!, high = ranked.at(-1)!, gap = high.left - low.left;
  return <div className="quota-spread">
    <div className="spread-heading">
      <div>
        <select aria-label="Compare window" value={valid.indexOf(group)} onChange={e => select(valid[Number(e.target.value)]!.entry.key)}>
          {valid.map(({ entry }, i) => <option key={entry.key} value={i}>{entry.title} remaining</option>)}
        </select>
        <p role="status">{gap === 0 ? <>All matched accounts have <strong>{low.left}%</strong> left</>
          : <><bdi>{low.profile.label}</bdi> is <strong>{gap} {gap === 1 ? 'point' : 'points'}</strong> below <bdi>{high.profile.label}</bdi></>}</p>
      </div>
      {rows.length > points.length && <span>{points.length} of {rows.length} accounts matched</span>}
    </div>
    <div className="spread-scale" aria-hidden="true"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
    <ol aria-label={group.entry.title + ' remaining'}>
      {points.map(p => <li key={p.profile.id} data-spread-row={p.profile.id} data-attention={p.left <= 10 ? 'low' : undefined}>
        <bdi>{p.profile.label}</bdi>
        <div className="spread-rail" aria-hidden="true"><i style={{ width: p.left + '%' }} /></div>
        <strong>{p.left}%</strong>
        <button type="button" aria-label={'Plan with ' + p.profile.label} onClick={() => plan(p.profile.id)}>Plan ↗</button>
      </li>)}
    </ol>
  </div>;
}

export function QuotaCompare({ profiles, readings, now, selection, plan }: {
  profiles: ProfileRecord[]; readings: Record<string, ProfileReading>; now: number;
  selection: SavedQuotaWindow | undefined; plan: (id: string) => void;
}) {
  // Compare exactly the accepted snapshots shown in Squares, not a second fetch that could race them.
  const rows: Row[] = profiles.filter(p => !p.archived).map(profile => {
    const read = readings[profile.id];
    const quota = read?.quota?.profileId === profile.id ? read.quota : null;
    return { profile, quota, failed: read?.quotaFailed ?? false,
      windows: new Map(comparableWindows(quota?.limits ?? []).map(entry => [entry.key, entry])) };
  });
  const loading = rows.some(r => !readings[r.profile.id] || readings[r.profile.id]!.loading);
  const found = new Map<string, Entry>();
  rows.forEach(row => row.windows.forEach((entry, key) => { if (!found.has(key)) found.set(key, entry); }));
  const columns = [...found.values()].map(entry => {
    const duplicated = [...found.values()].some(other => other.key !== entry.key && entry.title === other.title);
    return !duplicated ? entry : { ...entry, title: `${entry.title} · ${entry.window.windowDurationMins ?? 'Unknown'} min (${entry.role})` };
  });
  const individual = <div className="left-donuts">{rows.map(row => {
    const label = row.profile.label;
    if (!row.windows.size) return <AccountDonut key={row.profile.id} label={label} window={null} />;
    return [...row.windows.values()].map(item => <div key={item.key}>
      <AccountDonut label={label} window={item.window} />
      {row.quota && <small>{unavailable({ profile: row.profile, quota: row.quota, window: item.window }, now)}</small>}
    </div>);
  })}</div>;
  if (rows.length < 2) return <div className="quota-single"><h2>Remaining by window</h2>{individual}</div>;
  return <section className="quota-compare" aria-labelledby="quota-compare-heading" aria-busy={loading} data-quota-compare>
    <h2 className="sr-only" id="quota-compare-heading">Compare accounts</h2>
    {columns.length === 0 ? <p className="quota-compare-note" role="status">{loading ? 'Loading saved quotas…' : rows.some(r => r.failed) ? 'Could not load saved quota' : 'No saved quota windows to compare yet.'}</p>
      : <>
        <Spread {...{ rows, columns, now, selection, plan }} />
        <h3>All limits</h3>
        <div className="quota-compare-scroll" tabIndex={0} role="region" aria-label="Quota comparison"><table>
          <thead><tr><th scope="col">Account</th>{columns.map(column => <th scope="col" key={column.key}>{column.title}</th>)}</tr></thead>
          <tbody>{rows.map(row => {
            const { profile, quota, windows } = row;
            const tightest = [...windows.values()].filter(item => live(row, item, now))
              .sort((a, b) => a.window.derivedRemainingPercent - b.window.derivedRemainingPercent)[0];
            return <tr key={profile.id} data-quota-compare-account={profile.id}>
              <th scope="row"><bdi>{profile.label}</bdi>
                {tightest && <small>Tightest: {tightest.window.label}</small>}
                {row.failed && <small className="quota-compare-error">Could not load saved quota</small>}
              </th>
              {columns.map(column => {
                const value = windows.get(column.key)?.window;
                return <td key={column.key}>{value && quota ? <Reading label={`${profile.label}, ${column.title}`} value={value} quota={quota}
                  status={unavailable({ profile, quota, window: value }, now)} /> : <span className="quota-compare-missing">Not available</span>}</td>;
              })}
            </tr>;
          })}</tbody>
        </table></div>
        <details className="quota-individual"><summary>Remaining and used by window</summary>{individual}</details>
      </>}
  </section>;
}
