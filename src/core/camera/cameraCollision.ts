/**
 * Camera obstruction (pure, no Three.js). The lens hangs on a boom from the player's chest. When
 * something big stands between them (a building, a landmark, a cliff or a hillside):
 *  - the boom cranes up a little at a time until the view clears, so a wall behind the player lifts
 *    the shot over it instead of putting the lens inside it;
 *  - what cannot be cleared by craning is handled by shortening the boom to just in front of the
 *    blocker. Shortening is immediate (the lens is never inside anything); lengthening and
 *    lowering again ease out slowly, so the shot does not pump at a building's edge.
 * It never changes the camera's yaw, so the player's controls (which follow the yaw) never turn
 * under them. Small things (trees, lamps, rocks) are ignored: they are too small to hide the player.
 * Tested in tests/cameraCollision.test.ts.
 */

/** What the boom can see of the world. */
export interface CameraWorld {
  /**
   * Horizontal distance along a ray to the first big blocker, or null. The ray leaves
   * (ox, oy, oz) along the unit horizontal (dx, dz) and rises `slope` m per m, for `maxLen` m.
   */
  prop(ox: number, oy: number, oz: number, dx: number, dz: number, slope: number, maxLen: number): number | null;
  /** Ground height. */
  ground(x: number, z: number): number;
}

export const CAMERA_COLLISION = {
  /** Stop this far short of a blocker (m). */
  margin: 0.5,
  /** Keep the lens this far above the ground under it (m). */
  groundClear: 0.9,
  /** The side probes look this far either side of the lens (m), so an edge is seen early. */
  probe: 0.8,
  /** Extra elevation tried, in order, when the line is blocked (rad). */
  craneSteps: [0, 0.14, 0.28, 0.42, 0.58, 0.76, 0.96, 1.16] as readonly number[],
  /** Never steeper than this (rad, about 80 degrees). */
  maxElevation: 1.4,
  /** A crane is good enough once this share of the boom is clear. */
  goodShare: 0.85,
  /** Rates (1/s) for easing: craning up, settling down, and lengthening the boom again. */
  craneUpRate: 6,
  craneDownRate: 1.4,
  releaseRate: 2.2,
  /** Terrain test step along the boom (m). */
  terrainStep: 0.6,
  /** Bigger than every tree and prop circle, smaller than every landmark (m). */
  minBlockerRadius: 2.8,
} as const;

const C = CAMERA_COLLISION;
const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/**
 * How far (m) the boom from F along the unit direction u can reach, up to `len`, before it meets
 * a big blocker or comes too close to the ground (three rays: centre and both sides).
 */
export function clearDistance(w: CameraWorld, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number, len: number): number {
  if (!(len > 0)) return 0;
  const hl = Math.hypot(ux, uz);
  // side offset: horizontal, perpendicular to the boom (none when it points straight up)
  const px = hl > 1e-4 ? -uz / hl : 0;
  const pz = hl > 1e-4 ? ux / hl : 0;
  let best = len;
  for (let s = -1; s <= 1; s++) {
    // the side rays aim at points either side of the lens, all leave from the chest
    const tx = fx + ux * len + px * C.probe * s;
    const ty = fy + uy * len;
    const tz = fz + uz * len + pz * C.probe * s;
    const dx = tx - fx;
    const dy = ty - fy;
    const dz = tz - fz;
    const l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) continue;
    const reach = rayClear(w, fx, fy, fz, dx / l, dy / l, dz / l, Math.min(l, best + C.margin));
    // a side ray only matters for the part of the boom it shares with the centre
    const along = s === 0 ? reach : reach * (len / l);
    if (along < best) best = along;
  }
  return Math.max(0, best);
}

/** Distance along one unit 3D ray to the first big blocker or the ground (less the margin). */
function rayClear(w: CameraWorld, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number): number {
  let hit = len + C.margin;
  const hl = Math.hypot(dx, dz);
  if (hl > 1e-4) {
    const h = w.prop(ox, oy, oz, dx / hl, dz / hl, dy / hl, len * hl);
    if (h !== null) hit = Math.min(hit, h / hl);
  }
  // the ground: the ray must stay `groundClear` above it (the player's own feet are below the chest)
  const steps = Math.ceil(Math.min(hit, len) / C.terrainStep);
  for (let i = 1; i <= steps; i++) {
    const t = Math.min(hit, (i / steps) * Math.min(hit, len));
    const x = ox + dx * t;
    const z = oz + dz * t;
    if (oy + dy * t < w.ground(x, z) + C.groundClear) { hit = Math.min(hit, Math.max(0, t - C.terrainStep * 0.5)); break; }
  }
  return Math.min(len, Math.max(0, hit - C.margin));
}

export interface BoomPose {
  /** Elevation added to the asked-for one (rad), and the boom length used (m). */
  crane: number;
  dist: number;
  /** Lens position. */
  x: number;
  y: number;
  z: number;
  /** True when something big was in the way this frame. */
  blocked: boolean;
}

/**
 * The boom between the player's chest and the lens. `update` takes the chest (F) and where the lens
 * would like to be (L), and writes where it can be into `pose`.
 */
export class CameraBoom {
  readonly pose: BoomPose = { crane: 0, dist: 0, x: 0, y: 0, z: 0, blocked: false };
  private crane = 0;
  /** Boom length as a share of the asked-for length (0..1). */
  private share = 1;

  reset(): void {
    this.crane = 0;
    this.share = 1;
  }

  update(w: CameraWorld, fx: number, fy: number, fz: number, lx: number, ly: number, lz: number, dt: number): BoomPose {
    const out = this.pose;
    const vx = lx - fx;
    const vy = ly - fy;
    const vz = lz - fz;
    const len = Math.hypot(vx, vy, vz);
    const hl = Math.hypot(vx, vz);
    if (!(len > 1e-3) || !Number.isFinite(len)) {
      out.x = lx; out.y = ly; out.z = lz; out.crane = 0; out.dist = len || 0; out.blocked = false;
      return out;
    }
    const hx = hl > 1e-4 ? vx / hl : 0;
    const hz = hl > 1e-4 ? vz / hl : 1;
    const elev = Math.atan2(vy, hl);
    // the lowest crane that clears most of the boom (or, failing that, the one that clears most)
    let want = 0;
    let wantClear = -1;
    let blocked = false;
    for (const step of C.craneSteps) {
      const e = Math.min(C.maxElevation, elev + step);
      if (step > 0 && e <= elev) break;
      const c = clearDistance(w, fx, fy, fz, hx * Math.cos(e), Math.sin(e), hz * Math.cos(e), len);
      if (step === 0 && c < len - 1e-3) blocked = true;
      if (c > wantClear + 0.25) { want = e - elev; wantClear = c; }
      if (c >= len * C.goodShare) break;
    }
    const sdt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.crane += (want - this.crane) * damp(want > this.crane ? C.craneUpRate : C.craneDownRate, sdt);
    // the boom along the eased elevation: at most what is clear there, right now
    const e = Math.min(C.maxElevation, elev + this.crane);
    const ux = hx * Math.cos(e);
    const uy = Math.sin(e);
    const uz = hz * Math.cos(e);
    const clear = clearDistance(w, fx, fy, fz, ux, uy, uz, len);
    const target = clear / len;
    this.share = target < this.share ? target : this.share + (target - this.share) * damp(C.releaseRate, sdt);
    const dist = len * Math.min(this.share, target);
    out.x = fx + ux * dist;
    out.y = fy + uy * dist;
    out.z = fz + uz * dist;
    out.crane = this.crane;
    out.dist = dist;
    out.blocked = blocked;
    return out;
  }
}
