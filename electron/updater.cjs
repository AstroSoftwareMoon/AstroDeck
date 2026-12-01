// Actualizaciones de escritorio desde las Releases de GitHub.
//  · Windows (instalador), Linux AppImage y .deb: se descargan e instalan solas (al reiniciar AstroDeck).
//  · macOS (app sin firma de Apple) y Windows portable: avisamos de la nueva versión y abrimos la descarga.
const { app, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const RELEASES = 'https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest';
const CHECK_EVERY = 6 * 60 * 60 * 1000;

let updater = null;
let send = () => {};
let state = { status: 'idle', current: app.getVersion(), version: null, progress: 0, error: null, mode: 'notify', notes: '' };
let timer = null;

function installMode() {
  if (!app.isPackaged) return 'dev';
  if (process.platform === 'darwin') return 'notify';
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_DIR ? 'notify' : 'auto';
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) return 'auto';
    if (fs.existsSync(path.join(process.resourcesPath, 'package-type'))) return 'auto'; // .deb
    return 'notify';
  }
  return 'notify';
}

function set(patch) {
  state = { ...state, ...patch };
  send(state);
}

function notesText(info) {
  const n = info?.releaseNotes;
  if (!n) return '';
  const raw = Array.isArray(n) ? n.map((x) => x.note || '').join('\n') : String(n);
  return raw.replace(/<[^>]+>/g, '').slice(0, 1200);
}

function init({ onState, autoDownload = true }) {
  send = onState || send;
  state.mode = installMode();
  if (state.mode === 'dev') { set({ status: 'dev' }); return; }
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (e) {
    set({ status: 'error', error: `electron-updater: ${e.message}` });
    return;
  }
  updater.autoDownload = state.mode === 'auto' && autoDownload;
  updater.autoInstallOnAppQuit = state.mode === 'auto';
  updater.allowPrerelease = false;
  updater.logger = null;
  updater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  updater.on('update-not-available', () => set({ status: 'latest', version: null }));
  updater.on('update-available', (info) => set({ status: state.mode === 'auto' && updater.autoDownload ? 'downloading' : 'available', version: info.version, notes: notesText(info), progress: 0 }));
  updater.on('download-progress', (p) => set({ status: 'downloading', progress: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version, progress: 100 }));
  updater.on('error', (err) => set({ status: 'error', error: String(err?.message || err).split('\n')[0].slice(0, 200) }));
  setTimeout(check, 15000);
  timer = setInterval(check, CHECK_EVERY);
}

function check() {
  if (!updater) return Promise.resolve(state);
  if (state.status === 'downloading' || state.status === 'ready') return Promise.resolve(state);
  return updater.checkForUpdates().then(() => state).catch((e) => { set({ status: 'error', error: String(e?.message || e).slice(0, 200) }); return state; });
}

/** Descarga (modo automático) o abre la página de descarga (modo aviso). */
function download() {
  if (state.mode !== 'auto' || !updater) { shell.openExternal(RELEASES); return; }
  set({ status: 'downloading', progress: 0 });
  updater.downloadUpdate().catch((e) => set({ status: 'error', error: String(e?.message || e).slice(0, 200) }));
}

/** Reinicia AstroDeck con la versión nueva. */
function install(beforeQuit) {
  if (state.status !== 'ready' || !updater) return false;
  beforeQuit?.();
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
}

function setAuto(on) { if (updater && state.mode === 'auto') updater.autoDownload = !!on; }
function getState() { return state; }
function dispose() { clearInterval(timer); }

module.exports = { init, check, download, install, setAuto, getState, dispose, installMode };
