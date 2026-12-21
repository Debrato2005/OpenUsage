import { useEffect, useState } from 'react';
import { Meter, MeterIndicator, MeterTrack } from './components/ui/meter';
import { invoke, type ProfileProvider, type ProfileRecord, type SavedProfileQuota, type SavedQuotaWindow } from './contracts';
import { DetailLink } from './detail-panel';
import { providerNames, providerTints } from './local-tools';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { DisplayTime } from './time-display';
import './quota-compare.css';

type Column = { key: string; title: string };
type Loaded = { key: string; quotas: Record<string, SavedProfileQuota | null>; failed: string[] };

function needsSignIn(profile: ProfileRecord) {
  return profile.connectionState === 'authentication_required' || profile.connectionState === 'unauthorized';
}

const PROVIDER_ORDER: ProfileProvider[] = ['codex', 'claude', 'antigravity', 'gemini', 'github-copilot', 'kiro', 'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline', 'fixture_api', 'fixture_device'];

// Windows align only when provider, limit ID, role and duration all match. Percentages are never summed.
function comparableWindows(limits: SavedProfileQuota['limits'], provider: ProfileProvider | undefined, profileId: string) {
  return limits.flatMap(limit => ([['primary', limit.primary], ['secondary', limit.secondary]] as const).flatMap(([role, window]) => window ? [{ key: `${provider ?? 'codex'}\u0000${limit.limitId}\u0000${role}\u0000${window.windowDurationMins ?? `unknown:${profileId}`}`, title: `${limit.limitName ?? limit.limitId} · ${window.label}${window.windowDurationMins === null ? " (duration unknown)" : ""}`, window }] : []));
}

function Reading({ used, label, value, quota, provider }: { used: boolean; label: string; value: SavedQuotaWindow; quota: SavedProfileQuota; provider: ProfileProvider }) {
  const percent = used ? value.usedPercent : value.derivedRemainingPercent;
  const level = value.derivedRemainingPercent <= 10 ? 'low' : value.derivedRemainingPercent <= 25 ? 'warn' : undefined;
  return <div className="quota-compare-reading" data-attention={level}>
    <DetailLink label={`${label} details`} details={<dl className="detail-rows"><dt>Window</dt><dd>{value.label}</dd><dt>Calculation</dt><dd>100% − {value.usedPercent}% used</dd><dt>Expected reset</dt><dd>{value.resetsAtUnix === null ? 'Not available' : <DisplayTime value={new Date(value.resetsAtUnix * 1000).toISOString()} />}</dd><ReadingDetails quota={quota} provider={provider} /></dl>}><strong>{percent}% {used ? 'used' : 'left'}</strong></DetailLink>
    <Meter min={0} max={100} value={percent} aria-label={`${label}: ${percent}% ${used ? 'used' : 'remaining (derived)'}`}><MeterTrack><MeterIndicator /></MeterTrack></Meter>
    {value.resetState === 'due' ? <span>Reset due</span> : <ResetCountdown detached resetsAtUnix={value.resetsAtUnix} />}
  </div>;
}

