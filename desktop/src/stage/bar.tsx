import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { SceneId } from './scenes';

// One screen fits in a window of this size. A smaller window scrolls as a page.
export const oneScreen = '(min-width: 560px) and (min-height: 700px)';
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, select, textarea, [role="listbox"], [role="slider"]'));
const dialogOpen = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"]')].some(node => node.getClientRects().length > 0);

/** The view tabs. One line slides to the current view. Arrow keys, J, K and the digits change it. */
export function SceneBar({ scenes, scene, active, onScene, onReset, children, back }: { back?: boolean; scenes: { id: SceneId; name: string }[]; scene: SceneId | null; active: boolean; onScene: (id: SceneId) => void; onReset: () => boolean; children: ReactNode }) {
  // The other usage pictures are one step from Limits, via Usage. Keep the
  // full set for shortcuts and Find even when only these two tabs are shown.
  const visible = scene === 'left' ? [
    ...scenes.filter(s => s.id === 'left'),
    ...scenes.filter(s => s.id !== 'left').slice(0, 1).map(s => ({ ...s, name: s.id === 'total' ? 'Usage' : s.name }))
  ] : scenes;
  const restore = useRef(false);
  const list = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null), ids = scenes.map(s => s.id).join();
  useLayoutEffect(() => {
    const node = list.current, mark = line.current;
    if (!node || !mark) return;
    const on = node.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!on) { mark.style.width = '0'; return; }
    if (restore.current) { on.focus(); restore.current = false; }
    const place = () => {
      mark.style.width = `${on.offsetWidth}px`;
      mark.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop + on.offsetHeight - mark.offsetHeight}px)`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    observer.observe(on);
    return () => observer.disconnect();
  }, [scene, ids]);
  const latest = useRef({ scenes, visible, scene, onScene, onReset }); latest.current = { scenes, visible, scene, onScene, onReset };
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || dialogOpen()) return;
      const { scenes, visible, scene, onScene, onReset } = latest.current, key = event.key.toLowerCase();
      // Arrow keys on the bar follow the visible tabs. Global shortcuts still
      // follow the original ten-view sequence, even from a compact header.
      const focused = list.current?.contains(event.target as Node) ? (event.target as HTMLElement).dataset.scene : null;
      const arrow = focused && (key === 'arrowleft' || key === 'arrowright');
      const order = arrow ? visible : scenes;
      const at = order.findIndex(s => s.id === (arrow ? focused : scene));
      if (key === 'escape') { if (onReset()) event.preventDefault(); return; }
      const next = key === 'arrowright' || key === 'j' ? order[at + 1] : key === 'arrowleft' || key === 'k' ? order[at - 1] : /^\d$/.test(key) ? scenes[key === '0' ? 9 : Number(key) - 1] : undefined;
      if (!next) return;
      event.preventDefault();
      if (focused && next.id === scene) {
        list.current?.querySelector<HTMLElement>(`[data-scene="${scene}"]`)?.focus();
        return;
      }
      restore.current = !!focused;
      onScene(next.id);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
  return <header className="deck-bar" data-overview-header data-scene-bar>
    <div className="deck-scenes" role="group" aria-label="Views" ref={list}>{visible.map(s => <button key={s.id} type="button" aria-pressed={s.id === scene} data-scene={s.id} onClick={() => onScene(s.id)}>{back && s.id === 'left' && <><span aria-hidden="true">← </span><span className="sr-only">Back to </span></>}{s.name}</button>)}<i ref={line} aria-hidden="true" /></div>
    <div className="deck-tools">{children}</div>
  </header>;
}

/** The wheel over the stage steps through the views. One gesture is one step, and a panel that scrolls keeps its wheel. */
export function useWheel(node: HTMLElement | null, step: (by: number) => void) {
  const latest = useRef(step); latest.current = step;
  useEffect(() => {
    if (!node) return;
    let last = 0, peak = 0, until = 0;
    const onWheel = (event: WheelEvent) => {
      const now = performance.now(), delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX, size = Math.abs(delta), panel = event.target instanceof Element ? event.target.closest<HTMLElement>('.stage-panel') : null;
      if (event.ctrlKey || panel || size < 8 || !matchMedia(oneScreen).matches) return;
      event.preventDefault();
      if (now - last > 160) peak = 0;
      last = now; peak = Math.max(peak, size);
      if (now < until || size < peak * .6) return;
      until = now + 420; latest.current(delta > 0 ? 1 : -1);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [node]);
}
