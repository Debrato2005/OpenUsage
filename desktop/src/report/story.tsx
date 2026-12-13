import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import type { LocalUsageView, ProfileRecord, SavedProfileQuota } from '../contracts';
import { CloseIcon } from '../icons';
import { allTools, localLogToolNames, localLogToolTints } from '../local-tools';
import { BigNumber } from '../overview-charts';
import { calendar, fingerprint } from '../stage/calendar';
import { compactCount, dollars } from '../usage-format';
import './story.css';

const exact = new Intl.NumberFormat('en-US');
const SLIDES = 5;

function sumTools(view: LocalUsageView) {
  const present = allTools
    .flatMap(tool => view.tools.filter(t => t.tool === tool && BigInt(t.totalTokens) > 0n))
    .sort((a, b) => (BigInt(b.totalTokens) > BigInt(a.totalTokens) ? 1 : -1));
  const total = present.reduce((sum, t) => sum + BigInt(t.totalTokens), 0n);
  const priced = present.every(t => t.estimatedValueUsdMicros !== null);
  const complete = priced && present.every(t => t.estimateComplete);
  const value = priced && present.length > 0 ? present.reduce((sum, t) => sum + BigInt(t.estimatedValueUsdMicros!), 0n) : null;
  const topModel = [...view.models].filter(m => m.totalTokens !== null && BigInt(m.totalTokens) > 0n)
    .sort((a, b) => (BigInt(b.totalTokens!) > BigInt(a.totalTokens!) ? 1 : -1))[0] ?? null;
  return { present, total, value, complete, topModel };
}

function peakHour(view: LocalUsageView) {
  const byHour = Array.from({ length: 24 }, () => 0n);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: view.timeZone, hour: 'numeric', hourCycle: 'h23' });
  for (const h of view.hours) {
    const ms = Date.parse(h.startUtc);
    if (!Number.isFinite(ms)) continue;
    const hour = Number(fmt.format(ms)) % 24;
    byHour[hour] = byHour[hour]! + BigInt(h.totalTokens);
  }
  let best = -1, bestVal = 0n;
  byHour.forEach((v, hr) => { if (v > bestVal) { bestVal = v; best = hr; } });
  if (best < 0) return null;
  const ampm = best % 12 === 0 ? 12 : best % 12;
  return { label: `${ampm}:00 ${best < 12 ? 'AM' : 'PM'}`, tokens: bestVal };
}

