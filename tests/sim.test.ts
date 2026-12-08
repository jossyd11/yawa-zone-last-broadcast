import { describe, expect, it } from 'vitest';
import { NO_INPUT, RAID_SECONDS, RIFT_OPEN_AT, RaidSim, VAULT_OPEN_AT, floodLevel, type SimEvent } from '../src/core/sim';
import { CUES, CUE_IDS } from '../src/core/broadcast';
import { RIFT_SITES } from '../src/core/map';
import { botInput, config, play } from './bot';

function run(sim: RaidSim, seconds: number, mode: 'idle' | 'loot' | 'extract' = 'idle'): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < seconds * 60 && !sim.ended; i++) {
    sim.step(1 / 60, botInput(sim, mode));
    all.push(...sim.drainEvents());
  }
  return all;
}

describe('raid timeline', () => {
  it('moves hidden -> hint -> open -> closed and opens the vault on time', () => {
    const sim = new RaidSim(config(7, []));
    expect(sim.riftState).toBe('hidden');
    run(sim, 100);
    // idle player may have died; drive the clock directly for the timeline
    const s2 = new RaidSim(config(7, []));
    s2.player.hp = 1e9;
    s2.player.maxHp = 1e9;
    const seen = new Set<string>();
    for (let i = 0; i < 361 * 60; i++) {
      s2.step(1 / 60, NO_INPUT);
      seen.add(s2.riftState);
      if (Math.abs(s2.t - RIFT_OPEN_AT) < 0.01) expect(s2.riftState).toBe('open');
      if (Math.abs(s2.t - (VAULT_OPEN_AT - 1)) < 0.01) expect(s2.vaultOpen).toBe(false);
      if (Math.abs(s2.t - (VAULT_OPEN_AT + 1)) < 0.01) expect(s2.vaultOpen).toBe(true);
      if (s2.ended) break;
    }
    expect(s2.ended).toBe('timeout');
    expect([...seen]).toEqual(expect.arrayContaining(['hidden', 'hint', 'open']));
    expect(s2.summary?.bankedSalvage).toBe(0);
    expect(s2.t).toBeGreaterThanOrEqual(RAID_SECONDS);
  });

  it('is deterministic for a seed', () => {
    const a = new RaidSim(config(11, ['storm', 'fire']));
    const b = new RaidSim(config(11, ['storm', 'fire']));
    play(a, 'loot');
    play(b, 'loot');
    expect(a.summary).toEqual(b.summary);
  });
});

describe('cues', () => {
  it('every cue the sim says exists, has a caption, and the rift cues match the chosen site', () => {
    const sim = new RaidSim(config(3, ['fire', 'flood', 'storm']));
    sim.player.hp = sim.player.maxHp = 1e9;
    const ev = run(sim, 361, 'idle').filter((e): e is Extract<SimEvent, { t: 'cue' }> => e.t === 'cue');
    const ids = ev.map((e) => e.cue.id);
    for (const e of ev) expect(e.cue.text.length).toBeGreaterThan(5);
    expect(ids).toEqual(expect.arrayContaining(['intro', 'surge_warn', 'ember_warn', 'flood_rise', 'vents_warn', `rift_hint_${sim.site.id}`, `rift_open_${sim.site.id}`, 'vault_open', 't_60', 'end_timeout']));
    expect(ids.filter((i) => i.startsWith('rift_') && !i.includes(sim.site.id))).toEqual([]);
  });

  it('warns about a surge before it happens', () => {
    const sim = new RaidSim(config(5, ['storm']));
    sim.player.hp = sim.player.maxHp = 1e9;
    let warnAt = -1;
    let surgeAt = -1;
    for (let i = 0; i < 80 * 60; i++) {
      sim.step(1 / 60, NO_INPUT);
      for (const e of sim.drainEvents()) {
        if (e.t === 'cue' && e.cue.id === 'surge_warn' && warnAt < 0) warnAt = sim.t;
        if (e.t === 'surge' && e.on && surgeAt < 0) surgeAt = sim.t;
      }
    }
    expect(surgeAt - warnAt).toBeGreaterThan(9);
    expect(surgeAt - warnAt).toBeLessThan(11);
  });

  it('every site has a hint and an open line', () => {
    for (const s of RIFT_SITES) {
      expect(CUES[`rift_hint_${s.id}`]).toBeDefined();
      expect(CUES[`rift_open_${s.id}`]).toBeDefined();
    }
    expect(new Set(CUE_IDS).size).toBe(CUE_IDS.length);
  });
});

