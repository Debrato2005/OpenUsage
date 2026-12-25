import { allTools, localLogToolNames, type LocalLogTool } from '../local-tools';

export type Bucket = { startDate: string; tool: LocalLogTool; totalTokens: string; retained?: boolean };
export type Day = { date: string; total: bigint | null; tools: Map<LocalLogTool, bigint>; retained: boolean };
const dayMs = 86_400_000;
// ISO civil labels are already in the source zone. Never advance a local instant by 24 hours.
export function shiftDay(date: string, offset: number) {
  return new Date(Date.parse(date + 'T00:00:00Z') + offset * dayMs).toISOString().slice(0, 10);
}
export function calendar(from: string, to: string, buckets: Bucket[]): Day[] {
  const dates = new Map<string, Day>();
  for (let date = from; date && date <= to && dates.size < 366; date = shiftDay(date, 1)) {
    dates.set(date, { date, total: null, tools: new Map(), retained: false });
  }
  for (const row of buckets) {
    const day = dates.get(row.startDate);
    if (!day) continue;
    const value = BigInt(row.totalTokens);
    day.total = (day.total ?? 0n) + value;
    day.tools.set(row.tool, (day.tools.get(row.tool) ?? 0n) + value);
    day.retained ||= row.retained ?? false;
  }
  return [...dates.values()];
}

export type Mark = { x: number; y: number; size: number; rotation: number; tool: LocalLogTool | null; index: number };
// Fingerprint v1. Unit radius, first day at twelve. A midpoint samples the
// ordered tool bands. Exact counts remain available even below pixel resolution.
export function fingerprint(days: Day[]): Mark[] {
  const peak = days.reduce((max, day) => (day.total ?? 0n) > max ? day.total! : max, 0n);
  const marks: Mark[] = [];
  const lanes = Math.max(1, Math.min(6, Math.floor(52 / days.length)));
  const layers = 16;
  const pitch = .6 / layers;
  const step = Math.PI * 2 / days.length;
  days.forEach(({ total, tools }, index) => {
    const count = total ? Number((total * BigInt(layers) + peak - 1n) / peak) : 0;
    let edge = 0n;
    const bands = allTools.filter(tool => tools.has(tool)).map(tool => {
      edge += tools.get(tool)!;
      return { tool, edge };
    });
    for (let layer = 0; layer < Math.max(1, count); layer++) {
      const radius = .4 + layer * pitch;
      const width = Math.min(pitch, step * radius * .85 / lanes);
      const tool = total ? bands.find(b => b.edge * BigInt(2 * count) > total * BigInt(2 * layer + 1))!.tool : null;
      for (let lane = 0; lane < (count ? lanes : 1); lane++) {
        const rotation = index * step + (count ? (lane - (lanes - 1) / 2) * width / radius : 0);
        marks.push({ x: radius * Math.sin(rotation), y: -radius * Math.cos(rotation),
          size: width * .84, rotation, tool, index });
      }
    }
  });
  return marks;
}

export type Milestone = { name: string; date: string; from: string; count: number; ties: string[] };
export const recordName = (m: Milestone) => Object.hasOwn(localLogToolNames, m.name) ? `First ${localLogToolNames[m.name as LocalLogTool]}` : m.name;
export function milestones(days: Day[]): Milestone[] {
  const seen = new Set<LocalLogTool>();
  const records: Milestone[] = [];
  let streak = 0, active = 0;
  let best: Milestone | undefined;
  for (const day of days) {
    if (!day.total) { streak = 0; continue; }
    active++;
    streak++;
    const add = (name: string, count: number, from = day.date) => {
      const record: Milestone = { name, count, date: day.date, from, ties: [] };
      records.push(record);
      return record;
    };
    for (const tool of allTools) {
      if (!seen.has(tool) && day.tools.get(tool)) {
        seen.add(tool);
        add(tool, 1);
      }
    }
    if ([1, 7, 14, 30, 60, 90, 180, 365].includes(active)) add('Active days', active);
    if (!best || streak > best.count) best = add('Longest run', streak, shiftDay(day.date, 1 - streak));
    else if (streak === best.count) best.ties.push(day.date);
  }
  return records;
}
