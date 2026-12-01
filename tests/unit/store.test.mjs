import test from 'node:test';
import assert from 'node:assert/strict';
import { formatId, cleanId, isValidId, randomId, pickColor } from '../../src/js/store.js';

test('los AstroID tienen 9 cifras y se formatean en grupos de 3', () => {
  for (let i = 0; i < 200; i++) assert.ok(isValidId(randomId()));
  assert.equal(formatId('123456789'), '123 456 789');
  assert.equal(cleanId('123 456-789'), '123456789');
  assert.ok(!isValidId('12345678'));
  assert.ok(!isValidId('1234567890'));
});

test('cada ID tiene siempre el mismo color', () => {
  assert.equal(pickColor('123456789'), pickColor('123456789'));
});
