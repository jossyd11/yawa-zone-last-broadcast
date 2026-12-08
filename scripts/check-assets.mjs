// Fails when a shipped asset exceeds its budget (see .kiro/steering/tech.md).
import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const BUDGET_MB = { '.glb': 6, '.png': 2, '.jpg': 2, '.webp': 2, '.mp3': 3, '.ogg': 3, '.wav': 3 };
const root = new URL('../src/assets', import.meta.url).pathname;
import { existsSync } from 'node:fs';
if (!existsSync(root)) { console.log('no src/assets folder, nothing to check'); process.exit(0); }
let failed = false;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    // `source/` holds git-ignored pre-optimisation originals that are never shipped
    if (s.isDirectory()) { if (name !== 'source') walk(p); }
    else {
      const mb = s.size / 1024 / 1024;
      const limit = BUDGET_MB[extname(name).toLowerCase()] ?? 1;
      const ok = mb <= limit;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${p.replace(root, 'src/assets')} ${mb.toFixed(2)} MB (limit ${limit})`);
      if (!ok) failed = true;
    }
  }
}
walk(root);
process.exit(failed ? 1 : 0);
