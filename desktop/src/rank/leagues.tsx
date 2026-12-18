import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { invoke, type LeagueArgs, type LeagueInvitation, type LeagueMember, type LeaguePreview, type LeagueReason, type LeagueStandings, type LeagueSummary, type LeaderboardView } from '../contracts';
import { failure } from '../leaderboard';
import { brief, displayScore, whole } from './field';
import { serial } from './queue';
import './leagues.css';

// Each reply is checked against its action before this cast.
// The worker waits out a running read or status check, so busy means an operation runs.
const ask = <T,>(args: LeagueArgs): Promise<T> => serial(async () => await invoke('league_request', args) as T);
const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const span = (start: string, end: string) => `${shortDay.format(new Date(`${start}T00:00:00Z`))} – ${shortDay.format(new Date(`${end}T00:00:00Z`))}`;
const reasons: readonly (readonly [LeagueReason, string])[] = [['implausible', 'Numbers look wrong'], ['alias', 'Offensive alias'], ['spam', 'Spam'], ['other', 'Something else']];
const fields: Record<string, string> = { totalTokens: 'Tokens', estimatedValueMicros: 'Estimated value', activeDays: 'Active days', tiles: 'One tile per active day' };
const WEEKS = 4;

/** Seven tiles, Monday first. A lit tile is a day with tokens. */
function Mosaic({ start, tiles, you }: { start: string; tiles: string[]; you: boolean }) {
  const lit = new Set(tiles);
  return <span className="league-mosaic" data-tiles={tiles.length} aria-label={`${tiles.length} of 7 days active`}>
    {Array.from({ length: 7 }, (_, n) => { const date = addDays(start, n); return <i key={date} data-on={lit.has(date) || undefined} data-you={you || undefined} title={date} />; })}
  </span>;
}

type Busy = string | null;