function StoryFingerprint({ view }: { view: LocalUsageView }) {
  const marks = useMemo(() => {
    const days = calendar(view.startDate, view.endDate, view.buckets);
    return days.length ? fingerprint(days) : [];
  }, [view]);
  if (!marks.length) return <p className="story-muted">No daily pattern saved yet.</p>;
  return <svg className="story-fingerprint" viewBox="-110 -110 220 220" role="img" aria-label={`Usage fingerprint across ${view.startDate} to ${view.endDate}`}>
    <circle cx="0" cy="0" r="38" className="story-ring" />
    <circle cx="0" cy="0" r="103" className="story-ring" />
    {marks.map((m, idx) => {
      const x = m.x * 100, y = m.y * 100, s = Math.max(1.8, m.size * 100);
      return <rect key={idx} x={-s / 2} y={-s / 2} width={s} height={s} rx={m.tool ? 0.5 : s / 2}
        data-tint={m.tool ? localLogToolTints[m.tool] : undefined}
        className={m.tool ? 'story-mark' : 'story-mark story-mark-empty'}
        transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${(m.rotation * 180 / Math.PI).toFixed(1)})`} />;
    })}
  </svg>;
}

function StorySlideBody({ slide, view, quotas, profiles, onShare, onReplay, onClose, custom }: {
  slide: number; custom: boolean; view: LocalUsageView; profiles: ProfileRecord[]; quotas: Record<string, SavedProfileQuota | null | undefined>;
  onShare: () => void; onReplay: () => void; onClose: () => void;
}) {
  const { present, total, value, complete, topModel } = useMemo(() => sumTools(view), [view]);
  const hour = useMemo(() => peakHour(view), [view]);
  const windowSummary = profiles.filter(p => !p.archived).flatMap(profile => {
    const wins = quotas[profile.id]?.limits.flatMap(l => [l.primary, l.secondary].filter((w): w is NonNullable<typeof w> => !!w)) ?? [];
    return wins.length ? [{ profile, window: wins.reduce((min, w) => w.derivedRemainingPercent < min.derivedRemainingPercent ? w : min) }] : [];
  });
  const pct = (part: bigint) => total > 0n ? Math.max(1, Number(part * 100n / total)) : 0;

  if (slide === 0) return <section className="story-slide" aria-label="Headline usage">
    <p className="story-eyebrow">Exact saved usage · {view.startDate} to {view.endDate}</p>
    <h2 className="story-hero"><BigNumber value={total} /></h2>
    <p className="story-unit">tokens processed</p>
    <div className="story-value-card"><span>Estimated API value</span><strong>{value === null ? 'Not available' : dollars(value)}</strong>{value !== null && !complete && <small>Partial pricing across models</small>}</div>
    <dl className="story-facts"><div><dt>Active days</dt><dd>{view.activeDays ?? 'Not available'}</dd></div><div><dt>Longest streak</dt><dd>{view.longestStreakDays !== null ? `${view.longestStreakDays} days` : 'Not available'}</dd></div><div><dt>Tools used</dt><dd>{present.length}</dd></div></dl>
  </section>;
  if (slide === 1) return <section className="story-slide" aria-label="Tools and top model">
    <p className="story-eyebrow">Your coding stack</p>
    <h2 className="story-title">{present[0] ? localLogToolNames[present[0].tool] : 'No tools'} led the period</h2>
    {topModel && <p className="story-lead">Top model: <b><bdi>{topModel.model}</bdi></b> ({compactCount(BigInt(topModel.totalTokens!))} tokens)</p>}
    <div className="story-stack-bar" aria-hidden="true">{present.map(t => <i key={t.tool} data-tint={localLogToolTints[t.tool]} style={{ flexGrow: Math.max(1, Number(BigInt(t.totalTokens) * 1000n / (total || 1n))) }} />)}</div>
    <ul className="story-tool-list">{present.map(t => <li key={t.tool}><span className="story-tool-name"><i data-tint={localLogToolTints[t.tool]} aria-hidden="true" />{localLogToolNames[t.tool]}</span><span className="story-tool-num">{exact.format(BigInt(t.totalTokens))} <small>({pct(BigInt(t.totalTokens))}%)</small></span><span className="story-tool-usd">{t.estimatedValueUsdMicros === null ? '—' : dollars(t.estimatedValueUsdMicros)}</span></li>)}</ul>
  </section>;
  if (slide === 2) return <section className="story-slide" aria-label="Rhythm and peak activity">
    <p className="story-eyebrow">Rhythm & peak output</p>
    <h2 className="story-title">{view.busiestDay ? `Peak day ${view.busiestDay.date}` : 'No peak day recorded'}</h2>
    <dl className="story-facts story-facts-large"><div><dt>Peak day tokens</dt><dd>{view.busiestDay ? compactCount(BigInt(view.busiestDay.totalTokens)) : 'Not available'}</dd></div><div><dt>Most active hour</dt><dd>{hour ? hour.label : 'Not available'}</dd></div><div><dt>Recorded sessions</dt><dd>{view.sessions.length ? exact.format(view.sessions.length) : '0'}</dd></div><div><dt>Longest streak</dt><dd>{view.longestStreakDays !== null ? `${view.longestStreakDays} days` : 'Not available'}</dd></div></dl>
  </section>;
  if (slide === 3) return <section className="story-slide story-slide-center" aria-label="Generative usage fingerprint">
    <p className="story-eyebrow">Generative visual identity</p>
    <h2 className="story-title">Your Usage Fingerprint</h2>
    <StoryFingerprint view={view} />
    <p className="story-muted">Clockwise from {view.startDate} to {view.endDate} · Color = AI tool · Radius = volume</p>
  </section>;
  return <section className="story-slide" aria-label="Current capacity and share">
    <p className="story-eyebrow">Live standing & export</p>
    <h2 className="story-title">Ready to share your card</h2>
    {windowSummary.length > 0 ? <ul className="story-quota-list">{windowSummary.map(({ profile, window }) => <li key={profile.id}><b><bdi>{profile.label}</bdi></b><span>{window.label} · {window.derivedRemainingPercent}% left</span></li>)}</ul> : <p className="story-muted">All metrics are exact saved local totals on this device.</p>}
    <div className="story-cta-row"><Button type="button" onClick={() => { onClose(); onShare(); }}>{custom ? 'Preview this month’s card' : 'Preview Wrapped card'}</Button><Button type="button" variant="outline" onClick={onReplay}>Replay from start</Button></div>
  </section>;
}

/** Interactive multi-slide Personal Replay story ("Spotify Wrapped" experience) over verified Rust data. */
export function PersonalReplayStory({ open, view, rangeName, profiles, quotas, onClose, onShare, custom }: {
  open: boolean; custom: boolean; view: LocalUsageView; rangeName: string; profiles: ProfileRecord[];
  quotas: Record<string, SavedProfileQuota | null | undefined>; onClose: () => void; onShare: () => void;
}) {
  const [slide, setSlide] = useState(0);
  const [playing, setPlaying] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (open && !node.open) { setSlide(0); setPlaying(false); node.showModal(); }
    else if (!open && node.open) node.close();
  }, [open]);

  useEffect(() => {
    if (!open || !playing) return;
    const timer = window.setTimeout(() => { if (slide < SLIDES - 1) setSlide(s => s + 1); else setPlaying(false); }, 4500);
    return () => window.clearTimeout(timer);
  }, [open, playing, slide]);

  if (!open) return null;
  return <dialog ref={dialogRef} className="story-dialog noir-dialog" aria-modal="true" aria-label={`Personal Replay · ${rangeName}`}
    onCancel={e => { e.preventDefault(); onClose(); }}
    onKeyDown={e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); setPlaying(false); setSlide(s => Math.min(SLIDES - 1, s + 1)); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setPlaying(false); setSlide(s => Math.max(0, s - 1)); }
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setPlaying(p => !p); }
    }}>
    <div className="story-frame">
      <div className="story-progress" role="tablist" aria-label="Replay slides">{Array.from({ length: SLIDES }, (_, idx) => (
        <button key={idx} type="button" role="tab" aria-selected={slide === idx} aria-label={`Slide ${idx + 1} of ${SLIDES}`}
          className="story-step" data-done={idx < slide || undefined} data-active={idx === slide || undefined}
          onClick={() => { setPlaying(false); setSlide(idx); }} />
      ))}</div>
      <div className="story-topbar"><span className="story-kicker">Personal Replay · {rangeName}</span><div className="story-top-actions"><button type="button" className="story-pill" onClick={() => setPlaying(p => !p)}>{playing ? 'Pause' : 'Auto-play'}</button><Button type="button" variant="ghost" className="story-close" aria-label="Close replay" onClick={onClose}><CloseIcon /></Button></div></div>
      <div className="story-body" key={slide}><StorySlideBody custom={custom} slide={slide} view={view} profiles={profiles} quotas={quotas} onClose={onClose} onShare={onShare} onReplay={() => { setSlide(0); setPlaying(true); }} /></div>
      <footer className="story-foot"><Button type="button" variant="outline" disabled={slide === 0} onClick={() => { setPlaying(false); setSlide(s => Math.max(0, s - 1)); }}>Previous</Button><span className="story-counter">{slide + 1} / {SLIDES}</span>{slide < SLIDES - 1 ? <Button type="button" onClick={() => { setPlaying(false); setSlide(s => Math.min(SLIDES - 1, s + 1)); }}>Next</Button> : <Button type="button" onClick={onClose}>Done</Button>}</footer>
    </div>
  </dialog>;
}

/** Toolbar trigger opening the interactive Personal Replay story modal. */
export function StoryButton({ view, rangeName, profiles, quotas, onShare, custom }: {
  custom: boolean; view: LocalUsageView; rangeName: string; profiles: ProfileRecord[];
  quotas: Record<string, SavedProfileQuota | null | undefined>; onShare: () => void;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant="outline" data-story-open onClick={() => setOpen(true)}>
      <svg className="ui-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><polygon points="4 3 13 8 4 13 4 3" /></svg>Story
    </Button>
    <PersonalReplayStory custom={custom} open={open} view={view} rangeName={rangeName} profiles={profiles} quotas={quotas} onClose={() => setOpen(false)} onShare={onShare} />
  </>;
}
