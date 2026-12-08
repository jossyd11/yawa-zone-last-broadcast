import * as THREE from 'three';
import { FIRE, WIND } from '../../core/fire';

/** Uniforms every fire-aware material reads. One shared object, so the values update everywhere. */
export interface BurnUniforms {
  uBurnMap: { value: THREE.Texture };
  uBurnHalf: { value: number };
  /** Fire animation clock (runs slower with reduced motion). */
  uFireTime: { value: number };
  /** Emissive strength of fire (lower with reduced flash). */
  uFireGlow: { value: number };
  uWind: { value: THREE.Vector2 };
  [key: string]: THREE.IUniform;
}

export function createBurnUniforms(map: THREE.Texture): BurnUniforms {
  return {
    uBurnMap: { value: map },
    uBurnHalf: { value: FIRE.half },
    uFireTime: { value: 0 },
    uFireGlow: { value: 1 },
    uWind: { value: new THREE.Vector2(WIND.x, WIND.z) },
  };
}

/**
 * Sampling helpers. The same noise warp is used by the ground, the terrain and the grass, so a
 * blade's burn and the scar under it share one ragged outline.
 */
export const BURN_COMMON_GLSL = /* glsl */ `
  uniform sampler2D uBurnMap;
  uniform float uBurnHalf, uFireTime, uFireGlow;
  uniform vec2 uWind;
  float fHash(vec2 p){ return fract(sin(dot(p, vec2(41.37, 289.91))) * 43758.5453); }
  float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y); }
  vec4 burnRaw(vec2 p){ return texture2D(uBurnMap, (p + uBurnHalf) / (2.0 * uBurnHalf)); }
  vec2 burnWarp(vec2 p){ return p + (vec2(fNoise(p * 1.3), fNoise(p * 1.3 + 7.7)) - 0.5) * 0.9; }
  vec4 burnAt(vec2 p){ return burnRaw(burnWarp(p)); }
`;

/**
 * `vec3 burnGround(vec3 col, vec2 p, float night)`: char, ash, a thin broken fire line on the
 * advancing edge, uneven embers and a little warm light on the ground near flames.
 */
export const BURN_GROUND_GLSL = /* glsl */ `
  ${BURN_COMMON_GLSL}
  vec3 burnGround(vec3 col, vec2 p, float night) {
    vec4 B = burnAt(p);
    // warm light from nearby flames: four taps 1.6 m out, so it falls off within a couple of metres
    float spill = (burnRaw(p + vec2(1.6, 0.0)).b + burnRaw(p - vec2(1.6, 0.0)).b + burnRaw(p + vec2(0.0, 1.6)).b + burnRaw(p - vec2(0.0, 1.6)).b) * 0.25;
    if (B.g + B.r + spill < 0.004) return col;
    float t = uFireTime;
    float grain = fNoise(p * 3.7);
    float charK = smoothstep(0.1, 0.6, B.g + (grain - 0.5) * 0.3);
    // fresh char is near black; as it ages it greys into ash with pale flecks
    vec3 charCol = col * 0.07 + vec3(0.012, 0.010, 0.008);
    float fleck = step(0.86, fHash(floor(p * 9.0))) * 0.07;
    vec3 ashCol = vec3(0.075, 0.071, 0.066) * (0.6 + 0.8 * fNoise(p * 6.3)) + vec3(fleck);
    col = mix(col, mix(charCol, ashCol, smoothstep(0.1, 0.9, B.a) * 0.75), charK * 0.94);
    // embers: heat that is no longer flame, as sparse small clusters that pulse out of step;
    // between them the burn is dark
    float emb = max(B.r - B.b, 0.0);
    float cluster = smoothstep(0.6, 0.88, fNoise(p * 4.1 + vec2(t * 0.05, -t * 0.04)));
    float bits = smoothstep(0.55, 0.95, fNoise(p * 13.0 + 3.1));
    float pulse = 0.55 + 0.45 * sin(t * (1.7 + fHash(floor(p * 4.0)) * 2.6) + fHash(floor(p * 4.0) + 9.0) * 6.28);
    col += vec3(1.3, 0.27, 0.04) * emb * emb * cluster * bits * pulse * 1.6 * charK * uFireGlow;
    // the fire line: only cells burning now, and only where they are still fresh (the leading edge)
    float fresh = 1.0 - smoothstep(0.04, 0.42, B.g);
    float broken = smoothstep(0.3, 0.7, fNoise(p * 2.1 + vec2(t * 1.1, t * 0.6))) * 0.85 + 0.15;
    float flick = 0.75 + 0.25 * sin(t * 23.0 + grain * 40.0);
    col += vec3(1.6, 0.55, 0.11) * B.b * fresh * broken * flick * uFireGlow;
    // flicker of light on the unburnt ground just outside the flames, stronger at night; the
    // burnt ground itself stays dark, so there is no flat glow over the scar
    spill *= (1.0 - charK) * (0.8 + 0.2 * sin(t * 17.0 + grain * 9.0));
    col += (col * vec3(1.2, 0.55, 0.2) * (0.3 + 0.6 * night) + vec3(0.05, 0.018, 0.005) * night) * spill * uFireGlow;
    return col;
  }
`;

/** Grass vertex helpers: tip-down burn progress for a blade at `p`. */
export const BURN_GRASS_GLSL = BURN_COMMON_GLSL;
