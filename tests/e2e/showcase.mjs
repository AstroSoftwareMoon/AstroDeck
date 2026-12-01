// Genera las capturas y el GIF del README con la interfaz real de AstroDeck.
// El anfitrión simula ser la app de escritorio (con control y dos pantallas) y comparte un
// escritorio de demostración que viaja por WebRTC de verdad.
//   npm run build:web && node tests/e2e/showcase.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'docs/media');
const frames = path.join(root, 'docs/media/.frames');
const SIGNAL_PORT = 9124; const WEB_PORT = 4322;
fs.mkdirSync(out, { recursive: true });
fs.rmSync(frames, { recursive: true, force: true });
fs.mkdirSync(frames, { recursive: true });

function serveDist() {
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
    }).listen(WEB_PORT, '127.0.0.1', () => res(srv));
  });
}

const now = Date.now();
function seed(id, name, extra = {}) {
  return {
    id, name, lang: 'es', theme: 'dark', accent: 'luna', glass: true, quality: 'quality', sounds: false, keepAwake: true, touchMode: 'trackpad',
    server: { mode: 'custom', host: '127.0.0.1', port: SIGNAL_PORT, path: '/', secure: false, key: 'peerjs' },
    turn: { urls: '', username: '', credential: '' },
    unattended: { enabled: true, salt: 'c2FsdHNhbHRzYWx0c2FsdA==', key: 'a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2U=', perms: { control: true, clipboard: true, files: true, audio: false, draw: true } },
    defaultPerms: { control: true, clipboard: true, files: true, audio: false, draw: true },
    favorites: [], recents: [], transfers: [], ...extra,
  };
}

let thumbs = {};
function viewerSeed(id, name) {
  return seed(id, name, {
    favorites: [
      { id: '111111111', alias: 'Estudio de Leo', color: '#6A00FF', thumb: thumbs.desk, addedAt: now },
      { id: '444555666', alias: 'PC de mamá', color: '#00D69A', thumb: thumbs.b, addedAt: now },
      { id: '777888999', alias: 'Servidor casa', color: '#FFB020', thumb: thumbs.c, addedAt: now },
      { id: '258147369', alias: 'Oficina', color: '#FF0A9C', addedAt: now },
    ],
    recents: [
      { id: '444555666', name: 'PC de mamá', dir: 'out', at: now - 3600e3 * 3, duration: 1260e3 },
      { id: '111111111', name: 'Estudio de Leo', dir: 'out', at: now - 86400e3, duration: 3200e3 },
      { id: '369258147', name: 'Soporte · Marta', dir: 'in', at: now - 86400e3 * 2, duration: 540e3 },
    ],
  });
}

async function wallpaper(ctx, hue) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 640, height: 400 });
  await p.setContent(`<body style="margin:0;height:400px;background:radial-gradient(60% 80% at 70% 20%,hsl(${hue} 90% 45%),transparent 70%),linear-gradient(135deg,hsl(${hue + 40} 80% 12%),#05050a)">
    <div style="position:absolute;left:40px;top:60px;width:300px;height:180px;border-radius:12px;background:#1c1c1ef0;box-shadow:0 20px 50px #0008"></div>
    <div style="position:absolute;left:380px;top:180px;width:220px;height:150px;border-radius:12px;background:#2a2a2df0"></div></body>`);
  const b = await p.screenshot({ type: 'jpeg', quality: 70 });
  await p.close();
  return `data:image/jpeg;base64,${b.toString('base64')}`;
}

