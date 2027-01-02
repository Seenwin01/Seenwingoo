/**
 * Asset library: the real, licensed 3D models the city may use, where they come from, and how to load them.
 *
 * Every entry is a Poly Haven model (CC0, https://polyhaven.com/license) mirrored same-origin by the worker at
 * /api/ph/… (see worker/assets.ts). Models are real-world scale (metres). Loading is lazy and only on the high
 * quality setting; anything that isn't loaded (offline, low quality, a phone, an error) keeps its procedural
 * stand-in, so gameplay never waits for an asset.
 *
 * A loaded model becomes a template: its meshes' geometry + material, ready for InstancedMesh.
 */
import * as THREE from 'three';
import { loadModel } from './models';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

/**
 * Triangle budget per placed copy. Poly Haven scans are film-density (a crate is ~18k triangles, a bunch of
 * bananas ~46k); dozens of them blew the street to 12M triangles. Each part is simplified once on load with
 * meshoptimizer so a copy costs about this much, keeping the scanned silhouette and its textures.
 */
const BUDGET: Record<string, number> = { plastic_crate_01: 1400, wicker_basket_01: 2400, bananas: 2400, food_lychee_01: 1200, cardboard_box_01: 600, wooden_crate_01: 1400 };

function simplify(geo: THREE.BufferGeometry, keep: number): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  if (!MeshoptSimplifier.supported || !geo.index || !(pos.array instanceof Float32Array) || pos.itemSize !== 3 || 'isInterleavedBufferAttribute' in pos) return geo;
  const src = new Uint32Array(geo.index.array);
  const target = Math.max(36, Math.floor((src.length * keep) / 3) * 3);
  if (target >= src.length) return geo;
  const [idx] = MeshoptSimplifier.simplify(src, pos.array as Float32Array, 3, target, 0.02, ['LockBorder']);
  if (idx.length < 12) return geo;
  const out = geo.clone();
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export interface AssetEntry {
  id: string;
  name: string;
  source: string;
  license: 'CC0';
  author: string;
  /** approximate download for the 1k set (gltf + bin + textures) */
  mb: number;
  use: string;
}

export const ASSETS: AssetEntry[] = [
  { id: 'plastic_crate_01', name: 'Plastic Crate 01', source: 'https://polyhaven.com/a/plastic_crate_01', license: 'CC0', author: 'PierreB3D', mb: 3.2, use: 'ลังพลาสติกใต้แผงขาย / ซ้อนข้างร้าน' },
  { id: 'wicker_basket_01', name: 'Wicker Basket 01', source: 'https://polyhaven.com/a/wicker_basket_01', license: 'CC0', author: 'ดูในหน้า asset', mb: 2.7, use: 'กระจาดใส่ผลไม้บนแผง' },
  { id: 'bananas', name: 'Bananas', source: 'https://polyhaven.com/a/bananas', license: 'CC0', author: 'ดูในหน้า asset', mb: 2.5, use: 'หวีกล้วยบนแผงผลไม้' },
  { id: 'food_lychee_01', name: 'Food Lychee 01', source: 'https://polyhaven.com/a/food_lychee_01', license: 'CC0', author: 'ดูในหน้า asset', mb: 0.8, use: 'กองลิ้นจี่ / ลำไย' },
  { id: 'cardboard_box_01', name: 'Cardboard Box 01', source: 'https://polyhaven.com/a/cardboard_box_01', license: 'CC0', author: 'ดูในหน้า asset', mb: 2.2, use: 'กล่องสินค้าซ้อนหน้าร้าน' },
  { id: 'wooden_crate_01', name: 'Wooden Crate 01', source: 'https://polyhaven.com/a/wooden_crate_01', license: 'CC0', author: 'ดูในหน้า asset', mb: 2.3, use: 'ลังไม้ใส่ผัก/ผลไม้' },
];

export interface Template { parts: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; matrix: THREE.Matrix4 }>; size: THREE.Vector3; minY: number; tris: number }
const cache = new Map<string, Promise<Template | null>>();

export const modelUrl = (id: string) => `/api/ph/Models/gltf/1k/${id}/${id}_1k.gltf`;

/** load a model once (shared); null if it can't be had */
export function template(id: string): Promise<Template | null> {
  let p = cache.get(id);
  if (!p) {
    p = Promise.all([loadModel(modelUrl(id)), MeshoptSimplifier.ready.catch(() => undefined)]).then(([g]) => {
      g.updateMatrixWorld(true);
      let total = 0;
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) total += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3; });
      const keep = Math.min(1, (BUDGET[id] ?? 2000) / Math.max(1, total));
      const parts: Template['parts'] = [];
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        if (mat.map) mat.map.anisotropy = 4;
        parts.push({ geo: keep < 1 ? simplify(m.geometry, keep) : m.geometry, mat, matrix: m.matrixWorld.clone() });
      });
      const box = new THREE.Box3().setFromObject(g);
      const tris = parts.reduce((a, p) => a + (p.geo.index ? p.geo.index.count : p.geo.getAttribute('position').count) / 3, 0);
      return { parts, size: box.getSize(new THREE.Vector3()), minY: box.min.y, tris };
    }).catch((e) => { console.warn('asset unavailable', id, e); return null; });
    cache.set(id, p);
  }
  return p;
}

/** instanced copies of a template at the given matrices (each matrix places the model's base at its origin) */
export function instances(t: Template, at: THREE.Matrix4[], shadows = true) {
  const g = new THREE.Group();
  const lift = new THREE.Matrix4().makeTranslation(0, -t.minY, 0);
  for (const part of t.parts) {
    const im = new THREE.InstancedMesh(part.geo, part.mat, at.length);
    const m = new THREE.Matrix4();
    at.forEach((a, i) => { m.copy(a).multiply(lift).multiply(part.matrix); im.setMatrixAt(i, m); });
    im.castShadow = shadows; im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}
