// Señalización y conexiones P2P (PeerJS sobre WebRTC).
import { Peer } from 'peerjs';

export const PEER_PREFIX = 'astrodeck-v1-';
export const peerIdOf = (id) => PEER_PREFIX + id;
export const astroIdOf = (peerId) => String(peerId || '').replace(PEER_PREFIX, '');

export class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] ||= new Set()).add(fn); return () => this._h[ev].delete(fn); }
  emit(ev, ...args) { this._h[ev]?.forEach((fn) => { try { fn(...args); } catch (e) { console.error(e); } }); }
}

export function iceServers(settings) {
  const list = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  const turn = settings.turn || {};
  if (turn.urls) {
    list.push({ urls: turn.urls.split(',').map((s) => s.trim()).filter(Boolean), username: turn.username || undefined, credential: turn.credential || undefined });
  }
  return list;
}

export function peerOptions(settings) {
  const opts = { debug: 1, config: { iceServers: iceServers(settings), sdpSemantics: 'unified-plan' } };
  if (settings.server?.mode === 'custom' && settings.server.host) {
    Object.assign(opts, {
      host: settings.server.host,
      port: Number(settings.server.port) || 443,
      path: settings.server.path || '/',
      secure: !!settings.server.secure,
      key: settings.server.key || 'peerjs',
    });
  }
  return opts;
}

/**
 * Mantiene este dispositivo registrado en el servidor de señalización con su AstroID
 * y reintenta solo si se pierde la conexión.
 */
export class Signal extends Emitter {
  constructor() {
    super();
    this.peer = null;
    this.status = 'offline';
    this._retry = 0;
    this._timer = null;
  }

  start(id, settings) {
    this.stop();
    this.id = id;
    this.settings = settings;
    this._setStatus('connecting');
    const peer = new Peer(peerIdOf(id), peerOptions(settings));
    this.peer = peer;

    peer.on('open', () => { this._retry = 0; this._setStatus('online'); });
    peer.on('connection', (conn) => this.emit('connection', conn));
    peer.on('call', (call) => this.emit('call', call));
    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      this._setStatus('connecting');
      this._schedule(() => { try { peer.reconnect(); } catch { this.start(this.id, this.settings); } });
    });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const type = err?.type || 'unknown';
      this.emit('error', type, err);
      if (['peer-unavailable', 'webrtc', 'negotiation-failed'].includes(type)) return;
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id'].includes(type)) {
        this._setStatus('offline');
        // El ID puede seguir "ocupado" unos segundos tras un cierre brusco: reintentamos con calma.
        this._schedule(() => this.start(this.id, this.settings));
      }
    });
  }

  _schedule(fn) {
    clearTimeout(this._timer);
    const delay = Math.min(30000, 1500 * 2 ** this._retry++);
    this._timer = setTimeout(fn, delay);
  }

  _setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    this.emit('status', s);
  }

  retryNow() { this._retry = 0; this.start(this.id, this.settings); }

  stop() {
    clearTimeout(this._timer);
    if (this.peer) { try { this.peer.destroy(); } catch { /* ya cerrado */ } }
    this.peer = null;
    this._setStatus('offline');
  }

  connect(remoteId, { label = 'ctrl', metadata = {}, serialization = 'json' } = {}) {
    if (!this.peer || this.peer.destroyed) throw new Error('offline');
    return this.peer.connect(peerIdOf(remoteId), { label, metadata, serialization, reliable: true });
  }

  call(remoteId, stream, metadata = {}) {
    return this.peer.call(peerIdOf(remoteId), stream, { metadata });
  }
}

/** Ajusta bitrate / fps / resolución del vídeo saliente. */
export const QUALITY = {
  speed: { maxBitrate: 1_500_000, maxFramerate: 30, scale: 1.5, hint: 'motion' },
  balanced: { maxBitrate: 4_000_000, maxFramerate: 30, scale: 1, hint: 'detail' },
  quality: { maxBitrate: 12_000_000, maxFramerate: 60, scale: 1, hint: 'detail' },
  auto: { maxBitrate: 8_000_000, maxFramerate: 60, scale: 1, hint: 'detail' },
};

export async function applyQuality(pc, preset) {
  const q = QUALITY[preset] || QUALITY.balanced;
  for (const sender of pc?.getSenders?.() || []) {
    if (sender.track?.kind !== 'video') continue;
    try { sender.track.contentHint = q.hint; } catch { /* opcional */ }
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = q.maxBitrate;
    params.encodings[0].maxFramerate = q.maxFramerate;
    params.encodings[0].scaleResolutionDownBy = q.scale;
    params.degradationPreference = q.hint === 'motion' ? 'maintain-framerate' : 'maintain-resolution';
    try { await sender.setParameters(params); } catch (e) { console.warn('setParameters', e); }
  }
}

/** Estadísticas de recepción para el panel de la sesión. */
export class StatsProbe {
  constructor(pc) { this.pc = pc; this.prev = null; }
  async sample() {
    if (!this.pc) return null;
    const report = await this.pc.getStats();
    let video = null; let pair = null; const cands = {};
    report.forEach((s) => {
      if (s.type === 'inbound-rtp' && s.kind === 'video') video = s;
      if (s.type === 'candidate-pair' && (s.nominated || s.selected) && s.state === 'succeeded') pair = s;
      if (s.type === 'local-candidate' || s.type === 'remote-candidate') cands[s.id] = s;
    });
    const now = performance.now();
    const out = { fps: 0, kbps: 0, rtt: null, width: 0, height: 0, relay: false, lost: 0 };
    if (video) {
      out.fps = Math.round(video.framesPerSecond || 0);
      out.width = video.frameWidth || 0;
      out.height = video.frameHeight || 0;
      out.lost = video.packetsLost || 0;
      if (this.prev) out.kbps = Math.round(((video.bytesReceived - this.prev.bytes) * 8) / (now - this.prev.t));
      this.prev = { bytes: video.bytesReceived, t: now };
    }
    if (pair) {
      if (pair.currentRoundTripTime != null) out.rtt = Math.round(pair.currentRoundTripTime * 1000);
      const lc = cands[pair.localCandidateId]; const rc = cands[pair.remoteCandidateId];
      out.relay = lc?.candidateType === 'relay' || rc?.candidateType === 'relay';
    }
    return out;
  }
}
