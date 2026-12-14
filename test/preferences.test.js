import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, sanitizePreferences, readPreferences, limitView, defaultView } from '../src/preferences.js';

test('preferências inválidas voltam aos padrões', () => {
  assert.deepEqual(sanitizePreferences(null), defaults);
  assert.deepEqual(sanitizePreferences({ background: 'red', light: '#xyzxyz', intensity: NaN }), defaults);
  assert.deepEqual(readPreferences({ getItem: () => '{invalid' }), defaults);
  assert.deepEqual(readPreferences({ getItem: () => { throw new Error('bloqueado'); } }), defaults);
});
test('cores são preservadas e intensidade tem limites', () => {
  assert.deepEqual(sanitizePreferences({ background: '#123456', light: '#aBcDeF', intensity: 8 }), { background: '#123456', light: '#aBcDeF', intensity: 2 });
  assert.equal(sanitizePreferences({ intensity: -1 }).intensity, .25);
});
test('câmera nunca fica debaixo ou atrás do livro', () => {
  assert.deepEqual(limitView(-100, -100), { yaw: -1.15, tilt: .08 });
  assert.deepEqual(limitView(100, 100), { yaw: 1.15, tilt: 1.12 });
  assert.deepEqual(limitView(defaultView.yaw, defaultView.tilt), defaultView);
});
