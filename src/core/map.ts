import { Rng } from './rng';
import { clamp, smoothstep, type Vec2 } from './math';
import { WORLD_HALF } from './worldConsts';
import type { CrateTier } from './loot';

/**
 * The one map: a ruined radio district, 192 m square. Built once from a fixed seed, so every
 * raid starts from the same streets. Pure data and maths (no three.js), shared by the sim and
 * the renderer.
 */

export interface Box {
  x: number;
  z: number;
  /** Half extents. */
  hw: number;
  hd: number;
  /** Height above the ground at its centre. */
  h: number;
  kind: 'building' | 'tower' | 'cover' | 'landmark';
  /** Which Meshy model stands here, for landmarks and the tower. */
  model?: string;
  /** Ground height the box stands on. */
  base: number;
}

export interface CrateSpawn {
  x: number;
  z: number;
  tier: CrateTier;
  vault?: boolean;
}

export interface RiftSite {
  id: 'water-tower' | 'rail-cut' | 'mast-yard';
  name: string;
  x: number;
  z: number;
  /** Plain-language hint read out by the broadcast. */
  bearing: string;
}

export const RIFT_RADIUS = 2.8;
export const START = { x: 0, z: 82 } as const;
export const TOWER = { x: 0, z: -4, hw: 5, hd: 5, h: 26 } as const;
export const VAULT_POS = { x: 0, z: 3.2 } as const;
export const PAD_HEIGHT = 3.6;

export const RIFT_SITES: readonly RiftSite[] = [
  { id: 'water-tower', name: 'the Water Tower', x: -72, z: -58, bearing: 'north-west, past the canal' },
  { id: 'rail-cut', name: 'the Rail Cut', x: 70, z: -52, bearing: 'north-east, beyond the rail yard' },
  { id: 'mast-yard', name: 'the Mast Yard', x: -6, z: -84, bearing: 'due north, behind the broadcast tower' },
];

const PADS: readonly Vec2[] = [START, ...RIFT_SITES];

/** Big set pieces that give each rift site a face. They block movement and bullets like buildings. */
export const LANDMARKS = [
  { id: 'watertower', x: -61, z: -54, hw: 3.2, hd: 3.2, h: 16 },
  { id: 'gantry', x: 58, z: -49, hw: 5.5, hd: 1.4, h: 10 },
] as const;

/** The canal's centre line. */
export const canalZ = (x: number): number => 16 + 9 * Math.sin(x * 0.045 + 0.6);

/** Ground height at a world point. */
export function heightAt(x: number, z: number): number {
  let h = 1.2 * Math.sin(x * 0.031 + 0.7) * Math.cos(z * 0.027) + 0.7 * Math.sin(x * 0.07 + z * 0.05);
  const c = (z - canalZ(x)) / 7.5;
  h -= 3.6 * Math.exp(-c * c);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    h += (PAD_HEIGHT - h) * (1 - smoothstep(9, 17, d));
  }
  return h;
}

export const inBounds = (x: number, z: number, margin = 1): boolean => Math.abs(x) <= WORLD_HALF - margin && Math.abs(z) <= WORLD_HALF - margin;

interface MapData {
  boxes: Box[];
  crates: CrateSpawn[];
}

