import * as THREE from 'three';
import { heightAt } from '../core/map';
import { ENEMIES, type EnemyType } from '../core/enemies';
import type { DropKind } from '../core/loot';
import type { Enemy, Hazard, RaidSim } from '../core/sim';
import { models } from './models';

const PICKUP_COLOR: Record<DropKind, number> = {
  scrap: 0x8ea3b0, core: 0x3be3c0, relic: 0xff4fd8, ammo: 0xffe066, frag: 0xff5a3d, spike: 0x6dff8a, health: 0x6dff8a,
};

const mat = (color: number, emissive = 0, ei = 0.6): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, emissive, emissiveIntensity: ei });

/** Shared geometry and materials for the three hostile types. Meshy models replace these later. */
class EnemyFactory {
  private readonly g = {
    body: new THREE.CapsuleGeometry(0.34, 0.8, 4, 8),
    head: new THREE.SphereGeometry(0.26, 10, 8),
    arm: new THREE.BoxGeometry(0.16, 0.8, 0.16),
    drone: new THREE.OctahedronGeometry(0.55, 0),
    ring: new THREE.TorusGeometry(0.75, 0.06, 6, 20),
    horn: new THREE.ConeGeometry(0.2, 0.7, 6),
    flame: new THREE.ConeGeometry(0.35, 1.1, 6),
    eye: new THREE.SphereGeometry(0.07, 6, 6),
  };
  private readonly m = {
    husk: mat(0x56635a),
    huskHead: mat(0x7a8a7e),
    eye: new THREE.MeshBasicMaterial({ color: 0xff3b3b }),
    drone: mat(0x2c3a4a, 0x112233, 0.5),
    ring: new THREE.MeshBasicMaterial({ color: 0x3be3c0 }),
    howler: mat(0x4a2f5c, 0x2a0f3a, 0.5),
    horn: mat(0xd9d2c0),
    mouth: new THREE.MeshBasicMaterial({ color: 0xff7bd8 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.85 }),
  };

  make(type: EnemyType): THREE.Group {
    const inst = models.instance(type);
    if (inst) {
      // a Meshy model: stands on y=0 at its real height, so the pose code must not rescale it
      const g = new THREE.Group();
      g.userData.model = true;
      g.add(inst);
      const f = new THREE.Mesh(this.g.flame, this.m.flame);
      f.name = 'flame';
      f.visible = false;
      f.position.y = type === 'howler' ? 1.6 : type === 'drone' ? 0.4 : 1.0;
      g.add(f);
      return g;
    }
    const grp = new THREE.Group();
    const flame = new THREE.Mesh(this.g.flame, this.m.flame);
    flame.name = 'flame';
    flame.visible = false;
    if (type === 'husk') {
      const body = new THREE.Mesh(this.g.body, this.m.husk);
      body.position.y = 0.85;
      body.castShadow = true;
      const head = new THREE.Mesh(this.g.head, this.m.huskHead);
      head.position.y = 1.55;
      const e1 = new THREE.Mesh(this.g.eye, this.m.eye);
      e1.position.set(0.1, 1.6, 0.2);
      const e2 = e1.clone();
      e2.position.x = -0.1;
      const a1 = new THREE.Mesh(this.g.arm, this.m.husk);
      a1.position.set(0.42, 1.0, 0.25);
      a1.rotation.x = -1.2;
      const a2 = a1.clone();
      a2.position.x = -0.42;
      grp.add(body, head, e1, e2, a1, a2);
      flame.position.y = 1.0;
    } else if (type === 'drone') {
      const core = new THREE.Mesh(this.g.drone, this.m.drone);
      const ring = new THREE.Mesh(this.g.ring, this.m.ring);
      ring.rotation.x = Math.PI / 2;
      const eye = new THREE.Mesh(this.g.eye, this.m.eye);
      eye.scale.setScalar(2.4);
      eye.position.z = 0.5;
      grp.add(core, ring, eye);
      flame.position.y = 0;
    } else {
      grp.scale.setScalar(1.9);
      const body = new THREE.Mesh(this.g.body, this.m.howler);
      body.position.y = 0.85;
      body.scale.set(1.2, 1, 1.2);
      body.castShadow = true;
      const head = new THREE.Mesh(this.g.head, this.m.howler);
      head.position.y = 1.55;
      head.scale.setScalar(1.2);
      const h1 = new THREE.Mesh(this.g.horn, this.m.horn);
      h1.position.set(0.22, 1.95, 0);
      h1.rotation.z = -0.4;
      const h2 = h1.clone();
      h2.position.x = -0.22;
      h2.rotation.z = 0.4;
      const mouth = new THREE.Mesh(this.g.head, this.m.mouth);
      mouth.name = 'mouth';
      mouth.scale.set(0.5, 0.35, 0.4);
      mouth.position.set(0, 1.5, 0.28);
      const a1 = new THREE.Mesh(this.g.arm, this.m.howler);
      a1.position.set(0.55, 1.0, 0.1);
      a1.scale.set(1.4, 1.1, 1.4);
      const a2 = a1.clone();
      a2.position.x = -0.55;
      grp.add(body, head, h1, h2, mouth, a1, a2);
      flame.position.y = 1.1;
    }
    grp.add(flame);
    return grp;
  }
}

