import { ZipReader, BlobReader, Uint8ArrayWriter, configure } from '@zip.js/zip.js';
import wasmURI from '@zip.js/zip.js/dist/zip-module.wasm?url';
import { PageCache, PREVIEW_SIZE } from './page-cache.js';
import { texture } from './textures.js';
import { composeText } from './text-search.js';
import { imageDimensions } from './image-dimensions.js';
import { epubFonts, readTypography, sanitizeTypography, typographySuffix } from './epub-settings.js';

const WIDTH = 1000, HEIGHT = 1400;
const MAX_TEXT = 12_000_000, MAX_PAGES = 20000;
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const elements = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const entityDecoder = document.createElement('textarea');
function xml(text) {
  // Documents are parsed as inert XML and are never inserted into the DOM.
  if (/<!ENTITY\s/i.test(text)) throw new Error('EPUB com entidades XML personalizadas não é suportado.');
  // Common XHTML entities (e.g. &nbsp;) need no external DTD. Decode only
  // individual entity tokens in an inert textarea, never publisher markup.
  text = text.replace(/&([a-z][a-z\d]+);/gi, (token, name) => {
    if (['amp', 'lt', 'gt', 'quot', 'apos'].includes(name)) return token;
    entityDecoder.innerHTML = token;
    return entityDecoder.value === token ? token : [...entityDecoder.value].map(char => `&#${char.codePointAt(0)};`).join('');
  });
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (elements(doc, 'parsererror').length) throw new Error('O EPUB contém um documento XML/XHTML inválido.');
  return doc;
}
function resolvePath(base, reference) {
  if (!reference || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(reference)) throw new Error('O EPUB referencia um recurso externo ou inválido.');
  const url = new URL(reference, `https://epub.invalid/${base}`);
  if (url.origin !== 'https://epub.invalid') throw new Error('Recurso externo não permitido no EPUB.');
  try { return decodeURIComponent(url.pathname.slice(1)); }
  catch { throw new Error('Caminho inválido no EPUB.'); }
}
const fontFor = style => `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.size}px ${style.family}`;

class Paginator {
  constructor(settings) {
    this.settings = settings; this.margin = settings.marginX; this.top = settings.marginY; this.bottom = HEIGHT - this.top;
    this.context = document.createElement('canvas').getContext('2d');
    this.pages = []; this.items = []; this.y = this.top; this.line = []; this.lineWidth = 0;
  }
  finishPage() {
    if (!this.items.length) return;
    if (this.pages.length >= MAX_PAGES) throw new Error('O EPUB ultrapassa o limite de 20.000 páginas.');
    const runs = this.items.filter(item => item.kind === 'text').map(item => ({ str: item.text, x: item.x / WIDTH, y: item.y / HEIGHT, width: item.width / WIDTH, height: item.size / HEIGHT }));
    this.pages.push({ items: this.items, text: composeText(runs) });
    this.items = []; this.y = this.top;
  }
  flushLine() {
    if (!this.line.length) return;
    const size = Math.max(...this.line.map(item => item.size)), lineHeight = Math.ceil(size * this.settings.lineHeight);
    if (this.y + lineHeight > this.bottom) this.finishPage();
    const extra = WIDTH - this.margin * 2 - this.lineWidth;
    let x = this.margin + (this.settings.align === 'center' ? extra / 2 : this.settings.align === 'right' ? extra : 0);
    for (const item of this.line) {
      this.items.push({ ...item, kind: 'text', x, y: this.y, baseline: this.y + size, width: item.width });
      x += item.width;
    }
    this.y += lineHeight; this.line = []; this.lineWidth = 0;
  }
  gap(pixels = 16) { this.flushLine(); if (this.items.length) this.y = Math.min(this.bottom, this.y + pixels); }
  addWord(word, style) {
    const font = fontFor(style); this.context.font = font;
    const maxWidth = WIDTH - this.margin * 2;
    let width = this.context.measureText(word).width;
    if (width > maxWidth) {
      let part = '';
      for (const character of word) {
        if (this.context.measureText(part + character).width > maxWidth && part) { this.addWord(part, style); this.flushLine(); part = ''; }
        part += character;
      }
      if (part) this.addWord(part, style);
      return;
    }
    if (this.lineWidth + width > maxWidth) this.flushLine();
    if (!this.line.length) { word = word.trimStart(); width = this.context.measureText(word).width; }
    if (!word) return;
    const previous = this.line.at(-1);
    if (previous?.font === font) {
      const combined = this.context.measureText(previous.text + word).width;
      this.lineWidth += combined - previous.width; previous.text += word; previous.width = combined;
    } else { this.line.push({ text: word, font, size: style.size, width }); this.lineWidth += width; }
  }
  text(value, style) {
    for (const word of value.replace(/\s+/gu, ' ').match(/\s*\S+/gu) ?? []) {
      if (this.pendingSpace && this.line.length && !/^\s/u.test(word)) this.addWord(' ', style);
      this.addWord(word, style); this.pendingSpace = false;
    }
    if (/\s$/u.test(value)) this.pendingSpace = true;
  }
  image(asset, fullPage = false) {
    this.gap();
    if (fullPage) this.finishPage();
    const scale = Math.min((WIDTH - 2 * this.margin) / asset.width, (HEIGHT - 2 * this.top) / asset.height);
    const width = asset.width * scale, height = asset.height * scale;
    if (this.y + height > this.bottom) this.finishPage();
    this.items.push({ kind: 'image', path: asset.path, x: (WIDTH - width) / 2, y: this.y, width, height });
    this.y += height + 16;
    if (fullPage) this.finishPage();
  }
}

