import type { KeyProtection } from '../contracts';
import { Button } from '../components/ui/button';
import { Picture, privacy } from './board';
import './privacy.css';

type Props = { protection: KeyProtection; permitted: number | null; onTools: () => void };

const keyLocation: Record<KeyProtection, string> = {
  os_store: 'The system key store protects your database key.',
  key_file: 'A private file beside the database holds the key. Copying the workspace includes the key. Apps running under your account can read it.',
  unavailable: 'OpenUsage could not verify where your database key is stored.',
};

export function PrivacySummary({ protection, permitted, onTools }: Props) {
  const known = protection !== 'unavailable';
  const access = permitted === null ? 'Permissions unavailable'
    : permitted === 0 ? 'No tools enabled' : `${permitted} ${permitted === 1 ? 'tool' : 'tools'} enabled`;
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
        <span>Project names and session or account IDs</span>
      </dd></div>
      <div><dt>Never saved from logs</dt><dd>Prompts, responses, tool output or code</dd></div>
      <div><dt>Telemetry</dt><dd>None collected</dd></div>
    </dl>
  </>;
}
