import { useMemo, useState } from 'react';
import type { LocalUsageDays, LocalUsageRange } from './contracts';
import { scopeView, useLocalUsage } from './local-usage';
import type { LocalLogTool } from './local-tools';
import { addDays, span } from './stage/facts';
import { useRange } from './stage/range';

type Dates = { since: string; until: string };
/** The saved usage of the chosen period, history and tool, with the period before it and the whole year. */
export function useUsage(active: boolean) {
  const [days, setDays] = useState<number>(30), [custom, setCustom] = useState<Dates | null>(null), [dragging, setDragging] = useState(false);
  const range: LocalUsageRange = custom ?? { days: days as LocalUsageDays };
  const { view: combined, failed, settled } = useRange(active, range);
  const [selection, selectScope] = useState<string | null>(null);
  // Keep combined history selected when overlap or mixed time zones prevent proving a sum (OU-DUP-006).
  // Separate accounting generations (legacy alongside grouped/additional) cannot be combined, so open
  // a named dated folder with saved usage while keeping the Saved history selector visible.
  const separate = combined && !combined.available ? combined.scopes.filter(s => s.timeZone !== null) : [];
  const mixed = separate.some(s => s.kind === 'legacy') && separate.some(s => s.kind !== 'legacy');
  const best = separate.filter(s => s.totalTokens !== null && /^\d+$/.test(s.totalTokens) && BigInt(s.totalTokens) > 0n).sort((a, b) => BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : BigInt(b.totalTokens!) < BigInt(a.totalTokens!) ? -1 : 0)[0] ?? separate[0];
  const source = selection ? separate.find(s => s.id === selection) : mixed ? best : undefined, history = source?.id ?? 'combined';
  const own = useLocalUsage(active && !!source, range, 'day', history), view = source ? own.view : combined;
  const { view: year } = useLocalUsage(active, { days: 365 }, 'day', history, true);
  const length = view?.dated ? span(view.startDate, view.endDate) : days;
  const { view: before } = useLocalUsage(active, view?.dated && settled && !dragging ? { since: addDays(view.startDate, -length), until: addDays(view.startDate, -1) } : null, 'day', history, true);
  const [choice, setTool] = useState<LocalLogTool | null>(null), tools = year?.available && year.tools.length ? year.tools.map(t => t.tool) : view?.available ? view.tools.map(t => t.tool) : [], tool = choice && tools.includes(choice) ? choice : null;
  const used = useMemo(() => view && scopeView(view, tool), [view, tool]), previous = useMemo(() => before && scopeView(before, tool), [before, tool]);
  return { days, setDays, custom, setCustom, dragging, setDragging, range, settled, combined, separate, source, history, selectScope, view, failed: failed || !!source && own.failed, year, length, tools, tool, setTool, used, previous };
}
