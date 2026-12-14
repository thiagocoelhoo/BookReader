import * as THREE from 'three';

export function texture(image, mipmaps = true) {
  const result = new THREE.Texture(image);
  result.needsUpdate = true;
  result.colorSpace = THREE.SRGBColorSpace;
  result.generateMipmaps = mipmaps;
  result.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  result.anisotropy = mipmaps ? 4 : 1;
  if (typeof image.close === 'function') result.flipY = false; // Worker already flipped ImageBitmaps.
  result.addEventListener('dispose', () => queueMicrotask(() => {
    if (typeof image.close === 'function') image.close();
    else image.width = image.height = 1;
  }));
  return result;
}
