import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Question } from '../components/question';
import { Frame, Lcd, Line, Stepper, Toggle } from '../machine/parts';
import { invoke, type LeagueArgs, type LeagueInvitation, type LeagueMember, type LeaguePreview, type LeagueReason, type LeagueStandings, type LeagueSummary, type LeaderboardView } from '../contracts';
import { failure } from '../leaderboard';
import { Face, KeyRun, brief, displayScore, keysOf, nice, scaleText, whole } from './field';
import { PlaceBoard } from './standing';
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
/** The Monday that starts the current UTC week. */
const mondayOf = (now: number) => { const day = Math.floor(now / DAY) * DAY; return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY; };
const leagueInk = () => '2:0';

/** Seven tiles, Monday first. A lit tile is a day with tokens. */
function Mosaic({ start, tiles, you }: { start: string; tiles: string[]; you: boolean }) {
  const lit = new Set(tiles);
  return <span className="league-mosaic" data-tiles={tiles.length} aria-label={`${tiles.length} of 7 days active`}>
    {Array.from({ length: 7 }, (_, n) => { const date = addDays(start, n); return <i key={date} data-on={lit.has(date) || undefined} data-you={you || undefined} title={date} />; })}
  </span>;
}

type Busy = string | null;
/** The last answer about one league in one week. A failed read of the same week keeps the table that it had. */
type Read = { key: string; table: LeagueStandings | null; error: string | null };
/** A failed action and where it belongs: the id of a league, the open form, or every league. */
type Problem = { at: string; text: string };
const FORM = 'form', ALL = 'all';

