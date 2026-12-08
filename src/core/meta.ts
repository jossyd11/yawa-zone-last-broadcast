import { sanitizeFrequencies, type FrequencyId } from './frequencies';
import { UPGRADE_BY_ID, nextCost, statsFor, type Levels, type UpgradeId } from './upgrades';
import type { GunId } from './weapons';

/** Everything that persists between raids. */
export interface Meta {
  version: 1;
  salvage: number;
  upgrades: Levels;
  /** Guns carried in slots 2 and 3. Slot 1 is always the Rattler. */
  loadout: [GunId | null, GunId | null];
  frequencies: FrequencyId[];
  best: number;
  raids: number;
  extractions: number;
  relicsBanked: number;
}

export const SAVE_KEY = 'yz.save.v1';

export function newMeta(): Meta {
  return { version: 1, salvage: 0, upgrades: {}, loadout: [null, null], frequencies: ['storm'], best: 0, raids: 0, extractions: 0, relicsBanked: 0 };
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);

/** Reads whatever was stored and returns a valid Meta. Never throws. */
export function parseMeta(raw: unknown): Meta {
  const base = newMeta();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const upgrades: Levels = {};
  if (r.upgrades && typeof r.upgrades === 'object') {
    for (const [k, v] of Object.entries(r.upgrades as Record<string, unknown>)) {
      if (k in UPGRADE_BY_ID) upgrades[k as UpgradeId] = Math.min(num(v), UPGRADE_BY_ID[k as UpgradeId].costs.length);
    }
  }
  const stats = statsFor(upgrades);
  const owned = (g: unknown): GunId | null => (typeof g === 'string' && g !== 'rattler' && stats.guns.includes(g as GunId) ? (g as GunId) : null);
  const lo = Array.isArray(r.loadout) ? r.loadout : [];
  let a = owned(lo[0]);
  let b = owned(lo[1]);
  if (a && a === b) b = null;
  const freqs = sanitizeFrequencies(r.frequencies, stats.frequencySlots);
  return {
    version: 1,
    salvage: num(r.salvage),
    upgrades,
    loadout: [a, b],
    frequencies: freqs.length ? freqs : base.frequencies,
    best: num(r.best),
    raids: num(r.raids),
    extractions: num(r.extractions),
    relicsBanked: num(r.relicsBanked),
  };
}

export function loadMeta(): Meta {
  try {
    const s = localStorage.getItem(SAVE_KEY);
    return s ? parseMeta(JSON.parse(s)) : newMeta();
  } catch {
    return newMeta();
  }
}

export function saveMeta(m: Meta): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(m));
  } catch {
    /* private mode or full storage: play on without saving */
  }
}

export type BuyResult = { ok: true; meta: Meta } | { ok: false; reason: 'maxed' | 'poor' };

/** Buys the next level of an upgrade. Returns a new Meta; the input is not changed. */
export function buyUpgrade(m: Meta, id: UpgradeId): BuyResult {
  const cost = nextCost(m.upgrades, id);
  if (cost === null) return { ok: false, reason: 'maxed' };
  if (m.salvage < cost) return { ok: false, reason: 'poor' };
  const upgrades = { ...m.upgrades, [id]: (m.upgrades[id] ?? 0) + 1 };
  const next: Meta = { ...m, salvage: m.salvage - cost, upgrades };
  // a new gun goes into the first empty slot so it is used right away
  if (id.startsWith('gun_')) {
    const gun = id.slice(4) as GunId;
    const slots: [GunId | null, GunId | null] = [...next.loadout];
    const empty = slots.indexOf(null);
    if (empty >= 0 && !slots.includes(gun)) slots[empty] = gun;
    next.loadout = slots;
  }
  return { ok: true, meta: next };
}

export function toggleFrequency(m: Meta, id: FrequencyId): Meta {
  const slots = statsFor(m.upgrades).frequencySlots;
  const has = m.frequencies.includes(id);
  let f = has ? m.frequencies.filter((x) => x !== id) : [...m.frequencies, id];
  if (f.length === 0) f = [id];
  if (f.length > slots) f = f.slice(f.length - slots);
  return { ...m, frequencies: f };
}

export function setLoadoutSlot(m: Meta, slot: 0 | 1, gun: GunId | null): Meta {
  const owned = statsFor(m.upgrades).guns;
  if (gun && (gun === 'rattler' || !owned.includes(gun))) return m;
  const l: [GunId | null, GunId | null] = [...m.loadout];
  l[slot] = gun;
  if (gun && l[1 - slot] === gun) l[1 - slot] = null;
  return { ...m, loadout: l };
}

export interface RaidBank {
  extracted: boolean;
  died: boolean;
  bankedSalvage: number;
  relics: number;
  points: number;
}

export function applyRaid(m: Meta, r: RaidBank): Meta {
  return {
    ...m,
    salvage: m.salvage + r.bankedSalvage,
    raids: m.raids + 1,
    extractions: m.extractions + (r.extracted ? 1 : 0),
    relicsBanked: m.relicsBanked + r.relics,
    best: Math.max(m.best, r.points),
  };
}
