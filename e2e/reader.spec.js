import { test, expect } from '@playwright/test';

function buildPDF(objects) {
  const chunks = [Buffer.from('%PDF-1.7\n')], offsets = [0];
  let size = chunks[0].length;
  objects.forEach((object, i) => {
    offsets.push(size);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(object) ? object : Buffer.from(object), Buffer.from('\nendobj\n')]);
    chunks.push(chunk); size += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  xref += offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`;
  return Buffer.concat([...chunks, Buffer.from(xref)]);
}

function samplePDF(count = 3) {
  const ids = Array.from({ length: count }, (_, i) => i * 2 + 3);
  const font = count * 2 + 3;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${ids.map(id => `${id} 0 R`).join(' ')}] /Count ${count} >>`,
    ...ids.flatMap((id, i) => {
      const stream = `0.1 0.3 0.2 rg 0 0 300 420 re f 1 1 1 rg BT /F1 26 Tf 40 210 Td (Page ${i + 1}) Tj ET`;
      return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${id + 1} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
    }),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  return buildPDF(objects);
}

function imagePDF() {
  // Tiny JPEG 2000 image generated locally; exercises the external WASM decoder.
  const image = Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAACAAAAAgAAwcHAAAAAAAPY29scgEAAAAAABAAAACmanAyY/9P/1EALwAAAAAACAAAAAgAAAAAAAAAAAAAAAgAAAAIAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAMEBAAB/1wADUBASEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAJQAB/5PPtAgFycHyAQfH1AQBv4CAgICAgICAgP/Z', 'base64');
  const stream = 'q 180 0 0 180 60 180 cm /Image1 Do Q BT /F1 20 Tf 40 100 Td (Embedded image and Times) Tj ET';
  return buildPDF([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Resources << /Font << /F1 5 0 R >> /XObject << /Image1 6 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>',
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from('\nendstream')]),
  ]);
}

test('abre PDF local e navega sem erros de JavaScript', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.locator('#file').setInputFiles({ name: 'livro.pdf', mimeType: 'application/pdf', buffer: samplePDF() });
  await expect(page).toHaveTitle('livro — Entre páginas');
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) {
    await page.keyboard.press(key); await page.waitForTimeout(1500);
  }
  await page.mouse.click(800, 400); await page.waitForTimeout(1500);
  await expect(page.locator('#notice')).not.toHaveClass('visible');
  expect(errors).toEqual([]);
});

test('um PDF inválido não substitui o livro atual', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'invalido.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
  await expect(page.locator('#notice')).toContainText('Não foi possível abrir');
  await expect(page).toHaveTitle('Entre páginas');
});

test('personalização altera a cena, persiste e pode ser restaurada', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Personalizar ambiente' }).click();
  await expect(page.locator('#settings-panel')).toBeVisible();
  await page.locator('#background-color').fill('#334455');
  await page.locator('#light-color').fill('#ffbb88');
  await page.locator('#light-intensity').fill('150');
  await expect(page.locator('#intensity-value')).toHaveText('150%');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('entre-paginas:appearance')))).toEqual({ background: '#334455', light: '#ffbb88', intensity: 1.5 });
  await page.reload();
  await page.getByRole('button', { name: 'Personalizar ambiente' }).click();
  await expect(page.locator('#background-color')).toHaveValue('#334455');
  await expect(page.locator('#light-color')).toHaveValue('#ffbb88');
  await expect(page.locator('#light-intensity')).toHaveValue('150');
  await page.getByRole('button', { name: 'Restaurar cores e luz' }).click();
  await expect(page.locator('#background-color')).toHaveValue('#d8d2c7');
  await expect(page.locator('#light-color')).toHaveValue('#fff4de');
  await expect(page.locator('#light-intensity')).toHaveValue('100');
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-panel')).toBeHidden();
});

test('WASD e arraste movem a câmera sem folhear; R restaura a vista', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.waitForTimeout(1500);
  const canvas = page.locator('#scene canvas');
  const initial = await canvas.screenshot();
  await page.keyboard.down('d'); await page.waitForTimeout(900); await page.keyboard.up('d');
  const moved = await canvas.screenshot();
  expect(moved.equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  await page.mouse.move(550, 400);
  await page.keyboard.down('Shift'); await page.mouse.down();
  await page.mouse.move(800, 540, { steps: 8 });
  await page.mouse.up(); await page.keyboard.up('Shift');
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  await page.mouse.move(550, 400); await page.mouse.down({ button: 'right' });
  await page.mouse.move(300, 250, { steps: 8 }); await page.mouse.up({ button: 'right' });
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  expect(errors).toEqual([]);
});

