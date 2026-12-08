import type { Rng } from './rng';

/** Loot has three kinds of salvage, a fixed value each. */
export type SalvageKind = 'scrap' | 'core' | 'relic';

export const SALVAGE_VALUE: Record<SalvageKind, number> = { scrap: 4, core: 20, relic: 100 };
export const SALVAGE_NAME: Record<SalvageKind, string> = { scrap: 'Scrap', core: 'Signal core', relic: 'Relic' };

export interface Carried {
  scrap: number;
  core: number;
  relic: number;
}

export const emptyCarried = (): Carried => ({ scrap: 0, core: 0, relic: 0 });

export function carriedValue(c: Carried): number {
  return c.scrap * SALVAGE_VALUE.scrap + c.core * SALVAGE_VALUE.core + c.relic * SALVAGE_VALUE.relic;
}

/** Keeps `fraction` of each stack, rounding down. Used for insurance on death. */
export function keepFraction(c: Carried, fraction: number): Carried {
  const f = Math.max(0, Math.min(1, fraction));
  return { scrap: Math.floor(c.scrap * f), core: Math.floor(c.core * f), relic: Math.floor(c.relic * f) };
}

export type DropKind = SalvageKind | 'ammo' | 'frag' | 'spike' | 'health';

export interface Drop {
  kind: DropKind;
  amount: number;
}

export type CrateTier = 1 | 2 | 3;

/** What a crate holds. Tier 1 is street junk, tier 2 is a stash, tier 3 is the vault. */
export function rollCrate(tier: CrateTier, rng: Rng): Drop[] {
  const out: Drop[] = [];
  if (tier === 1) {
    out.push({ kind: 'scrap', amount: 2 + Math.floor(rng.next() * 3) });
    if (rng.chance(0.35)) out.push({ kind: 'ammo', amount: 1 });
    if (rng.chance(0.12)) out.push({ kind: 'core', amount: 1 });
    if (rng.chance(0.1)) out.push({ kind: 'spike', amount: 1 });
  } else if (tier === 2) {
    out.push({ kind: 'scrap', amount: 3 + Math.floor(rng.next() * 3) });
    out.push({ kind: 'core', amount: 1 + (rng.chance(0.4) ? 1 : 0) });
    if (rng.chance(0.5)) out.push({ kind: 'ammo', amount: 1 });
    if (rng.chance(0.3)) out.push({ kind: 'frag', amount: 1 });
    if (rng.chance(0.2)) out.push({ kind: 'spike', amount: 1 });
    if (rng.chance(0.08)) out.push({ kind: 'relic', amount: 1 });
  } else {
    out.push({ kind: 'relic', amount: 2 + (rng.chance(0.5) ? 1 : 0) });
    out.push({ kind: 'core', amount: 3 });
    out.push({ kind: 'ammo', amount: 2 });
    out.push({ kind: 'spike', amount: 1 });
  }
  return out;
}

/** What a dead enemy leaves behind. */
export function rollEnemyDrop(type: 'husk' | 'drone' | 'howler', rng: Rng): Drop[] {
  const out: Drop[] = [];
  if (type === 'husk') {
    if (rng.chance(0.3)) out.push({ kind: 'scrap', amount: 1 });
    if (rng.chance(0.07)) out.push({ kind: 'ammo', amount: 1 });
    if (rng.chance(0.12)) out.push({ kind: 'health', amount: 1 });
  } else if (type === 'drone') {
    out.push({ kind: 'scrap', amount: 2 });
    if (rng.chance(0.25)) out.push({ kind: 'core', amount: 1 });
    if (rng.chance(0.15)) out.push({ kind: 'ammo', amount: 1 });
  } else {
    out.push({ kind: 'core', amount: 2 });
    out.push({ kind: 'ammo', amount: 2 });
    if (rng.chance(0.4)) out.push({ kind: 'relic', amount: 1 });
  }
  return out;
}
