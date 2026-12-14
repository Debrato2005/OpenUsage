import { useEffect, useRef, useState } from 'react';
import { Button } from './components/ui/button';
import { Checkbox } from './components/ui/checkbox';
import { invoke, type ShareComponent, type ShareDetails, type ShareImage, type ShareKind, type SharePalette, type ShareRange, type ShareReceipt, type ShareStyle } from './contracts';
import { CloseIcon, SearchIcon, ShareIcon } from './icons';
import { compactCount } from './usage-format';
import { Segmented } from './viz';
import './share.css';

// Draws the Rust-made SVG at twice its size. Rust checks the PNG before it saves it.
async function png(url: string, width: number, height: number) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('png');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

const componentNames: Record<ShareComponent, string> = { inputTokens: 'Input tokens', outputTokens: 'Output tokens', cacheReadTokens: 'Cache read tokens', cacheWriteTokens: 'Cache write tokens', reasoningTokens: 'Reasoning tokens' };
const grouped = (value: string | null) => value === null ? 'Not available' : value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const styles: Record<ShareStyle, string> = { orbit: 'Orbit', signal: 'Stripes', grid: 'Grid' };
const palettes: Record<SharePalette, string> = { original: 'Original', cool: 'Cool', warm: 'Warm' };
const paletteOptions = Object.entries(palettes) as [SharePalette, string][];
const styleOptions = (Object.keys(styles) as ShareStyle[]).map(style => [style, <>
  <svg aria-hidden="true" className="share-motif" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {style === 'orbit' && <g transform="rotate(-23 12 12)"><ellipse cx="12" cy="12" rx="10" ry="5.8" /><ellipse cx="12" cy="12" rx="5.5" ry="2.5" /></g>}
    {style === 'signal' && <path d="M3 9C8 1 16 13 21 5M3 14C8 6 16 18 21 10M3 19C8 11 16 23 21 15" />}
    {style === 'grid' && <path d="M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5V19M16.5 4.5l-9 5V19" />}
  </svg>
  <span>{styles[style]}</span>
</>] as const);
const lastDays = (days: number) => <span><span className="share-last">Last </span>{days}<span className="share-day-unit"> days</span><span className="share-short-unit" aria-hidden="true">d</span></span>;
const periods = [
  ['year', lastDays(365)], ['7d', lastDays(7)], ['30d', lastDays(30)], ['90d', lastDays(90)],
  ['month', 'This month'],
] as const;

// Speak the same rounded headline as the artwork. Intl's compact scale stops at T.
function portraitTokens(total: bigint) {
  if (total === 0n) return '0';
  if (total < 1000n) return 'Under 1K';
  if (total < 999_950_000_000_000n) return compactCount(total);
  return new Intl.NumberFormat('en-US', { notation: 'engineering', maximumFractionDigits: 1 })
    .format(total).replace('E', ' times 10 to the power of ');
}

function portraitAlt(style: ShareStyle, { activeDays, totalTokens }: ShareDetails, summary: string, showTokens: boolean, showStreak: boolean) {
  const title = `Wrapped portrait · ${styles[style]}`;
  if (activeDays === null) return `${title} · No data`;
  const parts = [title, `${activeDays} active ${activeDays === 1 ? 'day' : 'days'}`];
  if (showTokens && totalTokens !== null) parts.push(`${portraitTokens(BigInt(totalTokens))} tokens`);
  // The streak is public artwork text, not a field in the private receipt.
  const streak = showStreak && summary.match(/, longest streak: (\d{1,3} days?)$/)?.[1];
  if (streak) parts.push(`Longest streak: ${streak}`);
  if (style === 'grid' && activeDays > 0) parts.push('1 tile per active day');
  return parts.join(' · ');
}

