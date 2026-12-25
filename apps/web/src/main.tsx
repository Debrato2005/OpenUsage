import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Wordmark } from '../../../desktop/src/icons';
import { KeyBoard } from '../../../desktop/src/machine/board';
import { Frame } from '../../../desktop/src/machine/parts';
import { linkBoard } from './boards';
import { Accounts } from './quota';
import { Overview } from './views';
import { Rank } from './rank';
import { forget, link, readWorkspace, requestRefresh, takeLink, Unlinked, workspaceUpdates, type RefreshState, type WorkspaceDevice } from './sync';
import { dateTime } from './time';
import './web.css';

const linking = location.pathname === '/link';
const fragment = linking ? takeLink() : '';
const page = location.pathname === '/accounts' ? 'accounts'
  : location.pathname === '/rank' ? 'rank'
    : location.pathname === '/privacy' ? 'privacy'
      : location.pathname === '/terms' ? 'terms'
        : 'overview';
const contactEmail = 'debrato2005@gmail.com';
const repository = 'https://github.com/Debrato2005/OpenUsage';
const support = 'https://onlychai.neocities.org/support?name=debrato&upi=debrato2005%40oksbi';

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
    <a className="brand" href="/" aria-label="OpenUsage"><Wordmark /></a>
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

const command = `git clone ${repository}.git`;

function Install({ failed = false }: { failed?: boolean }) {
  const [copied, copy] = useState('Copy');
  return <div className="link-page">
    <section>
      <h1>Link website</h1>
      {failed && <p role="status" className="caution">Link unavailable. Open a new link from the desktop app.</p>}
      <ol className="steps">
        <li className="plate"><span><a href={repository}>Install OpenUsage from source</a></span>
          <div className="command"><code className="lcd" tabIndex={0}>{command}</code>
            <button type="button" className="key" onClick={() => { void navigator.clipboard.writeText(command).then(() => copy('Copied'), () => copy('Copy failed')); }}>{copied}</button></div></li>
        <li className="plate"><span>Open <b>Link website</b> in the desktop app</span></li>
        <li className="plate"><span>Scan the QR code, or open the link on this device</span></li>
      </ol>
    </section>
    <Frame rim={<><span>Your desktop</span><span>This browser</span></>}>
      <KeyBoard className="stage-board" label={null} make={linkBoard} />
    </Frame>
  </div>;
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
  if (refresh.result === 'deferred') return 'Refresh deferred';
  if (refresh.claimedAtMs !== null) return 'Desktop refreshing';
  return now - refresh.requestedAtMs > 90_000 ? 'Desktop did not receive the refresh' : 'Refresh requested';
}

function Workspace() {
  const [stopped, stop] = useState(false);
  const [forgetStatus, forgot] = useState('');
  const view = useWorkspace(stopped);
  const [choice, choose] = useState('');
  // The timer only draws again. A saved time would be older than a reading that has just arrived.
  const [, tick] = useState(0);
  const now = Date.now();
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
    ? dateTime(active.receivedAtMs, snapshot.zone) : null;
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
      {active && <button className="key" type="button" onClick={() => { void askRefresh(active.desktopId); }}>Refresh</button>}
      <button className="key forget" type="button" onClick={() => { void forgetBrowser(); }}>Forget</button>
    </div>
    {!snapshot ? <p className="panel-state" role="status">{active?.status === 'waiting' ? 'Waiting for the desktop to sync'
      : active?.status === 'unavailable' ? 'Snapshot unavailable' : active ? 'Link this device again' : 'No linked desktops'}</p>
      : page === 'accounts' ? <Accounts snapshot={snapshot} now={now} offline={stale} />
        : <Overview key={active.desktopId} snapshot={snapshot} now={now} />}
  </>;
}

const unaffiliated = 'OpenUsage is not affiliated with, endorsed by or sponsored by OpenAI, Anthropic, Google, GitHub or any other provider it lists.';
const Contact = () => <a href={`mailto:${contactEmail}`}>{contactEmail}</a>;