export function QuotaCompare({ profiles, revision }: { profiles: ProfileRecord[]; revision: number }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [used, setUsed] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const query = search.trim().toLocaleLowerCase();
  const active = profiles.filter(profile => !profile.archived);
  const ids = active.map(profile => profile.id).join(',');
  const key = `${ids}:${revision}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (active.length < 2) return;
    let current = true;
    const list = ids.split(',');
    void Promise.allSettled(list.map(id => invoke('load_profile_quota', { profileId: id }).then(value => {
      if (value && value.profileId !== id) throw new Error('Incompatible saved quota profile.');
      return value;
    }))).then(results => {
      if (!current) return;
      setLoaded({ key, quotas: Object.fromEntries(list.map((id, index) => { const result = results[index]!; return [id, result.status === 'fulfilled' ? result.value : null]; })), failed: list.filter((_, index) => results[index]!.status === 'rejected') });
    });
    return () => { current = false; };
  }, [key]);
  if (active.length < 2) return null;
  const data = loaded?.key === key ? loaded : null;
  const visible = active.filter(profile => {
    if (query && !profile.label.toLocaleLowerCase().includes(query)) return false;
    if (providerFilter !== 'all' && (profile.provider ?? 'codex') !== providerFilter) return false;
    if (hidden.includes(profile.id)) return false;
    if (filter === 'signin') return needsSignIn(profile);
    if (!data || filter === 'all') return true;
    const windows = comparableWindows(data.quotas[profile.id]?.limits ?? [], profile.provider, profile.id);
    return filter === 'missing' ? windows.length === 0 : windows.some(({ window }) => window.derivedRemainingPercent <= 25);
  });
  const groups = PROVIDER_ORDER
    .map(provider => ({ provider, items: visible.filter(p => (p.provider ?? 'codex') === provider) }))
    .filter(group => group.items.length > 0);
  return <section className="usage-card quota-compare" aria-labelledby="quota-compare-heading" aria-busy={!data} data-quota-compare>
    <h2 id="quota-compare-heading">Compare accounts</h2>
    <div className="quota-compare-controls">
      <label>Find account <input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Provider <select value={providerFilter} onChange={event => setProviderFilter(event.target.value)}>
        <option value="all">All providers</option>
        {PROVIDER_ORDER.filter(provider => provider === providerFilter || active.some(profile => (profile.provider ?? 'codex') === provider))
          .map(provider => <option key={provider} value={provider}>{providerNames[provider]}</option>)}
      </select></label>
      <label>Show quota <select value={used ? 'used' : 'left'} onChange={event => setUsed(event.target.value === 'used')}>
        <option value="left">Remaining</option><option value="used">Used</option>
      </select></label>
      <label>Filter accounts <select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All accounts</option><option value="low">25% or less left</option><option value="missing">Unavailable</option><option value="signin">Sign-in needed</option>
      </select></label>
      {(search || providerFilter !== 'all' || filter !== 'all' || hidden.length > 0) && <button type="button" onClick={() => { setSearch(''); setProviderFilter('all'); setFilter('all'); setHidden([]); }}>Reset filters</button>}
    </div>
    <details className="quota-compare-picker">
      <summary>Choose accounts</summary>
      {active.map(profile => {
        const quota = data?.quotas[profile.id];
        return <label key={profile.id}>
          <input type="checkbox" checked={!hidden.includes(profile.id)} onChange={event => {
            const checked = event.target.checked;
            setHidden(ids => checked ? ids.filter(id => id !== profile.id) : [...ids, profile.id]);
          }} />
          <bdi>{profile.label}</bdi> · {providerNames[profile.provider ?? 'codex']}
          {quota && <DisplayTime value={quota.observedAtUtc} />}
        </label>;
      })}
    </details>
    {!data ? <p className="quota-compare-note" role="status">Loading saved quotas…</p>
      : visible.length === 0 ? <p role="status" className="quota-compare-note">No matching accounts.</p>
      : groups.map(({ provider, items }) => {
        const columns = new Map<string, Column>();
        for (const profile of items) for (const { key: column, title } of comparableWindows(data.quotas[profile.id]?.limits ?? [], provider, profile.id)) if (!columns.has(column)) columns.set(column, { key: column, title });
        if (!columns.size) columns.set('missing', { key: 'missing', title: 'Quota' });
        return <div key={provider} className="quota-compare-provider" data-quota-compare-provider={provider}>
          <h3 className="quota-compare-provider-head">
            <span className="provider-badge" data-provider-badge={provider} data-tint={providerTints[provider]}><i aria-hidden="true" />{providerNames[provider]}</span>
          </h3>
          <div className="quota-compare-scroll" tabIndex={0} role="region" aria-label={`${providerNames[provider]} quota comparison`}><table>
            <thead><tr><th scope="col">Account</th>{[...columns.values()].map(column => <th scope="col" key={column.key}>{column.title}</th>)}</tr></thead>
            <tbody>{items.map(profile => {
              const saved = new Map(comparableWindows(data.quotas[profile.id]?.limits ?? [], provider, profile.id).map(entry => [entry.key, entry.window]));
              return <tr key={profile.id} data-quota-compare-account={profile.id}><th scope="row"><bdi>{profile.label}</bdi>{needsSignIn(profile) && <small>Sign-in needed</small>}{data.quotas[profile.id] && data.quotas[profile.id]!.freshness !== 'fresh' && <small>{data.quotas[profile.id]!.freshness === 'stale' ? 'Stale' : 'Freshness unknown'}</small>}{data.failed.includes(profile.id) && <small className="quota-compare-error">Could not load saved quota</small>}</th>
                {[...columns.values()].map(column => { const value = saved.get(column.key); return <td key={column.key}>{value ? <Reading used={used} label={`${profile.label}, ${column.title}`} value={value} quota={data.quotas[profile.id]!} provider={provider} /> : <span className="quota-compare-missing">Not available</span>}</td>; })}
              </tr>;
            })}</tbody>
          </table></div>
        </div>;
      })}
  </section>;
}
