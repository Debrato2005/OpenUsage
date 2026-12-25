import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from './components/ui/collapsible';
import { Field, FieldLabel } from './components/ui/field';
import { Input } from './components/ui/input';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './components/ui/select';
import { invoke, type NotificationPreferences, type ProfileRecord, type SnoozeDuration, type TestOutcome } from './contracts';
import './reset-notifications.css';

type Props = { profiles: ProfileRecord[]; revision: string; busy: boolean; setBusy: (busy: boolean) => void; onLoaded?: (preferences: NotificationPreferences | null) => void };
type Loaded = { key: string; preferences: NotificationPreferences | null; original: NotificationPreferences | null; error: boolean };

const rules = [
  { kind: 'reset', id: 'reset', label: 'Notify me when a quota reset is confirmed', short: 'Reset' },
  { kind: 'usage', id: 'usage', label: 'Notify me at 80%, 90% and 100% quota used', short: 'Usage' },
  { kind: 'authentication', id: 'authentication', label: 'Sign-in is required', short: 'Sign-in' },
  { kind: 'collectionFailure', id: 'collection-failure', label: 'Three readings fail in a row', short: 'Reading failure' },
] as const;

function minutes(time: string) {
  return time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : NaN;
}

function quietRange({ quietEnabled, quietStart, quietEnd }: NotificationPreferences['reset']) {
  if (!quietEnabled) return 'Off';
  return quietStart && quietEnd && quietStart !== quietEnd ? `${quietStart}–${quietEnd}` : 'Check times';
}

// One turn is a local calendar day. The highlighted sector can cross midnight.
function QuietHours({ value, onEdit }: { value: NotificationPreferences['reset']; onEdit: () => void }) {
  const { quietStart, quietEnd, quietEnabled, timeZone } = value;
  const start = minutes(quietStart);
  const span = (minutes(quietEnd) - start + 1440) % 1440;
  const label = quietRange(value);
  return <button type="button" className="quiet-preview" onClick={onEdit}
    aria-label="Edit quiet hours" aria-description={quietEnabled ? `${label}, ${timeZone}` : label}>
    <svg aria-hidden="true" viewBox="0 0 252 252">
      <circle className="quiet-track" cx="126" cy="126" r="94" />
      {quietEnabled && span > 0 && <circle className="quiet-arc" cx="126" cy="126" r="94" pathLength="1440"
        strokeDasharray={`${span} ${1440 - span}`} transform={`rotate(${start / 4 - 90} 126 126)`} />}
      {Array.from({ length: 24 }, (_, hour) => <rect key={hour} x="125" y="24" width="2" height="16" transform={`rotate(${15 * hour} 126 126)`} />)}
      <text x="126" y="14">00</text><text x="241" y="130">06</text>
      <text x="126" y="247">12</text><text x="11" y="130">18</text>
      <text x="126" y="116">Quiet hours</text>
      <text className="quiet-range" x="126" y="145">{label}</text>
    </svg>
    {quietEnabled && <span>{timeZone}</span>}
  </button>;
}

function saveFailure(error: unknown) {
  if (error === 'notification_permission_denied') return 'Allow OpenUsage notifications in your system settings, then try again.';
  if (error === 'notifications_unavailable') return 'Desktop notifications are unavailable. Check your system notification service, then try again.';
  if (error === 'invalid_arguments' || error === 'invalid_notification_preferences') return 'Check the time zone, quiet hours and account selections, then try again.';
  if (error === 'workspace_locked') return 'Unlock your workspace before you save notification preferences.';
  return 'Notification preferences could not be saved. Try again.';
}

