// Proceso principal de AstroDeck para escritorio (Windows, macOS y Linux).
const {
  app, BrowserWindow, ipcMain, desktopCapturer, session, screen, clipboard, Notification, Tray, Menu,
  nativeImage, shell, powerSaveBlocker, systemPreferences, dialog,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const input = require('./input.cjs');
const wol = require('./wol.cjs');
const printing = require('./printing.cjs');
const updater = require('./updater.cjs');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ICON = path.join(__dirname, 'assets', 'icon.png');
const startHidden = process.argv.includes('--hidden');

let win = null;
let tray = null;
let overlay = null;
let indicator = null;
let quitting = false;
let pendingCapture = null;
let awakeId = null;
let pendingLink = null;
let toldAboutTray = false;

if (!app.requestSingleInstanceLock()) { app.quit(); }
// Wayland: captura de pantalla por PipeWire (a través del portal del sistema).
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
// Modo de captura compatible: en algunos PC (sobre todo portátiles con dos tarjetas gráficas) la captura
// de pantalla sale en negro. Sin aceleración por GPU y con el capturador clásico de Windows sí funciona.
const COMPAT_FLAG = path.join(app.getPath('userData'), 'capture-compat');
const captureCompat = fs.existsSync(COMPAT_FLAG);
if (captureCompat) {
  app.disableHardwareAcceleration();
  if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'AllowWgcScreenCapturer,AllowWgcWindowCapturer');
}

app.setAppUserModelId('com.astrosoftwaremoon.astrodeck');
if (process.defaultApp) app.setAsDefaultProtocolClient('astrodeck', process.execPath, [path.resolve(process.argv[1] || '.')]);
else app.setAsDefaultProtocolClient('astrodeck');

function osLabel() {
  return { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] || process.platform;
}

function downloadsDir() {
  const dir = path.join(app.getPath('downloads'), 'AstroDeck');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function uniquePath(name) {
  const dir = downloadsDir();
  const safe = String(name || 'archivo').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '_').slice(0, 180) || 'archivo';
  const ext = path.extname(safe); const base = safe.slice(0, safe.length - ext.length);
  let p = path.join(dir, safe); let i = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function handleLink(url) {
  const m = /astrodeck:\/\/(?:connect\/)?(\d{9})/.exec(String(url || ''));
  if (!m) return;
  if (!win || win.webContents.isLoading()) { pendingLink = m[1]; return; }
  win.webContents.executeJavaScript(`location.hash = 'connect=${m[1]}'`);
  showWindow();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    show: false,
    backgroundColor: '#000000',
    title: 'AstroDeck',
    icon: ICON,
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(DIST, 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.webContents.on('did-finish-load', () => { if (pendingLink) { handleLink(`astrodeck://${pendingLink}`); pendingLink = null; } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) e.preventDefault(); });
  // Cerrar la ventana no apaga AstroDeck: sigue en la bandeja para poder recibir conexiones.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!toldAboutTray && Notification.isSupported()) {
      toldAboutTray = true;
      new Notification({ title: 'AstroDeck sigue activo', body: 'Puedes recibir conexiones. Ciérralo del todo desde el icono de la bandeja.', icon: ICON }).show();
    }
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }) : img);
  tray.setToolTip('AstroDeck');
  const menu = Menu.buildFromTemplate([
    { label: 'Abrir AstroDeck', click: showWindow },
    { type: 'separator' },
    { label: 'Salir', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', showWindow);
}

// ---------- Captura de pantalla ----------
async function listScreens() {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 320, height: 200 } });
  const displays = screen.getAllDisplays();
  return sources.map((s, i) => {
    const d = displays.find((x) => String(x.id) === String(s.display_id));
    const label = d ? `${s.name || `Pantalla ${i + 1}`} · ${d.size.width}×${d.size.height}` : (s.name || `Pantalla ${i + 1}`);
    return { id: s.id, displayId: s.display_id, name: label, thumb: s.thumbnail.toDataURL() };
  });
}

function setupCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      const want = pendingCapture?.screenId;
      const source = sources.find((s) => s.id === want) || sources[0];
      const audio = pendingCapture?.audio && process.platform === 'win32' ? 'loopback' : undefined;
      pendingCapture = null;
      callback(audio ? { video: source, audio } : { video: source });
    } catch (e) {
      console.error(e);
      callback({});
    }
  }, { useSystemPicker: false });

  const allowed = new Set(['media', 'display-capture', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));
}

