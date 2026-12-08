import * as THREE from 'three';
import type { Heightfield } from '../../core/terrain';

/**
 * The baked heightfield as a half-float texture, so shaders (grass, dressing) sample the same
 * ground the physics walks on, with no GLSL copy of the terrain maths. Half floats filter
 * linearly in WebGL2 on every device, including phones.
 */
export function createHeightTexture(hf: Heightfield): THREE.DataTexture {
  const px = new Uint16Array(hf.n * hf.n);
  for (let i = 0; i < px.length; i++) px[i] = THREE.DataUtils.toHalfFloat(hf.data[i]);
  const tex = new THREE.DataTexture(px, hf.n, hf.n, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Uniforms the `TERRAIN_GLSL` helpers read. Share one object across materials. */
export function terrainUniforms(hf: Heightfield, tex: THREE.DataTexture): Record<string, THREE.IUniform> {
  return {
    uHeightTex: { value: tex },
    uHeightN: { value: hf.n },
    uHeightHalf: { value: hf.half },
    uHeightCell: { value: hf.cell },
  };
}

/** GLSL helpers: ground height and slope at a world xz, from the shared height texture. */
export const TERRAIN_GLSL = /* glsl */ `
  uniform sampler2D uHeightTex;
  uniform float uHeightN, uHeightHalf, uHeightCell;
  float terrainH(vec2 p) {
    vec2 g = (p + uHeightHalf) / uHeightCell;
    return texture2D(uHeightTex, (g + 0.5) / uHeightN).r;
  }
  float terrainSlope(vec2 p) {
    float e = uHeightCell;
    float dx = terrainH(p + vec2(e, 0.0)) - terrainH(p - vec2(e, 0.0));
    float dz = terrainH(p + vec2(0.0, e)) - terrainH(p - vec2(0.0, e));
    return length(vec2(dx, dz)) / (2.0 * e);
  }
`;