interface HazardView {
  group: THREE.Group;
  kind: Hazard['kind'];
}

/** Dynamic things: player, hostiles, bullets, pickups and hazard telegraphs. */
export class ActorView {
  readonly root = new THREE.Group();
  private readonly player: THREE.Group;
  private readonly playerBody: THREE.Mesh;
  private readonly playerMat = mat(0x3be3c0, 0x0a4a40, 0.6);
  private readonly enemyViews = new Map<number, THREE.Group>();
  private readonly factory = new EnemyFactory();
  private readonly bullets: THREE.InstancedMesh;
  private readonly pickups: THREE.InstancedMesh;
  private readonly hazardViews = new Map<number, HazardView>();
  private readonly ringGeo = new THREE.RingGeometry(0.96, 1, 40).rotateX(-Math.PI / 2);
  private readonly discGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  private readonly flameGeo = new THREE.ConeGeometry(0.28, 1.2, 5);
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly grenadeMesh: THREE.InstancedMesh;
  private readonly channelRing: THREE.Mesh;

  constructor(private readonly scene: THREE.Scene) {
    this.player = new THREE.Group();
    this.playerBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.8, 4, 10), this.playerMat);
    this.playerBody.position.y = 0.85;
    this.playerBody.castShadow = true;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.9), mat(0x9aa7b0));
    gun.position.set(0.3, 1.05, 0.5);
    gun.name = 'gun';
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.1), new THREE.MeshBasicMaterial({ color: 0x9ffff0 }));
    visor.position.set(0, 1.45, 0.3);
    const facing = new THREE.Group();
    facing.name = 'facing';
    facing.add(gun, visor);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9ffff0, transparent: true, opacity: 0.7 }));
    halo.position.y = 0.08;
    this.player.add(this.playerBody, facing, halo);
    this.root.add(this.player);

    this.bullets = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.7), new THREE.MeshBasicMaterial({ color: 0xffffff }), 300);
    this.bullets.frustumCulled = false;
    this.pickups = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 220);
    this.pickups.frustumCulled = false;
    this.grenadeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff5a3d, emissive: 0xff2200, emissiveIntensity: 0.8 }), 12);
    this.grenadeMesh.frustumCulled = false;
    this.channelRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
    this.channelRing.visible = false;
    this.root.add(this.bullets, this.pickups, this.grenadeMesh, this.channelRing);
    scene.add(this.root);
  }

  private hazardView(h: Hazard): HazardView {
    const g = new THREE.Group();
    const col = h.kind === 'fire' ? 0xff6a2a : h.kind === 'ember' ? 0xff9a3a : h.kind === 'strike' ? 0x8fd8ff : h.kind === 'vent' ? 0xe8f4ff : 0xff7bd8;
    const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false }));
    const disc = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false }));
    ring.name = 'ring';
    disc.name = 'disc';
    ring.position.y = 0.06;
    disc.position.y = 0.05;
    g.add(disc, ring);
    if (h.kind === 'fire') {
      const fm = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85 });
      for (let i = 0; i < 5; i++) {
        const f = new THREE.Mesh(this.flameGeo, fm);
        f.name = 'flame';
        f.userData.seed = i * 1.37;
        const a = (i / 5) * Math.PI * 2;
        f.position.set(Math.cos(a) * 0.55, 0.5, Math.sin(a) * 0.55);
        g.add(f);
      }
    }
    g.position.set(h.x, heightAt(h.x, h.z), h.z);
    g.scale.set(h.r, 1, h.r);
    this.root.add(g);
    return { group: g, kind: h.kind };
  }

  update(sim: RaidSim, time: number, dt: number): void {
    const p = sim.player;
    const py = Math.max(heightAt(p.x, p.z), sim.water > -50 ? Math.min(sim.water, heightAt(p.x, p.z)) : -99);
    this.player.position.set(p.x, py, p.z);
    (this.player.getObjectByName('facing') as THREE.Object3D).rotation.y = Math.PI / 2 - p.aim;
    this.playerMat.emissive.set(p.hurtT > 0 ? 0xff2a2a : p.burning > 0 ? 0xff7a20 : 0x0a4a40);
    this.playerMat.emissiveIntensity = p.hurtT > 0 || p.burning > 0 ? 1.4 : 0.6;
    this.player.visible = p.hp > 0;
    this.player.scale.y = 1 - Math.min(0.18, p.waterDepth * 0.1);

    // extraction channel ring around the player
    this.channelRing.visible = p.channel > 0;
    if (p.channel > 0) {
      this.channelRing.position.set(p.x, py + 0.1, p.z);
      const k = p.channel / 2.5;
      this.channelRing.scale.setScalar(2.6 - 1.6 * k);
      (this.channelRing.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.5 * k;
    }

    this.updateEnemies(sim, time, dt);
    this.updateBullets(sim);
    this.updatePickups(sim, time);
    this.updateGrenades(sim);
    this.updateHazards(sim, time);
  }

  private updateEnemies(sim: RaidSim, time: number, dt: number): void {
    const seen = new Set<number>();
    for (const e of sim.enemies) {
      seen.add(e.id);
      let v = this.enemyViews.get(e.id);
      if (!v) {
        v = this.factory.make(e.type);
        this.enemyViews.set(e.id, v);
        this.root.add(v);
      }
      this.poseEnemy(v, e, sim, time);
    }
    for (const [id, v] of this.enemyViews) {
      if (!seen.has(id)) {
        this.root.remove(v);
        this.enemyViews.delete(id);
      }
    }
    void dt;
  }

  private poseEnemy(v: THREE.Group, e: Enemy, sim: RaidSim, time: number): void {
    const def = ENEMIES[e.type];
    const ground = heightAt(e.x, e.z);
    let y = def.flying ? Math.max(ground, sim.water > -50 ? sim.water : ground) + 3.2 + Math.sin(time * 3 + e.id) * 0.25 : ground;
    let s = 1;
    if (e.spawnT > 0) s = 1 - e.spawnT / 0.6;
    if (!e.alive) {
      const k = Math.min(1, e.deadT / 1.2);
      s = 1 - k;
      y -= k * 0.8;
    }
    const base = e.type === 'howler' && !v.userData.model ? 1.9 : 1;
    v.position.set(e.x, y, e.z);
    v.rotation.y = Math.PI / 2 - e.heading;
    v.scale.setScalar(Math.max(0.01, s) * base);
    if (e.type === 'drone') v.rotation.z = e.stun > 0 ? Math.sin(time * 40) * 0.3 : 0;
    if (e.type === 'husk' && e.alive) v.rotation.z = Math.sin(time * 9 + e.id) * 0.06;
    const flame = v.getObjectByName('flame');
    if (flame) flame.visible = e.burn > 0 && e.alive;
    if (e.type === 'howler') {
      const mouth = v.getObjectByName('mouth');
      if (mouth) mouth.scale.set(0.5, e.windup > 0 ? 0.9 : 0.35, 0.4);
    }
  }

  private updateBullets(sim: RaidSim): void {
    let n = 0;
    for (const b of sim.bullets) {
      if (n >= 300) break;
      const ang = Math.atan2(b.vx, b.vz);
      this.q.setFromAxisAngle(this.v1.set(0, 1, 0), ang);
      const big = b.kind === 'flare' ? 2.4 : b.kind === 'bolt' ? 1.6 : 1;
      this.m4.compose(this.v2.set(b.x, heightAt(b.x, b.z) + 1.1, b.z), this.q, this.v1.set(big, big, b.kind === 'bullet' ? 1 : 0.8));
      this.bullets.setMatrixAt(n, this.m4);
      this.bullets.setColorAt(n, this.c.set(b.kind === 'bolt' ? 0xff3b6b : b.kind === 'flare' ? 0xff8a2a : 0xfff2b0));
      n++;
    }
    this.bullets.count = n;
    this.bullets.instanceMatrix.needsUpdate = true;
    if (this.bullets.instanceColor) this.bullets.instanceColor.needsUpdate = true;
  }

  private updatePickups(sim: RaidSim, time: number): void {
    let n = 0;
    for (const k of sim.pickups) {
      if (n >= 220) break;
      const s = k.kind === 'relic' ? 1.5 : k.kind === 'core' ? 1.2 : 1;
      this.q.setFromAxisAngle(this.v1.set(0, 1, 0), time * 2 + k.id);
      this.m4.compose(this.v2.set(k.x, heightAt(k.x, k.z) + 0.6 + Math.sin(time * 3 + k.id) * 0.1, k.z), this.q, this.v1.set(s, s, s));
      this.pickups.setMatrixAt(n, this.m4);
      this.pickups.setColorAt(n, this.c.set(PICKUP_COLOR[k.kind]));
      n++;
    }
    this.pickups.count = n;
    this.pickups.instanceMatrix.needsUpdate = true;
    if (this.pickups.instanceColor) this.pickups.instanceColor.needsUpdate = true;
  }

  private updateGrenades(sim: RaidSim): void {
    let n = 0;
    for (const g of sim.grenades) {
      if (n >= 12) break;
      this.m4.makeTranslation(g.x, heightAt(g.x, g.z) + 0.4 + Math.max(0, g.move) * 3, g.z);
      this.grenadeMesh.setMatrixAt(n++, this.m4);
    }
    this.grenadeMesh.count = n;
    this.grenadeMesh.instanceMatrix.needsUpdate = true;
  }

  private updateHazards(sim: RaidSim, time: number): void {
    const seen = new Set<number>();
    for (const h of sim.hazards) {
      seen.add(h.id);
      let v = this.hazardViews.get(h.id);
      if (!v) {
        v = this.hazardView(h);
        this.hazardViews.set(h.id, v);
      }
      const warning = h.age < h.warn;
      const ring = v.group.getObjectByName('ring') as THREE.Mesh;
      const disc = v.group.getObjectByName('disc') as THREE.Mesh;
      if (h.kind === 'fire') {
        const fade = Math.min(1, (h.life - h.age) / 1.5);
        v.group.scale.set(h.r * (0.9 + 0.1 * Math.sin(time * 9 + h.id)), 1, h.r * (0.9 + 0.1 * Math.sin(time * 9 + h.id)));
        v.group.traverse((o) => {
          if (o.name === 'flame') o.scale.set(1, 0.6 + 0.6 * Math.abs(Math.sin(time * 8 + (o.userData.seed as number))), 1);
        });
        (disc.material as THREE.MeshBasicMaterial).opacity = 0.35 * fade;
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * fade;
      } else if (warning) {
        const k = h.age / h.warn;
        const pulse = 0.6 + 0.4 * Math.sin(time * 20);
        (ring.material as THREE.MeshBasicMaterial).opacity = pulse;
        (disc.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.3 * k;
        v.group.scale.set(h.r, 1, h.r);
      }
    }
    for (const [id, v] of this.hazardViews) {
      if (!seen.has(id)) {
        this.root.remove(v.group);
        this.hazardViews.delete(id);
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.root);
  }
}
