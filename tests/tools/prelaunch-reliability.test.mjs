import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

for (const [file, name] of [
  ['uninstall', 'read_regular_capped'],
  ['uninstall', 'remove_stale_instance_socket'],
  ['widget', 'choices'],
]) {
  test(`SEC-08/B15: ${name} protects the open on every Unix target`, () => {
    const source = read(`crates/openusage-cli/src/${file}.rs`);
    const start = source.indexOf(`fn ${name}(`);
    assert.notEqual(start, -1);
    const body = source.slice(start, source.indexOf('\n}', start)).replaceAll(/\/\/[^\n]*/g, '');
    // Linux x86_64 runtime tests alone miss a cfg that drops the flags on other targets.
    let opener = body;
    if (!body.includes('OpenOptions::new')) {
      assert.doesNotMatch(body, /File::open\(|fs::read\(/);
      const helpers = ['cli', 'storage', 'keys'].flatMap(crate => {
        const dir = `crates/openusage-${crate}/src/`;
        return readdirSync(new URL('../../' + dir, import.meta.url), { recursive: true })
          .filter(path => path.endsWith('.rs') && !path.includes('tests'))
          .map(path => dir + path);
      })
        .flatMap(path => [...read(path).matchAll(/fn (\w+)\([^]*?\n}/g)])
        .filter(([code, helper]) => body.includes(helper + '(') && code.includes('custom_flags'));
      assert.ok(helpers.length, 'must reach a protected file opener');
      opener = helpers.map(([code]) => code).join('\n').replaceAll(/\/\/[^\n]*/g, '');
    }
    assert.doesNotMatch(opener, /target_arch|target_os/, 'file safety depends on a particular OS or CPU');
    assert.match(opener, /\.custom_flags\(/);
    assert.match(opener, /O_NOFOLLOW/);
    assert.match(opener, /O_NONBLOCK/);
  });
}

test('B14: placement and recovery never request zero-sized windows on a transient work area', t => {
  // The geometry is private to the Tauri binary. Exercise its Rust implementation with
  // deterministic monitor reports, including the primary-monitor fallback during hotplug.
  const source = read('desktop/src-tauri/src/widgets.rs');
  const between = (from, to) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  };
  const dir = mkdtempSync(join(tmpdir(), 'ou-geometry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const exe = join(dir, 'geometry');
  const input = `
    ${between('const SIZE:', 'pub(crate) fn label')}
    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    ${between('struct Area {', 'fn area(')}
    type Bounds = Area;
    struct Surface { monitor: Option<String>, bounds: Option<Bounds> }
    struct AppHandle(Area);
    impl AppHandle {
        fn primary_monitor(&self) -> Result<Option<Area>, ()> { Ok(Some(self.0)) }
        fn available_monitors(&self) -> Result<Vec<Area>, ()> { Ok(vec![self.0]) }
    }
    impl Area { fn name(&self) -> Option<&String> { None } }
    fn area(m: &Area) -> Area { *m }
    ${between('fn inside(', 'fn put(')}
    fn main() {
        let mut invalid = Vec::new();
        for (width, height) in [(1024, 800), (0, 800), (1024, 41), (1024, 40), (1024, 1), (1024, 0)] {
            let app = AppHandle(Area { x: 0, y: 0, width, height });
            for chosen in [false, true] {
                let surface = Surface {
                    monitor: chosen.then(|| "primary".into()),
                    bounds: Some(Bounds { x: 2000, y: 1000, width: 420, height: 520 }),
                };
                let result = place(&app, &surface, chosen);
                if width == 1024 && height == 800 { assert_eq!(result.unwrap().height, 520); }
                if let Some(b) = result {
                    if b.width == 0 || b.height == 0 { invalid.push((width, height, chosen, b)); }
                }
            }
        }
        assert!(invalid.is_empty(), "invalid placements: {invalid:?}");
    }
  `;
  execFileSync('rustc', ['--edition=2024', '-o', exe, '-'], { input, timeout: 15000 });
  execFileSync(exe, [], { timeout: 2000 });
});
