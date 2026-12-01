// Preload de las ventanas auxiliares (pizarra y aviso de sesión).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('deckOverlay', {
  onInk: (cb) => ipcRenderer.on('ink', (_e, msg) => cb(msg)),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  stop: () => ipcRenderer.send('indicator-stop'),
});
