import type { ReactNode } from 'react';
import type { AgentActivity, LocalSession, LocalUsageView } from '../contracts';
import { Mark, type Detail } from '../detail-panel';
import { monthDay } from '../local-usage';
import { allTools, localLogToolNames, localLogToolTints, type LocalLogTool } from '../local-tools';
import { TipRow, TipTitle, percentText, relates } from '../viz';
import { addDays, at, type Facts } from './facts';
import type { Area, Picture, Target } from './field';
import { pixels } from './glyphs';
import { blank, px, rack, side } from './keys';
import type { Capacity } from '../workbench/use-capacity';
import type { Limit } from './left';
import { tokenUnit, valueUnit, type Unit } from './measure';

// The first picture and what every picture shares. The other pictures load after the first one is on the screen.
export type SceneId = 'total' | 'parts' | 'days' | 'map' | 'clock' | 'week' | 'year' | 'timeline' | 'sessions' | 'left' | 'table';
export type Measure = 'tokens' | 'duration' | 'value';
/** What a pointer finds. A tip that takes work to build is a function, so a drag does not build one for each mark. */
export type Hit = { tip: ReactNode | (() => ReactNode); run?: (() => void) | undefined; area?: Area; /** The keys do not light up under the pointer. */ quiet?: boolean; /** What the middle of a ring shows for this part, and where its hand points. */ hub?: [string, string, number] };
export type Label = {
  id: string; x: number; y: number; /** How much of its own size a label moves back, from 0 to 1. */ ax?: number; ay?: number;
  look?: 'axis' | 'lane' | 'cover' | 'tag' | 'quad' | 'hub' | 'window' | 'info' | 'title' | 'price'; width?: number; height?: number; node?: ReactNode | ((over: Hit | null) => ReactNode);
  focus?: string; pin?: string; name?: string; exact?: string; low?: boolean; run?: () => void;
};
export type Layout = Picture & {
  labels: Label[]; hits: Hit[]; /** The display under the board. */ caption: ReactNode; /** What one key stands for, and the other marks. */ unit?: ReactNode; /** The names on the lower rim, when a picture has its own. */ legend?: ReactNode; /** The tokens of each tool in this picture, when it shows other days or hours than the period. */ amounts?: Map<LocalLogTool, bigint>;
  /** A card beside the keys, or under them on a phone. A gate covers the board until something is turned on. */ side?: { kind: 'list' | 'stats' | 'gate'; node: ReactNode; /** The edge it stands at, and its width. */ at?: 'start' | 'end'; width?: number }; /** Controls of this picture, beside the picture names. */ extra?: ReactNode;
  summary: string; head: [string, string]; rows: [string, string][]; /** Another sort is another picture, so its keys fly. */ sort?: string; /** True while the board has nothing to show yet. */ waits?: boolean; /** The least height that keeps the keys readable. */ need?: number;
};
/** What the reader picked inside a picture: a record, a week before this one, a work block, or a day of a fingerprint. */
export type Spot = { record: number; week: number; block: string | null; moment: string };
export type Scope = {
  w: number; h: number; view: LocalUsageView; previous: LocalUsageView | null; year: LocalUsageView | null; facts: Facts; pin: string | null; tool: LocalLogTool | null; measure: Measure; today: string | null; when: (time: Date) => string;
  /** True when a part in view has tokens and no estimate. */ missing?: boolean; /** The days with tokens and no estimate. */ gaps?: Set<string>;
  colour: 'tools' | 'models' | 'tokens'; column: 'weekday' | 'week' | 'month'; day: string | null; ink: (model: string) => string;
  /** The last day that a replay has reached. */ cut?: string | null; /** Keeps the first value of a scale while a replay runs, so the keys do not change their worth. */ hold: <T>(name: string, value: T) => T;
  /** The records of Usage: the sessions after the filters, the visible time and the place of each session. */
  records?: { list: LocalSession[]; from: number; to: number; slots: Map<string, number>; pool: number; names: (project: string) => string };
  /** The saved limits and the work blocks, for the pictures that set usage beside them. */ limits?: Limit[]; work?: Pick<Capacity, 'reports' | 'change' | 'pending'>; now?: number;
  /** What the sessions do now. Undefined while it loads. */ agents?: { view: AgentActivity | undefined; set: (view: AgentActivity) => void };
  spot?: Spot; put?: (next: Partial<Spot>) => void; /** Shows these days as columns, with a way back. */ unfold?: (from: string, to: string) => void;
  toggle: (key: string) => void; select: (from: string, to: string) => void; open: (detail: Detail) => void; go: (scene: SceneId, option?: string, day?: string) => void;
};

