/** Frequencies: rule modifiers the player tunes before a raid. */

export type FrequencyId = 'fire' | 'flood' | 'storm';

export interface FrequencyDef {
  id: FrequencyId;
  name: string;
  tagline: string;
  /** Extra loot value, as a fraction (0.25 = +25%). */
  lootBonus: number;
  rules: string[];
}

export const FREQUENCIES: Record<FrequencyId, FrequencyDef> = {
  fire: {
    id: 'fire', name: 'Ember 91.3', tagline: 'The ground burns.', lootBonus: 0.25,
    rules: ['Ember volleys land every 45 s, each telegraphed 1.8 s.', 'Fire burns anything standing in it, you included.', 'Husks are flammable. Flares and frags light them.'],
  },
  flood: {
    id: 'flood', name: 'Tide 104.7', tagline: 'The district drowns.', lootBonus: 0.25,
    rules: ['Water rises from the low ground all raid.', 'Deep water slows you and drowns you past 1.6 m.', 'Flooded crates cannot be searched. High ground stays dry.'],
  },
  storm: {
    id: 'storm', name: 'Surge 88.1', tagline: 'The sky reaches down.', lootBonus: 0.25,
    rules: ['Lightning strikes land near you, telegraphed 1.4 s.', 'A surge every 75 s calls strikes in volleys and stuns drones.', 'The broadcast warns 10 s before each surge.'],
  },
};

export const FREQUENCY_IDS = Object.keys(FREQUENCIES) as FrequencyId[];

export interface ComboDef {
  ids: [FrequencyId, FrequencyId];
  name: string;
  rule: string;
}

export const COMBOS: ComboDef[] = [
  { ids: ['fire', 'storm'], name: 'Firestorm', rule: 'Every lightning strike also sets the ground alight.' },
  { ids: ['flood', 'storm'], name: 'Conductive', rule: 'Lightning arcs through water: anyone wading within 8 m takes damage.' },
  { ids: ['fire', 'flood'], name: 'Steam Vents', rule: 'Fires cannot burn on flooded ground. Scalding vents burst from the water instead.' },
];

/** Bonus applied on top of the product when two frequencies are active. */
export const COMBO_BONUS = 0.1;

export function hasFreq(active: readonly FrequencyId[], id: FrequencyId): boolean {
  return active.includes(id);
}

export function activeCombo(active: readonly FrequencyId[]): ComboDef | null {
  if (active.length < 2) return null;
  return COMBOS.find((c) => c.ids.every((i) => active.includes(i))) ?? null;
}

/** Loot multiplier for the chosen frequencies. None = 1. */
export function lootMultiplier(active: readonly FrequencyId[]): number {
  const ids = [...new Set(active)];
  let m = 1;
  for (const id of ids) m *= 1 + FREQUENCIES[id].lootBonus;
  if (ids.length >= 2) m *= 1 + COMBO_BONUS;
  return Math.round(m * 1000) / 1000;
}

export function sanitizeFrequencies(raw: unknown, slots: number): FrequencyId[] {
  if (!Array.isArray(raw)) return [];
  const out: FrequencyId[] = [];
  for (const v of raw) if (typeof v === 'string' && v in FREQUENCIES && !out.includes(v as FrequencyId)) out.push(v as FrequencyId);
  return out.slice(0, Math.max(1, slots));
}
