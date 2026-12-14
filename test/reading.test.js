import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeText, findInPage, selectionForArea, searchSource, pdfTextPage } from '../src/text-search.js';
import { cleanAnnotations, readAnnotations, writeAnnotations, fileFingerprint } from '../src/annotations.js';
import { FlickTracker, shouldCompleteTurn } from '../src/flick.js';
import { PageTurn } from '../src/turn.js';

const page = () => composeText([{ str: 'Ação e ﬁnal', x: .1, y: .2, width: .55, height: .04 }, { str: 'outra linha', x: .1, y: .3, width: .55, height: .04 }]);

test('busca ignora maiúsculas, acentos e ligaduras, preservando os retângulos originais', () => {
  const result = findInPage(page(), 'ACAO E FINAL');
  assert.equal(result.length, 1); assert.equal(result[0].quote, 'Ação e ﬁnal'); assert.equal(result[0].rects.length, 1);
  assert.equal(findInPage(page(), 'final outra').length, 1);
  assert.equal(findInPage(page(), 'inexistente').length, 0);
});

test('a seleção de uma área recorta o trecho de texto em vez da linha inteira', () => {
  const result = selectionForArea(page(), { x: .1, y: .19, width: .2, height: .06 });
  assert.equal(result.rects.length, 1); assert.equal(result.quote, 'Ação');
  assert.ok(result.rects[0].width < .55);
});

test('coordenadas PDF são convertidas para a textura, respeitando o baseline', () => {
  const result = pdfTextPage({ items: [{ str: 'Teste', transform: [20, 0, 0, 20, 100, 600], width: 80, fontName: 'f' }], styles: { f: { ascent: .8 } } }, { width: 600, height: 800, scale: 1, transform: [] }, () => [20, 0, 0, -20, 100, 200]);
  assert.equal(result.text, 'Teste'); assert.ok(Math.abs(result.runs[0].y - .23) < 1e-10);
  assert.ok(Math.abs(result.runs[0].width - 80 / 600) < 1e-10);
});

test('busca é cancelável, tem limite e não promete OCR', async () => {
  const source = { count: 20, getText: async () => page() };
  const result = await searchSource(source, 'outra', { limit: 3 });
  assert.equal(result.matches.length, 3); assert.equal(result.truncated, true);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(searchSource(source, 'Ação', { signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(searchSource({ count: 3 }, 'texto'), /OCR/);
});

test('anotações são validadas, isoladas por livro e sobrevivem à serialização', () => {
  const data = new Map(), storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const items = cleanAnnotations([{ id: 'a', page: 1, kind: 'underline', color: 'invalid', rects: [{ x: 2, y: -1, width: 4, height: .1 }], comment: '<script>texto</script>' }, { id: 'bad', page: 50, kind: 'note' }], 3);
  assert.equal(items.length, 1); assert.equal(items[0].color, '#d8ac25');
  assert.ok(items[0].rects[0].x + items[0].rects[0].width <= 1);
  writeAnnotations(storage, 'book-a', items);
  assert.deepEqual(readAnnotations(storage, 'book-a', 3), items);
  assert.deepEqual(readAnnotations(storage, 'book-b', 3), []);
  assert.deepEqual(readAnnotations({ getItem() { throw new Error(); } }, 'book-a', 3), []);
});

test('identificador não depende do nome e não lê um arquivo grande inteiro', async () => {
  const a = new File(['content'], 'a.pdf'), b = new File(['content'], 'renamed.pdf');
  assert.equal(await fileFingerprint(a), await fileFingerprint(b));
  assert.notEqual(await fileFingerprint(a), await fileFingerprint(new File(['different'], 'a.pdf')));
  let bytes = 0;
  await fileFingerprint({ size: 200_000_000, slice(start, end) { bytes += end - start; return new Blob(['sample']); } });
  assert.ok(bytes <= 5 * 65536);
});

test('um gesto rápido lança a folha antes da metade; uma pausa elimina o impulso', () => {
  const tracker = new FlickTracker(0); tracker.sample(.28, 80); tracker.sample(.28, 90);
  assert.ok(tracker.velocity(90) > .85); assert.equal(shouldCompleteTurn(.28, tracker.velocity(90)), true);
  tracker.sample(.28, 300); assert.equal(tracker.velocity(300), 0); assert.equal(shouldCompleteTurn(.28, 0), false);
  assert.equal(shouldCompleteTurn(.65, -2), false);
});

test('o evento de soltura não zera a velocidade do último movimento recente', () => {
  const tracker = new FlickTracker(0);
  tracker.sample(.16, 100); tracker.sample(.28, 170); tracker.sample(.28, 240);
  assert.ok(tracker.velocity(240) > .85);
  assert.equal(tracker.velocity(300), 0);
});

test('o assentamento com impulso é contínuo, monotônico e não ultrapassa a folha', () => {
  const turn = new PageTurn(1, 1, true); turn.drag(.25); turn.release(undefined, 2.5); turn.advance(0);
  assert.equal(turn.target, 1); assert.equal(turn.amount, .25);
  let previous = turn.amount;
  for (let i = 0; i < 200; i++) { turn.advance(.01); assert.ok(turn.amount >= previous - 1e-10 && turn.amount <= 1 + 1e-10); previous = turn.amount; }
  assert.equal(turn.amount, 1);
});
