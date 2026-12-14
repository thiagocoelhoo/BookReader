import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PageTurn } from '../src/turn.js';
import { restingArch } from '../src/physics.js';

test('a página acompanha o arraste e para enquanto o ponteiro está parado', () => {
  const turn = new PageTurn(1, 1, true);
  turn.drag(.35);
  assert.equal(turn.progress, .35);
  assert.equal(turn.advance(10), false);
  assert.equal(turn.progress, .35);
  turn.drag(.15); assert.equal(turn.progress, .15);
  turn.drag(2); assert.equal(turn.progress, 1);
  turn.drag(-2); assert.equal(turn.progress, 0);
});
test('soltar antes da metade devolve a folha sem saltar de posição', () => {
  const turn = new PageTurn(1, 1, true);
  turn.drag(.35); turn.release(); turn.advance(0);
  assert.equal(turn.amount, .35);
  assert.equal(turn.target, 0);
  assert.equal(turn.advance(3), true);
  assert.equal(turn.amount, 0);
});
test('a virada completa em ambos os sentidos depois da metade', () => {
  for (const direction of [1, -1]) {
    const turn = new PageTurn(2, direction, true);
    turn.drag(.65); turn.release();
    assert.equal(turn.target, 1);
    assert.equal(turn.advance(2), true);
    assert.equal(turn.progress, direction > 0 ? 1 : 0);
  }
});
test('cancelar desfaz até um arraste longo', () => {
  const turn = new PageTurn(1, -1, true);
  turn.drag(.9); turn.release(false); turn.advance(2);
  assert.equal(turn.progress, 1);
});
test('cliques e teclado continuam animando sem arraste', () => {
  const turn = new PageTurn(1, 1);
  assert.equal(turn.advance(.5), false);
  assert.ok(turn.amount > 0 && turn.amount < 1);
  assert.equal(turn.advance(2), true);
  assert.equal(turn.amount, 1);
});
test('a curvatura aparece no livro aberto, mas não atravessa capas fechadas', () => {
  for (const p of [0, 1]) {
    assert.equal(restingArch(.4, p, 0, 3.8), 0);
    assert.ok(restingArch(.4, p, 1, 3.8) > .15);
    assert.equal(restingArch(0, p, 1, 3.8), 0);
    assert.ok(Math.abs(restingArch(1, p, 1, 3.8)) < 1e-10);
  }
  assert.ok(Math.abs(restingArch(.4, .5, 1, 3.8)) < 1e-12);
});

test('virada automática e assentamento têm mais tempo para desacelerar', () => {
  const turn = new PageTurn(1, 1);
  assert.equal(turn.advance(1.5), false);
  assert.ok(turn.duration >= 2);
  const drag = new PageTurn(1, 1, true);
  drag.drag(.5); drag.release();
  assert.ok(drag.duration >= 1);
  assert.equal(drag.advance(.6), false);
});
