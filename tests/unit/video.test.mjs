// Reglas de tamaño de la imagen y diagnóstico de «no se ve nada».
import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleFor, QUALITY, SAFE_QUALITY } from '../../src/js/quality.js';
import { classify } from '../../src/js/videocheck.js';

test('la imagen nunca supera el tamaño del preset ni el de la pantalla de quien mira', () => {
  assert.equal(scaleFor(3840, 2160, QUALITY.balanced), 2);          // 4K → 1920
  assert.equal(scaleFor(1920, 1080, QUALITY.balanced), 1);          // ya cabe
  assert.equal(scaleFor(3840, 2160, QUALITY.quality), 1);           // sin límite propio…
  assert.equal(scaleFor(3840, 2160, QUALITY.quality, 2400), 1.6);   // …pero sí el del móvil
  assert.equal(scaleFor(3840, 2160, QUALITY.quality, 1280), 2);     // mínimo 1920 para poder hacer zoom
  assert.equal(scaleFor(2560, 1440, SAFE_QUALITY), 2);              // modo seguro → 1280
  assert.equal(scaleFor(0, 0, QUALITY.balanced), 1);                // sin datos de la pista
});

test('diagnóstico de la imagen recibida', () => {
  const st = (o) => ({ bytes: 500000, received: 100, decoded: 100, width: 1920, height: 1080, ...o });
  assert.equal(classify(null, null), 'ok');
  assert.equal(classify(st({ bytes: 0, received: 0, decoded: 0 }), null), 'nodata');
  assert.equal(classify(st({ decoded: 0 }), null), 'decode');
  assert.equal(classify(st({}), 3), 'black');
  assert.equal(classify(st({}), 180), 'ok');
  assert.equal(classify(st({}), null), 'ok');
});