export const na = 'Not available', noUsage = 'No saved local usage for these dates';
export const phone = (w: number) => w < 620;
export const unitOf = (s: Scope): Unit => s.measure === 'value' ? valueUnit : tokenUnit;
export const sum = (rows: Iterable<bigint>) => { let out = 0n; for (const v of rows) out += v; return out; };
export const tint = (tool: LocalLogTool) => `${localLogToolTints[tool]}:0`;
export const none = (w: number, h: number, caption: ReactNode): Layout => ({ targets: [], lines: [], bed: blank(w, h), labels: [], hits: [], caption, summary: '', head: ['', ''], rows: [] });
/** The board before there is anything to show. */
export const waiting = (w: number, h: number, says: ReactNode = null): Layout => ({ ...none(w, h, says), waits: true });
export const source = (view: LocalUsageView) => <><dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd><dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || na}</dd></>;
export const toolRows = (parts: Iterable<readonly [LocalLogTool, bigint]>, u: Unit) => [...parts].filter(p => p[1] > 0n).map(([tool, v]) => <TipRow key={tool} tint={localLogToolTints[tool]} name={localLogToolNames[tool]} value={u.exact(v)} />);
export const range = (from: string, to: string) => from === to ? monthDay(from) : `${monthDay(from)} to ${monthDay(to)}`;
/** The tokens of each tool in all these cells. */
export const amountsOf = (cells: Iterable<Map<LocalLogTool, bigint>>) => { const out = new Map<LocalLogTool, bigint>(); for (const cell of cells) for (const [tool, v] of cell) out.set(tool, (out.get(tool) ?? 0n) + v); return out; };
/** What one key stands for. */
export const oneKey = (unit: bigint, u: Unit) => <><i className="unit-key" />One key, {u.compact(unit)}{u.value ? '' : ' tokens'}</>;

export type Part = { key: string; name: string; tool: LocalLogTool; tokens: bigint; ink: string };
/** The parts of a selection in one fixed order: the models of each tool, and one part for its tokens with no model. */
export function partsOf(view: Pick<LocalUsageView, 'tools' | 'models'>, ink: (model: string) => string): Part[] {
  return allTools.flatMap(tool => view.tools.filter(t => t.tool === tool).flatMap(t => {
    const models = view.models.filter(m => m.tool === tool && m.totalTokens !== null && BigInt(m.totalTokens) > 0n).map((m): Part => ({ key: `model:${tool}:${m.model}`, name: m.model, tool, tokens: BigInt(m.totalTokens!), ink: ink(`model:${tool}:${m.model}`) })).sort((a, b) => a.tokens === b.tokens ? a.key < b.key ? -1 : 1 : a.tokens > b.tokens ? -1 : 1);
    const rest = BigInt(t.totalTokens) - sum(models.map(m => m.tokens));
    return rest > 0n ? [...models, { key: `tool:${tool}`, name: models.length ? `${localLogToolNames[tool]}, no model` : localLogToolNames[tool], tool, tokens: rest, ink: models.length ? 'other' : tint(tool) }] : models;
  }));
}
/** Saved zeros are a value, so only a period without any tool or with a missing value has no total. */
const zeros = (s: Scope) => s.view.tools.length > 0 && !(s.measure === 'value' && s.missing);
export const toolsOf = (parts: Part[]) => allTools.flatMap(tool => { const v = sum(parts.filter(p => p.tool === tool).map(p => p.tokens)); return v > 0n ? [[tool, v] as const] : []; });

