import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FRAME_STATS, FrameWindow, RollingAverage } from '../src/core/perf/frameStats';

describe('frame stats', () => {
  it('a steady 60 fps reads 60 fps and 16.7 ms', () => {
    const w = new FrameWindow();
    for (let i = 0; i < 200; i++) w.push(1000 / 60);
    const s = w.summary();
    expect(s.fps).toBeCloseTo(60, 3);
    expect(s.avgMs).toBeCloseTo(16.667, 2);
    expect(s.worstMs).toBeCloseTo(16.667, 2);
    expect(s.frames).toBeGreaterThanOrEqual(59);
    expect(s.frames).toBeLessThanOrEqual(61);
  });

  it('the window only holds about its span, and catches the worst frame in it', () => {
    const w = new FrameWindow(1000);
    for (let i = 0; i < 100; i++) w.push(10);
    w.push(80);
    for (let i = 0; i < 10; i++) w.push(10);
    expect(w.summary().worstMs).toBe(80);
    for (let i = 0; i < 200; i++) w.push(10);
    expect(w.summary().worstMs).toBe(10);
  });

  it('never reports a frame longer than the clamp, nor NaN, for any input', () => {
    fc.assert(fc.property(fc.array(fc.double({ min: -100, max: 1e6, noNaN: false }), { maxLength: 300 }), (ts) => {
      const w = new FrameWindow();
      for (const t of ts) w.push(t);
      const s = w.summary();
      return Number.isFinite(s.fps) && Number.isFinite(s.avgMs) && s.worstMs <= FRAME_STATS.maxFrameMs && s.avgMs <= s.worstMs + 1e-9;
    }));
  });

  it('the rolling average reports once per period', () => {
    const r = new RollingAverage(60_000);
    let reports = 0;
    let last = null as ReturnType<RollingAverage['push']>;
    for (let i = 0; i < 60 * 30 * 2 + 5; i++) {
      const s = r.push(1000 / 30);
      if (s) { reports++; last = s; }
    }
    expect(reports).toBe(2);
    expect(last!.fps).toBeCloseTo(30, 3);
  });
});
