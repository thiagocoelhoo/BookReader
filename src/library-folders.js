export const LIBRARY_KEY = 'entre-paginas:library:v2';
export const ROOT_FOLDER = null;
export const folderId = () => globalThis.crypto?.randomUUID?.() ?? `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function readLibrary(storage) {
  let saved;
  try { saved = JSON.parse(storage.getItem(LIBRARY_KEY)); } catch { /* Try the old library below. */ }
  if (!saved || !Array.isArray(saved.books)) {
    try { saved = { books: JSON.parse(storage.getItem('entre-paginas:library:v1')), folders: [] }; } catch { saved = {}; }
  }
  const books = (Array.isArray(saved.books) ? saved.books : []).filter(book => book && typeof book.id === 'string' && typeof book.name === 'string');
  const ids = new Set();
  const folders = (Array.isArray(saved.folders) ? saved.folders : []).filter(folder => {
    if (!folder || typeof folder.id !== 'string' || !folder.id || ids.has(folder.id) || typeof folder.name !== 'string' || !folder.name.trim()) return false;
    ids.add(folder.id); return true;
   }).map(folder => ({ id: folder.id, name: folder.name.slice(0, 1000), parentId: folder.parentId ?? ROOT_FOLDER, createdAt: Number.isFinite(folder.createdAt) ? Math.max(0, folder.createdAt) : 0, missingOnDisk: folder.missingOnDisk === true }));
  for (const folder of folders) {
    if (!ids.has(folder.parentId) || !canMoveFolder(folders, folder.id, folder.parentId)) folder.parentId = ROOT_FOLDER;
  }
  for (const book of books) if (!ids.has(book.folderId)) book.folderId = ROOT_FOLDER;
  return { books, folders };
}

export function folderTrail(folders, id) {
  const trail = [], visited = new Set();
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  while (id != null && byId.has(id) && !visited.has(id)) {
    visited.add(id); const folder = byId.get(id); trail.unshift(folder); id = folder.parentId;
  }
  return trail;
}

export function insideFolder(folders, parentId, ancestorId) {
  return ancestorId == null || parentId === ancestorId || folderTrail(folders, parentId).some(folder => folder.id === ancestorId);
}

export function canMoveFolder(folders, id, parentId) {
  if (parentId == null) return true;
  return folders.some(folder => folder.id === parentId) && !insideFolder(folders, parentId, id);
}

export function validFolderName(folders, name, parentId, ownId = null) {
  const trimmed = name.trim();
  if (!trimmed) return 'Informe o nome da pasta.';
  if (trimmed.length > 100) return 'Use até 100 caracteres.';
  if (folders.some(folder => folder.id !== ownId && folder.parentId === parentId && folder.name.localeCompare(trimmed, 'pt-BR', { sensitivity: 'base' }) === 0)) return 'Já existe uma pasta com esse nome neste local.';
  return '';
}
