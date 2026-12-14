import * as THREE from 'three';
import { texture } from './textures.js';
import { paintStrokes } from './brush.js';

export function markLayer(geometry, side, blank) {
  const material = new THREE.MeshBasicMaterial({ map: blank, side, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.raycast = () => {};
  return { mesh, material, canvas: null, map: null, signature: '' };
}

export function paintMarks(layer, marks, ratio) {
  if (layer.lastMarks === marks) return;
  layer.lastMarks = marks;
  const signature = JSON.stringify(marks);
  if (signature === layer.signature) return;
  layer.signature = signature;
  layer.mesh.visible = marks.length > 0;
  if (!marks.length) return;
  if (!layer.canvas) {
    layer.canvas = document.createElement('canvas');
    layer.canvas.width = Math.round(768 * Math.min(1, ratio)); layer.canvas.height = Math.round(768 / Math.max(1, ratio));
    layer.map = texture(layer.canvas, false); layer.material.map = layer.map;
  }
  const { canvas } = layer, ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  for (const mark of marks) {
    if (mark.kind === 'draw' || mark.kind === 'erase') continue;
    for (const rect of mark.rects) {
      const x = rect.x * w, y = rect.y * h, width = rect.width * w, height = rect.height * h;
      ctx.save(); ctx.fillStyle = ctx.strokeStyle = mark.color ?? '#d8ac25';
      if (mark.kind === 'underline') {
        ctx.lineWidth = Math.max(1.5, h * .0018); ctx.beginPath(); ctx.moveTo(x, y + height); ctx.lineTo(x + width, y + height); ctx.stroke();
      } else if (mark.kind === 'highlight' || mark.kind === 'search' || (mark.kind === 'note' && mark.quote)) {
        ctx.globalAlpha = mark.kind === 'search' ? .4 : .25; ctx.fillRect(x, y, width, height);
      } else {
        ctx.globalAlpha = .85; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]); ctx.strokeRect(x, y, width, height);
      }
      if (mark.comment || mark.kind === 'note') {
        ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x, y, Math.max(5, w * .008), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }
  paintStrokes(ctx, marks, w, h);
  layer.map.needsUpdate = true;
}

export function clearMarkLayer(layer, blank) {
  layer.map?.dispose(); layer.map = layer.canvas = null;
  layer.material.map = blank; layer.mesh.visible = false; layer.signature = ''; layer.lastMarks = null;
}
