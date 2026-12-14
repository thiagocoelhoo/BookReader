// Shared scratch surfaces: neither a new canvas per stroke nor a per-page
// bitmap history. The saved history remains bounded vector annotations.
let ink, stroke;
const grains = new Map();
function surface(canvas, width, height) {
  canvas ??= document.createElement('canvas');
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, width, height); return canvas;
}
function grain(kind, width, height) {
  const key = `${kind}:${width}:${height}`;
  if (grains.has(key)) return grains.get(key);
  const canvas = surface(null, width, height), ctx = canvas.getContext('2d'), image = ctx.createImageData(width, height);
  let seed = 934567;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 4294967296;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    image.data[i + 3] = kind === 'pencil' ? 255 * (.25 + .75 * noise) : 255 * (noise < .28 ? .08 : .25 + .75 * noise);
  }
  ctx.putImageData(image, 0, 0);
  if (grains.size >= 4) { const oldest = grains.keys().next().value, old = grains.get(oldest); old.width = old.height = 1; grains.delete(oldest); }
  grains.set(key, canvas); return canvas;
}
export function paintStrokes(context, marks, width, height) {
  if (!marks.some(mark => mark.kind === 'draw')) return;
  ink = surface(ink, width, height); stroke = surface(stroke, width, height);
  const inkContext = ink.getContext('2d'), ctx = stroke.getContext('2d');
  for (const mark of marks) {
    if (!['draw', 'erase'].includes(mark.kind)) continue;
    ctx.clearRect(0, 0, width, height); ctx.save();
    const diameter = (mark.width ?? .0035) * height;
    ctx.strokeStyle = ctx.fillStyle = mark.kind === 'erase' ? '#ffffff' : mark.color;
    ctx.lineWidth = diameter; ctx.lineJoin = ctx.lineCap = 'round';
    const blur = diameter * (mark.softness ?? 0) * .25;
    if (blur > .1) ctx.filter = `blur(${blur}px)`;
    for (const path of mark.paths ?? []) {
      if (!path.length) continue;
      ctx.beginPath();
      if (path.length === 1) { ctx.arc(path[0].x * width, path[0].y * height, diameter / 2, 0, Math.PI * 2); ctx.fill(); }
      else {
        ctx.moveTo(path[0].x * width, path[0].y * height);
        for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x * width, path[i].y * height);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (mark.kind === 'draw' && ['pencil', 'chalk'].includes(mark.texture)) {
      ctx.save(); ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(grain(mark.texture, width, height), 0, 0); ctx.restore();
    }
    inkContext.save(); inkContext.globalCompositeOperation = mark.kind === 'erase' ? 'destination-out' : 'source-over';
    inkContext.globalAlpha = mark.kind === 'erase' ? 1 : mark.opacity ?? 1;
    inkContext.drawImage(stroke, 0, 0); inkContext.restore();
  }
  context.drawImage(ink, 0, 0);
}
