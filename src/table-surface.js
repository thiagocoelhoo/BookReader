import * as THREE from 'three';
import { storage } from './storage.js';
import { imageDimensions } from './image-dimensions.js';

const $ = selector => document.querySelector(selector);
const KEY = 'entre-paginas:table-texture:v1';
const kinds = ['wood', 'linen', 'paper', 'custom'];

async function customStore(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('livo-appearance', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  try { return await new Promise((resolve, reject) => {
    const transaction = db.transaction('images', mode), request = operation(transaction.objectStore('images'));
    transaction.oncomplete = () => resolve(request.result); transaction.onerror = transaction.onabort = () => reject(transaction.error);
  }); } finally { db.close(); }
}

function pattern(kind) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(512, 512);
  let seed = 123456;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = (seed / 4294967296 - .5), offset = (y * 512 + x) * 4;
    let base, variation;
    if (kind === 'wood') {
      const wave = Math.sin(y / 512 * Math.PI * 38 + Math.sin(x / 512 * Math.PI * 2) * 1.8 + Math.sin(x / 512 * Math.PI * 4) * .35);
      variation = wave * 7 + Math.sin(y / 512 * Math.PI * 174 + Math.sin(x / 512 * Math.PI * 2)) * 2 + noise * 6;
      base = [169, 128, 86];
    } else if (kind === 'linen') {
      variation = ((x % 4 < 2 ? 1 : -1) + (y % 4 < 2 ? 1 : -1)) * 3 + noise * 7;
      base = [197, 194, 181];
    } else { variation = noise * 10; base = [225, 220, 207]; }
    for (let channel = 0; channel < 3; channel++) image.data[offset + channel] = base[channel] + variation;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0); return canvas;
}