describe('frequencies', () => {
  it('the flood only rises', () => {
    let last = -99;
    for (let t = 0; t <= RAID_SECONDS; t += 5) {
      const l = floodLevel(t);
      expect(l).toBeGreaterThan(last);
      last = l;
    }
    expect(new RaidSim(config(1, [])).water).toBeLessThan(-50);
    expect(new RaidSim(config(1, ['flood'])).water).toBeCloseTo(floodLevel(0), 5);
  });

  it('flooded crates cannot be searched', () => {
    const sim = new RaidSim(config(2, ['flood']));
    sim.player.hp = sim.player.maxHp = 1e9;
    sim.t = 300;
    const low = sim.crates.find((c) => sim.crateFlooded(c));
    expect(low).toBeDefined();
    sim.player.x = low!.x;
    sim.player.z = low!.z + 0.5;
    sim.step(1 / 60, { ...NO_INPUT, interact: true });
    expect(sim.drainEvents().some((e) => e.t === 'flooded')).toBe(true);
    expect(low!.opened).toBe(false);
  });
});

describe('outcomes', () => {
  it('an idle player does not survive the district', () => {
    const sim = new RaidSim(config(4, []));
    play(sim, 'idle');
    expect(sim.ended).not.toBeNull();
    expect(sim.summary!.outcome).not.toBe('extracted');
    expect(sim.summary!.bankedSalvage).toBe(0);
  });

  it('a decent player can extract and banks loot with the multipliers', () => {
    let won = 0;
    for (let seed = 1; seed <= 8 && won === 0; seed++) {
      const sim = new RaidSim(config(seed, ['storm'], { vitality: 3 }));
      play(sim, 'extract');
      const s = sim.summary!;
      if (s.outcome === 'extracted') {
        won++;
        expect(s.bankedSalvage).toBeGreaterThan(0);
        expect(s.lootMult).toBe(1.25);
        expect(s.signalBonus).toBeGreaterThanOrEqual(1);
        expect(s.points).toBeGreaterThan(s.bankedSalvage);
        expect(s.elapsed).toBeGreaterThanOrEqual(RIFT_OPEN_AT);
      }
    }
    expect(won).toBe(1);
  });

  it('insurance keeps part of the loot on death, nothing on timeout', () => {
    const mk = (ins: number) => {
      const sim = new RaidSim(config(9, [], ins ? { insurance: ins } : {}));
      sim.player.carried = { scrap: 10, core: 4, relic: 2 };
      sim.player.hp = 0;
      sim.step(1 / 60, NO_INPUT);
      return sim.summary!;
    };
    expect(mk(0).bankedSalvage).toBe(0);
    expect(mk(2).bankedSalvage).toBeGreaterThan(0);
    expect(mk(2).bankedSalvage).toBeGreaterThan(mk(1).bankedSalvage);
  });
});

describe('invariants over a full raid', () => {
  it('state stays sane while a bot plays every frequency combo', () => {
    for (const f of [['fire'], ['flood'], ['storm'], ['fire', 'flood', 'storm']] as const) {
      const sim = new RaidSim(config(21, [...f]));
      for (let i = 0; i < 400 * 60 && !sim.ended; i++) {
        sim.step(1 / 60, botInput(sim, 'loot'));
        sim.drainEvents();
        const p = sim.player;
        expect(Number.isFinite(p.x + p.z + p.hp)).toBe(true);
        expect(p.hp).toBeLessThanOrEqual(p.maxHp);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(96);
        expect(p.carried.scrap).toBeGreaterThanOrEqual(0);
        expect(sim.alive.length).toBeLessThanOrEqual(46);
        for (const m of Object.values(p.mags)) expect(m).toBeGreaterThanOrEqual(0);
      }
      expect(sim.ended).not.toBeNull();
    }
  });
});
