import assert from 'node:assert/strict';
import { step } from './slice-fixture.mjs';
import { waitFor } from './webdriver.mjs';

// Keep the one IPC request outstanding while the native clock crosses the boundary.
// Waiting for its result first would deadlock an implementation that defers dispatch.
export async function checkDirectSpacing(driver, profileId, assertNoStart) {
  await driver.execute(`
    window.__spacingResult = null;
    window.__TAURI__.core.invoke('refresh_provider_quota', { profileId: arguments[0] }).then(
      value => { window.__spacingResult = { profileId: value.profileId, status: value.status }; },
      error => { window.__spacingResult = { error: String(error) }; });
    return true;`, [profileId]);
  await step(driver, 'settle');
  assertNoStart();
  await step(driver, 'advance', { ms: 1999 });
  assertNoStart();
  await step(driver, 'advance', { ms: 1 });
  await step(driver, 'settle');
  await waitFor(() => driver.execute('return window.__spacingResult !== null;'), 'queued direct refresh');
  assert.deepEqual(await driver.execute('return window.__spacingResult;'), { profileId, status: 'saved' });
}
