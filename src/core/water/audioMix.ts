/**
 * How loud the waterfall is and where it sits in the stereo field, from the listener (pure).
 * The roar falls off with distance like a large source (no blow-up up close), loses its highs
 * far away, and pans by the angle between the camera's right and the direction to the falls.
 */
export interface Listener { x: number; y: number; z: number; rightX: number; rightZ: number }

export const FALLS_AUDIO = {
  /** Distance (m) at which the roar is at half volume. */
  half: 14,
  /** Silent (skipped) beyond this. */
  maxDist: 110,
  /** Low-pass corner up close and far away (Hz). */
  nearHz: 5200,
  farHz: 650,
} as const;

export interface FallsMix { gain: number; pan: number; lowpass: number }

/** Fills and returns `out` (no allocation). */
export function fallsMix(l: Listener, src: { x: number; y: number; z: number }, out: FallsMix = { gain: 0, pan: 0, lowpass: 0 }): FallsMix {
  const dx = src.x - l.x, dy = src.y - l.y, dz = src.z - l.z;
  const d = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(d) || d >= FALLS_AUDIO.maxDist) { out.gain = 0; out.pan = 0; out.lowpass = FALLS_AUDIO.farHz; return out; }
  const k = d / FALLS_AUDIO.half;
  const edge = 1 - Math.max(0, (d - FALLS_AUDIO.maxDist * 0.7) / (FALLS_AUDIO.maxDist * 0.3));
  const gain = (1 / (1 + k * k)) * edge;
  const hd = Math.hypot(dx, dz);
  const rl = Math.hypot(l.rightX, l.rightZ) || 1;
  // straight ahead or right on top of it: centred; fully to one side: mostly in that ear
  const pan = hd > 1e-3 ? Math.max(-1, Math.min(1, ((dx * l.rightX + dz * l.rightZ) / (hd * rl)) * 0.85 * Math.min(1, hd / 3))) : 0;
  const t = Math.min(1, d / 60);
  const lowpass = FALLS_AUDIO.nearHz * Math.pow(FALLS_AUDIO.farHz / FALLS_AUDIO.nearHz, t);
  out.gain = gain; out.pan = pan; out.lowpass = lowpass;
  return out;
}
