import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useActivityDashboard } from '../activity-dashboard';
import { invoke, type NotificationPreferences, type ProfileRecord } from '../contracts';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { pixels } from '../stage/glyphs';
import { useZone } from '../time-display';
import { ProviderCapabilities } from './capabilities';
import './settings.css';

export const settingsPanes = { general: 'General', time: 'Date and time', accounts: 'Accounts and plans', tools: 'Tools', notifications: 'Alerts', tray: 'Tray and startup', data: 'Backups and exports', connection: 'Connection', website: 'Website', privacy: 'Privacy and data' } as const;
export type SettingsPaneId = keyof typeof settingsPanes;
const ids = Object.keys(settingsPanes) as SettingsPaneId[];

/** One cell of a picture: solid, hollow, or solid in the colour of a tool. */
type Cell = 'on' | 'off' | 'none' | `tool:${number}`;
export type TileState = { text: string; cells: Cell[]; description?: string; search?: string };
const grid = (cell: (x: number, y: number) => Cell): Cell[] => Array.from({ length: 100 }, (_, i) => cell(i % 10, Math.floor(i / 10)));
const drawing = (rows: string[]) => grid((x, y) => rows[y]?.[x] === '#' ? 'on' : rows[y]?.[x] === 'o' ? 'off' : 'none');
const arrow = ['....##....', '....##....', '....##....', '....##....', '.##.##.##.', '..######..', '...####...', '....##....', '##......##', '##########'];
const lock = ['...####...', '..#....#..', '..#....#..', '..#....#..', '.########.', '.###..###.', '.###..###.', '.####.###.', '.########.', '..........'];

