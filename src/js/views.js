// Vistas principales: inicio, libreta, recientes, transferencias, ajustes, privacidad y acerca de.
import { icon, logoSvg } from './icons.js';
import { t, setLang, languages } from './i18n.js';
import { store, formatId, cleanId, isValidId, pickColor, randomId } from './store.js';
import { esc, h, toast, modal, confirmDialog, initials, timeAgo, duration } from './ui.js';
import { canHost, canBeControlled, isElectron, isAndroidApp, kind, platform } from './platform.js';
import { randomB64, deriveKey } from './crypto.js';
import { formatBytes } from './files.js';
import QRCode from 'qrcode';
import { wakeDialog, normalizeMac } from './wake.js';
import { updates } from './updates.js';

export const NAV = [
  { id: 'home', icon: 'home' },
  { id: 'book', icon: 'book' },
  { id: 'recent', icon: 'clock' },
  { id: 'transfers', icon: 'transfer', desk: true },
  { sep: true },
  { id: 'settings', icon: 'sliders' },
  { id: 'privacy', icon: 'shield', desk: true },
  { id: 'about', icon: 'info', desk: true },
];

export const WEB_URL = 'https://astrosoftwaremoon.github.io/AstroDeck/app/';
export const REPO_URL = 'https://github.com/AstroSoftwareMoon/AstroDeck';

function greeting() {
  const hr = new Date().getHours();
  return t(hr < 13 ? 'home.greeting.morning' : hr < 21 ? 'home.greeting.afternoon' : 'home.greeting.evening');
}

function tile(f) {
  const name = f.alias || f.name || formatId(f.id);
  const bg = f.thumb ? `<div class="tile-bg" style="background-image:url('${esc(f.thumb)}')"></div>` : `<div class="tile-bg fallback" style="--c:${esc(f.color || pickColor(f.id))}"></div>`;
  return `<button class="tile" data-connect="${esc(f.id)}" title="${esc(name)}">
    ${bg}<div class="tile-shade"></div>
    <div class="tile-go">${icon('arrowRight', 18)}</div>
    <div class="tile-body"><div class="tile-name">${esc(name)}</div><div class="tile-id">${formatId(f.id)}</div></div>
  </button>`;
}

function row(r, actions = '') {
  const name = r.alias || r.name || formatId(r.id);
  return `<div class="row">
    <div class="avatar" style="--c:${esc(r.color || pickColor(r.id))}">${initials(name)}</div>
    <div class="row-main"><div class="row-title">${esc(name)}</div><div class="row-sub">${formatId(r.id)}${r.at ? ` · ${esc(timeAgo(r.at))}` : ''}${r.duration ? ` · ${duration(r.duration)}` : ''}${r.dir ? ` · ${t(r.dir === 'in' ? 'recent.incoming' : 'recent.outgoing')}` : ''}</div></div>
    <div class="row-actions">${actions}</div>
  </div>`;
}

/** Botón "despertar" si sabemos la MAC de ese equipo. */
function wakeBtn(id) {
  return store.wakeTargets(id).length ? `<button class="icon-btn" data-wake="${esc(id)}" title="${t('wake.button')}">${icon('sunrise', 19)}</button>` : '';
}

