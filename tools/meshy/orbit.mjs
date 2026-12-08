// Renders every model in public/models from six angles (front, back, left, right, top, three-quarter)
// into assets_source/review/<id>.png so each one can be checked by eye before it ships.
//   node tools/meshy/orbit.mjs [id]
// Needs a Chromium for playwright-core (set PLAYWRIGHT_BROWSERS_PATH if it is not in the default place).
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT } from './lib.mjs';

const only = process.argv[2] ?? null;
const OUT = join(ROOT, 'assets_source', 'review');
mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json' };

const srv = createServer((req, res) => {
  const p = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]));
  const file = p === '/' ? join(ROOT, 'tools', 'meshy', 'orbit.html') : join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;

const models = readdirSync(join(ROOT, 'public', 'models')).filter((f) => f.endsWith('.glb') && (!only || f.startsWith(`${only}.`) || f.startsWith(`${only}_`)));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => window.ready, null, { timeout: 20000 });
for (const f of models) {
  const r = await page.evaluate((u) => window.sheet(u), `${base}/public/models/${f}`);
  writeFileSync(join(OUT, f.replace('.glb', '.png')), Buffer.from(r.dataUrl.split(',')[1], 'base64'));
  console.log(`${f}: ${r.tris} triangles, ${r.size.map((n) => n.toFixed(2)).join(' x ')} (model units) -> assets_source/review/${f.replace('.glb', '.png')}`);
}
if (errors.length) console.error('page errors:', errors);
await browser.close();
srv.close();
