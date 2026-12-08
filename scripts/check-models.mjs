// Fails when a shipped model breaks the budget: size, texture size, compression. Reads GLB headers only.
//   node scripts/check-models.mjs [dir]   (default public/models)
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const LIMITS = { fileKB: 1024, texture: 1024 };

/** Width and height of a PNG, WebP or JPEG buffer, or null. */
export function imageSize(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const t = b.toString('ascii', 12, 16);
    if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (t === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
    if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Reads the JSON and binary chunks of a GLB. */
export function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  let off = 12;
  let json = null;
  let bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

/** Problems with one GLB buffer, as a list of strings. */
export function checkGlb(buf, name, limits = LIMITS) {
  const problems = [];
  if (buf.length / 1024 > limits.fileKB) problems.push(`${name}: ${Math.round(buf.length / 1024)} KB is over ${limits.fileKB} KB`);
  const { json, bin } = readGlb(buf);
  const used = json.extensionsUsed ?? [];
  if (!used.includes('EXT_meshopt_compression')) problems.push(`${name}: not meshopt compressed`);
  for (const [i, img] of (json.images ?? []).entries()) {
    if (img.bufferView === undefined || !bin) { problems.push(`${name}: image ${i} is not embedded`); continue; }
    const v = json.bufferViews[img.bufferView];
    const size = imageSize(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
    if (!size) problems.push(`${name}: image ${i} has an unknown format`);
    else if (size.w > limits.texture || size.h > limits.texture) problems.push(`${name}: texture ${i} is ${size.w}x${size.h}, over ${limits.texture}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? new URL('../public/models', import.meta.url).pathname;
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.glb')) : [];
  let bad = 0;
  for (const f of files) {
    const p = checkGlb(readFileSync(join(dir, f)), f);
    console.log(`${p.length ? 'FAIL' : 'ok  '} ${f}`);
    for (const x of p) { console.log(`     ${x}`); bad++; }
  }
  console.log(`${files.length} model(s) checked`);
  process.exit(bad ? 1 : 0);
}
