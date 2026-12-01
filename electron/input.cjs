// Inyección de ratón y teclado en el equipo anfitrión (solo con permiso de control activo).
const { screen, app } = require('electron');
const path = require('node:path');
const { PortalInput, isWaylandSession } = require('./wayland.cjs');

let robot = null;
try {
  robot = require('@jitsi/robotjs');
  robot.setMouseDelay(0);
  robot.setKeyboardDelay(0);
} catch (e) {
  console.warn('[AstroDeck] control remoto no disponible:', e.message);
}

// En Wayland el control va por el portal de escritorio remoto del sistema; en el resto, robotjs.
const isWayland = isWaylandSession();
let portal = null;
let portalOk = false;
let available = !!robot && !isWayland;

/** Se llama al arrancar: comprueba si hay portal de control en Wayland. */
async function init() {
  if (!isWayland) return available;
  try {
    portal = new PortalInput({ tokenFile: path.join(app.getPath('userData'), 'wayland-remote-desktop.token') });
    portalOk = await portal.probe();
  } catch (e) {
    console.warn('[AstroDeck] portal no disponible:', e.message);
    portalOk = false;
  }
  // Sin portal, robotjs aún sirve para ventanas de XWayland.
  available = portalOk || (!!robot && !!process.env.DISPLAY);
  return available;
}

/** Abre o cierra el permiso de control del sistema (Wayland muestra su propio aviso la primera vez). */
async function prepare(on) {
  if (!portalOk) return true;
  if (on) {
    const ok = await portal.start();
    if (ok && display) portal.setDisplay(display.bounds);
    return ok;
  }
  await portal.stop();
  return true;
}

const CODE_MAP = {
  Enter: 'enter', NumpadEnter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'escape', Space: 'space', Delete: 'delete', Insert: 'insert',
  Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  ShiftLeft: 'shift', ShiftRight: 'right_shift', ControlLeft: 'control', ControlRight: 'right_control', AltLeft: 'alt', AltRight: 'right_alt',
  MetaLeft: 'command', MetaRight: 'command', OSLeft: 'command', OSRight: 'command', CapsLock: 'capslock', PrintScreen: 'printscreen', ContextMenu: 'menu',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  AudioVolumeMute: 'audio_mute', AudioVolumeDown: 'audio_vol_down', AudioVolumeUp: 'audio_vol_up', MediaPlayPause: 'audio_play', MediaTrackNext: 'audio_next', MediaTrackPrevious: 'audio_prev',
  NumLock: 'numpad_lock',
};
const NAMED = new Set([...Object.values(CODE_MAP), ...Array.from({ length: 24 }, (_, i) => `f${i + 1}`), ...Array.from({ length: 10 }, (_, i) => `numpad_${i}`), 'left_control']);
const MODIFIERS = new Set(['shift', 'right_shift', 'control', 'right_control', 'left_control', 'alt', 'right_alt', 'command']);
const BUTTONS = new Set(['left', 'right', 'middle']);

function keyName(code, key) {
  if (CODE_MAP[code]) return CODE_MAP[code];
  let m = /^Key([A-Z])$/.exec(code); if (m) return m[1].toLowerCase();
  m = /^Digit(\d)$/.exec(code); if (m) return m[1];
  m = /^F(\d{1,2})$/.exec(code); if (m) return `f${m[1]}`;
  m = /^Numpad(\d)$/.exec(code); if (m) return `numpad_${m[1]}`;
  if (typeof key === 'string' && key.length === 1) return key.toLowerCase();
  return null;
}

function validKey(k) { return typeof k === 'string' && (NAMED.has(k) || k.length === 1); }

let display = null;
const heldKeys = new Set();
const heldButtons = new Set();
let scrollRest = { x: 0, y: 0 };

function setDisplay(displayId) {
  const all = screen.getAllDisplays();
  display = all.find((d) => String(d.id) === String(displayId)) || screen.getPrimaryDisplay();
  portal?.setDisplay(display.bounds);
  return display;
}

