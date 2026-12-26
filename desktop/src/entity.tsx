import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './components/ui/button';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from './contracts';
import { useOpenDetail } from './detail-panel';
import { ArrowIcon, CloseIcon, SearchIcon } from './icons';
import { dollars, exact, exactDollars, monthDay } from './usage-format';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from './local-tools';
import { compactCount } from './overview-charts';
import { accountKey, accountTool, typeGroups, windowKey, windowsOf } from './report/flow-map';
import { duration, minutesOf, sessionKey } from './report/session-field';
import { ResetCountdown } from './reset-countdown';
import { groupsOf, tokensOf } from './report/groups';
import { percentText, useHighlight } from './viz';
import './entity.css';

const na = 'Not available';
type Link = { key: string; name: string; note: string; tool: LocalLogTool | null };
/** A name and its short value. The details show the full value when there is one. */
type Fact = [name: string, value: ReactNode, full?: string];
/** Rust counts the rate from all input, and sends its reason when there is none. */
const cacheRead = ({ inputCacheHitPercent: rate = null, cacheHitReason: reason = null }: LocalUsageView['tools'][number]): Fact => rate !== null ? ['Cache read', `${rate}%`] : reason ? ['Cache read', na, `${na}. ${reason}`] : ['Cache read', na];
const estimate = (name: string, micros: string | bigint | null): Fact => micros === null ? [name, na] : [name, dollars(micros), exactDollars(micros)];
/** One thing in the ontology: what it is, where it sits, what it measures and what it touches. */
export type Entity = { key: string; kind: string; name: string; tool: LocalLogTool | null; path: Link[]; value: string; unit: string; share: [bigint, bigint] | null; facts: Fact[]; related: { name: string; links: Link[] }[]; spark: { date: string; tokens: bigint | null }[]; left: number | null };
export type World = { view: LocalUsageView | null; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined> };

const days = (view: LocalUsageView, tool: LocalLogTool) => {
  const saved = new Map(view.buckets.filter(b => b.tool === tool).map(b => [b.startDate, BigInt(b.totalTokens)])), result: Entity['spark'] = [];
  for (let t = Date.parse(`${view.startDate}T00:00:00Z`), end = Date.parse(`${view.endDate}T00:00:00Z`); t <= end && result.length < 400; t += 86_400_000) { const date = new Date(t).toISOString().slice(0, 10); result.push({ date, tokens: saved.get(date) ?? null }); }
  return result;
};
/** The largest first. A part without a count has no place among them, so it stands after them. */
const bySize = <T extends { totalTokens: string | null }>(rows: T[]) => [...rows].sort((a, b) => a.totalTokens === null || b.totalTokens === null ? Number(a.totalTokens === null) - Number(b.totalTokens === null) : BigInt(b.totalTokens) > BigInt(a.totalTokens) ? 1 : BigInt(b.totalTokens) < BigInt(a.totalTokens) ? -1 : 0);

