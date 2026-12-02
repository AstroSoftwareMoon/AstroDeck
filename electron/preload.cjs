// Puente seguro entre la interfaz y el sistema. Solo expone lo imprescindible.
const { contextBridge, ipcRenderer } = require('electron');

const info = ipcRenderer.sendSync('init');

contextBridge.exposeInMainWorld('astrodeck', {
  isElectron: true,
  os: info.os,
  platform: info.platform,
  version: info.version,
  inputAvailable: info.inputAvailable,

  getScreens: () => ipcRenderer.invoke('screens'),
  selectScreen: (id, audio) => ipcRenderer.invoke('select-screen', id, audio),
  input: (msg) => ipcRenderer.send('input', msg),
  setControlScreen: (id) => ipcRenderer.send('control-screen', id),

  clipboardRead: () => ipcRenderer.invoke('clip-read'),
  clipboardWrite: (text) => ipcRenderer.invoke('clip-write', text),

  overlay: (msg) => ipcRenderer.send('overlay', msg),
  indicator: (state) => ipcRenderer.send('indicator', state),
  onIndicatorStop: (cb) => ipcRenderer.on('indicator-stop', () => cb()),
  keepAwake: (on) => ipcRenderer.send('keep-awake', !!on),
  attention: () => ipcRenderer.send('attention'),
  notify: (title, body) => ipcRenderer.send('notify', title, body),

  fileSink: async (name) => {
    const id = await ipcRenderer.invoke('file-open', name);
    return {
      write: (buf) => ipcRenderer.invoke('file-write', id, buf),
      close: () => ipcRenderer.invoke('file-close', id),
      abort: () => ipcRenderer.invoke('file-abort', id),
    };
  },
  saveBuffer: (name, buf) => ipcRenderer.invoke('save-buffer', name, buf),
  openDownloads: () => ipcRenderer.send('open-downloads'),
  printers: () => ipcRenderer.invoke('printers'),
  printFile: (file, opts) => ipcRenderer.invoke('print-file', file, opts),
  netInfo: () => ipcRenderer.invoke('net-info'),
  wake: (mac, broadcasts) => ipcRenderer.invoke('wake', mac, broadcasts),
  openExternal: (url) => ipcRenderer.send('open-external', url),

  systemPermissions: () => ipcRenderer.invoke('system-permissions'),
  requestPermission: (which) => ipcRenderer.send('request-permission', which),
  getAutostart: () => ipcRenderer.invoke('autostart-get'),
  updateState: () => ipcRenderer.invoke('update-state'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateDownload: () => ipcRenderer.send('update-download'),
  updateInstall: () => ipcRenderer.send('update-install'),
  captureCompat: () => ipcRenderer.invoke('capture-compat-get'),
  setCaptureCompat: (on) => ipcRenderer.send('capture-compat-set', !!on),
  updateAuto: (on) => ipcRenderer.send('update-auto', !!on),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (_e, st) => cb(st)),
  setAutostart: (on) => ipcRenderer.send('autostart-set', !!on),
});

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('electron', `os-${info.platform}`);
});
