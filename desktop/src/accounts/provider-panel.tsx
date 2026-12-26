import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { Radio, RadioGroup } from '../components/ui/radio-group';
import {
  invoke,
  type ProfileProvider,
  type ProfileRecord,
  type ProviderCliStatus,
  type SavedProfileQuota,
} from '../contracts';
import { providerFailure } from '../provider-errors';

const PROVIDER_TITLES: Record<Exclude<ProfileProvider, 'codex'>, string> = {
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  gemini: 'Gemini CLI',
  fixture_api: 'Fixture API',
  fixture_device: 'Fixture Device',
  'github-copilot': 'GitHub Copilot',
  kiro: 'Kiro',
  openrouter: 'OpenRouter',
  glm: 'GLM',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  cline: 'Cline',
};
const KEYED_PROVIDERS: ReadonlySet<string> = new Set(['fixture_api', 'openrouter', 'glm', 'deepseek', 'kimi', 'minimax', 'cline']);

/** Official CLI sign-in, opt-in Claude statusLine hook, and manual quota controls for non-Codex profiles. */
export function CliProviderPanel({ profile, active = true, busy, signInRequest = 0, onQuotaUpdated, onProfilesChanged }: {
  profile: ProfileRecord;
  active?: boolean;
  busy: boolean;
  signInRequest?: number;
  onQuotaUpdated: (quota: SavedProfileQuota | null) => void;
  onProfilesChanged: () => Promise<void>;
}) {
  const provider = (profile.provider ?? 'codex') as Exclude<ProfileProvider, 'codex'>;
  const [status, setStatus] = useState<ProviderCliStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [working, setWorking] = useState(false);
  const [hookConsent, setHookConsent] = useState(false);
  const [hookScope, setHookScope] = useState<'default' | 'isolated'>('default');
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [authCode, setAuthCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handledSignIn = useRef(0);

  useEffect(() => {
    setHookScope('default');
    setHookConsent(false);
    if (!active) return;
    let activeReq = true;
    setLoadingStatus(true);
    setError(null);
    void invoke('load_provider_status', { profileId: profile.id }).then(next => {
      if (activeReq) setStatus(next);
    }).catch(() => {
      if (activeReq) setError('Could not inspect local CLI status.');
    }).finally(() => {
      if (activeReq) setLoadingStatus(false);
    });
    return () => { activeReq = false; };
  }, [profile.id, active]);

  useEffect(() => {
    if (!signInRequest || handledSignIn.current === signInRequest || busy || working) return;
    const isFixture = provider === 'fixture_api' || provider === 'fixture_device' || provider === 'github-copilot' || provider === 'kiro' || KEYED_PROVIDERS.has(provider);
    if (!isFixture && (loadingStatus || (status ? !status.installed : false))) return;
    handledSignIn.current = signInRequest;
    if (!KEYED_PROVIDERS.has(provider) && provider !== 'kiro') void startLogin('browser');
  }, [signInRequest, busy, working, loadingStatus, status, provider]);

  async function startLogin(mode: 'browser' | 'no_browser') {
    if (busy || working) return;
    setWorking(true); setError(null); setMessage(null); setAuthUrl(null);
    try {
      const result = await invoke('start_provider_cli_login', { profileId: profile.id, mode, confirmed: true });
      setMessage(result.message);
      setAuthUrl(result.authUrl);
    } catch (reason) {
      setError(reason === 'provider_capacity_reached' || reason === 'provider_login_in_progress'
        ? 'Another sign-in is in progress. Finish or cancel it, then try again.'
        : reason === 'provider_login_unavailable' ? providerFailure(reason) : `Could not start ${PROVIDER_TITLES[provider]} sign-in. Check the CLI installation and try again.`);
    } finally {
      setWorking(false);
    }
  }

  async function submitCode() {
    const code = authCode.trim();
    if (!code || busy || working) return;
    setWorking(true); setError(null);
    try {
      const result = await invoke('submit_provider_cli_code', { profileId: profile.id, code });
      setMessage(result.message);
      if (result.accepted) { setAuthCode(''); setAuthUrl(null); }
    } catch {
      setError('Could not send the authorization code.');
    } finally {
      setWorking(false);
    }
  }

  async function refreshQuota() {
    if (busy || working) return;
    setWorking(true); setError(null); setMessage(null);
    try {
      const result = await invoke('refresh_provider_quota', { profileId: profile.id });
      setMessage(result.message);
      if (result.quota) onQuotaUpdated(result.quota);
      await onProfilesChanged().catch(() => {});
      const nextStatus = await invoke('load_provider_status', { profileId: profile.id }).catch(() => null);
      if (nextStatus) setStatus(nextStatus);
    } catch {
      setError(`Could not refresh ${PROVIDER_TITLES[provider]} usage.`);
    } finally {
      setWorking(false);
    }
  }

  async function installHook() {
    if (!hookConsent || busy || working) return;
    setWorking(true); setError(null); setMessage(null);
    try {
      const res = await invoke('install_claude_statusline_hook', { profileId: profile.id, confirmed: true, scope: hookScope });
      setStatus(cur => cur ? { ...cur, hookInstalled: res.hookInstalled, hookChained: res.hookChained, hookBlockedReason: res.hookBlockedReason } : cur);
      if (res.hookBlockedReason) setError(res.hookBlockedReason);
      else setMessage(res.hookChained ? 'statusLine hook installed and chained.' : 'statusLine hook installed.');
      setHookConsent(false);
    } catch {
      setError('Could not install the statusLine hook.');
    } finally {
      setWorking(false);
    }
  }

  async function uninstallHook() {
    if (busy || working) return;
    setWorking(true); setError(null); setMessage(null);
    try {
      const res = await invoke('uninstall_claude_statusline_hook', { profileId: profile.id });
      setStatus(cur => cur ? { ...cur, hookInstalled: res.hookInstalled, hookChained: res.hookChained, hookBlockedReason: res.hookBlockedReason } : cur);
      setMessage('statusLine hook removed.');
    } catch {
      setError('Could not remove the statusLine hook.');
    } finally {
      setWorking(false);
    }
  }

  if (provider === 'fixture_api' || provider === 'fixture_device' || provider === 'github-copilot' || provider === 'kiro' || KEYED_PROVIDERS.has(provider)) {
    const needsDeviceSignIn = (provider === 'fixture_device' || provider === 'github-copilot') && profile.connectionState !== 'connected';
    return <div className="cli-provider-actions">
      {needsDeviceSignIn && <Button type="button" data-provider-login={profile.id} disabled={busy || working}
        onClick={() => void startLogin('browser')}>Sign in with {PROVIDER_TITLES[provider]}</Button>}
      {!needsDeviceSignIn && <Button type="button" disabled={busy || working}
        onClick={() => void refreshQuota()}>Refresh now</Button>}
      {authUrl && <div className="cli-provider-code">
        <a href={authUrl} target="_blank" rel="noreferrer">{authUrl}</a>
      </div>}
      {message && <span role="status">{message}</span>}
      {error && <span role="alert">{error}</span>}
    </div>;
  }

  const hookLabel = status?.hookInstalled
    ? status.hookChained ? 'Chained' : 'Installed'
    : 'Not installed';

  return <section className="cli-provider-panel" data-provider-panel={provider} aria-label={`${PROVIDER_TITLES[provider]} controls`}>
    <div className="cli-provider-actions">
      <Button
        type="button"
        variant="default"
        className="primary-button"
        data-provider-login={profile.id}
        disabled={busy || working || loadingStatus || (status ? !status.installed : false)}
        onClick={() => { void startLogin('browser'); }}
      >Sign in with {PROVIDER_TITLES[provider]}</Button>
      {provider === 'antigravity' && <Button
        type="button"
        variant="outline"
        className="secondary-button"
        data-provider-login-code={profile.id}
        disabled={busy || working || loadingStatus || (status ? !status.installed : false)}
        onClick={() => { void startLogin('no_browser'); }}
      >Paste sign-in code</Button>}
      {provider !== 'gemini' && <Button
        type="button"
        variant="outline"
        className="secondary-button"
        data-provider-refresh={profile.id}
        disabled={busy || working || loadingStatus}
        onClick={() => { void refreshQuota(); }}
      >{provider === 'antigravity' ? 'Refresh usage' : 'Refresh'}</Button>}
    </div>

    {provider === 'gemini' && <p className="accounts-muted cli-provider-note" data-gemini-quota-note>Quota: Not available. Gemini CLI exposes no non-interactive quota API.</p>}

    {status && !status.installed && <p className="operation-error" role="alert">{PROVIDER_TITLES[provider]} CLI was not found on PATH.</p>}

    {authUrl && <div className="cli-provider-code">
      <p className="accounts-muted">{authUrl}</p>
      <div className="cli-provider-actions">
        <Input
          type="text"
          aria-label="Authorization code"
          placeholder="Authorization code"
          autoComplete="off"
          value={authCode}
          disabled={busy || working}
          onChange={event => setAuthCode(event.target.value)}
        />
        <Button type="button" variant="outline" disabled={busy || working || !authCode.trim()} onClick={() => { void submitCode(); }}>Submit code</Button>
      </div>
    </div>}

    {provider === 'claude' && <div className="cli-hook-section">
      <div className="cli-hook-head">
        <span>statusLine hook</span>
        <strong data-claude-hook-status>{hookLabel}</strong>
      </div>
      {status?.hookBlockedReason && <p className="operation-error" role="alert">{status.hookBlockedReason}</p>}
      {!status?.hookInstalled ? <>
        <fieldset className="cli-hook-scope">
          <legend>Settings location</legend>
          <RadioGroup
            aria-label="Settings location"
            name={`claude-hook-scope-${profile.id}`}
            value={hookScope}
            disabled={busy || working || loadingStatus}
            onValueChange={value => {
              if (value !== 'default' && value !== 'isolated') return;
              if (value !== hookScope) {
                setHookScope(value);
                setHookConsent(false);
              }
            }}
          >
            <label><Radio value="default" /><span>Default (~/.claude)</span></label>
            <label><Radio value="isolated" /><span>Isolated profile folder</span></label>
          </RadioGroup>
        </fieldset>
        <label className="cli-hook-consent">
          <Checkbox
            nativeButton
            render={<button type="button" />}
            checked={hookConsent}
            disabled={busy || working || loadingStatus}
            data-claude-hook-consent
            onCheckedChange={checked => setHookConsent(checked === true)}
          />
          <span>{hookScope === 'isolated'
            ? "Allow OpenUsage to capture rate limits via Claude Code statusLine (chains existing hook; covers this account's isolated folder)."
            : 'Allow OpenUsage to capture rate limits via Claude Code statusLine (chains existing hook; covers normal ~/.claude).'}</span>
        </label>
        <div className="cli-provider-actions">
          <Button
            type="button"
            variant="outline"
            className="secondary-button"
            data-claude-hook-install
            disabled={!hookConsent || busy || working || loadingStatus}
            onClick={() => { void installHook(); }}
          >Install hook</Button>
        </div>
      </> : <div className="cli-provider-actions">
        <Button
          type="button"
          variant="outline"
          className="secondary-button"
          data-claude-hook-uninstall
          disabled={busy || working}
          onClick={() => { void uninstallHook(); }}
        >Undo hook</Button>
      </div>}
    </div>}

    {status?.signInCommand && <details className="cli-command-details">
      <summary>Manual sign-in command</summary>
      <code className="cli-command-code">{status.signInCommand}</code>
    </details>}

    {message && <p className="profile-status" role="status">{message}</p>}
    {error && <p className="operation-error" role="alert">{error}</p>}
  </section>;
}
