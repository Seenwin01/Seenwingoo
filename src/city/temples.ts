/**
 * Lanna temples (วิหารล้านนา) built on the real OpenStreetMap temple footprints, instead of boxes.
 *
 * A Lanna viharn is low and wide with a steep roof that sweeps down almost to head height:
 *  - brick-and-plaster platform with a front staircase guarded by two naga (นาค) balustrades
 *  - low white walls with a gold band, red-lacquered front columns
 *  - a tiered gable roof (ซ้อนชั้น): a raised middle tier over a lower full-length tier, plus side skirts (ปีกนก)
 *  - gold gable panels (หน้าบัน) on red, gilded bargeboards (ป้านลม) with fin rows (ใบระกา),
 *    upturned tips (หางหงส์) and a hooked finial (ช่อฟ้า) at each ridge end
 * and, where there is room behind it, a Lanna bell-shaped chedi with a gilded spire.
 * Procedural and merged into three meshes (plaster/tiles, gold, dark red).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuiltCity, CollisionGrid } from './cityGeometry';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Parts {
  list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, c: string | THREE.Color) {
    const ng = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    if (ng.attributes.uv) ng.deleteAttribute('uv');
    const col = c instanceof THREE.Color ? c : new THREE.Color(c);
    const n = ng.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.list.push(ng);
  }
  /** raw triangles in local space */
  tris(pts: THREE.Vector3[], m: THREE.Matrix4, c: string | THREE.Color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
    g.computeVertexNormals();
    this.add(g, m, c);
  }
  build() {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list);
    g.computeVertexNormals();
    return g;
  }
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = (seg = 10) => new THREE.CylinderGeometry(0.5, 0.5, 1, seg);