test('a folha acompanha o mouse antes de soltar e permite cancelar ou concluir a virada', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.waitForTimeout(1200);
  const canvas = page.locator('#scene canvas');
  const closed = await canvas.screenshot();
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(800);
  const opened = await canvas.screenshot();
  await page.mouse.move(850, 400); await page.mouse.down();
  await page.mouse.move(740, 400, { steps: 8 });
  const partial = await canvas.screenshot();
  expect(partial.equals(opened)).toBe(false);
  await page.waitForTimeout(600);
  expect((await canvas.screenshot()).equals(partial)).toBe(true);
  await page.mouse.up(); await page.waitForTimeout(650);
  expect((await canvas.screenshot()).equals(opened)).toBe(true);
  await page.mouse.move(850, 400); await page.mouse.down();
  await page.mouse.move(250, 400, { steps: 15 }); await page.mouse.up();
  await page.waitForTimeout(650);
  expect((await canvas.screenshot()).equals(opened)).toBe(false);
  // Drag the left sheet back to the original spread.
  await page.mouse.move(250, 400); await page.mouse.down();
  await page.mouse.move(850, 400, { steps: 15 }); await page.mouse.up();
  await page.waitForTimeout(650);
  expect((await canvas.screenshot()).equals(opened)).toBe(true);
  // Escape safely cancels an in-progress turn.
  await page.mouse.move(850, 400); await page.mouse.down();
  await page.mouse.move(450, 400, { steps: 10 }); await page.keyboard.press('Escape');
  await page.mouse.up(); await page.waitForTimeout(650);
  expect((await canvas.screenshot()).equals(opened)).toBe(true);
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(650);
  expect((await canvas.screenshot()).equals(closed)).toBe(true);
  expect(errors).toEqual([]);
});

test('botão do meio desloca a vista e Ctrl + scroll amplia o zoom sem virar páginas', async ({ page }) => {
  test.setTimeout(45000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.waitForTimeout(1200);
  const canvas = page.locator('#scene canvas');
  const initial = await canvas.screenshot();
  await page.mouse.move(550, 400); await page.mouse.down({ button: 'middle' });
  await page.mouse.move(700, 480, { steps: 5 }); await page.mouse.up({ button: 'middle' });
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 300);
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  expect(errors).toEqual([]);
});

test('fontes auxiliares e imagem JPEG 2000 são carregadas localmente', async ({ page }) => {
  const failures = [], requested = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', response => {
    if (response.url().includes('/pdfjs/')) { requested.push(response.url()); if (!response.ok()) failures.push(response.url()); }
  });
  page.on('console', message => { if (/Unable to decode|wasmUrl.*provided|standardFontDataUrl.*provided/.test(message.text())) errors.push(message.text()); });
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'imagem.pdf', mimeType: 'application/pdf', buffer: imagePDF() });
  await expect(page).toHaveTitle('imagem — Entre páginas');
  expect(requested.some(url => url.includes('/wasm/openjpeg.wasm'))).toBe(true);
  expect(requested.some(url => url.includes('/standard_fonts/'))).toBe(true);
  expect(failures).toEqual([]); expect(errors).toEqual([]);
  const rgb = await page.evaluate(async encoded => {
    const { openPDF } = await import('/src/pages.js');
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const source = await openPDF(new File([bytes], 'imagem.pdf', { type: 'application/pdf' }));
    try {
      const map = await source.get(0), image = map.image;
      return Array.from(image.getContext('2d').getImageData(Math.floor(image.width * .5), Math.floor(image.height * .35), 1, 1).data).slice(0, 3);
    } finally { source.dispose(); }
  }, imagePDF().toString('base64'));
  expect(rgb).toEqual([40, 120, 180]);
});

