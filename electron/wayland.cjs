// Control remoto en Wayland mediante el portal de escritorio remoto (org.freedesktop.portal.RemoteDesktop).
// En Wayland ninguna aplicación puede mover el ratón de otra por su cuenta: hay que pedírselo al compositor
// (GNOME, KDE…) a través del portal, que muestra su propio aviso para que el usuario lo autorice.
// La autorización se recuerda (restore_token) para no preguntar en cada sesión.
const fs = require('node:fs');

const PORTAL = 'org.freedesktop.portal.Desktop';
const OBJ = '/org/freedesktop/portal/desktop';
const RD = 'org.freedesktop.portal.RemoteDesktop';
const SC = 'org.freedesktop.portal.ScreenCast';
const REQUEST_IFACE = 'org.freedesktop.portal.Request';
const SESSION_IFACE = 'org.freedesktop.portal.Session';

const DEVICE_KEYBOARD = 1;
const DEVICE_POINTER = 2;
const BUTTONS = { left: 0x110, right: 0x111, middle: 0x112 };

// KeyboardEvent.code -> código evdev (linux/input-event-codes.h)
const EVDEV = {
  Escape: 1, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, BracketLeft: 26, BracketRight: 27, Enter: 28, ControlLeft: 29,
  Semicolon: 39, Quote: 40, Backquote: 41, ShiftLeft: 42, Backslash: 43, Comma: 51, Period: 52, Slash: 53, ShiftRight: 54,
  NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58, NumLock: 69, ScrollLock: 70, NumpadSubtract: 74, NumpadAdd: 78,
  NumpadDecimal: 83, IntlBackslash: 86, NumpadEnter: 96, ControlRight: 97, NumpadDivide: 98, PrintScreen: 99, AltRight: 100,
  Home: 102, ArrowUp: 103, PageUp: 104, ArrowLeft: 105, ArrowRight: 106, End: 107, ArrowDown: 108, PageDown: 109, Insert: 110,
  Delete: 111, AudioVolumeMute: 113, AudioVolumeDown: 114, AudioVolumeUp: 115, Pause: 119, MetaLeft: 125, MetaRight: 126,
  OSLeft: 125, OSRight: 126, ContextMenu: 127, MediaTrackNext: 163, MediaPlayPause: 164, MediaTrackPrevious: 165,
};
'1234567890'.split('').forEach((d, i) => { EVDEV[`Digit${d}`] = 2 + i; });
'QWERTYUIOP'.split('').forEach((c, i) => { EVDEV[`Key${c}`] = 16 + i; });
'ASDFGHJKL'.split('').forEach((c, i) => { EVDEV[`Key${c}`] = 30 + i; });
'ZXCVBNM'.split('').forEach((c, i) => { EVDEV[`Key${c}`] = 44 + i; });
for (let i = 1; i <= 10; i++) EVDEV[`F${i}`] = 58 + i;
EVDEV.F11 = 87; EVDEV.F12 = 88;
for (let i = 13; i <= 24; i++) EVDEV[`F${i}`] = 170 + i;
Object.assign(EVDEV, { Numpad7: 71, Numpad8: 72, Numpad9: 73, Numpad4: 75, Numpad5: 76, Numpad6: 77, Numpad1: 79, Numpad2: 80, Numpad3: 81, Numpad0: 82 });