// ---------- Pizarra y aviso de sesión ----------
function ensureOverlay() {
  const d = input.currentDisplay();
  if (overlay && !overlay.isDestroyed()) { overlay.setBounds(d.bounds); return overlay; }
  overlay = new BrowserWindow({
    ...d.bounds, transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true,
    hasShadow: false, alwaysOnTop: true, fullscreenable: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'overlay-preload.cjs'), contextIsolation: true, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true);
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadFile(path.join(__dirname, 'overlay.html'));
  overlay.once('ready-to-show', () => overlay.showInactive());
  return overlay;
}

function showIndicator(state) {
  if (!state) {
    if (indicator && !indicator.isDestroyed()) indicator.close();
    indicator = null;
    if (overlay && !overlay.isDestroyed()) overlay.close();
    overlay = null;
    return;
  }
  const d = input.currentDisplay();
  const w = 460; const h = 64;
  const bounds = { x: Math.round(d.workArea.x + (d.workArea.width - w) / 2), y: d.workArea.y + 10, width: w, height: h };
  if (!indicator || indicator.isDestroyed()) {
    indicator = new BrowserWindow({
      ...bounds, transparent: true, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: true,
      hasShadow: false, fullscreenable: false, show: false, minimizable: false, maximizable: false,
      webPreferences: { preload: path.join(__dirname, 'overlay-preload.cjs'), contextIsolation: true, sandbox: true },
    });
    indicator.setAlwaysOnTop(true, 'screen-saver');
    indicator.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    indicator.loadFile(path.join(__dirname, 'indicator.html'));
    indicator.once('ready-to-show', () => indicator.showInactive());
    indicator.webContents.once('did-finish-load', () => indicator.webContents.send('state', state));
  } else {
    indicator.setBounds(bounds);
    indicator.webContents.send('state', state);
  }
}

// ---------- IPC ----------
const sinks = new Map();
let sinkSeq = 0;

