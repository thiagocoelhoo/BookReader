import { annotationId, cleanAnnotations, cleanRects, readAnnotations, writeAnnotations } from './annotations.js';
import { searchSource, selectionBetween, findInPage } from './text-search.js';
import { CommentPopover } from './comment-popover.js';
import { closeColorPicker } from './color-picker.js';

const $ = selector => document.querySelector(selector);
const typing = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');
const bounded = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

export class ReadingUI {
  constructor(hooks) {
    this.hooks = hooks; this.mode = 'read'; this.items = []; this.history = []; this.future = []; this.matches = []; this.matchIndex = -1; this.version = 0;
    this.popover = new CommentPopover(hooks.container);
    hooks.postIts.actions = { edit: item => this.edit(item), remove: item => { this.popover.hide(); this.remove(item.id); } };
    let preferences;
    try { this.storage = localStorage; } catch { this.storage = null; }
    try { preferences = JSON.parse(this.storage?.getItem('entre-paginas:reader-ui:v1') ?? 'null'); } catch { /* Ignore malformed UI preferences. */ }
    this.commentsVisible = preferences?.comments !== false; this.toolsVisible = preferences?.tools !== false;
    hooks.postIts.editingEnabled = this.toolsVisible;
    this.color = /^#[0-9a-f]{6}$/i.test(preferences?.color ?? '') ? preferences.color : '#d8ac25';
    this.brush = {
      width: bounded(preferences?.brush?.width, .0035, 1 / 1400, 80 / 1400),
      eraserWidth: bounded(preferences?.brush?.eraserWidth, 32 / 1400, 2 / 1400, .08),
      opacity: bounded(preferences?.brush?.opacity, 1, .01, 1), softness: bounded(preferences?.brush?.softness, 0, 0, 1),
      texture: ['solid', 'pencil', 'chalk'].includes(preferences?.brush?.texture) ? preferences.brush.texture : 'solid',
    };
    this.toolsExpanded = preferences?.expanded !== false;
    this.advancedOpen = false;
    $('#annotation-panel').hidden = !this.toolsExpanded;
    $('#annotation-toggle').setAttribute('aria-expanded', String(this.toolsExpanded));
    $('#annotation-toggle').onclick = () => this.setToolsExpanded(!this.toolsExpanded);
    $('#annotation-close').onclick = () => this.setToolsExpanded(false);
    $('#brush-options-close').onclick = () => this.setAdvancedOptions(false);
    document.addEventListener('pointerdown', event => {
      if (!this.advancedOpen || event.target.closest?.('.app-color-panel, [data-reading-tool]')) return;
      if (!$('#brush-options').contains(event.target)) this.setAdvancedOptions(false, false);
    }, true);
    addEventListener('resize', () => { if (this.advancedOpen) this.positionAdvancedOptions(); });
    for (const [id, property, scale] of [['brush-size', 'width', 1400], ['eraser-size', 'eraserWidth', 1400], ['brush-opacity', 'opacity', 100], ['brush-softness', 'softness', 100]]) {
      $(`#${id}`).oninput = event => { this.brush[property] = Number(event.target.value) / scale; this.syncBrushUI(); this.saveUI(); };
    }
    $('#brush-texture').onchange = event => { this.brush.texture = event.target.value; this.saveUI(); };
    $('#annotation-custom-color').oninput = event => this.setColor(event.target.value);
    this.syncBrushUI();
    $('#show-comments').checked = this.commentsVisible; $('#show-annotation-tools').checked = this.toolsVisible;
    $('#annotation-tools').hidden = !this.toolsVisible;
    $('#show-comments').onchange = event => this.setCommentsVisible(event.target.checked);
    $('#show-annotation-tools').onchange = event => {
      this.toolsVisible = event.target.checked;
      hooks.postIts.editingEnabled = this.toolsVisible;
      if (!this.toolsVisible) { this.cancelSelection(); this.selected = null; this.setMode('read', false); $('#text-selection').hidden = true; }
      $('#annotation-tools').hidden = !this.toolsVisible; this.saveUI();
    };
    for (const button of document.querySelectorAll('[data-color]')) {
      button.style.setProperty('--swatch-color', button.dataset.color);
      button.setAttribute('aria-pressed', String(button.dataset.color === this.color));
      button.onclick = () => {
        this.setColor(button.dataset.color); hooks.container.focus({ preventScroll: true });
      };
    }
    $('#open-search').onclick = () => this.openSearch();
    $('#postit-next').onclick = () => { this.notePage = (this.notePage ?? 0) + 1; this.renderCards(); };
    $('#postit-previous').onclick = () => { this.notePage = (this.notePage ?? 0) - 1; this.renderCards(); };
    $('#add-page-note').onclick = () => this.edit({ id: annotationId(), kind: 'note', page: (hooks.getBook().visiblePages.at(-1) ?? hooks.getBook().source.count) - 1, color: this.color, rects: [], quote: '', comment: '' });
    for (const button of document.querySelectorAll('[data-reading-tool]')) button.onclick = () => this.activateTool(button.dataset.readingTool);
    $('#annotation-undo').onclick = () => this.undo();
    $('#annotation-redo').onclick = () => this.redo();
    $('#search-form').onsubmit = event => { event.preventDefault(); this.search(); };
    $('#search-close').onclick = () => this.closeSearch();
    $('#search-cancel').onclick = () => this.searchController?.abort();
    $('#search-previous').onclick = () => this.goMatch(-1);
    $('#search-next').onclick = () => this.goMatch(1);
    $('#search-clear').onclick = () => { this.searchController?.abort(); this.query = ''; this.currentMatches = []; this.matches = []; this.matchIndex = -1; this.updateSearchNav(); this.syncDecorations(); };
    $('#selection-close').onclick = () => { $('#text-selection').hidden = true; this.selected = null; this.syncDecorations(); };
    $('#selection-copy').onclick = async () => {
      try { await navigator.clipboard.writeText($('#selected-text').value); this.hooks.inform('Texto copiado.', 1800); }
      catch { $('#selected-text').focus(); $('#selected-text').select(); this.hooks.inform('Use Ctrl+C para copiar o texto selecionado.'); }
    };
    for (const kind of ['underline', 'highlight', 'note']) $(`#selection-${kind}`).onclick = () => {
      if (!this.selected) return;
      const item = { ...this.selected, kind, id: annotationId(), color: this.color, comment: '' };
      if (kind === 'note') this.edit(item); else this.commit(item);
    };
    $('#delete-note').onclick = () => { if (this.draft) this.remove(this.draft.id); this.closeEditor(); };
    $('#note-editor-close').onclick = () => this.closeEditor();
    $('#note-text').oninput = () => $('#note-text').setCustomValidity('');
    $('#note-text').onkeydown = event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); $('#note-form').requestSubmit(); } };
    $('#note-form').onsubmit = event => {
      event.preventDefault(); const comment = $('#note-text').value.trim();
      if (!comment) { $('#note-text').setCustomValidity('Escreva um comentário.'); $('#note-text').reportValidity(); return; }
      if (this.commit({ ...this.draft, comment }) === false) return;
      this.closeEditor();
    };
    $('#note-editor').addEventListener('cancel', event => { event.preventDefault(); this.closeEditor(); });
  }

  setDocument(id) {
    this.popover.hide(); this.hooks.postIts.clear(); this.cardState = '';
    this.searchController?.abort(); this.version++; this.id = id; this.selection = this.preview = this.selected = null; this.query = ''; this.currentMatches = [];
    this.items = readAnnotations(this.storage, id, this.hooks.getBook().source.count); this.history = []; this.future = []; this.matches = []; this.matchIndex = -1;
    $('#search-results').replaceChildren(); $('#search-status').textContent = ''; $('#note-editor').close(); $('#search-dialog').hidden = true; $('#text-selection').hidden = true;
    this.setMode('read'); this.syncHistory(); this.updateSearchNav(); this.syncDecorations(); this.renderCards(); this.hooks.layout(); this.lastVisible = '';
  }

  setMode(mode, focus = true) {
    if (mode !== 'read' && !this.toolsVisible) return;
    this.cancelSelection();
    this.popover.hide();
    this.mode = mode; this.selection = this.preview = null;
    if (focus) this.hooks.stopInteraction();
    for (const button of document.querySelectorAll('[data-reading-tool]')) button.setAttribute('aria-pressed', String(button.dataset.readingTool === mode));
    $('#annotation-tools').hidden = !this.toolsVisible;
    $('#annotation-hint').textContent = mode === 'read' ? 'Arraste a folha para virar.' : mode === 'draw' ? 'Arraste para desenhar. Ctrl+Z desfaz; Ctrl+Y refaz. Esc volta à leitura.' : mode === 'erase' ? 'Apaga partes dos desenhos, sem alterar o documento ou outras marcações. Esc volta à leitura.' : 'Arraste do início ao fim do texto. Em imagens, selecione uma área. Esc volta à leitura.';
    this.syncAdvancedOptions();
    this.hooks.container.dataset.readingMode = mode;
    this.syncDecorations(); if (focus) this.hooks.container.focus({ preventScroll: true });
  }

  saveUI() {
    try { this.storage?.setItem('entre-paginas:reader-ui:v1', JSON.stringify({ comments: this.commentsVisible, tools: this.toolsVisible, color: this.color, brush: this.brush, expanded: this.toolsExpanded })); } catch { /* Still usable without persistence. */ }
  }
  setToolsExpanded(value) {
    this.toolsExpanded = value;
    if (!value) { this.setAdvancedOptions(false, false); closeColorPicker(); }
    $('#annotation-panel').hidden = !value; $('#annotation-toggle').setAttribute('aria-expanded', String(value));
    this.saveUI(); $('#annotation-toggle').focus({ preventScroll: true });
  }
  syncAdvancedOptions() {
    const available = ['draw', 'erase', 'underline', 'highlight', 'note'].includes(this.mode);
    $('#brush-options-title').textContent = this.mode === 'draw' ? 'Opções do pincel' : this.mode === 'erase' ? 'Opções da borracha' : 'Cor da anotação';
    for (const option of document.querySelectorAll('[data-brush-option]')) {
      option.hidden = option.dataset.brushOption === 'color' ? !available || this.mode === 'erase' : option.dataset.brushOption !== this.mode;
    }
    if (!available) this.setAdvancedOptions(false, false);
  }
  activateTool(mode) {
    const sameTool = this.mode === mode, wasOpen = this.advancedOpen;
    this.setMode(mode);
    this.setAdvancedOptions(sameTool ? !wasOpen : true, false);
  }
  positionAdvancedOptions() {
    const popup = $('#brush-options'), tools = $('#annotation-tools').getBoundingClientRect();
    const button = $(`[data-reading-tool="${this.mode}"]`), anchor = button.getBoundingClientRect();
    const minimumTop = 12 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--window-titlebar-height')) || 0);
    popup.style.maxHeight = `${Math.max(100, tools.top - minimumTop - 12)}px`;
    const bounds = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(12, Math.min(innerWidth - bounds.width - 12, anchor.left))}px`;
    popup.style.top = `${Math.max(minimumTop, tools.top - bounds.height - 12)}px`;
  }
  setAdvancedOptions(value, focus = true) {
    const available = ['draw', 'erase', 'underline', 'highlight', 'note'].includes(this.mode) && this.toolsExpanded && this.toolsVisible;
    const open = Boolean(value && available);
    if (!open && this.advancedOpen) closeColorPicker();
    this.advancedOpen = open; $('#brush-options').hidden = !open;
    for (const button of document.querySelectorAll('[data-reading-tool]')) {
      if (!['draw', 'erase', 'underline', 'highlight', 'note'].includes(button.dataset.readingTool)) continue;
      button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-controls', 'brush-options');
      button.setAttribute('aria-expanded', String(open && button.dataset.readingTool === this.mode));
    }
    if (open) this.positionAdvancedOptions();
    if (focus) (open ? $('#brush-options-close') : $(`[data-reading-tool="${this.mode}"]`)).focus({ preventScroll: true });
  }
  setColor(color) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    this.color = color;
    for (const swatch of document.querySelectorAll('[data-color]')) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color));
    $('#annotation-custom-color').value = color; this.saveUI(); this.syncDecorations();
  }
  syncBrushUI() {
    for (const [id, property, scale, suffix] of [['brush-size', 'width', 1400, ' px'], ['eraser-size', 'eraserWidth', 1400, ' px'], ['brush-opacity', 'opacity', 100, '%'], ['brush-softness', 'softness', 100, '%']]) {
      const value = Math.round(this.brush[property] * scale); $(`#${id}`).value = value; $(`#${id}-value`).value = `${value}${suffix}`;
    }
    $('#brush-texture').value = this.brush.texture; $('#annotation-custom-color').value = this.color;
  }
  setCommentsVisible(value) {
    this.commentsVisible = value;
    this.popover.hide(); this.saveUI(); this.renderCards(); this.hooks.layout();
  }

  persist() {
    this.popover.hide();
    try { if (!this.storage) throw new Error(); writeAnnotations(this.storage, this.id, this.items); }
    catch { this.hooks.inform('Não foi possível salvar no navegador. As anotações ficam apenas nesta sessão.'); }
    this.syncDecorations(); this.renderCards(); this.syncHistory();
  }
  syncHistory() { $('#annotation-undo').disabled = !this.history.length; $('#annotation-redo').disabled = !this.future.length; }
  undo() {
    if (!this.toolsVisible) return;
    if (this.selection) { this.cancelSelection(); return; }
    if (!this.history.length) return;
    this.future.push([...this.items]); this.items = this.history.pop(); this.selected = null; $('#text-selection').hidden = true; this.persist();
  }
  redo() {
    if (!this.toolsVisible || this.selection || !this.future.length) return;
    this.history.push([...this.items]); this.items = this.future.pop(); this.selected = null; $('#text-selection').hidden = true; this.persist();
  }
  remember() { this.history.push([...this.items]); if (this.history.length > 20) this.history.shift(); this.future = []; }
  commit(item) { const index = this.items.findIndex(note => note.id === item.id); if (index < 0 && this.items.length >= 5000) { this.hooks.inform('Limite de 5.000 anotações neste livro.'); return false; } const clean = cleanAnnotations([item], this.hooks.getBook().source.count)[0]; if (!clean) return false; this.remember(); if (index < 0) this.items.push(clean); else this.items[index] = clean; this.persist(); return true; }
  remove(id) { if (!this.items.some(item => item.id === id)) return; this.remember(); this.items = this.items.filter(item => item.id !== id); this.persist(); }

  edit(item) {
    if (!this.toolsVisible) return;
    this.popover.hide();
    this.hooks.stopInteraction(); this.draft = item;
    $('#note-editor-title').textContent = `Comentário · página ${item.page + 1}`;
    $('#note-quote').textContent = item.quote || 'Comentário da página / área marcada';
    $('#note-text').value = item.comment; $('#note-text').setCustomValidity('');
    $('#delete-note').hidden = !this.items.some(note => note.id === item.id);
    if (!$('#note-editor').open) $('#note-editor').showModal(); $('#note-text').focus();
    this.syncDecorations();
  }
  closeEditor() { $('#note-editor').close(); this.draft = null; this.syncDecorations(); this.hooks.container.focus({ preventScroll: true }); }
  get hasUnsavedDraft() { return $('#note-editor').open && $('#note-text').value.trim() !== (this.draft?.comment ?? '').trim(); }

  renderCards() {
    const book = this.hooks.getBook(), visible = new Set(book.visiblePages.map(page => page - 1));
    const items = this.items.filter(item => visible.has(item.page) && item.kind !== 'erase' && (item.kind !== 'draw' || item.comment));
    const count = Math.max(1, Math.ceil(items.length / 3));
    this.notePage = ((this.notePage ?? 0) % count + count) % count;
    const moving = book.animations.length > 0 || book.navigation.destination != null;
    this.hooks.postIts.set(this.commentsVisible && !moving ? items.slice(this.notePage * 3, this.notePage * 3 + 3) : [], book);
    $('#postit-navigation').hidden = !this.commentsVisible || !items.length || moving;
    $('#postit-position').textContent = `${items.length} notas · ${this.notePage + 1}/${count}`;
  }

  syncDecorations() {
    const map = new Map();
    const add = (page, item) => { if (!map.has(page)) map.set(page, []); map.get(page).push(item); };
    for (const item of this.items) add(item.page, item);
    for (const match of this.currentMatches ?? []) add(match.page, { kind: 'search', rects: match.rects, color: '#ffcf38' });
    const match = this.matches[this.matchIndex]; if (match) add(match.page, { kind: 'search', rects: match.rects, color: '#ff922b' });
    if (this.selected) add(this.selected.page, { kind: 'search', rects: this.selected.rects, color: '#55aaff' });
    if ($('#note-editor').open && this.draft) add(this.draft.page, { kind: 'search', rects: this.draft.rects, color: this.draft.color });
    if (this.preview) add(this.preview.page, { ...this.preview, color: this.preview.color ?? (this.mode === 'select' ? '#55aaff' : this.color) });
    this.hooks.getBook().decorations = map;
  }

  pointerDown(event) {
    this.popover.hide();
    if (this.mode === 'read' || event.button !== 0 || event.shiftKey) return false;
    if (this.hooks.getBook().animations.length) return true;
    const hit = this.hooks.hitPage(event); if (!hit) return true;
    event.preventDefault(); this.hooks.container.setPointerCapture(event.pointerId);
    this.selection = { page: hit.page, x: hit.x, y: hit.y, endX: hit.x, endY: hit.y, pointerId: event.pointerId, mode: this.mode, version: this.version };
    const selection = this.selection, source = this.hooks.getBook().source;
    if (this.mode === 'draw' || this.mode === 'erase') {
      selection.paths = [[{ x: hit.x, y: hit.y }]]; selection.color = this.color;
      selection.brush = { width: this.mode === 'erase' ? this.brush.eraserWidth : this.brush.width, opacity: this.mode === 'erase' ? 1 : this.brush.opacity, texture: this.mode === 'erase' ? 'solid' : this.brush.texture, softness: this.mode === 'erase' ? 0 : this.brush.softness };
      selection.textReady = Promise.resolve(null); this.updateBrushCursor(event, hit); this.updatePreview(); return true;
    }
    selection.textReady = source.getText ? source.getText(hit.page).then(page => {
      selection.textPage = page;
      if (this.selection === selection) this.updatePreview();
      return page;
    }).catch(error => { selection.textError = error; return null; }) : Promise.resolve(null);
    if (!source.getText) selection.textPage = null;
    return true;
  }
  pointerMove(event) {
    if (!this.selection || event.pointerId !== this.selection.pointerId) return false;
    if (this.selection.mode === 'draw' || this.selection.mode === 'erase') {
      const events = event.getCoalescedEvents?.();
      for (const sample of events?.length ? events : [event]) this.drawSample(sample);
      this.updateBrushCursor(event, this.hooks.hitPage(event));
      this.updatePreview(); return true;
    }
    const hit = this.hooks.hitPage(event);
    if (hit?.page === this.selection.page) { this.selection.endX = hit.x; this.selection.endY = hit.y; }
    this.updatePreview();
    return true;
  }
  updatePreview() {
    const selection = this.selection; if (!selection) return;
    const page = selection.textPage;
    if (selection.mode === 'draw' || selection.mode === 'erase') {
      this.preview = { page: selection.page, kind: selection.mode, rects: [], paths: selection.paths, color: selection.color, ...selection.brush };
    } else if (page?.runs.some(run => run.str.trim())) {
      const text = selectionBetween(page, selection, { x: selection.endX, y: selection.endY });
      this.preview = { page: selection.page, rects: text.rects, kind: ['select', 'note'].includes(selection.mode) ? 'search' : selection.mode };
    } else if (page !== undefined && selection.mode !== 'select') {
      this.preview = { page: selection.page, rects: [this.area(selection)], kind: 'selection' };
    } else this.preview = null;
    if (!this.previewFrame) this.previewFrame = requestAnimationFrame(() => { this.previewFrame = null; this.syncDecorations(); });
  }
  drawSample(event) {
    const selection = this.selection, hit = this.hooks.hitPage(event);
    if (hit?.page !== selection.page) { selection.penUp = true; return; }
    if (selection.penUp) {
      if (selection.paths.length >= 32) return;
      selection.paths.push([]); selection.penUp = false;
    }
    let path = selection.paths.at(-1), previous = path.at(-1);
    if (previous && Math.hypot(hit.x - previous.x, hit.y - previous.y) < .0008) return;
    if (selection.paths.reduce((total, path) => total + path.length, 0) >= 2048) {
      selection.paths = selection.paths.map(path => path.filter((_, index) => index % 2 === 0 || index === path.length - 1));
      path = selection.paths.at(-1);
    }
    path.push({ x: hit.x, y: hit.y });
  }
  area(selection) {
    return cleanRects([{ x: Math.min(selection.x, selection.endX), y: Math.min(selection.y, selection.endY), width: Math.max(.012, Math.abs(selection.x - selection.endX)), height: Math.max(.015, Math.abs(selection.y - selection.endY)) }])[0];
  }
  pointerUp(event) {
    if (!this.selection || event.pointerId !== this.selection.pointerId) return false;
    this.pointerMove(event);
    const selection = this.selection; this.selection = this.preview = null; this.updateBrushCursor(event, this.hooks.hitPage(event)); this.syncDecorations();
    this.finishSelection(selection).catch(error => { if (selection.version === this.version) this.hooks.inform(error.message); });
    return true;
  }
  hideBrushCursor() { $('#brush-cursor').hidden = true; delete this.hooks.container.dataset.brushActive; this.brushPointer = null; }
  updateBrushCursor(event, hit) {
    const selection = this.selection, cursor = $('#brush-cursor');
    const brushMode = ['draw', 'erase'].includes(this.mode), book = this.hooks.getBook();
    if (!brushMode || !this.toolsVisible) { this.hideBrushCursor(); return; }
    this.brushPointer = { clientX: event.clientX, clientY: event.clientY };
    const visible = brushMode && this.toolsVisible && hit && (!selection || hit.page === selection.page) && !book.animations.length && book.navigation.destination == null;
    cursor.hidden = !visible; this.hooks.container.dataset.brushActive = String(Boolean(visible));
    if (!visible) return;
    const width = selection?.brush?.width ?? (this.mode === 'erase' ? this.brush.eraserWidth : this.brush.width);
    const diameter = Math.max(1, this.hooks.brushDiameter(hit, width));
    cursor.style.backgroundColor = selection?.mode === 'draw' ? selection.color : 'transparent';
    cursor.style.left = `${event.clientX}px`; cursor.style.top = `${event.clientY}px`;
    cursor.style.width = cursor.style.height = `${diameter}px`;
  }
  cancelSelection() { this.hideBrushCursor(); if (this.selection) { this.selection = this.preview = null; this.syncDecorations(); } }
  async finishSelection(selection) {
    if (selection.mode === 'draw' || selection.mode === 'erase') {
      if (selection.version !== this.version) return;
      if (selection.mode === 'erase' && !this.items.some(item => item.kind === 'draw' && item.page === selection.page)) return;
      this.commit({ id: annotationId(), page: selection.page, kind: selection.mode, color: selection.color, paths: selection.paths, ...selection.brush, rects: [], quote: '', comment: '' });
      return;
    }
    const area = this.area(selection), pageText = await selection.textReady;
    if (selection.textError) throw selection.textError;
    const hasText = pageText?.runs.some(run => run.str.trim());
    const text = hasText ? selectionBetween(pageText, selection, { x: selection.endX, y: selection.endY }) : { rects: [], quote: '' };
    if (selection.version !== this.version) return;
    if (hasText && !text.quote.trim()) return;
    if (selection.mode === 'select') {
      if (!text.quote.trim()) { this.hooks.inform('Não há texto selecionável aqui. Páginas digitalizadas precisam de OCR.'); return; }
      this.selected = { page: selection.page, rects: cleanRects(text.rects), quote: text.quote };
      $('#selected-text').value = text.quote; $('#text-selection').hidden = false;
      this.syncDecorations(); return;
    }
    const item = { id: annotationId(), page: selection.page, kind: selection.mode, color: this.color, rects: cleanRects(text.rects.length ? text.rects : [area]), quote: text.quote, comment: '' };
    if (selection.mode === 'note') this.edit(item); else { this.commit(item); this.hooks.inform(selection.mode === 'underline' ? 'Sublinhado salvo.' : 'Marca-texto salvo.', 2000); }
  }

  openSearch() {
    this.hooks.stopInteraction();
    $('#search-help').textContent = this.hooks.getBook().source.getText ? 'Busca sem diferenciar maiúsculas e acentos. PDFs digitalizados precisam de OCR.' : 'Este livro é composto por imagens. Não há texto pesquisável sem OCR; você ainda pode anotar áreas.';
    $('#search-dialog').hidden = false; this.hooks.layout(); $('#search-query').focus(); $('#search-query').select();
  }
  closeSearch() { this.searchController?.abort(); $('#search-dialog').hidden = true; this.hooks.layout(); this.hooks.container.focus({ preventScroll: true }); }
  async search() {
    this.searchController?.abort(); const controller = this.searchController = new AbortController(), version = this.version;
    this.matches = []; this.matchIndex = -1; $('#search-results').replaceChildren(); this.updateSearchNav(); this.syncDecorations();
    this.query = $('#search-query').value.trim(); this.refreshVisibleMatches();
    $('#search-cancel').hidden = false;
    try {
      const result = await searchSource(this.hooks.getBook().source, $('#search-query').value, { signal: controller.signal, onProgress: (page, count) => { $('#search-status').textContent = `Buscando… ${page}/${count}`; } });
      if (version !== this.version) return;
      this.matches = result.matches;
      $('#search-status').textContent = result.matches.length ? `${result.matches.length} resultados${result.truncated ? ' (limite atingido; refine a busca)' : ''}` : result.hasText ? 'Nenhum resultado.' : 'Não há texto pesquisável neste livro. É necessário OCR.';
      for (const [index, match] of this.matches.entries()) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = `Página ${match.page + 1} — ${match.snippet}`;
        button.onclick = () => { this.matchIndex = index; this.showMatch(); }; $('#search-results').append(button);
      }
      this.updateSearchNav();
    } catch (error) { if (version === this.version && this.searchController === controller) $('#search-status').textContent = error.name === 'AbortError' ? 'Busca cancelada.' : error.message; }
    finally { if (this.searchController === controller) $('#search-cancel').hidden = true; }
  }
  updateSearchNav() { $('#search-navigation').hidden = !this.matches.length; $('#search-position').textContent = this.matchIndex < 0 ? `${this.matches.length} resultados` : `${this.matchIndex + 1} / ${this.matches.length}`; }
  goMatch(delta) { if (this.matches.length) { this.matchIndex = this.matchIndex < 0 ? (delta > 0 ? 0 : this.matches.length - 1) : (this.matchIndex + delta + this.matches.length) % this.matches.length; this.showMatch(); } }
  showMatch() { this.hooks.stopInteraction(); this.hooks.getBook().goToPage(this.matches[this.matchIndex].page + 1); this.syncDecorations(); this.updateSearchNav(); this.hooks.container.focus({ preventScroll: true }); }

  async refreshVisibleMatches() {
    const book = this.hooks.getBook(), version = this.version, query = this.query, request = this.matchRequest = (this.matchRequest ?? 0) + 1;
    this.currentMatches = []; this.syncDecorations();
    if (!query || !book.source.getText) return;
    try {
      const results = await Promise.all(book.visiblePages.map(async number => findInPage(await book.source.getText(number - 1), query, Infinity).map(match => ({ page: number - 1, ...match }))));
      if (version !== this.version || query !== this.query || request !== this.matchRequest) return;
      this.currentMatches = results.flat(); this.syncDecorations();
    } catch { /* Loading/disposal errors are reported by the source. */ }
  }
  hoverComment(event) {
    const book = this.hooks.getBook();
    if (!this.commentsVisible || this.selection || book.animations.length || book.navigation.destination != null || $('#note-editor').open) { this.popover.hide(); return false; }
    return this.popover.show(this.hooks.hitPage(event), event, this.items);
  }
  tick() {
    const book = this.hooks.getBook(), visible = book.visiblePages.join(',');
    if (this.selection && book.animations.length) this.cancelSelection();
    if (this.brushPointer) this.updateBrushCursor(this.brushPointer, this.hooks.hitPage(this.brushPointer));
    const state = `${visible}:${book.animations.length > 0 || book.navigation.destination != null}`;
    const changed = visible !== this.lastVisible;
    if (changed) { this.lastVisible = visible; this.notePage = 0; this.refreshVisibleMatches(); }
    if (state !== this.cardState || changed) { this.cardState = state; this.popover.hide(); this.renderCards(); }
  }

  handleKey(event) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !typing(event.target) && !document.querySelector('dialog[open]') && this.toolsVisible) {
      if (event.code === 'KeyZ' || event.code === 'KeyY') {
        event.preventDefault();
        if (!event.repeat) { if (event.code === 'KeyY' || event.shiftKey) this.redo(); else this.undo(); }
        return true;
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyF') { event.preventDefault(); this.openSearch(); return true; }
    if (event.code === 'Escape') {
      if ($('#note-editor').open) { event.preventDefault(); this.closeEditor(); return true; }
      if (this.advancedOpen) { event.preventDefault(); this.setAdvancedOptions(false); return true; }
      if (!$('#text-selection').hidden) { event.preventDefault(); $('#selection-close').click(); return true; }
      if (!$('#search-dialog').hidden) { event.preventDefault(); this.closeSearch(); return true; }
      if (this.mode !== 'read' || this.selection) { event.preventDefault(); this.setMode('read'); return true; }
    }
    if (typing(event.target) || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
    if (event.code === 'KeyF') { event.preventDefault(); this.openSearch(); return true; }
    if (!this.toolsVisible) return false;
    const tool = { KeyU: 'underline', KeyH: 'highlight', KeyN: 'note', KeyT: 'select', KeyL: 'draw', KeyE: 'erase' }[event.code];
    if (tool) { event.preventDefault(); this.activateTool(tool); return true; }
    return false;
  }
}
