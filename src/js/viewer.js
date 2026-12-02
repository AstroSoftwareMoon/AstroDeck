// Lado espectador: este dispositivo ve y controla otro.
import { Emitter, astroIdOf, StatsProbe } from './net.js';
import { deriveKey, proof, moonCode } from './crypto.js';
import { store } from './store.js';
import { osName, platform } from './platform.js';
import { FileChannel } from './files.js';

const CONNECT_TIMEOUT = 20000;
const HELLO_TIMEOUT = 5000;

export class ViewerController extends Emitter {
  constructor(signal) {
    super();
    this.signal = signal;
    this.s = null;
  }

  /** Errores del servidor de señalización (los reparte el gestor de pestañas). */
  onSignalError(type, err) {
    if (!this.s || this.s.state === 'live') return;
    if (type === 'peer-unavailable' && String(err?.message || '').includes(this.s.remoteId)) this._fail('not-online');
  }

  get active() { return !!this.s; }

  connect(remoteId) {
    if (this.s) this.disconnect('replaced');
    const s = { remoteId, conn: null, state: 'connecting', chat: [], perms: {}, startedAt: 0, remoteName: remoteId };
    this.s = s;
    if (!this._dial(s)) { this.s = null; this.emit('ended', 'server-down'); return; }
    this.emit('state', s);
    s.timer = setTimeout(() => { if (this.s === s && s.state === 'connecting') this._fail('timeout'); }, CONNECT_TIMEOUT);
  }

  /** Abre el canal de control. Si se abre pero el saludo no llega, se reintenta una vez. */
  _dial(s) {
    const me = store.get();
    let conn;
    try {
      conn = this.signal.connect(s.remoteId, { label: 'ctrl', metadata: { name: me.name, device: osName(), v: 1 } });
    } catch {
      return false;
    }
    s.conn = conn;
    conn.on('open', async () => {
      if (s.conn !== conn) return;
      clearTimeout(s.helloTimer);
      s.helloTimer = setTimeout(() => this._redial(s, conn), HELLO_TIMEOUT);
      s.code = await moonCode(conn.peerConnection?.localDescription?.sdp, conn.peerConnection?.remoteDescription?.sdp);
      if (s.conn === conn) this.emit('code', s.code);
    });
    conn.on('data', (msg) => { if (s.conn === conn) this._onData(s, msg); });
    conn.on('close', () => {
      if (this.s !== s || s.conn !== conn) return;
      // Un canal que se cae antes del saludo suele ser un fallo de red puntual: se reintenta una vez.
      if (!s.hello && this._redial(s, conn)) return;
      this._fail(s.state === 'live' ? 'closed' : 'rejected');
    });
    conn.on('error', () => { if (this.s === s && s.conn === conn) this._fail('closed'); });
    return true;
  }

  _redial(s, conn) {
    if (this.s !== s || s.conn !== conn || s.hello || s.redialed) return false;
    s.redialed = true;
    clearTimeout(s.helloTimer);
    s.conn = null;
    try { conn.close(); } catch { /* */ }
    return this._dial(s);
  }

  _send(msg) {
    const c = this.s?.conn;
    if (c?.open) { try { c.send(msg); } catch { /* canal cerrado */ } }
  }

