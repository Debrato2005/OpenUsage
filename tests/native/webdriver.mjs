import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { accessSync, constants, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join, resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

// Resolve a bare driver binary name from the runner's PATH, not the fixture's restricted PATH.
function resolveDriver(command) {
  if (command.includes('/') || command.includes('\\')) return command;
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, command);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, constants.X_OK);
        return candidate;
      }
    } catch {}
  }
  return command;
}

export async function waitFor(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    if (await check()) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

async function unusedPort() {
  const server = createServer();
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  const port = server.address().port;
  await new Promise((done, reject) => server.close(error => error ? reject(error) : done()));
  return port;
}

const renamedPictures = {
  parts: { Model: ['Models'], Tool: ['Tools'], Project: ['Projects'], Type: ['Token types'], Weekday: ['Weekdays'] },
  days: { Squares: ['Columns'] }, map: { Model: ['Models'], Project: ['Projects'], Tool: ['Tools'] },
  week: { Squares: ['Hours'] }, year: { Squares: ['Calendar'] }, left: { Squares: ['Now'], Plan: ['Plan', 'Forecast'] },
};

export class NativeDriver {
  constructor(application, environment, logPath) {
    this.application = application;
    this.environment = environment;
    this.logPath = logPath;
    this.logs = [];
  }

  async request(method, path, body) {
    // A raw click on an element reveals it first, as click does for a selector.
    const target = method === 'POST' ? /\/element\/([^/]+)\/click$/.exec(path)?.[1] : undefined;
    if (target) await this.reveal({ 'element-6066-11e4-a52e-4f735466cecf': target });
    const response = await fetch(`${this.endpoint}${path}`, {
      method, headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30000),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`WebDriver ${method} ${path}: ${payload.value?.error ?? ''} ${payload.value?.message ?? response.status}`);
    return payload.value;
  }

  async start() {
    const [port, nativePort] = await Promise.all([unusedPort(), unusedPort()]);
    this.endpoint = `http://127.0.0.1:${port}`;
    const args = ['--port', String(port), '--native-port', String(nativePort), '--native-host', '127.0.0.1'];
    if (process.env.WEBKIT_WEBDRIVER) args.push('--native-driver', resolve(process.env.WEBKIT_WEBDRIVER));
    this.child = spawn(resolveDriver(process.env.TAURI_DRIVER ?? 'tauri-driver'), args, {
      detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: this.environment,
      cwd: this.environment.XDG_RUNTIME_DIR,
    });
    this.child.stdout.on('data', chunk => this.logs.push(chunk));
    this.child.stderr.on('data', chunk => this.logs.push(chunk));
    this.child.once('error', error => { this.failure = error; });
    this.child.once('exit', (code, signal) => { this.failure = new Error(`Native driver exited: ${code ?? signal}`); });
    await waitFor(async () => {
      if (this.failure) throw this.failure;
      try { return (await this.request('GET', '/status')).ready === true; } catch { return false; }
    }, 'native driver readiness');
    const created = await this.request('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: this.application } } } });
    this.session = created.sessionId;
    this.capabilities = created.capabilities;
    if (typeof this.session !== 'string') throw new Error('The native driver did not create a session.');
    await this.request('POST', `/session/${this.session}/timeouts`, { script: 15000, pageLoad: 30000, implicit: 0 });
    await waitFor(() => this.execute('return typeof window.__TAURI__?.core?.invoke === "function" && document.querySelector("h1") !== null;'), 'native bridge and current view');
  }

  execute(script, args = []) { return this.request('POST', `/session/${this.session}/execute/sync`, { script, args }); }

  invoke(command, args) {
    return this.request('POST', `/session/${this.session}/execute/async`, {
      script: 'const done=arguments[arguments.length-1]; window.__TAURI__.core.invoke(arguments[0],arguments[1]).then(value=>done({ok:true,value}),error=>done({ok:false,error}));',
      args: [command, args ?? {}],
    });
  }

  async waitForProfileRefresh(profileId, timeout = 45000) {
    const deadline = Date.now() + timeout;
    await waitFor(async () => {
      const response = await this.invoke('load_profile_refresh_status', { profileId });
      assert.equal(response.ok, true);
      assert.deepEqual(Object.keys(response.value).sort(), ['profileId', 'retryAfterSeconds']);
      assert.equal(response.value.profileId, profileId);
      const seconds = response.value.retryAfterSeconds;
      assert.ok(Number.isInteger(seconds) && seconds >= 0 && seconds <= 4320);
      if (seconds === 0) return true;
      await delay(Math.min(seconds * 1000, 30000, Math.max(0, deadline - Date.now())));
      return false;
    }, 'real per-profile refresh eligibility', timeout);
  }

  async navigate(view, pane) {
    assert.ok(['overview', 'accounts', 'rank', 'settings'].includes(view));
    await this.closeDetail();
    const selector = `nav[aria-label="Main"] [data-workspace-nav="${view}"]`;
    await waitFor(async () => this.execute('const link=document.querySelector(arguments[0]);return Boolean(link&&link.getClientRects().length&&!link.disabled);', [selector]), `available ${view} navigation link`);
    if (!await this.execute('return document.querySelector(arguments[0])?.getAttribute("aria-current")==="page";', [selector])) await this.click(selector);
    await waitFor(async () => this.execute('const link=document.querySelector(arguments[0]),panel=document.querySelector(`[data-workspace-view="${arguments[1]}"]`),views=[...document.querySelectorAll("[data-workspace-view]")].filter(node=>["overview","accounts","rank","settings"].includes(node.getAttribute("data-workspace-view")));return link?.getAttribute("aria-current")==="page"&&views.length===4&&Boolean(panel&&!panel.hidden&&panel.getClientRects().length)&&views.every(node=>node===panel||node.hidden);', [selector, view]), `visible ${view} navigation destination`);
    if (pane) await this.openPane(pane);
  }

  async setAppearance(theme) {
    assert.ok(['system', 'light', 'dark'].includes(theme));
    // The app has no Appearance control until Light exists (SC-061), but the saved value stays part of the records.
    if ((await this.invoke('bootstrap')).value?.theme === theme) return;
    const saved = await this.invoke('set_theme', { theme });
    assert.equal(saved.ok, true, 'The appearance value must be saved.');
    assert.equal((await this.invoke('bootstrap')).value?.theme, theme);
  }

  // `press` and `navigate` replace the pointer in journeys that use the keyboard.
  async openProfileCreate({ from = 'accounts', press = selector => this.click(selector), navigate = view => this.navigate(view) } = {}) {
    await navigate(from);
    if (from === 'overview') await press('[data-overview-add-account]');
    else if (!await this.execute('return document.querySelector("[data-profile-add]")?.getAttribute("aria-expanded")==="true";')) await press('[data-profile-add]');
    await waitFor(async () => this.execute('const field=document.querySelector("#profile-label");return Boolean(field&&!field.disabled&&field.getClientRects().length);'), 'visible Add account form');
  }

  // Overview and Accounts open the same provider form. Nothing is added until the person submits it
  // (OU-ACCT-021, OU-ACCT-022).
  async addCodexAccount(label, { from = 'overview', press = selector => this.click(selector), navigate } = {}) {
    const accounts = async () => {
      const response = await this.invoke('list_profiles');
      assert.equal(response.ok, true);
      return response.value.profiles;
    };
    const before = await accounts();
    await this.openProfileCreate({ from, press, navigate });
    assert.deepEqual(await accounts(), before, 'Opening the provider form adds no account.');
    await this.execute('const node=document.querySelector("#profile-provider");Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(node,"codex");node.dispatchEvent(new Event("change",{bubbles:true}));return true;');
    await this.type('#profile-label', label);
    await press('.profile-create-form button[type=submit]');
    let added;
    await waitFor(async () => { added = (await accounts()).filter(profile => !before.some(previous => previous.id === profile.id)); return added.length > 0; }, `new account ${label}`);
    assert.deepEqual(added.map(profile => profile.label), [label]);
    return added[0];
  }

  async openProfileReadings(profileId) {
    assert.match(profileId, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
    await this.navigate('accounts');
    const visiblePanel = `[data-profile-id="${profileId}"]`;
    // The default inspector follows the quota sort until a row is explicitly selected.
    const row = `[data-account-row="${profileId}"]`;
    // A resize keeps the inspector open only while focus is inside it. Keep the reference
    // in the page so WebDriver cannot reject a detached element before the isConnected check.
    await this.execute(`
      const panel = document.querySelector(arguments[0]);
      window.__profileReadingsFocus = panel?.contains(document.activeElement) ? document.activeElement : null;
    `, [visiblePanel]);
    if (await this.execute('return Boolean(document.querySelector("[data-profile-id]:not([hidden]) [data-inspector-close]")?.getClientRects().length);')) {
      await this.click('[data-profile-id]:not([hidden]) [data-inspector-close]');
      await waitFor(() => this.execute('return Boolean(document.querySelector(".accounts-inspector[inert]") && document.querySelector(".accounts-main:not([inert])"));'), 'account list available after closing inspector');
    }
    await waitFor(() => this.execute('return Boolean(document.querySelector(arguments[0]));', [row]), 'requested account row');
    if (await this.execute('return Boolean(document.querySelector(arguments[0]).closest(".archived-profiles:not([open])"));', [row])) {
      await this.click('.archived-profiles > summary');
    }
    await this.click(row);
    await waitFor(async () => this.execute('const node=document.querySelector(arguments[0]);return Boolean(node&&!node.hidden&&node.getClientRects().length&&document.querySelector(arguments[1])?.getAttribute("aria-pressed")==="true");', [visiblePanel, row]), 'visible profile readings');
    await this.execute(`
      const element = window.__profileReadingsFocus;
      delete window.__profileReadingsFocus;
      if (element?.isConnected && document.querySelector(arguments[0])?.contains(element)) {
        element.focus();
        if (document.activeElement !== element) throw new Error("Profile readings focus was not restored");
      }
    `, [visiblePanel]);
  }

  // Settings shows one pane at a time, and its list opens them.
  async openPane(pane) {
    await waitFor(async () => this.execute('const view=document.querySelector("[data-workspace-view=settings]"),node=document.querySelector(`[data-settings-pane="${arguments[0]}"]`);if(!node||view.hidden)return false;if(!node.hidden)return true;document.querySelector(`[data-settings-tile="${arguments[0]}"]`).click();return false;', [pane]), `open Settings pane ${pane}`);
    // The pane moves in. A click waits until it rests.
    await waitFor(async () => this.execute('return !document.getAnimations().some(a=>a.playState==="running"&&a.effect?.target?.closest?.(".settings-board"));'), `Settings pane ${pane} at rest`);
  }

  // Clicks the visible button with this text inside the scope.
  async clickText(scope, text) {
    let node;
    await waitFor(async () => Boolean(node = await this.execute('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length).flatMap(n=>[...n.querySelectorAll("button")]).find(n=>n.textContent.trim()===arguments[1]&&n.getClientRects().length&&!n.disabled)??null;', [scope, text])), `button "${text}" in ${scope}`);
    await this.request('POST', `/session/${this.session}/element/${node['element-6066-11e4-a52e-4f735466cecf']}/click`, {});
  }

  // Leaves the open dialog with its own button. It is modal, so a journey does this before it uses the window again.
  async leaveDialog(text, back) {
    await this.clickText('dialog[open],[role=dialog]', text);
    await waitFor(() => this.execute('return ![...document.querySelectorAll("dialog[open],[role=dialog]")].some(n=>n.getClientRects().length);'), `dialog closed with ${text}`);
    if (back) await waitFor(async () => (await this.execute('return document.activeElement?.textContent.trim()??"";')) === back, `focus back on ${back}`);
  }

  // Creating a backup ends in its dialog with the receipt and without the form.
  async finishBackup() {
    assert.equal(await this.execute('return Boolean(document.querySelector(".backup-form"));'), false, 'The form goes when the backup is saved.');
    assert.match(await this.execute('return document.querySelector(".backup-receipt").textContent;'), /Backup saved and authenticated\./);
    await this.leaveDialog('Done', 'Create a backup');
  }

  // A notification choice saves by itself. The page says so, and the workspace holds exactly that choice.
  async changeNotifications(change, press) {
    const read = async () => { const result = await this.invoke('load_notification_preferences'); assert.equal(result.ok, true); return result.value; };
    const wanted = await read(); change(wanted);
    await press();
    let kept;
    await waitFor(async () => isDeepStrictEqual(kept = await read(), wanted), 'the exact saved notification preferences').catch(() => assert.deepEqual(kept, wanted));
    await waitFor(() => this.execute('const n=document.querySelector("[data-reset-notifications]");return n.textContent.includes("Notification preferences saved.")&&!n.querySelector("[aria-busy=true]");'), 'saved GUI notification preferences');
  }

  // A real Tab leaves the field, so its text is finished.
  async finishText(selector, text) {
    await this.replaceText(selector, text);
    await this.request('POST', `/session/${this.session}/actions`, { actions: [{ type: 'key', id: 'finish-text', actions: [{ type: 'keyDown', value: '\uE004' }, { type: 'keyUp', value: '\uE004' }] }] });
    await this.request('DELETE', `/session/${this.session}/actions`);
  }

  openedPane() { return this.execute('return document.querySelector("[data-settings-pane]:not([hidden])")?.dataset.settingsPane??null;'); }

  // A control in a closed pane opens its pane before a click. The target is a selector or an element.
  async reveal(target) {
    const pane = await this.execute('const node=typeof arguments[0]==="string"?document.querySelector(arguments[0]):arguments[0],pane=node?.closest?.("[data-settings-pane][hidden]"),view=pane?.closest("[data-workspace-view=settings]");return pane&&!view.hidden?pane.dataset.settingsPane:null;', [target]);
    if (pane) await this.openPane(pane);
  }

  async element(selector) {
    await this.reveal(selector);
    const element = await this.request('POST', `/session/${this.session}/element`, { using: 'css selector', value: selector });
    return element['element-6066-11e4-a52e-4f735466cecf'];
  }

  // A dialog can open one frame after the press that asks for it. Its controls have no size until then.
  shown(selector) {
    return waitFor(() => this.execute('const node=document.querySelector(arguments[0]);if(!node)return false;node.scrollIntoView({block:"center"});const {width,height}=node.getBoundingClientRect();return width>0&&height>0;', [selector]), `${selector} on screen`, 10000);
  }

  async click(selector) {
    const element = await this.element(selector);
    // The driver skips scrolling for a partly visible target, which can leave it under the sticky header.
    await this.shown(selector);
    try { await this.request('POST', `/session/${this.session}/element/${element}/click`, {}); }
    catch (error) {
      // Name the target and whatever covers it, so a failure points at the screen, not a node id.
      const cover = await this.execute('const node=document.querySelector(arguments[0]),rect=node.getBoundingClientRect(),hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2),name=n=>n?n.tagName.toLowerCase()+(n.id?"#"+n.id:"")+[...n.classList].slice(0,2).map(c=>"."+c).join(""):"nothing";return `${Math.round(rect.width)}x${Math.round(rect.height)}, covered by ${name(hit)}${document.querySelector("dialog[open]")?", "+name(document.querySelector("dialog[open]"))+" open":""}`;', [selector]).catch(() => 'unknown');
      throw new Error(`Click ${selector} (${cover}): ${error.message}`);
    }
  }

  // An open detail panel makes the page behind it inert.
  async closeDetail() {
    if (!await this.execute('return Boolean(document.querySelector("[data-detail-panel][open]"));')) return;
    await this.click('[data-detail-panel][open] [data-detail-panel-close]');
    await waitFor(async () => this.execute('return !document.querySelector("[data-detail-panel][open]");'), 'detail panel closed');
  }

  // Opens one view of the Overview, and one picture of that view.
  async openScene(scene, option) {
    await this.closeDetail();
    await this.click(`[data-scene="${scene}"]`);
    await waitFor(async () => this.execute('return document.querySelector(arguments[0])?.getAttribute("aria-pressed")==="true";', [`[data-scene="${scene}"]`]), `open ${scene} view`);
    if (!option) return;
    // Prototype 4 renames some pictures (SC-061). The new name comes first.
    const names = [...renamedPictures[scene]?.[option] ?? [], option];
    const choose = 'const all=[...document.querySelectorAll(".stage-options [role=group][aria-label=\'Show as\'] button")];const node=arguments[0].map(name=>all.find(node=>node.textContent.trim()===name)).find(Boolean);';
    await waitFor(async () => this.execute(`${choose}if(!node)return false;node.click();return true;`, [names]), `${scene}, ${option}`);
    await waitFor(async () => this.execute(`${choose}return node?.getAttribute("aria-pressed")==="true";`, [names]), `open ${scene}, ${option}`);
  }

  // Asks the Overview for exact days, and waits until its numbers count them.
  async chooseDates(from, to) {
    const visible = 'const seen=node=>!!node?.getClientRects().length;';
    const key = `${visible}const node=[...document.querySelectorAll("[data-overview] :is(summary,button)")].find(node=>seen(node)&&node.textContent.trim()==="Dates");`;
    await waitFor(async () => this.execute(`${key}node?.click();return !!node;`), 'Dates control');
    const form = `${visible}const form=[...document.querySelectorAll("dialog,form,[role=dialog]")].find(node=>seen(node)&&(node.getAttribute("aria-label")||(node.getAttribute("aria-labelledby")??"").split(" ").map(id=>document.getElementById(id)?.textContent??"").join(" ")).trim()==="Dates");`;
    await waitFor(async () => this.execute(`${form}return form?.querySelectorAll("input[type=date]").length===2;`), 'Dates');
    for (const [index, value] of [from, to].entries()) await this.execute(`${form}const input=form.querySelectorAll("input[type=date]")[arguments[0]];` +
      'Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,arguments[1]);input.dispatchEvent(new Event("input",{bubbles:true}));return true;', [index, value]);
    await waitFor(async () => this.execute(`${form}const node=[...form.querySelectorAll("button")].find(node=>node.textContent.trim()==="Apply");if(!node||node.disabled)return false;node.click();return true;`), 'Apply');
    await waitFor(async () => this.execute('return document.querySelector("[data-year-strip]")?.dataset.yearStrip===arguments[0];', [`${from}:${to}`]), `${from} to ${to}`);
  }

  async readProfileQuota(profileId) {
    await this.openProfileOptions(profileId);
    await this.click(`[data-quota-read="${profileId}"]`);
  }

  async openProfileOptions(profileId) {
    await this.openProfileReadings(profileId);
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(profileId)) throw new Error('A profile options action requires a UUID.');
    const selector = `[data-profile-id="${profileId}"] [data-profile-action="options"]`;
    await waitFor(async () => this.execute('const trigger=document.querySelector(arguments[0]);if(!trigger||trigger.disabled)return false;const rect=trigger.getBoundingClientRect();return trigger.tagName==="BUTTON"&&["true","false"].includes(trigger.getAttribute("aria-expanded"))&&rect.width>0&&rect.height>0&&getComputedStyle(trigger).visibility!=="hidden";', [selector]), `enabled Manage profile action for ${profileId}`);
    if (await this.execute('return document.querySelector(arguments[0]).getAttribute("aria-expanded")==="false";', [selector])) await this.click(selector);
    await waitFor(async () => this.execute('const trigger=document.querySelector(arguments[0]),panel=document.getElementById(trigger.getAttribute("aria-controls"));if(trigger.getAttribute("aria-expanded")!=="true"||!panel)return false;const rect=panel.getBoundingClientRect();return !panel.hidden&&rect.width>0&&rect.height>0&&getComputedStyle(panel).visibility!=="hidden";', [selector]), `visible profile options for ${profileId}`);
  }

  async selectVisibleOption(selector, label) {
    await this.reveal(selector);
    await waitFor(async () => this.execute('const trigger=document.querySelector(arguments[0]);return Boolean(trigger&&trigger.getAttribute("role")==="combobox"&&!trigger.disabled&&trigger.getAttribute("aria-disabled")!=="true");', [selector]), `enabled combobox ${selector}`);
    await this.click(selector);
    let option;
    await waitFor(async () => {
      option = await this.execute('const trigger=document.querySelector(arguments[0]);if(trigger?.getAttribute("aria-expanded")!=="true")return null;const roots=(trigger.getAttribute("aria-controls")??"").split(/\\s+/).filter(Boolean).map(id=>document.getElementById(id)).filter(Boolean);const matches=[...new Set(roots.flatMap(root=>[...root.querySelectorAll("[role=option]")]))].filter(node=>{const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return node.textContent.trim()===arguments[1]&&node.getAttribute("aria-disabled")!=="true"&&!node.closest("[hidden],[aria-hidden=true]")&&rect.width>0&&rect.height>0&&style.visibility!=="hidden"&&style.display!=="none";});return matches.length===1?matches[0]:null;', [selector, label]);
      return Boolean(option);
    }, `one visible enabled ${label} option controlled by ${selector}`);
    await this.execute('arguments[0].scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});return true;', [option]);
    await this.request('POST', `/session/${this.session}/execute/async`, { script: 'const done=arguments[arguments.length-1];requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)));', args: [] });
    await waitFor(async () => this.execute('const node=arguments[0],rect=node.getBoundingClientRect(),left=Math.max(0,rect.left),right=Math.min(innerWidth,rect.right),top=Math.max(0,rect.top),bottom=Math.min(innerHeight,rect.bottom);if(right<=left||bottom<=top)return false;const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);return hit===node||node.contains(hit);', [option]), `pointer-interactable ${label} option controlled by ${selector}`);
    await this.request('POST', `/session/${this.session}/element/${option['element-6066-11e4-a52e-4f735466cecf']}/click`, {});
    await waitFor(async () => this.execute('return document.querySelector(arguments[0])?.getAttribute("aria-expanded")==="false";', [selector]), `closed combobox ${selector}`);
    await waitFor(async () => this.execute('return document.querySelector(arguments[0])?.textContent.trim()===arguments[1];', [selector, label]), `selected ${label} in ${selector}`);
  }

  async archiveProfile(profileId) {
    await this.openProfileOptions(profileId);
    await this.click(`[data-profile-id="${profileId}"] [data-profile-action="remove"]`);
    const dialog = `[data-profile-removal-dialog="${profileId}"]`;
    await waitFor(async () => this.execute('const dialog=document.querySelector(arguments[0]),consent=dialog?.querySelector("[data-profile-removal-consent]"),radio=dialog?.querySelector("[role=radio]");return Boolean(dialog?.open&&consent&&!consent.disabled&&radio?.getAttribute("aria-checked")==="true");', [dialog]), 'prepared Archive History choice');
    await this.click(`${dialog} [data-profile-removal-consent]`);
    await this.click(`${dialog} [data-profile-removal-submit]`);
    await waitFor(async () => this.execute('return !document.querySelector(arguments[0])?.open;', [dialog]), 'completed Archive History confirmation');
  }

  async replaceText(selector, text) {
    await this.click(selector);
    await this.request('POST', `/session/${this.session}/actions`, { actions: [{ type: 'key', id: 'replace-text', actions: [{ type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: 'a' }, { type: 'keyUp', value: 'a' }, { type: 'keyUp', value: '\uE009' }, { type: 'keyDown', value: '\uE003' }, { type: 'keyUp', value: '\uE003' }] }] });
    await this.request('DELETE', `/session/${this.session}/actions`);
    await waitFor(async () => this.execute('return document.querySelector(arguments[0])?.value==="";', [selector]), `keyboard-cleared ${selector}`);
    const element = await this.element(selector);
    await this.request('POST', `/session/${this.session}/element/${element}/value`, { text });
    await waitFor(async () => this.execute('return document.querySelector(arguments[0])?.value===arguments[1];', [selector, text]), `exact replacement text in ${selector}`);
  }

  async type(selector, text) {
    const element = await this.element(selector);
    // WebKit's clear command does not scroll, unlike click.
    await this.shown(selector);
    await this.request('POST', `/session/${this.session}/element/${element}/clear`, {});
    await this.request('POST', `/session/${this.session}/element/${element}/value`, { text });
  }

  async screenshot(path) {
    await this.request('POST', `/session/${this.session}/execute/async`, {
      script: 'const done=arguments[arguments.length-1]; document.fonts.ready.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));', args: [],
    });
    const encoded = await this.request('GET', `/session/${this.session}/screenshot`);
    await writeFile(path, Buffer.from(encoded, 'base64'), { mode: 0o600 });
  }

  groupAlive() {
    if (!this.child?.pid) return false;
    try { process.kill(-this.child.pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  }

  kill(signal) {
    if (!this.child?.pid) return;
    try { process.kill(-this.child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }

  async stop() {
    try {
      if (this.session) await this.request('DELETE', `/session/${this.session}`);
    } finally {
      this.session = undefined;
      // The driver closes the app and its WebKit helpers. A journey removes the fixture next, so wait
      // until no process of the driver group is left. Force only a group that misses the deadline.
      this.kill('SIGTERM');
      try { await waitFor(() => !this.groupAlive(), 'native driver group exit', 10000); } catch { this.kill('SIGKILL'); }
      await writeFile(this.logPath, Buffer.concat(this.logs), { mode: 0o600 });
    }
  }
}
