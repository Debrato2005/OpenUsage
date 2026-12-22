import { useEffect, useId, useRef, useState } from 'react';
import { Meter, MeterIndicator, MeterTrack } from './components/ui/meter';
import { invoke, resetDeadlineMs, type AccountIdentitiesView, type MonitoringStatus, type PaceState, type ProfileProvider, type ProfileRecord, type RosterLayout, type SavedProfileQuota, type SavedQuotaWindow } from './contracts';
import type { Reading as AccountReading } from './accounts/readings';
import { DetailLink } from './detail-panel';
import { providerNames, providerTints } from './local-tools';
import { ReadingDetails } from './overview-glance';
import { ResetCountdown } from './reset-countdown';
import { DisplayTime } from './time-display';
import './quota-compare.css';

type Column = { key: string; title: string };
type Loaded = { key: string; quotas: Record<string, SavedProfileQuota | null>; failed: string[] };
type CountKey = 'active' | 'sign_in' | 'missing' | 'low' | 'high_burn' | 'nominal';

const COUNT_LABELS: Record<CountKey, string> = {
  active: 'Active',
  sign_in: 'Sign-in needed',
  missing: 'Missing',
  low: 'Low',
  high_burn: 'High burn',
  nominal: 'Nominal',
};

const COUNT_ORDER: CountKey[] = ['active', 'sign_in', 'missing', 'low', 'high_burn', 'nominal'];

const PACE_LABELS: Record<PaceState, string> = {
  fast_burn: 'Fast burn',
  on_pace: 'On pace',
  idle: 'Idle',
  not_available: 'Not available',
};

const PROVIDER_ORDER: ProfileProvider[] = ['codex', 'claude', 'antigravity', 'gemini', 'github-copilot', 'kiro', 'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline', 'fixture_api', 'fixture_device'];

function needsSignIn(profile: ProfileRecord) {
  return profile.connectionState === 'authentication_required' || profile.connectionState === 'unauthorized';
}

function formatBp(bp: number): string {
  return Number((bp / 100).toFixed(2)).toString();
}

// Windows align only when provider, limit ID, role and duration all match. Percentages are never summed.
function comparableWindows(limits: SavedProfileQuota['limits'], provider: ProfileProvider | undefined, profileId: string) {
  return limits.flatMap(limit => ([['primary', limit.primary], ['secondary', limit.secondary]] as const).flatMap(([role, window]) => window ? [{ key: `${provider ?? 'codex'}\u0000${limit.limitId}\u0000${role}\u0000${window.windowDurationMins ?? `unknown:${profileId}`}`, title: `${limit.limitName ?? limit.limitId} · ${window.label}${window.windowDurationMins === null ? ' (duration unknown)' : ''}`, window }] : []));
}

