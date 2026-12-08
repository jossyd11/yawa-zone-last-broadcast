import type { TreeKind, TreeQuality } from './trees';

/**
 * Forest data: which tree variants exist, how often each is scattered, and how many trees each
 * quality tier gets. Data only; `Stage.buildForest` turns it into instanced meshes.
 *
 * Three acacia silhouettes (different seeds give different lean, limb count and canopy shape) and
 * one baobab. The baobab has weight 0 because baobabs are never scattered: they come from the
 * hand-placed anchors in the map layout so clearings and sightlines stay as tuned.
 */
export interface ForestVariant {
  kind: TreeKind;
  seed: number;
  /** Relative scatter weight among scattered variants. */
  weight: number;
}

export const FOREST_VARIANTS: readonly ForestVariant[] = [
  { kind: 'acacia', seed: 11, weight: 0.4 },
  { kind: 'acacia', seed: 23, weight: 0.3 },
  { kind: 'acacia', seed: 37, weight: 0.3 },
  { kind: 'baobab', seed: 5, weight: 0 },
];

/** Index of the baobab variant, used for the hand-placed layout anchors. */
export const BAOBAB_VARIANT = FOREST_VARIANTS.findIndex((v) => v.kind === 'baobab');

/** Scattered tree count per tier (baobab anchors are extra). */
export const TREE_COUNTS: Record<TreeQuality, number> = { low: 40, medium: 80, high: 120 };

export const FOREST_SCATTER = {
  seed: 13,
  /** Minimum metres between scattered trees. */
  minSpacing: 9,
  /** Metres around the player spawn kept free of scattered trees. */
  spawnClear: 16,
  /** Metres trimmed from each world edge so trunks never straddle the boundary. */
  edgeMargin: 20,
} as const;
