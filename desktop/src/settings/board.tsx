import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { NotificationPreferences, ProfileRecord } from '../contracts';
import { localLogToolNames, localLogToolTints, providerConnectionFor, type LocalLogTool } from '../local-tools';
import { pixels } from '../stage/glyphs';
import { useZone } from '../time-display';
import './settings.css';

export const settingsPanes = { general: 'General', time: 'Date and time', accounts: 'Accounts and plans', tools: 'Tools', notifications: 'Alerts', data: 'Backups and exports', connection: 'Connection', privacy: 'Privacy and data' } as const;
export type SettingsPaneId = keyof typeof settingsPanes;
const ids = Object.keys(settingsPanes) as SettingsPaneId[];

/** One cell of a picture: solid, hollow, or solid in the colour of a tool. */
type Cell = 'on' | 'off' | 'none' | `tool:${number}`;
export type TileState = { text: string; cells: Cell[] };
const grid = (cell: (x: number, y: number) => Cell): Cell[] => Array.from({ length: 100 }, (_, i) => cell(i % 10, Math.floor(i / 10)));
const drawing = (rows: string[]) => grid((x, y) => rows[y]?.[x] === '#' ? 'on' : rows[y]?.[x] === 'o' ? 'off' : 'none');
const arrow = ['....##....', '....##....', '....##....', '....##....', '.##.##.##.', '..######..', '...####...', '....##....', '##......##', '##########'];
const lock = ['...####...', '..#....#..', '..#....#..', '..#....#..', '.########.', '.###..###.', '.###..###.', '.####.###.', '.########.', '..........'];

// Each picture is the state of its pane. A hollow square is off or absent.
export const general = (theme: string, scale: number): TileState => ({ text: `${{ system: 'System', light: 'Light', dark: 'Dark' }[theme] ?? theme}, ${scale}%`, cells: grid((x, y) => theme === 'light' || theme === 'system' && x + y < 10 ? 'on' : 'off') });
function time(zone: string | null, now: number): TileState {
  if (zone === null) return { text: 'Not available', cells: grid(() => 'off') };
  const hour = new Date(now).toLocaleString('en-US', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).padStart(2, '0').slice(0, 2), { out } = pixels(hour), lit = new Set(out.filter(p => p.on).map(p => `${p.x},${p.y}`));
  // Two digits are 11 columns wide. The blank column between them goes away.
  return { text: zone.replaceAll('_', ' '), cells: grid((x, y) => lit.has(`${x < 5 ? x : x + 1},${y - 1}`) ? 'on' : 'none') };
}
export function accounts(profiles: ProfileRecord[]): TileState {
  const active = profiles.filter(p => !p.archived), on = active.filter(p => p.connectionState === 'connected').length, tool = (Object.keys(localLogToolTints) as LocalLogTool[]).find(t => providerConnectionFor(t) === 'codex');
  return { text: active.length === 0 ? 'No accounts' : `${on} of ${active.length} connected`, cells: grid((_, y) => { const p = active[Math.floor(y * Math.min(10, Math.max(1, active.length)) / 10)]; return !p || active.length === 0 ? 'off' : p.connectionState === 'connected' ? tool ? `tool:${localLogToolTints[tool]}` : 'on' : 'off'; }) };
}
export function tools(read: LocalLogTool[] | null): TileState {
  return { text: read === null ? 'Not available' : read.length === 0 ? 'None' : read.length > 3 ? `${read.length} tools` : read.map(t => localLogToolNames[t]).join(', '), cells: grid((x, y) => read?.length ? `tool:${localLogToolTints[read[Math.min(read.length - 1, Math.floor((y * 10 + x) * read.length / 100))]!]}` : 'off') };
}
export function notifications(value: NotificationPreferences | null): TileState {
  const on = value ? [value.reset, value.usage, value.authentication, value.collectionFailure].map(v => v.enabled) : null;
  return { text: on ? `${on.filter(Boolean).length} of 4 on` : 'Not available', cells: grid((x, y) => x === 4 || x === 5 || y === 4 || y === 5 ? 'none' : on?.[(y > 5 ? 2 : 0) + (x > 5 ? 1 : 0)] ? 'on' : 'off') };
}
export const data = (saved: boolean): TileState => ({ text: saved ? 'Backup saved' : '', cells: drawing(arrow) });
export const connection = (approved: boolean): TileState => ({ text: approved ? 'Companion approved' : 'No approved companion', cells: grid((x, y) => y > 2 && y < 7 ? x < 4 || x > 5 ? approved ? 'on' : 'off' : approved && (y === 4 || y === 5) ? 'on' : 'none' : 'none') });
export const privacy = (keys: string): TileState => ({ text: keys === 'os_store' ? 'Encrypted, system key store' : keys === 'key_file' ? 'Encrypted, key file' : 'Not available', cells: drawing(lock) });

function Picture({ cells }: { cells: Cell[] }) {
  return <svg viewBox="0 0 100 100" aria-hidden="true">{cells.map((cell, i) => cell === 'none' ? null : <rect key={i} data-cell={cell.startsWith('tool') ? undefined : cell} data-tint={cell.startsWith('tool') ? cell.slice(5) : undefined} x={i % 10 * 10 + 1} y={Math.floor(i / 10) * 10 + 1} width={cell === 'off' ? 7 : 8} height={cell === 'off' ? 7 : 8} transform={cell === 'off' ? 'translate(.5 .5)' : undefined} />)}</svg>;
}
/** Settings as a list and a pane. One section is always open. The arrow keys move between sections. */
export function SettingsBoard({ open, onOpen, active, states, children }: { open: SettingsPaneId; onOpen: (id: SettingsPaneId) => void; active: boolean; states: Record<Exclude<SettingsPaneId, 'time'>, TileState>; children: ReactNode }) {
  const list = useRef<HTMLElement>(null);
  const zone = useZone(), [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!active) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, [active]);
  const all = { ...states, time: time(zone, now) };
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = ids[(ids.indexOf(open) + step + ids.length) % ids.length]!;
    onOpen(next);
    list.current?.querySelector<HTMLElement>(`[data-settings-tile="${next}"]`)?.focus();
  };
  return <div className="deck settings-board" data-settings-open={open}>
    <nav className="settings-tiles" aria-label="Settings sections" ref={list} onKeyDown={onKey}>{ids.map(id => <button key={id} type="button" data-settings-tile={id} aria-current={open === id ? 'true' : undefined} aria-controls={`settings-${id}`} onClick={() => onOpen(id)}><Picture cells={all[id].cells} /><span><b>{settingsPanes[id]}</b><small>{all[id].text}</small></span></button>)}</nav>
    <div className="settings-pane">
      <div className="settings-pane-head"><h2>{settingsPanes[open]}</h2></div>
      <div className="settings-groups">{children}</div>
    </div>
  </div>;
}

/** One pane. Every pane stays mounted, so a form keeps what the user typed. */
export function SettingsPane({ id, open, children }: { id: SettingsPaneId; open: SettingsPaneId; children: ReactNode }) {
  return <section id={`settings-${id}`} className="settings-group" data-settings-pane={id} tabIndex={-1} hidden={open !== id} aria-label={settingsPanes[id]}><div className="settings-card">{children}</div></section>;
}