export function buildTemples(city: BuiltCity, grid: CollisionGrid, high: boolean) {
  const group = new THREE.Group();
  group.name = 'temples';
  const main = new Parts(), gold = new Parts(), lacquer = new Parts();
  const chediHits: Array<[number, number, number]> = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();

  for (const t0 of city.temples) {
    const t = { ...t0 };
    let { L, W } = t;
    // the entrance faces the nearest street; the chedi then stands behind, away from it
    const roadDist = (sx: number) => {
      const ex = t.cx + t.dx * (L / 2) * sx, ez = t.cz + t.dz * (L / 2) * sx;
      for (let d = 1; d <= 30; d += 1) if (grid.onRoad(ex + t.dx * sx * d, ez + t.dz * sx * d)) return d;
      return 99;
    };
    if (roadDist(-1) < roadDist(1)) { t.dx = -t.dx; t.dz = -t.dz; }
    // local frame: +z along the length (towards the front), +x across
    const yaw = Math.atan2(t.dx, t.dz);
    const base = new THREE.Matrix4().compose(V(t.cx, 0, t.cz), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(1, 1, 1));
    const at = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) =>
      new THREE.Matrix4().multiplyMatrices(base, M.compose(V(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), V(sx, sy, sz)).clone());
    // the hall's box must not reach onto a carriageway: shrink it (up to ~35 %) until its outline is clear
    for (let k = 0; k < 6; k++) {
      let clear = true;
      for (let i = 0; i < 16 && clear; i++) {
        const u = i / 16, a = u * 4, side = Math.floor(a), f = a - side;
        const lx = side === 0 ? -1 + 2 * f : side === 1 ? 1 : side === 2 ? 1 - 2 * f : -1;
        const lz = side === 0 ? -1 : side === 1 ? -1 + 2 * f : side === 2 ? 1 : 1 - 2 * f;
        const x = t.cx + Math.cos(yaw) * lx * W / 2 + Math.sin(yaw) * lz * L / 2, z = t.cz - Math.sin(yaw) * lx * W / 2 + Math.cos(yaw) * lz * L / 2;
        if (!grid.offRoad(x, z, 0.2)) clear = false;
      }
      if (clear) break;
      L *= 0.93; W *= 0.93;
    }
    const hl = L / 2, hw = W / 2;
    const plat = 0.7, wallH = Math.min(3.4, 2.4 + W * 0.06);
    const plaster = '#efe9dc', brick = '#a0533a', tile = '#7e2a18', tileDark = '#5e1d10', red = '#8c1f14';
    // platform + wall
    main.add(BOX, at(0, plat / 2, 0, W + 1.2, plat, L + 1.2), brick);
    main.add(BOX, at(0, plat + 0.06, 0, W + 1.0, 0.12, L + 1.0), plaster);
    main.add(BOX, at(0, plat + wallH / 2, -0.4, W - 0.4, wallH, L - 1.6), plaster);
    gold.add(BOX, at(0, plat + wallH - 0.15, -0.4, W - 0.3, 0.22, L - 1.5), '#e0ad3c');
    // front porch columns + door
    for (const s of [-1, -0.33, 0.33, 1]) lacquer.add(CYL(8), at(s * (hw - 0.6), plat + wallH / 2, hl - 0.5, 0.36, wallH, 0.36), red);
    lacquer.add(BOX, at(0, plat + 1.3, hl - 1.19, 1.6, 2.6, 0.08), red);
    gold.add(BOX, at(0, plat + 1.3, hl - 1.16, 1.2, 2.2, 0.04), '#d9a53a');
    // stairs with naga balustrades
    for (let i = 0; i < 4; i++) main.add(BOX, at(0, (plat / 4) * (i + 0.5), hl + 0.6 + (3 - i) * 0.35, 2.4, (plat / 4) * (i + 1), 0.35), plaster);
    for (const s of [-1, 1]) {
      // body rising along the stair, head reared at the bottom
      // body runs down the stair slope from the platform to the ground
      gold.add(CYL(8), at(s * 1.35, plat * 0.5 + 0.3, hl + 1.25, 0.3, 1.75, 0.3, Math.PI / 2 + 0.44), '#e3b545');
      gold.add(CYL(8), at(s * 1.35, 0.55, hl + 2.05, 0.3, 0.6, 0.3), '#e3b545'); // neck rearing up
      gold.add(new THREE.SphereGeometry(0.5, 10, 8), at(s * 1.35, 0.95, hl + 2.15, 0.36, 0.34, 0.5), '#e3b545'); // head
      lacquer.add(new THREE.ConeGeometry(0.5, 1, 10, 1, true), at(s * 1.35, 1.2, hl + 2.0, 0.7, 0.55, 0.32, -0.25), '#b3261e'); // hood crest
      lacquer.add(new THREE.SphereGeometry(0.5, 6, 5), at(s * 1.35 + 0.1, 1.0, hl + 2.38, 0.06, 0.06, 0.06), '#111'); lacquer.add(new THREE.SphereGeometry(0.5, 6, 5), at(s * 1.35 - 0.1, 1.0, hl + 2.38, 0.06, 0.06, 0.06), '#111');
    }
    // ---- roof tiers -----------------------------------------------------------------------------
    const eave = plat + wallH - 0.2;
    const gable = (z0: number, z1: number, halfW: number, yEave: number, yRidge: number, col: string, front: boolean, back: boolean) => {
      const zf = z1, zb = z0;
      const p = (x: number, y: number, z: number) => V(x, y, z);
      // two slopes (double-sided by writing both windings)
      for (const s of [-1, 1]) {
        const a = p(s * halfW, yEave, zb), b = p(s * halfW, yEave, zf), c = p(0, yRidge, zf), d = p(0, yRidge, zb);
        const quad = s > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
        main.tris(quad, base, col);
        // underside
        main.tris([quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]], base, tileDark);
      }
      // gable ends: red panel with a gold inner triangle, then bargeboards with fins and upturned tips
      const ends: Array<[number, number]> = [];
      if (front) ends.push([zf, 1]);
      if (back) ends.push([zb, -1]);
      for (const [z, dir] of ends) {
        const inset = 0.15 * dir;
        const tri = [p(-halfW * 0.86, yEave + 0.2, z - inset), p(halfW * 0.86, yEave + 0.2, z - inset), p(0, yRidge - 0.15, z - inset)];
        lacquer.tris(dir > 0 ? tri : [tri[0], tri[2], tri[1]], base, red);
        const g2 = [p(-halfW * 0.55, yEave + 0.55, z - inset * 0.7), p(halfW * 0.55, yEave + 0.55, z - inset * 0.7), p(0, yRidge - 0.75, z - inset * 0.7)];
        gold.tris(dir > 0 ? g2 : [g2[0], g2[2], g2[1]], base, '#ebbd4c');
        // bargeboards along both rafters
        const slope = Math.atan2(yRidge - yEave, halfW);
        const rl = Math.hypot(halfW, yRidge - yEave);
        for (const s of [-1, 1]) {
          const mx = (s * halfW) / 2, my = (yEave + yRidge) / 2;
          gold.add(BOX, at(mx, my, z, rl + 0.2, 0.16, 0.12, 0, 0, -s * slope), '#e0ad3c');
          // fins (ใบระกา)
          for (let k = 1; k < 7; k++) {
            const f = k / 7;
            const fx = s * halfW * (1 - f), fy = yEave + (yRidge - yEave) * f + 0.18;
            gold.add(new THREE.ConeGeometry(0.5, 1, 3), at(fx, fy, z, 0.16, 0.34, 0.05, 0, 0, -s * 0.5), '#ebbd4c');
          }
          // upturned tip (หางหงส์)
          gold.add(new THREE.ConeGeometry(0.5, 1, 6), at(s * (halfW + 0.15), yEave + 0.25, z, 0.16, 0.6, 0.12, 0, 0, -s * 0.6), '#ebbd4c');
        }
        // ridge-end finial (ช่อฟ้า): a slim hook
        gold.add(new THREE.ConeGeometry(0.5, 1, 6), at(0, yRidge + 0.45, z, 0.14, 0.9, 0.14, dir * -0.5), '#ebbd4c');
        gold.add(new THREE.SphereGeometry(0.5, 8, 6), at(0, yRidge + 0.9, z + dir * 0.25, 0.18, 0.18, 0.18), '#ebbd4c');
      }
      // ridge cap
      main.add(BOX, at(0, yRidge + 0.05, (zb + zf) / 2, 0.22, 0.14, zf - zb), tileDark);
    };
    const rise = W * 0.55;
    // lower tier: full length, wide, low eaves
    gable(-hl - 0.5, hl + 0.4, hw + 1.3, eave - 0.35, eave + rise * 0.78, tile, true, true);
    // raised middle tier (ซ้อนชั้น)
    gable(-hl * 0.55, hl * 0.6, hw + 0.6, eave + 0.6, eave + rise * 1.02, tile, true, true);
    // side skirts (ปีกนก) along both long walls
    for (const s of [-1, 1]) {
      const a = V(s * (hw + 2.1), eave - 1.0, -hl - 0.3), b = V(s * (hw + 2.1), eave - 1.0, hl + 0.2);
      const c = V(s * (hw + 0.9), eave - 0.2, hl + 0.2), d = V(s * (hw + 0.9), eave - 0.2, -hl - 0.3);
      const quad = s > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
      main.tris(quad, base, tile);
      main.tris([quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]], base, tileDark);
    }

    // ---- chedi behind the viharn, if the ground is free ---------------------------------------------
    const r = Math.min(3.2, Math.max(1.8, W * 0.22));
    const back = hl + r + 2.5;
    const cx = t.cx - t.dx * back, cz = t.cz - t.dz * back;
    let free = !grid.onRoad(cx, cz) && !grid.inWater(cx, cz);
    for (let a = 0; a < 8 && free; a++) free = !grid.blocked(cx + Math.cos(a) * (r + 0.6), cz + Math.sin(a) * (r + 0.6), 0);
    if (free && !grid.blocked(cx, cz, 0)) {
      const cm = (y: number, sx: number, sy: number, sz: number) => new THREE.Matrix4().compose(V(cx, y, cz), Q.setFromAxisAngle(V(0, 1, 0), yaw), V(sx, sy, sz));
      let y = 0;
      // stepped square bases
      for (let i = 0; i < 3; i++) { const s = r * (2.2 - i * 0.3), h = 0.7; main.add(BOX, cm(y + h / 2, s, h, s), i === 0 ? brick : plaster); y += h; }
      // octagonal drum, bell, throne, rings, spire
      main.add(CYL(8), cm(y + 0.45, r * 1.2, 0.9, r * 1.2), plaster); y += 0.9;
      main.add(new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), cm(y, r * 1.35, r * 1.5, r * 1.35), plaster); y += r * 0.62;
      gold.add(BOX, cm(y + 0.3, r * 0.75, 0.6, r * 0.75), '#e0ad3c'); y += 0.6;
      for (let i = 0; i < 6; i++) { gold.add(CYL(12), cm(y + 0.18, r * (0.5 - i * 0.06), 0.34, r * (0.5 - i * 0.06)), '#e6b848'); y += 0.33; }
      gold.add(new THREE.ConeGeometry(0.5, 1, 12), cm(y + r * 0.6, r * 0.2, r * 1.2, r * 0.2), '#f0c456'); y += r * 1.2;
      gold.add(new THREE.SphereGeometry(0.5, 8, 6), cm(y + 0.05, 0.18, 0.18, 0.18), '#f0cf6a');
      chediHits.push([cx, cz, r * 1.15]);
    }
  }

  const mk = (p: Parts, mat: THREE.Material) => {
    const g = p.build();
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.userData.camCollide = true;
    m.castShadow = high;
    m.receiveShadow = high;
    group.add(m);
  };
  mk(main, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.FrontSide }));
  const goldMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.55, side: THREE.DoubleSide });
  goldMat.userData.noWet = true;
  mk(gold, goldMat);
  mk(lacquer, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide }));

  return {
    group,
    count: city.temples.length,
    chedis: chediHits.length,
    hit: (x: number, z: number, rr: number) => chediHits.some(([hx, hz, hr]) => Math.hypot(hx - x, hz - z) < hr + rr),
  };
}