export function renderHome(app) {
  const s = store.get();
  const u = s.unattended;
  const hostChip = !canHost
    ? `<span class="chip">${icon('phone', 16)} ${t('home.viewOnly')}</span>`
    : !canBeControlled
      ? isAndroidApp
        ? `<button class="chip" data-act="a11y">${icon('hand', 16)} ${t('android.controlOff')}</button>`
        : `<span class="chip">${icon('eye', 16)} ${t('home.webHost')}</span>`
      : u.enabled && u.key
        ? `<span class="chip accent">${icon('lock', 16)} ${t('home.unattendedOn')}</span>`
        : `<span class="chip ok">${icon('shield', 16)} ${t('home.unattendedOff')}</span>`;
  const favs = s.favorites.slice(0, 7);
  const recents = s.recents.slice(0, 5);
  const el = h(`<div class="view">
    <h1 class="title">${t('home.title')}</h1>
    <p class="subtitle">${greeting()}, ${esc(s.name)}</p>

    <div class="hero-grid">
      <div class="card gradient-border">
        <div class="glow"></div>
        <div class="card-label">${icon('monitor', 16)} ${t('home.yourId')}</div>
        <div class="astro-id selectable" id="my-id">${formatId(s.id)}</div>
        <div class="muted">${t('home.yourIdHint')}</div>
        <div class="id-actions">
          <button class="btn btn-primary btn-sm" data-act="copy">${icon('copy', 18)} ${t('home.copy')}</button>
          <button class="btn btn-ghost btn-sm" data-act="link">${icon('link', 18)} ${t('home.shareLink')}</button>
          <button class="btn btn-ghost btn-sm" data-act="qr">${icon('qr', 18)} ${t('home.qr')}</button>
        </div>
        <div class="chip-row">${hostChip}<span class="chip">${icon('lock', 16)} E2E · DTLS-SRTP</span></div>
      </div>

      <div class="card connect-card">
        <div class="card-label">${icon('arrowRight', 16)} ${t('home.connectTitle')}</div>
        <h3>${t('home.connectTitle')}</h3>
        <div class="muted">${t('home.connectHint')}</div>
        <div class="connect-row">
          <input class="big-input" id="home-connect" inputmode="numeric" autocomplete="off" placeholder="000 000 000" maxlength="11" />
          <button class="btn btn-primary" data-act="go">${icon('arrowRight', 20)}</button>
        </div>
        <div class="chip-row">
          <span class="chip">${icon('windows', 16)} Windows</span><span class="chip">${icon('monitor', 16)} macOS</span>
          <span class="chip">${icon('monitor', 16)} Linux</span><span class="chip">${icon('phone', 16)} Android</span>
          <span class="chip">${icon('globe', 16)} Web · iPhone</span>
        </div>
      </div>
    </div>

    <h2 class="section">${icon('star', 24)} ${t('home.favorites')}<a href="#" class="more" data-nav="book">${t('nav.book')} →</a></h2>
    <div class="tiles">
      ${favs.map(tile).join('')}
      <button class="tile tile-add" data-act="add-fav"><div>${icon('plus', 28)}</div></button>
    </div>
    ${favs.length ? '' : `<p class="tiny" style="margin-top:10px">${t('home.emptyFav')}</p>`}

    <h2 class="section">${icon('clock', 24)} ${t('home.recent')}</h2>
    ${recents.length ? `<div class="list">${recents.map((r) => row(r, `<button class="icon-btn accent" data-connect="${esc(r.id)}" title="${t('book.connect')}">${icon('arrowRight', 20)}</button>`)).join('')}</div>` : `<div class="empty">${t('home.emptyRecent')}</div>`}

    <h2 class="section">${icon('sparkle', 24)} ${t('home.features')}</h2>
    <div class="features">
      ${[['lock', 'p2p'], ['layers', 'tabs'], ['upload', 'files'], ['printer', 'print'], ['pen', 'draw'], ['moon', 'verify'], ['phone', 'mobile'], ['android', 'android'], ['sunrise', 'wake'], ['record', 'record']]
        .map(([ic, k]) => `<div class="feature"><div class="f-ico">${icon(ic, 22)}</div><b>${t(`feat.${k}`)}</b><p>${t(`feat.${k}.d`)}</p></div>`).join('')}
    </div>
  </div>`);

  const input = el.querySelector('#home-connect');
  bindIdInput(input, () => app.connect(cleanId(input.value)));
  el.querySelector('[data-act="go"]').addEventListener('click', () => app.connect(cleanId(input.value)));
  el.querySelector('[data-act="copy"]').addEventListener('click', async () => {
    await copyText(s.id);
    toast(`${t('home.copied')}: ${formatId(s.id)}`, 'ok');
  });
  el.querySelector('[data-act="link"]').addEventListener('click', async () => {
    await copyText(`${WEB_URL}#connect=${s.id}`);
    toast(t('home.copied'), 'ok');
  });
  el.querySelector('[data-act="qr"]').addEventListener('click', () => showQr(s.id));
  el.querySelector('[data-act="add-fav"]').addEventListener('click', () => editFavorite(app));
  el.querySelector('[data-act="a11y"]')?.addEventListener('click', () => platform.openControlSettings());
  return el;
}

