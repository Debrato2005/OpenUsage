import type { ReactNode } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardRow } from '../contracts';
import { Roll } from '../stage/roll';
import { compactCount } from '../overview-charts';
import { dollars } from '../local-usage';
import { FieldChart } from './chart';
import { brief } from './field';

type Detail = { title: ReactNode; label: string; content: ReactNode };

const exact = new Intl.NumberFormat('en-US');
const na = 'Not available';
type OpenDetail = (detail: Detail) => void;

export function StandingSide({
  placeText,
  periodName,
  profile,
  joined,
  unavailable,
  canJoin,
  busy,
  crowd,
  people,
  percent,
  next,
  behind,
  targets,
  tokensNow,
  valueNow,
  scope,
  scopeRows,
  away,
  full,
  fieldBins,
  ownScore,
  own,
  tint,
  listed,
  shape,
  onPickField,
  onOpenMember,
  onJoin,
  openDetail,
}: {
  placeText: string | null;
  periodName: string;
  profile: string;
  joined: boolean;
  unavailable: boolean;
  canJoin: boolean | undefined;
  busy: boolean;
  crowd: bigint | null;
  people: bigint | null;
  percent: bigint | null;
  next: LeaderboardRow | null;
  behind: LeaderboardRow | null;
  targets: LeaderboardRow[];
  tokensNow: bigint | null;
  valueNow: bigint | null;
  scope: LeaderboardMetric;
  scopeRows: ReactNode;
  away: (row: LeaderboardRow | null) => bigint | null;
  full: (v: bigint | null) => string;
  fieldBins: LeaderboardFieldBin[] | null;
  ownScore: bigint | null;
  own: LeaderboardRow | null;
  tint: number | undefined;
  listed: LeaderboardRow[];
  shape: 'board' | 'field';
  onPickField: (you: boolean, row: LeaderboardRow | null) => void;
  onOpenMember: () => void;
  onJoin: () => void;
  openDetail: OpenDetail;
}) {
  const show = (text: string | null): ReactNode => text === null ? <bdi>{na}</bdi> : text;
  const gap = (row: LeaderboardRow | null) => row === null ? null : brief(away(row), scope) === na ? null : brief(away(row), scope);
  const stat = (id: string, name: string, shown: ReactNode, context: ReactNode, details: ReactNode, isOwn?: boolean) => (
    <div className="overview-strip-cell rank-stat-cell" data-rank-strip={id}>
      <button type="button" aria-haspopup="dialog" onClick={() => openDetail({ label: `${name} details`, title: name, content: <dl className="detail-rows">{details}</dl> })}>
        <span className="overview-strip-name"><span className="overview-strip-title">{name}</span></span>
        <span className="overview-strip-value" data-own-rank-value={isOwn || undefined}>{shown}</span>
        {context && <span className="overview-strip-context">{context}</span>}
      </button>
    </div>
  );
  const passValue = next ? brief(away(next), scope) === na ? null : brief(away(next), scope) : null;

  return <aside className="rank-side" aria-label="Your standing and field" data-rank-side>
    <div className="rank-hero-card">
      {stat('rank', 'Rank', placeText === null ? <bdi>{na}</bdi> : /\d/.test(placeText) ? <Roll text={placeText} /> : <bdi>{placeText}</bdi>,
        placeText ? `${periodName} · ${joined ? profile : 'Not joined'}` : null,
        <><dt>Place</dt><dd>{placeText ?? na}</dd>{scopeRows}</>, true)}
      {stat('pass', next ? `To pass ${next.login}` : 'To pass', show(passValue), next ? 'the next person' : null,
        <>{targets.length === 0 ? <><dt>Person</dt><dd>{na}</dd></> : targets.map(row => <span className="detail-row-pair" key={row.rank}><dt>#{row.rank} <bdi>{row.login}</bdi></dt><dd data-rank-target={row.rank}>{full(away(row))}</dd></span>)}</>)}
    </div>

    <div className="rank-stat-grid" role="group" aria-label="Summary">
      {stat('tokens', 'Tokens', show(tokensNow === null ? null : compactCount(tokensNow)), tokensNow !== null && periodName,
        <><dt>Exact value</dt><dd>{tokensNow === null ? na : exact.format(tokensNow)}</dd><dt>Source</dt><dd>{own ? 'Self-reported. The service cannot prove a total.' : 'Tokens on this device'}</dd></>)}
      {stat('value', 'Estimated value', show(valueNow === null ? null : dollars(valueNow)), valueNow !== null && 'At public API prices',
        <><dt>Exact value</dt><dd>{valueNow === null ? na : `${dollars(valueNow)}, not money paid`}</dd></>)}
      {stat('ahead', 'Ahead of', show(percent === null ? null : `${percent / 10n}.${percent % 10n}%`), percent !== null && 'of people',
        <><dt>Ahead of</dt><dd>{percent === null ? na : `${percent / 10n}.${percent % 10n}% of people`}</dd></>)}
      {stat('people', 'People', show(crowd === null ? null : compactCount(crowd)), crowd !== null && periodName,
        <><dt>People</dt><dd>{crowd === null ? na : exact.format(crowd)}</dd>{people !== null && <><dt>Participants</dt><dd>{exact.format(people)}</dd></>}</>)}
      {stat('behind', behind ? `Ahead of ${behind.login}` : 'Ahead of next', show(gap(behind)), behind && 'the person behind',
        <><dt>Person</dt><dd>{behind ? <bdi>{behind.login}</bdi> : na}</dd><dt>Distance</dt><dd>{behind ? full(away(behind)) : na}</dd></>)}
      <div className="overview-strip-cell rank-stat-cell" data-rank-strip="profile">
        <button type="button" aria-haspopup="dialog" onClick={onOpenMember}>
          <span className="overview-strip-name"><span className="overview-strip-title">Public profile</span></span>
          <span className="overview-strip-value rank-profile-handle">{profile}</span>
          <span className="overview-strip-context">{joined ? 'Self-reported · Manage' : unavailable ? 'Unavailable' : 'Only you see it · Join'}</span>
        </button>
      </div>
    </div>

    {shape === 'board' && fieldBins && <section className="rank-side-field" aria-label="Everyone distribution">
      <div className="rank-side-field-head">
        <h3>Everyone</h3>
        <span>Click any bar to jump</span>
      </div>
      <FieldChart bins={fieldBins} metric={scope} mark={ownScore !== null && ownScore > 0n ? ownScore : null} joined={own !== null} tint={tint} listed={listed} onPick={onPickField} />
    </section>}

    {canJoin && <div className="rank-side-cta">
      <button type="button" className="rank-cta-btn" disabled={busy} onClick={onJoin}>Join leaderboard with GitHub</button>
      <p>Tokens and $ value only · Never prompts, code, or paths</p>
    </div>}
  </aside>;
}
