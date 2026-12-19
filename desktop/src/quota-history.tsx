import { useOpenDetail } from './detail-panel';
import { DisplayTime } from './time-display';
import { useEffect, useRef, useState } from 'react';
import { DataExport } from './data-export';
import { Button } from './components/ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from './components/ui/collapsible';
import { ReadingAuditRows } from './reading-evidence';
import { invoke, type ProfileProvider, type QuotaHistoryEntry, type QuotaHistoryPage, type QuotaWindow, type ProfileRecord } from './contracts';
import { localLogToolNames } from './local-tools';
import './quota-history.css';

function WindowRow({ limit, role, value }: { limit: string; role: string; value: QuotaWindow }) {
  const reset = value.resetsAtUnix === null ? null : new Date(value.resetsAtUnix * 1000).toISOString();
  return <tr><th scope="row"><bdi>{limit}</bdi><small>{role}</small></th><td>{value.label}{value.windowDurationMins !== null && <small>{value.windowDurationMins} minutes</small>}</td><td>{value.usedPercent}%</td><td>{value.derivedRemainingPercent}%</td><td>{reset ? <DisplayTime value={reset} /> : 'Not available'}</td></tr>;
}
function Snapshot({ value, provider }: { value: QuotaHistoryEntry; provider: ProfileProvider }) {
  const first = value.limits.find(limit => limit.primary || limit.secondary);
  const window = first?.primary ?? first?.secondary;
  const openDetail = useOpenDetail();
  return <div className="quota-history-entry" data-quota-history-run={value.collectionRunId}>
    <Button variant="ghost" className="quota-history-entry-trigger" aria-haspopup="dialog" onClick={() => openDetail({ label: 'Quota snapshot', title: 'Quota snapshot', content: <SnapshotDetails value={value} provider={provider} /> })}>
      <DisplayTime value={value.observedAtUtc} />
      {window && <span className="quota-history-bar" aria-hidden="true" data-low={window.derivedRemainingPercent <= 10 || undefined}><i style={{ width: `${window.derivedRemainingPercent}%` }} /></span>}<span>{window ? `${window.derivedRemainingPercent}% left · ${window.label}` : 'No quota windows'}</span><span aria-hidden="true">›</span>
    </Button>
  </div>;
}
function SnapshotDetails({ value, provider }: { value: QuotaHistoryEntry; provider: ProfileProvider }) {
  const window = value.limits.some(limit => limit.primary || limit.secondary);
  const codex = provider === 'codex';
  const source = value.sourceKind === 'test_fixture' ? 'a synthetic provider' : codex ? 'the official OpenAI companion' : localLogToolNames[provider];
  return <>
      {value.sourceKind === 'test_fixture' && <p className="quota-history-meta">Synthetic test data</p>}
      <div className="quota-history-table" tabIndex={0} role="region" aria-label={`Quota snapshot ${value.observedAtUtc}`}>
        <table><thead><tr><th scope="col">Limit</th><th scope="col">Window</th><th scope="col">Used</th><th scope="col">Remaining</th><th scope="col">Expected reset</th></tr></thead>
          <tbody>{value.limits.flatMap(limit => [limit.primary && <WindowRow key={`${limit.limitId}:primary`} limit={limit.limitName ?? limit.limitId} role="Primary" value={limit.primary} />, limit.secondary && <WindowRow key={`${limit.limitId}:secondary`} limit={limit.limitName ?? limit.limitId} role="Secondary" value={limit.secondary} />])}</tbody></table>
      </div>
      {!window && <p className="quota-history-meta">This accepted reading supplied no quota windows.</p>}
      <p className="quota-history-meta">Saved from {source}{codex && <> · Version {value.providerVersion}</>}. Expected resets are recorded values, not reset confirmations.</p>
      <div className="quota-history-source"><dl>
        <ReadingAuditRows audit={value.audit} />
        <dt>Local connection reference</dt><dd><bdi>{value.bindingId}</bdi></dd>
        <dt>Reading reference</dt><dd><bdi>{value.collectionRunId}</bdi></dd>
        <dt>Provider operation</dt><dd>{codex ? 'account/rateLimits/read' : provider === 'claude' ? 'statusLine' : provider === 'antigravity' ? 'agy /usage' : 'Not available'}</dd>
      </dl><p className="quota-history-meta">Identity is unverified. Historical snapshots are separate observations, not a record of every request.</p></div>
    <p>Remaining quota is derived from provider-reported usage. Windows match only when limit, role and duration match.</p>
  </>;
}
export function QuotaHistory({ profile, revision, active = true, onEntriesLoaded }: { profile: ProfileRecord; revision: number; active?: boolean; onEntriesLoaded?: (profileId: string, entries: QuotaHistoryEntry[]) => void }) {
  const profileId = profile.id;
  const [exportBusy, setExportBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const [navigation, setNavigation] = useState<{ revision: number; cursors: (string | null)[] }>({ revision, cursors: [null] });
  const cursors = navigation.revision === revision ? navigation.cursors : [null];
  const cursor = cursors.at(-1) ?? null;
  const [loaded, setLoaded] = useState<{ revision: number; cursor: string | null; page: QuotaHistoryPage } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reportEntries = useRef(onEntriesLoaded);
  reportEntries.current = onEntriesLoaded;
  const page = loaded?.revision === revision && loaded.cursor === cursor && loaded.page.profileId === profileId ? loaded.page : null;
  useEffect(() => {
    if (!active || !open) return;
    let current = true;
    setLoading(true); setFailed(false);
    void invoke('load_profile_quota_history', { profileId, beforeRunId: cursor }).then(value => {
      if (value.profileId !== profileId || value.entries.some(entry => entry.collectionRunId === cursor)) throw new Error('Incompatible history page.');
      if (current) {
        setLoaded({ revision, cursor, page: value });
        if (cursor === null) reportEntries.current?.(profileId, value.entries);
      }
    }).catch(() => { if (current) setFailed(true); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [profileId, revision, cursor, open, active, attempt]);
  return <Collapsible className="quota-history" open={open} onOpenChange={setOpen} data-quota-history={profileId}>
    <CollapsibleTrigger render={<Button variant="outline" className="row-disclosure" />} data-quota-history-open aria-expanded={open}>Quota history</CollapsibleTrigger>
    <CollapsiblePanel>
      <h3 className="sr-only">Quota history</h3>
      <DataExport profiles={[profile]} busy={exportBusy} setBusy={setExportBusy} quotaHistory />
      {loading && <p className="quota-history-meta" role="status">Loading saved history…</p>}
      {failed && <div className="quota-history-error" role="alert"><p>Saved quota history could not be loaded.</p><Button variant="outline" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Retry history</Button>{cursor && <Button variant="ghost" disabled={loading} onClick={() => setNavigation({ revision, cursors: [null] })}>Back to latest readings</Button>}</div>}
      {page && <><div className="quota-history-entries">{page.entries.map(value => <Snapshot key={value.collectionRunId} value={value} provider={profile.provider ?? 'codex'} />)}</div>
        {page.entries.length === 0 && <p className="quota-history-meta">No accepted quota readings are saved for this profile.</p>}
        <div className="quota-history-navigation"><Button variant="outline" disabled={loading || cursors.length === 1} onClick={() => setNavigation({ revision, cursors: cursors.slice(0, -1) })}>Newer readings</Button><span aria-live="polite">Page {cursors.length}</span><Button variant="outline" disabled={loading || !page.nextBeforeRunId} onClick={() => { if (page.nextBeforeRunId) setNavigation({ revision, cursors: [...cursors, page.nextBeforeRunId] }); }}>Older readings</Button></div>
      </>}
    </CollapsiblePanel>
  </Collapsible>;
}
