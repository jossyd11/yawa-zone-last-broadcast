/**
 * Ripple events on the water (pure). Each event is a damped ring travelling outward from
 * where something hit the water. The shader evaluates the same wave as `heightAt`, so the CPU
 * model here is the reference the tests check.
 */

export const RIPPLE = {
  /** Events alive at once (the shader's uniform array size). */
  max: 16,
  /** Ring speed, m/s. */
  speed: 1.15,
  /** Amplitude decay per second. */
  decay: 0.9,
  /** After this many seconds an event is exactly calm. */
  life: 4.5,
  /** Wavenumber of the ring's ripples (radians per metre). */
  k: 9,
  /** Ring width at birth (m) and how fast it widens (m/s). */
  width0: 0.3,
  widthRate: 0.25,
  /** Events weaker than this are not worth a slot. */
  minAmp: 0.004,
} as const;

/** Strength of an event `age` seconds after it started: decays, then fades to exactly 0. */
export function rippleStrength(amp: number, age: number): number {
  if (!(age >= 0) || age >= RIPPLE.life || !(amp > 0)) return 0;
  const fadeStart = RIPPLE.life - 1;
  const fade = age <= fadeStart ? 1 : 1 - smooth((age - fadeStart) / 1);
  return amp * Math.exp(-RIPPLE.decay * age) * fade;
}

/** Height (m) one event adds at distance r, given its current strength and age. Same as the GLSL. */
export function ringHeight(strength: number, age: number, r: number): number {
  if (strength <= 0) return 0;
  const R = age * RIPPLE.speed;
  const w = RIPPLE.width0 + RIPPLE.widthRate * age;
  const x = (r - R) / w;
  return (strength * Math.exp(-x * x) / Math.sqrt(1 + r)) * Math.cos((r - R) * RIPPLE.k);
}

export class RippleField {
  /** x, z, start time, amplitude per slot. */
  readonly events = new Float32Array(RIPPLE.max * 4);
  private live: number = RIPPLE.max;

  /** How many slots are used (low tiers use fewer). */
  setSlots(n: number): void {
    this.live = Math.max(1, Math.min(RIPPLE.max, Math.floor(n)));
    for (let i = this.live; i < RIPPLE.max; i++) this.events[i * 4 + 3] = 0;
  }

  get slots(): number {
    return this.live;
  }

  /** Starts a ripple at (x, z). It takes the slot whose ripple is weakest right now. */
  add(x: number, z: number, amp: number, now: number): void {
    if (!(amp >= RIPPLE.minAmp) || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(now)) return;
    const a = Math.min(amp, 1);
    let best = 0;
    let bestS = Infinity;
    for (let i = 0; i < this.live; i++) {
      const s = rippleStrength(this.events[i * 4 + 3], now - this.events[i * 4 + 2]);
      if (s < bestS) { bestS = s; best = i; }
    }
    const o = best * 4;
    this.events[o] = x; this.events[o + 1] = z; this.events[o + 2] = now; this.events[o + 3] = a;
  }

  /** Surface height at (x, z) from every live event. */
  heightAt(x: number, z: number, now: number): number {
    let h = 0;
    for (let i = 0; i < this.live; i++) {
      const o = i * 4;
      const age = now - this.events[o + 2];
      const s = rippleStrength(this.events[o + 3], age);
      if (s > 0) h += ringHeight(s, age, Math.hypot(x - this.events[o], z - this.events[o + 1]));
    }
    return h;
  }

  /**
   * Writes the shader's view of every slot into `out` (x, z, age, strength now); dead and unused
   * slots get strength 0 so the shader skips them.
   */
  pack(out: Float32Array, now: number): void {
    for (let i = 0; i < RIPPLE.max; i++) {
      const o = i * 4;
      const age = now - this.events[o + 2];
      const s = i < this.live ? rippleStrength(this.events[o + 3], age) : 0;
      out[o] = this.events[o]; out[o + 1] = this.events[o + 1]; out[o + 2] = Math.max(0, age); out[o + 3] = s;
    }
  }

  clear(): void {
    this.events.fill(0);
  }
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}
