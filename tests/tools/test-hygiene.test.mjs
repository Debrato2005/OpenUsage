// Static rules for a deterministic test suite. Each rule comes from a defect found in the 2026-12-18 audit.
// No network, no build and no app launch. Run: node --test tests/tools/test-hygiene.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFileSync(join(root, path), 'utf8');
const files = (directory, pattern) => {
  const found = [];
  const walk = path => {
    for (const name of readdirSync(path)) {
      if (name === 'node_modules' || name === 'target') continue;
      const full = join(path, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (pattern.test(name)) found.push(relative(root, full));
    }
  };
  walk(join(root, directory));
  return found.sort();
};
const lines = (path, pattern) => read(path).split('\n')
  .map((text, index) => ({ at: `${path}:${index + 1}`, text: text.trim() }))
  .filter(({ text }) => pattern.test(text));

// Audit finding: tests/renderer/stage.spec.ts waited 300 ms to 2.5 s of wall-clock time to prove silence.
test('browser suites use the page clock, not wall-clock sleeps', () => {
  const sleep = /waitForTimeout\(|new Promise\(\s*\(?\s*\w+\s*\)?\s*=>\s*setTimeout\(/;
  const suites = ['tests/renderer', 'apps/web/test', 'website/leaderboard/test']
    .flatMap(directory => files(directory, /\.(spec|test)\.(ts|mjs|js)$/));
  assert.ok(suites.length > 0, 'The browser suites must exist.');
  assert.deepEqual(suites.flatMap(path => lines(path, sleep)).map(({ at }) => at), []);
});

// Audit finding: 70ec438 edited a literal schema number after a migration. The storage crate owns the count.
test('native journeys take the schema version from the storage migration list', async () => {
  const storage = read('crates/openusage-storage/src/lib.rs');
  const list = /const MIGRATIONS: &\[&str\] = &\[([\s\S]*?)\];/.exec(storage);
  assert.ok(list, 'The storage crate must keep one MIGRATIONS list.');
  const migrations = list[1].match(/include_str!\("schema[^"]*\.sql"\)/g).length;
  const { EXPECTED_SCHEMA_VERSION } = await import(join(root, 'tests/native/schema.mjs'));
  assert.equal(EXPECTED_SCHEMA_VERSION, migrations);
  assert.deepEqual(lines('tests/native/schema.mjs', /EXPECTED_(SCHEMA_VERSION|TABLE_COUNT)\s*=\s*\d+/).map(({ at }) => at), []);
  const fixtures = files('tests/native/backup-verifier/src', /\.rs$/);
  assert.deepEqual(fixtures.flatMap(path => lines(path, /schema_version,\s*\d+\s*\)/)).map(({ at }) => at), []);
});

// Audit finding: 2056ba5 edited a copied scanner digest. A pinned digest has one manifest as its source.
test('native journeys read pinned digests from their manifest', () => {
  const manifests = [...files('packaging', /\.json$/), ...files('crates', /\.json$/).filter(path => path.includes('/provider-sources/'))];
  const pinned = new Set(manifests.flatMap(path => read(path).match(/\b[0-9a-f]{64}\b/g) ?? []));
  assert.ok(pinned.size > 0, 'The pin manifests must hold digests.');
  const copies = files('tests/native', /\.mjs$/)
    .flatMap(path => read(path).split('\n').flatMap((text, index) => (text.match(/\b[0-9a-f]{64}\b/g) ?? [])
      .filter(digest => pinned.has(digest)).map(digest => `${path}:${index + 1} ${digest.slice(0, 12)}`)));
  assert.deepEqual(copies, []);
});

// Slice 8a (OU-ENG-013, AT-149): tests/acceptance.sh runs native journeys from a gitless clean copy
// with OPENUSAGE_ACCEPTANCE_COMMIT set. Direct git rev-parse/status calls fail there.
test('native journeys read source revision through source-revision.mjs, never raw git commands', () => {
  const rawGit = /\b(?:rev-parse|--porcelain)\b/;
  const offenders = files('tests/native', /\.mjs$/)
    .filter(path => path !== 'tests/native/source-revision.mjs')
    .flatMap(path => lines(path, rawGit).map(({ at }) => at));
  assert.deepEqual(offenders, []);
});
