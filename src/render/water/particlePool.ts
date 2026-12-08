/** A fixed-size pool of particles (struct of arrays); dead ones are swapped out, nothing is allocated. */
export class Pool {
  n = 0;
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array; readonly vz: Float32Array;
  readonly s0: Float32Array; readonly s1: Float32Array; readonly age: Float32Array; readonly life: Float32Array;
  readonly seed: Float32Array; readonly str: Float32Array; readonly kind: Uint8Array;
  constructor(public cap: number, readonly max: number) {
    const f = () => new Float32Array(max);
    this.px = f(); this.py = f(); this.pz = f(); this.vx = f(); this.vy = f(); this.vz = f();
    this.s0 = f(); this.s1 = f(); this.age = f(); this.life = f(); this.seed = f(); this.str = f();
    this.kind = new Uint8Array(max);
  }
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, str: number, seed: number): number {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.kind[i] = kind; this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; this.s0[i] = s0; this.s1[i] = s1;
    this.age[i] = 0; this.life[i] = life; this.str[i] = str; this.seed[i] = seed;
    return i;
  }
  kill(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.kind[i] = this.kind[j]; this.px[i] = this.px[j]; this.py[i] = this.py[j]; this.pz[i] = this.pz[j];
    this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.vz[i] = this.vz[j]; this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j];
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.str[i] = this.str[j]; this.seed[i] = this.seed[j];
  }
}
