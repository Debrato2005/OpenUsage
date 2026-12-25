import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, type ProfileRecord, type SavedProfileQuota, type SubscriptionRecord, type SubscriptionsView } from '../contracts';
import { useDateFormat } from '../time-display';
import type { Change, Report } from './contract';

export const minute = 60_000;
export const day = 1440 * minute;
export const na = 'Not available';
export const signed = (points: number) => (points > 0 ? '+' : points < 0 ? '−' : '') + Math.abs(points);
export const nameOf = (minutes: number) => minutes === 300 ? 'Five-hour' : minutes === 10080 ? 'Weekly' : minutes + ' min';
// Short labels use the same workspace zone as the exact reading drawer.
export function useLimitTimes() {
  const short = { year: undefined, month: undefined, day: undefined, timeZoneName: undefined };
  const clock = useDateFormat({ ...short, hour: 'numeric' });
  const weekday = useDateFormat({ ...short, hour: undefined, minute: undefined, weekday: 'short' });
  const calendar = useDateFormat({ year: undefined, hour: 'numeric', timeZoneName: undefined });
  const date = useDateFormat({ hour: undefined, minute: undefined, timeZoneName: undefined });
  const sameDay = (a: number, b: number) => date.format(a) === date.format(b);
  const when = (t: number, origin: number) => sameDay(t, origin) ? clock.format(t) : calendar.format(t);
  return useMemo(() => ({ clock, weekday, calendar, sameDay, when }), [clock, weekday, calendar, date]);
}

export type Range = { from: number; to: number };
type Data = { minutes: number; from: number; to: number; report: Report; /** Undefined when nobody asked for them, and null after a failed read. */ subscriptions: SubscriptionRecord[] | null | undefined };
export type Capacity = ReturnType<typeof useCapacity>;

export async function plans(profileId: string) {
  const list: SubscriptionRecord[] = [];
  let afterId: string | null = null;
  do {
    const page: SubscriptionsView = await invoke('list_subscriptions', { profileId, afterId });
    list.push(...page.records.filter(p => !p.archived));
    afterId = page.nextCursor;
  } while (afterId && list.length < 100);
  return list;
}

export function useCapacity(active: boolean, profiles: ProfileRecord[], quotas: Record<string, SavedProfileQuota | null | undefined>, revision: number, clock: number, review: boolean) {
  const [block, select] = useState<Range | null>(null);
  const [minutes, duration] = useState(60);
  const [version, refresh] = useState(0);
  const [error, fail] = useState('');
  const [pending, wait] = useState(false);
  const [data, set] = useState<Record<string, Data | null>>({});
  const saving = useRef(false);
  const ids = profiles.map(p => p.id).join(',');
  const runs = profiles.map(p => [quotas[p.id]?.bindingId, quotas[p.id]?.collectionRunId].join(':')).join(',');
  const to = Math.floor(clock * 1000);
  const range = useMemo(() => block ?? { from: to - 7 * day, to: to + 1 }, [block, to]);
  const [length, lookup] = useState(minutes);
  useEffect(() => {
    if (length === minutes) return;
    const id = window.setTimeout(() => lookup(minutes), 180);
    return () => clearTimeout(id);
  }, [minutes, length]);
  const lastLoaded = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!active || !ids) return;
    let cancelled = false;
    const load = async (profileId: string) => {
      const report = await invoke('load_workbench', { profileId, ...range, minutes: length });
      const subscriptions = review ? await plans(profileId).catch(() => null) : undefined;
      return { report, ...range, subscriptions, minutes: length };
    };
    const bucket = Math.floor(to / 60_000);
    const pending = new Set<string>();
    for (const id of ids.split(',')) {
      const sig = `${quotas[id]?.bindingId ?? ''}:${quotas[id]?.collectionRunId ?? ''}:${length}:${review ? 1 : 0}:${block ? `${block.from}-${block.to}` : bucket}:${version}:${revision}`;
      if (lastLoaded.current.get(id) === sig) continue;
      lastLoaded.current.set(id, sig);
      pending.add(id);
      void load(id).catch(() => { lastLoaded.current.delete(id); return null; }).then(result => {
        pending.delete(id);
        if (!cancelled) set(old => ({ ...old, [id]: result }));
        else lastLoaded.current.delete(id);
      });
    }
    return () => { cancelled = true; for (const id of pending) lastLoaded.current.delete(id); };
  }, [active, ids, runs, length, range, version, revision, review, clock]);
  const change = useCallback(async (target: string | string[], action: Change) => {
    if (saving.current) return;
    saving.current = true;
    fail(''); wait(true);
    try {
      for (const profileId of typeof target === 'string' ? [target] : target) {
        await invoke('change_workbench', { profileId, action });
      }
    } catch { fail('Change not saved'); }
    finally { refresh(n => n + 1); saving.current = false; wait(false); }
  }, []);
  // Never place an old ghost over a newer accepted reading.
  const reports = useMemo(() => Object.fromEntries(profiles.flatMap(({ id }) => {
    const item = data[id];
    if (!item || quotas[id] && item.report.bindingId !== quotas[id]?.bindingId || block && (item.from !== block.from || item.to !== block.to) || item.report.runId !== (quotas[id]?.collectionRunId ?? null)) return [];
    return [[id, item.report] as const];
  })), [ids, runs, data, block]);
  return { data, reports, minutes, duration, length, range, block, select, change, error, pending };
}
