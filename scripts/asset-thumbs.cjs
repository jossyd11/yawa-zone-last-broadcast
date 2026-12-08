// Renders a 4-view contact sheet (front, side, back, top) for each GLB in assets_incoming.
// Usage: node scripts/asset-thumbs.cjs   -> writes assets_incoming/_thumbs/*.png
const http = require('http'); const fs = require('fs'); const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const INC = path.join(ROOT, 'assets_incoming');
const OUT = path.join(INC, '_thumbs');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary' };
const PAGE = `<!doctype html><body style="margin:0"><canvas id=c width=1024 height=1024></canvas>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
r.setSize(1024, 1024); r.setClearColor(0x39424f);
window.shoot = async (url) => {
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
  const g = await l.loadAsync(url);
  const s = new THREE.Scene();
  s.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(3, 5, 4); s.add(d);
  s.add(g.scene);
  const box = new THREE.Box3().setFromObject(g.scene); const c = box.getCenter(new THREE.Vector3()); const sz = box.getSize(new THREE.Vector3());
  const R = sz.length() * 0.9;
  const views = [[0,0,1],[1,0,0],[0,0,-1],[0,1,0.001]];
  r.setScissorTest(true);
  views.forEach((v, i) => {
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    cam.position.copy(c).addScaledVector(new THREE.Vector3(...v), R * 1.6); cam.lookAt(c);
    const x = (i % 2) * 512, y = (i < 2 ? 512 : 0);
    r.setViewport(x, y, 512, 512); r.setScissor(x, y, 512, 512); r.render(s, cam);
  });
  const info = { bbox: sz.toArray().map((n) => +n.toFixed(3)), center: c.toArray().map((n) => +n.toFixed(3)), clips: g.animations.map((a) => a.name + ':' + a.duration.toFixed(2)) };
  return { url: r.domElement.toDataURL('image/png'), info };
};
window.ready = true;
</script>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE); return; }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
const walk = (d) => fs.readdirSync(d).flatMap((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? (n.startsWith('_') ? [] : walk(p)) : [p]; });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  page.on('pageerror', (e) => console.error('PAGEERROR', String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.ready);
  const files = walk(INC).filter((f) => f.endsWith('.glb') && !/hedo-SQRELV1/.test(f));
  for (const f of files) {
    const rel = path.relative(INC, f);
    const name = rel.replace(/[\\/]/g, '__').replace(/\.glb$/, '.png').slice(0, 80);
    try {
      const res = await page.evaluate((u) => window.shoot(u), '/' + path.relative(ROOT, f).split(path.sep).map(encodeURIComponent).join('/'));
      fs.writeFileSync(path.join(OUT, name), Buffer.from(res.url.split(',')[1], 'base64'));
      console.log(rel, JSON.stringify(res.info));
    } catch (e) { console.log(rel, 'FAIL', String(e).slice(0, 200)); }
  }
  await browser.close(); server.close();
})();
