import type { ReactNode } from 'react';
import { Line, Plate } from '../machine/parts';
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from '../components/ui/select';

const scales = [90, 100, 110, 125, 150, 175, 200];
const scaleLabels = Object.fromEntries(scales.map(value => [value, `${value}%`]));

type GeneralProps = {
  scale: number;
  scaleBusy: boolean;
  scaleAlert: ReactNode;
  onScaleChange: (percent: number) => void;
};

export function GeneralSettings({ scale, scaleBusy, scaleAlert, onScaleChange }: GeneralProps) {
  return <Plate title="Display">
    <Line name={<label htmlFor="display-scale">Display scale</label>}>
      <Select modal={false} value={scale} disabled={scaleBusy} items={scaleLabels} onValueChange={value => { if (value !== null) onScaleChange(value); }}>
        <SelectTrigger id="display-scale" aria-label="Display scale" aria-describedby={scaleAlert ? 'display-scale-error' : undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup data-general-picker="" alignItemWithTrigger={false}>{scales.map(value => <SelectItem key={value} value={value}>{value}%</SelectItem>)}</SelectPopup>
      </Select>
    </Line>
    {scaleAlert}
  </Plate>;
}
