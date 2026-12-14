import { LibraryCovers } from './library-covers.js';
import { LIBRARY_KEY, ROOT_FOLDER, readLibrary, folderId, folderTrail, insideFolder, canMoveFolder, validFolderName } from './library-folders.js';
import { SORT_MODES, sortLibraryEntries } from './library-sort.js';
import { storage } from './storage.js';
import { getStoredBook, putStoredBook, hasStoredBook, deleteStoredBook, migrateStoredBook } from './book-storage.js';

const DRAG_TYPE = 'application/x-entre-paginas-library';
const icons = {
  move: '<path d="M3 7V4h6l3 3h9v13H3zM8 13h8m-3-3 3 3-3 3"/>',
  rename: '<path d="m4 20 4-1L20 7l-3-3L5 16zM14 7l3 3"/>',
  remove: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  folder: '<path d="M3 7V4h6l3 3h9v13H3z"/>',
};
const svg = icon => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[icon]}</svg>`;
export class Library {
  constructor({ open, pick, demo, beforeHome, inform, importFiles, inspect, busy }) {
    Object.assign(this, { open, pick, demo, beforeHome, inform, importFiles, inspect, busy }); this.active = null; this.lastSaved = '';
    this.saving = 0; this.migrating = true;
    window.addEventListener('library-disk-change', event => { this.pendingExternal = event.detail; this.scheduleDiskChange(); });
    window.addEventListener('library-watch-error', event => this.inform(event.detail, 10000));
    this.covers = new LibraryCovers(document.querySelector('#library')); this.pendingFiles = new Map();
    let saved;
    try { saved = readLibrary(storage); } catch { saved = { books: [], folders: [] }; }
    this.items = saved.books; this.folders = saved.folders; this.currentFolder = ROOT_FOLDER;
    for (const book of this.items) if (!Number.isFinite(book.addedAt)) book.addedAt = Number.isFinite(book.lastOpened) ? book.lastOpened : 0;
    let sorting;
    try { sorting = JSON.parse(storage.getItem('entre-paginas:library-sort')); } catch { /* Use defaults. */ }
    this.sortMode = SORT_MODES.has(sorting?.mode) ? sorting.mode : 'recent'; this.foldersFirst = sorting?.foldersFirst !== false;
    const order = document.querySelector('#library-sort'), first = document.querySelector('#library-folders-first');
    order.value = this.sortMode; first.checked = this.foldersFirst;
    const sortChanged = () => {
      this.sortMode = order.value; this.foldersFirst = first.checked;
      try { storage.setItem('entre-paginas:library-sort', JSON.stringify({ mode: this.sortMode, foldersFirst: this.foldersFirst })); } catch { /* Sorting still works. */ }
      this.applySort();
      this.revealItems();
    };
    order.onchange = first.onchange = sortChanged;
    try { const id = storage.getItem('entre-paginas:last-folder'); if (this.folders.some(folder => folder.id === id)) this.currentFolder = id; } catch { /* Start at root. */ }
    document.querySelector('#library-demo').onclick = () => { this.active = null; this.hasReader = true; demo(); this.hide(); };
    document.querySelector('#open-library').onclick = () => this.show();
    document.querySelector('#library-resume').onclick = () => this.hide();
    document.querySelector('#library-search').addEventListener('input', () => this.filter());
    const libraryElement = document.querySelector('#library');
    libraryElement.addEventListener('dragenter', event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      this.fileDragDepth = (this.fileDragDepth ?? 0) + 1; libraryElement.classList.add('library-file-drag');
    });
    libraryElement.addEventListener('dragleave', event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      this.fileDragDepth = Math.max(0, (this.fileDragDepth ?? 0) - 1);
      if (!this.fileDragDepth) libraryElement.classList.remove('library-file-drag');
    });
    libraryElement.addEventListener('dragover', event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
    });
    libraryElement.addEventListener('drop', event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault(); event.stopPropagation(); this.clearFileDrag();
      void this.importFiles([...event.dataTransfer.files], this.currentFolder);
    });
    addEventListener('dragend', () => this.clearFileDrag());
    addEventListener('blur', () => this.clearFileDrag());
    document.querySelector('#new-library-folder').onclick = () => this.editFolder();
    const diskFolder = document.querySelector('#open-library-folder');
    diskFolder.hidden = !window.desktop?.data;
    diskFolder.onclick = async () => { try { await window.desktop.data.openFolder(); } catch (error) { this.inform(`Não foi possível abrir a pasta: ${error.message}`); } };
    document.querySelector('#folder-editor-close').onclick = () => document.querySelector('#folder-editor').close();
    document.querySelector('#folder-name').oninput = event => event.target.setCustomValidity('');
    document.querySelector('#folder-form').onsubmit = async event => {
      event.preventDefault();
      const input = document.querySelector('#folder-name'), parentId = this.editingFolder ? this.editingFolder.parentId : this.currentFolder;
      const error = validFolderName(this.folders, input.value, parentId, this.editingFolder?.id);
      if (error) { input.setCustomValidity(error); input.reportValidity(); return; }
      await this.ready;
      if (this.organizing) return;
      const previous = this.snapshot(); this.organizing = true;
      if (this.editingFolder) this.editingFolder.name = input.value.trim();
      else this.folders.push({ id: folderId(), name: input.value.trim(), parentId, createdAt: Date.now() });
      const saved = await this.save();
      if (!saved) this.rollback(previous);
      this.organizing = false;
      if (saved) document.querySelector('#folder-editor').close(); this.render();
    };
    document.querySelector('#move-book-close').onclick = () => document.querySelector('#move-book-dialog').close();
    document.querySelector('#move-book-form').onsubmit = async event => {
      event.preventDefault();
      const result = await this.moveEntry(this.moving, document.querySelector('#move-book-destination').value || ROOT_FOLDER);
      if (!result) return;
      document.querySelector('#move-book-dialog').close();
    };
    document.querySelector('#remove-folder-cancel').onclick = () => document.querySelector('#remove-folder-dialog').close();
    document.querySelector('#remove-folder-confirm').onclick = async () => {
      await this.ready;
      if (this.organizing) return;
      const folder = this.removingFolder; if (!folder) return;
      const previous = this.snapshot(); this.organizing = true;
      for (const book of this.items) if (book.folderId === folder.id) book.folderId = folder.parentId;
      // Reparent, do not recursively delete the contents of a folder.
      const children = this.folders.filter(child => child.parentId === folder.id);
      this.folders = this.folders.filter(entry => entry.id !== folder.id);
      for (const child of children) {
        child.parentId = folder.parentId;
        const base = child.name; let suffix = 2;
        while (validFolderName(this.folders, child.name, child.parentId, child.id)) child.name = `${base.slice(0, 90)} (${suffix++})`;
      }
      if (this.currentFolder === folder.id) this.currentFolder = folder.parentId;
      if (!await this.save()) this.rollback(previous);
      this.organizing = false;
      this.saveLocation(); document.querySelector('#remove-folder-dialog').close(); this.render();
    };
    const removal = document.querySelector('#remove-book-dialog');
    if (window.desktop?.data) document.querySelector('#remove-book-storage-detail').textContent = 'Remove o progresso e os favoritos da biblioteca e move a cópia gerenciada para a lixeira da pasta de dados do aplicativo. O arquivo original e as anotações são preservados.';
    document.querySelector('#remove-book-cancel').onclick = () => removal.close();
    document.querySelector('#remove-book-confirm').onclick = async () => {
      const item = this.removing; if (!item) return;
      await this.ready;
      if (this.organizing) return;
      this.organizing = true;
      await this.pendingFiles.get(item.id);
      const previous = this.snapshot();
      removal.close(); this.removing = null;
      this.items = this.items.filter(entry => entry.id !== item.id);
      if (this.active?.id === item.id) this.active = null;
      if (!await this.save()) { this.rollback(previous); this.organizing = false; this.render(); return; }
      this.organizing = false; this.render();
      try { await deleteStoredBook(item.id); }
      catch { this.inform('Histórico removido. Não foi possível remover a cópia do arquivo do armazenamento.'); }
    };
    document.querySelector('#toggle-bookmark').onclick = () => {
      if ((this.pages?.length ?? 0) < 2) this.toggleBookmark();
      else { const panel = document.querySelector('#bookmark-pages'); panel.hidden = !panel.hidden; this.renderBookmarkMenu(); }
    };
    this.render();
    this.covers.dirty = true;
    this.ready = this.migrateFiles();
  }
  snapshot() { return structuredClone({ books: this.items, folders: this.folders, active: this.active?.id, currentFolder: this.currentFolder }); }
  rollback(previous) { this.items = previous.books; this.folders = previous.folders; this.active = this.items.find(item => item.id === previous.active) ?? null; this.currentFolder = previous.currentFolder; }
  scheduleDiskChange() {
    if (this.diskChangeTimer) return;
    this.diskChangeTimer = setTimeout(() => { this.diskChangeTimer = null; this.flushDiskChange(); }, 150);
  }
  flushDiskChange() {
    if (!this.pendingExternal) return;
    if (this.organizing || this.saving || this.migrating || this.pendingFiles.size) { this.scheduleDiskChange(); return; }
    const update = this.pendingExternal; this.pendingExternal = null;
    const activeId = this.active?.id;
    const saved = readLibrary({ getItem: () => JSON.stringify(update) });
    this.items = saved.books; this.folders = saved.folders;
    this.active = this.items.find(item => item.id === activeId) ?? null;
    this.lastSaved = '';
    if (this.currentFolder && !this.folders.some(folder => folder.id === this.currentFolder)) { this.currentFolder = ROOT_FOLDER; this.saveLocation(); }
    this.renderBookmarkMenu(); this.render();
    this.scheduleIndexing();
  }
  scheduleIndexing() {
    if (!this.inspect || !window.desktop?.data || this.indexTimer || this.indexing) return;
    if (!this.items.some(item => item.needsIndex && item.available && !item.pendingOnDisk && !item.missingOnDisk)) return;
    this.indexTimer = setTimeout(() => { this.indexTimer = null; void this.indexExternal(); }, 1500);
  }
  async indexExternal() {
    if (this.organizing || this.migrating || this.saving || this.pendingFiles.size || this.busy?.()) { this.scheduleIndexing(); return; }
    this.flushDiskChange();
    const item = this.items.find(entry => entry.needsIndex && entry.available && !entry.pendingOnDisk && !entry.missingOnDisk);
    if (!item) return;
    this.indexing = true;
    let source, result, error;
    try {
      const file = await getStoredBook(item.id, item.name);
      if (!file) throw new Error('Arquivo indisponível.');
      source = await this.inspect(file);
      const map = await source.get(0), image = map.image;
      const canvas = document.createElement('canvas'); canvas.width = 180; canvas.height = Math.round(180 / source.ratio);
      const context = canvas.getContext('2d');
      if (!map.flipY) { context.translate(0, canvas.height); context.scale(1, -1); }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      result = { count: source.count, cover: canvas.toDataURL('image/jpeg', .7) };
    } catch (failure) { error = failure.message || 'Formato não suportado.'; }
    finally {
      try { await source?.dispose(); } catch (failure) { console.error('Falha ao liberar a indexação:', failure); }
      this.indexing = false;
    }
    this.flushDiskChange();
    const current = this.items.find(entry => entry.id === item.id);
    if (current?.available && !current.pendingOnDisk && !current.missingOnDisk && !this.organizing && !this.busy?.()) {
      Object.assign(current, result ?? { indexError: error }); current.needsIndex = false;
      if (result) delete current.indexError;
      await this.save(); this.render();
    }
    this.scheduleIndexing();
  }
  async migrateFiles() {
    if (!window.desktop?.data) { this.migrating = false; return; }
    const status = document.querySelector('#library-storage-status');
    status.hidden = !this.items.length;
    let failed = 0;
    for (const [index, item] of this.items.entries()) {
      if (item.missingOnDisk || item.pendingOnDisk) continue;
      status.textContent = `Preparando arquivos no disco… ${index + 1}/${this.items.length} · ${item.name}`;
      try { item.available = await migrateStoredBook(item.id); delete item.migrationPending; }
      catch (error) { item.migrationPending = true; failed++; console.error('Falha ao migrar livro:', item.name, error); }
    }
    await this.save();
    status.hidden = !failed;
    if (failed) status.textContent = `${failed} livros com falha na migração. Os originais foram preservados; tente novamente após reiniciar.`;
    if (failed) this.inform(`${failed} livros não puderam ser migrados. As cópias antigas foram preservadas; a migração será tentada novamente ao abrir o app.`, 10000);
    this.migrating = false;
    try { storage.acceptLibrary(await window.desktop.data.watch()); }
    catch (error) { this.inform(`Não foi possível iniciar o monitoramento: ${error.message}`, 10000); }
    this.flushDiskChange(); this.scheduleIndexing();
  }
  async save() {
    this.saving++;
    try {
      if (this.pendingExternal) throw new Error('LIBRARY_CONFLICT: A biblioteca mudou no disco. Aguarde a atualização e tente novamente.');
      await storage.setItem(LIBRARY_KEY, JSON.stringify({ books: this.items, folders: this.folders }));
      // Retire the old metadata only after the complete replacement was saved.
      await storage.removeItem('entre-paginas:library:v1');
      return true;
    } catch (error) {
      this.inform(String(error.message).includes('LIBRARY_CONFLICT') ? 'A biblioteca mudou no disco. Aguarde a atualização e tente novamente.' : 'Não foi possível salvar a biblioteca no disco. Seus dados antigos foram preservados. Reinicie o aplicativo antes de tentar novamente.', 10000); return false;
    } finally { this.saving--; if (this.pendingExternal) this.scheduleDiskChange(); }
  }
  show() {
    if (this.beforeHome() === false) return;
    const entering = !document.body.classList.contains('library-visible');
    this.cancelItemAnimations();
    document.body.classList.add('library-visible'); document.querySelector('#library-resume').hidden = !this.hasReader;
    this.render();
    if (entering) this.revealItems();
  }
  cancelItemAnimations() {
    for (const animation of this.itemAnimations ?? []) animation.cancel();
    this.itemAnimations = []; this.covers.revealAnimations = []; this.covers.dirty = true;
  }
  revealItems() {
    this.cancelItemAnimations();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.covers.draw(); return; }
    const bounds = document.querySelector('#library').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#library-books .library-book:not(.library-add):not([hidden])')].filter(card => {
      const rect = card.getBoundingClientRect();
      return rect.width && rect.bottom > bounds.top && rect.top < bounds.bottom;
    });
    const animations = cards.map((card, index) => card.animate([
      { opacity: 0, transform: 'translateY(18px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 300, delay: Math.min(index * 24, 144), easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }));
    this.itemAnimations = this.covers.revealAnimations = animations;
    this.covers.dirty = true; this.covers.draw();
    Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (this.itemAnimations !== animations) return;
      this.itemAnimations = this.covers.revealAnimations = []; this.covers.dirty = true;
    });
  }
  hide() {
    this.cancelItemAnimations();
    document.body.classList.remove('library-visible'); document.querySelector('#bookmark-pages').hidden = true; document.querySelector('#scene').focus();
  }
  async add(id, file, source, { activate = true, folderId = this.currentFolder } = {}) {
    await this.ready;
    this.flushDiskChange();
    if (this.organizing) throw new Error('Aguarde a organização da biblioteca terminar.');
    if (folderId != null && !this.folders.some(folder => folder.id === folderId)) folderId = ROOT_FOLDER;
    let item = this.items.find(item => item.id === id);
    const previous = this.snapshot();
    if (!item) { item = { id, name: file.name, page: 1, bookmarks: [], count: source.count, folderId, addedAt: Date.now(), lastReadAt: 0 }; this.items.push(item); }
    if (!window.desktop?.data) item.name = file.name;
    item.lastOpened = Date.now(); item.count = source.count;
    item.missingOnDisk = false; item.pendingOnDisk = false; item.needsIndex = false; delete item.indexError;
    if (activate) { item.lastReadAt = Date.now(); this.active = item; this.hasReader = true; this.lastSaved = ''; }
    try {
      const map = await source.get(0), image = map.image;
      const canvas = document.createElement('canvas'); canvas.width = 180; canvas.height = Math.round(180 / source.ratio);
      const c = canvas.getContext('2d');
      if (!map.flipY) { c.translate(0, canvas.height); c.scale(1, -1); }
      c.drawImage(image, 0, 0, canvas.width, canvas.height); item.cover = canvas.toDataURL('image/jpeg', .7);
    } catch { /* A neutral cover is usable if a source cannot be copied. */ }
    if (!await this.save()) { this.rollback(previous); throw new Error('Não foi possível salvar os dados do livro.'); }
    if (activate) this.hide();
    // Do not block opening on a potentially large IndexedDB copy.
    const pending = putStoredBook(id, file).then(() => { item.available = true; this.save(); }).catch(() => {
      item.available = false; this.save(); if (activate) this.inform('Sem espaço para guardar o arquivo. O histórico fica salvo; para reabrir, selecione o arquivo novamente.');
    });
    this.pendingFiles.set(id, pending);
    pending.finally(() => { if (this.pendingFiles.get(id) === pending) this.pendingFiles.delete(id); });
    if (!activate) await pending;
    return item.page;
  }
  async hasStoredFile(id) {
    try { return await hasStoredBook(id); } catch { return false; }
  }
  async restoreFile(id, file) {
    await this.ready; this.flushDiskChange();
    if (this.organizing || this.pendingExternal) return false;
    const item = this.items.find(item => item.id === id); if (!item) return false;
    try {
      item.missingOnDisk = false; item.pendingOnDisk = false;
      if (!await this.save()) return false;
      await putStoredBook(id, file); item.available = true; await this.save(); return true;
    }
    catch { item.available = false; this.save(); return false; }
  }
  update(page, pages = [page]) {
    this.page = page;
    if (String(this.pages) !== String(pages)) { this.pages = pages; this.renderBookmarkMenu(); }
    const marked = !!this.active?.bookmarks?.includes(page);
    document.querySelector('#toggle-bookmark').setAttribute('aria-pressed', String(marked));
    if (!this.active || this.lastSaved === `${this.active.id}:${page}`) return;
    this.active.page = page; this.lastSaved = `${this.active.id}:${page}`; this.save();
  }
  toggleBookmark(page = this.page) {
    if (!this.active) { this.inform('Abra um arquivo para salvar favoritos.'); return; }
    const marks = this.active.bookmarks ||= [], index = marks.indexOf(page);
    if (index < 0) marks.push(page); else marks.splice(index, 1);
    this.save(); this.update(this.page, this.pages); this.renderBookmarkMenu(); this.inform(index < 0 ? `Página ${page} favoritada.` : 'Favorito removido.', 1800);
  }
  renderBookmarkMenu() {
    const panel = document.querySelector('#bookmark-pages'); panel.replaceChildren();
    for (const page of this.pages ?? []) {
      const marked = this.active?.bookmarks?.includes(page), button = document.createElement('button');
      button.textContent = `${marked ? '★' : '☆'} Página ${page}`; button.setAttribute('aria-pressed', String(!!marked));
      button.onclick = () => this.toggleBookmark(page); panel.append(button);
    }
  }
  saveLocation() { try { storage.setItem('entre-paginas:last-folder', this.currentFolder ?? ''); } catch { /* Navigation still works. */ } }
  navigate(id) {
    if (id != null && !this.folders.some(folder => folder.id === id)) return;
    this.currentFolder = id; this.saveLocation(); document.querySelector('#library-search').value = '';
    this.render(); document.querySelector('#library').scrollTop = 0;
    this.revealItems();
    document.querySelector('#library-breadcrumbs [aria-current="page"]')?.focus({ preventScroll: true });
  }
  folderPath(id) { return ['Biblioteca', ...folderTrail(this.folders, id).map(folder => folder.name)].join(' / '); }
  editFolder(folder = null) {
    this.editingFolder = folder;
    document.querySelector('#folder-editor-title').textContent = folder ? 'Renomear pasta' : 'Nova pasta';
    const input = document.querySelector('#folder-name'); input.value = folder?.name ?? ''; input.setCustomValidity('');
    document.querySelector('#folder-editor').showModal(); input.focus(); input.select();
  }
  actionButton(icon, label, handler) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'library-item-action';
    button.innerHTML = svg(icon); button.title = label; button.setAttribute('aria-label', label); button.onclick = handler;
    return button;
  }
  chooseDestination(entry) {
    this.moving = entry;
    const item = (entry.kind === 'folder' ? this.folders : this.items).find(item => item.id === entry.id); if (!item) return;
    document.querySelector('#move-book-name').textContent = item.name;
    document.querySelector('#move-book-error').textContent = '';
    const select = document.querySelector('#move-book-destination'); select.replaceChildren();
    const destinations = [{ id: ROOT_FOLDER, label: 'Biblioteca' }, ...this.folders.filter(folder => entry.kind !== 'folder' || canMoveFolder(this.folders, entry.id, folder.id)).map(folder => ({ id: folder.id, label: this.folderPath(folder.id) })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))];
    for (const destination of destinations) { const option = document.createElement('option'); option.value = destination.id ?? ''; option.textContent = destination.label; select.append(option); }
    select.value = (entry.kind === 'folder' ? item.parentId : item.folderId) ?? '';
    document.querySelector('#move-book-dialog').showModal(); select.focus();
  }
  async moveEntry(entry, destination) {
    await this.ready;
    if (this.organizing) return false;
    if (!entry || (destination != null && !this.folders.some(folder => folder.id === destination))) return false;
    const item = (entry.kind === 'folder' ? this.folders : this.items).find(item => item.id === entry.id); if (!item) return false;
    let error = '';
    if (entry.kind === 'folder') {
      if (!canMoveFolder(this.folders, item.id, destination)) error = 'Uma pasta não pode ser movida para dentro dela mesma.';
      else error = validFolderName(this.folders, item.name, destination, item.id);
    }
    if (error) {
      if (document.querySelector('#move-book-dialog').open) document.querySelector('#move-book-error').textContent = error;
      else this.inform(error);
      return false;
    }
    const previous = this.snapshot(); this.organizing = true;
    if (entry.kind === 'folder') item.parentId = destination; else item.folderId = destination;
    const saved = await this.save(); if (!saved) this.rollback(previous);
    this.organizing = false; this.render();
    if (saved) this.inform(`Movido para ${this.folderPath(destination)}.`, 2000); return saved;
  }
  dragSource(button, entry) {
    button.draggable = true;
    button.addEventListener('dragstart', event => {
      this.dragging = entry; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(entry));
      button.closest('.library-book').classList.add('library-dragging');
    });
    button.addEventListener('dragend', () => {
      this.dragging = null;
      document.querySelectorAll('.library-drop-target, .library-dragging').forEach(element => element.classList.remove('library-drop-target', 'library-dragging'));
    });
  }
  clearFileDrag() {
    this.fileDragDepth = 0; document.querySelector('#library').classList.remove('library-file-drag');
    document.querySelectorAll('.library-drop-target').forEach(element => element.classList.remove('library-drop-target'));
  }
  dropTarget(element, destination) {
    element.addEventListener('dragover', event => {
      if (event.dataTransfer.types.includes('Files')) {
        event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; element.classList.add('library-drop-target'); return;
      }
      if (!this.dragging || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; element.classList.add('library-drop-target');
    });
    element.addEventListener('dragleave', event => { if (!element.contains(event.relatedTarget)) element.classList.remove('library-drop-target'); });
    element.addEventListener('drop', event => {
      if (event.dataTransfer.files.length) {
        event.preventDefault(); event.stopPropagation(); this.clearFileDrag();
        void this.importFiles([...event.dataTransfer.files], destination); return;
      }
      if (!this.dragging || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault(); event.stopPropagation(); element.classList.remove('library-drop-target');
      const entry = this.dragging; this.dragging = null; this.moveEntry(entry, destination);
    });
  }
  renderBreadcrumbs() {
    const nav = document.querySelector('#library-breadcrumbs'); nav.replaceChildren();
    for (const folder of [{ id: ROOT_FOLDER, name: 'Biblioteca' }, ...folderTrail(this.folders, this.currentFolder)]) {
      if (nav.childElementCount) { const separator = document.createElement('span'); separator.textContent = '/'; separator.setAttribute('aria-hidden', 'true'); nav.append(separator); }
      const button = document.createElement('button'); button.type = 'button'; button.textContent = folder.name;
      if (folder.id === this.currentFolder) button.setAttribute('aria-current', 'page');
      button.onclick = () => this.navigate(folder.id); this.dropTarget(button, folder.id); nav.append(button);
    }
  }
  renderFolder(folder, grid, covers) {
    const card = document.createElement('article'); card.className = 'library-book library-folder';
    card.dataset.search = folder.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(); card.dataset.parent = folder.parentId ?? '';
    const open = document.createElement('button'); open.className = 'library-cover library-folder-cover'; open.type = 'button'; open.setAttribute('aria-label', `Abrir pasta ${folder.name}`);
    open.innerHTML = svg('folder'); open.onclick = () => this.navigate(folder.id);
    this.dragSource(open, { kind: 'folder', id: folder.id }); this.dropTarget(card, folder.id);
    const heading = document.createElement('div'); heading.className = 'library-book-heading';
    const name = document.createElement('h2'); name.textContent = folder.name;
    const rename = this.actionButton('rename', `Renomear ${folder.name}`, () => this.editFolder(folder));
    const remove = this.actionButton('remove', `Remover pasta ${folder.name}`, () => {
      this.removingFolder = folder; document.querySelector('#remove-folder-name').textContent = folder.name;
      document.querySelector('#remove-folder-detail').textContent = `Os livros e as subpastas serão movidos para ${this.folderPath(folder.parentId)}. Nenhum livro ou anotação será apagado. Pastas com nomes repetidos receberão um sufixo.`;
      document.querySelector('#remove-folder-dialog').showModal(); document.querySelector('#remove-folder-cancel').focus();
    }); remove.classList.add('library-forget'); heading.append(name, rename, remove);
    const count = document.createElement('p'), books = this.items.filter(book => book.folderId === folder.id).length, folders = this.folders.filter(child => child.parentId === folder.id).length;
    count.textContent = `${folder.missingOnDisk ? 'Pasta ausente · ' : ''}${books} ${books === 1 ? 'livro' : 'livros'}${folders ? ` · ${folders} ${folders === 1 ? 'pasta' : 'pastas'}` : ''}`;
    const location = document.createElement('p'); location.className = 'library-folder-path'; location.textContent = this.folderPath(folder.parentId); location.hidden = true;
    const move = this.actionButton('move', `Mover pasta ${folder.name}`, () => this.chooseDestination({ kind: 'folder', id: folder.id })); move.classList.add('library-folder-move');
    card.append(open, heading, count, location, move); grid.append(card);
    covers.push({ button: open, item: folder, kind: 'folder' });
  }
  render() {
    const grid = document.querySelector('#library-books'); grid.replaceChildren();
    this.renderBreadcrumbs();
    const covers = [];
    for (const folder of [...this.folders].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))) this.renderFolder(folder, grid, covers);
    for (const item of [...this.items].sort((a, b) => b.lastOpened - a.lastOpened)) {
      const card = document.createElement('article'); card.className = 'library-book';
      card.dataset.search = item.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
      card.dataset.parent = item.folderId ?? '';
      const open = document.createElement('button'); open.className = 'library-cover'; open.setAttribute('aria-label', `Continuar ${item.name}`);
      if (item.cover) { const img = document.createElement('img'); img.src = item.cover; img.alt = ''; img.draggable = false; open.append(img); }
      else { const glyph = document.createElement('span'); glyph.textContent = '▤'; open.append(glyph); }
      const resume = async page => {
        try {
          await this.ready;
          this.flushDiskChange();
          const current = this.items.find(entry => entry.id === item.id) ?? item;
          if (current.missingOnDisk || current.pendingOnDisk) { this.inform(current.pendingOnDisk ? 'Aguarde o arquivo terminar de atualizar no disco.' : 'Arquivo não encontrado. Recoloque-o na biblioteca ou selecione uma cópia pelo botão de importar.', 7000); return; }
          const file = await getStoredBook(current.id, current.name);
          if (!file) { this.inform('Selecione novamente este arquivo; o navegador não guardou sua cópia.'); this.pick(); return; }
          await this.open(new File([file], item.name, { type: file.type }), page);
        } catch { this.inform('Arquivo indisponível ou em atualização. Aguarde a biblioteca atualizar ou selecione-o novamente para restaurar a leitura.'); if (!window.desktop?.data) this.pick(); }
      };
      open.onclick = () => resume(item.page);
      this.dragSource(open, { kind: 'book', id: item.id });
      const title = document.createElement('h2'); title.textContent = item.name.replace(/\.(pdf|epub|cbz|cbr)$/i, '');
      const progress = document.createElement('p'); progress.textContent = item.pendingOnDisk ? 'Arquivo em atualização…' : item.missingOnDisk ? 'Arquivo não encontrado no disco' : item.needsIndex ? 'Preparando capa e páginas…' : item.indexError ? `Não foi possível indexar: ${item.indexError}` : `Continuar na página ${item.page} de ${item.count}`;
      const bar = document.createElement('progress'); bar.max = item.count; bar.value = item.page;
      bar.setAttribute('aria-label', `Progresso de leitura de ${item.name}`); bar.title = `${Math.round(item.page / item.count * 100)}% lido`;
      const heading = document.createElement('div'); heading.className = 'library-book-heading'; heading.append(title);
      card.append(open, heading, progress, bar);
      const marks = document.createElement('div'); marks.className = 'library-bookmarks';
      for (const page of [...(item.bookmarks || [])].sort((a,b) => a-b)) { const button = document.createElement('button'); button.textContent = `★ ${page}`; button.title = `Abrir favorito na página ${page}`; button.onclick = () => resume(page); marks.append(button); }
      const remove = document.createElement('button'); remove.className = 'library-forget'; remove.setAttribute('aria-label', `Remover ${item.name} da biblioteca`); remove.title = 'Remover da biblioteca';
      remove.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
      remove.onclick = () => {
        this.removing = item; document.querySelector('#remove-book-name').textContent = item.name;
        document.querySelector('#remove-book-dialog').showModal(); document.querySelector('#remove-book-cancel').focus();
      };
      const move = this.actionButton('move', `Mover ${item.name} para pasta`, () => this.chooseDestination({ kind: 'book', id: item.id }));
      const location = document.createElement('p'); location.className = 'library-folder-path'; location.textContent = this.folderPath(item.folderId); location.hidden = true;
      heading.append(move, remove); card.append(location, marks); grid.append(card);
      covers.push({ button: open, item });
    }
    document.querySelector('#library-empty').hidden = this.items.length > 0;
    const add = document.createElement('article'); add.className = 'library-book library-add';
    const button = document.createElement('button'); button.id = 'library-open'; button.className = 'library-cover library-add-cover';
    button.type = 'button'; button.title = 'Importar livros PDF, EPUB, CBZ ou CBR'; button.setAttribute('aria-label', 'Importar livros'); button.onclick = this.pick;
    button.innerHTML = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    const label = document.createElement('h2'); label.textContent = 'Importar livros'; add.append(button, label); grid.append(add);
    this.coverEntries = covers;
    this.applySort();
    this.filter();
  }
  applySort() {
    if (!this.coverEntries) return;
    const grid = document.querySelector('#library-books'), add = grid.querySelector('.library-add');
    for (const entry of sortLibraryEntries(this.coverEntries, this.items, this.folders, this.sortMode, this.foldersFirst)) grid.insertBefore(entry.button.closest('.library-book'), add);
    this.covers.dirty = true;
  }
  filter() {
    const query = document.querySelector('#library-search').value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    let count = 0;
    const words = query.split(/\s+/);
    for (const card of document.querySelectorAll('.library-book[data-search]')) {
      const parent = card.dataset.parent || ROOT_FOLDER;
      card.hidden = query ? !insideFolder(this.folders, parent, this.currentFolder) || !words.every(word => card.dataset.search.includes(word)) : parent !== this.currentFolder;
      card.querySelector('.library-folder-path').hidden = !query;
      if (!card.hidden) count++;
    }
    const status = document.querySelector('#library-search-status'); status.hidden = !query;
    status.textContent = count ? `${count} ${count === 1 ? 'resultado' : 'resultados'}` : 'Nenhum resultado.';
    const empty = document.querySelector('#library-empty'); empty.hidden = count > 0 || !!query;
    empty.firstElementChild.textContent = this.currentFolder ? 'Pasta vazia.' : 'Nenhum livro ou pasta.';
    this.covers.set(this.coverEntries.filter(({ button }) => !button.closest('[hidden]')));
  }
}
