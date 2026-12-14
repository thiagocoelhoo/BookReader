import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ResourceCache } from '../src/resource-cache.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function resource() { return { disposed: 0, dispose() { this.disposed++; } }; }

test('renderizações têm concorrência limitada e pedidos são compartilhados', async () => {
  const pending = new Map();
  const cache = new ResourceCache(key => { const d = deferred(); pending.set(key, d); return d.promise; });
  const a = cache.get(1), b = cache.get(2), c = cache.get(3);
  assert.equal(cache.get(1), a);
  await tick(); assert.equal(pending.size, 2);
  pending.get(1).resolve(resource()); await a; await tick(); assert.equal(pending.size, 3);
  pending.get(2).resolve(resource()); pending.get(3).resolve(resource()); await Promise.all([b, c]); cache.dispose();
});

test('evicção cancela o trabalho obsoleto sem apagar um pedido novo da mesma página', async () => {
  const old = deferred(), next = deferred(); let calls = 0;
  const cache = new ResourceCache(() => calls++ === 0 ? old.promise : next.promise);
  const a = cache.get(1); await tick();
  cache.retain(new Set()); await assert.rejects(a, { name: 'AbortError' });
  const b = cache.get(1); await tick();
  old.reject(new Error('worker antigo')); await tick();
  assert.equal(cache.get(1), b);
  const value = resource(); next.resolve(value); assert.equal(await b, value);
  assert.equal(value.disposed, 0); cache.dispose(); assert.equal(value.disposed, 1);
});

test('uma textura que termina depois de cancelada é liberada', async () => {
  const d = deferred(), value = resource();
  const cache = new ResourceCache(() => d.promise);
  const a = cache.get(1); await tick(); cache.dispose();
  await assert.rejects(a, { name: 'AbortError' });
  d.resolve(value); await tick(); assert.equal(value.disposed, 1);
});

test('trabalho cancelado na fila nunca inicia e erros podem ser tentados novamente', async () => {
  const d = deferred(); let calls = 0;
  const cache = new ResourceCache(() => { calls++; return d.promise; }, 1);
  const a = cache.get(1), b = cache.get(2);
  await tick(); cache.retain(new Set([1])); await assert.rejects(b, { name: 'AbortError' });
  d.reject(new Error('render falhou')); await assert.rejects(a, /render falhou/); await tick();
  assert.equal(calls, 1);
  const retry = cache.get(1); await assert.rejects(retry, /render falhou/); assert.equal(calls, 2);
  cache.dispose();
});

test('uma página exposta passa à frente das prévias na fila de rasterização', async () => {
  const pending = new Map(), calls = [];
  const cache = new ResourceCache(key => { calls.push(key); const d = deferred(); pending.set(key, d); return d.promise; }, 1);
  const a = cache.get(1), b = cache.get(2, 5), c = cache.get(3, 100);
  await tick(); pending.get(1).resolve(resource()); await a; await tick();
  assert.deepEqual(calls, [1, 3]);
  pending.get(3).resolve(resource()); await c; await tick(); pending.get(2).resolve(resource()); await b;
  cache.dispose();
});
