/** Weapons and tools as data. Six guns and two throwables/consumables. */

export type AmmoClass = 'light' | 'shell' | 'heavy' | 'cell';
export type GunId = 'rattler' | 'chatter' | 'hushpipe' | 'longwave' | 'arccoil' | 'flare';
export type ToolId = 'frag' | 'spike';
export type WeaponId = GunId | ToolId;

export interface GunDef {
  id: GunId;
  name: string;
  blurb: string;
  ammo: AmmoClass;
  /** The sidearm never runs dry. */
  infinite: boolean;
  /** Damage per bullet (per pellet for the shotgun, per link for the arc coil). */
  damage: number;
  pellets: number;
  /** Shots per second. */
  rate: number;
  auto: boolean;
  mag: number;
  /** Seconds to reload. */
  reload: number;
  /** Spread cone in degrees (full angle). */
  spread: number;
  range: number;
  /** Bullet speed in m/s. 0 means hitscan. */
  speed: number;
  /** Enemies a bullet passes through. */
  pierce: number;
  kind: 'bullet' | 'arc' | 'flare';
}

export const GUNS: Record<GunId, GunDef> = {
  rattler: { id: 'rattler', name: 'Rattler', blurb: 'Reliable sidearm. Never runs dry.', ammo: 'light', infinite: true, damage: 14, pellets: 1, rate: 4, auto: false, mag: 12, reload: 1.1, spread: 1.5, range: 34, speed: 55, pierce: 0, kind: 'bullet' },
  chatter: { id: 'chatter', name: 'Chatter', blurb: 'Fast, loose submachine gun.', ammo: 'light', infinite: false, damage: 8, pellets: 1, rate: 11, auto: true, mag: 30, reload: 1.6, spread: 5, range: 28, speed: 50, pierce: 0, kind: 'bullet' },
  hushpipe: { id: 'hushpipe', name: 'Hushpipe', blurb: 'Pump shotgun. Ruins a crowd at close range.', ammo: 'shell', infinite: false, damage: 7, pellets: 8, rate: 1.1, auto: false, mag: 6, reload: 2.2, spread: 9, range: 18, speed: 45, pierce: 0, kind: 'bullet' },
  longwave: { id: 'longwave', name: 'Longwave', blurb: 'Marksman rifle. Punches through two targets.', ammo: 'heavy', infinite: false, damage: 70, pellets: 1, rate: 1, auto: false, mag: 5, reload: 2, spread: 0.3, range: 70, speed: 120, pierce: 2, kind: 'bullet' },
  arccoil: { id: 'arccoil', name: 'Arc Coil', blurb: 'Chain lightning. Drones hate it.', ammo: 'cell', infinite: false, damage: 12, pellets: 1, rate: 6, auto: true, mag: 40, reload: 1.8, spread: 0, range: 13, speed: 0, pierce: 0, kind: 'arc' },
  flare: { id: 'flare', name: 'Flare Launcher', blurb: 'Lobs a burning flare. Lights the ground and whatever stands on it.', ammo: 'cell', infinite: false, damage: 20, pellets: 1, rate: 0.8, auto: false, mag: 4, reload: 2.4, spread: 1, range: 30, speed: 26, pierce: 0, kind: 'flare' },
};

export interface ToolDef {
  id: ToolId;
  name: string;
  blurb: string;
  key: string;
}

export const TOOLS: Record<ToolId, ToolDef> = {
  frag: { id: 'frag', name: 'Frag Charge', blurb: 'Thrown. 90 damage in 5 m after a short fuse.', key: 'G' },
  spike: { id: 'spike', name: 'Med-Spike', blurb: 'Heals 45 over 3 seconds.', key: 'H' },
};

export const FRAG = { damage: 90, radius: 5, fuse: 1.2, throwRange: 14, cooldown: 0.8 } as const;
export const SPIKE = { heal: 45, duration: 3, cooldown: 1 } as const;

export const AMMO_CAP: Record<AmmoClass, number> = { light: 180, shell: 36, heavy: 30, cell: 120 };
export const AMMO_NAME: Record<AmmoClass, string> = { light: 'Light rounds', shell: 'Shells', heavy: 'Heavy rounds', cell: 'Cells' };

export const GUN_IDS = Object.keys(GUNS) as GunId[];
export const WEAPON_COUNT = GUN_IDS.length + Object.keys(TOOLS).length;

/** Time between shots in seconds. */
export const fireInterval = (g: GunDef): number => 1 / g.rate;
