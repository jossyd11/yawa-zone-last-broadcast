import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SUN, sunState } from '../src/core/environment/sunState';

const deg = (v: [number, number, number]): number => (Math.asin(v[1]) * 180) / Math.PI;
const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('sun state', () => {
  it('golden hour: the light and the visible sun are the same direction, low ahead of the camera', () => {
    const s = sunState(0);
    expect(dot(s.light, s.disc)).toBeGreaterThan(0.99);
    expect(deg(s.light)).toBeGreaterThan(15);
    expect(deg(s.light)).toBeLessThan(30);
    // ahead of the default camera, which looks toward -z
    expect(s.disc[2]).toBeLessThan(-0.5);
    expect(s.moon).toBe(0);
    expect(s.intensity).toBeGreaterThan(0.75);
  });

  it('every phase: unit vectors, the disc above the horizon, the light never grazing', () => {
    fc.assert(fc.property(fc.double({ min: -2, max: 3, noNaN: true }), (p) => {
      const s = sunState(p);
      for (const v of [s.light, s.disc]) expect(Math.hypot(...v)).toBeCloseTo(1, 9);
      expect(deg(s.disc)).toBeGreaterThanOrEqual(SUN.minDiscElevation - 1e-9);
      expect(deg(s.light)).toBeGreaterThanOrEqual(SUN.minLightElevation - 1e-9);
      expect(s.intensity).toBeGreaterThan(0);
      expect(s.intensity).toBeLessThanOrEqual(1);
      expect(s.moon).toBeGreaterThanOrEqual(0);
      expect(s.moon).toBeLessThanOrEqual(1);
    }));
  });

  it('night is moonlit and dimmer; the light moves smoothly through the day', () => {
    const night = sunState(0.5);
    expect(night.moon).toBe(1);
    expect(night.intensity).toBeLessThan(0.5);
    let prev = sunState(0);
    for (let i = 1; i <= 400; i++) {
      const s = sunState(i / 400);
      // no frame-to-frame jump at full strength: a big swing only ever happens while dim
      const turn = Math.acos(Math.min(1, dot(prev.light, s.light)));
      if (turn > 0.2) expect(Math.min(prev.intensity, s.intensity)).toBeLessThan(0.35);
      prev = s;
    }
    // and the cycle closes
    expect(dot(sunState(0).light, sunState(1).light)).toBeCloseTo(1, 6);
  });
});

describe('sun to moon hand-over', () => {
  it('the key light turns smoothly: under 1.5 degrees per frame at 60 fps over a 420 s day', () => {
    const frame = 1 / (420 * 60);
    const minDot = Math.cos((1.5 * Math.PI) / 180);
    let worst = 1;
    for (let p = 0; p < 1; p += frame) worst = Math.min(worst, dot(sunState(p).light, sunState(p + frame).light));
    expect(worst).toBeGreaterThan(minDot);
  });
});
