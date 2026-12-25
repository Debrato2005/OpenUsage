import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type ProfileRecord } from '../contracts';
import { CloseIcon } from '../icons';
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

/** Turns community Weather on or off for every reported account. It asks before the first exchange. */
export function WeatherSwitch({ profiles, work, look }: { profiles: ProfileRecord[]; work: Capacity; /** A toggle beside the headline, or the key of the picture itself. */ look: 'toggle' | 'key' }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const reports = profiles.map(p => work.reports[p.id]).filter((r): r is NonNullable<typeof r> => !!r);
  const on = reports.some(r => r.weather);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
    }
  }, [open]);
  const close = () => setOpen(false);
  const confirm = () => {
    setOpen(false);
    void work.change(reports.map(r => r.profileId), { kind: 'weather', enabled: true });
  };
  const press = { ref: trigger, disabled: !reports.length || work.pending, onClick: () => on ? void work.change(reports.map(r => r.profileId), { kind: 'weather', enabled: false }) : setOpen(true), 'aria-haspopup': on ? undefined : 'dialog' as const };
  return <>
    {look === 'key' ? <Button variant={on ? 'outline' : 'default'} {...press}>{on ? 'Turn off' : 'Turn on'}</Button>
      : <button type="button" className="ghost-toggle weather-toggle" {...press} aria-label={on ? 'Community Weather: On' : 'Community Weather: Off'} aria-pressed={on}>Weather</button>}
    {open && <dialog ref={dialog} className="detail-panel" aria-label="Community Weather"
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="detail-panel-heading">
        <h2>Community Weather</h2>
        <Button variant="ghost" className="icon-button" aria-label="Close" onClick={close}><CloseIcon /></Button>
      </div>
      <div className="detail-panel-body">
        <dl className="detail-rows">
          <dt>What is shared</dt><dd>One yes or no per account, limit and three-hour UTC block: whether two readings in a row had less left than usual (unusual drain). More left sends no. Hiding Ghost Mode does not stop votes.</dd>
          <dt>Grouped by</dt><dd>Provider, plan and window length.</dd>
          <dt>Not shared</dt><dd>No usage amounts, reset times or account identifiers.</dd>
          <dt>History needed</dt><dd>Ten comparable finished windows. Less history sends no vote.</dd>
          <dt>Retention</dt><dd>Raw votes are deleted within 24 hours.</dd>
          <dt>Sign-in</dt><dd>Needs a Rank sign-in to vote. Reading published shares sends no token.</dd>
        </dl>
        <div className="weather-consent-actions">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="button" onClick={confirm}>Turn on Weather</Button>
        </div>
      </div>
    </dialog>}
  </>;
}
