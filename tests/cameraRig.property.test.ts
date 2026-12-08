import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CAMERA, CameraRig, combatEngage, orbitOffset, screenToWorld, sideYaw, smoothDamp, swapSide, type CameraSide } from '../src/core/camera/cameraRig';

describe('camera side', () => {
  it('swapping goes center to right, then flips between the shoulders, and never returns to center by itself', () => {
    expect(swapSide('center')).toBe('right');
    expect(swapSide('right')).toBe('left');
    expect(swapSide('left')).toBe('right');
    let s: CameraSide = 'center';
    for (let i = 0; i < 20; i++) { s = swapSide(s); expect(s).not.toBe('center'); }
  });

  it('the two shoulders mirror each other', () => {
    expect(sideYaw('left')).toBe(-sideYaw('right'));
    expect(sideYaw('center')).toBe(0);
    expect(Math.abs(sideYaw('right'))).toBe(CAMERA.sideYaw);
  });
});

describe('smoothDamp', () => {
  it('reaches its target without overshooting, from any start, at any frame rate', () => {
    fc.assert(fc.property(fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -3, max: 3, noNaN: true }), fc.constantFrom(20, 30, 60, 144, 240), (from, to, fps) => {
      let v = 0;
      let x = from;
      const lo = Math.min(from, to) - 1e-9;
      const hi = Math.max(from, to) + 1e-9;
      for (let i = 0; i < fps * 2; i++) {
        const r = smoothDamp(x, to, v, 0.28, 1 / fps);
        x = r.value; v = r.velocity;
        expect(x).toBeGreaterThanOrEqual(lo);
        expect(x).toBeLessThanOrEqual(hi);
      }
      expect(Math.abs(x - to)).toBeLessThan(0.01);
    }));
  });

  it('takes the same time at every frame rate (it does not speed up on a fast machine)', () => {
    const settle = (fps: number): number => {
      let x = 0; let v = 0;
      for (let i = 1; i <= fps; i++) { const r = smoothDamp(x, 1, v, 0.28, 1 / fps); x = r.value; v = r.velocity; if (Math.abs(x - 1) < 0.02) return i / fps; }
      return 1;
    };
    const times = [20, 30, 60, 144, 240].map(settle);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(0.08);
  });

  it('ignores bad frame times and leaves state alone', () => {
    for (const dt of [NaN, -1, 0, Infinity]) expect(smoothDamp(0.4, 1, 0.2, 0.3, dt)).toEqual({ value: 0.4, velocity: 0.2 });
  });
});

describe('screen-to-world movement (so "up" stays up the screen on either shoulder)', () => {
  it('is the identity at yaw 0 and never changes the length of the input', () => {
    expect(screenToWorld(0.3, -0.8, 0)).toEqual({ x: 0.3, z: -0.8 });
    fc.assert(fc.property(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (x, z, yaw) => {
      const r = screenToWorld(x, z, yaw);
      expect(Math.hypot(r.x, r.z)).toBeCloseTo(Math.hypot(x, z), 9);
    }));
  });

  it('pressing up moves directly away from the camera, whatever the orbit angle', () => {
    fc.assert(fc.property(fc.double({ min: -1.2, max: 1.2, noNaN: true }), (yaw) => {
      const up = screenToWorld(0, -1, yaw);
      const cam = orbitOffset(yaw, 10); // camera offset from the target
      const dot = (up.x * cam.x + up.z * cam.z) / 10;
      expect(dot).toBeCloseTo(-1, 9); // exactly opposite the camera's offset
    }));
  });

  it('pressing right moves to the right of the screen on both shoulders (mirror symmetry)', () => {
    const l = screenToWorld(1, 0, -CAMERA.sideYaw);
    const r = screenToWorld(1, 0, CAMERA.sideYaw);
    expect(l.x).toBeCloseTo(r.x, 9);
    expect(l.z).toBeCloseTo(-r.z, 9);
  });
});

