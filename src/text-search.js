export function composeText(runs) {
  let text = '';
  return { text: runs.map(run => { run.start = text.length; text += run.str; run.end = text.length; text += ' '; return run.str; }).join(' '), runs };
}

let measuringContext;
function textAdvances(str, font) {
  if (typeof document === 'undefined') return null;
  measuringContext ??= document.createElement('canvas').getContext('2d');
  const c = measuringContext; if (!c) return null;
  c.font = `100px ${font.fontFamily || 'sans-serif'}`;
  const advances = [0]; let width = 0;
  for (const char of str) {
    const advance = c.measureText(char).width;
    for (let unit = 1; unit <= char.length; unit++) advances.push(width + advance * unit / char.length);
    width += advance;
  }
  return width ? advances.map(x => x / width) : null;
}

export function pdfTextPage(content, viewport, transform) {
  const runs = content.items.filter(item => typeof item.str === 'string' && item.str.length).map(item => {
    const tx = transform(viewport.transform, item.transform), font = content.styles[item.fontName] ?? {};
    const height = Math.hypot(tx[2], tx[3]), width = item.width * viewport.scale;
    const length = Math.hypot(tx[0], tx[1]) || 1, ux = tx[0] / length, uy = tx[1] / length;
    const ascent = font.ascent ?? (font.descent ? 1 + font.descent : .85);
    const points = [ascent, ascent - 1].flatMap(a => [0, width].map(w => [tx[4] + tx[2] * a + ux * w, tx[5] + tx[3] * a + uy * w]));
    const xs = points.map(p => p[0] / viewport.width), ys = points.map(p => p[1] / viewport.height);
    return { str: item.str, advances: textAdvances(item.str, font), x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  });
  return composeText(runs);
}

function folded(text) {
  let value = ''; const offsets = [];
  for (let i = 0; i < text.length;) {
    const char = String.fromCodePoint(text.codePointAt(i)), normalized = char.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    for (const c of normalized) { value += c; for (let n = 0; n < c.length; n++) offsets.push(i); }
    i += char.length;
  }
  return { value, offsets };
}

export function boxesForRange(page, start, end) {
  return page.runs.flatMap(run => {
    const from = Math.max(start, run.start), to = Math.min(end, run.end);
    if (from >= to || !run.str.length) return [];
    const left = run.advances?.[from - run.start] ?? (from - run.start) / run.str.length;
    const right = run.advances?.[to - run.start] ?? (to - run.start) / run.str.length;
    return [{ x: run.x + run.width * left, y: run.y, width: run.width * (right - left), height: run.height }];
  });
}

export function findInPage(page, query, limit = 300) {
  const haystack = folded(page.text), needle = folded(query.trim()).value;
  if (!needle) return [];
  const results = []; let position = 0;
  while ((position = haystack.value.indexOf(needle, position)) !== -1 && results.length < limit) {
    const start = haystack.offsets[position], last = haystack.offsets[position + needle.length - 1];
    const end = last + String.fromCodePoint(page.text.codePointAt(last)).length;
    results.push({ rects: boxesForRange(page, start, end), quote: page.text.slice(start, end), snippet: page.text.slice(Math.max(0, start - 50), end + 90).trim() });
    position += needle.length;
  }
  return results;
}

export function selectionForArea(page, area) {
  const selected = [];
  for (const run of page.runs) {
    if (run.x + run.width < area.x || run.x > area.x + area.width || run.y + run.height < area.y || run.y > area.y + area.height) continue;
    const start = Math.max(0, Math.floor((area.x - run.x) / Math.max(run.width, .00001) * run.str.length));
    const end = Math.min(run.str.length, Math.ceil((area.x + area.width - run.x) / Math.max(run.width, .00001) * run.str.length));
    if (end > start) selected.push({ text: run.str.slice(start, end), rect: { x: run.x + run.width * start / run.str.length, y: run.y, width: run.width * (end - start) / run.str.length, height: run.height } });
  }
  return { quote: selected.map(item => item.text).join(' ').trim().slice(0, 1000), rects: selected.map(item => item.rect) };
}

export function selectionBetween(page, start, end) {
  const offset = point => {
    let best = null, distance = Infinity;
    for (const run of page.runs) {
      const dx = Math.max(run.x - point.x, 0, point.x - run.x - run.width);
      const dy = Math.max(run.y - point.y, 0, point.y - run.y - run.height);
      const score = dx * dx + dy * dy * 4;
      if (score < distance) { distance = score; best = run; }
    }
    if (!best) return 0;
    const fraction = Math.max(0, Math.min(1, (point.x - best.x) / Math.max(.00001, best.width)));
    if (!best.advances) return best.start + Math.round(fraction * best.str.length);
    let low = 0, high = best.advances.length - 1;
    while (low < high) { const mid = (low + high) >>> 1; if (best.advances[mid] < fraction) low = mid + 1; else high = mid; }
    const index = low > 0 && fraction - best.advances[low - 1] < best.advances[low] - fraction ? low - 1 : low;
    return best.start + index;
  };
  const a = offset(start), b = offset(end), from = Math.min(a, b), to = Math.max(a, b);
  return { quote: page.text.slice(from, to), rects: boxesForRange(page, from, to) };
}

export async function searchSource(source, query, { signal, onProgress = () => {}, limit = 300 } = {}) {
  if (!source.getText) throw new Error('Este livro contém imagens. A busca exige texto no PDF; OCR não está habilitado.');
  const matches = []; let hasText = false;
  for (let page = 0; page < source.count; page++) {
    signal?.throwIfAborted();
    const text = await source.getText(page); signal?.throwIfAborted();
    hasText ||= !!text.text.trim();
    for (const match of findInPage(text, query)) { matches.push({ page, ...match }); if (matches.length >= limit) return { matches, truncated: true, hasText }; }
    onProgress(page + 1, source.count);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return { matches, truncated: false, hasText };
}
