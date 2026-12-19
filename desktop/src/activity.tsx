import { DisplayTime } from './time-display';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './components/ui/button';
import { AssociationReview } from './association-review';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from './components/ui/collapsible';
import { useOpenDetail } from './detail-panel';
import { invoke, type ProfileActivityAssociationReview, type ActivityFreshness, type ProfileReadingReference, type SavedProfileActivity, type ProviderExecutableApproval } from './contracts';
import { providerFailure } from './provider-errors';
import './activity.css';

type Props = { profileId: string; profileLabel: string; approval: ProviderExecutableApproval; busy: boolean; onStarted: () => void; onSaved: (value: ProfileReadingReference) => Promise<void>; onFailed: () => Promise<void> };
type Outcome = { kind: 'error' | 'cancelled'; message: string; reassociationAvailable?: boolean };
const labels = { lifetimeTokens: 'Lifetime tokens', peakDailyTokens: 'Peak daily tokens', currentStreakDays: 'Current streak (days)', longestStreakDays: 'Longest streak (days)', longestRunningTurnSec: 'Longest turn (seconds)' };
const freshnessLabels = { unknown: 'Freshness unknown', fresh: 'Current', stale: 'Stale' };
function Metric({ name, value, freshness }: { name: keyof typeof labels; value: string | null; freshness: ActivityFreshness }) {
  return <div><dt>{labels[name]}</dt><dd data-activity-metric={name} data-activity-state={value === null ? 'not_available' : freshness} className="activity-count" tabIndex={0} aria-label={labels[name]}><bdi>{value ?? 'Not available'}</bdi></dd></div>;
}
function DailyDetails({ value }: { value: SavedProfileActivity }) {
  const [page, setPage] = useState(0);
  const buckets = value.dailyUsageBuckets;
  const start = page * 50;
  return <>
        <dl className="activity-summary activity-secondary">{(['longestRunningTurnSec', 'longestStreakDays'] as const).map(name => <Metric key={name} name={name} value={value.summary[name]} freshness={value.freshness} />)}</dl>
        <h4>Saved daily totals</h4>
        <p className="provider-help">Dates are shown as returned. Missing dates do not mean zero usage.</p>
        {value.dailyState !== 'returned' && <p data-activity-daily-state={value.dailyState}>{value.dailyState === 'unavailable' ? 'The latest read did not supply daily usage.' : 'The latest read returned no daily rows.'}</p>}
        {value.dailyTruncated && <p className="provider-help" data-activity-daily-truncated>Only part of the saved daily data is shown.</p>}
        {buckets.length > 0 && <>
          <ol className="activity-days" aria-label="Saved daily totals">{buckets.slice(start, start + 50).map(row => <li data-activity-day data-activity-day-freshness={row.freshness} key={row.date}><time dateTime={row.date}>{row.date}</time><span className="activity-count" tabIndex={0} aria-label={`Tokens for ${row.date}`}><bdi>{row.tokens}</bdi></span><span className="provider-help activity-day-observed">{freshnessLabels[row.freshness]} · Observed <DisplayTime data-activity-observed value={row.observedAtUtc} /></span></li>)}</ol>
          {buckets.length > 50 && <nav className="activity-pagination" aria-label="Daily usage pages"><p role="status">Rows {start + 1}–{Math.min(start + 50, buckets.length)} of {buckets.length} shown</p><Button type="button" variant="outline" disabled={page === 0} onClick={() => setPage(current => current - 1)}>Previous</Button><Button type="button" variant="outline" disabled={start + 50 >= buckets.length} onClick={() => setPage(current => current + 1)}>Next</Button></nav>}
        </>}
  </>;
}
function ActivityValues({ value, summaryOnly }: { value: SavedProfileActivity; summaryOnly: boolean }) {
  const openDetail = useOpenDetail();
  const summary = <dl className="activity-summary">{(['lifetimeTokens', 'peakDailyTokens', 'currentStreakDays'] as const).map(name => <Metric key={name} name={name} value={value.summary[name]} freshness={value.freshness} />)}</dl>;
  if (summaryOnly) return <>{summary}<Button variant="ghost" className="text-button" aria-haspopup="dialog" data-activity-details-open onClick={() => openDetail({ label: 'Saved activity details', title: 'Saved activity', content: <>
    <dl className="detail-rows"><dt>Source</dt><dd>{value.sourceKind === 'test_fixture' ? 'Synthetic test data' : 'Codex app-server'}</dd><dt>Observed</dt><dd><DisplayTime value={value.observedAtUtc} /></dd><dt>Freshness</dt><dd>{freshnessLabels[value.freshness]}</dd><dt>Scope</dt><dd>Unknown</dd><dt>Coverage</dt><dd>Unknown</dd><dt>Identity</dt><dd>Unverified</dd></dl>
    <DailyDetails value={value} />
  </> })}>Details</Button></>;
  return <>
    {summary}
    <Collapsible className="activity-details">
      <CollapsibleTrigger render={<Button variant="ghost" className="text-button" />} type="button">Activity details</CollapsibleTrigger>
      <CollapsiblePanel><DailyDetails value={value} /></CollapsiblePanel>
    </Collapsible>
  </>;
}

