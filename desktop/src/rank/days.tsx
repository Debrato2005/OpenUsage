import { useCallback, useMemo, type PointerEvent } from 'react';
import type { PublicProfileDay } from '../contracts';
import { KeyBoard } from '../machine/board';
import type { Picture, Place, Target } from '../stage/field';
import { fitted, keysFor, px, rack, side, unitFor } from '../stage/keys';
import { dayName } from '../usage-format';
import { TipRow, TipTitle, useTooltip } from '../viz';
import { whole } from './field';

const SPAN = 30, EDGE = 8, MOST_KEYS = 360, LEAST_PITCH = 6, GAP = .3;
export type Day = { date: string; tokens: bigint | null };
/** All 30 dates in order. A date without a record keeps null, because nothing measured it. */
export function calendar(windowEnd: string, days: PublicProfileDay[]): Day[] {
  const saved = new Map(days.map(day => [day.date, BigInt(day.totalTokens)])), end = Date.parse(windowEnd);
  return Array.from({ length: SPAN }, (_, i) => { const date = new Date(end - (SPAN - 1 - i) * 86_400_000).toISOString().slice(0, 10); return { date, tokens: saved.get(date) ?? null }; });
}
export const amount = (day: Day) => day.tokens === null ? 'Not available' : whole(String(day.tokens));

/** One column of keys for each day. A measured zero is one open key, and a day without a record stays dark. */
export function picture(days: Day[], w: number, h: number): Picture {
  const across = (w - 2 * EDGE) / SPAN, deep = h - 2 * EDGE, counts = days.map(day => day.tokens ?? 0n), most = counts.reduce((m, n) => n > m ? n : m, 1n);
  const { wide, pitch, unit } = fitted(unitFor(counts.reduce((sum, n) => sum + n, 0n) || 1n, MOST_KEYS), most, LEAST_PITCH, unit => {
    let best = { wide: 1, pitch: 0 };
    for (let m = 1; m <= 14; m++) { const pitch = px(Math.min(across / (m + GAP), deep / Math.ceil(keysFor(most, unit) / m), 30)); if (pitch > best.pitch) best = { wide: m, pitch }; }
    return best;
  });
  const rows = Math.max(1, Math.floor(deep / pitch)), base = h - EDGE, s = side(pitch), targets: Target[] = [], bed: Place[] = [];
  days.forEach((day, i) => {
    const x = EDGE + across * i + (across - wide * pitch) / 2;
    rack(bed, x, base - rows * pitch, wide, rows, pitch);
    const key = (n: number): Target => ({ id: `${day.date},${n}`, x: x + (n % wide + .5) * pitch, y: base - (Math.floor(n / wide) + .5) * pitch, s, ink: 'other' });
    if (day.tokens === 0n) targets.push({ ...key(0), hollow: true });
    else if (day.tokens !== null) targets.push(...Array.from({ length: keysFor(day.tokens, unit) }, (_, n) => key(n)));
  });
  return { targets, bed, lines: [] };
}

/** The 30 days as keys, with every exact count in a table beside them. */
export function DaysBoard({ days }: { days: Day[] }) {
  const tooltip = useTooltip(), make = useCallback((w: number, h: number) => picture(days, w, h), [days]);
  const find = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), day = days[Math.floor((event.clientX - box.left - EDGE) / (box.width - 2 * EDGE) * SPAN)];
    if (day) tooltip.show(<><TipTitle>{dayName(day.date)}</TipTitle><TipRow name="Tokens" value={amount(day)} /></>, { x: event.clientX, y: event.clientY });
    else tooltip.hide();
  };
  const rows = useMemo(() => days.map(day => <tr key={day.date}><th scope="row"><time dateTime={day.date}>{dayName(day.date)}</time></th><td>{amount(day)}</td></tr>), [days]);
  return <div className="profile-days" onPointerMove={find} onPointerLeave={tooltip.hide}>
    <KeyBoard label="Tokens on each of the last 30 days" make={make} />
    <div className="sr-only"><table><caption>Tokens by day</caption><thead><tr><th scope="col">Date</th><th scope="col">Tokens</th></tr></thead><tbody>{rows}</tbody></table></div>
  </div>;
}
