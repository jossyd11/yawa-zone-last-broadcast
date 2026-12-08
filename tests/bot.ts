import { NO_INPUT, RaidSim, type SimConfig, type SimInput } from '../src/core/sim';
import { pointBlocked } from '../src/core/map';
import { statsFor } from '../src/core/upgrades';
import type { FrequencyId } from '../src/core/frequencies';
import type { GunId } from '../src/core/weapons';

export function config(seed: number, frequencies: FrequencyId[], upgrades: Parameters<typeof statsFor>[0] = {}, loadout: GunId[] = []): SimConfig {
  return { seed, frequencies, stats: statsFor(upgrades), loadout, maxEnemies: 40 };
}

function steer(x: number, z: number, want: number): number {
  for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) {
    const a = want + off;
    if (!pointBlocked(x + Math.cos(a) * 2.2, z + Math.sin(a) * 2.2, 0.5)) return a;
  }
  return want;
}

/** A simple player: loots nearby crates, shoots what is close, heads for the rift once it opens. */
export function botInput(sim: RaidSim, mode: 'extract' | 'idle' | 'loot'): SimInput {
  const p = sim.player;
  const inp: SimInput = { ...NO_INPUT, aimX: p.x + Math.cos(p.aim) * 10, aimZ: p.z + Math.sin(p.aim) * 10 };
  if (mode === 'idle') return inp;

  let target: { x: number; z: number; d: number } | null = null;
  for (const e of sim.enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d < 24 && (!target || d < target.d)) target = { x: e.x, z: e.z, d };
  }
  if (target) { inp.aimX = target.x; inp.aimZ = target.z; inp.fire = true; inp.firePressed = sim.t % 0.25 < 1 / 60; }
  if (p.hp < p.maxHp * 0.5) inp.spike = true;
  if ((p.mags[p.slots[p.slot]] ?? 1) === 0 || (!target && sim.t % 5 < 0.05)) inp.reload = true;
  if (target && target.d < 4) inp.frag = true;

  let dest: { x: number; z: number } | null = null;
  const rift = sim.riftState === 'open';
  if (mode === 'extract' && rift) dest = sim.site;
  else if (mode === 'extract' && sim.t > 120) dest = { x: p.x * 0.5 + sim.site.x * 0.5, z: p.z * 0.5 + sim.site.z * 0.5 };
  else {
    let best: { x: number; z: number; d: number } | null = null;
    for (const c of sim.crates) {
      if (c.opened || c.vault || sim.crateFlooded(c)) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (!best || d < best.d) best = { x: c.x, z: c.z, d };
    }
    if (best) dest = best;
  }
  if (target && target.d < 7 && !(rift && Math.hypot(sim.site.x - p.x, sim.site.z - p.z) < 6)) {
    // kite: back away from the nearest enemy while shooting it
    const a = steer(p.x, p.z, Math.atan2(p.z - target.z, p.x - target.x));
    inp.moveX = Math.cos(a);
    inp.moveZ = Math.sin(a);
    inp.sprint = true;
    return inp;
  }
  if (dest) {
    const d = Math.hypot(dest.x - p.x, dest.z - p.z);
    if (rift && d < 1.2) return inp;
    if (!rift && d < 2) { inp.interact = true; return inp; }
    const a = steer(p.x, p.z, Math.atan2(dest.z - p.z, dest.x - p.x));
    inp.moveX = Math.cos(a);
    inp.moveZ = Math.sin(a);
    inp.sprint = rift;
  }
  return inp;
}

export function play(sim: RaidSim, mode: 'extract' | 'idle' | 'loot', maxSeconds = 400): void {
  const dt = 1 / 60;
  for (let i = 0; i < maxSeconds * 60 && !sim.ended; i++) {
    sim.step(dt, botInput(sim, mode));
    sim.drainEvents();
  }
}
