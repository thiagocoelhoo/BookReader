export const SORT_MODES = new Set(['recent', 'name-asc', 'name-desc', 'added-desc', 'added-asc', 'progress-desc', 'progress-asc', 'pages-asc', 'pages-desc', 'favorites']);
const names = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const number = value => Number.isFinite(value) ? Math.max(0, value) : 0;
const readAt = book => number(book.lastReadAt ?? book.lastOpened);

export function sortLibraryEntries(entries, books, folders, mode, foldersFirst) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const totals = new Map(folders.map(folder => [folder.id, { recent: 0, pages: 0, read: 0, favorites: 0 }]));
  for (const book of books) {
    let id = book.folderId; const visited = new Set();
    const pages = number(book.count), read = Math.min(pages, number(book.page));
    while (byId.has(id) && !visited.has(id)) {
      visited.add(id); const total = totals.get(id);
      total.recent = Math.max(total.recent, readAt(book)); total.pages += pages; total.read += read;
      total.favorites += book.bookmarks?.length ?? 0; id = byId.get(id).parentId;
    }
  }
  const values = entry => {
    const folder = entry.kind === 'folder', item = entry.item, total = totals.get(item.id);
    const pages = folder ? total?.pages ?? 0 : number(item.count);
    return {
      name: folder ? item.name : item.name.replace(/\.(pdf|cbz|cbr)$/i, ''),
      recent: folder ? total?.recent ?? 0 : readAt(item),
      added: number(folder ? item.createdAt : item.addedAt ?? item.lastOpened),
      progress: pages ? Math.min(1, (folder ? total?.read ?? 0 : number(item.page)) / pages) : 0,
      pages, favorites: folder ? total?.favorites ?? 0 : item.bookmarks?.length ?? 0,
    };
  };
  const prepared = entries.map(entry => ({ entry, values: values(entry) }));
  prepared.sort((a, b) => {
    const folder = Number(b.entry.kind === 'folder') - Number(a.entry.kind === 'folder');
    if (foldersFirst && folder) return folder;
    const x = a.values, y = b.values; let result = 0;
    switch (mode) {
      case 'name-asc': result = names.compare(x.name, y.name); break;
      case 'name-desc': result = names.compare(y.name, x.name); break;
      case 'added-desc': result = y.added - x.added; break;
      case 'added-asc': result = x.added - y.added; break;
      case 'progress-desc': result = y.progress - x.progress; break;
      case 'progress-asc': result = x.progress - y.progress; break;
      case 'pages-asc': result = x.pages - y.pages; break;
      case 'pages-desc': result = y.pages - x.pages; break;
      case 'favorites': result = y.favorites - x.favorites; break;
      default: result = y.recent - x.recent;
    }
    return result || names.compare(x.name, y.name) || String(a.entry.item.id).localeCompare(String(b.entry.item.id));
  });
  return prepared.map(({ entry }) => entry);
}