function ReceiptDetails({ details }: { details: ShareDetails }) {
  return <details className="share-details" data-share-details>
    <summary><span>Details</span><span aria-hidden="true" className="share-show">Show</span><span aria-hidden="true" className="share-hide">Hide</span></summary>
    <dl>
      <dt>Period</dt><dd>{details.startDate} to {details.endDate} · {details.timeZone}</dd>
      <dt>Tokens</dt><dd>{grouped(details.totalTokens)}</dd>
      <dt>Estimated API value</dt><dd>{details.estimatedValueDisplay ?? 'Not available'}{details.estimatedValueDisplay !== null && !details.estimateComplete ? ' · Incomplete' : ''}</dd>
      <dt>Currency</dt><dd>USD</dd>
      <dt>Active days</dt><dd>{details.activeDays ?? 'Not available'}</dd>
      <dt>Pricing basis</dt><dd>{details.pricingBasis}</dd>
      <dt>Source scope</dt><dd>{details.sourceScope}</dd>
      <dt>Coverage</dt><dd>{details.savedDays} saved {details.savedDays === 1 ? 'day' : 'days'} · {details.missingDays} {details.missingDays === 1 ? 'day' : 'days'} without saved usage{details.logsGone ? ' · A later scan reported less' : ''}</dd>
      <dt>Unavailable components</dt><dd>{details.totalTokens === null ? 'Tokens, active days, and estimated API value' : details.missingComponents.length ? details.missingComponents.map(key => componentNames[key]).join(', ') : 'None'}</dd>
    </dl>
  </details>;
}

