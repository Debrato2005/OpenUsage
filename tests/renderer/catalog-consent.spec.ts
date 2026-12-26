import { expect, test } from '@playwright/test';
import catalog from '../../crates/openusage-locallogs/sources/tools.json' with { type: 'json' };
import { mockIpc } from './explore-fixture';
import { navigate, openScene } from './navigation';
import { localUsage } from './local-usage-fixture';

test.use({ timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:00Z'));
});

test('AT-112 F1 only Codex turns off across Settings save, reload and re-enable', async ({ page }) => {
  const tools = Object.keys(catalog).filter(id => catalog[id as keyof typeof catalog].enabled);
  const requests: { tools: string[]; withdrawn?: string[] }[] = [];
  const granted = new Set(tools);
  await page.exposeFunction('catalogState', (change?: typeof requests[number]) => {
    if (change) {
      requests.push(change);
      change.tools.forEach(id => granted.add(id));
      change.withdrawn?.forEach(id => granted.delete(id));
    }
    return { consentRequired: false, scan: { state: 'idle', lastScanAtUtc: null },
      tools: tools.map(tool => ({ tool, detected: true, granted: granted.has(tool) })) };
  });
  function install() {
    const core = window.__TAURI__!.core, invoke = core.invoke;
    const state = (window as unknown as { catalogState: <T>(args?: unknown) => Promise<T> }).catalogState;
    core.invoke = async <T>(command: string, args?: Record<string, unknown>) => {
      if (command === 'load_local_logs') return state<T>();
      if (command === 'save_local_log_consent') return state<T>(args);
      return invoke<T>(command, args);
    };
  }
  await page.addInitScript({ content: '(' + mockIpc.toString() + ')({theme:"light"});(' + install.toString() + ')();' });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Local logs' });
  const codex = panel.getByRole('checkbox', { name: 'Codex', exact: true });
  await navigate(page, 'settings', 'tools');
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(tools.length);
  await expect(panel.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await codex.click();
  await expect(codex).not.toBeChecked();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests.map(request => request.withdrawn)).toEqual([['codex']]);
  await page.reload();
  await navigate(page, 'settings', 'tools');
  await expect(codex).not.toBeChecked();
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(tools.length - 1);
  await codex.click();
  await expect(codex).toBeChecked();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.tools).toContain('codex');
  expect(requests[1]?.withdrawn ?? []).toEqual([]);
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(tools.length);
});

for (const scene of ['table', 'total']) {
  test('AT-113 AT-131 saved zero on Dec 19 in Los Angeles, ' + scene, async ({ page }) => {
    const view = localUsage(1, '2026-12-19');
    const zero = { inputTokens: '0', outputTokens: '0', cacheReadTokens: '0', cacheWriteTokens: '0', totalTokens: '0', estimatedValueUsdMicros: '0' };
    const usage = { ...view, buckets: [{ startDate: '2026-12-19', tool: 'claude', totalTokens: '0' }],
      tools: [{ ...view.tools[0], ...zero, logsGone: false, estimateComplete: true }],
      models: [], sessions: [], projects: [], differences: [], busiestDay: null, activeDays: 0, longestStreakDays: 0 };
    function install(value: unknown) {
      const core = window.__TAURI__!.core, invoke = core.invoke;
      core.invoke = async <T>(command: string, args?: Record<string, unknown>) =>
        command === 'load_local_usage' ? value as T : invoke<T>(command, args);
    }
    await page.addInitScript({ content: '(' + mockIpc.toString() + ')({theme:"light"});(' + install.toString() + ')(' + JSON.stringify(usage) + ');' });
    await page.goto('/');
    if (scene === 'table') {
      await openScene(page, 'table');
      await page.getByRole('group', { name: 'Table', exact: true }).getByRole('button', { name: 'Days', exact: true }).click();
      const day = page.locator('[data-ledger="days"][data-facts="ready"] [data-report-table="Days"]');
      await expect(day.locator('tbody tr')).toHaveCount(1);
      await expect(day.locator('tbody tr > *')).toHaveText([
        'Sat, Dec 19, 2026', 'Claude Code', '0', '0', '0', '0', '0', 'Not available', '$0.00',
      ]);
    } else {
      const number = page.locator('[data-stage-label="number"]');
      await expect(number).toHaveAttribute('data-exact-value', '0');
      await number.click();
      await expect(page.getByRole('dialog')).toContainText(/Claude Code\s*0, 0(?:\.0)?%/);
    }
  });
}