// Nombres de tecla de los atajos (los mismos que usa el modo robotjs) -> evdev
const NAMED = {
  enter: 28, backspace: 14, tab: 15, escape: 1, space: 57, delete: 111, insert: 110, home: 102, end: 107, pageup: 104, pagedown: 109,
  up: 103, down: 108, left: 105, right: 106, shift: 42, right_shift: 54, control: 29, left_control: 29, right_control: 97, alt: 56,
  right_alt: 100, command: 125, capslock: 58, printscreen: 99, menu: 127, '-': 12, '=': 13, '[': 26, ']': 27, '\\': 43, ';': 39,
  "'": 40, ',': 51, '.': 52, '/': 53, '`': 41, audio_mute: 113, audio_vol_down: 114, audio_vol_up: 115, audio_play: 164,
  audio_next: 163, audio_prev: 165, numpad_lock: 69,
};
for (let i = 0; i <= 9; i++) NAMED[String(i)] = EVDEV[`Digit${i}`];
for (const c of 'abcdefghijklmnopqrstuvwxyz') NAMED[c] = EVDEV[`Key${c.toUpperCase()}`];
for (let i = 1; i <= 24; i++) NAMED[`f${i}`] = EVDEV[`F${i}`];
for (let i = 0; i <= 9; i++) NAMED[`numpad_${i}`] = EVDEV[`Numpad${i}`];

/** Carácter -> keysym de X11 (Latin-1 coincide; el resto va en el rango Unicode 0x01000000). */
function keysymOf(ch) {
  const cp = ch.codePointAt(0);
  if (ch === '\n' || ch === '\r') return 0xff0d;
  if (ch === '\t') return 0xff09;
  if (ch === '\b') return 0xff08;
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return 0x01000000 + cp;
}

function isWaylandSession(env = process.env) {
  return process.platform === 'linux' && (env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY);
}

class PortalInput {
  /**
   * @param opts.dbus      módulo dbus-next (inyectable en pruebas)
   * @param opts.busAddress dirección del bus de sesión (pruebas)
   * @param opts.tokenFile dónde guardar el permiso recordado
   */
  constructor({ dbus = require('dbus-next'), busAddress, tokenFile } = {}) {
    this.dbus = dbus;
    this.busAddress = busAddress;
    this.tokenFile = tokenFile;
    this.bus = null;
    this.session = null;
    this.streams = [];
    this.starting = null;
    this.held = { keys: new Set(), buttons: new Set() };
    this.scrollRest = 0;
    this.display = null; // { x, y, width, height } en píxeles lógicos
    this.seq = 0;
  }

  _bus() {
    if (!this.bus) {
      this.bus = this.busAddress ? this.dbus.sessionBus({ busAddress: this.busAddress }) : this.dbus.sessionBus();
      this.bus.on('error', () => { this.bus = null; this.session = null; });
    }
    return this.bus;
  }

  _call(iface, member, signature, body) {
    const { Message } = this.dbus;
    return this._bus().call(new Message({ destination: PORTAL, path: OBJ, interface: iface, member, signature, body }));
  }

