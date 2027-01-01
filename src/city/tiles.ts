/**
 * Split big merged static meshes into square tiles so the renderer can skip what's off-screen —
 * and, just as important, what's outside the shadow camera's box, which otherwise redraws the
 * whole city into the shadow map every frame.
 *
 * Only plain, static meshes are touched (type exactly 'Mesh', single material, no morph/skin,
 * identity transform): reflectors, instanced meshes, sprites, lines and anything that moves stay as they are.
 */
import * as THREE from 'three';

function splitGeometry(geo: THREE.BufferGeometry, tile: number): Map<string, THREE.BufferGeometry> {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const index = geo.index;
  const triCount = index ? index.count / 3 : pos.count / 3;
  const names = Object.keys(geo.attributes);
  // bucket triangles by the tile of their centroid
  const buckets = new Map<string, number[]>();
  for (let t = 0; t < triCount; t++) {
    const a = index ? index.getX(t * 3) : t * 3, b = index ? index.getX(t * 3 + 1) : t * 3 + 1, c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const key = Math.floor(cx / tile) + ',' + Math.floor(cz / tile);
    let arr = buckets.get(key);
    if (!arr) buckets.set(key, (arr = []));
    arr.push(a, b, c);
  }
  const out = new Map<string, THREE.BufferGeometry>();
  for (const [key, verts] of buckets) {
    // remap to a compact indexed geometry per tile
    const remap = new Map<number, number>();
    const order: number[] = [];
    const idx = new Uint32Array(verts.length);
    for (let i = 0; i < verts.length; i++) {
      let n = remap.get(verts[i]);
      if (n === undefined) { n = order.length; remap.set(verts[i], n); order.push(verts[i]); }
      idx[i] = n;
    }
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geo.attributes[name] as THREE.BufferAttribute;
      const size = src.itemSize;
      const Ctor = (src.array as unknown as { constructor: new (n: number) => THREE.TypedArray }).constructor;
      const arr = new Ctor(order.length * size);
      for (let i = 0; i < order.length; i++) for (let k = 0; k < size; k++) arr[i * size + k] = src.array[order[i] * size + k];
      g.setAttribute(name, new THREE.BufferAttribute(arr, size, src.normalized));
    }
    g.setIndex(new THREE.BufferAttribute(order.length > 65535 ? idx : Uint16Array.from(idx), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    out.set(key, g);
  }
  return out;
}

/** Split every qualifying mesh under `root`. Returns how many meshes were split and into how many tiles. */
export function tileStatic(root: THREE.Object3D, tile = 64, minRadius = 90): { split: number; tiles: number } {
  const targets: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (o.type !== 'Mesh' || !m.geometry || Array.isArray(m.material) || m.userData.noTile) return;
    if (m.geometry.morphAttributes && Object.keys(m.geometry.morphAttributes).length) return;
    if (!m.matrixWorld.equals(new THREE.Matrix4())) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if ((m.geometry.boundingSphere?.radius ?? 0) < minRadius) return;
    if (m.geometry.groups.length > 1) return;
    targets.push(m);
  });
  let tiles = 0;
  for (const m of targets) {
    const parts = splitGeometry(m.geometry, tile);
    if (parts.size < 2) continue;
    const parent = m.parent!;
    for (const g of parts.values()) {
      const piece = new THREE.Mesh(g, m.material);
      piece.castShadow = m.castShadow;
      piece.receiveShadow = m.receiveShadow;
      piece.renderOrder = m.renderOrder;
      piece.name = m.name;
      piece.userData = m.userData;
      parent.add(piece);
      tiles++;
    }
    parent.remove(m);
    m.geometry.dispose();
  }
  return { split: targets.length, tiles };
}
