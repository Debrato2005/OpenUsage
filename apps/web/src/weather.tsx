import { useEffect, useId, useState } from 'react';
import { providerNames, providerTints } from '../../../desktop/src/local-tools';
import { Leds } from '../../../desktop/src/machine/parts';
import { providers, readLimited, record, type ProfileProvider, type Snapshot } from './snapshot';
import { windowName } from './time';

/** The plan names that people report, in lower case. A group needs an exact match. */
const common = ['pro', 'free', 'plus', 'max', 'ultra', 'team', 'business', 'enterprise'];
const plans: Partial<Record<ProfileProvider, readonly string[]>> = {
  codex: ['plus', 'pro', 'free', 'go', 'team', 'business', 'enterprise', 'edu'],
  claude: ['pro', 'max', 'free', 'team', 'enterprise'],
};
const plansOf = (provider: ProfileProvider) => plans[provider] ?? common;
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

type Choice = { provider: ProfileProvider; plan: string; minutes: string };
type Report = { share: number; unusual: boolean | null; from: number } | 'thin' | 'failed';

async function read({ provider, plan, minutes }: Choice, signal: AbortSignal): Promise<Report> {
  const response = await fetch(`/api/public/weather?${new URLSearchParams({ provider, plan, minutes })}`, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) return 'failed';
  const data: unknown = JSON.parse(new TextDecoder().decode(await readLimited(response.body, 4096)));
  if (!record(data) || data.provider !== provider || data.plan !== plan || data.minutes !== Number(minutes)) return 'failed';
  if (data.status === 'not_enough') return 'thin';
  const from = typeof data.blockStart === 'string' ? Date.parse(data.blockStart) : NaN;
  if (data.status !== 'reported' || typeof data.sharePercent !== 'number' || !Number.isInteger(data.sharePercent)
    || data.sharePercent < 0 || data.sharePercent > 100 || !Number.isFinite(from)
    || data.unusual !== null && typeof data.unusual !== 'boolean') return 'failed';
  return { share: data.sharePercent, unusual: data.unusual, from };
}

const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

export function Weather({ profiles, id }: { profiles: Snapshot['profiles']; id: string }) {
  const seen = profiles.flatMap(profile => (profile.quota?.windows ?? []).flatMap(window =>
    window.minutes && Number(window.minutes) >= 1 && Number(window.minutes) <= 44_640 ? [{ provider: profile.provider, minutes: window.minutes }] : []));
  const [choice, choose] = useState<Choice>(() => {
    const provider = seen[0]?.provider ?? profiles[0]?.provider ?? 'codex';
    return { provider, plan: plansOf(provider)[0]!, minutes: seen[0]?.minutes ?? '300' };
  });
  const minutes = [...new Set(['300', '10080', choice.minutes, ...seen.map(row => row.minutes)])].sort((a, b) => Number(a) - Number(b));
  const key = Object.values(choice).join('|');
  const [result, settle] = useState<{ key: string; report: Report }>();
  useEffect(() => {
    const active = new AbortController();
    void read(choice, active.signal).catch((): Report => 'failed').then(report => {
      if (!active.signal.aborted) settle({ key, report });
    });
    return () => active.abort();
  }, [key]);
  // A share belongs to one group, so another choice removes it before the next answer.
  const report = result?.key === key ? result.report : null;
  const shown = report !== null && typeof report === 'object' ? report : null;
  const heading = useId();
  return <section className="plate rack weather" id={id} aria-labelledby={heading}>
    <h2 id={heading}>Community Weather</h2>
    <div className="fields">
      <label>Provider<select value={choice.provider} onChange={event => {
        const provider = event.target.value as ProfileProvider;
        choose({ ...choice, provider, plan: plansOf(provider)[0]! });
      }}>{providers.map(name => <option key={name} value={name}>{providerNames[name]}</option>)}</select></label>
      <label>Plan<select value={choice.plan} onChange={event => choose({ ...choice, plan: event.target.value })}>
        {plansOf(choice.provider).map(plan => <option key={plan} value={plan}>{capital(plan)}</option>)}</select></label>
      <label>Window<select value={choice.minutes} onChange={event => choose({ ...choice, minutes: event.target.value })}>
        {minutes.map(value => <option key={value} value={value}>{windowName(value)}</option>)}</select></label>
    </div>
    <div className="weather-report" role="status" data-tint={providerTints[choice.provider]} data-unusual={shown?.unusual || undefined}>
      {shown ? <><strong className="lcd">{shown.share}%</strong>
        <p>People who see unusual drain{shown.unusual && <b>Higher than usual</b>}
          <small>{day.format(shown.from)}, {hour.format(shown.from)} to {hour.format(shown.from + 10_800_000)} UTC</small></p></>
        : <p>{report === 'thin' ? 'Not enough reports yet' : report === 'failed' ? 'Weather unavailable' : 'Reading weather'}</p>}
      <Leds share={shown ? shown.share / 100 : 0} />
    </div>
  </section>;
}
