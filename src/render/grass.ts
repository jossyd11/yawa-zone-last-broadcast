import * as THREE from 'three';
import { Rng } from '../core/rng';
import { TERRAIN_GLSL } from './terrain/heightTexture';
import { BURN_COMMON_GLSL, type BurnUniforms } from './fire/burnGlsl';

/** Side of the square patch of grass that follows the player. */
export const GRASS_TILE = 76;

export const MAX_PUSH = 6;

export interface Pusher {
  x: number;
  z: number;
  r: number;
  s: number;
}

/**
 * Living grass. Thousands of instanced blades sway in a vertex-shader wind field, bend away from
 * anything that moves through them (a small push-uniform array), and burn from the tip down where
 * the fire simulation's burn map says so (see `render/fire`): a glowing band runs down each blade,
 * the blade above it chars, curls and shortens, and it grows back as the char fades.
 */
export class Grass {
  readonly mesh: THREE.Mesh;
  private readonly pushUniform: { value: THREE.Vector4[] };
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly total: number;
  /** Where `addBurn` sends hits: the fire simulation. */
  private readonly ignite: (x: number, z: number, r: number, heat: number) => void;
  private readonly resetFire: () => void;

  constructor(
    count: number,
    terrain: Record<string, THREE.IUniform>,
    burn: BurnUniforms,
    fire: { ignite(x: number, z: number, r: number, heat: number): void; reset(): void },
  ) {
    this.ignite = (x, z, r, heat) => fire.ignite(x, z, r, heat);
    this.resetFire = () => fire.reset();
    const rng = new Rng(5);
    this.total = count;
    // one blade: five vertices, tapering to a tip
    const geo = new THREE.InstancedBufferGeometry();
    const pos = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.32, 0.5, 0, 0.32, 0.5, 0, 0, 1, 0]);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    const offs = new Float32Array(count * 2);
    const rand = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      offs[i * 2] = rng.next() * GRASS_TILE;
      offs[i * 2 + 1] = rng.next() * GRASS_TILE;
      rand[i * 4] = rng.next() * Math.PI * 2; // yaw
      rand[i * 4 + 1] = 0.5 + rng.next() * 0.45; // height
      rand[i * 4 + 2] = rng.next(); // tint
      rand[i * 4 + 3] = rng.next(); // wind phase
    }
    geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(offs, 2));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
    geo.instanceCount = count;

    this.pushUniform = { value: Array.from({ length: MAX_PUSH }, () => new THREE.Vector4(0, 0, 0.001, 0)) };
    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2() },
      uTile: { value: GRASS_TILE },
      uPush: this.pushUniform,
      // shared uniform objects (the spread keeps references), so fire updates reach the grass
      ...burn,
      uBase: { value: new THREE.Color(0.28, 0.22, 0.06) },
      uTip: { value: new THREE.Color(0.95, 0.72, 0.22) },
      uDesat: { value: 0 },
      uFogColor: { value: new THREE.Color(0.36, 0.24, 0.14) },
      uFogDensity: { value: 0.011 },
      ...terrain,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      defines: { PUSH_N: MAX_PUSH },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uCenter;
        uniform float uTile;
        uniform vec4 uPush[PUSH_N];
        attribute vec2 aPos;
        attribute vec4 aRand;
        varying float vY;
        varying float vBurnt;
        varying float vFlame;
        varying float vHeat;
        varying float vJit;
        varying float vTint;
        varying float vFogDepth;
        ${TERRAIN_GLSL}
        ${BURN_COMMON_GLSL}
        float hash12(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          // the tile of blades wraps around the player, so a small buffer covers the whole world
          vec2 rel = mod(aPos - uCenter + uTile * 0.5, uTile) - uTile * 0.5;
          vec2 wpos = uCenter + rel;
          float density = 1.0;
          // terrain: grass climbs gentle slopes, thins out on rock, high ground and water
          float gh = terrainH(wpos);
          float gs = terrainSlope(wpos);
          density *= 1.0 - smoothstep(0.5, 0.85, gs);
          density *= 1.0 - smoothstep(11.0, 19.0, gh) * 0.85;
          density *= step(-0.05, gh);
          density *= 0.5 + 0.7 * vn(wpos * 0.07);
          density *= step(max(abs(wpos.x), abs(wpos.y)), WORLD_HALF_F - 0.5);
          float edge = smoothstep(uTile * 0.5 - 7.0, uTile * 0.5 - 1.0, max(abs(rel.x), abs(rel.y)));
          if (hash12(aPos * 1.7) > density) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // fire: how far down this blade has burned (per-blade timing from its random phase)
          vec4 B = burnAt(wpos);
          float jit = aRand.w;
          float burnt = clamp(B.g * 1.3 - jit * 0.3, 0.0, 1.0);
          float h = aRand.y * 0.95 * (1.0 - edge) * (1.0 - burnt * 0.8);
          float cs = cos(aRand.x), sn = sin(aRand.x);
          float w = 0.085 * (1.0 - position.y * 0.15);
          vec3 wp = vec3(wpos.x + position.x * w * cs, gh + position.y * h, wpos.y + position.x * w * sn);
          float bend = position.y * position.y;

          // wind rolls across the field in gusts
          float gust = sin(uTime * 1.4 + wpos.x * 0.28 + wpos.y * 0.19 + aRand.w * 6.28) * 0.5
                     + sin(uTime * 0.6 + wpos.x * 0.09 - wpos.y * 0.07) * 0.5;
          wp.xz += vec2(gust * 0.55, gust * 0.25) * bend * h;

          // anything that moves through the grass parts it
          for (int i = 0; i < PUSH_N; i++) {
            vec4 q = uPush[i];
            vec2 d = wpos - q.xy;
            float dist = length(d);
            float f = smoothstep(q.z, 0.0, dist) * q.w;
            wp.xz += (d / (dist + 0.0001)) * f * bend * h * 1.5;
            wp.y -= f * bend * h * 0.6;
          }

          // burnt blades curl and droop downwind; blades in flame lean in the hot draught
          wp.xz += uWind * bend * h * (burnt * 0.35 + B.b * 0.25);
          wp.y -= bend * h * burnt * 0.25;

          vY = position.y;
          vBurnt = burnt;
          vFlame = B.b;
          vHeat = B.r;
          vJit = jit;
          vTint = aRand.z;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uBase, uTip, uFogColor;
        uniform float uDesat, uFogDensity, uFireTime, uFireGlow;
        varying float vY, vBurnt, vFlame, vHeat, vJit, vTint, vFogDepth;
        void main() {
          vec3 col = mix(uBase, uTip, smoothstep(0.0, 1.0, vY) * (0.7 + 0.3 * vTint));
          col *= 0.8 + 0.4 * vTint;
          float l = dot(col, vec3(0.3, 0.59, 0.11));
          col = mix(col, vec3(l), uDesat);
          // burning from the tip down: black above the burn line, a thin glowing band on it
          float charY = 1.0 - min(1.0, vBurnt * 1.6);
          float charred = smoothstep(charY - 0.06, charY + 0.04, vY);
          col = mix(col, vec3(0.02, 0.016, 0.013), max(charred, vBurnt * 0.6) * 0.95);
          float band = exp(-pow((vY - charY) / 0.09, 2.0)) * vFlame;
          col += vec3(1.8, 0.62, 0.12) * band * (0.7 + 0.3 * sin(uFireTime * 29.0 + vJit * 50.0)) * 0.75 * uFireGlow;
          // a few embers left on cooling stubble, pulsing out of step
          float emb = max(vHeat - vFlame, 0.0);
          col += vec3(1.1, 0.25, 0.04) * emb * emb * step(0.82, vJit) * (0.5 + 0.5 * sin(uFireTime * (3.0 + vJit * 4.0) + vJit * 30.0)) * uFireGlow * 0.6;
          float f = 1.0 - exp(-pow(uFogDensity * vFogDepth, 2.0));
          gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Centre the following patch of blades on a point. */
  setCenter(x: number, z: number): void {
    (this.uniforms.uCenter.value as THREE.Vector2).set(x, z);
  }

  setColors(base: THREE.Color, tip: THREE.Color, fog: THREE.Color, fogDensity: number, desat: number): void {
    (this.uniforms.uBase.value as THREE.Color).copy(base);
    (this.uniforms.uTip.value as THREE.Color).copy(tip);
    (this.uniforms.uFogColor.value as THREE.Color).copy(fog);
    this.uniforms.uFogDensity.value = fogDensity;
    this.uniforms.uDesat.value = desat;
  }

  /** Keep a fraction of the blades (the rest are uniformly spread, so any prefix is a fair sample). */
  setDensity(f: number): void {
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(1, Math.floor(this.total * f));
  }

  /** Multiplies the heat of every `addBurn` (1 normally; a daily modifier raises it, or 0 for no fire). */
  heatScale = 1;

  /** Scorch or set fire to the grass (see `core/fire`): heat below 0.7 scorches, above lights flames. */
  addBurn(x: number, z: number, r: number, heat = 1): void {
    const h = heat * this.heatScale;
    if (h > 0) this.ignite(x, z, r, h);
  }

  /** Put every fire out and regrow all grass. */
  reset(): void {
    this.resetFire();
  }

  update(_dt: number, time: number, pushers: readonly Pusher[]): void {
    this.uniforms.uTime.value = time;
    for (let i = 0; i < MAX_PUSH; i++) {
      const p = pushers[i];
      const v = this.pushUniform.value[i];
      if (p) v.set(p.x, p.z, p.r, p.s);
      else v.set(0, 0, 0.001, 0);
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
