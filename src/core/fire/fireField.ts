import { Rng } from '../rng';
import { clamp } from '../math';
import { valueNoise } from '../terrain/noise';
import { FIRE, WIND, reachFor } from './fireConfig';
import type { FireGround } from './fuel';

/** Weather inputs, all 0..1. Missing fields count as 0. */
export interface FireWeather {
  rain?: number;
  snow?: number;
  settled?: number;
  wet?: number;
}

/** What each cell is doing. */
export const CellState = {
  Idle: 0,
  /** Caught, but its flames have not started yet (the footprint grows outward). */
  Pending: 1,
  Burning: 2,
  /** Out of fuel, embers cooling. */
  Cooling: 3,
  /** Cold char and ash. */
  Charred: 4,
  Regrowing: 5,
} as const;

const NB_DX = [1, -1, 0, 0, 1, 1, -1, -1];
const NB_DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const NB_LEN = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/** Cheap per-cell random in [0, 1), stable for a cell and seed. */
function cellHash(i: number, seed: number): number {
  let h = Math.imul(i ^ seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const finite = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * The grass-fire simulation: a grid over the whole world holding heat, fuel and char per cell.
 * Pure (no Three.js), seeded and fixed-step, so the same seed and inputs always give the same fire.
 *
 * Only active cells are touched each tick. Fires always end: fuel only drops while a cell burns,
 * every spread step spends part of a finite distance budget inherited from the ignition, and
 * embers cool to exactly zero.
 */
export class FireField {
  readonly size: number;
  readonly half: number;
  readonly cell: number;
  /** 0..1 */
  readonly heat: Float32Array;
  /** 0..1, current grass fuel. */
  readonly fuel: Float32Array;
  /** 0..1, how burnt the cell is (blade height, ground darkness). */
  readonly char: Float32Array;
  /** Per-state timer: seconds since the cell caught, or time spent charred. */
  readonly timer: Float32Array;
  readonly state: Uint8Array;
  /** Indices of every non-idle cell. Read `activeCount` entries. */
  readonly active: Int32Array;
  activeCount = 0;
  /** Cells that went back to idle since the renderer last called `ackCleared` (it clears them). */
  readonly cleared: Int32Array;
  clearedCount = 0;
  /** Set when more cells were cleared than `cleared` holds: the renderer must refresh everything. */
  clearedOverflow = false;
  /** Pending plus burning cells. */
  burningCount = 0;
  /** Bumped once per simulated tick, so the renderer only uploads when something changed. */
  version = 0;

  private readonly baseFuel: Float32Array;
  private readonly ground: Float32Array;
  /** Remaining spread distance (metres) a burning cell can pass on. */
  private readonly budget: Float32Array;
  private readonly peak: Float32Array;
  private readonly rate: Float32Array;
  private readonly rng: Rng;
  private readonly seed: number;
  private acc = 0;
  private readonly tick = 1 / FIRE.tickHz;

  constructor(ground: FireGround, seed = 1337) {
    this.size = ground.size;
    this.half = ground.half;
    this.cell = (ground.half * 2) / ground.size;
    const n = ground.size * ground.size;
    this.baseFuel = ground.baseFuel;
    this.ground = ground.height;
    this.heat = new Float32Array(n);
    this.fuel = Float32Array.from(ground.baseFuel);
    this.char = new Float32Array(n);
    this.timer = new Float32Array(n);
    this.state = new Uint8Array(n);
    this.budget = new Float32Array(n);
    this.peak = new Float32Array(n);
    this.rate = new Float32Array(n);
    const cap = Math.min(n, FIRE.maxActive);
    this.active = new Int32Array(cap);
    this.cleared = new Int32Array(cap);
    this.seed = seed >>> 0;
    this.rng = new Rng(seed);
  }

  /** Cell index for a world point, or -1 outside the grid. */
  indexAt(x: number, z: number): number {
    const i = Math.floor((x + this.half) / this.cell);
    const j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return -1;
    return j * this.size + i;
  }

  /** World x and z of a cell centre. */
  cellX(k: number): number {
    return -this.half + ((k % this.size) + 0.5) * this.cell;
  }
  cellZ(k: number): number {
    return -this.half + (Math.floor(k / this.size) + 0.5) * this.cell;
  }

  baseFuelAt(k: number): number {
    return this.baseFuel[k];
  }

  /**
   * Start a fire (or a scorch) in a disc with a ragged, noise-broken edge. `heat` below
   * `FIRE.scorchBelow` only scorches; higher heat lights flames and, from `FIRE.wildfireFrom`, lets
   * the fire spread downwind. Returns how many cells were affected.
   */
  ignite(x: number, z: number, r: number, heat = 1): number {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(r) || !Number.isFinite(heat)) return 0;
    r = clamp(r, 0.2, 12);
    heat = clamp(heat, 0, 1);
    if (heat <= 0) return 0;
    const scorch = heat < FIRE.scorchBelow;
    const reach = reachFor(r, heat);
    const rr = r * 1.2;
    const i0 = Math.max(0, Math.floor((x - rr + this.half) / this.cell));
    const i1 = Math.min(this.size - 1, Math.floor((x + rr + this.half) / this.cell));
    const j0 = Math.max(0, Math.floor((z - rr + this.half) / this.cell));
    const j1 = Math.min(this.size - 1, Math.floor((z + rr + this.half) / this.cell));
    let touched = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * this.size + i;
        const cx = this.cellX(k);
        const cz = this.cellZ(k);
        const d = Math.hypot(cx - x, cz - z);
        // ragged edge: world-space noise, so overlapping burns share one outline and merge
        const edge = r * (0.68 + 0.5 * valueNoise(cx * 0.55 + 11.3, cz * 0.55 - 4.1, 23));
        if (d > edge) continue;
        if (this.baseFuel[k] < FIRE.minFuel) continue;
        if (scorch ? this.scorchCell(k, heat) : this.lightCell(k, heat, reach, d * FIRE.footprintDelay)) touched++;
      }
    }
    if (touched > 0) this.version++;
    return touched;
  }

  /** Advance the fire. Bad frame times (0, negative, NaN, huge) are harmless. */
  step(dt: number, weather: FireWeather = {}): void {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    this.acc = Math.min(this.acc + dt, this.tick * FIRE.maxTicksPerStep);
    const q = clamp(
      finite(weather.rain) * FIRE.quench.rain + finite(weather.snow) * FIRE.quench.snow + finite(weather.settled) * FIRE.quench.settled + finite(weather.wet) * FIRE.quench.wet,
      0,
      1,
    );
    while (this.acc >= this.tick) {
      this.acc -= this.tick;
      if (this.activeCount > 0) this.advance(this.tick, q);
      this.version++;
    }
  }

  /** Put every fire out and regrow all grass at once. */
  reset(): void {
    for (let a = 0; a < this.activeCount; a++) {
      const k = this.active[a];
      this.toIdle(k);
      this.markCleared(k);
    }
    this.activeCount = 0;
    this.burningCount = 0;
    this.acc = 0;
    this.version++;
  }

  /** The renderer has written the cleared cells; start a new list. */
  ackCleared(): void {
    this.clearedCount = 0;
    this.clearedOverflow = false;
  }

  // ---------------------------------------------------------------------------------------------

  private markCleared(k: number): void {
    if (this.clearedCount < this.cleared.length) this.cleared[this.clearedCount++] = k;
    else this.clearedOverflow = true;
  }

  private track(k: number): boolean {
    if (this.state[k] !== CellState.Idle) return true;
    if (this.activeCount >= this.active.length) return false;
    this.active[this.activeCount++] = k;
    return true;
  }

  private scorchCell(k: number, heat: number): boolean {
    const s = this.state[k];
    if (s === CellState.Pending || s === CellState.Burning) return false;
    if (!this.track(k)) return false;
    this.char[k] = Math.max(this.char[k], 0.35 + heat * 0.6);
    this.fuel[k] = Math.min(this.fuel[k], this.baseFuel[k] * FIRE.scorchFuelLeft);
    this.heat[k] = Math.max(this.heat[k], heat * 0.7);
    this.rate[k] = 1 / FIRE.scorchCoolTime;
    this.state[k] = CellState.Cooling;
    this.timer[k] = 0;
    return true;
  }

  private lightCell(k: number, heat: number, reach: number, delay: number): boolean {
    const s = this.state[k];
    if (s === CellState.Pending || s === CellState.Burning) {
      this.budget[k] = Math.max(this.budget[k], reach);
      return false;
    }
    if (this.fuel[k] < FIRE.minFuel) return false;
    if (this.burningCount >= FIRE.maxBurning) return false;
    if (!this.track(k)) return false;
    const h = cellHash(k, this.seed);
    this.state[k] = CellState.Pending;
    this.timer[k] = -delay * (0.75 + 0.5 * h);
    this.budget[k] = reach;
    this.peak[k] = clamp((0.78 + heat * 0.22) * (0.86 + 0.14 * h), 0, 1);
    const burn = FIRE.burnTime[0] + (FIRE.burnTime[1] - FIRE.burnTime[0]) * cellHash(k, this.seed + 7);
    this.rate[k] = 1 / burn;
    this.burningCount++;
    return true;
  }

  private toIdle(k: number): void {
    this.state[k] = CellState.Idle;
    this.heat[k] = 0;
    this.char[k] = 0;
    this.fuel[k] = this.baseFuel[k];
    this.timer[k] = 0;
    this.budget[k] = 0;
  }

  private advance(t: number, q: number): void {
    const keepSpread = (1 - q) * (1 - q);
    for (let a = 0; a < this.activeCount; a++) {
      const k = this.active[a];
      const base = this.baseFuel[k];
      switch (this.state[k]) {
        case CellState.Pending:
          this.timer[k] += t;
          if (this.timer[k] >= 0) { this.state[k] = CellState.Burning; this.timer[k] = 0; }
          break;
        case CellState.Burning: {
          this.timer[k] += t;
          this.heat[k] = Math.min(this.peak[k], this.heat[k] + t / FIRE.igniteTime);
          this.fuel[k] = Math.max(0, this.fuel[k] - t * this.rate[k] * base * (1 + q * 3));
          this.char[k] = Math.max(this.char[k], clamp(1 - this.fuel[k] / Math.max(base, 1e-3), 0, 1));
          if (this.heat[k] > FIRE.spreadHeat && this.budget[k] > 0 && keepSpread > 0.001) this.spread(k, t, keepSpread);
          // rain and snow knock the flames down before the fuel is gone
          if (q > 0) this.heat[k] = Math.max(0, this.heat[k] - t * q * 1.6);
          if (this.fuel[k] <= 0 || (q > 0 && this.heat[k] < 0.3)) {
            this.state[k] = CellState.Cooling;
            this.rate[k] = 1 / (FIRE.emberTime[0] + (FIRE.emberTime[1] - FIRE.emberTime[0]) * cellHash(k, this.seed + 13));
            this.burningCount--;
          }
          break;
        }
        case CellState.Cooling:
          this.heat[k] = Math.max(0, this.heat[k] - t * this.rate[k] * (1 + q * 4));
          if (this.heat[k] <= 0) { this.heat[k] = 0; this.state[k] = CellState.Charred; this.timer[k] = 0; }
          break;
        case CellState.Charred:
          this.timer[k] += t;
          if (this.timer[k] >= FIRE.charHold) this.state[k] = CellState.Regrowing;
          break;
        case CellState.Regrowing:
          this.char[k] = Math.max(0, this.char[k] - t / FIRE.regrowTime);
          this.fuel[k] = Math.min(base, this.fuel[k] + (t * base) / FIRE.regrowTime);
          if (this.char[k] <= 0 && this.fuel[k] >= base) {
            this.toIdle(k);
            this.markCleared(k);
            // swap-remove, then revisit this slot
            this.active[a] = this.active[--this.activeCount];
            a--;
          }
          break;
        default:
          break;
      }
    }
  }

  private spread(k: number, t: number, keep: number): void {
    const n = this.size;
    const i = k % n;
    const j = (k - i) / n;
    const b = this.budget[k];
    for (let d = 0; d < 8; d++) {
      const ni = i + NB_DX[d];
      const nj = j + NB_DZ[d];
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const m = nj * n + ni;
      const s = this.state[m];
      if (s !== CellState.Idle && s !== CellState.Regrowing) continue;
      const f = this.fuel[m];
      if (f < FIRE.minFuel) continue;
      const len = NB_LEN[d];
      const w = (NB_DX[d] * WIND.x + NB_DZ[d] * WIND.z) / len;
      const run = len * this.cell;
      const rise = (this.ground[m] - this.ground[k]) / run;
      const cost = run * (1 + FIRE.upwindCost * Math.max(0, -w) + FIRE.crosswindCost * (1 - Math.abs(w))) * (rise < 0 ? 1.25 : 1);
      if (b - cost <= 0) continue;
      const windF = 1 + FIRE.windBias * w;
      const slopeF = clamp(1 + FIRE.slopeBias * rise, 0.3, 2.5);
      const p = FIRE.spreadRate * t * f * windF * slopeF * keep;
      if (this.rng.next() >= p) continue;
      if (this.lightCell(m, this.peak[k], b - cost, 0.1 * cellHash(m, this.seed + 3))) this.peak[m] = this.peak[k] * 0.98;
    }
  }
}
