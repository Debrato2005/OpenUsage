import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  build: { target: 'es2022', assetsInlineLimit: 0 },
  preview: { host: '127.0.0.1', port: 1421, strictPort: true },
});