/** A preview of each image and an explicit save, made on this device (OU-SHARE-001, OU-SHARE-003). */
function ShareDialog({ onClose, scope = 'combined', fingerprint }: {
  fingerprint?: ShareRange | undefined; onClose: () => void; scope?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const refreshControl = useRef<HTMLButtonElement>(null);
  const previewControl = useRef<HTMLButtonElement>(null);
  const saveOutcome = useRef<HTMLParagraphElement>(null);
  const saveTrigger = useRef<HTMLButtonElement | null>(null);
  const refreshFocus = useRef(false);
  const [kind, setKind] = useState<ShareKind>(fingerprint ? 'fingerprint' : 'wrapped');
  const [layout, setLayout] = useState<'receipt' | 'portrait'>('portrait');
  const [style, setStyle] = useState<ShareStyle>('grid');
  const [customize, setCustomize] = useState(true);
  const [palette, setPalette] = useState<SharePalette>('cool');
  const [showTokens, setShowTokens] = useState(true);
  const [showStreak, setShowStreak] = useState(true);
  const [range, setRange] = useState<ShareRange>(fingerprint ?? 'year');
  const [branding, setBranding] = useState(true);
  const [preview, setPreview] = useState<{ key: string; image: ShareImage; url: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [large, setLarge] = useState(false);
  const portrait = kind === 'wrapped' && layout === 'portrait';
  const customizeLabel = customize ? 'Hide options' : 'Customize';
  const hidden = !showTokens && !showStreak ? 'Stats hidden' : !showTokens ? 'Tokens hidden' : !showStreak ? 'Streak hidden' : null;
  const customization = [palette !== 'original' && palettes[palette], hidden].filter(Boolean).join(' · ');
  const args = { kind, branding, ...(portrait ? { layout: 'portrait' as const, style, palette, showTokens, showStreak } : {}), ...((kind === 'wrapped' || kind === 'fingerprint') && range !== 'year' ? { range } : {}), ...(scope === 'combined' ? {} : { scope }) };
  const key = JSON.stringify([args, refresh]);
  const visiblePreview = preview?.key === key ? preview : null;
  const image = visiblePreview?.image;
  const url = visiblePreview?.url;
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ShareReceipt | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { const current = dialog.current; if (current && !current.open) current.showModal(); }, []);
  useEffect(() => {
    let current = true;
    let objectUrl: string | null = null;
    setPreview(null); setReceipt(null); setError(null); setStale(false);
    if (!portrait) setLarge(false);
    // Cancel superseded previews before starting IPC, including StrictMode's mount probe.
    const timer = window.setTimeout(() => {
      void invoke('load_share_image', args).then(value => {
        if (!current) return;
        objectUrl = URL.createObjectURL(new Blob([value.svg], { type: 'image/svg+xml' }));
        setPreview({ image: value, url: objectUrl, key });
      }).catch(() => { if (current) setError('OpenUsage could not make this image. Try again.'); });
    }, 0);
    return () => { current = false; window.clearTimeout(timer); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [key]);
  useEffect(() => {
    if (stale || error && !image) {
      refreshControl.current?.focus();
      saveTrigger.current = null;
    } else if (!busy && (receipt || error)) {
      const trigger = saveTrigger.current;
      if (trigger && document.activeElement === document.body && document.hasFocus()) trigger.focus({ preventScroll: true });
      saveTrigger.current = null;
      saveOutcome.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [stale, receipt, error, image, busy]);
  useEffect(() => {
    if (!refreshFocus.current || !image) return;
    refreshFocus.current = false;
    (previewControl.current ?? dialog.current?.querySelector<HTMLButtonElement>('[aria-label="Image"] button[aria-pressed="true"]'))?.focus();
  }, [image]);
  useEffect(() => {
    if (large) previewControl.current?.closest('figure')?.scrollIntoView({ block: 'start' });
    else if (previewControl.current === document.activeElement) previewControl.current?.scrollIntoView({ block: 'nearest' });
  }, [large]);
  async function save(format: 'svg' | 'png', trigger: HTMLButtonElement) {
    if (!image || !url || stale || busy) return;
    saveTrigger.current = trigger;
    setBusy(true); setReceipt(null); setError(null);
    try {
      const bytes = format === 'png' ? await png(url, image.width, image.height) : null;
      setReceipt(await invoke('save_share_image', { ...args, format, png: bytes, ...(image.previewFingerprint ? { previewFingerprint: image.previewFingerprint } : {}) }));
    } catch (failure) {
      if (failure === 'stale_share_preview') {
        setStale(true);
        setError('Your saved usage changed. Refresh the preview before saving.');
      } else setError(format === 'png' ? 'OpenUsage could not save the PNG. Try the SVG.' : 'OpenUsage could not save the image. Try again.');
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="share-dialog noir-dialog" data-dialog-size="medium" data-portrait-mode={portrait || undefined} aria-labelledby="share-heading" onClose={onClose} data-share-dialog>
    <div className="noir-dialog-head share-head"><h2 id="share-heading">Share</h2><Button variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current?.close()}><CloseIcon /></Button></div>
    <div className="noir-dialog-section share-controls">
      <Segmented label="Image" value={kind} disabled={busy} data-share-image="" options={[['wrapped', 'Wrapped'], ['heatmap', 'Heatmap'], ['fingerprint', 'Fingerprint'], ['badge', 'Badge']]} onChange={setKind} />
      {kind === 'wrapped' && <div className="share-control-row">
        <span className="share-control-label" aria-hidden="true">Layout</span>
        <Segmented label="Layout" value={layout} disabled={busy} options={[[ 'receipt', 'Receipt' ], [ 'portrait', 'Portrait card' ]]} onChange={setLayout} />
      </div>}
      {(kind === 'wrapped' || kind === 'fingerprint') && <div className="share-control-row share-period-row">
        <span className="share-control-label" aria-hidden="true">Period</span>
        <Segmented label="Period" value={range} disabled={busy} data-share-period="" options={periods} onChange={setRange} />
      </div>}
      {portrait && <>
        <div className="share-control-row">
          <span className="share-control-label" aria-hidden="true">Style</span>
          <Segmented label="Style" value={style} disabled={busy} data-share-style="" options={styleOptions} onChange={setStyle} />
        </div>
        <Button data-share-customize="" variant="ghost" aria-label={customizeLabel} aria-describedby={!customize && customization ? 'share-custom-summary' : undefined} aria-expanded={customize} aria-controls="share-custom-options" onClick={() => setCustomize(value => !value)}>
          <span className="share-option-link">{customizeLabel}</span>
          <span id="share-custom-summary">{!customize && customization}</span>
        </Button>
        <div id="share-custom-options" hidden={!customize}>
          <div className="share-control-row">
            <span className="share-control-label" aria-hidden="true">Palette</span>
            <Segmented label="Palette" value={palette} disabled={busy} data-share-palette="" options={paletteOptions} onChange={setPalette} />
          </div>
          <div className="share-stat-options">
            <label><Checkbox nativeButton render={<button type="button" />} data-share-tokens="" checked={showTokens} disabled={busy} onCheckedChange={checked => setShowTokens(checked === true)} />Show tokens</label>
            <label><Checkbox nativeButton render={<button type="button" />} data-share-streak="" checked={showStreak} disabled={busy} onCheckedChange={checked => setShowStreak(checked === true)} />Show longest streak</label>
          </div>
        </div>
      </>}
    </div>
    <figure className="noir-dialog-section share-preview" data-share-preview={kind} data-share-portrait={portrait || undefined} data-share-large={portrait && large || undefined} data-badge={kind === 'badge' || undefined}>
      {url && image ? <img src={url} alt={portrait && image.details ? portraitAlt(style, image.details, image.summary, showTokens, showStreak) : image.summary} aria-describedby={portrait && image.details ? 'share-dates' : undefined} width={image.width} height={image.height} /> : !error && <p className="overview-dim" role="status">Loading…</p>}
      {portrait && <figcaption className="share-preview-tools">
        <span className="share-card-scope">{image?.details && <span id="share-dates">
          <time dateTime={image.details.startDate}>{image.details.startDate}</time> to <time dateTime={image.details.endDate}>{image.details.endDate}</time>
        </span>}{scope !== 'combined' && 'Selected history · '}Saves to this device</span>
        <Button ref={previewControl} variant="ghost" size="sm" disabled={!image} aria-pressed={large} onClick={() => setLarge(value => !value)}><SearchIcon />{large ? 'Smaller preview' : 'View larger'}</Button>
      </figcaption>}
    </figure>
    {!portrait && image?.details && <ReceiptDetails details={image.details} />}
    <div className="noir-dialog-foot share-foot">
      <label className="share-branding"><Checkbox nativeButton render={<button type="button" />} id="share-branding" checked={branding} disabled={busy} onCheckedChange={checked => setBranding(checked === true)} />Show the OpenUsage name and address</label>
      <div className="share-actions">
        {kind !== 'badge' && <Button className="primary-button" disabled={busy || !image || stale} onClick={event => { void save('png', event.currentTarget); }}>Save PNG</Button>}
        <Button variant={kind === 'badge' ? 'default' : 'ghost'} className={kind === 'badge' ? 'primary-button' : undefined} disabled={busy || !image || stale} onClick={event => { void save('svg', event.currentTarget); }}>Save SVG</Button>
      </div>
      {receipt && <p ref={saveOutcome} className="share-receipt" role="status">Saved {receipt.fileName} in {receipt.directory}</p>}
      {error && <p ref={saveOutcome} className="operation-error" role="alert">{error}</p>}
      {(stale || error && !image) && <Button ref={refreshControl} variant="outline" onClick={() => { refreshFocus.current = true; setRefresh(n => n + 1); }}>Refresh preview</Button>}
    </div>
  </dialog>;
}

export function ShareButton({ scope = 'combined', fingerprint, label = 'Share' }: { scope?: string; fingerprint?: ShareRange; label?: string }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <Button ref={trigger} variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)} data-share-open><ShareIcon />{label}</Button>
    {open && <ShareDialog fingerprint={fingerprint} scope={scope} onClose={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }); }} />}
  </>;
}
