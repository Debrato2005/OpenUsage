import { useDateFormat } from './time-display';
import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from './components/ui/collapsible';
import { invoke, type SavedAlertHistory } from './contracts';
import './alert-history.css';

const delivery = {
  recorded: 'No desktop notification sent.', queued: 'Waiting for quiet hours to end.',
  submitted: 'Accepted by the desktop notification service.', failed: 'The desktop notification service could not accept this alert.',
  suppressed: 'Not sent because this alert is no longer eligible.', uncertain: 'Delivery could not be confirmed. This alert will not be sent again automatically.',
  covered: 'A higher threshold was recorded. No separate desktop notification sent.',
};

const deliverySummary = {
  recorded: 'Recorded only', queued: 'Waiting for quiet hours to end', submitted: 'Submitted to desktop service',
  failed: 'Delivery request failed', suppressed: 'No longer eligible', uncertain: 'Delivery unconfirmed',
  covered: 'Included in a higher threshold',
};

function windowLabel(minutes: number) {
  return minutes === 300 ? '5-hour window' : minutes === 10080 ? '7-day window' : `${minutes}-minute window`;
}

export function AlertHistory({ revision = '', onViewUsage, onViewAccount }: { revision?: string; onViewUsage: (profileId: string) => void; onViewAccount?: (profileId: string) => void }) {
  const dates = useDateFormat();
  const panel = useRef<HTMLDivElement>(null);
  const reveal = useRef(false);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; history: SavedAlertHistory | null; failed: boolean } | null>(null);
  const key = `${revision}:${attempt}`;
  const current = result?.key === key ? result : null;
  const loading = open && current === null;
  useEffect(() => {
    if (!open) return;
    let active = true;
    void invoke('load_alert_history').then(history => {
      if (active) setResult({ key, history, failed: false });
    }).catch(() => { if (active) setResult({ key, history: null, failed: true }); });
    return () => { active = false; };
  }, [open, key]);
  useEffect(() => {
    if (!open || !current || !reveal.current) return;
    reveal.current = false;
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [open, current]);
  return <Collapsible ref={panel} className="alert-history plate rack" data-alert-history open={open} onOpenChange={next => { reveal.current = next; setResult(null); setOpen(next); }}>
    <CollapsibleTrigger render={<Button variant="outline" className="row-disclosure" />} aria-expanded={open}>Alert history</CollapsibleTrigger>
    <CollapsiblePanel>
      <div className="alert-history-heading"><Button variant="outline" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Refresh list</Button></div>
      {loading && <p className="alert-history-note" role="status">Loading alert history…</p>}
      {current?.failed && <div role="alert"><p>Alert history could not be loaded.</p><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Retry alert history</Button></div>}
      {current?.history && <>
        {current.history.events.length === 0 ? <p className="alert-history-note">No alerts are saved yet.</p> : <ol className="alert-history-events" aria-label="Saved alerts" tabIndex={0}>
          {current.history.events.map(event => {
            const quota = event.kind === 'quota_reset' || event.kind === 'quota_threshold' ? event : null;
            const title = event.kind === 'quota_threshold' ? `${event.thresholdPercent}% quota used`
              : event.kind === 'quota_reset' ? 'Reset confirmed'
              : event.kind === 'authentication_required' ? 'Sign-in required' : 'Three readings failed';
            return <li key={event.id} data-alert-history-event={event.id}>
              <div className="alert-history-event"><div><strong>{title}</strong><p><bdi>{event.profileLabel}</bdi>{quota && <> · {windowLabel(quota.windowDurationMins)}</>}</p><time dateTime={event.evidenceAtUtc} title={event.evidenceAtUtc}>{dates.format(new Date(event.evidenceAtUtc))}</time><small>{deliverySummary[event.deliveryState]}</small></div>{quota ? <Button variant="outline" onClick={() => onViewUsage(event.profileId)}>View usage<span className="sr-only"> for {event.profileLabel}</span></Button> : onViewAccount && <Button variant="outline" onClick={() => onViewAccount(event.profileId)}>View account<span className="sr-only"> for {event.profileLabel}</span></Button>}</div>
              <Collapsible className="alert-history-source"><CollapsibleTrigger render={<Button variant="ghost" />}>Source details</CollapsibleTrigger><CollapsiblePanel><dl><dt>Source</dt><dd>{event.sourceKind === 'test_fixture' ? 'Synthetic test data' : 'Official OpenAI companion'}</dd>{quota && <><dt>Quota limit</dt><dd><bdi>{quota.limitId}</bdi></dd><dt>Window</dt><dd>{quota.windowRole === 'primary' ? 'Primary' : 'Secondary'} · {quota.windowDurationMins} minutes</dd></>}<dt>Evidence time (UTC)</dt><dd><time dateTime={event.evidenceAtUtc}>{event.evidenceAtUtc}</time></dd><dt>Delivery</dt><dd>{delivery[event.deliveryState]}</dd></dl></CollapsiblePanel></Collapsible>
            </li>;
          })}
        </ol>}
        {current.history.truncated && <p className="alert-history-note">Showing the latest 100 saved events.</p>}
      </>}
    </CollapsiblePanel>
  </Collapsible>;
}