async function main() {
  const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(SIGNAL_PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  const web = await serveDist();
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const tools = await browser.newContext();
    const demo = await tools.newPage();
    await demo.setViewportSize({ width: 1600, height: 1000 });
    await demo.setContent(fs.readFileSync(path.join(root, 'tests/e2e/demo-desktop.html'), 'utf8'));
    await demo.waitForTimeout(300);
    const desktopPng = (await demo.screenshot()).toString('base64');
    thumbs = { desk: `data:image/jpeg;base64,${(await demo.screenshot({ type: 'jpeg', quality: 60, scale: 'css', clip: { x: 0, y: 0, width: 1600, height: 1000 } })).toString('base64')}`, b: await wallpaper(tools, 160), c: await wallpaper(tools, 30) };
    await tools.close();

    // ---- Anfitrión (simula la app de escritorio) ----
    const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await hostCtx.addInitScript(({ png, s }) => {
      if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s));
      const noop = () => {};
      window.astrodeck = {
        isElectron: true, os: 'Windows', platform: 'win32', version: '1.0.0', inputAvailable: true,
        getScreens: async () => [{ id: 's1', name: 'Pantalla 1 · 2560×1600' }, { id: 's2', name: 'Pantalla 2 · 1920×1080' }],
        selectScreen: async () => true, input: noop, setControlScreen: noop, clipboardRead: async () => '', clipboardWrite: async () => true,
        overlay: noop, indicator: noop, onIndicatorStop: noop, keepAwake: noop, attention: noop, notify: noop,
        fileSink: async () => ({ write: async () => {}, close: async () => 'Descargas/AstroDeck/archivo', abort: async () => {} }),
        saveBuffer: async () => 'Descargas/AstroDeck', openDownloads: noop, openExternal: noop,
        systemPermissions: async () => ({ platform: 'win32' }), requestPermission: noop, getAutostart: async () => true, setAutostart: noop,
      };
      navigator.mediaDevices.getDisplayMedia = async () => {
        const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
        const c = document.createElement('canvas'); c.width = 1600; c.height = 1000;
        const g = c.getContext('2d');
        const draw = () => { g.drawImage(img, 0, 0); requestAnimationFrame(draw); };
        draw();
        return c.captureStream(30);
      };
    }, { png: desktopPng, s: seed('111111111', 'Estudio de Leo') });
    const host = await hostCtx.newPage();
    await host.goto(`http://127.0.0.1:${WEB_PORT}/`);

    // ---- Espectador de escritorio ----
    const vCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await vCtx.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, viewerSeed('222222222', 'Portátil de Ana'));
    const viewer = await vCtx.newPage();
    await viewer.goto(`http://127.0.0.1:${WEB_PORT}/`);
    const online = (p) => p.waitForFunction(() => window.__astrodeck?.signal.status === 'online', null, { timeout: 15000 });
    await Promise.all([online(host), online(viewer)]);
    await viewer.waitForTimeout(1600);

    let f = 0;
    const frame = async (p, n = 1) => { const b = await p.screenshot({ scale: 'css' }); for (let i = 0; i < n; i++) fs.writeFileSync(path.join(frames, `${String(f++).padStart(3, '0')}.png`), b); };

    await viewer.screenshot({ path: path.join(out, 'desktop-home.jpg') });
    await frame(viewer, 4);
    await viewer.click('#top-connect');
    for (const ch of '111111111') { await viewer.keyboard.type(ch); await frame(viewer); }
    await viewer.click('#top-go');
    await host.waitForSelector('[data-accept]');
    await host.waitForFunction(() => /[^·\s]/.test(document.querySelector('[data-code]')?.textContent || ''));
    await viewer.waitForTimeout(300);
    await frame(viewer, 3);
    await host.screenshot({ path: path.join(out, 'desktop-request.jpg') });
    await frame(host, 5);
    await host.click('[data-accept]');
    await viewer.waitForFunction(() => document.querySelector('#session video')?.videoWidth > 0, null, { timeout: 20000 });
    await viewer.waitForTimeout(1200);
    await viewer.mouse.move(720, 20);
    await viewer.waitForTimeout(300);
    await frame(viewer, 4);

    // Pizarra: un círculo y una flecha sobre la gráfica de ventas.
    await viewer.click('[data-act="draw"]');
    const circle = Array.from({ length: 34 }, (_, i) => [1050 + 190 * Math.cos((i / 32) * Math.PI * 2), 250 + 95 * Math.sin((i / 32) * Math.PI * 2)]);
    await viewer.mouse.move(...circle[0]); await viewer.mouse.down();
    for (const [i, pt] of circle.entries()) { await viewer.mouse.move(...pt, { steps: 2 }); if (i % 6 === 0) await frame(viewer); }
    await viewer.mouse.up();
    await viewer.mouse.move(760, 420); await viewer.mouse.down();
    await viewer.mouse.move(860, 330, { steps: 8 }); await viewer.mouse.move(835, 332, { steps: 2 }); await viewer.mouse.move(860, 330, { steps: 2 }); await viewer.mouse.move(855, 355, { steps: 2 });
    await viewer.mouse.up();
    await viewer.waitForTimeout(150);
    await viewer.mouse.move(720, 20);
    await viewer.waitForTimeout(200);
    await viewer.screenshot({ path: path.join(out, 'desktop-session.jpg') });
    await frame(viewer, 6);

    // Chat y archivos
    await viewer.evaluate(() => window.__astrodeck.viewer.chat('¡Hola Leo! Te marco en rosa la gráfica 👆'));
    await host.waitForFunction(() => window.__astrodeck.host.session?.chat.length > 0);
    await host.evaluate(() => window.__astrodeck.host.chat('Visto. ¿Me pasas el informe?'));
    await viewer.waitForTimeout(400);
    await viewer.evaluate(() => window.__astrodeck.viewer.chat('Te lo envío ahora mismo 🚀'));
    await viewer.waitForTimeout(300);
    await viewer.mouse.move(720, 20);
    await viewer.click('[data-act="chat"]');
    await viewer.waitForTimeout(500);
    await frame(viewer, 4);
    await viewer.screenshot({ path: path.join(out, 'desktop-chat.jpg') });
    await viewer.click('.drawer [data-tab="files"]');
    await viewer.evaluate(() => window.__astrodeck.viewer.sendFiles([new File([new Uint8Array(2.5 * 1024 * 1024)], 'Informe-trimestral.pdf'), new File([new Uint8Array(800 * 1024)], 'Fotos-viaje.zip')]));
    await viewer.waitForTimeout(1500);
    await viewer.mouse.move(720, 20);
    await frame(viewer, 4);
    await viewer.screenshot({ path: path.join(out, 'desktop-files.jpg') });
    await viewer.click('.drawer [data-close]');

    // Menú de calidad y estadísticas
    await viewer.mouse.move(720, 20);
    await viewer.click('[data-act="stats"]');
    await viewer.click('[data-act="quality"]');
    await viewer.waitForTimeout(1600);
    await frame(viewer, 4);
    await viewer.screenshot({ path: path.join(out, 'desktop-quality.jpg') });
    await viewer.keyboard.press('Escape');
    await viewer.mouse.click(5, 890);

    await host.waitForTimeout(300);
    await host.screenshot({ path: path.join(out, 'desktop-hosting.jpg') });
    await viewer.evaluate(() => window.__astrodeck.viewer.disconnect('user'));
    await host.waitForFunction(() => !window.__astrodeck.host.session);

    // Ajustes y libreta
    await viewer.waitForTimeout(500);
    await viewer.click('[data-nav="settings"]');
    await viewer.waitForTimeout(400);
    await viewer.screenshot({ path: path.join(out, 'desktop-settings.jpg') });
    await viewer.click('[data-nav="book"]');
    await viewer.waitForTimeout(400);
    await viewer.screenshot({ path: path.join(out, 'desktop-book.jpg') });

    // ---- Móvil ----
    const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
    await phoneCtx.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, viewerSeed('333333333', 'Móvil de Ana'));
    const phone = await phoneCtx.newPage();
    await phone.goto(`http://127.0.0.1:${WEB_PORT}/`);
    await online(phone);
    await phone.waitForTimeout(1600);
    await phone.screenshot({ path: path.join(out, 'phone-home.jpg') });
    await phone.evaluate(() => document.querySelector('#views').scrollTo(0, 620));
    await phone.waitForTimeout(300);
    await phone.screenshot({ path: path.join(out, 'phone-favorites.jpg') });
    await phone.evaluate(() => window.__astrodeck.connect('111111111'));
    await host.waitForSelector('[data-accept]');
    await phone.waitForTimeout(300);
    await phone.screenshot({ path: path.join(out, 'phone-waiting.jpg') });
    await host.click('[data-accept]');
    await phone.waitForFunction(() => document.querySelector('#session video')?.videoWidth > 0, null, { timeout: 20000 });
    await phone.waitForTimeout(1000);
    await phone.evaluate(() => window.__astrodeck.session._action('softkbd'));
    await phone.waitForTimeout(400);
    await phone.screenshot({ path: path.join(out, 'phone-session.jpg') });
    await phone.evaluate(() => window.__astrodeck.session._action('chat'));
    await phone.waitForTimeout(400);
    await phone.screenshot({ path: path.join(out, 'phone-chat.jpg') });
    await phone.evaluate(() => window.__astrodeck.viewer.disconnect('user'));
    await phone.waitForTimeout(400);
    await phone.evaluate(() => window.__astrodeck.navigate('settings'));
    await phone.waitForTimeout(400);
    await phone.screenshot({ path: path.join(out, 'phone-settings.jpg') });
    console.log('Capturas guardadas en docs/media ✔ · fotogramas:', f);
  } finally {
    await browser.close();
    server.kill();
    web.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
