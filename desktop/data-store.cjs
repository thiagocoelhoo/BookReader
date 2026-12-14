const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const LIBRARY = 'entre-paginas:library:v2', NOTES = 'entre-paginas:notes:';
const validKey = key => typeof key === 'string' && key.length <= 512 && /^(entre-paginas:|livo:)/.test(key);
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9-]{1,160}$/.test(id);
const decode = value => { try { return JSON.parse(value); } catch { return value; } };
function segment(value) {
  let name = String(value).normalize('NFKC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (!name || /^\.+$/.test(name)) name = 'Sem nome';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
  while (Buffer.byteLength(name) > 160) name = [...name].slice(0, -1).join('');
  return name;
}

class DataStore {
  constructor(root) {
    this.root = root; this.queue = Promise.resolve(); this.uploads = new Map();
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    this.directory('biblioteca'); this.directory('anotacoes'); this.directory('lixeira'); this.directory('importacoes');
    this.recover();
    this.config = this.read('configuracoes.json', { version: 1, importedLocalStorage: false, values: {} });
    this.library = this.read('biblioteca.json', { version: 1, books: [], folders: [], paths: { books: {}, folders: {} } });
  }
  // No bridge accepts an absolute path. Reject symlinks in every managed path.
  resolve(relative) {
    if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.includes('\0')) throw new Error('Caminho inválido.');
    const full = path.resolve(this.root, relative);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error('Caminho fora dos dados do aplicativo.');
    let current = this.root;
    for (const part of path.relative(this.root, full).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Links simbólicos não são permitidos nos dados gerenciados.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return full;
  }
  directory(relative) { const full = this.resolve(relative); fs.mkdirSync(full, { recursive: true, mode: 0o700 }); return full; }
  read(relative, fallback) {
    try { const full = this.resolve(relative); if (fs.statSync(full).size > 64 * 1024 * 1024) throw new Error('JSON excede o limite de 64 MB.'); return JSON.parse(fs.readFileSync(full, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw new Error(`Não foi possível ler ${relative}: ${error.message}`); }
  }
  atomic(relative, value) {
    const full = this.resolve(relative), temp = this.resolve(`${relative}.${randomUUID()}.tmp`);
    const text = JSON.stringify(value, null, 2);
    if (Buffer.byteLength(text) > 64 * 1024 * 1024) throw new Error('Dados excedem o limite de 64 MB.');
    try {
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(temp, full);
    } finally { try { fs.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }
  enqueue(task) {
    const result = this.queue.then(async () => {
      if (this.failed) throw new Error('Organização pendente no disco. Reinicie o aplicativo para recuperar a operação antes de continuar.');
      try { return await task(); }
      catch (error) { if (fs.existsSync(this.resolve('organizacao-pendente.json'))) this.failed = true; throw error; }
    });
    this.queue = result.catch(() => {}); return result;
  }
  annotationPath(key) { return `anotacoes/${createHash('sha256').update(key.slice(NOTES.length)).digest('hex')}.json`; }
  state() {
    const values = Object.fromEntries(Object.entries(this.config.values).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
    values[LIBRARY] = JSON.stringify({ books: this.library.books, folders: this.library.folders });
    return { values, importedLocalStorage: this.config.importedLocalStorage === true, revision: this.library.revision ?? 0 };
  }
  getNote(documentId) {
    const key = NOTES + documentId;
    if (!validKey(key)) throw new Error('Identificador de anotação inválido.');
    const note = this.read(this.annotationPath(key), null);
    return note ? JSON.stringify(note.items) : null;
  }
  importLegacy(values) {
    if (this.config.importedLocalStorage) return this.state();
    if (!values || typeof values !== 'object' || Object.keys(values).length > 25000) throw new Error('Migração inválida.');
    // Import library last so partial migration can be safely resumed.
    for (const [key, value] of Object.entries(values)) if (key !== LIBRARY && key !== 'entre-paginas:library:v1' && validKey(key)) this.setValue(key, value);
    const library = values[LIBRARY] ?? (values['entre-paginas:library:v1'] ? JSON.stringify({ books: JSON.parse(values['entre-paginas:library:v1']), folders: [] }) : null);
    if (library) this.setValue(LIBRARY, library);
    this.config.importedLocalStorage = true; this.atomic('configuracoes.json', this.config);
    return this.state();
  }
  setValue(key, raw, revision) {
    if (!validKey(key) || (raw !== null && (typeof raw !== 'string' || Buffer.byteLength(raw) > 64 * 1024 * 1024))) throw new Error('Configuração inválida.');
    if (key === LIBRARY) {
      if (raw === null) throw new Error('A biblioteca não pode ser apagada por esta operação.');
      if (revision !== undefined && revision !== (this.library.revision ?? 0)) throw new Error('LIBRARY_CONFLICT: A biblioteca mudou no disco. Aguarde a atualização e tente novamente.');
      this.organize(JSON.parse(raw)); return { revision: this.library.revision };
    }
    if (key.startsWith(NOTES)) {
      const file = this.annotationPath(key);
      if (raw === null) { try { fs.unlinkSync(this.resolve(file)); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
      else { const items = JSON.parse(raw); if (!Array.isArray(items) || items.length > 5000) throw new Error('Anotações inválidas.'); this.atomic(file, { version: 1, documentId: key.slice(NOTES.length), items }); }
      return;
    }
    const next = { ...this.config, values: { ...this.config.values } };
    if (raw === null && !Object.hasOwn(next.values, key)) return;
    if (raw === null) delete next.values[key]; else next.values[key] = decode(raw);
    this.atomic('configuracoes.json', next); this.config = next;
  }
  organize(metadata) {
    const { books, folders } = metadata;
    if (!Array.isArray(books) || !Array.isArray(folders) || books.length > 20000 || folders.length > 5000) throw new Error('Biblioteca inválida.');
    const ids = new Set();
    for (const entry of [...folders, ...books]) {
      if (!validId(entry?.id) || ids.has(entry.id) || typeof entry.name !== 'string' || entry.name.length > 1000) throw new Error('Identificador ou nome inválido.');
      ids.add(entry.id);
    }
    const byFolder = new Map(folders.map(folder => [folder.id, folder]));
    const oldFolders = new Map(this.library.folders.map(folder => [folder.id, folder]));
    const oldBooks = new Map(this.library.books.map(book => [book.id, book]));
    const paths = { books: {}, folders: {} }, occupied = new Set();
    const reserve = (parent, name, id, file = false, preserve = false, unavailable = false) => {
      const ext = file ? path.extname(name) : '', stem = segment(ext ? name.slice(0, -ext.length) : name);
      const oldPath = file ? this.library.paths?.books?.[id] : this.library.paths?.folders?.[id];
      const clean = preserve && oldPath ? path.basename(oldPath) : stem + ext;
      let relative = path.join(parent, clean), index = 1;
      // Already indexed names may legitimately differ only by case on Linux.
      // Saving reading progress must never rename those external files.
      if (preserve && relative === oldPath) { occupied.add(relative.toLowerCase()); return relative; }
      while (occupied.has(relative.toLowerCase()) || (file && !unavailable && fs.existsSync(this.resolve(relative)) && relative !== oldPath)) relative = path.join(parent, `${stem} (${id.slice(0, 12)}${index++ > 1 ? `-${index}` : ''})${ext}`);
      occupied.add(relative.toLowerCase()); return relative;
    };
    const visit = (id, visiting = new Set()) => {
      if (id == null) return 'biblioteca';
      if (Object.hasOwn(paths.folders, id)) return paths.folders[id];
      if (!byFolder.has(id) || visiting.has(id) || visiting.size > 100) throw new Error('Hierarquia de pastas inválida.');
      visiting.add(id); const folder = byFolder.get(id), parent = visit(folder.parentId, visiting); visiting.delete(id);
      return paths.folders[id] = reserve(parent, folder.name, id, false, oldFolders.get(id)?.name === folder.name);
    };
    for (const folder of folders) visit(folder.id);
    const unavailable = book => Boolean(book.missingOnDisk || book.pendingOnDisk || oldBooks.get(book.id)?.missingOnDisk || oldBooks.get(book.id)?.pendingOnDisk);
    for (const book of [...books].sort((a, b) => Number(unavailable(a)) - Number(unavailable(b)))) {
      if (!/\.(pdf|epub|cbz|cbr)$/i.test(book.name)) throw new Error('Formato de livro inválido.');
      paths.books[book.id] = reserve(visit(book.folderId), book.name, book.id, true, oldBooks.get(book.id)?.name === book.name, Boolean(book.missingOnDisk || book.pendingOnDisk));
    }
    const next = { version: 1, revision: (this.library.revision ?? 0) + 1, books, folders, paths, folderIdentity: this.library.folderIdentity ?? {} }, moves = [];
    for (const [id, source] of Object.entries(this.library.paths?.books ?? {})) {
      if (oldBooks.get(id)?.missingOnDisk || oldBooks.get(id)?.pendingOnDisk) continue;
      const destination = paths.books[id] ?? path.join('lixeira', `${randomUUID()}-${path.basename(source)}`);
      if (source !== destination && fs.existsSync(this.resolve(source))) moves.push({ source, destination });
    }
    const journal = { next, moves, oldFolders: Object.values(this.library.paths?.folders ?? {}) };
    if (!moves.length && JSON.stringify(paths.folders) === JSON.stringify(this.library.paths?.folders ?? {})) {
      this.recordFolderIdentity(next); this.atomic('biblioteca.json', next); this.library = next; return;
    }
    this.atomic('organizacao-pendente.json', journal);
    this.finishOrganization(journal); this.library = next;
  }
  finishOrganization(journal) {
    for (const folder of journal.next.folders) if (!folder.missingOnDisk) this.directory(journal.next.paths.folders[folder.id]);
    for (const { source, destination } of journal.moves) {
      const from = this.resolve(source), to = this.resolve(destination);
      this.directory(path.dirname(destination));
      if (fs.existsSync(from)) {
        if (!fs.existsSync(to)) fs.linkSync(from, to); // No overwrite, even on filename collision.
        const a = fs.statSync(from), b = fs.statSync(to);
        if (a.ino !== b.ino || a.dev !== b.dev) throw new Error(`Destino já ocupado: ${destination}`);
        fs.unlinkSync(from);
      } else if (!fs.existsSync(to)) throw new Error(`Arquivo indisponível durante a organização: ${source}`);
    }
    this.recordFolderIdentity(journal.next);
    this.atomic('biblioteca.json', journal.next);
    const retained = new Set(Object.values(journal.next.paths.folders));
    for (const relative of journal.oldFolders.sort((a, b) => b.length - a.length)) {
      if (retained.has(relative)) continue;
      try { fs.rmdirSync(this.resolve(relative)); } catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
    }
    fs.unlinkSync(this.resolve('organizacao-pendente.json'));
  }
  recover() { const journal = this.read('organizacao-pendente.json', null); if (journal) this.finishOrganization(journal); }
  recordFolderIdentity(library) {
    const identities = {};
    const missing = new Set(library.folders.filter(folder => folder.missingOnDisk).map(folder => folder.id));
    for (const [id, relative] of Object.entries(library.paths.folders)) {
      if (missing.has(id)) { if (library.folderIdentity?.[id]) identities[id] = library.folderIdentity[id]; continue; }
      try { const stat = fs.statSync(this.resolve(relative)); identities[id] = `${stat.dev}:${stat.ino}`; }
      catch (error) { if (error.code !== 'ENOENT') throw error; if (library.folderIdentity?.[id]) identities[id] = library.folderIdentity[id]; }
    }
    library.folderIdentity = identities;
  }
  bookPath(id) {
    if (!validId(id)) throw new Error('Identificador inválido.');
    const book = this.library.books.find(item => item.id === id);
    if (book?.missingOnDisk || book?.pendingOnDisk) return null;
    const relative = this.library.paths.books[id];
    if (!relative) return null;
    const full = this.resolve(relative);
    try { return fs.statSync(full).isFile() ? full : null; } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  beginBook(id, size) {
    if (!validId(id) || !this.library.paths.books[id] || !Number.isSafeInteger(size) || size < 0) throw new Error('Importação inválida.');
    if (this.bookPath(id)) return { exists: true };
    const book = this.library.books.find(item => item.id === id);
    if (book?.missingOnDisk || book?.pendingOnDisk) throw new Error('O arquivo mudou ou foi removido no disco. Selecione-o novamente para restaurar este livro.');
    if (this.uploads.size >= 2) throw new Error('Há importações demais em andamento.');
    const token = randomUUID(), relative = `importacoes/${token}.part`, fd = fs.openSync(this.resolve(relative), 'wx', 0o600);
    this.uploads.set(token, { id, size, written: 0, relative, fd }); return { token };
  }
  appendBook(token, data) {
    const upload = this.uploads.get(token);
    if (!upload || !(data instanceof Uint8Array) || data.byteLength > 4 * 1024 * 1024 || upload.written + data.byteLength > upload.size) throw new Error('Bloco de importação inválido.');
    let offset = 0;
    while (offset < data.byteLength) offset += fs.writeSync(upload.fd, data, offset, data.byteLength - offset);
    upload.written += data.byteLength;
  }
  finishBook(token) {
    const upload = this.uploads.get(token);
    if (!upload || upload.written !== upload.size) throw new Error('Arquivo incompleto.');
    const relative = this.library.paths.books[upload.id];
    if (!relative) throw new Error('Livro removido durante a importação.');
    this.directory(path.dirname(relative));
    fs.fsyncSync(upload.fd); fs.closeSync(upload.fd); upload.fd = null;
    fs.linkSync(this.resolve(upload.relative), this.resolve(relative));
    fs.unlinkSync(this.resolve(upload.relative)); this.uploads.delete(token);
  }
  abortBook(token) {
    const upload = this.uploads.get(token); if (!upload) return;
    if (upload.fd !== null) fs.closeSync(upload.fd);
    try { fs.unlinkSync(this.resolve(upload.relative)); } finally { this.uploads.delete(token); }
  }
  close() { for (const token of this.uploads.keys()) this.abortBook(token); }
}

module.exports = { DataStore };