/** Every entity of the world in tree order. The dock, Find and the step keys read this one list. */
export function entitiesOf({ view, profiles, quotas }: World): Entity[] {
  const list: Entity[] = [];
  const account = (p: ProfileRecord): Link => ({ key: accountKey(p), name: p.label, note: 'Account', tool: accountTool(p) });
  const used: Link = { key: '', name: 'Used on this device', note: '', tool: null }, left: Link = { key: '', name: 'Left on your accounts', note: '', tool: null };
  if (view?.available) {
    const total = view.tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
    const local = (utc: string | null) => utc === null ? na : new Date(utc).toLocaleString('en-US', { timeZone: view.timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const toolLink = (tool: LocalLogTool): Link => ({ key: `tool:${tool}`, name: localLogToolNames[tool], note: 'Tool', tool });
    const count = (tokens: string | null) => tokens === null ? na : compactCount(BigInt(tokens));
    const modelLink = (m: LocalUsageView['models'][number]): Link => ({ key: `model:${m.tool}:${m.model}`, name: m.model, note: count(m.totalTokens), tool: m.tool });
    const projectLink = (p: LocalUsageView['projects'][number]): Link => ({ key: `project:${p.tool}:${p.project}`, name: p.project, note: count(p.totalTokens), tool: p.tool });
    const sessionLink = (s: LocalUsageView['sessions'][number]): Link => ({ key: sessionKey(s), name: local(s.endUtc), note: count(s.totalTokens), tool: s.tool });
    for (const t of view.tools) {
      const tokens = BigInt(t.totalTokens), own = <T extends { tool: LocalLogTool }>(rows: T[]) => rows.filter(r => r.tool === t.tool), spark = days(view, t.tool);
      const models = bySize(own(view.models)), projects = bySize(own(view.projects)), sessions = own(view.sessions);
      list.push({ key: `tool:${t.tool}`, kind: 'Tool', name: localLogToolNames[t.tool], tool: t.tool, path: [used], value: t.totalTokens, unit: 'tokens', share: [tokens, total], spark, left: null,
        facts: [estimate('Estimated value', t.estimatedValueUsdMicros), ['Days', `${spark.filter(d => d.tokens !== null && d.tokens > 0n).length} of ${spark.length}`], cacheRead(t)],
        related: [{ name: 'Models', links: models.map(modelLink) }, { name: 'Projects', links: projects.map(projectLink) }, { name: 'Sessions', links: sessions.map(sessionLink) }, { name: 'Accounts', links: profiles.filter(p => !p.archived && accountTool(p) === t.tool).map(account) }] });
      for (const m of models) {
        const amount = m.totalTokens === null ? null : BigInt(m.totalTokens), micros = m.estimatedValueUsdMicros === null ? null : BigInt(m.estimatedValueUsdMicros);
        list.push({ key: `model:${t.tool}:${m.model}`, kind: 'Model', name: m.model, tool: t.tool, path: [used, toolLink(t.tool)], value: m.totalTokens ?? '', unit: 'tokens', share: amount === null ? null : [amount, total], spark: [], left: null,
          facts: [estimate('Estimated value', micros), estimate('Per million tokens', micros === null || !amount ? null : micros * 1_000_000n / amount), ['Rank', amount === null ? na : `${view.models.filter(x => x.totalTokens !== null && BigInt(x.totalTokens) > amount).length + 1} of ${view.models.filter(x => x.totalTokens !== null).length}`]],
          related: [{ name: 'Tool', links: [toolLink(t.tool)] }, { name: 'Other models', links: models.filter(x => x.model !== m.model).map(modelLink) }] });
      }
      for (const p of projects) {
        const mine = sessions.filter(s => s.project === p.project);
        list.push({ key: `project:${t.tool}:${p.project}`, kind: 'Project', name: p.project, tool: t.tool, path: [used, toolLink(t.tool)], value: p.totalTokens, unit: 'tokens', share: [BigInt(p.totalTokens), total], spark: [], left: null,
          facts: [['Sessions', String(p.sessions)], ['Average session', p.sessions ? compactCount(BigInt(p.totalTokens) / BigInt(p.sessions)) : na], ['Last session', local(mine.reduce<string | null>((max, s) => s.endUtc && (!max || s.endUtc > max) ? s.endUtc : max, null))]],
          related: [{ name: 'Sessions', links: mine.map(sessionLink) }, { name: 'Other projects', links: projects.filter(x => x.project !== p.project).map(projectLink) }] });
      }
      for (const s of sessions) {
        const project = projects.find(p => p.project === s.project);
        list.push({ key: sessionKey(s), kind: 'Session', name: local(s.endUtc), tool: t.tool, path: [used, toolLink(t.tool), ...(project ? [projectLink(project)] : [])], value: s.totalTokens, unit: 'tokens', share: project ? [BigInt(s.totalTokens), BigInt(project.totalTokens)] : null, spark: [], left: null,
          facts: [['Duration', duration(minutesOf(s))], estimate('Estimated value', s.estimatedValueUsdMicros), ['Reasoning', s.reasoningTokens === null ? na : compactCount(BigInt(s.reasoningTokens))]],
          related: [{ name: 'Same project', links: sessions.filter(x => x.project !== null && x.project === s.project && x.key !== s.key).map(sessionLink) }] });
      }
    }
    for (const [kind, groups] of [['Token type', typeGroups(view)], ['Weekday', groupsOf(view, 'weekday')]] as const) for (const group of groups) if (group.key.startsWith('type:') && group.key !== 'type:unknown' || /^weekday:\d$/.test(group.key)) list.push({ key: group.key, kind, name: group.name, tool: null, path: [used], value: String(tokensOf(group)), unit: 'tokens', share: [tokensOf(group), total], spark: [], left: null,
      facts: [...group.parts].map(([tool, tokens]): [string, string] => [localLogToolNames[tool], `${compactCount(tokens)}, ${percentText(tokens, tokensOf(group))}`]), related: [{ name: 'Tools', links: [...group.parts.keys()].map(toolLink) }] });
  }
  for (const p of profiles.filter(x => !x.archived)) {
    const own = accountTool(p), windows = windowsOf(quotas[p.id]), lowest = windows.reduce<(typeof windows)[number] | null>((best, w) => !best || w.window.derivedRemainingPercent < best.window.derivedRemainingPercent ? w : best, null);
    const link = ({ limit, window }: (typeof windows)[number]): Link => ({ key: windowKey(p, limit, window.label), name: window.label, note: `${window.derivedRemainingPercent}%`, tool: own });
    const tool: Link[] = own ? [{ key: `tool:${own}`, name: localLogToolNames[own], note: 'Tool', tool: own }] : [];
    list.push({ key: accountKey(p), kind: 'Account', name: p.label, tool: own, path: [left], value: lowest ? String(lowest.window.derivedRemainingPercent) : '', unit: '% least left', share: null, spark: [], left: lowest?.window.derivedRemainingPercent ?? null,
      facts: windows.slice(0, 3).map(({ window }): [string, ReactNode] => [`${window.label} resets`, window.resetsAtUnix === null ? na : <ResetCountdown phrase resetsAtUnix={window.resetsAtUnix} />]), related: [{ name: 'Windows', links: windows.map(link) }, { name: 'Tool', links: tool }] });
    for (const w of windows) list.push({ key: windowKey(p, w.limit, w.window.label), kind: 'Window', name: w.window.label, tool: own, path: [left, account(p)], value: String(w.window.derivedRemainingPercent), unit: '% left', share: null, spark: [], left: w.window.derivedRemainingPercent,
      facts: [['Limit', w.name], ['Used', `${w.window.usedPercent}%`], ['Resets', w.window.resetsAtUnix === null ? na : <ResetCountdown phrase resetsAtUnix={w.window.resetsAtUnix} />]], related: [{ name: 'Other windows', links: windows.filter(x => x !== w).map(link) }, { name: 'Tool', links: tool }] });
  }
  return list;
}

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, select, textarea'));
const busy = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"]')].some(node => node.getClientRects().length > 0);

function Spark({ entity }: { entity: Entity }) {
  const max = entity.spark.reduce((m, d) => d.tokens !== null && d.tokens > m ? d.tokens : m, 0n);
  if (max === 0n) return null;
  const w = 100 / entity.spark.length;
  return <svg className="entity-spark" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={`Tokens per day, ${monthDay(entity.spark[0]!.date)} to ${monthDay(entity.spark.at(-1)!.date)}`}>{entity.spark.map((d, i) => d.tokens === null ? null : <rect key={d.date} x={i * w} width={Math.max(.2, w * .72)} y={32 - Number(d.tokens * 3200n / max) / 100} height={Number(d.tokens * 3200n / max) / 100} />)}</svg>;
}

/** The pinned entity. Its path goes up the tree, and its relations go sideways and down. */
export function EntityDock({ world, active }: { world: World; active: boolean }) {
  const { pin, setPin, setFocus } = useHighlight();
  const open = useOpenDetail();
  const list = pin === null ? [] : entitiesOf(world);
  const entity = pin === null ? null : list.find(e => e.key === pin) ?? null;
  const peers = entity ? list.filter(e => e.kind === entity.kind) : [];
  const at = peers.findIndex(e => e.key === entity?.key);
  const move = (by: number) => { const next = peers[(at + by + peers.length) % peers.length]; if (next) setPin(next.key); };
  const latest = useRef({ move, entity }); latest.current = { move, entity };
  // An entity that leaves the range does not stay pinned behind the page.
  useEffect(() => { if (pin !== null && !entity && world.view) setPin(null); }, [pin, entity === null, world.view === null]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || busy() || !latest.current.entity) return;
      if (event.key === 'Escape') { setFocus(null); setPin(null); } else if (event.key === '[') latest.current.move(-1); else if (event.key === ']') latest.current.move(1); else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, setPin, setFocus]);
  if (!entity) return null;
  const value = entity.value === '' ? na : entity.unit === 'tokens' ? compactCount(BigInt(entity.value)) : `${entity.value}%`;
  const link = (l: Link) => <button key={l.key} type="button" data-entity-link={l.key} onClick={() => { setFocus(null); setPin(l.key); }} onMouseEnter={() => setFocus(l.key)} onMouseLeave={() => setFocus(null)}><bdi>{l.name}</bdi><small>{l.note}</small></button>;
  const details = () => open({ label: `${entity.name} details`, title: <bdi>{entity.name}</bdi>, content: <dl className="detail-rows"><dt>Kind</dt><dd>{entity.kind}</dd><dt>{entity.unit === 'tokens' ? 'Tokens' : 'Left'}</dt><dd>{entity.value === '' ? na : entity.unit === 'tokens' ? exact.format(BigInt(entity.value)) : `${entity.value}%, derived`}</dd>{entity.share && <><dt>Share</dt><dd>{percentText(...entity.share)} of {exact.format(entity.share[1])}</dd></>}
    {entity.facts.map(([name, fact, full]) => <span className="detail-row-pair" key={name}><dt>{name}</dt><dd>{full ?? fact}</dd></span>)}{world.view && !['Account', 'Window'].includes(entity.kind) && <><dt>Dates</dt><dd>{world.view.startDate} to {world.view.endDate}, days in {world.view.timeZone}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {world.view.scannerVersions.join(', ') || na}</dd></>}</dl> });
  return <aside className="entity-dock" aria-label={`${entity.kind}: ${entity.name}`} data-entity-dock={entity.key} data-tint={entity.tool ? localLogToolTints[entity.tool] : undefined} data-attention={entity.left !== null && entity.left <= 10 ? 'low' : undefined}>
    <div className="entity-dock-who"><nav aria-label="Path"><ol>{entity.path.map(step => <li key={step.name}>{step.key ? <button type="button" onClick={() => setPin(step.key)}><bdi>{step.name}</bdi></button> : <span>{step.name}</span>}</li>)}<li><span>{entity.kind}</span></li></ol></nav><h2><i aria-hidden="true" /><bdi>{entity.name}</bdi></h2></div>
    <button type="button" className="entity-dock-value" aria-haspopup="dialog" aria-label={`${entity.name}: ${entity.value === '' ? na : entity.unit === 'tokens' ? `${exact.format(BigInt(entity.value))} tokens` : `${entity.value}${entity.unit}`}`} onClick={details}><b>{value}</b><small>{entity.share ? `${percentText(...entity.share)} of ${entity.kind === 'Session' ? 'project' : 'tokens'}` : entity.unit === 'tokens' ? 'tokens' : entity.unit.slice(2)}</small>
      {entity.share && <span className="entity-dock-bar" aria-hidden="true"><i style={{ width: `${entity.share[1] > 0n ? Math.min(100, Number(entity.share[0] * 10_000n / entity.share[1]) / 100) : 0}%` }} /></span>}</button>
    <dl className="entity-dock-facts">{entity.facts.map(([name, fact]) => <div key={name}><dt>{name}</dt><dd>{fact}</dd></div>)}</dl>
    <Spark entity={entity} />
    <div className="entity-dock-related">{entity.related.filter(group => group.links.length > 0).map(group => <div key={group.name} role="group" aria-label={group.name}><span>{group.name}</span>{group.links.slice(0, 4).map(link)}{group.links.length > 4 && <small>+{group.links.length - 4}</small>}</div>)}</div>
    <div className="entity-dock-actions">{peers.length > 1 && <><Button variant="ghost" aria-label={`Previous ${entity.kind.toLowerCase()}`} title="[" onClick={() => move(-1)}>←</Button><span>{at + 1} / {peers.length}</span><Button variant="ghost" aria-label={`Next ${entity.kind.toLowerCase()}`} title="]" onClick={() => move(1)}>→</Button></>}<Button variant="ghost" aria-label="Unpin" title="Esc" data-entity-unpin onClick={() => { setFocus(null); setPin(null); }}><CloseIcon /></Button></div>
  </aside>;
}

