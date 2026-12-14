import { test, expect } from '@playwright/test';
import { cbz, cbr } from './comic-fixtures.js';

for (const kind of ['cbz', 'cbr']) {
  test(`${kind.toUpperCase()} abre, ordena imagens e divide uma imagem larga em duas páginas`, async ({ page }) => {
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    const bytes = kind === 'cbz' ? await cbz() : cbr();
    await page.locator('#file').setInputFiles({ name: `quadrinho.${kind}`, mimeType: 'application/octet-stream', buffer: bytes });
    await expect(page).toHaveTitle('quadrinho — Entre páginas', { timeout: 15000 });
    await expect(page.locator('#page-position')).toHaveText('Página 1 de 4');
    await page.keyboard.press('g'); await page.locator('#page-number').fill('3'); await page.keyboard.press('Enter');
    await expect(page.locator('#page-position')).toHaveText('Páginas 3–4 de 4');
    const result = await page.evaluate(async ({ encoded, kind }) => {
      const { openComic } = await import('/src/comics.js');
      const source = await openComic(new File([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], `test.${kind}`));
      const colors = [];
      try {
        for (let i = 0; i < source.count; i++) {
          const map = await source.get(i, 64);
          const canvas = document.createElement('canvas'); canvas.width = map.image.width; canvas.height = map.image.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(map.image, 0, 0);
          const pixel = y => Array.from(ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height * y), 1, 1).data).slice(0, 3);
          colors.push({ center: pixel(.5), top: pixel(.25), bottom: pixel(.75), flipY: map.flipY });
        }
        return { count: source.count, colors };
      } finally { source.dispose(); }
    }, { encoded: bytes.toString('base64'), kind });
    expect(result.count).toBe(4);
    expect(result.colors[0].top).toEqual([20, 150, 170]); // Worker bitmap is already flipped for WebGL.
    expect(result.colors[0].bottom).toEqual([200, 40, 40]);
    expect(result.colors[0].flipY).toBe(false);
    expect(result.colors[1].center).toEqual([30, 70, 210]);
    expect(result.colors[2].center).toEqual([230, 190, 20]);
    expect(result.colors[3].center).toEqual([40, 180, 80]);
    expect(errors).toEqual([]);
  });
}

test('CBZ sem imagens e CBR inválido não substituem o livro', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'vazio.cbz', mimeType: 'application/zip', buffer: await cbz([['ComicInfo.xml', Buffer.from('<ComicInfo/>')]]) });
  await expect(page.locator('#notice')).toContainText('Nenhuma imagem');
  await expect(page).toHaveTitle('Entre páginas');
  await page.locator('#file').setInputFiles({ name: 'invalido.cbr', mimeType: 'application/octet-stream', buffer: Buffer.from('not a rar') });
  await expect(page.locator('#notice')).toContainText('não contém');
  await expect(page).toHaveTitle('Entre páginas');
});
