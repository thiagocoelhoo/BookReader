const validColor = color => /^#[0-9a-f]{6}$/i.test(color ?? '');
export const annotationId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export function cleanRects(rects) {
  return (Array.isArray(rects) ? rects : []).slice(0, 200).filter(r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite)).map(r => {
    const x = Math.max(0, Math.min(.999, r.x)), y = Math.max(0, Math.min(.999, r.y));
    return { x, y, width: Math.max(.001, Math.min(1 - x, r.width)), height: Math.max(.001, Math.min(1 - y, r.height)) };
  });
}
export function cleanAnnotations(items, count) {
  return (Array.isArray(items) ? items : []).slice(0, 5000).filter(item => item && typeof item.id === 'string' && Number.isInteger(item.page) && item.page >= 0 && item.page < count && ['underline', 'highlight', 'note', 'draw', 'erase'].includes(item.kind)).map(item => ({
    id: item.id.slice(0, 100), page: item.page, kind: item.kind, color: validColor(item.color) ? item.color : '#d8ac25', rects: cleanRects(item.rects),
    quote: String(item.quote ?? '').slice(0, 1000), comment: String(item.comment ?? '').slice(0, 4000),
    ...(['draw', 'erase'].includes(item.kind) ? {
      paths: cleanPaths(item.paths), width: Number.isFinite(item.width) ? Math.max(.0005, Math.min(.08, item.width)) : .0035,
      opacity: Number.isFinite(item.opacity) ? Math.max(.01, Math.min(1, item.opacity)) : 1,
      softness: Number.isFinite(item.softness) ? Math.max(0, Math.min(1, item.softness)) : 0,
      texture: ['solid', 'pencil', 'chalk'].includes(item.texture) ? item.texture : 'solid',
    } : {}),
  }));
}
export function cleanPaths(paths) {
  let remaining = 4096;
  return (Array.isArray(paths) ? paths : []).slice(0, 32).map(path => {
    const points = (Array.isArray(path) ? path : []).filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, remaining).map(p => ({ x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) }));
    remaining -= points.length; return points;
  }).filter(path => path.length);
}
export function readAnnotations(storage, id, count) {
  try { return cleanAnnotations(JSON.parse(storage.getItem(`entre-paginas:notes:${id}`)), count); } catch { return []; }
}
export function writeAnnotations(storage, id, items) { storage.setItem(`entre-paginas:notes:${id}`, JSON.stringify(items)); }

export async function fileFingerprint(file) {
  // Sampling avoids duplicating a multi-GB comic/PDF in RAM merely to name its notes.
  const size = 65536, positions = [...new Set([0, .25, .5, .75, 1].map(f => Math.max(0, Math.floor((file.size - size) * f))))];
  const chunks = await Promise.all(positions.map(start => file.slice(start, start + size).arrayBuffer()));
  const prefix = new TextEncoder().encode(`sample-v1:${file.size}:`), bytes = new Uint8Array(prefix.length + chunks.reduce((n, b) => n + b.byteLength, 0));
  bytes.set(prefix); let offset = prefix.length;
  for (const chunk of chunks) { bytes.set(new Uint8Array(chunk), offset); offset += chunk.byteLength; }
  if (globalThis.crypto?.subtle) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
  let a = 2166136261, b = 2246822519;
  for (const byte of bytes) { a = Math.imul(a ^ byte, 16777619); b = Math.imul(b ^ byte, 3266489917); }
  return `sample-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}
