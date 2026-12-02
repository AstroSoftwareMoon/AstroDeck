// Lado anfitrión: alguien quiere ver/controlar ESTE dispositivo.
import { Emitter, astroIdOf, applyQuality } from './net.js';
import { isTrackBlack } from './videocheck.js';
import { randomB64, proof, safeEqual, moonCode } from './crypto.js';
import { platform, canHost, canBeControlled, osName, refreshControl, isAndroidApp } from './platform.js';
import { FileChannel } from './files.js';
import { store } from './store.js';
import { handleWakeRelay } from './wake.js';

const REQUEST_TIMEOUT = 45000;
const INPUT_TYPES = new Set(['mm', 'md', 'mu', 'wh', 'kd', 'ku', 'type', 'combo']);

export class HostController extends Emitter {
  constructor(signal) {
    super();
    this.signal = signal;
    this.session = null; // sesión activa
    this.pending = null; // petición en espera de aceptar
    this.failures = []; // marcas de tiempo de contraseñas fallidas
    signal.on('connection', (conn) => this._onConnection(conn));
    platform.onIndicatorStop(() => this.end('host-stop'));
  }

  get busy() { return !!this.session || !!this.pending; }

  _onConnection(conn) {
    const remoteId = astroIdOf(conn.peer);
    if (conn.label === 'files') {
      if (this.session && this.session.remoteId === remoteId) this._attachFiles(conn);
      else conn.on('open', () => conn.close());
      return;
    }
    if (conn.label === 'wol') { handleWakeRelay(conn); return; }
    if (conn.label !== 'ctrl') { conn.on('open', () => conn.close()); return; }

    conn.on('open', async () => {
      if (!canHost) return this._deny(conn, 'unsupported');
      await refreshControl();
      // El mismo equipo vuelve a llamar (p. ej. reintento tras un fallo de red): sustituye a su petición anterior.
      const old = this.pending;
      if (old && old.remoteId === remoteId) {
        this._clearPending();
        try { old.conn.close(); } catch { /* */ }
        this.emit('request-cancelled', old);
      }
      if (this.busy) return this._deny(conn, 'busy');
      const meta = conn.metadata || {};
      const nonce = randomB64(24);
      const u = store.get().unattended;
      const req = {
        conn, remoteId, nonce,
        name: String(meta.name || 'AstroDeck').slice(0, 48),
        device: String(meta.device || '').slice(0, 24),
        at: Date.now(),
      };
      this.pending = req;
      req.timer = setTimeout(() => { if (this.pending === req) this._deny(conn, 'rejected'); }, REQUEST_TIMEOUT);
      conn.on('close', () => { if (this.pending === req) { this._clearPending(); this.emit('request-cancelled', req); } });
      conn.on('data', (msg) => this._onData(req, msg));
      this._send(conn, {
        t: 'hello', v: 1, name: store.get().name, os: osName(),
        unattended: !!(u.enabled && u.key), salt: u.enabled ? u.salt : null, nonce,
        control: canBeControlled,
      });
      this._code(conn).then((code) => { req.code = code; this.emit('request-code', req); });
    });
  }

  async _code(conn) {
    const pc = conn.peerConnection;
    return moonCode(pc?.localDescription?.sdp, pc?.remoteDescription?.sdp);
  }

  _send(conn, msg) { try { if (conn.open) conn.send(msg); } catch (e) { console.warn(e); } }

  _deny(conn, reason) {
    this.lastDeny = reason;
    this._send(conn, { t: 'denied', reason });
    if (this.pending?.conn === conn) this._clearPending();
    setTimeout(() => { try { conn.close(); } catch { /* */ } }, 400);
  }

  _clearPending() {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = null;
  }

