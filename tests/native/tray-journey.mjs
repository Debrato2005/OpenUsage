import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createFixture, stopGroup } from './private-fixture.mjs';
import { NativeDriver, waitFor } from './webdriver.mjs';

// The tray journey on the real Linux binary (SC-041): tray meter and menu through a private
// StatusNotifierWatcher, Tray settings, the compact panel, close to tray with web views destroyed,
// a renewal alert delivered while only the tray runs, the bar widget, start at login and Quit.
const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
assert.ok(process.env.OPENUSAGE_NATIVE_BINARY && process.env.OPENUSAGE_NATIVE_EVIDENCE && process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE && process.env.OPENUSAGE_CLI_BINARY);
const application = resolve(process.env.OPENUSAGE_NATIVE_BINARY), output = resolve(process.env.OPENUSAGE_NATIVE_EVIDENCE);
const seeder = resolve(process.env.OPENUSAGE_NATIVE_TRAY_FIXTURE), cli = resolve(process.env.OPENUSAGE_CLI_BINARY);
const python = process.env.OPENUSAGE_NATIVE_PYTHON ?? '/usr/bin/python3';
const label = 'Synthetic tray account';
const evidence = { requirement: 'NATIVE-TRAY-001', scope: 'Linux Tauri binary under Xvfb, private D-Bus with a synthetic tray host and notification service, synthetic quota reading and subscription. No provider account, network or real notifications.', result: 'failed', steps: [], screenshots: [] };
let fixture, driver, host, notifications, background, pid;
const services = [];
const step = text => { evidence.steps.push(text); console.log(`ok - ${text}`); };
const call = async (command, args) => { const response = await driver.invoke(command, args); assert.equal(response.ok, true, `${command}: ${JSON.stringify(response)}`); return response.value; };
const tray = () => JSON.parse(execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'read', fixture.root], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
const click = item => execFileSync(python, [join(repository, 'tests/native/tray-host.py'), 'click', fixture.root, item], { env: fixture.environment, encoding: 'utf8', timeout: 30000 });
const windows = pid => JSON.parse(execFileSync(python, [join(repository, 'tests/native/x11-close.py'), String(pid), 'list'], { env: fixture.environment, encoding: 'utf8', timeout: 10000 }));
const submissions = async () => { try { return (await readFile(join(fixture.dirs.control, 'notification-submissions.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
// WebKit helpers can outlive the app by a moment and still write their shader cache into the fixture.
async function fixtureProcesses(root) {
  const found = [];
  for (const pid of (await readdir('/proc')).filter(name => /^\d+$/.test(name))) {
    try { if ((await readFile(`/proc/${pid}/environ`, 'utf8')).includes(root)) found.push(Number(pid)); } catch {}
  }
  return found.filter(pid => pid !== process.pid);
}
const alive = async pid => { try { return await readlink(`/proc/${pid}/exe`) === application; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
const menuLabels = state => state.menu.map(item => item.label);

async function children(pid) {
  const all = [pid];
  for (let i = 0; i < all.length && i < 64; i++) {
    try { all.push(...(await readFile(`/proc/${all[i]}/task/${all[i]}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return all;
}
async function processTree(pid) {
  const rows = [];
  for (const id of await children(pid)) {
    try {
      const status = await readFile(`/proc/${id}/status`, 'utf8');
      rows.push({ pid: id, name: /^Name:\s+(.*)$/m.exec(status)[1], state: /^State:\s+(\S)/m.exec(status)[1], rssKiB: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0) });
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return rows;
}
// A finished helper that the app never collects stays in the process table as a zombie until Quit,
// so each close to the tray would add more (OU-NFR-017).
async function helpersGone(when) {
  let left = [];
  try {
    await waitFor(async () => { left = (await processTree(pid)).filter(p => /^(WebKit|bwrap)/.test(p.name)); return left.length === 0; }, `web view helpers gone after ${when}`, 30000);
  } catch (error) { throw new Error(`${error.message}. Left: ${left.map(p => `${p.name} (${p.state})`).join(', ')}`); }
}
// Closing the last window replaces the process image. For a few milliseconds the process then has no
// executable and no children, and the tray host still holds the registration of the old image. Judge
// the helpers and the process only once the new image answers with the chosen limit and Quit.
async function closedToTray(when) {
  await helpersGone(when);
  await waitFor(() => {
    try { const { label, menu } = tray(); return label === '42%' && menu.some(entry => entry.label === 'Quit OpenUsage' && entry.enabled); } catch { return false; }
  }, `live tray with the chosen limit and Quit after ${when}`, 30000);
  await helpersGone(when);
  assert.ok(await alive(pid), `OpenUsage keeps running in the tray after ${when}.`);
}
async function applicationPid() {
  for (const id of await children(driver.child.pid)) if (await alive(id)) return id;
  throw new Error('The application process was not found.');
}
function service(script, ready) {
  const child = spawn(python, [join(repository, script), ...(script.endsWith('tray-host.py') ? ['serve'] : []), fixture.root], { env: fixture.environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  services.push(child);
  let out = '', failure = '';
  child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { failure += chunk; });
  return waitFor(() => { if (failure && !out.includes(ready)) throw new Error(failure); return out.includes(ready); }, ready);
}
async function open(sequence) {
  driver = new NativeDriver(application, fixture.environment, join(output, `driver-${sequence}.log`));
  await driver.start();
  await waitFor(async () => (await call('bootstrap')).storage === 'ready', 'ready workspace');
}
async function setSelect(selector, value) {
  await driver.execute('const node=document.querySelector(arguments[0]);Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(node,arguments[1]);node.dispatchEvent(new Event("change",{bubbles:true}));return true;', [selector, value]);
}

await mkdir(output, { recursive: true, mode: 0o700 });
process.once('exit', () => { driver?.kill('SIGKILL'); background?.kill('SIGKILL'); for (const child of services) stopGroup(child, 'SIGKILL'); stopGroup(fixture?.bus, 'SIGKILL'); });
try {
  evidence.application = { path: application, sha256: createHash('sha256').update(await readFile(application)).digest('hex') };
  fixture = await createFixture('tray');
  fixture.environment.HOME = join(fixture.root, 'home'); await mkdir(fixture.environment.HOME, { mode: 0o700 });
  await service('tests/native/notification-service.py', 'private-notifications-ready');
  await service('tests/native/tray-host.py', 'private-tray-host-ready');

  // 1. First launch: the tray registers with the host, and Quit in its menu ends the process.
  await open(1);
  await driver.openProfileCreate(); await driver.type('#profile-label', label); await driver.click('.profile-create-form button[type=submit]');
  await waitFor(async () => (await call('list_profiles')).profiles.some(p => p.label === label), 'GUI-created account');
  const profile = (await call('list_profiles')).profiles.find(p => p.label === label);
  await waitFor(() => menuLabels(tray()).includes(`${label} · Not available`), 'tray shows the account without a reading');
  assert.equal(menuLabels(tray())[0], 'Open panel');
  step('The tray registered with the host. Its first menu item opens the panel, and an account without a reading shows Not available.');
  pid = await applicationPid();
  click('Quit OpenUsage');
  await waitFor(async () => !await alive(pid), 'Quit from the tray menu ends the process', 30000);
  driver.session = undefined; await driver.stop(); driver = undefined;
  step('Quit OpenUsage in the tray menu ended the process.');

  // 2. A fresh reading with two windows and a subscription that renews tomorrow.
  const now = Date.now(), day = 86_400_000, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const marker = join(fixture.dirs.control, 'tray-fixture.json');
  await writeFile(marker, JSON.stringify({ purpose: 'openusage-native-tray-v1', profileId: profile.id }), { mode: 0o600, flag: 'wx' });
  const seeded = JSON.parse(execFileSync(seeder, [fixture.root, profile.id], {
    input: JSON.stringify({ observedAt: new Date(now).toISOString(), primaryResetUnix: Math.floor(now / 1000) + 2 * 3600 + 600, secondaryResetUnix: Math.floor(now / 1000) + 3 * 86400 + 1800, startDate: iso(now - 29 * day), renewalDate: iso(now + day) }),
    encoding: 'utf8', timeout: 30000, env: { PATH: '/usr/bin:/bin' },
  }));
  await rm(marker);
  assert.equal(seeded.synthetic, true);

  // 3. The icon follows the lowest remaining limit. Menu lines show each limit and its reset.
  await open(2);
  pid = await applicationPid();
  let state;
  // The host reads the label and the menu in separate messages, so wait until both show the reading.
  let lines;
  await waitFor(() => { state = tray(); lines = menuLabels(state).filter(text => text?.startsWith(label)); return state.label === '19%' && lines.length === 2; }, 'tray label and menu show the saved limits', 30000);
  assert.ok(state.icon, 'The tray icon is a file the host can read.');
  assert.match(lines[0], /^Synthetic tray account · 5h 42% left · resets in 2h \d+m$/);
  assert.match(lines[1], /^Synthetic tray account · 7d 19% left · resets in 3d 0h$/);
  assert.ok(menuLabels(state).includes('Open dashboard') && menuLabels(state).includes('Refresh now') && menuLabels(state).includes('Monitoring stopped'));
  step(`Tray label ${state.label}; menu lines: ${lines.join(' | ')}.`);
  const widget = () => JSON.parse(execFileSync(cli, ['widget', '--waybar'], { env: fixture.environment, encoding: 'utf8', timeout: 30000 }));
  assert.deepEqual({ text: widget().text, class: widget().class, percentage: widget().percentage }, { text: '19%', class: 'critical', percentage: 19 });
  step('openusage widget --waybar shows the same limit as the tray: 19%, class critical.');

  // 4. Tray settings: icon limit, order, label and start at login, each reflected in the tray.
  await driver.navigate('settings'); await driver.openPane('tray');
  await waitFor(() => driver.execute('return document.querySelectorAll("[data-tray-limit]").length===2&&document.querySelector("[data-tray-available]")?.dataset.trayAvailable==="true";'), 'tray settings with two limits');
  const fiveHour = `${profile.id}/codex/primary`, sevenDay = `${profile.id}/codex/secondary`;
  await setSelect('#tray-icon', fiveHour);
  await waitFor(() => tray().label === '42%', 'icon follows the chosen limit');
  await driver.click(`[data-tray-limit="${fiveHour}"] [data-move="down"]`);
  await waitFor(() => { const l = menuLabels(tray()).filter(t => t?.startsWith(label)); return l[0]?.includes('7d') && l[1]?.includes('5h'); }, 'menu follows the chosen order');
  assert.equal(widget().text, '42%');
  step('Choosing the 5-hour limit for the icon changed the tray label to 42% and the widget to 42%. Moving it down reordered the menu.');
  await driver.click('#tray-start-at-login');
  const autostart = join(fixture.dirs.config, 'autostart/app.openusage.desktop.desktop');
  await waitFor(async () => { try { return (await readFile(autostart, 'utf8')).includes('--background'); } catch { return false; } }, 'autostart entry');
  const entry = await readFile(autostart, 'utf8');
  assert.match(entry, /^Exec=".*openusage-desktop" --background$/m);
  assert.equal((await stat(autostart)).mode & 0o777, 0o600);
  step('Start at login wrote a private XDG autostart entry that starts OpenUsage in the tray.');
  await driver.screenshot(join(output, 'tray-settings.png')); evidence.screenshots.push('tray-settings.png');

  // 5. The compact panel opens in its own small window with the chosen limits in order.
  await driver.click('[data-open-panel]');
  await waitFor(() => windows(pid).ownedWindows.some(w => w.title === 'OpenUsage panel' && w.mapState === 2), 'panel window');
  const main = await driver.request('GET', `/session/${driver.session}/window`);
  const handles = await driver.request('GET', `/session/${driver.session}/window/handles`);
  const panelHandle = handles.find(h => h !== main);
  if (panelHandle) {
    await driver.request('POST', `/session/${driver.session}/window`, { handle: panelHandle });
    await waitFor(() => driver.execute('return document.querySelectorAll("[data-limit]").length===2;'), 'panel rows');
    const rows = await driver.execute('return [...document.querySelectorAll("[data-limit]")].map(n=>n.querySelector(".panel-window").textContent+" "+n.querySelector(".panel-left").textContent);');
    assert.deepEqual(rows, ['7d 19%', '5h 42%']);
    await driver.screenshot(join(output, 'tray-panel.png')); evidence.screenshots.push('tray-panel.png');
    await driver.request('POST', `/session/${driver.session}/window`, { handle: main });
    step(`The panel shows ${rows.join(', ')} in the chosen order.`);
  } else {
    evidence.panelDriver = 'The WebDriver session exposes only the main web view; the panel was checked as a mapped X11 window.';
    step('The panel opened as its own mapped window.');
  }

  // 6. Close the window: the process stays in the tray, web views are gone, alerts still arrive.
  const open_ = await processTree(pid);
  evidence.windowOpen = open_;
  for (const title of ['OpenUsage panel', 'OpenUsage — Test workspace']) {
    if (windows(pid).ownedWindows.some(w => w.title === title && w.mapState === 2)) execFileSync(python, [join(repository, 'tests/native/x11-close.py'), String(pid), 'close', title], { env: fixture.environment, encoding: 'utf8', timeout: 10000 });
    await delay(1000);
  }
  await closedToTray('closing to the tray');
  assert.equal(windows(pid).ownedWindows.filter(w => w.mapState === 2).length, 0);
  step('Closing the window kept OpenUsage in the tray. Every web view helper ended and was collected.');
  await waitFor(async () => (await submissions()).some(n => n.title.includes('Subscription date')), 'renewal alert while only the tray runs', 45000);
  const renewal = (await submissions()).find(n => n.title.includes('Subscription date'));
  assert.equal(renewal.title, `${label} · Subscription date ${seeded.renewalDate}`);
  step(`A renewal alert arrived while only the tray ran: "${renewal.title}".`);
  await delay(5000);
  const trayOnly = await processTree(pid);
  evidence.trayOnly = trayOnly;
  evidence.trayOnlyRssMiB = Math.round(trayOnly.reduce((sum, p) => sum + p.rssKiB, 0) / 1024);
  step(`Tray-only resident memory of the process tree: ${evidence.trayOnlyRssMiB} MiB (${trayOnly.map(p => `${p.name} ${Math.round(p.rssKiB / 1024)}`).join(', ')}).`);

  // 7. Open dashboard from the tray builds the window again; Quit ends everything.
  click('Open dashboard');
  await waitFor(() => windows(pid).ownedWindows.some(w => w.mapState === 2 && w.title === 'OpenUsage — Test workspace'), 'dashboard reopened from the tray', 30000);
  await waitFor(async () => (await processTree(pid)).some(p => p.name === 'WebKitWebProces' && p.state !== 'Z'), 'web view of the reopened dashboard', 30000);
  execFileSync(python, [join(repository, 'tests/native/x11-close.py'), String(pid), 'close', 'OpenUsage — Test workspace'], { env: fixture.environment, encoding: 'utf8', timeout: 10000 });
  await waitFor(() => windows(pid).ownedWindows.every(w => w.mapState !== 2), 'second close to the tray', 30000);
  await closedToTray('a second close to the tray');
  step('Open dashboard in the tray menu built the window again, and closing it again left no web view helper.');
  click('Quit OpenUsage');
  await waitFor(async () => !await alive(pid), 'Quit ends the tray process', 30000);
  driver.session = undefined; await driver.stop(); driver = undefined;
  step('Quit OpenUsage ended the process.');

  // 8. Start at login: the background start opens no window but fills the tray from saved data.
  background = spawn(application, ['--background'], { env: fixture.environment, detached: true, stdio: 'ignore' });
  await waitFor(() => { try { return tray().label === '42%'; } catch { return false; } }, 'background start fills the tray', 45000);
  assert.equal(windows(background.pid).ownedWindows.filter(w => w.mapState === 2).length, 0);
  step('A login start showed the tray with saved readings and opened no window.');
  const panelLaunch = spawn(application, ['--panel'], { env: fixture.environment, stdio: 'ignore' });
  const panelExit = await new Promise(done => panelLaunch.once('exit', done));
  assert.equal(panelExit, 0);
  await waitFor(() => windows(background.pid).ownedWindows.some(w => w.title === 'OpenUsage panel' && w.mapState === 2), 'second launch opens the panel in the running process');
  step('A second launch with --panel opened the panel in the running process and exited.');
  click('Quit OpenUsage');
  await waitFor(async () => background.exitCode !== null || !await alive(background.pid), 'background Quit', 30000);
  background = undefined;
  evidence.result = 'passed';
} catch (error) {
  evidence.error = error.stack ?? String(error);
  if (driver?.session) { try { evidence.trayPane = await driver.execute('return document.querySelector("[data-tray-settings]")?.innerText ?? null;'); evidence.trayState = await driver.invoke('load_tray'); } catch {} try { await driver.screenshot(join(output, 'failure.png')); evidence.screenshots.push('failure.png'); } catch {} }
  process.exitCode = 1;
} finally {
  if (driver) { try { await driver.stop(); } catch {} }
  for (const child of services) stopGroup(child);
  stopGroup(fixture?.bus);
  await writeFile(join(output, 'tray-journey.json'), JSON.stringify(evidence, null, 2), { mode: 0o600 });
  if (fixture) {
    try { await waitFor(async () => (await fixtureProcesses(fixture.root)).length === 0, 'fixture processes to exit', 10000); }
    catch { for (const pid of await fixtureProcesses(fixture.root)) { try { process.kill(pid, 'SIGKILL'); } catch {} } }
    await rm(fixture.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
  console.log(evidence.result === 'passed' ? 'Tray journey passed.' : `Tray journey failed: ${evidence.error}`);
}
