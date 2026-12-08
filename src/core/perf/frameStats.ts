/**
 * Frame timing for the on-screen readout and device testing (pure, no DOM).
 *  - `FrameWindow`: frames in the last `windowMs` (FPS, average and worst frame time);
 *  - `RollingAverage`: the same over a long window (60 s), reported once per period.
 * Frame times are clamped, so a tab coming back from the background cannot wreck the averages.
 * Tested in tests/frameStats.test.ts.
 */

export const FRAME_STATS = {
  /** Frame times above this (ms) are a pause, not a frame: they are clamped to it. */
  maxFrameMs: 250,
  /** And below this (ms) a timer glitch: raised to it, so FPS stays finite. */
  minFrameMs: 0.1,
  /** The readout window and the logging period (ms). */
  windowMs: 1000,
  rollingMs: 60_000,
} as const;

function clampFrame(dtMs: number): number {
  return Math.min(FRAME_STATS.maxFrameMs, Math.max(FRAME_STATS.minFrameMs, dtMs));
}

export interface FrameSummary {
  fps: number;
  avgMs: number;
  worstMs: number;
  frames: number;
}

/** A queue of frame times, trimmed to the last `spanMs` of frame time. Allocation-free once warm. */
export class FrameWindow {
  private readonly times: number[] = [];
  private head = 0;
  private sum = 0;

  constructor(private readonly spanMs: number = FRAME_STATS.windowMs) {}

  push(dtMs: number): void {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    const t = clampFrame(dtMs);
    this.times.push(t);
    this.sum += t;
    while (this.sum - this.times[this.head] >= this.spanMs && this.times.length - this.head > 1) {
      this.sum -= this.times[this.head++];
    }
    // compact now and then so the array does not grow forever
    if (this.head > 512) {
      this.times.splice(0, this.head);
      this.head = 0;
    }
  }

  summary(): FrameSummary {
    const n = this.times.length - this.head;
    if (n === 0) return { fps: 0, avgMs: 0, worstMs: 0, frames: 0 };
    let worst = 0;
    for (let i = this.head; i < this.times.length; i++) if (this.times[i] > worst) worst = this.times[i];
    const avg = this.sum / n;
    return { fps: 1000 / avg, avgMs: avg, worstMs: worst, frames: n };
  }

  reset(): void {
    this.times.length = 0;
    this.head = 0;
    this.sum = 0;
  }
}

/** Accumulates frames and hands back a summary once every `periodMs` of frame time. */
export class RollingAverage {
  private sum = 0;
  private n = 0;
  private worst = 0;

  constructor(private readonly periodMs: number = FRAME_STATS.rollingMs) {}

  /** Adds a frame; returns the period's summary when a period completes, else null. */
  push(dtMs: number): FrameSummary | null {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return null;
    const t = clampFrame(dtMs);
    this.sum += t;
    this.n++;
    if (t > this.worst) this.worst = t;
    if (this.sum < this.periodMs) return null;
    const avg = this.sum / this.n;
    const out = { fps: 1000 / avg, avgMs: avg, worstMs: this.worst, frames: this.n };
    this.sum = this.n = this.worst = 0;
    return out;
  }
}
