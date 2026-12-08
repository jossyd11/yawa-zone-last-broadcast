import * as THREE from 'three';
import { BOXES, RIFT_RADIUS, TOWER, VAULT_POS, heightAt, type Box } from '../core/map';
import { WORLD_HALF } from '../core/worldConsts';
import { hasFreq } from '../core/frequencies';
import type { RaidSim } from '../core/sim';
import { WeatherFx } from './weather';
import { models, type LoadedModel } from './models';

/** The static district (terrain, buildings, crates) plus rift, vault, water, sky and weather. */
export class WorldView {
  readonly root = new THREE.Group();
  private crateMesh: THREE.InstancedMesh;
  private readonly boxCrates: THREE.InstancedMesh;
  private crateModel: LoadedModel | null = null;
  private readonly standIns = new Map<string, THREE.Object3D[]>();
  private sim: RaidSim | null = null;
  private vaultModel: THREE.Object3D | null = null;
  private unsubscribe: () => void = () => {};
  private readonly crateIdx: number[] = [];
  private readonly water: THREE.Mesh;
  private readonly rift: THREE.Group;
  private readonly riftRing: THREE.Mesh;
  private readonly riftBeam: THREE.Mesh;
  private readonly riftLight: THREE.PointLight;
  private readonly vaultBeam: THREE.Mesh;
  private readonly beacon: THREE.Mesh;
  readonly weather = new WeatherFx();
  private readonly fog: THREE.FogExp2;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private crateOpened: boolean[] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly col = new THREE.Color();

