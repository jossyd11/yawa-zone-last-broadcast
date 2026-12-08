/**
 * Which graphics tier a device starts on (pure, no DOM). The player's saved choice always wins;
 * otherwise phones and other weak devices start on `low` and everything else on `medium`.
 * Data saver forces `low` and trims the pixel ratio and particles further. Tested in
 * tests/qualityDefaults.test.ts.
 */

export type Tier = 'low' | 'medium' | 'high';

/** What the browser tells us about the device (any of it may be missing). */
export interface DeviceHints {
  /** `(pointer: coarse)`: a touch screen is the main input. */
  coarsePointer: boolean;
  /** `navigator.deviceMemory` in GB (Chromium only, rounded, capped at 8). */
  deviceMemory?: number;
  /** `navigator.hardwareConcurrency`. */
  cores?: number;
  /** `navigator.connection.saveData`: the user asked the browser to save data. */
  saveData?: boolean;
}

export const DEVICE_THRESHOLDS = {
  /** Below this much memory (GB) a device starts on low. */
  lowMemoryGb: 4,
  /** Below this many logical cores a device starts on low. */
  lowCores: 4,
} as const;

/** Data saver: on top of the low tier, a smaller pixel ratio cap and half the particles. */
export const DATA_SAVER = {
  pixelRatioCap: 0.75,
  fxDensityScale: 0.5,
} as const;

export function parseTier(raw: string | null | undefined): Tier | null {
  return raw === 'low' || raw === 'medium' || raw === 'high' ? raw : null;
}

/** A phone, or a device short on memory or cores. Unknown values never count against it. */
export function isLowEndDevice(h: DeviceHints): boolean {
  const mem = h.deviceMemory;
  const cores = h.cores;
  return h.coarsePointer
    || (typeof mem === 'number' && Number.isFinite(mem) && mem > 0 && mem < DEVICE_THRESHOLDS.lowMemoryGb)
    || (typeof cores === 'number' && Number.isFinite(cores) && cores > 0 && cores < DEVICE_THRESHOLDS.lowCores);
}

/** The tier with no saved choice: `low` on weak devices, otherwise `medium`. */
export function defaultTier(h: DeviceHints): Tier {
  return isLowEndDevice(h) ? 'low' : 'medium';
}

/** Whether data saver is on: the saved setting ('1' or '0') wins, else the browser's save-data hint. */
export function dataSaverOn(saved: string | null | undefined, h: DeviceHints): boolean {
  if (saved === '1') return true;
  if (saved === '0') return false;
  return h.saveData === true;
}

/** The tier to start on. Data saver forces low; otherwise the saved choice wins over the default. */
export function startTier(saved: string | null | undefined, h: DeviceHints, dataSaver: boolean): Tier {
  if (dataSaver) return 'low';
  return parseTier(saved) ?? defaultTier(h);
}
