import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PointerMotion } from '../src/pointer-motion.js';

test('o cursor reaparece na borda oposta sem descontinuidade no arraste', () => {
  const pointer = new PointerMotion(980, 20);
  pointer.move(60, -50, 1000, 800);
  assert.equal(pointer.x, 40); assert.equal(pointer.y, 770);
  assert.equal(pointer.totalX, 60); assert.equal(pointer.totalY, -50);
  pointer.move(-2100, 1700, 1000, 800);
  assert.equal(pointer.x, 940); assert.equal(pointer.y, 70);
  assert.equal(pointer.totalX, -2040); assert.equal(pointer.totalY, 1650);
});

test('o início da captura preserva o deslocamento já feito pela página', () => {
  const pointer = new PointerMotion(500, 400, -35, 2);
  pointer.move(-40, 10, 1100, 800);
  assert.equal(pointer.totalX, -75); assert.equal(pointer.totalY, 12);
});