describe('CameraRig', () => {
  it('glides to the other shoulder in about a third of a second, never overshooting the target', () => {
    const cam = new CameraRig();
    cam.swap(); // right
    let t = 0;
    let maxYaw = 0;
    while (t < 1.5) { cam.update(1 / 60, 0, 1); maxYaw = Math.max(maxYaw, cam.yaw); t += 1 / 60; }
    expect(cam.yaw).toBeCloseTo(CAMERA.sideYaw, 2);
    expect(maxYaw).toBeLessThanOrEqual(CAMERA.sideYaw + 1e-9);
    // now flip to the left: the sweep goes all the way across and settles
    cam.swap();
    for (let i = 0; i < 120; i++) cam.update(1 / 60, 0, 1);
    expect(cam.yaw).toBeCloseTo(-CAMERA.sideYaw, 2);
    expect(cam.side).toBe('left');
  });

  it('the yaw stays within the shoulder angle plus the aim lean, for any inputs', () => {
    fc.assert(fc.property(
      fc.array(fc.record({ swap: fc.boolean(), lean: fc.double({ min: -5, max: 5 }), dt: fc.double({ min: 0, max: 0.2 }) }), { maxLength: 200 }),
      (steps) => {
        const cam = new CameraRig();
        const limit = CAMERA.sideYaw + CAMERA.aimLeanMax + 1e-6;
        for (const s of steps) {
          if (s.swap) cam.swap();
          cam.update(s.dt, s.lean, 1);
          expect(Math.abs(cam.yaw)).toBeLessThanOrEqual(limit);
          expect(Number.isFinite(cam.yaw)).toBe(true);
        }
      },
    ));
  });

  it('zoom is clamped to its range however hard the wheel is spun', () => {
    const cam = new CameraRig();
    for (let i = 0; i < 100; i++) cam.nudgeZoom(10);
    expect(cam.userZoom).toBe(CAMERA.zoomMax);
    for (let i = 0; i < 100; i++) cam.nudgeZoom(-10);
    expect(cam.userZoom).toBe(CAMERA.zoomMin);
    cam.nudgeZoom(NaN);
    expect(cam.userZoom).toBe(CAMERA.zoomMin);
  });

  it('impulses are capped, ease away on their own, and a pile of hits cannot wrench the view', () => {
    const cam = new CameraRig();
    for (let i = 0; i < 50; i++) cam.impulse(-4, 0.05);
    expect(cam.fov).toBeGreaterThanOrEqual(-CAMERA.maxFovImpulse);
    expect(Math.abs(cam.roll)).toBeLessThanOrEqual(CAMERA.maxRollImpulse);
    for (let i = 0; i < 120; i++) cam.update(1 / 60, 0, 1);
    expect(Math.abs(cam.fov)).toBeLessThan(0.01);
    expect(Math.abs(cam.roll)).toBeLessThan(0.001);
  });

  it('instant mode (reduced motion) lands on the target in one update', () => {
    const cam = new CameraRig();
    cam.swap();
    cam.update(1 / 60, 0, 1, true);
    expect(cam.yaw).toBe(CAMERA.sideYaw);
  });

  it('recenter returns to the default view', () => {
    const cam = new CameraRig();
    cam.swap();
    cam.recenter();
    for (let i = 0; i < 120; i++) cam.update(1 / 60, 0, 1);
    expect(cam.yaw).toBeCloseTo(0, 2);
  });
});

describe('combat framing', () => {
  it('is full up close, nothing far away, and ramps smoothly and monotonically between', () => {
    expect(combatEngage(0)).toBe(1);
    expect(combatEngage(4)).toBe(1);
    expect(combatEngage(16)).toBe(0);
    expect(combatEngage(60)).toBe(0);
    expect(combatEngage(10)).toBeCloseTo(0.5, 9);
    fc.assert(fc.property(fc.double({ min: 0, max: 40, noNaN: true }), fc.double({ min: 0, max: 40, noNaN: true }), (a, b) => {
      const lo = Math.min(a, b); const hi = Math.max(a, b);
      expect(combatEngage(lo)).toBeGreaterThanOrEqual(combatEngage(hi)); // nearer is never weaker
      expect(combatEngage(a)).toBeGreaterThanOrEqual(0);
      expect(combatEngage(a)).toBeLessThanOrEqual(1);
    }));
  });

  it('treats no enemy and junk input as no fight', () => {
    for (const d of [Infinity, NaN, -Infinity]) expect(combatEngage(d)).toBe(0);
  });
});