const snoozes: readonly (readonly [SnoozeDuration, string])[] = [['30m', '30 min'], ['1h', '1 hour'], ['2h', '2 hours'], ['4h', '4 hours'], ['morning', 'Until morning'], ['off', 'Off']];
const outcomes: Record<TestOutcome, string> = {
  accepted: 'Accepted by the system', unavailable: 'Desktop notifications are unavailable', rejected: 'Rejected by the system', uncertain: 'Delivery could not be confirmed',
};
function clock(at: string, timeZone: string) {
  const options = { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  try { return new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(new Date(at)); }
  catch { return new Intl.DateTimeFormat('en-GB', options).format(new Date(at)); }
}

/** Quiet for a while, and one notification to check that they arrive (OU-ALERT-010, OU-ALERT-021). */
function SnoozeAndTest({ timeZone }: { timeZone: string }) {
  const [until, setUntil] = useState<string | null>(null), [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null), [sending, setSending] = useState(false);
  const asked = useRef(0);
  const read = () => { const own = ++asked.current; void invoke('load_notification_snooze').then(value => { if (own === asked.current) setUntil(value.snoozeUntilUtc); }, () => {}); };
  useEffect(() => { read(); return () => { asked.current += 1; }; }, []);
  useEffect(() => {
    if (until === null) return;
    const timer = window.setTimeout(read, Math.min(Math.max(0, Date.parse(until) - Date.now()) + 1000, 86_400_000));
    return () => window.clearTimeout(timer);
  }, [until]);
  const snooze = (duration: SnoozeDuration) => {
    const own = ++asked.current; setMessage(null);
    void invoke('set_notification_snooze', { duration }).then(value => { if (own === asked.current) setUntil(value.snoozeUntilUtc); },
      () => { if (own === asked.current) setMessage({ text: 'Snooze could not be saved. Try again.', failed: true }); });
  };
  const test = async () => {
    setSending(true); setMessage(null);
    try { const { outcome } = await invoke('send_test_notification'); setMessage({ text: outcomes[outcome], failed: outcome !== 'accepted' }); }
    catch { setMessage({ text: outcomes.uncertain, failed: true }); }
    finally { setSending(false); }
  };
  return <div className="alert-quick">
    <div className="alert-quick-line"><span id="snooze-name">Snooze</span><span aria-live="polite" data-snooze-status>{until && Date.parse(until) > Date.now() && `Until ${clock(until, timeZone)}`}</span>
      <div className="viz-segmented" role="group" aria-labelledby="snooze-name">{snoozes.map(([id, label]) => <Button key={id} type="button" variant="ghost" data-snooze={id} onClick={() => snooze(id)}>{label}</Button>)}</div></div>
    <div className="alert-quick-line"><span>Test notification</span>{message && <span role={message.failed ? 'alert' : 'status'} data-test-outcome>{message.text}</span>}
      <Button type="button" variant="outline" data-send-test-notification aria-disabled={sending || undefined} onClick={() => { if (!sending) void test(); }}>Send</Button></div>
  </div>;
}

export function ResetNotifications({ profiles, revision, busy, setBusy, onLoaded }: Props) {
  const activeProfiles = profiles.filter(profile => !profile.archived);
  const profileKey = activeProfiles.map(profile => profile.id).join(',');
  const [open, setOpen] = useState(true);
  const [quietOpen, setQuietOpen] = useState(false);
  const quietTrigger = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  const ownsBusy = useRef(false);
  const key = `${revision}:${profileKey}:${attempt}`;
  const current = loaded?.key === key ? loaded : null;
  const preferences = current?.preferences;
  const loading = open && current === null;
  const changed = preferences && JSON.stringify(preferences) !== JSON.stringify(current?.original);
  const enabled = rules.filter(rule => preferences?.[rule.kind].enabled).length;
  const summary = preferences ? `${enabled} of ${rules.length} on by default${changed ? ' · Not saved' : ''}` : undefined;
  const custom = activeProfiles.filter(profile => rules.some(({ kind }) =>
    preferences?.[kind].profileOverrides.some(item => item.profileId === profile.id))).length;

  const overrideSummary = custom ? `${custom} of ${activeProfiles.length} customized` : 'All use defaults';

  useEffect(() => {
    const epoch = ++generation.current;
    setSaved(false); setError(null); setSaving(false); pending.current = false;
    // Reopening this disclosure keeps an unsaved draft, never a stale revision.
    if (open && !current?.preferences) {
      void invoke('load_notification_preferences').then(preferences => {
        if (generation.current === epoch) { setLoaded({ key, preferences, original: preferences, error: false }); onLoaded?.(preferences); }
      }).catch(() => {
        if (generation.current === epoch) {
          setLoaded({ key, preferences: null, original: null, error: true });
          onLoaded?.(null);
        }
      });
    }
    return () => {
      generation.current += 1;
      if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
    };
  }, [open, key, setBusy]);

  function edit(update: Partial<NotificationPreferences>) {
    if (!current || !preferences || busy || pending.current) return;
    setLoaded({ ...current, preferences: { ...preferences, ...update } });
    setSaved(false); setError(null);
  }
  async function save() {
    if (!preferences || busy || pending.current) return;
    const epoch = generation.current;
    pending.current = true; ownsBusy.current = true;
    setBusy(true); setSaving(true); setSaved(false); setError(null);
    try {
      const result = await invoke('save_notification_preferences', { preferences });
      if (generation.current !== epoch) return;
      setLoaded({ key, preferences: result, original: result, error: false }); setSaved(true); onLoaded?.(result);
    } catch (error: unknown) {
      if (generation.current === epoch) setError(saveFailure(error));
    } finally {
      if (generation.current === epoch) {
        pending.current = false; setSaving(false);
        if (ownsBusy.current) { ownsBusy.current = false; setBusy(false); }
      }
    }
  }

  return <Collapsible className="reset-notifications plate rack" data-reset-notifications open={open} onOpenChange={next => {
    if (!next && !changed) setLoaded(null);
    setQuietOpen(false); setOpen(next);
  }}>
    <CollapsibleTrigger render={<Button variant="outline" className="row-disclosure" />} disabled={saving}
      aria-label="Notifications" aria-description={summary}>
      Notifications<span className="alert-summary" aria-hidden="true">{summary}</span>
    </CollapsibleTrigger>
    <CollapsiblePanel>
      {loading && <p className="reset-notifications-note" role="status">Loading notification preferences…</p>}
      {current?.error && <div className="reset-notifications-error" role="alert"><p>Notification preferences could not be loaded.</p><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Retry notification preferences</Button></div>}
      {preferences && <div className="alert-editor">
        <form className="reset-notifications-form" onSubmit={event => { event.preventDefault(); void save(); }} aria-busy={saving}>
          {rules.map(({ kind, id, label }) => <Field key={kind} disabled={busy}>
            <FieldLabel className="reset-notifications-check toggle-line">
              <Checkbox nativeButton render={<button type="button" />} id={`${id}-notifications-enabled`} checked={preferences[kind].enabled}
                disabled={busy} onCheckedChange={checked => edit({ [kind]: { ...preferences[kind], enabled: checked === true } })} />
              {label}
            </FieldLabel>
          </Field>)}
          <Collapsible className="reset-notifications-details" open={quietOpen} onOpenChange={setQuietOpen}>
            <CollapsibleTrigger ref={quietTrigger} render={<Button variant="ghost" />} aria-label="Quiet hours" aria-description={quietRange(preferences.reset)}>
              Quiet hours<span className="alert-summary">{quietRange(preferences.reset)}</span>
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <Field disabled={busy}><FieldLabel className="reset-notifications-check toggle-line"><Checkbox nativeButton render={<button type="button" />} id="reset-notifications-quiet" checked={preferences.reset.quietEnabled} disabled={busy} onCheckedChange={checked => edit({ reset: { ...preferences.reset, quietEnabled: checked === true } })} />Use quiet hours</FieldLabel></Field>
              <div className="reset-notifications-times">
                <Field disabled={busy || !preferences.reset.quietEnabled}><FieldLabel htmlFor="reset-notifications-start">Start time</FieldLabel><Input nativeInput id="reset-notifications-start" type="time" required step={60} value={preferences.reset.quietStart} disabled={busy || !preferences.reset.quietEnabled} onChange={event => edit({ reset: { ...preferences.reset, quietStart: event.target.value } })} /></Field>
                <Field disabled={busy || !preferences.reset.quietEnabled}><FieldLabel htmlFor="reset-notifications-end">End time</FieldLabel><Input nativeInput id="reset-notifications-end" type="time" required step={60} value={preferences.reset.quietEnd} disabled={busy || !preferences.reset.quietEnabled} onChange={event => edit({ reset: { ...preferences.reset, quietEnd: event.target.value } })} /></Field>
              </div>
              <Field disabled={busy || !preferences.reset.quietEnabled}><FieldLabel htmlFor="reset-notifications-zone">Time zone</FieldLabel><Input nativeInput id="reset-notifications-zone" required maxLength={128} value={preferences.reset.timeZone} disabled={busy || !preferences.reset.quietEnabled} autoCapitalize="none" spellCheck={false} onChange={event => edit({ reset: { ...preferences.reset, timeZone: event.target.value } })} /></Field>
            </CollapsiblePanel>
          </Collapsible>
          {activeProfiles.length > 0 && <Collapsible className="reset-notifications-details">
            <CollapsibleTrigger render={<Button variant="ghost" />} aria-label="Account overrides" aria-description={overrideSummary}>
              Account overrides<span className="alert-summary">{overrideSummary}</span>
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <ul className="reset-notifications-overrides">{activeProfiles.map(profile => <li key={profile.id}>
                <strong><bdi>{profile.label}</bdi></strong>
                <div className="reset-notifications-account-options">{rules.map(({ kind, short: label }) => {
                  const selected = preferences[kind];
                  const override = selected.profileOverrides.find(item => item.profileId === profile.id);
                  const value = override ? override.enabled ? 'on' : 'off' : 'default';
                  return <Field key={kind} disabled={busy}><FieldLabel htmlFor={`${kind}-notifications-${profile.id}`}>{label}<span className="sr-only"> alerts for {profile.label}</span></FieldLabel><Select modal={false} value={value} disabled={busy} items={{ default: 'Default', on: 'On', off: 'Off' }} onValueChange={next => {
                    if (!['default', 'on', 'off'].includes(String(next))) return;
                    const profileOverrides = selected.profileOverrides.filter(item => item.profileId !== profile.id);
                    if (next !== 'default') profileOverrides.push({ profileId: profile.id, enabled: next === 'on' });
                    edit({ [kind]: { ...selected, profileOverrides } });
                  }}><SelectTrigger id={`${kind}-notifications-${profile.id}`}><SelectValue /></SelectTrigger><SelectPopup data-alert-picker="" alignItemWithTrigger={false}><SelectItem value="default">Default</SelectItem><SelectItem value="on">On</SelectItem><SelectItem value="off">Off</SelectItem></SelectPopup></Select></Field>;
                })}</div>
              </li>)}</ul>
            </CollapsiblePanel>
          </Collapsible>}
          <div className="reset-notifications-actions">
            {error ? <p className="operation-error" role="alert">{error}</p>
              : saved ? <p role="status">Notification preferences saved.</p>
              : <p>Desktop alerts require system permission.</p>}
            <Button type="submit" disabled={busy}>{saving ? 'Saving preferences…' : 'Save preferences'}</Button>
          </div>
        </form>
        <QuietHours value={preferences.reset} onEdit={() => { setQuietOpen(true); quietTrigger.current?.focus(); }} />
      </div>}
      {preferences && <SnoozeAndTest timeZone={(current?.original ?? preferences).reset.timeZone} />}
    </CollapsiblePanel>
  </Collapsible>;
}
