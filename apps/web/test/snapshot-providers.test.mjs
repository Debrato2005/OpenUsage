// Frozen acceptance tests for multi-provider private snapshots (SC-042).
// Fixed clock, synthetic keys, no network.
import { describe, expect, test } from 'bun:test';
import { createCipheriv } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { openPacket } from '../src/snapshot.ts';

const DEVICE_ID = '12345678-1234-4abc-9def-000000000001';
const ACCOUNT_ID = '12345678-1234-4abc-9def-000000000002';
const NOW_ISO = '2026-12-19T00:00:00.000Z';
const RESET_ISO = '2026-12-19T05:00:00.000Z';
const ROOT = Buffer.alloc(32, 0x42);

async function key() {
  return crypto.subtle.importKey('raw', ROOT, { name: 'AES-GCM' }, false, ['decrypt']);
}

function seal(content) {
  const zip = gzipSync(JSON.stringify(content));
  const padded = Buffer.alloc(4096);
  padded.writeUInt32BE(zip.byteLength);
  zip.copy(padded, 4);
  const header = Buffer.alloc(22);
  header.write('OUSN');
  header[4] = header[21] = 1;
  header.writeBigUInt64BE(1n, 5);
  header.writeBigUInt64BE(1n, 13);
  const iv = Buffer.alloc(12, 0x11);
  const cipher = createCipheriv('aes-256-gcm', ROOT, iv);
  cipher.setAAD(Buffer.concat([header, Buffer.from(DEVICE_ID.replaceAll('-', ''), 'hex')]));
  const bytes = Buffer.concat([header, iv, cipher.update(padded), cipher.final(), cipher.getAuthTag()]);
  return new Blob([bytes]).stream();
}

function snapshotWith(profileOverride) {
  return {
    schemaVersion: 1,
    deviceId: DEVICE_ID,
    revision: '1',
    capturedAtUtc: NOW_ISO,
    timeZone: 'UTC',
    profiles: [
      {
        accountId: ACCOUNT_ID,
        alias: 'Work',
        provider: 'codex',
        connectionState: 'connected',
        archived: false,
        activity: null,
        quota: {
          sourceMethod: 'account/rateLimits/read',
          scope: 'account_quota_with_unknown_application_scope',
          observedAtUtc: NOW_ISO,
          limits: [
            {
              ordinal: 0,
              primary: { usedPercent: 30, windowDurationMins: '300', resetsAtUtc: RESET_ISO, resetState: 'confirmed' },
              secondary: null,
            },
          ],
        },
        subscriptions: [],
        ...profileOverride,
      },
    ],
    localUsage: null,
  };
}

describe('multi-provider snapshot parser (SC-042)', () => {
  for (const [provider, sourceMethod] of [
    ['codex', 'account/rateLimits/read'],
    ['claude', 'claude/statusLine/rate_limits'],
    ['antigravity', 'agy/usage/json'],
    ['gemini', 'local_logs/only'],
  ]) {
    test(`accepts provider ${provider} with sourceMethod ${sourceMethod}`, async () => {
      const k = await key();
      const result = await openPacket(seal(snapshotWith({ provider, quota: {
        sourceMethod,
        scope: 'account_quota_with_unknown_application_scope',
        observedAtUtc: NOW_ISO,
        limits: [{ ordinal: 0, primary: { usedPercent: 30, windowDurationMins: '300', resetsAtUtc: RESET_ISO, resetState: 'confirmed' }, secondary: null }],
      } })), k, DEVICE_ID, '1');
      expect(result.snapshot.profiles[0].provider).toBe(provider);
      expect(result.snapshot.profiles[0].quota.method).toBe(sourceMethod);
    });
  }

  for (const bad of ['openai', 'CODEX', 'unknown', '', 'claude code']) {
    test(`rejects unknown provider ${JSON.stringify(bad)}`, async () => {
      const k = await key();
      await expect(openPacket(seal(snapshotWith({ provider: bad })), k, DEVICE_ID, '1')).rejects.toThrow('Invalid snapshot');
    });
  }

  for (const bad of ['', 'bad method', 'a/../b', 'bad!', '/leading']) {
    test(`rejects invalid sourceMethod ${JSON.stringify(bad)}`, async () => {
      const k = await key();
      await expect(openPacket(seal(snapshotWith({
        provider: 'claude',
        quota: { sourceMethod: bad, scope: 'account_quota_with_unknown_application_scope', observedAtUtc: NOW_ISO, limits: [] },
      })), k, DEVICE_ID, '1')).rejects.toThrow('Invalid snapshot');
    });
  }
});
