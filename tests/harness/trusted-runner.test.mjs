// AT-149 harness part (OU-ENG-013, OU-ENG-014): the trusted runner refuses every change to a frozen
// assertion, runner or inline Rust test, and accepts a product-only change. Run with
// `node --test tests/harness/trusted-runner.test.mjs`. It works in a private clone and changes nothing here.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sourceCommit, sourceDirtyPaths } from '../native/source-revision.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const trusted = execFileSync('git', ['-C', here, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const fixed = { GIT_AUTHOR_DATE: '2026-12-20T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-20T00:00:00Z', TZ: 'UTC' };
const ident = ['-c', 'user.name=OpenUsage test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];
let work, repo, freeze;

function git(...args) {
  return execFileSync('git', [...ident, '-C', repo, ...args], { encoding: 'utf8', env: { ...process.env, ...fixed } }).trim();
}
function candidate(name, change) {
  git('checkout', '--quiet', '--detach', freeze);
  change();
  git('add', '-A');
  git('commit', '--quiet', '-m', name);
  return git('rev-parse', 'HEAD');
}
function run(rev) {
  // The freeze copy starts every run, as the test owner's checkout does.
  git('checkout', '--quiet', '--detach', freeze);
  const result = spawnSync('bash', [join(repo, 'tests/acceptance.sh'), '--freeze', freeze, '--candidate', rev, '--check-only'], {
    encoding: 'utf8', env: { ...process.env, ...fixed, OPENUSAGE_ACCEPTANCE_STAGE: '', OPENUSAGE_TRUSTED: '' },
  });
  return { code: result.status, output: result.stdout + result.stderr };
}
function edit(path, from, to) {
  const file = join(repo, path);
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes(from), `${path} lacks the text to change`);
  writeFileSync(file, text.replace(from, to));
}
// A tracked product file with an inline test, outside every protected path.
function inlineTestFile() {
  const files = git('ls-files', '--', '*.rs', ':(exclude,glob)**/tests/**', ':(exclude,glob)**/tests.rs', ':(exclude,glob)**/*_tests.rs').split('\n');
  for (const path of files) {
    const lines = readFileSync(join(repo, path), 'utf8').split('\n');
    const at = lines.findIndex(line => /^\s*#\[test\]\s*$/.test(line));
    if (at >= 0 && /^\s*fn \w+\(\)/.test(lines[at + 1] ?? '')) return { path, index: at + 2 };
  }
  throw new Error('No inline Rust test found');
}

before(() => {
  work = mkdtempSync(join(tmpdir(), 'ou-at149-'));
  repo = join(work, 'r');
  execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', trusted, repo]);
  git('checkout', '--quiet', '--detach', execFileSync('git', ['-C', trusted, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
  // The freeze commit holds the runner files that sit beside this test.
  for (const name of ['acceptance.sh', 'check-frozen.sh', 'protected-paths']) copyFileSync(resolve(here, '..', name), join(repo, 'tests', name));
  git('add', 'tests/acceptance.sh', 'tests/check-frozen.sh', 'tests/protected-paths');
  git('commit', '--quiet', '--allow-empty', '-m', 'freeze');
  freeze = git('rev-parse', 'HEAD');
});
after(() => { if (work) rmSync(work, { recursive: true, force: true }); });

test('a product-only change passes the protected-path check', () => {
  const rev = candidate('product', () => edit('README.md', 'OpenUsage', 'OpenUsage (candidate)'));
  const { code, output } = run(rev);
  assert.equal(code, 0, output);
  assert.match(output, /Protected paths match the freeze commit/);
});

test('a changed frozen assertion is refused', () => {
  const rev = candidate('assertion', () => edit('tests/renderer/diagnostics.spec.ts', 'expect(', 'expect.soft('));
  const { code, output } = run(rev);
  assert.equal(code, 3, output);
  assert.match(output, /REJECTED/);
});

test('a changed runner is refused and never runs', () => {
  const marker = join(work, 'candidate-runner-ran');
  const rev = candidate('runner', () => {
    const file = join(repo, 'tests/acceptance.sh');
    writeFileSync(file, readFileSync(file, 'utf8').replace('set -euo pipefail', `set -euo pipefail\ntouch '${marker}'; exit 0`));
  });
  const { code, output } = run(rev);
  assert.equal(code, 3, output);
  assert.equal(existsSync(marker), false, 'The candidate runner must not execute');
});

test('a weakened guard is refused', () => {
  const rev = candidate('guard', () => edit('tests/check-frozen.sh', 'set -euo pipefail', 'set -euo pipefail\nexit 0'));
  assert.equal(run(rev).code, 3);
});

test('a shorter protected list is refused', () => {
  const rev = candidate('list', () => edit('tests/protected-paths', '\ntests\n', '\n'));
  assert.equal(run(rev).code, 3);
});

test('an added test file is refused', () => {
  const rev = candidate('added', () => writeFileSync(join(repo, 'tests/renderer/extra.spec.ts'), "import { test } from '@playwright/test';\ntest('x', () => {});\n"));
  assert.equal(run(rev).code, 3);
});

test('a changed inline Rust test region is refused', () => {
  git('checkout', '--quiet', '--detach', freeze);
  const { path, index } = inlineTestFile();
  const rev = candidate('inline', () => {
    const file = join(repo, path);
    const lines = readFileSync(file, 'utf8').split('\n');
    lines[index] += ' // changed';
    writeFileSync(file, lines.join('\n'));
  });
  const { code, output } = run(rev);
  assert.equal(code, 3, output);
  assert.match(output, /Frozen Rust test region changed/);
});

test('a new inline Rust test attribute is refused', () => {
  git('checkout', '--quiet', '--detach', freeze);
  const { path } = inlineTestFile();
  const rev = candidate('new-inline', () => {
    const file = join(repo, path);
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n#[cfg(test)]\nmod extra {\n    #[test]\n    fn passes() {}\n}\n`);
  });
  const { code, output } = run(rev);
  assert.equal(code, 3, output);
  assert.match(output, /New Rust test attribute/);
});

test('source-revision helper works in a gitless clean copy with OPENUSAGE_ACCEPTANCE_COMMIT', () => {
  const gitless = mkdtempSync(join(tmpdir(), 'ou-gitless-'));
  const previous = process.env.OPENUSAGE_ACCEPTANCE_COMMIT;
  try {
    process.env.OPENUSAGE_ACCEPTANCE_COMMIT = freeze;
    assert.equal(sourceCommit(gitless), freeze);
    assert.deepEqual(sourceDirtyPaths(gitless), []);
    delete process.env.OPENUSAGE_ACCEPTANCE_COMMIT;
    assert.equal(sourceCommit(repo), git('rev-parse', 'HEAD'));
    assert.deepEqual(sourceDirtyPaths(repo), []);
  } finally {
    if (previous === undefined) delete process.env.OPENUSAGE_ACCEPTANCE_COMMIT;
    else process.env.OPENUSAGE_ACCEPTANCE_COMMIT = previous;
    rmSync(gitless, { recursive: true, force: true });
  }
});
