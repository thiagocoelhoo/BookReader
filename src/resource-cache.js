function aborted() { return new DOMException('Renderização cancelada', 'AbortError'); }

// Bound concurrent PDF renders, cancel obsolete work, and never let a stale
// completion delete or dispose a newer request for the same page.
export class ResourceCache {
  constructor(load, concurrency = 2) {
    this.load = load;
    this.concurrency = concurrency;
    this.entries = new Map();
    this.queue = [];
    this.running = 0;
    this.closed = false;
  }

  get(key, priority = 0) {
    if (this.closed) return Promise.reject(aborted());
    if (this.entries.has(key)) {
      const entry = this.entries.get(key); entry.priority = Math.max(entry.priority, priority);
      this.queue.sort((a, b) => b.priority - a.priority);
      return entry.promise;
    }
    const entry = { key, priority, controller: new AbortController() };
    entry.promise = new Promise((resolve, reject) => { entry.resolve = resolve; entry.reject = reject; });
    entry.promise.catch(() => {});
    this.entries.set(key, entry);
    this.queue.push(entry);
    this.queue.sort((a, b) => b.priority - a.priority);
    this.drain();
    return entry.promise;
  }

  drain() {
    while (!this.closed && this.running < this.concurrency && this.queue.length) {
      const entry = this.queue.shift();
      if (entry.controller.signal.aborted) continue;
      this.running++;
      Promise.resolve().then(() => this.load(entry.key, entry.controller.signal)).then(value => {
        if (entry.controller.signal.aborted) { value.dispose(); entry.reject(aborted()); }
        else { entry.value = value; entry.resolve(value); }
      }, error => {
        if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
        entry.reject(error);
      }).finally(() => { this.running--; this.drain(); });
    }
  }

  discard(key, entry) {
    if (this.entries.get(key) === entry) this.entries.delete(key);
    entry.controller.abort();
    entry.value?.dispose();
    entry.reject(aborted());
  }

  retain(keys) {
    for (const [key, entry] of this.entries) if (!keys.has(key)) this.discard(key, entry);
    this.queue = this.queue.filter(entry => !entry.controller.signal.aborted);
  }

  dispose() {
    this.closed = true;
    for (const [key, entry] of this.entries) this.discard(key, entry);
    this.queue = [];
  }
}
