import { FRAME_STATS, FrameWindow, RollingAverage, type FrameSummary } from '../core/perf/frameStats';

/**
 * A small FPS and frame-time readout for device testing (`?debug`, or a build made with
 * `VITE_PERF_HUD=1`). It runs on its own animation frame, so it measures what the player sees,
 * and costs one text update four times a second. Every 60 s of play it logs the rolling average
 * with `console.info` (not a warning), so a device test can read it from remote devtools.
 */
export class FpsMeter {
  private readonly el = document.createElement('div');
  private readonly win = new FrameWindow(FRAME_STATS.windowMs);
  private readonly roll = new RollingAverage(FRAME_STATS.rollingMs);
  private last = 0;
  private nextPaint = 0;
  /** The last 60 s summary, for automated checks (`window.__perf`). */
  lastMinute: FrameSummary | null = null;

  constructor() {
    this.el.id = 'fps-meter';
    this.el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.el);
    requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    if (document.hidden) { this.last = 0; return; }
    if (this.last > 0) {
      const dt = now - this.last;
      this.win.push(dt);
      const minute = this.roll.push(dt);
      if (minute) {
        this.lastMinute = minute;
        console.info(`[perf] 60 s average: ${minute.fps.toFixed(1)} fps, ${minute.avgMs.toFixed(1)} ms avg, ${minute.worstMs.toFixed(0)} ms worst, ${minute.frames} frames`);
      }
    }
    this.last = now;
    if (now >= this.nextPaint) {
      this.nextPaint = now + 250;
      const s = this.win.summary();
      this.el.textContent = `${s.fps.toFixed(0)} FPS · ${s.avgMs.toFixed(1)} ms · worst ${s.worstMs.toFixed(0)} ms`;
    }
  };

  snapshot(): { now: FrameSummary; lastMinute: FrameSummary | null } {
    return { now: this.win.summary(), lastMinute: this.lastMinute };
  }
}
