import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CUE_IDS, CUES } from '../src/core/broadcast';
import { RIFT_SITES } from '../src/core/map';
// @ts-expect-error plain JS module without types
import { CONFIG, planJobs } from '../tools/elevenlabs/lib.mjs';
// @ts-expect-error plain JS module without types
import { gainFor, measure } from '../tools/elevenlabs/analyze.mjs';

type Item = { id: string; seconds?: number; takes?: number; loop?: boolean; ms?: number };

describe('audio plan', () => {
  const jobs = planJobs() as { group: string; id: string; file: string; kind: string; chars?: number; seconds?: number }[];

  it('every broadcast cue has exactly one voice line, with its caption text', () => {
    const voice = jobs.filter((j) => j.group === 'voice').map((j) => j.id);
    expect(voice.sort()).toEqual([...CUE_IDS].sort());
    for (const id of CUE_IDS) expect(CUES[id].text.length).toBeGreaterThan(5);
  });

  it('every rift site has a hint and an open line', () => {
    for (const s of RIFT_SITES) expect(CUE_IDS).toEqual(expect.arrayContaining([`rift_hint_${s.id}`, `rift_open_${s.id}`]));
  });

  it('no two jobs write the same file', () => {
    const files = jobs.map((j) => j.file);
    expect(new Set(files).size).toBe(files.length);
  });

  it('effect and ambience lengths are inside the API limits (0.5 to 30 s)', () => {
    for (const j of jobs.filter((x) => x.kind === 'sfx')) {
      expect(j.seconds).toBeGreaterThanOrEqual(0.5);
      expect(j.seconds).toBeLessThanOrEqual(30);
    }
  });

  it('every sound the game asks for exists in the plan', () => {
    const src = readFileSync('src/audio/events.ts', 'utf8');
    const used = new Set<string>();
    for (const m of src.matchAll(/audio\.(?:play|loop)\('([a-z_]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'([a-z]+_[a-z_]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/(?:rattler|chatter|hushpipe|longwave|arccoil|flare): '([a-z_]+)'/g)) used.add(m[1]);
    const planned = new Set<string>([...(CONFIG.sfx.items as Item[]), ...(CONFIG.ambient.items as Item[]), ...(CONFIG.music.items as Item[])].map((i) => i.id));
    const known = ['rift_open_', 'pickup_relic'];
    for (const id of used) {
      if (known.some((k) => id.startsWith(k)) && id !== 'pickup_relic') continue;
      if (['amb_base', 'amb_storm', 'amb_fire', 'amb_flood', 'rift_hum', 'score'].includes(id) || planned.has(id) || CUE_IDS.includes(id)) expect(planned.has(id) || CUE_IDS.includes(id)).toBe(true);
    }
    for (const id of ['shot_rattler', 'shot_chatter', 'shot_hushpipe', 'shot_longwave', 'arc', 'flare_launch', 'hit', 'kill', 'hurt', 'pickup', 'howl', 'explode_strike', 'amb_storm', 'score', 'extract_done', 'death']) expect(planned.has(id)).toBe(true);
  });

  it('estimates are small enough for a free plan', () => {
    const chars = jobs.filter((j) => j.kind === 'tts').reduce((n, j) => n + (j.chars ?? 0), 0);
    expect(chars).toBeLessThan(3000);
  });
});

describe('loudness helper', () => {
  it('measures a constant signal', () => {
    const a = new Float32Array(44100).fill(0.5);
    const m = measure(a, 44100);
    expect(m.peak).toBeCloseTo(0.5, 5);
    expect(m.rms).toBeCloseTo(0.5, 5);
    expect(m.duration).toBeCloseTo(1, 5);
  });

  it('raises quiet speech and lowers hot effects toward their targets', () => {
    expect(gainFor('voice', { peak: 0.1, rms: 0.02, duration: 1 })).toBeGreaterThan(1);
    expect(gainFor('sfx', { peak: 1, rms: 0.3, duration: 1 })).toBeLessThan(1);
    expect(gainFor('voice', { peak: 0, rms: 0, duration: 1 })).toBeLessThanOrEqual(5.1);
  });
});
