import type { CSSProperties } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardRow, LocalUsageView } from '../contracts';
import { allTools, type LocalLogTool } from '../local-tools';
import { compactCount, dollars } from '../usage-format';

/** The public board lists at most this many people. */
export const BOARD_SIZE = 100;
const exact = new Intl.NumberFormat('en-US');
export const whole = (value: string) => exact.format(BigInt(value));
export const money = (micros: string | null) => { if (micros === null) return 'Not available'; const digits = micros.padStart(7, '0'); return `$${whole(digits.slice(0, -6))}.${digits.slice(-6)}`; };
/** The value that the board ranks. A row without an estimate has none. */
export const score = (row: LeaderboardRow, metric: LeaderboardMetric) => metric === 'tokens' ? BigInt(row.totalTokens) : row.estimatedValueMicros === null ? null : BigInt(row.estimatedValueMicros);
/** The upper edge belongs to the next range, and a missing estimate belongs to none. */
export const includesScore = (bin: LeaderboardFieldBin, value: bigint | null) => value !== null && value >= BigInt(bin.low) && value < BigInt(bin.high);
export const brief = (value: bigint | null, metric: LeaderboardMetric) => value === null ? 'Not available' : metric === 'tokens' ? compactCount(value) : value < 1_000_000n ? dollars(value) : `$${exact.format((value + 500_000n) / 1_000_000n)}`;
export function displayScore(value: bigint | null, metric: LeaderboardMetric) {
  if (metric === 'tokens' || value === null) return brief(value, metric);
  if (value < 1_000_000_000n && value % 1_000_000n !== 0n) return dollars(value);
  return unitText(value, metric);
}
/** One square, in the unit of the metric. A value below one dollar shows its cents. */
export const unitText = (value: bigint, metric: LeaderboardMetric) => metric === 'tokens' ? compactCount(value) : value >= 1_000_000n ? `$${compactCount(value / 1_000_000n)}` : dollars(value);
// Thousandths and millionths of a dollar are distinct scale marks, even when both round to $0.00.
export const scaleText = (value: bigint, metric: LeaderboardMetric) => metric === 'value' && value < 10_000n
  ? money(String(value)).replace(/\.?0+$/, '') : unitText(value, metric);
/** A round unit (1, 2 or 5 times a power of ten) that is not below the value. */
export function nice(value: bigint) { let unit = 1n; for (;;) { for (const step of [1n, 2n, 5n]) if (unit * step >= value) return unit * step; unit *= 10n; } }

/** The totals of this device for one period. A value is missing unless every tool with tokens has a complete estimate. */
export type Mine = { tokens: bigint; value: bigint | null; tools: { tool: LocalLogTool; tokens: bigint }[] };
export function localTotals(view: LocalUsageView | null): Mine | null {
  if (!view?.available) return null;
  const tools = allTools.flatMap(tool => view.tools.filter(t => t.tool === tool && BigInt(t.totalTokens) > 0n));
  const tokens = tools.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
  if (tokens === 0n) return null;
  const complete = tools.every(t => t.estimatedValueUsdMicros !== null && t.estimateComplete);
  return { tokens, value: complete ? tools.reduce((sum, t) => sum + BigInt(t.estimatedValueUsdMicros!), 0n) : null, tools: tools.map(t => ({ tool: t.tool, tokens: BigInt(t.totalTokens) })) };
}

/** Where a local total would stand among the listed rows. A total below a full board has no place. */
export function wouldBe(board: LeaderboardRow[], metric: LeaderboardMetric, own: bigint) {
  const index = board.filter(row => (score(row, metric) ?? -1n) > own).length;
  return { index, below: index === board.length && board.length >= BOARD_SIZE };
}

const hash = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return h >>> 0; };
/** A small mirrored pixel glyph that stays the same for one login. */
export function Face({ login }: { login: string }) {
  const h = hash(login), cells: number[][] = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if ((h >>> (y * 3 + x)) & 1) for (const c of x < 2 ? [x, 4 - x] : [2]) cells.push([c + 1, y + 1]);
  return <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden="true" style={{ opacity: .55 + ((h >>> 15) & 3) * .15 }}>{cells.map(([x, y]) => <rect key={`${x}.${y}`} x={x} y={y} width="1" height="1" />)}</svg>;
}

/** The keys that an amount lights, two for each column. Any amount above zero lights one. */
export const keysOf = (value: bigint, one: bigint) => value === 0n ? 0 : Math.max(1, Number((value + one - 1n) / one));
export function KeyRun({ n }: { n: number }) {
  return <span className="rank-run" data-squares={n}><i style={{ '--c': Math.floor(n / 2) } as CSSProperties} />{n % 2 === 1 && <i style={{ '--c': 1, '--r': 1 } as CSSProperties} />}</span>;
}
