// Punto de entrada de AstroDeck.
import { icon, logoSvg } from './icons.js';
import { t, setLang } from './i18n.js';
import { store, formatId, cleanId, isValidId, pickColor } from './store.js';
import { $, esc, h, toast, modal, initials, duration, chime } from './ui.js';
import { Signal } from './net.js';
import { HostController } from './host.js';
import { SessionManager } from './sessions.js';
import { NAV, renderHome, renderBook, renderRecent, renderTransfers, renderSettings, renderPrivacy, renderAbout, bindIdInput } from './views.js';
import { isElectron, isCapacitor, isAndroidApp, canBeControlled, refreshControl, platform } from './platform.js';
import { formatBytes } from './files.js';
import { sendToPrint, receivePrintJob } from './print.js';
import { updates, updateDialog } from './updates.js';
import { App as CapApp } from '@capacitor/app';

const VIEWS = { home: renderHome, book: renderBook, recent: renderRecent, transfers: renderTransfers, settings: renderSettings, privacy: renderPrivacy, about: renderAbout };
const PERM_ICONS = { control: 'mouse', clipboard: 'clipboard', files: 'folder', audio: 'volume', draw: 'pen' };

class App {
  constructor() {
    this.view = 'home';
    this.signal = new Signal();
    this.host = new HostController(this.signal);
    this.sessions = new SessionManager(this, this.signal);
    this.requestModal = null;
  }

  /** Pestaña visible (atajos para depurar y para las pruebas automáticas). */
  get session() { return this.sessions.active; }
  get viewer() { return this.sessions.active?.viewer ?? NO_VIEWER; }

  start() {
    const s = store.get();
    setLang(s.lang);
    this.applyTheme();
    document.querySelector('#splash .splash-logo').innerHTML = logoSvg();
    this.renderShell();
    this.signal.on('status', () => this.renderStatus());
    this.signal.on('error', (type) => { if (type === 'unavailable-id') console.warn('AstroID ocupado; reintentando'); });
    this.restartSignal();
    this._wireHost();
    window.addEventListener('hashchange', () => this._deepLink());
    setTimeout(() => this._deepLink(), 300);
    setTimeout(() => document.getElementById('splash').classList.add('out'), 650);
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => this.applyTheme());
    if (!isElectron && !isCapacitor && 'serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    if (isCapacitor) this._wireAndroid();
    updates.on('state', () => { this.renderUpdatePill(); if (this.view === 'settings' && !this.sessions.visible) this.render(false); });
    updates.start();
    window.__astrodeck = this; // útil para depurar y para las pruebas automáticas
  }

