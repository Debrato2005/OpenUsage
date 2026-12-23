import { useState } from 'react';
import type { KeyProtection } from '../contracts';
import { Button } from '../components/ui/button';
import { useProjectSwitches } from '../projects/store';
import { Picture, privacy } from './board';
import './privacy.css';

type Props = { protection: KeyProtection; permitted: number | null; onTools: () => void };

const keyLocation: Record<KeyProtection, string> = {
  os_store: 'The system key store protects your database key.',
  key_file: 'A private file beside the database holds the key. Copying the workspace includes the key. Apps running under your account can read it.',
  unavailable: 'OpenUsage could not verify where your database key is stored.',
};

export function PrivacySummary({ protection, permitted, onTools }: Props) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const names = useProjectSwitches(true)?.some(s => s.on || s.saved);
  const known = protection !== 'unavailable';
  const access = permitted === null ? 'Permissions unavailable'
    : permitted === 0 ? 'No tools enabled' : `${permitted} ${permitted === 1 ? 'tool' : 'tools'} enabled`;
  const copyDiagnostics = () => {
    // OU-UI-035: strictly redacted metadata — no labels, paths, tokens, or keys.
    const report = [
      'OpenUsage 0.1.0',
      'Scanner: ccusage 20.0.48 (MIT, modified with OpenUsage patches)',
      `Key protection: ${protection}`,
      `Tools enabled: ${permitted ?? 'unknown'}`,
      `Platform: ${navigator.platform || 'Linux'}`,
    ].join('\n');
    void navigator.clipboard?.writeText(report).then(() => setCopied('done'), () => setCopied('failed'));
  };
  return <>
    <div className="privacy-protection">
      <div>
        <h3>{known ? 'Local database encrypted' : 'Key protection unavailable'}</h3>
        <p>{keyLocation[protection]}</p>
      </div>
      {known && <Picture cells={privacy(protection).cells} />}
    </div>
    <dl className="privacy-facts">
      <div><dt>Local log access<small>Scans enable new tools. Disabled tools stay off.</small></dt>
        <dd>{access}<Button variant="outline" aria-controls="settings-tools" onClick={event => {
          event.currentTarget.closest('.settings-board')?.querySelector<HTMLButtonElement>('[data-settings-tile="tools"]')?.focus();
          onTools();
        }}>Review tools</Button></dd>
      </div>
      <div><dt>Saved from logs</dt><dd className="privacy-records">
        <span>Token counts, dates, tools, models and estimated value</span>
        <span>{names ? 'Project names and session or account IDs' : 'Session or account IDs'}</span>
      </dd></div>
      <div><dt>Never saved from logs</dt><dd>Prompts, responses, tool output or code</dd></div>
      <div><dt>Telemetry</dt><dd>None collected</dd></div>
      <div><dt>Versions<small>OpenUsage 0.1.0 · <a href="https://github.com/ryoppippi/ccusage" target="_blank" rel="noopener noreferrer">ccusage 20.0.48</a> (MIT, modified with <a href="https://github.com/Debrato2005/OpenUsage/tree/main/patches/ccusage" target="_blank" rel="noopener noreferrer">OpenUsage patches</a>)</small></dt>
        <dd><Button variant="outline" onClick={copyDiagnostics}>{copied === 'done' ? 'Diagnostics copied' : copied === 'failed' ? 'Copy failed' : 'Report a problem'}</Button></dd>
      </div>
    </dl>
  </>;
}
