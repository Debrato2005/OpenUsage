import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export function checkReadBinding(moduleUrl) {
  const config = readFileSync(new URL('../wrangler.toml', moduleUrl), 'utf8');
  const sections = config.split(/^\s*\[\[ratelimits\]\]\s*$/m).slice(1);
  assert.ok(sections.some(section => /^\s*name\s*=\s*"READ_LIMITER"\s*$/m.test(section.split(/^\s*\[/m)[0])),
    'deploy READ_LIMITER under [[ratelimits]]');
}

export function edgeCache(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const records = new Map();
  const key = request => new URL(request instanceof Request ? request.url : request).href;
  let hits = 0;
  const cache = {
    async match(request) {
      const response = records.get(key(request));
      if (response) hits++;
      return response?.clone();
    },
    async put(request, response) {
      records.set(key(request), response.clone());
    },
    async delete(request) { return records.delete(key(request)); },
  };
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { default: cache } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'caches', previous);
    else delete globalThis.caches;
  });
  return () => hits;
}
