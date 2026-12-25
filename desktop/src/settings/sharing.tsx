import { useCallback, useEffect, useRef, useState } from 'react';
import { Question } from '../components/question';
import { Button } from '../components/ui/button';
import { invoke, sharingServices, type ProfileRecord, type SharingId, type SharingOverview, type SharingService } from '../contracts';
import { Marks, Plate, Toggle } from '../machine/parts';
import { PublicProfile } from '../rank/profile';
import { useDateFormat } from '../time-display';
import type { TileState } from './board';
import './sharing.css';

const na = 'Not available';
const kinds = ['Tokens', 'Tools', 'Models', 'Value', 'Active days', 'GitHub name', 'Limits', 'Yes or no'] as const;
type Kind = typeof kinds[number];
type Way = { name: string; to: string; sends: readonly Kind[]; /** Sent so that only the person can read it. */ locked?: readonly Kind[]; /** What ends when the way out closes. */ ends: string };
const ways: Record<SharingId, Way> = {
  rank: { name: 'Rank', to: 'Everyone', sends: ['Tokens', 'Tools', 'Models', 'Value', 'Active days', 'GitHub name'], ends: 'Rank, with your place and uploaded days' },
  public_profile: { name: 'Public profile', to: 'Anyone with the link', sends: ['Tokens', 'Tools', 'Value', 'Active days', 'GitHub name'], ends: 'Public profile, with its link' },
  private_sync: { name: 'Your website', to: 'Only you, end-to-end encrypted', sends: ['GitHub name'], locked: ['Tokens', 'Tools', 'Models', 'Value', 'Active days', 'Limits'], ends: 'Your website, with its copy of your readings' },
  leagues: { name: 'Leagues', to: 'Members of your leagues', sends: ['Tokens', 'Value', 'Active days'], ends: 'Leagues, with your place in each one' },
  weather: { name: 'Weather', to: 'Added to a total', sends: ['Yes or no'], ends: 'Weather, for every account' },
};
const never = ['Prompts', 'Responses', 'Code', 'File paths', 'Project names', 'Account names', 'Email', 'Tool sign-ins'];
const list = (names: string[]) => new Intl.ListFormat('en-US').format(names);
const host = (destination: string) => { try { return new URL(destination).host; } catch { return destination; } };

type State = { view: SharingOverview | null; state: 'loading' | 'ready' | 'failed' };
/** What leaves this computer now. A read that fails leaves no earlier answer on the screen. */
export function useSharing(active: boolean) {
  const [value, setValue] = useState<State>({ view: null, state: 'loading' }), turn = useRef(0);
  const set = useCallback((view: SharingOverview) => { turn.current++; setValue({ view, state: 'ready' }); }, []);
  const reload = useCallback(async () => {
    const own = ++turn.current;
    try { const { services } = await invoke('load_sharing_overview'); if (own === turn.current) setValue({ view: { services }, state: 'ready' }); }
    catch { if (own === turn.current) setValue({ view: null, state: 'failed' }); }
  }, []);
  useEffect(() => { if (active) void reload(); return () => { turn.current++; }; }, [active, reload]);
  return { ...value, set, reload };
}
export type Sharing = ReturnType<typeof useSharing>;

const count = (services: SharingService[]) => ({ on: services.filter(s => s.enabled).length, unknown: services.filter(s => s.enabled === null).length });
function summary(services: SharingService[]) {
  const { on, unknown } = count(services);
  return unknown ? on ? `${on} on, ${unknown} not available` : na : on ? `${on} of ${services.length} on` : 'Nothing is shared';
}
/** One column of the picture for each way out. A dark one is off, and a missing one is not known. */
export function sharingTile({ view, state }: Pick<Sharing, 'view' | 'state'>): TileState {
  return { text: view ? summary(view.services) : state === 'loading' ? '' : na,
    cells: Array.from({ length: 100 }, (_, i) => { const enabled = view?.services[Math.floor(i % 10 / 2)]?.enabled; return enabled ? 'on' : view && enabled === null ? 'none' : 'off'; }) };
}

