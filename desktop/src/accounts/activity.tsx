import { useEffect, useMemo, useRef, useState } from 'react';
import { useActivityDashboard } from '../activity-dashboard';
import { ActivityPanel } from '../activity-panel';
import { useAccountSeries, usePreviousPeriod } from '../activity-series';
import { Button } from '../components/ui/button';
import type { ActivityView, ProfileRecord } from '../contracts';
import { Mark, useOpenDetail } from '../detail-panel';
import { BigNumber, PeriodCompare, ShareDonut, TokensPerDay, WeekRhythm } from '../overview-charts';
import { OverviewGlance } from '../overview-glance';
import { HighlightProvider, Segmented, TooltipProvider } from '../viz';
import '../activity.css';
import { ExactCount } from './accounts';
import { planNames, useAccountReadings } from './readings';

const periods = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']] as const;
type Props = { profiles: ProfileRecord[]; selectedId: string | null; onSelect: (id: string) => void; revision: number; active: boolean; initialView?: ActivityView | undefined };

/** The second view of the Accounts page: token activity of the accounts, as sum, one account or verified only. */
export function AccountActivity(props: Props) {
  return <TooltipProvider><HighlightProvider><Activity {...props} /></HighlightProvider></TooltipProvider>;
}

function Activity({ profiles, selectedId, onSelect, revision, active, initialView }: Props) {
  const openDetail = useOpenDetail();
  const ids = profiles.map(profile => profile.id).join(',');
  const slots = Object.fromEntries(profiles.map((profile, index) => [profile.id, index % 6]));
  const connectedCount = profiles.filter(profile => profile.connectionState === 'connected').length;
  const selected = profiles.find(profile => profile.id === selectedId) ?? profiles[0];
  const profileId = selected?.id ?? null;
  // The owner chose the all-accounts sum as the opening view (SC-015); it keeps its Unverified mark.
  const startView: ActivityView = initialView ?? (connectedCount > 1 ? 'profile_sum' : 'individual');
  const period = useActivityDashboard(profiles, profileId, revision, active, { view: startView, periodDays: 30 });
  const year = useActivityDashboard(profiles, profileId, revision, active, { view: startView });
  const previous = usePreviousPeriod(period.view, period.ids, period.range.start, period.range.end, revision, active);
  const seriesIds = period.view === 'individual' ? period.ids : period.ids.filter(id => profiles.some(profile => profile.id === id && profile.connectionState === 'connected'));
  const series = useAccountSeries(seriesIds, period.range.start, period.range.end, revision, active);
  const [refresh, setRefresh] = useState(0);
  const { readings, plans } = useAccountReadings(ids, revision, refresh, active, null);
  useEffect(() => {
    if (!active || !ids) return;
    const timer = window.setInterval(() => setRefresh(value => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [active, ids]);
  const chosen = useRef(initialView !== undefined);
  const choose = (view: ActivityView, id?: string, byPerson = true) => {
    if (byPerson) chosen.current = true;
    if (id) onSelect(id);
    period.setView(view); year.setView(view);
  };
  useEffect(() => { if (!chosen.current && connectedCount > 1 && period.view === 'individual') choose('profile_sum', undefined, false); }, [connectedCount]);
  const planFor = (id: string) => {
    const plan = plans[id], bindingId = readings[id]?.quota?.bindingId;
    if (!plan || plan.bindingId !== bindingId || !plan.plan) return 'Not available';
    return planNames[plan.plan] ?? plan.plan;
  };
  const quotas = useMemo(() => Object.fromEntries(profiles.map(profile => [profile.id, readings[profile.id]?.quota])), [ids, readings]);
  const activity = Object.fromEntries(profiles.map(profile => [profile.id, readings[profile.id]?.activity]));
  const total = period.data?.totalTokens ?? null, before = previous?.totalTokens ?? null;
  const change = total !== null && before !== null && BigInt(before) > 0n ? (BigInt(total) - BigInt(before)) * 100n / BigInt(before) : null;
  const periodName = period.periodDays === 365 ? 'year' : `${period.periodDays} days`;
  const yearDashboard: typeof year = { ...year, setSelection: next => { period.setSelection(next); year.setSelection(next); } };
  const accountScope = period.view === 'individual' ? profileId : null;

  return <div className="accounts-activity" data-overview-account-activity data-accounts-activity>
    <section className="accounts-activity-hero" aria-labelledby="accounts-activity-hero-heading" data-overview-hero>
      <div className="accounts-activity-controls">
        <div className="viz-segmented accounts-activity-scope" role="group" aria-label="Accounts shown" data-activity-scope={period.view}>
          {profiles.length > 1 && <Button variant="ghost" aria-pressed={period.view === 'profile_sum'} onClick={() => choose('profile_sum')}>All accounts</Button>}
          {profiles.map(profile => <Button key={profile.id} variant="ghost" data-activity-account={profile.id} aria-pressed={period.view === 'individual' && profile.id === profileId} onClick={() => choose('individual', profile.id)}><i data-tint={slots[profile.id] ?? 0} aria-hidden="true" /><bdi>{profile.label}</bdi></Button>)}
          {profiles.length > 1 && <Button variant="ghost" aria-pressed={period.view === 'verified'} onClick={() => choose('verified')}>Verified only</Button>}
        </div>
        <Segmented label="Period" value={period.periodDays} options={periods} onChange={days => period.setPeriodDays(days)} />
      </div>
      <h3 id="accounts-activity-hero-heading" className="accounts-activity-label">Tokens in the last {periodName}{period.view === 'profile_sum' && <Mark>Unverified</Mark>}</h3>
      <div className="accounts-activity-total">
        <button type="button" className="accounts-activity-value" aria-haspopup="dialog" data-overview-hero-total data-exact-value={total ?? undefined} onClick={() => openDetail({ label: 'Tokens details', title: `Tokens in the last ${periodName}`, content: <dl className="detail-rows"><dt>Exact value</dt><dd><ExactCount value={total} /></dd><dt>Period</dt><dd>{period.range.start} – {period.range.end}</dd><dt>Profile-days reported</dt><dd>{period.data ? `${period.data.knownContributions} of ${period.data.expectedContributions}` : 'Not available'}</dd><dt>Previous period</dt><dd><ExactCount value={before} /></dd><dt>Accounts</dt><dd>{period.view === 'profile_sum' ? 'Sum of chosen accounts, not verified as distinct' : period.view === 'verified' ? 'Verified distinct accounts' : selected?.label ?? 'Not available'}</dd></dl> })}>
          {period.loading && !period.data ? <span className="overview-dim">Loading…</span> : total === null ? <span className="accounts-activity-empty">Not available</span> : <BigNumber value={BigInt(total)} />}
        </button>
        {change !== null && <span className="accounts-activity-change" data-direction={change > 0n ? 'up' : change < 0n ? 'down' : 'flat'}>{change > 0n ? '↑' : change < 0n ? '↓' : '→'} {String(change < 0n ? -change : change)}% {change < 0n ? 'less' : 'more'} than the {periodName} before</span>}
      </div>
    </section>
    <OverviewGlance profiles={profiles} quotas={quotas} activity={activity} period={period.data} periodDays={period.periodDays} scope={accountScope} plans={profiles.map(profile => planFor(profile.id)).filter(plan => plan !== 'Not available')} />
    <section className="overview-days" aria-labelledby="overview-days-heading" data-share={period.view !== 'individual' && !!period.data?.members.length || undefined}>
      <div className="overview-section-heading"><h3 id="overview-days-heading">Tokens per day</h3></div>
      <div className="overview-days-body">
        <TokensPerDay accounts={profiles.filter(profile => seriesIds.includes(profile.id)).map(profile => ({ profile, slot: slots[profile.id] ?? 0 }))} series={series} period={period.data} />
        <ShareDonut data={period.data} slots={slots} view={period.view} />
      </div>
    </section>
    <div className="overview-duo"><WeekRhythm period={period.data} /><PeriodCompare period={period.data} previous={previous} days={period.periodDays} /></div>
    <section className="overview-activity-panel" aria-label="Token activity" data-overview-activity>
      <ActivityPanel profiles={profiles} profileId={active ? profileId : null} revision={revision} dashboard={yearDashboard} />
    </section>
  </div>;
}