async function decode(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('A imagem deve ter no máximo 25 MB.');
  if (!/\.(png|jpe?g|webp)$/i.test(file.name ?? '') && !/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Escolha uma imagem PNG, JPEG ou WebP.');
  const dimensions = imageDimensions(new Uint8Array(await file.arrayBuffer()));
  if (!dimensions || dimensions.width < 1 || dimensions.height < 1 || dimensions.width * dimensions.height > 40_000_000) throw new Error('Imagem inválida ou maior que 40 milhões de pixels.');
  const scale = Math.min(1, 2048 / Math.max(dimensions.width, dimensions.height));
  const width = Math.max(1, Math.round(dimensions.width * scale)), height = Math.max(1, Math.round(dimensions.height * scale));
  const bitmap = await createImageBitmap(file, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  try {
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e6e0d5'; ctx.fillRect(0, 0, width, height); ctx.drawImage(bitmap, 0, 0, width, height);
  } finally { bitmap.close(); }
  return canvas;
}

export class TableSurface {
  constructor(floor, renderer, inform) {
    this.floor = floor; this.renderer = renderer; this.inform = inform; this.background = floor.material.color.clone();
    this.patterns = new Map(); this.generation = 0; this.selectionVersion = 0;
    let saved;
    try { saved = JSON.parse(storage.getItem(KEY)); } catch { /* Defaults remain usable. */ }
    this.preferences = { enabled: saved?.enabled === true, kind: kinds.includes(saved?.kind) ? saved.kind : 'wood', scale: Number.isFinite(saved?.scale) ? Math.max(.25, Math.min(3, saved.scale)) : 1 };
    for (const button of document.querySelectorAll('[data-table-texture]')) {
      const kind = button.dataset.tableTexture;
      if (kind !== 'custom') {
        const canvas = pattern(kind); this.patterns.set(kind, canvas);
        const preview = document.createElement('canvas'); preview.width = 128; preview.height = 64;
        preview.getContext('2d').drawImage(canvas, 0, 0, 128, 64); button.querySelector('img').src = preview.toDataURL();
      }
      button.onclick = () => { this.selectionVersion++; this.preferences.kind = kind; this.preferences.enabled = true; this.save(); this.apply(); };
    }
    $('#table-texture-enabled').onchange = event => { this.selectionVersion++; this.preferences.enabled = event.target.checked; this.save(); this.apply(); };
    $('#table-texture-scale').oninput = event => { this.preferences.scale = Number(event.target.value) / 100; this.save(); this.apply(); };
    $('#table-texture-upload').onclick = () => $('#table-texture-file').click();
    $('#table-texture-file').onchange = event => { const file = event.target.files[0]; if (file) void this.upload(file); };
    $('#table-texture-remove').onclick = () => { void this.removeImage(); };
    this.apply(); void this.restore();
  }
  save() {
    try { storage.setItem(KEY, JSON.stringify(this.preferences)); } catch { this.inform('Não foi possível salvar a configuração da textura.'); }
  }
  writeImage(operation, generation) {
    const task = (this.storageQueue ?? Promise.resolve()).catch(() => {}).then(() => {
      if (generation !== this.generation) return;
      return customStore('readwrite', operation);
    });
    this.storageQueue = task; return task;
  }
  setBackground(color) { this.background.set(color); this.apply(); }
  reset() { this.selectionVersion++; this.preferences = { enabled: false, kind: 'wood', scale: 1 }; this.save(); this.apply(); }
  apply() {
    const { enabled, kind, scale } = this.preferences, canvas = this.patterns.get(kind);
    const material = this.floor.material;
    if (enabled && canvas) {
      if (this.map?.image !== canvas) {
        this.map?.dispose(); this.map = new THREE.CanvasTexture(canvas); this.map.colorSpace = THREE.SRGBColorSpace;
        this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
        this.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      }
      const tileWidth = 6 * scale, tileHeight = tileWidth * canvas.height / canvas.width;
      this.map.repeat.set(200 / tileWidth, 200 / tileHeight);
      material.map = this.map; material.color.set('#ffffff');
    } else { material.map = null; material.color.copy(this.background); this.map?.dispose(); this.map = null; }
    material.needsUpdate = true;
    $('#table-texture-enabled').checked = enabled;
    $('#table-texture-options').hidden = !enabled;
    $('#table-texture-scale').value = Math.round(scale * 100); $('#table-texture-scale-value').value = `${Math.round(scale * 100)}%`;
    for (const button of document.querySelectorAll('[data-table-texture]')) button.setAttribute('aria-pressed', String(button.dataset.tableTexture === kind));
    $('[data-table-texture="custom"]').disabled = !this.patterns.has('custom');
    $('#table-texture-remove').disabled = !this.patterns.has('custom');
  }
  setCustom(canvas) {
    const old = this.patterns.get('custom'); this.patterns.set('custom', canvas);
    const preview = document.createElement('canvas'); preview.width = 128; preview.height = 64;
    preview.getContext('2d').drawImage(canvas, 0, 0, 128, 64); $('#table-custom-preview').src = preview.toDataURL();
    this.apply(); if (old && old !== canvas) old.width = old.height = 1;
  }
  async restore() {
    const generation = this.generation;
    try {
      const saved = await customStore('readonly', store => store.get('table'));
      if (generation !== this.generation) return;
      if (!saved?.blob) {
        if (this.preferences.kind === 'custom') $('#table-texture-status').textContent = 'Carregue novamente sua imagem para aplicar a textura.';
        return;
      }
      const canvas = await decode(new File([saved.blob], 'table.jpg', { type: 'image/jpeg' }));
      if (generation !== this.generation) { canvas.width = canvas.height = 1; return; }
      this.setCustom(canvas); $('#table-texture-status').textContent = saved.name || 'Imagem personalizada';
    } catch { if (this.preferences.kind === 'custom') $('#table-texture-status').textContent = 'Não foi possível restaurar a imagem. Carregue-a novamente.'; }
  }
  async upload(file) {
    const generation = ++this.generation, selection = ++this.selectionVersion;
    $('#table-texture-status').textContent = 'Carregando imagem…'; $('#table-texture-upload').disabled = true;
    try {
      const canvas = await decode(file);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .92));
      if (!blob) throw new Error('Não foi possível preparar a imagem.');
      if (generation !== this.generation) { canvas.width = canvas.height = 1; return; }
      if (selection === this.selectionVersion) { this.preferences.kind = 'custom'; this.preferences.enabled = true; }
      this.setCustom(canvas); this.save();
      try { await this.writeImage(store => store.put({ blob, name: file.name }, 'table'), generation); if (generation === this.generation) $('#table-texture-status').textContent = file.name; }
      catch { if (generation === this.generation) { $('#table-texture-status').textContent = 'Imagem aplicada apenas nesta sessão: não foi possível salvá-la.'; this.inform('Sem espaço ou permissão para guardar a imagem da mesa.'); } }
    } catch (error) { $('#table-texture-status').textContent = error.message || 'Não foi possível carregar a imagem.'; }
    finally { $('#table-texture-upload').disabled = false; $('#table-texture-file').value = ''; }
  }
  async removeImage() {
    const generation = ++this.generation; ++this.selectionVersion;
    const old = this.patterns.get('custom'); this.patterns.delete('custom');
    if (this.preferences.kind === 'custom') { this.preferences.kind = 'wood'; this.preferences.enabled = false; }
    $('#table-custom-preview').removeAttribute('src'); this.apply(); this.save();
    if (old) old.width = old.height = 1;
    try { await this.writeImage(store => store.delete('table'), generation); if (generation === this.generation) $('#table-texture-status').textContent = 'Imagem removida.'; }
    catch { this.inform('A imagem foi removida da sessão, mas não foi possível apagar a cópia salva.'); }
  }
}
