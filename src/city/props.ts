/**
 * The clutter that makes a Thai street look lived-in, placed along the real shop fronts near the gate:
 *  - motorbikes parked nose-in along the kerb in front of shops (no riders)
 *  - a street-food corner: a glass-fronted pushcart under a parasol, folding tables, red and blue plastic stools
 *  - green municipal wheelie bins, terracotta pots with plants beside doorways
 *  - roller shutters that come down over about half of the open shops at night
 * Static pieces are merged by material so they cost a handful of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';
import { buildModel } from './vehicles';
import { contactShadowMaterial } from './realism';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** bake a group's meshes into world space and merge them per (similar) material */
function mergeByMaterial(root: THREE.Object3D, into: Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if ((mat as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial) return; // headlight glow planes etc.
    const key = [mat.type, mat.vertexColors, mat.color?.getHexString(), mat.emissive?.getHexString(), mat.roughness, mat.metalness, mat.transparent].join('|');
    let b = into.get(key);
    if (!b) into.set(key, (b = { mat, geos: [] }));
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g = g.applyMatrix4(m.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    b.geos.push(g);
  });
}

function colorize(g: THREE.BufferGeometry, c: string) {
  const col = new THREE.Color(c);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function buildProps(town: Town, grid: CollisionGrid, centre: THREE.Vector2, high: boolean, avoid: (x: number, z: number) => boolean, ground: (x: number, z: number) => number) {
  const group = new THREE.Group();
  group.name = 'props';
  let seed = 90210;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const hits: Array<[number, number, number]> = [];
  /** soft contact shadows: x, z, y, width, length, yaw */
  const blobs: Array<[number, number, number, number, number, number]> = [];
  const taken: Array<[number, number]> = [];
  // nothing stands on the carriageway: every item keeps at least 0.4 m behind the kerb line
  const free = (x: number, z: number, r: number) => !taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < r) && !avoid(x, z) && !grid.blocked(x, z, 0.2) && grid.offRoad(x, z, 0.4);
  const fronts = town.shopFronts.filter((f) => Math.hypot(f.x - centre.x, f.z - centre.y) < 170).sort((a, b) => Math.hypot(a.x - centre.x, a.z - centre.y) - Math.hypot(b.x - centre.x, b.z - centre.y));

  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const vcShiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.2 });
  const vcGlass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.35 });
  const put = (b: 'vc' | 'shiny' | 'glass', geo: THREE.BufferGeometry, x: number, y: number, z: number, yaw: number, c: string, sx = 1, sy = 1, sz = 1) => {
    const mat = b === 'vc' ? vc : b === 'shiny' ? vcShiny : vcGlass;
    const key = 'own:' + b;
    let bk = buckets.get(key);
    if (!bk) buckets.set(key, (bk = { mat, geos: [] }));
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(sx, sy, sz)));
    if (g.attributes.uv) g.deleteAttribute('uv');
    bk.geos.push(colorize(g, c));
  };
  const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10), SPH = new THREE.SphereGeometry(0.5, 10, 8);
  const STOOL = new THREE.CylinderGeometry(0.16, 0.21, 0.45, 10);
  const seats: Array<{ x: number; z: number; y: number; yaw: number }> = [];
  const stats = { bikes: 0, stools: 0, carts: 0, bins: 0, plants: 0, shutters: 0, bikeAt: [] as number[][], cartAt: [] as number[][] };

  // ---- parked motorbikes: rows of 2–5 in front of some shops -------------------------------------
  let bikes = 0;
  const maxBikes = high ? 34 : 18;
  for (const f of fronts) {
    if (bikes >= maxBikes) break;
    if (rnd() > 0.35) continue;
    const n = 2 + Math.floor(rnd() * 4);
    const ax = -f.nz, az = f.nx; // along the shop front
    for (let k = 0; k < n && bikes < maxBikes; k++) {
      const off = (k - (n - 1) / 2) * 0.85;
      const x = f.x + ax * off + f.nx * 0.2, z = f.z + az * off + f.nz * 0.2;
      // the bike is ~2 m long, nose to the shop: its back wheel must be off the road too
      if (!free(x, z, 0.6) || !grid.offRoad(x + f.nx * 1.9, z + f.nz * 1.9, 0.3)) continue;
      const m = buildModel('scooter', 7000 + bikes * 13, false);
      // nose towards the shop, a little askew
      m.group.position.set(x, ground(x, z), z);
      m.group.rotation.y = Math.atan2(-f.nx, -f.nz) + (rnd() - 0.5) * 0.25;
      m.group.rotation.z = -0.08; // leaning on the side stand
      mergeByMaterial(m.group, buckets);
      blobs.push([x, z, ground(x, z), 0.75, 2.1, m.group.rotation.y]);
      taken.push([x, z]);
      hits.push([x, z, 0.5]);
      if (stats.bikeAt.length < 6) stats.bikeAt.push([Math.round(x), Math.round(z), Math.round(f.nx * 100) / 100, Math.round(f.nz * 100) / 100]);
      bikes++;
    }
  }
  stats.bikes = bikes;

  // ---- street-food corners: cart + parasol + tables + plastic stools ---------------------------------
  let corners = 0;
  for (const f of fronts) {
    if (corners >= (high ? 4 : 2)) break;
    if ((f.tile !== 2 && f.tile !== 1) || rnd() > 0.5) continue;
    const ax = -f.nz, az = f.nx;
    const cx = f.x + f.nx * 0.3, cz = f.z + f.nz * 0.3;
    if (!free(cx, cz, 4) || !free(cx + ax * 2, cz + az * 2, 1) || !free(cx - ax * 2, cz - az * 2, 1)) continue;
    // the tables with stools reach ~1.3 m out from the front
    if ([0.6, 2.4, -1.8].some((t) => !grid.offRoad(cx + ax * t + f.nx * 1.3, cz + az * t + f.nz * 1.3, 0.3))) continue;
    const yaw = Math.atan2(f.nx, f.nz);
    const gy = ground(cx, cz);
    // pushcart: steel body, glass case, wheels, parasol
    const kx = cx - ax * 1.8, kz = cz - az * 1.8;
    put('shiny', BOX, kx, gy + 0.55, kz, yaw, '#c8ccd0', 1.4, 0.7, 0.7);
    put('glass', BOX, kx, gy + 1.15, kz, yaw, '#e8f4ff', 1.3, 0.5, 0.6);
    put('vc', BOX, kx, gy + 1.42, kz, yaw, '#b3261e', 1.4, 0.04, 0.7);
    for (const s of [-1, 1]) put('vc', CYL, kx + ax * s * 0.55, gy + 0.18, kz + az * s * 0.55, yaw, '#222', 0.36, 0.08, 0.36);
    put('vc', CYL, kx, gy + 1.9, kz, 0, '#ddd', 0.04, 1.0, 0.04);
    put('vc', new THREE.ConeGeometry(1.1, 0.45, 12, 1, true), kx, gy + 2.45, kz, 0, ['#d23b2e', '#2f6fb3', '#e9a23b'][corners % 3]);
    // food on show in the case
    for (let i = 0; i < 4; i++) put('vc', SPH, kx + ax * (i - 1.5) * 0.28, gy + 1.0, kz + az * (i - 1.5) * 0.28, 0, i % 2 ? '#e8c27a' : '#f2e6c8', 0.18, 0.12, 0.18);
    hits.push([kx, kz, 0.9]);
    blobs.push([kx, kz, gy, 1.8, 1.1, yaw]);
    // two folding tables with stools
    for (const tside of [0.6, 2.4]) {
      const tx = cx + ax * tside, tz = cz + az * tside;
      put('shiny', CYL, tx, gy + 0.72, tz, 0, '#d8dadc', 0.8, 0.03, 0.8);
      put('vc', CYL, tx, gy + 0.36, tz, 0, '#8a8e95', 0.06, 0.72, 0.06);
      for (let s = 0; s < 4; s++) {
        const a = s * Math.PI / 2 + yaw + 0.4;
        const sx = tx + Math.sin(a) * 0.62, sz = tz + Math.cos(a) * 0.62;
        put('vc', STOOL, sx, gy + 0.225, sz, 0, rnd() < 0.55 ? '#c8231b' : '#2457a8');
        stats.stools++;
        // one or two of the stools at each table are taken (diner faces the table)
        if (s % 2 === 0) seats.push({ x: sx, z: sz, y: gy, yaw: Math.atan2(tx - sx, tz - sz) });
      }
      hits.push([tx, tz, 0.55]);
      blobs.push([tx, tz, gy, 2.0, 2.0, 0]);
      taken.push([tx, tz]);
    }
    taken.push([kx, kz], [cx, cz]);
    stats.cartAt.push([Math.round(cx), Math.round(cz), Math.round(f.nx * 100) / 100, Math.round(f.nz * 100) / 100]);
    corners++;
  }
  stats.carts = corners;

  // ---- bins and potted plants ------------------------------------------------------------------
  const binAt: Array<[number, number]> = [];
  fronts.forEach((f) => {
    const ax = -f.nz, az = f.nx;
    if (!binAt.some(([bx, bz]) => Math.hypot(bx - f.x, bz - f.z) < 45 || Math.hypot(f.x - centre.x, f.z - centre.y) > 130) && rnd() < 0.5) {
      const x = f.x + ax * ((f.w ?? 3) / 2 + 0.2) + f.nx * 0.3, z = f.z + az * ((f.w ?? 3) / 2 + 0.2) + f.nz * 0.3;
      if (free(x, z, 1)) {
        const gy = ground(x, z), yaw = Math.atan2(f.nx, f.nz);
        put('vc', BOX, x, gy + 0.5, z, yaw, '#2f7d3a', 0.58, 0.95, 0.7);
        put('vc', BOX, x, gy + 1.0, z, yaw, '#256630', 0.62, 0.06, 0.74);
        put('vc', CYL, x + f.nx * -0.3, gy + 0.1, z + f.nz * -0.3, yaw, '#1a1a1a', 0.2, 0.2, 0.2);
        hits.push([x, z, 0.45]); taken.push([x, z]);
        blobs.push([x, z, gy, 0.95, 1.05, yaw]);
        binAt.push([x, z]); stats.bins++;
      }
    }
    if (rnd() < 0.05) {
      for (const s of [-1, 1]) {
        const x = f.x + ax * s * ((f.w ?? 3) / 2 - 0.2) - f.nx * 0.95, z = f.z + az * s * ((f.w ?? 3) / 2 - 0.2) - f.nz * 0.95;
        if (!free(x, z, 0.6)) continue;
        const gy = ground(x, z);
        put('vc', CYL, x, gy + 0.22, z, 0, '#a5532e', 0.42, 0.44, 0.42);
        put('vc', SPH, x, gy + 0.7, z, 0, ['#3f7a34', '#2f6b2a', '#5a8a3a'][Math.floor(rnd() * 3)], 0.75, 0.7 + rnd() * 0.4, 0.75);
        hits.push([x, z, 0.3]); taken.push([x, z]);
        blobs.push([x, z, gy, 0.75, 0.75, 0]);
        stats.plants++;
      }
    }
  });

  // ---- night roller shutters on about half of the open shops -------------------------------------
  const shutterTex = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d')!;
    for (let y = 0; y < 128; y += 4) {
      g.fillStyle = y % 8 ? '#9ea3a6' : '#7d8285';
      g.fillRect(0, y, 64, 4);
    }
    g.fillStyle = 'rgba(120,70,30,0.25)';
    for (let i = 0; i < 30; i++) g.fillRect(Math.random() * 64, 100 + Math.random() * 28, 2 + Math.random() * 4, 1 + Math.random() * 3);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const shutterGeos: THREE.BufferGeometry[] = [];
  for (const f of town.shopFronts) {
    if (f.tile === 0 || f.tile === undefined || rnd() > 0.5) continue;
    const w = f.w ?? 3;
    const wx = f.x - f.nx * 1.3 + f.nx * 0.05, wz = f.z - f.nz * 1.3 + f.nz * 0.05;
    const g = new THREE.PlaneGeometry(w, 2.7);
    g.applyMatrix4(new THREE.Matrix4().compose(V(wx, 0.06 + 1.35, wz), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(f.nx, f.nz)), V(1, 1, 1)));
    shutterGeos.push(g);
    stats.shutters++;
  }
  let shutters: THREE.Mesh | null = null;
  if (shutterGeos.length) {
    shutters = new THREE.Mesh(mergeGeometries(shutterGeos), new THREE.MeshStandardMaterial({ map: shutterTex, roughness: 0.55, metalness: 0.5 }));
    shutters.visible = false;
    shutters.receiveShadow = high;
    shutters.userData.noTile = true;
    group.add(shutters);
  }

  // ---- contact shadows (one merged mesh) ------------------------------------------------------------
  if (blobs.length) {
    const geos = blobs.map(([x, z, y, w, l, yaw]) => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).scale(w, 1, l).rotateY(yaw).translate(x, y + 0.02, z));
    const sm = new THREE.Mesh(mergeGeometries(geos), contactShadowMaterial());
    sm.renderOrder = 1;
    sm.userData.noTile = true;
    group.add(sm);
  }

  // ---- merge everything static ---------------------------------------------------------------------
  for (const { mat, geos } of buckets.values()) {
    if (!geos.length) continue;
    const g = mergeGeometries(geos.map((x) => { if (!x.attributes.color) colorize(x, '#ffffff'); return x; }));
    const m = new THREE.Mesh(g, mat.clone());
    m.castShadow = high && !(mat as THREE.MeshStandardMaterial).transparent;
    m.receiveShadow = high;
    group.add(m);
  }
  // parked bikes' own materials may not use vertex colours: make sure the merged colour shows
  group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.attributes.color && m !== shutters) (m.material as THREE.MeshStandardMaterial).vertexColors = true; });

  return {
    group,
    stats,
    seats,
    hit: (x: number, z: number, r: number) => hits.some(([hx, hz, hr]) => Math.abs(hx - x) < hr + r && Math.hypot(hx - x, hz - z) < hr + r),
    setNight(k: number) { if (shutters) shutters.visible = k > 0.6; },
  };
}
