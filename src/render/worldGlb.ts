import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Runtime models built by `scripts/build-assets.mjs`: `<name>_lod0.glb` (close / high) and `_lod1.glb` (far / low). */
const URLS = import.meta.glob('../assets/world/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export type Lod = 0 | 1;

/** One loaded static model: shared geometry and material, a bounding box in geometry space. */
export interface WorldModel {
  name: string;
  lod: Lod;
  /** The first mesh found. The runtime GLBs hold exactly one mesh. */
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** Scale and offset that stand the model on y=0, centred on x/z, at `height` units tall. */
  fit(height: number): { scale: number; offset: THREE.Vector3 };
  /** Bounding box of the geometry, in the geometry's own space. */
  box: THREE.Box3;
}

let loader: GLTFLoader | null = null;
const cache = new Map<string, Promise<WorldModel | null>>();

function getLoader(): GLTFLoader {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

export function worldModelUrl(name: string, lod: Lod): string | null {
  return URLS[`../assets/world/${name}_lod${lod}.glb`] ?? null;
}

/** Never rejects. A missing or broken file resolves to null so callers can fall back to a procedural look. */
export function loadWorldModel(name: string, lod: Lod): Promise<WorldModel | null> {
  const key = `${name}:${lod}`;
  let p = cache.get(key);
  if (!p) {
    p = load(name, lod);
    cache.set(key, p);
  }
  return p;
}

async function load(name: string, lod: Lod): Promise<WorldModel | null> {
  const url = worldModelUrl(name, lod);
  if (!url) {
    console.info(`[world] ${name}_lod${lod}.glb not shipped, using fallback`);
    return null;
  }
  try {
    const gltf = await getLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    let mesh: THREE.Mesh | null = null;
    gltf.scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    if (!mesh) return null;
    const m = mesh as THREE.Mesh;
    // Bake the node transform (the meshopt quantisation scale) into float positions so everything downstream
    // works in real model units, and so instances can share one geometry.
    const geometry = m.geometry.clone();
    // Quantised attributes are normalised integers; convert them to floats before transforming or they clamp.
    for (const key of Object.keys(geometry.attributes)) {
      const a = geometry.getAttribute(key) as THREE.BufferAttribute;
      if (a.array instanceof Float32Array) continue;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) {
        f[i * a.itemSize] = a.getX(i);
        if (a.itemSize > 1) f[i * a.itemSize + 1] = a.getY(i);
        if (a.itemSize > 2) f[i * a.itemSize + 2] = a.getZ(i);
        if (a.itemSize > 3) f[i * a.itemSize + 3] = a.getW(i);
      }
      geometry.setAttribute(key, new THREE.BufferAttribute(f, a.itemSize));
    }
    geometry.applyMatrix4(m.matrixWorld);
    geometry.computeBoundingBox();
    const material = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const box = geometry.boundingBox!.clone();
    return {
      name,
      lod,
      mesh: m,
      geometry,
      material,
      box,
      fit(height: number) {
        const h = Math.max(box.max.y - box.min.y, 1e-4);
        const scale = height / h;
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        return { scale, offset: new THREE.Vector3(-cx * scale, -box.min.y * scale, -cz * scale) };
      },
    };
  } catch (err) {
    console.error(`[world] failed to load ${name}_lod${lod}`, err);
    return null;
  }
}
