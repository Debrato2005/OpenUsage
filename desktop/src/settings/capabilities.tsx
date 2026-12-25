import { useEffect, useState } from 'react';
import { invoke, type CapabilityEntry, type CapabilityRecord } from '../contracts';

const COLUMNS = [
  ['quota', 'Quota'],
  ['balance', 'Balance'],
  ['activity', 'Activity'],
  ['cost', 'Cost'],
  ['history', 'History'],
  ['signIn', 'Sign-in'],
] as const;

type State = { record: CapabilityRecord; enabled: Record<string, boolean> };

function CapabilityCell({ id, cap }: { id: string; cap: CapabilityEntry }) {
  if (cap.state === 'available') {
    return <td>Yes{cap.mark === 'Unverified' ? ' · Unverified' : ''}</td>;
  }
  const label = cap.state === 'unsupported' ? 'Unsupported' : 'Not available';
  const descId = `cap-detail-${id}`;
  return <td aria-describedby={descId}>
    {label}{' '}
    <span id={descId} className="sr-only">{cap.detail}</span>
  </td>;
}

export function ProviderCapabilities() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void invoke('load_capabilities').then(
      next => { if (active) setState(next); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, []);

  if (error) return <p role="alert" className="operation-error">Provider capabilities unavailable.</p>;
  if (!state) return null;

  async function toggle(adapterId: string, enabled: boolean) {
    try {
      const next = await invoke('set_adapter_enabled', { adapterId, enabled });
      setState(next);
    } catch {
      setError(true);
    }
  }

  return <section className="provider-capabilities plate rack" aria-label="Provider capabilities">
    <table aria-label="Provider capabilities">
      <thead>
        <tr>
          <th scope="col">Provider</th>
          <th scope="col">Adapters</th>
          {COLUMNS.map(([, label]) => <th key={label} scope="col">{label}</th>)}
        </tr>
      </thead>
      <tbody>
        {state.record.providers.map(provider => {
          const configurable = provider.adapters.filter(a => a.level !== 'local_log');
          return <tr key={provider.id}>
            <th scope="row">{provider.name}</th>
            <td>
              {configurable.map(adapter => {
                const checked = state.enabled[adapter.id] ?? adapter.defaultEnabled;
                return <label key={adapter.id} className="capability-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={`Use ${adapter.tool}`}
                    aria-checked={checked}
                    checked={checked}
                    onChange={event => { void toggle(adapter.id, event.target.checked); }}
                  />
                  <span>{adapter.tool}</span>
                </label>;
              })}
            </td>
            {COLUMNS.map(([key]) => <CapabilityCell key={key} id={`${provider.id}-${key}`} cap={provider.capabilities[key]} />)}
          </tr>;
        })}
      </tbody>
    </table>
  </section>;
}
