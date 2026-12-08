import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Procedural savanna trees: leaning acacias with a flat umbrella canopy, and squat
 * bottle-shaped baobabs. Original geometry and shaders (no external model or texture files).
 * Drawn through `InstancedMesh` so a whole forest costs a handful of draw calls, with GPU wind
 * sway and a push field that bends canopies away from the player, matching `grass.ts`'s wind
 * and push model so the two read as one living world.
 */

export type TreeKind = 'acacia' | 'baobab';
export type TreeQuality = 'low' | 'medium' | 'high';

const QUALITY: Record<TreeQuality, { radial: number; cards: number }> = {
  low: { radial: 5, cards: 0.45 },
  medium: { radial: 7, cards: 0.75 },
  high: { radial: 9, cards: 1 },
};

/** One built variant's geometry, ready to be instanced many times by `createForest`. */
export interface TreeVariant {
  kind: TreeKind;
  trunk: THREE.BufferGeometry;
  foliage: THREE.BufferGeometry;
  trunkColor: THREE.Color;
}

export interface Placement {
  x: number;
  z: number;
  rot: number;
  scale: number;
  variant: number; // index into the variants array passed to createForest
}

export interface TreeWind {
  uWindStrength: { value: number };
  uPushRadius: { value: number };
  uPushStrength: { value: number };
  uTime: { value: number };
  uPush: { value: Float32Array }; // MAX_PUSH entries of (x, z, radius, strength)
  /** Direction toward the key light (the shared sun, see core/environment/sunState). */
  uSun: { value: THREE.Vector3 };
}

export const MAX_TREE_PUSH = 6;

export function createTreeWind(): TreeWind {
  return {
    uWindStrength: { value: 0.35 },
    uPushRadius: { value: 4.5 },
    uPushStrength: { value: 0.9 },
    uTime: { value: 0 },
    uPush: { value: new Float32Array(MAX_TREE_PUSH * 4) },
    uSun: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
  };
}

export interface TreePusher {
  x: number;
  z: number;
  r: number;
  s: number;
}

export function updateTreeWind(wind: TreeWind, time: number, pushers: readonly TreePusher[]): void {
  wind.uTime.value = time;
  const arr = wind.uPush.value;
  for (let i = 0; i < MAX_TREE_PUSH; i++) {
    const p = pushers[i];
    arr[i * 4] = p ? p.x : 1e5;
    arr[i * 4 + 1] = p ? p.z : 1e5;
    arr[i * 4 + 2] = p ? p.r : 0;
    arr[i * 4 + 3] = p ? p.s : 0;
  }
}

// ---- geometry builders -----------------------------------------------------------------

/** A tapered, slightly bent tube along a path of points, with bark ridges baked into the
 *  normals via radial displacement. Shared by acacia trunks/limbs and baobab trunks. */
