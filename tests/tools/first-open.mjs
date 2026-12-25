// Speed check of SC-061 for the first Overview. A larger script always fails. The time is always reported,
// and it fails only with --max-ratio, which is 0.5 when Slice 10a ends.
// It compares two production builds in one run on one computer, at 390 by 844 pixels, 3x, with the processor slowed 4 times.
// With --views it also steps through all ten views. The 95th percentile frame and the number of frames above 34 ms
// may not be higher than before, apart from one frame of noise. The longest task is reported, and its target is 50 ms.
//   node tests/tools/first-open.mjs [--candidate DIST] [--base DIST|REV] [--runs N] [--max-ratio N] [--views]
// Without --candidate it builds this checkout. The base is the last commit before Slice 10a.
// All data is synthetic. Every reply is recorded first, so the time holds the page's work and not the fixture's.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { mockIpc } from '../renderer/explore-fixture.ts';

const BASE = '8f3aa3de67bbf570260e05b6c938beaa2f760032';
const option = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? fallback : process.argv[at + 1]; };
const runs = Number(option('runs', '9')), maxRatio = Number(option('max-ratio', 'Infinity')), views = process.argv.includes('--views');
if (!(runs > 0) || !(maxRatio > 0)) throw new Error('--runs and --max-ratio need a number above zero.');
const repository = resolve(import.meta.dirname, '../..');
const temporary = [];
const scratch = () => { const path = mkdtempSync(join(tmpdir(), 'openusage-first-open-')); temporary.push(path); return path; };
const bundle = (cwd, out) => { execFileSync(join(repository, 'node_modules/.bin/vite'), ['build', '--config', 'desktop/vite.config.ts', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd, stdio: 'inherit' }); return out; };

function dist(value) {
  if (existsSync(join(value, 'index.html'))) return resolve(value);
  const source = scratch();
  execFileSync('tar', ['-x', '-C', source], { input: execFileSync('git', ['-C', process.env.OPENUSAGE_TRUSTED ?? repository, 'archive', value], { maxBuffer: 2 ** 30 }) });
  symlinkSync(join(repository, 'node_modules'), join(source, 'node_modules'));
  return bundle(source, scratch());
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const serve = root => new Promise(done => {
  const server = createServer((request, response) => {
    const path = join(root, new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  });
  server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }));
});

