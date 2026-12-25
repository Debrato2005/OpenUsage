import { useCallback, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardRow } from '../contracts';
import { DetailLink, type Detail } from '../detail-panel';
import { KeyBoard, spelled } from '../machine/board';
import { compactCount } from '../overview-charts';
import { dollars } from '../usage-format';
import { FieldChart } from './chart';
import { displayScore, money } from './field';

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
export type Ink = (share: number) => string;

/** A place in lit keys. Without a place the keys draw two dashes. */
export function PlaceBoard({ place, ink, dim = false }: { place: string | null; ink: Ink; /** Nobody else sees this place. */ dim?: boolean }) {
  const make = useCallback((w: number, h: number) => spelled(place ?? '#--', ink, w, h, place === null ? .2 : dim ? .55 : 1), [place, ink, dim]);
  return <KeyBoard label={null} make={make} className="rank-place-board" />;
}

export function StandingSide({ placeText, place, ink, periodName, login, joined, unavailable, canJoin, pending, busy, crowd, people, percent, behind, targets, tokensNow, valueNow, scope, scopeRows, away, full, fieldBins, ownScore, own, tint, listed, shape, onPickField, onOpenMember, onOpenProfile, onJoin, openDetail }: {
  placeText: string | null; /** The place that the keys can draw, such as #9. */ place: string | null; ink: Ink;
  periodName: string; login: string | null; joined: boolean; unavailable: boolean; canJoin: boolean; pending: boolean; busy: boolean;
  crowd: bigint | null; people: bigint | null; percent: bigint | null; behind: LeaderboardRow | null; targets: LeaderboardRow[]; tokensNow: bigint | null; valueNow: bigint | null;
  scope: LeaderboardMetric; scopeRows: ReactNode; away: (row: LeaderboardRow | null) => bigint | null; full: (value: bigint | null) => string;
  fieldBins: LeaderboardFieldBin[] | null; ownScore: bigint | null; own: LeaderboardRow | null; tint: number | undefined; listed: LeaderboardRow[]; shape: 'board' | 'field';
  onPickField: (you: boolean, row: LeaderboardRow | null) => void; onOpenMember: () => void; onOpenProfile: () => void; onJoin: (kind: 'join' | 'join_private') => void; openDetail: (detail: Detail) => void;
}) {
  const ahead = percent === null ? null : `${percent / 10n}.${percent % 10n}%`, distance = away(behind);
  const fact = (id: string, name: string, value: string | null, details: ReactNode) => <div data-rank-strip={id}>
    <dt><bdi>{name}</bdi></dt>
    <dd data-empty={value === null || undefined}><DetailLink label={`${name} details`} details={<dl className="detail-rows">{details}</dl>}><span className="overview-strip-value">{value ?? na}</span></DetailLink></dd>
  </div>;
  return <aside className="rank-side" aria-label="Your standing and field" data-rank-side>
    <section className="rack">
      <h3>{canJoin ? 'Join Rank' : 'You'}</h3>
      <div className="rank-you" data-rank-strip="rank">
        <button type="button" aria-haspopup="dialog" aria-label={`Your place, ${placeText ?? na}`} onClick={() => openDetail({ label: 'Rank details', title: 'Rank', content: <dl className="detail-rows"><dt>Place</dt><dd>{placeText ?? na}</dd>{scopeRows}</dl> })}>
          <PlaceBoard place={place} ink={ink} dim={!joined} />
          <span className="overview-strip-value" data-own-rank-value data-drawn={place !== null || undefined}>{placeText ?? na}</span>
        </button>
      </div>
      <dl className="cells rank-facts">
        {fact('people', 'People', crowd === null ? null : compactCount(crowd), <><dt>People</dt><dd>{crowd === null ? na : exact.format(crowd)}</dd>{people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}<dt>Period</dt><dd>{periodName}</dd></>)}
        {fact('ahead', 'Ahead of', ahead, <><dt>Ahead of</dt><dd>{ahead === null ? na : `${ahead} of people`}</dd></>)}
        {fact('behind', behind ? `Over ${behind.login}` : 'Over the next', distance === null ? null : displayScore(distance, scope), <><dt>Person</dt><dd>{behind ? <bdi>{behind.login}</bdi> : na}</dd><dt>Distance</dt><dd>{full(distance)}</dd></>)}
        {fact('tokens', 'Tokens', tokensNow === null ? null : compactCount(tokensNow), <><dt>Exact value</dt><dd>{tokensNow === null ? na : exact.format(tokensNow)}</dd><dt>Source</dt><dd>{own ? 'Self-reported. The service cannot prove a total.' : 'Tokens on this device'}</dd></>)}
        {fact('value', 'Estimated value', valueNow === null ? null : dollars(valueNow), <><dt>Exact value</dt><dd>{valueNow === null ? na : `${money(String(valueNow))}, not money paid`}</dd><dt>Prices</dt><dd>Public API prices</dd></>)}
      </dl>
      {canJoin && <>
        <p>Sends daily token totals by tool and model.</p>
        <Button data-rank-join disabled={busy} onClick={() => onJoin('join')}>{pending ? 'Continue with GitHub' : 'Join with GitHub'}</Button>
      </>}
    </section>

    <section className="rack rank-pass" data-rank-strip="pass">
      <h3>To pass </h3>
      <button type="button" aria-haspopup="dialog" onClick={() => openDetail({ label: 'To pass details', title: 'To pass', content: <dl className="detail-rows">
        {targets.length === 0 ? <><dt>Person</dt><dd>{na}</dd></> : targets.flatMap(row => [<dt key={`${row.rank} name`}>#{row.rank} <bdi>{row.login}</bdi></dt>, <dd key={row.rank} data-rank-target={row.rank}>{full(away(row))}</dd>])}</dl> })}>
        {targets.length === 0 ? <span className="overview-strip-value">{place === '#1' && joined ? 'No one' : na}</span> : targets.map((row, i) => <span key={row.rank}><bdi>{row.login}</bdi><small>#{row.rank}</small><b className={i ? undefined : 'overview-strip-value'}>{displayScore(away(row), scope)}</b></span>)}
      </button>
    </section>

    {shape === 'board' && fieldBins && <section className="rack rank-everyone" aria-label="Everyone distribution">
      <h3>Everyone</h3>
      <FieldChart bins={fieldBins} metric={scope} mark={ownScore !== null && ownScore > 0n ? ownScore : null} joined={own !== null} tint={tint} listed={listed} onPick={onPickField} />
    </section>}

    {canJoin && !pending && <section className="rack">
      <h3>Leagues</h3>
      <p>Only members see the numbers.</p>
      <Button variant="outline" disabled={busy} onClick={() => onJoin('join_private')}>Join for Leagues only</Button>
    </section>}

    <section className="rack rank-keys" aria-label="Your membership">
      <div data-rank-strip="profile"><Button variant="outline" data-rank-member onClick={onOpenMember}>Membership</Button><span>{login ? <bdi>@{login}</bdi> : unavailable ? na : 'Not joined'}</span></div>
      {joined && <Button variant="outline" onClick={onOpenProfile}>Public profile</Button>}
    </section>
  </aside>;
}