export function SharingSettings({ sharing, profiles, onRank, onWebsite, onStopped }: { sharing: Sharing; profiles: ProfileRecord[]; onRank: () => void; onWebsite: () => void; onStopped: () => void }) {
  const { view, state, set, reload } = sharing;
  const dates = useDateFormat({ year: undefined, timeZoneName: undefined });
  const [asking, setAsking] = useState(false), [stopping, setStopping] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null), [voting, setVoting] = useState(false), [profileOpen, setProfileOpen] = useState(false);
  const stop = useRef<HTMLButtonElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const services = view?.services ?? sharingServices.map((id): SharingService => ({ id, enabled: null, destination: '', lastSentAtMs: null }));
  const { on, unknown } = count(services), nothing = on + unknown === 0;
  const voters = profiles.filter(p => !p.archived);

  async function stopAll() {
    setStopping(true); setRefused(null); setError(null);
    try {
      const { stopped, services } = await invoke('stop_all_sharing', { confirmed: true });
      const named = (enabled: true | null) => services.filter(s => s.enabled === enabled).map(s => ways[s.id].name), still = named(true), unsure = named(null);
      set({ services }); setAsking(false);
      if (still.length || unsure.length || !stopped) setError([still.length && `Still on: ${list(still)}.`, unsure.length && `Not confirmed: ${list(unsure)}.`, 'Stop all sharing again.'].filter(Boolean).join(' '));
    } catch { setRefused('Sharing could not be stopped. Try again.'); }
    finally { setStopping(false); onStopped(); }
  }
  async function vote(enabled: boolean) {
    setVoting(true); setError(null);
    try { for (const { id } of voters) await invoke('change_workbench', { profileId: id, action: { kind: 'weather', enabled } }); }
    catch { setError('Weather could not be changed for every account. Try again.'); }
    finally { await reload(); setVoting(false); }
  }
  const open = (id: SharingId) => id === 'private_sync' ? onWebsite() : id === 'public_profile' && services.find(s => s.id === 'rank')?.enabled ? setProfileOpen(true) : onRank();

  if (!view) return <Plate title="Sharing">
    {state === 'loading' ? <p role="status">Loading…</p> : <><p className="operation-error" role="alert">What you share could not be checked.</p><div className="plate-keys"><Button variant="outline" onClick={() => void reload()}>Try again</Button></div></>}
  </Plate>;
  return <>
    <Plate title={summary(services)} heading={heading}>
      <div className="share-ways" data-columns={kinds.length}>
        <div className="share-way share-head" aria-hidden="true"><span />{kinds.map(kind => <em key={kind}>{kind}</em>)}<span /></div>
        <ul>{services.map(({ id, enabled, destination, lastSentAtMs }) => {
          const { name, to, sends, locked = [] } = ways[id];
          return <li key={id} className="share-way" data-sharing={id} data-off={enabled === false || undefined}>
            <span><b>{name}</b><small>{to}</small>{destination && <small>{host(destination)}</small>}{enabled && <small>Last sent {lastSentAtMs === null ? 'Not yet' : <time dateTime={new Date(lastSentAtMs).toISOString()}>{dates.format(lastSentAtMs)}</time>}</small>}
              <span className="sr-only">{enabled ? 'Sends' : 'Can send'} {list([...sends, ...locked].map(kind => kind.toLowerCase()))}</span></span>
            {kinds.map(kind => <i key={kind} aria-hidden="true" title={kind} data-kind={kind} data-sent={enabled !== false ? locked.includes(kind) ? 'locked' : sends.includes(kind) ? '' : undefined : undefined} />)}
            <span className="share-state"><span>{enabled === null ? na : enabled ? 'On' : 'Off'}</span>
              {id === 'weather' ? <Toggle label="Weather" on={enabled === true} disabled={voting || enabled === null || !voters.length} onChange={next => void vote(next)} />
                : <Button variant="outline" aria-label={`Open ${name}`} onClick={() => open(id)}>Open</Button>}</span>
          </li>;
        })}</ul>
      </div>
      <div className="share-key" aria-hidden="true"><span><i data-sent="" />Sent</span><span><i data-sent="locked" />Sent encrypted</span><span><i />Not sent</span></div>
    </Plate>
    <Plate title="Never sent"><Marks label="Never sent" hidden off items={never} /></Plate>
    {error && <p className="operation-error" role="alert">{error}</p>}
    <div className="plate-keys"><Button ref={stop} variant="destructive" disabled={nothing || stopping} onClick={() => { setRefused(null); setAsking(true); }}>Stop all sharing</Button></div>
    <Question open={asking} title="Stop all sharing?" returnTo={() => stop.current?.disabled ? heading.current : stop.current} onCancel={() => setAsking(false)}
      goes={{ name: 'Stops', items: services.filter(s => s.enabled !== false).map(s => ways[s.id].ends) }} stays={{ name: 'Stays', items: ['Everything on this computer'] }}
      confirm="Stop all" busy={stopping} error={refused} onConfirm={() => void stopAll()} />
    <PublicProfile open={profileOpen} onClose={() => { setProfileOpen(false); void reload(); }} />
  </>;
}
