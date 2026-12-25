import type { LocalUsageView } from '../contracts';
import { localLogToolNames, type LocalLogTool } from '../local-tools';

/** Shares a whole count among exact weights by the largest remainder. The parts sum to the count. */
export function apportion(weights: bigint[], count: number): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0n);
  if (total <= 0n || count <= 0) return weights.map(() => 0);
  const n = BigInt(count);
  const parts = weights.map(w => Number(w * n / total));
  let left = count - parts.reduce((sum, p) => sum + p, 0);
  const order = weights.map((w, index) => ({ index, rest: w * n % total }))
    .sort((a, b) => a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1);
  for (const { index } of order) { if (left-- <= 0) break; parts[index]!++; }
  return parts;
}

/** The smallest unit of 1, 2 or 5 times a power of ten that gives at most this many squares. */
export function squareUnit(total: bigint, most = 400n) {
  for (let unit = 1n; ; unit *= 10n) {
    for (const step of [1n, 2n, 5n]) {
      const size = unit * step;
      if ((total + size / 2n) / size <= most) return size;
    }
  }
}

export type Mode = 'all' | 'tool' | 'model' | 'project' | 'weekday';
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export type Group = { key: string; name: string; tool: LocalLogTool | null; parts: Map<LocalLogTool, bigint>; members: { name: string; tokens: bigint }[] };

const add = (map: Map<LocalLogTool, bigint>, tool: LocalLogTool, tokens: bigint) => map.set(tool, (map.get(tool) ?? 0n) + tokens);
export const tokensOf = (group: Group) => [...group.parts.values()].reduce((sum, t) => sum + t, 0n);
const byTokens = <T extends { tokens: bigint; name: string }>(a: T, b: T) => a.tokens === b.tokens ? a.name.localeCompare(b.name) : a.tokens > b.tokens ? -1 : 1;

// The groups of one grouping. Each tool's tokens are fully placed, so every square of the tool has a group.
export function groupsOf(view: LocalUsageView, mode: Mode, most = 6): Group[] {
  const tools = view.tools.map(t => ({ tool: t.tool, total: BigInt(t.totalTokens) }));
  if (mode === 'all') return [{ key: 'unit:all', name: 'All tools', tool: null, parts: new Map(tools.map(t => [t.tool, t.total])), members: [] }];
  if (mode === 'tool') return tools.map(t => ({ key: `tool:${t.tool}`, name: localLogToolNames[t.tool], tool: t.tool, parts: new Map([[t.tool, t.total]]), members: [] }));
  const groups: Group[] = [];
  const other: Group = { key: `unit:other:${mode}`, name: 'Other', tool: null, parts: new Map(), members: [] };
  if (mode === 'weekday') {
    const days = weekdays.map((name, index) => ({ key: `weekday:${index}`, name, tool: null, parts: new Map<LocalLogTool, bigint>(), members: [] }));
    for (const bucket of view.buckets) add(days[(new Date(`${bucket.startDate}T00:00:00Z`).getUTCDay() + 6) % 7]!.parts, bucket.tool, BigInt(bucket.totalTokens));
    groups.push(...days);
    // Tokens without a saved day stay visible as their own group.
    for (const t of tools) {
      const dated = days.reduce((sum, day) => sum + (day.parts.get(t.tool) ?? 0n), 0n);
      if (t.total > dated) groups.push({ key: `weekday:none:${t.tool}`, name: `${localLogToolNames[t.tool]}, no day`, tool: t.tool, parts: new Map([[t.tool, t.total - dated]]), members: [] });
    }
    return groups.filter(g => tokensOf(g) > 0n);
  }
  const named = mode === 'model'
    ? view.models.filter(m => m.totalTokens !== null && BigInt(m.totalTokens) > 0n).map(m => ({ key: `model:${m.tool}:${m.model}`, name: m.model, tool: m.tool, tokens: BigInt(m.totalTokens!) }))
    : view.projects.filter(p => BigInt(p.totalTokens) > 0n).map(p => ({ key: `project:${p.tool}:${p.project}`, name: p.project, tool: p.tool, tokens: BigInt(p.totalTokens) }));
  named.sort(byTokens);
  named.forEach((entry, index) => {
    if (index < most) groups.push({ key: entry.key, name: entry.name, tool: entry.tool, parts: new Map([[entry.tool, entry.tokens]]), members: [] });
    else { add(other.parts, entry.tool, entry.tokens); other.members.push({ name: entry.name, tokens: entry.tokens }); }
  });
  for (const t of tools) {
    const placed = named.filter(n => n.tool === t.tool).reduce((sum, n) => sum + n.tokens, 0n);
    if (t.total <= placed) continue;
    // Projects keep one group per tool for tokens outside projects. Models put unnamed tokens in Other.
    if (mode === 'project') groups.push({ key: `project:${t.tool}:`, name: `${localLogToolNames[t.tool]}, no project`, tool: t.tool, parts: new Map([[t.tool, t.total - placed]]), members: [] });
    else { add(other.parts, t.tool, t.total - placed); other.members.push({ name: `${localLogToolNames[t.tool]}, no model`, tokens: t.total - placed }); }
  }
  if (other.parts.size) groups.push(other);
  return groups;
}
export const isOther = (group: Group) => group.key.startsWith('unit:other:');
