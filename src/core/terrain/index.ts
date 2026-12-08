import { Heightfield } from './heightfield';

export type { Heightfield, Summit, TerrainPatch, TrailPath } from './heightfield';
export { lineOfSight, rayTerrain } from './sight';

let terrain: Heightfield | null = null;

/** Installs the baked heightfield that every system reads. Call once when the map is built. */
export function setTerrain(hf: Heightfield): void {
  terrain = hf;
}

/** A flat world, used until a map installs its own heightfield (and in tests). */
function flat(): Heightfield {
  return new Heightfield(new Float32Array(4), 2, 1, 0.5, [], [], []);
}

export function getTerrain(): Heightfield {
  terrain ??= flat();
  return terrain;
}

/** Ground height at a world point. */
export function groundY(x: number, z: number): number {
  return getTerrain().heightAt(x, z);
}
