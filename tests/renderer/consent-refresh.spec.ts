import { expect, test } from '@playwright/test';
import { mockIpc } from './explore-fixture';
import { navigate } from './navigation';
import type { LocalLogsView } from '../../desktop/src/contracts';

test.use({ timezoneId: 'UTC' });

// Model the Rust contract. Only an explicit withdrawal can turn a discovered tool off.
function discoveryFixture() {
  const tauri = window.__TAURI__!;
  const invoke = tauri.core.invoke;
  const listeners = new Set<() => void>();
  tauri.event = {
    async listen<T>(name: string, handler: (event: { payload: T }) => void) {
      const notify = () => handler({ payload: null as T });
      if (name === 'openusage:scanned') listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
  const logs: LocalLogsView = {
    consentRequired: false, scan: { state: 'idle', lastScanAtUtc: null },
    tools: [{ tool: 'claude', detected: true, granted: true },
      { tool: 'codex', detected: true, granted: true }],
  };
  window.addEventListener('fixture-discovery', () => {
    logs.tools.push({ tool: 'pi', detected: true, granted: true });
    logs.scan.lastScanAtUtc = new Date().toISOString();
    listeners.forEach(notify => notify());
  }, { once: true });
  tauri.core.invoke = async <T>(command: string, args: Record<string, unknown> = {}) => {
    if (command === 'save_local_log_consent') {
      for (const entry of logs.tools) {
        if ((args.tools as string[]).includes(entry.tool)) entry.granted = true;
        if ((args.withdrawn as string[] | undefined)?.includes(entry.tool)) entry.granted = false;
      }
      return structuredClone(logs) as T;
    }
    if (command === 'load_local_logs') return structuredClone(logs) as T;
    return invoke<T>(command, args);
  };
}

for (const editing of [false, true]) {
  test('AT-112 / OU-UI-031 discovery ' + (editing ? 'during an edit preserves the new tool' : 'updates open Settings'), async ({ page }, info) => {
    await page.clock.setFixedTime(new Date('2026-12-19T12:00:00Z'));
    // One init script guarantees the event binding is installed before React mounts.
    await page.addInitScript({ content: '(' + mockIpc.toString() + ')({theme:"light"});(' + discoveryFixture.toString() + ')();' });
    await page.goto('/');
    await navigate(page, 'settings', 'tools');
    const panel = page.getByRole('region', { name: 'Local logs', exact: true });
    const tool = (name: string) => panel.getByRole('checkbox', { name, exact: true });
    const save = panel.getByRole('button', { name: 'Save', exact: true });
    await expect(tool('Claude Code')).toBeChecked();
    await expect(tool('Pi')).toHaveCount(0);
    if (editing) await tool('Claude Code').click();
    await page.evaluate(() => window.dispatchEvent(new Event('fixture-discovery')));
    await expect(tool('Pi')).toBeVisible();
    if (editing) {
      await save.click();
      await expect(save).toBeDisabled();
      await expect(tool('Claude Code')).not.toBeChecked();
    } else {
      await expect(save).toBeDisabled();
    }
    await panel.screenshot({ path: info.outputPath('settings-after-discovery.png') });
    await expect(tool('Codex')).toBeChecked();
    await expect(tool('Pi')).toBeChecked();
  });
}
