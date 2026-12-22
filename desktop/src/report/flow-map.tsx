import type { LocalUsageView, ProfileRecord, SavedProfileQuota, SavedQuotaWindow } from '../contracts';
import { allTools, providerConnectionFor, type LocalLogTool } from '../local-tools';
import type { Group } from './groups';
import './explore.css';

export const tokenTypes = [['inputTokens', 'Input'], ['outputTokens', 'Output'], ['cacheWriteTokens', 'Cache write'], ['cacheReadTokens', 'Cache read']] as const;

/** Tokens by type. A count that a tool does not report stays its own group, never zero. */
export function typeGroups(view: LocalUsageView): Group[] {
  const groups: Group[] = tokenTypes.map(([id, name]) => ({ key: `type:${id}`, name, tool: null, parts: new Map(), members: [] }));
  const unknown: Group = { key: 'type:unknown', name: 'Type not available', tool: null, parts: new Map(), members: [] };
  for (const tool of view.tools) {
    let placed = 0n;
    tokenTypes.forEach(([id], index) => { const tokens = tool[id]; if (tokens !== null && BigInt(tokens) > 0n) { groups[index]!.parts.set(tool.tool, BigInt(tokens)); placed += BigInt(tokens); } });
    const rest = BigInt(tool.totalTokens) - placed;
    if (rest > 0n) unknown.parts.set(tool.tool, rest);
  }
  return [...groups, unknown].filter(group => group.parts.size > 0);
}

/** The local tool of an account's provider, if OpenUsage reads the logs of that tool. */
export const accountTool = (profile: ProfileRecord): LocalLogTool | null => allTools.find(tool => providerConnectionFor(tool) === (profile.provider ?? 'codex')) ?? null;
export const accountKey = (profile: ProfileRecord) => `account:${accountTool(profile) ?? 'none'}:${profile.id}`;
export const windowKey = (profile: ProfileRecord, limit: string, label: string) => `window:${accountTool(profile) ?? 'none'}:${profile.id}:${limit}:${label}`;
export const windowsOf = (quota: SavedProfileQuota | null | undefined) => (quota?.limits ?? []).flatMap(limit => [limit.primary, limit.secondary].filter((w): w is SavedQuotaWindow => w !== null).map(window => ({ limit: limit.limitId, name: limit.limitName ?? limit.limitId, window })));

/** Concentric arcs of what is left, the longest window inside. */
export function Rings({ windows, size = 44 }: { windows: SavedQuotaWindow[]; size?: number }) {
  return <svg className="explore-rings" viewBox="0 0 44 44" width={size} height={size} aria-hidden="true">{windows.slice(0, 3).map((window, index) => {
    const r = 19 - index * 6, c = 2 * Math.PI * r;
    return <g key={index} transform="rotate(-90 22 22)"><circle cx="22" cy="22" r={r} className="explore-ring-track" />
      <circle cx="22" cy="22" r={r} className="explore-ring" data-attention={window.derivedRemainingPercent <= 10 ? 'low' : window.derivedRemainingPercent <= 25 ? 'warn' : undefined} strokeDasharray={`${c * window.derivedRemainingPercent / 100} ${c}`} /></g>;
  })}</svg>;
}
