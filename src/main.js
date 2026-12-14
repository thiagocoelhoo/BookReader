import * as THREE from 'three';
import { storage } from './storage.js';
import { Book } from './book.js';
import { demo, openPDF } from './pages.js';
import { defaults, storageKey, readPreferences, backgroundTextColors } from './preferences.js';
import { CameraRig } from './camera-rig.js';
import { GrabPointer } from './grab-pointer.js';
import { ReadingUI } from './reading-ui.js';
import { fileFingerprint } from './annotations.js';
import { epubDefaults, readTypography, sanitizeTypography, saveTypography } from './epub-settings.js';
import { FlickTracker } from './flick.js';
import { Library } from './library.js';
import { PostIts } from './post-its.js';
import { setupIcons } from './icons.js';
import { TableSurface } from './table-surface.js';
import { PaperSurface } from './paper-surface.js';
import { closeColorPicker } from './color-picker.js';
import { initDesktopChrome } from './desktop-chrome.js';
import { SettingsSidebar } from './settings-sidebar.js';
import './style.css';

initDesktopChrome();
const container = document.querySelector('#scene');
const input = document.querySelector('#file');
async function pickBook() {
  if (window.desktop) {
    try { await window.desktop.openBook({ importOnly: document.body.classList.contains('library-visible') }); } catch { inform('Não foi possível abrir o seletor de arquivo.'); }
  } else input.click();
}
const notice = document.querySelector('#notice');
let noticeTimeout;
function inform(message, duration = 4500) {
  notice.textContent = message; notice.classList.add('visible');
  clearTimeout(noticeTimeout);
  if (duration) noticeTimeout = setTimeout(() => notice.classList.remove('visible'), duration);
}
window.addEventListener('storage-error', event => inform(event.detail, 0));

let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
catch { inform('Este navegador não conseguiu iniciar o WebGL. Ative a aceleração gráfica e recarregue.', 0); throw new Error('WebGL indisponível'); }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
container.append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#d8d2c7');
const camera = new THREE.PerspectiveCamera(34, 1, .1, 80);
camera.up.set(0, 1, 0);
const ambient = new THREE.HemisphereLight('#fff9ed', '#847867', 1.8); scene.add(ambient);
const sun = new THREE.DirectionalLight('#fff4de', 2.8);
sun.position.set(-3, 4, 8); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: .1, far: 25 });
sun.shadow.normalBias = .015; sun.shadow.bias = -.00015; sun.shadow.radius = 4;
scene.add(sun);
const fill = new THREE.DirectionalLight('#e6eeff', .65); fill.position.set(5, -2, 5); scene.add(fill);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: '#d8d2c7', toneMapped: false, transparent: true, depthWrite: false }));
floor.position.z = -.055; scene.add(floor);
const floorShadow = new THREE.Mesh(floor.geometry, new THREE.ShadowMaterial({ opacity: .18, depthWrite: false }));
floorShadow.position.z = -.054; floorShadow.receiveShadow = true; scene.add(floorShadow);
const tableSurface = new TableSurface(floor, renderer, inform);
const paperSurface = new PaperSurface();

// Storage may be unavailable (private mode or a blocked origin).
let preferences;
try { preferences = readPreferences(storage); } catch { preferences = { ...defaults }; }
const backgroundInput = document.querySelector('#background-color');
const lightInput = document.querySelector('#light-color');
const intensityInput = document.querySelector('#light-intensity');
const intensityValue = document.querySelector('#intensity-value');
const transparencyKey = 'entre-paginas:window-transparency:v1';
let transparency;
try { transparency = JSON.parse(storage.getItem(transparencyKey)); } catch { /* Use an opaque background by default. */ }
transparency = { enabled: transparency?.enabled === true, opacity: Number.isFinite(transparency?.opacity) ? Math.max(0, Math.min(1, transparency.opacity)) : 0 };
function applyWindowTransparency() {
  const active = Boolean(window.desktop) && transparency.enabled;
  const opacity = active ? transparency.opacity : 1;
  document.documentElement.classList.toggle('window-transparent', active);
  document.documentElement.style.setProperty('--window-background-opacity', `${Math.round(opacity * 100)}%`);
  if (active) scene.background = null;
  else { scene.background ??= new THREE.Color(); scene.background.set(preferences.background); }
  renderer.setClearColor(preferences.background, active ? 0 : 1);
  floor.visible = opacity > 0; floor.material.opacity = opacity;
  floorShadow.visible = opacity > 0; floorShadow.material.opacity = .18 * opacity;
  document.querySelector('#window-transparent').checked = transparency.enabled;
  document.querySelector('#window-background-opacity').disabled = !active;
  document.querySelector('#window-background-opacity').value = Math.round(transparency.opacity * 100);
  document.querySelector('#window-background-opacity-value').value = `${Math.round(transparency.opacity * 100)}%`;
}
function saveWindowTransparency() {
  applyWindowTransparency();
  try { storage.setItem(transparencyKey, JSON.stringify(transparency)); } catch { /* Keep the choice for this session. */ }
}
document.querySelector('#window-transparent').onchange = event => { transparency.enabled = event.target.checked; saveWindowTransparency(); };
document.querySelector('#window-background-opacity').oninput = event => { transparency.opacity = Number(event.target.value) / 100; saveWindowTransparency(); };
function applyPreferences() {
  applyWindowTransparency();
  tableSurface.setBackground(preferences.background);
  document.documentElement.style.setProperty('--app-background', preferences.background);
  const ink = backgroundTextColors(preferences.background).ink;
  document.documentElement.style.colorScheme = ['#ffffff', '#f5f0e7'].includes(ink) ? 'dark' : 'light';
  for (const [name, color] of Object.entries(backgroundTextColors(preferences.background))) {
    document.documentElement.style.setProperty(`--app-${name}`, color);
  }
  document.querySelector('meta[name="theme-color"]').content = preferences.background;
  sun.color.set(preferences.light);
  // Keep a little neutral fill so colored light doesn't erase the print.
  ambient.color.set('#ffffff').lerp(sun.color, .55);
  fill.color.set('#ffffff').lerp(sun.color, .25);
  sun.intensity = 2.8 * preferences.intensity;
  ambient.intensity = 1.8 * preferences.intensity;
  fill.intensity = .65 * preferences.intensity;
  backgroundInput.value = preferences.background;
  lightInput.value = preferences.light;
  intensityInput.value = Math.round(preferences.intensity * 100);
  intensityValue.value = `${Math.round(preferences.intensity * 100)}%`;
}
function savePreferences() {
  applyPreferences();
  try { storage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Still works without persistence. */ }
}
backgroundInput.addEventListener('input', () => { preferences.background = backgroundInput.value; savePreferences(); });
lightInput.addEventListener('input', () => { preferences.light = lightInput.value; savePreferences(); });
intensityInput.addEventListener('input', () => { preferences.intensity = Number(intensityInput.value) / 100; savePreferences(); });
document.querySelector('#reset-appearance').addEventListener('click', () => {
  if (document.body.classList.contains('library-visible')) preferences.background = defaults.background;
  else { preferences = { ...defaults }; tableSurface.reset(); paperSurface.reset(); }
  savePreferences();
});
applyPreferences();

