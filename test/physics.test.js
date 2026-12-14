import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetPoint, smooth, stackStep, layerOffset } from '../src/physics.js';

test('a folha fica plana e legível nas duas extremidades', () => {
  for (const u of [0, .25, .5, 1]) {
    const right = sheetPoint(u, .3, 0, 3, 4);
    const left = sheetPoint(u, .3, 1, 3, 4);
    assert.ok(Math.abs(right[0] - u * 3) < 1e-10);
    assert.ok(Math.abs(left[0] + u * 3) < 1e-10);
    assert.ok(Math.abs(right[2]) < 1e-10);
    assert.ok(Math.abs(left[2]) < 1e-10);
  }
});
test('a lombada não se desloca durante a animação', () => {
  for (let p = 0; p <= 1; p += .05) assert.deepEqual(sheetPoint(0, 0, p, 3, 4), [0, 0, 0]);
});
test('a página levanta e a capa permanece rígida', () => {
  assert.ok(sheetPoint(1, 0, .5, 3, 4)[2] > 2);
  const a = sheetPoint(.5, 0, .35, 3, 4, true);
  const b = sheetPoint(1, 0, .35, 3, 4, true);
  assert.ok(Math.abs(a[0] * 2 - b[0]) < 1e-10);
  assert.ok(Math.abs(a[2] * 2 - b[2]) < 1e-10);
});
test('a interpolação termina sem saltos', () => { assert.equal(smooth(0), 0); assert.equal(smooth(1), 1); assert.equal(smooth(.5), .5); });

test('a folha conserva a largura, não dobra em S e não atravessa a mesa', () => {
  for (const progress of [.01, .1, .25, .5, .75, .9, .99]) {
    let length = 0, previousAngle = -Infinity;
    let previous = sheetPoint(0, 0, progress, 3, 4);
    for (let i = 1; i <= 160; i++) {
      const point = sheetPoint(i / 160, 0, progress, 3, 4);
      const dx = point[0] - previous[0], dz = point[2] - previous[2];
      const angle = Math.atan2(dz, dx);
      assert.ok(angle >= previousAngle - 1e-8);
      assert.ok(point[2] >= 0);
      length += Math.hypot(dx, dz);
      previous = point; previousAngle = angle;
    }
    assert.ok(Math.abs(length - 3) < .0001);
  }
});

test('o meio da virada não antecipa a folha para o lado esquerdo', () => {
  const tip = sheetPoint(1, 0, .5, 3, 4);
  assert.ok(Math.abs(tip[0]) < 1e-10);
  for (const u of [.1, .3, .6, .9]) {
    const a = sheetPoint(u, -.5, .35, 3, 4), b = sheetPoint(u, .5, .35, 3, 4);
    assert.equal(a[0], b[0]); assert.equal(a[2], b[2]);
    assert.equal(b[1] - a[1], 4);
  }
});

test('a curvatura ao voltar é o espelho exato da curvatura ao avançar', () => {
  for (const amount of [.05, .2, .5, .8, .95]) for (const u of [0, .2, .5, .8, 1]) {
    const forward = sheetPoint(u, .25, amount, 3, 4, false, 1);
    const backward = sheetPoint(u, .25, 1 - amount, 3, 4, false, -1);
    assert.ok(Math.abs(forward[0] + backward[0]) < 1e-10);
    assert.ok(Math.abs(forward[2] - backward[2]) < 1e-10);
    assert.equal(forward[1], backward[1]);
  }
});

test('a diferença de altura do miolo permanece pequena mesmo com milhares de folhas', () => {
  for (const count of [3, 13, 50, 500, 5000, 50000]) {
    assert.ok(stackStep(count) * count <= .080000001);
    assert.ok(stackStep(count) > 0);
  }
});

test('folhas simultâneas não ficam coincidentes no meio da virada', () => {
  const count = 500, step = stackStep(count);
  for (const progress of [0, .25, .5, .75, 1]) {
    const a = layerOffset(12, progress, count, step), b = layerOffset(13, progress, count, step);
    assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - step) < 1e-12);
  }
  assert.ok(Math.abs(layerOffset(12, 0, count, step)[1] - (count - 12) * step) < 1e-12);
  assert.ok(Math.abs(layerOffset(12, 1, count, step)[1] - 13 * step) < 1e-12);
});
