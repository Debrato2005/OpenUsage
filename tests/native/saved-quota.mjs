import assert from 'node:assert/strict';

// These short synthetic journeys never supply a full pace period. Check the live
// calculation separately so a later evaluation can still prove identical measurements.
export function savedMeasurements(quota, startedAt) {
  const finishedAt = Date.now(), observed = Date.parse(quota.observedAtUtc);
  assert.deepEqual(quota.audit, { availability: 'complete', readingStatus: 'official', sourceLevel: 'official' });
  let evaluated;
  const result = structuredClone(quota);
  for (const limit of result.limits) for (const window of [limit.primary, limit.secondary].filter(Boolean)) {
    const { evaluatedAtMs } = window.pace;
    assert.ok(Number.isSafeInteger(evaluatedAtMs) && startedAt <= evaluatedAtMs && evaluatedAtMs <= finishedAt);
    evaluated ??= evaluatedAtMs;
    assert.equal(evaluatedAtMs, evaluated);
    const end = window.resetsAtUnix * 1000, span = window.windowDurationMins * 60000;
    const inWindow = window.resetsAtUnix !== null && span > 0 && observed >= end - span && observed < end;
    const evenPaceBp = quota.freshness === 'fresh' && inWindow && evaluatedAtMs < end
      ? Math.round((observed - (end - span)) * 10000 / span) : null;
    assert.deepEqual(window.pace, { evaluatedAtMs, state: 'not_available', evenPaceBp, rateBpPerHour: null, projectedUsedBp: null });
    delete window.pace;
  }
  return result;
}
