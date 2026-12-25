import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Button } from '../components/ui/button';
import { CloseIcon } from '../icons';
import './machine.css';

// The hardware that every page of the machine shares. A page builds its panels from these parts and draws none of its own.

/** The metal frame around a board: brass tabs, vents and rules outside, screws in the corners, and names on the lower rim. */
export function Frame({ well, rim, children, ...rest }: { well?: Ref<HTMLDivElement>; rim?: ReactNode; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return <div className="frame-mount" {...rest}>
    {['t', 'b'].map(side => <span key={side} className="frame-trim" data-side={side} aria-hidden="true"><i /><i /><u /><u /><s /></span>)}
    {['l', 'r'].map(side => <span key={side} className="frame-flank" data-side={side} aria-hidden="true"><i /><i /><s /></span>)}
    <div className="frame-case">
      <span className="frame-screws" aria-hidden="true"><i /><i /><i /><i /></span>
      <div className="frame-well" ref={well}>{children}</div>
      {rim && <div className="frame-rim">{rim}</div>}
    </div>
  </div>;
}

/** A bar of small lights. The white one marks an earlier value on the same scale. */
export function Leds({ share, before }: { share: number; before?: number | undefined }) {
  return <span className="leds" aria-hidden="true" style={{ '--w': share, '--p': before } as CSSProperties}><i />{before !== undefined && <u />}</span>;
}

/** One square for each part of a time. A brighter square holds more, and a dark one holds nothing. */
export function Steps({ values }: { values: number[] }) {
  return <span className="led-steps" aria-hidden="true">{values.map((v, i) => <i key={i} style={{ '--b': v > 0 ? Math.round((.22 + .78 * Math.sqrt(v)) * 100) / 100 : 0 } as CSSProperties} />)}</span>;
}

const turn = (share: number) => (135 + share * 270) * Math.PI / 180;
const ray = (share: number, from: number, to: number) => { const a = turn(share), x = Math.cos(a), y = Math.sin(a); return `M${(28 + x * from).toFixed(2)} ${(28 + y * from).toFixed(2)}L${(28 + x * to).toFixed(2)} ${(28 + y * to).toFixed(2)}`; };
const around = 2 * Math.PI * 18.6 * .75;
const scale = Array.from({ length: 21 }, (_, k) => k / 20);
/** A dial of 0 to 100 percent with a metal knob. The white line marks an even pace. No value leaves every light off. */
export function Dial({ value, even = null, ...rest }: { value: number | null; even?: number | null } & Record<`data-${string}`, string | number | undefined>) {
  const share = value === null ? 0 : Math.max(0, Math.min(1, value / 100));
  return <span className="dial" style={{ '--a': `${(-135 + share * 270).toFixed(1)}deg` } as CSSProperties} {...rest}>
    <svg viewBox="0 0 56 56" aria-hidden="true">
      {scale.map(at => <path key={at} className="dial-tick" data-lit={value !== null && at <= share || undefined} d={ray(at, 22.6, 26)} />)}
      <circle className="dial-track" cx="28" cy="28" r="18.6" transform="rotate(135 28 28)" strokeDasharray={`${around.toFixed(2)} 400`} />
      {value !== null && value > 0 && <circle className="dial-arc" cx="28" cy="28" r="18.6" transform="rotate(135 28 28)" strokeDasharray={`${(around * share).toFixed(2)} 400`} />}
      {even !== null && <><path className="dial-even-edge" d={ray(even, 21, 27.6)} /><path className="dial-even" d={ray(even, 21, 27.6)} /></>}
    </svg><i /></span>;
}

/** A recessed display. */
export function Lcd({ children, className = '' }: { children: ReactNode; className?: string }) { return <span className={`lcd ${className}`}>{children}</span>; }

/** A toggle. Its name says what is on while the lamp shows. */
export function Toggle({ label, on, disabled = false, onChange, ...rest }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void } & Record<`data-${string}`, string | undefined>) {
  return <button type="button" role="switch" className="toggle" aria-label={label} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} {...rest} />;
}

/** One line of a panel: what it is, one short line under it, and its control or value. */
export function Line({ name, small, children, ...rest }: { name: ReactNode; small?: ReactNode; children?: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return <div className="panel-line" {...rest}><span>{name}{small && <small>{small}</small>}</span>{children}</div>;
}

/** A plate of its own: a name, and the lines under it. */
export function Plate({ title, region = false, heading, children, ...rest }: { title: string; /** Lets assistive technology jump to the plate by its name. */ region?: boolean; heading?: Ref<HTMLHeadingElement>; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return <section className="plate rack" aria-label={region ? title : undefined} {...rest}><h3 ref={heading} tabIndex={heading ? -1 : undefined}>{title}</h3>{children}</section>;
}

/** Names with a small key before each. A lit key is what happens, and a dark one is what never does. */
export function Marks({ label, items, off = false, hidden = false }: { label: string; items: readonly string[]; off?: boolean; /** Keeps the label for assistive technology only. */ hidden?: boolean }) {
  return <div className="marks" data-off={off || undefined}><h3 className={hidden ? 'sr-only' : undefined}>{label}</h3><ul aria-label={label}>{items.map(item => <li key={item}>{item}</li>)}</ul></div>;
}

/** The key that plays and stops. */
export function PlayKey({ on, label, stop, onClick }: { on: boolean; label: string; stop: string; onClick: () => void }) {
  return <Button variant="outline" className="play-key" aria-label={on ? stop : label} aria-pressed={on} onClick={onClick}><svg viewBox="0 0 24 24" aria-hidden="true">{on ? <rect x="7" y="7" width="10" height="10" rx="1" /> : <path d="M8.5 6.2v11.6l9.4-5.8z" />}</svg></Button>;
}

/** Two keys that step back and on, with the shown time between them. */
export function Stepper({ label, text, back, on, onStep }: { label: string; text: ReactNode; /** Each name says what the key does. The step is closed when it is null. */ back: [string, boolean]; on: [string, boolean]; onStep: (by: -1 | 1) => void }) {
  const key = ([name, open]: [string, boolean], by: -1 | 1) => <Button variant="ghost" aria-label={name} disabled={!open} onClick={() => onStep(by)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={by < 0 ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5'} /></svg></Button>;
  return <div className="viz-segmented stepper" role="group" aria-label={label}>{key(back, -1)}<span>{text}</span>{key(on, 1)}</div>;
}

/** A dialog in the frame that every dialog shares. The focus goes back to the control that opened it. */
export function Sheet({ title, open, onClose, size = 'narrow', children }: { title: string; open: boolean; onClose: () => void; size?: 'compact' | 'narrow' | 'medium' | 'wide'; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) { back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; node.showModal(); }
    else if (!open && node.open) { node.close(); if (back.current?.isConnected) back.current.focus({ preventScroll: true }); }
  }, [open]);
  return <dialog ref={dialog} className="app-dialog" data-dialog-size={size} aria-label={title} onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    {open && <><div className="app-dialog-head"><h2>{title}</h2><Button variant="outline" aria-label="Close" onClick={onClose}><CloseIcon /></Button></div>{children}</>}
  </dialog>;
}
