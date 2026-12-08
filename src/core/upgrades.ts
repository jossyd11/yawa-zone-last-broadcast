import { GUN_IDS, type GunId } from './weapons';

/** Loot-funded upgrades bought in the hub with banked salvage. */

export type UpgradeId =
  | 'vitality' | 'hands' | 'insurance' | 'haul' | 'ear' | 'frags' | 'spikes' | 'tuner'
  | 'gun_chatter' | 'gun_hushpipe' | 'gun_longwave' | 'gun_arccoil' | 'gun_flare';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  blurb: string;
  /** Cost of each level. Its length is the max level. */
  costs: number[];
  group: 'body' | 'broadcast' | 'kit' | 'arsenal';
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'vitality', name: 'Vitality', blurb: '+20 max health per level (base 120).', costs: [60, 120, 220], group: 'body' },
  { id: 'hands', name: 'Quick Hands', blurb: 'Reload 15% faster per level.', costs: [70, 150], group: 'body' },
  { id: 'insurance', name: 'Insurance', blurb: 'Keep 25% (then 50%) of carried loot if you die. Not if the rift closes.', costs: [90, 200], group: 'body' },
  { id: 'haul', name: 'Haul Bonus', blurb: '+10% salvage banked per level.', costs: [100, 220], group: 'body' },
  { id: 'ear', name: 'Broadcast Ear', blurb: 'The rift hint comes 60 seconds earlier.', costs: [140], group: 'broadcast' },
  { id: 'tuner', name: 'Second Tuner', blurb: 'Tune two frequencies at once. Combos pay more and bite harder.', costs: [250], group: 'broadcast' },
  { id: 'frags', name: 'Frag Rack', blurb: '+2 frag charges at the start of each raid.', costs: [80, 160], group: 'kit' },
  { id: 'spikes', name: 'Med Satchel', blurb: '+1 med-spike at the start of each raid.', costs: [60, 140], group: 'kit' },
  { id: 'gun_chatter', name: 'Chatter', blurb: 'Unlock the submachine gun.', costs: [80], group: 'arsenal' },
  { id: 'gun_hushpipe', name: 'Hushpipe', blurb: 'Unlock the shotgun.', costs: [110], group: 'arsenal' },
  { id: 'gun_flare', name: 'Flare Launcher', blurb: 'Unlock the flare launcher.', costs: [170], group: 'arsenal' },
  { id: 'gun_longwave', name: 'Longwave', blurb: 'Unlock the marksman rifle.', costs: [190], group: 'arsenal' },
  { id: 'gun_arccoil', name: 'Arc Coil', blurb: 'Unlock the chain-lightning weapon.', costs: [230], group: 'arsenal' },
];

export const UPGRADE_BY_ID: Record<UpgradeId, UpgradeDef> = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

export type Levels = Partial<Record<UpgradeId, number>>;

export const levelOf = (lv: Levels, id: UpgradeId): number => lv[id] ?? 0;

/** Cost of the next level, or null when maxed. */
export function nextCost(lv: Levels, id: UpgradeId): number | null {
  const u = UPGRADE_BY_ID[id];
  const l = levelOf(lv, id);
  return l >= u.costs.length ? null : u.costs[l];
}

export interface Stats {
  maxHp: number;
  reloadMul: number;
  keepOnDeath: number;
  haulMul: number;
  /** Seconds before the rift opens that the hint arrives. */
  hintLead: number;
  startFrags: number;
  startSpikes: number;
  frequencySlots: 1 | 2;
  guns: GunId[];
}

export const BASE_HINT_LEAD = 20;

export function statsFor(lv: Levels): Stats {
  return {
    maxHp: 120 + 20 * levelOf(lv, 'vitality'),
    reloadMul: Math.pow(0.85, levelOf(lv, 'hands')),
    keepOnDeath: [0, 0.25, 0.5][levelOf(lv, 'insurance')] ?? 0.5,
    haulMul: 1 + 0.1 * levelOf(lv, 'haul'),
    hintLead: BASE_HINT_LEAD + 60 * levelOf(lv, 'ear'),
    startFrags: 2 + 2 * levelOf(lv, 'frags'),
    startSpikes: 2 + levelOf(lv, 'spikes'),
    frequencySlots: levelOf(lv, 'tuner') > 0 ? 2 : 1,
    guns: GUN_IDS.filter((g) => g === 'rattler' || levelOf(lv, `gun_${g}` as UpgradeId) > 0),
  };
}
