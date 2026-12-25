import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { localLogToolTints, providerNames, type LocalLogTool } from '../local-tools';
import { Dial, Leds, Steps } from '../machine/parts';
import { usePictureShown } from '../start';
import { compactCount, exact } from '../usage-format';
import { accountTool, windowKey, windowsOf } from '../report/flow-map';
import { percentText, prefersReducedMotion, relates, useHighlight, usePin } from '../viz';
import { addDays, span, type Facts } from './facts';

/** The start that every name shares, up to a separator. A list of folders repeats it, so the row leaves it out and its title keeps the full name. */
export function shared(names: string[]) {
  if (names.length < 2) return 0;
  let n = 0; while (names.every(name => n < name.length && name[n] === names[0]![n])) n++;
  while (n > 0 && !/[-/\\]/.test(names[0]![n - 1]!)) n--;
  return names.some(name => name.length <= n) ? 0 : n;
}
type Row = { key: string; name: string; tool: LocalLogTool; tokens: bigint | null };
const order = (a: Row, b: Row) => a.tokens === b.tokens ? a.name.localeCompare(b.name) : a.tokens === null ? 1 : b.tokens === null ? -1 : a.tokens > b.tokens ? -1 : 1;

/** A ranked list. A row that changes its rank slides to its new place. */
function Ranked({ title, rows, total, most, ink, bar }: { title: 'Models' | 'Projects'; rows: Row[]; total: bigint; most: number; ink?: (key: string) => string; bar: (row: Row) => ReactNode }) {
  const { focus, setFocus } = useHighlight(), { pin, toggle } = usePin(), list = useRef<HTMLDivElement>(null), tops = useRef(new Map<string, number>());
  const sorted = rows.filter(r => r.tokens !== 0n).sort(order), shown = sorted.slice(0, most);
  // A pinned row stays in the list, also when its rank is below the last shown one.
  const held = sorted.slice(most).find(r => r.key === pin); if (held && shown.length) shown[shown.length - 1] = held;
  const cut = title === 'Projects' ? shared(sorted.map(r => r.name)) : 0, own = shown.some(r => r.key === pin), places = shown.map(r => r.key).join();
  useLayoutEffect(() => {
    const before = tops.current, now = new Map<string, number>(), still = prefersReducedMotion();
    for (const node of list.current?.querySelectorAll<HTMLElement>('[data-side-row]') ?? []) {
      const key = node.dataset.sideRow!, top = node.offsetTop, by = (before.get(key) ?? top) - top;
      now.set(key, top);
      if (by && !still) node.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    tops.current = now;
  }, [places]);
  // A row that the page moves under a still pointer is not pointed at.
  const point = (event: MouseEvent, key: string) => { if (event.movementX || event.movementY) setFocus(key); };
  return <section className="rack side-list" aria-label={title} data-side={title.toLowerCase()}><h2>{title}{sorted.length > most && <small>{sorted.length}</small>}</h2>
    {shown.length ? <div className="side-rows" ref={list} data-pinned={own || undefined}>{shown.map(r => { const step = ink?.(r.key); return <button key={r.key} type="button" className="side-row" data-tint={localLogToolTints[r.tool]} data-step={step?.split(':')[1]} data-other={step === 'other' ? '' : undefined} data-side-row={r.key} aria-pressed={pin === r.key} data-dim={relates(focus, r.key, r.tool) ? undefined : ''} title={`${r.name}: ${r.tokens === null ? 'Not available' : `${exact.format(r.tokens)} tokens`}`}
      onMouseMove={event => point(event, r.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(r.key)} onBlur={() => setFocus(null)} onClick={() => toggle(r.key)}><i aria-hidden="true" /><bdi>{r.name.slice(cut)}</bdi><b>{r.tokens === null ? 'Not available' : compactCount(r.tokens)}</b><small>{r.tokens === null ? '' : percentText(r.tokens, total)}</small>{bar(r)}</button>; })}</div> : <p className="side-empty">Not available</p>}</section>;
}

const minute = 60_000, day = 1440;
/** The time to a reset, such as 2h 14m. */
function ahead(to: number, now: number) {
  const left = Math.ceil((to - now) / minute);
  return left <= 0 ? null : [Math.floor(left / day) && `${Math.floor(left / day)}d`, Math.floor(left % day / 60) && `${Math.floor(left % day / 60)}h`, left % 60 && `${left % 60}m`].filter(Boolean).slice(0, 2).join(' ');
}
const states = (profile: ProfileRecord, quota: SavedProfileQuota | null | undefined) => [profile.connectionState === 'offline' ? 'Offline' : profile.connectionState === 'authentication_required' || profile.connectionState === 'unauthorized' ? 'Sign-in needed' : null, quota?.freshness === 'stale' ? 'Stale' : null].filter(s => s !== null);
function Limit({ profile, window, id, says, now, onOpen }: { profile: ProfileRecord; window: SavedQuotaWindow; id: string; says: string[]; now: number; onOpen: (key: string) => void }) {
  const value = window.derivedRemainingPercent, reset = window.resetsAtUnix === null ? null : window.resetsAtUnix * 1000, soon = reset === null ? null : ahead(reset, now), length = (window.windowDurationMins ?? 0) * minute;
  const due = window.resetState === 'due' || reset !== null && soon === null, when = due ? 'reset due' : soon === null ? 'reset not available' : `resets in ${soon}`;
  return <button type="button" className="side-dial" data-side-window={id} aria-haspopup="dialog" aria-label={[profile.label, window.label, `${value}% left`, when, ...says].join(', ')} onClick={() => onOpen(id)}>
    <Dial value={value} even={due || !soon || !length ? null : Math.max(0, Math.min(1, (reset! - now) / length))} />
    <span><b data-tone={value <= 10 ? 'low' : value <= 25 ? 'warn' : undefined}>{value}%</b><span>{window.label}</span><small>{due ? 'Reset due' : soon === null ? 'No reset time' : `in ${soon}`}</small></span></button>;
}

type Props = {
  /** Null while there is no saved usage to rank. */ view: LocalUsageView | null; /** The period before, of the same length. */ previous: LocalUsageView | null; facts: Facts; /** The last day that a replay has reached. */ cut: string | null;
  profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; ink: (key: string) => string; active: boolean; loading: boolean; accounts: 'loading' | 'failed' | 'ready'; onWindow: (key: string) => void; /** The way to add an account. */ connect: ReactNode; /** The shown lists in their order. */ cards: string[];
};
/** What is always on screen beside the board: the ranked models and projects, and what is left. */
export function Side({ view, previous, facts, cut, profiles, quotas, ink, active, loading, accounts, onWindow, connect, cards }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { if (!active) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), minute); return () => window.clearInterval(timer); }, [active]);
  const total = view?.tools.reduce((s, t) => s + BigInt(t.totalTokens), 0n) ?? 0n, count = (v: string | null) => v === null ? null : BigInt(v);
  const models = view?.models.map((m): Row => ({ key: `model:${m.tool}:${m.model}`, name: m.model, tool: m.tool, tokens: count(m.totalTokens) })) ?? [], projects = view?.projects.map((p): Row => ({ key: `project:${p.tool}:${p.project}`, name: p.project, tool: p.tool, tokens: BigInt(p.totalTokens) })) ?? [];
  const before = useMemo(() => previous?.available && previous.tools.length ? new Map(previous.models.filter(m => m.totalTokens !== null).map(m => [`model:${m.tool}:${m.model}`, BigInt(m.totalTokens!)])) : null, [previous]);
  const top = [...models.map(m => m.tokens), ...models.map(m => before?.get(m.key) ?? null)].reduce<bigint>((m, v) => v !== null && v > m ? v : m, 1n), share = (v: bigint) => Number(v * 1000n / top) / 1000;
  const ready = usePictureShown(), steps = useMemo(() => view && ready && stepsOf(view, facts, cut) || null, [view, ready, facts, cut]);
  const saved = profiles.some(p => windowsOf(quotas[p.id]).length > 0);
  const lists: Record<string, ReactNode> = {
    'side:models': <Ranked key="models" title="Models" rows={loading ? [] : models} total={total} most={7} ink={ink} bar={r => <Leds share={r.tokens === null ? 0 : share(r.tokens)} before={before && r.tokens !== null ? share(before.get(r.key) ?? 0n) : undefined} />} />,
    'side:projects': <Ranked key="projects" title="Projects" rows={loading ? [] : projects} total={total} most={5} bar={r => { const own = steps?.get(r.key); return own ? <Steps values={own} /> : <Leds share={total > 0n && r.tokens ? Number(r.tokens * 1000n / total) / 1000 : 0} />; }} />,
    'side:left': <section key="left" className="rack side-list side-left" aria-label="Left" data-side="left"><h2>Left</h2>
      {profiles.length > 0 && (saved || accounts === 'ready') ? profiles.map(profile => {
        const tool = accountTool(profile), windows = windowsOf(quotas[profile.id]), says = states(profile, quotas[profile.id]);
        return <div key={profile.id} className="side-account" data-tint={tool ? localLogToolTints[tool] : undefined}><h3><i className="lamp" aria-hidden="true" /><bdi>{profile.label}</bdi><small>{says[0] ?? providerNames[profile.provider ?? 'codex']}</small></h3>
          {windows.length ? <div className="side-dials">{windows.map(w => <Limit key={`${w.limit}:${w.window.label}`} profile={profile} window={w.window} id={windowKey(profile, w.limit, w.window.label)} says={says} now={now} onOpen={onWindow} />)}</div> : <p className="side-empty">Not available</p>}</div>;
      }) : <p className="side-empty">{accounts === 'loading' ? 'Loading' : accounts === 'failed' || profiles.length ? 'Not available' : 'No accounts'}</p>}
      {connect}
    </section>,
  };
  return cards.length > 0 && <aside className="side" aria-label="Ranked" data-side-panel>{cards.map(id => lists[id])}</aside>;
}

