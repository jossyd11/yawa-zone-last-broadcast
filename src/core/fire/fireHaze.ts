import { CellState } from './fireField';

/** The parts of `FireField` the haze finder reads. */
export interface HazeFieldView {
  readonly size: number;
  readonly half: number;
  readonly activeCount: number;
  readonly burningCount: number;
  readonly active: Int32Array;
  readonly state: Uint8Array;
  readonly heat: Float32Array;
  cellX(k: number): number;
  cellZ(k: number): number;
}

/** One column of hot air: where it stands, how wide it is and how strongly it shimmers (0..1). */
export interface HazeSource {
  x: number;
  z: number;
  r: number;
  strength: number;
}

export const HAZE = {
  /** Burning cells are summed into bins this wide (metres) before the hottest bins are picked. */
  bin: 6,
  /** Embers shimmer too, this much less than open flame. */
  emberWeight: 0.3,
  /** Summed heat that gives strength 1 - 1/e (about 0.63). */
  heatScale: 18,
  /** Column radius limits (metres). */
  minR: 1.2,
  maxR: 7,
  /** Sources closer than this fraction of their summed radii merge into one. */
  mergeFrac: 0.7,
} as const;

/**
 * Finds the hottest patches of fire for the heat-haze pass. Pure and allocation-free after
 * construction: cells are summed into coarse world bins, the top `out.length` bins win, and
 * neighbours that overlap are merged so one fire spanning a bin edge stays one column.
 */
export class HazeFinder {
  private readonly perSide: number;
  private readonly sumH: Float32Array;
  private readonly sumX: Float32Array;
  private readonly sumZ: Float32Array;
  private readonly sumXX: Float32Array;
  private readonly touched: Int32Array;
  private touchedCount = 0;
  private readonly topBin: Int32Array;

  constructor(half: number, maxSources: number) {
    this.perSide = Math.ceil((2 * half) / HAZE.bin);
    const n = this.perSide * this.perSide;
    this.sumH = new Float32Array(n);
    this.sumX = new Float32Array(n);
    this.sumZ = new Float32Array(n);
    this.sumXX = new Float32Array(n);
    this.touched = new Int32Array(n);
    this.topBin = new Int32Array(maxSources);
  }

  /** Fills `out[0..count)` and returns `count`. Entries past `count` are left untouched. */
  find(f: HazeFieldView, out: HazeSource[]): number {
    const maxN = Math.min(out.length, this.topBin.length);
    this.clearBins();
    if (f.burningCount === 0 && f.activeCount === 0) return 0;
    const ps = this.perSide;
    for (let a = 0; a < f.activeCount; a++) {
      const k = f.active[a];
      const s = f.state[k];
      let w: number;
      if (s === CellState.Burning) w = f.heat[k];
      else if (s === CellState.Cooling) w = f.heat[k] * HAZE.emberWeight;
      else continue;
      if (!(w > 0.01)) continue;
      const x = f.cellX(k);
      const z = f.cellZ(k);
      const bx = Math.min(ps - 1, Math.max(0, Math.floor((x + f.half) / HAZE.bin)));
      const bz = Math.min(ps - 1, Math.max(0, Math.floor((z + f.half) / HAZE.bin)));
      const b = bz * ps + bx;
      if (this.sumH[b] === 0) this.touched[this.touchedCount++] = b;
      this.sumH[b] += w;
      this.sumX[b] += x * w;
      this.sumZ[b] += z * w;
      this.sumXX[b] += (x * x + z * z) * w;
    }
    // keep the hottest bins, hottest first
    let n = 0;
    for (let t = 0; t < this.touchedCount; t++) {
      const b = this.touched[t];
      const h = this.sumH[b];
      if (n < maxN) n++;
      else if (h <= this.sumH[this.topBin[n - 1]]) continue;
      let i = n - 1;
      while (i > 0 && this.sumH[this.topBin[i - 1]] < h) { this.topBin[i] = this.topBin[i - 1]; i--; }
      this.topBin[i] = b;
    }
    for (let i = 0; i < n; i++) {
      const b = this.topBin[i];
      const h = this.sumH[b];
      const cx = this.sumX[b] / h;
      const cz = this.sumZ[b] / h;
      const variance = Math.max(0, this.sumXX[b] / h - (cx * cx + cz * cz));
      const o = out[i];
      o.x = cx;
      o.z = cz;
      o.r = clamp(Math.sqrt(variance) * 1.6 + 0.8, HAZE.minR, HAZE.maxR);
      o.strength = 1 - Math.exp(-h / HAZE.heatScale);
    }
    return this.merge(out, n);
  }

  private merge(out: HazeSource[], n: number): number {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = out[i];
        const b = out[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > (a.r + b.r) * HAZE.mergeFrac) continue;
        const wa = a.strength, wb = b.strength, w = wa + wb || 1;
        const nx = (a.x * wa + b.x * wb) / w;
        const nz = (a.z * wa + b.z * wb) / w;
        a.r = clamp(Math.max(Math.hypot(a.x - nx, a.z - nz) + a.r, Math.hypot(b.x - nx, b.z - nz) + b.r), HAZE.minR, HAZE.maxR);
        a.x = nx;
        a.z = nz;
        a.strength = 1 - (1 - wa) * (1 - wb);
        // pull the last entry into j and look at j again
        const last = out[n - 1];
        b.x = last.x; b.z = last.z; b.r = last.r; b.strength = last.strength;
        n--;
        j = i;
      }
    }
    return n;
  }

  private clearBins(): void {
    for (let t = 0; t < this.touchedCount; t++) {
      const b = this.touched[t];
      this.sumH[b] = 0; this.sumX[b] = 0; this.sumZ[b] = 0; this.sumXX[b] = 0;
    }
    this.touchedCount = 0;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
