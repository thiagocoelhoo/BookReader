import { buildComicPages, isComicImage } from './comic-layout.js';
import { imageDimensions } from './image-dimensions.js';

let archive, pages, ratio;
const jobs = new Map();
let sequence = Promise.resolve();
const MAX_IMAGE_BYTES = 128 * 1024 * 1024;

function checkSize(size, name) {
  if (size > MAX_IMAGE_BYTES) throw new Error(`Imagem maior que 128 MB: ${name}`);
}

async function zipArchive(file) {
  const { ZipReader, BlobReader, Uint8ArrayWriter, configure } = await import('@zip.js/zip.js');
  const { default: wasmURI } = await import('@zip.js/zip.js/dist/zip-module.wasm?url');
  configure({ useWebWorkers: false, wasmURI }); // Already inside our dedicated worker.
  const reader = new ZipReader(new BlobReader(file));
  const entries = (await reader.getEntries()).filter(entry => !entry.directory && isComicImage(entry.filename));
  if (entries.some(entry => entry.encrypted)) throw new Error('Este CBZ tem senha. Abra uma cópia sem proteção.');
  const byName = new Map(entries.map(entry => [entry.filename, entry]));
  return {
    entries: entries.map(entry => ({ name: entry.filename, size: entry.uncompressedSize })),
    async read(name, signal) {
      const entry = byName.get(name); checkSize(entry.uncompressedSize, name);
      return entry.getData(new Uint8ArrayWriter(), { signal, checkSignature: true });
    },
    async scan(visit) {
      for (const entry of entries) { checkSize(entry.uncompressedSize, entry.filename); await visit(entry.filename, await this.read(entry.filename)); }
    },
  };
}

async function rarArchive(file) {
  const { createExtractorFromData } = await import('node-unrar-js/esm/index.esm.js');
  const { default: wasmUrl } = await import('node-unrar-js/esm/js/unrar.wasm?url');
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('Não foi possível carregar o decodificador CBR.');
  const extractor = await createExtractorFromData({ data: await file.arrayBuffer(), wasmBinary: await response.arrayBuffer() });
  const list = extractor.getFileList();
  const headers = [...list.fileHeaders]; // Exhaust the iterator to close native handles.
  if (list.arcHeader.flags.volume) throw new Error('CBR em vários volumes não é suportado. Reúna os volumes em um único arquivo.');
  const entries = headers.filter(entry => !entry.flags.directory && isComicImage(entry.name));
  if (entries.some(entry => entry.flags.encrypted)) throw new Error('Este CBR tem senha. Abra uma cópia sem proteção.');
  entries.forEach(entry => checkSize(entry.unpSize, entry.name));
  function release(name) {
    // node-unrar-js keeps extracted DataFiles internally. Discard each output
    // after consuming it, while preserving the compressed archive itself.
    const path = extractor.getExtractedFileName(name);
    delete extractor.dataFiles[path];
    for (const fd of Object.keys(extractor.dataFileMap)) if (extractor.dataFileMap[fd] === path) delete extractor.dataFileMap[fd];
  }
  return {
    entries: entries.map(entry => ({ name: entry.name, size: entry.unpSize })),
    async read(name, signal) {
      signal?.throwIfAborted();
      let bytes;
      for (const item of extractor.extract({ files: [name] }).files) {
        bytes = item.extraction; release(item.fileHeader.name);
      }
      if (!bytes) throw new Error(`Imagem ausente no CBR: ${name}`);
      signal?.throwIfAborted(); return bytes;
    },
    async scan(visit) {
      const names = new Set(entries.map(entry => entry.name));
      for (const item of extractor.extract({ files: header => names.has(header.name) }).files) {
        try { await visit(item.fileHeader.name, item.extraction); }
        finally { release(item.fileHeader.name); }
      }
    },
  };
}

async function open(file, id) {
  const magic = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (magic[0] === 80 && magic[1] === 75) archive = await zipArchive(file);
  else if (magic[0] === 82 && magic[1] === 97 && magic[2] === 114 && magic[3] === 33) archive = await rarArchive(file);
  else throw new Error('O arquivo não contém um ZIP/CBZ ou RAR/CBR válido.');
  if (!archive.entries.length) throw new Error('Nenhuma imagem compatível foi encontrada no arquivo.');
  if (archive.entries.length > 20000) throw new Error('O arquivo contém mais de 20.000 imagens.');
  if (new Set(archive.entries.map(entry => entry.name)).size !== archive.entries.length) throw new Error('O arquivo contém imagens com nomes duplicados.');
  const images = []; let done = 0;
  await archive.scan(async (name, bytes) => {
    let dimensions = imageDimensions(bytes);
    if (!dimensions) {
      const bitmap = await createImageBitmap(new Blob([bytes]));
      dimensions = { width: bitmap.width, height: bitmap.height }; bitmap.close();
    }
    images.push({ name, ...dimensions }); done++;
    if (done % 8 === 0 || done === archive.entries.length) {
      self.postMessage({ id, progress: { done, total: archive.entries.length } });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  });
  pages = buildComicPages(images); ratio = pages[0].width / pages[0].height;
  return { count: pages.length, ratio };
}

async function render(index, size, signal) {
  const page = pages[index];
  if (!page) throw new Error('Página fora do arquivo.');
  const bytes = await archive.read(page.name, signal); signal.throwIfAborted();
  const image = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
  try {
    signal.throwIfAborted();
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(size * Math.min(1, ratio))), Math.max(1, Math.round(size / Math.max(1, ratio))));
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#faf8f2'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / page.width, canvas.height / page.height);
    const width = page.width * scale, height = page.height * scale;
    ctx.drawImage(image, page.x, 0, page.width, page.height, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    // ImageBitmap ignores WebGL's UNPACK_FLIP_Y flag, so orient it here.
    const result = await createImageBitmap(canvas, { imageOrientation: 'flipY' });
    if (signal.aborted) { result.close(); signal.throwIfAborted(); }
    return result;
  } finally { image.close(); }
}

self.onmessage = event => {
  const { id, type, file, index, size } = event.data;
  if (type === 'cancel') { jobs.get(id)?.abort(); return; }
  const controller = new AbortController(); jobs.set(id, controller);
  sequence = sequence.then(async () => {
    try {
      controller.signal.throwIfAborted();
      const result = type === 'open' ? await open(file, id) : await render(index, size, controller.signal);
      self.postMessage({ id, result }, result instanceof ImageBitmap ? [result] : []);
    } catch (error) {
      const password = /PASSWORD/.test(error.reason ?? '');
      self.postMessage({ id, error: { name: error.name, message: password ? 'Este CBR tem senha. Abra uma cópia sem proteção.' : error.message } });
    } finally { jobs.delete(id); }
  });
};
