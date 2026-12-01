import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newer } from '../../src/js/semver.js';

test('compara versiones numéricamente', () => {
  assert.equal(newer('1.1.0', '1.0.0'), true);
  assert.equal(newer('v1.10.0', '1.9.9'), true);
  assert.equal(newer('1.0.0', '1.0.0'), false);
  assert.equal(newer('1.0.9', '1.1.0'), false);
  assert.equal(newer('2.0.0', '1.99.99'), true);
  assert.equal(newer('', '1.0.0'), false);
});
