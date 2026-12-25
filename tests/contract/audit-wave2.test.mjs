import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoke } from '../../desktop/src/contracts.ts';

for (const command of ['load_public_profile', 'set_public_profile']) {
  for (const tokens of ['0', '15']) {
    test(`${command} counts positive dates with ${tokens} total tokens`, async t => {
      const login = 'synthetic-user';
      const lastActive = '2026-12-19';
      const days = [{ date: lastActive, totalTokens: tokens }];
      if (tokens !== '0') days.unshift({ date: '2026-12-18', totalTokens: '0' });
      const preview = { login, totalTokens: tokens, estimatedValueMicros: null,
        activeDays: tokens === '0' ? '0' : '1', lastActive, windowEnd: lastActive, days };
      const view = { joined: true, public: true, login, url: 'https://board.test/u/' + login, preview };
      globalThis.window = { __TAURI__: { core: { invoke: async () => view } } };
      t.after(() => { delete globalThis.window; });
      const request = () => command === 'load_public_profile' ? invoke(command) : invoke(command, { public: true });
      assert.deepEqual(await request(), view);
      preview.activeDays = String(days.length);
      await assert.rejects(request(), /desktop response is incompatible/);
    });
  }
}
