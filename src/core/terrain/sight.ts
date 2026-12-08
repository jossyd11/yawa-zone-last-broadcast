import type { Heightfield } from './heightfield';

/** Clearance (m) a sight line needs above the ground, so grazing a ridge still blocks. */
const CLEARANCE = 0.1;

/**
 * True if the straight line from A to B stays above the terrain (requirement C3). Marches in
 * half-cell steps; heights are absolute world heights.
 */
export function lineOfSight(hf: Heightfield, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  // both ends on flat ground far from any feature: nothing can be in the way
  if (!hf.inPatch(ax, az) && !hf.inPatch(bx, bz) && !segmentTouchesPatch(hf, ax, az, bx, bz)) return true;
  const steps = Math.max(1, Math.ceil(len / (hf.cell * 0.5)));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (hf.heightAt(x, z) > ay + (by - ay) * t + CLEARANCE) return false;
  }
  return true;
}

function segmentTouchesPatch(hf: Heightfield, ax: number, az: number, bx: number, bz: number): boolean {
  for (const p of hf.patches) {
    if (Math.max(ax, bx) < p.x0 || Math.min(ax, bx) > p.x1 || Math.max(az, bz) < p.z0 || Math.min(az, bz) > p.z1) continue;
    return true;
  }
  return false;
}

/**
 * Distance along a 3D ray to where it first meets the terrain, or null within `maxT`. Marches in
 * half-cell steps, then refines the crossing by bisection, so a cursor ray lands precisely on a
 * slope (requirement C1). `d` need not be normalised; `t` is in units of `d`.
 */
export function rayTerrain(
  hf: Heightfield,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxT: number,
): number | null {
  const dl = Math.hypot(dx, dy, dz) || 1;
  const step = (hf.cell * 0.5) / dl;
  let prevT = 0;
  if (oy < hf.heightAt(ox, oz)) return 0;
  for (let t = step; t <= maxT; t += step) {
    const above = oy + dy * t - hf.heightAt(ox + dx * t, oz + dz * t);
    if (above <= 0) {
      let lo = prevT;
      let hi = t;
      for (let k = 0; k < 8; k++) {
        const mid = (lo + hi) / 2;
        if (oy + dy * mid - hf.heightAt(ox + dx * mid, oz + dz * mid) > 0) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    }
    prevT = t;
  }
  return null;
}
