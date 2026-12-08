import * as THREE from 'three';
import { heightAt, START } from '../core/map';
import { damp } from '../core/math';
import type { RaidSim, SimEvent } from '../core/sim';
import { QUALITY_TIERS, type Quality } from './qualityConfig';
import { ActorView } from './actorView';
import { FxView } from './fxView';
import { WorldView } from './worldView';

/** Owns the renderer, camera, and the three views. Resizes with the window. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.5, 500);
  private world: WorldView | null = null;
  private actors: ActorView | null = null;
  private fx: FxView | null = null;
  private quality: Quality;
  private shake = 0;
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hit = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private readonly look = new THREE.Vector3(START.x, 0, START.z);
  private time = 0;

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.camera.position.set(START.x, 36, START.z + 25);
    this.camera.lookAt(this.look);
    this.applyQuality(quality);
    window.addEventListener('resize', () => this.resize());
    this.resize();
    // a first frame before any raid: the title backdrop
    this.renderer.render(this.scene, this.camera);
  }

  applyQuality(q: Quality): void {
    this.quality = q;
    const t = QUALITY_TIERS[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, t.pixelRatioCap));
    this.renderer.shadowMap.enabled = t.shadowMapSize > 0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.resize();
  }

  get tier(): Quality {
    return this.quality;
  }

  resize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Builds the world for a new raid. */
  bind(sim: RaidSim): void {
    this.unbind();
    const t = QUALITY_TIERS[this.quality];
    this.world = new WorldView(this.scene, t.shadowMapSize > 0);
    this.actors = new ActorView(this.scene);
    this.fx = new FxView(this.scene, t.fxDensity);
    this.world.bind(sim);
  }

  unbind(): void {
    this.world?.dispose();
    this.actors?.dispose();
    this.fx?.dispose();
    this.world = this.actors = this.fx = null;
    this.scene.clear();
  }

  handle(events: SimEvent[], sim: RaidSim): void {
    for (const e of events) {
      this.fx?.handle(e, sim);
      if (e.t === 'hurt') this.shake = Math.min(1, this.shake + 0.12 + e.amount * 0.01);
      if (e.t === 'explode') this.shake = Math.min(1, this.shake + (e.kind === 'strike' ? 0.5 : 0.3));
    }
  }

  /** Cursor position on the ground plane under the player, or null before the camera is ready. */
  groundPoint(clientX: number, clientY: number, y: number): { x: number; z: number } | null {
    this.ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.plane.constant = -y;
    return this.ray.ray.intersectPlane(this.plane, this.hit) ? { x: this.hit.x, z: this.hit.z } : null;
  }

  /** Hub and summary backdrop: a slow orbit round the district. */
  renderOrbit(sim: RaidSim, dt: number): void {
    this.time += dt;
    const a = this.time * 0.07;
    this.camera.position.set(Math.cos(a) * 78, 46, Math.sin(a) * 78);
    this.camera.lookAt(0, 0, 0);
    if (this.world && this.actors && this.fx) {
      this.world.update(sim, this.time, 0, 0);
      this.actors.update(sim, this.time, dt);
      this.fx.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }

  render(sim: RaidSim | null, dt: number): void {
    this.time += dt;
    if (sim && this.world && this.actors && this.fx) {
      const p = sim.player;
      const gy = heightAt(p.x, p.z);
      // the camera leans a little toward where the player aims
      const lx = p.x + Math.cos(p.aim) * 3;
      const lz = p.z + Math.sin(p.aim) * 3;
      const k = damp(6, dt);
      this.look.x += (lx - this.look.x) * k;
      this.look.z += (lz - this.look.z) * k;
      this.look.y += (gy - this.look.y) * k;
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const sx = (Math.random() - 0.5) * this.shake * 0.8;
      const sz = (Math.random() - 0.5) * this.shake * 0.8;
      this.camera.position.set(this.look.x + sx, this.look.y + 36, this.look.z + 25 + sz);
      this.camera.lookAt(this.look.x, this.look.y, this.look.z);
      this.world.update(sim, this.time, this.camera.position.x, this.camera.position.z);
      this.actors.update(sim, this.time, dt);
      this.fx.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }
}
