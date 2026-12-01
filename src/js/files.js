// Transferencia de archivos por un canal de datos dedicado (binario, fiable y ordenado).
import { Emitter } from './net.js';
import { platform } from './platform.js';

const CHUNK = 64 * 1024;
const HIGH_WATER = 4 * 1024 * 1024;

let seq = 0;
const nextId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

export class FileChannel extends Emitter {
  /** @param conn DataConnection de PeerJS con serialization 'raw' */
  constructor(conn, { canReceive = () => true } = {}) {
    super();
    this.conn = conn;
    this.canReceive = canReceive;
    this.queue = [];
    this.sending = false;
    this.incoming = null;
    conn.on('data', (d) => this._onData(d));
    conn.on('close', () => this._failAll());
  }

  /** @param opts.print { printer, copies } para pedir que el otro lado lo imprima al recibirlo */
  send(files, opts = {}) {
    for (const file of files) {
      const item = { id: nextId(), name: file.name, size: file.size, file, dir: 'out', done: 0, state: 'queued', print: opts.print || null };
      this.queue.push(item);
      this.emit('progress', item);
    }
    this._pump();
  }

  async _pump() {
    if (this.sending) return;
    this.sending = true;
    while (this.queue.length) {
      const item = this.queue.shift();
      try { await this._sendOne(item); } catch (e) {
        item.state = 'failed';
        this.emit('progress', item);
        console.warn('envío fallido', e);
      }
    }
    this.sending = false;
  }

  async _sendOne(item) {
    item.state = 'active';
    this.emit('progress', item);
    this.conn.send(JSON.stringify({ t: 'start', id: item.id, name: item.name, size: item.size, mime: item.file.type || '', print: item.print || undefined }));
    let offset = 0;
    let lastEmit = 0;
    while (offset < item.size) {
      if (!this.conn.open) throw new Error('closed');
      const buf = await item.file.slice(offset, offset + CHUNK).arrayBuffer();
      await this._drain();
      this.conn.send(buf);
      offset += buf.byteLength;
      item.done = offset;
      if (performance.now() - lastEmit > 120) { lastEmit = performance.now(); this.emit('progress', item); }
    }
    this.conn.send(JSON.stringify({ t: 'end', id: item.id }));
    item.state = 'done';
    this.emit('progress', item);
  }

  async _drain() {
    const dc = this.conn.dataChannel;
    const pending = () => (dc?.bufferedAmount || 0) + (this.conn.bufferSize || 0) * CHUNK;
    while (pending() > HIGH_WATER) {
      await new Promise((r) => setTimeout(r, 15));
      if (!this.conn.open) throw new Error('closed');
    }
  }

  async _onData(data) {
    if (typeof data === 'string') {
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (msg.t === 'start') {
        if (!this.canReceive()) {
          this.incoming = { id: msg.id, skip: true };
          this.conn.send(JSON.stringify({ t: 'denied', id: msg.id }));
          return;
        }
        const name = sanitizeName(msg.name);
        const item = { id: msg.id, name, size: Number(msg.size) || 0, dir: 'in', done: 0, state: 'active', print: cleanPrint(msg.print) };
        item.sink = await platform.fileSink(name, item.size);
        this.incoming = item;
        this.emit('progress', item);
      } else if (msg.t === 'end' && this.incoming?.id === msg.id) {
        const item = this.incoming;
        this.incoming = null;
        if (item.skip) return;
        await item._last;
        item.path = await item.sink.close();
        item.blob = item.sink.blob || null;
        item.state = 'done';
        this.emit('progress', item);
      } else if (msg.t === 'denied') {
        this.emit('denied', msg.id);
      }
      return;
    }
    const item = this.incoming;
    if (!item || item.skip) return;
    const buf = data instanceof ArrayBuffer ? data : data.buffer ?? data;
    // Encadenamos las escrituras para mantener el orden aunque el disco sea lento.
    item._last = (item._last || Promise.resolve()).then(() => item.sink.write(buf));
    item.done += buf.byteLength;
    const now = performance.now();
    if (!item._t || now - item._t > 120) { item._t = now; this.emit('progress', item); }
  }

  _failAll() {
    for (const item of this.queue) { item.state = 'failed'; this.emit('progress', item); }
    this.queue = [];
    if (this.incoming && !this.incoming.skip) {
      this.incoming.state = 'failed';
      this.incoming.sink?.abort?.();
      this.emit('progress', this.incoming);
    }
    this.incoming = null;
  }

  close() { try { this.conn.close(); } catch { /* ya cerrado */ } }
}

/** Petición de impresión que llega con un archivo: solo dos campos sencillos. */
export function cleanPrint(p) {
  if (!p || typeof p !== 'object') return null;
  return { printer: typeof p.printer === 'string' ? p.printer.slice(0, 200) : '', copies: Math.min(20, Math.max(1, Number(p.copies) || 1)) };
}

export function sanitizeName(name) {
  const base = String(name || 'archivo').split(/[\\/]/).pop();
  const clean = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '_').slice(0, 180);
  return clean || 'archivo';
}

export function formatBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
