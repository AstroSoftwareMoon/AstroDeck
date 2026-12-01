// Actualizaciones de AstroDeck en todas las plataformas.
//  · Escritorio: el proceso principal (electron-updater) descarga e instala; aquí solo se muestra y se decide.
//  · Android: se consulta la última Release de GitHub y se descarga el APK; el sistema pide confirmar la instalación.
//  · Web: si hay una versión publicada más nueva, basta con recargar.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { store } from './store.js';
import { esc, toast, modal } from './ui.js';
import { Emitter } from './net.js';
import { platform, isElectron, isAndroidApp, AstroNative } from './platform.js';
import { newer } from './semver.js';

export { newer };

const API_LATEST = 'https://api.github.com/repos/AstroSoftwareMoon/AstroDeck/releases/latest';
const CHECK_EVERY = 6 * 60 * 60 * 1000;

class Updates extends Emitter {
  constructor() {
    super();
    this.state = { status: 'idle', current: platform.version(), version: null, progress: 0, error: null, notes: '', mode: isElectron ? 'auto' : isAndroidApp ? 'apk' : 'web' };
    this.apkUrl = null;
    this.announced = null;
  }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.state);
    const st = this.state;
    if ((st.status === 'available' || st.status === 'ready') && st.version && this.announced !== `${st.status}${st.version}`) {
      this.announced = `${st.status}${st.version}`;
      toast(st.status === 'ready' ? t('upd.readyToast', { v: st.version }) : t('upd.availableToast', { v: st.version }), 'ok', 6000);
    }
  }

  start() {
    if (isElectron) {
      platform.native.onUpdateState((st) => this._set(st));
      platform.native.updateState().then((st) => this._set(st)).catch(() => {});
      platform.native.updateAuto(store.get().autoUpdate);
      return;
    }
    if (isAndroidApp) {
      setTimeout(() => this.check(), 8000);
      setInterval(() => this.check(), CHECK_EVERY);
      AstroNative.addListener('updateProgress', ({ done, total }) => {
        if (total > 0) this._set({ status: 'downloading', progress: Math.round((done / total) * 100) });
      });
      return;
    }
    if (location.protocol === 'https:') {
      setTimeout(() => this.check(), 20000);
      setInterval(() => this.check(), 30 * 60 * 1000);
    }
  }

  async check() {
    if (isElectron) { this._set(await platform.native.updateCheck()); return this.state; }
    this._set({ status: 'checking', error: null });
    try {
      if (isAndroidApp) {
        const r = await fetch(API_LATEST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
        if (!r.ok) throw new Error(`GitHub ${r.status}`);
        const rel = await r.json();
        const version = String(rel.tag_name || '').replace(/^v/, '');
        const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name));
        this.apkUrl = apk?.browser_download_url || null;
        if (newer(version, this.state.current) && this.apkUrl) this._set({ status: 'available', version, notes: String(rel.body || '').slice(0, 1200) });
        else this._set({ status: 'latest', version: null });
      } else {
        const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const { version } = await r.json();
        if (newer(version, this.state.current)) this._set({ status: 'available', version });
        else this._set({ status: 'latest', version: null });
      }
    } catch (e) {
      this._set({ status: 'error', error: String(e.message || e).slice(0, 160) });
    }
    return this.state;
  }

  /** Acción principal según el estado: descargar, instalar o recargar. */
  async act(app) {
    const st = this.state;
    if (isElectron) {
      if (st.status === 'ready') {
        if (app?.host.session && !(await confirmRestart())) return;
        platform.native.updateInstall();
      } else platform.native.updateDownload();
      return;
    }
    if (isAndroidApp) {
      if (!this.apkUrl) return;
      const { allowed } = await AstroNative.canInstallUpdates().catch(() => ({ allowed: true }));
      if (!allowed) { this._askInstallPermission(); return; }
      this._set({ status: 'downloading', progress: 0 });
      try {
        await AstroNative.installUpdate({ url: this.apkUrl });
        this._set({ status: 'available', progress: 100 });
      } catch (e) {
        this._set({ status: 'error', error: String(e.message || e).slice(0, 160) });
        toast(t('upd.failed'), 'err', 5000);
      }
      return;
    }
    location.reload();
  }

  _askInstallPermission() {
    const m = modal(`
      <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
      <h3>${icon('update', 22)} ${t('upd.permTitle')}</h3>
      <p>${t('upd.permText')}</p>
      <div class="modal-actions"><button class="btn btn-ghost" data-close>${t('common.cancel')}</button><button class="btn btn-primary" data-go>${t('android.enable')}</button></div>`);
    m.el.querySelector('[data-go]').addEventListener('click', () => { AstroNative.openInstallSettings(); m.close(); });
  }

  setAuto(on) {
    store.set({ autoUpdate: !!on });
    if (isElectron) platform.native.updateAuto(!!on);
  }

  /** Texto de estado para Ajustes. */
  label() {
    const st = this.state;
    switch (st.status) {
      case 'checking': return t('upd.checking');
      case 'latest': return t('upd.latest');
      case 'available': return t('upd.available', { v: st.version });
      case 'downloading': return t('upd.downloading', { p: st.progress || 0 });
      case 'ready': return t('upd.ready', { v: st.version });
      case 'error': return `${t('upd.error')}${st.error ? ` · ${st.error}` : ''}`;
      case 'dev': return t('upd.dev');
      default: return t('upd.idle');
    }
  }

  /** Texto del botón principal (o null si no hay nada que hacer). */
  actionLabel() {
    const st = this.state;
    if (st.status === 'ready') return t('upd.restart');
    if (st.status !== 'available') return null;
    if (isElectron) return st.mode === 'auto' ? t('upd.download') : t('upd.openDownload');
    if (isAndroidApp) return t('upd.install');
    return t('upd.reload');
  }
}

function confirmRestart() {
  return new Promise((resolve) => {
    const m = modal(`<h3>${t('upd.restart')}</h3><p>${t('upd.restartBusy')}</p>
      <div class="modal-actions"><button class="btn btn-ghost" data-close>${t('common.cancel')}</button><button class="btn btn-primary" data-ok>${t('upd.restart')}</button></div>`, { onClose: (v) => resolve(!!v) });
    m.el.querySelector('[data-ok]').addEventListener('click', () => m.close(true));
  });
}

export const updates = new Updates();

/** Ventana con la novedad y el botón para actualizar. */
export function updateDialog(app) {
  const st = updates.state;
  const action = updates.actionLabel();
  const m = modal(`
    <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
    <h3>${icon('update', 22)} ${st.version ? t('upd.title', { v: esc(st.version) }) : t('settings.updates')}</h3>
    <p>${esc(updates.label())} · ${t('upd.current', { v: esc(st.current) })}</p>
    ${st.notes ? `<pre class="upd-notes">${esc(st.notes)}</pre>` : ''}
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>${t('upd.later')}</button>
      ${action ? `<button class="btn btn-primary" data-act>${icon('download', 18)} ${action}</button>` : ''}
    </div>`);
  m.el.querySelector('[data-act]')?.addEventListener('click', () => { m.close(); updates.act(app); });
}
