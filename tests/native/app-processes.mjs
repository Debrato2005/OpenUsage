// What runs, what is on the display and what is in the tray, for one private fixture (Linux).
// The window and the background can be one process or two, so nothing here takes a process ID from
// the caller. An OpenUsage process is one that runs a program from the app's own folder.
//
// Test interface (OU-NFR-017, SC-048, SC-056). The background keeps the tray, the alerts and the
// automatic reads while no window is open. It is a process without the web view libraries, so it
// needs its own program: either `openusage-background` beside the app or the `openusage` CLI there.
// `install` copies the app with both, when they exist, because a journey needs a private folder.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmod, copyFile, mkdir, readdir, readFile, readlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitFor } from './webdriver.mjs';

const harness = dirname(fileURLToPath(import.meta.url));
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
export const PROGRAMS = ['openusage-desktop', 'openusage-background', 'openusage'];
const DASHBOARD = /^OpenUsage(?: — Test workspace)?$/;
const missing = error => { if (!['ENOENT', 'ESRCH', 'EACCES'].includes(error.code)) throw error; };

export async function install(application, directory) {
  await mkdir(directory, { mode: 0o700 });
  for (const name of PROGRAMS) {
    try {
      await copyFile(join(dirname(resolve(application)), name), join(directory, name));
      await chmod(join(directory, name), 0o700);
    } catch (error) { if (error.code !== 'ENOENT' || name === PROGRAMS[0]) throw error; }
  }
  return join(directory, PROGRAMS[0]);
}

export function desktop(fixture, application) {
  const services = [];
  const folder = dirname(resolve(application));
  const helper = (script, ...args) => execFileSync(python, [join(harness, script), ...args], { env: fixture.environment, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });

  // Every process of this fixture as { pid, name, program, state, own, helper, webView }. A finished helper that nobody
  // collected has no environment, so the children of a known process count too.
  async function processes() {
    const all = new Map();
    for (const pid of (await readdir('/proc')).filter(name => /^\d+$/.test(name)).map(Number)) {
      if (pid === process.pid) continue;
      try {
        const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
        const [state, parent] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        const name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
        const inside = (await readFile(`/proc/${pid}/environ`, 'utf8').catch(missing) ?? '').includes(fixture.root);
        const program = await readlink(`/proc/${pid}/exe`).catch(missing) ?? '';
        all.set(pid, { pid, parent: Number(parent), state, name, inside, program: basename(program), own: inside && dirname(program) === folder && PROGRAMS.includes(basename(program)) });
      } catch (error) { missing(error); }
    }
    const belongs = row => row.inside || (all.has(row.parent) && belongs(all.get(row.parent)));
    // The test's own driver is not part of the app.
    const rows = [...all.values()].filter(row => belongs(row) && !['WebKitWebDriver', 'tauri-driver'].includes(row.name));
    for (const row of rows) {
      const maps = await readFile(`/proc/${row.pid}/maps`, 'utf8').catch(missing) ?? '';
      row.helper = /^(WebKit|bwrap)/.test(row.name);
      row.webView = row.helper || /\/lib(webkit2?gtk|javascriptcoregtk)-/.test(maps);
    }
    return rows;
  }
  // During a hand-over a program can run twice for a moment, or have no tray icon or two.
  const settled = async icons => {
    const programs = (await processes()).filter(row => row.own).map(row => row.program);
    return programs.length > 0 && new Set(programs).size === programs.length && (icons === undefined || trayIcons() === icons);
  };
  const own = async () => (await processes()).filter(row => row.own).map(row => row.pid).sort((a, b) => a - b);

  const windows = () => JSON.parse(helper('x11-close.py', 'any', 'list')).ownedWindows.filter(w => w.mapState === 2 && w.title.startsWith('OpenUsage'));
  const dashboards = () => windows().filter(w => DASHBOARD.test(w.title));
  const trayIcons = () => Number(helper('tray-host.py', 'count', fixture.root));
  const tray = () => JSON.parse(helper('tray-host.py', 'read', fixture.root));

  async function service(script, ready, ...args) {
    const child = spawn(python, [join(harness, script), ...args, fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    services.push(child);
    let out = '', failure = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { failure += chunk; });
    await waitFor(() => { if (failure && !out.includes(ready)) throw new Error(failure); return out.includes(ready); }, ready);
  }

  return {
    services, processes, own, settled, windows, dashboards, tray, trayIcons,
    trayHost: () => service('tray-host.py', 'private-tray-host-ready', 'serve'),
    // During a hand-over the registered item can belong to a program that just ended. That click reaches nobody.
    async click(item) {
      let failure;
      await waitFor(() => { try { helper('tray-host.py', 'click', fixture.root, item); return true; } catch (error) { failure = error; return false; } }, item, 10000)
        .catch(() => assert.fail(`The tray takes no click on "${item}": ${failure?.stderr?.trim().split('\n').at(-1)}`));
    },
    // Clicks at a chosen millisecond. `tell` takes lines for `tray-host.py aim`, and `heard` gives the answers.
    async aim() {
      const child = spawn(python, ['-u', join(harness, 'tray-host.py'), 'aim', fixture.root], { env: fixture.environment, detached: true, stdio: ['pipe', 'pipe', 'inherit'] });
      services.push(child);
      child.once('exit', () => { const i = services.indexOf(child); if (i >= 0) services.splice(i, 1); });
      let out = '';
      child.stdout.on('data', chunk => { out += chunk; });
      const read = async count => {
        const lines = () => out.split('\n').slice(1, -1);
        await waitFor(() => { if (child.exitCode !== null && lines().length < count) throw new Error('The aimed click failed'); return out.startsWith('ready\n') && lines().length >= count; }, 'the aimed click', 10000);
        return lines();
      };
      await read(0);
      return { heard: async count => { try { return await read(count); } finally { child.stdin.end(); } }, tell: line => child.stdin.write(line + '\n') };
    },
    close: title => helper('x11-close.py', 'any', 'close', title),
    // A live tray with an enabled Quit entry. During a hand-over the last registered item can be gone.
    trayReady: (check = () => true, label = 'a live tray') => waitFor(() => {
      try { const state = tray(); return state.menu.some(entry => entry.label === 'Quit OpenUsage' && entry.enabled) && check(state); } catch { return false; }
    }, label, 30000),
    async noWebView(when) {
      let left = [];
      await waitFor(async () => { left = (await processes()).filter(row => row.webView); return left.length === 0; }, 'web view gone', 30000)
        .catch(() => assert.fail(`${when}: a process with the web view stays: ${left.map(row => row.name).join(', ')}`));
    },
    async ended(when) {
      let left = [];
      await waitFor(async () => { left = await own(); return left.length === 0; }, 'no process left', 30000)
        .catch(() => assert.fail(`${when}: ${left.length} OpenUsage processes stay`));
    },
  };
}
