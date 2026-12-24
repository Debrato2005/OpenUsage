// Slice 7b · Remaining AT-127 (OU-PLAT-011, OU-PLAT-012, OU-REL-010) and AT-137 / SC-062 at 10->11
// accounts (OU-CAP-001..007, OU-NFR-002, OU-NFR-019):
// 1. xdg-base-dirs-and-no-inhibitor: every OpenUsage write lands strictly inside the configured
//    XDG_* directories (zero files under an isolated empty HOME) and neither OpenUsage nor its
//    local-log scanner holds any D-Bus or systemd sleep inhibitor.
// 2. wayland-nvidia-renderer-choice: on Linux Wayland, the app automatically sets
//    WEBKIT_DISABLE_DMABUF_RENDERER=1 for NVIDIA or a missing/broken DMA-BUF render node (and
//    renders content cleanly), leaves healthy non-NVIDIA DRI alone, and respects an explicit user
//    override (WEBKIT_DISABLE_DMABUF_RENDERER=0).
// 3. ten-accounts-capacity-and-speed: 10 active accounts across 2 plans + adding the 11th (never
//    >11 per SC-062), archive/reactivate + backup/restore + restart reaching the 11th in Compare
//    and Accounts, zero "maximum 10" text anywhere, and OU-NFR-002 (100 profile switches p95 <= 200 ms).
//
// Synthetic data in private temporary homes only. No network, no sleeps, no real credentials.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktop, install } from './app-processes.mjs';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { journey, read, step } from './slice-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const repository = resolve(process.env.OPENUSAGE_NATIVE_SOURCE_ROOT ?? join(harness, '../..'));
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
const cliBin = resolve(process.env.OPENUSAGE_NATIVE_CLI);
const ccusageBin = process.env.OPENUSAGE_NATIVE_CCUSAGE
  ?? join(repository, 'desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu');

const BACKUP_PASSWORD = 'OpenUsage synthetic slice7b backup password 2026';

