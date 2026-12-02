// Prueba E2E de la imagen en directo:
//  · una pantalla 4K se envía reducida (lado largo ≤ 1920 en calidad Equilibrada) para que un móvil pueda mostrarla;
//  · si la captura del anfitrión sale en negro, los dos lados lo explican en vez de quedarse en negro sin más.
//   npm run build:web && node tests/e2e/video.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { root, assert, serveDist, seed } from './lib.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const SIGNAL_PORT = 9161;
const WEB_PORT = 4371;

/** Pantalla falsa del anfitrión: 4K con un reloj, o completamente negra. */
function fakeScreen(mode) {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas');
    c.width = 3840; c.height = 2160;
    const g = c.getContext('2d');
    const draw = () => {
      g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      if (window.__screenMode !== 'black') {
        g.fillStyle = '#6a00ff'; g.fillRect(200, 200, 3000, 1600);
        g.fillStyle = '#fff'; g.font = '300px sans-serif'; g.fillText(new Date().toLocaleTimeString(), 800, 1200);
      }
      requestAnimationFrame(draw);
    };
    window.__screenMode ??= mode;
    draw();
    return c.captureStream(30);
  };
}

async function main() {
  const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(SIGNAL_PORT), HOST: '127.0.0.1' }, stdio: 'inherit' });
  const web = await serveDist(WEB_PORT);
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  let failed = false;
  try {
    const hctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pctx = await browser.newContext({ ...devices['Pixel 7 landscape'] });
    const host = await hctx.newPage();
    const phone = await pctx.newPage();
    const errors = [];
    for (const [p, tag] of [[host, 'host'], [phone, 'phone']]) p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await host.addInitScript(fakeScreen, 'normal');
    await host.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('777777777', 'PC 4K', 'es', SIGNAL_PORT));
    await phone.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, { ...seed('888888888', 'Móvil', 'es', SIGNAL_PORT), quality: 'quality' });
    await host.goto(`http://localhost:${WEB_PORT}/`);
    await phone.goto(`http://127.0.0.1:${WEB_PORT}/`);
    const online = (p) => p.waitForFunction(() => window.__astrodeck?.signal.status === 'online', null, { timeout: 15000 });
    await Promise.all([online(host), online(phone)]);

    // 1) Pantalla 4K → el móvil la recibe reducida.
    await phone.evaluate(() => window.__astrodeck.connect('777777777'));
    await host.waitForSelector('[data-accept]', { timeout: 15000 });
    await host.click('[data-accept]');
    await phone.waitForFunction(() => { const v = document.querySelector('#session video'); return v && v.videoWidth > 0; }, null, { timeout: 20000 });
    await phone.waitForTimeout(3000);
    const w = await phone.evaluate(() => document.querySelector('#session video').videoWidth);
    assert(w > 0 && w <= 2400, `una pantalla 4K llega al móvil con como mucho los píxeles de su pantalla, incluso en Máxima nitidez (${w} px de ancho)`);
    await phone.waitForTimeout(6000);
    assert(await phone.evaluate(() => !document.querySelector('.video-help')), 'con imagen normal no aparece ningún aviso');
    await phone.evaluate(() => window.__astrodeck.viewer.disconnect('user'));
    await host.waitForFunction(() => !window.__astrodeck.host.session, null, { timeout: 8000 });

    // 2) La captura del anfitrión sale en negro.
    await host.evaluate(() => { window.__screenMode = 'black'; });
    await phone.evaluate(() => window.__astrodeck.connect('777777777'));
    await host.waitForSelector('[data-accept]', { timeout: 15000 });
    await host.click('[data-accept]');
    await phone.waitForFunction(() => window.__astrodeck.viewer.s?.state === 'live', null, { timeout: 20000 });
    await host.waitForFunction(() => window.__astrodeck.host.session?.captureBlack === true, null, { timeout: 15000 });
    assert(true, 'el anfitrión detecta que su captura sale en negro (tras reintentarla una vez)');
    await host.waitForSelector('.modal h3', { timeout: 5000 });
    assert(/negro/.test(await host.textContent('.modal')), 'el anfitrión ve un aviso explicando el problema');
    await phone.waitForSelector('.video-help', { timeout: 8000 });
    assert(/capturar su pantalla/.test(await phone.textContent('.video-help')), 'quien mira ve por qué no hay imagen en vez de una pantalla negra');
    if (process.env.SHOTS === '1') await phone.screenshot({ path: path.join(root, 'docs/media/.video-help.png') });
    await phone.evaluate(() => window.__astrodeck.viewer.disconnect('user'));

    assert(errors.length === 0, `sin errores de JavaScript ${errors.length ? JSON.stringify(errors) : ''}`);
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.kill();
    web.close();
  }
  if (failed) process.exit(1);
  console.log('\nPrueba de imagen superada ✔');
}

main();