function wireIpc() {
  ipcMain.on('init', (e) => {
    e.returnValue = { os: osLabel(), version: app.getVersion(), inputAvailable: input.available, inputBackend: input.backend, platform: process.platform, hostname: os.hostname() };
  });
  ipcMain.handle('screens', () => listScreens());
  ipcMain.handle('select-screen', (_e, screenId, audio) => { pendingCapture = { screenId, audio: !!audio }; return true; });
  ipcMain.on('input', (_e, msg) => input.handle(msg));
  ipcMain.on('control-screen', async (_e, screenId) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const s = sources.find((x) => x.id === screenId) || sources[0];
    input.setDisplay(s?.display_id);
    if (overlay && !overlay.isDestroyed()) overlay.setBounds(input.currentDisplay().bounds);
  });
  ipcMain.handle('clip-read', () => clipboard.readText());
  ipcMain.handle('clip-write', (_e, text) => { clipboard.writeText(String(text ?? '')); return true; });
  ipcMain.on('overlay', (_e, msg) => {
    if (msg?.clear && (!overlay || overlay.isDestroyed())) return;
    const o = ensureOverlay();
    const send = () => o.webContents.send('ink', msg);
    if (o.webContents.isLoading()) o.webContents.once('did-finish-load', send); else send();
  });
  ipcMain.on('indicator', (_e, state) => {
    showIndicator(state);
    if (!state) input.releaseAll();
    input.prepare(!!state?.control).catch(() => {});
  });
  ipcMain.on('indicator-stop', () => { win?.webContents.send('indicator-stop'); });
  ipcMain.on('keep-awake', (_e, on) => {
    if (on && awakeId == null) awakeId = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  });
  ipcMain.on('attention', () => {
    if (!win) return;
    if (!win.isVisible() || win.isMinimized()) showWindow();
    win.flashFrame(true);
    if (process.platform === 'darwin') app.dock?.bounce('critical');
  });
  ipcMain.on('notify', (_e, title, body) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: String(title), body: String(body || ''), icon: ICON });
    n.on('click', showWindow);
    n.show();
  });
  ipcMain.handle('file-open', (_e, name) => {
    const p = uniquePath(name);
    const id = ++sinkSeq;
    sinks.set(id, { path: p, stream: fs.createWriteStream(p) });
    return id;
  });
  ipcMain.handle('file-write', (_e, id, buf) => new Promise((res, rej) => {
    const s = sinks.get(id);
    if (!s) return rej(new Error('sink'));
    s.stream.write(Buffer.from(buf), (err) => (err ? rej(err) : res(true)));
  }));
  ipcMain.handle('file-close', (_e, id) => new Promise((res) => {
    const s = sinks.get(id);
    if (!s) return res(null);
    sinks.delete(id);
    s.stream.end(() => res(s.path));
  }));
  ipcMain.handle('file-abort', (_e, id) => {
    const s = sinks.get(id);
    if (!s) return;
    sinks.delete(id);
    s.stream.destroy();
    fs.rm(s.path, { force: true }, () => {});
  });
  ipcMain.handle('save-buffer', async (_e, name, buf) => {
    const p = uniquePath(name);
    await fs.promises.writeFile(p, Buffer.from(buf));
    return p;
  });
  ipcMain.on('open-downloads', () => shell.openPath(downloadsDir()));
  // Impresión remota: solo archivos recibidos (dentro de Descargas/AstroDeck).
  ipcMain.handle('printers', () => (win ? printing.listPrinters(win.webContents) : []));
  ipcMain.handle('print-file', async (_e, file, opts) => {
    const real = path.resolve(String(file || ''));
    if (!real.startsWith(downloadsDir() + path.sep)) throw new Error('ruta no permitida');
    await printing.printFile(real, { printer: String(opts?.printer || ''), copies: opts?.copies });
    return true;
  });
  // Wake-on-LAN
  ipcMain.handle('net-info', () => wol.localNetwork());
  ipcMain.handle('wake', (_e, mac, broadcasts) => wol.wake(mac, Array.isArray(broadcasts) ? broadcasts.slice(0, 8) : []));
  ipcMain.on('open-external', (_e, url) => { if (/^https:\/\//.test(String(url))) shell.openExternal(String(url)); });
  ipcMain.handle('system-permissions', () => {
    if (process.platform !== 'darwin') return { platform: process.platform };
    return { platform: 'darwin', screen: systemPreferences.getMediaAccessStatus('screen'), accessibility: systemPreferences.isTrustedAccessibilityClient(false) };
  });
  ipcMain.on('request-permission', (_e, which) => {
    if (process.platform !== 'darwin') return;
    if (which === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
    else shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  });
  // Actualizaciones
  ipcMain.handle('update-state', () => updater.getState());
  ipcMain.handle('update-check', () => updater.check());
  ipcMain.on('update-download', () => updater.download());
  ipcMain.on('update-install', () => updater.install(() => { quitting = true; input.releaseAll(); }));
  ipcMain.on('update-auto', (_e, on) => updater.setAuto(on));
  ipcMain.handle('capture-compat-get', () => captureCompat);
  ipcMain.on('capture-compat-set', (_e, on) => {
    try { if (on) fs.writeFileSync(COMPAT_FLAG, '1'); else fs.rmSync(COMPAT_FLAG, { force: true }); } catch { /* sin permiso de escritura */ }
    quitting = true;
    input.releaseAll();
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle('autostart-get', () => app.getLoginItemSettings().openAtLogin);
  ipcMain.on('autostart-set', (_e, on) => app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true, args: ['--hidden'] }));
}

app.on('second-instance', (_e, argv) => {
  const link = argv.find((a) => a.startsWith('astrodeck://'));
  if (link) handleLink(link); else showWindow();
});
app.on('open-url', (e, url) => { e.preventDefault(); handleLink(url); });

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(path.join(__dirname, 'assets', 'icon.png'));
  await Promise.race([input.init(), new Promise((r) => setTimeout(r, 2500))]);
  setupCapture();
  wireIpc();
  createWindow();
  createTray();
  updater.init({ onState: (st) => { if (win && !win.isDestroyed()) win.webContents.send('update-state', st); } });
  const link = process.argv.find((a) => a.startsWith('astrodeck://'));
  if (link) handleLink(link);
});

app.on('activate', showWindow);
app.on('before-quit', () => { quitting = true; input.releaseAll(); });
app.on('window-all-closed', (e) => { if (!quitting) e.preventDefault?.(); });

process.on('uncaughtException', (err) => {
  console.error(err);
  if (app.isReady()) dialog.showErrorBox('AstroDeck', String(err?.stack || err));
});
