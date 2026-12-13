import type { Reading as AccountReading } from './accounts/readings';
import { Meter, MeterIndicator, MeterTrack } from './components/ui/meter';
import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from './contracts';
import { DetailLink } from './detail-panel';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { DisplayTime } from './time-display';
import './quota-compare.css';

type Column = { key: string; title: string };

// Windows align only when limit ID, role and duration all match. Percentages are never summed.
export function comparableWindows(limits: SavedProfileQuota['limits']) {
  return limits.flatMap(limit => ([['primary', limit.primary], ['secondary', limit.secondary]] as const).flatMap(([role, window]) => window ? [{ key: `${limit.limitId}\u0000${role}\u0000${window.windowDurationMins ?? 'unknown'}`, title: `${limit.limitName ?? limit.limitId} · ${window.label}`, window }] : []));
}

function Reading({ label, value, quota }: { label: string; value: SavedQuotaWindow; quota: SavedProfileQuota }) {
  const level = value.derivedRemainingPercent <= 10 ? 'low' : value.derivedRemainingPercent <= 25 ? 'warn' : undefined;
  return <div className="quota-compare-reading" data-attention={level}>
    <DetailLink label={`${label} details`} details={<dl className="detail-rows"><dt>Window</dt><dd>{value.label}</dd><dt>Calculation</dt><dd>100% − {value.usedPercent}% used</dd><dt>Expected reset</dt><dd>{value.resetsAtUnix === null ? 'Not available' : <DisplayTime value={new Date(value.resetsAtUnix * 1000).toISOString()} />}</dd><ReadingDetails quota={quota} /></dl>}><strong>{value.derivedRemainingPercent}% left</strong></DetailLink>
    <Meter min={0} max={100} value={value.derivedRemainingPercent} aria-label={`${label}: ${value.derivedRemainingPercent}% remaining (derived)`}><MeterTrack><MeterIndicator /></MeterTrack></Meter>
    {value.resetsAtUnix === null ? <span className="quota-reset-countdown">Reset unknown</span>
      : value.resetState === 'due' || value.resetState === 'unconfirmed' ? <span className="quota-reset-countdown">Reset unconfirmed</span>
      : <ResetCountdown detached resetsAtUnix={value.resetsAtUnix} />}
  </div>;
}

// Compare exactly the same snapshot as Squares. Do not start another
// batch of IPC requests on tab change, or mix revisions during refresh.
export function QuotaCompare({ profiles, readings }: {
  profiles: ProfileRecord[];
  readings: Readonly<Record<string, AccountReading | undefined>>;
}) {
  const active = profiles.filter(profile => !profile.archived);
  if (active.length < 2) return null;
  const columns = new Map<string, Column>();
  const rows = active.map(profile => {
    const reading = readings[profile.id];
    const quota = reading?.quota?.profileId === profile.id ? reading.quota : null;
    const failed = reading?.quotaFailed || (!!reading?.quota && !quota);
    const loading = !reading || reading.loading;
    const saved = new Map<string, SavedQuotaWindow>();
    for (const { key, title, window } of comparableWindows(quota?.limits ?? [])) {
      if (!columns.has(key)) columns.set(key, { key, title });
      saved.set(key, window);
    }
    return { profile, quota, saved, failed, loading };
  });
  const loading = rows.some(row => row.loading);
  const headings = [...columns.values()];
  return <section className="usage-card quota-compare" aria-labelledby="quota-compare-heading" aria-busy={loading} data-quota-compare>
    <h2 id="quota-compare-heading">Compare accounts</h2>
    {!columns.size && loading ? <p className="quota-compare-note" role="status">Loading saved quotas…</p>
      : !columns.size && !rows.some(row => row.failed) ? <p className="quota-compare-note">No saved quota windows to compare yet.</p>
      : <div className="quota-compare-scroll" tabIndex={0} role="region" aria-label="Quota comparison"><table>
          <thead><tr><th scope="col">Account</th>{headings.map(column => <th scope="col" key={column.key}>{column.title}</th>)}</tr></thead>
          <tbody>{rows.map(({ profile, quota, saved, failed, loading }) =>
            <tr key={profile.id} data-quota-compare-account={profile.id}>
              <th scope="row"><bdi>{profile.label}</bdi>
                {profile.connectionState !== 'connected' && <small>Not connected</small>}
                {quota && quota.freshness !== 'fresh' && <small>{quota.freshness === 'stale' ? 'Stale' : 'Freshness unknown'}</small>}
                {failed && <small className="quota-compare-error">Could not load saved quota</small>}
              </th>
              {headings.map(column => {
                const value = saved.get(column.key);
                return <td key={column.key}>{value && quota
                  ? <Reading label={`${profile.label}, ${column.title}`} value={value} quota={quota} />
                  : <span className="quota-compare-missing">{loading ? 'Loading…' : 'Not available'}</span>}</td>;
              })}
            </tr>)}
          </tbody>
        </table></div>}
  </section>;
}
