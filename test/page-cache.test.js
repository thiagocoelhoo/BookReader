import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PageCache, MAX_CACHED_PAGES } from '../src/page-cache.js';

const image = size => ({ size, disposed: 0, dispose() { this.disposed++; } });

test('o cache nunca mantém mais de 20 páginas, mesmo sem uma janela explícita', async () => {
  const cache = new PageCache(async (_, size) => image(size));
  const requests = Array.from({ length: 100 }, (_, i) => cache.get(i, 256));
  await Promise.allSettled(requests);
  assert.equal(cache.records.size, MAX_CACHED_PAGES);
  assert.ok(cache.cache.entries.size <= MAX_CACHED_PAGES);
  cache.dispose();
});

test('a prévia permanece viva até a nova resolução ser aplicada na malha', async () => {
  const cache = new PageCache(async (_, size) => image(size));
  const preview = await cache.get(0, 512), high = await cache.get(0, 2048);
  assert.equal(preview.disposed, 0);
  assert.equal(high.size, 2048);
  cache.acknowledge(0, high);
  assert.equal(preview.disposed, 1);
  assert.equal(cache.cache.entries.size, 1);
  cache.dispose(); assert.equal(high.disposed, 1);
});

test('iniciar uma virada cancela a rasterização de alta resolução pendente', async () => {
  const cache = new PageCache((_, size, signal) => size <= 512 ? Promise.resolve(image(size)) : new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  const preview = await cache.get(0, 512);
  const high = cache.get(0, 2048);
  await new Promise(resolve => setImmediate(resolve));
  cache.setMoving(true);
  await assert.rejects(high, { name: 'AbortError' });
  assert.equal(await cache.get(0, 512), preview);
  cache.dispose();
});

test('páginas fora da vista perdem a textura pesada, mas continuam na janela de prévias', async () => {
  const cache = new PageCache(async (_, size) => image(size));
  const high = await cache.get(10, 2048); cache.acknowledge(10, high);
  cache.retain(new Set([10, 11]), new Map([[10, { priority: 5 }], [11, { priority: 100 }]]));
  assert.equal(high.disposed, 1);
  assert.equal((await cache.get(10, 256)).size, 256);
  await assert.rejects(cache.get(40, 256), { name: 'AbortError' });
  cache.dispose();
});
