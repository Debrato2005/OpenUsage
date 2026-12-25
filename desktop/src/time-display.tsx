import { createContext, useContext, useEffect, useMemo, useState, type ReactNode, type ComponentProps } from 'react';
import { invoke } from './contracts';
import { Button } from './components/ui/button';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './components/ui/select';

const TimeContext = createContext({ zone: 'UTC', pending: true, failed: false, save: async (_zone: string) => {} });
export function TimeDisplay({ ready, revision, children }: { ready: boolean; revision: number; children: ReactNode }) {
  const [zone, setZone] = useState('UTC');
  const [pending, setPending] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    if (!ready) { setZone('UTC'); setPending(true); return; }
    setPending(true);
    void invoke('load_time_zone').then(value => { if (current) { setZone(value.timeZone); setFailed(false); } })
      .catch(() => { if (current) setFailed(true); }).finally(() => { if (current) setPending(false); });
    return () => { current = false; };
  }, [ready, revision]);
  async function save(next: string) {
    setPending(true);
    try {
      const value = await invoke('set_time_zone', { timeZone: next });
      if (value.timeZone !== next) throw new Error('Time zone mismatch');
      setZone(value.timeZone); setFailed(false);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <TimeContext.Provider value={{ zone, pending, failed, save }}>{children}</TimeContext.Provider>;
}
/** The zone of the workspace, or null while it is not known. */
export function useZone() { const { zone, pending, failed } = useContext(TimeContext); return failed || pending && zone === 'UTC' ? null : zone; }
export function useDateFormat(options: Intl.DateTimeFormatOptions = {}) {
  const { zone } = useContext(TimeContext);
  const key = JSON.stringify(options);
  // The first use makes the format, because a page without a time needs none.
  return useMemo(() => { let own: Intl.DateTimeFormat | undefined; return { format: (time: Date | number) => (own ??= new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', ...options, timeZone: zone })).format(time) }; }, [zone, key]);
}
export function DisplayTime({ value, ...props }: { value: string } & ComponentProps<'time'>) {
  const dates = useDateFormat();
  return <time {...props} dateTime={value}>{dates.format(new Date(value))}</time>;
}
const common: Record<string, string> = { UTC: 'UTC', 'Asia/Kolkata': 'India · Kolkata (UTC+05:30)', 'America/New_York': 'New York', 'Europe/London': 'London', 'Asia/Tokyo': 'Tokyo', 'Australia/Sydney': 'Sydney' };
function ZoneClock({ label, zone, now }: { label: string; zone: string; now: Date }) {
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
  const date = now.toLocaleDateString('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return <div className="zone-clock">
    <dt>{label}</dt>
    <dd><time dateTime={now.toISOString()}>
      <strong>{clock.formatToParts(now).map(({ type, value }) => type === 'dayPeriod' ? <span key={type}>{value}</span> : value)}</strong>
      {' '}{date}
    </time></dd>
  </div>;
}

// Both clocks read the same instant. A saved display zone is not an automatic sync setting.
function TimePreview({ zone, systemZone, systemLabel }: { zone: string; systemZone: string; systemLabel: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const tick = () => {
      const instant = new Date();
      setNow(instant);
      timer = window.setTimeout(tick, 60_000 - instant.getTime() % 60_000);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);
  const matches = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone === systemZone;
  return <dl className="time-preview">
    <ZoneClock label={matches ? 'App time · Matches system' : 'App time'} zone={zone} now={now} />
    {!matches && <ZoneClock label={`System · ${systemLabel}`} zone={systemZone} now={now} />}
  </dl>;
}

export function TimeSettings({ active }: { active: boolean }) {
  const { zone, pending, failed, save } = useContext(TimeContext);
  const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = useMemo(() => {
    const supported = (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    return { ...common, ...Object.fromEntries([...new Set([zone, systemZone, ...supported])].filter(value => !common[value]).map(value => [value, value.replaceAll('_', ' ')])) };
  }, [zone, systemZone]);
  return <div className="time-settings">
    <label id="time-zone-label" htmlFor="time-zone">Time zone</label>
    <div className="time-settings-controls">
      <Select modal={false} value={zone} items={zones} disabled={pending} onValueChange={value => { if (value) void save(value); }}>
        <SelectTrigger id="time-zone" aria-labelledby="time-zone-label" aria-describedby={failed ? 'time-zone-error' : undefined}>
          <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" />
          </svg>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false}>{Object.entries(zones).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectPopup>
      </Select>
      <Button variant="outline" disabled={pending} onClick={() => { void save(systemZone); }}>Use system time</Button>
    </div>
    {failed && <p id="time-zone-error" role="alert">Time zone could not be loaded or saved. Choose a time zone to try again.</p>}
    {active && !failed && !pending && <TimePreview zone={zone} systemZone={systemZone} systemLabel={zones[systemZone] ?? systemZone} />}
  </div>;
}