const settingsToggle = document.querySelector('#settings-toggle');
const settingsPanel = document.querySelector('#settings-panel');
const settingsSidebar = new SettingsSidebar(settingsPanel);
let settingsContext;
function syncSettingsContext() {
  const context = document.body.classList.contains('library-visible') ? 'library' : 'reader';
  if (settingsContext !== context) closeColorPicker();
  settingsContext = context;
  document.querySelector('#settings-title').textContent = context === 'library' ? 'Configurações da biblioteca' : 'Configurações da leitura';
  for (const element of settingsPanel.querySelectorAll('[data-settings-scope]')) element.hidden = element.dataset.settingsScope !== context;
  document.querySelector('#reset-appearance').textContent = context === 'library' ? 'Restaurar fundo' : 'Restaurar aparência';
  settingsSidebar.setContext(context);
}
function setSettings(open) {
  syncSettingsContext();
  if (!open) closeColorPicker();
  if (open && reading) { reading.setAdvancedOptions(false, false); cancelPointer(); }
  if (open && reading && !document.querySelector('#search-dialog').hidden) reading.closeSearch();
  const changed = settingsPanel.hidden === open;
  settingsPanel.hidden = !open;
  settingsToggle.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('settings-open', open);
  if (changed) { resize(); if (open) settingsSidebar.search.focus({ preventScroll: true }); }
}
settingsPanel.addEventListener('keydown', event => {
  event.stopPropagation();
  if ((event.ctrlKey || event.metaKey) && event.code === 'KeyF') { event.preventDefault(); settingsSidebar.search.focus(); settingsSidebar.search.select(); }
  if (event.code === 'Escape') {
    event.preventDefault();
    if (settingsSidebar.search.value) { settingsSidebar.clearSearch(); settingsSidebar.search.focus(); }
    else { setSettings(false); settingsToggle.focus(); }
  }
});
syncSettingsContext();
new MutationObserver(syncSettingsContext).observe(document.body, { attributes: true, attributeFilter: ['class'] });
settingsToggle.addEventListener('click', () => setSettings(settingsPanel.hidden));
document.querySelector('#settings-close').addEventListener('click', () => { setSettings(false); settingsToggle.focus(); });

