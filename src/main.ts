import './style.css';
import { Game } from './game/Game';
import { platform } from './platform/og';
import { parseQuality, type Quality } from './render/qualityConfig';
import { startTier } from './core/platform/qualityDefaults';

// Start the OpenGame handshake in the background. The first frame never waits for it.
void platform.init();

function saved(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
const stored = saved('yz.quality');
const quality: Quality = parseQuality(
  startTier(stored, { coarsePointer: false, deviceMemory: nav.deviceMemory, cores: nav.hardwareConcurrency, saveData: nav.connection?.saveData }, false),
  'medium',
);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const game = new Game(canvas, quality, stored === null);

let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

(window as unknown as { __yz: Game }).__yz = game;