// Runs in the page, last of the check's own scripts, so the time holds none of their work.
// The Overview is open when its picture and its exact total are painted.
function watch() {
  const began = performance.now();
  const look = () => {
    const canvas = document.querySelector('[data-stage="total"] canvas[role=img]'), total = document.querySelector('[data-overview-strip="tokens"] [data-exact-value]');
    if (canvas?.width && canvas.getClientRects().length && /[1-9]/.test(total?.dataset.exactValue ?? '')) {
      requestAnimationFrame(() => setTimeout(() => { window.firstOverview = { ms: performance.now() - began, elements: document.querySelectorAll('#root *').length }; }));
    } else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
function record() {
  const invoke = window.__TAURI__.core.invoke, replies = window.recorded = {};
  window.__TAURI__.core.invoke = async (command, args) => {
    const key = JSON.stringify([command, args ?? {}]);
    try { const value = await invoke(command, args); replies[key] = JSON.stringify({ value }); return value; }
    catch (error) { replies[key] = JSON.stringify({ error }); throw error; }
  };
}
function replay(replies) {
  const missing = window.missing = [];
  window.__TAURI__ = { core: { invoke: async (command, args) => {
    const key = JSON.stringify([command, args ?? {}]);
    if (!replies[key]) { missing.push(key); throw 'unavailable'; }
    const reply = JSON.parse(replies[key]);
    if ('error' in reply) throw reply.error;
    return reply.value;
  } } };
}

// Runs in the page. It opens each view and follows the frames until the change is over.
async function change(time) {
  const names = ['parts', 'days', 'sessions', 'map', 'clock', 'week', 'year', 'table', 'left', 'total'], out = [];
  for (const name of names) {
    const tasks = [], observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) tasks.push(entry.duration); });
    observer.observe({ type: 'longtask' });
    const frames = await new Promise(done => {
      const seen = [];
      // The press falls on a frame, so the first interval holds the change and not the wait for the screen.
      requestAnimationFrame(began => {
        let last = began;
        const step = now => { seen.push(now - last); last = now; if (now - began < time) requestAnimationFrame(step); else done(seen); };
        document.querySelector(`[data-overview] [data-scene="${name}"]`).click();
        requestAnimationFrame(step);
      });
    });
    observer.disconnect();
    if (document.querySelector('[data-overview]').dataset.overviewScene !== name) throw new Error(`The view ${name} did not open.`);
    out.push({ name, frames, longest: Math.max(0, ...tasks) });
  }
  return out;
}
const browser = await chromium.launch();
async function open(build, replies, measured = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, timezoneId: 'UTC', locale: 'en-US' });
  try {
    const page = await context.newPage(), requests = [];
    page.on('request', request => { if (request.resourceType() === 'script' && request.url().startsWith(build.url)) requests.push(new URL(request.url()).pathname); });
    // The clock stands still, so a recorded reply fits every later run.
    await page.addInitScript(now => { const Real = Date; window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }; }, Date.parse('2026-12-20T06:30:00.000Z'));
    if (replies) await page.addInitScript(replay, replies);
    else { await page.addInitScript(mockIpc, { theme: 'dark' }); await page.addInitScript(record); }
    await page.addInitScript(watch);
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: replies ? 4 : 1 });
    await page.goto(build.url);
    await page.waitForFunction(() => window.firstOverview, undefined, { timeout: 60_000 });
    const first = await page.evaluate(() => window.firstOverview), early = [...new Set(requests)];
    if (replies) {
      let changes = [];
      // The first pass loads the later parts. Only the second one counts.
      if (measured) { await settled(page); await page.evaluate(change, 250); await settled(page); changes = await page.evaluate(change, 1000); }
      return { ...first, early, changes, missing: await page.evaluate(() => window.missing) };
    }
    if (views) await page.evaluate(change, 1000);
    // Later parts may ask for more. Wait until the page is quiet, so that the record is complete.
    await page.waitForFunction(() => { const n = Object.keys(window.recorded).length, quiet = window.lastCount === n ? (window.quiet ?? 0) + 1 : 0; window.lastCount = n; window.quiet = quiet; return quiet > 10; }, undefined, { polling: 100, timeout: 60_000 });
    return await page.evaluate(() => window.recorded);
  } finally { await context.close(); }
}
// The rest of the app loads after the first picture. A view change starts when that is over, or after five seconds on a busy computer.
const settled = page => page.evaluate(() => new Promise(done => { let calm = 0, frames = 0, last = performance.now(); const began = last, look = now => { calm = now - last < 20 ? calm + 1 : 0; last = now; if (calm > 30 || ++frames > 180 || now - began > 5000) done(); else requestAnimationFrame(look); }; requestAnimationFrame(look); }));
const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const servers = [];
try {
  const builds = {};
  for (const [name, root] of [['base', dist(option('base', BASE))], ['candidate', option('candidate') ? dist(option('candidate')) : bundle(repository, scratch())]]) {
    const { server, url } = await serve(root); servers.push(server);
    const build = { root, url, times: [], changes: [], missing: new Set() };
    build.replies = await open(build); builds[name] = build;
  }
  // The builds take turns, so load from outside meets both. The first pair warms the browser up and does not count.
  for (let i = -1; i < runs; i++) for (const build of i % 2 ? Object.values(builds).reverse() : Object.values(builds)) {
    // Five runs hold about 3,000 frames of view changes, enough for a stable 95th percentile.
    const measured = views && i < 5, run = await open(build, build.replies, measured);
    if (i >= 0 && measured) build.changes.push(run.changes);
    if (i >= 0) { build.times.push(run.ms); build.elements = run.elements; build.early = run.early; }
    for (const call of run.missing) build.missing.add(call);
  }
  const report = Object.fromEntries(Object.entries(builds).map(([name, build]) => [name, {
    medianMs: Math.round(middle(build.times)), runsMs: build.times.map(Math.round), elements: build.elements,
    startScriptGzipBytes: build.early.reduce((sum, path) => sum + gzipSync(readFileSync(join(build.root, path))).length, 0),
  }]));
  for (const [name, build] of Object.entries(builds)) if (views) {
    const p95 = frames => [...frames].sort((a, b) => a - b)[Math.floor(frames.length * .95)], of = run => run.flatMap(view => view.frames);
    report[name].views = {
      p95Ms: Number(middle(build.changes.map(run => p95(of(run)))).toFixed(1)), framesAbove34: middle(build.changes.map(run => of(run).filter(ms => ms > 34).length)),
      longestTaskMs: Math.round(middle(build.changes.map(run => Math.max(...run.map(view => view.longest))))),
      slowest: Object.fromEntries(build.changes[0].map((view, i) => [view.name, Math.round(middle(build.changes.map(run => Math.max(...run[i].frames))))])),
    };
  }
  const ratio = report.candidate.medianMs / report.base.medianMs;
  const failures = [
    ratio > maxRatio && `The first Overview takes ${(ratio * 100).toFixed(0)}% of the time it took before. The limit is ${maxRatio * 100}%.`,
    ...Object.entries(builds).map(([name, build]) => build.missing.size > 0 && `The ${name} build asked for data that has no recorded reply: ${[...build.missing].join(', ')}`),
    // The screen shows a frame every 16.7 ms, so half a millisecond is only the clock, and one frame in about 600 is only the computer.
    views && report.candidate.views.p95Ms > report.base.views.p95Ms + .5 && 'A view change has a higher 95th percentile frame time than before.',
    views && report.candidate.views.framesAbove34 > report.base.views.framesAbove34 + 1 && 'A view change has more frames above 34 ms than before.',
    report.candidate.startScriptGzipBytes > report.base.startScriptGzipBytes && 'The compressed script for the first Overview is larger than before.',
  ].filter(Boolean);
  console.log(JSON.stringify({ requirement: 'SC-061 speed checks', data: 'synthetic', platform: `${process.platform} ${process.arch}`, ratio: Number(ratio.toFixed(3)), ...report, result: failures.length ? 'failed' : 'passed', failures }, null, 1));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
  for (const server of servers) server.close();
  for (const path of temporary) rmSync(path, { recursive: true, force: true });
}