export function bindIdInput(input, onEnter) {
  input.addEventListener('input', () => {
    const digits = cleanId(input.value).slice(0, 9);
    const f = formatId(digits);
    if (input.value !== f) input.value = f;
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') onEnter(); });
}

async function copyText(text) {
  if (await platform.clipboardWrite(text)) return;
  const ta = document.createElement('textarea');
  ta.value = text; document.body.append(ta); ta.select();
  try { document.execCommand('copy'); } catch { /* */ }
  ta.remove();
}

async function showQr(id) {
  const url = `${WEB_URL}#connect=${id}`;
  const data = await QRCode.toDataURL(url, { margin: 1, width: 464, color: { dark: '#000000', light: '#ffffff' }, errorCorrectionLevel: 'M' });
  modal(`
    <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
    <h3>${t('home.qr')}</h3>
    <p>${t('home.yourIdHint')}</p>
    <div class="qr-box"><img src="${data}" alt="QR" /></div>
    <div style="text-align:center" class="astro-id">${formatId(id)}</div>`);
}

export function editFavorite(app, fav = null) {
  const m = modal(`
    <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
    <h3>${fav ? t('book.edit') : t('book.addTitle')}</h3>
    <div style="display:grid;gap:12px;margin-top:16px">
      <label class="setting-text"><small>${t('book.alias')}</small><input class="field" style="width:100%" id="fav-alias" value="${esc(fav?.alias || '')}" maxlength="48" autofocus /></label>
      <label class="setting-text"><small>${t('book.id')}</small><input class="field" style="width:100%" id="fav-id" inputmode="numeric" value="${fav ? formatId(fav.id) : ''}" ${fav ? 'disabled' : ''} placeholder="000 000 000" /></label>
      <label class="setting-text"><small>${t('wake.mac')} · ${t('common.optional')}</small><input class="field" style="width:100%;font-family:var(--mono)" id="fav-mac" value="${esc(fav?.mac || (fav ? store.wakeTargets(fav.id)[0]?.mac || '' : ''))}" placeholder="aa:bb:cc:dd:ee:ff" maxlength="17" /></label>
    </div>
    <div class="modal-actions">
      ${fav ? `<button class="btn btn-ghost" data-del>${icon('trash', 18)} ${t('book.remove')}</button>` : `<button class="btn btn-ghost" data-close>${t('common.cancel')}</button>`}
      <button class="btn btn-primary" data-save>${t('book.save')}</button>
    </div>`);
  const idIn = m.el.querySelector('#fav-id');
  bindIdInput(idIn, () => m.el.querySelector('[data-save]').click());
  m.el.querySelector('[data-save]').addEventListener('click', () => {
    const id = fav?.id || cleanId(idIn.value);
    if (!isValidId(id)) return toast(t('conn.invalidId'), 'err');
    const macText = m.el.querySelector('#fav-mac').value.trim();
    const mac = macText ? normalizeMac(macText) : '';
    if (macText && !mac) return toast(t('wake.badMac'), 'err');
    store.upsertFavorite({ id, alias: m.el.querySelector('#fav-alias').value.trim() || formatId(id), mac });
    toast(t('book.added'), 'ok');
    m.close();
    app.render();
  });
  m.el.querySelector('[data-del]')?.addEventListener('click', () => {
    store.removeFavorite(fav.id);
    toast(t('book.removed'));
    m.close();
    app.render();
  });
}

export function renderBook(app) {
  const s = store.get();
  const el = h(`<div class="view">
    <h1 class="title">${t('book.title')}</h1>
    <p class="subtitle">${s.favorites.length} · ${t('home.favorites')}</p>
    <div style="display:flex;gap:10px;margin-bottom:18px">
      <input class="field" style="flex:1" id="book-q" placeholder="${t('book.search')}" />
      <button class="btn btn-primary" data-act="add">${icon('plus', 18)} ${t('book.add')}</button>
    </div>
    <div class="tiles" id="book-tiles"></div>
    <div class="list" id="book-list" style="margin-top:22px"></div>
  </div>`);
  const draw = () => {
    const q = el.querySelector('#book-q').value.toLowerCase().replace(/\s/g, '');
    const list = s.favorites.filter((f) => !q || (f.alias || '').toLowerCase().replace(/\s/g, '').includes(q) || f.id.includes(q));
    el.querySelector('#book-tiles').innerHTML = list.length ? list.map(tile).join('') : '';
    el.querySelector('#book-list').innerHTML = list.length
      ? list.map((f) => row(f, `${wakeBtn(f.id)}<button class="icon-btn" data-edit="${esc(f.id)}" title="${t('book.edit')}">${icon('pen', 18)}</button><button class="icon-btn accent" data-connect="${esc(f.id)}" title="${t('book.connect')}">${icon('arrowRight', 20)}</button>`)).join('')
      : `<div class="empty">${t('book.empty')}</div>`;
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => editFavorite(app, store.favorite(b.dataset.edit))));
    el.querySelectorAll('[data-wake]').forEach((b) => b.addEventListener('click', () => wakeDialog(app, b.dataset.wake)));
  };
  el.querySelector('#book-q').addEventListener('input', draw);
  el.querySelector('[data-act="add"]').addEventListener('click', () => editFavorite(app));
  draw();
  return el;
}

