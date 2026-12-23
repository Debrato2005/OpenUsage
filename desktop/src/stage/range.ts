import { useEffect, useRef, useState } from 'react';
import { invoke, type LocalUsageRange, type LocalUsageView } from '../contracts';

/** The exact Rust view of the selected days. A drag asks for many ranges, so one read runs at a time and the newest range comes next.
 * The last view stays on screen until the next one is here, and an equal view stays the same object, so nothing moves without a reason. A range that fails to load never shows an older one. */
export function useRange(active: boolean, range: LocalUsageRange) {
  const [state, setState] = useState<{ view: LocalUsageView | null; key: string; failed: boolean }>({ view: null, key: '', failed: false });
  const key = JSON.stringify(range), wanted = useRef(key), busy = useRef(false), dirty = useRef(false), alive = useRef(true);
  wanted.current = key;
  const read = useRef(() => {});
  read.current = () => {
    if (busy.current) { dirty.current = true; return; }
    busy.current = true;
    dirty.current = false;
    const own = wanted.current;
    void invoke('load_local_usage', { ...(JSON.parse(own) as LocalUsageRange), period: 'day' }).then(view => { if (view.scope !== 'combined') throw new Error('Mismatched saved scope'); if (alive.current) setState(now => ({ view: now.view && JSON.stringify(now.view) === JSON.stringify(view) ? now.view : view, key: own, failed: false })); })
      .catch(() => { if (alive.current) setState({ view: null, key: own, failed: true }); })
      .finally(() => { busy.current = false; if (alive.current && (dirty.current || wanted.current !== own)) read.current(); });
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const hide = () => { dirty.current = true; setState({ view: null, key: '', failed: false }); };
    window.addEventListener('openusage:names-hidden', hide);
    return () => window.removeEventListener('openusage:names-hidden', hide);
  }, []);
  useEffect(() => {
    if (!active) return;
    read.current();
    const reload = () => read.current();
    window.addEventListener('openusage:scanned', reload);
    return () => { window.removeEventListener('openusage:scanned', reload); };
  }, [active, key]);
  return { view: state.view, failed: state.failed, settled: state.key === key };
}
