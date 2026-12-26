// CB-03 and CB-04: the packaged Plasma widget in the real QML engine, on a virtual clock (OU-FLEET-003, OU-PORT-006, OU-QUOTA-015).
// The widget needs a Plasma applet for its settings, so tests/plasma/stubs stands in for the Plasma modules. The test copies the
// packaged files and changes only three things in the copy: the line `Plasmoid.icon`, which only an applet has, the reads of the
// system clock, and the import that gives `Timer` the same virtual clock. The commands are synthetic. Nothing reads a real account.
// Run: node --test tests/plasma/widget.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const contents = resolve(here, '../../packaging/plasma/app.openusage.widget/contents');

/** `qmltestrunner` on the PATH can belong to Qt 5, which cannot read this widget. */
function runner() {
  const paths = [process.env.OPENUSAGE_QMLTESTRUNNER, '/usr/lib/qt6/bin/qmltestrunner', '/usr/lib64/qt6/bin/qmltestrunner', '/usr/lib/x86_64-linux-gnu/qt6/bin/qmltestrunner',
    ...(process.env.PATH ?? '').split(':').flatMap(path => [join(path, 'qmltestrunner6'), join(path, 'qmltestrunner-qt6')])];
  const found = paths.find(path => path && existsSync(path));
  assert.ok(found, 'UNVERIFIED: this host has no qmltestrunner of Qt 6. Set OPENUSAGE_QMLTESTRUNNER.');
  return found;
}

/** The defaults that Plasma reads from contents/config/main.xml. */
async function defaults() {
  const xml = await readFile(join(contents, 'config/main.xml'), 'utf8');
  const entries = [...xml.matchAll(/<entry name="(\w+)" type="(\w+)">\s*<default>([^<]*)<\/default>/g)];
  assert.equal(entries.length, xml.match(/<entry /g).length, 'Every setting has a default.');
  return Object.fromEntries(entries.map(([, name, type, value]) => [name, type === 'Bool' ? value === 'true' : type === 'Int' ? Number(value) : value]));
}

test('the Plasma widget keeps one honest mark after a reset and stands still during a sign-in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ou-plasma-'));
  try {
    const widget = join(root, 'widget');
    await cp(join(contents, 'ui'), widget, { recursive: true });
    for (const name of (await readdir(widget)).filter(name => name.endsWith('.qml') && !name.startsWith('config'))) {
      const path = join(widget, name);
      let source = await readFile(path, 'utf8');
      if (name === 'main.qml') {
        assert.equal(source.match(/^ *Plasmoid\.icon: .*$/gm)?.length, 1, 'main.qml sets one icon.');
        source = source.replace(/^ *Plasmoid\.icon: .*\n/m, '');
      }
      const imports = [...source.matchAll(/^import .*$/gm)].at(-1);
      const end = imports.index + imports[0].length;
      await writeFile(path, `${source.slice(0, end)}\nimport virtual\n${source.slice(end)}`.replaceAll('Date.now()', 'Clock.now()').replaceAll('new Date()', 'new Date(Clock.now())'));
    }
    await writeFile(join(widget, 'Defaults.qml'), `pragma Singleton\nimport QtQuick\n\nQtObject {\n    readonly property var values: (${JSON.stringify(await defaults())})\n}\n`);
    await writeFile(join(widget, 'qmldir'), 'module widget\nWidget 1.0 main.qml\nsingleton Defaults 1.0 Defaults.qml\n');

    const home = join(root, 'home');
    await mkdir(home, { mode: 0o700 });
    const suite = join(here, 'tst_widget.qml');
    const run = spawnSync(runner(), ['-input', suite, '-import', join(here, 'stubs'), '-import', root], {
      encoding: 'utf8', timeout: 120_000, cwd: home,
      env: { PATH: '/usr/bin:/bin', HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home, XDG_RUNTIME_DIR: home, TZ: 'UTC', LC_ALL: 'C.UTF-8',
        QT_QPA_PLATFORM: 'offscreen', QT_QUICK_BACKEND: 'software', QT_FORCE_STDERR_LOGGING: '1', QML_DISABLE_DISK_CACHE: '1' },
    });
    const output = `${run.stdout}${run.stderr}`;
    if (process.env.OPENUSAGE_QML_VERBOSE) console.log(output);
    const brief = output.split('\n').filter(line => /^(FAIL|XPASS|SKIP|QWARN|QFATAL|Totals|\s+(Actual|Expected|Loc))|widget\/|tst_widget|stubs\//.test(line)).join('\n');
    assert.equal(run.error, undefined, brief);
    assert.equal(run.status, 0, `\n${brief || output}`);
    // No case can go missing without a sound, and the widget itself runs without a script error.
    const cases = (await readFile(suite, 'utf8')).match(/^ *function test_\w+\(/gm).length - (await readFile(suite, 'utf8')).match(/^ *function test_\w+_data\(/gm).length;
    const passed = new Set([...output.matchAll(/^PASS +: \S*?::(test_\w+)\(/gm)].map(([, name]) => name));
    assert.equal(passed.size, cases, output);
    assert.match(output, /, 0 failed, 0 skipped/);
    assert.doesNotMatch(output, /(TypeError|ReferenceError|Unable to assign|is not a function)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