function addTube(
  positions: number[],
  normals: number[],
  indices: number[],
  path: { x: number; y: number; z: number; r: number }[],
  radial: number,
  ridgeAmp: number,
  ridges: number,
  seed: number,
): void {
  const rng = new Rng(seed);
  const base = positions.length / 3;
  const ringPhase = rng.next() * Math.PI * 2;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(path.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tz = next.z - prev.z;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const dirX = tx / tl;
    const dirY = ty / tl;
    const dirZ = tz / tl;
    // an arbitrary perpendicular basis for the ring
    let ux = 1;
    let uy = 0;
    let uz = 0;
    if (Math.abs(dirY) > 0.9) { ux = 0; uz = 1; }
    const rightX = uy * dirZ - uz * dirY;
    const rightY = uz * dirX - ux * dirZ;
    const rightZ = ux * dirY - uy * dirX;
    const rl = Math.hypot(rightX, rightY, rightZ) || 1;
    const rx = rightX / rl;
    const ry = rightY / rl;
    const rz = rightZ / rl;
    const upX = dirY * rz - dirZ * ry;
    const upY = dirZ * rx - dirX * rz;
    const upZ = dirX * ry - dirY * rx;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2 + ringPhase;
      const ridge = 1 + Math.sin(a * ridges) * ridgeAmp;
      const cx = Math.cos(a) * p.r * ridge;
      const cy = Math.sin(a) * p.r * ridge;
      const px = p.x + rx * cx + upX * cy;
      const py = p.y + ry * cx + upY * cy;
      const pz = p.z + rz * cx + upZ * cy;
      positions.push(px, py, pz);
      const nx = rx * Math.cos(a) + upX * Math.sin(a);
      const ny = ry * Math.cos(a) + upY * Math.sin(a);
      const nz = rz * Math.cos(a) + upZ * Math.sin(a);
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = base + i * (radial + 1) + j;
      const b = a + 1;
      const c = base + (i + 1) * (radial + 1) + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
}

/** A single flat leaf card, double-sided, centred at the origin and facing +Y by default
 *  (callers offset/rotate per-card). Soft outward normals (not facing straight up) make the
 *  lit canopy read as a rounded volume instead of a flat disc. */
function addLeafCard(positions: number[], normals: number[], uvs: number[], indices: number[], cx: number, cy: number, cz: number, nx: number, ny: number, nz: number, size: number, rng: Rng): void {
  const base = positions.length / 3;
  const yaw = rng.next() * Math.PI * 2;
  const w = size * (0.7 + rng.next() * 0.6);
  const h = size * (0.7 + rng.next() * 0.6);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const corners: [number, number][] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  for (const [lx, lz] of corners) {
    const rxl = lx * cos - lz * sin;
    const rzl = lx * sin + lz * cos;
    positions.push(cx + rxl, cy, cz + rzl);
    normals.push(nx, ny, nz);
    uvs.push((lx / w) + 0.5, (lz / h) + 0.5);
  }
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** Leaning acacia: a curved trunk with root flare, two to three forking limbs, and a flat
 *  umbrella canopy of leaf cards clustered above. */
function buildAcacia(seed: number, quality: TreeQuality): TreeVariant {
  const rng = new Rng(seed);
  const q = QUALITY[quality];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const lean = (rng.next() - 0.5) * 0.5;
  const trunkH = 3.4 + rng.next() * 1.2;
  const path: { x: number; y: number; z: number; r: number }[] = [];
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    path.push({ x: Math.sin(t * Math.PI * 0.5) * lean * trunkH, y: t * trunkH, z: 0, r: 0.34 * (1 - t * 0.78) + (t < 0.15 ? 0.12 * (0.15 - t) / 0.15 : 0) });
  }
  addTube(positions, normals, indices, path, q.radial, 0.14, 7, seed);

  // two to three limbs forking from the upper trunk, each ending in a leaf cluster
  const limbCount = 2 + Math.floor(rng.next() * 2);
  const canopyAnchors: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < limbCount; i++) {
    const forkT = 0.55 + rng.next() * 0.3;
    const start = path[Math.floor(forkT * steps)];
    const ang = (i / limbCount) * Math.PI * 2 + rng.next() * 0.8;
    const limbLen = 1.6 + rng.next() * 1.1;
    const limbPath = [];
    for (let j = 0; j <= 4; j++) {
      const t = j / 4;
      limbPath.push({
        x: start.x + Math.cos(ang) * limbLen * t,
        y: start.y + limbLen * 0.55 * t,
        z: Math.sin(ang) * limbLen * t,
        r: 0.1 * (1 - t * 0.7),
      });
    }
    addTube(positions, normals, indices, limbPath, Math.max(4, q.radial - 3), 0.1, 5, seed + i + 1);
    canopyAnchors.push(limbPath[limbPath.length - 1]);
  }
  canopyAnchors.push({ x: path[steps].x, y: path[steps].y + 0.3, z: 0 });

  // flat umbrella canopy: leaf cards scattered across a wide, shallow disc above the limbs
  const leafPositions: number[] = [];
  const leafNormals: number[] = [];
  const leafUvs: number[] = [];
  const leafIndices: number[] = [];
  const canopyY = trunkH + 0.5;
  const canopyR = 2.1 + rng.next() * 0.6;
  // denser umbrella: the first pass (70 cards of 0.75 m) read as a few floating lily pads
  const cardCount = Math.round(115 * q.cards);
  for (let i = 0; i < cardCount; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(rng.next()) * canopyR;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const bumpH = (1 - (r / canopyR) ** 2) * 0.9;
    const cy = canopyY + bumpH + (rng.next() - 0.5) * 0.3;
    // normals point outward and slightly up, not straight up, so the lit canopy looks rounded
    const nlen = Math.hypot(cx, cz) || 1;
    const nx = (cx / nlen) * 0.5;
    const nz = (cz / nlen) * 0.5;
    const ny = 0.75;
    addLeafCard(leafPositions, leafNormals, leafUvs, leafIndices, cx, cy, cz, nx, ny, nz, 0.95, rng);
  }
  const foliage = new THREE.BufferGeometry();
  foliage.setAttribute('position', new THREE.Float32BufferAttribute(leafPositions, 3));
  foliage.setAttribute('normal', new THREE.Float32BufferAttribute(leafNormals, 3));
  foliage.setAttribute('uv', new THREE.Float32BufferAttribute(leafUvs, 2));
  foliage.setIndex(leafIndices);

  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trunk.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  trunk.setIndex(indices);

  return { kind: 'acacia', trunk, foliage, trunkColor: new THREE.Color(0x5a4228) };
}

