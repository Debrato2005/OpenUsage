import { useEffect, useState } from 'react';

/** Steps through the marks of a replay, then lets go. The first step waits for its data. Null while nothing plays, and -1 while it waits. */
export function useSteps() { return useState<number | null>(null); }
export function useReplay([at, set]: ReturnType<typeof useSteps>, count: number, ready: boolean, active: boolean) {
  useEffect(() => {
    if (at === null) return;
    if (!active || ready && count === 0) { set(null); return; }
    if (at < 0) { if (ready) set(0); return; }
    const last = at >= count - 1, timer = window.setTimeout(() => set(last ? null : at + 1), last ? 1100 : Math.max(75, Math.min(200, 7000 / count)));
    return () => window.clearTimeout(timer);
  }, [at, count, ready, active]);
}
/** At most 90 of the marks, with the last one. */
export const thin = <T>(marks: T[]): T[] => { const by = Math.max(1, Math.ceil(marks.length / 90)); return marks.filter((_, i) => (marks.length - 1 - i) % by === 0); };
