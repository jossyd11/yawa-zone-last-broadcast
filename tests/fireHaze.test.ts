import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FireField, HazeFinder, HAZE, type FireGround, type HazeSource } from '../src/core/fire';

/** Flat full-fuel field, 96 x 96 cells over ±24 m. */
function ground(size = 96, half = 24): FireGround {
  const n = size * size;
  return { size, half, baseFuel: new Float32Array(n).fill(1), height: new Float32Array(n) };
}

const slots = (n: number): HazeSource[] => Array.from({ length: n }, () => ({ x: 0, z: 0, r: 0, strength: 0 }));
const run = (f: FireField, s: number): void => { for (let t = 0; t < s; t += 1 / 15) f.step(1 / 15, {}); };

describe('heat haze sources', () => {
  it('finds nothing when nothing burns', () => {
    const f = new FireField(ground(), 1);
    expect(new HazeFinder(f.half, 4).find(f, slots(4))).toBe(0);
  });

  it('puts one column over one fire, near its centre, with strength in (0, 1]', () => {
    const f = new FireField(ground(), 3);
    f.ignite(4, -3, 2.5, 1);
    run(f, 1.2);
    const out = slots(4);
    const n = new HazeFinder(f.half, 4).find(f, out);
    expect(n).toBe(1);
    expect(Math.hypot(out[0].x - 4, out[0].z + 3)).toBeLessThan(5);
    expect(out[0].strength).toBeGreaterThan(0);
    expect(out[0].strength).toBeLessThanOrEqual(1);
    expect(out[0].r).toBeGreaterThanOrEqual(HAZE.minR);
    expect(out[0].r).toBeLessThanOrEqual(HAZE.maxR);
  });

  it('keeps two far-apart fires apart, hottest first', () => {
    const f = new FireField(ground(), 5);
    f.ignite(-15, -15, 3, 1);
    f.ignite(15, 15, 1.2, 1);
    run(f, 0.8);
    const out = slots(4);
    const n = new HazeFinder(f.half, 4).find(f, out);
    expect(n).toBe(2);
    expect(out[0].strength).toBeGreaterThanOrEqual(out[1].strength);
    expect(out[0].x).toBeLessThan(0);
  });

  it('never returns more than it was given room for, and every entry stays in range', () => {
    fc.assert(fc.property(
      fc.array(fc.record({ x: fc.double({ min: -20, max: 20, noNaN: true }), z: fc.double({ min: -20, max: 20, noNaN: true }) }), { minLength: 1, maxLength: 8 }),
      fc.integer({ min: 1, max: 4 }),
      fc.double({ min: 0, max: 6, noNaN: true }),
      (fires, room, t) => {
        const f = new FireField(ground(), 9);
        for (const p of fires) f.ignite(p.x, p.z, 1.5, 1);
        run(f, t);
        const out = slots(room);
        const finder = new HazeFinder(f.half, room);
        const n = finder.find(f, out);
        expect(n).toBeLessThanOrEqual(room);
        for (let i = 0; i < n; i++) {
          expect(out[i].strength).toBeGreaterThan(0);
          expect(out[i].strength).toBeLessThanOrEqual(1);
          expect(out[i].r).toBeGreaterThanOrEqual(HAZE.minR);
          expect(out[i].r).toBeLessThanOrEqual(HAZE.maxR);
        }
        // calling again on the same field gives the same answer (bins are cleared between calls)
        const again = slots(room);
        expect(finder.find(f, again)).toBe(n);
        for (let i = 0; i < n; i++) expect(again[i]).toEqual(out[i]);
      },
    ), { numRuns: 40 });
  });

  it('fades to nothing once the fire is out', () => {
    const f = new FireField(ground(), 11);
    f.ignite(0, 0, 2, 1);
    run(f, 20);
    expect(new HazeFinder(f.half, 4).find(f, slots(4))).toBe(0);
  });
});
