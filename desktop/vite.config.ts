import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Absolute pages: the dev dependency scan resolves inputs from `root`, the build from the working directory.
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

/** The commit of this checkout. An archive has no history, so its builder names the commit, or the app shows none. */
function commit() {
  const named = process.env.OPENUSAGE_ACCEPTANCE_COMMIT;
  if (named) return named;
  // Naming the directory keeps Git from reading a repository that only surrounds an unpacked archive.
  try { return execFileSync('git', [`--git-dir=${page('../.git')}`, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

export default defineConfig({
  root: 'desktop',
  define: { __OPENUSAGE_COMMIT__: JSON.stringify(commit()) },
  plugins: [tailwindcss()],
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  preview: { host: '127.0.0.1', port: 1420, strictPort: true },
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: page('index.html'), panel: page('panel.html') }, output: { codeSplitting: { groups: [{ name: 'react-dom', test: /[\\/](react-dom[\\/]|desktop[\\/]src[\\/]root\.ts$)/ }] } } } },
});
