import * as THREE from 'three';

/** How much the sky lights and reflects in standard materials (metal paint, glass-like props). */
const ENV_INTENSITY = 0.32;
/** Rebuild only when a sky colour moved this far (sum of channel changes), at most this often (s). */
const CHANGE = 0.06;
const MIN_INTERVAL = 2.5;
const W = 64;
const H = 32;

/**
 * A small image-based light for the scene: the current sky gradient (horizon to zenith) with a
 * warm patch where the sun is, prefiltered with PMREM into `scene.environment`. Metals and
 * glossy paint get a sky to reflect instead of looking flat. It costs a few GPU passes only when
 * the grade changes noticeably (a few times per in-game day), never per frame, and adds no
 * draw calls to normal frames.
 */
export class SkyEnv {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly data = new Uint8Array(W * H * 4);
  private readonly tex: THREE.DataTexture;
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly last = { h: new THREE.Color(-1, -1, -1), z: new THREE.Color(), s: new THREE.Color(), dx: 0, dy: 0, dz: 0 };
  private wait = 0;
  private enabled = true;

  constructor(renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.tex = new THREE.DataTexture(this.data, W, H, THREE.RGBAFormat);
    this.tex.mapping = THREE.EquirectangularReflectionMapping;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.magFilter = THREE.LinearFilter;
  }

  /** Off on the low tier (phones): standard materials keep their plain look. */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) {
      this.scene.environment = null;
      this.target?.dispose();
      this.target = null;
    } else this.last.h.setRGB(-1, -1, -1);
  }

  update(dt: number, horizon: THREE.Color, zenith: THREE.Color, sun: THREE.Color, dir: readonly [number, number, number]): void {
    if (!this.enabled) return;
    this.wait -= dt;
    const L = this.last;
    const moved = Math.abs(L.h.r - horizon.r) + Math.abs(L.h.g - horizon.g) + Math.abs(L.h.b - horizon.b)
      + Math.abs(L.z.r - zenith.r) + Math.abs(L.z.g - zenith.g) + Math.abs(L.z.b - zenith.b)
      + Math.abs(L.s.r - sun.r) + Math.abs(L.s.g - sun.g) + Math.abs(L.s.b - sun.b)
      + Math.abs(L.dx - dir[0]) + Math.abs(L.dy - dir[1]) + Math.abs(L.dz - dir[2]);
    const first = L.h.r < 0;
    if (!first && (moved < CHANGE || this.wait > 0)) return;
    this.wait = MIN_INTERVAL;
    L.h.copy(horizon); L.z.copy(zenith); L.s.copy(sun); L.dx = dir[0]; L.dy = dir[1]; L.dz = dir[2];
    this.paint(horizon, zenith, sun, dir);
    const next = this.pmrem.fromEquirectangular(this.tex);
    this.target?.dispose();
    this.target = next;
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = ENV_INTENSITY;
  }

  private paint(h: THREE.Color, z: THREE.Color, s: THREE.Color, dir: readonly [number, number, number]): void {
    const d = this.data;
    const g = 0.4545; // linear to sRGB-ish
    const enc = (v: number): number => Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, v), g) * 255)));
    for (let j = 0; j < H; j++) {
      // three's equirect layout: row 0 is straight down (v = asin(y) / pi + 0.5), and
      // u = atan2(z, x) / 2pi + 0.5
      const el = -Math.PI / 2 + ((j + 0.5) / H) * Math.PI;
      const y = Math.sin(el);
      for (let i = 0; i < W; i++) {
        const az = ((i + 0.5) / W) * Math.PI * 2 - Math.PI;
        const cx = Math.cos(el) * Math.cos(az);
        const cz = Math.cos(el) * Math.sin(az);
        const up = Math.pow(Math.min(1, Math.max(0, y / 0.75)), 0.55);
        let r = h.r + (z.r - h.r) * up;
        let gg = h.g + (z.g - h.g) * up;
        let b = h.b + (z.b - h.b) * up;
        if (y < 0) {
          // the ground below: the horizon colour, darkened
          const k = 0.35 + 0.65 * (1 + y);
          r = h.r * 0.45 * k; gg = h.g * 0.4 * k; b = h.b * 0.38 * k;
        }
        const sd = Math.max(0, cx * dir[0] + y * dir[1] + cz * dir[2]);
        const glow = Math.pow(sd, 8) * 1.2 + Math.pow(sd, 64) * 2.5;
        r += s.r * glow; gg += s.g * glow; b += s.b * glow;
        const o = (j * W + i) * 4;
        d[o] = enc(r); d[o + 1] = enc(gg); d[o + 2] = enc(b); d[o + 3] = 255;
      }
    }
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    if (this.scene.environment === this.target?.texture) this.scene.environment = null;
    this.target?.dispose();
    this.tex.dispose();
    this.pmrem.dispose();
  }
}
