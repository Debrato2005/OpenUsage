import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type PublicProfile as Profile } from '../contracts';
import { failure } from '../leaderboard';
import { Lcd, Line, Marks, Sheet, Toggle } from '../machine/parts';
import { compactCount } from '../overview-charts';
import { dollars } from '../usage-format';
import { Face, whole } from './field';
import { serial } from './queue';

const na = 'Not available';

/** What others see at the link of a public profile, and the switch that opens and closes it. */
export function PublicProfile({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null), [error, setError] = useState<string | null>(null), [saving, setSaving] = useState(false), [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const shown = useRef(0);
  useEffect(() => {
    if (!open) return;
    const turn = ++shown.current;
    setProfile(null); setError(null); setCopied(null); setSaving(false);
    invoke('load_public_profile').then(value => { if (turn === shown.current) setProfile(value); }, cause => { if (turn === shown.current) setError(failure(cause)); });
    return () => { shown.current++; };
  }, [open]);

  async function change(next: boolean) {
    if (saving) return;
    const turn = shown.current;
    setSaving(true); setError(null); setCopied(null);
    try { const value = await serial(() => invoke('set_public_profile', { public: next })); if (turn === shown.current) setProfile(value); }
    catch (cause) { if (turn === shown.current) setError(failure(cause)); }
    finally { if (turn === shown.current) setSaving(false); }
  }
  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); setCopied('copied'); } catch { setCopied('failed'); }
  }

  const preview = profile?.preview ?? null, link = profile?.url?.replace(/^https?:\/\//, '') ?? null;
  return <Sheet title="Public profile" open={open} onClose={onClose} size="narrow">
    <div className="app-dialog-section profile-sheet">
      <Line name="Anyone with the link can open it">{profile ? <Toggle label="Public profile" on={profile.public} disabled={!profile.joined || saving} onChange={next => void change(next)} /> : error && <strong>{na}</strong>}</Line>
      {error && <p className="operation-error" role="alert">{error}</p>}
      {!profile && !error && <p role="status">Loading…</p>}
      {profile?.joined && profile.login && <>
        <article className="profile-card" aria-label="Preview">
          <header><Face login={profile.login} /><span><b><bdi>{profile.login}</bdi></b><small>30 days</small></span><small>Self-reported</small></header>
          <dl className="cells">
            <div><dt>Tokens</dt><dd data-empty={!preview || undefined}>{preview ? compactCount(BigInt(preview.totalTokens)) : na}</dd></div>
            <div><dt>Estimated value</dt><dd data-empty={preview?.estimatedValueMicros == null || undefined}>{preview?.estimatedValueMicros == null ? na : dollars(preview.estimatedValueMicros)}</dd></div>
            <div><dt>Active days</dt><dd data-empty={!preview || undefined}>{preview ? whole(preview.activeDays) : na}</dd></div>
          </dl>
        </article>
        <div className="mark-pair">
          <Marks label="Shown" items={['GitHub name', 'Tokens by day and tool', 'Estimated value']} />
          <Marks label="Never shown" items={['Limits', 'Accounts', 'Projects', 'Prompts']} off />
        </div>
        <div className="profile-link"><Lcd>{link}</Lcd><Button variant="outline" disabled={!profile.public || saving} onClick={() => { if (profile.url) void copy(profile.url); }}>Copy link</Button></div>
        <p role="status" className="profile-copied">{copied === 'copied' ? 'Link copied' : copied === 'failed' ? 'The link could not be copied' : ''}</p>
      </>}
    </div>
  </Sheet>;
}
