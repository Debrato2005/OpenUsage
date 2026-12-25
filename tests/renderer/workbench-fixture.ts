// Synthetic limits work for the two Explore accounts: usual range, reserves, predictions, plans and Weather. It wraps the IPC that is already on the page.
export function workbenchIpc({ now, reserved = true }: { now: number; reserved?: boolean }) {
  const core = (window as unknown as { __TAURI__: { core: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__.core;
  const invoke = core.invoke;
  const id = (n: number) => String(n).padStart(8, '0') + '-4444-4444-8444-444444444444';
  const when = now - 120000;
  const iso = new Date(when).toISOString();
  const reserves: (number | null)[] = reserved ? [20, 10] : [null, null];
  let watch = false, ghost = true, weather = false;
  const seen = new Set<string>(), blocks = new Map<string, { id: string; start: number; end: number | null }[]>();
  let started = 0;
  // The Overview fixture lists the commands of the page. These replies never reach it.
  const calls = (window as unknown as { machine?: { calls: { command: string; args: Record<string, unknown> }[] } }).machine?.calls;
  core.invoke = async (command, args) => {
    if (['exchange_weather', 'change_workbench', 'load_workbench', 'list_subscriptions', 'subscription_coverage'].includes(command)) calls?.push({ command, args: args ?? {} });
    if (command === 'exchange_weather') return { voted: false, groups: weather ? [...seen].map(profileId => profileId.startsWith('2')
      ? { provider: 'codex', plan: 'pro', minutes: 300, profileIds: [profileId], report: { status: 'not_enough' } }
      : { provider: 'codex', plan: 'plus', minutes: 300, profileIds: [profileId], report: { status: 'reported', blockStart: new Date(when).toISOString(), sharePercent: 35, unusual: true } }) : [] };
    if (!['change_workbench', 'load_workbench', 'list_subscriptions', 'subscription_coverage'].includes(command)) return invoke(command, args);
    const profileId = String(args.profileId);
    seen.add(profileId);
    const work = profileId.startsWith('2');
    if (command === 'list_subscriptions') {
      return { profileId, nextCursor: null, currencies: [{ code: 'USD', scale: 2 }], records: [{
        id: id(work ? 10 : 11), revision: id(3), profileId, provider: 'openai', source: 'user_confirmed', plan: work ? 'Pro' : 'Plus',
        tier: null, currency: 'USD', price: '20.00', intervalUnit: 'month', intervalCount: 1, amountMinor: '2000', currencyScale: 2, archived: false,
        startDate: '2026-01-01', endDate: null, renewalDate: '2027-01-01', cancellationDate: null, autoRenew: true,
        createdAtUtc: iso, updatedAtUtc: iso, confirmedAtUtc: iso,
      }] };
    }
    if (command === 'subscription_coverage') return { both: 4, onlyA: 2, onlyB: 1, neither: 2, unknown: 1,
      checks: ['both','both','both','both','a','a','b','neither','neither','unknown'].map((s, i) => [when - (10 - i) * 300000, s]) };
    if (command === 'change_workbench') {
      const a = args.action as { kind: string; id?: string; reserve: number | null; enabled: boolean; window: { role: string } };
      const own = blocks.get(profileId) ?? [];
      if (a.kind === 'start') blocks.set(profileId, [{ id: id(50 + started++), start: Date.now(), end: null }, ...own]);
      if (a.kind === 'end') { const open = own.find(block => block.id === a.id) ?? own.find(block => block.end === null); if (open) open.end = Date.now(); }
      if (a.kind === 'watch' || a.kind === 'cancel_watch') watch = a.kind === 'watch';
      if (a.kind === 'reserve') reserves[a.window.role === 'primary' ? 0 : 1] = a.reserve;
      if (a.kind === 'ghost') ghost = a.enabled;
      if (a.kind === 'weather') weather = a.enabled;
      return null;
    }
    const windows = [300, 10080].map((minutes, i) => {
      const remaining = (work ? [62, 41] : [8, 77])[i]!;
      const reset = when + (i ? 3 * 86400000 : 45 * 60000);
      const sample = (n: number, at: number, left: number) => ({ run: id(n), at, remaining: left, reset, generation: id(9), eligible: true, confirmedReset: false });
      const current = sample(2, when, remaining);
      const changes = Array.from({ length: 24 }, (_, j) => ({ ...sample(100 + j, when - (24 - j) * 300000, Math.min(100, remaining + 24 - j)), eligible: j !== 15, confirmedReset: j === 6 }));
      return { window: { limitId: 'codex', role: i ? 'secondary' : 'primary', minutes }, current,
        available: true, reserve: reserves[i], margin: reserves[i] === null ? null : remaining - reserves[i]!, alerts: true, watched: watch,
        ghost: !ghost || i ? null : { usualTwice: 118, differenceTwice: (remaining - 59) * 2,
          matches: [46, 49, 53, 56, 59, 59, 62, 64, 69, 72].map((v, j) => sample(20 + j, when - (j + 1) * 18000000, v)), unstable: 0, noSample: 2,
          unusual: remaining < 46 ? 'below' : null },
        weekly: { samples: 24, reached: 2, gaps: 1, crossings: 1, recoveries: 1 },
        history: { above: 4, eligible: 6, excluded: 1 }, changes, movement: null,
        prediction: i ? { kind: 'lasts', windows: 3 } : work ? { kind: 'pace', at: when + 92 * 60000, windows: 3 }
          : { kind: 'range', low: when + 20 * 60000, high: when + 35 * 60000, windows: 12 } };
    });
    return { profileId, bindingId: id(1), runId: id(2), windows, blocks: (blocks.get(profileId) ?? []).map(block => ({ ...block })), events: [], visitedAt: null, ghost, renewal: false, weather, truncated: false };
  };
}
