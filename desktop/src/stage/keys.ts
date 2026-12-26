import type { Place } from './field';

// The measures of the key board. A key is a square with a small gap, and one key always stands for the same amount in a picture.
export type Board = { w: number; h: number; phone: boolean };
export const phoneWidth = 620;
const ratio = () => Math.min(3, window.devicePixelRatio || 1);
/** Rounds a pitch down to whole device pixels, so no row of keys blurs. A very small room still gives one pixel: a pitch of zero would put endless keys in a row. */
export const px = (pitch: number) => Math.max(1, Math.floor(pitch * ratio())) / ratio();
/** The side of a key in a pitch. */
export const side = (pitch: number) => Math.max(1, Math.round((pitch - Math.max(1, Math.min(8, pitch * .155))) * ratio()) / ratio());
/** Five clear steps of brightness, so near values do not look like different ones. */
export const levels = [.12, .32, .54, .77, 1] as const;
export const level = (share: number) => share <= 0 ? 0 : levels[Math.min(4, Math.floor(share * 4.999))]!;

/** Every whole amount that one key may stand for: 1, 2, 2.5 or 5 times a power of ten. */
const steps: bigint[] = [];
for (let power = 1n; power < 10n ** 18n; power *= 10n) for (const step of [10n, 20n, 25n, 50n]) if (step * power % 10n === 0n) steps.push(step * power / 10n);
/** The smallest amount that shows a total with at most this many keys. */
export const unitFor = (total: bigint, most: number) => steps.find(unit => total <= unit * BigInt(most)) ?? steps.at(-1)!;
export const larger = (unit: bigint) => steps.find(step => step > unit) ?? unit * 2n;
/** The layout for the smallest unit, from `unit` on, whose keys reach the `least` pitch. Many bars in a narrow room never reach it,
 * so the goal is then the pitch at which the largest amount is one key. No larger unit gives wider keys, so the search always ends. */
export function fitted<T extends { pitch: number }>(unit: bigint, most: bigint, least: number, fit: (unit: bigint) => T): T & { unit: bigint } {
  const goal = Math.min(least, fit(most > unit ? most : unit).pitch);
  for (let own = unit;; own = larger(own)) { const best = fit(own); if (best.pitch >= goal) return { ...best, pitch: Math.max(best.pitch, px(1)), unit: own }; }
}
/** Whole keys for an amount. An amount above zero has at least one key. */
export const keysFor = (amount: bigint, unit: bigint) => amount <= 0n ? 0 : Math.max(1, Number((amount + unit / 2n) / unit));
/** Round values for an axis with at least this step. */
export const tickFor = (least: bigint) => steps.find(step => step >= least) ?? steps.at(-1)!;

/** A block of dark keys from its top left corner. */
export function rack(bed: Place[], x: number, y: number, columns: number, rows: number, pitch: number) {
  const s = side(pitch);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) bed.push({ x: x + (column + .5) * pitch, y: y + (row + .5) * pitch, s });
}
/** The whole board with no lit key: while saved usage loads, and before there is any. */
export function blank(w: number, h: number): Place[] {
  const bed: Place[] = [], least = w < phoneWidth ? 14 : 20;
  let best = { pitch: 1, columns: 1, rows: 1, rest: Infinity };
  for (let columns = least; columns < least + 9; columns++) { const pitch = px((w - 16) / columns), across = Math.floor((w - 16) / pitch), rows = Math.floor((h - 16) / pitch), rest = (w - 16 - across * pitch) / w + (h - 16 - rows * pitch) / h; if (rest < best.rest) best = { pitch, columns: across, rows, rest }; }
  rack(bed, (w - best.columns * best.pitch) / 2, (h - best.rows * best.pitch) / 2, best.columns, best.rows, best.pitch);
  return bed;
}
