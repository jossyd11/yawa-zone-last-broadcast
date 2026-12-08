import * as THREE from 'three';
import { FireField, bakeFireGround, type FireWeather } from '../../core/fire';
import type { Heightfield } from '../../core/terrain';
import { BurnMap } from './burnMap';
import { createBurnUniforms, type BurnUniforms } from './burnGlsl';
import { FireParticles, type FireParticleCaps } from './fireParticles';
import { HeatHaze } from './heatHaze';

export type { FireParticleCaps } from './fireParticles';
export { MAX_HAZE, type HazeTarget } from './heatHaze';
export { BURN_GROUND_GLSL, BURN_COMMON_GLSL, type BurnUniforms } from './burnGlsl';

/** Weather and lighting the fire reads each frame (a subset of the stage's `Env`). */
export interface FireEnv extends FireWeather {
  night: number;
  reducedMotion?: boolean;
  reducedFlash?: boolean;
}

/**
 * The grass fire: the pure simulation (`core/fire`), its burn-map texture and the pooled flames,
 * sparks and smoke. The grass, ground and terrain materials read `uniforms`.
 */
export class FireSystem {
  readonly field: FireField;
  readonly uniforms: BurnUniforms;
  readonly particles: FireParticles;
  /** Heat-haze columns for the post pass (no draw calls of its own). */
  readonly haze: HeatHaze;
  private readonly map: BurnMap;
  private clock = 0;

  constructor(hf: Heightfield, seed = 2026) {
    this.field = new FireField(bakeFireGround(hf), seed);
    this.map = new BurnMap(this.field.size);
    this.uniforms = createBurnUniforms(this.map.texture);
    this.particles = new FireParticles({ ...this.uniforms, uNight: { value: 0 } });
    this.haze = new HeatHaze(this.field.half);
  }

  /** Same contract as the old `Grass.addBurn`: scorch below heat 0.7, fire above. */
  ignite(x: number, z: number, r: number, heat = 1): void {
    this.field.ignite(x, z, r, heat);
  }

  setCaps(c: FireParticleCaps): void {
    this.particles.setCaps(c);
  }

  update(dt: number, env: FireEnv): void {
    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.field.step(d, env);
    this.map.sync(this.field);
    // reduced motion slows the flicker; reduced flash dims the emissive
    this.clock += d * (env.reducedMotion ? 0.35 : 1);
    this.uniforms.uFireTime.value = this.clock;
    this.uniforms.uFireGlow.value = env.reducedFlash ? 0.6 : 1;
    const pu = (this.particles.mesh.material as THREE.ShaderMaterial).uniforms;
    pu.uNight.value = env.night;
    this.particles.update(d, this.field);
    this.haze.update(d, this.field, env.reducedMotion);
  }

  reset(): void {
    this.field.reset();
    this.map.sync(this.field);
    this.particles.clear();
    this.haze.reset();
  }

  dispose(): void {
    this.map.dispose();
    this.particles.dispose();
  }
}
