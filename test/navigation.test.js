import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Navigation, stateForPage, visiblePages } from '../src/navigation.js';

function finish(nav) {
  for (let i = 0; i < 5000 && nav.animation; i++) nav.update(.02);
  assert.equal(nav.animation, null);
}

test('todos os comandos iniciam folhas independentes sem ultrapassar o livro', () => {
  const nav = new Navigation(30);
  for (let i = 0; i < 12; i++) nav.request(1);
  assert.equal(nav.target, 12);
  assert.equal(nav.turns.size, 12);
  finish(nav); assert.equal(nav.position, 12);
  for (let i = 0; i < 40; i++) nav.request(-1);
  finish(nav); assert.equal(nav.position, 0);
  assert.equal(nav.request(-1), false);
});

test('duas teclas left iniciam duas folhas simultâneas com o intervalo dos toques', () => {
  const nav = new Navigation(40);
  nav.jump(12); nav.request(-1); nav.update(.23); nav.request(-1);
  assert.equal(nav.turns.size, 2);
  const first = nav.turns.get(11), second = nav.turns.get(10);
  assert.equal(first.time, .23); assert.equal(second.time, 0);
  nav.update(.4);
  assert.ok(Math.abs(first.time - second.time - .23) < 1e-10);
  assert.ok(first.amount > second.amount);
  assert.equal(first.duration, 2.1); assert.equal(second.duration, 2.1);
  finish(nav); assert.equal(nav.position, 10);
});

test('segurar inicia folhas sobrepostas e soltar não cria nenhuma folha nova', () => {
  const nav = new Navigation(500);
  nav.request(1);
  for (let i = 0; i < 100; i++) { nav.hold(1); nav.update(.02); }
  assert.ok(nav.turns.size >= 5);
  const expected = nav.target;
  nav.stopHold(); finish(nav);
  assert.equal(nav.position, expected);
});

test('comandos opostos invertem a mesma folha sem salto; stop deixa as já iniciadas terminarem', () => {
  const nav = new Navigation(30);
  nav.request(1); nav.update(.7);
  const progress = nav.animation.progress, bend = nav.animation.bendDirection;
  nav.request(-1);
  assert.ok(Math.abs(nav.animation.progress - progress) < 1e-10);
  assert.equal(nav.animation.bendDirection, bend);
  finish(nav); assert.equal(nav.position, 0);
  for (let i = 0; i < 10; i++) nav.request(1);
  nav.stop(); finish(nav); assert.equal(nav.position, 10);
});

test('salto direto elimina a fila e o arraste mantém prioridade', () => {
  const nav = new Navigation(30);
  nav.request(1); nav.request(1); nav.jump(20);
  assert.equal(nav.animation, null); assert.equal(nav.target, 20);
  assert.equal(nav.beginDrag(-1), true);
  assert.equal(nav.request(1), false);
  nav.animation.drag(.7); nav.release(); finish(nav);
  assert.equal(nav.position, 19);
});

test('numeração do PDF inclui a capa e encontra ambas as faces da folha', () => {
  for (let page = 1; page <= 1000; page++) {
    assert.ok(visiblePages(stateForPage(page, 1000), 1000).includes(page));
  }
  assert.equal(stateForPage(1, 1), 0);
  assert.deepEqual(visiblePages(1, 22), [2]);
  assert.deepEqual(visiblePages(2, 22), [3, 4]);
  assert.deepEqual(visiblePages(13, 22), []);
  for (const page of [0, -1, 23, 1.5, NaN]) assert.throws(() => stateForPage(page, 22), RangeError);
});

test('o relógio dos eventos preserva os intervalos mesmo entre frames lentos', () => {
  let now = 10;
  const nav = new Navigation(30, () => false, () => now);
  nav.request(1); now = 10.35; nav.request(1);
  now = 10.9; nav.update(.001);
  assert.ok(Math.abs(nav.turns.get(0).time - .9) < 1e-10);
  assert.ok(Math.abs(nav.turns.get(1).time - .55) < 1e-10);
});