  async _onData(s, msg) {
    if (this.s !== s || !msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello': {
        clearTimeout(s.timer);
        clearTimeout(s.helloTimer);
        s.hello = msg;
        s.remoteName = String(msg.name || s.remoteId).slice(0, 48);
        s.remoteOs = msg.os;
        s.state = 'waiting';
        const fav = store.favorite(s.remoteId);
        if (msg.unattended && fav?.access?.salt === msg.salt && fav.access.key) {
          await this._sendProof(fav.access.key);
        } else {
          this._send({ t: 'request' });
        }
        this.emit('state', s);
        break;
      }
      case 'accepted':
        s.perms = msg.perms || {};
        s.screens = msg.screens || [];
        s.screen = msg.screen;
        s.control = !!msg.control;
        s.printers = Array.isArray(msg.printers) ? msg.printers.filter((x) => x && typeof x.name === 'string').slice(0, 30) : [];
        if (Array.isArray(msg.wol)) store.setWake(s.remoteId, msg.wol);
        s.state = 'accepted';
        s.startedAt = Date.now();
        if (s.pendingRemember) {
          store.upsertFavorite({ id: s.remoteId, alias: store.favorite(s.remoteId)?.alias || s.remoteName, access: s.pendingRemember });
        }
        this._openFiles(s);
        // Le contamos al anfitrión qué impresoras tenemos (para que pueda mandarnos algo a imprimir).
        // Tamaño real de esta pantalla: el otro equipo no mandará más píxeles de los que se pueden ver aquí.
        const dpr = window.devicePixelRatio || 1;
        const display = { w: Math.round(screen.width * dpr), h: Math.round(screen.height * dpr) };
        this._send({ t: 'info', display });
        platform.printers().then((list) => this._send({ t: 'info', printers: (list || []).slice(0, 30) })).catch(() => {});
        this.emit('state', s);
        break;
      case 'denied':
        this._fail(msg.reason || 'rejected');
        break;
      case 'perms':
        s.perms = msg.perms || {};
        this.emit('perms', s.perms);
        break;
      case 'screen':
        s.screen = msg.id;
        this.emit('screen', msg.id);
        break;
      case 'warn':
        if (msg.reason === 'capture-black') this.emit('warn', 'capture-black');
        break;
      case 'chat':
        if (typeof msg.text === 'string') {
          const m = { from: 'remote', text: msg.text.slice(0, 4000), at: Date.now() };
          s.chat.push(m);
          this.emit('chat', m);
        }
        break;
      case 'clip':
        if (typeof msg.text === 'string') this.emit('clipboard', msg.text);
        break;
      case 'bye':
        this._fail('closed');
        break;
      default:
        break;
    }
  }

  async _sendProof(key) {
    const s = this.s;
    const p = await proof(key, s.hello.nonce, `astrodeck-auth|${s.remoteId}|${store.get().id}`);
    this._send({ t: 'auth', proof: p });
  }

  /** Entrar con contraseña (acceso desatendido). */
  async loginWithPassword(password, remember) {
    const s = this.s;
    if (!s?.hello?.unattended || !s.hello.salt) return false;
    const key = await deriveKey(password, s.hello.salt);
    if (remember) s.pendingRemember = { salt: s.hello.salt, key };
    await this._sendProof(key);
    return true;
  }

  _onCall(call) {
    const s = this.s;
    if (!s || astroIdOf(call.peer) !== s.remoteId) { try { call.close(); } catch { /* */ } return; }
    s.call = call;
    call.answer();
    call.on('stream', (stream) => {
      if (this.s !== s) return;
      s.stream = stream;
      s.state = 'live';
      s.stats = new StatsProbe(call.peerConnection);
      this.emit('stream', stream);
      this.emit('state', s);
    });
    call.on('close', () => { if (this.s === s) this._fail('closed'); });
  }

  _openFiles(s) {
    const conn = this.signal.connect(s.remoteId, { label: 'files', serialization: 'raw' });
    conn.on('open', () => {
      if (this.s !== s) return conn.close();
      s.files = new FileChannel(conn, { canReceive: () => true });
      s.files.on('progress', (item) => {
        this.emit('file', item);
        if (item.dir === 'in' && item.state === 'done' && item.print) this.emit('print', item);
      });
      s.files.on('denied', () => this.emit('files-denied'));
    });
  }

  sendFiles(files, opts) {
    if (!this.s?.files) return false;
    if (!this.s.perms.files) { this.emit('files-denied'); return false; }
    this.s.files.send(files, opts);
    return true;
  }

  input(msg) { if (this.s?.state === 'live' && this.s.perms.control) this._send(msg); }
  draw(msg) { if (this.s?.state === 'live' && this.s.perms.draw) this._send({ t: 'draw', ...msg }); }
  quality(preset) { this._send({ t: 'quality', preset }); }
  switchScreen(id) { this._send({ t: 'screen', id }); }
  /** No se ve la imagen: pide al otro equipo una imagen más ligera / otro códec. */
  requestFix(why) { if (this.s?.state === 'live') this._send({ t: 'media-fix', why: String(why).slice(0, 20) }); }
  sendClipboard(text) { if (this.s?.perms.clipboard) this._send({ t: 'clip', text }); }
  requestClipboard() { if (this.s?.perms.clipboard) this._send({ t: 'clip-request' }); }

  chat(text) {
    if (!this.s || !text.trim()) return;
    const m = { from: 'me', text: text.trim(), at: Date.now() };
    this.s.chat.push(m);
    this._send({ t: 'chat', text: m.text });
    this.emit('chat', m);
  }

  async stats() { return this.s?.stats?.sample(); }

  _fail(reason) {
    const s = this.s;
    if (!s) return;
    this._teardown(s);
    this.emit('ended', reason, s);
  }

  disconnect(reason = 'user') {
    const s = this.s;
    if (!s) return;
    this._send({ t: 'bye' });
    this._teardown(s);
    this.emit('ended', reason, s);
  }

  _teardown(s) {
    this.s = null;
    clearTimeout(s.timer);
    clearTimeout(s.helloTimer);
    if (s.startedAt) {
      store.addRecent({ id: s.remoteId, name: s.remoteName, dir: 'out', at: s.startedAt, duration: Date.now() - s.startedAt, thumb: s.thumb });
    }
    setTimeout(() => {
      try { s.call?.close(); } catch { /* */ }
      try { s.conn?.close(); } catch { /* */ }
      s.files?.close();
    }, 150);
  }
}