  async _onData(req, msg) {
    if (!msg || typeof msg !== 'object') return;
    const s = this.session;
    // Antes de aceptar solo se admite pedir permiso o autenticarse.
    if (!s || s.conn !== req.conn) {
      if (this.pending !== req) return;
      if (msg.t === 'request') {
        this.emit('request', req);
        platform.attention();
        platform.notify(`${req.name}`, 'quiere conectarse a tu equipo');
      } else if (msg.t === 'auth') {
        await this._auth(req, msg);
      } else if (msg.t === 'bye') {
        this._clearPending();
        this.emit('request-cancelled', req);
      }
      return;
    }
    this._sessionMessage(s, msg);
  }

  async _auth(req, msg) {
    const u = store.get().unattended;
    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < 5 * 60000);
    if (this.failures.length >= 5) return this._deny(req.conn, 'locked');
    if (!u.enabled || !u.key) return this._deny(req.conn, 'bad-password');
    const expected = await proof(u.key, req.nonce, `astrodeck-auth|${store.get().id}|${req.remoteId}`);
    if (!safeEqual(expected, String(msg.proof || ''))) {
      this.failures.push(now);
      return this._deny(req.conn, 'bad-password');
    }
    this.emit('request-cancelled', req);
    await this.accept(req, { ...u.perms }, true);
  }

  /** Acepta la petición pendiente y empieza a compartir pantalla. */
  async accept(req = this.pending, perms = store.get().defaultPerms, unattended = false) {
    if (!req || this.pending !== req) return;
    this._clearPending();
    perms = { ...perms, control: perms.control && canBeControlled };
    let stream;
    let screens = [];
    try {
      screens = await platform.listScreens();
      perms = { ...perms, control: perms.control && (await refreshControl()) };
      stream = await platform.captureScreen({ screenId: screens[0]?.id, audio: !!perms.audio, preset: store.get().quality });
    } catch (e) {
      console.warn('captura', e);
      this._deny(req.conn, 'media');
      this.emit('error', 'media');
      return;
    }
    const s = {
      conn: req.conn, remoteId: req.remoteId, name: req.name, device: req.device, perms, stream, screens,
      screenId: screens[0]?.id, startedAt: Date.now(), unattended, chat: [], code: req.code, quality: store.get().quality,
    };
    this.session = s;
    platform.setControlScreen(s.screenId);
    // Extras para quien ya tiene permiso: impresoras (impresión remota) y red (para despertar este equipo luego).
    const [printers, net] = await Promise.all([platform.printers().catch(() => []), platform.netInfo().catch(() => [])]);
    if (this.session !== s) return;
    this._send(s.conn, {
      t: 'accepted', perms, screens: screens.map(({ id, name }) => ({ id, name })), screen: s.screenId, control: canBeControlled,
      printers: (printers || []).slice(0, 30).map(({ name, label, isDefault }) => ({ name, label, isDefault })),
      wol: (net || []).map(({ mac, broadcast }) => ({ mac, broadcast })),
    });
    s.conn.on('close', () => { if (this.session === s) this.end('remote-closed'); });

    s.call = this.signal.call(s.remoteId, stream, { kind: 'screen' });
    s.call.on('close', () => { if (this.session === s) this.end('media-closed'); });
    s.call.on('error', () => { if (this.session === s) this.end('media-error'); });
    // Ajustes de calidad en cuanto el emisor esté listo.
    const tryQuality = () => applyQuality(s.call.peerConnection, s.quality, { safe: !!s.safe, viewerEdge: s.viewerEdge });
    setTimeout(tryQuality, 800);
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.session === s) this.end('capture-ended'); });
    this._checkCapture(s);

    if (store.get().keepAwake) platform.keepAwake(true);
    this._startClipboardWatch(s);
    this._indicator();
    this.emit('session-start', s);
  }

  reject(req = this.pending) { if (req) this._deny(req.conn, 'rejected'); }

  _sessionMessage(s, msg) {
    if (INPUT_TYPES.has(msg.t)) {
      if (s.perms.control) platform.input(msg);
      return;
    }
    switch (msg.t) {
      case 'chat':
        if (typeof msg.text === 'string' && msg.text.length < 4000) {
          const m = { from: 'remote', text: msg.text, at: Date.now() };
          s.chat.push(m);
          this.emit('chat', m);
        }
        break;
      case 'clip':
        if (s.perms.clipboard && typeof msg.text === 'string' && msg.text.length < 1_000_000) {
          s.lastClip = msg.text;
          platform.clipboardWrite(msg.text);
          this.emit('clipboard', msg.text);
        }
        break;
      case 'clip-request':
        if (s.perms.clipboard) platform.clipboardRead().then((text) => { if (text != null) this._send(s.conn, { t: 'clip', text }); });
        break;
      case 'draw':
        if (s.perms.draw) platform.overlay(msg);
        this.emit('draw', msg);
        break;
      case 'quality':
        s.quality = QUALITY_KEYS.has(msg.preset) ? msg.preset : 'balanced';
        s.safe = false;
        applyQuality(s.call?.peerConnection, s.quality, { viewerEdge: s.viewerEdge });
        platform.setCaptureQuality(s.quality);
        break;
      case 'screen':
        this._switchScreen(s, msg.id);
        break;
      case 'info':
        if (msg.display && Number(msg.display.w) > 0 && Number(msg.display.h) > 0) {
          s.viewerEdge = Math.min(7680, Math.max(Number(msg.display.w), Number(msg.display.h)));
          applyQuality(s.call?.peerConnection, s.quality, { safe: !!s.safe, viewerEdge: s.viewerEdge });
        }
        if (Array.isArray(msg.printers)) s.remotePrinters = msg.printers.filter((x) => x && typeof x.name === 'string').slice(0, 30).map(({ name, label, isDefault }) => ({ name: String(name).slice(0, 200), label: String(label || name).slice(0, 200), isDefault: !!isDefault }));
        break;
      case 'media-fix':
        // Quien mira no consigue ver la imagen: imagen más ligera y, si se puede, otro códec.
        if (!s.call?.peerConnection || s.fixes >= 3) break;
        s.fixes = (s.fixes || 0) + 1;
        s.safe = true;
        if (s.captureBlack) { this._send(s.conn, { t: 'warn', reason: 'capture-black' }); break; }
        applyQuality(s.call.peerConnection, s.quality, { safe: true, viewerEdge: s.viewerEdge }).then(() => switchCodec(s.call.peerConnection));
        break;
      case 'bye':
        this.end('remote-bye');
        break;
      default:
        break;
    }
  }

  /** Si la captura del sistema sale en negro, se repite una vez; si sigue igual, se avisa a los dos lados. */
  async _checkCapture(s, retried = false) {
    if (isAndroidApp) return; // en Android una app protegida sale en negro a propósito
    await new Promise((r) => setTimeout(r, 1500));
    if (this.session !== s) return;
    const black = await isTrackBlack(s.stream?.getVideoTracks()[0]).catch(() => false);
    if (!black || this.session !== s) return;
    if (!retried) {
      await this._switchScreen(s, s.screenId, { force: true });
      this._checkCapture(s, true);
      return;
    }
    s.captureBlack = true;
    this._send(s.conn, { t: 'warn', reason: 'capture-black' });
    this.emit('capture-black', s);
  }

  async _switchScreen(s, id, { force = false } = {}) {
    if (!s.screens.some((x) => x.id === id) || (id === s.screenId && !force)) return;
    try {
      const fresh = await platform.captureScreen({ screenId: id, audio: !!s.perms.audio });
      const track = fresh.getVideoTracks()[0];
      const sender = s.call.peerConnection.getSenders().find((x) => x.track?.kind === 'video');
      await sender.replaceTrack(track);
      s.stream.getTracks().forEach((t) => t.stop());
      s.stream = fresh;
      s.screenId = id;
      platform.setControlScreen(id);
      track.addEventListener('ended', () => { if (this.session === s && s.screenId === id) this.end('capture-ended'); });
      this._send(s.conn, { t: 'screen', id });
      applyQuality(s.call.peerConnection, s.quality, { safe: !!s.safe, viewerEdge: s.viewerEdge });
    } catch (e) { console.warn('cambio de pantalla', e); }
  }

  _attachFiles(conn) {
    const s = this.session;
    s.files = new FileChannel(conn, { canReceive: () => !!this.session?.perms.files });
    s.files.on('progress', (item) => {
      this.emit('file', item);
      if (item.dir === 'in' && item.state === 'done' && item.print && this.session?.perms.files) this.emit('print', item);
    });
  }

  sendFiles(files, opts) {
    const s = this.session;
    if (!s?.files) return false;
    s.files.send(files, opts);
    return true;
  }

  chat(text) {
    const s = this.session;
    if (!s || !text.trim()) return;
    const m = { from: 'me', text: text.trim(), at: Date.now() };
    s.chat.push(m);
    this._send(s.conn, { t: 'chat', text: m.text });
    this.emit('chat', m);
  }

  setPerms(patch) {
    const s = this.session;
    if (!s) return;
    s.perms = { ...s.perms, ...patch, control: (patch.control ?? s.perms.control) && canBeControlled };
    this._send(s.conn, { t: 'perms', perms: s.perms });
    if (!s.perms.draw) platform.overlay({ t: 'draw', clear: true });
    if (!s.perms.control) platform.input({ t: 'reset' });
    this._indicator();
    this.emit('perms', s.perms);
  }

  _startClipboardWatch(s) {
    if (!platform.native) return;
    platform.clipboardRead().then((text) => { s.lastClip = text; });
    s.clipTimer = setInterval(async () => {
      if (this.session !== s || !s.perms.clipboard) return;
      const text = await platform.clipboardRead();
      if (text && text !== s.lastClip && text.length < 1_000_000) {
        s.lastClip = text;
        this._send(s.conn, { t: 'clip', text });
      }
    }, 1200);
  }

  _indicator() {
    const s = this.session;
    platform.indicator(s ? { name: s.name, id: s.remoteId, control: s.perms.control, startedAt: s.startedAt } : null);
  }

  end(reason = 'host-stop') {
    const s = this.session;
    if (!s) return;
    this.session = null;
    clearInterval(s.clipTimer);
    this._send(s.conn, { t: 'bye', reason });
    setTimeout(() => {
      try { s.call?.close(); } catch { /* */ }
      try { s.conn.close(); } catch { /* */ }
      s.files?.close();
    }, 200);
    s.stream?.getTracks().forEach((t) => t.stop());
    platform.keepAwake(false);
    platform.overlay({ t: 'draw', clear: true });
    platform.indicator(null);
    store.addRecent({ id: s.remoteId, name: s.name, dir: 'in', at: s.startedAt, duration: Date.now() - s.startedAt });
    this.emit('session-end', s, reason);
  }
}

const QUALITY_KEYS = new Set(['auto', 'speed', 'balanced', 'quality']);

/** Cambia el vídeo saliente a otro códec ya negociado (p. ej. de VP8 a H.264) sin renegociar. */
async function switchCodec(pc) {
  const sender = pc?.getSenders?.().find((x) => x.track?.kind === 'video');
  if (!sender) return false;
  try {
    const params = sender.getParameters();
    const usable = (params.codecs || []).filter((c) => /^video\/(vp8|vp9|h264|av1)$/i.test(c.mimeType));
    if (usable.length < 2 || !params.encodings?.length) return false;
    const current = params.encodings[0].codec?.mimeType || usable[0].mimeType;
    const next = usable.find((c) => c.mimeType.toLowerCase() !== current.toLowerCase());
    if (!next) return false;
    params.encodings[0].codec = next;
    await sender.setParameters(params);
    return true;
  } catch (e) {
    console.warn('cambio de códec', e);
    return false;
  }
}
