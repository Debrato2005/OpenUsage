import type { Picture, Place, Target } from '../../../desktop/src/stage/field';
import { keysFor, level, px, rack, side, unitFor } from '../../../desktop/src/stage/keys';

/** One day on a board. `parts` is null when the day has no complete reading, and the board then has a gap. */
export type BoardDay = { parts: { ink: string; amount: bigint }[] | null; faded?: boolean; before?: bigint | null };
const total = (day: BoardDay) => (day.parts ?? []).reduce((sum, part) => sum + part.amount, 0n);

/** A column of keys for each day. One key stands for the same amount in every column. */
export function dayColumns(days: BoardDay[]) {
  return (w: number, h: number): Picture => {
    const edge = Math.max(10, w * .02), across = (w - edge * 2) / days.length;
    const wide = across < 15 ? 1 : Math.max(2, Math.min(8, Math.floor(across * .7 / 14))), pitch = px(Math.max(2, Math.min((across - Math.min(8, across * .2)) / wide, 15, (h - edge * 2) / 8)));
    const rows = Math.max(1, Math.floor((h - edge * 2) / pitch)), s = side(pitch), top = (h - rows * pitch) / 2;
    const most = days.reduce((most, day) => [total(day), day.before ?? 0n].reduce((a, b) => b > a ? b : a, most), 1n);
    const unit = unitFor(most, rows * wide), bed: Place[] = [], targets: Target[] = [];
    const lines: Picture['lines'] = [];
    days.forEach((day, index) => {
      const x = px(edge + (index + .5) * across - wide * pitch / 2);
      if (day.parts) {
        rack(bed, x, top, wide, rows, pitch);
        let key = 0;
        for (const { ink, amount } of day.parts) for (let n = keysFor(amount, unit); n > 0 && key < rows * wide; n--, key++) targets.push({
          id: `${index}.${key}`, x: x + (key % wide + .5) * pitch, y: top + (rows - Math.floor(key / wide) - .5) * pitch, s, ink, a: day.faded ? .54 : 1,
        });
      }
      if (day.before != null) {
        const y = top + (rows - Number(day.before * 1000n / unit) / 1000 / wide) * pitch;
        lines.push({ kind: 'line', a: [x - 2, y], b: [x + wide * pitch + 2, y], ink: 'peak', width: 2 });
      }
    });
    return { bed, targets, lines };
  };
}

/** A long period as weeks, Monday first. The colour is the leading tool and the light is the amount. */
export function dayGrid(days: BoardDay[], first: string) {
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7, columns = Math.ceil((offset + days.length) / 7);
  const most = Number(days.reduce((most, day) => total(day) > most ? total(day) : most, 1n));
  return (w: number, h: number): Picture => {
    const pitch = px(Math.min((w - 16) / columns, (h - 16) / 7)), s = side(pitch), x = (w - columns * pitch) / 2, y = (h - 7 * pitch) / 2;
    const bed: Place[] = [], targets: Target[] = [];
    days.forEach((day, index) => {
      if (!day.parts) return;
      const cell = offset + index, place = { x: x + (Math.floor(cell / 7) + .5) * pitch, y: y + (cell % 7 + .5) * pitch, s };
      bed.push(place);
      const lead = day.parts.reduce<{ ink: string; amount: bigint } | null>((top, part) => !top || part.amount > top.amount ? part : top, null);
      if (lead && lead.amount > 0n) targets.push({ ...place, id: String(index), ink: lead.ink, a: level(Number(total(day)) / most) });
    });
    return { bed, targets, lines: [] };
  };
}

/** A desktop, a cable and a browser window, drawn in keys. */
export function linkBoard(w: number, h: number): Picture {
  const columns = 46, pitch = px(Math.min((w - 16) / columns, (h - 16) / 21)), across = Math.max(columns, Math.floor((w - 16) / pitch)), rows = Math.floor((h - 16) / pitch);
  const x = (w - across * pitch) / 2, y = (h - rows * pitch) / 2, left = Math.floor((across - columns) / 2), top = Math.floor((rows - 14) / 2);
  const bed: Place[] = [], targets: Target[] = [], s = side(pitch);
  rack(bed, x, y, across, rows, pitch);
  const key = (column: number, row: number, ink: string, a = .9) => targets.push({ id: `${column}.${row}`, x: x + (left + column + .5) * pitch, y: y + (top + row + .5) * pitch, s, ink, a });
  const box = (from: number, to: number, bottom: number) => {
    for (let column = from + 1; column < to; column++) { key(column, 0, 'other'); key(column, bottom, 'other'); }
    for (let row = 1; row < bottom; row++) { key(from, row, 'other'); key(to, row, 'other'); }
  };
  box(1, 18, 11);
  for (const column of [9, 10]) key(column, 12, 'other');
  for (let column = 7; column < 13; column++) key(column, 13, 'other');
  [[1, 1, 0], [2, 1, 1], [1, 2, 0], [2, 2, 1], [2, 3, 1], [2, 1, 1], [1, 1, 0], [1, 2, 1], [2, 2, 2], [3, 2, 1], [3, 3, 2], [2, 2, 1], [3, 3, 1]].forEach((stack, index) => {
    let row = 9;
    stack.forEach((count, tool) => { for (let n = 0; n < count; n++) key(index + 3, row--, ['2', '1', '6'][tool]!, 1); });
  });
  for (let column = 21; column < 27; column++) key(column, 6, 'other', .4);
  box(29, 44, 12);
  for (let column = 30; column < 44; column++) key(column, 2, 'other');
  return { bed, targets, lines: [] };
}
