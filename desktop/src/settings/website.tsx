import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Question } from '../components/question';
import { invoke, privateSyncIssues, type PrivateSyncIssue, type PrivateSyncSharing, type PrivateSyncView } from '../contracts';
import { Lcd, Line, Plate } from '../machine/parts';
import { replyOrder } from '../reply-order';
import type { TileState } from './board';
import './website.css';

const messages: Record<PrivateSyncIssue, string> = {
  unavailable: 'Website sync is unavailable.',
  invalid_arguments: 'That request was not valid.',
  workspace_locked: 'Unlock the workspace first.',
  busy: 'Another website action is running. Try again.',
  stopped: 'Sign-in stopped.',
  unconfigured: 'This build has no website configured.',
  unsupported: 'Not supported on this system.',
  not_linked: 'This desktop is not linked.',
  already_linked: 'This desktop is already linked.',
  authorization_denied: 'GitHub sign-in was denied.',
  authorization_expired: 'The GitHub code expired. Start again.',
  not_authorized: 'The website no longer accepts this desktop. Unlink and link again.',
  rate_limited: 'Too many requests. Sync will retry.',
  too_many_desktops: 'This GitHub account already has five linked desktops.',
  remote_unavailable: 'The website could not be reached. Sync will retry.',
  remote_refused: 'The website refused the request.',
  save_failed: 'The link could not be saved.',
  too_large: 'Your history is too large to send.',
  invalid_data: 'Saved readings could not be prepared.',
};
const failure = (value: unknown) => typeof value === 'string' && (privateSyncIssues as readonly string[]).includes(value)
  ? messages[value as PrivateSyncIssue] : 'Website sync is unavailable.';
const time = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const accountFields = 'Quota used and reset times, reset credits, daily tokens and streaks, plan price and dates';
const toolFields = 'Daily tokens by model and kind, estimated cost';
const leagueFields = 'This week in your leagues: aliases, ranks, tokens, estimated value and active days';

/** Checkboxes for what a linked desktop sends. Unchecked sources never leave this desktop. */
function SharingChoices({ sharing, working, onSave }: { sharing: PrivateSyncSharing; working: boolean; onSave: (hiddenAccounts: string[], hiddenTools: string[], hideLeagues: boolean) => void }) {
  const hidden = (list: PrivateSyncSharing['accounts']) => list.filter(choice => !choice.shared).map(choice => choice.id);
  const [accounts, setAccounts] = useState(() => new Set(hidden(sharing.accounts)));
  const [tools, setTools] = useState(() => new Set(hidden(sharing.tools)));
  const [leagues, setLeagues] = useState(sharing.leagues);
  const saved = JSON.stringify([hidden(sharing.accounts), hidden(sharing.tools), sharing.leagues]);
  useEffect(() => { setAccounts(new Set(hidden(sharing.accounts))); setTools(new Set(hidden(sharing.tools))); setLeagues(sharing.leagues); }, [saved]);
  const changed = JSON.stringify([[...accounts].sort(), [...tools].sort(), leagues]) !== JSON.stringify([hidden(sharing.accounts).sort(), hidden(sharing.tools).sort(), sharing.leagues]);
  const toggle = (set: Set<string>, update: (next: Set<string>) => void, id: string, shared: boolean) => {
    const next = new Set(set);
    if (shared) next.delete(id); else next.add(id);
    update(next);
  };
  const group = (title: string, fields: string, list: PrivateSyncSharing['accounts'], set: Set<string>, update: (next: Set<string>) => void) =>
    <fieldset className="website-sharing">
      <legend>{title}</legend>
      <p>{fields}</p>
      {list.length === 0 ? <p>None</p> : list.map(choice => <label key={choice.id} className="toggle-line">
        <Checkbox nativeButton render={<button type="button" />} checked={!set.has(choice.id)} disabled={working} onCheckedChange={shared => toggle(set, update, choice.id, shared === true)} />{choice.label}
      </label>)}
    </fieldset>;
  const hiddenCount = accounts.size + tools.size + (leagues ? 0 : 1);
  const [open, setOpen] = useState(hiddenCount > 0);
  return <div className="website-sharing-groups plate rack">
    <h3>{sharing.reviewed ? 'Shared with the website' : 'Share with the website'}</h3>
    <p>{hiddenCount === 0 ? `Combined usage of all ${sharing.tools.length} tools and ${sharing.accounts.length} accounts, plus League standings`
      : `${hiddenCount} left out`}</p>
    <details className="website-sharing-choose" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Leave something out</summary>
      {group('Accounts', accountFields, sharing.accounts, accounts, setAccounts)}
      {group('Local tools', toolFields, sharing.tools, tools, setTools)}
      <fieldset className="website-sharing">
        <legend>Rank</legend>
        <p>{leagueFields}</p>
        <label className="toggle-line"><Checkbox nativeButton render={<button type="button" />} checked={leagues} disabled={working} onCheckedChange={shared => setLeagues(shared === true)} />Leagues</label>
      </fieldset>
    </details>
    <div className="website-actions">
      <Button variant="outline" className="secondary-button" disabled={working || sharing.reviewed && !changed}
        onClick={() => onSave([...accounts].sort(), [...tools].sort(), !leagues)}>{sharing.reviewed ? 'Save' : 'Start sharing'}</Button>
    </div>
  </div>;
}

