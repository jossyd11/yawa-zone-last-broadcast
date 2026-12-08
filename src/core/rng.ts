/** Small deterministic PRNG (mulberry32) so waves and tests are reproducible. */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0;
  }
  /** Restarts the stream from `seed`, exactly as `new Rng(seed)` would (used to seed a daily run). */
  reseed(seed: number): void {
    this.s = seed >>> 0;
  }
  /** A whole number in [0, 2^32). */
  uint32(): number {
    return Math.floor(this.next() * 4294967296) >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}
