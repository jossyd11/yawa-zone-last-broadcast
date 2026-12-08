/**
 * Camera maths, pure and tested. The game's camera orbits its target at a fixed height and
 * distance; this module owns everything that moves it smoothly: the shoulder side (left, center,
 * right), a critically-damped follow so nothing snaps or overshoots, short impulses (a punch of
 * field of view, a roll) that die away on their own, and the matching rotation of movement input
 * so "up" always means up the screen no matter which side the camera is on.
 */
import { clamp } from '../math';

export type CameraSide = 'left' | 'center' | 'right';

export const CAMERA = {
  /** Orbit angle of a shoulder camera, radians (about 34 degrees). */
  sideYaw: 0.6,
  /** Seconds the side swap takes to settle; short enough to feel like a snap, smooth enough not to jar. */
  swapSmoothTime: 0.28,
  /** Extra yaw the camera leans toward where the player is aiming while riding, at most this. */
  aimLeanMax: 0.22,
  zoomMin: 0.7,
  zoomMax: 1.45,
  /** Free orbit: radians per pixel of mouse or CAM-button drag. */
  orbitPerPixel: 0.006,
  /** Free orbit: radians per second while a turn key is held. */
  orbitKeyRate: 2.2,
  /** How fast recenter eases the free orbit home, 1/s. */
  orbitHomeRate: 7,
  /** Largest field-of-view and roll impulses, so a stack of hits can never wrench the view. */
  maxFovImpulse: 9,
  maxRollImpulse: 0.09,
} as const;

/**
 * How strongly the camera should frame a fight, 0..1, from the distance to the nearest hunting
 * enemy: full strength inside `near` metres, none beyond `far`, and a smooth linear ramp between.
 * Infinity (no enemy) or junk gives 0. The camera eases toward this, so framing never snaps.
 */
export function combatEngage(nearestDistance: number, near = 4, far = 16): number {
  if (!Number.isFinite(nearestDistance)) return 0;
  return clamp(1 - (nearestDistance - near) / Math.max(0.0001, far - near), 0, 1);
}

/** The yaw a side corresponds to. Left is negative. */
export function sideYaw(side: CameraSide): number {
  return side === 'left' ? -CAMERA.sideYaw : side === 'right' ? CAMERA.sideYaw : 0;
}

/** Pressing the swap key: from center go to the right shoulder, otherwise flip to the other side. */
export function swapSide(side: CameraSide): CameraSide {
  return side === 'right' ? 'left' : 'right';
}

/**
 * Critically damped smoothing (the spring that reaches its target as fast as possible without
 * overshooting). Frame-rate independent and stable for any `dt`. Returns the new value and velocity.
 */
export function smoothDamp(current: number, target: number, velocity: number, smoothTime: number, dt: number): { value: number; velocity: number } {
  if (!Number.isFinite(dt) || dt <= 0) return { value: current, velocity };
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  const newVelocity = (velocity - omega * temp) * exp;
  const value = target + (change + temp) * exp;
  return { value, velocity: newVelocity };
}

/**
 * Rotates a screen-space movement vector (x right, z down the screen, so up is z = -1) into world
 * space for a camera orbited by `yaw`. At yaw 0 it is the identity. The length never changes.
 */
