// One limit of a compact surface. The page and the preview in Settings build the same row.
import { accountAlias, level, privateLabel, signInNeeded, type Surface, type SurfaceLimit } from '../surface-contract';
import { markText, resetText, windowName } from '../tray-contract';
import './row.css';

type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> };
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: (Node | string)[]) {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  for (const [key, value] of Object.entries(data ?? {})) node.dataset[key] = value;
  node.append(...children);
  return node;
}

/** Words that stand apart on screen also stand apart for a reader and in a copy. */
const spaced = (nodes: Node[]) => nodes.flatMap((node, index) => index ? [' ', node] : [node]);

const paceNames = { fast_burn: 'Fast burn', on_pace: 'On pace', idle: 'Idle' } as const;
const percent = (basisPoints: number) => Math.round(basisPoints / 100);

function ageText(at: string | null, now: number) {
  const minutes = at === null ? NaN : Math.floor((now - Date.parse(at)) / 60_000);
  if (!(minutes >= 0)) return null;
  return minutes < 1 ? 'Read now' : minutes < 60 ? `Read ${minutes}m ago` : minutes < 1440 ? `Read ${Math.floor(minutes / 60)}h ago` : `Read ${Math.floor(minutes / 1440)}d ago`;
}

export function limitRow(limit: SurfaceLimit, surface: Surface, now: number, presentation: boolean) {
  const { metrics, direction } = surface, left = limit.remainingPercent;
  const shown = left === null ? null : direction === 'used' ? 100 - left : left;
  const name = presentation && privateLabel(limit.profileLabel) ? accountAlias(limit.profileId) : limit.profileLabel;
  // A provider can give a limit any name, so presentation mode does not show it.
  const window = left === null ? '' : windowName(presentation ? { ...limit, limitName: null } : limit);
  const signIn = signInNeeded(limit), pace = signIn || !limit.pace || limit.pace.state === 'not_available' ? null : limit.pace;
  const even = surface.paceMark && pace?.evenPaceBp != null ? direction === 'used' ? percent(pace.evenPaceBp) : 100 - percent(pace.evenPaceBp) : null;

  const meter = element('div', { className: 'panel-meter', data: { level: level(limit) } }, element('span'));
  if (shown !== null) {
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-valuemin', '0'); meter.setAttribute('aria-valuemax', '100'); meter.setAttribute('aria-valuenow', String(shown));
    meter.setAttribute('aria-label', `${name} ${window} ${direction === 'used' ? 'used' : 'left'}`);
    meter.style.setProperty('--w', String(shown / 100));
    if (even !== null) { meter.append(element('i')); meter.style.setProperty('--even', String(Math.max(0, Math.min(100, even)) / 100)); }
  }

  const note = signIn ? { mark: 'sign_in_needed', text: 'Sign-in needed' } : limit.mark ? { mark: limit.mark, text: markText[limit.mark] } : null;
  const reading = [
    // The mark never hides behind a setting. The value above already says that nothing is known.
    note && (left !== null || signIn) ? element('b', { data: { mark: note.mark } }, note.text) : null,
    metrics.showReset && !note ? element('span', {}, resetText(limit.resetsAtUtc, now)) : null,
    metrics.showAge && left !== null ? element('span', {}, ageText(limit.observedAtUtc, now) ?? 'Reading time Not available') : null,
  ];
  const measured = pace ? [
    surface.paceState && pace.state !== 'not_available' ? element('b', { data: { pace: pace.state } }, paceNames[pace.state]) : null,
    even === null ? null : element('span', {}, `even ${even}%`),
    surface.paceProjection && pace.projectedUsedBp !== null ? element('span', {}, `${percent(pace.projectedUsedBp)}% projected`) : null,
  ] : [];
  const line = (parts: (HTMLElement | null)[]) => {
    const found = parts.filter(part => part !== null);
    return found.length ? [element('p', { className: 'panel-detail' }, ...spaced(found))] : [];
  };
  return element('div', { className: 'panel-row', data: { view: surface.view, density: surface.density, accent: surface.accent } },
    element('div', { className: 'panel-row-head' }, ...spaced([
      element('span', { className: 'panel-account', title: name }, name),
      element('span', { className: 'panel-window' }, window),
      ...left === null ? signIn ? [] : [element('strong', { className: 'panel-left' }, 'Not available')]
        : metrics.showPercent ? [element('strong', { className: 'panel-left' }, `${shown}%`), element('span', { className: 'panel-direction' }, direction === 'used' ? 'used' : 'left')] : []])),
    ...left === null ? [] : [meter],
    ...surface.view === 'compact' ? line([...measured, ...reading]) : [...line(measured), ...line(reading)]);
}
