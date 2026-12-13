import { useState } from 'react';
import { Button } from '../components/ui/button';
import { DetailPanel } from '../detail-panel';
import './guide.css';

// Only the guide's dismissal is kept here. It is not workspace data and is not synced.
const preference = 'openusage:workbench-guide-dismissed';
function dismissed() {
  try { return localStorage.getItem(preference) === '1'; }
  catch { return false; }
}

export function useWorkbenchGuide() {
  const [seen, setSeen] = useState(dismissed);
  const [open, setOpen] = useState(false);
  const finish = () => {
    try { localStorage.setItem(preference, '1'); } catch { /* Keep this session usable without storage. */ }
    setSeen(true);
    setOpen(false);
  };
  return { seen, open, show: () => setOpen(true), close: () => setOpen(false), finish };
}

type Guide = ReturnType<typeof useWorkbenchGuide>;

export function WorkbenchGuidePrompt({ guide, restore }: { guide: Guide; restore: () => void }) {
  if (guide.seen) return null;
  return <aside className="workbench-guide-prompt" aria-label="Getting started" data-workbench-guide-prompt>
    <span>New here?</span>
    <Button variant="link" size="sm" aria-haspopup="dialog" onClick={guide.show}>Quick guide</Button>
    <Button variant="ghost" size="sm" onClick={() => { guide.finish(); restore(); }}>Skip</Button>
  </aside>;
}

export function WorkbenchGuide({ guide, connected, onFinish }: { guide: Guide; connected: boolean; onFinish: () => void }) {
  const limits = <li><strong>Check a limit before you start.</strong><p>In Overview → Limits, check what’s left and when it’s expected to reset. If there’s enough history, select “Usually” to see the Ghost comparison.</p></li>;
  const plan = <li><strong>Plan a block or look back.</strong><p>Choose “Plan a work block” to see which resets fall inside it. Open More views for Replay and plan coverage.</p></li>;
  const usage = <li><strong>See where your usage went.</strong><p>{connected ? 'If local usage is available, choose Usage, then Days, to explore activity, records, and your Fingerprint.' : 'In Overview, open Days to explore activity, records, and your Fingerprint. You can do this without connecting an account.'}</p></li>;
  return <DetailPanel open={guide.open} onClose={guide.close} label="Quick guide to OpenUsage" title="Start with a question">
    <ol className="workbench-guide-steps">{connected ? <>{limits}{plan}{usage}</> : <>{usage}<li><strong>Connect an account only if you want quota.</strong><p>Use Accounts to connect a supported provider. When there’s a saved reading, Overview → Limits shows the remaining amount and expected reset.</p></li></>}</ol>
    <Button variant="outline" onClick={() => { guide.finish(); onFinish(); }}>Done</Button>
  </DetailPanel>;
}