test('salto direto usa a numeração do PDF, incluindo capa e faces esquerda/direita', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: '22-paginas.pdf', mimeType: 'application/pdf', buffer: samplePDF(22) });
  await expect(page).toHaveTitle('22-paginas — Entre páginas');
  for (const [number, label] of [[18, 'Páginas 17–18 de 22'], [3, 'Páginas 3–4 de 22'], [22, 'Páginas 21–22 de 22'], [2, 'Página 2 de 22'], [1, 'Página 1 de 22']]) {
    await page.keyboard.press('g'); await expect(page.locator('#page-number')).toBeFocused();
    await expect(page.locator('#page-dialog')).toBeVisible();
    await expect(page.locator('#settings-panel')).toBeHidden();
    await page.locator('#page-number').fill(String(number)); await page.keyboard.press('Enter');
    await expect(page.locator('#page-position')).toHaveText(label);
    await expect(page.locator('#settings-panel')).toBeHidden();
  }
});

test('comandos repetidos iniciam folhas e soltar interrompe novos disparos', async ({ page }) => {
  test.setTimeout(45000);
  await page.goto('/');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#page-position')).toHaveText('Páginas 5–6 de 11', { timeout: 10000 });
  await page.keyboard.press('g'); await page.locator('#page-number').fill('1'); await page.keyboard.press('Enter');
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(2500); await page.keyboard.up('ArrowRight');
  await expect(page.locator('#scene')).toHaveAttribute('data-turning-pages', '0', { timeout: 5000 });
  const stopped = await page.locator('#page-position').textContent();
  expect(stopped).not.toBe('Página 1 de 11'); expect(stopped).not.toBe('Página 2 de 11');
  await page.waitForTimeout(1000); await expect(page.locator('#page-position')).toHaveText(stopped);
});

test('dois toques em left deixam duas folhas se movendo ao mesmo tempo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.keyboard.press('g'); await page.locator('#page-number').fill('8'); await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#scene')).toHaveAttribute('data-turning-pages', '1');
  await page.waitForTimeout(220);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#scene')).toHaveAttribute('data-turning-pages', '2');
  await expect(page.locator('#scene')).toHaveAttribute('data-turning-pages', '0', { timeout: 6000 });
  await expect(page.locator('#page-position')).toHaveText('Páginas 3–4 de 11');
});

test('o renderizador mantém duas malhas visíveis com fases distintas', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { Book } = await import('/src/book.js');
    const { demo } = await import('/src/pages.js');
    const book = new Book(demo(), () => {});
    book.navigation.reducedMotion = () => false;
    let now = 0; book.navigation.clock = () => now; book.navigation.time = 0;
    book.goToPage(8); book.turn(-1);
    now = .25; book.update(0); book.turn(-1);
    now = .8; book.update(0);
    const turns = book.animations.map(turn => ({ index: turn.index, time: turn.time, visible: book.meshes.get(turn.index).group.visible, tipX: book.meshes.get(turn.index).geometries[0].attributes.position.getX(40) }));
    book.dispose(); return turns;
  });
  expect(result).toHaveLength(2);
  expect(result.every(turn => turn.visible)).toBe(true);
  expect(result[0].time - result[1].time).toBeCloseTo(.25, 8);
  expect(Math.abs(result[0].tipX - result[1].tipX)).toBeGreaterThan(.1);
});

test('captura do mouse envolve as bordas e libera ao soltar ou cancelar', async ({ page }) => {
  await page.goto('/'); await page.waitForTimeout(500);
  await page.mouse.move(550, 400); await page.mouse.down({ button: 'middle' });
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('scene');
  await expect(page.locator('#grab-cursor')).toBeVisible();
  const position = await page.evaluate(() => {
    const cursor = document.querySelector('#grab-cursor');
    const x = parseFloat(cursor.style.left), y = parseFloat(cursor.style.top);
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: innerWidth * 2 + 75, movementY: -innerHeight - 50 }));
    return { actualX: parseFloat(cursor.style.left), actualY: parseFloat(cursor.style.top), expectedX: (x + 75) % innerWidth, expectedY: (y - 50 + innerHeight) % innerHeight };
  });
  expect(position.actualX).toBeCloseTo(position.expectedX, 5);
  expect(position.actualY).toBeCloseTo(position.expectedY, 5);
  await page.mouse.up({ button: 'middle' });
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await expect(page.locator('#grab-cursor')).toBeHidden();
  await page.mouse.down({ button: 'right' });
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('scene');
  await page.keyboard.press('Escape'); await page.mouse.up({ button: 'right' });
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await expect(page.locator('#grab-cursor')).toBeHidden();
});

