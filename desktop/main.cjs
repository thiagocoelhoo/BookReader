const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, session, shell } = require('electron');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { stat } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { prepareProfile } = require('./profile.cjs');
const { DataStore } = require('./data-store.cjs');
const { LibraryWatcher } = require('./library-watcher.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'book-app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
// Keep the old instance-lock location so an older running version cannot
// write to its profile while we migrate it. Actual data paths are switched
// to ~/.bookreader after the primary instance acquires this lock below.
const legacyProfile = path.join(app.getPath('appData'), 'Entre páginas');
mkdirSync(legacyProfile, { recursive: true, mode: 0o700 });
app.setPath('userData', legacyProfile);
app.setPath('sessionData', legacyProfile);
app.setName('BookReader');
if (process.platform === 'linux') {
  app.setDesktopName('app.livo.Reader.desktop');
  app.commandLine.appendSwitch('class', 'app.livo.Reader');
}
if (process.platform === 'win32') app.setAppUserModelId('local.entrepaginas.reader');

let window, devServer, devOrigin, rendererReady = false, openingBook = false;
let dataStore, libraryWatcher;
let quitRequested = false, quitFinished = false;
const pendingFiles = [], fileTokens = new Map();
const extensions = new Set(['.pdf', '.epub', '.cbz', '.cbr']);
const contentSecurityPolicy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

function trustedPage(url) {
  try {
    const parsed = new URL(url);
    return devOrigin ? parsed.origin === devOrigin && ['/', '/index.html'].includes(parsed.pathname)
      : parsed.protocol === 'book-app:' && parsed.host === 'reader' && ['/', '/index.html'].includes(parsed.pathname);
  } catch { return false; }
}
function trustedSender(event) {
  return window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame && trustedPage(event.senderFrame.url);
}
function enqueueFile(file) {
  if (typeof file !== 'string' || !extensions.has(path.extname(file).toLowerCase())) return;
  pendingFiles.push(path.resolve(file));
  sendNextFile();
}
function enqueueImport(files) {
  const selected = files.filter(file => typeof file === 'string' && extensions.has(path.extname(file).toLowerCase())).map(file => path.resolve(file));
  if (selected.length) { pendingFiles.push(selected); sendNextFile(); }
}
function describeFile(file) {
  const token = randomUUID(); fileTokens.set(token, file);
  return { name: path.basename(file), url: `book-app://reader/open/${token}` };
}
async function sendNextFile() {
  if (!rendererReady || !window || !pendingFiles.length || openingBook) return;
  openingBook = true;
  const file = pendingFiles.shift();
  if (Array.isArray(file)) { window.webContents.send('desktop:import', file.map(describeFile)); return; }
  try {
    if (!(await stat(file)).isFile()) throw new Error('Não é um arquivo.');
    if (!window || !rendererReady) { openingBook = false; pendingFiles.unshift(file); return; }
    window.webContents.send('desktop:book', describeFile(file));
  } catch { openingBook = false; dialog.showErrorBox('Não foi possível abrir o livro', 'O arquivo não existe ou não pode ser lido.'); sendNextFile(); }
}
async function chooseBook(options = {}) {
  if (!window) return;
  const result = await dialog.showOpenDialog(window, {
    title: 'Selecionar livros', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Livros', extensions: ['pdf', 'epub', 'cbz', 'cbr'] }, { name: 'PDF', extensions: ['pdf'] }, { name: 'EPUB', extensions: ['epub'] }, { name: 'Quadrinhos', extensions: ['cbz', 'cbr'] }],
  });
  if (!result.canceled) {
    if (options.importOnly === true || result.filePaths.length > 1) enqueueImport(result.filePaths);
    else enqueueFile(result.filePaths[0]);
  }
}
function action(name) { if (rendererReady && window) window.webContents.send('desktop:action', name); }
function installMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Arquivo', submenu: [
      { label: 'Abrir livro…', accelerator: 'CmdOrCtrl+O', click: chooseBook },
      { label: 'Biblioteca', accelerator: 'CmdOrCtrl+Shift+L', click: () => action('library') },
      { type: 'separator' }, { role: process.platform === 'darwin' ? 'close' : 'quit', label: process.platform === 'darwin' ? 'Fechar janela' : 'Sair' },
    ] },
    { label: 'Editar', submenu: [
      { label: 'Desfazer', accelerator: 'CmdOrCtrl+Z', click: () => action('undo') },
      { label: 'Refazer', accelerator: 'CmdOrCtrl+Y', click: () => action('redo') },
      { label: 'Refazer (alternativo)', accelerator: 'CmdOrCtrl+Shift+Z', visible: false, acceleratorWorksWhenHidden: true, click: () => action('redo') }, { type: 'separator' },
      { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' },
    ] },
    { label: 'Visualizar', submenu: [
      { role: 'togglefullscreen', label: 'Tela cheia' },
      { label: 'Informações do desenvolvedor', click: () => action('diagnostics') },
      { type: 'separator' }, { role: 'reload', label: 'Recarregar' }, { role: 'toggleDevTools', label: 'Ferramentas do desenvolvedor' },
    ] },
  ]));
}
function savedWindowState() {
  try {
    const saved = JSON.parse(readFileSync(path.join(app.getPath('userData'), 'window.json'), 'utf8'));
    const width = Math.max(640, Math.min(3840, Number(saved.width) || 1200));
    const height = Math.max(480, Math.min(2160, Number(saved.height) || 820));
    const state = { width, height, maximized: saved.maximized === true };
    if (Number.isFinite(saved.x) && Number.isFinite(saved.y) && screen.getAllDisplays().some(({ workArea: area }) => saved.x + width > area.x + 80 && saved.x < area.x + area.width - 80 && saved.y + height > area.y + 80 && saved.y < area.y + area.height - 80)) {
      state.x = saved.x; state.y = saved.y;
    }
    return state;
  } catch { return { width: 1200, height: 820 }; }
}
function windowState(current = window) {
  return { maximized: current?.isMaximized() ?? false, fullscreen: current?.isFullScreen() ?? false, focused: current?.isFocused() ?? false };
}
function createWindow() {
  const state = savedWindowState(); rendererReady = false;
  window = new BrowserWindow({
    ...state, minWidth: 640, minHeight: 480, title: 'BookReader', backgroundColor: '#00000000', show: false,
    frame: false, transparent: true, roundedCorners: true, hasShadow: true, resizable: true,
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false, navigateOnDragDrop: false },
  });
  const current = window;
  if (process.platform !== 'darwin') current.setMenuBarVisibility(false);
  const publishState = () => { if (!current.isDestroyed() && !current.webContents.isDestroyed()) current.webContents.send('desktop:window-state', windowState(current)); };
  for (const event of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur']) current.on(event, publishState);
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-navigate', (event, url) => { if (!trustedPage(url)) event.preventDefault(); });
  current.webContents.on('will-attach-webview', event => event.preventDefault());
  current.webContents.on('did-start-loading', () => { rendererReady = false; openingBook = false; });
  current.once('ready-to-show', () => { if (state.maximized) current.maximize(); current.show(); });
  current.on('close', () => {
    try { writeFileSync(path.join(app.getPath('userData'), 'window.json'), JSON.stringify({ ...current.getNormalBounds(), maximized: current.isMaximized() })); } catch { /* Defaults are usable if storage is unavailable. */ }
  });
  current.on('closed', () => { window = null; rendererReady = false; openingBook = false; fileTokens.clear(); });
  void current.loadURL(devOrigin ? `${devOrigin}/` : 'book-app://reader/index.html').catch(error => dialog.showErrorBox('Falha ao abrir o aplicativo', error.message));
}
async function start() {
  const dev = !app.isPackaged && process.argv.includes('--dev');
  if (dev) {
    const { createServer } = await import('vite');
    devServer = await createServer({ root: path.join(__dirname, '..'), server: { host: '127.0.0.1', port: 5175, strictPort: true } });
    await devServer.listen(); devOrigin = 'http://127.0.0.1:5175';
  }
  protocol.handle('book-app', async request => {
    const url = new URL(request.url);
    if (url.host !== 'reader' || !['GET', 'HEAD'].includes(request.method)) return new Response('Não permitido', { status: 403 });
    const token = url.pathname.match(/^\/open\/([a-f0-9-]+)$/)?.[1];
    const storedBook = url.pathname.match(/^\/library\/([a-zA-Z0-9-]{1,160})$/)?.[1];
    let file;
    if (token) file = fileTokens.get(token);
    else if (storedBook) {
      try { file = await dataStore.enqueue(async () => { await libraryWatcher.scan(); return dataStore.bookPath(storedBook); }); }
      catch { return new Response('Biblioteca em atualização', { status: 503 }); }
    }
    else {
      if (devOrigin) return new Response('Não encontrado', { status: 404 });
      const root = path.resolve(app.getAppPath(), 'dist');
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { return new Response('URL inválida', { status: 400 }); }
      file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!file.startsWith(`${root}${path.sep}`)) return new Response('Não permitido', { status: 403 });
    }
    if (!file) return new Response('Não encontrado', { status: 404 });
    try {
      const response = await net.fetch(pathToFileURL(file).href, { method: request.method });
      const headers = new Headers(response.headers);
      if (!token && !storedBook) {
        // UnRAR's Emscripten bindings generate functions. Permit this only in
        // the isolated comic worker, never in the page that has the IPC bridge.
        const worker = /^comic-worker-[\w-]+\.js$/.test(path.basename(file));
        headers.set('Content-Security-Policy', worker ? contentSecurityPolicy.replace("'wasm-unsafe-eval'", "'wasm-unsafe-eval' 'unsafe-eval'") : contentSecurityPolicy);
      }
      else if (devOrigin) headers.set('Access-Control-Allow-Origin', devOrigin);
      return new Response(response.body, { status: response.status, headers });
    } catch { return new Response('Não encontrado', { status: 404 }); }
  });
  const permissions = new Set(['pointerLock', 'clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(contents === window?.webContents && trustedPage(contents.getURL()) && permissions.has(permission)));
  session.defaultSession.setPermissionCheckHandler((contents, permission) => contents === window?.webContents && trustedPage(contents.getURL()) && permissions.has(permission));
  ipcMain.handle('desktop:choose-book', (event, options) => { if (!trustedSender(event)) throw new Error('Origem não permitida'); return chooseBook({ importOnly: options?.importOnly === true }); });
  ipcMain.handle('desktop:window-state', event => { if (!trustedSender(event)) throw new Error('Origem não permitida'); return windowState(); });
  ipcMain.handle('desktop:window-action', (event, action) => {
    if (!trustedSender(event)) throw new Error('Origem não permitida');
    if (action === 'minimize') window.minimize();
    else if (action === 'maximize') {
      if (window.isFullScreen()) window.setFullScreen(false);
      else if (window.isMaximized()) window.unmaximize(); else window.maximize();
    } else if (action === 'close') window.close();
    else if (action === 'menu') Menu.getApplicationMenu()?.popup({ window });
    else throw new Error('Ação não permitida');
  });
  ipcMain.handle('desktop:ready', event => { if (!trustedSender(event)) throw new Error('Origem não permitida'); rendererReady = true; sendNextFile(); });
  ipcMain.handle('desktop:book-finished', event => { if (!trustedSender(event)) throw new Error('Origem não permitida'); fileTokens.clear(); openingBook = false; sendNextFile(); });
  const storageAction = (name, operation) => ipcMain.handle(`desktop:data:${name}`, (event, ...args) => {
    if (!trustedSender(event)) throw new Error('Origem não permitida');
    if (quitRequested) throw new Error('O aplicativo está encerrando.');
    return dataStore.enqueue(() => operation(...args));
  });
  storageAction('load', async () => { if (dataStore.config.watchLibrary) await libraryWatcher.start(); return dataStore.state(); });
  storageAction('watch', async () => {
    await libraryWatcher.start();
    const config = { ...dataStore.config, watchLibrary: true };
    dataStore.atomic('configuracoes.json', config); dataStore.config = config;
    return { books: dataStore.library.books, folders: dataStore.library.folders, revision: dataStore.library.revision ?? 0 };
  });
  storageAction('get-note', id => dataStore.getNote(id));
  storageAction('open-folder', async () => { const error = await shell.openPath(dataStore.resolve('biblioteca')); if (error) throw new Error(error); });
  storageAction('migrate', values => dataStore.importLegacy(values));
  storageAction('set', async (key, value, revision) => {
    if (key === 'entre-paginas:library:v2') {
      await libraryWatcher.scan();
      if (!Number.isSafeInteger(revision)) throw new Error('Revisão da biblioteca inválida.');
    }
    return dataStore.setValue(key, value, revision);
  });
  storageAction('has-book', async id => { await libraryWatcher.scan(); return Boolean(dataStore.bookPath(id)); });
  storageAction('begin-book', (id, size) => dataStore.beginBook(id, size));
  storageAction('append-book', (token, data) => dataStore.appendBook(token, data));
  storageAction('finish-book', token => {
    const upload = dataStore.uploads.get(token);
    dataStore.finishBook(token);
    if (upload) libraryWatcher.remember(dataStore.library.paths.books[upload.id], upload.id);
  });
  storageAction('abort-book', token => dataStore.abortBook(token));
  installMenu(); createWindow();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  try {
    const profile = prepareProfile(app.getPath('home'), legacyProfile);
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);
    const dataRoot = !app.isPackaged && process.argv.includes('--dev') ? path.join(path.dirname(profile), 'desenvolvimento') : path.dirname(profile);
    dataStore = new DataStore(dataRoot);
    libraryWatcher = new LibraryWatcher(dataStore, update => {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('desktop:library-changed', update);
    });
  } catch (error) {
    dialog.showErrorBox('Não foi possível preparar os dados do aplicativo', error.message);
    app.exit(1);
    throw error;
  }
  const fileFromArgs = (args, cwd = process.cwd()) => {
    const files = args.filter(arg => !arg.startsWith('-') && extensions.has(path.extname(arg).toLowerCase())).map(file => path.resolve(cwd, file));
    if (files.length > 1) enqueueImport(files); else if (files.length) enqueueFile(files[0]);
  };
  app.on('open-file', (event, file) => { event.preventDefault(); enqueueFile(file); });
  app.on('second-instance', (_event, args, cwd) => {
    if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
    else if (app.isReady()) createWindow();
    fileFromArgs(args, cwd);
  });
  fileFromArgs(process.argv.slice(app.isPackaged ? 1 : 2));
  app.whenReady().then(start).catch(error => { dialog.showErrorBox('Não foi possível iniciar', error.message); app.quit(); });
  app.on('activate', () => { if (app.isReady() && !window) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', event => {
    if (quitFinished) return;
    event.preventDefault();
    if (quitRequested) return;
    quitRequested = true;
    libraryWatcher?.close();
    void (async () => {
      try { await dataStore?.queue; dataStore?.close(); await devServer?.close(); }
      catch (error) { console.error('Falha ao concluir o armazenamento antes de sair:', error); }
      finally { quitFinished = true; app.quit(); }
    })();
  });
}