export function renderRecent(app) {
  const s = store.get();
  const el = h(`<div class="view">
    <h1 class="title">${t('recent.title')}</h1>
    <p class="subtitle">${s.recents.length}</p>
    ${s.recents.length ? `<div class="list">${s.recents.map((r) => row(r, `${r.dir === 'out' ? wakeBtn(r.id) : ''}
      <button class="icon-btn" data-fav="${esc(r.id)}" title="${t('sess.addFav')}">${icon(store.favorite(r.id) ? 'starFill' : 'star', 18)}</button>
      <button class="icon-btn accent" data-connect="${esc(r.id)}" title="${t('book.connect')}">${icon('arrowRight', 20)}</button>`)).join('')}</div>
      <div style="margin-top:18px"><button class="btn btn-ghost" data-act="clear">${icon('trash', 18)} ${t('recent.clear')}</button></div>`
      : `<div class="empty">${t('home.emptyRecent')}</div>`}
  </div>`);
  el.querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', () => {
    const r = s.recents.find((x) => x.id === b.dataset.fav);
    if (store.favorite(r.id)) store.removeFavorite(r.id); else store.upsertFavorite({ id: r.id, alias: r.name, thumb: r.thumb });
    app.render();
  }));
  el.querySelectorAll('[data-wake]').forEach((b) => b.addEventListener('click', () => wakeDialog(app, b.dataset.wake)));
  el.querySelector('[data-act="clear"]')?.addEventListener('click', () => { store.set({ recents: [] }); app.render(); });
  return el;
}

export function renderTransfers() {
  const s = store.get();
  const el = h(`<div class="view">
    <h1 class="title">${t('transfers.title')}</h1>
    <p class="subtitle">${s.transfers.length}</p>
    ${isElectron ? `<div style="margin-bottom:16px"><button class="btn btn-ghost" data-act="open">${icon('folder', 18)} ${t('transfers.open')}</button></div>` : ''}
    ${s.transfers.length ? `<div class="list">${s.transfers.map((f) => `<div class="file-item">
        <div class="f-ico">${icon(f.dir === 'in' ? 'download' : 'upload', 20)}</div>
        <div class="row-main"><div class="row-title">${esc(f.name)}</div><div class="row-sub">${formatBytes(f.size)} · ${esc(timeAgo(f.at))}${f.path ? ` · ${esc(f.path)}` : ''}</div></div>
      </div>`).join('')}</div>` : `<div class="empty">${t('transfers.empty')}</div>`}
  </div>`);
  el.querySelector('[data-act="open"]')?.addEventListener('click', () => platform.openDownloads());
  return el;
}