/** Baobab: a swollen, fluted bottle trunk with root buttresses, a few stubby limbs, and a
 *  sparse high crown — the trunk is the show, not the canopy. */
function buildBaobab(seed: number, quality: TreeQuality): TreeVariant {
  const rng = new Rng(seed);
  const q = QUALITY[quality];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const trunkH = 5 + rng.next() * 1.6;
  const path: { x: number; y: number; z: number; r: number }[] = [];
  const steps = 9;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // swollen middle, tapering at the base (buttress flare) and the crown
    const bulge = Math.sin(t * Math.PI) ** 0.6;
    const r = 0.55 + bulge * 0.95 + (t < 0.1 ? 0.5 * (0.1 - t) / 0.1 : 0);
    path.push({ x: 0, y: t * trunkH, z: 0, r });
  }
  addTube(positions, normals, indices, path, q.radial + 2, 0.22, 10, seed);

  // a few stubby limbs near the top
  const limbCount = 3 + Math.floor(rng.next() * 2);
  const canopyAnchors: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < limbCount; i++) {
    const ang = (i / limbCount) * Math.PI * 2 + rng.next() * 0.6;
    const limbLen = 0.8 + rng.next() * 0.5;
    const start = path[steps];
    const end = { x: Math.cos(ang) * limbLen, y: start.y + limbLen * 0.4, z: Math.sin(ang) * limbLen };
    addTube(positions, normals, indices, [
      { x: start.x, y: start.y, z: start.z, r: 0.22 },
      { x: end.x, y: end.y, z: end.z, r: 0.08 },
    ], Math.max(4, q.radial - 3), 0.08, 4, seed + i + 1);
    canopyAnchors.push(end);
  }

  const leafPositions: number[] = [];
  const leafNormals: number[] = [];
  const leafUvs: number[] = [];
  const leafIndices: number[] = [];
  const cardCount = Math.round(34 * q.cards);
  for (let i = 0; i < cardCount; i++) {
    const anchor = canopyAnchors[Math.floor(rng.next() * canopyAnchors.length)];
    const spread = 0.7;
    const cx = anchor.x + (rng.next() - 0.5) * spread;
    const cz = anchor.z + (rng.next() - 0.5) * spread;
    const cy = anchor.y + rng.next() * 0.6;
    const nlen = Math.hypot(cx, cz) || 1;
    addLeafCard(leafPositions, leafNormals, leafUvs, leafIndices, cx, cy, cz, (cx / nlen) * 0.6, 0.7, (cz / nlen) * 0.6, 0.55, rng);
  }
  const foliage = new THREE.BufferGeometry();
  foliage.setAttribute('position', new THREE.Float32BufferAttribute(leafPositions, 3));
  foliage.setAttribute('normal', new THREE.Float32BufferAttribute(leafNormals, 3));
  foliage.setAttribute('uv', new THREE.Float32BufferAttribute(leafUvs, 2));
  foliage.setIndex(leafIndices);

  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trunk.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  trunk.setIndex(indices);

  return { kind: 'baobab', trunk, foliage, trunkColor: new THREE.Color(0x8a6a44) };
}

