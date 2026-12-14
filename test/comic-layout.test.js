import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildComicPages, isComicImage } from '../src/comic-layout.js';
import { imageDimensions } from '../src/image-dimensions.js';

test('a ordem dos quadrinhos é natural, incluindo pastas e números', () => {
  const pages = buildComicPages(['chapter10/10.jpg', 'chapter2/10.jpg', 'chapter2/2.jpg', 'chapter2/1.jpg'].map(name => ({ name, width: 600, height: 900 })));
  assert.deepEqual(pages.map(p => p.name), ['chapter2/1.jpg', 'chapter2/2.jpg', 'chapter2/10.jpg', 'chapter10/10.jpg']);
});

test('uma imagem larga gera esquerda e direita sem perder a coluna ímpar', () => {
  const pages = buildComicPages([{ name: '02.png', width: 1201, height: 900 }, { name: '01.png', width: 600, height: 900 }]);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].part, 'whole');
  assert.deepEqual(pages.slice(1).map(({ x, width, part }) => ({ x, width, part })), [{ x: 0, width: 600, part: 'left' }, { x: 600, width: 601, part: 'right' }]);
  assert.equal(buildComicPages([{ name: 'square.png', width: 900, height: 900 }]).length, 1);
});

test('metadados, arquivos ocultos e conteúdo ativo não viram páginas', () => {
  for (const name of ['__MACOSX/._1.png', '.hidden/a.jpg', 'folder/._1.jpg', 'ComicInfo.xml', 'cover.svg', 'script.html']) assert.equal(isComicImage(name), false);
  for (const name of ['01.JPG', 'pages/2.png', '3.webp', '4.gif', '5.avif', '6.bmp']) assert.equal(isComicImage(name), true);
});

test('dimensões inválidas ou imagens absurdamente grandes são rejeitadas', () => {
  for (const [width, height] of [[0, 100], [10, NaN], [Infinity, 500], [50000, 50000]]) assert.throws(() => buildComicPages([{ name: 'bad.png', width, height }]));
});

test('dimensões PNG e GIF podem ser lidas sem decodificar pixels', () => {
  const png = new Uint8Array(24); png.set([137, 80, 78, 71]);
  const view = new DataView(png.buffer); view.setUint32(16, 1600); view.setUint32(20, 900);
  assert.deepEqual(imageDimensions(png), { width: 1600, height: 900 });
  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 88, 2, 132, 3]);
  assert.deepEqual(imageDimensions(gif), { width: 600, height: 900 });
  assert.equal(imageDimensions(new Uint8Array([1, 2, 3])), null);
});

test('a orientação EXIF evita dividir um JPEG que será exibido na vertical', () => {
  const exif = Buffer.alloc(32); exif.write('Exif\0\0'); exif.write('II', 6); exif.writeUInt16LE(42, 8); exif.writeUInt32LE(8, 10);
  exif.writeUInt16LE(1, 14); exif.writeUInt16LE(0x112, 16); exif.writeUInt16LE(3, 18); exif.writeUInt32LE(1, 20); exif.writeUInt16LE(6, 24);
  const jpeg = Buffer.concat([Buffer.from([255, 216, 255, 225, 0, 34]), exif, Buffer.from([255, 192, 0, 17, 8, 0, 6, 0, 9, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217])]);
  const dimensions = imageDimensions(jpeg);
  assert.deepEqual(dimensions, { width: 6, height: 9 });
  assert.equal(buildComicPages([{ name: 'rotated.jpg', ...dimensions }]).length, 1);
});