type Found = { id: string; kind: string; name: string; note: string; tool: LocalLogTool | null; run: () => void };
/** Find: every entity and every view, one list, arrow keys and Enter. */
export function Find({ world, sections, active, shown, onShown: setShown, onSection, onEntity }: { world: World; sections: { id: string; name: string }[]; active: boolean; shown: boolean; onShown: (shown: boolean) => void; onSection: (id: string) => void; onEntity: (kind: string) => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const { setPin, setFocus } = useHighlight();
  // The query clears as Find closes and opens before the paint, so a fast key never joins an old query.
  const close = () => { dialog.current?.close(); setShown(false); setQuery(''); setIndex(0); };
  useLayoutEffect(() => { const node = dialog.current; if (shown && node && !node.open) node.showModal(); }, [shown]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase(), combo = key === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
      if (event.defaultPrevented || busy() || !(combo || key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !typing(event.target))) return;
      event.preventDefault(); setShown(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
  const all: Found[] = !shown ? [] : [
    ...entitiesOf(world).map(e => ({ id: e.key, kind: e.kind, name: e.name, note: e.value === '' ? na : e.unit === 'tokens' ? compactCount(BigInt(e.value)) : `${e.value}%`, tool: e.tool, run: () => { setFocus(null); setPin(e.key); onEntity(e.kind); } })),
    ...sections.map((s, i) => ({ id: s.id, kind: 'View', name: s.name, note: i < 9 ? String(i + 1) : i === 9 ? '0' : '', tool: null, run: () => onSection(s.id) })),
  ];
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter(item => words.every(word => `${item.kind} ${item.name} ${item.tool ? localLogToolNames[item.tool] : ''}`.toLocaleLowerCase().includes(word))).slice(0, 60);
  const now = Math.min(index, Math.max(0, found.length - 1));
  useEffect(() => { options.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [now]);
  const run = (item: Found | undefined) => { if (!item) return; close(); item.run(); };
  return <dialog ref={dialog} className="find" aria-label="Find" data-find onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>{shown && <>
      <label className="find-input"><SearchIcon /><span className="sr-only">Find</span><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="find-options" aria-activedescendant={found[now] ? `find-${now}` : undefined} autoComplete="off" spellCheck={false} placeholder="Tool, model, project, session, account" value={query}
        onChange={event => { setQuery(event.target.value); setIndex(0); }} onKeyDown={event => { if (event.key === 'ArrowDown') setIndex(Math.min(found.length - 1, now + 1)); else if (event.key === 'ArrowUp') setIndex(Math.max(0, now - 1)); else if (event.key === 'Enter') run(found[now]); else return; event.preventDefault(); }} /></label>
      <ul id="find-options" ref={options} role="listbox" aria-label="Results">{found.map((item, i) => <li key={item.id} id={`find-${i}`} role="option" aria-selected={i === now} data-tint={item.tool ? localLogToolTints[item.tool] : undefined} data-find-option={item.id} onMouseMove={() => setIndex(i)} onClick={() => run(item)}><span>{item.kind}</span><i aria-hidden="true" data-none={item.tool ? undefined : ''} /><bdi>{item.name}</bdi><small>{item.note}</small>{i === now && <ArrowIcon />}</li>)}</ul>
      {found.length === 0 && <p role="status">No match</p>}</>}</dialog>;
}
