import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { invoke, type ProfileRecord, type QuotaHistoryEntry, type SavedProfileQuota, type SubscriptionRecord } from '../contracts';
import { providerTints } from '../local-tools';
import { KeyBoard } from '../machine/board';
import { Lcd, Line } from '../machine/parts';
import type { Picture, Place, Target } from '../stage/field';
import { px, rack, side } from '../stage/keys';
import { priceOf } from '../stage/left';
import { DisplayTime, useDateFormat, useZone } from '../time-display';
import { Segmented } from '../viz';
import { Planner } from '../workbench/planner';
import { day, na, plans, useCapacity } from '../workbench/use-capacity';
import { profileProvider } from './accounts';
import { LeftOverTimeChart, historyRange, type HistorySpan } from './runway';

type View = 'time' | 'plan' | 'coverage' | 'credits';
const names: Record<View, string> = { time: 'Over time', plan: 'Plan', coverage: 'Coverage', credits: 'Credits' };
type Props = { profile: ProfileRecord; /** Every account that is not archived. */ profiles: ProfileRecord[]; quota: SavedProfileQuota | null | undefined; entries: QuotaHistoryEntry[] | undefined; active: boolean; revision: number; nowSec: number; loading: boolean; error: boolean };

/** The four pictures of one account. Only the chosen one reads its data. */
export function AccountViews({ profile, profiles, quota, entries, active, revision, nowSec, loading, error }: Props) {
  const [chosen, choose] = useState<View>('time');
  const [span, setSpan] = useState<HistorySpan | null>(null);
  const codex = profileProvider(profile) === 'codex', view = chosen === 'credits' && !codex ? 'time' : chosen, range = historyRange(entries, span);
  const views = (['time', 'plan', 'coverage', ...(codex ? ['credits' as const] : [])] as const).map(id => [id, names[id]] as const);
  return <section className={`inspector-section${view === 'time' ? ' inspector-history-chart' : ''}`} data-tint={providerTints[profileProvider(profile)]} data-account-view={view}>
    <div className="inspector-view-head">
      <Segmented label="Account view" value={view} options={views} onChange={choose} />
      {view === 'time' && <Segmented label="History range" value={range.span} options={range.options} onChange={setSpan} />}
    </div>
    {view === 'time' ? <LeftOverTimeChart profile={profile} entries={entries} range={range} loading={loading} error={error} />
      : view === 'plan' ? <AccountPlan profile={profile} quota={quota} active={active} revision={revision} nowSec={nowSec} />
      : view === 'coverage' ? <AccountCoverage profile={profile} profiles={profiles} active={active} revision={revision} />
      : <AccountCredits quota={quota} nowSec={nowSec} />}
  </section>;
}

const state = (text: string) => <p role="status" className="accounts-muted">{text}</p>;
const dateText = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The saved price and renewal, and a work block over the next 24 hours. */
function AccountPlan({ profile, quota, active, revision, nowSec }: Pick<Props, 'profile' | 'quota' | 'active' | 'revision' | 'nowSec'>) {
  const list = useMemo(() => [profile], [profile.id]), quotas = useMemo(() => ({ [profile.id]: quota }), [profile.id, quota]);
  const work = useCapacity(active, list, quotas, revision, nowSec, true), data = work.data[profile.id], report = work.reports[profile.id], saved = data?.subscriptions;
  return <div className="account-plan">
    {data === undefined ? state('Loading…') : <>
      {saved?.length ? saved.map(terms => <div key={terms.id} className="account-plan-terms">
        <Lcd>{priceOf(terms) ?? na}</Lcd>
        <span><b><bdi>{terms.plan}</bdi></b><small>{terms.renewalDate ? `${terms.autoRenew === false ? 'Ends' : 'Renews'} ${dateText(terms.renewalDate)}` : `Renewal ${na.toLowerCase()}`}</small></span>
      </div>) : <Line name="Saved plan"><b>{saved ? 'None' : na}</b></Line>}
      {report && report.windows.length > 0 && <section className="workbench" data-workbench="plan" aria-label="Work block"><Planner key={profile.id} report={report} state={work} now={nowSec * 1000} quota={quota ?? null} /></section>}
      {work.error && <p role="alert" className="operation-error">{work.error}</p>}
    </>}
  </div>;
}

const slots = 42;
type Room = { profile: ProfileRecord; /** True when every reading of the eight hours had room, false when one had none, and null without a reading. */ cells: (boolean | null)[] };
const firstPlan = (list: SubscriptionRecord[]) => list.find(plan => !plan.endDate) ?? list[0];

