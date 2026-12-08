import { hex, type EnvironmentProfile } from './profile';

/**
 * Profile registry. Values for the golden savanna come straight from the quality bar
 * (sun #ffcf8a at about 21 degrees, hemisphere #ffd9a8 over #3a2a1e at 0.6, fog #f2c48a at 0.012,
 * sky #2a3b6b to #ffb26b). The other entries give regions distinct looks; more are added with
 * the region data in Phase G.
 */
const CYAN_RIM = hex('#19e3c9');

export const PROFILES: Record<string, EnvironmentProfile> = {
  'golden-savanna': {
    id: 'golden-savanna',
    lighting: { sun: hex('#ffcf8a'), sunElevationDeg: 21, sunIntensity: 1.25, hemiSky: hex('#ffd9a8'), hemiGround: hex('#3a2a1e'), hemiIntensity: 0.6, rim: CYAN_RIM },
    fog: { color: hex('#f2c48a'), density: 0.012 },
    sky: { zenith: hex('#2a3b6b'), horizon: hex('#ffb26b') },
    grade: { tint: [1, 0.96, 0.9], saturation: 1.05, exposure: 0.92 },
    propDensity: { trees: 1, grass: 1, dust: 1 },
  },
  'campus-lab': {
    id: 'campus-lab',
    lighting: { sun: hex('#d8e6ff'), sunElevationDeg: 35, sunIntensity: 1.0, hemiSky: hex('#bcd2ff'), hemiGround: hex('#1c2230'), hemiIntensity: 0.55, rim: CYAN_RIM },
    fog: { color: hex('#9db4d8'), density: 0.014 },
    sky: { zenith: hex('#1c2a52'), horizon: hex('#8fb0e0') },
    grade: { tint: [0.94, 0.98, 1], saturation: 0.95, exposure: 0.9 },
    propDensity: { trees: 0.3, grass: 0.4, dust: 0.5 },
  },
  'violet-burrow': {
    id: 'violet-burrow',
    lighting: { sun: hex('#ff9a5a'), sunElevationDeg: 18, sunIntensity: 0.9, hemiSky: hex('#c78bff'), hemiGround: hex('#241030'), hemiIntensity: 0.5, rim: hex('#ff7a3a') },
    fog: { color: hex('#3a1f52'), density: 0.02 },
    sky: { zenith: hex('#120a24'), horizon: hex('#7a3aa8') },
    grade: { tint: [1, 0.92, 1], saturation: 1.1, exposure: 0.88 },
    propDensity: { trees: 0, grass: 0.1, dust: 1.4 },
  },
};

export const DEFAULT_PROFILE_ID = 'golden-savanna';
