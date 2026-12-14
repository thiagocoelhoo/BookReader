import * as THREE from 'three';
import { storage } from './storage.js';

const KEY = 'entre-paginas:paper-material:v1';
const defaults = Object.freeze({ texture: 'fine', color: '#ffffff', gloss: .07, grain: .25, specularInfluence: .7, roughnessInfluence: .45, covers: false });
const $ = selector => document.querySelector(selector);
const unit = (value, fallback) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;

function grainTexture(kind) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(512, 512);
  const heights = new Float32Array(512 * 512);
  let seed = 956419;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 4294967296 - .5;
    let value = 128 + noise * (kind === 'recycled' ? 75 : kind === 'fiber' ? 25 : 14);
    if (kind === 'fiber') value += Math.sin(y / 512 * Math.PI * 256 + Math.sin(x / 512 * Math.PI * 4)) * 12;
    if (kind === 'recycled') value += Math.sin(x / 512 * Math.PI * 32) * Math.sin(y / 512 * Math.PI * 24) * 10;
    heights[y * 512 + x] = value / 255;
  }
  const normalCanvas = document.createElement('canvas'); normalCanvas.width = normalCanvas.height = 512;
  const normalContext = normalCanvas.getContext('2d'), normals = normalContext.createImageData(512, 512);
  const height = (x, y) => heights[((y + 512) % 512) * 512 + (x + 512) % 512];
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const offset = (y * 512 + x) * 4;
    // A near-white grayscale layer keeps multiply from muddying the document.
    const shade = 255 * (1 - .14 * (1 - height(x, y)));
    image.data[offset] = image.data[offset + 1] = image.data[offset + 2] = shade; image.data[offset + 3] = 255;
    const nx = (height(x - 1, y) - height(x + 1, y)) * 4;
    // Canvas rows point down, whereas the texture's tangent-space V points up.
    const ny = (height(x, y + 1) - height(x, y - 1)) * 4;
    const length = Math.hypot(nx, ny, 1);
    normals.data[offset] = (nx / length * .5 + .5) * 255;
    normals.data[offset + 1] = (ny / length * .5 + .5) * 255;
    normals.data[offset + 2] = (1 / length * .5 + .5) * 255; normals.data[offset + 3] = 255;
  }
  normalContext.putImageData(normals, 0, 0);
  ctx.putImageData(image, 0, 0);
  const maps = { multiply: new THREE.CanvasTexture(canvas), normal: new THREE.CanvasTexture(normalCanvas) };
  for (const texture of Object.values(maps)) {
    texture.colorSpace = THREE.NoColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(3, 4);
  }
  return maps;
}

