import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { localLogToolTints, type LocalLogTool } from '../local-tools';
import { compactCount } from '../overview-charts';
import { Rings, windowKey, windowsOf } from '../report/flow-map';
import { ResetCountdown } from '../reset-countdown';
import { oneScreen } from './bar';
import { percentText, relates, useHighlight, usePin } from '../viz';
import { Roll } from './roll';

const exact = new Intl.NumberFormat('en-US');
/** The start that every name shares, up to a separator. A list of folders repeats it, so the row leaves it out and its title keeps the full name. */
export function shared(names: string[]) {
  if (names.length < 2) return 0;
  let n = 0; while (names.every(name => n < name.length && name[n] === names[0]![n])) n++;
  while (n > 0 && !/[-/\\]/.test(names[0]![n - 1]!)) n--;
  return names.some(name => name.length <= n) ? 0 : n;
}
type Row = { key: string; name: string; tool: LocalLogTool; tokens: bigint };
/** A ranked list. Each row moves to its new rank, its line to its new length and its digits to the new value. */
function Ranked({ title, rows, total, most, ink, onAll }: { title: string; rows: Row[]; total: bigint; most: number; ink?: (key: string) => string; onAll: () => void }) {
  const { focus, setFocus } = useHighlight(), { pin, toggle } = usePin();
  const sorted = [...rows].filter(r => r.tokens > 0n).sort((a, b) => a.tokens === b.tokens ? a.name.localeCompare(b.name) : a.tokens > b.tokens ? -1 : 1), shown = sorted.slice(0, most), top = shown[0]?.tokens ?? 1n;
  // A pinned row stays in the list, also when its rank is below the last shown one.
  const held = sorted.slice(most).find(r => r.key === pin); if (held && shown.length) shown[shown.length - 1] = held;
  const cut = title === 'Projects' ? shared(sorted.map(r => r.name)) : 0;
  const rank = new Map(shown.map((r, i) => [r.key, i]));
  return <section className="side-list" aria-label={title} data-side={title.toLowerCase()}><h2><button type="button" onClick={onAll}>{title}</button>{sorted.length > most && <small>{sorted.length}</small>}</h2>
    {shown.length ? <div className="side-rows" style={{ '--rows': shown.length } as React.CSSProperties}>{[...shown].sort((a, b) => a.key < b.key ? -1 : 1).map(r => { const step = ink?.(r.key); return <button key={r.key} type="button" className="side-row" data-tint={localLogToolTints[r.tool]} data-step={step?.split(':')[1]} data-other={step === 'other' ? '' : undefined} data-side-row={r.key} aria-pressed={pin === r.key} data-dim={relates(focus, r.key, r.tool) ? undefined : ''} style={{ '--at': rank.get(r.key) } as React.CSSProperties} title={`${r.name}: ${exact.format(r.tokens)} tokens`}
      onMouseEnter={() => setFocus(r.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(r.key)} onBlur={() => setFocus(null)} onClick={() => toggle(r.key)}><i aria-hidden="true" /><bdi>{r.name.slice(cut)}</bdi><b><Roll text={compactCount(r.tokens)} /></b><small>{percentText(r.tokens, total)}</small><em aria-hidden="true" style={{ transform: `scaleX(${Number(r.tokens * 1000n / top) / 1000})` }} /></button>; })}</div> : <p className="side-empty">Not available</p>}</section>;
}

type Props = { view: LocalUsageView; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>; gate: LocalLogTool | null; ink: (key: string) => string; onScene: (scene: 'parts' | 'left', by?: 'model' | 'project' | 'squares') => void; showingWindows: boolean; children?: React.ReactNode };
/** What is always on screen beside the stage: the ranked models and projects, and what is left. */
export function Side({ view, profiles, quotas, gate, ink, onScene, showingWindows, children }: Props) {
  const { focus, setFocus, pin, setPin } = useHighlight();
  const openWindow = (source: HTMLElement, key: string) => {
    onScene('left', 'squares');
    const selected = showingWindows && pin === key ? null : key;
    setPin(selected);
    // In the scrolling layout the sidebar sits *below* the chart. Return
    // to the exact reading, not the previous scroll position in the list.
    if (selected && !matchMedia(oneScreen).matches) requestAnimationFrame(() => {
      const selector = `[data-stage-label="v:${CSS.escape(selected)}"]`;
      const value = source.closest('[data-overview]')?.querySelector<HTMLButtonElement>(selector);
      value?.focus({ preventScroll: true });
      value?.scrollIntoView({ block: 'center' });
    });
  };
  const total = view.tools.reduce((s, t) => s + BigInt(t.totalTokens), 0n);
  const models = view.models.filter(m => m.totalTokens !== null).map(m => ({ key: `model:${m.tool}:${m.model}`, name: m.model, tool: m.tool, tokens: BigInt(m.totalTokens!) })), projects = view.projects.map(p => ({ key: `project:${p.tool}:${p.project}`, name: p.project, tool: p.tool, tokens: BigInt(p.totalTokens) }));
  const windows = profiles.filter(p => p.connectionState === 'connected').flatMap(profile => windowsOf(quotas[profile.id]).map(w => ({ profile, ...w, key: windowKey(gate, profile.id, w.limit, w.window.label) })));
  return <aside className="side" aria-label="Ranked" data-side-panel>
    <Ranked title="Models" rows={models} total={total} most={7} ink={ink} onAll={() => onScene('parts', 'model')} />
    <Ranked title="Projects" rows={projects} total={total} most={5} onAll={() => onScene('parts', 'project')} />
    <section className="side-list side-left" aria-label="Left" data-side="left"><h2><button type="button" onClick={() => onScene('left')}>Left</button></h2>
      {children ?? (windows.length ? <div className="side-gauges">{windows.map(({ profile, name, window, key }, i) => { const v = window.derivedRemainingPercent;
        const freshness = quotas[profile.id]?.freshness;
        const state = freshness === 'stale' ? 'Stale' : freshness !== 'fresh' ? 'Age unknown' : window.resetState === 'due' || window.resetState === 'unconfirmed' ? 'Reset unconfirmed' : window.resetsAtUnix === null ? 'Reset unknown' : null;
        return <button key={`${key}:${i}`} type="button" className="side-gauge" aria-label={`${profile.label}, ${name}, ${window.label}: ${v}% left${state ? `, ${state}` : ''}`} aria-pressed={pin === key} data-attention={v <= 10 ? 'low' : v <= 25 ? 'warn' : undefined} data-dim={relates(focus, key, gate) ? undefined : ''} data-side-window={key} onMouseEnter={() => setFocus(key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(key)} onBlur={() => setFocus(null)} onClick={event => openWindow(event.currentTarget, key)}>
        <Rings windows={[window]} size={34} /><span><b><bdi>{profile.label}</bdi></b><small>{window.label} · {state ?? <ResetCountdown resetsAtUnix={window.resetsAtUnix} />}</small></span><strong>{v}<span className="overview-dim">%</span></strong></button>; })}</div> : <p className="side-empty">Not available</p>)}</section>
  </aside>;
}
