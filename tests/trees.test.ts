import { describe, expect, it } from 'vitest';
import { buildTree, scatterPlacements, type TreeKind, type TreeQuality } from '../src/render/trees';
import { BAOBAB_VARIANT, FOREST_SCATTER, FOREST_VARIANTS, TREE_COUNTS } from '../src/render/forestConfig';

describe('trees', () => {
  for (const kind of ['acacia', 'baobab'] as const satisfies readonly TreeKind[]) {
    for (const q of ['low', 'medium', 'high'] as const satisfies readonly TreeQuality[]) {
      it(`builds valid ${kind} geometry at ${q}`, () => {
        const v = buildTree(kind, 42, q);
        for (const g of [v.trunk, v.foliage]) {
          const pos = g.getAttribute('position').array as Float32Array;
          expect(pos.length).toBeGreaterThan(0);
          expect(Array.from(pos).every(Number.isFinite)).toBe(true);
          const normal = g.getAttribute('normal').array as Float32Array;
          expect(Array.from(normal).every(Number.isFinite)).toBe(true);
        }
        expect(v.trunk.index!.count / 3).toBeLessThan(6000);
        expect(v.foliage.index!.count / 3).toBeLessThan(6000);
      });
    }
  }

  it('keeps the clear zone free and respects minimum spacing', () => {
    const clear = { x: 0, z: 0, r: 16 };
    const placements = scatterPlacements(60, { x: 0, z: 0, w: 200, d: 200 }, [0.5, 0.5], 7, 9, clear);
    for (const p of placements) {
      expect(Math.hypot(p.x - clear.x, p.z - clear.z)).toBeGreaterThanOrEqual(clear.r);
    }
    for (let i = 0; i < placements.length; i++) {
      for (let j = i + 1; j < placements.length; j++) {
        expect(Math.hypot(placements[i].x - placements[j].x, placements[i].z - placements[j].z)).toBeGreaterThanOrEqual(9 - 1e-9);
      }
    }
  });

  it('is deterministic for a given seed', () => {
    const a = scatterPlacements(30, { x: 0, z: 0, w: 100, d: 100 }, [0.6, 0.4], 99, 5, { x: 0, z: 0, r: 10 });
    const b = scatterPlacements(30, { x: 0, z: 0, w: 100, d: 100 }, [0.6, 0.4], 99, 5, { x: 0, z: 0, r: 10 });
    expect(a).toEqual(b);
  });

  it('every configured forest variant builds within the triangle budget at every tier', () => {
    for (const v of FOREST_VARIANTS) {
      for (const q of ['low', 'medium', 'high'] as const) {
        const t = buildTree(v.kind, v.seed, q);
        expect(t.trunk.index!.count / 3).toBeLessThan(6000);
        expect(t.foliage.index!.count / 3).toBeLessThan(6000);
      }
    }
  });

  it('forest config: three acacias and one baobab, tier counts as specified', () => {
    expect(FOREST_VARIANTS.filter((v) => v.kind === 'acacia')).toHaveLength(3);
    expect(FOREST_VARIANTS.filter((v) => v.kind === 'baobab')).toHaveLength(1);
    expect(TREE_COUNTS).toEqual({ low: 40, medium: 80, high: 120 });
    expect(FOREST_SCATTER.spawnClear).toBeGreaterThanOrEqual(14);
  });

  it('never scatters a zero-weight variant (the baobab is placed from layout anchors only)', () => {
    const weights = FOREST_VARIANTS.map((v) => v.weight);
    const placements = scatterPlacements(120, { x: 0, z: 0, w: 400, d: 400 }, weights, FOREST_SCATTER.seed, FOREST_SCATTER.minSpacing, { x: 0, z: 0, r: FOREST_SCATTER.spawnClear });
    expect(placements.length).toBeGreaterThan(0);
    for (const p of placements) expect(p.variant).not.toBe(BAOBAB_VARIANT);
  });

  it('only ever picks a variant index within range', () => {
    const placements = scatterPlacements(40, { x: 0, z: 0, w: 150, d: 150 }, [0.3, 0.3, 0.4], 3, 6, { x: 0, z: 0, r: 5 });
    for (const p of placements) {
      expect(p.variant).toBeGreaterThanOrEqual(0);
      expect(p.variant).toBeLessThan(3);
    }
  });
});
