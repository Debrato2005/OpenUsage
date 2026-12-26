// The compact surfaces: the tray panel and each floating widget. No framework, so the web view stays small while it is open.
import { localLogToolNames, providerNames, type LocalLogTool } from '../local-tools';
import { replyOrder } from '../reply-order';
import { isSurfacesState, surfaceLimits, type Surface, type SurfaceLimit, type SurfacesState } from '../surface-contract';
import { element, limitRow } from './row';
import './panel.css';

type Core = { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
const core = (window as unknown as { __TAURI__?: { core: Core } }).__TAURI__?.core;
const root = document.getElementById('panel')!;
const tokens = new Intl.NumberFormat('en-US');
const query = new URLSearchParams(location.search);
const id = query.get('surface') === 'widget' ? query.get('instance') ?? 'default' : 'panel';
const still = matchMedia('(prefers-reduced-motion: reduce)');
/** After the last use of the surface, its pages wait this long before they move again. */
const REST = 60_000;

const replies = replyOrder();
let state: SurfacesState | null = null;
let page = 0;
let touched = -Infinity;
let timer: { seconds: number; id: ReturnType<typeof setTimeout> } | null = null;

const providerName = (provider: string) => (providerNames as Record<string, string>)[provider] ?? provider;

function groups(limits: SurfaceLimit[], surface: Surface, now: number, presentation: boolean) {
  return [...new Set(limits.map(limit => limit.provider))].map(provider => {
    const rows = limits.filter(limit => limit.provider === provider).map(limit => {
      const row = limitRow(limit, surface, now, presentation);
      const item = element('li', { data: { limit: limit.key, surfaceRow: '' } });
      item.append(row);
      return item;
    });
    return element('section', { className: 'panel-group', ariaLabel: providerName(provider), data: { surfaceProvider: provider } },
      element('h2', {}, providerName(provider)), element('ul', { className: 'panel-limits' }, ...rows));
  });
}

function key(name: string, label: string, path: string, by: -1 | 1) {
  const button = element('button', { type: 'button', className: 'panel-button', ariaLabel: label, data: { action: name, [name]: '' } });
  button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}" /></svg>`;
  button.addEventListener('click', () => { touched = Date.now(); page += by; render(); });
  return button;
}

function render() {
  if (!state) return;
  const now = Date.now(), { summary, presentationMode } = state, surface = state.surfaces.find(s => s.id === id);
  const monitoring = summary ? { running: 'Monitoring active', paused: 'Monitoring paused', stopped: 'Monitoring stopped' }[summary.monitoring] : 'Workspace locked';
  const limits = summary && surface ? surfaceLimits(summary, surface) : [];
  const size = surface?.pageSize ?? 1, pages = Math.max(1, Math.ceil(limits.length / size));
  page = (page % pages + pages) % pages;

  const content: Node[] = [];
  const empty = (words: string) => content.push(element('p', { className: 'panel-empty' }, words));
  if (!surface) empty('This widget was removed.');
  else if (!summary) empty('Open the dashboard to unlock your workspace.');
  else {
    root.dataset.columns = String(surface.columns);
    root.dataset.density = surface.density;
    root.dataset.accent = surface.accent;
    if (!limits.length) empty(summary.limits.length ? 'All limits are hidden.' : 'No accounts yet');
    content.push(...groups(limits.slice(page * size, (page + 1) * size), surface, now, presentationMode));
    if (summary.limits.length) content.push(element('nav', { className: 'panel-pages', ariaLabel: 'Limits' },
      element('span', { data: { surfaceCount: '' } }, `${limits.length} of ${summary.limits.length} limits`),
      ...pages > 1 ? [key('pagePrev', 'Previous page', 'M10 3 5 8l5 5', -1), element('span', {}, `${page + 1}/${pages}`), key('pageNext', 'Next page', 'm6 3 5 5-5 5', 1)] : []));
    // Amounts are private in presentation mode (WB-04).
    if (surface.metrics.showTools && !presentationMode && summary.tools.length) content.push(element('section', { className: 'panel-tools', ariaLabel: 'Tokens today' },
      element('h2', {}, 'Today'),
      element('ul', {}, ...summary.tools.map(tool => element('li', { data: { tool: tool.tool } },
        element('span', {}, localLogToolNames[tool.tool as LocalLogTool] ?? tool.tool),
        element('strong', {}, tokens.format(BigInt(tool.tokens))))))));
  }
  show(element('span', { className: 'panel-status', data: { monitoring: summary?.monitoring ?? 'locked' } }, monitoring), content);
  turnPages(surface && surface.cycleEnabled && pages > 1 ? surface.cycleSeconds : null);
}

/** Open dashboard is always there, also when there is no reading. */
function show(status: Node | null, content: Node[]) {
  const focused = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement.dataset.action : undefined;
  const dashboard = element('button', { type: 'button', className: 'panel-button primary', data: { action: 'dashboard' } }, 'Open dashboard');
  dashboard.addEventListener('click', () => { void core?.invoke('tray_action', { action: 'dashboard' }); });
  root.replaceChildren(element('header', { className: 'panel-header' }, element('h1', { id: 'panel-heading' }, 'OpenUsage'), ...status ? [status] : []),
    ...content, element('footer', { className: 'panel-actions' }, dashboard));
  root.setAttribute('aria-busy', 'false');
  if (focused) root.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus({ preventScroll: true });
}

/** The next page comes by itself while nobody uses the surface (OU-FLEET-003). */
function turnPages(seconds: number | null) {
  if (timer?.seconds === seconds) return;
  if (timer) clearTimeout(timer.id);
  timer = seconds === null ? null : { seconds, id: setTimeout(() => {
    timer = null;
    const used = root.contains(document.activeElement) || Date.now() - touched < REST;
    if (used || document.hidden || document.visibilityState === 'hidden' || still.matches || state?.summary?.signInActive) turnPages(seconds);
    else { page += 1; render(); }
  }, seconds * 1000) };
}

async function load() {
  if (!core) { root.replaceChildren(element('p', { className: 'panel-empty' }, 'Open the installed OpenUsage desktop application.')); return; }
  const counts = replies.ask();
  const next = await core.invoke<unknown>('load_surfaces', {}).then(reply => isSurfacesState(reply) ? reply : null, () => null);
  if (!counts()) return;
  // Without a state no page turns, so an old reading never comes back over the message.
  state = next;
  if (state) { render(); return; }
  turnPages(null);
  show(null, [element('p', { className: 'panel-empty', role: 'alert' }, 'OpenUsage could not read the saved readings.')]);
}

for (const used of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(used, () => { touched = Date.now(); }, { passive: true });
// Rust sends this after a change of the settings, without saying which. Presentation mode can be on now, so names and amounts hide until the next reading tells.
window.addEventListener('openusage:surfaces', () => {
  replies.changed();
  if (state) { state = { ...state, presentationMode: true }; render(); }
  void load();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) void load(); });
void load();
// Countdowns move while the surface is open. Closing it destroys this page and its timers.
setInterval(() => { if (!document.hidden) void load(); }, 30_000);
