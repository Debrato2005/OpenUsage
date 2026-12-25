import { useEffect, useRef, useState } from 'react';
import { invoke, type SavedProfileActivity, type SavedProfileQuota } from '../contracts';

export type Reading = { activity: SavedProfileActivity | null; quota: SavedProfileQuota | null; activityFailed: boolean; quotaFailed: boolean; loading: boolean };
export const planNames: Record<string, string> = { plus: 'ChatGPT Plus', pro: 'ChatGPT Pro', free: 'ChatGPT Free', team: 'ChatGPT Team', business: 'ChatGPT Business', enterprise: 'ChatGPT Enterprise', edu: 'ChatGPT Edu' };

// Shared module-level cache so switching Overview -> Accounts reuses readings immediately instead of
// repeating 11 IPC calls on every tab mount (performance budget <= 100 ms switch).
let sharedReadings: Record<string, Reading> = {};
let sharedPlans: Record<string, { bindingId: string; plan: string | null }> = {};
let sharedFetched: { ids: string; revision: number; refresh: number; at: number } | null = null;

// Two readers of the same state share one read, so a failure that one of them saw is not lost.
const asked = new Map<string, Promise<unknown>>();
function once<T>(key: string, ask: () => Promise<T>) {
  const own = asked.get(key) as Promise<T> | undefined ?? ask().finally(() => asked.delete(key));
  asked.set(key, own);
  return own;
}

// Saved readings for every active account. A failed reload keeps the last reading with unknown freshness,
// and a reading whose activity and quota come from different bindings is dropped.
export function useAccountReadings(ids: string, revision: number, refresh: number, active: boolean, focus: string | null) {
  const [readings, setReadings] = useState<Record<string, Reading>>(() => sharedReadings);
  const [plans, setPlans] = useState<Record<string, { bindingId: string; plan: string | null }>>(() => sharedPlans);
  const focused = useRef(focus);
  const pass = useRef(0);
  const lastFetched = useRef<{ ids: string; revision: number; refresh: number; at: number } | null>(sharedFetched);
  // Every account loads with the page, and an account chosen at the top loads again so its card is current.
  const reload = (list: string[], isCurrent: () => boolean, onSettled?: () => void) => {
    setReadings(previous => {
      const next = { ...(list.length > 1 ? Object.fromEntries(Object.entries(previous).filter(([id]) => ids.split(',').includes(id))) : previous),
        ...Object.fromEntries(list.map(id => [id, { ...(previous[id] ?? { activity: null, quota: null, activityFailed: false, quotaFailed: false }), loading: true }])) };
      sharedReadings = next;
      return next;
    });
    let remaining = list.length;
    if (remaining === 0) { onSettled?.(); return; }
    for (const profileId of list) {
      const activity = invoke('load_profile_activity', { profileId }).then(value => {
        if (value && value.profileId !== profileId) throw new Error('Incompatible saved activity profile.');
        return value;
      });
      const quota = once(`${revision}:${refresh}:${profileId}`, () => invoke('load_profile_quota', { profileId })).then(value => {
        if (value && value.profileId !== profileId) throw new Error('Incompatible saved quota profile.');
        return value;
      });
      void Promise.allSettled([activity, quota]).then(([activity, quota]) => {
        if (!isCurrent()) return;
        setReadings(previous => {
          const retained = previous[profileId];
          let nextActivity = activity.status === 'fulfilled' ? activity.value : retained?.activity ? { ...retained.activity, freshness: 'unknown' as const } : null;
          let nextQuota = quota.status === 'fulfilled' ? quota.value : retained?.quota ? { ...retained.quota, freshness: 'unknown' as const } : null;
          if (activity.status === 'rejected' && quota.status === 'fulfilled' && (!quota.value || nextActivity?.bindingId !== quota.value.bindingId)) nextActivity = null;
          if (quota.status === 'rejected' && activity.status === 'fulfilled' && (!activity.value || nextQuota?.bindingId !== activity.value.bindingId)) nextQuota = null;
          const mixed = !!nextActivity && !!nextQuota && nextActivity.bindingId !== nextQuota.bindingId;
          const next = { ...previous, [profileId]: {
            activity: mixed ? null : nextActivity, quota: mixed ? null : nextQuota,
            activityFailed: mixed || activity.status === 'rejected', quotaFailed: mixed || quota.status === 'rejected', loading: false,
          } };
          sharedReadings = next;
          return next;
        });
      }).finally(() => { remaining -= 1; if (remaining === 0 && isCurrent()) onSettled?.(); });
      void quota.then(async value => {
        if (!value) return;
        const bindingId = value.bindingId;
        try {
          const plan = await invoke('load_profile_plan', { profileId, bindingId });
          if (isCurrent() && plan.profileId === profileId && plan.bindingId === bindingId) {
            setPlans(previous => {
              const next = { ...previous, [profileId]: { bindingId, plan: plan.plan } };
              sharedPlans = next;
              return next;
            });
          }
        } catch {
          if (isCurrent()) {
            setPlans(previous => {
              const next = { ...previous, [profileId]: { bindingId, plan: null } };
              sharedPlans = next;
              return next;
            });
          }
        }
      }).catch(() => {});
    }
  };
  useEffect(() => {
    pass.current += 1;
    if (!active) { setReadings(previous => Object.fromEntries(Object.entries(previous).map(([id, value]) => [id, { ...value, loading: false }]))); return; }
    const now = Date.now();
    const cached = sharedFetched ?? lastFetched.current;
    if (cached && cached.ids === ids && cached.revision === revision && cached.refresh === refresh && now - cached.at < 1000) {
      setReadings(sharedReadings);
      setPlans(sharedPlans);
      return;
    }
    const stamp = { ids, revision, refresh, at: now };
    lastFetched.current = stamp;
    sharedFetched = stamp;
    let current = true;
    let settled = false;
    reload(ids ? ids.split(',') : [], () => current, () => { settled = true; });
    return () => { current = false; if (!settled) { lastFetched.current = null; sharedFetched = null; } };
  }, [ids, revision, refresh, active]);
  useEffect(() => {
    if (focused.current === focus) return;
    focused.current = focus;
    if (!active || !focus || !ids.split(',').includes(focus)) return;
    let current = true;
    reload([focus], () => current);
    return () => { current = false; };
  }, [focus]);
  // A failed load stays visible until Retry or the next full reload (AT-139).
  const reread = () => {
    const mine = pass.current;
    lastFetched.current = null;
    sharedFetched = null;
    reload(ids.split(',').filter(id => readings[id] && !readings[id].loading && !readings[id].quotaFailed), () => pass.current === mine);
  };
  return { readings, plans, reread };
}