// Cache reads do not require an approved executable or execute the provider.
export function ProfileActivity({ profileId, profileLabel, children, emptyContent, readingRevision, summaryOnly = false, onSnapshot, active = true }: { profileId: string; profileLabel: string; readingRevision?: string | undefined; emptyContent?: ReactNode; summaryOnly?: boolean; active?: boolean; onSnapshot?: (snapshot: { profileId: string; value: SavedProfileActivity | null; loading: boolean; error: boolean }) => void; children: (onSaved: (receipt: ProfileReadingReference, focusResult?: boolean) => Promise<void>, onFailed: () => Promise<void>) => ReactNode }) {
  const [value, setValue] = useState<SavedProfileActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const snapshot = useRef(onSnapshot);
  snapshot.current = onSnapshot;
  useEffect(() => { snapshot.current?.({ profileId, value, loading, error: error !== null }); }, [profileId, value, loading, error]);
  const [focus, setFocus] = useState(false);
  const result = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const loadGeneration = useRef(0);
  const manualLoad = useRef(false);
  const latestReadingRevision = useRef(readingRevision);
  useEffect(() => {
    const previous = latestReadingRevision.current;
    latestReadingRevision.current = readingRevision;
    if (previous && readingRevision && previous !== readingRevision) void load();
  }, [readingRevision]);
  useEffect(() => {
    alive.current = true;
    if (!active) return () => { alive.current = false; loadGeneration.current += 1; };
    void load();
    const interval = window.setInterval(() => { void load(); }, 60_000);
    return () => { alive.current = false; loadGeneration.current += 1; window.clearInterval(interval); };
  }, [profileId, active]);
  useEffect(() => { if (focus && result.current) { if (!result.current.closest('[hidden]') && result.current.getClientRects().length) result.current.focus(); setFocus(false); } }, [focus, value, error]);
  async function load(committed?: ProfileReadingReference, focusResult = false) {
    if (!committed && !focusResult && manualLoad.current) return;
    if (committed) manualLoad.current = true;
    const operation = ++loadGeneration.current; setLoading(true);
    try {
      const next = await invoke('load_profile_activity', { profileId });
      if (next && next.profileId !== profileId) throw new Error('Incompatible saved activity profile.');
      if (committed && (!next || next.bindingId !== committed.bindingId || next.collectionRunId !== committed.collectionRunId)) throw new Error('Incompatible saved activity observation.');
      if (alive.current && operation === loadGeneration.current) { setValue(next); setError(null); }
    } catch {
      if (alive.current && operation === loadGeneration.current) {
        setValue(current => current && { ...current, freshness: 'unknown', dailyUsageBuckets: current.dailyUsageBuckets.map(row => ({ ...row, freshness: 'unknown' })) });
        setError(providerFailure('provider_activity_load_failed'));
      }
    } finally {
      if (committed) manualLoad.current = false;
      if (alive.current && operation === loadGeneration.current) { setLoading(false); if (focusResult) setFocus(true); }
    }
  }
  return <>
    {children((receipt, focusResult = true) => load(receipt, focusResult), () => load())}
    {emptyContent && !value && !error && (loading ? <p className="provider-help">Loading saved activity…</p> : emptyContent)}
    {(value || error) && <div ref={result} className="activity-saved" data-activity-saved={profileId} tabIndex={-1} role="region" aria-label={`Saved activity for ${profileLabel}`}>
      <h3>Saved activity</h3>
      {error && <div><p role="alert" data-activity-cache-error>{error}</p><Button type="button" variant="outline" disabled={loading} onClick={() => { void load(undefined, true); }}>Reload saved activity</Button></div>}
      {value && <>
        {!summaryOnly && <>
          {value.sourceKind === 'test_fixture' && <p className="provider-fixture-note" data-provider-fixture>Synthetic test data</p>}
          <p className="provider-help">Unverified identity · Saved locally</p>
          <p className="provider-help"><span data-activity-freshness={value.freshness}>{freshnessLabels[value.freshness]}</span> · Last read <DisplayTime value={value.observedAtUtc} /></p>
          <p className="provider-help">Account activity; application scope and coverage are unknown.</p>
        </>}
        <ActivityValues key={`${value.bindingId}:${value.collectionRunId}`} value={value} summaryOnly={summaryOnly} />
      </>}
    </div>}
  </>;
}

