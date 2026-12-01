// Varias sesiones a la vez, cada una en su pestaña. El "dock" inferior permite cambiar entre ellas,
// volver al inicio sin colgar y abrir una conexión nueva.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { formatId, pickColor } from './store.js';
import { esc, h, toast, initials } from './ui.js';
import { astroIdOf } from './net.js';
import { ViewerController } from './viewer.js';
import { SessionView } from './session.js';

export const MAX_SESSIONS = 6;

export class SessionManager {
  constructor(app, signal) {
    this.app = app;
    this.signal = signal;
    this.root = document.getElementById('session');
    this.list = [];
    this.active = null;
    this.dock = h('<nav class="sess-dock glass" aria-label="sesiones"></nav>');
    this.root.append(this.dock);
    this.dockTimer = 0;

    // La pantalla remota llega como llamada entrante: se la damos a la pestaña que la espera.
    signal.on('call', (call) => {
      const id = astroIdOf(call.peer);
      const view = this.list.find((v) => v.viewer.s?.remoteId === id && !v.viewer.s.call);
      if (view) view.viewer._onCall(call);
      else { try { call.close(); } catch { /* */ } }
    });
    signal.on('error', (type, err) => { for (const v of this.list) v.viewer.onSignalError(type, err); });
  }

  get count() { return this.list.length; }
  get visible() { return !this.root.hidden; }
  find(remoteId) { return this.list.find((v) => v.remoteId === remoteId); }

  open(remoteId) {
    const existing = this.find(remoteId);
    if (existing) { this.focus(existing); return existing; }
    if (this.list.length >= MAX_SESSIONS) { toast(t('tabs.max', { n: MAX_SESSIONS }), 'err'); return null; }
    const pane = h('<div class="sess-pane"></div>');
    this.root.insertBefore(pane, this.dock);
    const view = new SessionView(this.app, new ViewerController(this.signal), this, pane);
    this.list.push(view);
    this.focus(view);
    view.open(remoteId);
    return view;
  }

  focus(view) {
    if (!view) return;
    const prev = this.active;
    if (prev && prev !== view) prev.onBlurTab();
    this.active = view;
    for (const v of this.list) v.root.hidden = v !== view;
    this.root.hidden = false;
    document.documentElement.classList.add('in-session');
    view.onFocusTab();
    this.renderDock();
    this.peekDock();
    this.app.renderSessionsPill();
  }

  /** Vuelve al inicio sin cortar ninguna sesión. */
  minimize() {
    this.active?.onBlurTab();
    this.root.hidden = true;
    document.documentElement.classList.remove('in-session');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.app.renderSessionsPill();
    this.app.render();
  }

  restore() { if (this.list.length) this.focus(this.active || this.list[this.list.length - 1]); }

  newConnection() {
    this.minimize();
    this.app.navigate('home');
    setTimeout(() => document.getElementById('home-connect')?.focus(), 60);
  }

  /** La pestaña ha terminado del todo. */
  remove(view) {
    const i = this.list.indexOf(view);
    if (i < 0) return;
    this.list.splice(i, 1);
    view.root.remove();
    if (this.active === view) {
      this.active = null;
      const next = this.list[Math.min(i, this.list.length - 1)];
      if (next && this.visible) this.focus(next);
      else if (!next) {
        this.root.hidden = true;
        document.documentElement.classList.remove('in-session');
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } else this.active = next;
    }
    this.renderDock();
    this.app.renderSessionsPill();
    this.app.render();
  }

  disconnectAll() { for (const v of [...this.list]) v.viewer.disconnect('user'); }

  /** Avisa de cambios en una pestaña (estado, mensajes sin leer…). */
  changed() { this.renderDock(); this.app.renderSessionsPill(); }

  renderDock() {
    const tab = (v) => {
      const s = v.viewer.s;
      const name = s?.remoteName && s.remoteName !== s.remoteId ? s.remoteName : formatId(v.remoteId);
      const state = s?.state === 'live' ? 'live' : s ? 'wait' : 'off';
      return `<div class="dock-tab ${v === this.active ? 'on' : ''}" data-tab="${esc(v.remoteId)}" role="tab" tabindex="0" title="${esc(name)} · ${formatId(v.remoteId)}">
        <span class="avatar" style="--c:${pickColor(v.remoteId)}">${initials(name)}<i class="st ${state}"></i></span>
        <span class="dock-name">${esc(name)}</span>
        ${v.unread ? `<span class="badge-dot">${v.unread}</span>` : ''}
        <button class="dock-x" data-x="${esc(v.remoteId)}" aria-label="${t('sess.disconnect')}">${icon('x', 14)}</button>
      </div>`;
    };
    this.dock.innerHTML = `
      <button class="icon-btn" data-dock="home" title="${t('tabs.home')}" aria-label="${t('tabs.home')}">${icon('home', 20)}</button>
      <span class="sep"></span>
      <div class="dock-tabs" role="tablist">${this.list.map(tab).join('')}</div>
      ${this.list.length < MAX_SESSIONS ? `<button class="icon-btn" data-dock="new" title="${t('tabs.new')}" aria-label="${t('tabs.new')}">${icon('plus', 20)}</button>` : ''}`;
    this.dock.querySelector('[data-dock="home"]').addEventListener('click', () => this.minimize());
    this.dock.querySelector('[data-dock="new"]')?.addEventListener('click', () => this.newConnection());
    this.dock.querySelectorAll('[data-tab]').forEach((el) => {
      const pick = () => this.focus(this.find(el.dataset.tab));
      el.addEventListener('click', (e) => { if (!e.target.closest('[data-x]')) pick(); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); });
    });
    this.dock.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.find(b.dataset.x)?.viewer.disconnect('user');
    }));
  }

  /** Muestra el dock un momento (se esconde solo para no tapar la pantalla remota). */
  peekDock(ms = 3000) {
    this.dock.classList.remove('hide');
    clearTimeout(this.dockTimer);
    this.dockTimer = setTimeout(() => {
      if (this.dock.matches(':hover') || this.dock.contains(document.activeElement)) return this.peekDock(ms);
      this.dock.classList.add('hide');
    }, ms);
  }

  /** Atajos: Ctrl+Alt+← / → cambia de pestaña. */
  cycle(dir) {
    if (this.list.length < 2) return;
    const i = this.list.indexOf(this.active);
    this.focus(this.list[(i + dir + this.list.length) % this.list.length]);
    toast(`${t('tabs.switched')} ${this.active.viewer.s?.remoteName || formatId(this.active.remoteId)}`, 'info', 1200);
  }
}
