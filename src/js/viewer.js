// Lado espectador: este dispositivo ve y controla otro.
import { Emitter, astroIdOf, StatsProbe } from './net.js';
import { deriveKey, proof, moonCode } from './crypto.js';
import { store } from './store.js';
import { osName } from './platform.js';
import { FileChannel } from './files.js';

const CONNECT_TIMEOUT = 20000;

export class ViewerController extends Emitter {
  constructor(signal) {
    super();
    this.signal = signal;
    this.s = null;
    signal.on('call', (call) => this._onCall(call));
    signal.on('error', (type, err) => {
      if (!this.s || this.s.state === 'live') return;
      if (type === 'peer-unavailable' && String(err?.message || '').includes(this.s.remoteId)) this._fail('not-online');
    });
  }

  get active() { return !!this.s; }

  connect(remoteId) {
    if (this.s) this.disconnect('replaced');
    const me = store.get();
    let conn;
    try {
      conn = this.signal.connect(remoteId, { label: 'ctrl', metadata: { name: me.name, device: osName(), v: 1 } });
    } catch {
      this.emit('ended', 'server-down');
      return;
    }
    const s = { remoteId, conn, state: 'connecting', chat: [], perms: {}, startedAt: 0, remoteName: remoteId };
    this.s = s;
    this.emit('state', s);
    s.timer = setTimeout(() => { if (this.s === s && s.state === 'connecting') this._fail('timeout'); }, CONNECT_TIMEOUT);
    conn.on('open', async () => {
      s.code = await moonCode(conn.peerConnection?.localDescription?.sdp, conn.peerConnection?.remoteDescription?.sdp);
      this.emit('code', s.code);
    });
    conn.on('data', (msg) => this._onData(s, msg));
    conn.on('close', () => { if (this.s === s) this._fail(s.state === 'live' ? 'closed' : 'rejected'); });
    conn.on('error', () => { if (this.s === s) this._fail('closed'); });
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
        s.state = 'accepted';
        s.startedAt = Date.now();
        if (s.pendingRemember) {
          store.upsertFavorite({ id: s.remoteId, alias: store.favorite(s.remoteId)?.alias || s.remoteName, access: s.pendingRemember });
        }
        this._openFiles(s);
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
      s.files.on('progress', (item) => this.emit('file', item));
      s.files.on('denied', () => this.emit('files-denied'));
    });
  }

  sendFiles(files) {
    if (!this.s?.files) return false;
    if (!this.s.perms.files) { this.emit('files-denied'); return false; }
    this.s.files.send(files);
    return true;
  }

  input(msg) { if (this.s?.state === 'live' && this.s.perms.control) this._send(msg); }
  draw(msg) { if (this.s?.state === 'live' && this.s.perms.draw) this._send({ t: 'draw', ...msg }); }
  quality(preset) { this._send({ t: 'quality', preset }); }
  switchScreen(id) { this._send({ t: 'screen', id }); }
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
