import * as THREE from 'three';

const ease = t => t * t * (3 - 2 * t);
const icons = {
  edit: '<path d="m4 20 4-1L20 7l-3-3L5 16zM14 7l3 3"/>',
  remove: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
};

// Paper stays in the scene; small HTML action buttons follow its projected edge.
export class PostIts {
  constructor(scene, onChange) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.records = new Map(); this.onChange = onChange;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.controls = document.querySelector('#postit-controls');
    this.point = new THREE.Vector3(); this.up = new THREE.Vector3();
  }
  get cards() { return this.editingEnabled === false ? [] : [...this.records.values()].filter(record => record.desired && record.amount < .08).map(record => record.mesh); }
  disposeRecord(record) {
    record.controls.remove(); this.group.remove(record.mesh);
    record.mesh.geometry.dispose(); record.mesh.material.map.dispose(); record.mesh.material.dispose();
    this.records.delete(record.id);
  }
  clear() { for (const record of this.records.values()) this.disposeRecord(record); this.onChange?.(); }

  create(item) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 360;
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.PlaneGeometry(1.42, 1, 12, 8);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 1, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    mesh.receiveShadow = true; this.group.add(mesh);
    const controls = document.createElement('div'); controls.className = 'postit-actions'; controls.hidden = true;
    const record = { id: item.id, mesh, controls, canvas, base: new THREE.Vector3(), target: new THREE.Vector3(), amount: 1, desired: false, original: geometry.attributes.position.array.slice() };
    for (const action of ['edit', 'remove']) {
      const button = document.createElement('button'); button.type = 'button';
      button.title = action === 'edit' ? 'Editar comentário' : 'Excluir comentário';
      button.setAttribute('aria-label', `${button.title} da página ${item.page + 1}`);
      button.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[action]}</svg>`;
      button.onclick = () => { if (this.editingEnabled !== false && record.desired && record.amount < .08) this.actions?.[action]?.(record.item); };
      controls.append(button);
    }
    this.controls.append(controls); this.records.set(item.id, record);
    return record;
  }
  paint(record, item) {
    record.item = item; record.mesh.userData.note = item;
    const signature = JSON.stringify([item.page, item.quote, item.comment, item.color]);
    if (signature === record.signature) return;
    record.signature = signature;
    const c = record.canvas.getContext('2d');
    c.clearRect(0, 0, 512, 360); c.fillStyle = '#f4e6a6'; c.fillRect(0, 0, 512, 360);
    c.fillStyle = '#e4d293'; c.fillRect(0, 0, 512, 44);
    c.fillStyle = item.color; c.fillRect(0, 0, 5, 360);
    c.fillStyle = '#5c573e'; c.font = '19px system-ui'; c.fillText(`PÁGINA ${item.page + 1}`, 25, 29);
    c.font = '30px Georgia'; c.fillStyle = '#383a2c';
    const words = (item.comment || item.quote || 'Anotação').split(/\s+/); let line = '', y = 86;
    for (const word of words) {
      if (c.measureText(line + word).width > 455) { c.fillText(line, 25, y); y += 38; line = ''; }
      if (y > 302) { c.fillText('…', 25, 334); break; }
      line += word + ' ';
    }
    if (y <= 302) c.fillText(line, 25, y);
    record.mesh.material.map.needsUpdate = true; this.onChange?.();
  }
  transition(record, desired, delay = 0) {
    if (record.desired === desired) return;
    record.desired = desired;
    record.motion = { from: record.amount, to: desired ? 0 : 1, time: -delay, duration: this.reducedMotion.matches ? .12 : desired ? .7 : .55 };
    if (!desired) record.controls.hidden = true;
  }
  set(items, book) {
    const pages = book.visiblePages.map(page => page - 1), left = book.viewMode !== 'single' && book.turned > 1 ? pages[0] : -1;
    const selected = items.filter(item => pages.includes(item.page)).slice(0, 12), wanted = new Set(selected.map(item => item.id));
    for (const record of this.records.values()) if (!wanted.has(record.id)) this.transition(record, false);
    const rows = { left: 0, right: 0 };
    for (const [index, item] of selected.entries()) {
      const record = this.records.get(item.id) ?? this.create(item);
      const side = item.page === left ? 'left' : 'right', row = rows[side]++;
      record.target.set((side === 'left' ? -1 : 1) * (book.width + .95), book.height / 2 - .5 - row * 1.12, .065 + row * .002);
      if (!record.positioned) { record.base.copy(record.target); record.positioned = true; }
      record.angle = (row % 2 ? -.035 : .035) * (side === 'left' ? -1 : 1);
      this.paint(record, item); this.transition(record, true, index * .065);
    }
  }
  update(dt, camera, viewportWidth, viewportHeight, viewportTop = 0) {
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.group.updateWorldMatrix(true, false);
    for (const record of this.records.values()) {
      const { mesh, motion } = record;
      if (motion) {
        motion.time += dt;
        const t = Math.max(0, Math.min(1, motion.time / motion.duration));
        record.amount = motion.from + (motion.to - motion.from) * ease(t);
        if (t === 1) record.motion = null;
        this.onChange?.();
      }
      if (!record.desired && !record.motion) { this.disposeRecord(record); this.onChange?.(); continue; }
      const amount = record.amount;
      if (record.base.distanceToSquared(record.target) > 1e-8) {
        record.base.lerp(record.target, this.reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 14)); this.onChange?.();
      }
      const world = this.point.copy(record.base).applyMatrix4(this.group.matrixWorld);
      // Camera-up makes the paper leave through the top at every orbit and zoom.
      const height = 2 * camera.position.distanceTo(world) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      mesh.position.copy(record.base).addScaledVector(this.up, this.reducedMotion.matches ? 0 : amount * amount * (height + 2));
      mesh.rotation.set(this.reducedMotion.matches ? 0 : amount * -.45, 0, record.angle + (this.reducedMotion.matches ? 0 : amount * .12));
      mesh.material.opacity = this.reducedMotion.matches ? 1 - amount : 1 - ease(Math.max(0, (amount - .55) / .45));
      mesh.castShadow = mesh.material.opacity > .3;
      if (record.lastAmount !== amount) {
        const positions = mesh.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          const y = record.original[i * 3 + 1], free = .5 - y;
          positions.setZ(i, this.reducedMotion.matches ? 0 : Math.sin(amount * Math.PI / 2) * free * free * .55);
        }
        positions.needsUpdate = true; mesh.geometry.computeVertexNormals(); record.lastAmount = amount;
      }
      mesh.updateWorldMatrix(false, false);
      const anchor = this.point.set(.91, .36, .04).applyMatrix4(mesh.matrixWorld).project(camera);
      const x = (anchor.x + 1) * viewportWidth / 2, y = viewportTop + (1 - anchor.y) * viewportHeight / 2;
      record.controls.hidden = this.editingEnabled === false || !record.desired || amount >= .08 || anchor.z < -1 || anchor.z > 1 || x < 4 || x > viewportWidth - 36 || y < viewportTop + 4 || y > viewportTop + viewportHeight - 72;
      if (!record.controls.hidden) record.controls.style.transform = `translate(${x}px, ${y}px)`;
    }
  }
}
