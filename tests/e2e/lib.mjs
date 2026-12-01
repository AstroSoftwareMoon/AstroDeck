// Utilidades comunes de las pruebas E2E: servidor estático de dist/ y estado inicial de cada "dispositivo".
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function log(...a) { console.log('•', ...a); }
export function assert(cond, msg) { if (!cond) throw new Error(`FALLO: ${msg}`); log('ok -', msg); }

export function serveDist(port) {
  const dist = path.join(root, 'dist');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(dist, path.normalize(p));
      if (!f.startsWith(dist) || !fs.existsSync(f)) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    }).listen(port, '127.0.0.1', () => res(srv));
  });
}

export function seed(id, name, lang = 'es', signalPort = 9123) {
  return {
    id, name, lang, theme: 'dark', accent: 'luna', glass: true, quality: 'quality', sounds: false, keepAwake: true, touchMode: 'trackpad',
    server: { mode: 'custom', host: '127.0.0.1', port: signalPort, path: '/', secure: false, key: 'peerjs' },
    turn: { urls: '', username: '', credential: '' },
    unattended: { enabled: false, salt: null, key: null, perms: { control: true, clipboard: true, files: true, audio: false, draw: true } },
    defaultPerms: { control: true, clipboard: true, files: true, audio: false, draw: true },
    favorites: name === 'Portátil de Ana' ? [
      { id: '111222333', alias: 'Oficina', color: '#6A00FF', addedAt: Date.now() },
      { id: '444555666', alias: 'PC de mamá', color: '#00D69A', addedAt: Date.now() },
      { id: '777888999', alias: 'Servidor casa', color: '#FFB020', addedAt: Date.now() },
    ] : [],
    recents: name === 'Portátil de Ana' ? [
      { id: '444555666', name: 'PC de mamá', dir: 'out', at: Date.now() - 3600e3 * 5, duration: 1260e3 },
      { id: '111222333', name: 'Oficina', dir: 'out', at: Date.now() - 86400e3, duration: 3200e3 },
    ] : [],
    transfers: [],
  };
}