export function screenToWorld(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

/** Horizontal camera offset from its target for an orbit of `yaw` at distance `dist`. */
export function orbitOffset(yaw: number, dist: number): { x: number; z: number } {
  return { x: Math.sin(yaw) * dist, z: Math.cos(yaw) * dist };
}

/**
 * The follow camera's orbit, zoom and impulses. The game feeds it targets each frame and reads
 * the smoothed values back. It has no knowledge of Three.js.
 */
export class CameraRig {
  side: CameraSide = 'center';
  /** Orbit yaw actually used: the smoothed shoulder and aim lean, plus the free orbit. */
  yaw = 0;
  private baseYaw = 0;
  private yawV = 0;
  /**
   * Free orbit the player turns all the way round (mouse drag, turn keys, the CAM button on
   * touch), radians. Applied directly, without the shoulder smoothing, so a drag tracks the hand.
   */
  orbit = 0;
  private homing = false;
  /** Smoothed zoom multiplier. */
  zoom = 1;
  private zoomV = 0;
  /** Zoom the player has chosen with the wheel; multiplies the situational zoom. */
  userZoom = 1;
  private fovImpulse = 0;
  private rollImpulse = 0;

  /** Flips to the other shoulder (or to the right from center). Returns the new side. */
  swap(): CameraSide {
    this.side = swapSide(this.side);
    return this.side;
  }

  /** Back to the default over-the-top view; the free orbit eases home the short way round. */
  recenter(): void {
    this.side = 'center';
    this.homing = true;
  }

  /** A new run: no free orbit, centered, settled (the player's chosen wheel zoom is kept). */
  reset(): void {
    this.side = 'center';
    this.yaw = this.baseYaw = this.yawV = 0;
    this.orbit = 0;
    this.homing = false;
    this.fovImpulse = this.rollImpulse = 0;
  }

  /** Turns the free orbit by `rad` (any amount, so the view can go all the way round). */
  turn(rad: number): void {
    if (!Number.isFinite(rad) || rad === 0) return;
    this.orbit += rad;
    this.homing = false;
  }

  /** Wheel input: a positive amount zooms out. Clamped, so it can never lose the player. */
  nudgeZoom(amount: number): void {
    if (!Number.isFinite(amount)) return;
    this.userZoom = clamp(this.userZoom + amount, CAMERA.zoomMin, CAMERA.zoomMax);
  }

  /** A short kick: `fov` degrees (negative pushes in) and `roll` radians. Both ease away by themselves. */
  impulse(fov: number, roll: number): void {
    if (Number.isFinite(fov)) this.fovImpulse = clamp(this.fovImpulse + fov, -CAMERA.maxFovImpulse, CAMERA.maxFovImpulse);
    if (Number.isFinite(roll)) this.rollImpulse = clamp(this.rollImpulse + roll, -CAMERA.maxRollImpulse, CAMERA.maxRollImpulse);
  }

  get fov(): number {
    return this.fovImpulse;
  }

  get roll(): number {
    return this.rollImpulse;
  }

  /**
   * Advances one frame. `aimLean` is -1..1 for how far the player aims to one side of his heading while
   * riding (0 on foot); `zoomTarget` is the situational zoom (wider when fast); `instant` skips the
   * smoothing (reduced motion, or a teleport).
   */
  update(dt: number, aimLean: number, zoomTarget: number, instant = false): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const lean = clamp(Number.isFinite(aimLean) ? aimLean : 0, -1, 1) * CAMERA.aimLeanMax;
    const yawTarget = sideYaw(this.side) + lean;
    const y = smoothDamp(this.baseYaw, yawTarget, this.yawV, CAMERA.swapSmoothTime, dt);
    const z = smoothDamp(this.zoom, clamp(zoomTarget, 0.5, 3) * this.userZoom, this.zoomV, 0.5, dt);
    this.baseYaw = instant ? yawTarget : y.value;
    this.yawV = instant ? 0 : y.velocity;
    // keep the free orbit within one turn (only its sine and cosine matter), and ease it home
    // the short way after a recenter
    const TAU = Math.PI * 2;
    this.orbit -= Math.round(this.orbit / TAU) * TAU;
    if (this.homing) {
      this.orbit *= instant ? 0 : Math.exp(-CAMERA.orbitHomeRate * dt);
      if (Math.abs(this.orbit) < 1e-3) { this.orbit = 0; this.homing = false; }
    }
    this.yaw = this.baseYaw + this.orbit;
    this.zoom = z.value;
    this.zoomV = z.velocity;
    // impulses decay exponentially, so they always end and never accumulate
    const k = Math.exp(-7 * dt);
    this.fovImpulse *= k;
    this.rollImpulse *= k;
  }
}
