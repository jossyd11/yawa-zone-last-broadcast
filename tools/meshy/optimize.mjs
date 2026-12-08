// Turns raw Meshy GLBs into shippable ones: meshopt-compressed, textures at most 1024 px, plus a lower-detail LOD.
//   node tools/meshy/optimize.mjs            all assets that have a raw model
//   node tools/meshy/optimize.mjs husk       one asset
// Output: public/models/<id>.glb, <id>_lod1.glb, and public/models/manifest.json (heights and sizes).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, ROOT, assetDir } from './lib.mjs';

const only = process.argv[2] ?? null;
const OUT = join(ROOT, 'public', 'models');
mkdirSync(OUT, { recursive: true });
const bin = join(ROOT, 'node_modules', '.bin', 'gltf-transform');

const run = (args) => execFileSync(bin, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const kb = (f) => Math.round(statSync(f).size / 1024);

const manifest = {};
for (const a of CONFIG.assets) {
  if (only && a.id !== only) continue;
  const raw = join(assetDir(a.id), 'model.glb');
  if (!existsSync(raw)) { console.log(`${a.id}: no raw model, skipping`); continue; }
  const lod0 = join(OUT, `${a.id}.glb`);
  const lod1 = join(OUT, `${a.id}_lod1.glb`);
  run(['optimize', raw, lod0, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024', '--simplify', 'false']);
  run(['optimize', raw, lod1, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '512', '--simplify', 'true', '--simplify-ratio', String(a.lod1Ratio), '--simplify-error', '0.02']);
  console.log(`${a.id}: raw ${kb(raw)} KB -> lod0 ${kb(lod0)} KB, lod1 ${kb(lod1)} KB`);
}

// rebuild the manifest from whatever is in public/models
for (const a of CONFIG.assets) {
  if (existsSync(join(OUT, `${a.id}.glb`))) manifest[a.id] = { height: a.height, kind: a.kind, lod1: existsSync(join(OUT, `${a.id}_lod1.glb`)) };
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${Object.keys(manifest).join(', ') || '(empty)'} (${readdirSync(OUT).length} files)`);
