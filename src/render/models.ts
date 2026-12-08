import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Lazy loader for the Meshy models in public/models. Nothing here blocks the first frame: the game
 * starts with primitive stand-ins and swaps in each model as it arrives. If the manifest or a file
 * is missing (offline, or not generated yet) the stand-ins simply stay.
 */

export interface ModelInfo {
  height: number;
  kind: 'enemy' | 'landmark' | 'prop';
  lod1: boolean;
}

export interface LoadedModel {
  id: string;
  info: ModelInfo;
  /** Root with the model standing on y=0, centred on x/z, scaled to `info.height`. */
  root: THREE.Group;
  /** The first mesh, for instancing, and the scale and offsets that fit it to the game. */
  mesh: THREE.Mesh | null;
  fit: { scale: number; offset: THREE.Vector3 };
  triangles: number;
}

const BASE = './models/';

/** Meshy materials can come out very metallic; with no environment map that reads as black. */
function tame(m: THREE.Material): void {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial) return;
  s.metalness = Math.min(s.metalness, 0.35);
  s.roughness = Math.max(s.roughness, 0.55);
  s.envMapIntensity = 0;
}

export class ModelLibrary {
  private manifest: Record<string, ModelInfo> = {};
  private readonly loaded = new Map<string, LoadedModel>();
  private readonly pending = new Map<string, Promise<LoadedModel | null>>();
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private readonly listeners: ((m: LoadedModel) => void)[] = [];
  private ready: Promise<void> | null = null;
  /** Bytes fetched so far, for the performance report. */
  bytes = 0;

  /** Calls `cb` for every model, now and as they arrive. Returns a function that stops it. */
  onLoad(cb: (m: LoadedModel) => void): () => void {
    this.listeners.push(cb);
    for (const m of this.loaded.values()) cb(m);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  has(id: string): boolean {
    return this.loaded.has(id);
  }

  get(id: string): LoadedModel | null {
    return this.loaded.get(id) ?? null;
  }

  /** A fresh copy that shares geometry and materials with the original. */
  instance(id: string): THREE.Group | null {
    const m = this.loaded.get(id);
    return m ? (m.root.clone(true) as THREE.Group) : null;
  }

  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch(`${BASE}manifest.json`);
      if (res.ok) this.manifest = (await res.json()) as Record<string, ModelInfo>;
    } catch {
      this.manifest = {};
    }
  }

  /** Loads the listed models one after another, so they never compete with the game for bandwidth. */
  async preload(ids: string[]): Promise<void> {
    this.ready ??= this.loadManifest();
    await this.ready;
    for (const id of ids) {
      if (!this.manifest[id]) continue;
      await this.load(id);
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  load(id: string): Promise<LoadedModel | null> {
    const have = this.loaded.get(id);
    if (have) return Promise.resolve(have);
    let p = this.pending.get(id);
    if (!p) {
      p = this.fetchModel(id);
      this.pending.set(id, p);
    }
    return p;
  }

  private async fetchModel(id: string): Promise<LoadedModel | null> {
    const info = this.manifest[id];
    if (!info) return null;
    try {
      const res = await fetch(`${BASE}${id}.glb`);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      this.bytes += buf.byteLength;
      const gltf = await this.loader.parseAsync(buf, BASE);
      const model = this.prepare(id, info, gltf.scene);
      this.loaded.set(id, model);
      for (const l of this.listeners) l(model);
      return model;
    } catch (e) {
      console.info(`[models] ${id} not loaded:`, (e as Error).message);
      return null;
    }
  }

  private prepare(id: string, info: ModelInfo, scene: THREE.Group): LoadedModel {
    let triangles = 0;
    let mesh: THREE.Mesh | null = null;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      mesh ??= m;
      if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach(tame);
      m.castShadow = info.kind !== 'prop';
      triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
    });
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const scale = info.height / Math.max(size.y, 1e-4);
    const offset = new THREE.Vector3(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    const root = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(scene);
    scene.position.copy(offset);
    inner.scale.setScalar(scale);
    root.add(inner);
    return { id, info, root, mesh, fit: { scale, offset }, triangles };
  }
}

export const models = new ModelLibrary();
