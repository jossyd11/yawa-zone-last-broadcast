import { describe, expect, it } from 'vitest';
import { applyRaid, buyUpgrade, newMeta, parseMeta, setLoadoutSlot, toggleFrequency } from '../src/core/meta';
import { statsFor, UPGRADES } from '../src/core/upgrades';
import { GUNS, TOOLS, WEAPON_COUNT } from '../src/core/weapons';
import { lootMultiplier, activeCombo } from '../src/core/frequencies';
import { carriedValue, keepFraction } from '../src/core/loot';

describe('arsenal', () => {
  it('has 6 to 8 weapons and tools', () => {
    expect(WEAPON_COUNT).toBeGreaterThanOrEqual(6);
    expect(WEAPON_COUNT).toBeLessThanOrEqual(8);
    expect(Object.keys(GUNS).length + Object.keys(TOOLS).length).toBe(WEAPON_COUNT);
  });
});

describe('meta save', () => {
  it('parses garbage into a valid default', () => {
    expect(parseMeta(null)).toEqual(newMeta());
    expect(parseMeta('x')).toEqual(newMeta());
    const m = parseMeta({ salvage: -5, upgrades: { vitality: 99, nope: 3 }, loadout: ['longwave', 'rattler'], frequencies: ['fire', 'flood', 'storm'] });
    expect(m.salvage).toBe(0);
    expect(m.upgrades.vitality).toBe(3);
    expect(m.loadout).toEqual([null, null]);
    expect(m.frequencies).toHaveLength(1);
  });

  it('buys upgrades, spends salvage, and refuses when poor or maxed', () => {
    let m = { ...newMeta(), salvage: 100 };
    const r = buyUpgrade(m, 'vitality');
    expect(r.ok).toBe(true);
    if (r.ok) { m = r.meta; expect(m.salvage).toBe(40); expect(statsFor(m.upgrades).maxHp).toBe(140); }
    const poor = buyUpgrade(m, 'vitality');
    expect(poor).toEqual({ ok: false, reason: 'poor' });
    const maxed = buyUpgrade({ ...m, salvage: 9999, upgrades: { ear: 1 } }, 'ear');
    expect(maxed).toEqual({ ok: false, reason: 'maxed' });
  });

  it('a bought gun lands in a free slot and cannot be duplicated', () => {
    const r = buyUpgrade({ ...newMeta(), salvage: 500 }, 'gun_chatter');
    expect(r.ok && r.meta.loadout[0]).toBe('chatter');
    if (r.ok) {
      const dup = setLoadoutSlot(r.meta, 1, 'chatter');
      expect(dup.loadout).toEqual([null, 'chatter']);
      expect(setLoadoutSlot(r.meta, 0, 'longwave').loadout[0]).toBe('chatter');
    }
  });

  it('frequency slots follow the tuner upgrade', () => {
    let m = newMeta();
    m = toggleFrequency(m, 'fire');
    expect(m.frequencies).toEqual(['fire']);
    const t = buyUpgrade({ ...m, salvage: 999 }, 'tuner');
    expect(t.ok).toBe(true);
    if (t.ok) {
      const two = toggleFrequency(toggleFrequency(t.meta, 'storm'), 'flood');
      expect(two.frequencies).toHaveLength(2);
    }
  });

  it('banks a raid', () => {
    const m = applyRaid(newMeta(), { extracted: true, died: false, bankedSalvage: 120, relics: 1, points: 900 });
    expect(m).toMatchObject({ salvage: 120, raids: 1, extractions: 1, best: 900, relicsBanked: 1 });
  });

  it('every upgrade has at least one cost', () => {
    for (const u of UPGRADES) expect(u.costs.length).toBeGreaterThan(0);
  });
});

describe('frequencies and loot', () => {
  it('combos multiply and add a bonus', () => {
    expect(lootMultiplier([])).toBe(1);
    expect(lootMultiplier(['fire'])).toBe(1.25);
    expect(lootMultiplier(['fire', 'storm'])).toBeCloseTo(1.25 * 1.25 * 1.1, 3);
    expect(activeCombo(['storm', 'flood'])?.name).toBe('Conductive');
    expect(activeCombo(['storm'])).toBeNull();
  });

  it('insurance keeps a fraction and rounds down', () => {
    const c = { scrap: 7, core: 3, relic: 1 };
    expect(keepFraction(c, 0.5)).toEqual({ scrap: 3, core: 1, relic: 0 });
    expect(carriedValue(c)).toBe(7 * 4 + 3 * 20 + 100);
  });
});
