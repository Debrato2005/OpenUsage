import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitFor } from './webdriver.mjs';

// The bundled Codex companion digest. The provider source manifest is its only source.
export const CODEX_COMPANION_SHA256 = JSON.parse(readFileSync(new URL('../../crates/openusage-codex/provider-sources/codex-0.163.0-linux-x86_64.json', import.meta.url), 'utf8')).executableSha256;
export const CODEX_SENTINEL = 'OpenUsage synthetic Codex home. No provider credentials.\n';

export function stopGroup(child, signal = 'SIGTERM') {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
}

export async function createFixture(name, options) {
  const fallbackRoot = options?.fallbackRoot;
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  // The trusted runner gives a short root, because a long checkout path breaks the D-Bus socket limit.
  const short = process.env.OPENUSAGE_NATIVE_FIXTURE_ROOT;
  let temporary = join(repository, '.recovery', 'tmp');
  if (short) temporary = resolve(short);
  else if (fallbackRoot) temporary = fallbackRoot;
  if (short || !fallbackRoot) {
    for (const path of short ? [temporary] : [join(repository, '.recovery'), temporary]) {
      try { await mkdir(path, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const metadata = await lstat(path);
      if (short && metadata.isSymbolicLink()) {
        const target = await lstat(await realpath(path));
        assert.ok(target.isDirectory() && target.uid === process.getuid() && (target.mode & 0o777) === 0o700,
          'A linked runner root must already be private and owned.');
      } else {
        assert.ok(metadata.isDirectory(), 'Native temporary storage must be a real directory.');
        if (path === temporary) await chmod(path, 0o700);
      }
    }
  }
  temporary = await realpath(temporary);
  // A short owned name keeps the private D-Bus Unix socket below its path limit.
  const root = await mkdtemp(join(temporary, 'n-'));
  let bus;
  try {
    // sockaddr_un holds 108 bytes including the terminator.
    assert.ok(Buffer.byteLength(join(root, 'runtime', 'bus')) < 108, `The private D-Bus socket path is too long under ${temporary}. Set OPENUSAGE_NATIVE_FIXTURE_ROOT to a short directory.`);
    await chmod(root, 0o700);
    const dirs = Object.fromEntries(['data', 'config', 'cache', 'state', 'runtime', 'control', 'codex', 'downloads', 'private-home'].map(part => [part, join(root, part)]));
    await Promise.all(Object.values(dirs).map(path => mkdir(path, { mode: 0o700 })));
    await writeFile(join(dirs.config, 'user-dirs.dirs'), `XDG_DOWNLOAD_DIR="${dirs.downloads}"\n`, { mode: 0o600 });
    await writeFile(join(dirs.codex, 'synthetic-fixture.txt'), CODEX_SENTINEL, { mode: 0o600 });
    // The app looks for a Codex program at launch. It must never find the operator's own one.
    const path = (process.env.PATH ?? '').split(':').filter(directory => directory && !existsSync(join(directory, 'codex'))).join(':');
    const environment = { ...process.env, HOME: dirs['private-home'], PATH: path, XDG_DATA_HOME: dirs.data, XDG_CONFIG_HOME: dirs.config, XDG_CACHE_HOME: dirs.cache, XDG_STATE_HOME: dirs.state, XDG_RUNTIME_DIR: dirs.runtime, GNOME_KEYRING_CONTROL: dirs.control, CODEX_HOME: dirs.codex };
    const busConfig = join(root, 'session-bus.conf');
    // No service directories: only explicitly started test services can use this bus.
    await writeFile(busConfig, `<busconfig><type>session</type><listen>unix:path=${join(dirs.runtime, 'bus')}</listen><auth>EXTERNAL</auth><policy user="${process.getuid()}"><allow own="*"/><allow send_destination="*"/><allow receive_sender="*"/></policy></busconfig>\n`, { mode: 0o600 });
    const logs = [];
    bus = spawn('dbus-daemon', ['--nofork', '--print-address=1', `--config-file=${busConfig}`], { env: environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let address = '';
    let busError;
    bus.stdout.on('data', chunk => { address += chunk.toString(); });
    bus.stderr.on('data', chunk => logs.push(chunk));
    bus.once('error', error => { busError = error; });
    bus.once('exit', code => { busError = new Error(`Private D-Bus exited: ${code}`); });
    await waitFor(() => { if (busError) throw busError; return address.includes('\n'); }, 'private D-Bus address');
    environment.DBUS_SESSION_BUS_ADDRESS = address.trim().split('\n')[0];
    assert.ok(environment.DBUS_SESSION_BUS_ADDRESS.startsWith(`unix:path=${dirs.runtime}/`), 'The private bus socket must stay inside its synthetic fixture.');
    return { root, dirs, environment, bus, logs, name, daemon: null, database: join(dirs.data, 'app.openusage.desktop/workspace/openusage.db') };
  } catch (error) {
    stopGroup(bus);
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
