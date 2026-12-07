import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('.', import.meta.url));
/** The newest CHANGELOG version, for Report a problem. */
const version = /^## (\S+)/m.exec(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'))?.[1] ?? 'dev';

export default defineConfig({
  root,
  base: './',
  publicDir: 'public',
  define: { 'import.meta.env.VITE_GL_VERSION': JSON.stringify(version) },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: {
    port: 5173,
    host: true,
    proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } },
  },
});
