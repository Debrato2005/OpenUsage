import type { ReactNode } from 'react';
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from '../components/ui/select';

const scales = [90, 100, 110, 125, 150, 175, 200];
const scaleLabels = Object.fromEntries(scales.map(value => [value, `${value}%`]));

// The native webview already scales this specimen along with the rest of the app.
function Preview() {
  return <figure className="general-preview">
    <figcaption>Preview</figcaption>
    <div aria-hidden="true"><b>Aa</b><span>0123456789</span></div>
    <svg aria-hidden="true" viewBox="0 0 80 40" shapeRendering="crispEdges">
      <g fill="var(--text-strong)">
        <path d="M53 6h6v1h-2v2h-1v5h1v2h2v1h5v2h-2v1h-2v1h-7v-1h-2v-2h-2v-2h-1v-5h1V9h2V7h2Z" />
        <path d="M28 12h1v2h2v1h-2v2h-1v-2h-2v-1h2Zm41-8h1v1h1v1h-1v1h-1V6h-1V5h1ZM38 6h1v1h-1Zm33 9h1v1h-1Zm-55 5h1v1h-1Zm24-2h1v1h-1Z" />
      </g>
      <path fill="var(--line)" d="M0 40v-1h5v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v-2h2v-2h4v2h3v2h3v2h5v2h7v-2h3v-2h4v-2h5v2h4v2h6v-2h10v13Z" />
      <path fill="var(--control-border)" d="M18 40v-2h5v-2h5v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v2h2v2h3v2h3v2h3v2h3v2h4v4Z" />
      <path fill="var(--muted)" d="M37 40v-1h6v-2h5v-2h5v-2h4v-2h4v-2h3v-2h3v-2h3v-2h3v-2h3v-2h4v21Z" />
      <path fill="var(--bg)" d="M54 40v-1h7v-2h4v-2h5v-2h4v-2h3v-2h3v11Z" />
    </svg>
  </figure>;
}

type GeneralProps = {
  scale: number;
  scaleBusy: boolean;
  scaleAlert: ReactNode;
  onScaleChange: (percent: number) => void;
};

export function GeneralSettings({ scale, scaleBusy, scaleAlert, onScaleChange }: GeneralProps) {
  return <div className="general-settings">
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