// The request stays mounted in ProfileProviderCheck while its launch button is disclosed.
export function useActivityPreview({ profileId, approval, busy, onStarted, onSaved, onFailed }: Props) {
  const [working, setWorking] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reassociationOpen, setReassociationOpen] = useState(false);
  const [reassociationApproved, setReassociationApproved] = useState(false);
  const [associationReview, setAssociationReview] = useState<ProfileActivityAssociationReview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reassociationConsent = useRef<HTMLButtonElement>(null);
  const reassociationTrigger = useRef<HTMLButtonElement>(null);
  const [focus, setFocus] = useState(false);
  const result = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const pending = useRef(false);
  const stopped = useRef(false);
  const cancellationFailure = useRef<unknown>(null);
  const activeRequest = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; const requestId = activeRequest.current; if (requestId) void invoke('cancel_profile_activity_read', { profileId, requestId }).catch(() => {}); };
  }, [profileId]);
  useEffect(() => { if (working && requestId) cancelButton.current?.focus(); }, [working, requestId]);
  useEffect(() => { if (reassociationOpen && associationReview && !working) reassociationConsent.current?.focus(); }, [reassociationOpen, associationReview, working]);
  useEffect(() => { if (focus && !working && result.current) { if (!result.current.closest('[hidden]') && result.current.getClientRects().length) result.current.focus(); setFocus(false); } }, [focus, working, outcome]);

  function closeReview() {
    generation.current += 1; setReassociationOpen(false); setReassociationApproved(false);
    setAssociationReview(null); setReviewError(null); setReviewing(false);
  }
  async function reviewAssociation() {
    if (busy || pending.current || reviewing) return;
    const operation = ++generation.current;
    setAssociationReview(null); setReassociationApproved(false); setReviewError(null); setReviewing(true); setReassociationOpen(true);
    try {
      const review = await invoke('review_profile_activity_association', { profileId, approvalId: approval.approvalId });
      if (review.profileId !== profileId || review.approvalId !== approval.approvalId) throw new Error('Incompatible association review.');
      if (alive.current && operation === generation.current) setAssociationReview(review);
    } catch (failure) {
      if (alive.current && operation === generation.current) setReviewError(failure === 'provider_activity_review_unavailable' ? 'Read activity again to review the current sign-in.' : 'The account review could not be loaded. Try again.');
    } finally {
      if (alive.current && operation === generation.current) setReviewing(false);
    }
  }
  async function read(reassociate = false) {
    if (busy || pending.current || reviewing || (reassociate && (!outcome?.reassociationAvailable || !reassociationOpen || !reassociationApproved || !associationReview))) return;
    const reviewId = associationReview?.reviewId;
    closeReview();
    generation.current += 1; pending.current = true; stopped.current = false; cancellationFailure.current = null;
    setWorking(true); setOutcome(current => current?.kind === 'error' ? current : null); onStarted();
    try {
      const begun = reassociate
        ? await invoke('begin_profile_activity_reassociation', { profileId, approvalId: approval.approvalId, reviewId: reviewId!, confirmed: true })
        : await invoke('begin_profile_activity_read', { profileId, approvalId: approval.approvalId });
      if (begun.profileId !== profileId || begun.approvalId !== approval.approvalId || begun.sourceKind !== approval.sourceKind) throw new Error('Incompatible activity binding.');
      activeRequest.current = begun.requestId;
      if (!alive.current) { await invoke('cancel_profile_activity_read', { profileId, requestId: begun.requestId }); return; }
      setRequestId(begun.requestId);
      const value = await invoke('complete_profile_activity_read', { profileId, requestId: begun.requestId });
      if (value.profileId !== profileId || value.requestId !== begun.requestId || value.approvalId !== approval.approvalId || value.sourceKind !== begun.sourceKind) throw new Error('Incompatible activity result.');
      if (alive.current) { setOutcome(null); await onSaved(value); if (alive.current && cancellationFailure.current) setOutcome({ kind: 'error', message: providerFailure(cancellationFailure.current) }); }
    } catch (failure) {
      const cancelled = failure === 'provider_activity_cancelled' || (stopped.current && failure === 'provider_activity_not_found');
      if (alive.current) { setOutcome(!cancellationFailure.current && cancelled ? { kind: 'cancelled', message: 'Activity read stopped.' } : { kind: 'error', message: providerFailure(cancellationFailure.current ?? failure), reassociationAvailable: !cancellationFailure.current && failure === 'provider_activity_association_changed' }); void onFailed(); }
    } finally {
      pending.current = false; activeRequest.current = null;
      if (alive.current) { setWorking(false); setStopping(false); setRequestId(null); setFocus(true); }
    }
  }
  async function cancel() {
    if (!requestId || !pending.current || stopping) return;
    const operation = generation.current; stopped.current = true; setStopping(true);
    try { await invoke('cancel_profile_activity_read', { profileId, requestId }); }
    catch (failure) { if (alive.current && generation.current === operation) { cancellationFailure.current = failure; setOutcome({ kind: 'error', message: providerFailure(failure) }); setFocus(true); } }
    finally { if (alive.current && generation.current === operation) setStopping(false); }
  }
  return {
    working,
    clear: () => { closeReview(); setOutcome(current => current?.kind === 'error' ? current : null); setFocus(false); },
    action: <Button className="text-button" variant="ghost" type="button" data-activity-read={profileId} aria-describedby={`profile-name-${profileId}`} disabled={busy || working} onClick={() => { void read(); }}>Read activity</Button>,
    content: <>
      {working && <div className="profile-actions activity-pending"><span role="status">Reading activity…</span>{requestId && <Button ref={cancelButton} className="text-button" variant="ghost" type="button" data-activity-cancel={profileId} aria-describedby={`profile-name-${profileId}`} disabled={stopping} onClick={() => { void cancel(); }}>{stopping ? 'Stopping read…' : 'Cancel activity read'}</Button>}</div>}
      {outcome && <div ref={result} className="activity-result" data-activity-profile={profileId} tabIndex={-1} role={outcome.kind === 'error' ? 'alert' : 'status'}>
        {approval.sourceKind === 'test_fixture' && <p className="provider-fixture-note" data-provider-fixture>Synthetic test data</p>}
        <p>{outcome.message}</p>
        {outcome.reassociationAvailable && <Collapsible open={reassociationOpen} onOpenChange={open => { if (open) void reviewAssociation(); else closeReview(); }}>
          <CollapsibleTrigger ref={reassociationTrigger} render={<Button variant="ghost" className="text-button h-auto max-w-full whitespace-normal" />} type="button" data-activity-reassociate={profileId} disabled={busy || working}>Use current sign-in</CollapsibleTrigger>
          <CollapsiblePanel>
            <AssociationReview profileId={profileId} purpose="activity" review={associationReview} reviewing={reviewing} error={reviewError} approved={reassociationApproved} busy={busy || working} consentRef={reassociationConsent} onApproved={setReassociationApproved} onRetry={() => { void reviewAssociation(); }} onConfirm={() => { void read(true); }} onKeep={() => { closeReview(); reassociationTrigger.current?.focus(); }} />
          </CollapsiblePanel>
        </Collapsible>}
      </div>}
    </>,
  };
}