  /** ¿Existe el portal y tiene la interfaz RemoteDesktop? */
  async probe(timeout = 1500) {
    try {
      const { Message, Variant } = this.dbus;
      const msg = new Message({
        destination: PORTAL, path: OBJ, interface: 'org.freedesktop.DBus.Properties', member: 'Get', signature: 'ss', body: [RD, 'AvailableDeviceTypes'],
      });
      const reply = await Promise.race([this._bus().call(msg), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeout))]);
      const v = reply.body[0] instanceof Variant ? reply.body[0].value : reply.body[0];
      return (Number(v) & DEVICE_POINTER) !== 0;
    } catch {
      return false;
    }
  }

  /** Llama a un método del portal que responde con una señal Response en un objeto Request. */
  async _request(iface, member, signature, body, optsIndex) {
    const { Variant, MessageType } = this.dbus;
    const bus = this._bus();
    if (!bus.name) await new Promise((r) => { const tick = () => (bus.name ? r() : setTimeout(tick, 10)); tick(); });
    const token = `astrodeck${process.pid}_${++this.seq}`;
    const sender = bus.name.slice(1).replace(/\./g, '_');
    const handle = `/org/freedesktop/portal/desktop/request/${sender}/${token}`;
    body[optsIndex] = { ...body[optsIndex], handle_token: new Variant('s', token) };
    const rule = `type='signal',interface='${REQUEST_IFACE}',member='Response',path='${handle}'`;
    await bus._addMatch(rule);
    const response = new Promise((resolve) => {
      const onMsg = (msg) => {
        if (msg.type !== MessageType.SIGNAL || msg.path !== handle || msg.member !== 'Response') return;
        bus.removeListener('message', onMsg);
        resolve(msg.body);
      };
      bus.on('message', onMsg);
    });
    await this._call(iface, member, signature, body);
    const [code, results] = await response;
    bus._removeMatch?.(rule)?.catch?.(() => {});
    if (code !== 0) throw new Error(code === 1 ? 'cancelled' : 'portal-error');
    const out = {};
    for (const [k, v] of Object.entries(results || {})) out[k] = v instanceof Variant ? v.value : v;
    return out;
  }

  _token() { try { return fs.readFileSync(this.tokenFile, 'utf8').trim(); } catch { return ''; } }
  _saveToken(tok) { if (this.tokenFile && tok) { try { fs.writeFileSync(this.tokenFile, tok, { mode: 0o600 }); } catch { /* */ } } }

  /** Abre la sesión del portal (puede mostrar el diálogo del sistema la primera vez). */
  start() {
    if (this.session) return Promise.resolve(true);
    if (!this.starting) {
      this.starting = this._start().catch((e) => { console.warn('[AstroDeck] portal RemoteDesktop:', e.message); return false; })
        .finally(() => { this.starting = null; });
    }
    return this.starting;
  }

  async _start() {
    const { Variant } = this.dbus;
    const created = await this._request(RD, 'CreateSession', 'a{sv}', [{ session_handle_token: new Variant('s', `astrodeck_s${process.pid}_${this.seq + 1}`) }], 0);
    const session = created.session_handle;
    if (!session) throw new Error('sin sesión');
    const dev = { types: new Variant('u', DEVICE_KEYBOARD | DEVICE_POINTER), persist_mode: new Variant('u', 2) };
    const saved = this._token();
    if (saved) dev.restore_token = new Variant('s', saved);
    await this._request(RD, 'SelectDevices', 'oa{sv}', [session, dev], 1);
    // Con una fuente de ScreenCast en la misma sesión podemos mover el puntero a coordenadas absolutas.
    try {
      await this._request(SC, 'SelectSources', 'oa{sv}', [session, { types: new Variant('u', 1), multiple: new Variant('b', true) }], 1);
    } catch { /* algunos compositores no lo admiten: usaremos movimiento relativo */ }
    const started = await this._request(RD, 'Start', 'osa{sv}', [session, '', {}], 2);
    this._saveToken(started.restore_token);
    this.streams = (started.streams || []).map(([node, props]) => {
      const p = {};
      for (const [k, v] of Object.entries(props || {})) p[k] = v instanceof Variant ? v.value : v;
      return { node, x: p.position?.[0] || 0, y: p.position?.[1] || 0, width: p.size?.[0] || 0, height: p.size?.[1] || 0 };
    });
    this.session = session;
    this.cursor = null;
    return true;
  }

  /** Cierra la sesión del portal (el sistema deja de mostrar que se controla el equipo). */
  async stop() {
    this.releaseAll();
    const session = this.session;
    this.session = null;
    if (!session || !this.bus) return;
    try {
      const { Message } = this.dbus;
      await this.bus.call(new Message({ destination: PORTAL, path: session, interface: SESSION_IFACE, member: 'Close' }));
    } catch { /* ya cerrada */ }
  }

  setDisplay(bounds) { this.display = bounds || null; }

  _stream() {
    if (!this.streams.length) return null;
    const d = this.display;
    if (d) {
      const exact = this.streams.find((s) => s.x === d.x && s.y === d.y);
      if (exact) return exact;
    }
    return this.streams[0];
  }

  _notify(member, signature, args) {
    if (!this.session) return;
    this._call(RD, member, signature, [this.session, {}, ...args]).catch(() => {});
  }

  _move(x, y) {
    const cx = Math.min(1, Math.max(0, Number(x) || 0));
    const cy = Math.min(1, Math.max(0, Number(y) || 0));
    const st = this._stream();
    if (st && st.width) {
      this._notify('NotifyPointerMotionAbsolute', 'oa{sv}udd', [st.node, cx * (st.width - 1), cy * (st.height - 1)]);
      return;
    }
    // Sin flujo de pantalla: movimiento relativo respecto a la última posición conocida.
    const d = this.display || { width: 1920, height: 1080 };
    const target = { x: cx * d.width, y: cy * d.height };
    if (!this.cursor) {
      // Llevamos el puntero a la esquina para tener una referencia.
      this._notify('NotifyPointerMotion', 'oa{sv}dd', [-100000, -100000]);
      this.cursor = { x: 0, y: 0 };
    }
    this._notify('NotifyPointerMotion', 'oa{sv}dd', [target.x - this.cursor.x, target.y - this.cursor.y]);
    this.cursor = target;
  }

  _key(code, down) {
    if (!code) return;
    this._notify('NotifyKeyboardKeycode', 'oa{sv}iu', [code, down ? 1 : 0]);
    if (down) this.held.keys.add(code); else this.held.keys.delete(code);
  }

  /** Mismo formato de mensajes que input.cjs. */
  handle(msg, keyName) {
    if (!this.session || !msg) return;
    switch (msg.t) {
      case 'mm': this._move(msg.x, msg.y); break;
      case 'md':
      case 'mu': {
        const b = BUTTONS[msg.b] || BUTTONS.left;
        this._move(msg.x, msg.y);
        this._notify('NotifyPointerButton', 'oa{sv}iu', [b, msg.t === 'md' ? 1 : 0]);
        if (msg.t === 'md') this.held.buttons.add(b); else this.held.buttons.delete(b);
        break;
      }
      case 'wh': {
        const dy = Number(msg.dy) || 0; const dx = Number(msg.dx) || 0;
        this.scrollRest += dy;
        const steps = Math.trunc(this.scrollRest);
        this.scrollRest -= steps;
        if (steps) this._notify('NotifyPointerAxisDiscrete', 'oa{sv}ui', [0, steps]);
        if (Math.abs(dx) >= 1) this._notify('NotifyPointerAxisDiscrete', 'oa{sv}ui', [1, Math.trunc(dx)]);
        break;
      }
      case 'kd':
      case 'ku': {
        const code = EVDEV[String(msg.code || '')] || NAMED[keyName?.(String(msg.code || ''), msg.key)];
        this._key(code, msg.t === 'kd');
        break;
      }
      case 'type':
        if (typeof msg.text !== 'string' || !msg.text.length || msg.text.length > 64) return;
        for (const ch of msg.text) {
          const sym = keysymOf(ch);
          this._notify('NotifyKeyboardKeysym', 'oa{sv}iu', [sym, 1]);
          this._notify('NotifyKeyboardKeysym', 'oa{sv}iu', [sym, 0]);
        }
        break;
      case 'combo': {
        const codes = (Array.isArray(msg.keys) ? msg.keys : []).slice(0, 5).map((k) => NAMED[k]).filter(Boolean);
        if (!codes.length) return;
        for (const c of codes) this._key(c, true);
        for (const c of [...codes].reverse()) this._key(c, false);
        break;
      }
      case 'reset': this.releaseAll(); break;
      default: break;
    }
  }

  releaseAll() {
    for (const k of this.held.keys) this._notify('NotifyKeyboardKeycode', 'oa{sv}iu', [k, 0]);
    for (const b of this.held.buttons) this._notify('NotifyPointerButton', 'oa{sv}iu', [b, 0]);
    this.held.keys.clear();
    this.held.buttons.clear();
  }
}

module.exports = { PortalInput, isWaylandSession, keysymOf, EVDEV, NAMED };
