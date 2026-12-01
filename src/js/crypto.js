// Criptografía de AstroDeck (WebCrypto). Funciona igual en navegador, Electron y Node 20+.
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

export function toB64(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomB64(n = 16) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return toB64(a);
}

export const PBKDF2_ITERATIONS = 210000;

/** Deriva una clave de 32 bytes a partir de la contraseña. La contraseña nunca sale del dispositivo. */
export async function deriveKey(password, saltB64, iterations = PBKDF2_ITERATIONS) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations }, base, 256);
  return toB64(bits);
}

/** Prueba de conocimiento: HMAC-SHA256(clave, desafío || contexto). */
export async function proof(keyB64, nonceB64, context = '') {
  const key = await subtle.importKey('raw', fromB64(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const msg = new Uint8Array([...fromB64(nonceB64), ...enc.encode(context)]);
  return toB64(await subtle.sign('HMAC', key, msg));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Huellas DTLS que aparecen en una descripción SDP. */
export function fingerprints(sdp) {
  if (!sdp) return [];
  return [...sdp.matchAll(/a=fingerprint:(\S+) ([0-9A-Fa-f:]+)/g)].map((m) => `${m[1].toLowerCase()} ${m[2].toUpperCase()}`);
}

export const MOON_SYMBOLS = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘', '🪐', '⭐', '☄️', '🚀', '🛰️', '🌌', '🌠', '👽'];

/**
 * Código lunar: 4 símbolos derivados de las huellas DTLS de los dos extremos.
 * Si alguien se interpone en la conexión, las huellas cambian y los símbolos no coinciden.
 */
export async function moonCode(localSdp, remoteSdp) {
  const all = [...new Set([...fingerprints(localSdp), ...fingerprints(remoteSdp)])].sort();
  if (all.length < 2) return null;
  const hash = new Uint8Array(await subtle.digest('SHA-256', enc.encode(all.join('|'))));
  const out = [];
  for (let i = 0; i < 4; i++) {
    const nibble = i % 2 === 0 ? hash[i >> 1] >> 4 : hash[i >> 1] & 15;
    out.push(MOON_SYMBOLS[nibble]);
  }
  return out;
}
