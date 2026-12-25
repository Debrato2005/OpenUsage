import { whole } from '../../../desktop/src/rank/field';

export const windowName = (minutes: string | null) => minutes === '300' ? 'Five-hour' : minutes === '10080' ? 'Weekly'
  : minutes ? `${whole(minutes)}-minute` : 'Quota window';

export function dateTime(value: string | number | null, zone: string) {
  return value === null ? 'Not available' : new Intl.DateTimeFormat('en', {
    timeZone: zone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value));
}
