// Headless browser smoke test. Needs playwright-core and a Chromium (see PLAYWRIGHT_BROWSERS_PATH),
// and dist/ served on 127.0.0.1:4310 (node scripts/serve-dist.mjs).
// Usage: node scripts/smoke.mjs <out-dir> [width height]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(process.env.PW_REQUIRE ?? import.meta.url);
const { chromium } = require('playwright-core');

const out = process.argv[2] ?? '/tmp/smoke';
const W = Number(process.argv[3] ?? 1366);
const H = Number(process.argv[4] ?? 768);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const requests = [];
page.on('request', (r) => requests.push(r.url()));

await page.goto('http://127.0.0.1:4310/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__yz, null, { timeout: 20000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/1-hub.png` });

await page.click('[data-act="start"]');
await page.waitForTimeout(500);
await page.mouse.move(W / 2 + 200, H / 2 - 100);
await page.keyboard.down('KeyD');
await page.waitForTimeout(1500);
await page.keyboard.up('KeyD');
await page.mouse.down();
await page.waitForTimeout(400);
await page.mouse.up();
await page.screenshot({ path: `${out}/2-raid.png` });

// fast-forward the sim to see the later phases
const info = await page.evaluate(() => {
  const g = window.__yz; const s = g.debug.sim;
  for (let i = 0; i < 60 * 190; i++) { s.player.hp = s.player.maxHp; s.step(1 / 60, { moveX: 0, moveZ: 0, aimX: s.player.x, aimZ: s.player.z - 5, fire: false, firePressed: false, reload: false, slot: -1, sprint: false, interact: false, frag: false, spike: false }); }
  return { t: s.t, rift: s.riftState, enemies: s.alive.length, quality: g.quality };
});
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/3-late.png` });
// teleport to the rift and let the real frame loop extract
await page.evaluate(() => { const s = window.__yz.debug.sim; s.player.x = s.site.x; s.player.z = s.site.z; s.enemies.length = 0; });
const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 > 2000) res(n / 2); else requestAnimationFrame(f); }; f(); }));
console.log('headless software-GL fps', fps);
await page.waitForFunction(() => window.__yz.debug.state === 'summary', null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/4-summary.png` });
const after = await page.evaluate(() => ({ state: window.__yz.debug.state, outcome: window.__yz.debug.summary?.outcome, banked: window.__yz.debug.summary?.bankedSalvage, meta: window.__yz.debug.meta.salvage }));
// pause with Escape in a second raid
await page.click('[data-act="again"]');
await page.waitForTimeout(600);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/5-pause.png` });
const modelBytes = await page.evaluate(() => window.__yz.debug.modelBytes);
console.log(JSON.stringify({ info, modelBytes, after, errors: errors.slice(0, 20), external: requests.filter((u) => !u.startsWith('http://127.0.0.1')).slice(0, 10) }, null, 1));
await browser.close();