  constructor(private readonly scene: THREE.Scene, shadows: boolean) {
    scene.background = new THREE.Color(0x0a1118);
    this.fog = new THREE.FogExp2(0x0a1118, 0.006);
    scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0x9fc4d6, 0x2a2018, 1.5);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffd9b0, 2.2);
    this.sun.position.set(-40, 70, 30);
    this.sun.castShadow = shadows;
    if (shadows) {
      this.sun.shadow.mapSize.set(1024, 1024);
      const c = this.sun.shadow.camera;
      c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 10; c.far = 160;
    }
    scene.add(this.sun, this.sun.target);

    this.root.add(this.buildTerrain(), this.buildBoxes());

    // crates
    const crateGeo = new THREE.BoxGeometry(1, 1, 1);
    const crateMat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 });
    this.boxCrates = new THREE.InstancedMesh(crateGeo, crateMat, 80);
    this.boxCrates.frustumCulled = false;
    this.crateMesh = this.boxCrates;
    this.root.add(this.boxCrates);

    // water
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1f6f7f, transparent: true, opacity: 0.72, roughness: 0.25, metalness: 0.1, emissive: 0x06222a }),
    );
    this.water.visible = false;
    this.root.add(this.water);

    // extraction rift
    this.rift = new THREE.Group();
    this.riftRing = new THREE.Mesh(new THREE.TorusGeometry(RIFT_RADIUS, 0.18, 10, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff6a3d }));
    this.riftBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(RIFT_RADIUS, RIFT_RADIUS, 26, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff6a3d, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.riftBeam.position.y = 13;
    this.riftLight = new THREE.PointLight(0xff6a3d, 0, 30, 1.6);
    this.riftLight.position.y = 3;
    this.rift.add(this.riftRing, this.riftBeam, this.riftLight);
    this.rift.visible = false;
    this.root.add(this.rift);

    // vault marker
    this.vaultBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 20, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd25a, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.vaultBeam.position.set(VAULT_POS.x, heightAt(VAULT_POS.x, VAULT_POS.z) + 10, VAULT_POS.z);
    this.vaultBeam.visible = false;
    this.root.add(this.vaultBeam);

    // tower beacon
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
    this.beacon.position.set(TOWER.x, heightAt(TOWER.x, TOWER.z) + TOWER.h + 9, TOWER.z);
    this.root.add(this.beacon);

    scene.add(this.root, this.weather.rain, this.weather.dust);
    this.unsubscribe = models.onLoad((m) => this.useModel(m));
  }

  private buildTerrain(): THREE.Mesh {
    const seg = 96;
    const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, seg, seg).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);
      if (h < -1.2) c.setRGB(0.26, 0.2, 0.15);
      else if (h > 3.2) c.setRGB(0.36, 0.42, 0.46);
      else c.setRGB(0.3 + 0.04 * Math.sin(x * 0.4), 0.33 + 0.03 * Math.cos(z * 0.35), 0.3);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: false }));
    m.receiveShadow = true;
    return m;
  }

  private buildBoxes(): THREE.Group {
    const g = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05 });
    const place = (list: Box[]): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      list.forEach((b, i) => {
        const sink = 1.2;
        m.compose(new THREE.Vector3(b.x, b.base + b.h / 2 - sink / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(b.hw * 2, b.h + sink, b.hd * 2));
        mesh.setMatrixAt(i, m);
        const v = 0.2 + ((i * 37) % 11) / 11 * 0.12;
        if (b.kind === 'cover') c.setRGB(v + 0.1, v + 0.08, v + 0.05);
        else if (b.kind === 'tower') c.setRGB(0.2, 0.22, 0.26);
        else c.setRGB(v, v + 0.015, v + 0.03);
        mesh.setColorAt(i, c);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    };
    g.add(place(BOXES.filter((b) => b.kind !== 'tower' && b.kind !== 'landmark')));
    // the tower and landmarks are drawn as plain boxes until their Meshy model arrives
    for (const b of BOXES.filter((x) => x.kind === 'tower' || x.kind === 'landmark')) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, b.h + 1.2, b.hd * 2), new THREE.MeshStandardMaterial({ color: b.kind === 'tower' ? 0x4a5160 : 0x5a4a3a, roughness: 0.9 }));
      m.position.set(b.x, b.base + b.h / 2 - 0.6, b.z);
      m.castShadow = true;
      g.add(m);
      this.standIns.set(b.model ?? '', [m]);
    }
    // the tower mast and window strips give the skyline a shape
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.5, 14, 8), new THREE.MeshStandardMaterial({ color: 0x555b63, roughness: 0.6 }));
    mast.position.set(TOWER.x, heightAt(TOWER.x, TOWER.z) + TOWER.h + 7, TOWER.z);
    g.add(mast);
    this.standIns.get('tower')?.push(mast);
    const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 1), new THREE.MeshBasicMaterial({ color: 0x3be3c0 }), BOXES.length);
    const m = new THREE.Matrix4();
    let n = 0;
    BOXES.forEach((b, i) => {
      if (b.kind === 'cover' || b.kind === 'tower' || b.kind === 'landmark' || i % 3 === 0) return;
      m.compose(new THREE.Vector3(b.x, b.base + Math.min(b.h - 1, 2.6), b.z), new THREE.Quaternion(), new THREE.Vector3(b.hw * 2 + 0.06, 1, b.hd * 2 + 0.06));
      strips.setMatrixAt(n++, m);
    });
    strips.count = n;
    strips.frustumCulled = false;
    strips.visible = true;
    (strips.material as THREE.MeshBasicMaterial).transparent = true;
    (strips.material as THREE.MeshBasicMaterial).opacity = 0.16;
    g.add(strips);
    return g;
  }

  /** Called once per raid after the sim is built. */
  bind(sim: RaidSim): void {
    this.sim = sim;
    this.crateIdx.length = 0;
    this.crateOpened = sim.crates.map(() => false);
    sim.crates.forEach((_c, i) => {
      this.crateIdx.push(i);
      this.writeCrate(sim, i, false);
    });
    this.crateMesh.count = sim.crates.length;
    this.crateMesh.instanceMatrix.needsUpdate = true;
    if (this.crateMesh.instanceColor) this.crateMesh.instanceColor.needsUpdate = true;
    this.water.visible = hasFreq(sim.cfg.frequencies, 'flood');
    this.rift.position.set(sim.site.x, heightAt(sim.site.x, sim.site.z) + 0.15, sim.site.z);
    this.rift.visible = false;
    this.vaultBeam.visible = false;
    const storm = hasFreq(sim.cfg.frequencies, 'storm');
    const fire = hasFreq(sim.cfg.frequencies, 'fire');
    this.fog.density = storm ? 0.011 : fire ? 0.009 : 0.006;
    const bg = storm ? 0x0b121b : fire ? 0x1a0f0b : 0x0e1722;
    (this.scene.background as THREE.Color).set(bg);
    this.fog.color.set(bg);
    this.sun.color.set(fire ? 0xff9a5a : storm ? 0x8aa4c8 : 0xffc99a);
    this.sun.intensity = storm ? 1.2 : 2.2;
  }

  private writeCrate(sim: RaidSim, i: number, opened: boolean): void {
    const c = sim.crates[i];
    const size = c.vault ? 1.6 : c.tier === 2 ? 1.1 : 0.9;
    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 1.7) % 6.28);
    const ground = heightAt(c.x, c.z);
    const cm = this.crateModel;
    if (cm && cm.mesh && this.crateMesh !== this.boxCrates) {
      // model instance: the raw mesh is fitted to the wanted height, then flattened when opened
      const k = (size / cm.info.height) * cm.fit.scale;
      const hide = c.vault && this.vaultModel !== null;
      const sy = hide ? 0.0001 : opened ? k * 0.4 : k;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(c.x, ground, c.z), rot, new THREE.Vector3(k, sy, k));
      m.multiply(new THREE.Matrix4().makeTranslation(cm.fit.offset.x, cm.fit.offset.y, cm.fit.offset.z));
      this.crateMesh.setMatrixAt(i, m);
      if (opened) this.col.setRGB(0.25, 0.25, 0.25);
      else if (c.tier === 2) this.col.setRGB(0.7, 1, 0.95);
      else this.col.setRGB(1, 1, 1);
      this.crateMesh.setColorAt(i, this.col);
      return;
    }
    const y = ground + (opened ? 0.18 : size / 2);
    const flat = c.vault && this.vaultModel !== null ? 0.0001 : 1;
    this.m4.compose(new THREE.Vector3(c.x, y, c.z), rot, new THREE.Vector3(size * flat, (opened ? 0.35 : size) * flat, size * flat));
    this.crateMesh.setMatrixAt(i, this.m4);
    if (opened) this.col.setRGB(0.08, 0.08, 0.08);
    else if (c.vault) this.col.setRGB(1, 0.78, 0.2);
    else if (c.tier === 2) this.col.setRGB(0.15, 0.7, 0.62);
    else this.col.setRGB(0.5, 0.36, 0.2);
    this.crateMesh.setColorAt(i, this.col);
  }

  /** A Meshy model arrived: swap it in for its stand-in. */
  private useModel(m: LoadedModel): void {
    if (m.id === 'crate' && m.mesh) {
      const mesh = new THREE.InstancedMesh(m.mesh.geometry, m.mesh.material, 80);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      this.boxCrates.visible = false;
      this.root.add(mesh);
      this.crateMesh = mesh;
      this.crateModel = m;
      this.refreshCrates();
    } else if (m.id === 'vault') {
      const v = m.root.clone(true);
      v.position.set(VAULT_POS.x, heightAt(VAULT_POS.x, VAULT_POS.z), VAULT_POS.z);
      v.scale.setScalar(1);
      this.root.add(v);
      this.vaultModel = v;
      this.refreshCrates();
    } else {
      const stand = this.standIns.get(m.id);
      if (!stand) return;
      for (const o of stand) o.visible = false;
      const box = BOXES.find((b) => b.model === m.id);
      if (!box) return;
      const inst = m.root.clone(true);
      inst.position.set(box.x, box.base - 0.1, box.z);
      this.root.add(inst);
    }
  }

  private refreshCrates(): void {
    const sim = this.sim;
    if (!sim) return;
    sim.crates.forEach((_c, i) => this.writeCrate(sim, i, !!this.crateOpened[i]));
    this.crateMesh.count = sim.crates.length;
    this.crateMesh.instanceMatrix.needsUpdate = true;
    if (this.crateMesh.instanceColor) this.crateMesh.instanceColor.needsUpdate = true;
  }

  update(sim: RaidSim, time: number, camX: number, camZ: number): void {
    // opened crates collapse
    let dirty = false;
    for (let i = 0; i < sim.crates.length; i++) {
      if (sim.crates[i].opened && !this.crateOpened[i]) {
        this.crateOpened[i] = true;
        this.writeCrate(sim, i, true);
        dirty = true;
      }
    }
    if (dirty) {
      this.crateMesh.instanceMatrix.needsUpdate = true;
      if (this.crateMesh.instanceColor) this.crateMesh.instanceColor.needsUpdate = true;
    }

    if (this.water.visible) {
      this.water.position.y = sim.water;
      this.water.position.x = Math.sin(time * 0.3) * 0.2;
    }

    const state = sim.riftState;
    this.rift.visible = state === 'hint' || state === 'open';
    if (this.rift.visible) {
      const open = state === 'open';
      const pulse = 0.5 + 0.5 * Math.sin(time * (open ? 4 : 2));
      (this.riftRing.material as THREE.MeshBasicMaterial).color.set(open ? 0xff6a3d : 0x4fa3c9);
      (this.riftBeam.material as THREE.MeshBasicMaterial).color.set(open ? 0xff6a3d : 0x4fa3c9);
      (this.riftBeam.material as THREE.MeshBasicMaterial).opacity = open ? 0.22 + 0.12 * pulse : 0.07 + 0.04 * pulse;
      this.riftLight.intensity = open ? 40 + 25 * pulse : 6;
      this.riftLight.color.set(open ? 0xff6a3d : 0x4fa3c9);
      this.riftRing.rotation.y = time * 1.2;
      this.riftRing.scale.setScalar(open ? 1 + 0.04 * pulse : 0.9);
      // closing: the ring shrinks in the last 20 s
      if (open && sim.remaining < 20) this.rift.scale.setScalar(Math.max(0.3, sim.remaining / 20));
      else this.rift.scale.setScalar(1);
    }
    const vault = sim.crates.find((c) => c.vault);
    this.vaultBeam.visible = sim.vaultOpen && !!vault && !vault.opened;
    if (this.vaultModel) this.vaultModel.visible = !vault?.opened;
    (this.beacon.material as THREE.MeshBasicMaterial).color.set(sim.vaultOpen ? 0xffd25a : 0xff3b3b);
    this.beacon.scale.setScalar(0.8 + 0.4 * Math.abs(Math.sin(time * 2)));

    const storm = hasFreq(sim.cfg.frequencies, 'storm');
    const fire = hasFreq(sim.cfg.frequencies, 'fire');
    this.weather.update(time, camX, camZ, storm ? (sim.surging ? 1 : 0.75) : 0, fire ? 0.5 : 0, 0, 2, window.innerHeight);
    if (storm) this.hemi.intensity = sim.surging ? 1.0 + 0.8 * Math.random() : 1.0;
  }

  dispose(): void {
    this.unsubscribe();
    this.scene.remove(this.root, this.weather.rain, this.weather.dust);
  }
}
