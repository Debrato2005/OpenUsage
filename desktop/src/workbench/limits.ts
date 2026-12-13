import type { ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import type { LocalLogTool } from '../local-tools';
import { accountKey, windowKey } from '../report/flow-map';

export type Quotas = Record<string, SavedProfileQuota | null | undefined>;
export type SavedLimit = {
  key: string; account: string; profile: ProfileRecord; quota: SavedProfileQuota;
  limit: string; name: string; role: 'primary' | 'secondary'; window: SavedQuotaWindow;
};

export function savedLimits(profiles: ProfileRecord[], quotas: Quotas, gate: LocalLogTool | null): SavedLimit[] {
  return profiles.flatMap(profile => {
    const quota = quotas[profile.id];
    if (!quota || profile.archived || quota.profileId !== profile.id) return [];
    return quota.limits.flatMap(limit => (['primary', 'secondary'] as const).flatMap(role => {
      const window = limit[role];
      if (!window) return [];
      return [{ profile, quota, limit: limit.limitId, name: limit.limitName ?? limit.limitId, role, window,
        account: accountKey(gate, profile.id), key: windowKey(gate, profile.id, limit.limitId, window.label) }];
    }));
  });
}

/** A saved value remains inspectable when it is no longer a safe live comparison. */
export function unavailable({ window, profile, quota }: Pick<SavedLimit, 'window' | 'profile' | 'quota'>, now: number) {
  if (window.resetState === 'due' || window.resetsAtUnix !== null && window.resetsAtUnix <= now) return 'Reset due';
  if (window.resetState === 'unconfirmed') return 'Reset unconfirmed';
  if (profile.connectionState !== 'connected') return 'Disconnected';
  if (quota.monitoring === 'paused') return 'Paused';
  if (quota.freshness !== 'fresh') return quota.freshness === 'stale' ? 'Stale' : 'Freshness unknown';
  return null;
}

export function leading(rows: SavedLimit[], pin: string | null, now: number) {
  const selected = rows.find(row => row.key === pin);
  if (selected) return selected;
  const account = rows.filter(row => row.account === pin);
  const visible = account.length ? account : rows;
  return visible.filter(row => !unavailable(row, now)).sort((a, b) =>
    a.window.derivedRemainingPercent - b.window.derivedRemainingPercent)[0] ?? visible[0];
}
