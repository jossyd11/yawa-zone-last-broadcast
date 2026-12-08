import type { TreeQuality } from './trees';

/**
 * The graphics tiers as data. The renderer and the auto-scaler read this table; nothing else
 * decides what a tier means. Tiers are ordered best to worst in `QUALITY_ORDER`.
 */
export type Quality = 'low' | 'medium' | 'high';
export const QUALITY_ORDER: readonly Quality[] = ['high', 'medium', 'low'];

/** Blades at density 1 (what `Grass` allocates); per-tier counts below are fractions of this. */
export const GRASS_BASE_COUNT = 52000;

export interface QualityTierConfig {
  /** Upper bound on `devicePixelRatio`. */
  pixelRatioCap: number;
  /** Sun shadow map edge in pixels; 0 turns shadows off. */
  shadowMapSize: number;
  trees: TreeQuality;
  grassBlades: number;
  /** Particle and ring density multiplier. */
  fxDensity: number;
  bloom: boolean;
  /** Model detail: 0 = full, 1 = reduced. */
  modelLod: 0 | 1;
  /** Distance inside which full-detail props draw, and past which nothing draws. */
  propNear: number;
  propFar: number;
  /** Most hostiles alive at once. */
  maxEnemies: number;
  /** Fire particle caps. Low draws only the burn map. */
  fire: { flames: number; sparks: number; smoke: number };
}

export const QUALITY_TIERS: Record<Quality, QualityTierConfig> = {
  high: { pixelRatioCap: 2, shadowMapSize: 2048, trees: 'high', grassBlades: 30000, fxDensity: 1, bloom: true, modelLod: 0, propNear: 70, propFar: 200, maxEnemies: 40,
    fire: { flames: 160, sparks: 192, smoke: 48 } },
  medium: { pixelRatioCap: 1.5, shadowMapSize: 1024, trees: 'medium', grassBlades: 12000, fxDensity: 0.75, bloom: true, modelLod: 1, propNear: 36, propFar: 135, maxEnemies: 28,
    fire: { flames: 96, sparks: 96, smoke: 0 } },
  low: { pixelRatioCap: 1, shadowMapSize: 0, trees: 'low', grassBlades: 4000, fxDensity: 0.5, bloom: false, modelLod: 1, propNear: 0, propFar: 90, maxEnemies: 18,
    fire: { flames: 0, sparks: 0, smoke: 0 } },
};

/** Bloom settings: threshold 0.85, strength 0.6. */
export const BLOOM = { strength: 0.6, radius: 0.5, threshold: 0.85 } as const;

/** Next tier down from `q`, or `q` itself at the bottom. Used by the frame-rate watcher. */
export function nextLowerQuality(q: Quality): Quality {
  const i = QUALITY_ORDER.indexOf(q);
  return QUALITY_ORDER[Math.min(i + 1, QUALITY_ORDER.length - 1)];
}

/** Next tier up from `q`, or `q` itself at the top. */
export function nextHigherQuality(q: Quality): Quality {
  const i = QUALITY_ORDER.indexOf(q);
  return QUALITY_ORDER[Math.max(i - 1, 0)];
}

/** Parses a stored value, defaulting safely for anything unexpected. */
export function parseQuality(raw: string | null | undefined, fallback: Quality): Quality {
  return raw === 'low' || raw === 'medium' || raw === 'high' ? raw : fallback;
}
