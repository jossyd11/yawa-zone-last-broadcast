import type { Vec2 } from '../math';

/** Axis-aligned area of the world where a terrain feature can be non-zero. */
export interface TerrainPatch {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Summit {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Height of the summit platform. */
  y: number;
  /** Platform radius. */
  r: number;
  snowLine: number | null;
}

export interface TrailPath {
  id: string;
  points: (Vec2 & { y: number })[];
}

/**
 * A baked grid of ground heights over the whole world (see design.md section 1). Read-only after
 * it is built. Cells outside every feature are exactly 0, so the flat world is unchanged (G3).
 */
export class Heightfield {
  /** Cells per side. */
  readonly n: number;

  constructor(
    readonly data: Float32Array,
    n: number,
    readonly cell: number,
    readonly half: number,
    readonly patches: readonly TerrainPatch[],
    readonly summits: readonly Summit[],
    readonly trails: readonly TrailPath[],
    /** 0..1 per cell: how much of the cell is trail bench (1 on the path, fading at the shoulder). */
    readonly trailMask: Float32Array = new Float32Array(data.length),
  ) {
    this.n = n;
  }

  /** Raw grid value at integer cell (i, j), clamped to the grid. */
  at(i: number, j: number): number {
    const n = this.n;
    const ci = i < 0 ? 0 : i >= n ? n - 1 : i;
    const cj = j < 0 ? 0 : j >= n ? n - 1 : j;
    return this.data[cj * n + ci];
  }

  /** Bilinear trail mask at a world point. */
  trailAt(x: number, z: number): number {
    const gx = (x + this.half) / this.cell;
    const gz = (z + this.half) / this.cell;
    if (!(gx >= 0 && gz >= 0 && gx <= this.n - 1 && gz <= this.n - 1)) return 0;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const m = this.trailMask;
    const n = this.n;
    const a = m[j * n + i];
    const b = m[j * n + Math.min(n - 1, i + 1)];
    const c = m[Math.min(n - 1, j + 1) * n + i];
    const d = m[Math.min(n - 1, j + 1) * n + Math.min(n - 1, i + 1)];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  /** World x or z of grid index i or j. */
  coord(i: number): number {
    return -this.half + i * this.cell;
  }

  /** Bilinear ground height at a world point. Outside the world it is 0. */
  heightAt(x: number, z: number): number {
    const gx = (x + this.half) / this.cell;
    const gz = (z + this.half) / this.cell;
    if (!(gx >= 0 && gz >= 0 && gx <= this.n - 1 && gz <= this.n - 1)) return 0;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const a = this.at(i, j);
    const b = this.at(i + 1, j);
    const c = this.at(i, j + 1);
    const d = this.at(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  /** Ground gradient (dh/dx, dh/dz) by central differences over one cell. */
  gradientAt(x: number, z: number): Vec2 {
    const e = this.cell * 0.5;
    return {
      x: (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e),
      z: (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e),
    };
  }

  /** Steepness as rise over run (0 on flat ground). */
  slopeAt(x: number, z: number): number {
    const g = this.gradientAt(x, z);
    return Math.hypot(g.x, g.z);
  }

  /** Unit surface normal as [x, y, z]. */
  normalAt(x: number, z: number): [number, number, number] {
    const g = this.gradientAt(x, z);
    const l = Math.hypot(g.x, 1, g.z);
    return [-g.x / l, 1 / l, -g.z / l];
  }

  /** True if the point lies inside any feature patch (the ground there may be raised). */
  inPatch(x: number, z: number, margin = 0): boolean {
    for (const p of this.patches) {
      if (x >= p.x0 - margin && x <= p.x1 + margin && z >= p.z0 - margin && z <= p.z1 + margin) return true;
    }
    return false;
  }

  /** True if the ground at the point is raised or dug (any feature shapes it here). */
  shaped(x: number, z: number, eps = 0.05): boolean {
    if (!this.inPatch(x, z, 1)) return false;
    return Math.abs(this.heightAt(x, z)) > eps || this.slopeAt(x, z) > 0.05;
  }
}
