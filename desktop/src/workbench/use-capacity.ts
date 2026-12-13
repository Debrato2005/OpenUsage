import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, type ProfileRecord, type SavedProfileQuota, type SubscriptionRecord, type SubscriptionsView } from '../contracts';
import type { Change, Report } from './contract';

export const minute = 60_000;
export const day = 1440 * minute;
export const na = 'Not available';
export const signed = (points: number) => (points > 0 ? '+' : points < 0 ? '−' : '') + Math.abs(points);
const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const stamp = (time: number) => formatter.format(time);
export const nameOf = (minutes: number) => minutes === 300 ? 'Five-hour' : minutes === 10080 ? 'Weekly' : minutes + ' min';
export type Range = { from: number; to: number };
type Data = { from: number; to: number; report: Report; subscriptions: SubscriptionRecord[] | null };
export type Capacity = ReturnType<typeof useCapacity>;

async function plans(profileId: string) {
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
  const runs = profiles.map(p => quotas[p.id]?.collectionRunId ?? '').join(',');
  const to = Math.floor(clock * 1000);
  const range = useMemo(() => block ?? { from: to - 7 * day, to: to + 1 }, [block, to]);
  const [length, lookup] = useState(minutes);
  useEffect(() => {
    if (length === minutes) return;
    const id = window.setTimeout(() => lookup(minutes), 180);
    return () => clearTimeout(id);
  }, [minutes, length]);
  useEffect(() => {
    if (!active || !ids) return;
    let cancelled = false;
    const load = async (profileId: string) => {
      const report = await invoke('load_workbench', { profileId, ...range, minutes: length });
      const subscriptions = review ? await plans(profileId).catch(() => null) : null;
      return { report, ...range, subscriptions };
    };
    for (const id of ids.split(',')) {
      void load(id).catch(() => null).then(result => {
        if (!cancelled) set(old => ({ ...old, [id]: result }));
      });
    }
    return () => { cancelled = true; };
  }, [active, ids, runs, length, range, version, revision, review, clock]);
  const change = useCallback(async (profileId: string, action: Change) => {
    if (saving.current) return;
    saving.current = true;
    fail(''); wait(true);
    try {
      await invoke('change_workbench', { profileId, action });
      refresh(n => n + 1);
    } catch { fail('Change not saved'); }
    finally { saving.current = false; wait(false); }
  }, []);
  // Never place an old ghost over a newer accepted reading.
  const reports = useMemo(() => Object.fromEntries(profiles.flatMap(({ id }) => {
    const item = data[id];
    if (!item || block && (item.from !== block.from || item.to !== block.to) || item.report.runId !== (quotas[id]?.collectionRunId ?? null)) return [];
    return [[id, item.report] as const];
  })), [ids, runs, data, block]);
  return { data, reports, minutes, duration, length, range, block, select, change, error, pending };
}