export function Leagues({ view, onJoin }: { view: LeaderboardView | null; onJoin: (kind: 'join' | 'join_private') => void }) {
  const joined = view?.configured === true && view.enrollment === 'joined';
  const [list, setList] = useState<LeagueSummary[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [weeksBack, setWeeksBack] = useState(0);
  const [table, setTable] = useState<LeagueStandings | null>(null);
  const [listed, setListed] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [loading, setLoading] = useState<Busy>(null);
  const [again, setAgain] = useState(0);
  const [mode, setMode] = useState<'none' | 'create' | 'code'>('none');
  const [name, setName] = useState(''), [alias, setAlias] = useState(''), [code, setCode] = useState('');
  const [preview, setPreview] = useState<LeaguePreview | null>(null);
  const [invitation, setInvitation] = useState<LeagueInvitation | null>(null);
  const [member, setMember] = useState<LeagueMember | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const memberDialog = useRef<HTMLDialogElement>(null), leaveDialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // One action at a time. Reads queue behind it and never block a button.
  async function run<T>(label: string, args: LeagueArgs, then: (value: T) => void) {
    if (busy) return;
    setBusy(label); setError(null);
    try { const value = await ask<T>(args); if (alive.current) then(value); }
    catch (cause) { if (alive.current) setError(failure(cause)); }
    finally { if (alive.current) setBusy(null); }
  }
  async function load<T>(label: string, args: LeagueArgs, then: (value: T) => void) {
    setLoading(label);
    try { const value = await ask<T>(args); if (alive.current) then(value); }
    catch (cause) { if (alive.current) setError(failure(cause)); }
    finally { if (alive.current) setLoading(now => now === label ? null : now); }
  }
  // My leagues and the public Rank choice, after joining.
  useEffect(() => {
    if (!joined) { setList(null); setTable(null); setListed(null); return; }
    void load<{ leagues: LeagueSummary[] }>('list', { action: 'list' }, value => {
      setList(value.leagues);
      setChosen(current => value.leagues.some(l => l.id === current) ? current : value.leagues[0]?.id ?? null);
      void ask<{ listed: boolean }>({ action: 'listing' }).then(v => { if (alive.current) setListed(v.listed); }, () => {});
    });
  }, [joined, again]);
  const current = list?.find(l => l.id === chosen) ?? null;
  const thisWeek = (() => { const now = new Date(); const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()); return new Date(midnight - ((now.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); })();
  const week = addDays(thisWeek, -7 * weeksBack);
  useEffect(() => {
    if (!joined || !chosen || loading === 'list') { setTable(null); return; }
    void load<LeagueStandings>('standings', { action: 'standings', league: chosen, ...(weeksBack ? { week } : {}) }, setTable);
  }, [joined, chosen, weeksBack, list]);

  const reset = () => { setMode('none'); setName(''); setAlias(''); setCode(''); setPreview(null); };
  const refresh = () => setAgain(n => n + 1);

  if (!view) return <div className="league-stage"><p className="overview-dim ledger-message" role="status">Loading…</p></div>;
  if (!view.configured || !['not_joined', 'pending', 'joined'].includes(view.enrollment)) {
    return <div className="league-stage"><p className="overview-dim ledger-message">Leagues not available</p></div>;
  }
  if (!joined) {
    return <div className="league-stage" data-leagues="signed-out">
      <div className="league-intro">
        <h3>Private leagues</h3>
        <p>Compare this week with friends you invite. Only members see the numbers.</p>
        <div className="league-actions">
          <Button onClick={() => onJoin('join_private')} disabled={view.busy} data-league-signin>Sign in for Leagues only</Button>
          <Button variant="outline" onClick={() => onJoin('join')} disabled={view.busy}>Join public Rank too</Button>
        </div>
      </div>
    </div>;
  }

  const organizer = current?.organizer === true;
  const ranked = table?.members.filter(m => m.rank !== null) ?? [];
  const top = ranked.reduce((max, m) => { const n = BigInt(m.totalTokens!); return n > max ? n : max; }, 0n);
  const share = (m: LeagueMember) => m.totalTokens === null || top === 0n ? 0 : Number(BigInt(m.totalTokens) * 1000n / top) / 10;
  const openMember = (m: LeagueMember) => { setMember(m); setNote(null); requestAnimationFrame(() => memberDialog.current?.showModal()); };
  const close = (dialog: HTMLDialogElement | null) => dialog?.close();

  return <div className="league-stage" data-leagues="joined" aria-busy={busy !== null || loading !== null}>
    <nav className="league-rail" aria-label="Your leagues">
      {list?.map(l => <button key={l.id} type="button" aria-pressed={l.id === chosen} onClick={() => { setChosen(l.id); setWeeksBack(0); setInvitation(null); }} data-league={l.id}>
        <b>{l.name}</b><small>{whole(l.members)} {l.members === '1' ? 'member' : 'members'}{l.organizer ? ' · Organizer' : ''}</small>
      </button>)}
      {list?.length === 0 && <p className="overview-dim">No leagues yet</p>}
      <div className="league-rail-tools">
        <Button variant="outline" className="rank-refresh" onClick={() => { reset(); setMode('create'); }} data-league-new>New league</Button>
        <Button variant="outline" className="rank-refresh" onClick={() => { reset(); setMode('code'); }} data-league-code>Join with a code</Button>
      </div>
      {listed !== null && <label className="league-listing"><input type="checkbox" checked={listed} disabled={busy !== null} onChange={event => void run<{ listed: boolean }>('listing', { action: 'setListing', listed: event.target.checked }, v => setListed(v.listed))} data-league-listed />Show me on public Rank</label>}
    </nav>

    <div className="league-main">
      {error && <p className="operation-error ledger-message" role="alert">{error}</p>}

      {mode === 'create' && <form className="league-form" data-league-create onSubmit={event => { event.preventDefault(); void run<{ league: { id: string } }>('create', { action: 'create', name: name.trim(), alias: alias.trim() }, value => { reset(); setChosen(value.league.id); refresh(); }); }}>
        <h3>New league</h3>
        <label>League name<Input nativeInput data-league-name-input value={name} maxLength={40} onChange={event => setName(event.target.value)} required /></label>
        <label>Your alias in it<Input nativeInput data-league-alias-input value={alias} maxLength={24} onChange={event => setAlias(event.target.value)} required /></label>
        <div className="league-actions"><Button type="submit" disabled={busy !== null || !name.trim() || !alias.trim()}>Create</Button><Button type="button" variant="ghost" onClick={reset}>Cancel</Button></div>
      </form>}

      {mode === 'code' && !preview && <form className="league-form" data-league-join onSubmit={event => { event.preventDefault(); void run<LeaguePreview>('preview', { action: 'preview', code: code.trim() }, setPreview); }}>
        <h3>Join with a code</h3>
        <label>Invitation code<Input nativeInput data-league-code-input value={code} maxLength={40} spellCheck={false} autoComplete="off" onChange={event => setCode(event.target.value)} required /></label>
        <div className="league-actions"><Button type="submit" disabled={busy !== null || !/^[0-9a-f]{32}$/.test(code.trim())}>Review</Button><Button type="button" variant="ghost" onClick={reset}>Cancel</Button></div>
      </form>}

      {mode === 'code' && preview && <form className="league-form league-preview" data-league-preview onSubmit={event => { event.preventDefault(); void run<{ league: { id: string } }>('accept', { action: 'accept', code: code.trim(), alias: alias.trim() }, value => { reset(); setChosen(value.league.id); refresh(); }); }}>
        <h3>{preview.league.name}</h3>
        <dl className="detail-rows">
          <dt>Members</dt><dd>{preview.roster.join(', ')}</dd>
          <dt>They will see</dt><dd>{preview.shared.map(f => fields[f] ?? f).join(', ')}</dd>
          <dt>Week</dt><dd>{span(preview.week.start, preview.week.end)}, UTC</dd>
          <dt>They never see</dt><dd>Your GitHub login, prompts, code, paths and projects</dd>
        </dl>
        {preview.full ? <p className="operation-error">This league is full.</p> : <label>Your alias in it<Input nativeInput data-league-alias-input value={alias} maxLength={24} onChange={event => setAlias(event.target.value)} required /></label>}
        <div className="league-actions">
          <Button type="submit" disabled={busy !== null || preview.full || !alias.trim()}>Join league</Button>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void run<{ declined: true }>('decline', { action: 'decline', code: code.trim() }, () => reset())}>Decline</Button>
          <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>
        </div>
      </form>}

      {mode === 'none' && current && <>
        <header className="league-head">
          <div><h3 data-league-name>{current.name}</h3><small>You are <bdi>{current.alias}</bdi> · Self-reported</small></div>
          <div className="league-week" role="group" aria-label="Week">
            <button type="button" className="league-step" disabled={weeksBack >= WEEKS - 1 || busy !== null} onClick={() => setWeeksBack(n => n + 1)} aria-label="Previous week">‹</button>
            <span data-league-week>{weeksBack === 0 ? 'This week' : span(week, addDays(week, 6))}</span>
            <button type="button" className="league-step" disabled={weeksBack === 0 || busy !== null} onClick={() => setWeeksBack(n => n - 1)} aria-label="Next week">›</button>
          </div>
          <div className="league-actions">
            {organizer && <Button variant="outline" className="rank-refresh" disabled={busy !== null} onClick={() => void run<LeagueInvitation>('invite', { action: 'invite', league: current.id }, setInvitation)} data-league-invite>Invite</Button>}
            <Button variant="ghost" className="rank-refresh" disabled={busy !== null} onClick={refresh} data-league-refresh>Refresh</Button>
            <Button variant="ghost" className="rank-refresh" disabled={busy !== null} onClick={() => leaveDialog.current?.showModal()}>Leave</Button>
          </div>
        </header>
        {invitation && <div className="league-invite" data-league-invitation>
          <span>Share this code. It works once and expires in 24 hours.</span>
          <code data-league-invite-code>{invitation.code}</code>
          <Button variant="outline" className="rank-refresh" onClick={() => void navigator.clipboard?.writeText(invitation.code).catch(() => {})}>Copy</Button>
        </div>}
        <div className="league-table-head" aria-hidden="true"><span>#</span><span>Member</span><span>Mon – Sun</span><span>Tokens</span><span>Est. value</span><span>Active days</span></div>
        <ol className="league-table" aria-label="League standings" data-league-standings>
          {table?.members.map((m, i) => <li key={m.alias} data-league-row={m.rank ?? '-'} data-you={m.you || undefined} style={{ '--i': i, '--share': `${share(m)}%` } as CSSProperties}>
            <button type="button" aria-haspopup="dialog" onClick={() => openMember(m)}>
              <span className="rank-place">{m.rank === null ? '–' : m.rank}</span>
              <span className="league-person"><bdi>{m.alias}</bdi>{m.you && <small>You</small>}{m.organizer && <small>Organizer</small>}</span>
              <Mosaic start={table.week.start} tiles={m.tiles} you={m.you} />
              <span className="rank-metric-col" data-primary>{m.totalTokens === null ? '–' : brief(BigInt(m.totalTokens), 'tokens')}</span>
              <span className="rank-metric-col">{m.estimatedValueMicros === null ? '–' : displayScore(BigInt(m.estimatedValueMicros), 'value')}</span>
              <span>{whole(m.activeDays)}</span>
            </button>
          </li>)}
        </ol>
        {table && ranked.length === 0 && <p className="overview-dim ledger-message" role="status">No uploads this week</p>}
        {!table && loading === 'standings' && <p className="overview-dim ledger-message" role="status">Loading…</p>}
      </>}
    </div>

    <dialog className="leaderboard-dialog noir-dialog" ref={memberDialog} aria-label="Member" onClick={event => { if (event.target === event.currentTarget) close(event.currentTarget); }}>
      {member && current && <>
        <div className="noir-dialog-head"><h3><bdi>{member.alias}</bdi></h3></div>
        <div className="noir-dialog-section">
          <dl className="detail-rows">
            <dt>Rank</dt><dd>{member.rank ?? 'No uploads this week'}</dd>
            <dt>Tokens</dt><dd>{member.totalTokens === null ? 'Not available' : whole(member.totalTokens)}</dd>
            <dt>Estimated value</dt><dd>{member.estimatedValueMicros === null ? 'Not available' : displayScore(BigInt(member.estimatedValueMicros), 'value')}</dd>
            <dt>Active days</dt><dd>{whole(member.activeDays)}</dd>
          </dl>
          {note && <p role="status">{note}</p>}
        </div>
        <div className="noir-dialog-foot"><div className="profile-actions league-member-actions">
          {!member.you && <>
            {reasons.map(([reason, label]) => <Button key={reason} variant="ghost" disabled={busy !== null} onClick={() => void run('report', { action: 'report', league: current.id, alias: member.alias, reason }, () => setNote('Report sent. Maintainers review reports.'))}>Report: {label}</Button>)}
            <Button variant="outline" disabled={busy !== null} onClick={() => void run('block', { action: 'block', league: current.id, alias: member.alias }, () => { close(memberDialog.current); refresh(); })}>Block</Button>
            {organizer && <Button variant="destructive-outline" disabled={busy !== null} onClick={() => void run('remove', { action: 'remove', league: current.id, alias: member.alias }, () => { close(memberDialog.current); refresh(); })} data-league-remove>Remove from league</Button>}
          </>}
          <Button variant="ghost" onClick={() => close(memberDialog.current)}>Close</Button>
        </div></div>
      </>}
    </dialog>
    <dialog className="leaderboard-dialog noir-dialog" ref={leaveDialog} role="alertdialog" aria-label="Leave league">
      <div className="noir-dialog-head"><h3>Leave {current?.name}</h3></div>
      <div className="noir-dialog-section"><p>Members stop seeing your numbers at once. Your public Rank choice stays as it is.</p></div>
      <div className="noir-dialog-foot"><div className="profile-actions">
        <Button variant="outline" onClick={() => close(leaveDialog.current)}>Cancel</Button>
        <Button variant="destructive" disabled={busy !== null || !current} onClick={() => current && void run('leave', { action: 'leave', league: current.id }, () => { close(leaveDialog.current); setChosen(null); refresh(); })} data-league-leave>Leave</Button>
      </div></div>
    </dialog>
  </div>;
}
