// The compact tray panel: no framework, so the web view stays small while it is open.
import { localLogToolNames, type LocalLogTool } from '../local-tools';
import { arrange, isTrayState, markText, resetText, windowName, type TrayLimit, type TrayState } from '../tray-contract';
import './panel.css';

type Core = { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
const core = (window as unknown as { __TAURI__?: { core: Core } }).__TAURI__?.core;
const root = document.getElementById('panel')!;
const tokens = new Intl.NumberFormat('en-US');

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {}, ...children: (Node | string)[]) {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  for (const [key, value] of Object.entries(data ?? {})) node.dataset[key] = value;
  node.append(...children);
  return node;
}

function level(limit: TrayLimit) {
  const left = limit.remainingPercent;
  return limit.mark || left === null ? 'marked' : left >= 50 ? 'plenty' : left >= 20 ? 'low' : 'critical';
}

function row(limit: TrayLimit, now: number) {
  const left = limit.remainingPercent;
  const meter = element('div', { className: 'panel-meter', data: { level: level(limit) } }, element('span'));
  if (left !== null) {
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-valuemin', '0'); meter.setAttribute('aria-valuemax', '100'); meter.setAttribute('aria-valuenow', String(left));
    meter.setAttribute('aria-label', `${limit.profileLabel} ${windowName(limit)} left`);
    (meter.firstChild as HTMLElement).style.width = `${left}%`;
  }
  const detail = limit.mark ? markText[limit.mark] : resetText(limit.resetsAtUtc, now);
  return element('li', { className: 'panel-row', data: { limit: limit.key } },
    element('div', { className: 'panel-row-head' },
      element('span', { className: 'panel-account' }, limit.profileLabel),
      element('span', { className: 'panel-window' }, limit.remainingPercent === null ? '' : windowName(limit)),
      element('strong', { className: 'panel-left' }, left === null ? 'Not available' : `${left}%`)),
    meter,
    element('p', { className: 'panel-detail', data: limit.mark ? { mark: limit.mark } : {} }, detail));
}

function render(state: TrayState) {
  const now = Date.now();
  root.replaceChildren();
  root.setAttribute('aria-busy', 'false');
  const summary = state.summary;
  const monitoring = summary ? { running: 'Monitoring active', paused: 'Monitoring paused', stopped: 'Monitoring stopped' }[summary.monitoring] : 'Workspace locked';
  root.append(element('header', { className: 'panel-header' },
    element('h1', { id: 'panel-heading' }, 'OpenUsage'),
    element('span', { className: 'panel-status', data: { monitoring: summary?.monitoring ?? 'locked' } }, monitoring)));
  if (!summary) {
    root.append(element('p', { className: 'panel-empty' }, 'Open the dashboard to unlock your workspace.'));
  } else {
    const limits = arrange(summary, state.preferences);
    root.append(limits.length
      ? element('ul', { className: 'panel-limits', ariaLabel: 'Limits' }, ...limits.map(limit => row(limit, now)))
      : element('p', { className: 'panel-empty' }, summary.limits.length ? 'All limits are hidden.' : 'No accounts yet.'));
    if (state.preferences.tools && summary.tools.length) {
      root.append(element('section', { className: 'panel-tools', ariaLabel: 'Tokens today' },
        element('h2', {}, 'Today'),
        element('ul', {}, ...summary.tools.map(tool => element('li', { data: { tool: tool.tool } },
          element('span', {}, localLogToolNames[tool.tool as LocalLogTool] ?? tool.tool),
          element('strong', {}, tokens.format(BigInt(tool.tokens))))))));
    }
  }
  const refresh = element('button', { type: 'button', className: 'panel-button', data: { action: 'refresh' } }, 'Refresh now');
  const dashboard = element('button', { type: 'button', className: 'panel-button primary', data: { action: 'dashboard' } }, 'Open dashboard');
  refresh.addEventListener('click', () => { refresh.disabled = true; void act('refresh').finally(() => setTimeout(load, 1500)); });
  dashboard.addEventListener('click', () => { void act('dashboard'); });
  root.append(element('footer', { className: 'panel-actions' }, refresh, dashboard));
}

async function act(action: 'refresh' | 'dashboard') { await core?.invoke('tray_action', { action }); }

async function load() {
  if (!core) { root.replaceChildren(element('p', { className: 'panel-empty' }, 'Open the installed OpenUsage desktop application.')); return; }
  try {
    const state = await core.invoke<unknown>('load_tray', {});
    if (!isTrayState(state)) throw new Error('invalid');
    render(state);
  } catch {
    root.replaceChildren(element('p', { className: 'panel-empty', role: 'alert' }, 'OpenUsage could not read the saved readings.'));
  }
}

void load();
// Countdowns move while the panel is open. Closing the panel destroys this page and its timer.
setInterval(load, 30_000);
