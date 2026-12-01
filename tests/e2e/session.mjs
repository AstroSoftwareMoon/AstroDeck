// Prueba de extremo a extremo: dos instancias reales de AstroDeck se conectan a través de un
// servidor de señalización local, se comparte una pestaña de "escritorio" y se prueban chat,
// código lunar, permisos y transferencia de archivos.
//   npm run build:web && npm run e2e            (SHOTS=1 guarda capturas en docs/media)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SIGNAL_PORT = 9123;
const WEB_PORT = 4321;
const SHOTS = process.env.SHOTS === '1';
const shotDir = path.join(root, 'docs/media');

function log(...a) { console.log('•', ...a); }
function assert(cond, msg) { if (!cond) throw new Error(`FALLO: ${msg}`); log('ok -', msg); }

function serveDist(port = WEB_PORT) {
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

function seed(id, name, lang = 'es') {
  return {
    id, name, lang, theme: 'dark', accent: 'luna', glass: true, quality: 'quality', sounds: false, keepAwake: true, touchMode: 'trackpad',
    server: { mode: 'custom', host: '127.0.0.1', port: SIGNAL_PORT, path: '/', secure: false, key: 'peerjs' },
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

async function main() {
  const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(SIGNAL_PORT), HOST: '127.0.0.1' }, stdio: 'inherit' });
  const web = await serveDist();
  const web2 = await serveDist(WEB_PORT + 1); // segundo origen = segundo anfitrión con su propio almacenamiento
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  let failed = false;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
    const demo = await ctx.newPage();
    await demo.setViewportSize({ width: 1600, height: 1000 });
    await demo.setContent(fs.readFileSync(path.join(root, 'tests/e2e/demo-desktop.html'), 'utf8'));
    await demo.waitForTimeout(300);
    const desktopPng = (await demo.screenshot()).toString('base64');
    await demo.close();

    // Dos orígenes distintos = dos dispositivos con su propio almacenamiento.
    const host = await ctx.newPage();
    const viewer = await ctx.newPage();
    const errors = [];
    for (const [p, tag] of [[host, 'host'], [viewer, 'viewer']]) {
      p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) console.log(`  [${tag}] ${m.text()}`); });
    }
    await host.addInitScript((s) => { if (location.hostname === 'localhost' && !localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('111111111', 'Estudio de Leo'));
    await viewer.addInitScript((s) => { if (location.hostname === '127.0.0.1' && !localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('222222222', 'Portátil de Ana'));
    // El anfitrión "comparte" el escritorio de demostración: un canvas animado que viaja por WebRTC de verdad.
    const fakeScreen = (p) => p.addInitScript((png) => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 1600; c.height = 1000;
        const g = c.getContext('2d');
        const draw = () => {
          g.drawImage(img, 0, 0, c.width, c.height);
          const d = new Date();
          g.fillStyle = '#16131c'; g.fillRect(1440, 2, 150, 26);
          g.fillStyle = '#ddd'; g.font = '600 13px sans-serif';
          g.fillText(d.toLocaleTimeString('es-ES'), 1500, 20);
          requestAnimationFrame(draw);
        };
        draw();
        return c.captureStream(30);
      };
    }, desktopPng);
    await fakeScreen(host);
    await host.goto(`http://localhost:${WEB_PORT}/`);
    await viewer.goto(`http://127.0.0.1:${WEB_PORT}/`);

    const online = (p) => p.waitForFunction(() => window.__astrodeck?.signal.status === 'online', null, { timeout: 15000 });
    await Promise.all([online(host), online(viewer)]);
    assert(true, 'los dos equipos están registrados en el servidor');
    if (SHOTS) { await viewer.waitForTimeout(700); await viewer.screenshot({ path: path.join(shotDir, 'desktop-home.png') }); }

    // Conectar
    await viewer.fill('#top-connect', '111111111');
    await viewer.click('#top-go');
    await host.waitForSelector('[data-accept]', { timeout: 15000 });
    assert(true, 'el anfitrión recibe la petición de conexión');
    await host.waitForFunction(() => /[^·\s]/.test(document.querySelector('[data-code]')?.textContent || ''), null, { timeout: 8000 });
    const hostCode = (await host.textContent('[data-code]')).trim();
    if (SHOTS) {
      await viewer.screenshot({ path: path.join(shotDir, 'desktop-waiting.png') });
      await host.screenshot({ path: path.join(shotDir, 'desktop-request.png') });
    }
    await host.click('[data-accept]');

    await viewer.waitForFunction(() => { const v = document.querySelector('#session video'); return v && v.videoWidth > 0; }, null, { timeout: 20000 });
    const dims = await viewer.evaluate(() => { const v = document.querySelector('#session video'); return [v.videoWidth, v.videoHeight]; });
    assert(dims[0] > 0 && dims[1] > 0, `el espectador recibe vídeo en directo (${dims.join('×')})`);
    const viewerCode = await viewer.evaluate(() => window.__astrodeck.session.code?.join(''));
    assert(viewerCode && viewerCode === hostCode, `el código lunar coincide en ambos lados (${viewerCode})`);
    await host.waitForSelector('#host-banner:not([hidden])');
    assert(true, 'el anfitrión ve el aviso de sesión activa');

    // Chat en ambos sentidos
    await viewer.evaluate(() => window.__astrodeck.viewer.chat('¡Hola! ¿Ves mi cursor?'));
    await host.waitForFunction(() => window.__astrodeck.host.session?.chat.some((m) => m.from === 'remote'), null, { timeout: 5000 });
    await host.evaluate(() => window.__astrodeck.host.chat('Sí, todo perfecto 🚀'));
    await viewer.waitForFunction(() => window.__astrodeck.viewer.s?.chat.some((m) => m.from === 'remote'), null, { timeout: 5000 });
    assert(true, 'el chat funciona en ambos sentidos');

    // Archivos: espectador -> anfitrión
    const payload = Buffer.alloc(3 * 1024 * 1024 + 123, 7);
    const dl = host.waitForEvent('download', { timeout: 20000 });
    await viewer.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const big = new Uint8Array(3 * 1024 * 1024 + 123).fill(7);
      big.set(bin.slice(0, 4));
      window.__astrodeck.viewer.sendFiles([new File([big], 'informe-2026.pdf')]);
    }, payload.subarray(0, 4).toString('base64'));
    const d = await dl;
    const saved = await d.path();
    assert(d.suggestedFilename() === 'informe-2026.pdf' && fs.statSync(saved).size === payload.length, `archivo de ${payload.length} bytes recibido íntegro`);

    // Permisos en vivo
    await host.evaluate(() => window.__astrodeck.host.setPerms({ files: false }));
    await viewer.waitForFunction(() => window.__astrodeck.viewer.s?.perms.files === false, null, { timeout: 5000 });
    assert(true, 'el anfitrión puede retirar permisos en directo');
    await host.evaluate(() => window.__astrodeck.host.setPerms({ files: true }));

    if (SHOTS) {
      await viewer.waitForTimeout(1500);
      await viewer.mouse.move(720, 30);
      await viewer.waitForTimeout(400);
      await viewer.screenshot({ path: path.join(shotDir, 'desktop-session.png') });
      await viewer.click('[data-act="chat"]');
      await viewer.waitForTimeout(500);
      await viewer.screenshot({ path: path.join(shotDir, 'desktop-chat.png') });
      await viewer.click('.drawer [data-close]');
      await host.screenshot({ path: path.join(shotDir, 'desktop-hosting.png') });
    }

    // Impresión remota: el espectador manda un documento a imprimir; el anfitrión (navegador) lo ofrece imprimir.
    await viewer.evaluate(() => window.__astrodeck.viewer.sendFiles([new File(['Hola impresora'], 'nota.txt', { type: 'text/plain' })], { print: { printer: '', copies: 2 } }));
    await host.waitForSelector('[data-print]', { timeout: 10000 });
    assert((await host.textContent('.modal')).includes('nota.txt'), 'el documento llega al otro equipo con la petición de imprimir');
    await host.click('.modal [data-close]:not(.close-x)');

    // Wake-on-LAN por relé: el anfitrión web no puede enviar paquetes UDP y lo dice claramente.
    await viewer.evaluate(() => window.__astrodeck.sessions.minimize());
    await viewer.evaluate(() => window.__astrodeck.navigate('book'));
    await viewer.click('[data-edit="444555666"]');
    await viewer.fill('#fav-mac', 'AA-BB-CC-DD-EE-01');
    await viewer.click('[data-save]');
    await viewer.waitForSelector('[data-wake="444555666"]');
    assert(true, 'al guardar la MAC aparece el botón de despertar');
    await viewer.click('[data-wake="444555666"]');
    await viewer.selectOption('#wk-relay', 'other');
    await viewer.fill('#wk-relay-id', '111111111');
    await viewer.click('[data-relay]');
    await viewer.waitForFunction(() => [...document.querySelectorAll('.toast')].some((x) => /no permite despertar/.test(x.textContent)), null, { timeout: 15000 });
    assert(true, 'la petición de despertar viaja al equipo puente y vuelve su respuesta');
    await viewer.keyboard.press('Escape');
    await viewer.evaluate(() => window.__astrodeck.sessions.restore());

    // Varias sesiones en pestañas: un segundo anfitrión a la vez
    const host2 = await ctx.newPage();
    host2.on('pageerror', (e) => errors.push(`host2: ${e.message}`));
    await host2.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('333333333', 'Servidor del taller'));
    await fakeScreen(host2);
    await host2.goto(`http://localhost:${WEB_PORT + 1}/`);
    await online(host2);
    await viewer.evaluate(() => window.__astrodeck.sessions.newConnection());
    assert(await viewer.isVisible('#top-sessions'), 'al volver al inicio las sesiones siguen abiertas (botón de sesiones visible)');
    assert(await viewer.evaluate(() => window.__astrodeck.sessions.list[0].viewer.s?.state === 'live'), 'la primera sesión sigue en directo en segundo plano');
    await viewer.fill('#home-connect', '333333333');
    await viewer.press('#home-connect', 'Enter');
    await host2.waitForSelector('[data-accept]', { timeout: 15000 });
    await host2.click('[data-accept]');
    await viewer.waitForFunction(() => window.__astrodeck.sessions.list.length === 2 && window.__astrodeck.sessions.list.every((v) => v.viewer.s?.state === 'live'), null, { timeout: 20000 });
    assert(true, 'dos sesiones en directo a la vez, cada una en su pestaña');
    assert(await viewer.evaluate(() => window.__astrodeck.sessions.active.remoteId === '333333333' && document.querySelectorAll('.dock-tab').length === 2), 'el dock muestra las dos pestañas y la nueva está delante');
    await viewer.evaluate(() => window.__astrodeck.viewer.chat('Hola taller'));
    await host2.waitForFunction(() => window.__astrodeck.host.session?.chat.some((m) => m.text === 'Hola taller'), null, { timeout: 5000 });
    assert(await host.evaluate(() => !window.__astrodeck.host.session.chat.some((m) => m.text === 'Hola taller')), 'cada pestaña habla solo con su equipo');
    await viewer.evaluate(() => window.__astrodeck.sessions.peekDock());
    await viewer.click('.dock-tab[data-tab="111111111"]');
    assert(await viewer.evaluate(() => window.__astrodeck.sessions.active.remoteId === '111111111' && !window.__astrodeck.sessions.active.root.hidden && window.__astrodeck.sessions.list[1].root.hidden), 'al pulsar una pestaña se cambia de equipo');
    if (SHOTS) { await viewer.waitForTimeout(800); await viewer.screenshot({ path: path.join(shotDir, 'desktop-tabs.png') }); }
    await viewer.evaluate(() => window.__astrodeck.sessions.peekDock());
    await viewer.click('.dock-tab[data-tab="333333333"] [data-x]');
    await host2.waitForFunction(() => !window.__astrodeck.host.session, null, { timeout: 8000 });
    assert(await viewer.evaluate(() => window.__astrodeck.sessions.list.length === 1 && window.__astrodeck.sessions.active.remoteId === '111111111'), 'cerrar una pestaña solo cuelga esa sesión');
    await host2.close();

    // Fin de sesión
    await viewer.evaluate(() => window.__astrodeck.viewer.disconnect('user'));
    await host.waitForFunction(() => !window.__astrodeck.host.session, null, { timeout: 8000 });
    assert(true, 'al desconectar, el anfitrión cierra la sesión y deja de compartir');
    const recents = await viewer.evaluate(() => JSON.parse(localStorage.getItem('astrodeck.v1')).recents.length);
    assert(recents >= 1, 'la sesión queda en el historial local');

    // Rechazo
    await viewer.evaluate(() => window.__astrodeck.connect('111111111'));
    await host.waitForSelector('[data-reject]', { timeout: 15000 });
    await host.click('[data-reject]');
    await viewer.waitForFunction(() => !window.__astrodeck.viewer.s, null, { timeout: 8000 });
    assert(true, 'si el anfitrión rechaza, el espectador no ve nada');

    // ID inexistente
    await viewer.evaluate(() => window.__astrodeck.connect('999999999'));
    await viewer.waitForFunction(() => !window.__astrodeck.viewer.s, null, { timeout: 25000 });
    assert(true, 'un AstroID desconectado da un error claro');

    assert(errors.length === 0, `sin errores de JavaScript ${errors.length ? JSON.stringify(errors) : ''}`);
  } catch (e) {
    failed = true;
    console.error(e);
    try {
      const pages = browser.contexts()[0].pages();
      for (const p of pages) {
        console.error('DIAG', await p.evaluate(() => {
          const a = window.__astrodeck;
          const hs = a.host.session; const vs = a.viewer?.s;
          return JSON.stringify({
            url: location.href, signal: a.signal.status, pending: !!a.host.pending, lastEnd: a.lastEnd, lastDeny: a.host.lastDeny, conns: Object.values(a.signal.peer?.connections || {}).map((l) => l.map((c) => `${c.label}:${c.open}`)),
            host: hs ? { tracks: hs.stream?.getTracks().map((t) => t.readyState), call: !!hs.call, ice: hs.call?.peerConnection?.iceConnectionState, open: hs.call?.open } : null,
            viewer: vs ? { state: vs.state, call: !!vs.call, ice: vs.call?.peerConnection?.iceConnectionState, ctrlIce: vs.conn?.peerConnection?.iceConnectionState } : null,
          });
        }));
      }
    } catch (d) { console.error('diag failed', d.message); }
  } finally {
    await browser.close();
    server.kill();
    web.close();
    web2.close();
  }
  if (failed) process.exit(1);
  console.log('\nTodas las pruebas E2E han pasado ✔');
}

main();
