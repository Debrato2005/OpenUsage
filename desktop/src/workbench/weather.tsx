import { useEffect, useState } from 'react';
import { invoke, type ProfileRecord } from '../contracts';
import type { Capacity } from './use-capacity';
import type { WeatherGroupView, WeatherView } from './contract';

const every = 15 * 60_000;

/** Community Weather (WB-29). Exchanges only while the Left scene is open and some account opted in. */
export function useWeather(active: boolean, enabled: boolean, refreshKey = 0) {
  const [state, set] = useState<{ view: WeatherView | null; settled: boolean }>({ view: null, settled: false });
  useEffect(() => {
    if (!active || !enabled) { set({ view: null, settled: false }); return; }
    let cancelled = false;
    const run = () => void invoke('exchange_weather').then(
      view => { if (!cancelled) set({ view, settled: true }); },
      () => { if (!cancelled) set({ view: null, settled: true }); },
    );
    run();
    const id = window.setInterval(run, every);
    return () => { cancelled = true; clearInterval(id); };
  }, [active, enabled, refreshKey]);
  return state;
}

export function weatherFor(view: WeatherView | null, profileId: string, minutes: number | null) {
  return view?.groups.find(g => g.minutes === minutes && g.profileIds.includes(profileId)) ?? null;
}

/** One short line for the lead. Null hides it: the account did not opt in or the first check is still running. */
export function weatherLine(group: WeatherGroupView | null, unavailable = false) {
  if (!group) return unavailable ? { text: 'Weather unavailable', unusual: false } : null;
  const r = group.report;
  if (r === null) return { text: 'Weather unavailable', unusual: false };
  if (r.status === 'not_enough') return { text: 'Weather: not enough reports yet', unusual: false };
  return { text: `Weather: ${r.sharePercent}% of ${group.plan} users see unusual drain`, unusual: r.unusual === true };
}

/** Turns community Weather on or off for every reported account. */
export function weatherToggle(profiles: ProfileRecord[], work: Capacity) {
  const reports = profiles.map(p => work.reports[p.id]).filter((r): r is NonNullable<typeof r> => !!r);
  const on = reports.some(r => r.weather);
  return <button type="button" className="ghost-toggle weather-toggle" disabled={!reports.length || work.pending}
    aria-label={on ? 'Community Weather: On' : 'Community Weather: Off'} aria-pressed={on}
    onClick={() => void work.change(reports.map(r => r.profileId), { kind: 'weather', enabled: !on })}>
    Weather
  </button>;
}
