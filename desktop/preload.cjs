const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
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
