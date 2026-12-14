import { storage } from './storage.js';

const native = window.desktop?.data;
async function legacyStore(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('entre-paginas-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction('files', mode), request = operation(tx.objectStore('files'));
    tx.oncomplete = () => resolve(request.result); tx.onerror = tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}
export async function putStoredBook(id, file) {
  if (!native) return legacyStore('readwrite', store => store.put(file, id));
  await storage.flush();
  const upload = await native.beginBook(id, file.size);
  if (upload.exists) return;
  try {
    for (let offset = 0; offset < file.size; offset += 4 * 1024 * 1024) {
      const data = new Uint8Array(await file.slice(offset, offset + 4 * 1024 * 1024).arrayBuffer());
      await native.appendBook(upload.token, data);
    }
    await native.finishBook(upload.token);
  } catch (error) { try { await native.abortBook(upload.token); } catch { /* Keep original error. */ } throw error; }
}
export async function migrateStoredBook(id) {
  if (!native) return;
  if (await native.hasBook(id)) return true;
  const file = await legacyStore('readonly', store => store.get(id));
  if (!file) return false;
  await putStoredBook(id, file); return true; // Preserve the original IndexedDB copy.
}
export async function hasStoredBook(id) {
  if (native) return native.hasBook(id);
  return (await legacyStore('readonly', store => store.getKey(id))) != null;
}
export async function getStoredBook(id, name) {
  if (!native) return legacyStore('readonly', store => store.get(id));
  if (!await native.hasBook(id) && !await migrateStoredBook(id)) return null;
  const response = await fetch(`book-app://reader/library/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error('Não foi possível ler o livro no disco.');
  const blob = await response.blob(); return new File([blob], name, { type: blob.type });
}
export async function deleteStoredBook(id) {
  // Native removal is handled transactionally with the metadata: managed
  // files go to ~/.bookreader/lixeira. Keep the legacy migration backup.
  if (!native) return legacyStore('readwrite', store => store.delete(id));
}