test('negação de Pointer Lock mantém o arraste normal disponível', async ({ page }) => {
  await page.addInitScript(() => {
    Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
  });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.waitForTimeout(600);
  const canvas = page.locator('#scene canvas'), initial = await canvas.screenshot();
  await page.mouse.move(550, 400); await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 460, { steps: 4 }); await page.mouse.up({ button: 'right' });
  await expect(page.locator('#notice')).toContainText('arraste normal');
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await expect(page.locator('#grab-cursor')).toBeHidden();
  expect(errors).toEqual([]);
});

test('documentos extensos reutilizam malhas e limitam o plano a 20 páginas com qualidade adaptativa', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { Book } = await import('/src/book.js');
    const { makePaper } = await import('/src/pages.js');
    const paper = makePaper(null, 64, 90);
    const book = new Book({ count: 10000, ratio: 1 / 1.4, get: async () => paper, dispose() { paper.dispose(); } }, () => {});
    const allocated = () => [...book.pool, ...book.meshes.values()].map(leaf => leaf.geometries[0].uuid).sort();
    const before = allocated();
    let maxPlan = 0, maxMeshes = 0;
    for (const page of [100, 9998, 4000, 2, 7000]) {
      book.goToPage(page); maxPlan = Math.max(maxPlan, book.texturePlan.size); maxMeshes = Math.max(maxMeshes, book.meshes.size);
    }
    const reused = JSON.stringify(before) === JSON.stringify(allocated());
    book.lastMotion = book.lastTextureCheck = -Infinity;
    book.refreshTextures(2000);
    const zoomQuality = Math.max(...[...book.texturePlan.values()].map(v => v.size));
    book.turn(-1); book.refreshTextures(2000, true);
    const movingQuality = Math.max(...[...book.texturePlan.values()].map(v => v.size));
    const sharedBuffers = [...book.meshes.values()].every(leaf => leaf.geometries[0].attributes.position === leaf.geometries[1].attributes.position && leaf.geometries[0].attributes.normal === leaf.geometries[1].attributes.normal);
    book.dispose(); return { maxPlan, maxMeshes, reused, zoomQuality, movingQuality, sharedBuffers };
  });
  expect(result.maxPlan).toBeLessThanOrEqual(20);
  expect(result.maxMeshes).toBeLessThanOrEqual(10);
  expect(result.reused).toBe(true);
  expect(result.sharedBuffers).toBe(true);
  expect(result.zoomQuality).toBe(2048);
  expect(result.movingQuality).toBe(512);
});

test('o PDF real gera prévias pequenas e só rasteriza em alta quando solicitado', async ({ page }) => {
  await page.goto('/');
  const sizes = await page.evaluate(async encoded => {
    const { openPDF } = await import('/src/pages.js');
    const source = await openPDF(new File([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], 'grande.pdf', { type: 'application/pdf' }));
    try {
      source.retain(new Set(Array.from({ length: 60 }, (_, i) => i)));
      const preview = await source.get(0, 256), visible = await source.get(0, 512), zoom = await source.get(0, 2048);
      const outside = await source.get(40, 256).then(() => false, error => error.name === 'AbortError');
      const sizes = [preview.image.height, visible.image.height, zoom.image.height];
      source.acknowledge(0, zoom); return { sizes, outside };
    } finally { source.dispose(); }
  }, samplePDF(60).toString('base64'));
  expect(sizes.sizes).toEqual([256, 512, 2048]); expect(sizes.outside).toBe(true);
});

test('scroll simples desloca verticalmente e Shift + scroll desloca horizontalmente', async ({ page }) => {
  await page.goto('/'); await page.waitForTimeout(700);
  const canvas = page.locator('#scene canvas'), initial = await canvas.screenshot();
  await page.mouse.move(550, 400); await page.mouse.wheel(0, 140); await page.waitForTimeout(150);
  const vertical = await canvas.screenshot(); expect(vertical.equals(initial)).toBe(false);
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  expect((await canvas.screenshot()).equals(initial)).toBe(true);
  await page.keyboard.down('Shift'); await page.mouse.wheel(0, 140); await page.keyboard.up('Shift'); await page.waitForTimeout(150);
  const horizontal = await canvas.screenshot();
  expect(horizontal.equals(initial)).toBe(false); expect(horizontal.equals(vertical)).toBe(false);
  await expect(page.locator('#page-position')).toHaveText('Página 1 de 11');
});

