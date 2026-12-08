import { smoothstep, clamp } from '../math';
import type { Heightfield } from '../terrain';
import { FIRE } from './fireConfig';

/** The static ground the fire simulation runs on: how much fuel each cell holds, and its height. */
export interface FireGround {
  /** Cells per side. */
  size: number;
  /** World half-extent covered by the grid (metres). */
  half: number;
  /** 0..1 fuel when fully grown. 0 on water, rock, roads and steep faces. */
  baseFuel: Float32Array;
  /** Ground height at each cell centre (metres), for uphill spread. */
  height: Float32Array;
}

/** Fuel at one world point. The map can replace this with its own rules via `setFuelFunction`. */
export type FuelFn = (hf: Heightfield, x: number, z: number) => number;

/** Default rules: grass everywhere except water, steep ground and the world edge. */
export function defaultFuel(hf: Heightfield, x: number, z: number): number {
  if (Math.abs(x) > FIRE.half - 0.5 || Math.abs(z) > FIRE.half - 0.5) return 0;
  if (hf.heightAt(x, z) < -0.05) return 0;
  return clamp(1 - smoothstep(0.5, 0.85, hf.slopeAt(x, z)), 0, 1);
}

let fuelFn: FuelFn = defaultFuel;

export function setFuelFunction(fn: FuelFn): void {
  fuelFn = fn;
}

export function fuelAt(hf: Heightfield, x: number, z: number): number {
  return fuelFn(hf, x, z);
}

/** Bakes the fuel and height grids once, at load. */
export function bakeFireGround(hf: Heightfield, size: number = FIRE.size, half: number = FIRE.half): FireGround {
  const n = size * size;
  const baseFuel = new Float32Array(n);
  const height = new Float32Array(n);
  const cell = (half * 2) / size;
  for (let j = 0; j < size; j++) {
    const z = -half + (j + 0.5) * cell;
    for (let i = 0; i < size; i++) {
      const x = -half + (i + 0.5) * cell;
      const k = j * size + i;
      height[k] = hf.heightAt(x, z);
      baseFuel[k] = fuelAt(hf, x, z);
    }
  }
  return { size, half, baseFuel, height };
}
