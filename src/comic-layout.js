const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function isComicImage(name) {
  return /\.(?:jpe?g|png|webp|gif|bmp|avif)$/i.test(name)
    && !name.replaceAll('\\', '/').split('/').some(part => part.startsWith('.') || part === '__MACOSX');
}

export function buildComicPages(images) {
  const ordered = [...images].sort((a, b) => collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return ordered.flatMap(image => {
    const { width, height } = image;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 80_000_000) throw new Error(`Dimensões de imagem inválidas ou excessivas: ${image.name}`);
    if (width <= height) return [{ name: image.name, x: 0, width, height, part: 'whole' }];
    const middle = Math.floor(width / 2);
    return [
      { name: image.name, x: 0, width: middle, height, part: 'left' },
      { name: image.name, x: middle, width: width - middle, height, part: 'right' },
    ];
  });
}
