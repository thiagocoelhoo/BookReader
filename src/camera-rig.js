import * as THREE from 'three';
import { defaultView, limitView } from './preferences.js';
import { clamp } from './physics.js';

const polygonArea = points => Math.abs(points.reduce((sum, point, i) => { const next = points[(i + 1) % points.length]; return sum + point.x * next.y - next.x * point.y; }, 0)) / 2;
function clippedArea(points) {
  for (const [axis, sign] of [['x', 1], ['x', -1], ['y', 1], ['y', -1]]) {
    const output = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const insideA = sign * a[axis] <= 1, insideB = sign * b[axis] <= 1;
      if (insideA) output.push(a);
      if (insideA !== insideB) { const t = (sign - a[axis]) / (b[axis] - a[axis]); output.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    points = output;
  }
  return polygonArea(points);
}

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.view = { ...defaultView };
    this.targetView = { ...defaultView };
    this.zoom = this.targetZoom = 1;
    this.pan = new THREE.Vector3();
    this.targetPan = new THREE.Vector3();
    this.baseDistance = 11;
    this.panLimit = 6;
    this.focus = new THREE.Vector3();
    this.keyboardRight = new THREE.Vector3();
    this.keyboardUp = new THREE.Vector3();
  }

  reset() { this.targetView = { ...defaultView }; this.targetZoom = 1; this.targetPan.set(0, 0, 0); }

  orbit(origin, dx, dy) {
    this.targetView = limitView(origin.yaw - dx * .003, origin.tilt - dy * .002);
  }

  startPan(viewportHeight) {
    this.camera.updateMatrixWorld();
    return {
      origin: this.targetPan.clone(),
      right: new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0),
      up: new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1),
      units: 2 * this.baseDistance * this.zoom * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / viewportHeight,
    };
  }

  movePan(start, dx, dy) {
    this.targetPan.copy(start.origin).addScaledVector(start.right, -dx * start.units).addScaledVector(start.up, dy * start.units);
    this.targetPan.clampLength(0, this.panLimit);
  }

  dolly(pixels) {
    this.targetZoom = clamp(this.targetZoom * Math.exp(clamp(pixels, -320, 320) * .001), .08, 5);
  }

  wheel(deltaX, deltaY, viewportHeight, { shift = false, zoom = false } = {}) {
    if (zoom) { this.dolly(deltaY || deltaX); return; }
    const horizontal = shift ? deltaY || deltaX : deltaX;
    this.movePan(this.startPan(viewportHeight), -clamp(horizontal, -320, 320) * .6, shift ? 0 : -clamp(deltaY, -320, 320) * .6);
  }

  update(dt, horizontal = 0, vertical = 0, reducedMotion = false) {
    this.targetView = limitView(this.targetView.yaw, this.targetView.tilt);
    const blend = reducedMotion ? 1 : 1 - Math.exp(-9 * dt);
    this.view.yaw += (this.targetView.yaw - this.view.yaw) * blend;
    this.view.tilt += (this.targetView.tilt - this.view.tilt) * blend;
    this.zoom += (this.targetZoom - this.zoom) * blend;
    const distance = this.baseDistance * this.zoom;
    if (horizontal || vertical) {
      this.camera.updateMatrixWorld();
      this.keyboardRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
      this.keyboardUp.setFromMatrixColumn(this.camera.matrixWorld, 1);
      const speed = 2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * .65;
      const step = speed * dt / Math.max(1, Math.hypot(horizontal, vertical));
      this.targetPan.addScaledVector(this.keyboardRight, horizontal * step).addScaledVector(this.keyboardUp, vertical * step);
      this.targetPan.clampLength(0, this.panLimit);
    }
    // Expanded zoom-out must not move the book beyond the camera's far plane.
    const far = Math.max(80, distance * 1.5 + 20);
    if (Math.abs(this.camera.far - far) > 1) { this.camera.far = far; this.camera.updateProjectionMatrix(); }
    // Translate eye AND target together: panning cannot alter the viewing angle.
    // Keep the eye above the table even after a large upward pan or close zoom.
    const minimumPanZ = .4 - distance * Math.cos(this.view.tilt);
    this.targetPan.z = Math.max(this.targetPan.z, minimumPanZ);
    this.constrainPan(this.targetPan, distance, minimumPanZ);
    this.pan.lerp(this.targetPan, blend);
    this.pan.z = Math.max(this.pan.z, minimumPanZ);
    this.constrainPan(this.pan, distance, minimumPanZ);
    this.placeCamera(this.pan, distance);
  }

  placeCamera(pan, distance) {
    this.focus.copy(pan); this.focus.z += .05;
    this.camera.position.set(distance * Math.sin(this.view.yaw) * Math.sin(this.view.tilt), -distance * Math.cos(this.view.yaw) * Math.sin(this.view.tilt), distance * Math.cos(this.view.tilt)).add(this.focus);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
  }

  constrainPan(pan, distance, minimumPanZ) {
    if (!this.bookBounds) return;
    const visible = candidate => {
      this.placeCamera(candidate, distance);
      const { left, right, height } = this.bookBounds;
      const corners = [[left, -height / 2], [right, -height / 2], [right, height / 2], [left, height / 2]].map(([x, y]) => new THREE.Vector3(x, y, .05).applyMatrix4(this.camera.matrixWorldInverse));
      const near = -this.camera.near, clipped = [];
      // At close zoom a corner can pass behind the eye. Clip in camera space
      // before projection so it does not invert the projected polygon.
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i], b = corners[(i + 1) % corners.length];
        const insideA = a.z <= near, insideB = b.z <= near;
        if (insideA) clipped.push(a);
        if (insideA !== insideB) clipped.push(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
      }
      const points = clipped.map(p => p.clone().applyMatrix4(this.camera.projectionMatrix));
      if (points.length < 3 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
      const area = polygonArea(points);
      // Close zoom uses a quarter of the viewport, since a quarter of an
      // arbitrarily magnified book cannot necessarily fit on screen.
      return area > 1e-10 && clippedArea(points) >= .25 * Math.min(area, 4);
    };
    if (visible(pan)) return;
    const origin = new THREE.Vector3(0, 0, Math.max(0, minimumPanZ));
    const requested = pan.clone(), candidate = origin.clone();
    let low = 0, high = 1;
    for (let i = 0; i < 14; i++) {
      const t = (low + high) / 2;
      candidate.lerpVectors(origin, requested, t);
      if (visible(candidate)) low = t; else high = t;
    }
    pan.lerpVectors(origin, requested, low);
  }
}
