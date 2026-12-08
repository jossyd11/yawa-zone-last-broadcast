import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain JS module without types
import { CONFIG, buildRequest, fullPrompt } from '../tools/meshy/lib.mjs';
// @ts-expect-error plain JS module without types
import { checkGlb, imageSize } from '../scripts/check-models.mjs';

describe('meshy asset config', () => {
  it('has unique ids and sane numbers', () => {
    const ids = CONFIG.assets.map((a: { id: string }) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of CONFIG.assets as { id: string; height: number; polycount: number; lod1Ratio: number; kind: string; pose?: string }[]) {
      expect(a.height).toBeGreaterThan(0);
      expect(a.polycount).toBeGreaterThanOrEqual(100);
      expect(a.polycount).toBeLessThanOrEqual(15000);
      expect(a.lod1Ratio).toBeGreaterThan(0.1);
      expect(a.lod1Ratio).toBeLessThan(1);
      if (a.pose) expect(a.kind).toBe('enemy');
    }
  });

  it('covers the three enemies, the landmarks the map uses, and the props', () => {
    const ids = CONFIG.assets.map((a: { id: string }) => a.id);
    for (const id of ['husk', 'drone', 'howler', 'tower', 'watertower', 'gantry', 'crate', 'vault']) expect(ids).toContain(id);
  });

  it('every prompt fits in 800 characters with the shared style, and shares one style', () => {
    for (const a of CONFIG.assets as { prompt: string }[]) {
      const p = fullPrompt(a);
      expect(p.length).toBeLessThanOrEqual(800);
      expect(p.endsWith(CONFIG.style)).toBe(true);
    }
  });

  it('builds a one-call textured request', () => {
    const body = buildRequest(CONFIG.assets[0]);
    expect(body.should_texture).toBe(true);
    expect(body.texture_model).toBeTruthy();
    expect((body as Record<string, unknown>).mode).toBeUndefined();
    expect(body.target_formats).toEqual(['glb']);
  });
});

describe('model budget checker', () => {
  it('reads PNG sizes and flags a raw 2048 px model, then passes the optimised one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yz-'));
    const raw = join(dir, 'raw.glb');
    execFileSync('node', ['tools/meshy/make-test-glb.mjs', raw], { cwd: process.cwd() });
    const problems = checkGlb(readFileSync(raw), 'raw.glb');
    expect(problems.join(' ')).toMatch(/meshopt/);
    expect(problems.join(' ')).toMatch(/2048x2048/);
    const out = join(dir, 'opt.glb');
    execFileSync('node_modules/.bin/gltf-transform', ['optimize', raw, out, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024', '--simplify', 'false'], { cwd: process.cwd(), stdio: 'ignore' });
    expect(checkGlb(readFileSync(out), 'opt.glb')).toEqual([]);
  });

  it('imageSize understands PNG headers', () => {
    const b = Buffer.alloc(32);
    b.writeUInt32BE(0x89504e47, 0);
    b.writeUInt32BE(640, 16);
    b.writeUInt32BE(480, 20);
    expect(imageSize(b)).toEqual({ w: 640, h: 480 });
    expect(imageSize(Buffer.alloc(8))).toBeNull();
  });
});
