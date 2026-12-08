import { describe, expect, it } from 'vitest';
import { BOXES, CRATES, PAD_HEIGHT, RIFT_SITES, START, canalZ, heightAt, pushOut, segmentBlocked, inBounds } from '../src/core/map';

describe('map layout', () => {
  it('has enough crates, a vault, and sunken canal stashes', () => {
    expect(CRATES.length).toBeGreaterThanOrEqual(30);
    expect(CRATES.filter((c) => c.vault)).toHaveLength(1);
    expect(CRATES.some((c) => c.tier === 2 && heightAt(c.x, c.z) < -1)).toBe(true);
  });

  it('no crate sits inside a building', () => {
    for (const c of CRATES) {
      if (c.vault) continue;
      expect(BOXES.some((b) => Math.abs(c.x - b.x) < b.hw && Math.abs(c.z - b.z) < b.hd)).toBe(false);
    }
  });

  it('the start and every rift site are free, dry pads', () => {
    for (const p of [START, ...RIFT_SITES]) {
      expect(inBounds(p.x, p.z)).toBe(true);
      expect(BOXES.some((b) => Math.abs(p.x - b.x) < b.hw + 1 && Math.abs(p.z - b.z) < b.hd + 1)).toBe(false);
      expect(heightAt(p.x, p.z)).toBeCloseTo(PAD_HEIGHT, 1);
    }
  });

  it('the canal is a real low strip', () => {
    for (let x = -80; x <= 80; x += 20) expect(heightAt(x, canalZ(x))).toBeLessThan(-1.5);
  });

  it('pushOut moves a circle out of a box and keeps it in bounds', () => {
    const b = BOXES[0];
    const r = pushOut(b.x, b.z, 0.5);
    expect(r.hit).toBe(true);
    expect(Math.abs(r.x - b.x) >= b.hw + 0.5 - 1e-6 || Math.abs(r.z - b.z) >= b.hd + 0.5 - 1e-6).toBe(true);
    const edge = pushOut(500, -500, 0.5);
    expect(Math.abs(edge.x)).toBeLessThanOrEqual(96);
  });

  it('segments through a building are blocked and open ground is not', () => {
    const b = BOXES.find((x) => x.kind === 'building')!;
    expect(segmentBlocked(b.x - b.hw - 3, b.z, b.x + b.hw + 3, b.z)).toBe(true);
    expect(segmentBlocked(START.x, START.z, START.x + 3, START.z)).toBe(false);
  });
});
