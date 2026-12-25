import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Field, FieldLabel } from './ui/field';
import { CloseIcon } from '../icons';

type Hooks = Record<`data-${string}`, string | boolean>;
type Fate = { name: string; items: ReactNode[] };

/** One question before something ends: what goes, what stays, and a way out that has the focus first. */
export function Question({ open, title, goes, stays, confirm, onConfirm, onCancel, returnTo, choice, lead, consent, busy = false, blocked = false, error, recovery, hooks = {} }: {
  open: boolean; title: ReactNode; goes: Fate; stays: Fate; confirm: string;
  onConfirm: () => void; onCancel: () => void;
  /** Gets the focus back when the question closes. */
  returnTo: () => HTMLElement | null | undefined;
  choice?: ReactNode; lead?: ReactNode;
  consent?: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void };
  /** An operation runs, so the question stays open. */
  busy?: boolean;
  blocked?: boolean;
  error?: string | null; recovery?: ReactNode;
  hooks?: { dialog?: Hooks; cancel?: Hooks; confirm?: Hooks; consent?: Hooks; error?: Hooks };
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) { node.showModal(); cancel.current?.focus(); }
    else if (!open && node.open) { node.close(); returnTo()?.focus({ preventScroll: true }); }
  }, [open]);
  useEffect(() => { if (open && error && !busy) failure.current?.focus(); }, [open, error, busy]);
  const dismiss = () => { if (open && !busy) onCancel(); };
  /** WebKit would otherwise Tab from the last button to the dialog behind this one. */
  const wrap = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
    const [from, to] = event.shiftKey ? [buttons[0], buttons.at(-1)] : [buttons.at(-1), buttons[0]];
    if (from && document.activeElement === from) { event.preventDefault(); to?.focus(); }
  };
  const fate = (kind: 'goes' | 'stays', { name, items }: Fate) => <section>
    <h3 id={`${id}-${kind}`}>{name}</h3>
    <ul role="list" aria-labelledby={`${id}-${kind}`} data-fate={kind}>{items.map((item, index) => <li key={index}><span>{item}</span></li>)}</ul>
  </section>;
  return <dialog ref={dialog} className="question app-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-scope`} {...hooks.dialog} onKeyDown={wrap}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); dismiss(); }} onClose={event => { event.stopPropagation(); dismiss(); }}>
    <form className="app-dialog-form" aria-labelledby={`${id}-title`} aria-busy={busy} onSubmit={event => { event.preventDefault(); if (!busy && !blocked && (!consent || consent.checked)) onConfirm(); }}>
      <div className="app-dialog-head"><h2 id={`${id}-title`}>{title}</h2><Button variant="outline" aria-label="Close" disabled={busy} onClick={dismiss}><CloseIcon /></Button></div>
      {choice && <div className="app-dialog-section">{choice}</div>}
      <div className="app-dialog-section" id={`${id}-scope`}>
        {lead && <p>{lead}</p>}
        <div className="question-fates">{fate('goes', goes)}{fate('stays', stays)}</div>
      </div>
      <div className="app-dialog-foot">
        {consent && <Field disabled={consent.disabled}><FieldLabel className="question-consent toggle-line"><Checkbox nativeButton render={<button type="button" />} checked={consent.checked} disabled={consent.disabled} {...hooks.consent} onCheckedChange={checked => consent.onChange(checked === true)} />{consent.label}</FieldLabel></Field>}
        {open && error && <><p ref={failure} className="operation-error" role="alert" tabIndex={-1} {...hooks.error}>{error}</p>{recovery && <div className="profile-actions">{recovery}</div>}</>}
        <div className="profile-actions">
          <Button ref={cancel} variant="outline" disabled={busy} {...hooks.cancel} onClick={dismiss}>Cancel</Button>
          <Button variant="destructive" type="submit" disabled={busy || blocked || consent && !consent.checked} {...hooks.confirm}>{confirm}</Button>
        </div>
      </div>
    </form>
  </dialog>;
}