let viewMode = 'spread';
try { if (storage.getItem('entre-paginas:page-layout:v1') === 'single') viewMode = 'single'; } catch { /* Use the default layout. */ }
let book = new Book(demo(), inform, { viewMode }); scene.add(book.group);
function syncEPUBSettings() {
  document.querySelector('#open-epub-typography').hidden = book.source.kind !== 'epub';
  settingsSidebar.format = book.source.kind;
  settingsSidebar.filter();
  const values = book.source.typography ?? readTypography();
  for (const control of document.querySelectorAll('[data-epub-setting]')) control.value = values[control.dataset.epubSetting];
  updateTypographyOutputs();
}
function updateTypographyOutputs() {
  for (const control of document.querySelectorAll('#epub-typography input')) {
    document.querySelector(`#epub-typography output[for="${control.id}"]`).value = `${control.value}${control.dataset.epubSetting === 'lineHeight' ? '×' : ' px'}`;
  }
}
document.querySelector('#epub-typography').addEventListener('input', updateTypographyOutputs);
document.querySelector('#open-epub-typography').onclick = () => {
  if (book.source.kind !== 'epub') return;
  setSettings(true);
  settingsSidebar.clearSearch();
  const section = document.querySelector('#epub-typography');
  section.open = true;
  section.scrollIntoView({ block: 'start' });
  document.querySelector('#epub-font').focus({ preventScroll: true });
};
document.querySelector('#epub-reset').onclick = () => {
  for (const control of document.querySelectorAll('[data-epub-setting]')) control.value = epubDefaults[control.dataset.epubSetting];
  updateTypographyOutputs();
};
document.querySelector('#epub-apply').onclick = async () => {
  if (loading || importing || book.source.kind !== 'epub') return;
  if (reading.hasUnsavedDraft) { inform('Salve ou cancele o comentário antes de mudar a tipografia.'); return; }
  const values = sanitizeTypography(Object.fromEntries([...document.querySelectorAll('[data-epub-setting]')].map(control => [control.dataset.epubSetting, control.type === 'range' ? Number(control.value) : control.value])));
  if (JSON.stringify(values) === JSON.stringify(book.source.typography)) return;
  cancelPointer(); stopFlipping(); book.navigation.stop();
  const previous = book, location = previous.source.locationForPage((previous.visiblePages[0] ?? 1) - 1);
  loading = true; document.querySelector('#epub-apply').disabled = true;
  let finish; currentLoad = new Promise(resolve => { finish = resolve; });
  let source, next;
  try {
    inform('Repaginando EPUB…', 0);
    const { openEPUB } = await import('./epub.js');
    source = await openEPUB(previous.source.file, ({ done, total }) => inform(`Repaginando capítulos… ${done}/${total}`, 0), values);
    source.documentId = previous.source.documentId;
    await storage.loadDocument(source.documentId + source.annotationSuffix);
    const page = source.pageForLocation(location);
    await source.get(page - 1);
    next = new Book(source, inform, { viewMode }); next.goToPage(page, false);
    scene.remove(previous.group); book = next; scene.add(book.group); previous.dispose();
    const tool = reading.mode;
    postIts.clear(); reading.setDocument(source.documentId + source.annotationSuffix); reading.setMode(tool, false);
    saveTypography(values); syncEPUBSettings(); resize(); lastPageState = null; syncNavigationUI();
    if (library.active) { library.active.count = source.count; library.lastSaved = ''; library.update(page, book.visiblePages); }
    setSettings(true);
    notice.classList.remove('visible');
  } catch (error) { if (book === previous) { if (next) next.dispose(); else source?.dispose(); } inform(`Não foi possível aplicar a tipografia: ${error.message}`, 9000); }
  finally { loading = false; document.querySelector('#epub-apply').disabled = false; finish(); }
};
syncEPUBSettings();
let reading = null, sceneWidth = innerWidth, sceneHeight = innerHeight, sceneTop = 0;
let library = null, wireframe = false;
const postIts = new PostIts(scene, () => { renderer.shadowMap.needsUpdate = true; });
setupIcons();
function syncViewModeControls() {
  document.querySelector('#reader-view-mode').value = viewMode;
  const toggle = document.querySelector('#toggle-page-layout');
  toggle.setAttribute('aria-pressed', String(viewMode === 'single'));
  toggle.title = viewMode === 'single' ? 'Ver duas páginas' : 'Ver página única'; toggle.setAttribute('aria-label', toggle.title);
}
syncViewModeControls();
document.querySelector('#reader-view-mode').onchange = event => setViewMode(event.target.value, false);
document.querySelector('#toggle-page-layout').onclick = () => setViewMode(viewMode === 'single' ? 'spread' : 'single');
function setViewMode(mode, focusScene = true) {
  if (!['spread', 'single'].includes(mode) || mode === viewMode) return;
  if (loading || importing) { inform('Aguarde a abertura ou importação do livro.'); syncViewModeControls(); return; }
  if (reading.hasUnsavedDraft) { inform('Salve ou cancele o comentário antes de mudar a visualização.'); syncViewModeControls(); return; }
  const page = reading.selected?.page !== undefined ? reading.selected.page + 1 : book.visiblePages[0] ?? book.source.count;
  stopFlipping(); cancelPointer(); book.navigation.stop();
  if (document.querySelector('#note-editor').open) reading.closeEditor();
  const previousBook = book, next = new Book(previousBook.source, inform, { viewMode: mode });
  next.goToPage(page, false);
  scene.remove(previousBook.group); previousBook.dispose({ keepSource: true });
  book = next; viewMode = mode; book.group.position.x = -book.center; scene.add(book.group);
  postIts.clear(); postIts.group.position.copy(book.group.position);
  reading.cardState = ''; reading.lastVisible = ''; reading.syncDecorations(); reading.refreshVisibleMatches(); reading.renderCards();
  rig.reset(); resize(); lastPageState = null; syncNavigationUI(); syncViewModeControls();
  try { storage.setItem('entre-paginas:page-layout:v1', viewMode); } catch { /* Layout stays usable without storage. */ }
  (focusScene ? container : document.querySelector('#reader-view-mode')).focus({ preventScroll: true });
}
const devCard = document.querySelector('#dev-card');
function toggleDev() { devCard.hidden = !devCard.hidden; }
document.querySelector('#toggle-dev').onclick = toggleDev;
function setWireframe(value) {
  wireframe = value;
  renderer.shadowMap.needsUpdate = true;
  document.querySelector('#wireframe').checked = document.querySelector('#dev-wireframe').checked = value;
}
for (const id of ['wireframe', 'dev-wireframe']) document.getElementById(id).onchange = event => setWireframe(event.target.checked);
const rig = new CameraRig(camera);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pressed = new Set();
let heldFlip = null;
function stopFlipping() { book.navigation.stopHold(); heldFlip = null; }
function resetCamera() { rig.reset(); }
document.querySelector('#reset-camera').addEventListener('click', resetCamera);
const isControl = target => target instanceof Element && !!target.closest('input, button, select, textarea, app-color-picker, [contenteditable="true"]');
function resize() {
  book.viewCamera = camera;
  const w = innerWidth, h = innerHeight;
  sceneTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--window-titlebar-height')) || 0;
  sceneHeight = Math.max(1, h - sceneTop);
  const settingsWidth = !settingsPanel.hidden && w > 720 ? settingsPanel.getBoundingClientRect().width : 0;
  const availableWidth = Math.max(1, w - settingsWidth);
  sceneWidth = !document.querySelector('#search-dialog').hidden && availableWidth > 820 ? availableWidth - 320 : availableWidth;
  renderer.setSize(w, h); renderer.setViewport(0, 0, sceneWidth, sceneHeight); camera.aspect = sceneWidth / sceneHeight;
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const single = book.viewMode === 'single';
  const contentWidth = book.width * (single ? 1 : 2) + (reading?.commentsVisible ? single ? 3.5 : 5 : .9);
  rig.baseDistance = Math.max(single ? 5.8 : 7.8, contentWidth / (2 * Math.tan(vFov / 2) * camera.aspect), (single ? 5.2 : 6.1) / (2 * Math.tan(vFov / 2)));
  rig.panLimit = Math.max(book.width, book.height) * 1.5;
  camera.updateProjectionMatrix();
  if (library) { library.covers.dirty = true; library.covers.draw(); }
}
addEventListener('resize', resize); resize();

