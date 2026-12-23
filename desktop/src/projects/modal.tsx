import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { CloseIcon } from '../icons';
import '../dialog.css';
import './projects.css';

type Props = { title: string; size?: 'narrow' | 'compact' | 'medium'; busy?: boolean; close?: boolean; foot?: ReactNode; onClose: () => void; children: ReactNode };

/** One modal step. Focus returns to the control that opened it. */
export function Modal({ title, size = 'narrow', busy = false, close = false, foot, onClose, children }: Props) {
  const id = useId(), dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current, opener = document.activeElement;
    node?.showModal();
    return () => { node?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={dialog} className="noir-dialog" data-dialog-size={size} aria-modal="true" aria-labelledby={id} aria-busy={busy}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); }}>
    <div className="noir-dialog-head"><h2 id={id}><bdi>{title}</bdi></h2>{close && <Button variant="ghost" aria-label="Close" onClick={onClose}><CloseIcon /></Button>}</div>
    <div className="noir-dialog-section">{children}</div>
    {foot && <div className="noir-dialog-foot"><div className="profile-actions">{foot}</div></div>}
  </dialog>;
}
