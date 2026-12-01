// Wake-on-LAN: despertar un equipo apagado o suspendido.
//  · Desde AstroDeck de escritorio en la misma red: se envía el paquete mágico directamente.
//  · Desde cualquier sitio (móvil, web, otra red): se le pide a otro equipo AstroDeck encendido de esa red
//    que lo envíe por nosotros (relé). El relé solo acepta direcciones MAC válidas y tiene límite de frecuencia.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { store, formatId, cleanId, isValidId } from './store.js';
import { esc, toast, modal } from './ui.js';
import { platform } from './platform.js';

const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
const RELAY_TIMEOUT = 15000;

export function normalizeMac(text) {
  const hex = String(text || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length !== 12) return null;
  const mac = hex.match(/../g).join(':');
  return mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' ? null : mac;
}

// ---------- Lado relé (este equipo envía el paquete por otro) ----------
const relayLog = [];

/** Conexión entrante con etiqueta "wol". */
export function handleWakeRelay(conn) {
  conn.on('open', async () => {
    const reply = (msg) => { try { conn.send(msg); } catch { /* */ } setTimeout(() => { try { conn.close(); } catch { /* */ } }, 300); };
    const now = Date.now();
    while (relayLog.length && now - relayLog[0] > 60000) relayLog.shift();
    if (!store.get().wakeRelay || !platform.canWakeDirect) return reply({ t: 'wol', ok: false, reason: 'disabled' });
    if (relayLog.length >= 6) return reply({ t: 'wol', ok: false, reason: 'rate' });
    const meta = conn.metadata || {};
    const macs = (Array.isArray(meta.targets) ? meta.targets : []).slice(0, 4)
      .map((x) => ({ mac: normalizeMac(x?.mac), broadcast: /^\d{1,3}(\.\d{1,3}){3}$/.test(x?.broadcast || '') ? x.broadcast : '' }))
      .filter((x) => x.mac && MAC_RE.test(x.mac));
    if (!macs.length) return reply({ t: 'wol', ok: false, reason: 'mac' });
    relayLog.push(now);
    let sent = 0;
    for (const x of macs) {
      try { sent += await platform.wake(x.mac, x.broadcast ? [x.broadcast] : []); } catch { /* */ }
    }
    return reply({ t: 'wol', ok: sent > 0, reason: sent ? '' : 'send' });
  });
}

// ---------- Lado que pide despertar ----------
function viaRelay(signal, relayId, targets) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { conn.close(); } catch { /* */ } resolve(r); };
    let conn;
    try { conn = signal.connect(relayId, { label: 'wol', metadata: { targets } }); } catch { resolve({ ok: false, reason: 'server' }); return; }
    const timer = setTimeout(() => finish({ ok: false, reason: 'offline' }), RELAY_TIMEOUT);
    conn.on('data', (msg) => { if (msg?.t === 'wol') finish({ ok: !!msg.ok, reason: msg.reason }); });
    conn.on('error', () => finish({ ok: false, reason: 'offline' }));
    conn.on('close', () => finish({ ok: false, reason: 'offline' }));
  });
}

export async function wakeDirect(targets) {
  let sent = 0;
  for (const x of targets) sent += await platform.wake(x.mac, x.broadcast ? [x.broadcast] : []);
  return sent > 0;
}

/** Diálogo "Despertar equipo". */
export function wakeDialog(app, id) {
  const s = store.get();
  const fav = store.favorite(id);
  const name = fav?.alias || s.recents.find((r) => r.id === id)?.name || formatId(id);
  const targets = store.wakeTargets(id);
  const relays = s.favorites.filter((f) => f.id !== id);
  const m = modal(`
    <button class="icon-btn close-x" data-close>${icon('x', 20)}</button>
    <h3>${icon('sunrise', 22)} ${t('wake.title', { name: esc(name) })}</h3>
    <p>${t('wake.lead')}</p>
    <label class="setting-text" style="display:block;margin:14px 0 6px"><small>${t('wake.mac')}</small>
      <input class="field" style="width:100%;font-family:var(--mono)" id="wk-mac" value="${esc(targets[0]?.mac || '')}" placeholder="aa:bb:cc:dd:ee:ff" maxlength="17" /></label>
    <div class="tiny">${targets.length ? t('wake.macKnown') : t('wake.macHint')}</div>
    <div class="wake-ways">
      ${platform.canWakeDirect ? `<button class="btn btn-primary" data-direct>${icon('wave', 18)} ${t('wake.direct')}</button>` : ''}
      <div class="wake-relay">
        <select class="field" id="wk-relay">
          <option value="">${t('wake.relayPick')}</option>
          ${relays.map((f) => `<option value="${esc(f.id)}">${esc(f.alias || formatId(f.id))} · ${formatId(f.id)}</option>`).join('')}
          <option value="other">${t('wake.relayOther')}</option>
        </select>
        <input class="field" id="wk-relay-id" inputmode="numeric" placeholder="000 000 000" hidden />
        <button class="btn btn-ghost" data-relay>${icon('send', 18)} ${t('wake.viaRelay')}</button>
      </div>
      <div class="tiny">${t('wake.relayHint')}</div>
    </div>`);
  const macIn = m.el.querySelector('#wk-mac');
  const relaySel = m.el.querySelector('#wk-relay');
  const relayId = m.el.querySelector('#wk-relay-id');
  relaySel.addEventListener('change', () => { relayId.hidden = relaySel.value !== 'other'; if (!relayId.hidden) relayId.focus(); });
  const pickTargets = () => {
    const mac = normalizeMac(macIn.value);
    if (!mac) { toast(t('wake.badMac'), 'err'); macIn.focus(); return null; }
    if (fav && fav.mac !== mac && !targets.some((x) => x.mac === mac)) store.upsertFavorite({ id, mac });
    const known = targets.find((x) => x.mac === mac);
    return [{ mac, broadcast: known?.broadcast || '' }];
  };
  const done = (ok, reason) => {
    if (ok) { toast(t('wake.sent', { name }), 'ok', 5000); m.close(); app.render(false); } else toast(t(`wake.err.${reason || 'send'}`), 'err', 5000);
  };
  m.el.querySelector('[data-direct]')?.addEventListener('click', async (e) => {
    const list = pickTargets();
    if (!list) return;
    e.currentTarget.disabled = true;
    try { done(await wakeDirect(list)); } catch { done(false, 'send'); }
    e.currentTarget.disabled = false;
  });
  m.el.querySelector('[data-relay]').addEventListener('click', async (e) => {
    const list = pickTargets();
    if (!list) return;
    const rid = relaySel.value === 'other' ? cleanId(relayId.value) : relaySel.value;
    if (!isValidId(rid) || rid === id || rid === s.id) { toast(t('wake.pickRelay'), 'err'); return; }
    if (app.signal.status !== 'online') { toast(t('conn.serverDown'), 'err'); return; }
    const btn = e.currentTarget;
    btn.disabled = true;
    const r = await viaRelay(app.signal, rid, list);
    btn.disabled = false;
    done(r.ok, r.reason);
  });
}