function Privacy() {
  return <article className="legal-page plate rack">
    <h1>Privacy</h1>
    <p>OpenUsage keeps your usage on your computer. Data leaves it only through a service that you turn on: Private Sync, or the public services below. This site has no analytics, advertising or third-party scripts.</p>
    <h2>Private Sync</h2>
    <p>Your desktop encrypts each snapshot before it uploads it. Only your desktop and the browsers you link have the key, so the service cannot read your usage, account labels or limits.</p>
    <ul>
      <li>The service stores your GitHub user ID, random IDs for your desktops and browsers, hashes of their credentials, the encrypted snapshot, an encrypted proof of your last refresh request, and the times of links, uploads and refresh requests.</li>
      <li>A snapshot that no newer one replaces is deleted after 90 days. A link code works once and expires after 10 minutes.</li>
      <li>This browser keeps its key and a sign-in cookie. <b>Forget</b> removes both.</li>
      <li>Unlinking a desktop deletes its snapshot. Deleting your sync account deletes everything the service stores for you.</li>
    </ul>
    <h2>Rank and public profiles</h2>
    <p>Rank shows your GitHub login, token totals, estimated value, active days and last active day. A profile shows the same amounts by day and tool, and stays off until you turn it on.</p>
    <ul>
      <li>The service stores your GitHub user ID and login, a random ID and a credential hash for each device, and daily token counts and estimates by tool and model. It never receives messages, file paths, project names, account emails or provider credentials.</li>
      <li>Daily rows are kept for 400 days. Older days become monthly totals without the tool or model.</li>
      <li>An account without an upload for 12 months is deleted.</li>
    </ul>
    <h2>Leagues</h2>
    <p>Members of a league see your alias in that league, your weekly token total, estimated value, active days and rank. They do not see your GitHub login. An invite expires after 24 hours. Reports have a fixed reason and are deleted after 30 days.</p>
    <h2>Community Weather</h2>
    <p>If you turn on Weather, your desktop sends one yes or no for each provider, plan and limit window in a three-hour period. Single votes are deleted within 24 hours. A share is public only when at least 25 people voted and at least 5 gave each answer.</p>
    <h2>Leaving</h2>
    <p>Leaving the public services, in the app or with a new GitHub sign-in, deletes your account, devices, usage, profile, league membership and Weather votes at once. You can also leave one league and stay in the others.</p>
    <h2>Sign-in and network addresses</h2>
    <p>The services use your GitHub token once to read your user ID and login, and do not store it. Cloudflare hosts the services and uses your IP address to limit repeated requests. The services do not store it.</p>
    <h2>Contact</h2>
    <p>For a question or a deletion request, write to <Contact />. {unaffiliated}</p>
  </article>;
}

function Terms() {
  return <article className="legal-page plate rack">
    <h1>Terms</h1>
    <p>These terms cover the OpenUsage hosted services: Private Sync, Rank, public profiles, leagues and Community Weather. All of them are optional.</p>
    <h2>The software</h2>
    <p>OpenUsage is open source under the Apache-2.0 license. The software and the services come as they are, without a warranty of availability or accuracy. Local logs are read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with OpenUsage patches.</p>
    <h2>Rank, profiles and leagues</h2>
    <p>All amounts are self-reported. The service checks the form of an upload and cannot prove a total. Upload only usage from your own local logs. A very large day is flagged and leaves the ranks until a maintainer reviews it.</p>
    <p>Moderation can hide or delete an entry that uses false data, a GitHub account made to fill the ranks, or an attempt to pass the limits of the service. League organizers can remove a member from their league.</p>
    <h2>Private Sync and Weather</h2>
    <p>Private Sync is not a backup. It keeps the latest snapshot only. Weather shows what people report and says nothing about the cause.</p>
    <h2>Providers</h2>
    <p>{unaffiliated} You remain responsible for the terms of each provider you use.</p>
    <h2>Contact</h2>
    <p>For a report or an appeal, write to <Contact />.</p>
  </article>;
}

createRoot(document.getElementById('root')!).render(<>
  <Navigation />
  <main>{linking ? <Link /> : page === 'rank' ? <Rank /> : page === 'privacy' ? <Privacy /> : page === 'terms' ? <Terms /> : <Workspace />}</main>
  <footer className="attribution">Local logs read by <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage</a> (MIT License), modified with <a href={`${repository}/tree/main/patches/ccusage`} target="_blank" rel="noopener noreferrer">OpenUsage patches</a>. Not affiliated with any AI provider. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>
</>);
