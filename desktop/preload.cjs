const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  data: {
    load: () => ipcRenderer.invoke('desktop:data:load'),
    getNote: id => ipcRenderer.invoke('desktop:data:get-note', id),
    openFolder: () => ipcRenderer.invoke('desktop:data:open-folder'),
    migrate: values => ipcRenderer.invoke('desktop:data:migrate', values),
    set: (key, value, revision) => ipcRenderer.invoke('desktop:data:set', key, value, revision),
    watch: () => ipcRenderer.invoke('desktop:data:watch'),
    onLibraryChanged(callback) {
      const listener = (_event, update) => callback(update);
      ipcRenderer.on('desktop:library-changed', listener);
      return () => ipcRenderer.removeListener('desktop:library-changed', listener);
    },
    hasBook: id => ipcRenderer.invoke('desktop:data:has-book', id),
    beginBook: (id, size) => ipcRenderer.invoke('desktop:data:begin-book', id, size),
    appendBook: (token, data) => ipcRenderer.invoke('desktop:data:append-book', token, data),
    finishBook: token => ipcRenderer.invoke('desktop:data:finish-book', token),
    abortBook: token => ipcRenderer.invoke('desktop:data:abort-book', token),
  },
  openBook: options => ipcRenderer.invoke('desktop:choose-book', { importOnly: options?.importOnly === true }),
  ready: () => ipcRenderer.invoke('desktop:ready'),
  bookFinished: () => ipcRenderer.invoke('desktop:book-finished'),
  windowState: () => ipcRenderer.invoke('desktop:window-state'),
  windowAction: action => {
    if (!['minimize', 'maximize', 'close', 'menu'].includes(action)) return Promise.reject(new Error('Ação não permitida'));
    return ipcRenderer.invoke('desktop:window-action', action);
  },
  onWindowState(callback) {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desktop:window-state', listener);
    return () => ipcRenderer.removeListener('desktop:window-state', listener);
  },
  onBook(callback) {
    const listener = (_event, book) => callback(book);
    ipcRenderer.on('desktop:book', listener);
    return () => ipcRenderer.removeListener('desktop:book', listener);
  },
  onImport(callback) {
    const listener = (_event, books) => callback(books);
    ipcRenderer.on('desktop:import', listener);
    return () => ipcRenderer.removeListener('desktop:import', listener);
  },
  onAction(callback) {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('desktop:action', listener);
    return () => ipcRenderer.removeListener('desktop:action', listener);
  },
});
