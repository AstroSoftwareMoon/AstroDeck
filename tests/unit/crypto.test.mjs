import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKey, proof, safeEqual, fingerprints, moonCode, randomB64, MOON_SYMBOLS } from '../../src/js/crypto.js';

const SDP_A = 'v=0\r\na=fingerprint:sha-256 AA:BB:CC:DD\r\n';
const SDP_B = 'v=0\r\na=fingerprint:sha-256 11:22:33:44\r\n';

test('la clave derivada es determinista y depende de la sal', async () => {
  const salt = randomB64(16);
  const a = await deriveKey('contraseña-secreta', salt, 1000);
  const b = await deriveKey('contraseña-secreta', salt, 1000);
  const c = await deriveKey('contraseña-secreta', randomB64(16), 1000);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('la prueba de acceso solo coincide con la misma clave, desafío y contexto', async () => {
  const salt = randomB64(16);
  const key = await deriveKey('luna-llena-2026', salt, 1000);
  const wrong = await deriveKey('luna-nueva-2026', salt, 1000);
  const nonce = randomB64(24);
  const p1 = await proof(key, nonce, 'astrodeck-auth|111|222');
  assert.ok(safeEqual(p1, await proof(key, nonce, 'astrodeck-auth|111|222')));
  assert.ok(!safeEqual(p1, await proof(wrong, nonce, 'astrodeck-auth|111|222')));
  assert.ok(!safeEqual(p1, await proof(key, randomB64(24), 'astrodeck-auth|111|222')));
  assert.ok(!safeEqual(p1, await proof(key, nonce, 'astrodeck-auth|111|333')), 'no se puede reutilizar contra otro equipo');
});

test('se extraen las huellas DTLS del SDP', () => {
  assert.deepEqual(fingerprints(SDP_A), ['sha-256 AA:BB:CC:DD']);
  assert.deepEqual(fingerprints(''), []);
});

test('el código lunar es igual en los dos extremos y cambia si hay un intermediario', async () => {
  const host = await moonCode(SDP_A, SDP_B);
  const viewer = await moonCode(SDP_B, SDP_A);
  assert.equal(host.length, 4);
  assert.deepEqual(host, viewer);
  host.forEach((s) => assert.ok(MOON_SYMBOLS.includes(s)));
  const mitm = await moonCode(SDP_A, 'a=fingerprint:sha-256 EE:FF:00:11\r\n');
  assert.notDeepEqual(host, mitm);
});
