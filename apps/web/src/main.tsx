import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Accounts, Overview } from './views';
import { Rank } from './rank';
import { forget, link, readWorkspace, requestRefresh, takeLink, Unlinked, workspaceUpdates, type RefreshState, type WorkspaceDevice } from './sync';
import './web.css';

const linking = location.pathname === '/link';
const fragment = linking ? takeLink() : '';
const page = location.pathname === '/accounts' ? 'accounts'
  : location.pathname === '/rank' ? 'rank'
    : location.pathname === '/privacy' ? 'privacy'
      : location.pathname === '/terms' ? 'terms'
        : 'overview';
const contactEmail = '[CONTACT_EMAIL_PLACEHOLDER]';
const repository = 'https://github.com/Debrato2005/OpenUsage';
const support = 'https://onlychai.neocities.org/support?name=debrato&upi=debrato2005%40oksbi';

function Mark() {
  return <svg viewBox="0 0 32 32" width="24" height="24" fill="currentColor" aria-hidden="true">
    <path d="M16 3a13 13 0 1 0 13 13h-4.4A8.6 8.6 0 1 1 16 7.4Z" />
    <path d="M14 17h3.6v9H14zm5.4-4H23v13h-3.6z" />
  </svg>;
}

function Cup() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 6h8.5v3.5A3.5 3.5 0 0 1 7.5 13h-1.5A3.5 3.5 0 0 1 2.5 9.5Z" /><path d="M11 7h1a2 2 0 0 1 0 4h-1.3" /><path d="M5.5 2.5v1.5M8 2.5v1.5" />
  </svg>;
}

function Star() {
  return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 1.6l1.95 3.95 4.35.63-3.15 3.07.74 4.34L8 11.54l-3.89 2.05.74-4.34L1.7 6.18l4.35-.63Z" />
  </svg>;
}

function Navigation() {
  return <nav className="navigation" aria-label="Workspace">
    <a className="brand" href="/" aria-label="OpenUsage"><Mark /><span>OpenUsage</span></a>
    <div className="navigation-tabs">
      <a href="/" aria-current={!linking && page === 'overview' ? 'page' : undefined}>Overview</a>
      <a href="/accounts" aria-current={page === 'accounts' ? 'page' : undefined}>Accounts</a>
      <a href="/rank" aria-current={page === 'rank' ? 'page' : undefined}>Rank</a>
    </div>
    <div className="navigation-links">
      <a href={repository} target="_blank" rel="noopener noreferrer" aria-label="Star OpenUsage on GitHub"><Star />Star</a>
      <a href={support} target="_blank" rel="noopener noreferrer" aria-label="Support OpenUsage on OnlyChai"><Cup />Support</a>
    </div>
  </nav>;
}

function Install({ failed = false }: { failed?: boolean }) {
  return <section className="install">
    <h1>Link website</h1>
    {failed && <p role="status">Link unavailable. Open a new link from the desktop app.</p>}
    <ol>
      <li><a href={repository}>Install OpenUsage from source</a></li>
      <li>Open <b>Link website</b> in the desktop app.</li>
      <li>Scan the QR code or open the link on this device.</li>
    </ol>
    <pre><code>git clone {repository}.git</code></pre>
  </section>;
}

function Link() {
  const [failed, fail] = useState(!fragment);
  useEffect(() => {
    if (!fragment) return;
    void link(fragment).then(() => location.replace('/'), () => fail(true));
  }, []);
  return failed ? <Install failed /> : <p role="status" className="panel-state">Linking browser…</p>;
}

type View = { status: 'loading' | 'unlinked' | 'unavailable'; devices?: never }
  | { status: 'connected' | 'offline'; devices: WorkspaceDevice[] };