/** The use of each project over the period, in at most 30 parts of its days. A project without an exact day for all of its usage has no steps. */
function stepsOf(view: LocalUsageView, facts: Facts, cut: string | null): Map<string, number[]> | null {
  if (!view.dated) return null;
  const long = span(view.startDate, view.endDate), parts = Math.min(30, long);
  if (long < 2 || long > 400) return null;
  const at = new Map<string, number>(); for (let i = 0; i < long; i++) at.set(addDays(view.startDate, i), Math.floor(i * parts / long));
  const out = new Map<string, bigint[]>(view.projects.map(p => [`project:${p.tool}:${p.project}`, Array<bigint>(parts).fill(0n)])), add = (key: string, date: string, tokens: bigint) => { const own = out.get(key), k = at.get(date); if (own && k !== undefined && (!cut || date <= cut)) own[k]! += tokens; };
  if (facts.daysReady) for (const [date, fact] of facts.days) for (const p of fact.projects) add(p.key, date, p.tokens);
  else {
    const civil = new Intl.DateTimeFormat('en-CA', { timeZone: view.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    for (const s of view.sessions) if (s.project !== null && s.endUtc !== null) add(`project:${s.tool}:${s.project}`, civil.format(Date.parse(s.endUtc)), BigInt(s.totalTokens));
    for (const p of view.projects) { const key = `project:${p.tool}:${p.project}`; if (out.get(key)!.reduce((s, v) => s + v, 0n) !== BigInt(p.totalTokens)) out.delete(key); }
  }
  const most = [...out.values()].flat().reduce((m, v) => v > m ? v : m, 1n);
  return new Map([...out].map(([key, own]) => [key, own.map(v => Number(v * 1000n / most) / 1000)]));
}