/** The tile is filled while this desktop is linked and hollow otherwise. */
export function websiteTile(view: PrivateSyncView | null): TileState {
  const linked = view?.state === 'linked';
  const text = !view ? '' : !view.configured ? 'Not configured' : view.state === 'linked' ? 'Linked'
    : view.state === 'paused' ? 'Paused' : view.state === 'linking' ? 'Signing in' : 'Not linked';
  return { text, search: 'website browser phone link sync qr', cells: Array.from({ length: 100 }, (_, i) => {
    const x = i % 10, y = Math.floor(i / 10);
    const frame = y === 1 || y === 7 || (x === 0 || x === 9) && y > 0 && y < 8 || y === 9 && x > 2 && x < 7;
    return frame ? linked ? 'on' : 'off' : 'none';
  }) };
}

export function WebsiteSettings({ active, onView }: { active: boolean; onView: (view: PrivateSyncView) => void }) {
  const [view, setView] = useState<PrivateSyncView | null>(null);
  /** What the last action could not do. */
  const [error, setError] = useState<string | null>(null);
  /** What the last timed check could not do. It has no part in an open question. */
  const [checkError, setCheckError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [qr, setQr] = useState<{ url: string; expiresAtMs: number } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const unlink = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const replies = useRef(replyOrder()).current;

  function clearLink() {
    setQr(null);
    setCopied(null);
  }
  function apply(next: PrivateSyncView) {
    if (!alive.current) return;
    if (next.state !== 'linked') clearLink();
    if (next.state === 'not_linked') setConfirmUnlink(false);
    setView(next);
    onView(next);
  }
  async function revokeBrowser(browserId: string) {
    const next = await invoke('revoke_private_sync_browser', { browserId });
    if (alive.current) clearLink();
    return next;
  }
  async function run(action: () => Promise<PrivateSyncView | void>) {
    setWorking(true);
    setError(null);
    setCheckError(null);
    try {
      const next = await action();
      if (next) apply(next);
    } catch (cause) {
      if (alive.current) setError(failure(cause));
    } finally {
      // A check that started before the end of the action does not know its result.
      replies.changed();
      if (alive.current) setWorking(false);
    }
  }

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const load = () => {
      const counts = replies.ask();
      return invoke('load_private_sync').then(next => { if (current && counts()) { setCheckError(null); apply(next); } }, cause => { if (current && counts()) setCheckError(failure(cause)); });
    };
    void load();
    const linked = view?.state === 'linked' || view?.state === 'paused';
    // Nothing else asks the website for the browsers. Rust keeps the list, so a check after a late reply brings it.
    if (linked) {
      const counts = replies.ask();
      void invoke('load_private_sync_browsers').then(next => { if (!current) return; if (counts()) apply(next); else void load(); }, () => {});
    }
    const timer = window.setInterval(load, view?.state === 'linking' ? 2_000 : 15_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [active, view?.state]);
  useEffect(() => () => { if (qr) URL.revokeObjectURL(qr.url); }, [qr]);

  async function showQr() {
    await run(async () => {
      const link = await invoke('show_private_sync_qr');
      if (!alive.current) return;
      const url = URL.createObjectURL(new Blob([link.qrSvg!], { type: 'image/svg+xml' }));
      setQr({ url, expiresAtMs: link.expiresAtMs });
    });
  }
  async function copyLink() {
    await run(async () => {
      const link = await invoke('copy_private_sync_link');
      if (alive.current) setCopied(link.expiresAtMs);
    });
  }

  if (!view) return <section className="website-panel plate rack" aria-label="Website"><p role={checkError ? 'alert' : 'status'}>{checkError ?? 'Loading…'}</p></section>;
  if (!view.configured) return <section className="website-panel plate rack" aria-label="Website"><p>{messages.unconfigured}</p></section>;

  return <section className="website-panel" aria-label="Website" aria-busy={working}>
    {view.state === 'not_linked' && <div className="archive-row plate rack">
      <div>
        <h3>Link website</h3>
        <p>Sends an encrypted copy of your account readings, plans and local token counts. The website cannot read it.</p>
      </div>
      <Button variant="outline" className="secondary-button" disabled={working} onClick={() => run(() => invoke('begin_private_sync_link'))}>Sign in with GitHub</Button>
    </div>}

    {view.state === 'linking' && <div className="archive-row plate rack">
      <div>
        <h3>Enter this code on GitHub</h3>
        {view.authorizing ? <p className="website-code"><Lcd><output aria-label="GitHub code">{view.authorizing.userCode}</output></Lcd></p> : <p role="status">Starting sign-in…</p>}
      </div>
      <div className="website-actions">
        {view.authorizing && <Button variant="outline" className="secondary-button" disabled={working} onClick={() => run(async () => { await invoke('open_private_sync_login_page'); })}>Open GitHub</Button>}
        <Button variant="ghost" disabled={working} onClick={() => run(() => invoke('cancel_private_sync_link'))}>Cancel</Button>
      </div>
    </div>}

    {(view.state === 'linked' || view.state === 'paused') && <>
      <Plate title="Link">
        <Line name="Status"><strong role="status">{view.state === 'paused' ? 'Paused' : view.sharing && !view.sharing.reviewed ? 'Waiting for your choice' : view.pending ? view.retryAtMs ? `Retrying at ${time(view.retryAtMs)}` : 'Sending…' : 'Up to date'}</strong></Line>
        <Line name="Last sync"><strong>{view.lastSyncAtMs ? time(view.lastSyncAtMs) : 'Not yet'}</strong></Line>
        {view.lastRefresh && <Line name="Website refresh"><strong>{view.lastRefresh.result === 'ran' ? 'Ran' : 'Deferred'} {time(view.lastRefresh.atMs)}</strong></Line>}
        <div className="plate-keys">
          <Button variant="outline" disabled={working || view.state === 'paused'} onClick={() => run(() => invoke('sync_private_now'))}>Sync now</Button>
          <Button variant="outline" disabled={working || view.state === 'paused'} onClick={showQr}>Show QR code</Button>
          <Button variant="outline" disabled={working || view.state === 'paused'} onClick={copyLink}>Copy link</Button>
          <Button variant="outline" disabled={working} onClick={() => run(() => invoke('set_private_sync_paused', { paused: view.state === 'linked' }))}>{view.state === 'linked' ? 'Pause' : 'Resume'}</Button>
        </div>
        {qr && <figure className="website-qr">
          <img src={qr.url} alt="QR code that links a browser to this desktop" width={240} height={240} />
          <figcaption>Expires {time(qr.expiresAtMs)} <Button variant="ghost" onClick={() => setQr(null)}>Hide</Button></figcaption>
        </figure>}
        {copied && <p role="status">Link copied. It expires {time(copied)}.</p>}
      </Plate>
      {view.sharing && !view.sharing.reviewed && <SharingChoices sharing={view.sharing} working={working}
        onSave={(hiddenAccounts, hiddenTools, hideLeagues) => run(() => invoke('set_private_sync_sharing', { hiddenAccounts, hiddenTools, hideLeagues }))} />}
      {view.sharing?.reviewed && <SharingChoices sharing={view.sharing} working={working}
        onSave={(hiddenAccounts, hiddenTools, hideLeagues) => run(() => invoke('set_private_sync_sharing', { hiddenAccounts, hiddenTools, hideLeagues }))} />}

      <Plate title="Linked browsers">
        {view.browsers === null ? <p>Not loaded</p> : view.browsers.length === 0 ? <p>None</p> : <ul className="website-browsers">
          {view.browsers.map((id, index) => <li key={id}><Line name={`Browser ${index + 1}`}><Button variant="outline" disabled={working} onClick={() => run(() => revokeBrowser(id))}>Remove</Button></Line></li>)}
        </ul>}
      </Plate>

      <Plate title="Unlink this desktop">
        <p>Removes this desktop and its snapshot from the website. Local data stays.</p>
        <div className="plate-keys"><Button ref={unlink} variant="destructive" disabled={working} onClick={() => { setError(null); setConfirmUnlink(true); }}>Unlink</Button></div>
        <Question open={confirmUnlink} title="Unlink this desktop?" returnTo={() => unlink.current} onCancel={() => { setConfirmUnlink(false); setError(null); }}
          goes={{ name: 'Deleted from the website', items: ['This desktop', 'Its snapshot'] }} stays={{ name: 'Kept', items: ['Everything on this computer'] }}
          confirm="Confirm unlink" busy={working} error={error} onConfirm={() => void run(() => invoke('unlink_private_sync', { confirmed: true }))} />
      </Plate>
    </>}

    {!confirmUnlink && (error || checkError || view.issue) && <p className="operation-error" role="alert">{error ?? checkError ?? messages[view.issue!]}</p>}
  </section>;
}
