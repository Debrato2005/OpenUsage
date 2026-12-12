import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { SceneId } from './scenes';

// One screen fits in a window of this size. A smaller window scrolls as a page.
export const oneScreen = '(min-width: 560px) and (min-height: 700px)';
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, select, textarea, [role="listbox"], [role="slider"]'));
const dialogOpen = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"]')].some(node => node.getClientRects().length > 0);

/** The view tabs. One line slides to the current view. Arrow keys, J, K and the digits change it. */
export function SceneBar({ scenes, scene, active, onScene, onReset, children }: { scenes: { id: SceneId; name: string }[]; scene: SceneId | null; active: boolean; onScene: (id: SceneId) => void; onReset: () => boolean; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null), ids = scenes.map(s => s.id).join();
  useLayoutEffect(() => {
    const node = list.current, mark = line.current;
    if (!node || !mark) return;
    const on = node.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!on) { mark.style.width = '0'; return; }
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
  const latest = useRef({ scenes, scene, onScene, onReset }); latest.current = { scenes, scene, onScene, onReset };
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || dialogOpen()) return;
      const { scenes, scene, onScene, onReset } = latest.current, key = event.key.toLowerCase(), at = scenes.findIndex(s => s.id === scene);
      if (key === 'escape') { if (onReset()) event.preventDefault(); return; }
      const next = key === 'arrowright' || key === 'j' ? scenes[at + 1] : key === 'arrowleft' || key === 'k' ? scenes[at - 1] : /^\d$/.test(key) ? scenes[key === '0' ? 9 : Number(key) - 1] : undefined;
      if (!next) return;
      event.preventDefault();
      if (list.current?.contains(document.activeElement)) list.current.querySelector<HTMLElement>(`[data-scene="${next.id}"]`)?.focus();
      onScene(next.id);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
  return <header className="deck-bar" data-overview-header data-scene-bar>
    <div className="deck-scenes" role="group" aria-label="Views" ref={list}>{scenes.map(s => <button key={s.id} type="button" aria-pressed={s.id === scene} data-scene={s.id} onClick={() => onScene(s.id)}>{s.name}</button>)}<i ref={line} aria-hidden="true" /></div>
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
