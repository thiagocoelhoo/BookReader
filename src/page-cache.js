import { ResourceCache } from './resource-cache.js';

export const MAX_CACHED_PAGES = 20;
export const PREVIEW_SIZE = 512;

// At most 20 page records, each with one displayed image and one optional
// upgrade. Old versions are released immediately after the upgrade is ready.
export class PageCache {
  constructor(render) {
    this.records = new Map();
    this.allowed = null;
    this.cache = new ResourceCache((key, signal) => {
      const [page, size] = key.split(':').map(Number);
      return render(page, size, signal);
    }, 1);
  }

  get(page, size = PREVIEW_SIZE, priority = 0) {
    if (this.allowed && !this.allowed.has(page)) return Promise.reject(new DOMException('Página fora do cache', 'AbortError'));
    let record = this.records.get(page);
    if (!record) {
      // Also bound callers that have not supplied a working set yet.
      if (this.records.size >= MAX_CACHED_PAGES) this.records.delete(this.records.keys().next().value);
      record = { size: 0, retired: new Set() }; this.records.set(page, record);
    }
    if (record.size >= size) return Promise.resolve(record.texture);
    if (record.pending && record.pending.size >= size) {
      this.cache.get(record.pending.key, priority);
      return record.pending.promise;
    }
    const key = `${page}:${size}`;
    const pending = { key, size };
    record.pending = pending;
    pending.promise = this.cache.get(key, priority).then(texture => {
      if (this.records.get(page) !== record || record.pending !== pending) throw new DOMException('Renderização substituída', 'AbortError');
      if (record.key) record.retired.add(record.key);
      record.texture = texture; record.size = size; record.key = key; record.pending = null;
      this.trim(); return texture;
    }, error => {
      if (record.pending === pending) record.pending = null;
      throw error;
    });
    this.trim();
    return pending.promise;
  }

  trim() {
    const keys = new Set();
    for (const record of this.records.values()) {
      if (record.key) keys.add(record.key);
      for (const key of record.retired) keys.add(key);
      if (record.pending) keys.add(record.pending.key);
    }
    this.cache.retain(keys);
  }

  acknowledge(page, texture) {
    const record = this.records.get(page);
    if (record?.texture === texture) { record.retired.clear(); this.trim(); }
  }

  setMoving(moving) {
    if (!moving) return;
    for (const record of this.records.values()) if (record.pending?.size > PREVIEW_SIZE) record.pending = null;
    this.trim();
  }

  retain(pages, qualities = null) {
    this.allowed = new Set([...pages].slice(0, MAX_CACHED_PAGES));
    for (const [page, record] of this.records) {
      const background = qualities?.get(page)?.priority < 50;
      if (!this.allowed.has(page) || background && record.size > PREVIEW_SIZE) this.records.delete(page);
    }
    this.trim();
  }

  dispose() { this.records.clear(); this.cache.dispose(); }
}
