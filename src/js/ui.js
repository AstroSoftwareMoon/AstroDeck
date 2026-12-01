// Utilidades de interfaz: escape, avisos, modales, menús y sonidos.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { store } from './store.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function h(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

export function toast(text, kind = 'info', ms = 3200) {
  const ico = kind === 'err' ? 'info' : kind === 'ok' ? 'check' : 'sparkle';
  const el = h(`<div class="toast glass ${kind}">${icon(ico, 18)}<span>${esc(text)}</span></div>`);
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

/** Abre un modal. Devuelve { el, close }. */
export function modal(inner, { onClose, dismissable = true } = {}) {
  const root = document.getElementById('modal-root');
  const back = h(`<div class="modal-backdrop"><div class="modal glass" role="dialog" aria-modal="true">${inner}</div></div>`);
  const el = back.firstElementChild;
  let closed = false;
  const close = (v) => {
    if (closed) return;
    closed = true;
    back.style.animation = 'fade .18s reverse both';
    setTimeout(() => back.remove(), 170);
    document.removeEventListener('keydown', onKey);
    onClose?.(v);
  };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
  document.addEventListener('keydown', onKey);
  if (dismissable) back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => close()));
  root.append(back);
  setTimeout(() => el.querySelector('[autofocus]')?.focus(), 50);
  return { el, close };
}

export function confirmDialog(title, text, { ok = t('common.ok'), danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal(`
      <h3>${esc(title)}</h3><p>${esc(text)}</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-close>${t('common.cancel')}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(ok)}</button>
      </div>`, { onClose: (v) => resolve(!!v) });
    m.el.querySelector('[data-ok]').addEventListener('click', () => m.close(true));
  });
}

/** Menú flotante anclado a un botón. items: [{label, icon, on, action} | {title}] */
export function popMenu(anchor, items, container = document.body) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const menu = h(`<div class="menu glass"></div>`);
  for (const it of items) {
    if (it.title) { menu.append(h(`<div class="menu-title">${esc(it.title)}</div>`)); continue; }
    const b = h(`<button class="${it.on ? 'on' : ''}">${it.icon ? icon(it.icon, 18) : ''}<span>${esc(it.label)}</span>${it.on ? `<span style="margin-left:auto">${icon('check', 16)}</span>` : ''}</button>`);
    b.addEventListener('click', (e) => { e.stopPropagation(); menu.remove(); it.action?.(); });
    menu.append(b);
  }
  container.append(menu);
  const r = anchor.getBoundingClientRect();
  const cr = container.getBoundingClientRect();
  const mw = menu.offsetWidth; const mh = menu.offsetHeight;
  let left = r.left + r.width / 2 - mw / 2 - cr.left;
  left = Math.max(8, Math.min(left, cr.width - mw - 8));
  let top = r.bottom + 10 - cr.top;
  if (top + mh > cr.height - 8) top = r.top - mh - 10 - cr.top;
  Object.assign(menu.style, { left: `${left}px`, top: `${top}px` });
  setTimeout(() => {
    const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
  });
  return menu;
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return esc(((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase());
}

export function timeAgo(ts) {
  const d = (Date.now() - ts) / 1000;
  const es = document.documentElement.lang !== 'en';
  const fmt = new Intl.RelativeTimeFormat(es ? 'es' : 'en', { numeric: 'auto' });
  if (d < 60) return fmt.format(-Math.round(d), 'second');
  if (d < 3600) return fmt.format(-Math.round(d / 60), 'minute');
  if (d < 86400) return fmt.format(-Math.round(d / 3600), 'hour');
  return fmt.format(-Math.round(d / 86400), 'day');
}

export function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

// Sonidos suaves generados al vuelo (sin archivos de audio).
let actx;
export function chime(kind = 'in') {
  if (!store.get().sounds) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'in' ? [659.25, 987.77, 1318.5] : kind === 'out' ? [880, 587.33] : [523.25, 783.99];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(); const g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t0 = actx.currentTime + i * 0.11;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.12, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      o.connect(g).connect(actx.destination);
      o.start(t0); o.stop(t0 + 0.55);
    });
  } catch { /* sin audio */ }
}
