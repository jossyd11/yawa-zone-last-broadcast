/** The three hostile types. All stats are data; behaviour lives in sim.ts. */

export type EnemyType = 'husk' | 'drone' | 'howler';

export interface EnemyDef {
  id: EnemyType;
  name: string;
  hp: number;
  speed: number;
  radius: number;
  /** Flying enemies ignore water and ground fire. */
  flying: boolean;
  /** Contact damage for melee types, damage per bolt for ranged ones. */
  damage: number;
  /** Seconds between attacks. */
  attackEvery: number;
  /** Points per kill. */
  points: number;
  /** Threat cost used by the spawn director. */
  cost: number;
}

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  husk: { id: 'husk', name: 'Static Husk', hp: 40, speed: 3.6, radius: 0.55, flying: false, damage: 10, attackEvery: 0.9, points: 10, cost: 1 },
  drone: { id: 'drone', name: 'Relay Drone', hp: 22, speed: 5.2, radius: 0.5, flying: true, damage: 8, attackEvery: 2, points: 25, cost: 3 },
  howler: { id: 'howler', name: 'Howler', hp: 220, speed: 2.3, radius: 1.1, flying: false, damage: 28, attackEvery: 1.6, points: 120, cost: 14 },
};

export const ENEMY_TYPES = Object.keys(ENEMIES) as EnemyType[];

export const DRONE = { hoverMin: 7, hoverMax: 11, telegraph: 0.45, boltSpeed: 22, stunOnSurge: 3 } as const;
export const HOWLER = { howlEvery: 7, windup: 1, radius: 9, slow: 0.35, slowFor: 2.2, summon: 2, warnLead: 8 } as const;