const ACCENTS = [
  ['luna', 'linear-gradient(135deg,#6A00FF,#C400F0,#FF0A9C)'],
  ['aurora', 'linear-gradient(135deg,#0057FF,#00B2FF,#00E0A4)'],
  ['nebula', 'linear-gradient(135deg,#FF2D55,#FF5A36,#FFB020)'],
  ['eclipse', 'linear-gradient(135deg,#3A1CFF,#7B5CFF,#B7A6FF)'],
  ['mono', 'linear-gradient(135deg,#8E8E93,#C7C7CC,#FFFFFF)'],
];

const PERM_ICONS = { control: 'mouse', clipboard: 'clipboard', files: 'folder', audio: 'volume', draw: 'pen' };

function sw(id, checked, disabled = false) {
  return `<label class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}/><span></span></label>`;
}

export function renderSettings(app) {
  const s = store.get();
  const u = s.unattended;
  const el = h(`<div class="view" style="max-width:860px">
    <h1 class="title">${t('settings.title')}</h1>
    <p class="subtitle">AstroDeck ${esc(platform.version())} · ${esc(kind)}</p>

    <div class="settings-group">
      <div class="settings-head">${t('settings.device')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.name')}</b><small>${t('settings.nameHint')}</small></div><input class="field wide" id="s-name" maxlength="40" value="${esc(s.name)}" /></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.lang')}</b></div>
        <select class="field" id="s-lang">${languages.map((l) => `<option value="${l.id}" ${s.lang === l.id ? 'selected' : ''}>${l.label}</option>`).join('')}</select></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.newId')}</b><small>${formatId(s.id)}</small></div><button class="btn btn-ghost btn-sm" id="s-newid">${icon('refresh', 16)} ${t('settings.newId')}</button></div>
    </div>

    <div class="settings-group">
      <div class="settings-head">${t('settings.appearance')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.theme')}</b></div>
        <div class="segmented" id="s-theme">${['dark', 'light', 'system'].map((x) => `<button data-v="${x}" class="${s.theme === x ? 'on' : ''}">${t(`settings.theme.${x}`)}</button>`).join('')}</div></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.accent')}</b></div>
        <div class="swatches" id="s-accent">${ACCENTS.map(([id, g]) => `<button class="swatch ${s.accent === id ? 'on' : ''}" data-v="${id}" title="${id}" style="background:${g}"></button>`).join('')}</div></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.glass')}</b><small>${t('settings.glassHint')}</small></div>${sw('s-glass', s.glass)}</div>
    </div>

    <div class="settings-group">
      <div class="settings-head">${t('settings.session')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.quality')}</b></div>
        <div class="segmented" id="s-quality">${['speed', 'balanced', 'quality'].map((x) => `<button data-v="${x}" class="${s.quality === x ? 'on' : ''}">${t(`sess.q.${x}`)}</button>`).join('')}</div></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.sounds')}</b></div>${sw('s-sounds', s.sounds)}</div>
      ${isElectron ? `<div class="setting"><div class="setting-text"><b>${t('settings.keepAwake')}</b></div>${sw('s-awake', s.keepAwake)}</div>
      <div class="setting"><span style="color:var(--text-2)">${icon('sunrise', 20)}</span><div class="setting-text"><b>${t('settings.wakeRelay')}</b><small>${t('settings.wakeRelayHint')}</small></div>${sw('s-wakerelay', s.wakeRelay)}</div>` : ''}
    </div>

    ${canHost ? `<div class="settings-group">
      <div class="settings-head">${t('settings.security')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.defaultPerms')}</b></div></div>
      ${Object.keys(PERM_ICONS).map((p) => `<div class="setting"><span style="color:var(--text-2)">${icon(PERM_ICONS[p], 20)}</span><div class="setting-text"><b>${t(`perm.${p}`)}</b></div>${sw(`s-perm-${p}`, s.defaultPerms[p], p === 'control' && !canBeControlled)}</div>`).join('')}
      ${isElectron ? `
      <div class="setting"><div class="setting-text"><b>${t('settings.unattended')}</b><small>${t('settings.unattendedHint')}</small></div>${sw('s-unatt', u.enabled)}</div>
      <div class="setting" id="s-pw-row" ${u.enabled ? '' : 'hidden'}><div class="setting-text"><b>${t('settings.password')}</b><small>${u.key ? t('settings.passwordSet') : ''}</small></div>
        <input class="field" type="password" id="s-pw" placeholder="${t('settings.passwordNew')}" autocomplete="new-password" />
        <button class="btn btn-primary btn-sm" id="s-pw-save">${t('common.save')}</button></div>` : ''}
    </div>` : ''}

    <div class="settings-group">
      <div class="settings-head">${t('settings.network')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.server')}</b></div>
        <div class="segmented" id="s-server">${['cloud', 'custom'].map((x) => `<button data-v="${x}" class="${s.server.mode === x ? 'on' : ''}">${t(`settings.server.${x}`)}</button>`).join('')}</div></div>
      <div id="s-custom" ${s.server.mode === 'custom' ? '' : 'hidden'}>
        <div class="setting"><div class="setting-text"><b>${t('settings.serverHost')}</b></div><input class="field wide" id="s-host" value="${esc(s.server.host)}" placeholder="deck.midominio.com" /></div>
        <div class="setting"><div class="setting-text"><b>${t('settings.serverPort')}</b></div><input class="field num" id="s-port" value="${esc(s.server.port)}" inputmode="numeric" /></div>
        <div class="setting"><div class="setting-text"><b>${t('settings.serverPath')}</b></div><input class="field wide" id="s-path" value="${esc(s.server.path)}" /></div>
        <div class="setting"><div class="setting-text"><b>${t('settings.serverSecure')}</b></div>${sw('s-secure', s.server.secure)}</div>
      </div>
      <div class="setting"><div class="setting-text"><b>${t('settings.turn')}</b><small>${t('settings.turnHint')}</small></div><input class="field wide" id="s-turn" value="${esc(s.turn.urls)}" placeholder="turn:host:3478" /></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.turnUser')}</b></div><input class="field wide" id="s-turn-u" value="${esc(s.turn.username)}" /></div>
      <div class="setting"><div class="setting-text"><b>${t('settings.turnPass')}</b></div><input class="field wide" type="password" id="s-turn-p" value="${esc(s.turn.credential)}" /></div>
      <div class="setting"><div class="setting-text"></div><button class="btn btn-primary btn-sm" id="s-net-apply">${icon('refresh', 16)} ${t('settings.apply')}</button></div>
    </div>

    ${isAndroidApp ? `<div class="settings-group">
      <div class="settings-head">${t('android.title')}</div>
      <div class="setting"><span style="color:var(--text-2)">${icon('monitor', 20)}</span><div class="setting-text"><b>${t('android.share')}</b><small>${t('android.shareHint')}</small></div><span class="chip ok">${icon('check', 16)} ${t('settings.permOk')}</span></div>
      <div class="setting"><span style="color:var(--text-2)">${icon('hand', 20)}</span><div class="setting-text"><b>${t('android.control')}</b><small>${t('android.controlHint')}</small></div>
        ${canBeControlled ? `<span class="chip ok">${icon('check', 16)} ${t('settings.permOk')}</span>` : `<button class="btn btn-primary btn-sm" id="s-a11y">${t('android.enable')}</button>`}</div>
    </div>` : ''}

    ${isElectron ? `<div class="settings-group" id="s-system">
      <div class="settings-head">${t('settings.system')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.autostart')}</b></div>${sw('s-auto', false)}</div>
    </div>` : ''}

    <div class="settings-group">
      <div class="settings-head">${t('settings.updates')}</div>
      <div class="setting"><span style="color:var(--text-2)">${icon('update', 20)}</span><div class="setting-text"><b>AstroDeck ${esc(updates.state.current)}</b><small id="s-upd-label">${esc(updates.label())}</small></div>
        ${updates.actionLabel() ? `<button class="btn btn-primary btn-sm" id="s-upd-act">${updates.actionLabel()}</button>` : ''}
        <button class="btn btn-ghost btn-sm" id="s-upd-check" ${updates.state.status === 'checking' || updates.state.status === 'dev' ? 'disabled' : ''}>${icon('refresh', 16)} ${t('upd.check')}</button></div>
      ${isElectron && updates.state.mode === 'auto' ? `<div class="setting"><div class="setting-text"><b>${t('upd.auto')}</b><small>${t('upd.autoHint')}</small></div>${sw('s-upd-auto', s.autoUpdate)}</div>` : ''}
      ${isElectron && updates.state.mode === 'notify' ? `<div class="setting"><div class="setting-text"><small>${t('upd.notifyHint')}</small></div></div>` : ''}
    </div>

    <div class="settings-group">
      <div class="settings-head">${t('settings.data')}</div>
      <div class="setting"><div class="setting-text"><b>${t('settings.reset')}</b><small>${t('settings.resetConfirm')}</small></div><button class="btn btn-danger btn-sm" id="s-reset">${icon('trash', 16)} ${t('settings.reset')}</button></div>
    </div>
  </div>`);

  const $ = (id) => el.querySelector(id);
  $('#s-name').addEventListener('change', (e) => { store.set({ name: e.target.value.trim().slice(0, 40) || 'AstroDeck' }); toast(t('settings.saved'), 'ok'); });
  $('#s-lang').addEventListener('change', (e) => { store.set({ lang: e.target.value }); setLang(e.target.value); app.renderShell(); });
  $('#s-newid').addEventListener('click', async () => {
    if (!(await confirmDialog(t('settings.newId'), t('settings.newIdConfirm')))) return;
    store.set({ id: randomId() });
    app.restartSignal();
    app.render();
  });
  const seg = (sel, key, after) => $(sel)?.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    store.set({ [key]: b.dataset.v });
    $(sel).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    after?.(b.dataset.v);
  }));
  seg('#s-theme', 'theme', () => app.applyTheme());
  seg('#s-quality', 'quality');
  $('#s-accent').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    store.set({ accent: b.dataset.v });
    $('#s-accent').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    app.applyTheme();
  }));
  $('#s-glass').addEventListener('change', (e) => { store.set({ glass: e.target.checked }); app.applyTheme(); });
  $('#s-sounds').addEventListener('change', (e) => store.set({ sounds: e.target.checked }));
  $('#s-awake')?.addEventListener('change', (e) => store.set({ keepAwake: e.target.checked }));
  $('#s-wakerelay')?.addEventListener('change', (e) => store.set({ wakeRelay: e.target.checked }));
  $('#s-a11y')?.addEventListener('click', () => platform.openControlSettings());
  $('#s-upd-check')?.addEventListener('click', () => updates.check());
  $('#s-upd-act')?.addEventListener('click', () => updates.act(app));
  $('#s-upd-auto')?.addEventListener('change', (e) => updates.setAuto(e.target.checked));
  for (const p of Object.keys(PERM_ICONS)) {
    $(`#s-perm-${p}`)?.addEventListener('change', (e) => store.set((st) => ({ defaultPerms: { ...st.defaultPerms, [p]: e.target.checked }, unattended: { ...st.unattended, perms: { ...st.unattended.perms, [p]: e.target.checked } } })));
  }
  $('#s-unatt')?.addEventListener('change', (e) => {
    store.set((st) => ({ unattended: { ...st.unattended, enabled: e.target.checked } }));
    $('#s-pw-row').hidden = !e.target.checked;
    app.render(false);
  });
  $('#s-pw-save')?.addEventListener('click', async () => {
    const pw = $('#s-pw').value;
    if (pw.length < 8) return toast(t('settings.passwordShort'), 'err');
    const salt = randomB64(16);
    const key = await deriveKey(pw, salt);
    store.set((st) => ({ unattended: { ...st.unattended, enabled: true, salt, key } }));
    $('#s-pw').value = '';
    toast(t('settings.passwordSet'), 'ok');
  });
  $('#s-server').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    $('#s-server').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('#s-custom').hidden = b.dataset.v !== 'custom';
    $('#s-server').dataset.v = b.dataset.v;
  }));
  $('#s-net-apply').addEventListener('click', () => {
    const mode = $('#s-server').dataset.v || s.server.mode;
    store.set({
      server: { ...s.server, mode, host: $('#s-host').value.trim(), port: Number($('#s-port').value) || 443, path: $('#s-path').value.trim() || '/', secure: $('#s-secure').checked },
      turn: { urls: $('#s-turn').value.trim(), username: $('#s-turn-u').value.trim(), credential: $('#s-turn-p').value },
    });
    app.restartSignal();
    toast(t('settings.saved'), 'ok');
  });
  $('#s-reset').addEventListener('click', async () => {
    if (!(await confirmDialog(t('settings.reset'), t('settings.resetConfirm'), { danger: true, ok: t('settings.reset') }))) return;
    store.reset();
    app.applyTheme();
    app.restartSignal();
    app.renderShell();
  });

  if (isElectron) {
    platform.getAutostart().then((on) => { $('#s-auto').checked = on; });
    $('#s-auto').addEventListener('change', (e) => platform.setAutostart(e.target.checked));
    platform.systemPermissions().then((p) => {
      if (!p || p.platform !== 'darwin') return;
      const grp = $('#s-system');
      const line = (k, label, ok) => h(`<div class="setting"><div class="setting-text"><b>${label}</b></div>${ok ? `<span class="chip ok">${icon('check', 16)} ${t('settings.permOk')}</span>` : `<button class="btn btn-primary btn-sm" data-perm="${k}">${t('settings.permGrant')}</button>`}</div>`);
      grp.append(line('screen', t('settings.permScreen'), p.screen === 'granted'));
      grp.append(line('accessibility', t('settings.permAccess'), p.accessibility));
      grp.querySelectorAll('[data-perm]').forEach((b) => b.addEventListener('click', () => platform.requestPermission(b.dataset.perm)));
    });
  }
  return el;
}

