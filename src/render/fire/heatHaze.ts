import * as THREE from 'three';
import { HazeFinder, type HazeFieldView, type HazeSource } from '../../core/fire/fireHaze';
import { groundY } from '../../core/terrain';

export const MAX_HAZE = 4;

/** Where the haze pass takes its columns (implemented by `HauntPass`). */
export interface HazeTarget {
  setHaze(i: number, baseU: number, baseV: number, topU: number, topV: number, halfWidth: number, strength: number): void;
  setHazeTime(t: number): void;
}

interface Slot { x: number; z: number; r: number; s: number; target: number; claimed: boolean; src: number }

/** Column height above the ground for a fire of radius r (metres). */
const columnHeight = (r: number): number => 1.8 + r * 0.9;

/**
 * Heat haze above burning grass. The fire field is scanned at its own 15 Hz tick for its hottest
 * patches; each becomes a rising column of shimmer that fades in and out smoothly, follows its
 * fire as the front moves, and is projected to the screen for the post pass every frame.
 * Costs no draw calls: the distortion runs inside the existing `HauntPass`.
 */
export class HeatHaze {
  private readonly finder: HazeFinder;
  private readonly found: HazeSource[];
  private foundCount = 0;
  private readonly slots: Slot[];
  private seen = -1;
  private clock = 0;
  private amount = 1;
  private readonly v = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  constructor(half: number) {
    this.finder = new HazeFinder(half, MAX_HAZE * 2);
    this.found = Array.from({ length: MAX_HAZE * 2 }, () => ({ x: 0, z: 0, r: 0, strength: 0 }));
    this.slots = Array.from({ length: MAX_HAZE }, () => ({ x: 0, z: 0, r: 1, s: 0, target: 0, claimed: false, src: -1 }));
  }

  /** Strength of the strongest column right now (0 when nothing shimmers). */
  get peak(): number {
    let p = 0;
    for (const s of this.slots) p = Math.max(p, s.s);
    return p;
  }

  update(dt: number, f: HazeFieldView & { version: number }, reducedMotion = false): void {
    // reduced motion: slower and much gentler wobble
    this.clock += dt * (reducedMotion ? 0.35 : 1);
    this.amount = reducedMotion ? 0.35 : 1;
    if (f.version !== this.seen) {
      this.seen = f.version;
      this.foundCount = this.finder.find(f, this.found);
      this.assign();
    }
    const k = Math.min(1, dt * 3.5);
    const kp = Math.min(1, dt * 2.5);
    for (const s of this.slots) {
      s.s += (s.target - s.s) * k;
      if (s.s < 0.003 && s.target === 0) s.s = 0;
    }
    for (const s of this.slots) {
      if (s.src < 0) continue;
      const src = this.found[s.src];
      s.x += (src.x - s.x) * kp;
      s.z += (src.z - s.z) * kp;
      s.r += (src.r - s.r) * kp;
    }
  }

  /** Projects every live column to screen space and hands it to the post pass. */
  push(camera: THREE.Camera, target: HazeTarget, aspect: number): void {
    target.setHazeTime(this.clock);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0).setY(0);
    if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0);
    this.right.normalize();
    for (let i = 0; i < MAX_HAZE; i++) {
      const s = this.slots[i];
      if (s.s < 0.01) { target.setHaze(i, 0.5, 0.5, 0.5, 0.6, 0.01, 0); continue; }
      const gy = groundY(s.x, s.z);
      this.v.set(s.x, gy + 0.1, s.z).project(camera);
      if (this.v.z > 1 || this.v.z < -1) { target.setHaze(i, 0.5, 0.5, 0.5, 0.6, 0.01, 0); continue; }
      const bu = this.v.x * 0.5 + 0.5;
      const bv = this.v.y * 0.5 + 0.5;
      this.v.set(s.x + this.right.x * s.r, gy + 0.1, s.z + this.right.z * s.r).project(camera);
      const hw = Math.abs(this.v.x * 0.5 + 0.5 - bu);
      this.v.set(s.x, gy + columnHeight(s.r), s.z).project(camera);
      let tu = this.v.x * 0.5 + 0.5;
      let tv = this.v.y * 0.5 + 0.5;
      // seen from straight above the column collapses: keep it at least as tall as it is wide
      const ax = (tu - bu) * aspect, ay = tv - bv;
      const len = Math.hypot(ax, ay);
      const minLen = hw * aspect * 1.2;
      if (len < minLen) { tu = bu; tv = bv + minLen; }
      // off-screen columns cost nothing
      if (bu + hw < -0.1 || bu - hw > 1.1 || Math.max(bv, tv) < -0.1 || Math.min(bv, tv) > 1.1) {
        target.setHaze(i, 0.5, 0.5, 0.5, 0.6, 0.01, 0);
        continue;
      }
      target.setHaze(i, bu, bv, tu, tv, Math.max(hw, 0.002), s.s * this.amount);
    }
  }

  reset(): void {
    for (const s of this.slots) { s.s = 0; s.target = 0; s.claimed = false; s.src = -1; }
    this.foundCount = 0;
    this.seen = -1;
  }

  /** Matches new sources to existing columns so a moving front keeps its column instead of popping. */
  private assign(): void {
    for (const s of this.slots) { s.claimed = false; s.target = 0; s.src = -1; }
    const n = Math.min(this.foundCount, MAX_HAZE);
    for (let i = 0; i < n; i++) {
      const src = this.found[i];
      let best: Slot | null = null;
      let bestD = Infinity;
      for (const s of this.slots) {
        if (s.claimed || s.s <= 0) continue;
        const d = Math.hypot(s.x - src.x, s.z - src.z);
        if (d < Math.max(5, s.r + src.r) && d < bestD) { best = s; bestD = d; }
      }
      if (!best) {
        // a free column; if all are busy this fire waits until one has faded (no column slides across)
        for (const s of this.slots) if (!s.claimed && s.s <= 0.01) { best = s; break; }
        if (!best) continue;
        best.x = src.x; best.z = src.z; best.r = src.r;
      }
      best.claimed = true;
      best.target = src.strength;
      best.src = i;
    }
  }
}
