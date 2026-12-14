import * as THREE from 'three';

// One WebGL context for the entire gallery; only visible covers are drawn.
export class LibraryCovers {
  constructor(element) {
    this.element = element; this.entries = []; this.dirty = true;
    try { this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }); }
    catch { return; } // Keep the image buttons as a fallback.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor(0, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = 'library-scene'; element.prepend(this.renderer.domElement);
    element.classList.add('has-3d-covers');
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    const outline = new THREE.Shape();
    outline.moveTo(-.82, -.6); outline.lineTo(-.82, .53); outline.lineTo(-.66, .53); outline.lineTo(-.59, .73);
    outline.lineTo(-.16, .73); outline.lineTo(-.03, .53); outline.lineTo(.82, .53); outline.lineTo(.82, -.6); outline.closePath();
    this.folderGeometry = new THREE.ExtrudeGeometry(outline, { depth: .025, bevelEnabled: true, bevelSize: .012, bevelThickness: .008, bevelSegments: 1, steps: 1 });
    this.camera = new THREE.PerspectiveCamera(34, 1, .1, 20); this.camera.position.z = 4;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b6afa2', 2.4));
    const light = new THREE.DirectionalLight('#fff7e8', 2.7); light.position.set(-3, 4, 6); this.scene.add(light);
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 128;
    const c = canvas.getContext('2d'); c.fillStyle = '#e9e4d7'; c.fillRect(0, 0, 64, 128);
    c.strokeStyle = '#bfb8a8'; c.lineWidth = 1;
    for (let y = 2; y < 128; y += 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(64, y); c.stroke(); }
    this.paper = new THREE.CanvasTexture(canvas); this.paper.colorSpace = THREE.SRGBColorSpace;
    element.addEventListener('scroll', () => { this.dirty = true; }, { passive: true });
    addEventListener('resize', () => { this.dirty = true; });
    this.renderer.setAnimationLoop(() => this.draw());
  }
  clear() {
    for (const entry of this.entries) {
      entry.map?.dispose(); entry.materials.forEach(material => material.dispose());
    }
    this.entries = []; this.dirty = true;
  }
  set(entries) {
    this.clear(); if (!this.renderer) return;
    for (const { button, item, kind } of entries) {
      const group = new THREE.Group(), materials = [];
      const material = options => { const m = new THREE.MeshStandardMaterial({ roughness: .82, transparent: true, ...options }); materials.push(m); return m; };
      const box = (width, height, depth, x, z, surface) => {
        const mesh = new THREE.Mesh(this.geometry, surface); mesh.scale.set(width, height, depth); mesh.position.set(x, 0, z); group.add(mesh);
      };
      let front, flap;
      if (kind === 'folder') {
        const back = new THREE.Mesh(this.folderGeometry, material({ color: '#ac8847' })); back.position.z = -.1; group.add(back);
        const paper = material({ color: '#f5f0e7' });
        box(1.45, .98, .035, .025, .015, paper);
        flap = new THREE.Group(); flap.position.set(0, -.6, .07); flap.rotation.x = .13; group.add(flap);
        const panel = new THREE.Mesh(this.geometry, material({ color: '#d4ae66' })); panel.scale.set(1.64, 1.1, .03); panel.position.y = .55; flap.add(panel);
        group.position.y = -.12;
      } else {
        const binding = material({ color: '#30493b' }), pages = material({ color: '#fff9e8', map: this.paper });
        front = material({ color: item.cover ? '#ffffff' : '#30493b' });
        box(1.29, 1.83, .13, .015, 0, pages);
        box(1.4, 1.94, .025, 0, -.085, binding);
        box(1.4, 1.94, .025, 0, .085, [binding, binding, binding, binding, front, binding]);
        box(.055, 1.94, .17, -.68, 0, binding);
      }
      group.rotation.set(.06, -.3, -.015);
      const entry = { button, card: button.closest('.library-book'), group, materials, flap, hover: false, map: null, opacity: 1 };
      if (item.cover && front) {
        new THREE.TextureLoader().load(item.cover, map => {
          if (!this.entries.includes(entry)) { map.dispose(); return; }
          map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
          entry.map = map; front.map = map; front.needsUpdate = true; this.dirty = true;
        });
      }
      button.addEventListener('pointerenter', () => { entry.hover = true; this.dirty = true; });
      button.addEventListener('pointerleave', () => { entry.hover = false; this.dirty = true; });
      button.addEventListener('focus', () => { entry.hover = true; this.dirty = true; });
      button.addEventListener('blur', () => { entry.hover = false; this.dirty = true; });
      this.entries.push(entry);
    }
  }
  draw() {
    const revealing = this.revealAnimations?.some(animation => animation.playState === 'running' || animation.pending) ?? false;
    if (!document.body.classList.contains('library-visible') || !this.dirty && !revealing || !this.renderer) return;
    const renderer = this.renderer, w = innerWidth, h = innerHeight;
    if (this.width !== w || this.height !== h) { renderer.setSize(w, h); this.width = w; this.height = h; }
    this.dirty = revealing;
    renderer.setScissorTest(false); renderer.clear(); renderer.setScissorTest(true);
    for (const entry of this.entries) {
      const rect = entry.button.getBoundingClientRect();
      if (!rect.width || rect.bottom <= 0 || rect.top >= h || rect.right <= 0 || rect.left >= w) continue;
      const opacity = revealing ? Number(getComputedStyle(entry.card).opacity) : 1;
      if (entry.opacity !== opacity) { entry.opacity = opacity; for (const material of entry.materials) material.opacity = opacity; }
      const angle = entry.hover ? -.12 : -.3;
      if (Math.abs(entry.group.rotation.y - angle) > .001) { entry.group.rotation.y += (angle - entry.group.rotation.y) * .16; this.dirty = true; }
      if (entry.flap) {
        const opening = entry.hover ? .35 : .13;
        if (Math.abs(entry.flap.rotation.x - opening) > .001) { entry.flap.rotation.x += (opening - entry.flap.rotation.x) * .16; this.dirty = true; }
      }
      this.camera.aspect = rect.width / rect.height; this.camera.updateProjectionMatrix();
      renderer.setViewport(rect.left, h - rect.bottom, rect.width, rect.height);
      renderer.setScissor(Math.max(0, rect.left), Math.max(0, h - rect.bottom), Math.min(w, rect.right) - Math.max(0, rect.left), Math.min(h, rect.bottom) - Math.max(0, rect.top));
      this.scene.add(entry.group); renderer.render(this.scene, this.camera); this.scene.remove(entry.group);
    }
  }
}
