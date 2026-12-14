import * as THREE from 'three';
import { makePaper } from './pages.js';
import { sheetPoint, smooth, clamp, restingArch, stackStep, layerOffset } from './physics.js';
import { Navigation, stateForPage, visiblePages } from './navigation.js';
import { MAX_CACHED_PAGES, PREVIEW_SIZE } from './page-cache.js';
import { markLayer, paintMarks, clearMarkLayer } from './page-marks.js';
const EMPTY_MARKS = Object.freeze([]);

export class Book {
  constructor(source, onError, { viewMode = 'spread' } = {}) {
    this.source = source;
    this.viewMode = viewMode === 'single' ? 'single' : 'spread';
    this.viewCamera = null;
    this.singleUp = new THREE.Vector3(0, 1, 0);
    this.onError = onError;
    this.group = new THREE.Group();
    this.height = 3.8;
    this.width = this.height * clamp(source.ratio, .35, 2);
    this.meshes = new Map();
    this.pool = [];
    this.textureUpdates = [];
    this.lastTextureCheck = -Infinity;
    this.lastMotion = performance.now() / 1000;
    this.shapeRevision = 0;
    this.decorations = new Map();
    this.disposed = false;
    this.paper = makePaper();
    this.binding = makePaper((c, w, h) => { c.fillStyle = '#193c35'; c.fillRect(0, 0, w, h); });
    for (let i = 0; i < 20; i++) this.pool.push(this.allocateLeaf());
    if (this.viewMode === 'single') this.leaves = Array.from({ length: source.count }, (_, page) => ({ front: page, back: null, rigid: page === 0 }));
    else {
      this.leaves = [{ front: 0, back: null, rigid: true }];
      for (let i = 1; i < source.count; i += 2) this.leaves.push({ front: i, back: i + 1 < source.count ? i + 1 : null, rigid: false });
      this.leaves.push({ front: null, back: null, rigid: true });
    }
    this.navigation = new Navigation(this.viewMode === 'single' ? source.count - 1 : this.leaves.length, () => matchMedia('(prefers-reduced-motion: reduce)').matches, () => performance.now() / 1000);
    this.step = stackStep(this.leaves.length);
    this.blockMaterial = new THREE.MeshStandardMaterial({ color: '#e9e0cc', roughness: .95 });
    this.blocks = [1, -1].map(side => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(this.width * .991, this.height * .995, 1), this.blockMaterial);
      mesh.position.x = side * this.width / 2;
      mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh); return mesh;
    });
    this.sync();
  }

  allocateLeaf() {
    const geometry = new THREE.PlaneGeometry(this.width, this.height, 40, 8);
    // Positions deform in-place. A sphere inferred from one pose becomes invalid
    // after turning and rejects pointer hits before triangles are even checked.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(this.width + .25, this.height / 2, this.width + .25));
    const backGeometry = geometry.clone();
    backGeometry.setAttribute('position', geometry.attributes.position);
    backGeometry.setAttribute('normal', geometry.attributes.normal);
    const uv = backGeometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    const materials = [THREE.FrontSide, THREE.BackSide].map(side => new THREE.MeshStandardMaterial({
      map: this.paper, side, roughness: .94, metalness: 0, shadowSide: THREE.DoubleSide,
      color: '#ffffff', polygonOffset: true, polygonOffsetFactor: side === THREE.BackSide ? 1 : 0,
      transparent: this.viewMode === 'single',
    }));
    const front = new THREE.Mesh(geometry, materials[0]);
    const back = new THREE.Mesh(backGeometry, materials[1]);
    front.castShadow = true; front.receiveShadow = back.receiveShadow = true;
    front.frustumCulled = back.frustumCulled = false;
    const group = new THREE.Group(); group.add(front, back);
    const markLayers = [markLayer(geometry, THREE.FrontSide, this.paper), markLayer(backGeometry, THREE.BackSide, this.paper)];
    group.add(...markLayers.map(layer => layer.mesh));
    return { group, geometries: [geometry, backGeometry], materials, markLayers, columns: new Float64Array(82) };
  }

  createLeaf(index) {
    const leaf = this.pool.pop() ?? this.allocateLeaf();
    leaf.definition = this.leaves[index]; leaf.active = true; leaf.token = Symbol();
    leaf.paperAppearanceRevision = -1;
    [leaf.definition.front, leaf.definition.back].forEach((pageIndex, side) => { leaf.group.children[side].userData = { pageIndex, leafIndex: index, side }; });
    leaf.progress = NaN; leaf.requests = [];
    const fallback = this.viewMode !== 'single' && index === this.leaves.length - 1 ? this.binding : this.paper;
    leaf.materials.forEach(material => { material.map = fallback; material.roughness = leaf.definition.rigid ? .64 : .94; });
    this.group.add(leaf.group);
    this.meshes.set(index, leaf);
    return leaf;
  }

  sync() {
    const needed = new Set([0, this.leaves.length - 1]);
    if (this.viewMode === 'single') {
      const state = this.singleState; needed.add(state.page);
      if (state.underneath !== null) needed.add(state.underneath);
    }
    const tops = this.navigation.restingTops;
    for (const index of [...tops, ...this.navigation.turns.keys()]) {
      for (let i = index - 1; i <= index + 1; i++) if (i >= 0 && i < this.leaves.length) needed.add(i);
    }
    for (const [i, leaf] of this.meshes) if (!needed.has(i)) {
      this.release(leaf); this.meshes.delete(i);
    }
    for (const i of needed) if (!this.meshes.has(i)) this.createLeaf(i);
    this.refreshTextures(PREVIEW_SIZE, true);
    this.syncedRevision = this.navigation.revision;
    this.syncedSinglePage = this.singlePageIndex;
    this.update(0);
  }

  refreshTextures(pixelHeight = PREVIEW_SIZE, force = false) {
    const now = performance.now() / 1000;
    if (!force && now - this.lastTextureCheck < .18) return;
    this.lastTextureCheck = now;
    const moving = this.navigation.turns.size > 0;
    if (moving) this.lastMotion = now;
    this.source.setMoving?.(moving);
    const high = !force && !moving && now - this.lastMotion > .25;
    const detail = high ? (pixelHeight <= 768 ? 768 : pixelHeight <= 1280 ? 1280 : 2048) : PREVIEW_SIZE;
    const plan = new Map();
    const add = (page, size, priority) => {
      if (page === null || page === undefined || plan.size >= MAX_CACHED_PAGES && !plan.has(page)) return;
      const old = plan.get(page);
      plan.set(page, { size: Math.max(size, old?.size ?? 0), priority: Math.max(priority, old?.priority ?? 0) });
    };
    const [left, right] = this.navigation.restingTops;
    if (this.viewMode === 'single') {
      add(this.singlePageIndex, detail, 100);
      for (let offset = -2; offset <= 2; offset++) {
        const page = this.singlePageIndex + offset;
        if (page >= 0 && page < this.source.count) add(page, PREVIEW_SIZE, 60);
      }
      for (const turn of this.animations) { add(turn.index, PREVIEW_SIZE, 90); add(turn.index + 1, PREVIEW_SIZE, 90); }
    } else { add(this.leaves[left]?.back, detail, 100); add(this.leaves[right]?.front, detail, 100); }
    for (const turn of this.animations) {
      const leaf = this.leaves[turn.index];
      add(turn.progress < .5 ? leaf.front : leaf.back, PREVIEW_SIZE, 90);
    }
    for (const turn of this.animations) {
      const leaf = this.leaves[turn.index]; add(leaf.front, PREVIEW_SIZE, 80); add(leaf.back, PREVIEW_SIZE, 80);
    }
    add(0, 256, 10);
    for (let radius = 0; radius <= 4; radius++) for (const center of [left, right]) for (const index of [center - radius, center + radius]) {
      const leaf = this.leaves[index]; if (leaf) { add(leaf.front, 256, 5); add(leaf.back, 256, 5); }
    }
    this.texturePlan = plan;
    for (const [index, leaf] of this.meshes) for (const [side, page] of [leaf.definition.front, leaf.definition.back].entries()) {
      if (plan.get(page)?.priority < 50 && leaf.requests[side]?.size > PREVIEW_SIZE) {
        leaf.materials[side].map = this.viewMode !== 'single' && index === this.leaves.length - 1 ? this.binding : this.paper;
        leaf.requests[side] = null;
      }
    }
    this.source.retain?.(new Set(plan.keys()), plan);
    for (const [index, leaf] of this.meshes) for (const [side, page] of [leaf.definition.front, leaf.definition.back].entries()) {
      const quality = plan.get(page), previous = leaf.requests[side];
      if (!quality) {
        leaf.materials[side].map = this.viewMode !== 'single' && index === this.leaves.length - 1 ? this.binding : this.paper;
        leaf.requests[side] = null; continue;
      }
      if (previous?.size >= quality.size) continue;
      const request = { size: quality.size, token: leaf.token }; leaf.requests[side] = request;
      this.source.get(page, quality.size, quality.priority).then(map => {
        if (leaf.active && leaf.token === request.token && leaf.requests[side] === request && !this.disposed) this.textureUpdates.push({ leaf, side, page, map, request });
      }).catch(error => {
        if (leaf.requests[side] === request) leaf.requests[side] = null;
        if (leaf.active && leaf.token === request.token && !this.disposed && !['AbortError', 'RenderingCancelledException'].includes(error.name)) this.onError(`Falha na página ${page + 1}: ${error.message}`);
      });
    }
    const represented = new Set([...this.meshes.values()].flatMap(leaf => [leaf.definition.front, leaf.definition.back]));
    for (const [page, quality] of plan) if (!represented.has(page)) this.source.get(page, quality.size, quality.priority).catch(() => {});
  }

  flushTextureUpdates(renderer) {
    const moving = this.navigation.turns.size > 0;
    for (let i = 0; i < this.textureUpdates.length; i++) {
      const update = this.textureUpdates[i], { leaf, side, map, request, page } = update;
      if (!leaf.active || leaf.token !== request.token || leaf.requests[side] !== request) { this.textureUpdates.splice(i--, 1); continue; }
      if (moving && Math.max(map.image.width, map.image.height) > PREVIEW_SIZE && this.source.setMoving) continue;
      renderer.initTexture(map);
      leaf.materials[side].map = map;
      this.source.acknowledge?.(page, map);
      this.textureUpdates.splice(i, 1);
      break; // Bound GPU uploads to one texture per animation frame.
    }
  }

  turn(direction) {
    if (this.navigation.request(direction)) {
      if (this.viewMode === 'single') {
        const index = direction > 0 ? this.navigation.target - 1 : this.navigation.target;
        this.navigation.turns.get(index).duration = this.navigation.reducedMotion() ? .18 : 1.65;
      }
      this.sync();
    }
  }

  beginDrag(direction) {
    if (!this.navigation.beginDrag(direction)) return false;
    this.sync();
    return true;
  }

  drag(amount) { this.animation?.drag(amount); }
  endDrag(commit, velocity = 0) { this.navigation.release(commit, velocity); }

  goToPage(page, animate = true) {
    const spreadPosition = stateForPage(page, this.source.count);
    const position = this.viewMode === 'single' ? page - 1 : spreadPosition;
    if (animate && this.viewMode !== 'single') this.navigation.travel(position);
    else this.navigation.jump(position);
    this.sync();
  }
  get turned() { return this.viewMode === 'single' ? this.singlePageIndex : this.navigation.position; }
  get animation() { return this.navigation.animation; }
  get animations() { return this.navigation.animations; }
  get visiblePages() { return this.viewMode === 'single' ? [this.singlePageIndex + 1] : visiblePages(this.turned, this.source.count); }
  get singlePosition() {
    let position = this.navigation.settledLeft;
    for (const turn of this.navigation.turns.values()) position += turn.progress - this.navigation.settled[turn.index];
    return clamp(position, 0, this.source.count - 1);
  }
  get singleState() {
    const position = this.singlePosition, base = Math.floor(position), fraction = position - base;
    const direction = position < (this.lastSinglePosition ?? position) ? -1 : 1;
    this.lastSinglePosition = position;
    if (fraction < 1e-6 || fraction > 1 - 1e-6) {
      this.singleInterval = null;
      return { page: Math.round(position), current: Math.round(position), underneath: null, amount: 0 };
    }
    // Preserve the sheet pair when a drag reverses: canceling reattaches the
    // same outgoing sheet instead of swapping the foreground halfway through.
    if (this.singleInterval?.base !== base) this.singleInterval = { base, direction };
    const forward = this.singleInterval.direction > 0;
    // Both directions use the same two sheets and the same pose. Decreasing
    // the position plays the peel backward: the previous sheet reattaches on
    // top of the current one instead of pulling the current sheet away again.
    return { page: base, current: forward ? base : base + 1, underneath: base + 1, amount: fraction };
  }
  get singlePageIndex() { return this.viewMode === 'single' ? this.singleState.current : Math.round(this.singlePosition); }

  progressFor(index) {
    return this.navigation.progressFor(index);
  }

  update(dt) {
    this.navigation.update(dt);
    if (this.viewMode === 'single') for (const turn of this.navigation.turns.values()) {
      if (!turn.dragging && !turn.singleDurationApplied) { turn.duration = Math.min(turn.duration, this.navigation.reducedMotion() ? .18 : 1.65); turn.singleDurationApplied = true; }
    }
    if (this.syncedRevision !== this.navigation.revision || this.viewMode === 'single' && this.syncedSinglePage !== this.singlePageIndex) { this.sync(); return; }
    if (this.viewMode === 'single') { this.updateSinglePage(); return; }
    const openness = smooth(clamp(this.progressFor(0) * 5, 0, 1))
      * smooth(clamp((1 - this.progressFor(this.leaves.length - 1)) * 5, 0, 1));
    const exposed = new Set([...this.navigation.restingTops, ...this.navigation.turns.keys()]);
    for (const [i, leaf] of this.meshes) {
      // Do not draw occluded paper surfaces a few microns apart in long PDFs.
      leaf.group.visible = leaf.definition.rigid || exposed.has(i);
      if (!leaf.group.visible) continue;
      [leaf.definition.front, leaf.definition.back].forEach((page, side) => paintMarks(leaf.markLayers[side], this.decorations.get(page) ?? EMPTY_MARKS, this.width / this.height));
      const progress = this.progressFor(i);
      const direction = this.navigation.turns.get(i)?.bendDirection ?? 1;
      if (leaf.progress === progress && leaf.openness === openness && leaf.direction === direction) continue;
      leaf.progress = progress;
      leaf.openness = openness;
      leaf.direction = direction;
      const [baseX, baseZ] = layerOffset(i, progress, this.leaves.length, this.step);
      const pos = leaf.geometries[0].attributes.position, normals = leaf.geometries[0].attributes.normal;
      const columns = leaf.columns;
      for (let column = 0; column <= 40; column++) {
        const u = column / 40;
        const [x, , z] = sheetPoint(u, 0, progress, this.width, this.height, leaf.definition.rigid, direction);
        const arch = leaf.definition.rigid ? 0 : restingArch(u, progress, openness, this.height);
        columns[column * 2] = x + baseX; columns[column * 2 + 1] = z + baseZ + arch;
      }
      for (let column = 0; column <= 40; column++) {
        const before = Math.max(0, column - 1) * 2, after = Math.min(40, column + 1) * 2;
        const dx = columns[after] - columns[before], dz = columns[after + 1] - columns[before + 1], length = Math.hypot(dx, dz);
        for (let row = 0; row <= 8; row++) {
          const j = row * 41 + column;
          pos.setXYZ(j, columns[column * 2], (.5 - row / 8) * this.height, columns[column * 2 + 1]);
          normals.setXYZ(j, -dz / length, 0, dx / length);
        }
      }
      pos.needsUpdate = normals.needsUpdate = true;
      this.shapeRevision++;
    }
    const counts = this.navigation.stackCounts;
    this.blocks.forEach((block, i) => {
      const thickness = Math.max(.001, counts[i] * this.step - .005);
      block.scale.z = thickness; block.position.z = thickness / 2;
      block.visible = counts[i] > 0;
    });
  }

  get center() {
    if (this.viewMode === 'single') return this.width / 2;
    return this.width / 2 * (1 - this.progressFor(0) - this.progressFor(this.leaves.length - 1));
  }

  updateSinglePage() {
    const state = this.singleState, reduced = this.navigation.reducedMotion();
    const thickness = Math.min(.08, Math.max(.02, this.source.count * .0002));
    let travel = this.height * 2;
    if (this.viewCamera) {
      this.singleUp.set(0, 1, 0).applyQuaternion(this.viewCamera.quaternion);
      const center = this.group.localToWorld(new THREE.Vector3(this.width / 2, 0, thickness));
      travel = 2 * this.viewCamera.position.distanceTo(center) * Math.tan(THREE.MathUtils.degToRad(this.viewCamera.fov) / 2) + this.height;
    }
    this.blocks.forEach((block, index) => { block.visible = index === 0; block.scale.z = thickness; block.position.z = thickness / 2; });
    for (const [index, leaf] of this.meshes) {
      const foreground = index === state.page;
      // The next page is already resting on the stack. Only the current sheet
      // moves; the underneath sheet never fades or flies into the scene.
      leaf.group.visible = foreground || index === state.underneath;
      if (!leaf.group.visible) continue;
      leaf.markLayers[1].mesh.visible = false;
      paintMarks(leaf.markLayers[0], this.decorations.get(index) ?? EMPTY_MARKS, this.width / this.height);
      const amount = foreground ? state.amount : 0, motion = reduced ? 0 : amount;
      const opacity = 1 - amount;
      leaf.materials[0].opacity = leaf.materials[1].opacity = leaf.markLayers[0].material.opacity = opacity;
      leaf.group.children[1].visible = motion > .001;
      leaf.group.children[0].renderOrder = foreground ? 2 : 0;
      leaf.group.children[1].renderOrder = foreground ? 2 : 0;
      leaf.markLayers[0].mesh.renderOrder = foreground ? 3 : 1;
      leaf.group.children[0].castShadow = opacity > .3;
      const previousPosition = leaf.group.position.clone();
      // Slower whole-sheet translation in Y/Z leaves more time to see the curl.
      leaf.group.position.copy(this.singleUp).multiplyScalar(motion ** 2.4 * travel * .5);
      if (previousPosition.distanceToSquared(leaf.group.position) > 1e-8) this.shapeRevision++;
      if (leaf.progress === amount && leaf.singleForeground === foreground) continue;
      leaf.progress = amount; leaf.singleForeground = foreground;
      const angle = -motion * .12, base = thickness + (foreground ? .024 : .012);
      const bend = Math.PI * .94 * Math.sin(motion * Math.PI / 2);
      const positions = leaf.geometries[0].attributes.position, normals = leaf.geometries[0].attributes.normal;
      for (let column = 0; column <= 40; column++) {
        const u = column / 40, arch = this.height * .012 * Math.sin(u * Math.PI);
        for (let row = 0; row <= 8; row++) {
          const vertex = row * 41 + column, free = row / 8;
          // Integrate a circular arc along the sheet's length. The lower edge
          // retracts toward +Y and rolls back toward the upper edge, rather
          // than merely stretching the sheet into a taller Z displacement.
          const theta = bend * free;
          const y = bend > 1e-6 ? -this.height * Math.sin(theta) / bend : -free * this.height;
          const curl = bend > 1e-6 ? this.height * (1 - Math.cos(theta)) / bend : 0;
          const z = arch + curl;
          // Pivot at the upper binding edge; the free lower edge peels first.
          positions.setXYZ(vertex, u * this.width, this.height / 2 + y * Math.cos(angle) - z * Math.sin(angle), base + y * Math.sin(angle) + z * Math.cos(angle));
        }
      }
      positions.needsUpdate = true; leaf.geometries[0].computeVertexNormals(); normals.needsUpdate = true; this.shapeRevision++;
    }
  }

  release(leaf) { leaf.active = false; this.group.remove(leaf.group); leaf.markLayers.forEach(layer => clearMarkLayer(layer, this.paper)); this.pool.push(leaf); }
  dispose({ keepSource = false } = {}) { this.disposed = true; this.meshes.forEach(leaf => this.release(leaf)); this.pool.forEach(leaf => { leaf.geometries.forEach(g => g.dispose()); leaf.materials.forEach(m => m.dispose()); leaf.markLayers.forEach(layer => layer.material.dispose()); }); this.textureUpdates = []; this.blocks.forEach(b => b.geometry.dispose()); this.blockMaterial.dispose(); this.paper.dispose(); this.binding.dispose(); if (!keepSource) this.source.dispose(); }
}
