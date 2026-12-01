import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import type { NotificationPreferences, ProfileRecord } from '../contracts';
import { CloseIcon } from '../icons';
import { localLogToolNames, localLogToolTints, providerConnectionFor, type LocalLogTool } from '../local-tools';
import { pixels } from '../stage/glyphs';
import { useZone } from '../time-display';
import { prefersReducedMotion } from '../viz';
import '../stage/stage.css';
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
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, select, textarea, [role="listbox"], [role="combobox"]'));
const dialogOpen = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"], [role="listbox"]')].some(node => node.getClientRects().length > 0);

/** Settings as tiles. A tile opens in place: the pictures move into a rail, and the pane comes beside them. */
export function SettingsBoard({ open, onOpen, active, states, children }: { open: SettingsPaneId | null; onOpen: (id: SettingsPaneId | null) => void; active: boolean; states: Record<Exclude<SettingsPaneId, 'time'>, TileState>; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null), from = useRef<Map<string, DOMRect> | null>(null), last = useRef(open), focus = useRef(false);
  const change = (next: SettingsPaneId | null) => {
    from.current = new Map([...host.current!.querySelectorAll<HTMLElement>('[data-settings-tile]')].map(node => [node.dataset.settingsTile!, node.querySelector('svg')!.getBoundingClientRect()]));
    focus.current = true; onOpen(next);
  };
  useLayoutEffect(() => {
    if (last.current === open) return;
    const was = last.current, rects = from.current; last.current = open; from.current = null;
    if (rects && !prefersReducedMotion()) for (const node of host.current!.querySelectorAll<HTMLElement>('[data-settings-tile]')) {
      const picture = node.querySelector('svg')!, a = rects.get(node.dataset.settingsTile!), b = picture.getBoundingClientRect();
      if (a && b.width > 0 && (a.x !== b.x || a.y !== b.y || a.width !== b.width)) picture.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    if (!focus.current) return;
    focus.current = false;
    if (open) document.getElementById(`settings-${open}`)?.focus({ preventScroll: true }); else if (was) host.current!.querySelector<HTMLElement>(`[data-settings-tile="${was}"]`)?.focus({ preventScroll: true });
  }, [open]);
  const zone = useZone(), [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!active) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, [active]);
  const all = { ...states, time: time(zone, now) };
  const latest = useRef({ open, change }); latest.current = { open, change };
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => { if (event.key !== 'Escape' || event.defaultPrevented || !latest.current.open || typing(event.target) || dialogOpen()) return; event.preventDefault(); latest.current.change(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
  return <div className="deck settings-board" ref={host} data-settings-open={open ?? undefined}>
    <nav className="settings-tiles" aria-label="Settings sections">{ids.map(id => <button key={id} type="button" data-settings-tile={id} aria-pressed={open === id} aria-controls={`settings-${id}`} onClick={() => change(open === id ? null : id)}><Picture cells={all[id].cells} /><span><b>{settingsPanes[id]}</b><small>{all[id].text}</small></span></button>)}</nav>
    <div className="settings-pane" hidden={open === null}>
      {open && <div className="settings-pane-head"><h2>{settingsPanes[open]}</h2><Button variant="ghost" className="icon-button" aria-label="All settings" title="All settings" data-settings-close onClick={() => change(null)}><CloseIcon /></Button></div>}
      <div className="settings-groups">{children}</div>
    </div>
  </div>;
}

/** One pane. Every pane stays mounted, so a form keeps what the user typed. */
export function SettingsPane({ id, open, children }: { id: SettingsPaneId; open: SettingsPaneId | null; children: ReactNode }) {
  return <section id={`settings-${id}`} className="settings-group" data-settings-pane={id} tabIndex={-1} hidden={open !== id} aria-label={settingsPanes[id]}><div className="settings-card">{children}</div></section>;
}
