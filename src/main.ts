import * as THREE from 'three';
import './style.css';
import { Input } from './game/input';
import { platform } from './platform/og';
import { QUALITY_TIERS, parseQuality, type Quality } from './render/qualityConfig';
import { startTier } from './core/platform/qualityDefaults';
import { damp } from './core/math';

// Start the OpenGame handshake in the background. The first frame never waits for it.
void platform.init();

const canvas = document.getElementById('view') as HTMLCanvasElement;
const menu = document.getElementById('menu') as HTMLDivElement;
const startBtn = document.getElementById('start') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

function saved(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
let quality: Quality = parseQuality(
  startTier(saved('yz.quality'), {
    coarsePointer: false,
    deviceMemory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
    saveData: nav.connection?.saveData,
  }, false),
  'medium',
);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1118);
scene.fog = new THREE.FogExp2(0x0a1118, 0.018);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);

scene.add(new THREE.HemisphereLight(0x8fb7c9, 0x1b1410, 0.9));
const sun = new THREE.DirectionalLight(0xffd7a8, 1.6);
sun.position.set(-30, 50, 20);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(192, 192, 1, 1).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x2a2f2b, roughness: 1 }),
);
scene.add(ground);

const player = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.4, 1.0, 4, 10),
  new THREE.MeshStandardMaterial({ color: 0x3be3c0, roughness: 0.5 }),
);
player.position.y = 0.9;
scene.add(player);

// a placeholder rift ring that the extraction point will replace
const rift = new THREE.Mesh(
  new THREE.TorusGeometry(3, 0.25, 12, 48),
  new THREE.MeshBasicMaterial({ color: 0xff6a3d }),
);
rift.position.set(0, 3.2, -30);
scene.add(rift);

function applyQuality(q: Quality): void {
  quality = q;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_TIERS[q].pixelRatioCap));
  resize();
}

function resize(): void {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
applyQuality(quality);

const input = new Input();
let playing = false;
let menuPaused = false;
const isPaused = (): boolean => menuPaused || platform.hostPaused || document.hidden;

function begin(): void {
  playing = true;
  menu.hidden = true;
  document.body.classList.add('playing');
  statusEl.textContent = 'Move with WASD. Esc pauses.';
}
startBtn.addEventListener('click', begin);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && !playing) begin();
  if (e.code === 'Escape' && playing) {
    menuPaused = !menuPaused;
    statusEl.textContent = menuPaused ? 'Paused. Esc to resume.' : '';
  }
});

const clock = new THREE.Clock();
let frames = 0;
const camTarget = new THREE.Vector3();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  input.poll();
  if (playing && !isPaused()) {
    const m = input.move();
    const speed = 7;
    player.position.x = THREE.MathUtils.clamp(player.position.x + m.x * speed * dt, -90, 90);
    player.position.z = THREE.MathUtils.clamp(player.position.z + m.z * speed * dt, -90, 90);
    rift.rotation.z += dt * 0.8;
  }
  camTarget.set(player.position.x, 9, player.position.z + 12);
  camera.position.lerp(camTarget, damp(4, dt));
  camera.lookAt(player.position.x, 1, player.position.z - 2);
  renderer.render(scene, camera);
  input.endFrame();

  // the first presented frame is playable: tell the host (once the SDK handshake has settled)
  if (++frames === 2) void platform.ready();
});

// testing hook for automated checks
(window as unknown as { __yz: unknown }).__yz = { get quality() { return quality; }, applyQuality };
