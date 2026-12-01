// Capa de plataforma: Electron (escritorio), Capacitor (Android) o navegador.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
const native = globalThis.astrodeck; // expuesto por electron/preload.cjs
const cap = Capacitor;

export const isElectron = !!native?.isElectron;
export const isCapacitor = !!cap?.isNativePlatform?.();
export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export const kind = isElectron ? 'desktop' : isCapacitor ? 'mobile' : 'web';

/** ¿Puede este dispositivo compartir su pantalla? */
export const canHost = isElectron || (!isCapacitor && !!navigator.mediaDevices?.getDisplayMedia && !isTouch);
/** ¿Puede este dispositivo recibir control remoto real (ratón y teclado)? */
export const canBeControlled = isElectron && !!native?.inputAvailable;

export function osName() {
  if (isElectron) return native.os;
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac/i.test(ua)) return 'macOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Web';
}

export const platform = {
  native,

  async listScreens() {
    if (!isElectron) return [{ id: 'browser', name: 'Pantalla' }];
    return native.getScreens();
  },

  /** Devuelve un MediaStream con la pantalla elegida. */
  async captureScreen({ screenId, audio = false, fps = 60 } = {}) {
    if (isElectron) await native.selectScreen(screenId, audio);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: fps, max: 60 }, cursor: 'always' },
      audio,
    });
    const track = stream.getVideoTracks()[0];
    if (track && 'contentHint' in track) track.contentHint = 'detail';
    return stream;
  },

  input(msg) { if (isElectron) native.input(msg); },
  setControlScreen(screenId) { if (isElectron) native.setControlScreen(screenId); },

  async clipboardRead() {
    if (isElectron) return native.clipboardRead();
    try { return await navigator.clipboard.readText(); } catch { return null; }
  },
  async clipboardWrite(text) {
    if (isElectron) return native.clipboardWrite(text);
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  },

  overlay(msg) { if (isElectron) native.overlay(msg); },
  indicator(state) { if (isElectron) native.indicator(state); },
  onIndicatorStop(cb) { if (isElectron) native.onIndicatorStop(cb); },
  keepAwake(on) { if (isElectron) native.keepAwake(on); },
  attention() { if (isElectron) native.attention(); },

  notify(title, body) {
    if (isElectron) return native.notify(title, body);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification(title, { body, icon: './icon.svg' }); } catch { /* sin notificaciones */ }
    }
  },

  /** Guardar archivo recibido. Devuelve una ruta legible o null. */
  fileSink(name, size) {
    if (isElectron) return native.fileSink(name, size);
    const parts = [];
    return {
      write: async (chunk) => { parts.push(chunk); },
      close: async () => {
        const blob = new Blob(parts);
        if (isCapacitor) return saveOnAndroid(name, blob);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        return name;
      },
      abort: async () => { parts.length = 0; },
    };
  },

  async saveBlob(name, blob) {
    if (isElectron) return native.saveBuffer(name, await blob.arrayBuffer());
    if (isCapacitor) return saveOnAndroid(name, blob);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return name;
  },

  openDownloads() { if (isElectron) native.openDownloads(); },
  openExternal(url) { if (isElectron) native.openExternal(url); else window.open(url, '_blank', 'noopener'); },

  async systemPermissions() { return isElectron ? native.systemPermissions() : null; },
  requestPermission(which) { if (isElectron) native.requestPermission(which); },
  async getAutostart() { return isElectron ? native.getAutostart() : false; },
  setAutostart(on) { if (isElectron) native.setAutostart(on); },
  version() { return isElectron ? native.version : (globalThis.__APP_VERSION__ || '1.0.0'); },
};

async function saveOnAndroid(name, blob) {
  // En Android guardamos en Documentos/AstroDeck mediante el plugin de sistema de archivos si está disponible.
  const fs = Filesystem;
  if (!isCapacitor) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    return name;
  }
  const data = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.readAsDataURL(blob);
  });
  const path = `AstroDeck/${name}`;
  await fs.writeFile({ path, data, directory: Directory.Documents, recursive: true });
  return `Documentos/${path}`;
}
