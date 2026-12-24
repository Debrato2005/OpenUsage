import { execFileSync } from 'node:child_process';

// Under tests/acceptance.sh the candidate copy has no .git directory and exports OPENUSAGE_ACCEPTANCE_COMMIT.
export function sourceCommit(cwd) {
  return process.env.OPENUSAGE_ACCEPTANCE_COMMIT
    || execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', timeout: 10000 }).trim();
}

export function sourceDirtyPaths(cwd) {
  if (process.env.OPENUSAGE_ACCEPTANCE_COMMIT) return [];
  return execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', timeout: 10000 })
    .trim()
    .split('\n')
    .filter(Boolean);
}
