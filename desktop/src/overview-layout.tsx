import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { invoke, type OverviewLayout } from './contracts';
import { Sheet, Toggle } from './machine/parts';
import { layoutNow, readLayout } from './start';
import './overview-layout.css';

const cards = {
  tokens: 'Tokens used', value: 'Estimated value', model: 'Top model', days: 'Active days', streak: 'Longest streak', busiest: 'Busiest day', cache: 'Cache reads', left: 'Least left now',
  'side:models': 'Models', 'side:projects': 'Projects', 'side:left': 'Left',
} as const;
type Card = keyof typeof cards;
const ids = Object.keys(cards) as Card[], beside = (id: Card) => id.startsWith('side:');
const groups = [['Summary', ids.filter(id => !beside(id))], ['Beside the board', ids.filter(beside)]] as const;

/** All cards of a group in the chosen order. A card that the layout does not name comes after the others. */
function inOrder(layout: OverviewLayout | null, group: readonly Card[]) {
  const place = (id: Card) => { const index = layout?.order.indexOf(id) ?? -1; return index < 0 ? Infinity : index; };
  return group.map((id, index) => ({ id, index })).sort((a, b) => place(a.id) - place(b.id) || a.index - b.index).map(({ id }) => id);
}
export type ShownCards = { summary: Card[]; side: Card[] };
export function shownCards(layout: OverviewLayout | null): ShownCards {
  const [summary, side] = groups.map(([, group]) => inOrder(layout, group).filter(id => !layout?.hidden.includes(id)));
  return { summary: summary!, side: side! };
}

/** The saved layout. A change shows at once, and the saves follow in the same order. */
export function useOverviewLayout() {
  const [layout, setLayout] = useState<OverviewLayout | null>(() => layoutNow() ?? null), [failed, setFailed] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve()), edited = useRef(false);
  useEffect(() => { let current = true; void readLayout().then(next => { if (current && !edited.current) setLayout(next); }); return () => { current = false; }; }, []);
  const change = (next: OverviewLayout | null) => {
    edited.current = true; setLayout(next);
    queue.current = queue.current.then(() => invoke('save_overview_layout', { layout: next })).then(() => setFailed(false), () => setFailed(true));
  };
  return { layout, change, failed };
}

export function LayoutSheet({ open, onClose, layout, onChange, failed }: { open: boolean; onClose: () => void; layout: OverviewLayout | null; onChange: (layout: OverviewLayout | null) => void; failed: boolean }) {
  const hidden = layout?.hidden ?? [];
  const move = (group: Card[], id: Card, step: -1 | 1) => {
    const from = group.indexOf(id), to = from + step;
    if (to < 0 || to >= group.length) return;
    const next = [...group]; next[from] = next[to]!; next[to] = id;
    onChange({ order: groups.flatMap(([, own]) => own.includes(id) ? next : inOrder(layout, own)), hidden });
  };
  const show = (id: Card, on: boolean) => onChange({ order: groups.flatMap(([, own]) => inOrder(layout, own)), hidden: on ? hidden.filter(other => other !== id) : [...hidden, id] });
  return <Sheet title="Cards" open={open} onClose={onClose}><div className="card-layout" data-overview-layout>
    {groups.map(([title, own]) => { const group = inOrder(layout, own); return <section key={title}><h3>{title}</h3><ol aria-label={title}>{group.map((id, index) => <li key={id} data-card-id={id}>
      <span>{cards[id]}</span>
      <Button variant="ghost" size="sm" aria-label={`Move ${cards[id]} up`} aria-disabled={index === 0 || undefined} data-card-move="up" onClick={() => move(group, id, -1)}>↑</Button>
      <Button variant="ghost" size="sm" aria-label={`Move ${cards[id]} down`} aria-disabled={index === group.length - 1 || undefined} data-card-move="down" onClick={() => move(group, id, 1)}>↓</Button>
      <Toggle label={`Show ${cards[id]}`} on={!hidden.includes(id)} data-card-toggle={id} onChange={on => show(id, on)} />
    </li>)}</ol></section>; })}
    {failed && <p className="operation-error" role="alert">This change could not be saved. Try again.</p>}
    <div className="card-layout-keys"><Button variant="outline" data-overview-layout-reset aria-disabled={!layout || undefined} onClick={() => { if (layout) onChange(null); }}>Reset</Button><Button onClick={onClose}>Done</Button></div>
  </div></Sheet>;
}
