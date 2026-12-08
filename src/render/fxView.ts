import * as THREE from 'three';
import { heightAt } from '../core/map';
import type { RaidSim, SimEvent } from '../core/sim';

interface Timed<T extends THREE.Object3D> {
  obj: T;
  life: number;
  max: number;
  s0: number;
  s1: number;
}

/** Short-lived effects: muzzle flashes, hit sparks, explosions, lightning, arcs, howl rings. Pooled. */
export class FxView {
  readonly root = new THREE.Group();
  private readonly flashes: Timed<THREE.Mesh>[] = [];
  private readonly rings: Timed<THREE.Mesh>[] = [];
  private readonly bolts: Timed<THREE.Mesh>[] = [];
  private readonly arcs: { line: THREE.Line; life: number }[] = [];
  private readonly density: number;

  constructor(private readonly scene: THREE.Scene, density = 1) {
    this.density = density;
    const fg = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false;
      this.root.add(m);
      this.flashes.push({ obj: m, life: 0, max: 1, s0: 1, s1: 1 });
    }
    const rg = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      this.root.add(m);
      this.rings.push({ obj: m, life: 0, max: 1, s0: 1, s1: 1 });
    }
    const bg = new THREE.CylinderGeometry(0.12, 0.3, 46, 5);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false;
      this.root.add(m);
      this.bolts.push({ obj: m, life: 0, max: 1, s0: 1, s1: 1 });
    }
    for (let i = 0; i < 4; i++) {
      const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, () => new THREE.Vector3()));
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x8fd8ff, transparent: true }));
      l.visible = false;
      l.frustumCulled = false;
      this.root.add(l);
      this.arcs.push({ line: l, life: 0 });
    }
    scene.add(this.root);
  }

  private flash(x: number, y: number, z: number, color: number, s0: number, s1: number, life: number): void {
    const f = this.flashes.find((t) => t.life <= 0);
    if (!f) return;
    f.obj.position.set(x, y, z);
    (f.obj.material as THREE.MeshBasicMaterial).color.set(color);
    f.life = f.max = life;
    f.s0 = s0;
    f.s1 = s1;
    f.obj.visible = true;
  }

  private ring(x: number, z: number, color: number, r0: number, r1: number, life: number): void {
    const f = this.rings.find((t) => t.life <= 0);
    if (!f) return;
    f.obj.position.set(x, heightAt(x, z) + 0.1, z);
    (f.obj.material as THREE.MeshBasicMaterial).color.set(color);
    f.life = f.max = life;
    f.s0 = r0;
    f.s1 = r1;
    f.obj.visible = true;
  }

  private bolt(x: number, z: number): void {
    const f = this.bolts.find((t) => t.life <= 0);
    if (!f) return;
    f.obj.position.set(x, heightAt(x, z) + 23, z);
    f.life = f.max = 0.28;
    f.obj.visible = true;
  }

  handle(e: SimEvent, sim: RaidSim): void {
    const p = sim.player;
    switch (e.t) {
      case 'shot': {
        const x = p.x + Math.cos(p.aim) * 1.1;
        const z = p.z + Math.sin(p.aim) * 1.1;
        this.flash(x, heightAt(p.x, p.z) + 1.1, z, 0xffe9a0, 0.18, 0.05, 0.06);
        break;
      }
      case 'hit':
        this.flash(e.x, heightAt(e.x, e.z) + 1.1, e.z, e.killed ? 0xff6a3d : 0xffffff, 0.12, e.killed ? 0.7 : 0.35, e.killed ? 0.25 : 0.1);
        break;
      case 'explode': {
        const y = heightAt(e.x, e.z);
        if (e.kind === 'strike') {
          this.bolt(e.x, e.z);
          this.flash(e.x, y + 1, e.z, 0xcfeaff, 0.5, e.r, 0.3);
          this.ring(e.x, e.z, 0x8fd8ff, 0.5, e.r, 0.4);
        } else if (e.kind === 'frag') {
          this.flash(e.x, y + 1, e.z, 0xffa040, 0.6, e.r * 0.9, 0.35);
          this.ring(e.x, e.z, 0xffd080, 0.5, e.r, 0.35);
        } else if (e.kind === 'vent') {
          this.flash(e.x, y + 1.5, e.z, 0xe8f4ff, 0.8, e.r * 0.9, 0.5);
          this.ring(e.x, e.z, 0xe8f4ff, 0.5, e.r, 0.5);
        } else {
          this.flash(e.x, y + 0.8, e.z, 0xff7a2a, 0.5, e.r * 0.8, 0.35);
          this.ring(e.x, e.z, 0xff9a3a, 0.5, e.r, 0.35);
        }
        break;
      }
      case 'howl':
        this.ring(e.x, e.z, 0xff7bd8, 1, 9, 0.6);
        break;
      case 'arc': {
        const a = this.arcs.find((t) => t.life <= 0);
        if (!a) break;
        a.life = 0.09;
        a.line.visible = true;
        const pos = a.line.geometry.attributes.position as THREE.BufferAttribute;
        const n = pos.count;
        const pts = e.pts;
        for (let i = 0; i < n; i++) {
          const t = (i / (n - 1)) * (pts.length - 1);
          const k = Math.min(pts.length - 2, Math.floor(t));
          const f = t - k;
          const x = pts[k].x + (pts[k + 1].x - pts[k].x) * f + (Math.random() - 0.5) * 0.35;
          const z = pts[k].z + (pts[k + 1].z - pts[k].z) * f + (Math.random() - 0.5) * 0.35;
          pos.setXYZ(i, x, heightAt(x, z) + 1.1 + (Math.random() - 0.5) * 0.2, z);
        }
        pos.needsUpdate = true;
        break;
      }
      case 'pickup':
        this.flash(p.x, heightAt(p.x, p.z) + 1.4, p.z, 0x9ffff0, 0.1, 0.5 * this.density, 0.18);
        break;
      case 'opened':
        break;
      default:
        break;
    }
  }

  update(dt: number): void {
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.obj.visible = false; continue; }
      const k = 1 - f.life / f.max;
      f.obj.scale.setScalar(f.s0 + (f.s1 - f.s0) * k);
      (f.obj.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }
    for (const f of this.rings) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.obj.visible = false; continue; }
      const k = 1 - f.life / f.max;
      f.obj.scale.setScalar(f.s0 + (f.s1 - f.s0) * k);
      (f.obj.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }
    for (const f of this.bolts) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.obj.visible = false; continue; }
      (f.obj.material as THREE.MeshBasicMaterial).opacity = Math.random() > 0.3 ? 0.9 * (f.life / f.max) + 0.1 : 0.2;
    }
    for (const a of this.arcs) {
      if (a.life <= 0) continue;
      a.life -= dt;
      if (a.life <= 0) a.line.visible = false;
    }
  }

  dispose(): void {
    this.scene.remove(this.root);
  }
}