const pageNumber = document.querySelector('#page-number');
const pageDialog = document.querySelector('#page-dialog');
const pagePosition = document.querySelector('#page-position');
let lastPageState;
function syncNavigationUI() {
  const state = `${book.viewMode}:${book.source.count}:${book.turned}`;
  if (lastPageState === state) return;
  lastPageState = state;
  const pages = book.visiblePages;
  pageNumber.max = book.source.count;
  if (document.activeElement !== pageNumber) pageNumber.value = pages[0] ?? book.source.count;
  pagePosition.value = pages.length ? `${pages.length > 1 ? 'Páginas' : 'Página'} ${pages.join('–')} de ${book.source.count}` : `Contracapa · ${book.source.count} páginas`;
}
function openPageJump() {
  stopFlipping(); book.navigation.stop(); cancelPointer();
  setSettings(false); pageNumber.value = book.visiblePages[0] ?? book.source.count;
  if (!pageDialog.open) pageDialog.showModal();
  pageNumber.focus(); pageNumber.select();
}
function closePageJump() { if (pageDialog.open) { pageDialog.close(); container.focus({ preventScroll: true }); } }
document.querySelector('#open-page-jump').addEventListener('click', openPageJump);
document.querySelector('#page-dialog-close').addEventListener('click', closePageJump);
pageDialog.addEventListener('click', e => { if (e.target === pageDialog) closePageJump(); });
document.querySelector('#page-navigation').addEventListener('submit', e => {
  e.preventDefault(); stopFlipping(); cancelPointer();
  try {
    book.goToPage(Number(pageNumber.value)); syncNavigationUI();
    closePageJump();
  } catch (error) { inform(error.message); }
});
syncNavigationUI();