  _wireAndroid() {
    document.documentElement.classList.add('capacitor');
    const App = CapApp;
    // Enlaces astrodeck://connect/123456789
    App.addListener('appUrlOpen', ({ url }) => {
      const m = /(\d{9})/.exec(url || '');
      if (m) location.hash = `connect=${m[1]}`;
    });
    // Al volver a la app (p. ej. tras activar el control en Accesibilidad) se actualiza la interfaz.
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      const before = canBeControlled;
      refreshControl().then((now) => { if (now !== before && !this.sessions.visible) this.render(false); });
    });
    refreshControl().then((on) => { if (on) this.render(false); });
    // Botón atrás: cierra lo abierto antes de salir.
    App.addListener('backButton', () => {
      const back = document.querySelector('.modal-backdrop');
      if (back) { back.querySelector('[data-close]')?.click(); return; }
      if (this.sessions.visible) { this.sessions.minimize(); return; }
      if (this.view !== 'home') { this.navigate('home'); return; }
      App.minimizeApp();
    });
  }

  restartSignal() { const s = store.get(); this.signal.start(s.id, s); }

  applyTheme() {
    const s = store.get();
    const theme = s.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : s.theme;
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = s.accent;
    root.dataset.glass = s.glass ? 'on' : 'off';
    document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#f2f2f4' : '#000000';
  }

  // ---------- Estructura ----------
  renderShell() {
    const side = $('#sidebar');
    side.innerHTML = `
      <div class="brand"><div class="brand-logo">${logoSvg()}</div><div class="brand-name">Astro<span>Deck</span></div></div>
      ${NAV.map((n) => (n.sep ? '<div class="nav-sep"></div>' : `<button class="nav-item ${n.desk ? 'desk' : ''}" data-nav="${n.id}">${icon(n.icon, 22)}<span>${t(`nav.${n.id}`)}</span></button>`)).join('')}
      <div class="side-spacer"></div>
      <div class="status-pill" id="status-pill"></div>`;
    side.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => this.navigate(b.dataset.nav)));

    const top = $('#topbar');
    top.innerHTML = `
      ${icon('monitor', 22)}
      <input class="connect-input" id="top-connect" inputmode="numeric" autocomplete="off" placeholder="${t('top.placeholder')}" maxlength="11" />
      <div class="top-actions">
        <button class="btn btn-ghost upd-pill" id="top-update" hidden></button>
        <button class="btn btn-ghost sess-pill" id="top-sessions" hidden></button>
        <button class="btn btn-primary" id="top-go">${t('top.connect')} ${icon('arrowRight', 18)}</button>
      </div>`;
    const input = $('#top-connect');
    bindIdInput(input, () => this.connect(cleanId(input.value)));
    $('#top-go').addEventListener('click', () => this.connect(cleanId(input.value)));
    $('#top-sessions').addEventListener('click', () => this.sessions.restore());
    $('#top-update').addEventListener('click', () => updateDialog(this));
    this.renderUpdatePill();
    this.renderStatus();
    this.renderSessionsPill();
    this.render();
  }

  renderStatus() {
    const pill = $('#status-pill');
    if (!pill) return;
    const st = this.signal.status;
    pill.dataset.s = st;
    pill.innerHTML = `<span class="status-dot"></span><span>${t(`status.${st}`)}</span>${st === 'offline' ? `<button id="retry">${t('status.retry')}</button>` : ''}`;
    pill.querySelector('#retry')?.addEventListener('click', () => this.signal.retryNow());
  }

  /** Aviso de nueva versión en la barra superior. */
  renderUpdatePill() {
    const b = $('#top-update');
    if (!b) return;
    const st = updates.state;
    const show = (st.status === 'available' || st.status === 'ready' || st.status === 'downloading') && st.version;
    b.hidden = !show;
    if (show) b.innerHTML = `${icon('update', 18)} <span>${st.status === 'downloading' ? `${st.progress || 0}%` : st.status === 'ready' ? t('upd.restart') : `v${esc(st.version)}`}</span>`;
  }

  /** Botón "volver a mis sesiones" cuando están minimizadas. */
  renderSessionsPill() {
    const b = $('#top-sessions');
    if (!b) return;
    const n = this.sessions.count;
    const unread = this.sessions.list.reduce((a, v) => a + (v.unread || 0), 0);
    b.hidden = !n || this.sessions.visible;
    b.innerHTML = `<span class="live-dot"></span>${icon('layers', 18)} <span>${t(n === 1 ? 'tabs.one' : 'tabs.many', { n })}</span>${unread ? `<span class="badge-dot">${unread}</span>` : ''}`;
  }

  navigate(view) {
    this.view = VIEWS[view] ? view : 'home';
    this.render();
    $('#views').scrollTop = 0;
  }

  render(scroll = true) {
    const container = $('#views');
    const top = container.scrollTop;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === this.view));
    container.innerHTML = '';
    const el = VIEWS[this.view](this);
    container.append(el);
    el.querySelectorAll('[data-connect]').forEach((b) => b.addEventListener('click', () => this.connect(b.dataset.connect)));
    el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); this.navigate(b.dataset.nav); }));
    if (!scroll) container.scrollTop = top;
  }

  // ---------- Conectar a otro ----------
  connect(id) {
    if (!isValidId(id)) return toast(t('conn.invalidId'), 'err');
    if (id === store.get().id) return toast(t('conn.self'), 'err');
    if (this.signal.status !== 'online') return toast(t('conn.serverDown'), 'err');
    if (this.host.session) return toast(t('conn.busy'), 'err');
    if (this.sessions.find(id)) { this.sessions.focus(this.sessions.find(id)); return; }
    this.sessions.open(id);
  }

  _deepLink() {
    const m = location.hash.match(/connect=(\d{9})/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    const go = () => (this.signal.status === 'online' ? this.connect(m[1]) : setTimeout(go, 500));
    go();
  }

  // ---------- Peticiones entrantes ----------
  _wireHost() {
    const host = this.host;
    host.on('request', (req) => this._showRequest(req));
    host.on('request-code', (req) => {
      const el = this.requestModal?.el.querySelector('[data-code]');
      if (el && req.code) el.textContent = req.code.join('');
    });
    host.on('request-cancelled', () => { this.requestModal?.close('cancel'); this.requestModal = null; });
    host.on('session-start', (s) => { this.requestModal?.close('accepted'); this.requestModal = null; chime('in'); this._renderBanner(); toast(`${s.name} ${t('host.viewing')}`, 'ok'); });
    host.on('session-end', () => { chime('out'); this._renderBanner(); this.hostDrawer?.close(); toast(t('conn.closed')); if (this.view === 'recent') this.render(); });
    host.on('perms', () => this._renderBanner());
    host.on('chat', (m) => {
      if (m.from === 'remote') { chime('msg'); if (!this.hostChatOpen) { this.hostUnread = (this.hostUnread || 0) + 1; toast(`${host.session?.name}: ${m.text.slice(0, 80)}`, 'info', 4000); } }
      this._renderBanner();
      this.hostChatRefresh?.();
    });
    host.on('file', (item) => {
      if (item.state === 'done') {
        store.addTransfer({ name: item.name, size: item.size, dir: item.dir, at: Date.now(), path: item.path, peer: host.session?.remoteId });
        if (item.dir === 'in') toast(t('files.saved', { path: item.path || item.name }), 'ok');
      } else if (item.dir === 'in' && item.state === 'active' && !item._announced) { item._announced = true; toast(`${t('files.receiving')}: ${item.name} (${formatBytes(item.size)})`); }
    });
    host.on('print', (item) => receivePrintJob(item, host.session?.name || '', { auto: true }));
    host.on('error', (e) => { if (e === 'media') toast(t('conn.media'), 'err'); });
    host.on('capture-black', () => this._captureBlackHelp());
    if ('Notification' in window && !isElectron && Notification.permission === 'default') {
      document.addEventListener('click', () => Notification.requestPermission().catch(() => {}), { once: true });
    }
  }

  _showRequest(req) {
    chime('in');
    const perms = { ...store.get().defaultPerms };
    if (!canBeControlled) perms.control = false;
    const TIMEOUT = 40;
    const m = modal(`
      <div class="req-head">
        <div class="avatar" style="--c:${pickColor(req.remoteId)}">${initials(req.name)}</div>
        <div><div class="req-name">${esc(req.name)}</div><div class="req-id">${formatId(req.remoteId)}${req.device ? ` · ${esc(req.device)}` : ''}</div></div>
      </div>
      <p><b style="color:var(--text)">${esc(req.name)}</b> ${t('req.title')}. ${t('req.subtitle')}</p>
      <div class="code-box"><span class="moon-code" data-code>${req.code ? req.code.join('') : '· · · ·'}</span><span class="tiny">${t('req.codeHint')}</span></div>
      <div class="perm-list">
        ${Object.keys(PERM_ICONS).map((p) => `<label class="perm">${icon(PERM_ICONS[p], 20)}<span class="lbl">${t(`perm.${p}`)}</span>
          <span class="switch"><input type="checkbox" data-perm="${p}" ${perms[p] ? 'checked' : ''} ${p === 'control' && !canBeControlled ? 'disabled' : ''}/><span></span></span></label>`).join('')}
      </div>
      ${isAndroidApp && !canBeControlled ? `<div class="hint-row">${icon('hand', 18)}<span>${t('android.controlOffHint')}</span><button class="btn btn-ghost btn-sm" data-a11y>${t('android.enable')}</button></div>` : ''}
      <div class="countdown"><i></i></div>
      <div class="tiny" data-left style="margin-top:6px">${t('req.autoReject', { s: TIMEOUT })}</div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-reject>${icon('x', 18)} ${t('req.reject')}</button>
        <button class="btn btn-primary" data-accept autofocus>${icon('check', 18)} ${t('req.accept')}</button>
      </div>`, { dismissable: false, onClose: (v) => { clearInterval(tick); if (!v && this.host.pending === req) this.host.reject(req); } });
    m.el.querySelector('[data-a11y]')?.addEventListener('click', () => platform.openControlSettings());
    this.requestModal = m;
    const bar = m.el.querySelector('.countdown i');
    const started = Date.now();
    const tick = setInterval(() => {
      const left = Math.max(0, TIMEOUT - (Date.now() - started) / 1000);
      bar.style.transform = `scaleX(${left / TIMEOUT})`;
      m.el.querySelector('[data-left]').textContent = t('req.autoReject', { s: Math.ceil(left) });
      if (left <= 0) m.close();
    }, 200);
    m.el.querySelector('[data-reject]').addEventListener('click', () => m.close());
    m.el.querySelector('[data-accept]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const chosen = {};
      m.el.querySelectorAll('[data-perm]').forEach((c) => { chosen[c.dataset.perm] = c.checked; });
      await this.host.accept(req, chosen);
      m.close('accepted');
    });
  }

  /** La captura de pantalla de este equipo sale en negro: ofrecer el modo compatible (reinicia AstroDeck). */
  async _captureBlackHelp() {
    if (this.blackModal) return;
    const compat = await platform.captureCompat();
    const canFix = isElectron && !compat;
    this.blackModal = modal(`
      <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
      <h3>${icon('monitor', 22)} ${t('vhelp.hostTitle')}</h3>
      <p>${t(canFix ? 'vhelp.hostText' : 'vhelp.hostTextNoFix')}</p>
      <div class="modal-actions"><button class="btn btn-ghost" data-close>${t('common.close')}</button>${canFix ? `<button class="btn btn-primary" data-fix>${icon('refresh', 18)} ${t('vhelp.hostFix')}</button>` : ''}</div>`,
    { onClose: () => { this.blackModal = null; } });
    this.blackModal.el.querySelector('[data-fix]')?.addEventListener('click', () => {
      this.host.end?.('compat-restart');
      platform.setCaptureCompat(true);
    });
  }

  _renderBanner() {
    const el = $('#host-banner');
    const s = this.host.session;
    if (!s) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = `
      <span class="live-dot"></span>
      <div class="avatar" style="--c:${pickColor(s.remoteId)}">${initials(s.name)}</div>
      <div class="hb-main">
        <div class="hb-title">${t('host.active')} ${t('host.with')} ${esc(s.name)}</div>
        <div class="hb-sub">${formatId(s.remoteId)} · <span data-elapsed>${duration(Date.now() - s.startedAt)}</span> · ${s.perms.control ? t('host.controlling') : t('host.viewing')}${s.code ? ` · ${s.code.join('')}` : ''}</div>
      </div>
      <div class="row-actions">
        <button class="icon-btn" data-act="chat" title="${t('sess.chat')}" style="position:relative">${icon('chat', 20)}${this.hostUnread ? `<span class="badge-dot">${this.hostUnread}</span>` : ''}</button>
        <button class="icon-btn" data-act="file" title="${t('host.sendFile')}">${icon('upload', 20)}</button>
        <button class="icon-btn" data-act="print" title="${t('print.there', { name: esc(s.name) })}">${icon('printer', 20)}</button>
        <button class="icon-btn" data-act="perms" title="${t('host.permissions')}">${icon('shield', 20)}</button>
        <button class="btn btn-danger btn-sm" data-act="stop">${icon('power', 18)} ${t('host.stop')}</button>
      </div>`;
    el.querySelector('[data-act="stop"]').addEventListener('click', () => this.host.end('host-stop'));
    el.querySelector('[data-act="perms"]').addEventListener('click', () => this._hostPerms());
    el.querySelector('[data-act="chat"]').addEventListener('click', () => this._hostChat());
    el.querySelector('[data-act="print"]').addEventListener('click', (e) => {
      sendToPrint(e.currentTarget, document.body, this.host.session?.remotePrinters, (files, opts) => this.host.sendFiles(files, opts));
    });
    el.querySelector('[data-act="file"]').addEventListener('click', () => {
      const fi = h('<input type="file" multiple hidden />');
      fi.addEventListener('change', () => { if (fi.files.length) this.host.sendFiles([...fi.files]); });
      fi.click();
    });
    clearInterval(this.bannerTimer);
    this.bannerTimer = setInterval(() => {
      const e = el.querySelector('[data-elapsed]');
      if (!this.host.session) return clearInterval(this.bannerTimer);
      if (e) e.textContent = duration(Date.now() - this.host.session.startedAt);
    }, 1000);
  }

  _hostPerms() {
    const s = this.host.session;
    if (!s) return;
    const m = modal(`
      <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
      <h3>${t('host.permissions')}</h3><p>${esc(s.name)} · ${formatId(s.remoteId)}</p>
      <div class="perm-list">${Object.keys(PERM_ICONS).filter((p) => p !== 'audio').map((p) => `<label class="perm">${icon(PERM_ICONS[p], 20)}<span class="lbl">${t(`perm.${p}`)}</span>
        <span class="switch"><input type="checkbox" data-perm="${p}" ${s.perms[p] ? 'checked' : ''} ${p === 'control' && !canBeControlled ? 'disabled' : ''}/><span></span></span></label>`).join('')}</div>`);
    m.el.querySelectorAll('[data-perm]').forEach((c) => c.addEventListener('change', () => this.host.setPerms({ [c.dataset.perm]: c.checked })));
  }

  _hostChat() {
    const s = this.host.session;
    if (!s) return;
    this.hostUnread = 0;
    this.hostChatOpen = true;
    this._renderBanner();
    const m = modal(`
      <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
      <h3>${t('sess.chat')} · ${esc(s.name)}</h3>
      <div class="drawer-body" style="max-height:340px;min-height:200px;padding:6px 0" data-msgs></div>
      <div class="drawer-foot" style="padding:12px 0 0;border:0"><input class="field" placeholder="${t('sess.chatPlaceholder')}" autofocus /><button class="icon-btn">${icon('send', 20)}</button></div>`,
    { onClose: () => { this.hostChatOpen = false; this.hostChatRefresh = null; } });
    this.hostDrawer = m;
    const draw = () => {
      const box = m.el.querySelector('[data-msgs]');
      box.innerHTML = (this.host.session?.chat || []).map((x) => `<div class="msg ${x.from === 'me' ? 'me' : 'remote'}">${esc(x.text)}<time>${new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>`).join('');
      box.scrollTop = box.scrollHeight;
    };
    this.hostChatRefresh = draw;
    draw();
    const input = m.el.querySelector('input');
    const send = () => { this.host.chat(input.value); input.value = ''; };
    m.el.querySelector('.drawer-foot button').addEventListener('click', send);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }
}

const NO_VIEWER = { s: null, active: false, chat() {}, sendFiles() { return false; }, disconnect() {}, input() {} };

new App().start();
