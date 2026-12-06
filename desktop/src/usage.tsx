import { useEffect, useState } from 'react';
import { Button } from './components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from './components/ui/select';
import type { ProfileRecord } from './contracts';
import { ProfileActivity } from './activity';
import { QuotaHistory } from './quota-history';
import { ActivityHistory } from './activity-history';
import './ledger/ledger.css';

/** The saved provider readings of one account. */
export function Usage({ profiles, revision, onAccounts, active, requestedProfileId }: { requestedProfileId?: string | null; active: boolean; profiles: ProfileRecord[]; revision: number; onAccounts: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => { if (active && requestedProfileId) setSelected(requestedProfileId); }, [active, requestedProfileId]);
  const profile = profiles.find(value => value.id === selected) ?? profiles.find(value => !value.archived) ?? profiles[0];
  if (!active) return null;
  return <section className="deck ledger ledger-provider" aria-label="Provider readings">
    <header className="deck-bar ledger-bar">
      {profile && <Select modal={false} value={profile.id} items={Object.fromEntries(profiles.map(value => [value.id, `${value.label}${value.archived ? ' (archived)' : ''}`]))} onValueChange={setSelected}>
        <SelectTrigger aria-label="Usage profile"><SelectValue /></SelectTrigger><SelectPopup>{profiles.map(value => <SelectItem key={value.id} value={value.id}>{value.label}{value.archived ? ' (archived)' : ''}</SelectItem>)}</SelectPopup>
      </Select>}
    </header>
    {profile ? <div className="ledger-readings"><QuotaHistory key={`history:${profile.id}`} profile={profile} revision={revision} /><div className="ledger-activity"><ProfileActivity key={profile.id} readingRevision={String(revision)} profileId={profile.id} profileLabel={profile.label} summaryOnly>{() => null}</ProfileActivity><ActivityHistory key={`activity-history:${profile.id}`} profile={profile} revision={revision} /></div></div>
      : <div className="empty-state ledger-message"><h3>No saved readings yet</h3><Button variant="outline" onClick={onAccounts}>Manage accounts</Button></div>}
  </section>;
}
