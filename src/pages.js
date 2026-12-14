import { getDocument, GlobalWorkerOptions, Util } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PageCache, PREVIEW_SIZE } from './page-cache.js';
import { texture } from './textures.js';
import { pdfTextPage, composeText } from './text-search.js';

GlobalWorkerOptions.workerSrc = workerUrl;

export function makePaper(draw, width = 1000, height = 1400) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, width, height);
  draw?.(ctx, width, height);
  return texture(canvas);
}

export function demo() {
  const pages = [];
  const texts = [composeText([{ str: 'Entre páginas', x: .3, y: .25, width: .4, height: .15 }])];
  pages.push(makePaper((c, w, h) => {
    c.fillStyle = '#193c35'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#b6a16a'; c.lineWidth = 2;
    c.strokeRect(54, 54, w - 108, h - 108);
    c.strokeRect(65, 65, w - 130, h - 130);
    c.textAlign = 'center'; c.fillStyle = '#d6c48f';
    c.font = '22px serif'; c.fillText('U M   E S T U D O   S O B R E   O   T E M P O', w / 2, 190);
    c.font = '96px Georgia'; c.fillText('Entre', w / 2, 430); c.fillText('páginas', w / 2, 545);
    c.beginPath(); c.ellipse(w / 2, 830, 162, 190, 0, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 13; i++) {
      c.beginPath(); c.moveTo(w / 2, 970); c.bezierCurveTo(300 + i * 16, 860, 310 + i * 20, 750, w / 2, 680); c.stroke();
    }
    c.font = '24px Georgia'; c.fillText('UMA PEQUENA EXPERIÊNCIA EM PAPEL', w / 2, 1220);
    c.font = '18px serif'; c.fillText('V O L U M E   I', w / 2, 1270);
  }));
  const chapters = [
    ['O silêncio do papel', 'Há um pequeno mundo entre uma página e outra. Um espaço que não pertence à história nem a quem a lê, mas ao gesto de continuar.'],
    ['A matéria do tempo', 'Um livro é uma forma de guardar o tempo. Cada folha conserva um instante, e cada dobra recorda o movimento das mãos.'],
    ['Luz de uma tarde', 'A luz atravessava a janela lentamente. Sobre a mesa, o livro aberto parecia uma paisagem: duas margens, um vale e um caminho ainda por descobrir.'],
    ['O outro lado', 'Virar uma página é aceitar que alguma coisa fique para trás. E descobrir, com uma curiosidade antiga, o que existe do outro lado.'],
  ];
  for (let i = 0; i < 10; i++) pages.push(makePaper((c, w, h) => {
    const runs = [];
    const [title, body] = chapters[Math.floor(i / 3) % chapters.length];
    c.fillStyle = '#837b67'; c.textAlign = 'center'; c.font = '17px Georgia';
    c.fillText('E N T R E   P Á G I N A S', w / 2, 100);
    c.fillStyle = '#28382f'; c.font = '45px Georgia'; c.fillText(title, w / 2, 250);
    runs.push({ str: title, x: (w - c.measureText(title).width) / (2 * w), y: 205 / h, width: c.measureText(title).width / w, height: 45 / h });
    c.strokeStyle = '#b1a17a'; c.beginPath(); c.moveTo(440, 300); c.lineTo(560, 300); c.stroke();
    c.textAlign = 'left'; c.font = '27px Georgia'; c.fillStyle = '#252c26';
    const text = i === 0 ? 'Este é um livro experimental. Clique à direita para avançar e à esquerda para voltar. Você também pode usar as setas do teclado. Para ler o seu próprio livro, arraste um PDF, CBZ ou CBR para esta janela ou pressione Ctrl+O. A primeira página será a capa. ' + body : (body + ' ').repeat(5);
    const words = text.split(' '); let line = '', y = 390;
    for (const word of words) {
      if (c.measureText(line + word).width > 710) { runs.push({ str: line, x: 145 / w, y: (y - 27) / h, width: c.measureText(line).width / w, height: 27 / h }); c.fillText(line, 145, y); y += 45; line = ''; }
      line += word + ' ';
      if (y > 1170) break;
    }
    if (y <= 1170) { runs.push({ str: line, x: 145 / w, y: (y - 27) / h, width: c.measureText(line).width / w, height: 27 / h }); c.fillText(line, 145, y); }
    texts.push(composeText(runs));
    c.textAlign = 'center'; c.font = '21px Georgia'; c.fillText(String(i + 1), w / 2, h - 90);
  }));
  return { count: pages.length, ratio: 1 / 1.4, get: async (i) => pages[i], getText: async i => texts[i], dispose: () => pages.forEach(p => p.dispose()) };
}

export async function openPDF(file) {
  const resources = new URL(`${import.meta.env.BASE_URL}pdfjs/`, document.baseURI).href;
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${resources}cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${resources}standard_fonts/`,
    useSystemFonts: false,
    wasmUrl: `${resources}wasm/`, iccUrl: `${resources}iccs/`,
    // Avoid platform-dependent WebCodecs/OffscreenCanvas decoding failures.
    isImageDecoderSupported: false, isOffscreenCanvasSupported: false,
    isEvalSupported: false,
  });
  let pdf, viewport;
  try {
    pdf = await task.promise;
    const first = await pdf.getPage(1);
    viewport = first.getViewport({ scale: 1 });
  } catch (error) { await task.destroy(); throw error; }
  const textCache = new Map();
  const cache = new PageCache(async (index, size, signal) => {
    signal.throwIfAborted();
    const page = await pdf.getPage(index + 1);
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: size / Math.max(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height);
    const render = page.render({ canvasContext: canvas.getContext('2d'), viewport: view, background: 'rgb(250,248,242)' });
    render.onContinue = resume => setTimeout(() => { if (!signal.aborted) resume(); }, 0);
    const cancel = () => render.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try { await render.promise; signal.throwIfAborted(); return texture(canvas, size > PREVIEW_SIZE); }
    finally { signal.removeEventListener('abort', cancel); page.cleanup(); }
  });
  return {
    count: pdf.numPages,
    ratio: viewport.width / viewport.height,
    async getText(index) {
      if (!textCache.has(index)) {
        if (textCache.size >= 20) textCache.delete(textCache.keys().next().value);
        const pending = (async () => {
          const page = await pdf.getPage(index + 1);
          try { return pdfTextPage(await page.getTextContent(), page.getViewport({ scale: 1 }), Util.transform); }
          finally { page.cleanup(); }
        })();
        textCache.set(index, pending);
        pending.catch(() => { if (textCache.get(index) === pending) textCache.delete(index); });
      }
      return textCache.get(index);
    },
    get: (index, size, priority) => cache.get(index, size, priority),
    retain: (indices, qualities) => cache.retain(indices, qualities),
    acknowledge: (index, map) => cache.acknowledge(index, map),
    setMoving: moving => cache.setMoving(moving),
    dispose() { textCache.clear(); cache.dispose(); return task.destroy().catch(() => {}); },
  };
}