function currentDisplay() {
  if (!display || !screen.getAllDisplays().some((d) => d.id === display.id)) display = screen.getPrimaryDisplay();
  return display;
}

const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));

function toPoint(x, y) {
  const d = currentDisplay();
  const b = d.bounds;
  let p = { x: b.x + clamp(x) * (b.width - 1), y: b.y + clamp(y) * (b.height - 1) };
  if (process.platform === 'win32') p = screen.dipToScreenPoint(p);
  else if (process.platform === 'linux') p = { x: p.x * d.scaleFactor, y: p.y * d.scaleFactor };
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

function scroll(dx, dy) {
  // El espectador manda "muescas" (positivo = hacia abajo). robotjs: positivo = hacia arriba.
  const sx = -Number(dx) || 0; const sy = -Number(dy) || 0;
  if (process.platform === 'win32') return robot.scrollMouse(Math.round(sx * 120), Math.round(sy * 120));
  if (process.platform === 'darwin') return robot.scrollMouse(Math.round(sx * 40), Math.round(sy * 40));
  scrollRest.x += sx; scrollRest.y += sy;
  const ix = Math.trunc(scrollRest.x); const iy = Math.trunc(scrollRest.y);
  scrollRest.x -= ix; scrollRest.y -= iy;
  if (ix || iy) robot.scrollMouse(ix, iy);
}

function handle(msg) {
  if (!available || !msg || typeof msg !== 'object') return;
  if (portalOk) { portal.handle(msg, keyName); return; }
  try {
    switch (msg.t) {
      case 'mm': { const p = toPoint(msg.x, msg.y); robot.moveMouse(p.x, p.y); break; }
      case 'md':
      case 'mu': {
        const b = BUTTONS.has(msg.b) ? msg.b : 'left';
        const p = toPoint(msg.x, msg.y);
        robot.moveMouse(p.x, p.y);
        robot.mouseToggle(msg.t === 'md' ? 'down' : 'up', b);
        if (msg.t === 'md') heldButtons.add(b); else heldButtons.delete(b);
        break;
      }
      case 'wh': scroll(msg.dx, msg.dy); break;
      case 'kd':
      case 'ku': {
        const k = keyName(String(msg.code || ''), msg.key);
        if (!k || !validKey(k)) return;
        robot.keyToggle(k, msg.t === 'kd' ? 'down' : 'up');
        if (msg.t === 'kd') heldKeys.add(k); else heldKeys.delete(k);
        break;
      }
      case 'type':
        if (typeof msg.text === 'string' && msg.text.length && msg.text.length <= 64) robot.typeString(msg.text);
        break;
      case 'combo': {
        const keys = Array.isArray(msg.keys) ? msg.keys.filter(validKey).slice(0, 5) : [];
        if (!keys.length) return;
        const main = keys[keys.length - 1];
        const mods = keys.slice(0, -1).filter((k) => MODIFIERS.has(k));
        if (mods.length) robot.keyTap(main, mods); else robot.keyTap(main);
        break;
      }
      case 'reset': releaseAll(); break;
      default: break;
    }
  } catch (e) {
    console.warn('[AstroDeck] entrada ignorada:', e.message);
  }
}

/** Suelta todo lo que siga pulsado (al terminar la sesión o retirar el permiso). */
function releaseAll() {
  if (!available) return;
  if (portalOk) { portal.releaseAll(); return; }
  for (const k of heldKeys) { try { robot.keyToggle(k, 'up'); } catch { /* */ } }
  for (const b of heldButtons) { try { robot.mouseToggle('up', b); } catch { /* */ } }
  heldKeys.clear();
  heldButtons.clear();
}

module.exports = {
  get available() { return available; },
  get backend() { return portalOk ? 'wayland-portal' : robot ? 'robotjs' : 'none'; },
  init, prepare, handle, setDisplay, currentDisplay, releaseAll, keyName,
};
