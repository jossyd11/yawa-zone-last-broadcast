import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { checkJam, JAM } from '../scripts/check-jam.mjs';

describe('OpenGame Game Jam #1 rules', () => {
  it('the repo passes every scripted rule check', () => {
    expect(checkJam()).toEqual([]);
  });

  it('knows the jam window', () => {
    expect(new Date(JAM.opens).getTime()).toBeLessThan(new Date(JAM.closes).getTime());
    expect(JAM.slug).toBe('global-ai-game-jam-2026');
  });
});