export function renderPrivacy() {
  return h(`<div class="view prose">
    <h1 class="title">${t('privacy.title')}</h1>
    <p class="subtitle">${t('privacy.lead')}</p>
    <div class="pledge">
      ${[['user', 'p1'], ['lock', 'p2'], ['globe', 'p3'], ['shield', 'p4'], ['eye', 'p5'], ['monitor', 'p6']]
        .map(([ic, k]) => `<div class="row"><div class="f-ico">${icon(ic, 20)}</div><div class="row-main" style="white-space:normal"><div style="color:var(--text)">${t(`privacy.${k}`)}</div></div></div>`).join('')}
    </div>
  </div>`);
}

export function renderAbout() {
  const el = h(`<div class="view prose" style="text-align:center;max-width:620px">
    <div style="width:150px;height:150px;margin:30px auto 10px">${logoSvg()}</div>
    <h1 class="title">Astro<span style="background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent">Deck</span></h1>
    <p class="subtitle">${t('about.lead')}</p>
    <p class="muted">${t('about.version')} ${esc(platform.version())}</p>
    <div style="display:flex;gap:10px;justify-content:center;margin-top:20px;flex-wrap:wrap">
      <button class="btn btn-primary" data-act="gh">${icon('github', 18)} ${t('about.github')}</button>
      <button class="btn btn-ghost" data-act="web">${icon('globe', 18)} AstroDeck Web</button>
    </div>
  </div>`);
  el.querySelector('[data-act="gh"]').addEventListener('click', () => platform.openExternal(REPO_URL));
  el.querySelector('[data-act="web"]').addEventListener('click', () => platform.openExternal(WEB_URL));
  return el;
}
