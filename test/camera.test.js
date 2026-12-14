import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CameraRig } from '../src/camera-rig.js';
import { defaultView } from '../src/preferences.js';

function setup() {
  const camera = new THREE.PerspectiveCamera(34, 1.4, .1, 80);
  const rig = new CameraRig(camera);
  rig.update(0, 0, 0, true);
  return { rig, camera };
}

test('pan translada câmera e alvo sem modificar ângulo ou distância', () => {
  const { rig, camera } = setup();
  const angle = camera.quaternion.clone(), eye = camera.position.clone(), target = rig.focus.clone();
  const distance = camera.position.distanceTo(rig.focus);
  rig.movePan(rig.startPan(800), 150, -80);
  rig.update(.1, 0, 0, true);
  assert.ok(camera.quaternion.angleTo(angle) < 1e-7);
  assert.ok(camera.position.clone().sub(eye).distanceTo(rig.focus.clone().sub(target)) < 1e-12);
  assert.ok(Math.abs(camera.position.distanceTo(rig.focus) - distance) < 1e-12);
  assert.ok(eye.distanceTo(camera.position) > .5);
});

test('orbitar mantém o alvo deslocado e o zoom', () => {
  const { rig, camera } = setup();
  rig.movePan(rig.startPan(800), 80, 50); rig.update(0, 0, 0, true);
  const focus = rig.focus.clone(), angle = camera.quaternion.clone();
  rig.orbit(rig.targetView, 220, -200); rig.update(.1, 0, 0, true);
  assert.ok(camera.quaternion.angleTo(angle) > .1);
  assert.ok(focus.distanceTo(rig.focus) < 1e-12);
  assert.equal(rig.zoom, 1);
  assert.ok(Math.abs(camera.position.distanceTo(rig.focus) - rig.baseDistance) < 1e-10);
});

test('zoom tem alcance maior, limites e suavização', () => {
  const { rig } = setup();
  for (let i = 0; i < 20; i++) rig.dolly(-300);
  assert.equal(rig.targetZoom, .35);
  rig.update(.016);
  assert.ok(rig.zoom > .35 && rig.zoom < 1);
  for (let i = 0; i < 20; i++) rig.dolly(300);
  assert.equal(rig.targetZoom, 2.5);
});

test('limites impedem atravessar a mesa e reset recupera a vista inicial', () => {
  const { rig, camera } = setup();
  rig.targetView = { yaw: 100, tilt: 100 }; rig.targetZoom = .35;
  rig.targetPan.set(0, 0, -100); rig.update(0, 0, 0, true);
  assert.ok(camera.position.z >= .45 - 1e-10);
  assert.equal(rig.view.tilt, 1.12);
  rig.reset(); rig.update(0, 0, 0, true);
  assert.deepEqual(rig.view, defaultView);
  assert.equal(rig.zoom, 1);
  assert.equal(rig.pan.length(), 0);
});

test('scroll move verticalmente, Shift move horizontalmente e Ctrl altera apenas zoom', () => {
  const { rig, camera } = setup();
  const originalAngle = camera.quaternion.clone();
  const start = rig.startPan(800);
  rig.wheel(0, 120, 800); rig.update(0, 0, 0, true);
  assert.ok(rig.pan.dot(start.up) < -.1);
  assert.ok(Math.abs(rig.pan.dot(start.right)) < 1e-10);
  assert.equal(rig.zoom, 1);
  assert.ok(camera.quaternion.angleTo(originalAngle) < 1e-7);
  rig.reset(); rig.update(0, 0, 0, true);
  rig.wheel(0, 120, 800, { shift: true }); rig.update(0, 0, 0, true);
  assert.ok(rig.pan.dot(start.right) > .1);
  assert.ok(Math.abs(rig.pan.dot(start.up)) < 1e-10);
  const pan = rig.pan.clone();
  rig.wheel(0, -120, 800, { zoom: true }); rig.update(0, 0, 0, true);
  assert.ok(rig.zoom < 1); assert.ok(rig.pan.distanceTo(pan) < 1e-10);
  assert.ok(camera.quaternion.angleTo(originalAngle) < 1e-7);
});
