// Prueba E2E del modo anfitrión de Android con el código real de la app y un puente nativo simulado:
// el "servicio de captura" manda JPEG como lo haría Android, y el "servicio de accesibilidad" apunta los gestos.
//   npm run build:web && node tests/e2e/android.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { root, assert, serveDist, seed } from './lib.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const SIGNAL_PORT = 9133;
const WEB_PORT = 4341;

/** Se ejecuta dentro de la página del "móvil": hace creer a Capacitor que está en Android. */
function fakeAndroidBridge() {
  const methods = ['startCapture', 'frameAck', 'setCaptureOptions', 'stopCapture', 'controlStatus', 'openControlSettings', 'input', 'canInstallUpdates', 'openInstallSettings', 'installUpdate', 'removeListener'];
  const listeners = {};
  let cbSeq = 0;
  let timer = 0;
  let waiting = false;
  const log = (window.__native = { inputs: [], calls: [] });
  const phone = document.createElement('canvas');
  phone.width = 540; phone.height = 1170;
  const frame = () => {
    const g = phone.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 540, 1170);
    grd.addColorStop(0, '#2a0845'); grd.addColorStop(1, '#6441a5');
    g.fillStyle = grd; g.fillRect(0, 0, 540, 1170);
    g.fillStyle = '#fff'; g.font = '700 64px sans-serif'; g.fillText(new Date().toLocaleTimeString('es-ES').slice(0, 5), 170, 220);
    for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30},80%,60%)`; g.beginPath(); g.roundRect(60 + (i % 4) * 115, 420 + Math.floor(i / 4) * 140, 80, 80, 22); g.fill(); }
    return phone.toDataURL('image/jpeg', 0.7).split(',')[1];
  };
  const emit = (event, data) => (listeners[event] || []).forEach((cb) => cb(data));
  window.androidBridge = { postMessage() {} };
  window.Capacitor = {
    PluginHeaders: [
      { name: 'AstroNative', methods: [...methods.map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] },
      { name: 'App', methods: [...['removeListener', 'getInfo', 'minimizeApp', 'exitApp'].map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] },
    ],
    nativeCallback(plugin, method, options, cb) {
      const id = `cb${++cbSeq}`;
      if (method === 'addListener') (listeners[options.eventName] ||= []).push(cb);
      return id;
    },
    async nativePromise(plugin, method, options) {
      log.calls.push(method);
      switch (method) {
        case 'controlStatus': return { enabled: true, sharing: !!timer };
        case 'getInfo': return { name: 'AstroDeck', id: 'com.astrosoftwaremoon.astrodeck', build: '2', version: '1.1.0' };
        case 'startCapture':
          clearInterval(timer);
          timer = setInterval(() => { if (!waiting) { waiting = true; emit('frame', { data: frame(), width: 540, height: 1170 }); } }, 80);
          return {};
        case 'frameAck': waiting = false; return {};
        case 'stopCapture': clearInterval(timer); timer = 0; setTimeout(() => emit('captureStopped', { reason: 'stopped' }), 10); return {};
        case 'input': log.inputs.push(options); return {};
        default: return {};
      }
    },
  };
}

async function main() {
  const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(SIGNAL_PORT), HOST: '127.0.0.1' }, stdio: 'inherit' });
  const web = await serveDist(WEB_PORT);
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  let failed = false;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: process.env.SHOTS === '1' ? 2 : 1 });
    const phone = await ctx.newPage();
    const viewer = await ctx.newPage();
    const errors = [];
    for (const [p, tag] of [[phone, 'phone'], [viewer, 'viewer']]) p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await phone.addInitScript(fakeAndroidBridge);
    await phone.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('555555555', 'Móvil de Leo', 'es', SIGNAL_PORT));
    await viewer.addInitScript((s) => { if (!localStorage.getItem('astrodeck.v1')) localStorage.setItem('astrodeck.v1', JSON.stringify(s)); }, seed('666666666', 'PC de Ana', 'es', SIGNAL_PORT));
    await phone.goto(`http://localhost:${WEB_PORT}/`);
    await viewer.goto(`http://127.0.0.1:${WEB_PORT}/`);
    const online = (p) => p.waitForFunction(() => window.__astrodeck?.signal.status === 'online', null, { timeout: 15000 });
    await Promise.all([online(phone), online(viewer)]);
    assert(await phone.evaluate(() => window.Capacitor.getPlatform() === 'android'), 'la app cree estar en Android (puente nativo simulado)');

    await viewer.evaluate(() => window.__astrodeck.connect('555555555'));
    await phone.waitForSelector('[data-accept]', { timeout: 15000 });
    assert(await phone.isEnabled('[data-perm="control"]'), 'con el servicio de accesibilidad activo se puede conceder el control');
    await phone.click('[data-accept]');

    await viewer.waitForFunction(() => { const v = document.querySelector('#session video'); return v && v.videoWidth > 0; }, null, { timeout: 20000 });
    const dims = await viewer.evaluate(() => { const v = document.querySelector('#session video'); return [v.videoWidth, v.videoHeight]; });
    assert(dims[0] === 540 && dims[1] === 1170, `la pantalla del móvil llega como vídeo (${dims.join('×')})`);
    assert(await phone.evaluate(() => window.__native.calls.includes('startCapture')), 'se pide permiso de captura al sistema al aceptar');
    await phone.waitForFunction(() => window.__native.calls.filter((c) => c === 'frameAck').length > 5, null, { timeout: 5000 });
    const acks = await phone.evaluate(() => window.__native.calls.filter((c) => c === 'frameAck').length);
    assert(acks > 5, `cada imagen se confirma para no saturar el móvil (${acks})`);

    await viewer.waitForSelector('[data-act="a-back"]');
    if (process.env.SHOTS === '1') { await viewer.waitForTimeout(900); await viewer.screenshot({ path: path.join(root, 'docs/media/desktop-android.png') }); }
    assert(true, 'quien mira ve los botones Atrás, Inicio y Recientes de Android');
    await viewer.click('[data-act="a-back"]');
    await viewer.click('[data-act="a-recents"]');
    const box = await viewer.locator('#session video').boundingBox();
    await viewer.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await phone.waitForFunction(() => window.__native.inputs.some((m) => m.t === 'mu'), null, { timeout: 5000 });
    const inputs = await phone.evaluate(() => window.__native.inputs);
    assert(inputs.some((m) => m.t === 'combo' && m.keys[0] === 'android_back') && inputs.some((m) => m.t === 'combo' && m.keys[0] === 'android_recents'), 'Atrás y Recientes llegan al servicio de accesibilidad');
    const up = inputs.find((m) => m.t === 'mu');
    assert(Math.abs(up.x - 0.5) < 0.02 && Math.abs(up.y - 0.5) < 0.02, `un clic en el centro toca el centro del móvil (${up.x.toFixed(3)}, ${up.y.toFixed(3)})`);
    await viewer.evaluate(() => window.__astrodeck.viewer.input({ t: 'type', text: 'hola' }));
    await phone.waitForFunction(() => window.__native.inputs.some((m) => m.t === 'type' && m.text === 'hola'));
    assert(true, 'el texto escrito llega al móvil');

    await viewer.evaluate(() => window.__astrodeck.viewer.quality('speed'));
    await phone.waitForFunction(() => window.__native.calls.includes('setCaptureOptions'));
    assert(true, 'cambiar la calidad ajusta la captura del móvil');

    await viewer.evaluate(() => window.__astrodeck.viewer.disconnect('user'));
    await phone.waitForFunction(() => !window.__astrodeck.host.session && window.__native.calls.includes('stopCapture'), null, { timeout: 8000 });
    assert(true, 'al colgar se detiene la captura en el móvil');

    // Desde la notificación del móvil: el usuario detiene la captura y la sesión termina.
    await viewer.evaluate(() => window.__astrodeck.connect('555555555'));
    await phone.waitForSelector('[data-accept]', { timeout: 15000 });
    await phone.click('[data-accept]');
    await viewer.waitForFunction(() => window.__astrodeck.viewer.s?.state === 'live', null, { timeout: 20000 });
    await phone.evaluate(() => window.Capacitor.nativePromise('AstroNative', 'stopCapture', {}));
    await viewer.waitForFunction(() => !window.__astrodeck.viewer.s, null, { timeout: 8000 });
    assert(true, '«Detener» en la notificación de Android termina la sesión');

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
  console.log('\nPrueba de Android superada ✔');
}

main();
