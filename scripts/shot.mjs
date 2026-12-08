// Starts a raid, teleports the player, and takes a screenshot. Usage: node scripts/shot.mjs <out.png> <x> <z> [seconds]
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_REQUIRE ?? import.meta.url);
const { chromium } = require('playwright-core');
const [out, x, z, secs] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5] ?? 2)];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:4310/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__yz, null, { timeout: 20000 });
await page.waitForTimeout(6000); // let the models stream in
await page.click('[data-act="start"]');
await page.waitForTimeout(500);
await page.evaluate(([px, pz]) => { const s = window.__yz.debug.sim; s.player.x = px; s.player.z = pz; s.player.hp = s.player.maxHp = 1e9; }, [x, z]);
const ff = Number(process.env.FF ?? 0);
if (ff > 0) await page.evaluate((n) => { const s = window.__yz.debug.sim; for (let i = 0; i < n * 60; i++) { s.step(1 / 60, { moveX: 0, moveZ: 0, aimX: s.player.x, aimZ: s.player.z - 5, fire: false, firePressed: false, reload: false, slot: -1, sprint: false, interact: false, frag: false, spike: false }); s.drainEvents(); } }, ff);
await page.waitForTimeout(secs * 1000);
await page.screenshot({ path: out });
const mats = await page.evaluate(() => { const out = []; window.__yz.debug.scene.traverse((o) => { if (o.isMesh && o.material && o.material.map !== undefined && out.length < 6 && (o.isInstancedMesh || o.geometry.attributes.position.count > 1000)) { const m = o.material; out.push({ inst: !!o.isInstancedMesh, tris: o.geometry.index ? o.geometry.index.count / 3 : 0, color: m.color && m.color.getHexString(), metal: m.metalness, rough: m.roughness, map: !!m.map, normal: !!o.geometry.attributes.normal, emissive: m.emissive && m.emissive.getHexString(), type: m.type }); } }); return out; });
console.log(JSON.stringify(mats));
console.log(JSON.stringify({ errors, modelBytes: await page.evaluate(() => window.__yz.debug.modelBytes) }));
await browser.close();
