const native = window.desktop?.data;
const values = new Map();
const LIBRARY = 'entre-paginas:library:v2';
let libraryRevision = 0, externalGeneration = 0, libraryQueue = Promise.resolve();
function acceptLibrary(update) {
  if (update.error) { window.dispatchEvent(new CustomEvent('library-watch-error', { detail: update.error })); return; }
  if (!Number.isSafeInteger(update.revision) || update.revision < libraryRevision) return;
  libraryRevision = update.revision; externalGeneration++;
  values.set(LIBRARY, JSON.stringify({ books: update.books, folders: update.folders }));
  window.dispatchEvent(new CustomEvent('library-disk-change', { detail: update }));
}
let browser;
try { browser = window.localStorage; } catch { /* In-memory fallback for restricted web environments. */ }
const allowed = key => /^(entre-paginas:|livo:)/.test(key);
function report(error) {
  const message = `Não foi possível salvar no disco: ${error.message || 'falha de armazenamento'}.`;
  const notice = document.querySelector('#notice');
  if (notice) { notice.textContent = message; notice.classList.add('visible'); }
  window.dispatchEvent(new CustomEvent('storage-error', { detail: message }));
  console.error(message);
}
if (native) {
  try {
    let state = await native.load();
    if (!state.importedLocalStorage) {
      const legacy = {};
      if (browser) for (let i = 0; i < browser.length; i++) { const key = browser.key(i); if (allowed(key)) legacy[key] = browser.getItem(key); }
      state = await native.migrate(legacy);
    }
    for (const [key, value] of Object.entries(state.values)) values.set(key, value);
    libraryRevision = state.revision ?? 0;
    const demoNotes = await native.getNote('demo-v1');
    if (demoNotes !== null) values.set('entre-paginas:notes:demo-v1', demoNotes);
  } catch (error) { report(error); throw error; } // Never overwrite unreadable data with defaults.
}
native?.onLibraryChanged(acceptLibrary);
const pending = new Set(), revisions = new Map();
function change(key, value) {
  if (!native && browser) { if (value === null) browser.removeItem(key); else browser.setItem(key, value); return; }
  const previous = values.get(key), revision = (revisions.get(key) ?? 0) + 1;
  revisions.set(key, revision);
  if (value === null) values.delete(key); else values.set(key, value);
  if (!native) return;
  const generation = externalGeneration;
  let task;
  if (key === LIBRARY) {
    task = libraryQueue.then(async () => {
      if (generation !== externalGeneration) throw new Error('LIBRARY_CONFLICT: A biblioteca mudou no disco. Aguarde a atualização e tente novamente.');
      const result = await native.set(key, value, libraryRevision);
      libraryRevision = Math.max(libraryRevision, result.revision);
    });
    libraryQueue = task.catch(() => {});
  } else task = native.set(key, value);
  pending.add(task);
  task.then(() => pending.delete(task), error => {
    pending.delete(task);
    if (revisions.get(key) === revision && generation === externalGeneration) { if (previous === undefined) values.delete(key); else values.set(key, previous); }
    if (String(error.message).includes('LIBRARY_CONFLICT')) {
      void native.load().then(state => acceptLibrary({ ...JSON.parse(state.values[LIBRARY]), revision: state.revision })).catch(report);
    } else report(error);
  });
  return task;
}
export const storage = {
  getItem: key => !native && browser ? browser.getItem(key) : values.get(key) ?? null,
  setItem: (key, value) => change(key, String(value)),
  removeItem: key => change(key, null),
  flush: () => Promise.all([...pending]),
  acceptLibrary,
  async loadDocument(id) {
    if (!native) return;
    await Promise.all([...pending]);
    const raw = await native.getNote(id);
    for (const key of values.keys()) if (key.startsWith('entre-paginas:notes:') && key !== 'entre-paginas:notes:demo-v1') values.delete(key);
    if (raw !== null) values.set(`entre-paginas:notes:${id}`, raw);
  },
};