function paperShader(material) {
  if (material.userData.paperUniforms) return material.userData.paperUniforms;
  const uniforms = { paperEnabled: { value: 0 }, paperGrain: { value: 0 }, paperMultiply: { value: null }, paperSpecularInfluence: { value: defaults.specularInfluence }, paperRoughnessInfluence: { value: defaults.roughnessInfluence } };
  material.userData.paperUniforms = uniforms;
  // Read the current page map on the GPU. No duplicate page-sized maps or CPU
  // readbacks: async page replacement, cache eviction and pooled leaves stay safe.
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float paperEnabled;
uniform float paperGrain;
uniform float paperSpecularInfluence;
uniform float paperRoughnessInfluence;
uniform sampler2D paperMultiply;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float paperInk = 0.0;
#ifdef USE_MAP
  float paperLuminance = clamp(dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  paperInk = paperEnabled * (1.0 - sqrt(paperLuminance));
#endif
#ifdef USE_NORMALMAP_TANGENTSPACE
  float paperShade = texture2D(paperMultiply, vNormalMapUv).r;
  diffuseColor.rgb *= mix(1.0, paperShade, paperGrain);
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 1.0, paperInk * paperRoughnessInfluence);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= 1.0 - paperInk * paperSpecularInfluence;
reflectedLight.indirectSpecular *= 1.0 - paperInk * paperSpecularInfluence;`);
  };
  material.customProgramCacheKey = () => 'tato-paper-ink-multiply-normal-v2';
  material.needsUpdate = true;
  return uniforms;
}

export class PaperSurface {
  constructor() {
    let saved;
    try { saved = JSON.parse(storage.getItem(KEY)); } catch { /* Keep defaults. */ }
    this.preferences = {
      texture: ['smooth', 'fine', 'fiber', 'recycled'].includes(saved?.texture) ? saved.texture : defaults.texture,
      color: /^#[0-9a-f]{6}$/i.test(saved?.color ?? '') ? saved.color : defaults.color,
      gloss: unit(saved?.gloss, defaults.gloss), grain: unit(saved?.grain, defaults.grain), covers: saved?.covers === true,
      specularInfluence: unit(saved?.specularInfluence, defaults.specularInfluence),
      roughnessInfluence: unit(saved?.roughnessInfluence, defaults.roughnessInfluence),
    };
    this.revision = 0; this.textures = new Map(); this.rebuild(); this.syncUI();
    $('#page-paper-texture').onchange = event => { this.preferences.texture = event.target.value; this.rebuild(); this.save(); this.syncUI(); };
    $('#page-paper-color').oninput = event => { this.preferences.color = event.target.value; this.changed(); };
    $('#page-paper-gloss').oninput = event => { this.preferences.gloss = Number(event.target.value) / 100; this.changed(); };
    $('#page-paper-grain').oninput = event => { this.preferences.grain = Number(event.target.value) / 100; this.changed(); };
    $('#page-paper-specular').oninput = event => { this.preferences.specularInfluence = Number(event.target.value) / 100; this.changed(); };
    $('#page-paper-roughness').oninput = event => { this.preferences.roughnessInfluence = Number(event.target.value) / 100; this.changed(); };
    $('#page-paper-covers').onchange = event => { this.preferences.covers = event.target.checked; this.changed(); };
    $('#page-paper-reset').onclick = () => this.reset();
  }
  save() { try { storage.setItem(KEY, JSON.stringify(this.preferences)); } catch { /* Material stays usable in this session. */ } }
  changed() { this.revision++; this.save(); this.syncUI(); }
  rebuild() {
    const kind = this.preferences.texture;
    if (kind !== 'smooth' && !this.textures.has(kind)) this.textures.set(kind, grainTexture(kind));
    this.maps = this.textures.get(kind) ?? null; this.revision++;
  }
  reset() { this.preferences = { ...defaults }; this.rebuild(); this.save(); this.syncUI(); }
  syncUI() {
    const value = this.preferences;
    $('#page-paper-texture').value = value.texture; $('#page-paper-color').value = value.color;
    $('#page-paper-gloss').value = Math.round(value.gloss * 100); $('#page-paper-gloss-value').value = `${Math.round(value.gloss * 100)}%`;
    $('#page-paper-grain').value = Math.round(value.grain * 100); $('#page-paper-grain-value').value = `${Math.round(value.grain * 100)}%`;
    $('#page-paper-specular').value = Math.round(value.specularInfluence * 100); $('#page-paper-specular-value').value = `${Math.round(value.specularInfluence * 100)}%`;
    $('#page-paper-roughness').value = Math.round(value.roughnessInfluence * 100); $('#page-paper-roughness-value').value = `${Math.round(value.roughnessInfluence * 100)}%`;
    $('#page-paper-grain').disabled = value.texture === 'smooth'; $('#page-paper-covers').checked = value.covers;
  }
  updateBook(book) {
    const value = this.preferences;
    for (const leaf of book.meshes.values()) {
      if (leaf.paperAppearanceRevision === this.revision) continue;
      const enabled = !leaf.definition.rigid || value.covers;
      for (const material of leaf.materials) {
        const maps = enabled && value.grain > 0 ? this.maps : null;
        const differentShader = Boolean(material.normalMap) !== Boolean(maps);
        const uniforms = paperShader(material);
        uniforms.paperEnabled.value = enabled ? 1 : 0;
        uniforms.paperSpecularInfluence.value = value.specularInfluence;
        uniforms.paperRoughnessInfluence.value = value.roughnessInfluence;
        uniforms.paperGrain.value = enabled ? value.grain : 0;
        uniforms.paperMultiply.value = maps?.multiply ?? null;
        material.color.set(enabled ? value.color : '#ffffff');
        material.roughness = enabled ? 1 - value.gloss * .85 : .64; material.metalness = 0;
        material.bumpMap = null;
        material.normalMap = maps?.normal ?? null; material.normalScale.setScalar(maps ? value.grain * .8 : 0);
        if (differentShader) material.needsUpdate = true;
      }
      leaf.paperAppearanceRevision = this.revision;
    }
  }
}
