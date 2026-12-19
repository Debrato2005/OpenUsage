#!/usr/bin/env node
// Deterministic CI performance gate (SC-041 / 2026-12-19 performance pass).
// Checks built bundle budgets and bans hot-loop/idle-regression patterns without needing
// hardware-dependent CPU timing in CI. Do not weaken budgets without owner approval.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'desktop', 'dist');
const ASSETS = path.join(DIST, 'assets');

const MAX_LOGO_BYTES = 32 * 1024;
const MAX_MAIN_JS_BYTES = 1_500_000;
const MAX_MAIN_CSS_BYTES = 350_000;
const MAX_INITIAL_BUNDLE_BYTES = 1_900_000;

const errors = [];

if (!fs.existsSync(ASSETS)) {
  console.error(`Missing ${ASSETS}; run bun run build first.`);
  process.exit(1);
}

const files = fs.readdirSync(ASSETS);
let mainJsBytes = 0;
let mainCssBytes = 0;
let maxLogoBytes = 0;
for (const name of files) {
  const size = fs.statSync(path.join(ASSETS, name)).size;
  if (/^main-.*\.js$/.test(name)) mainJsBytes += size;
  if (/^main-.*\.css$/.test(name)) mainCssBytes += size;
  if (/openusage-logo.*\.(png|webp|jpg|svg)$/i.test(name)) {
    maxLogoBytes = Math.max(maxLogoBytes, size);
    if (size > MAX_LOGO_BYTES) {
      errors.push(`Logo asset ${name} is ${size} bytes (max ${MAX_LOGO_BYTES}).`);
    }
  }
}

if (mainJsBytes > MAX_MAIN_JS_BYTES) {
  errors.push(`Initial main JS is ${mainJsBytes} bytes (max ${MAX_MAIN_JS_BYTES}).`);
}
if (mainCssBytes > MAX_MAIN_CSS_BYTES) {
  errors.push(`Initial main CSS is ${mainCssBytes} bytes (max ${MAX_MAIN_CSS_BYTES}).`);
}
if (mainJsBytes + mainCssBytes + maxLogoBytes > MAX_INITIAL_BUNDLE_BYTES) {
  errors.push(`Initial bundle sum is ${mainJsBytes + mainCssBytes + maxLogoBytes} bytes (max ${MAX_INITIAL_BUNDLE_BYTES}).`);
}

// Check Rust backend invariants against idle busy-loop and HTTP pool disabling regressions.
const monitoringSrc = fs.readFileSync(path.join(ROOT, 'desktop/src-tauri/src/monitoring.rs'), 'utf8');
if (/wait_timeout_while\([^;]*Duration::from_millis\(\s*(?:[0-9]{1,3}|1000)\s*\)/.test(monitoringSrc)) {
  errors.push('monitoring.rs polls with a sub-second wait_timeout_while while idle.');
}
for (const rel of ['crates/openusage-sync/src/transport.rs', 'crates/openusage-board/src/transport.rs']) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (src.includes('pool_max_idle_per_host(0)')) {
    errors.push(`${rel} disables HTTP connection reuse with pool_max_idle_per_host(0).`);
  }
}
const cargoSrc = fs.readFileSync(path.join(ROOT, 'Cargo.toml'), 'utf8');
if (!cargoSrc.includes('[profile.release]')) {
  errors.push('Cargo.toml is missing [profile.release] optimization settings.');
}
const runnerSrc = fs.readFileSync(path.join(ROOT, 'crates/openusage-locallogs/src/runner.rs'), 'utf8');
if (!runnerSrc.includes('RAYON_NUM_THREADS')) {
  errors.push('crates/openusage-locallogs/src/runner.rs does not cap scanner thread count.');
}

// Check frontend does not revert to 15s polling in range.ts or local-usage.tsx.
for (const rel of ['desktop/src/stage/range.ts', 'desktop/src/local-usage.tsx']) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (/setInterval\([^,]+,\s*15_?000\s*\)/.test(src)) {
    errors.push(`${rel} still polls SQLCipher every 15 seconds.`);
  }
}

const report = {
  mainJsBytes,
  mainCssBytes,
  maxLogoBytes,
  initialBundleBytes: mainJsBytes + mainCssBytes + maxLogoBytes,
  errors,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length > 0) process.exit(1);
