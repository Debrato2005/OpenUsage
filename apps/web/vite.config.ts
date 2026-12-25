import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [{
    name: 'period-arithmetic',
    resolveId(id) { if (id === 'virtual:periods') return '\0periods'; },
    load(id) {
      if (id !== '\0periods') return;
      const root = fileURLToPath(new URL('../..', import.meta.url));
      const source = join(root, 'apps/web/periods.rs');
      this.addWatchFile(source);
      const target = join(root, '.tools/build-target');
      mkdirSync(target, { recursive: true });
      const out = mkdtempSync(join(target, 'web-'));
      const file = join(out, 'periods.wasm');
      const wasm = join(root, '.tools/rust-wasm');
      try {
        execFileSync('rustc', ['--edition=2024', '--target=wasm32-unknown-unknown', '--crate-type=cdylib',
          ...(existsSync(wasm) ? ['--sysroot', wasm] : []),
          '-C', 'opt-level=z', '-C', 'panic=abort', '-C', 'strip=symbols', source, '-o', file], { timeout: 30000 });
        const bytes = readFileSync(file);
        if (WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length) throw new Error('Unexpected Wasm imports');
        return 'export default ' + JSON.stringify(bytes.toString('base64'));
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
  }],
  // The shared theme names its textures from the root of the desktop app.
  resolve: { alias: { '/textures': fileURLToPath(new URL('../../desktop/public/textures', import.meta.url)) } },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  preview: { host: '127.0.0.1', port: 1421, strictPort: true },
});
