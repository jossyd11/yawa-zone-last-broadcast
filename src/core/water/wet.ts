import { smoothstep } from '../math';

/** What the wet-rock bake needs to know about the water. */
export interface WetSources {
  /** The lip: where the stream spills over (world), and the unit direction the water leaves in (xz). */
  lip: { x: number; y: number; z: number };
  dir: { x: number; z: number };
  /** Falls width at the lip and at the bottom (metres). */
  widthTop: number;
  widthBottom: number;
  /** Pool centre, radius and surface height. */
  pool: { x: number; z: number; r: number; y: number };
  /** Stream centreline (dense polyline) and half-width. */
  stream: readonly { x: number; z: number }[];
  streamHalf: number;
}

/**
 * How wet the rock at (x, y, z) is, 0..1: soaked on the face behind and beside the falls
 * (spray reaches wider low down), on the pool's rim and splash zone, and along the stream banks.
 * `jitter` (0..1 noise from the caller) breaks the edges up.
 */
export function wetAt(s: WetSources, x: number, y: number, z: number, jitter = 0.5): number {
  // the face: measure across the falls (side) and out from the cliff (along dir)
  const rx = x - s.lip.x;
  const rz = z - s.lip.z;
  const along = rx * s.dir.x + rz * s.dir.z;
  const side = Math.abs(rx * s.dir.z - rz * s.dir.x);
  const below = s.lip.y - y;
  const k = smoothstep(0, s.lip.y - s.pool.y, below);
  const halfW = (s.widthTop + (s.widthBottom - s.widthTop) * k) * 0.5;
  const reach = halfW + 1.2 + 2.8 * k + (jitter - 0.5) * 1.6;
  const face = (1 - smoothstep(halfW * 0.6, reach, side))
    * (1 - smoothstep(1.5, 4.5, Math.abs(along - 0.3)))
    * smoothstep(-0.6, 0.4, below);

  // the pool: the rim is soaked, the splash zone above it damp
  const dp = Math.hypot(x - s.pool.x, z - s.pool.z);
  const rim = (1 - smoothstep(s.pool.r - 0.4, s.pool.r + 2.2 + jitter * 1.4, dp)) * (1 - smoothstep(0.6, 2.4, y - s.pool.y));

  // stream banks
  let ds = Infinity;
  for (let i = 0; i < s.stream.length - 1; i++) ds = Math.min(ds, segDist(x, z, s.stream[i], s.stream[i + 1]));
  const bank = 1 - smoothstep(s.streamHalf - 0.2, s.streamHalf + 0.8 + jitter * 0.8, ds);

  return Math.min(1, Math.max(face, rim, bank * 0.8));
}

function segDist(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const vx = b.x - a.x, vz = b.z - a.z;
  const l2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / l2));
  return Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
}
