import { useEffect, useState, type ReactNode } from 'react';
import { Button } from './components/ui/button';
import { invoke, type LocalLogsView } from './contracts';
import { SearchIcon } from './icons';
import { customRange } from './local-usage';
import { localLogToolNames } from './local-tools';
import { Sheet } from './machine/parts';
import { Segmented } from './viz';

export type Dialog = 'dates' | 'period' | 'menu' | 'plan' | 'cards' | null;
type Range = { since: string; until: string };

/** True where the tools of the page move into its Menu. */
export function usePhone() {
  const query = '(max-width: 760px)', [phone, setPhone] = useState(() => matchMedia(query).matches);
  useEffect(() => { const media = matchMedia(query), change = () => setPhone(media.matches); media.addEventListener('change', change); return () => media.removeEventListener('change', change); }, []);
  return phone;
}

function DatesForm({ shown, last, onRange }: { shown: Range; last: string; onRange: (range: Range) => void }) {
  const [draft, setDraft] = useState(shown), range = customRange(draft.since, draft.until), valid = range !== null && range.until <= last;
  return <form className="dates-form" onSubmit={event => { event.preventDefault(); if (valid) onRange(range); }}>
    <label>First day<input type="date" value={draft.since} max={last} required onChange={event => setDraft({ ...draft, since: event.currentTarget.value })} /></label>
    <label>Last day<input type="date" value={draft.until} max={last} required onChange={event => setDraft({ ...draft, until: event.currentTarget.value })} /></label>
    <Button type="submit" disabled={!valid}>Apply</Button>
  </form>;
}

type Props = {
  open: Dialog; onOpen: (open: Dialog) => void; periods: readonly (readonly [number, string])[]; period: number; onPeriod: (days: number) => void;
  /** Null while no saved day is known. */ dates: (Range & { last: string }) | null; onRange: (range: Range) => void; onFind: () => void; share: ReactNode;
};
/** The dialogs behind the tools of the page. On a phone they hold the tools that have no room in its bar. */
export function ToolSheets({ open, onOpen, periods, period, onPeriod, dates, onRange, onFind, share }: Props) {
  const close = () => onOpen(null);
  // The next dialog opens after this one has given the focus back.
  const then = (run: () => void) => { close(); requestAnimationFrame(run); };
  const pickDates = <Button variant="outline" disabled={!dates} onClick={() => then(() => onOpen('dates'))}>Dates</Button>;
  return <>
    <Sheet title="Period" open={open === 'period'} onClose={close}><div className="sheet-keys">
      <Segmented label="Period" value={period} options={periods} onChange={days => { onPeriod(days); close(); }} />{pickDates}
    </div></Sheet>
    <Sheet title="Menu" open={open === 'menu'} onClose={close}><div className="sheet-keys">
      <Button variant="outline" onClick={() => then(onFind)}><SearchIcon />Find</Button>{share}{pickDates}<Button variant="outline" data-overview-layout-open onClick={() => then(() => onOpen('cards'))}>Cards</Button>
      <Button variant="outline" onClick={() => { void invoke('open_repository_page').catch(() => undefined); }}>Star on GitHub</Button>
    </div></Sheet>
    <Sheet title="Dates" open={open === 'dates'} onClose={close}>{dates && <DatesForm shown={dates} last={dates.last} onRange={range => { onRange(range); close(); }} />}</Sheet>
  </>;
}

/** Two tools that most people use stand first. The others are named when their logs are here. */
export function FoundTools({ tools }: { tools: LocalLogsView['tools'] }) {
  const first = (['claude', 'codex'] as const).map(id => tools.find(t => t.tool === id) ?? { tool: id, detected: false }), more = tools.filter(t => t.tool !== 'claude' && t.tool !== 'codex'), rest = more.filter(t => !t.detected).length;
  const row = (name: string, found: boolean) => <li key={name}><i className="lamp" data-off={found ? undefined : ''} aria-hidden="true" /><b>{name}</b><span>{found ? 'Found' : 'Not found'}</span></li>;
  return <ul className="found-tools" aria-label="Tools">{[...first, ...more.filter(t => t.detected)].map(t => row(localLogToolNames[t.tool], t.detected))}{rest > 0 && row(`${rest} other ${rest === 1 ? 'tool' : 'tools'}`, false)}</ul>;
}

