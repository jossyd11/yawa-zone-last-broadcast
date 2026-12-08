import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Heightfield } from '../../core/terrain';

/**
 * Way-finding on the mountains: a stone cairn with a lantern at every trailhead, a slim beacon of
 * light over every summit, and small boulders scattered along each trail's outer edge. Three
 * draw calls in total (cairns and boulders share one merged mesh, lanterns one, beacons one).
 */
export class TerrainMarkers {
  readonly group = new THREE.Group();
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly lanternMat: THREE.MeshBasicMaterial;

  constructor(hf: Heightfield) {
    const stones: THREE.BufferGeometry[] = [];
    const lanterns: THREE.BufferGeometry[] = [];
    const beams: THREE.BufferGeometry[] = [];
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const rock = (r: number, x: number, y: number, z: number): void => {
      const g = new THREE.DodecahedronGeometry(r, 0);
      g.scale(1 + rnd() * 0.3, 0.7 + rnd() * 0.3, 1 + rnd() * 0.3);
      g.rotateY(rnd() * Math.PI);
      g.translate(x, y, z);
      stones.push(g);
    };

    for (const t of hf.trails) {
      // trailhead cairn: three stacked stones and a warm lantern on top
      const a = t.points[0];
      const b = t.points[Math.min(4, t.points.length - 1)];
      const side = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
      const cx = a.x + Math.sin(side) * 3;
      const cz = a.z + Math.cos(side) * 3;
      const gy = hf.heightAt(cx, cz);
      rock(0.55, cx, gy + 0.3, cz);
      rock(0.42, cx, gy + 0.85, cz);
      rock(0.3, cx, gy + 1.28, cz);
      const l = new THREE.OctahedronGeometry(0.2, 0);
      l.translate(cx, gy + 1.75, cz);
      lanterns.push(l);
      // boulders along the outer edge of the switchbacks: a visual kerb that says "path"
      for (let i = 6; i < t.points.length - 4; i += 7) {
        const p = t.points[i];
        const q = t.points[i + 1];
        const ang = Math.atan2(q.x - p.x, q.z - p.z) + (rnd() < 0.5 ? 1 : -1) * Math.PI / 2;
        const off = 2.6 + rnd() * 0.8;
        const x = p.x + Math.sin(ang) * off;
        const z = p.z + Math.cos(ang) * off;
        // only where the ground beside the trail is low enough to sit on, not inside the slope
        const h = hf.heightAt(x, z);
        if (Math.abs(h - p.y) > 1.2) continue;
        rock(0.3 + rnd() * 0.35, x, h + 0.12, z);
      }
    }

    // summit beacons, tall enough to steer by from across the map
    for (const s of hf.summits) {
      const g = new THREE.CylinderGeometry(0.35, 0.9, 70, 8, 1, true);
      g.translate(s.x, s.y + 35, s.z);
      beams.push(g);
      const l = new THREE.OctahedronGeometry(0.45, 0);
      l.translate(s.x, s.y + 0.9, s.z);
      lanterns.push(l);
    }

    const stoneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.34, 0.27, 0.22), roughness: 0.95, flatShading: true });
    const stoneMesh = new THREE.Mesh(mergeGeometries(stones), stoneMat);
    stoneMesh.castShadow = true;
    stoneMesh.receiveShadow = true;
    this.lanternMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.78, 0.4).multiplyScalar(2.2), fog: false });
    this.beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.6).multiplyScalar(1.4), transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.group.add(stoneMesh, new THREE.Mesh(mergeGeometries(lanterns), this.lanternMat), new THREE.Mesh(mergeGeometries(beams), this.beaconMat));
    for (const g of [...stones, ...lanterns, ...beams]) g.dispose();
  }

  /** Lanterns breathe, and the beacons brighten at night when you need them most. */
  update(time: number, night: number): void {
    this.lanternMat.color.setRGB(1, 0.78, 0.4).multiplyScalar(1.8 + 0.5 * Math.sin(time * 2.2) + night * 1.2);
    this.beaconMat.opacity = 0.08 + night * 0.14;
  }
}