export function buildTree(kind: TreeKind, seed: number, quality: TreeQuality): TreeVariant {
  return kind === 'acacia' ? buildAcacia(seed, quality) : buildBaobab(seed, quality);
}

// ---- scattering -------------------------------------------------------------------------

/** Scatters `count` trees across `area`, keeping `clear.r` metres around `clear` free (the
 *  player spawn), respecting `minSpacing`, and picking a variant per `weights` (same order as
 *  the variants array passed to `createForest`). Deterministic for a given `seed`. */
export function scatterPlacements(
  count: number,
  area: { x: number; z: number; w: number; d: number },
  weights: readonly number[],
  seed: number,
  minSpacing: number,
  clear: { x: number; z: number; r: number },
  heightAt?: (x: number, z: number) => number,
): Placement[] {
  const rng = new Rng(seed);
  const out: Placement[] = [];
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  let guard = 0;
  while (out.length < count && guard++ < count * 40) {
    const x = area.x + (rng.next() - 0.5) * area.w;
    const z = area.z + (rng.next() - 0.5) * area.d;
    if (Math.hypot(x - clear.x, z - clear.z) < clear.r) continue;
    let tooClose = false;
    for (const p of out) {
      if (Math.hypot(x - p.x, z - p.z) < minSpacing) { tooClose = true; break; }
    }
    if (tooClose) continue;
    let pick = rng.next() * totalWeight;
    let variant = 0;
    for (let i = 0; i < weights.length; i++) {
      if (pick < weights[i]) { variant = i; break; }
      pick -= weights[i];
    }
    void heightAt; // reserved: the world is flat today, so ground height is always 0
    out.push({ x, z, rot: rng.next() * Math.PI * 2, scale: 0.8 + rng.next() * 0.5, variant });
  }
  return out;
}

// ---- forest: instanced draw of every variant, wind and push ----------------------------

const WIND_CHUNK = /* glsl */ `
  uniform float uWindStrength, uPushRadius, uPushStrength, uTime;
  uniform vec4 uPush[${MAX_TREE_PUSH}];

  // displaces a world-space offset from the trunk base (relHeight 0 at the root, ~1 at the
  // canopy) by GPU wind sway and by bending away from any nearby pusher
  vec3 applyTreeMotion(vec3 worldPos, vec3 treeBase, float relHeight, float phase) {
    vec3 off = worldPos - treeBase;
    float sway = sin(uTime * 1.1 + phase) * 0.6 + sin(uTime * 0.37 + phase * 1.7) * 0.4;
    off.x += sway * uWindStrength * relHeight * relHeight;
    off.z += cos(uTime * 0.9 + phase * 1.3) * uWindStrength * 0.7 * relHeight * relHeight;
    for (int i = 0; i < ${MAX_TREE_PUSH}; i++) {
      vec4 p = uPush[i];
      if (p.w <= 0.0) continue;
      vec2 d = treeBase.xz - p.xy;
      float dist = length(d);
      float k = (1.0 - smoothstep(0.0, uPushRadius, dist)) * p.w * uPushStrength * relHeight;
      if (k > 0.0001) {
        vec2 dir = dist > 0.001 ? d / dist : vec2(1.0, 0.0);
        off.xz += dir * k * 1.4;
      }
    }
    return treeBase + off;
  }
`;

function makeTrunkMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    lights: false,
    uniforms: { uTime: { value: 0 }, uWindStrength: { value: 0 }, uPushRadius: { value: 4.5 }, uPushStrength: { value: 0.9 }, uPush: { value: new Array(MAX_TREE_PUSH).fill(null).map(() => new THREE.Vector4()) }, uColor: { value: color }, uSun: { value: new THREE.Vector3(0.3, 0.8, 0.2) } },
    vertexShader: /* glsl */ `
      ${WIND_CHUNK}
      varying vec3 vNormal;
      varying float vLight;
      void main() {
        vec4 base = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        float relHeight = clamp(position.y / 6.0, 0.0, 1.0);
        float phase = base.x * 0.3 + base.z * 0.7;
        vec3 moved = applyTreeMotion(wp.xyz, base.xyz, relHeight, phase);
        vNormal = normalize(mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(moved, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uSun;
      varying vec3 vNormal;
      void main() {
        float lit = max(dot(normalize(vNormal), normalize(uSun)), 0.0) * 0.6 + 0.4;
        float ridgeShade = 0.85 + 0.15 * vNormal.y;
        gl_FragColor = vec4(uColor * lit * ridgeShade, 1.0);
      }
    `,
  });
}

function makeFoliageMaterial(light: THREE.Color, dark: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    lights: false,
    // leaf cards are single quads at random yaw (see addLeafCard) — without DoubleSide, the
    // default FrontSide culls whichever half of the canopy happens to face away from the
    // camera, which reads as patchy from most angles and as an empty canopy from others.
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uWindStrength: { value: 0 }, uPushRadius: { value: 4.5 }, uPushStrength: { value: 0.9 }, uPush: { value: new Array(MAX_TREE_PUSH).fill(null).map(() => new THREE.Vector4()) }, uLight: { value: light }, uDark: { value: dark }, uSun: { value: new THREE.Vector3(0.3, 0.8, 0.2) } },
    vertexShader: /* glsl */ `
      ${WIND_CHUNK}
      varying vec3 vNormal;
      varying vec2 vUv;
      void main() {
        vec4 base = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        float phase = base.x * 0.3 + base.z * 0.7;
        // canopy sways a bit more than the trunk — it's lighter and catches more wind
        vec3 moved = applyTreeMotion(wp.xyz, base.xyz, 1.0, phase);
        vNormal = normalize(mat3(instanceMatrix) * normal);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(moved, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight, uDark, uSun;
      varying vec3 vNormal;
      varying vec2 vUv;
      void main() {
        // soft round leaf-card alpha, procedural (no texture file)
        float d = length(vUv - 0.5) * 2.0;
        if (d > 1.0) discard;
        float alpha = smoothstep(1.0, 0.75, d);
        // cards are DoubleSide (see material setup): flip the normal on the back face so
        // backlit leaves don't shade as if lit from inside the canopy
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        float lit = max(dot(n, normalize(uSun)), 0.0);
        // darker canopy interior (fake ambient occlusion): cards whose normal points more
        // upward than outward are deeper in the mass and read a touch darker
        float interior = clamp(1.0 - n.y, 0.0, 1.0);
        vec3 col = mix(uDark, uLight, lit * 0.7 + 0.3) * mix(1.0, 0.75, interior);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export interface Forest {
  group: THREE.Group;
  /** Pushes the current `TreeWind` state (time + push field) into every material. Call once
   *  per frame after `updateTreeWind`. */
  sync(): void;
  /**
   * Hides every standing tree within `radius` of (x, z) for which `pick(distance)` is true, and returns them
   * so the caller can fly them away. Hidden trees come back on `restore()`.
   */
  uproot(x: number, z: number, radius: number, pick: (distance: number, placement: Placement) => boolean): Placement[];
  restore(): void;
  dispose(): void;
}

/** Builds one InstancedMesh per variant per part (trunk, foliage) — so a forest of any size
 *  costs `variants.length * 2` draw calls, not one per tree — and wires them to `wind`. */
export function createForest(variants: TreeVariant[], placements: readonly Placement[], wind: TreeWind): Forest {
  const group = new THREE.Group();
  const materials: THREE.ShaderMaterial[] = [];
  const geometriesOwned: THREE.BufferGeometry[] = [];
  const meshes: THREE.InstancedMesh[] = [];

  const byVariant = new Map<number, Placement[]>();
  for (const p of placements) {
    const list = byVariant.get(p.variant);
    if (list) list.push(p);
    else byVariant.set(p.variant, [p]);
  }

  const entries: { trunk: THREE.InstancedMesh; foliage: THREE.InstancedMesh; i: number; p: Placement; gone: boolean }[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const posV = new THREE.Vector3();
  const scaleV = new THREE.Vector3();

  variants.forEach((v, vi) => {
    const list = byVariant.get(vi) ?? [];
    if (!list.length) return;
    // warmer olive-gold rather than lime, so the canopy sits in the golden-hour palette
    const leafLight = v.kind === 'acacia' ? new THREE.Color(0xa8a63e) : new THREE.Color(0x8a9a3e);
    const leafDark = v.kind === 'acacia' ? new THREE.Color(0x3f5a1c) : new THREE.Color(0x3c4a1c);
    const trunkMat = makeTrunkMaterial(v.trunkColor);
    const foliageMat = makeFoliageMaterial(leafLight, leafDark);
    materials.push(trunkMat, foliageMat);

    const trunkMesh = new THREE.InstancedMesh(v.trunk, trunkMat, list.length);
    const foliageMesh = new THREE.InstancedMesh(v.foliage, foliageMat, list.length);
    trunkMesh.castShadow = true;
    foliageMesh.castShadow = false; // keep shadows coming from trunks only, per the art direction
    trunkMesh.receiveShadow = true;

    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      m.compose(posV.set(p.x, 0, p.z), q, scaleV.setScalar(p.scale));
      trunkMesh.setMatrixAt(i, m);
      foliageMesh.setMatrixAt(i, m);
      entries.push({ trunk: trunkMesh, foliage: foliageMesh, i, p, gone: false });
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    foliageMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.computeBoundingSphere();
    foliageMesh.computeBoundingSphere();
    meshes.push(trunkMesh, foliageMesh);
    group.add(trunkMesh, foliageMesh);
  });

  const sync = (): void => {
    for (const mat of materials) {
      mat.uniforms.uTime.value = wind.uTime.value;
      mat.uniforms.uWindStrength.value = wind.uWindStrength.value;
      mat.uniforms.uPushRadius.value = wind.uPushRadius.value;
      mat.uniforms.uPushStrength.value = wind.uPushStrength.value;
      (mat.uniforms.uSun.value as THREE.Vector3).copy(wind.uSun.value);
      const dst = mat.uniforms.uPush.value as THREE.Vector4[];
      const src = wind.uPush.value;
      for (let i = 0; i < MAX_TREE_PUSH; i++) dst[i].set(src[i * 4], src[i * 4 + 1], src[i * 4 + 2], src[i * 4 + 3]);
    }
  };
  // tick once up front so the first frame already has the right wind/push state
  sync();

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const setGone = (e: (typeof entries)[number], gone: boolean): void => {
    e.gone = gone;
    if (gone) {
      e.trunk.setMatrixAt(e.i, zero);
      e.foliage.setMatrixAt(e.i, zero);
    } else {
      const qq = new THREE.Quaternion().setFromAxisAngle(up, e.p.rot);
      const mm = new THREE.Matrix4().compose(new THREE.Vector3(e.p.x, 0, e.p.z), qq, new THREE.Vector3().setScalar(e.p.scale));
      e.trunk.setMatrixAt(e.i, mm);
      e.foliage.setMatrixAt(e.i, mm);
    }
    e.trunk.instanceMatrix.needsUpdate = true;
    e.foliage.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    sync,
    uproot(x, z, radius, pick): Placement[] {
      const out: Placement[] = [];
      for (const e of entries) {
        if (e.gone) continue;
        const d = Math.hypot(e.p.x - x, e.p.z - z);
        if (d > radius || !pick(d, e.p)) continue;
        setGone(e, true);
        out.push(e.p);
      }
      return out;
    },
    restore(): void {
      for (const e of entries) if (e.gone) setGone(e, false);
    },
    dispose(): void {
      for (const mesh of meshes) group.remove(mesh);
      for (const v of variants) { geometriesOwned.push(v.trunk, v.foliage); }
      for (const g of geometriesOwned) g.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
