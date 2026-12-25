import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type PublicProfile as Profile } from '../contracts';
import { DetailLink } from '../detail-panel';
import { failure } from '../leaderboard';
import { Lcd, Line, Marks, Sheet, Toggle } from '../machine/parts';
import { compactCount } from '../overview-charts';
import { dollars } from '../usage-format';
import { TooltipProvider } from '../viz';
import { amount, calendar, DaysBoard } from './days';
import { Face, money, whole } from './field';
import { serial } from './queue';

const na = 'Not available';

/** One total of the preview. It opens the same details as the numbers of the page behind it. */
function Total({ name, value, children }: { name: string; value: string | null; children: ReactNode }) {
  return <div><dt>{name}</dt><dd data-empty={value === null || undefined}><DetailLink label={`${name} details`} details={<dl className="detail-rows">{children}</dl>}>{value ?? na}</DetailLink></dd></div>;
}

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
  const days = useMemo(() => preview?.days ? calendar(preview.windowEnd, preview.days) : null, [preview]);
  const scope = <><dt>Dates</dt><dd>{days ? `${days[0]!.date} to ${days.at(-1)!.date}` : '30 days'}</dd><dt>Last active</dt><dd>{preview?.lastActive ?? na}</dd><dt>Scope</dt><dd>This device</dd><dt>Source</dt><dd>Local logs on this device</dd></>;
  return <Sheet title="Public profile" open={open} onClose={onClose} size="medium">
    <div className="app-dialog-section profile-sheet">
      <Line name="Anyone with the link can open it">{profile ? <Toggle label="Public profile" on={profile.public} disabled={!profile.joined || saving} onChange={next => void change(next)} /> : error && <strong>{na}</strong>}</Line>
      {error && <p className="operation-error" role="alert">{error}</p>}
      {!profile && !error && <p role="status">Loading…</p>}
      {profile?.joined && profile.login && <>
        <article className="profile-card" aria-label="Preview">
          <header><Face login={profile.login} /><span><b><bdi>{profile.login}</bdi></b><small>30 days</small></span><small>Self-reported</small></header>
          {days && <TooltipProvider><DaysBoard days={days} /></TooltipProvider>}
          <dl className="cells">
            <Total name="Tokens" value={preview && compactCount(BigInt(preview.totalTokens))}><dt>Exact value</dt><dd>{preview ? whole(preview.totalTokens) : na}</dd>{scope}
              {days?.map(day => <div className="detail-row-pair" key={day.date}><dt><time>{day.date}</time></dt><dd>{amount(day)}</dd></div>)}</Total>
            <Total name="Estimated value" value={preview?.estimatedValueMicros == null ? null : dollars(preview.estimatedValueMicros)}><dt>Exact value</dt><dd>{preview?.estimatedValueMicros == null ? na : `${money(preview.estimatedValueMicros)}, not money paid`}</dd>{preview?.estimatedValueMicros === null && <><dt>Reason</dt><dd>Some tokens have no price</dd></>}<dt>Prices</dt><dd>Public API prices</dd>{scope}</Total>
            <Total name="Active days" value={preview && whole(preview.activeDays)}><dt>Active days</dt><dd>{preview ? whole(preview.activeDays) : na}</dd>{scope}</Total>
          </dl>
        </article>
        <div className="mark-pair">
          <Marks label="Shown" items={['GitHub name', 'Tokens by day and tool', 'Estimated value', 'Active days']} />
          <Marks label="Never shown" items={['Limits', 'Accounts', 'Projects', 'Prompts']} off />
        </div>
        <div className="profile-link"><Lcd>{link}</Lcd><Button variant="outline" disabled={!profile.public || saving} onClick={() => { if (profile.url) void copy(profile.url); }}>Copy link</Button></div>
        <p role="status" className="profile-copied">{copied === 'copied' ? 'Link copied' : copied === 'failed' ? 'The link could not be copied' : ''}</p>
      </>}
    </div>
  </Sheet>;
}
