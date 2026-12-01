import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  root: 'src',
  base: './',
  publicDir: 'public',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [{
    // version.json permite a AstroDeck Web saber si hay una versión más nueva publicada.
    name: 'astrodeck-version',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) }); },
  }],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  server: { port: 5173, host: true },
});
