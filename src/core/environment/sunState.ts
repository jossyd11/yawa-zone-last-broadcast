/**
 * One sun for the whole picture (pure, no Three.js). From the day phase it gives:
 *  - `light`: where the key light comes from (the sun by day, the moon at night), which shades
 *    the terrain, props, trees, water and glass and casts the shadows;
 *  - `disc`: where the visible sun sits in the sky, kept above the horizon, which places the sky
 *    glow, the sun sprite and the god rays.
 * By day the two are the same direction, so the glow, the shading and the shadows agree.
 * The day arc follows the clock in `daynight.ts`: golden hour at phase 0, sunset by 0.22, night
 * around 0.5 (moonlight), sunrise at 0.78, and the sun climbing back round to golden hour.
 * Tested in tests/sunState.test.ts.
 */
import { clamp } from '../math';

export type Vec3 = [number, number, number];

export interface SunState {
  /** Unit vector toward the key light (sun or moon). */
  light: Vec3;
  /** Unit vector toward the visible sun disc (the moon's place at night). */
  disc: Vec3;
  /** Elevation of the sun above the horizon in degrees (negative below it). */
  sunElevation: number;
  /** Key light strength multiplier (1 = the old fixed 1.25 light). */
  intensity: number;
  /** 0 by day, 1 when the moon is the key light. */
  moon: number;
}

/** Azimuth is measured like headings in the game: 0 toward +z, 90 degrees toward +x. */
interface Key { at: number; az: number; el: number }

/**
 * The sun's path through the day phase. Golden hour sits ahead of the default camera (it looks
 * toward -z), low over the city: the shadows run back toward the viewer.
 */
const SUN_PATH: Key[] = [
  { at: 0, az: 205, el: 21 },
  { at: 0.1, az: 212, el: 11 },
  { at: 0.2, az: 218, el: 1 },
  { at: 0.24, az: 222, el: -6 },
  { at: 0.74, az: 28, el: -6 },
  { at: 0.78, az: 36, el: 2 },
  { at: 0.86, az: 105, el: 46 },
  { at: 0.94, az: 175, el: 38 },
  { at: 1, az: 205, el: 21 },
];

/** The moon at night: high in the east-south-east, drifting west. */
const MOON = { azFrom: 140, azTo: 100, el: 38 };

export const SUN = {
  /** The key light never comes from lower than this, so shadows stay a sane length. */
  minLightElevation: 12,
  /** The disc is drawn at least this far above the horizon. */
  minDiscElevation: 2,
  /** Moonlight strength relative to the day sun. */
  moonIntensity: 0.42,
} as const;

const rad = (d: number): number => (d * Math.PI) / 180;

function dirOf(azDeg: number, elDeg: number): Vec3 {
  const a = rad(azDeg);
  const e = rad(elDeg);
  const c = Math.cos(e);
  return [Math.sin(a) * c, Math.sin(e), Math.cos(a) * c];
}

/** Shortest-way blend of two azimuths in degrees. */
function mixAz(a: number, b: number, t: number): number {
  let d = ((b - a + 540) % 360) - 180;
  if (d === -180) d = 180;
  return a + d * t;
}

function sunPath(phase: number): { az: number; el: number } {
  const p = ((phase % 1) + 1) % 1;
  for (let i = 0; i < SUN_PATH.length - 1; i++) {
    const a = SUN_PATH[i];
    const b = SUN_PATH[i + 1];
    if (p <= b.at) {
      const t = (p - a.at) / (b.at - a.at || 1);
      const s = t * t * (3 - 2 * t);
      return { az: mixAz(a.az, b.az, s), el: a.el + (b.el - a.el) * s };
    }
  }
  return { az: SUN_PATH[0].az, el: SUN_PATH[0].el };
}

const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The sun and key light for a day phase in 0..1 (wraps). */
export function sunState(phase: number): SunState {
  const p = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  const sun = sunPath(p);
  // how much the moon has taken over: across sunset and sunrise, while the sun is down
  const moon = 1 - smooth(-4, 3, sun.el);
  const nightT = clamp((p - 0.22) / (0.78 - 0.22), 0, 1);
  const moonAz = MOON.azFrom + (MOON.azTo - MOON.azFrom) * nightT;
  // the key light: the sun (never too low), crossing to the moon through a dim spell, so the
  // shadows do not swing round in full strength
  const sunLightEl = Math.max(SUN.minLightElevation, sun.el);
  // the direction slides from sun to moon across the dim spell instead of snapping at the middle
  const sunDir = dirOf(sun.az, sunLightEl);
  const moonDir = dirOf(moonAz, MOON.el);
  const m = smooth(0.3, 0.7, moon);
  const lx = sunDir[0] + (moonDir[0] - sunDir[0]) * m;
  const ly = sunDir[1] + (moonDir[1] - sunDir[1]) * m;
  const lz = sunDir[2] + (moonDir[2] - sunDir[2]) * m;
  const ll = Math.hypot(lx, ly, lz) || 1;
  const light: Vec3 = [lx / ll, ly / ll, lz / ll];
  const swap = 1 - Math.abs(moon - 0.5) * 2; // 1 right at the hand-over, 0 either side
  const dayI = 0.55 + 0.45 * smooth(0, 25, sun.el);
  const intensity = (dayI * (1 - moon) + SUN.moonIntensity * moon) * (1 - 0.75 * swap);
  const disc = moon < 0.5 ? dirOf(sun.az, Math.max(SUN.minDiscElevation, sun.el)) : dirOf(moonAz, MOON.el);
  return { light, disc, sunElevation: sun.el, intensity, moon };
}
