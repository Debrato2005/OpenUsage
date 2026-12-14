import type { ReactNode, Ref } from 'react';
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from '../components/ui/select';
import type { Theme } from '../contracts';

const themes = ['system', 'light', 'dark'] as const;
const labels = { system: 'System', light: 'Light', dark: 'Dark' };
const scales = [90, 100, 110, 125, 150, 175, 200];
const scaleLabels = Object.fromEntries(scales.map(value => [value, `${value}%`]));

function ThemeIcon({ theme }: { theme: Theme }) {
  return <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {theme === 'system' && <><rect x="2" y="4" width="20" height="14" rx="2" /><path d="M12 18v3m-4 0h8" /></>}
    {theme === 'light' && <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>}
    {theme === 'dark' && <path d="M20.5 14a9 9 0 0 1-10.6-10.6A9 9 0 1 0 20.5 14Z" />}
  </svg>;
}

// The native webview already scales this specimen along with the rest of the app.
function Preview() {
  return <figure className="general-preview">
    <figcaption>Preview</figcaption>
    <div aria-hidden="true"><b>Aa</b><span>0123456789</span></div>
    <svg aria-hidden="true" viewBox="0 0 80 40" shapeRendering="crispEdges">
      <g fill="var(--text-strong)" className="general-night">
        <path d="M53 6h6v1h-2v2h-1v5h1v2h2v1h5v2h-2v1h-2v1h-7v-1h-2v-2h-2v-2h-1v-5h1V9h2V7h2Z" />
        <path d="M28 12h1v2h2v1h-2v2h-1v-2h-2v-1h2Zm41-8h1v1h1v1h-1v1h-1V6h-1V5h1ZM38 6h1v1h-1Zm33 9h1v1h-1Zm-55 5h1v1h-1Zm24-2h1v1h-1Z" />
      </g>
      <g className="general-day" fill="var(--text-strong)">
        <path d="M54 9h4v1h2v2h1v4h-1v2h-2v1h-4v-1h-2v-2h-1v-4h1v-2h2ZM55 4h2v3h-2ZM55 21h2v3h-2ZM46 13h3v2h-3ZM63 13h3v2h-3ZM49 7h2v2h-2ZM61 7h2v2h-2ZM49 19h2v2h-2ZM61 19h2v2h-2Z" />
        <path d="M23 13h3v-2h3V9h6v2h2v2h5v2H23ZM66 18h3v-2h2v-1h4v2h3v2H66Z" fill="var(--control-border)" />
      </g>
      <path fill="var(--line)" d="M0 40v-1h5v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v-2h2v-2h4v2h3v2h3v2h5v2h7v-2h3v-2h4v-2h5v2h4v2h6v-2h10v13Z" />
      <path fill="var(--control-border)" d="M18 40v-2h5v-2h5v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v2h2v2h3v2h3v2h3v2h3v2h4v4Z" />
      <path fill="var(--muted)" d="M37 40v-1h6v-2h5v-2h5v-2h4v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v-2h4v21Z" />
      <path fill="var(--bg)" d="M54 40v-1h7v-2h4v-2h5v-2h4v-2h3v-2h3v11Z" />
    </svg>
  </figure>;
}

type GeneralProps = {
  theme: Theme;
  themeControl: Ref<HTMLButtonElement>;
  busy: boolean;
  onThemeChange: (theme: Theme) => void;
  scale: number;
  scaleBusy: boolean;
  scaleAlert: ReactNode;
  onScaleChange: (percent: number) => void;
};

export function GeneralSettings({ theme, themeControl, busy, onThemeChange, scale, scaleBusy, scaleAlert, onScaleChange }: GeneralProps) {
  return <div className="general-settings">
    <div className="theme-control">
      <label id="theme-label" htmlFor="theme">Appearance</label>
      <Select modal={false} value={theme} disabled={busy} items={labels} onValueChange={next => { if (next !== null) onThemeChange(next); }}>
        <SelectTrigger ref={themeControl} id="theme" aria-labelledby="theme-label"><ThemeIcon theme={theme} /><SelectValue /></SelectTrigger>
        <SelectPopup data-general-picker="" alignItemWithTrigger={false}>{themes.map(value =>
          <SelectItem key={value} value={value}><span className="general-option"><ThemeIcon theme={value} />{labels[value]}</span></SelectItem>)}</SelectPopup>
      </Select>
    </div>
    <div className="display-scale-control">
      <label htmlFor="display-scale">Display scale</label>
      <Select modal={false} value={scale} disabled={scaleBusy} items={scaleLabels} onValueChange={value => { if (value !== null) onScaleChange(value); }}>
        <SelectTrigger id="display-scale" aria-label="Display scale" aria-describedby={scaleAlert ? 'display-scale-error' : undefined}>
          <svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 18l3.5-9L9 18m-6-3h5m2.5 3 5.5-14 5.5 14m-9.5-4h8" />
          </svg>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup data-general-picker="" alignItemWithTrigger={false}>{scales.map(value => <SelectItem key={value} value={value}>{value}%</SelectItem>)}</SelectPopup>
      </Select>
      {scaleAlert}
    </div>
    <Preview />
  </div>;
}
