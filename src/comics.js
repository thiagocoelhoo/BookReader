import { texture } from './textures.js';
import { PageCache, PREVIEW_SIZE } from './page-cache.js';

export async function openComic(file, onProgress = () => {}) {
  const worker = new Worker(new URL('./comic-worker.js', import.meta.url), { type: 'module' });
  const pending = new Map(); let nextId = 0, disposed = false;
  worker.onmessage = event => {
    const { id, result, error, progress } = event.data, job = pending.get(id);
    if (!job) { result?.close?.(); return; }
    if (progress) { onProgress(progress); return; }
    pending.delete(id); job.cleanup();
    if (error) job.reject(Object.assign(new Error(error.message), { name: error.name }));
    else job.resolve(result);
  };
  worker.onerror = event => {
    disposed = true; worker.terminate();
    for (const job of pending.values()) { job.cleanup(); job.reject(new Error(event.message || 'Falha no leitor de quadrinhos.')); }
    pending.clear();
  };
  function call(type, data = {}, signal) {
    if (disposed || signal?.aborted) return Promise.reject(new DOMException('Leitura cancelada', 'AbortError'));
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const abort = () => { pending.delete(id); worker.postMessage({ id, type: 'cancel' }); reject(signal.reason); };
      pending.set(id, { resolve, reject, cleanup: () => signal?.removeEventListener('abort', abort) });
      signal?.addEventListener('abort', abort, { once: true });
      worker.postMessage({ id, type, ...data });
    });
  }
  function close() {
    disposed = true; worker.terminate();
    for (const job of pending.values()) { job.cleanup(); job.reject(new DOMException('Livro fechado', 'AbortError')); }
    pending.clear();
  }
  let metadata;
  try { metadata = await call('open', { file }); }
  catch (error) { close(); throw error; }
  const cache = new PageCache(async (index, size, signal) => {
    const bitmap = await call('render', { index, size }, signal);
    if (signal.aborted) { bitmap.close(); signal.throwIfAborted(); }
    return texture(bitmap, size > PREVIEW_SIZE);
  });
  return {
    ...metadata,
    get: (index, size, priority) => cache.get(index, size, priority),
    retain: (indices, qualities) => cache.retain(indices, qualities),
    acknowledge: (index, map) => cache.acknowledge(index, map),
    setMoving: moving => cache.setMoving(moving),
    dispose() { cache.dispose(); close(); },
  };
}