/** The total, written in keys. A key on the border of two tools has both colours. */
export function total(s: Scope): Layout {
  const { w, h, view } = s, u = unitOf(s), parts = partsOf(view, s.ink), all = sum(parts.map(p => p.tokens));
  if (!parts.length && !zeros(s)) return none(w, h, u.value && s.missing ? na : noUsage);
  const { out, columns } = pixels(u.compact(all)), on = out.filter(p => p.on).sort((a, b) => a.x - b.x || a.y - b.y), tools = parts.length ? toolsOf(parts) : view.tools.map(t => [t.tool, 0n] as const), W = w - 16, H = h - 16, least = Math.max(20, columns);
  let best = { pitch: 1, across: least, down: 7, rest: Infinity };
  for (let c = least; c < least + 9; c++) { const pitch = px(Math.min(W / c, H / 9)), across = Math.floor(W / pitch), down = Math.floor(H / pitch), rest = (W - across * pitch) / W + (H - down * pitch) / H + (c - 20) * .012; if (rest < best.rest) best = { pitch, across, down, rest }; }
  const { pitch, across, down } = best, x0 = 8 + (W - across * pitch) / 2, y0 = 8 + (H - down * pitch) / 2, ox = x0 + Math.floor((across - columns) / 2) * pitch, oy = y0 + Math.floor((down - 7) / 2) * pitch, size = side(pitch), bed: Layout['bed'] = [];
  rack(bed, x0, y0, across, down, pitch);
  const share = (v: bigint) => all ? Number(v * 1_000_000n / all) / 1_000_000 * on.length : 0, high = new Map<number, number>();
  for (const p of on) high.set(p.x, (high.get(p.x) ?? 0) + 1);
  let end = 0; const edges = tools.map(([tool, v]) => ({ tool, from: end, to: end += share(v) }));
  end = 0; const steps = parts.map(p => ({ p, to: end += share(p.tokens) })), pinned = s.pin?.startsWith('model:');
  let before = 0, last = -1, mixed: { tool: LocalLogTool; v: number }[] = [];
  const targets = on.map((p, k): Target => {
    if (p.x !== last) {
      before += high.get(last) ?? 0; last = p.x;
      const all = edges.map(e => ({ tool: e.tool, v: Math.min(e.to, before + high.get(p.x)!) - Math.max(e.from, before) })).filter(e => e.v > .02), two = [...all].sort((a, b) => b.v - a.v).slice(0, 2);
      mixed = all.filter(e => two.includes(e));
    }
    const part = steps.find(e => e.to >= k + .5)?.p ?? parts.at(-1) ?? { key: null, tool: null, ink: 'other' }, [a, b] = mixed;
    return { id: `${p.x},${p.y}`, x: ox + (p.x + .5) * pitch, y: oy + (p.y + .5) * pitch, s: size, ink: pinned || !a ? part.ink : tint(a.tool), ...(b && !pinned ? { split: { ink: tint(b.tool), at: a!.v / (a!.v + b.v) } } : {}), key: part.key, tool: part.tool };
  });
  const area = { x: ox, y: oy, w: columns * pitch, h: 7 * pitch }, name = `${u.exact(all)} ${u.word}`;
  const details = () => s.open({ label: `${u.Word} details`, title: u.Word, content: <dl className="detail-rows"><dt>Exact value</dt><dd>{u.exact(all)}</dd>{tools.map(([tool, v]) => <span className="detail-row-pair" key={tool}><dt>{localLogToolNames[tool]}</dt><dd>{u.exact(v)}, {percentText(v, all)}</dd></span>)}{source(view)}</dl> });
  return { targets, bed, lines: [], hits: [{ area, quiet: true, run: details, tip: () => <><TipTitle>{range(view.startDate, view.endDate)}</TipTitle>{[...parts].sort((a, b) => b.tokens > a.tokens ? 1 : -1).slice(0, 8).map(p => <PartRow key={p.key} part={p} u={u} />)}{parts.length > 1 && <TipRow strong name="Total" value={u.exact(all)} />}</> }],
    caption: <><b>{u.exact(all)}</b> {u.word}, {range(view.startDate, view.endDate)}</>, summary: name, head: ['Tool', u.Word], rows: tools.map(([tool, v]) => [localLogToolNames[tool], u.exact(v)]),
    labels: [{ id: 'number', x: area.x, y: area.y, look: 'cover', width: area.w, height: area.h, name, exact: String(all), run: details }] };
}
/** One part in a tip, with the lamp of its own colour. */
export const PartRow = ({ part, u }: { part: Part; u: Unit }) => <TipRow ink={part.ink} name={<bdi>{part.name}</bdi>} value={u.exact(part.tokens)} />;

/** The tools on the lower rim. A tool here is also its filter. */
export function Legend({ all, view, amounts, tool, u, onTool }: { /** Every tool of the period. */ all: LocalUsageView; /** The selection. */ view: LocalUsageView; amounts?: Map<LocalLogTool, bigint> | undefined; tool: LocalLogTool | null; u: Unit; /** Null when the saved history cannot be split by tool. */ onTool: ((tool: LocalLogTool | null) => void) | null }) {
  const shown = amounts ?? new Map(view.tools.map(t => [t.tool, BigInt(t.totalTokens)] as const)), whole = sum(shown.values());
  return <>{all.tools.map(({ tool: id }) => {
    const own = view.tools.some(t => t.tool === id), v = shown.get(id) ?? null;
    return <button key={id} type="button" className="rim-tool" data-dim={own ? undefined : ''} aria-pressed={tool === id} disabled={!onTool} onClick={() => onTool?.(tool === id ? null : id)}><i className="lamp" data-tint={localLogToolTints[id]} aria-hidden="true" /><span>{localLogToolNames[id]}</span>{v !== null && <><b>{u.compact(v)}</b><small>{percentText(v, whole)}</small></>}</button>;
  })}</>;
}

/** An estimate that some part in view lacks is named in every caption of the value view. */
export const marked = (s: Scope, out: Layout): Layout => s.measure === 'value' && s.missing ? { ...out, caption: <>{out.caption}<Mark>Incomplete</Mark></> } : out;
/** True when a key belongs to the entity in focus, or when the data cannot tell them apart. */
export const lit = (focus: string | null) => focus === null ? null : (t: { key?: string | null; tool?: string | null; group?: string }) => !t.key || t.key === 'day' || (t.group && focus.startsWith('project:') ? t.group === focus : relates(focus, t.key, t.tool));
export const lastDay = (from: string, step: number, end: string) => { const last = addDays(from, step - 1); return at(last) > at(end) ? end : last; };