async function startDbusProbe(f) {
  const child = spawn(python, [join(harness, 'dbus-probe.py'), f.root], {
    env: f.environment,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  await waitFor(() => {
    if (err && !out.includes('dbus-probe-ready')) throw new Error(`dbus-probe failed: ${err}`);
    return out.includes('dbus-probe-ready');
  }, 'dbus-probe-ready', 15000);
  return {
    async inhibitors() {
      try {
        return (await readFile(join(f.dirs.control, 'inhibitors.jsonl'), 'utf8'))
          .trim().split('\n').filter(Boolean).map(JSON.parse);
      } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    },
    stop() {
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    },
  };
}

function systemdInhibitorsFor(pids) {
  let out;
  try {
    out = execFileSync('systemd-inhibit', ['--list', '--no-pager', '--no-legend'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { checked: false, matches: [] };
    }
    throw new Error(`systemd-inhibit --list failed: ${error.stderr || error.message}`);
  }
  const set = new Set(pids.map(String));
  return {
    checked: true,
    matches: out.split('\n').filter(line => line.trim().split(/\s+/).some(tok => set.has(tok))),
  };
}

async function listTree(dir, base = dir) {
  const out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    const rel = full.slice(base.length + 1);
    if (entry.isDirectory()) out.push(...await listTree(full, base));
    else out.push(rel);
  }
  return out.sort();
}

// 1. AT-127: OU-PLAT-012 (XDG base directories only) + OU-REL-010 (zero sleep inhibitors during scan).
await journey('xdg-base-dirs-and-no-inhibitor', async (driver, _restart, f) => {
  const app = desktop(f, f.application);
  try {
    // Wait for local log scan to run and complete (exercising openusage-ccusage child too).
    let logs;
    await waitFor(async () => {
      logs = await read(driver, 'load_local_logs');
      return logs?.scan?.state === 'idle' && logs.scan.lastScanAtUtc != null;
    }, 'local log scan finishes', 90000);
    assert.ok(logs.tools.some(t => t.tool === 'claude' && t.detected && t.granted));

    // Check sleep inhibitors against both D-Bus probe (started before launch) and systemd-inhibit.
    const ownPids = (await app.processes()).map(p => p.pid);
    assert.ok(ownPids.length > 0, 'OpenUsage process tree detected');
    const systemdCheck = systemdInhibitorsFor(ownPids);
    if (!systemdCheck.checked) console.log('NOTE systemd-inhibit: not checked (binary absent)');
    assert.deepEqual(systemdCheck.matches, [], 'OU-REL-010: no systemd sleep inhibitor held');
    assert.deepEqual(await f.probe.inhibitors(), [], 'OU-REL-010: no D-Bus sleep inhibitor called');

    // Exercise profile creation, theme save, and tray preferences save.
    await read(driver, 'create_profile', { label: 'XDG Synthetic' });
    await read(driver, 'set_theme', { theme: 'dark' });
    const tray = await read(driver, 'load_tray');
    await read(driver, 'save_tray_preferences', {
      preferences: { ...tray.preferences, order: [], hidden: [], icon: 'tightest' },
    });

    // Run CLI status & widget with the same XDG folders and empty HOME.
    const cliEnv = {
      HOME: f.home,
      XDG_DATA_HOME: f.dirs.data,
      XDG_CONFIG_HOME: f.dirs.config,
      XDG_CACHE_HOME: f.dirs.cache,
      XDG_STATE_HOME: f.stateDir,
      XDG_RUNTIME_DIR: f.dirs.runtime,
      DBUS_SESSION_BUS_ADDRESS: f.environment.DBUS_SESSION_BUS_ADDRESS,
      PATH: '/nonexistent',
      TZ: 'UTC',
      OPENUSAGE_NATIVE_CLOCK: '2026-12-19T01:00:00Z',
    };
    const cliOut = execFileSync(cliBin, ['status', '--json'], { env: cliEnv, encoding: 'utf8', timeout: 15000 });
    assert.equal(JSON.parse(cliOut).profiles[0].label, 'XDG Synthetic');
    execFileSync(cliBin, ['widget'], { env: cliEnv, encoding: 'utf8', timeout: 15000 });

    // Audit every write: database/profiles in XDG_DATA_HOME, tray/config in XDG_CONFIG_HOME,
    // and ZERO OpenUsage files under the isolated empty HOME.
    const dataFiles = await listTree(f.dirs.data);
    const configFiles = await listTree(f.dirs.config);
    const homeFiles = await listTree(f.home);
    assert.ok(dataFiles.some(p => p.endsWith('openusage.db')), `database in XDG_DATA_HOME: ${dataFiles}`);
    assert.ok(configFiles.some(p => p.includes('tray')), `tray preferences in XDG_CONFIG_HOME: ${configFiles}`);
    const openusageInHome = homeFiles.filter(p => /openusage|\.local\/share\/app\.openusage|\.config\/app\.openusage/i.test(p));
    assert.deepEqual(openusageInHome, [], `OU-PLAT-012: OpenUsage must not write into HOME: ${homeFiles.join(', ')}`);
    assert.deepEqual(await f.probe.inhibitors(), [], 'OU-REL-010: still zero D-Bus inhibitors at end');
  } finally {
    f.probe?.stop();
  }
}, async f => {
  // Place HOME completely separate from all XDG_* directories.
  f.home = join(f.root, 'isolated-empty-home');
  f.stateDir = join(f.root, 'xdg-state');
  await mkdir(f.home, { mode: 0o700 });
  await mkdir(f.stateDir, { mode: 0o700 });
  f.environment.XDG_STATE_HOME = f.stateDir;
  const logHome = join(f.root, 'logs');
  await cp(join(repository, 'crates/openusage-locallogs/tests/fixtures/home/.claude'), join(logHome, '.claude'), { recursive: true });
  f.environment.OPENUSAGE_NATIVE_LOG_HOME = logHome;
  f.environment.OPENUSAGE_NATIVE_CCUSAGE = ccusageBin;
  f.application = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(f.root, 'desktop'));
  // Start the D-Bus inhibitor probe BEFORE the app launches so the first scan is covered.
  f.probe = await startDbusProbe(f);
});

// 2. AT-127: OU-PLAT-011 — Linux WebKitGTK renderer choice on Wayland with NVIDIA or broken DMA-BUF.
async function runGpuCase(name, prepareRoot, extraEnv, expectedDmabuf) {
  const fixture = await createFixture('plat011-' + name);
  let driver;
  try {
    const application = await install(process.env.OPENUSAGE_NATIVE_BINARY, join(fixture.root, 'desktop'));
    const gpuRoot = join(fixture.root, 'gpu-root');
    await mkdir(gpuRoot, { mode: 0o700 });
    await prepareRoot(gpuRoot);
    const env = {
      ...fixture.environment,
      TZ: 'UTC',
      WAYLAND_DISPLAY: 'wayland-0',
      // Render on the test's private Xvfb display while testing Wayland renderer selection.
      GDK_BACKEND: 'x11',
      OPENUSAGE_NATIVE_GPU_ROOT: gpuRoot,
      ...extraEnv,
    };
    if (!('WEBKIT_DISABLE_DMABUF_RENDERER' in extraEnv)) {
      delete env.WEBKIT_DISABLE_DMABUF_RENDERER;
    }
    driver = new NativeDriver(application, env, join(process.env.OPENUSAGE_NATIVE_EVIDENCE, `plat011-${name}.log`));
    await driver.start();
    await waitFor(async () => (await driver.invoke('bootstrap')).value?.storage === 'ready', `${name}: workspace ready`, 30000);
    // Content actually renders (non-empty text inside main view).
    const bodyLen = await driver.execute('return document.body.innerText.trim().length;');
    assert.ok(bodyLen > 0, `${name}: rendered non-empty content`);

    // Inspect the spawned WebKit child process's /proc/<pid>/environ (its initial execve
    // environment inherits std::env::set_var made by openusage-desktop before GTK initialized).
    const app = desktop(fixture, application);
    let webkitProc;
    await waitFor(async () => {
      webkitProc = (await app.processes()).find(p => p.helper && /WebKit/.test(p.name));
      return Boolean(webkitProc);
    }, `${name}: WebKit child process`, 15000);
    const environ = (await readFile(`/proc/${webkitProc.pid}/environ`, 'utf8')).split('\0');
    const entry = environ.find(line => line.startsWith('WEBKIT_DISABLE_DMABUF_RENDERER='));
    if (expectedDmabuf === null) {
      assert.equal(entry, undefined, `${name}: healthy non-NVIDIA DRI must not force WEBKIT_DISABLE_DMABUF_RENDERER`);
    } else {
      assert.equal(entry, `WEBKIT_DISABLE_DMABUF_RENDERER=${expectedDmabuf}`, `${name}: expected WEBKIT_DISABLE_DMABUF_RENDERER=${expectedDmabuf}, got ${entry}`);
    }
    console.log('PASS wayland-nvidia-renderer-choice:' + name);
  } catch (error) {
    console.error('FAIL wayland-nvidia-renderer-choice:' + name, error.message);
    process.exitCode = 1;
  } finally {
    try { if (driver) await driver.stop(); } catch {}
    stopGroup(fixture.bus, 'SIGKILL');
    await rm(fixture.root, { recursive: true, force: true });
  }
}

await runGpuCase('wayland-nvidia', async root => {
  await mkdir(join(root, 'dev/dri'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'dev/nvidia0'), '', { mode: 0o600 });
  await writeFile(join(root, 'dev/dri/renderD128'), '', { mode: 0o600 });
}, {}, '1');

await runGpuCase('wayland-broken-dmabuf', async root => {
  // Wayland with no accessible /dev/dri/renderD* render node (broken/absent DMA-BUF path).
  await mkdir(join(root, 'dev/dri'), { recursive: true, mode: 0o700 });
}, {}, '1');

await runGpuCase('wayland-healthy-non-nvidia', async root => {
  await mkdir(join(root, 'dev/dri'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'dev/dri/renderD128'), '', { mode: 0o600 });
  await mkdir(join(root, 'sys/class/drm/card0/device'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'sys/class/drm/card0/device/vendor'), '0x8086\n', { mode: 0o600 });
}, {}, null);

await runGpuCase('wayland-user-override', async root => {
  await mkdir(join(root, 'dev'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'dev/nvidia0'), '', { mode: 0o600 });
}, { WEBKIT_DISABLE_DMABUF_RENDERER: '0' }, '0');

// 3. AT-137 at 10->11 accounts (SC-062: never above 11 accounts), OU-CAP-001..007, OU-NFR-002.
const id = n => '70000000-0000-4000-8000-' + String(n).padStart(12, '0');
await journey('ten-accounts-capacity-and-speed', async (driver, restart, f) => {
  const accounts = Array.from({ length: 10 }, (_, idx) => {
    const n = idx + 1;
    return {
      id: id(n),
      label: `Roster ${String(n).padStart(2, '0')}`,
      provider: n % 2 ? 'atlas' : 'birch',
      durationMs: 10000,
      plan: n % 2 ? 'Pro' : 'Team',
      usedPercent: 10 + n * 5,
    };
  });
  await step(driver, 'setup', { accounts });
  await step(driver, 'advance', { ms: 50000 });
  await step(driver, 'settle');

  // Verify 10 active accounts across 2 plans (OU-CAP-007).
  const tenList = await read(driver, 'list_profiles');
  assert.equal(tenList.activeProfiles, 10);
  assert.equal(tenList.profiles.length, 10);

  // Add the 11th active account (OU-CAP-001, SC-062 — never >11!).
  const added = await read(driver, 'create_profile', { label: 'Roster 11 Final' });
  assert.equal(added.activeProfiles, 11);
  const eleventh = added.profiles.find(p => p.label === 'Roster 11 Final');
  assert.ok(eleventh, '11th account created');

  // No screen may claim a maximum of 10 accounts (SC-062).
  for (const view of ['overview', 'accounts', 'settings']) {
    await driver.navigate(view);
    const text = await driver.execute('return document.body.innerText;');
    assert.doesNotMatch(text, /\b(?:max(?:imum)?\s+(?:of\s+)?10|limit\s+of\s+10|up\s+to\s+10\s+accounts)\b/i, `${view}: SC-062 no 10-account limit text`);
  }

  // Archive and reactivate the 11th account without changing its ID (OU-CAP-005).
  await read(driver, 'set_profile_archived', { id: eleventh.id, archived: true });
  assert.equal((await read(driver, 'list_profiles')).activeProfiles, 10);
  await read(driver, 'set_profile_archived', { id: eleventh.id, archived: false });
  assert.equal((await read(driver, 'list_profiles')).activeProfiles, 11);

  // Backup -> restore -> restart preserves all 11 distinct IDs and readings (AT-137).
  const backup = await read(driver, 'create_backup', { password: BACKUP_PASSWORD });
  const preview = await read(driver, 'prepare_restore_preview', { fileName: backup.fileName, password: BACKUP_PASSWORD });
  await read(driver, 'apply_restore', { previewId: preview.previewId, confirmed: true });
  driver = await restart();
  const afterRestore = await read(driver, 'list_profiles');
  assert.equal(afterRestore.activeProfiles, 11);
  assert.ok(afterRestore.profiles.some(p => p.id === eleventh.id && p.label === 'Roster 11 Final'));

  // Compare and Accounts both reach the 11th account (AT-137).
  await driver.navigate('overview');
  await driver.openScene('left', 'Compare');
  await waitFor(
    async () => driver.execute('return document.querySelector("[data-quota-compare]")?.innerText.includes("Roster 11 Final");'),
    'Compare reaches 11th account',
  );
  await driver.navigate('accounts');
  await driver.openProfileReadings(eleventh.id);
  const accountsText = await driver.execute('return document.body.innerText;');
  assert.ok(accountsText.includes('Roster 11 Final'), 'Accounts reaches 11th account');

  // R5 (OU-NFR-002): 100 real displayed profile switches on Accounts in <= 200 ms at p95.
  // Clicks [data-account-row="ID"] (always a different account from the visible inspector) and
  // times frame-by-frame until that account's inspector is the only visible one showing its own
  // saved remaining percentage.
  const switchTargets = accounts.map(acc => ({
    id: acc.id,
    pct: `${100 - acc.usedPercent}%`,
  }));
  const latencies = await driver.request('POST', `/session/${driver.session}/execute/async`, {
    script: `
      const targets = arguments[0];
      const done = arguments[arguments.length - 1];
      const visibleInspectors = () => [...document.querySelectorAll('.inspector-profile')]
        .filter(el => !el.hidden && el.getClientRects().length > 0);
      const waitFrame = () => new Promise(r => requestAnimationFrame(r));
      (async () => {
        const times = [];
        for (let i = 0; i < 100; i++) {
          const { id, pct } = targets[i % targets.length];
          const before = visibleInspectors();
          if (before.length === 1 && before[0].getAttribute('data-profile-id') === id) {
            done({ error: 'switch ' + i + ' targeted already-visible account ' + id });
            return;
          }
          const row = document.querySelector('[data-account-row="' + id + '"]');
          if (!row) { done({ error: 'missing [data-account-row] for ' + id }); return; }
          const t0 = performance.now();
          row.click();
          let matched = false;
          while (performance.now() - t0 < 5000) {
            await waitFrame();
            const vis = visibleInspectors();
            if (vis.length === 1
                && vis[0].getAttribute('data-profile-id') === id
                && vis[0].innerText.includes(pct)) {
              matched = true;
              break;
            }
          }
          if (!matched) {
            done({ error: 'switch ' + i + ' to ' + id + ' never showed ' + pct });
            return;
          }
          times.push(performance.now() - t0);
        }
        done({ times });
      })();
    `,
    args: [switchTargets],
  });
  assert.ok(!latencies.error, latencies.error);
  assert.equal(latencies.times.length, 100);
  const sorted = latencies.times.toSorted((a, b) => a - b);
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  console.log(`OU-NFR-002 100 profile switches p95=${p95.toFixed(2)}ms max=${sorted.at(-1).toFixed(2)}ms`);
  assert.ok(p95 <= 200, `OU-NFR-002: profile switch p95 ${p95.toFixed(2)} ms exceeded 200 ms`);

  // R6 (OU-NFR-019, SC-062): measure CLI statusline 100 times at 11 accounts; p95 <= 200 ms.
  const cliEnv = {
    HOME: f.root,
    XDG_DATA_HOME: f.dirs.data,
    XDG_CONFIG_HOME: f.dirs.config,
    XDG_CACHE_HOME: f.dirs.cache,
    XDG_RUNTIME_DIR: f.dirs.runtime,
    DBUS_SESSION_BUS_ADDRESS: f.environment.DBUS_SESSION_BUS_ADDRESS,
    PATH: '/nonexistent',
    TZ: 'UTC',
    OPENUSAGE_NATIVE_CLOCK: '2026-12-19T01:05:00Z',
  };
  const cliTimes = [];
  for (let i = 0; i < 100; i++) {
    const t0 = performance.now();
    const sl = execFileSync(cliBin, ['statusline'], { env: cliEnv, encoding: 'utf8', timeout: 15000 });
    cliTimes.push(performance.now() - t0);
    assert.equal(sl.trim().split('\n').length, 1, 'statusline prints one line at 11 accounts');
  }
  const cliSorted = cliTimes.toSorted((a, b) => a - b);
  const cliP95 = cliSorted[Math.ceil(cliSorted.length * 0.95) - 1];
  console.log(`OU-NFR-019 100 statusline runs p95=${cliP95.toFixed(2)}ms max=${cliSorted.at(-1).toFixed(2)}ms`);
  assert.ok(cliP95 <= 200, `OU-NFR-019: statusline p95 ${cliP95.toFixed(2)} ms exceeded 200 ms`);
});