export function Leagues({ view, onJoin }: { view: LeaderboardView | null; onJoin: (kind: 'join' | 'join_private') => void }) {
  const joined = view?.configured === true && view.enrollment === 'joined';
  const [list, setList] = useState<LeagueSummary[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [weeksBack, setWeeksBack] = useState(0);
  const [read, setRead] = useState<Read | null>(null);
  const [listed, setListed] = useState<boolean | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [listing, setListing] = useState(false);
  const [, turnWeek] = useState(0), [late, setLate] = useState(0);
  const [again, setAgain] = useState(0);
  const [mode, setMode] = useState<'none' | 'create' | 'code'>('none');
  const [name, setName] = useState(''), [alias, setAlias] = useState(''), [code, setCode] = useState('');
  const [preview, setPreview] = useState<(LeaguePreview & { code: string }) | null>(null);
  const [invited, setInvited] = useState<(LeagueInvitation & { league: string }) | null>(null);
  const [picked, setPicked] = useState<{ league: string; alias: string; you: boolean } | null>(null);
  const [reported, setReported] = useState<typeof picked>(null);
  const memberDialog = useRef<HTMLDialogElement>(null), leaveButton = useRef<HTMLButtonElement>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const alive = useRef(true), form = useRef(0), shown = useRef(picked), head = useRef<HTMLSpanElement>(null), [room, setRoom] = useState(280);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // One action at a time. Reads queue behind it and never block a button.
  async function run<T>(label: string, args: LeagueArgs, at: string, then: (value: T, open: boolean) => void) {
    if (busy) return;
    const opened = form.current;
    setBusy(label); setError(null);
    try { const value = await ask<T>(args); if (alive.current) then(value, opened === form.current); }
    catch (cause) { if (alive.current && (at !== FORM || opened === form.current)) setError({ at, text: failure(cause) }); }
    finally { if (alive.current) setBusy(null); }
  }
  // My leagues and the public Rank choice, after joining.
  useEffect(() => {
    if (!joined) { setList(null); setRead(null); setListed(null); return; }
    let current = true;
    setListing(true);
    void ask<{ leagues: LeagueSummary[] }>({ action: 'list' }).then(value => {
      if (!current) return;
      setList(value.leagues);
      setChosen(chosen => value.leagues.some(l => l.id === chosen) ? chosen : value.leagues[0]?.id ?? null);
      void ask<{ listed: boolean }>({ action: 'listing' }).then(v => { if (current) setListed(v.listed); }, () => {});
    }, cause => { if (current) setError({ at: ALL, text: failure(cause) }); }).finally(() => { if (current) setListing(false); });
    return () => { current = false; };
  }, [joined, again]);
  const current = list?.find(l => l.id === chosen) ?? null;
  const monday = mondayOf(Date.now()), week = new Date(monday - 7 * weeksBack * DAY).toISOString().slice(0, 10);
  useEffect(() => {
    if (!joined) return;
    const timer = window.setTimeout(() => turnWeek(n => n + 1), monday + 7 * DAY - Date.now() + 1000);
    return () => window.clearTimeout(timer);
  }, [joined, monday]);
  // Numbers show only under the league and the week that they answer.
  const key = `${chosen}:${week}`, own = read?.key === key ? read : null, table = own?.table ?? null, waiting = joined && chosen !== null && !own;
  useEffect(() => {
    if (!joined || !chosen) return;
    let current = true;
    const answer = (next: Omit<Read, 'key'>) => { if (current) setRead(last => ({ key, error: next.error, table: next.table ?? (last?.key === key ? last.table : null) })); };
    void ask<LeagueStandings>({ action: 'standings', league: chosen, ...(weeksBack ? { week } : {}) }).then(table => answer({ table, error: null }), cause => answer({ table: null, error: failure(cause) }));
    return () => { current = false; };
  }, [joined, key, list, late]);
  // Just after midnight the service can still be in the old week, so this week is asked for again.
  useEffect(() => {
    if (weeksBack || !table || table.week.start >= week) return;
    const timer = window.setTimeout(() => setLate(n => n + 1), 60_000);
    return () => window.clearTimeout(timer);
  }, [read, week, weeksBack]);

  useLayoutEffect(() => { const node = head.current; if (!node) return; const watch = new ResizeObserver(() => setRoom(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, [joined]);

  /** A form that was closed or got another code takes no answer to what it asked before. */
  const abandon = () => { form.current += 1; setError(last => last?.at === FORM ? null : last); };
  const reset = () => { abandon(); setMode('none'); setName(''); setAlias(''); setCode(''); setPreview(null); };
  const refresh = () => { setError(null); setAgain(n => n + 1); };

  if (!view) return <div className="league-stage"><p className="overview-dim ledger-message" role="status">Loading…</p></div>;
  if (!view.configured || !['not_joined', 'pending', 'joined'].includes(view.enrollment)) {
    return <div className="league-stage"><p className="overview-dim ledger-message">Leagues not available</p></div>;
  }
  if (!joined) {
    return <div className="league-stage" data-leagues="signed-out">
      <div className="league-intro rack">
        <h3>Private leagues</h3>
        <p>Only members see the numbers.</p>
        <div className="league-actions">
          <Button onClick={() => onJoin('join_private')} disabled={view.busy} data-league-signin>Sign in for Leagues only</Button>
          <Button variant="outline" onClick={() => onJoin('join')} disabled={view.busy}>Join public Rank too</Button>
        </div>
      </div>
    </div>;
  }

  const organizer = current?.organizer === true;
  const ranked = table?.members.filter(m => m.rank !== null) ?? [], you = table?.members.find(m => m.you) ?? null;
  const top = ranked.reduce((max, m) => { const n = BigInt(m.totalTokens!); return n > max ? n : max; }, 0n);
  const columns = Math.max(4, Math.floor(room / 14)), one = nice((top + BigInt(columns * 2) - 1n) / BigInt(columns * 2));
  const rival = you?.rank && you.rank !== '1' ? ranked.filter(m => Number(m.rank) < Number(you.rank)).at(-1) ?? null : null;
  const gap = you?.totalTokens && rival?.totalTokens ? BigInt(rival.totalTokens) - BigInt(you.totalTokens) : null, invitation = invited?.league === chosen ? invited : null, problems = new Set([error && [chosen, FORM, ALL].includes(error.at) ? error.text : null, own?.error].filter(text => text != null));
  // The dialog reads its member from the table, so its numbers are always of the week on the page.
  const member = picked?.league === chosen && table?.members.find(m => m.alias === picked!.alias) || null, unread = waiting ? 'Loading…' : 'Not available';
  const pick = (next: typeof picked) => { shown.current = next; setPicked(next); setReported(null); };
  const openMember = (m: LeagueMember) => { pick({ league: chosen!, alias: m.alias, you: m.you }); requestAnimationFrame(() => memberDialog.current?.showModal()); };
  const close = (dialog: HTMLDialogElement | null) => dialog?.close();
  const gone = (who: typeof picked) => { if (shown.current === who) close(memberDialog.current); refresh(); };
  // The numbers carry the week that the service answered for, which can differ from this clock.
  const start = table?.week.start ?? week, weekText = span(start, addDays(start, 6));

  return <div className="league-stage" data-leagues="joined" aria-busy={busy !== null || listing || waiting}>
    <div className="league-main"><Frame rim={current && table && <>
      <span className="rim-name">{top > 0n && <><i className="unit-key" aria-hidden="true" />One key, {scaleText(one, 'tokens')} tokens</>}</span>
      <span className="rim-name">{weekText}, UTC</span>
    </>}>
      <div className="league-table-head" aria-hidden="true"><span>#</span><span>Member</span><span className="league-days">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, i) => <i key={i}>{letter}</i>)}</span><span ref={head} /><span>Tokens</span><span>Est. value</span></div>
      <div className="rank-scroll">
        {(leaving === null || leaving !== chosen) && [...problems].map(text => <p key={text} className="operation-error ledger-message" role="alert">{text}</p>)}
        <ol className="league-table" aria-label="League standings" data-league-standings>
          {current && table?.members.map((m, i) => <li key={m.alias} data-league-row={m.rank ?? '-'} data-you={m.you || undefined} data-top={m.rank !== null && Number(m.rank) <= 3 || undefined} style={{ '--i': i } as CSSProperties}>
            <button type="button" aria-haspopup="dialog" onClick={() => openMember(m)}>
              <span className="rank-place">{m.rank === null ? '–' : m.rank}</span>
              <span className="rank-person"><Face login={m.alias} /><span><bdi>{m.alias}</bdi>{(m.you || m.organizer) && <small>{[m.you && 'You', m.organizer && 'Organizer'].filter(Boolean).join(', ')}</small>}</span></span>
              <Mosaic start={table.week.start} tiles={m.tiles} you={m.you} />
              <span className="rank-barcell">{m.totalTokens !== null && <KeyRun n={keysOf(BigInt(m.totalTokens), one)} />}</span>
              <span className="rank-metric-col" data-primary>{m.totalTokens === null ? '–' : brief(BigInt(m.totalTokens), 'tokens')}</span>
              <span className="rank-metric-col">{m.estimatedValueMicros === null ? '–' : displayScore(BigInt(m.estimatedValueMicros), 'value')}</span>
            </button>
          </li>)}
        </ol>
        {list?.length === 0 && <p className="overview-dim ledger-message">No leagues yet</p>}
        {current && table && ranked.length === 0 && <p className="overview-dim ledger-message" role="status">No uploads this week</p>}
        {!table && (waiting || listing) && <p className="overview-dim ledger-message" role="status">Loading…</p>}
      </div>
    </Frame></div>

    <aside className="rank-side" aria-label="Leagues">
      <nav className="league-rail rack" aria-label="Your leagues">
        <h3>Your leagues</h3>
        {list?.map(l => <button key={l.id} type="button" aria-pressed={l.id === chosen} onClick={() => { setChosen(l.id); setWeeksBack(0); }} data-league={l.id}>
          <b><bdi>{l.name}</bdi></b><small>{whole(l.members)} {l.members === '1' ? 'member' : 'members'}</small>
        </button>)}
        <div className="league-actions">
          <Button variant="outline" onClick={() => { reset(); setMode('create'); }} data-league-new>New league</Button>
          <Button variant="outline" onClick={() => { reset(); setMode('code'); }} data-league-code>Join with a code</Button>
        </div>
      </nav>
      {mode === 'create' && <form className="league-form rack" data-league-create onSubmit={event => { event.preventDefault(); void run<{ league: { id: string } }>('create', { action: 'create', name: name.trim(), alias: alias.trim() }, FORM, (value, open) => { if (open) { reset(); setChosen(value.league.id); } refresh(); }); }}>
        <h3>New league</h3>
        <label>League name<Input nativeInput data-league-name-input value={name} maxLength={40} onChange={event => setName(event.target.value)} required /></label>
        <label>Your alias in it<Input nativeInput data-league-alias-input value={alias} maxLength={24} onChange={event => setAlias(event.target.value)} required /></label>
        <div className="league-actions"><Button type="submit" disabled={busy !== null || !name.trim() || !alias.trim()}>Create</Button><Button type="button" variant="outline" onClick={reset}>Cancel</Button></div>
      </form>}
      {mode === 'code' && !preview && <form className="league-form rack" data-league-join onSubmit={event => { event.preventDefault(); const own = code.trim(); void run<LeaguePreview>('preview', { action: 'preview', code: own }, FORM, (value, open) => { if (open) setPreview({ ...value, code: own }); }); }}>
        <h3>Join with a code</h3>
        <label>Invitation code<Input nativeInput data-league-code-input value={code} maxLength={40} spellCheck={false} autoComplete="off" onChange={event => { abandon(); setCode(event.target.value); }} required /></label>
        <div className="league-actions"><Button type="submit" disabled={busy !== null || !/^[0-9a-f]{32}$/.test(code.trim())}>Review</Button><Button type="button" variant="outline" onClick={reset}>Cancel</Button></div>
      </form>}
      {mode === 'code' && preview && <form className="league-form rack" data-league-preview onSubmit={event => { event.preventDefault(); void run<{ league: { id: string } }>('accept', { action: 'accept', code: preview.code, alias: alias.trim() }, FORM, (value, open) => { if (open) { reset(); setChosen(value.league.id); } refresh(); }); }}>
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
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void run<{ declined: true }>('decline', { action: 'decline', code: preview.code }, FORM, (_, open) => { if (open) reset(); })}>Decline</Button>
          <Button type="button" variant="outline" onClick={reset}>Cancel</Button>
        </div>
      </form>}
      {mode === 'none' && current && <section className="rack" aria-label="This league">
        <header className="league-head"><h3 data-league-name>{current.name}</h3><small><bdi>{current.alias}</bdi>{organizer && ', Organizer'}</small></header>
        <PlaceBoard place={you?.rank ? `#${you.rank}` : null} ink={leagueInk} />
        {rival && gap !== null && <p>{gap === 0n ? 'Tied with' : `${brief(gap, 'tokens')} behind`} <bdi>{rival.alias}</bdi></p>}
        <Stepper label="Week" text={<span data-league-week>{weeksBack === 0 && start === week ? 'This week' : weekText}</span>} back={['Previous week', weeksBack < WEEKS - 1 && busy === null]} on={['Next week', weeksBack > 0 && busy === null]} onStep={by => setWeeksBack(n => n - by)} />
        {invitation && <div className="league-invite" data-league-invitation>
          <Lcd><code data-league-invite-code>{invitation.code}</code></Lcd>
          <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(invitation.code).catch(() => {})}>Copy</Button>
          <small>Works once, for 24 hours</small>
        </div>}
        <div className="league-actions">
          {organizer && <Button variant="outline" disabled={busy !== null} onClick={() => void run<LeagueInvitation>('invite', { action: 'invite', league: current.id }, current.id, value => setInvited({ ...value, league: current.id }))} data-league-invite>Invite</Button>}
          <Button variant="outline" disabled={busy !== null} onClick={refresh} data-league-refresh>Refresh</Button>
          <Button variant="destructive" disabled={busy !== null} ref={leaveButton} onClick={() => { setError(null); setLeaving(current.id); }}>Leave</Button>
        </div>
      </section>}
      {listed !== null && <section className="rack" aria-label="Public Rank"><Line name="Show me on public Rank"><Toggle label="Show me on public Rank" on={listed} disabled={busy !== null} data-league-listed="" onChange={next => void run<{ listed: boolean }>('listing', { action: 'setListing', listed: next }, ALL, v => setListed(v.listed))} /></Line></section>}
    </aside>

    <dialog className="leaderboard-dialog app-dialog" ref={memberDialog} aria-label="Member" onClick={event => { if (event.target === event.currentTarget) close(event.currentTarget); }}>
      {picked && <>
        <div className="app-dialog-head"><h3><bdi>{picked.alias}</bdi></h3></div>
        <div className="app-dialog-section">
          <dl className="detail-rows">
            <dt>Rank</dt><dd>{!member ? unread : member.rank ?? 'No uploads this week'}</dd>
            <dt>Tokens</dt><dd>{!member ? unread : member.totalTokens === null ? 'Not available' : whole(member.totalTokens)}</dd>
            <dt>Estimated value</dt><dd>{!member ? unread : member.estimatedValueMicros === null ? 'Not available' : displayScore(BigInt(member.estimatedValueMicros), 'value')}</dd>
            <dt>Active days</dt><dd>{!member ? unread : whole(member.activeDays)}</dd>
          </dl>
          {reported === picked && <p role="status">Report sent. Maintainers review reports.</p>}
        </div>
        <div className="app-dialog-foot"><div className="profile-actions league-member-actions">
          {!picked.you && <>
            {reasons.map(([reason, label]) => <Button key={reason} variant="ghost" disabled={busy !== null} onClick={() => void run('report', { action: 'report', league: picked.league, alias: picked.alias, reason }, picked.league, () => setReported(picked))}>Report: {label}</Button>)}
            <Button variant="outline" disabled={busy !== null} onClick={() => void run('block', { action: 'block', league: picked.league, alias: picked.alias }, picked.league, () => gone(picked))}>Block</Button>
            {organizer && <Button variant="destructive-outline" disabled={busy !== null} onClick={() => void run('remove', { action: 'remove', league: picked.league, alias: picked.alias }, picked.league, () => gone(picked))} data-league-remove>Remove from league</Button>}
          </>}
          <Button variant="ghost" onClick={() => close(memberDialog.current)}>Close</Button>
        </div></div>
      </>}
    </dialog>
    <Question open={!!current && leaving === chosen} title={`Leave ${current?.name ?? 'league'}?`} returnTo={() => leaveButton.current} onCancel={() => setLeaving(null)}
      goes={{ name: 'Stops', items: ['Members seeing your numbers'] }} stays={{ name: 'Kept', items: ['Your public Rank choice', 'Your other leagues'] }}
      confirm="Leave league" busy={busy !== null} error={error?.at === leaving ? error?.text ?? null : null} hooks={{ confirm: { 'data-league-leave': '' } }}
      onConfirm={() => { const id = leaving; if (id) void run('leave', { action: 'leave', league: id }, id, () => { setLeaving(last => last === id ? null : last); setChosen(last => last === id ? null : last); refresh(); }); }} />
  </div>;
}
