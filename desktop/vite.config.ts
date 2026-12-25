import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// Absolute pages: the dev dependency scan resolves inputs from `root`, the build from the working directory.
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  root: 'desktop',
  plugins: [tailwindcss()],
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  preview: { host: '127.0.0.1', port: 1420, strictPort: true },
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: page('index.html'), panel: page('panel.html') }, output: { codeSplitting: { groups: [{ name: 'react-dom', test: /[\\/](react-dom[\\/]|desktop[\\/]src[\\/]root\.ts$)/ }] } } } },
});