function applyOrder(items: ProfileRecord[], order: string[]): ProfileRecord[] {
  if (order.length === 0) return items;
  const positions = new Map(order.map((id, index) => [id, index]));
  return items
    .map((profile, original) => ({ profile, original, rank: positions.get(profile.id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.rank - b.rank || a.original - b.original)
    .map(entry => entry.profile);
}

// One deadline for the whole roster, including accounts hidden by a filter.
function usePaceTime(data: Loaded | null) {
  const [now, setNow] = useState(Date.now);
  let deadline = Infinity;
  for (const quota of Object.values(data?.quotas ?? {})) {
    for (const limit of quota?.limits ?? []) {
      for (const value of [limit.primary, limit.secondary]) {
        if (!value?.pace) continue;
        const reset = resetDeadlineMs(value);
        if (reset !== null && reset > now) deadline = Math.min(deadline, reset);
      }
    }
  }

  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const update = () => setNow(Date.now());
    const timer = window.setTimeout(update, Math.min(deadline - Date.now(), 2_147_483_647));
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('pageshow', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('pageshow', update);
    };
  }, [deadline, now]);
  return now;
}

function currentPace(value: SavedQuotaWindow, now: number) {
  const reset = resetDeadlineMs(value);
  return reset !== null && reset <= now ? undefined : value.pace;
}

function Reading({ used, label, value, quota, provider, now }: { now: number; used: boolean; label: string; value: SavedQuotaWindow; quota: SavedProfileQuota; provider: ProfileProvider }) {
  const percent = used ? value.usedPercent : value.derivedRemainingPercent;
  const level = value.derivedRemainingPercent <= 10 ? 'low' : value.derivedRemainingPercent <= 25 ? 'warn' : undefined;
  const pace = currentPace(value, now);
  const paceState: PaceState = pace?.state ?? 'not_available';
  const evenMarkBp = pace?.evenPaceBp ?? null;
  const evenMarkValue = evenMarkBp === null ? null : formatBp(used ? evenMarkBp : 10000 - evenMarkBp);
  const projectedBp = pace?.projectedUsedBp ?? null;
  const rateBp = pace?.rateBpPerHour ?? null;
  return <div className="quota-compare-reading" data-attention={level}>
    <DetailLink label={`${label} details`} details={<dl className="detail-rows"><dt>Window</dt><dd>{value.label}</dd><dt>Calculation</dt><dd>100% − {value.usedPercent}% used</dd><dt>Expected reset</dt><dd>{value.resetsAtUnix === null ? 'Not available' : <DisplayTime value={new Date(value.resetsAtUnix * 1000).toISOString()} />}</dd><ReadingDetails quota={quota} provider={provider} /></dl>}><strong>{percent}% {used ? 'used' : 'left'}</strong></DetailLink>
    <div className="quota-compare-meter">
      <Meter min={0} max={100} value={percent} aria-label={`${label}: ${percent}% ${used ? 'used' : 'remaining (derived)'}`}><MeterTrack><MeterIndicator /></MeterTrack></Meter>
      {evenMarkValue !== null && <span className="quota-compare-even-mark" data-even-pace="" data-value={evenMarkValue} style={{ insetInlineStart: `${evenMarkValue}%` }} aria-hidden="true" />}
    </div>
    <div className="quota-compare-meta">
      <span className="quota-compare-pace" data-pace={paceState}>{PACE_LABELS[paceState]}</span>
      {rateBp !== null && <span className="quota-compare-rate" data-pace-rate="">{formatBp(rateBp)} pts/h</span>}
      {projectedBp !== null && <span className="quota-compare-projection" data-projection="">{formatBp(projectedBp)}% projected</span>}
    </div>
    {value.resetState === 'due' ? <span>Reset due</span> : <ResetCountdown detached deadlineMs={resetDeadlineMs(value)} resetsAtUnix={value.resetsAtUnix} />}
  </div>;
}

export function QuotaCompare({ profiles, revision, readings, monitoring, onOpenAccount }: { profiles: ProfileRecord[]; revision: number; readings?: Record<string, AccountReading> | undefined; monitoring?: MonitoringStatus | null | undefined; onOpenAccount?: ((profileId: string) => void) | undefined }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [order, setOrder] = useState<string[]>([]);
  const [used, setUsed] = useState(false);
  const [layoutReady, setLayoutReady] = useState(false);
  const userChangedLayout = useRef(false);
  const [countFilter, setCountFilter] = useState<CountKey | null>(null);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const query = search.trim().toLocaleLowerCase();
  const active = profiles.filter(profile => !profile.archived);
  const ids = active.map(profile => profile.id).join(',');
  const labelPrefix = useId();
  const key = `${ids}:${revision}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const settledData = useRef<{ ids: string; data: Loaded } | null>(null);
  const [identities, setIdentities] = useState<AccountIdentitiesView | null>(null);
  const [retried, setRetried] = useState<{ key: string; quotas: Record<string, SavedProfileQuota | null>; failed: string[] } | null>(null);

  useEffect(() => {
    let current = true;
    void invoke('load_account_identities')
      .then(saved => { if (current) setIdentities(saved); })
      .catch(() => { if (current) setIdentities(null); });
    return () => { current = false; };
  }, [key]);

  useEffect(() => {
    let current = true;
    void invoke('load_roster_layout')
      .then(saved => {
        if (!current || userChangedLayout.current) return;
        if (saved) {
          setHidden(saved.hidden);
          setOrder(saved.order);
          setUsed(saved.direction === 'used');
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (current) setLayoutReady(true);
      });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (readings !== undefined || active.length < 2) return;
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
  }, [key, readings !== undefined]);

  const persistLayout = (next: RosterLayout) => {
    userChangedLayout.current = true;
    void invoke('save_roster_layout', { layout: next }).catch(() => undefined);
  };

  const retryProfile = (profileId: string) => {
    const requestKey = key;
    void invoke('load_profile_quota', { profileId }).then(value => {
      if (value && value.profileId !== profileId) throw new Error('Incompatible saved quota profile.');
      if (readings !== undefined) {
        setRetried(prev => {
          const base = prev?.key === requestKey ? prev : { key: requestKey, quotas: {}, failed: [] };
          return { key: requestKey, quotas: { ...base.quotas, [profileId]: value }, failed: base.failed.filter(id => id !== profileId) };
        });
      } else {
        setLoaded(prev => {
          if (!prev || prev.key !== requestKey) return prev;
          return {
            key: prev.key,
            quotas: { ...prev.quotas, [profileId]: value },
            failed: prev.failed.filter(id => id !== profileId),
          };
        });
      }
    }).catch(() => {
      if (readings !== undefined) {
        setRetried(prev => {
          const base = prev?.key === requestKey ? prev : { key: requestKey, quotas: {}, failed: [] };
          return { key: requestKey, quotas: base.quotas, failed: base.failed.includes(profileId) ? base.failed : [...base.failed, profileId] };
        });
      } else {
        setLoaded(prev => {
          if (!prev || prev.key !== requestKey) return prev;
          return prev.failed.includes(profileId) ? prev : { ...prev, failed: [...prev.failed, profileId] };
        });
      }
    });
  };

  let data: Loaded | null;
  if (readings !== undefined) {
    const list = ids.split(',');
    const settled = list.every(id => Object.hasOwn(readings, id) && !readings[id]!.loading);
    if (!settled) {
      // A reload keeps the table, its scroll position and the focused button.
      data = settledData.current?.ids === ids ? settledData.current.data : null;
    } else {
      const patch = retried?.key === key ? retried : null;
      const quotas: Record<string, SavedProfileQuota | null> = {};
      const failed: string[] = [];
      for (const id of list) {
        if (patch && Object.hasOwn(patch.quotas, id)) {
          quotas[id] = patch.quotas[id]!;
        } else if (patch && patch.failed.includes(id)) {
          quotas[id] = null;
          failed.push(id);
        } else {
          const entry = readings[id]!;
          quotas[id] = entry.quota;
          if (entry.quotaFailed) failed.push(id);
        }
      }
      data = { key, quotas, failed };
      settledData.current = { ids, data };
    }
  } else {
    data = loaded?.key === key ? loaded : null;
  }
  const now = usePaceTime(data);
  if (active.length < 2) return null;
  const pausedIds = new Set((monitoring?.profiles ?? []).filter(entry => entry.state === 'paused').map(entry => entry.profileId));

  const membership = (profile: ProfileRecord): Record<CountKey, boolean> => {
    const quota = data?.quotas[profile.id] ?? null;
    const failed = data ? data.failed.includes(profile.id) : false;
    const windows = data ? comparableWindows(quota?.limits ?? [], profile.provider, profile.id) : [];
    const signIn = needsSignIn(profile);
    const missing = data !== null && !failed && windows.length === 0;
    const fresh = quota?.freshness === 'fresh';
    const low = fresh && windows.some(({ window }) => window.derivedRemainingPercent <= 25);
    const highBurn = fresh && windows.some(({ window }) => currentPace(window, now)?.state === 'fast_burn');
    const nominal = data !== null
      && !signIn
      && !failed
      && quota !== null
      && fresh
      && quota.audit.availability === 'complete'
      && windows.length > 0
      && !low
      && !highBurn
      && !pausedIds.has(profile.id);
    return { active: true, sign_in: signIn, missing, low, high_burn: highBurn, nominal };
  };

  const countMembers: Record<CountKey, string[]> = { active: [], sign_in: [], missing: [], low: [], high_burn: [], nominal: [] };
  for (const profile of active) {
    const flags = membership(profile);
    for (const category of COUNT_ORDER) {
      if (flags[category]) countMembers[category].push(profile.id);
    }
  }

  const orderedActive = applyOrder(active, order);
  const visible = orderedActive.filter(profile => {
    if (query && !profile.label.toLocaleLowerCase().includes(query)) return false;
    if (providerFilter !== 'all' && (profile.provider ?? 'codex') !== providerFilter) return false;
    if (hidden.includes(profile.id)) return false;
    if (countFilter !== null) {
      if (!data && countFilter !== 'active' && countFilter !== 'sign_in') return false;
      return membership(profile)[countFilter];
    }
    return true;
  });

  const providerTotals = new Map<ProfileProvider, number>();
  for (const profile of active) {
    const p = profile.provider ?? 'codex';
    providerTotals.set(p, (providerTotals.get(p) ?? 0) + 1);
  }

  const groups = PROVIDER_ORDER
    .map(provider => ({ provider, items: visible.filter(p => (p.provider ?? 'codex') === provider) }))
    .filter(group => group.items.length > 0);

  const moveRow = (provider: ProfileProvider, profileId: string, delta: -1 | 1) => {
    const groupItems = groups.find(g => g.provider === provider)?.items ?? [];
    const index = groupItems.findIndex(p => p.id === profileId);
    const swapIndex = index + delta;
    if (index < 0 || swapIndex < 0 || swapIndex >= groupItems.length) return;
    const neighborId = groupItems[swapIndex]!.id;
    const nextOrder = orderedActive.map(p => p.id);
    const a = nextOrder.indexOf(profileId);
    const b = nextOrder.indexOf(neighborId);
    if (a < 0 || b < 0) return;
    [nextOrder[a], nextOrder[b]] = [nextOrder[b]!, nextOrder[a]!];
    setOrder(nextOrder);
    persistLayout({ hidden, order: nextOrder, direction: used ? 'used' : 'left' });
  };

  const resetLayout = () => {
    setHidden([]);
    setOrder([]);
    setUsed(false);
    persistLayout({ hidden: [], order: [], direction: 'left' });
  };

  const toggleHidden = (profileId: string, checked: boolean) => {
    const nextHidden = checked ? hidden.filter(id => id !== profileId) : hidden.includes(profileId) ? hidden : [...hidden, profileId];
    setHidden(nextHidden);
    persistLayout({ hidden: nextHidden, order, direction: used ? 'used' : 'left' });
  };

  const changeDirection = (nextUsed: boolean) => {
    setUsed(nextUsed);
    persistLayout({ hidden, order, direction: nextUsed ? 'used' : 'left' });
  };

  const hasFilters = Boolean(search || providerFilter !== 'all' || countFilter !== null || hidden.length > 0);
  const mergedGroups = identities?.combinedAccounts.filter(account => account.sources.length > 1) ?? [];
  const verifiedTotal = identities?.verifiedActivityTokens ?? null;

  return <section className="usage-card quota-compare" aria-labelledby="quota-compare-heading" aria-busy={!data || !layoutReady} data-quota-compare>
    <h2 id="quota-compare-heading">Compare accounts</h2>
    {(mergedGroups.length > 0 || verifiedTotal !== null) && <p className="quota-compare-note" data-identity-summary>
      {mergedGroups.length > 0 && `${mergedGroups.length} combined ${mergedGroups.length === 1 ? 'account' : 'accounts'} (${mergedGroups.map(group => `${group.sources.length} sources`).join(', ')})`}
      {mergedGroups.length > 0 && verifiedTotal !== null && ' · '}
      {verifiedTotal !== null && `Verified activity: ${new Intl.NumberFormat('en-US').format(BigInt(verifiedTotal))} tokens`}
    </p>}
    <div className="quota-compare-counts" role="group" aria-label="Account status counts">
      {COUNT_ORDER.map(category => {
        const total = countMembers[category].length;
        const pressed = countFilter === category;
        return <button key={category} type="button" className="quota-compare-count" data-roster-count={category} data-count={total} aria-pressed={pressed}
          onClick={() => setCountFilter(current => current === category ? null : category)}>
          <span>{COUNT_LABELS[category]}</span> <strong>{total}</strong>
        </button>;
      })}
    </div>
    <div className="quota-compare-controls">
      <label>Find account <input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Provider <select value={providerFilter} onChange={event => setProviderFilter(event.target.value)}>
        <option value="all">All providers</option>
        {PROVIDER_ORDER.filter(provider => provider === providerFilter || active.some(profile => (profile.provider ?? 'codex') === provider))
          .map(provider => <option key={provider} value={provider}>{providerNames[provider]}</option>)}
      </select></label>
      <label>Show quota <select value={used ? 'used' : 'left'} onChange={event => changeDirection(event.target.value === 'used')}>
        <option value="left">Remaining</option><option value="used">Used</option>
      </select></label>
      <label>Filter accounts <select value={countFilter ?? 'all'} onChange={event => setCountFilter(event.target.value === 'all' ? null : event.target.value as CountKey)}>
        <option value="all">All accounts</option><option value="low">25% or less left</option><option value="high_burn">High burn</option><option value="missing">Unavailable</option><option value="sign_in">Sign-in needed</option><option value="nominal">Nominal</option>
      </select></label>
      {hasFilters && <button type="button" onClick={() => { setSearch(''); setProviderFilter('all'); setCountFilter(null); setHidden([]); }}>Reset filters</button>}
      <button type="button" onClick={resetLayout}>Reset layout</button>
    </div>
    <details className="quota-compare-picker">
      <summary>Choose accounts</summary>
      {active.map(profile => {
        const quota = data?.quotas[profile.id];
        return <label key={profile.id}>
          <input type="checkbox" value={profile.id} checked={!hidden.includes(profile.id)} onChange={event => toggleHidden(profile.id, event.target.checked)} />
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
        const totalForProvider = providerTotals.get(provider) ?? items.length;
        return <div key={provider} className="quota-compare-provider" data-quota-compare-provider={provider} data-matching={items.length} data-total={totalForProvider}>
          <h3 className="quota-compare-provider-head">
            <span className="provider-badge" data-provider-badge={provider} data-tint={providerTints[provider]}><i aria-hidden="true" />{providerNames[provider]}</span>
            <span className="quota-compare-provider-count">{items.length} of {totalForProvider}</span>
          </h3>
          <div className="quota-compare-scroll" tabIndex={0} role="region" aria-label={`${providerNames[provider]} quota comparison`}><table>
            <thead><tr><th scope="col">Account</th>{[...columns.values()].map(column => <th scope="col" key={column.key}>{column.title}</th>)}</tr></thead>
            <tbody>{items.map((profile, index) => {
              const savedQuota = data.quotas[profile.id] ?? null;
              const failed = data.failed.includes(profile.id);
              const signIn = needsSignIn(profile);
              const paused = pausedIds.has(profile.id);
              const labelId = `${labelPrefix}-${profile.id}`;
              const saved = new Map(comparableWindows(savedQuota?.limits ?? [], provider, profile.id).map(entry => [entry.key, entry.window]));
              return <tr key={profile.id} data-quota-compare-account={profile.id}>
                <th scope="row" aria-labelledby={labelId}>
                  <span id={labelId} className="quota-compare-account-name"><bdi>{profile.label}</bdi></span>
                  {profile.possibleDuplicate && <small>Duplicate?</small>}
                  {signIn && <small>Sign-in needed</small>}
                  {paused && <small>Paused</small>}
                  {savedQuota && savedQuota.freshness !== 'fresh' && <small>{savedQuota.freshness === 'stale' ? 'Stale' : 'Freshness unknown'}</small>}
                  {savedQuota && <small><DisplayTime value={savedQuota.observedAtUtc} /></small>}
                  {failed && <small className="quota-compare-error">Could not load saved quota</small>}
                  <span className="quota-compare-row-actions">
                    {signIn && <button type="button" onClick={() => onOpenAccount?.(profile.id)}>{profile.connectionState === 'unauthorized' ? 'Reconnect' : 'Sign in'}</button>}
                    {failed && <button type="button" onClick={() => retryProfile(profile.id)}>Retry</button>}
                    <button type="button" aria-label={`Move ${profile.label} up`} disabled={index === 0} onClick={() => moveRow(provider, profile.id, -1)}>Up</button>
                    <button type="button" aria-label={`Move ${profile.label} down`} disabled={index === items.length - 1} onClick={() => moveRow(provider, profile.id, 1)}>Down</button>
                  </span>
                </th>
                {[...columns.values()].map(column => { const value = saved.get(column.key); return <td key={column.key}>{value ? <Reading now={now} used={used} label={`${profile.label}, ${column.title}`} value={value} quota={savedQuota!} provider={provider} /> : <span className="quota-compare-missing">Not available</span>}</td>; })}
              </tr>;
            })}</tbody>
          </table></div>
        </div>;
      })}
  </section>;
}
