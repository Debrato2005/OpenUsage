import { finger, periodRecords, yearRecords } from './art';
import { clock, days, map, parts, points, race, timeline, week, year, type By, type MapRow } from './pictures';
import type { Layout, SceneId, Scope } from './scenes';
import { agents, blocks, grid, oneDay, review } from './work';

// Every picture of what you used, except Total. They load together after the first picture is on the screen.
const pictures: Record<string, (s: Scope) => Layout> = {
  'days:columns': s => days(s, 'columns'), 'days:ring': s => days(s, 'ring'), 'days:fingerprint': finger, 'days:records': periodRecords, 'parts:race': race,
  'sessions:days': grid, 'sessions:day': oneDay, 'sessions:agents': agents, 'sessions:blocks': blocks, 'sessions:timeline': timeline, 'sessions:tokens': points, 'sessions:duration': points,
  'clock:hours': clock, 'week:hours': week, 'week:review': review, 'year:calendar': year, 'year:records': yearRecords,
};
/** Null when this choice is a chart of its own and not a picture on the board. */
export function drawing(scene: SceneId, option: string): ((s: Scope) => Layout) | null {
  if (scene === 'map') return s => map(s, option as MapRow);
  if (scene === 'parts' && ['model', 'tool', 'project', 'type', 'weekday'].includes(option)) return s => parts(s, option as By);
  return pictures[`${scene}:${option}`] ?? null;
}
export { empty, forecast, history, compare, Lead, limitsOf, moments, now, plans, spanOf, weather } from './left';