test('busca textual encontra a página, navega nos resultados e não usa o menu geral', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'busca.pdf', mimeType: 'application/pdf', buffer: samplePDF(4) });
  await expect(page).toHaveTitle('busca — Entre páginas');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#search-dialog')).toBeVisible(); await expect(page.locator('#settings-panel')).toBeHidden();
  await page.locator('#search-query').fill('PAGE 3'); await page.locator('#search-form').getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.locator('#search-status')).toHaveText('1 resultados');
  await page.locator('#search-results button').click();
  await expect(page.locator('#page-position')).toHaveText('Páginas 3–4 de 4');
  await expect(page.locator('#search-position')).toHaveText('1 / 1');
  await page.getByRole('button', { name: 'Limpar busca' }).click(); await expect(page.locator('#search-navigation')).toBeHidden();
});

test('comentários podem ser editados, ocultados, restaurados por arquivo e excluídos com desfazer', async ({ page }) => {
  const bytes = samplePDF(3);
  await page.goto('/'); await page.locator('#file').setInputFiles({ name: 'notas.pdf', mimeType: 'application/pdf', buffer: bytes });
  await expect(page).toHaveTitle('notas — Entre páginas');
  await page.getByRole('button', { name: 'Comentários', exact: true }).click();
  await page.getByRole('button', { name: '+ Comentário da página', exact: true }).click();
  await page.locator('#note-text').fill('<img src=x> Rever esta página'); await page.getByRole('button', { name: 'Salvar comentário', exact: true }).click();
  await expect(page.locator('.note-card p')).toHaveText('<img src=x> Rever esta página');
  await expect(page.locator('.note-card img')).toHaveCount(0);
  await page.locator('.note-card').getByRole('button', { name: 'Editar', exact: true }).click();
  await page.locator('#note-text').fill('Comentário revisado'); await page.getByRole('button', { name: 'Salvar comentário', exact: true }).click();
  await page.getByRole('button', { name: 'Comentários', exact: true }).click(); await expect(page.locator('#note-rail')).toBeHidden();
  await page.getByRole('button', { name: 'Comentários', exact: true }).click();
  await page.reload(); await page.locator('#file').setInputFiles({ name: 'renomeado.pdf', mimeType: 'application/pdf', buffer: bytes });
  await expect(page).toHaveTitle('renomeado — Entre páginas'); await expect(page.locator('.note-card p')).toHaveText('Comentário revisado');
  await page.getByRole('button', { name: 'Excluir anotação da página 1', exact: true }).click(); await expect(page.locator('.note-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Anotar', exact: true }).click(); await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
  await expect(page.locator('.note-card p')).toHaveText('Comentário revisado');
});

test('arrastar no modo sublinhar cria uma marca sem virar a folha ou prender o cursor', async ({ page }) => {
  await page.goto('/'); await page.locator('#file').setInputFiles({ name: 'sublinhar.pdf', mimeType: 'application/pdf', buffer: samplePDF(3) });
  await expect(page).toHaveTitle('sublinhar — Entre páginas'); await page.keyboard.press('u');
  await page.mouse.move(450, 365); await page.mouse.down(); await page.mouse.move(650, 445, { steps: 4 }); await page.mouse.up();
  await expect(page.locator('#notice')).toHaveText('Sublinhado salvo.');
  await expect(page.locator('#page-position')).toHaveText('Página 1 de 3');
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await page.keyboard.press('c'); await expect(page.locator('.note-page')).toContainText('Sublinhado');
  const notes = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('entre-paginas:notes:')).flatMap(key => JSON.parse(localStorage.getItem(key))));
  expect(notes).toHaveLength(1); expect(notes[0].rects.length).toBeGreaterThan(0); expect(notes[0].kind).toBe('underline');
});

test('um impulso rápido antes da metade completa a virada', async ({ page }) => {
  await page.goto('/'); await page.keyboard.press('g'); await page.locator('#page-number').fill('2'); await page.keyboard.press('Enter');
  await page.mouse.move(850, 400); await page.mouse.down(); await page.mouse.move(830, 400);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('scene');
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: -100, movementY: 0 })));
  await page.waitForTimeout(30);
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: -80, movementY: 0 })));
  await page.mouse.up();
  await expect(page.locator('#page-position')).toHaveText('Páginas 3–4 de 11');
});
