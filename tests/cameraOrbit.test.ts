import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CAMERA, CameraRig, orbitOffset, screenToWorld } from '../src/core/camera/cameraRig';

const settle = (r: CameraRig, s = 3) => { for (let i = 0; i < s * 60; i++) r.update(1 / 60, 0, 1); };

describe('free 360-degree camera orbit', () => {
  it('turning adds straight to the yaw, without the shoulder lag', () => {
    const r = new CameraRig();
    settle(r);
    r.turn(1.2);
    r.update(1 / 60, 0, 1);
    expect(r.yaw).toBeCloseTo(1.2, 6);
  });

  it('can go all the way round in either direction and stays finite', () => {
    fc.assert(fc.property(fc.array(fc.double({ min: -3, max: 3, noNaN: true }), { maxLength: 200 }), (turns) => {
      const r = new CameraRig();
      let total = 0;
      for (const t of turns) { r.turn(t); total += t; r.update(1 / 60, 0, 1); }
      expect(Number.isFinite(r.yaw)).toBe(true);
      expect(Math.abs(r.orbit)).toBeLessThanOrEqual(Math.PI + 1e-9);
      // same direction as the summed turn, modulo a full circle
      expect(Math.cos(r.orbit)).toBeCloseTo(Math.cos(total), 6);
      expect(Math.sin(r.orbit)).toBeCloseTo(Math.sin(total), 6);
    }));
  });

  it('a full turn brings the camera back to the same place', () => {
    const r = new CameraRig();
    settle(r);
    const a = orbitOffset(r.yaw, 18);
    for (let i = 0; i < 100; i++) { r.turn((Math.PI * 2) / 100); r.update(1 / 60, 0, 1); }
    const b = orbitOffset(r.yaw, 18);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
  });

  it('movement stays camera-relative at any orbit: "up the screen" points away from the lens', () => {
    fc.assert(fc.property(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), (turn) => {
      const r = new CameraRig();
      r.turn(turn);
      r.update(1 / 60, 0, 1, true);
      const up = screenToWorld(0, -1, r.yaw);
      const lens = orbitOffset(r.yaw, 1);
      // the lens sits behind the target, so screen-up is the opposite of the lens offset
      expect(up.x).toBeCloseTo(-lens.x, 6);
      expect(up.z).toBeCloseTo(-lens.z, 6);
    }));
  });

  it('recenter eases the orbit home the short way round', () => {
    const r = new CameraRig();
    r.turn(Math.PI * 1.75); // that is -0.25 pi the short way
    r.update(1 / 60, 0, 1);
    r.recenter();
    let maxAbs = 0;
    for (let i = 0; i < 120; i++) { r.update(1 / 60, 0, 1); maxAbs = Math.max(maxAbs, Math.abs(r.orbit)); }
    expect(maxAbs).toBeLessThan(Math.PI * 0.26);
    expect(r.orbit).toBe(0);
  });

  it('ignores junk input', () => {
    const r = new CameraRig();
    r.turn(NaN);
    r.turn(Infinity);
    r.update(1 / 60, 0, 1);
    expect(r.orbit).toBe(0);
    expect(CAMERA.orbitPerPixel).toBeGreaterThan(0);
  });
});

describe('camera reset for a new run', () => {
  it('drops the free orbit and the shoulder, and keeps the chosen zoom', () => {
    const r = new CameraRig();
    r.turn(2.4);
    r.swap();
    r.nudgeZoom(0.2);
    settle(r);
    const zoom = r.userZoom;
    r.reset();
    expect(r.orbit).toBe(0);
    expect(r.yaw).toBe(0);
    expect(r.side).toBe('center');
    expect(r.userZoom).toBe(zoom);
    settle(r);
    expect(Math.abs(r.yaw)).toBeLessThan(1e-6);
  });
});
