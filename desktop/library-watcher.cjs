const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const supported = name => /\.(pdf|epub|cbz|cbr)$/i.test(name);
const identity = stat => `${stat.dev}:${stat.ino}`;
const signature = stat => `${identity(stat)}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;

class LibraryWatcher {
  constructor(store, notify) {
    this.store = store; this.notify = notify; this.cache = new Map(); this.running = false; this.dirty = true;
  }
  async start() {
    if (!this.running) {
      this.running = true;
      try {
        this.watcher = fs.watch(this.store.resolve('biblioteca'), { recursive: true }, () => this.schedule());
        this.watcher.on('error', error => { this.warning(error); this.watcher?.close(); this.watcher = null; });
      } catch (error) { this.warning(error); }
      // Polling also covers missed native events, network mounts, and a
      // library directory that was removed/recreated from outside the app.
      this.poll = setInterval(() => this.schedule(0), 10000); this.poll.unref();
    }
    try { await this.scan(); } catch (error) { this.warning(error); }
  }
  warning(error) {
    const message = `Monitoramento da biblioteca: ${error.message}`;
    if (message !== this.lastWarning) { this.lastWarning = message; this.notify({ error: message }); }
  }
  schedule(delay = 800) {
    if (!this.running) return;
    this.dirty = true;
    if (this.timer || this.scanQueued) return; // Bound work during a long copy/scan.
    this.timer = setTimeout(() => {
      this.timer = null;
      this.scanQueued = true;
      let failed = false;
      void this.store.enqueue(() => this.scan()).catch(error => { failed = true; this.warning(error); }).finally(() => {
        this.scanQueued = false;
        if (this.dirty) this.schedule(failed ? 10000 : 1300);
      });
    }, delay);
    this.timer.unref();
  }
  remember(relative, id) {
    try {
      const stat = fs.statSync(this.store.resolve(relative));
      this.cache.set(relative, { signature: signature(stat), identity: identity(stat), size: stat.size, mtime: stat.mtimeMs, id, since: Date.now() });
    } catch { /* A later scan will handle a concurrently removed file. */ }
  }
  async fingerprint(relative, stat) {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    const handle = await fsp.open(this.store.resolve(relative), flags);
    try {
      const before = await handle.stat();
      if (!before.isFile() || signature(before) !== signature(stat)) return null;
      const size = 65536, positions = [...new Set([0, .25, .5, .75, 1].map(f => Math.max(0, Math.floor((before.size - size) * f))))];
      const hash = createHash('sha256'); hash.update(`sample-v1:${before.size}:`);
      for (const position of positions) {
        const chunk = Buffer.alloc(Math.min(size, before.size - position));
        let offset = 0;
        while (offset < chunk.length) {
          const { bytesRead } = await handle.read(chunk, offset, chunk.length - offset, position + offset);
          if (!bytesRead) return null;
          offset += bytesRead;
        }
        hash.update(chunk);
      }
      if (signature(await handle.stat()) !== signature(before)) return null;
      return hash.digest('hex');
    } finally { await handle.close(); }
  }
  async scan() {
    if (!this.running || !this.dirty || this.store.uploads.size) return;
    this.dirty = false;
    const directories = [], files = [], pending = new Set(), seen = new Set();
    const byInode = new Map([...this.cache.values()].filter(item => item.id).map(item => [item.identity, item]));
    let entries = 0;
    const walk = async (relative, depth = 0) => {
      if (depth > 100) throw new Error('A biblioteca excede 100 níveis de pastas.');
      const children = [];
      try {
        const directory = await fsp.opendir(this.store.resolve(relative));
        for await (const child of directory) {
          if (++entries > 50000) throw new Error('A biblioteca excede 50.000 entradas.');
          children.push(child);
        }
      }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      children.sort((a, b) => a.name.localeCompare(b.name));
      for (const child of children) {
        if (child.isSymbolicLink()) continue;
        const name = path.join(relative, child.name);
        let stat;
        try { stat = await fsp.lstat(this.store.resolve(name)); }
        catch (error) { if (error.code === 'ENOENT') { this.schedule(); continue; } throw error; }
        if (stat.isSymbolicLink()) continue;
        if (stat.isDirectory()) {
          if (directories.length >= 5000) throw new Error('A biblioteca excede 5.000 pastas.');
          directories.push({ path: name, identity: identity(stat) }); await walk(name, depth + 1);
        } else if (stat.isFile() && supported(child.name)) {
          if (files.length + pending.size >= 20000) throw new Error('A biblioteca excede 20.000 livros.');
          seen.add(name);
          const sig = signature(stat), cached = this.cache.get(name), moved = byInode.get(identity(stat));
          let id = cached?.signature === sig ? cached.id : null;
          // A rename changes ctime, but not the inode, length, or mtime.
          if (!id && moved?.size === stat.size && moved.mtime === stat.mtimeMs) id = moved.id;
          if (!id && (!cached || cached.signature !== sig || Date.now() - cached.since < 1200)) {
            if (!cached || cached.signature !== sig) this.cache.set(name, { signature: sig, since: Date.now() });
            pending.add(name); this.schedule(1300); continue;
          }
          if (!id) id = await this.fingerprint(name, stat);
          if (!id) { this.cache.delete(name); pending.add(name); this.schedule(1300); continue; }
          this.cache.set(name, { signature: sig, identity: identity(stat), size: stat.size, mtime: stat.mtimeMs, id, since: Date.now() });
          files.push({ path: name, id });
        }
      }
    };
    try { await walk('biblioteca'); }
    catch (error) { this.dirty = true; throw error; } // Never commit a partial traversal.
    for (const key of this.cache.keys()) if (!seen.has(key)) this.cache.delete(key);
    const old = this.store.library, oldFolders = new Map(old.folders.map(folder => [folder.id, folder]));
    const foldersAtPath = new Map(Object.entries(old.paths.folders).map(([id, relative]) => [relative, id]));
    const foldersByInode = new Map(Object.entries(old.folderIdentity ?? {}).map(([id, inode]) => [inode, id]));
    const booksById = new Map(old.books.map(book => [book.id, book]));
    const presentDirectories = new Set(directories.map(directory => directory.path));
    const filesByDirectory = new Map();
    for (const file of files) {
      const parent = path.dirname(file.path);
      if (!filesByDirectory.has(parent)) filesByDirectory.set(parent, []);
      filesByDirectory.get(parent).push(file);
    }
    const folderIds = new Map([['biblioteca', null]]), usedFolders = new Set(), folders = [], folderPaths = {}, folderIdentity = {};
    for (const directory of directories) {
      let id = foldersByInode.get(directory.identity) ?? foldersAtPath.get(directory.path);
      if (usedFolders.has(id)) id = null;
      if (!id) {
        // On the first upgrade there may be no recorded inode. Infer a moved
        // nonempty folder from the documents that used to belong to it.
        const scores = new Map();
        for (const file of filesByDirectory.get(directory.path) ?? []) {
          const previous = booksById.get(file.id)?.folderId;
          if (previous && !usedFolders.has(previous) && !presentDirectories.has(old.paths.folders[previous])) scores.set(previous, (scores.get(previous) ?? 0) + 1);
        }
        id = [...scores].sort((a, b) => b[1] - a[1])[0]?.[0];
      }
      id ??= randomUUID(); usedFolders.add(id); folderIds.set(directory.path, id);
      const previous = oldFolders.get(id);
      folders.push({ ...previous, id, name: path.basename(directory.path), parentId: folderIds.get(path.dirname(directory.path)) ?? null, createdAt: previous?.createdAt ?? Date.now(), missingOnDisk: false });
      folderPaths[id] = directory.path; folderIdentity[id] = directory.identity;
    }
    // Retain missing folders as historical placeholders for unavailable books.
    for (const folder of old.folders) if (!usedFolders.has(folder.id)) {
      folders.push({ ...folder, missingOnDisk: true }); folderPaths[folder.id] = old.paths.folders[folder.id];
      if (old.folderIdentity?.[folder.id]) folderIdentity[folder.id] = old.folderIdentity[folder.id];
    }
    const candidates = new Map();
    for (const file of files) {
      const previous = candidates.get(file.id), preferred = old.paths.books[file.id];
      if (!previous || file.path === preferred) candidates.set(file.id, file);
    }
    const books = [], bookPaths = {};
    for (const book of old.books) {
      const file = candidates.get(book.id);
      if (file) {
        books.push({ ...book, name: path.basename(file.path), folderId: folderIds.get(path.dirname(file.path)) ?? null, available: true, missingOnDisk: false, pendingOnDisk: false });
        bookPaths[book.id] = file.path; candidates.delete(book.id);
      } else {
        const waiting = pending.has(old.paths.books[book.id]);
        books.push({ ...book, available: false, missingOnDisk: !waiting && !book.migrationPending, pendingOnDisk: waiting }); bookPaths[book.id] = old.paths.books[book.id];
      }
    }
    for (const [id, file] of candidates) {
      books.push({ id, name: path.basename(file.path), folderId: folderIds.get(path.dirname(file.path)) ?? null, page: 1, count: 1, bookmarks: [], addedAt: Date.now(), lastReadAt: 0, lastOpened: 0, available: true, missingOnDisk: false, pendingOnDisk: false, needsIndex: true });
      bookPaths[id] = file.path;
    }
    const neededFolders = new Set();
    for (const book of books) {
      let id = book.folderId;
      while (id && !neededFolders.has(id)) { neededFolders.add(id); id = oldFolders.get(id)?.parentId; }
    }
    const retainedFolders = folders.filter(folder => usedFolders.has(folder.id) || neededFolders.has(folder.id));
    for (const id of Object.keys(folderPaths)) if (!usedFolders.has(id) && !neededFolders.has(id)) { delete folderPaths[id]; delete folderIdentity[id]; }
    if (books.length > 20000 || retainedFolders.length > 5000) throw new Error('O índice da biblioteca excede o limite de livros ou pastas.');
    const next = { ...old, books, folders: retainedFolders, paths: { books: bookPaths, folders: folderPaths }, folderIdentity };
    const sameMap = (a = {}, b = {}) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => b[key] === value);
    if (JSON.stringify({ books, folders: retainedFolders }) !== JSON.stringify({ books: old.books, folders: old.folders }) || !sameMap(bookPaths, old.paths.books) || !sameMap(folderPaths, old.paths.folders) || !sameMap(folderIdentity, old.folderIdentity)) {
      next.revision = (old.revision ?? 0) + 1;
      this.store.atomic('biblioteca.json', next); this.store.library = next;
      this.notify({ books, folders: retainedFolders, revision: next.revision });
    }
  }
  close() { this.running = false; clearTimeout(this.timer); clearInterval(this.poll); this.watcher?.close(); }
}

module.exports = { LibraryWatcher };
