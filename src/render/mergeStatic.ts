import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Collapses many small static meshes into one mesh per material, to cut draw calls (every mesh
 * is one call in the main pass and another in the shadow pass). Each part's local transform is
 * baked into a cloned geometry, so the merged mesh looks identical but costs one call.
 *
 * Only merge parts that never move relative to each other. Animated parts (spinning fans,
 * pulsing pads) must stay separate meshes. The input meshes are left untouched; their own
 * geometries are not disposed here, because several parts may share one geometry.
 *
 * `shadowMaterials` lists the materials whose merged mesh should cast a shadow; small glowing
 * trim does not need to.
 */
export function mergeStaticByMaterial(parts: THREE.Mesh[], shadowMaterials: readonly THREE.Material[] = []): THREE.Mesh[] {
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const part of parts) {
    part.updateMatrix();
    const baked = part.geometry.clone().applyMatrix4(part.matrix);
    const key = part.material as THREE.Material;
    const list = byMaterial.get(key);
    if (list) list.push(baked);
    else byMaterial.set(key, [baked]);
  }
  const out: THREE.Mesh[] = [];
  for (const [material, geos] of byMaterial) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadowMaterials.includes(material);
    out.push(mesh);
  }
  return out;
}

/**
 * Collapses static unlit trim (lamps, screens, piping) that uses several fixed-colour
 * MeshBasicMaterials into one mesh: each part's colour is baked into vertex colours, so the
 * result looks the same and costs one draw. Only for materials whose colour never changes at
 * runtime (a material that pulses or is tinted later must stay its own mesh). Never casts.
 */
export function mergeUnlitTrim(parts: THREE.Mesh[]): THREE.Mesh | null {
  const geos: THREE.BufferGeometry[] = [];
  for (const part of parts) {
    part.updateMatrix();
    const g = (part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()).applyMatrix4(part.matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const c = (part.material as THREE.MeshBasicMaterial).color;
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  }
  if (!geos.length) return null;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) for (const g of geos) g.dispose();
  if (!merged) return null;
  return new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true }));
}
