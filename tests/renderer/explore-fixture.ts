// Synthetic IPC in the page: a year of two tools, seven models, projects, sessions, hours and quota history. It is not provider or log data.
export function mockIpc({ theme, failRanges = false, many = false }: { theme: string; failRanges?: boolean; many?: boolean }) {
  const calls: { command: string; args: unknown }[] = [];
  (window as unknown as { exploreCalls: unknown }).exploreCalls = calls;
  const DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const zone = 'Asia/Kolkata', today = new Date().toLocaleDateString('en-CA', { timeZone: zone }), T = Date.parse(today + 'T00:00:00Z');
  const rand = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  const M = [['claude', 'claude-opus-5-5', .46, 22], ['claude', 'claude-sonnet-5-5', .3, 6], ['claude', 'claude-fable-5-2', .16, 12], ['claude', 'claude-haiku-5-5', .08, 1.5], ['codex', 'gpt-6-astra', .5, 8], ['codex', 'gpt-6.1-sol', .34, 5], ['codex', 'gpt-5.6-luna', .16, 2]] as const;
  const rows: { date: string; tool: string; model: string; tokens: number; value: number }[] = [];
  for (let i = 399; i >= 0; i--) {
    const t = T - i * DAY, wd = new Date(t).getUTCDay(), season = .5 + .5 * Math.sin(i / 47 + 1), weekend = wd === 0 || wd === 6 ? .3 : 1;
    if (rand(i * 3 + 1) < .09) continue;
    for (const [j, [tool, model, weight, price]] of M.entries()) {
      const phase = .35 + .65 * Math.abs(Math.sin(i / (23 + j * 9) + j * 1.7)), spike = rand(i * 17 + j) < .05 ? 3 : 1;
      if (rand(i * 11 + j * 5) < .22) continue;
      const tokens = Math.round((tool === 'claude' ? 320e6 : 210e6) * weight * season * weekend * phase * spike * (.5 + rand(i * 7 + j)));
      rows.push({ date: iso(t), tool, model, tokens, value: model === 'gpt-5.6-luna' && i % 9 === 0 ? -1 : Math.round(tokens * price / 20) });
    }
  }
  const projects = [['claude', 'openusage'], ['claude', 'folio-site'], ['claude', 'compiler-lab'], ['claude', 'dotfiles'], ['claude', 'ray-tracer']];
  const sessions = Array.from({ length: many ? 480 : 96 }, (_, i) => { const codex = i % 4 === 3, end = Date.now() - Math.pow(rand(i + 5), 1.2) * 29 * DAY, mins = Math.round(Math.pow(rand(i * 3), 2.4) * 320) + 1, tokens = Math.round(Math.pow(10, 5 + rand(i * 9) * 3.2));
    return { key: `s-${i}-${codex ? 'x' : 'c'}`, tool: codex ? 'codex' : 'claude', project: codex ? null : projects[Math.floor(Math.pow(rand(i * 13), 1.6) * 5)]![1], startUtc: codex ? null : new Date(end - mins * 60_000).toISOString(), endUtc: new Date(end).toISOString(), totalTokens: String(tokens), reasoningTokens: codex ? String(Math.round(tokens / 40)) : null, estimatedValueUsdMicros: i % 11 === 0 ? null : String(Math.round(tokens * .4)) }; })
    .sort((a, b) => a.endUtc < b.endUtc ? 1 : -1);
  const start = (date: string, period: string) => period === 'month' ? date.slice(0, 8) + '01' : period === 'week' ? iso(Date.parse(date + 'T00:00:00Z') - ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) * DAY) : date;
  const view = (since: string, until: string, period: string) => {
    const own = rows.filter(r => r.date >= since && r.date <= until), tools = ['claude', 'codex'].filter(t => own.some(r => r.tool === t));
    const sum = (list: typeof own) => list.reduce((s, r) => s + r.tokens, 0);
    const buckets = new Map<string, number>(); for (const r of own) { const k = `${start(r.date, period === 'hour' ? 'day' : period)}|${r.tool}`; buckets.set(k, (buckets.get(k) ?? 0) + r.tokens); }
    const perDay = new Map<string, number>(); for (const r of own) perDay.set(r.date, (perDay.get(r.date) ?? 0) + r.tokens);
    const dates = [...perDay.keys()].sort(); let run = 0, longest = 0; dates.forEach((d, i) => { run = i && Date.parse(d) - Date.parse(dates[i - 1]!) === DAY ? run + 1 : 1; longest = Math.max(longest, run); });
    const busiest = dates.reduce<string | null>((b, d) => !b || perDay.get(d)! > perDay.get(b)! ? d : b, null);
    const mine = sessions.filter(s => s.endUtc.slice(0, 10) >= since && s.endUtc.slice(0, 10) <= until);
    const hours: unknown[] = []; if (period === 'hour') for (let t = Date.parse(since + 'T00:00:00Z'); t < Date.parse(until + 'T00:00:00Z') + DAY && t < Date.now(); t += 3_600_000) { const h = (new Date(t).getUTCHours() + 5) % 24, w = Math.exp(-(((h - 15) / 4) ** 2)) + .8 * Math.exp(-(((h - 23) / 2.6) ** 2)) + (h < 3 ? .4 : 0); if (w > .04) hours.push({ startUtc: new Date(t).toISOString(), tool: 'claude', totalTokens: String(Math.round(w * 30e6 * (.4 + rand(t / 3.6e6)))) }); }
    return { scope: 'combined', scopes: [{ id: 'combined', kind: 'combined', tool: null, timeZone: null, folder: null, totalTokens: null }], available: true, dated: true, startDate: since, endDate: until, timeZone: zone, scannerVersions: ['20.0.48'],
      tools: tools.map(tool => { const list = own.filter(r => r.tool === tool), total = sum(list), i = Math.floor(total * .06), o = Math.floor(total * .03), w = tool === 'claude' ? Math.floor(total * .07) : 0; return { tool, inputTokens: String(i), outputTokens: String(o), cacheWriteTokens: String(w), cacheReadTokens: String(total - i - o - w), reasoningTokens: tool === 'codex' ? String(Math.floor(o / 3)) : null, totalTokens: String(total), estimatedValueUsdMicros: String(list.reduce((s, r) => s + Math.max(0, r.value), 0)), estimateComplete: !list.some(r => r.value < 0), logsGone: false }; }),
      models: M.map(([tool, model]) => { const list = own.filter(r => r.model === model); return { tool, model, totalTokens: String(sum(list)), estimatedValueUsdMicros: list.some(r => r.value < 0) && list.length < 2 ? null : String(list.reduce((s, r) => s + Math.max(0, r.value), 0)) }; }).filter(m => m.totalTokens !== '0').sort((a, b) => Number(b.totalTokens) - Number(a.totalTokens)),
      buckets: [...buckets].map(([k, v]) => ({ startDate: k.split('|')[0], tool: k.split('|')[1], totalTokens: String(v) })), differences: [], activeDays: dates.length, longestStreakDays: longest, busiestDay: busiest ? { date: busiest, totalTokens: String(perDay.get(busiest)) } : null,
      sessions: mine.slice(0, 100), projects: projects.map(([tool, project], i) => ({ tool, project, sessions: Math.max(1, mine.filter(s => s.project === project).length), totalTokens: String(Math.floor(sum(own.filter(r => r.tool === tool)) * [.38, .22, .14, .09, .05][i]!)) })).filter(p => p.totalTokens !== '0'),
      startUtc: `${since}T00:00:00.000Z`, endUtc: new Date(Date.parse(until + 'T00:00:00Z') + DAY).toISOString(), hours, hourTools: ['claude'] };
  };
  const ids = ['22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666'], now = Math.floor(Date.now() / 1000), uuid = (n: number) => `${String(n).padStart(8, '0')}-4444-4444-8444-444444444444`;
  const win = (left: number, mins: number, resets: number, label: string) => ({ usedPercent: 100 - left, derivedRemainingPercent: left, windowDurationMins: mins, resetsAtUnix: resets, label });
  const limits = (a: number, b: number, r1: number, r2: number) => [{ limitId: 'codex', limitName: 'Codex', primary: win(a, 300, r1, 'Five-hour'), secondary: win(b, 10080, r2, 'Weekly') }];
  const audit = { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' };
  const quota = (id: string, a: number, b: number, r1: number, r2: number) => ({ profileId: id, bindingId: uuid(1), collectionRunId: uuid(2), providerVersion: '0.163.0', sourceKind: 'test_fixture', observedAtUtc: new Date((now - 120) * 1000).toISOString(), identityConfidence: 'provisional', verifiedIdentityKey: null, monitoring: 'stopped', accepted: true, coverage: 'unknown', scope: 'account_quota_with_unknown_application_scope', audit, freshness: 'fresh', availableResetCredits: null, resetCreditDetails: null,
    limits: limits(a, b, r1, r2).map(l => ({ ...l, reachedType: null, monthlyCreditLimit: null, spendControlReached: null, primary: { ...l.primary, resetState: 'expected' }, secondary: { ...l.secondary, resetState: 'expected' } })) });
  const history = (id: string) => { const s = id === ids[0] ? 1 : 2, out = []; let a = 90, b = 88; for (let i = 119; i >= 0; i--) { a -= rand(i * s) * 4.4; b -= rand(i * 5 * s) * .7; if (a < 8) a = 100; if (i > 60 && i < 70) continue; out.push({ profileId: id, bindingId: uuid(1), collectionRunId: uuid(1000 + i), observedAtUtc: new Date((now - i * 600) * 1000).toISOString(), sourceKind: 'test_fixture', providerVersion: '0.163.0', audit, limits: limits(Math.round(a), Math.round(b), now + 7000, now + 2 * 86400) }); } return out.reverse(); };
  (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke: async (command: string, args: { profileId?: string; bindingId?: string; beforeRunId?: string | null; view?: string; mode?: string; startDate?: string; endDate?: string; days?: number; since?: string; until?: string; period?: string } = {}) => {
    calls.push({ command, args });
    switch (command) {
      case 'load_time_zone': return { timeZone: zone };
      case 'bootstrap': return { storage: 'ready', theme, schemaVersion: 10, activeProfiles: 2, monitoring: 'stopped', provider: 'not_configured', keyProtection: 'os_store', storageIssue: null };
      case 'get_display_scale': return { percent: 100 };
      case 'list_profiles': return { activeProfiles: 2, profiles: [{ id: ids[0], label: 'Work', environment: 'native', archived: false, connectionState: 'connected' }, { id: ids[1], label: 'Personal', environment: 'native', archived: false, connectionState: 'connected' }] };
      case 'load_profile_refresh_status': return { profileId: args.profileId, retryAfterSeconds: 0 };
      case 'load_profile_quota': return args.profileId === ids[0] ? quota(ids[0]!, 62, 41, now + 8040, now + 3 * 86400) : quota(ids[1]!, 8, 77, now + 2400, now + 5 * 86400);
      case 'load_profile_quota_history': { const all = history(args.profileId!), from = args.beforeRunId ? all.findIndex(e => e.collectionRunId === args.beforeRunId) + 1 : 0, entries = all.slice(from, from + 20); return { profileId: args.profileId, entries, nextBeforeRunId: from + 20 < all.length ? entries.at(-1)!.collectionRunId : null }; }
      case 'load_profile_plan': return { profileId: args.profileId, bindingId: args.bindingId, plan: args.profileId === ids[0] ? 'pro' : 'plus' };
      case 'load_activity_dashboard': return { view: args.view, status: 'unavailable', mode: args.mode, periodStart: args.startDate, periodEnd: args.endDate, sourceKind: 'unverified', observedAtUtc: null, scopeVerified: false, totalTokens: null, knownContributions: 0, expectedContributions: 0, scaleMaximum: null, members: [], exclusions: ids.map(profileId => ({ profileId, reason: 'activity_unavailable' })), cells: [] };
      case 'load_profile_activity': case 'load_profile_heatmap': return null;
      case 'load_monitoring': return { state: 'stopped', readingRevision: '11111111-1111-4111-8111-111111111111', profiles: [] };
      case 'load_leaderboard': return { configured: true, enrollment: 'not_joined', login: null, busy: false, operation: null };
      case 'load_local_logs': return { consentRequired: false, tools: [{ tool: 'claude', detected: true, granted: true }, { tool: 'codex', detected: true, granted: true }], scan: { state: 'idle', lastScanAtUtc: null }, connections: [] };
      case 'load_local_usage': if (failRanges && 'until' in args) throw 'local_usage_unavailable'; return args.days !== undefined ? view(iso(T - (args.days - 1) * DAY), today, args.period!) : view(args.since!, args.until!, args.period!);
    }
    throw 'unavailable';
  } } };
}
