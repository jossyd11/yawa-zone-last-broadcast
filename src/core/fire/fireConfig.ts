import { WORLD_HALF } from '../worldConsts';

/**
 * Grass fire tuning, as data. Times are game seconds, distances metres.
 *
 * Lifecycle of one burn-map cell: ignite → flame front → embers → char and ash → regrowth.
 */
export const FIRE = {
  /** Burn-map cells per side. 512 over ±130 m is 0.51 m per cell. */
  size: 512,
  half: WORLD_HALF,
  /** Simulation rate. Frames are cut into fixed ticks so the result does not depend on fps. */
  tickHz: 15,
  /** At most this many ticks per call; time beyond that is dropped (a stalled tab cannot snowball). */
  maxTicksPerStep: 4,

  /** Cells that are pending or burning at once. New ignitions and spread stop at the cap. */
  maxBurning: 4096,
  /** Every cell the simulation is tracking (burning, cooling, charred, regrowing). */
  maxActive: 65536,

  /** Below this `addBurn` heat a hit only scorches: char and a brief glow, no flames, no spread. */
  scorchBelow: 0.7,
  /** At or above this heat a fire spreads properly (explosions, heavy kills). */
  wildfireFrom: 0.95,

  /** Heat ramps from 0 to its peak over this time when a cell catches. */
  igniteTime: 0.2,
  /** How long the flames take to eat a full cell of fuel; each cell picks a value in the range. */
  burnTime: [0.8, 1.6] as const,
  /** Inside an ignition footprint the flames race outward from the centre at this many seconds
   *  per metre, so even a big blast reads as a ring of fire expanding, not a disc lit at once. */
  footprintDelay: 0.9,
  /** How long embers take to cool from full heat to zero; per cell. */
  emberTime: [4, 7] as const,
  /** Char and ash stay this long before the grass starts to come back. */
  charHold: 25,
  /** Char fades and fuel returns over this time. */
  regrowTime: 45,

  /** Scorch-only hits: how much fuel survives and how fast their brief glow cools. */
  scorchFuelLeft: 0.3,
  scorchCoolTime: 1.4,

  /** A cell needs at least this much fuel to catch. */
  minFuel: 0.06,
  /** A burning cell only spreads while its heat is above this. */
  spreadHeat: 0.55,
  /** Spread attempts per second toward one neighbour, before wind, slope, fuel and weather. */
  spreadRate: 1.25,
  /** Spread distance budget (metres) for a wildfire: `perRadius * r + base`. */
  wildfireReachPerRadius: 1.6,
  wildfireReachBase: 2.2,
  /** Spread distance budget (metres) for a laser-strength hit. */
  smallReach: 1.0,
  /** Wind multiplies spread by `1 + bias * cos(angle to wind)`. */
  windBias: 0.85,
  /** Spreading against the wind uses up the distance budget this much faster. */
  upwindCost: 1.6,
  /** ...and across the wind this much faster, so a fire runs out as a downwind tongue. */
  crosswindCost: 0.7,
  /** Uphill spread multiplier per unit of rise over run (fire climbs). */
  slopeBias: 1.4,

  /** How strongly rain, falling snow, settled snow and wet ground put fires out. */
  quench: { rain: 1.3, snow: 1.0, settled: 0.8, wet: 0.4 },
} as const;

/** Prevailing wind on the ground (unit vector, world xz), shared by fire spread, flames and smoke. */
export const WIND = { x: 0.91, z: 0.41, speed: 1.4 } as const;

/** Spread-budget (metres) for an `addBurn` of this heat and radius. 0 means it never spreads. */
export function reachFor(r: number, heat: number): number {
  if (heat >= FIRE.wildfireFrom) return FIRE.wildfireReachPerRadius * r + FIRE.wildfireReachBase;
  if (heat >= FIRE.scorchBelow) return FIRE.smallReach;
  return 0;
}

/**
 * Upper bound on how long any fire can stay active (until every cell is back to plain grass),
 * from the config alone. Used by the tests; the simulation never needs it.
 */
export function maxFireLifetime(maxReach: number, maxRadius = 12): number {
  const cell = (FIRE.half * 2) / FIRE.size;
  // the slowest footprint cell: 1.2 r out, with the per-cell delay jitter (x1.25)
  const footprint = maxRadius * 1.2 * FIRE.footprintDelay * 1.25;
  // each spread step moves at least one cell and spends at least one cell of reach
  const generations = Math.ceil(maxReach / cell) + 1;
  const perGeneration = 0.1 + FIRE.igniteTime + FIRE.burnTime[1] + 0.2;
  return footprint + generations * perGeneration + FIRE.emberTime[1] + FIRE.charHold + FIRE.regrowTime + 2;
}