let loading = false, importing = false, currentLoad = Promise.resolve(), importQueue = Promise.resolve(), currentImport = null;
function supportedBook(file) { return /\.(pdf|epub|cbz|cbr)$/i.test(file.name) || ['application/pdf', 'application/epub+zip'].includes(file.type) || /(?:comicbook|x-cbz|x-cbr)/i.test(file.type ?? ''); }
async function openSource(file, onProgress) {
  if (/\.epub$/i.test(file.name) || file.type === 'application/epub+zip') {
    const { openEPUB } = await import('./epub.js'); return openEPUB(file, onProgress);
  }
  if (/\.(cbz|cbr)$/i.test(file.name) || /(?:comicbook|x-cbz|x-cbr)/i.test(file.type ?? '')) {
    const { openComic } = await import('./comics.js'); return openComic(file, onProgress);
  }
  return openPDF(file);
}
async function load(file, resumePage) {
  if (!file || loading) return;
  if (importing) { inform('Aguarde a importação terminar antes de abrir um livro.'); return; }
  if (reading?.hasUnsavedDraft) { inform('Salve ou cancele o comentário antes de abrir outro livro.'); input.value = ''; return; }
  const comic = /\.(cbz|cbr)$/i.test(file.name) || /(?:comicbook|x-cbz|x-cbr)/i.test(file.type);
  const epub = /\.epub$/i.test(file.name) || file.type === 'application/epub+zip';
  if (!supportedBook(file)) { inform('Escolha um arquivo PDF, EPUB, CBZ ou CBR.'); return; }
  cancelPointer();
  stopFlipping(); book.navigation.stop();
  loading = true; inform('Abrindo o livro…', 0);
  let finish; currentLoad = new Promise(resolve => { finish = resolve; });
  let source;
  try {
    await library.ready;
    source = await openSource(file, ({ done, total }) => inform(`${epub ? 'Paginando capítulos' : 'Indexando imagens'}… ${done}/${total}`, 0));
    await source.get(0);
    const documentId = await fileFingerprint(file);
    source.documentId = documentId;
    const savedPage = await library.add(documentId, file, source);
    await storage.loadDocument(documentId + (source.annotationSuffix ?? ''));
    const next = new Book(source, inform, { viewMode });
    scene.remove(book.group); book.dispose(); book = next; scene.add(book.group);
    reading.setDocument(documentId + (source.annotationSuffix ?? ''));
    syncEPUBSettings();
    book.goToPage(Math.max(1, Math.min(source.count, resumePage ?? savedPage ?? 1)), false);
    rig.reset(); resize(); lastPageState = null; syncNavigationUI(); notice.classList.remove('visible');
    document.title = `${file.name.replace(/\.(pdf|epub|cbz|cbr)$/i, '')} — BookReader`;
  } catch (error) {
    source?.dispose();
    console.error(error);
    inform(error.name === 'PasswordException' ? 'Este PDF tem senha. Abra uma cópia sem proteção.' : `Não foi possível abrir este ${epub ? 'EPUB' : comic ? 'quadrinho' : 'PDF'}: ${error.message || 'arquivo inválido ou recurso não suportado'}.`, 9000);
  } finally { loading = false; input.value = ''; finish(); }
}
function importFiles(files, destination = library.currentFolder) {
  const selected = [...files];
  const task = importQueue.then(async () => {
    importing = true;
    try {
      await currentLoad;
      await library.ready;
      if (reading.hasUnsavedDraft) { inform('Salve ou cancele o comentário antes de importar livros.'); return; }
      const accepted = selected.filter(supportedBook), ignored = selected.length - accepted.length;
      if (!accepted.length) { inform('Selecione arquivos PDF, EPUB, CBZ ou CBR.'); return; }
      library.show();
      const panel = document.querySelector('#library-import'), status = document.querySelector('#library-import-status');
      const progress = document.querySelector('#library-import-progress'), errors = document.querySelector('#library-import-errors');
      const cancel = document.querySelector('#library-import-cancel'), close = document.querySelector('#library-import-close');
      const state = currentImport = { cancelled: false }; let added = 0, duplicates = 0, restored = 0, failed = 0, unavailable = 0, completed = 0;
      panel.hidden = false; errors.replaceChildren(); cancel.hidden = false; cancel.disabled = false; close.hidden = true;
      progress.max = accepted.length; progress.value = 0;
      document.querySelector('#library-import-title').textContent = `Importando em ${library.folderPath(destination)}`;
      let renderedAt = performance.now();
      for (const [index, entry] of accepted.entries()) {
        if (state.cancelled) break;
        let source;
        const update = message => { if (!state.cancelled) status.textContent = `${index + 1}/${accepted.length} · ${entry.name}${message ? ` · ${message}` : ''}`; };
        update('');
        try {
          const file = entry.getFile ? await entry.getFile() : entry;
          const id = await fileFingerprint(file);
          if (library.items.some(item => item.id === id)) {
            duplicates++;
            if (!await library.hasStoredFile(id)) {
              if (await library.restoreFile(id, file)) restored++; else unavailable++;
            }
            continue;
          }
          source = await openSource(file, ({ done, total }) => update(`Indexando ${done}/${total}`));
          await source.get(0);
          await library.add(id, file, source, { activate: false, folderId: destination });
          added++;
          if (library.items.find(item => item.id === id)?.available === false) unavailable++;
        } catch (error) {
          failed++;
          if (errors.childElementCount < 30) { const line = document.createElement('li'); line.textContent = `${entry.name}: ${error.message || 'arquivo inválido'}`; errors.append(line); }
        } finally {
          await source?.dispose(); completed++; progress.value = completed;
          if (performance.now() - renderedAt > 600) { library.render(); renderedAt = performance.now(); }
        }
      }
      library.render();
      document.querySelector('#library-import-title').textContent = state.cancelled ? 'Importação interrompida' : 'Importação concluída';
      status.textContent = [`${added} importados`, duplicates ? `${duplicates} já estavam na biblioteca` : '', restored ? `${restored} cópias restauradas` : '', failed ? `${failed} com erro` : '', ignored ? `${ignored} incompatíveis ignorados` : '', unavailable ? `${unavailable} sem cópia local por falha de armazenamento` : '', completed < accepted.length ? `${accepted.length - completed} não processados` : ''].filter(Boolean).join(' · ');
      cancel.hidden = true; close.hidden = false;
    } finally { importing = false; currentImport = null; input.value = ''; }
  });
  importQueue = task.catch(error => {
    inform(`Não foi possível concluir a importação: ${error.message || 'falha inesperada'}`);
    document.querySelector('#library-import-title').textContent = 'Importação interrompida';
    document.querySelector('#library-import-cancel').hidden = true; document.querySelector('#library-import-close').hidden = false;
  });
  return importQueue;
}
document.querySelector('#library-import-cancel').onclick = event => {
  if (!currentImport) return;
  currentImport.cancelled = true; event.currentTarget.disabled = true;
  document.querySelector('#library-import-status').textContent = 'Concluindo o arquivo atual antes de interromper…';
};
document.querySelector('#library-import-close').onclick = () => { document.querySelector('#library-import').hidden = true; };
input.addEventListener('change', () => {
  const files = [...input.files];
  if (files.length > 1 || document.body.classList.contains('library-visible')) void importFiles(files);
  else void load(files[0]);
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  if (e.defaultPrevented) return; e.preventDefault(); const files = [...e.dataTransfer.files];
  if (files.length > 1 || document.body.classList.contains('library-visible')) void importFiles(files);
  else void load(files[0]);
});
addEventListener('keydown', e => {
  if (e.code === 'F2') { e.preventDefault(); if (!e.repeat) toggleDev(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const zoomIn = ['+', '='].includes(e.key) || e.code === 'NumpadAdd';
    const zoomOut = e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract';
    if (zoomIn || zoomOut) {
      e.preventDefault();
      if (!document.body.classList.contains('library-visible') && !isControl(e.target) && !document.querySelector('dialog[open]')) rig.dolly(zoomIn ? -100 : 100);
      return;
    }
  }
  if (document.body.classList.contains('library-visible')) {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); document.querySelector('#library-search').focus(); return; }
    if (e.code === 'Escape') setSettings(false);
    if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isControl(e.target)) setSettings(settingsPanel.hidden);
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO') { e.preventDefault(); pickBook(); }
    return;
  }
  if (e.code === 'KeyB' && !isControl(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) { e.preventDefault(); library.toggleBookmark(); return; }
  if (reading?.handleKey(e)) return;
  if (e.code === 'Escape') { e.preventDefault(); closePageJump(); setSettings(false); pressed.clear(); stopFlipping(); cancelPointer(); book.navigation.stop(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO') { e.preventDefault(); pickBook(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyG') { e.preventDefault(); openPageJump(); return; }
  if (e.code === 'KeyG' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea, select, [contenteditable="true"]')) { e.preventDefault(); openPageJump(); return; }
  if (isControl(e.target)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyP' && !e.repeat) { setSettings(settingsPanel.hidden); return; }
  if (e.code === 'KeyR') { resetCamera(); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { e.preventDefault(); pressed.add(e.code); return; }
  const forward = ['ArrowRight', 'ArrowDown', 'Space', 'PageDown'].includes(e.code);
  const backward = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.code);
  if (forward || backward) {
    e.preventDefault();
    if (!e.repeat) {
      stopFlipping();
      const direction = backward || e.shiftKey ? -1 : 1;
      heldFlip = { code: e.code, direction, started: performance.now() };
      book.turn(direction);
    }
  }
});
addEventListener('keyup', e => { pressed.delete(e.code); if (heldFlip?.code === e.code) stopFlipping(); });
addEventListener('blur', () => { reading?.popover.hide(); pressed.clear(); stopFlipping(); cancelPointer(); book.navigation.stop(); });
document.addEventListener('focusin', e => { if (isControl(e.target)) { pressed.clear(); stopFlipping(); book.navigation.stop(); } });

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
function setPointerRay(event) {
  const rect = renderer.domElement.getBoundingClientRect(), width = rect.width * sceneWidth / innerWidth;
  const top = rect.top + sceneTop * rect.height / innerHeight, height = rect.height * sceneHeight / innerHeight;
  const x = event.clientX - rect.left, y = event.clientY - top;
  if (x < 0 || x > width || y < 0 || y > height) return false;
  pointer.set(x / width * 2 - 1, -(y / height) * 2 + 1); camera.updateMatrixWorld(); ray.setFromCamera(pointer, camera); return true;
}
function hit(event) {
  if (!setPointerRay(event)) return null;
  const hits = book.viewMode === 'single' ? ray.intersectObjects([...book.meshes.values()].filter(leaf => leaf.group.visible).map(leaf => leaf.group.children[0]), false) : ray.intersectObject(book.group, true);
  return hits[0] ? book.group.worldToLocal(hits[0].point.clone()) : null;
}
function hitPage(event) {
  if (!setPointerRay(event)) return null;
  book.group.updateWorldMatrix(true, true);
  const visible = new Set(book.visiblePages.map(page => page - 1)), surfaces = [];
  for (const leaf of book.meshes.values()) if (leaf.group.visible) {
    for (const mesh of leaf.group.children.slice(0, 2)) if (mesh.visible && visible.has(mesh.userData.pageIndex)) surfaces.push(mesh);
  }
  const hit = ray.intersectObjects(surfaces, false)[0];
  return hit ? { page: hit.object.userData.pageIndex, x: hit.uv.x, y: 1 - hit.uv.y, surface: hit.object, face: hit.face, point: hit.point } : null;
}
function brushDiameter(hit, width) {
  // Project local UV derivatives so the circle follows zoom and page slope.
  const { surface, face, point } = hit, geometry = surface.geometry;
  const positions = geometry.attributes.position, uvs = geometry.attributes.uv;
  const a = new THREE.Vector3().fromBufferAttribute(positions, face.a).applyMatrix4(surface.matrixWorld);
  const b = new THREE.Vector3().fromBufferAttribute(positions, face.b).applyMatrix4(surface.matrixWorld).sub(a);
  const c = new THREE.Vector3().fromBufferAttribute(positions, face.c).applyMatrix4(surface.matrixWorld).sub(a);
  const du1 = uvs.getX(face.b) - uvs.getX(face.a), dv1 = uvs.getY(face.b) - uvs.getY(face.a);
  const du2 = uvs.getX(face.c) - uvs.getX(face.a), dv2 = uvs.getY(face.c) - uvs.getY(face.a), determinant = du1 * dv2 - du2 * dv1;
  if (Math.abs(determinant) < 1e-10) return 1;
  const u = b.clone().multiplyScalar(dv2).addScaledVector(c, -dv1).multiplyScalar(width / (book.width / book.height * determinant));
  const v = c.clone().multiplyScalar(du1).addScaledVector(b, -du2).multiplyScalar(width / determinant);
  const project = vector => {
    const start = point.clone().addScaledVector(vector, -.5).project(camera), end = point.clone().addScaledVector(vector, .5).project(camera);
    return new THREE.Vector2((end.x - start.x) * sceneWidth / 2, (end.y - start.y) * sceneHeight / 2);
  };
  const screenU = project(u), screenV = project(v);
  return Math.sqrt(Math.abs(screenU.x * screenV.y - screenU.y * screenV.x));
}
function hitNote(event) {
  if (!setPointerRay(event)) return null;
  postIts.group.updateWorldMatrix(true, true);
  return ray.intersectObjects(postIts.cards)[0]?.object.userData.note;
}
let down;
const grab = new GrabPointer(container, document.querySelector('#grab-cursor'), motion => {
  if (!down) return;
  if (down.mode === 'camera') rig.orbit(down.origin, motion.totalX, motion.totalY);
  if (down.mode === 'pan') rig.movePan(down.start, motion.totalX, motion.totalY);
  if (down.mode === 'page') { const amount = -(down.vertical ? motion.totalY : motion.totalX) * down.direction / down.span; book.drag(amount); down.flick.sample(amount, performance.now()); }
}, cancelPointer, () => inform('A captura do mouse não foi permitida. O arraste normal continua disponível.'));

function cancelPointer() {
  reading?.popover.hide();
  reading?.cancelSelection();
  if (down?.mode === 'page') book.endDrag(false);
  down = null; grab.end(); container.style.cursor = 'default';
}

function finishGrab(event) {
  if (!down) return;
  if (!grab.locked && grab.motion && event) grab.moveAbsolute(event);
  const dx = grab.motion?.totalX ?? event.clientX - down.x;
  const dy = grab.motion?.totalY ?? event.clientY - down.y;
  if (down.mode === 'page') {
    const amount = -(down.vertical ? dy : dx) * down.direction / down.span, now = performance.now();
    book.drag(amount); down.flick.sample(amount, now); book.endDrag(undefined, down.flick.velocity(now));
  }
  else if (down.mode !== 'camera' && down.mode !== 'pan' && Math.hypot(dx, dy) < 6) book.turn(down.direction);
  down = null; grab.end(); container.style.cursor = 'grab';
}

container.addEventListener('pointerdown', e => {
  reading?.popover.hide();
  if (e.button === 0 && !e.shiftKey) { const note = hitNote(e); if (note) { e.preventDefault(); reading.edit(note); return; } }
  if (reading?.pointerDown(e)) return;
  if (down) return;
  if (e.button === 1) {
    e.preventDefault();
    down = { mode: 'pan', button: e.button, x: e.clientX, y: e.clientY, start: rig.startPan(sceneHeight), id: e.pointerId };
    container.setPointerCapture(e.pointerId); grab.start(e); container.style.cursor = 'grabbing'; return;
  }
  if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
    e.preventDefault();
    down = { mode: 'camera', button: e.button, x: e.clientX, y: e.clientY, origin: { ...rig.targetView }, id: e.pointerId };
    container.setPointerCapture(e.pointerId); grab.start(e); container.style.cursor = 'grabbing'; return;
  }
  if (e.button !== 0) return;
  if (book.animation?.dragging) return;
  const point = hit(e); if (!point) return;
  const originX = book.viewMode === 'single' ? book.center : 0;
  const direction = point.x >= originX ? 1 : -1;
  // Measure a page in screen space so a drag feels the same at any zoom/size.
  const spine = book.group.localToWorld(new THREE.Vector3(originX, point.y, point.z)).project(camera);
  const edge = book.group.localToWorld(new THREE.Vector3(originX + direction * book.width * (book.viewMode === 'single' ? .5 : 1), point.y, point.z)).project(camera);
  const pagePixels = Math.abs(edge.x - spine.x) * sceneWidth / 2;
  const vertical = book.viewMode === 'single';
  let span = pagePixels * 2;
  if (vertical) {
    const top = book.group.localToWorld(new THREE.Vector3(originX, book.height / 2, point.z)).project(camera);
    const bottom = book.group.localToWorld(new THREE.Vector3(originX, -book.height / 2, point.z)).project(camera);
    span = Math.abs(top.y - bottom.y) * sceneHeight / 2;
  }
  down = { mode: book.animation ? 'queued' : undefined, button: e.button, x: e.clientX, y: e.clientY, point, direction, vertical, span: Math.max(120, span), id: e.pointerId, flick: new FlickTracker(performance.now()) };
  container.setPointerCapture(e.pointerId);
});
container.addEventListener('pointerup', e => {
  if (reading?.pointerUp(e)) return;
  if (!down || e.pointerId !== down.id) return;
  if (!grab.locked) finishGrab(e);
});
document.addEventListener('mouseup', e => { if (grab.locked && down?.button === e.button) finishGrab(e); });
container.addEventListener('pointercancel', cancelPointer);
container.addEventListener('lostpointercapture', () => { if ((down || reading?.selection) && !grab.pending && !grab.locked) cancelPointer(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelPointer(); });
container.addEventListener('contextmenu', e => e.preventDefault());
container.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
container.addEventListener('pointermove', e => {
  if (reading?.pointerMove(e)) return;
  if (grab.locked) return;
  if (grab.motion) { grab.moveAbsolute(e); return; }
  if (down && e.pointerId === down.id) {
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    const primary = down.vertical ? dy : dx, secondary = down.vertical ? dx : dy;
    if (!down.mode && Math.abs(primary) > 5 && Math.abs(primary) > Math.abs(secondary)) {
      if (down.vertical) down.direction = dy < 0 ? 1 : -1;
      if (book.beginDrag(down.direction)) { down.mode = 'page'; grab.start(e, dx, dy); }
    }
    if (down.mode === 'page') grab.moveAbsolute(e);
  }
  const note = !down && hitNote(e);
  const comment = !down && !note && reading?.hoverComment(e);
  if (down || note) reading?.popover.hide();
  container.title = note ? 'Editar comentário' : '';
  container.style.cursor = note ? 'pointer' : reading?.mode !== 'read' && hitPage(e) ? 'crosshair' : comment ? 'help' : hit(e) || e.shiftKey ? (down ? 'grabbing' : 'grab') : 'default';
  if (down || note || e.shiftKey || e.buttons) reading?.hideBrushCursor();
  else reading?.updateBrushCursor(e, hitPage(e));
});
container.addEventListener('pointerleave', () => { reading?.popover.hide(); reading?.hideBrushCursor(); container.title = ''; });
container.addEventListener('wheel', e => {
  reading?.popover.hide();
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? sceneHeight : 1;
  rig.wheel(e.deltaX * unit, e.deltaY * unit, sceneHeight, { shift: e.shiftKey, zoom: e.ctrlKey || e.metaKey });
}, { passive: false });

let previous = performance.now();
reading = new ReadingUI({ container, getBook: () => book, hitPage, brushDiameter, inform, postIts, layout: resize, stopInteraction() { stopFlipping(); cancelPointer(); book.navigation.stop(); closePageJump(); setSettings(false); } });
reading.setDocument('demo-v1');
library = new Library({ open: load, pick: pickBook, inform, importFiles, inspect: file => openSource(file), busy: () => loading || importing || !document.body.classList.contains('library-visible'),
  beforeHome() {
    if (reading.hasUnsavedDraft) { inform('Salve ou cancele o comentário antes de voltar à biblioteca.'); return false; }
    reading.popover.hide(); pressed.clear(); reading.hooks.stopInteraction(); reading.closeSearch(); reading.closeEditor(); return true;
  },
  demo() {
    scene.remove(book.group); book.dispose(); book = new Book(demo(), inform, { viewMode }); scene.add(book.group);
    syncEPUBSettings();
    reading.setDocument('demo-v1'); library.hasDemo = true; rig.reset(); resize(); lastPageState = null; document.title = 'BookReader';
  },
});
if (window.desktop) {
  const desktopFile = async descriptor => {
    const url = new URL(descriptor.url);
    if (url.protocol !== 'book-app:' || url.host !== 'reader' || !/^\/open\/[a-f0-9-]+$/.test(url.pathname)) throw new Error('Arquivo inválido.');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Não foi possível ler o arquivo.');
    const blob = await response.blob(); return new File([blob], descriptor.name, { type: blob.type });
  };
  window.desktop.onBook(async descriptor => {
    const task = importQueue.then(async () => {
      importing = true;
      try {
        await currentLoad;
        const file = await desktopFile(descriptor);
        importing = false; await load(file);
      } finally { importing = false; }
    });
    const operation = task.catch(error => inform(error.message || 'Não foi possível abrir o arquivo.'));
    importQueue = operation;
    try { await operation; } finally { void window.desktop.bookFinished().catch(() => {}); }
  });
  window.desktop.onImport(async descriptors => {
    try {
      await importFiles(descriptors.map(descriptor => ({ name: descriptor.name, getFile: () => desktopFile(descriptor) })));
    } finally { void window.desktop.bookFinished().catch(() => {}); }
  });
  window.desktop.onAction(action => {
    if (action === 'library') library.show();
    if (action === 'diagnostics') toggleDev();
    if (action === 'undo' || action === 'redo') {
      const active = document.activeElement;
      if (active?.closest('input, textarea, [contenteditable="true"]')) document.execCommand(action);
      else if (!active?.closest('.app-color-panel') && !document.body.classList.contains('library-visible') && !document.querySelector('dialog[open]')) reading[action]();
    }
  });
  void window.desktop.ready().catch(() => inform('Não foi possível conectar ao aplicativo desktop.'));
}
addEventListener('pagehide', () => library.update(book.visiblePages[0] ?? book.source.count));
let shadowBook, shadowShape = -1, shadowNavigation = -1;
let fps = 60, lastDev = 0;
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - previous) / 1000, .05); previous = now;
  if (document.body.classList.contains('library-visible')) return;
  fps += ((1 / Math.max(.001, dt)) - fps) * .05;
  if (heldFlip) {
    if ((now - heldFlip.started) / 1000 > .35) book.navigation.hold(heldFlip.direction);
  }
  book.update(dt);
  paperSurface.updateBook(book);
  const turningPages = String(book.navigation.turns.size);
  if (container.dataset.turningPages !== turningPages) container.dataset.turningPages = turningPages;
  syncNavigationUI();
  reading.tick();
  if (!loading) library.update(book.visiblePages[0] ?? book.source.count, book.visiblePages);
  for (const leaf of book.meshes.values()) {
    for (const material of leaf.materials) material.wireframe = wireframe;
    for (const layer of leaf.markLayers) layer.material.wireframe = wireframe;
  }
  book.blockMaterial.wireframe = wireframe;
  book.group.position.x = -book.center;
  postIts.group.position.copy(book.group.position);
  const horizontal = Number(pressed.has('KeyD')) - Number(pressed.has('KeyA'));
  const vertical = Number(pressed.has('KeyW')) - Number(pressed.has('KeyS'));
  rig.bookBounds = book.viewMode === 'single'
    ? { left: -book.width / 2, right: book.width / 2, height: book.height }
    : { left: -book.width * Math.min(1, book.progressFor(0) * 4) - book.center, right: book.width * Math.min(1, (1 - book.progressFor(book.leaves.length - 1)) * 4) - book.center, height: book.height };
  rig.update(dt, horizontal, vertical, reducedMotion.matches);
  if (horizontal || vertical || down) reading.popover.hide();
  postIts.update(dt, camera, sceneWidth, sceneHeight, sceneTop);
  const distance = rig.baseDistance * rig.zoom;
  const pagePixels = sceneHeight * renderer.getPixelRatio() * book.height / (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  book.refreshTextures(pagePixels);
  book.flushTextureUpdates(renderer);
  if (shadowBook !== book || shadowShape !== book.shapeRevision || shadowNavigation !== book.navigation.revision) {
    renderer.shadowMap.needsUpdate = true;
    shadowBook = book; shadowShape = book.shapeRevision; shadowNavigation = book.navigation.revision;
  }
  renderer.render(scene, camera);
  if (!devCard.hidden && now - lastDev > 300) {
    lastDev = now;
    const visible = [...book.meshes.values()].filter(leaf => leaf.group.visible).length;
    document.querySelector('#dev-stats').textContent = `${fps.toFixed(0)} FPS · ${(1000 / fps).toFixed(1)} ms\n${renderer.info.render.calls} draw calls\n${renderer.info.render.triangles.toLocaleString('pt-BR')} triângulos / frame\n${visible} folhas visíveis · ${book.meshes.size} ativas\n${book.pool.length} malhas na reserva\n${book.animations.length} viradas simultâneas\n${renderer.info.memory.textures} texturas GPU (inclui cena)\n${renderer.info.memory.geometries} geometrias GPU\n${book.source.count} páginas · ${Math.round(renderer.getPixelRatio() * 100)}% DPR\nWireframe: ${wireframe ? 'ligado' : 'desligado'}`;
  }
});
