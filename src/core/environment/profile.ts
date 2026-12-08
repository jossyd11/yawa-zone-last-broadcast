/**
 * `EnvironmentProfile`: the whole look of a region as plain data (lighting, fog, sky, grade,
 * prop density), so regions can swap looks and cross-fade between them without any rendering
 * code knowing which region it is. Pure TypeScript, no Three.js: colours are linear-ish RGB
 * triples in 0..1 and the renderer converts them.
 */
export type Rgb = readonly [number, number, number];

export interface EnvironmentProfile {
  id: string;
  lighting: {
    sun: Rgb;
    /** Degrees above the horizon. */
    sunElevationDeg: number;
    sunIntensity: number;
    hemiSky: Rgb;
    hemiGround: Rgb;
    hemiIntensity: number;
    /** Cyan rim light on the player. */
    rim: Rgb;
  };
  fog: { color: Rgb; density: number };
  sky: { zenith: Rgb; horizon: Rgb };
  grade: { tint: Rgb; saturation: number; exposure: number };
  /** Multipliers on the tier's tree, grass and dust counts. */
  propDensity: { trees: number; grass: number; dust: number };
}

/** `#rrggbb` to an `Rgb` triple. Throws on malformed input so bad config fails loudly in tests. */
export function hex(h: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(h);
  if (!m) throw new Error(`bad colour ${h}`);
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// endpoints are returned exactly: `a + (b - a) * 1` is not always bit-identical to `b`, and a
// finished cross-fade must land precisely on its target profile
const mix = (a: number, b: number, t: number): number => (t <= 0 ? a : t >= 1 ? b : a + (b - a) * t);
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Linear blend of two profiles; `t` is clamped to 0..1. The result takes the nearer id. */
export function blendProfiles(a: EnvironmentProfile, b: EnvironmentProfile, tRaw: number): EnvironmentProfile {
  const t = Math.min(1, Math.max(0, Number.isFinite(tRaw) ? tRaw : 0));
  return {
    id: t < 0.5 ? a.id : b.id,
    lighting: {
      sun: mixRgb(a.lighting.sun, b.lighting.sun, t),
      sunElevationDeg: mix(a.lighting.sunElevationDeg, b.lighting.sunElevationDeg, t),
      sunIntensity: mix(a.lighting.sunIntensity, b.lighting.sunIntensity, t),
      hemiSky: mixRgb(a.lighting.hemiSky, b.lighting.hemiSky, t),
      hemiGround: mixRgb(a.lighting.hemiGround, b.lighting.hemiGround, t),
      hemiIntensity: mix(a.lighting.hemiIntensity, b.lighting.hemiIntensity, t),
      rim: mixRgb(a.lighting.rim, b.lighting.rim, t),
    },
    fog: { color: mixRgb(a.fog.color, b.fog.color, t), density: mix(a.fog.density, b.fog.density, t) },
    sky: { zenith: mixRgb(a.sky.zenith, b.sky.zenith, t), horizon: mixRgb(a.sky.horizon, b.sky.horizon, t) },
    grade: {
      tint: mixRgb(a.grade.tint, b.grade.tint, t),
      saturation: mix(a.grade.saturation, b.grade.saturation, t),
      exposure: mix(a.grade.exposure, b.grade.exposure, t),
    },
    propDensity: {
      trees: mix(a.propDensity.trees, b.propDensity.trees, t),
      grass: mix(a.propDensity.grass, b.propDensity.grass, t),
      dust: mix(a.propDensity.dust, b.propDensity.dust, t),
    },
  };
}