export async function openEPUB(file, onProgress = () => {}, typography = readTypography()) {
  typography = sanitizeTypography(typography);
  if (file.size > 256 * 1024 * 1024) throw new Error('EPUB maior que 256 MB não é suportado.');
  configure({ useWebWorkers: false, wasmURI });
  const reader = new ZipReader(new BlobReader(file));
  const lifetime = new AbortController(); let cache, disposed = false;
  const close = () => {
    if (disposed) return;
    disposed = true; lifetime.abort(); cache?.dispose();
    return reader.close().catch(() => {});
  };
  try {
    const entries = await reader.getEntries();
    if (entries.length > 30000) throw new Error('O EPUB contém mais de 30.000 entradas.');
    if (entries.some(entry => entry.encrypted)) throw new Error('EPUB com senha não é suportado.');
    if (entries.reduce((sum, entry) => sum + entry.uncompressedSize, 0) > 256 * 1024 * 1024) throw new Error('O EPUB descompactado ultrapassa 256 MB.');
    const files = new Map();
    for (const entry of entries.filter(entry => !entry.directory)) {
      if (files.has(entry.filename)) throw new Error('O EPUB contém caminhos duplicados.');
      files.set(entry.filename, entry);
    }
    async function bytes(path, limit = 8 * 1024 * 1024, signal = lifetime.signal) {
      signal.throwIfAborted(); lifetime.signal.throwIfAborted();
      const entry = files.get(path);
      if (!entry) throw new Error(`Recurso ausente no EPUB: ${path}`);
      if (entry.uncompressedSize > limit) throw new Error(`Recurso muito grande no EPUB: ${path}`);
      return entry.getData(new Uint8ArrayWriter(), { signal, checkSignature: true });
    }
    const readXML = async path => xml(new TextDecoder().decode(await bytes(path)));
    if (files.has('META-INF/encryption.xml')) {
      const encryption = await readXML('META-INF/encryption.xml');
      // Font obfuscation is harmless: publisher fonts are not used here.
      const methods = elements(encryption, 'EncryptionMethod');
      if (methods.some(method => !['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(method.getAttribute('Algorithm')))) throw new Error('Este EPUB tem DRM. Abra uma cópia sem proteção.');
    }
    const container = await readXML('META-INF/container.xml');
    const root = elements(container, 'rootfile')[0]?.getAttribute('full-path');
    if (!root) throw new Error('Pacote EPUB não encontrado.');
    const packagePath = resolvePath('', root), opf = await readXML(packagePath);
    if (elements(opf, 'meta').some(meta => (meta.getAttribute('property') === 'rendition:layout' && meta.textContent.trim() === 'pre-paginated') || (meta.getAttribute('name') === 'fixed-layout' && meta.getAttribute('content') === 'true')) || elements(opf, 'itemref').some(item => (item.getAttribute('properties') ?? '').split(/\s+/).includes('rendition:layout-pre-paginated'))) throw new Error('EPUB de layout fixo ainda não é suportado.');
    const manifest = new Map(elements(opf, 'item').map(item => [item.getAttribute('id'), {
      path: resolvePath(packagePath, item.getAttribute('href')), type: item.getAttribute('media-type'), properties: (item.getAttribute('properties') ?? '').split(/\s+/),
    }]));
    const spine = elements(opf, 'itemref').filter(item => item.getAttribute('linear') !== 'no').map(item => manifest.get(item.getAttribute('idref')));
    if (!spine.length || spine.some(item => !item || !['application/xhtml+xml', 'text/html'].includes(item.type))) throw new Error('O EPUB não contém uma sequência XHTML compatível.');
    const assets = new Map();
    async function image(path) {
      if (assets.has(path)) return assets.get(path);
      const data = await bytes(path, 32 * 1024 * 1024), dimensions = imageDimensions(data);
      if (!dimensions || !dimensions.width || !dimensions.height) throw new Error(`Imagem EPUB não suportada (use PNG, JPEG, GIF ou WebP): ${path}`);
      if (dimensions.width * dimensions.height > 40_000_000) throw new Error('Uma imagem do EPUB ultrapassa 40 milhões de pixels.');
      const asset = { path, ...dimensions }; assets.set(path, asset); return asset;
    }
    const layout = new Paginator(typography); let characters = 0, nodes = 0;
    const coverId = elements(opf, 'meta').find(meta => meta.getAttribute('name') === 'cover')?.getAttribute('content');
    const cover = [...manifest.values()].find(item => item.properties.includes('cover-image')) ?? manifest.get(coverId);
    const blocks = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'blockquote', 'li', 'ul', 'ol', 'table', 'tr', 'figure', 'figcaption', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
    const excluded = new Set(['script', 'style', 'link', 'iframe', 'object', 'embed', 'audio', 'video', 'nav', 'head']);
    for (const [index, chapter] of spine.entries()) {
      const doc = await readXML(chapter.path), body = elements(doc, 'body')[0];
      if (!body) throw new Error('Capítulo EPUB sem conteúdo XHTML.');
      if (index === 0 && cover && /^image\/(png|jpeg|gif|webp)$/.test(cover.type)) {
        const references = [...elements(body, 'img'), ...elements(body, 'image')].map(node => node.getAttribute('src') || node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).filter(Boolean);
        if (!references.some(reference => resolvePath(chapter.path, reference) === cover.path)) layout.image(await image(cover.path), true);
      }
      async function visit(node, style, depth = 0) {
        if (++nodes > 500000 || depth > 100) throw new Error('Estrutura EPUB muito complexa.');
        if (nodes % 500 === 0) await pause();
        if (node.nodeType === Node.TEXT_NODE) {
          characters += node.textContent.length;
          if (characters > MAX_TEXT) throw new Error('O EPUB ultrapassa o limite de texto suportado.');
          layout.text(node.textContent, style); return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.localName.toLowerCase();
        if (excluded.has(tag) || node.hasAttribute('hidden')) return;
        if (tag === 'img' || tag === 'image') {
          const reference = node.getAttribute('src') || node.getAttribute('href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
          if (reference) layout.image(await image(resolvePath(chapter.path, reference)));
          return;
        }
        if (tag === 'br') { layout.flushLine(); return; }
        if (tag === 'hr') { layout.gap(28); return; }
        const block = blocks.has(tag);
        if (block) { layout.gap(); layout.pendingSpace = false; }
        const heading = /^h[1-6]$/.test(tag);
        const next = { ...style, bold: style.bold || heading || ['strong', 'b', 'th'].includes(tag), italic: style.italic || ['em', 'i'].includes(tag), size: heading ? Math.max(30, 48 - Number(tag[1]) * 3) * typography.size / 28 : style.size };
        if (tag === 'li') layout.text('• ', next);
        for (const child of node.childNodes) await visit(child, next, depth + 1);
        if (tag === 'td' || tag === 'th') layout.text(' ', next);
        if (block) { layout.gap(heading ? 24 : typography.paragraphGap); layout.pendingSpace = false; }
      }
      await visit(body, { size: typography.size, family: epubFonts[typography.font], bold: false, italic: false });
      layout.flushLine(); layout.finishPage(); layout.pendingSpace = false;
      onProgress({ done: index + 1, total: spine.length }); await pause();
    }
    if (!layout.pages.length) throw new Error('Nenhuma página legível foi encontrada no EPUB.');
    cache = new PageCache(async (index, size, signal) => {
      signal.throwIfAborted(); lifetime.signal.throwIfAborted();
      const page = layout.pages[index];
      if (!page) throw new Error('Página fora do EPUB.');
      const canvas = document.createElement('canvas'), scale = Math.min(4096, Math.max(128, size)) / HEIGHT;
      canvas.width = Math.ceil(WIDTH * scale); canvas.height = Math.ceil(HEIGHT * scale);
      const context = canvas.getContext('2d'); context.scale(scale, scale);
      context.fillStyle = '#faf8f2'; context.fillRect(0, 0, WIDTH, HEIGHT);
      for (const item of page.items) {
        signal.throwIfAborted(); lifetime.signal.throwIfAborted();
        if (item.kind === 'text') { context.font = item.font; context.fillStyle = '#24231f'; context.fillText(item.text, item.x, item.baseline); }
        else {
          const data = await bytes(item.path, 32 * 1024 * 1024, signal);
          const bitmap = await createImageBitmap(new Blob([data]));
          try { signal.throwIfAborted(); lifetime.signal.throwIfAborted(); context.drawImage(bitmap, item.x, item.y, item.width, item.height); }
          finally { bitmap.close(); }
        }
      }
      context.font = '20px Georgia, serif'; context.fillStyle = '#837b67'; context.textAlign = 'center';
      context.fillText(String(index + 1), WIDTH / 2, HEIGHT - 38);
      return texture(canvas, size > PREVIEW_SIZE);
    });
    let textOffset = 0;
    const locations = layout.pages.map(page => { const offset = textOffset; textOffset += page.text.text.replace(/\s/gu, '').length; return offset; });
    return {
      kind: 'epub', file, typography, annotationSuffix: typographySuffix(typography),
      locationForPage: index => locations[index] ?? 0,
      pageForLocation: offset => { if (offset <= 0) return 1; let index = 0; while (index + 1 < locations.length && locations[index + 1] <= offset) index++; return index + 1; },
      count: layout.pages.length, ratio: WIDTH / HEIGHT,
      getText: async index => layout.pages[index]?.text ?? composeText([]),
      get: (index, size, priority) => cache.get(index, size, priority),
      retain: (indices, qualities) => cache.retain(indices, qualities),
      acknowledge: (index, map) => cache.acknowledge(index, map),
      setMoving: moving => cache.setMoving(moving),
      dispose() { const pending = close(); layout.pages.length = 0; assets.clear(); return pending; },
    };
  } catch (error) { await close(); throw error; }
}