function useWorkspace(stopped: boolean) {
  const [view, show] = useState<View>({ status: 'loading' });
  useEffect(() => {
    if (stopped) return;
    let active = true;
    let devices: WorkspaceDevice[] = [];
    let socket: WebSocket | undefined;
    let timer: number | undefined;
    let delay = 1_000;
    let busy = false;
    let pending = false;

    const stopSocket = () => {
      clearTimeout(timer);
      if (socket) { socket.onclose = null; socket.close(); socket = undefined; }
    };
    const reconnect = () => {
      clearTimeout(timer);
      if (!active || document.hidden || !navigator.onLine) return;
      timer = window.setTimeout(() => { void refresh(); }, delay);
      delay = Math.min(60_000, delay * 2);
    };
    const connect = () => {
      if (!active || socket || document.hidden || !navigator.onLine) return;
      try { socket = workspaceUpdates(); } catch { reconnect(); return; }
      socket.onopen = () => { delay = 1_000; void refresh(); };
      socket.onmessage = event => {
        if (event.data === 'changed') void refresh();
        if (event.data === 'ended') {
          active = false;
          stopSocket();
          devices = [];
          show({ status: 'unlinked' });
        }
      };
      socket.onclose = event => {
        socket = undefined;
        if (!active || document.hidden) return;
        show({ status: 'offline', devices });
        if (event.code === 1008) void refresh();
        else reconnect();
      };
    };
    async function refresh() {
      if (!active || document.hidden) return;
      if (busy) { pending = true; return; }
      busy = true;
      try {
        const next = await readWorkspace(devices);
        if (!active) return;
        devices = next;
        show({ status: socket?.readyState === WebSocket.OPEN ? 'connected' : 'offline', devices });
        connect();
      } catch (error) {
        if (!active) return;
        if (error instanceof Unlinked) {
          stopSocket();
          devices = [];
          show({ status: 'unlinked' });
        } else {
          show(devices.length ? { status: 'offline', devices } : { status: 'unavailable' });
          reconnect();
        }
      } finally {
        busy = false;
        if (pending) { pending = false; void refresh(); }
      }
    }
    const visibility = () => { if (document.hidden) stopSocket(); else void refresh(); };
    const offline = () => {
      stopSocket();
      if (devices.length) show({ status: 'offline', devices });
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', visibility);
    window.addEventListener('offline', offline);
    void refresh();
    return () => {
      active = false;
      stopSocket();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', visibility);
      window.removeEventListener('offline', offline);
    };
  }, [stopped]);
  return view;
}

// A desktop checks for requests every 30 seconds while it runs.
function refreshText(refresh: RefreshState, now: number) {
  if (now - refresh.requestedAtMs > 3_600_000) return '';
  if (refresh.result === 'ran') return 'Desktop refreshed';
  if (refresh.result === 'deferred') return 'Desktop paused. Refresh deferred';
  if (refresh.claimedAtMs !== null) return 'Desktop refreshing';
  return now - refresh.requestedAtMs > 90_000 ? 'Desktop did not receive the refresh' : 'Refresh requested';
}

function Workspace() {
  const [stopped, stop] = useState(false);
  const [forgetStatus, forgot] = useState('');
  const view = useWorkspace(stopped);
  const [choice, choose] = useState('');
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => tick(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, []);

  const [asking, setAsking] = useState('');
  const askRefresh = async (desktop: string) => {
    setAsking('Asking desktop…');
    try {
      setAsking(await requestRefresh(desktop) === 'rate_limited' ? 'Asked less than a minute ago' : '');
    } catch { setAsking('Refresh unavailable'); }
  };

  const forgetBrowser = async () => {
    stop(true);
    forgot('Forgetting browser…');
    try {
      const revoked = await forget();
      forgot(revoked ? 'Browser forgotten' : 'Browser keys removed. Session revocation unavailable.');
    } catch { forgot('Could not confirm browser removal.'); }
  };

  if (stopped) return <><p className="panel-state" role="status">{forgetStatus}</p><Install /></>;
  if (view.status === 'unlinked') return <Install />;
  if (!view.devices) return <p className="panel-state" role="status">{view.status === 'loading' ? 'Opening workspace…' : 'Workspace unavailable'}</p>;
  const active = view.devices.find(device => device.desktopId === choice) ?? view.devices[0];
  const snapshot = active?.snapshot;
  const stale = view.status === 'offline' || active?.status === 'unavailable';
  const formatted = snapshot && active.receivedAtMs !== null
    ? new Intl.DateTimeFormat('en', { timeZone: snapshot.zone, dateStyle: 'medium', timeStyle: 'short' }).format(active.receivedAtMs) : null;
  return <>
    <div className="workspace-bar">
      {active && <label className="select-label">Device <select value={active.desktopId} onChange={event => choose(event.target.value)}>
        {view.devices.map((device, index) => <option key={device.desktopId} value={device.desktopId}>Desktop {index + 1}</option>)}
      </select></label>}
      <div className="workspace-status" role="status">
        {formatted && <span>Synced {formatted}</span>}
        {stale && <span className="caution">Updates unavailable</span>}
        {asking ? <span>{asking}</span> : active?.refresh && <span>{refreshText(active.refresh, now)}</span>}
      </div>
      {active && <button className="outline" type="button" onClick={() => { void askRefresh(active.desktopId); }}>Refresh</button>}
      <button className="outline forget" type="button" onClick={() => { void forgetBrowser(); }}>Forget</button>
    </div>
    {!snapshot ? <p className="panel-state" role="status">{active?.status === 'waiting' ? 'Waiting for the desktop to sync'
      : active?.status === 'unavailable' ? 'Snapshot unavailable' : active ? 'Link this device again' : 'No linked desktops'}</p>
      : page === 'accounts' ? <Accounts snapshot={snapshot} now={now} offline={stale} />
        : <Overview key={active.desktopId} snapshot={snapshot} />}
  </>;
}

function Privacy() {
  return <article className="install legal-page">
    <h1>Privacy Policy</h1>
    <p>OpenUsage is not affiliated with OpenAI, Anthropic, Google, GitHub, or any listed AI provider. Contact: <code>{contactEmail}</code>.</p>
    <h2>Private Sync (end-to-end encrypted)</h2>
    <p>Stored in one SQLite Durable Object per GitHub account: device IDs and hashed credentials (<code>desktops</code>), end-to-end encrypted snapshot blobs with digest and revision timestamps (<code>snapshots</code>), browser session records (<code>browsers</code>, <code>browser_desktops</code>), SHA-256 link offer hashes expiring in 10 minutes (<code>link_offers</code>), refresh requests (<code>refresh_requests</code>), and hourly link counts (<code>link_limits</code>). The server cannot decrypt prompts, labels, tokens, or quota values.</p>
    <p>Silent snapshots are deleted automatically after 90 days. Unlinking or deleting the account removes the entire Durable Object store immediately.</p>
    <h2>Public Leaderboard, Profiles, Leagues, and Community Weather</h2>
    <p>Stored in D1 only after opt-in: GitHub user ID and login (<code>users</code>; no IP address, no GitHub token, no free text), device UUIDs and SHA-256 token hashes (<code>devices</code>), daily per-tool/model token counts and optional USD estimates without prompts or file paths (<code>days</code>), folded monthly totals after 400 days (<code>monthly_days</code>), day-ceiling flags (<code>flags</code>), hourly user-keyed rate limits pruned after 2 hours (<code>limits</code>), invite-only league memberships using aliases instead of GitHub logins (<code>leagues</code>, <code>league_members</code>, <code>league_invites</code> expiring in 24 hours, <code>league_blocks</code>, <code>league_bans</code>, <code>league_reports</code> with fixed reasons deleted after 30 days), and yes/no unusual-drain votes deleted within 24 hours (<code>weather_votes</code>) aggregated into anonymous blocks of at least 25 participants and 5 per answer (<code>weather_blocks</code>).</p>
    <p>Accounts idle for 12 months are deleted automatically. Leaving via the app or GitHub deletes your <code>users</code> row and cascades deletion across devices, days, monthly totals, flags, league memberships, and weather votes immediately.</p>
  </article>;
}

function Terms() {
  return <article className="install legal-page">
    <h1>Terms of Service</h1>
    <p>OpenUsage is open-source software provided &ldquo;as is&rdquo; under the Apache-2.0 license, with no warranty of availability or accuracy. Contact: <code>{contactEmail}</code>.</p>
    <p>OpenUsage is not affiliated with, endorsed by, or sponsored by OpenAI, Anthropic, Google, GitHub, or any listed AI provider. You remain responsible for complying with each provider&rsquo;s terms of service.</p>
    <p>Leaderboard entries are self-reported. Automated abuse, falsified uploads, or attempts to circumvent hourly rate limits may result in entries being flagged, hidden, or removed. Local usage logs are read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with OpenUsage patches.</p>
  </article>;
}

createRoot(document.getElementById('root')!).render(<>
  <Navigation />
  <main>{linking ? <Link /> : page === 'rank' ? <Rank /> : page === 'privacy' ? <Privacy /> : page === 'terms' ? <Terms /> : <Workspace />}</main>
  <footer className="attribution">Local logs read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with <a href={`${repository}/tree/main/patches/ccusage`} target="_blank" rel="noopener noreferrer">OpenUsage patches</a>. Not affiliated with any AI provider. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>
</>);