function build(): MapData {
  const rng = new Rng(0x1a57ba5e);
  const boxes: Box[] = [];
  const crates: CrateSpawn[] = [];

  boxes.push({ x: TOWER.x, z: TOWER.z, hw: TOWER.hw, hd: TOWER.hd, h: TOWER.h, kind: 'tower', base: heightAt(TOWER.x, TOWER.z), model: 'tower' });
  for (const l of LANDMARKS) boxes.push({ x: l.x, z: l.z, hw: l.hw, hd: l.hd, h: l.h, kind: 'landmark', base: heightAt(l.x, l.z), model: l.id });

  const clear = (x: number, z: number, r: number): boolean => {
    for (const p of PADS) if (Math.hypot(x - p.x, z - p.z) < r + 10) return false;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < r + 12) return false;
    for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < r + 10) return false;
    return Math.abs(z - canalZ(x)) > r + 5;
  };

  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -3; gz <= 3; gz++) {
      const cx = gx * 26 + rng.range(-4, 4);
      const cz = gz * 26 + rng.range(-4, 4);
      const hw = rng.range(4, 7.5);
      const hd = rng.range(4, 7.5);
      if (!inBounds(cx, cz, hw + 4) || !clear(cx, cz, Math.max(hw, hd))) continue;
      if (rng.chance(0.12)) continue;
      boxes.push({ x: cx, z: cz, hw, hd, h: rng.range(4, 10), kind: 'building', base: heightAt(cx, cz) });
      // one or two crates beside a wall, 1.8 m off the face
      const n = rng.chance(0.55) ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const side = Math.floor(rng.next() * 4);
        const along = rng.range(-0.7, 0.7);
        let x = cx;
        let z = cz;
        if (side === 0) { x = cx + hw + 1.8; z = cz + along * hd; }
        else if (side === 1) { x = cx - hw - 1.8; z = cz + along * hd; }
        else if (side === 2) { z = cz + hd + 1.8; x = cx + along * hw; }
        else { z = cz - hd - 1.8; x = cx + along * hw; }
        if (!inBounds(x, z, 3)) continue;
        // richer stashes the further north (deeper) you go
        const tier: CrateTier = rng.chance(0.15 + Math.max(0, -z) / 300) ? 2 : 1;
        crates.push({ x, z, tier });
      }
    }
  }

  // loose cover: low walls and wrecks scattered between the blocks
  for (let i = 0; i < 40; i++) {
    const x = rng.range(-88, 88);
    const z = rng.range(-88, 88);
    const hw = rng.range(1, 2.4);
    const hd = rng.range(0.6, 1.4);
    if (!clear(x, z, 3)) continue;
    if (boxes.some((b) => Math.abs(x - b.x) < b.hw + hw + 2 && Math.abs(z - b.z) < b.hd + hd + 2)) continue;
    boxes.push({ x, z, hw, hd, h: 1.3, kind: 'cover', base: heightAt(x, z) });
  }

  // greedy stashes in the canal bed: tier 2, drowned by the flood
  for (let x = -76; x <= 76; x += 38) crates.push({ x, z: canalZ(x) + rng.range(-1.5, 1.5), tier: 2 });

  // scattered street crates
  for (let i = 0; i < 14; i++) {
    const x = rng.range(-85, 85);
    const z = rng.range(-80, 80);
    if (boxes.some((b) => Math.abs(x - b.x) < b.hw + 1.5 && Math.abs(z - b.z) < b.hd + 1.5)) continue;
    if (PADS.some((p) => Math.hypot(x - p.x, z - p.z) < 12)) continue;
    crates.push({ x, z, tier: 1 });
  }

  crates.push({ x: VAULT_POS.x, z: VAULT_POS.z, tier: 3, vault: true });
  return { boxes, crates: crates.filter((c) => c.vault || !boxes.some((b) => Math.abs(c.x - b.x) < b.hw + 0.8 && Math.abs(c.z - b.z) < b.hd + 0.8)) };
}

const DATA = build();
export const BOXES: readonly Box[] = DATA.boxes;
export const CRATES: readonly CrateSpawn[] = DATA.crates;

/** Pushes a circle out of every box it overlaps. Returns the corrected position. */
export function pushOut(x: number, z: number, r: number): { x: number; z: number; hit: boolean } {
  let hit = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of BOXES) {
      const dx = x - b.x;
      const dz = z - b.z;
      const px = b.hw + r - Math.abs(dx);
      const pz = b.hd + r - Math.abs(dz);
      if (px <= 0 || pz <= 0) continue;
      hit = true;
      if (px < pz) x += dx >= 0 ? px : -px;
      else z += dz >= 0 ? pz : -pz;
    }
  }
  x = clamp(x, -WORLD_HALF + r, WORLD_HALF - r);
  z = clamp(z, -WORLD_HALF + r, WORLD_HALF - r);
  return { x, z, hit };
}

/** True when a point lies inside a box taller than `minH` (bullets pass over low cover). */
export function pointBlocked(x: number, z: number, minH = 0): boolean {
  for (const b of BOXES) {
    if (b.h <= minH) continue;
    if (Math.abs(x - b.x) < b.hw && Math.abs(z - b.z) < b.hd) return true;
  }
  return false;
}

/** True when the segment crosses a box taller than `minH`. Samples every 0.75 m. */
export function segmentBlocked(ax: number, az: number, bx: number, bz: number, minH = 0): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(len / 0.75));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (pointBlocked(ax + (bx - ax) * t, az + (bz - az) * t, minH)) return true;
  }
  return false;
}

/** A free spot at a distance band from a point, or null after a few tries. */
export function freeSpotAround(cx: number, cz: number, rMin: number, rMax: number, rng: Rng, margin = 2): Vec2 | null {
  for (let i = 0; i < 24; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(rMin, rMax);
    const x = cx + Math.cos(a) * d;
    const z = cz + Math.sin(a) * d;
    if (!inBounds(x, z, margin)) continue;
    if (pointBlocked(x, z, 0) || BOXES.some((b) => Math.abs(x - b.x) < b.hw + 1 && Math.abs(z - b.z) < b.hd + 1)) continue;
    return { x, z };
  }
  return null;
}
