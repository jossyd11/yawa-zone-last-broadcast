import * as THREE from 'three';
import { CellState, WIND, type FireField } from '../../core/fire';
import { groundY } from '../../core/terrain';
import { Rng } from '../../core/rng';

/** Particle caps for one quality tier. All zero hides the mesh (no draw call). */
export interface FireParticleCaps {
  flames: number;
  sparks: number;
  smoke: number;
}

const FLAME = 0;
const SPARK = 1;
const SMOKE = 2;

const VERT = /* glsl */ `
  attribute vec4 aA; // xyz position, size
  attribute vec4 aB; // type, age 0..1, seed, strength
  uniform vec2 uWind;
  varying vec2 vQ;
  varying vec4 vB;
  void main() {
    vec3 c = aA.xyz;
    float s = aA.w;
    vec2 q = position.xy;
    vec3 p;
    if (aB.x < 0.5) {
      // flame: a card standing on the ground, leaning downwind, turned toward the camera about its axis
      vec3 axis = normalize(vec3(uWind.x * 0.5, 1.0, uWind.y * 0.5));
      vec3 side = cross(axis, cameraPosition - c);
      side = length(side) > 1e-4 ? normalize(side) : vec3(1.0, 0.0, 0.0);
      p = c + side * q.x * s * 0.55 + axis * (q.y * 0.5 + 0.5) * s * 1.45;
    } else {
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      p = c + (right * q.x + up * q.y) * s;
    }
    vQ = q;
    vB = aB;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;

const FRAG = /* glsl */ `
  uniform float uFireTime, uFireGlow, uNight;
  varying vec2 vQ;
  varying vec4 vB;
  float h1(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y); }
  void main() {
    float age = vB.y;
    float seed = vB.z;
    float strength = vB.w;
    if (vB.x < 0.5) {
      // flame: soft teardrop, licking upward; white-gold core, orange body, red tips
      float y = vQ.y * 0.5 + 0.5;
      float t = uFireTime;
      float n = n2(vec2(vQ.x * 2.3 + seed * 17.0, y * 2.8 - t * 3.4)) * 0.65 + n2(vec2(vQ.x * 5.1 - seed * 9.0, y * 5.5 - t * 6.1)) * 0.35;
      // broad soft base narrowing into licking tongues; the noise splits the top into wisps
      float width = pow(max(1.0 - y, 0.0), 0.85) * (0.85 + 0.3 * sin(y * 5.0 + t * 6.0 + seed * 30.0) * y);
      float d = abs(vQ.x + (n - 0.5) * 0.5 * y) / max(width, 0.02);
      float top = 1.0 - smoothstep(0.35, 0.95, y + (n - 0.5) * 0.6);
      float mask = (1.0 - smoothstep(0.1, 1.0, d)) * smoothstep(0.0, 0.14, y) * top;
      mask *= 0.55 + 0.45 * n;
      float life = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.55, 1.0, age));
      float temp = mask * (0.95 - y * 0.6);
      vec3 col = mix(vec3(0.75, 0.09, 0.015), vec3(1.5, 0.48, 0.08), smoothstep(0.08, 0.45, temp));
      col = mix(col, vec3(1.75, 1.15, 0.5), smoothstep(0.6, 0.95, temp));
      float a = mask * life * strength;
      gl_FragColor = vec4(col * a * uFireGlow, 0.0);
    } else if (vB.x < 1.5) {
      // spark: a hot dot that cools from gold to red as it rises
      float m = max(1.0 - length(vQ), 0.0);
      m *= m;
      float tw = 0.65 + 0.35 * sin(uFireTime * 40.0 + seed * 60.0);
      vec3 col = mix(vec3(1.9, 0.85, 0.3), vec3(1.2, 0.25, 0.05), age);
      gl_FragColor = vec4(col * m * tw * (1.0 - age) * strength * uFireGlow, 0.0);
    } else {
      // smoke: thin, soft, drifting; warm-lit near the ground
      float n = n2(vQ * 1.6 + seed * 11.0 + uFireTime * 0.15);
      float m = 1.0 - smoothstep(0.15, 1.0, length(vQ) + (n - 0.5) * 0.45);
      float life = smoothstep(0.0, 0.2, age) * (1.0 - smoothstep(0.45, 1.0, age));
      float a = m * life * strength;
      vec3 col = mix(vec3(0.16, 0.14, 0.125), vec3(0.07, 0.065, 0.07), uNight);
      col += vec3(0.25, 0.09, 0.02) * (1.0 - age) * (1.0 - age) * 0.6;
      gl_FragColor = vec4(col * a, a);
    }
  }`;

/**
 * Flames, sparks and smoke for the grass fire, as one instanced draw call. Flames and sparks add
 * light (alpha 0); smoke blends over. Premultiplied alpha lets both live in the same pass.
 * Everything is pooled in typed arrays; a frame allocates nothing.
 */
export class FireParticles {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly aA: THREE.InstancedBufferAttribute;
  private readonly aB: THREE.InstancedBufferAttribute;
  private readonly cap: number;
  private readonly px: Float32Array; private readonly py: Float32Array; private readonly pz: Float32Array;
  private readonly vx: Float32Array; private readonly vy: Float32Array; private readonly vz: Float32Array;
  private readonly s0: Float32Array; private readonly s1: Float32Array;
  private readonly life: Float32Array; private readonly age: Float32Array;
  private readonly kind: Uint8Array; private readonly seed: Float32Array; private readonly str: Float32Array;
  private count = 0;
  private readonly alive = [0, 0, 0];
  private caps: FireParticleCaps = { flames: 0, sparks: 0, smoke: 0 };
  private readonly rng = new Rng(4242);
  private readonly rangeA = { start: 0, count: 0 };
  private readonly rangeB = { start: 0, count: 0 };
  private flameDebt = 0;
  private smokeDebt = 0;

  constructor(uniforms: Record<string, THREE.IUniform>, cap = 480) {
    this.cap = cap;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.aB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.aA.setUsage(THREE.DynamicDrawUsage);
    this.aB.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', this.aA);
    g.setAttribute('aB', this.aB);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquation: THREE.AddEquation,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.px = new Float32Array(cap); this.py = new Float32Array(cap); this.pz = new Float32Array(cap);
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap); this.vz = new Float32Array(cap);
    this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap);
    this.life = new Float32Array(cap); this.age = new Float32Array(cap);
    this.kind = new Uint8Array(cap); this.seed = new Float32Array(cap); this.str = new Float32Array(cap);
  }

  setCaps(c: FireParticleCaps): void {
    this.caps = { flames: Math.min(c.flames, this.cap), sparks: c.sparks, smoke: c.smoke };
    if (c.flames + c.sparks + c.smoke === 0) this.clear();
  }

  clear(): void {
    this.count = 0;
    this.alive[0] = this.alive[1] = this.alive[2] = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  update(dt: number, f: FireField): void {
    const caps = this.caps;
    if (caps.flames + caps.sparks + caps.smoke === 0) return;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    this.spawn(dt, f);
    this.simulate(dt);
    this.upload();
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  // ---------------------------------------------------------------------------------------------

  private spawn(dt: number, f: FireField): void {
    const caps = this.caps;
    if (f.burningCount === 0 && f.activeCount === 0) return;
    // a flame for about every five burning cells, up to the cap: enough to read as a fire front,
    // few enough that overlapping additive cards never wash out to white
    const want = Math.min(caps.flames, f.burningCount * 0.2);
    this.flameDebt += Math.max(0, want - this.alive[FLAME]) * Math.min(1, dt * 9);
    let tries = 0;
    while (this.flameDebt >= 1 && tries++ < 64 && f.activeCount > 0) {
      const k = f.active[(this.rng.next() * f.activeCount) | 0];
      // flames live on the leading edge: cells that have only just caught
      if (f.state[k] !== CellState.Burning || f.char[k] > 0.6) continue;
      this.flameDebt -= 1;
      const heat = f.heat[k];
      const x = f.cellX(k) + (this.rng.next() - 0.5) * f.cell * 1.3;
      const z = f.cellZ(k) + (this.rng.next() - 0.5) * f.cell * 1.3;
      const y = groundY(x, z) - 0.05;
      const size = (0.36 + 0.5 * heat) * this.rng.range(0.7, 1.25) * (0.7 + 0.5 * f.baseFuelAt(k));
      this.add(FLAME, x, y, z, WIND.x * 0.15, 0.18, WIND.z * 0.15, size, size * 0.6, this.rng.range(0.45, 0.85), 0.42 + 0.2 * heat);
      if (this.alive[SPARK] < caps.sparks && this.rng.chance(0.3)) {
        this.add(SPARK, x, y + size * 0.6, z,
          WIND.x * WIND.speed * 0.6 + (this.rng.next() - 0.5) * 0.9, this.rng.range(1.4, 3.2), WIND.z * WIND.speed * 0.6 + (this.rng.next() - 0.5) * 0.9,
          this.rng.range(0.025, 0.055), 0.015, this.rng.range(0.7, 1.6), 1);
      }
    }
    if (this.flameDebt > 8) this.flameDebt = 8;
    // thin smoke from flames and from cooling embers
    if (caps.smoke > 0 && this.alive[SMOKE] < caps.smoke) {
      this.smokeDebt += Math.min(f.activeCount, 400) * 0.004 * dt * 15;
      tries = 0;
      while (this.smokeDebt >= 1 && tries++ < 16) {
        const k = f.active[(this.rng.next() * f.activeCount) | 0];
        const s = f.state[k];
        if (s !== CellState.Burning && s !== CellState.Cooling) continue;
        this.smokeDebt -= 1;
        const x = f.cellX(k) + (this.rng.next() - 0.5) * f.cell;
        const z = f.cellZ(k) + (this.rng.next() - 0.5) * f.cell;
        const burning = s === CellState.Burning;
        this.add(SMOKE, x, groundY(x, z) + (burning ? 0.6 : 0.2), z, WIND.x * 0.3, this.rng.range(0.45, 0.85), WIND.z * 0.3,
          this.rng.range(0.4, 0.7), this.rng.range(1.8, 2.8), this.rng.range(3, 5), (burning ? 0.2 : 0.11) * (0.5 + 0.5 * f.heat[k]));
        if (this.alive[SMOKE] >= caps.smoke) break;
      }
      if (this.smokeDebt > 4) this.smokeDebt = 4;
    }
  }

  private add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, str: number): void {
    if (this.count >= this.cap) return;
    const i = this.count++;
    this.kind[i] = kind;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.s0[i] = s0; this.s1[i] = s1;
    this.life[i] = life; this.age[i] = 0;
    this.seed[i] = this.rng.next();
    this.str[i] = str;
    this.alive[kind]++;
  }

  private simulate(dt: number): void {
    const wx = WIND.x * WIND.speed;
    const wz = WIND.z * WIND.speed;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt / this.life[i];
      if (this.age[i] >= 1) {
        this.alive[this.kind[i]]--;
        this.copy(--this.count, i);
        i--;
        continue;
      }
      const k = this.kind[i];
      if (k === SPARK) {
        // rise, slow, drift with the wind and flutter
        this.vy[i] -= 1.1 * dt;
        this.vx[i] += (wx - this.vx[i]) * dt * 0.8 + Math.sin(this.age[i] * 19 + this.seed[i] * 40) * dt * 1.5;
        this.vz[i] += (wz - this.vz[i]) * dt * 0.8;
      } else if (k === SMOKE) {
        this.vx[i] += (wx * 0.9 - this.vx[i]) * dt * 0.5;
        this.vz[i] += (wz * 0.9 - this.vz[i]) * dt * 0.5;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
    }
  }

  private copy(from: number, to: number): void {
    if (from === to) return;
    this.kind[to] = this.kind[from];
    this.px[to] = this.px[from]; this.py[to] = this.py[from]; this.pz[to] = this.pz[from];
    this.vx[to] = this.vx[from]; this.vy[to] = this.vy[from]; this.vz[to] = this.vz[from];
    this.s0[to] = this.s0[from]; this.s1[to] = this.s1[from];
    this.life[to] = this.life[from]; this.age[to] = this.age[from];
    this.seed[to] = this.seed[from]; this.str[to] = this.str[from];
  }

  private upload(): void {
    const a = this.aA.array as Float32Array;
    const b = this.aB.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      const t = this.age[i];
      a[o] = this.px[i]; a[o + 1] = this.py[i]; a[o + 2] = this.pz[i];
      a[o + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      b[o] = this.kind[i]; b[o + 1] = t; b[o + 2] = this.seed[i]; b[o + 3] = this.str[i];
    }
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    this.rangeA.count = this.rangeB.count = this.count * 4;
    this.aA.updateRanges.length = 0;
    this.aB.updateRanges.length = 0;
    this.aA.updateRanges.push(this.rangeA);
    this.aB.updateRanges.push(this.rangeB);
    this.aA.needsUpdate = true;
    this.aB.needsUpdate = true;
  }
}