/** When each account with a saved plan had room above its reserve, in eight-hour blocks of the last 14 days. */
function AccountCoverage({ profile, profiles, active, revision }: Pick<Props, 'profile' | 'profiles' | 'active' | 'revision'>) {
  const [found, set] = useState<{ from: number; rooms: Room[] } | null | undefined>(undefined), zone = useZone(), ids = profiles.map(p => p.id).join();
  useEffect(() => {
    if (!active) return;
    let current = true;
    void (async () => {
      const to = Date.now(), from = to - 14 * day, own = firstPlan(await plans(profile.id));
      const others = own ? (await Promise.all(profiles.filter(p => p.id !== profile.id).map(async other => ({ other, plan: firstPlan(await plans(other.id)) })))).flatMap(({ other, plan }) => plan ? [{ other, plan }] : []) : [];
      if (!own || !others.length) return null;
      const block = (time: number) => Math.max(0, Math.min(slots - 1, Math.floor((time - from) / (14 * day) * slots))), rooms: Room[] = [];
      const add = (cells: (boolean | null)[], time: number, room: boolean) => { const at = block(time); cells[at] = cells[at] === false ? false : room; };
      const mine: Room = { profile, cells: Array<boolean | null>(slots).fill(null) };
      for (const { other, plan } of others) {
        const { checks } = await invoke('subscription_coverage', { first: own.id, second: plan.id, from, to }), theirs: Room = { profile: other, cells: Array<boolean | null>(slots).fill(null) };
        for (const [time, kind] of checks) if (kind !== 'unknown') { add(mine.cells, time, kind === 'both' || kind === 'a'); add(theirs.cells, time, kind === 'both' || kind === 'b'); }
        rooms.push(theirs);
      }
      return { from, rooms: [mine, ...rooms] };
    })().then(value => { if (current) set(value); }, () => { if (current) set(null); });
    return () => { current = false; };
  }, [profile.id, ids, active, revision]);
  const make = useCallback((w: number, h: number): Picture => {
    const targets: Target[] = [], bed: Place[] = [], rooms = found?.rooms ?? [], pitch = px(Math.min((w - 16) / 14, h / Math.max(1, rooms.length) / 4.4)), s = side(pitch), x = (w - 14 * pitch) / 2, lane = h / Math.max(1, rooms.length);
    rooms.forEach((room, k) => room.cells.forEach((cell, q) => {
      const place = { x: x + (Math.floor(q / 3) + .5) * pitch, y: k * lane + lane - (3 - q % 3 - .5) * pitch - 6, s };
      if (cell === null) return;
      bed.push(place);
      if (cell) targets.push({ ...place, id: `${k},${q}`, ink: `${providerTints[profileProvider(room.profile)]}:0`, a: k ? .62 : 1 });
    }));
    return { targets, bed, lines: [] };
  }, [found]);
  if (found === undefined) return state('Loading…');
  if (!found) return <Line name="Coverage of two saved plans"><b>{na}</b></Line>;
  const known = Array.from({ length: slots }, (_, q) => found.rooms.map(room => room.cells[q]!)).filter(row => row.every(cell => cell !== null)), open = known.map(row => row.filter(Boolean).length), all = found.rooms.length;
  const when = (at: number) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: zone ?? 'UTC' }).format(at);
  return <>
    <KeyBoard label={null} make={make} className="coverage-board"><div className="coverage-names">{found.rooms.map(room => <span key={room.profile.id}><bdi>{room.profile.label}</bdi></span>)}</div></KeyBoard>
    <p className="inspector-ticks" aria-hidden="true"><span>{when(found.from)}</span><span>{when(found.from + 7 * day)}</span><span>Now</span></p>
    <dl className="cells coverage-counts" aria-label="Eight-hour blocks of the last 14 days with room above the reserve">
      <div><dt>{all > 2 ? `All ${all}` : 'Both'}</dt><dd>{open.filter(n => n === all).length}</dd></div>
      {all > 2 && <div><dt>Some</dt><dd>{open.filter(n => n > 1 && n < all).length}</dd></div>}
      <div><dt>One</dt><dd>{open.filter(n => n === 1).length}</dd></div>
      <div><dt>None</dt><dd>{open.filter(n => n === 0).length}</dd></div>
    </dl>
  </>;
}

const statuses = { available: 'Available', redeeming: 'Being redeemed', redeemed: 'Redeemed', unknown: 'Unknown' } as const;
/** The reset credits that Codex reported. The count and the list are separate readings. */
function AccountCredits({ quota, nowSec }: Pick<Props, 'quota' | 'nowSec'>) {
  const dates = useDateFormat({ year: undefined, hour: undefined, minute: undefined, timeZoneName: undefined }), rows = quota?.resetCreditDetails ?? null, today = Math.floor(nowSec / 86400);
  const make = useCallback((w: number, h: number): Picture => {
    const list = rows ?? [], from = today - 40, across = 66, lane = h / Math.max(1, list.length), pitch = px(Math.min((w - 14) / across, lane / 3)), s = side(pitch), x = (w - across * pitch) / 2, targets: Target[] = [], bed: Place[] = [];
    list.forEach((row, k) => {
      const y = k * lane + (lane - 2 * pitch) / 2, start = Math.floor(row.grantedAtUnix / 86400), end = row.expiresAtUnix === null ? Infinity : Math.floor(row.expiresAtUnix / 86400);
      rack(bed, x, y, across, 2, pitch);
      for (let d = Math.max(from, start); d <= Math.min(from + across - 1, end); d++) for (const line of [0, 1]) targets.push({ id: `${k},${d},${line}`, x: x + (d - from + .5) * pitch, y: y + (line + .5) * pitch, s, ink: '1:0', a: row.status === 'available' ? 1 : .35 });
    });
    const now = x + (today - from + 1) * pitch;
    return { targets, bed, lines: [{ kind: 'line', a: [now, 4], b: [now, h - 4], ink: 'strong', width: 2 }] };
  }, [rows, today]);
  const count = quota?.availableResetCredits ?? null;
  const rest = (parts: ReactNode[]) => parts.map((part, k) => <span key={k}>{k > 0 && ', '}{part}</span>);
  return <>
    <div className="account-credits">
      <Lcd>{count ?? na}</Lcd>
      <span><b>Reset credits available</b>{quota && <small>Read <DisplayTime value={quota.observedAtUtc} /></small>}</span>
    </div>
    {rows && rows.length > 0 && <>
      <KeyBoard label={null} make={make} className="credits-board" />
      {rows.map((row, k) => <Line key={k} name={<b><bdi>{row.title ?? na}</bdi></b>} small={rest([`Granted ${dates.format(row.grantedAtUnix * 1000)}`, row.expiresAtUnix === null ? 'no expiry' : `expires ${dates.format(row.expiresAtUnix * 1000)}`])}><span data-credit={row.status}>{statuses[row.status]}</span></Line>)}
    </>}
  </>;
}