// Each picture is the state of its pane. A hollow square is off or absent.
export const general = (theme: string, scale: number): TileState => ({ text: `${{ system: 'System', light: 'Light', dark: 'Dark' }[theme] ?? theme}, ${scale}%`, cells: grid((x, y) => theme === 'light' || theme === 'system' && x + y < 10 ? 'on' : 'off') });
function time(zone: string | null, now: number, includeClock: boolean): TileState {
  if (zone === null) return { text: 'Not available', cells: grid(() => 'off') };
  const clock = new Date(now).toLocaleTimeString('en-US', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const { out } = pixels(clock.slice(0, 2)), lit = new Set(out.filter(p => p.on).map(p => `${p.x},${p.y}`));
  // Two digits are 11 columns wide. The blank column between them goes away.
  return { text: (includeClock ? `${clock} · ` : '') + zone.replaceAll('_', ' '), cells: grid((x, y) => lit.has(`${x < 5 ? x : x + 1},${y - 1}`) ? 'on' : 'none') };
}
export function useAccountsTile(profiles: ProfileRecord[], revision: number, landing: boolean): TileState {
  const active = profiles.filter(p => !p.archived);
  const connected = active.filter(p => p.connectionState === 'connected').length;
  const text = active.length ? `${connected} of ${active.length} connected` : 'No accounts';
  const { data, loading, range, setRange } = useActivityDashboard(profiles, null, revision, landing, { view: 'profile_sum', periodDays: 30 });
  // A desktop session may outlast the UTC date on which it started.
  const end = new Date().toISOString().slice(0, 10);
  useEffect(() => {
    if (landing && range.end !== end) setRange({ start: new Date(Date.parse(end) - 29 * 86_400_000).toISOString().slice(0, 10), end });
  }, [landing, end, range.end, setRange]);

  // In the compact rail each band still represents a profile connection.
  const blue = `tool:${localLogToolTints.codex}` as const;
  if (!landing) return { text, cells: grid((_, y) => active[Math.floor(y * active.length / 10)]?.connectionState === 'connected' ? blue : 'off') };

  // A connection, plan, or local log is not evidence of account activity.
  const available = range.end === end && data?.status === 'available';
  const used = available && data.members.some(m => m.knownDays > 0 && m.tokens !== null && BigInt(m.tokens) > 0n);
  const complete = available && !data.exclusions.length && data.members.every(m => m.knownDays === 30 && m.tokens !== null);
  const usage = loading ? 'Loading activity' : used ? 'Codex account activity in the last 30 days'
    : complete ? 'No recorded activity in the last 30 days' : 'Activity not available';
  return { text: '', description: connected ? `${text}. ${usage}` : text, cells: grid(() => used ? blue : 'off') };
}
export function tools(read: LocalLogTool[] | null, sources: LocalLogTool[], loading: boolean): TileState {
  const text = loading ? 'Loading usage' : read === null ? 'Usage not available' : read.length === 0 ? 'No recorded use in 30 days'
    : `Used in 30 days: ${read.map(t => localLogToolNames[t]).join(', ')}`;
  return {
    text: '', description: text, search: sources.map(t => localLogToolNames[t]).join(' '),
    // Equal bands identify active tools, not their shares of token usage.
    cells: grid((x, y) => {
      if (!read?.length) return 'off';
      const tool = read[Math.floor((y * 10 + x) * read.length / 100)]!;
      return `tool:${localLogToolTints[tool]}`;
    }),
  };
}
export function notifications(value: NotificationPreferences | null): TileState {
  const on = value ? [value.reset, value.usage, value.authentication, value.collectionFailure].map(v => v.enabled) : null;
  return { text: on ? `${on.filter(Boolean).length} of 4 on` : 'Not available', cells: grid((x, y) => x === 4 || x === 5 || y === 4 || y === 5 ? 'none' : on?.[(y > 5 ? 2 : 0) + (x > 5 ? 1 : 0)] ? 'on' : 'off') };
}
export const data = (saved: boolean): TileState => ({ text: saved ? 'Backup saved' : '', cells: drawing(arrow) });
export const connection = (approved: boolean): TileState => ({ text: approved ? 'Companion approved' : 'No approved companion', cells: grid((x, y) => y > 2 && y < 7 ? x < 4 || x > 5 ? approved ? 'on' : 'off' : approved && (y === 4 || y === 5) ? 'on' : 'none' : 'none') });
export const privacy = (keys: string): TileState => ({ text: keys === 'os_store' ? 'Encrypted, system key store' : keys === 'key_file' ? 'Encrypted, key file' : 'Not available', cells: drawing(lock) });

export function Picture({ cells }: { cells: Cell[] }) {
  return <svg viewBox="0 0 100 100" aria-hidden="true">{cells.map((cell, i) => cell === 'none' ? null : <rect key={i} data-cell={cell.startsWith('tool') ? undefined : cell} data-tint={cell.startsWith('tool') ? cell.slice(5) : undefined} x={i % 10 * 10 + 1} y={Math.floor(i / 10) * 10 + 1} width={cell === 'off' ? 7 : 8} height={cell === 'off' ? 7 : 8} transform={cell === 'off' ? 'translate(.5 .5)' : undefined} />)}</svg>;
}
// Search setting names, not account details or the values of private form fields.
const keywords: Record<SettingsPaneId, string> = {
  general: 'appearance theme dark light system display scale zoom',
  time: 'time zone timezone clock system',
  accounts: 'manage subscriptions billing',
  tools: 'local logs scan',
  notifications: 'notifications quiet hours reset usage authentication history',
  tray: 'tray panel widget menu bar waybar startup login autostart icon',
  data: 'create encrypted backup inspect restore recover export readings',
  connection: 'companion provider approval path',
  website: 'website browser phone link sync qr github refresh',
  privacy: 'storage encryption delete local data key file telemetry prompts',
};

function CollectionInterval() {
  const [minutes, setMinutes] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;
    void invoke('collection_minutes', { minutes: null }).then(value => { if (mounted) setMinutes(value); }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, []);
  return <label className="collection-interval">Collection interval (minutes)
    <select value={minutes ?? ''} disabled={minutes === null} onChange={event => {
      const value = Number(event.target.value);
      if (!Number.isInteger(value) || value < 1 || value > 60) return;
      setFailed(false);
      void invoke('collection_minutes', { minutes: value }).then(setMinutes, () => setFailed(true));
    }}>
      {Array.from({ length: 60 }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}
    </select>
    {failed && <span role="alert">Interval unavailable. Try again.</span>}
  </label>;
}

export function SettingsBoard({ open, onOpen, active, states, children }: { open: SettingsPaneId | null; onOpen: (id: SettingsPaneId | null) => void; active: boolean; states: Record<Exclude<SettingsPaneId, 'time'>, TileState>; children: ReactNode }) {
  const list = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const zone = useZone(), [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let timer: number;
    const tick = () => {
      const stamp = Date.now();
      setNow(stamp);
      timer = window.setTimeout(tick, 60_000 - stamp % 60_000);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [active]);
  const all = { ...states, time: time(zone, now, !open) };
  const term = query.trim().toLowerCase();
  const results = open || !term ? ids : ids.filter(id => {
    const names = id === 'time' ? all[id].text : all[id].search ?? '';
    const text = `${settingsPanes[id]} ${keywords[id]} ${names}`.toLowerCase();
    return term.split(/\s+/).every(word => text.includes(word));
  });
  const focusTile = (id: SettingsPaneId) => list.current?.querySelector<HTMLElement>(`[data-settings-tile="${id}"]`)?.focus();
  const restore = useRef<SettingsPaneId | null>(null);
  useLayoutEffect(() => {
    if (!active || open) setQuery('');
    if (active && !open && restore.current) focusTile(restore.current);
    restore.current = null;
  }, [active, open]);
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (open) {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = ids[(ids.indexOf(open) + step + ids.length) % ids.length]!;
      onOpen(next);
      focusTile(next);
      return;
    }
    if (event.key === 'Escape' && term) {
      setQuery('');
      search.current?.focus();
      return;
    }
    if (!event.key.startsWith('Arrow')) return;
    const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(' ').length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = Array.from(event.currentTarget.querySelectorAll('button')).indexOf(event.target as HTMLButtonElement);
    const next = ids[index + step];
    if (next) focusTile(next);
  };
  return <div className="deck settings-board" data-settings-open={open ?? 'all'}>
    {!open && <div className="settings-find">
      <h2>Settings</h2>
      <CollectionInterval />
      <span role="status">{term && (results.length ? <>
        {results.length === 1 ? '1 match' : `${results.length} matches`}
        <span className="sr-only">: {results.map(id => settingsPanes[id]).join(', ')}</span>
      </> : 'No matching settings')}</span>
      <input ref={search} type="search" aria-label="Find a setting" placeholder="Find a setting" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') setQuery('');
        if (event.key === 'ArrowDown' && results[0]) { event.preventDefault(); focusTile(results[0]); }
        if (event.key === 'Enter' && term && results[0]) { onOpen(results[0]); focusTile(results[0]); }
      }} />
    </div>}
    <nav className="settings-tiles" aria-label="Settings sections" ref={list} onKeyDown={onKey}>
      {ids.map(id => <button key={id} type="button" data-settings-tile={id} aria-description={all[id].description}
        data-match={term && !open ? results.includes(id) : undefined} aria-current={open === id ? 'true' : undefined} aria-controls={`settings-${id}`} onClick={() => onOpen(id)}>
        <Picture cells={all[id].cells} />
        <span><b>{settingsPanes[id]}</b><small>{all[id].text || (!open && id === 'data' ? 'Create or restore a backup' : '')}</small></span>
      </button>)}
    </nav>
    {!open && <ProviderCapabilities />}
    <div className="settings-pane" hidden={!open}>
      {open && <div className="settings-pane-head">
        <h2>{settingsPanes[open]}</h2>
        <button type="button" className="settings-back" onClick={() => { restore.current = open; onOpen(null); }}>All settings</button>
      </div>}
      <div className="settings-groups">{children}</div>
    </div>
  </div>;
}

/** One pane. Every pane stays mounted, so a form keeps what the user typed. */
export function SettingsPane({ id, open, children }: { id: SettingsPaneId; open: SettingsPaneId | null; children: ReactNode }) {
  return <section id={`settings-${id}`} className="settings-group" data-settings-pane={id} tabIndex={-1} hidden={open !== id} aria-label={settingsPanes[id]}><div className="settings-card">{children}</div></section>;
}
