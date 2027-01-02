/**
 * Street furniture painted and set into the real OpenStreetMap roads:
 *  - lane markings on main roads (dashed centre line, solid edge lines), broken at junctions
 *  - zebra crossings on the approaches to main-road junctions near the gate, and in front of the plaza
 *  - kerbs along main and minor roads — painted black-and-white near junctions, as on Thai streets
 *  - a concrete pavement strip where there is room between kerb and buildings
 *  - manhole covers and kerbside drain grates
 * All merged into a few vertex-coloured meshes (tiled later for culling).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData, CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** flat quad strip helper: collects triangles with a colour per vertex */
class Flat {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  /** quad from centre (cx, cz), along unit (dx, dz), half length hl, half width hw */
  rect(cx: number, cz: number, dx: number, dz: number, hl: number, hw: number, y: number, c: THREE.Color) {
    const px = -dz * hw, pz = dx * hw, ax = dx * hl, az = dz * hl;
    const p = [
      [cx - ax - px, cz - az - pz], [cx + ax - px, cz + az - pz], [cx + ax + px, cz + az + pz], [cx - ax + px, cz - az + pz],
    ];
    for (const i of [0, 2, 1, 0, 3, 2]) {
      this.pos.push(p[i][0], y, p[i][1]);
      this.col.push(c.r, c.g, c.b);
      this.uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
  }
  build() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

export function buildStreetDetails(data: CityData, grid: CollisionGrid, town: Town | null, centre: THREE.Vector2, high: boolean) {
  const group = new THREE.Group();
  group.name = 'streets';
  const rng = (() => { let s = 7331; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();

  // ---- junctions: where a road's vertex lies on another road --------------------------------
  const cell = 8;
  const verts = new Map<string, Array<[number, number, number, number]>>(); // x, z, road, width
  data.r.forEach(([l, w, k], ri) => {
    if (k === 2) return;
    for (let i = 0; i < l.length; i += 2) {
      const key = Math.floor(l[i] / cell) + ',' + Math.floor(l[i + 1] / cell);
      let a = verts.get(key);
      if (!a) verts.set(key, (a = []));
      a.push([l[i], l[i + 1], ri, w]);
    }
  });
  const junctionR = (x: number, z: number, self: number, pad: number) => {
    // radius of the junction box at (x, z), or 0 if none
    let r = 0;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = cx - 2; i <= cx + 2; i++)
      for (let j = cz - 2; j <= cz + 2; j++)
        for (const [vx, vz, ri, w] of verts.get(i + ',' + j) || []) {
          if (ri === self) continue;
          const need = w / 2 + pad;
          if (Math.hypot(vx - x, vz - z) < need) r = Math.max(r, need);
        }
    return r;
  };
  // a point is "at a junction" if another road's vertex or its own ends are close
  const nearJunction = (x: number, z: number, self: number, selfW: number, pad: number) => {
    if (junctionR(x, z, self, pad + selfW / 2) > 0) return true;
    return false;
  };

  const paint = new Flat(), kerbTop = new Flat(), pave = new Flat(), iron = new Flat();
  const kerbSide: number[] = [], kerbSideCol: number[] = [];
  const white = new THREE.Color(0.92, 0.92, 0.88), yellow = new THREE.Color(0.95, 0.78, 0.2);
  const concrete = new THREE.Color(0.46, 0.45, 0.42), black = new THREE.Color(0.08, 0.08, 0.08), kerbWhite = new THREE.Color(0.78, 0.78, 0.74);
  const paveCol = new THREE.Color(0.36, 0.345, 0.32);
  const ironCol = new THREE.Color(0.16, 0.15, 0.14);
  // kerb and footpath stand ~14 cm above the road surface, as Thai kerbs do, so the step reads in 3D
  const Y_PAINT = 0.108, Y_KERB = 0.2, Y_PAVE = 0.195;
  const paveCells = new Set<string>();
  const markPave = (px: number, pz: number, dx: number, dz: number, pw: number) => {
    for (let a = -0.5; a <= 0.5; a += 0.5) for (let b = -pw / 2; b <= pw / 2; b += 0.4) {
      const x = px + dx * a - dz * b, z = pz + dz * a + dx * b;
      paveCells.add(Math.floor(x * 2) + ',' + Math.floor(z * 2));
    }
  };
  let crossings = 0, manholes = 0, kerbM = 0, centreM = 0;

  const addKerbSide = (x0: number, z0: number, x1: number, z1: number, c: THREE.Color, y0 = 0.06, y1 = Y_KERB, shade = 0.85) => {
    // vertical face: the kerb facing the road, or the back edge of a footpath standing on open ground
    const p = [[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]];
    for (const i of [0, 1, 2, 0, 2, 3]) { kerbSide.push(...p[i]); kerbSideCol.push(c.r * shade, c.g * shade, c.b * shade); }
  };
  /** on the carriageway of a vehicle road (footways don't count: the footpath may run over them) */
  const onCar = (x: number, z: number) => grid.intoRoad(x, z) > -0.05;
  let paveM = 0, paveGaps = 0;

  data.r.forEach(([line, width, kind], ri) => {
    if (kind === 2) return;
    const n = line.length / 2;
    // only streets around the play area get the detail
    let near = false;
    for (let i = 0; i < n - 1 && !near; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-6;
      const t = Math.max(0, Math.min(1, ((centre.x - ax) * (bx - ax) + (centre.y - az) * (bz - az)) / L2));
      if (Math.hypot(ax + (bx - ax) * t - centre.x, az + (bz - az) * t - centre.y) < 260) near = true;
    }
    if (!near) return;
    const hw = width / 2;
    const major = kind === 0 && width >= 6;
    for (let i = 0; i < n - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const nx = -dz, nz = dx;
      const step = 1.0;
      for (let s = step / 2; s < len; s += step) {
        const x = ax + dx * s, z = az + dz * s;
        const atJ = nearJunction(x, z, ri, width, 1.5);
        const nearGate = Math.hypot(x - centre.x, z - centre.y) < 250;
        // --- lane markings (main roads)
        if (major && !atJ && !grid.inWater(x, z)) {
          if (width >= 9) {
            // wide two-way road: double solid yellow centre line (no overtaking)
            for (const o of [-0.13, 0.13]) paint.rect(x + nx * o, z + nz * o, dx, dz, step / 2 + 0.01, 0.055, Y_PAINT, yellow);
            centreM += step;
          } else if (nearJunction(x, z, ri, width, 22)) {
            // approaching a junction: solid white centre line
            paint.rect(x, z, dx, dz, step / 2 + 0.01, 0.06, Y_PAINT, white);
          } else {
            const dash = Math.floor((s + i * 7) / 3) % 2 === 0;
            if (dash) paint.rect(x, z, dx, dz, step / 2, 0.07, Y_PAINT, white);
          }
          for (const side of [1, -1]) paint.rect(x + nx * side * (hw - 0.35), z + nz * side * (hw - 0.35), dx, dz, step / 2, 0.05, Y_PAINT, white);
        }
        // --- kerbs + footpath (main and minor roads, not service lanes, not over water)
        // The kerb runs right up to the edge of a crossing road (not stopping metres short of the junction), and the
        // footpath fills the ground from the kerb to the shop fronts — up to 3.2 m — so it reads as one continuous
        // raised strip instead of broken slabs.
        if ((kind === 0 || kind === 1) && !grid.inWater(x, z) && nearGate) {
          const paintedKerb = nearJunction(x, z, ri, width, 9);
          const lift = (ri % 4) * 0.0012; // overlapping strips of two roads at a corner don't flicker
          for (const side of [1, -1]) {
            const kx = x + nx * side * (hw + 0.1), kz = z + nz * side * (hw + 0.1);
            if (onCar(kx + nx * side * 0.12, kz + nz * side * 0.12) || grid.blocked(kx, kz, 0)) continue;
            const c = paintedKerb ? (Math.floor(s + i * 3) % 2 === 0 ? black : kerbWhite) : concrete;
            kerbTop.rect(kx, kz, dx, dz, step / 2 + 0.02, 0.11, Y_KERB + lift, c);
            addKerbSide(kx - dx * (step / 2 + 0.02) - nx * side * 0.11, kz - dz * (step / 2 + 0.02) - nz * side * 0.11, kx + dx * (step / 2 + 0.02) - nx * side * 0.11, kz + dz * (step / 2 + 0.02) - nz * side * 0.11, c);
            kerbM += step;
            markPave(kx, kz, dx, dz, 0.2);
            // how far the footpath can reach: stop at a building, another road, the plaza, or 3.2 m
            const d0 = hw + 0.2;
            let w = 0, stop: 'wall' | 'road' | 'open' = 'open';
            for (let d = 0.25; d <= 3.2 + 1e-6; d += 0.25) {
              const qx = x + nx * side * (d0 + d), qz = z + nz * side * (d0 + d);
              if (grid.blocked(qx, qz, 0.05)) { stop = 'wall'; break; }
              if (onCar(qx, qz) || town?.inPlaza(qx, qz)) { stop = 'road'; break; }
              w = d;
            }
            if (w < 0.5) { paveGaps++; continue; }
            if (stop === 'wall') w += 0.15; // tuck under the shop front so no sliver of road shows
            const px = x + nx * side * (d0 + w / 2), pz = z + nz * side * (d0 + w / 2);
            const t = 0.9 + ((Math.floor(s / 1.0) * 7 + i * 3) % 5) * 0.025 + (rng() < 0.06 ? -0.1 : 0); // gentle slab to slab tone, a few stained ones
            const col = paveCol.clone().multiplyScalar(t);
            pave.rect(px, pz, dx, dz, step / 2 + 0.02, w / 2 + 0.02, Y_PAVE + lift, col);
            // joint line between slabs every metre: a thin darker band across the path
            pave.rect(x + dx * (step / 2) + nx * side * (d0 + w / 2), z + dz * (step / 2) + nz * side * (d0 + w / 2), nx, nz, w / 2, 0.025, Y_PAVE + lift + 0.001, col.clone().multiplyScalar(0.72));
            markPave(px, pz, dx, dz, w);
            paveM += step;
            if (stop === 'open') {
              // back edge standing on open ground: show the slab's thickness
              const ox = x + nx * side * (d0 + w + 0.02), oz = z + nz * side * (d0 + w + 0.02);
              addKerbSide(ox - dx * (step / 2 + 0.02), oz - dz * (step / 2 + 0.02), ox + dx * (step / 2 + 0.02), oz + dz * (step / 2 + 0.02), col, 0.0, Y_PAVE + lift, 0.7);
            }
          }
        }
      }
      // --- manholes and drain grates
      if (kind !== 3) {
        for (let s = 8 + rng() * 20; s < len - 4; s += 28 + rng() * 20) {
          const x = ax + dx * s, z = az + dz * s;
          if (nearJunction(x, z, ri, width, 1) || grid.inWater(x, z) || Math.hypot(x - centre.x, z - centre.y) > 220) continue;
          const off = (rng() < 0.5 ? 1 : -1) * hw * 0.45;
          const mx = x + nx * off, mz = z + nz * off;
          // round cover as an octagon of thin quads
          for (let a = 0; a < 8; a++) {
            const ang = (a / 8) * Math.PI;
            iron.rect(mx, mz, Math.cos(ang), Math.sin(ang), 0.36, 0.075, Y_PAINT + 0.002, ironCol);
          }
          manholes++;
          if (major || kind === 1) {
            // kerbside grate
            const gx = x + nx * (hw - 0.3) * (off > 0 ? -1 : 1), gz = z + nz * (hw - 0.3) * (off > 0 ? -1 : 1);
            for (let b = -2; b <= 2; b++) iron.rect(gx + dx * b * 0.12, gz + dz * b * 0.12, nx, nz, 0.22, 0.03, Y_PAINT + 0.002, ironCol);
          }
        }
      }
    }
  });

  // ---- lane arrows: a shaft and a chevron head, painted pointing along (ux, uz) ----------------
  let arrows = 0, stopLines = 0;
  const arrow = (cx: number, cz: number, ux: number, uz: number) => {
    paint.rect(cx, cz, ux, uz, 1.1, 0.09, Y_PAINT + 0.001, white);
    const tx = cx + ux * 1.35, tz = cz + uz * 1.35;
    for (const sgn of [1, -1]) {
      const a = Math.PI * 0.8 * sgn; // each arm swept back 36° from the point
      const vx = ux * Math.cos(a) - uz * Math.sin(a), vz = ux * Math.sin(a) + uz * Math.cos(a);
      paint.rect(tx + vx * 0.5, tz + vz * 0.5, vx, vz, 0.55, 0.1, Y_PAINT + 0.001, white);
    }
    arrows++;
  };

  // ---- zebra crossings -----------------------------------------------------------------------
  const zebra = (cx: number, cz: number, dx: number, dz: number, width: number) => {
    // stripes run along the road direction, spread across it
    const nx = -dz, nz = dx;
    for (let t = -width / 2 + 0.6; t < width / 2 - 0.3; t += 1.0) paint.rect(cx + nx * t, cz + nz * t, dx, dz, 1.5, 0.25, Y_PAINT + 0.001, white);
    crossings++;
  };
  // Junctions: OSM roads usually pass THROUGH a junction (it is a middle vertex, not an end), and a refitted road
  // can be split into pieces, so a junction is a point where at least three distinct road directions meet.
  // Each vehicle road approaching one gets a zebra crossing, a stop line on its incoming half and lane arrows.
  {
    const JC = 8;
    const vmap = new Map<string, Array<{ ri: number; i: number }>>();
    data.r.forEach(([l, , k], ri) => {
      if (k === 2) return;
      for (let i = 0; i < l.length / 2; i++) {
        const key = Math.floor(l[i * 2] / JC) + ',' + Math.floor(l[i * 2 + 1] / JC);
        const a = vmap.get(key); if (a) a.push({ ri, i }); else vmap.set(key, [{ ri, i }]);
      }
    });
    const done: Array<[number, number]> = [];
    const arms = (x: number, z: number) => {
      const out: number[] = [];
      const cx = Math.floor(x / JC), cz = Math.floor(z / JC);
      for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) for (const { ri, i } of vmap.get(a + ',' + b) || []) {
        const l = data.r[ri][0], n = l.length / 2;
        if (Math.hypot(l[i * 2] - x, l[i * 2 + 1] - z) > 5) continue; // refitted roads no longer share the exact junction vertex
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j >= n) continue;
          const ang = Math.atan2(l[j * 2] - l[i * 2], l[j * 2 + 1] - l[i * 2 + 1]);
          if (!out.some((q) => Math.abs(Math.atan2(Math.sin(q - ang), Math.cos(q - ang))) < 0.5)) out.push(ang);
        }
      }
      return out;
    };
    data.r.forEach(([line, width, kind], ri) => {
      if (kind > 1 || width < 5) return;
      const n = line.length / 2;
      for (let i = 0; i < n; i++) {
        const ex = line[i * 2], ez = line[i * 2 + 1];
        if (Math.hypot(ex - centre.x, ez - centre.y) > 180) continue;
        if (arms(ex, ez).length < 3) continue;
        const r = Math.max(junctionR(ex, ez, ri, 0), width / 2 + 1);
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j >= n) continue;
          const qx = line[j * 2], qz = line[j * 2 + 1];
          const L = Math.hypot(qx - ex, qz - ez);
          if (L < r + 7) continue;
          const dx = (qx - ex) / L, dz = (qz - ez) / L;
          // one set of markings per approach
          const mx = ex + dx * (r + 3), mz = ez + dz * (r + 3);
          if (done.some(([a, b]) => Math.hypot(a - mx, b - mz) < 6)) continue;
          done.push([mx, mz]);
          const back = r + 3;
          zebra(ex + dx * back, ez + dz * back, dx, dz, width);
          // traffic coming in drives on the left of its direction (−d): its half of the road is on side (dz, −dx)
          const lx = dz, lz = -dx;
          const hw = width / 2;
          const sl = back + 2.3;
          paint.rect(ex + dx * sl + lx * hw / 2, ez + dz * sl + lz * hw / 2, lx, lz, hw / 2 - 0.2, 0.2, Y_PAINT + 0.001, white);
          stopLines++;
          const lanes = Math.max(1, Math.round(hw / 3.2));
          for (const at of [back + 7, back + 19]) {
            if (at > L - 3) continue;
            for (let k = 0; k < lanes; k++) arrow(ex + dx * at + lx * (hw / lanes) * (k + 0.5), ez + dz * at + lz * (hw / lanes) * (k + 0.5), -dx, -dz);
          }
        }
      }
    });
  }
  // in front of the gate plaza: the crossing people use from the Tha Phae road side
  if (town?.plaza && town.gate) {
    const [pcx, pcz, pr] = town.plaza;
    let best: { x: number; z: number; dx: number; dz: number; w: number; d: number } | null = null;
    for (const [line, width, kind] of data.r) {
      if (kind !== 0 && kind !== 1) continue;
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        for (let t = 0; t <= L; t += 1) {
          const x = ax + dx * t, z = az + dz * t;
          const d = Math.hypot(x - pcx, z - pcz);
          if (d > pr + 20 || town.inPlaza(x, z) || town.inPlaza(x + dx * 3, z + dz * 3) || town.inPlaza(x - dx * 3, z - dz * 3)) continue;
          if (!best || d < best.d) best = { x, z, dx, dz, w: width, d };
        }
      }
    }
    if (best) zebra(best.x, best.z, best.dx, best.dz, best.w);
  }

  // ---- meshes -----------------------------------------------------------------------------------
  const mk = (g: THREE.BufferGeometry | null, mat: THREE.Material, receive = true) => {
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = receive && high;
    group.add(m);
  };
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const paveMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  ironMat.userData.noWet = true;
  mk(paint.build(), paintMat);
  const sideGeo = (() => {
    if (!kerbSide.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(kerbSide, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(kerbSideCol, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((kerbSide.length / 3) * 2).fill(0), 2));
    g.computeVertexNormals();
    return g;
  })();
  const top = kerbTop.build();
  mk(top && sideGeo ? mergeGeometries([top, sideGeo]) : top, kerbMat);
  kerbMat.side = THREE.DoubleSide;
  mk(pave.build(), paveMat);
  mk(iron.build(), ironMat);
  void V;
  // ---- puddles: hidden when dry, fade in as the ground gets wet ----------------------------------
  const puddleSpots: Array<[number, number, number, number, number]> = []; // x, z, sx, sz, yaw
  data.r.forEach(([line, width, kind]) => {
    if (kind === 2) return;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      for (let t = rng() * 25; t < len; t += 18 + rng() * 30) {
        const x = ax + ((bx - ax) * t) / len, z = az + ((bz - az) * t) / len;
        if (Math.hypot(x - centre.x, z - centre.y) > 200 || grid.inWater(x, z)) continue;
        const off = (rng() - 0.5) * width * 0.7; // puddles collect near the gutters more than the crown
        const nx = -(bz - az) / len, nz = (bx - ax) / len;
        puddleSpots.push([x + nx * off, z + nz * off, 0.7 + rng() * 1.6, 0.5 + rng() * 1.0, rng() * Math.PI]);
      }
    }
  });
  if (town?.plaza) for (let i = 0; i < 6; i++) { const [cx, cz, r] = town.plaza; puddleSpots.push([cx + (rng() - 0.5) * r, cz + (rng() - 0.5) * r * 0.5, 0.8 + rng(), 0.6 + rng(), rng() * 3]); }
  const blob = (() => {
    // irregular puddle outline
    const shape = new THREE.Shape();
    const N = 14;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = 0.5 * (0.78 + 0.22 * Math.sin(a * 3 + 1.3) + 0.12 * Math.sin(a * 5 + 0.4));
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  })();
  const puddleMat = new THREE.MeshStandardMaterial({ color: '#23272b', roughness: 0.03, metalness: 0.0, envMapIntensity: 2.2, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  puddleMat.userData.noWet = true;
  const puddles = new THREE.InstancedMesh(blob, puddleMat, Math.max(1, puddleSpots.length));
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    puddleSpots.forEach(([x, z, sx, sz, yaw], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const y = town?.inPlaza(x, z) ? 0.045 : Y_PAINT + 0.004;
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, 1, sz));
      puddles.setMatrixAt(i, m);
    });
    puddles.count = puddleSpots.length;
    puddles.receiveShadow = false;
    puddles.visible = false;
    puddles.renderOrder = 1;
    group.add(puddles);
  }
  const setWet = (k: number) => {
    puddles.visible = k > 0.02;
    puddleMat.opacity = Math.min(1, k * 1.1) * 0.88;
  };

  // ---- road wear: dark asphalt repair patches, tyre-darkened lane centres' oil drips, cracked edges ----
  // one small canvas atlas (4 cells) + one merged mesh, drawn just above the road surface
  const wearTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d')!;
    let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    // cell 0: rectangular repair patch (newer, darker asphalt with a crisp sealed edge)
    g.fillStyle = 'rgba(18,18,20,0.62)'; g.fillRect(8, 10, 112, 108);
    g.strokeStyle = 'rgba(8,8,8,0.55)'; g.lineWidth = 3; g.strokeRect(8, 10, 112, 108);
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(${r() < 0.5 ? 60 : 10},${r() < 0.5 ? 60 : 10},${r() < 0.5 ? 62 : 12},${r() * 0.25})`; g.fillRect(8 + r() * 112, 10 + r() * 108, 2, 2); }
    // cell 1: oil drip stain (soft, slightly iridescent brown-black blobs)
    for (let k = 0; k < 9; k++) {
      const x = 192 + (r() - 0.5) * 60, y = 64 + (r() - 0.5) * 70, rr = 8 + r() * 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(14,12,10,0.55)'); gr.addColorStop(1, 'rgba(14,12,10,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
    }
    // cell 2: irregular patched pothole
    g.fillStyle = 'rgba(22,22,24,0.6)'; g.beginPath();
    for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2, rr = 34 + r() * 22; g.lineTo(320 + Math.cos(a) * rr, 64 + Math.sin(a) * rr); }
    g.closePath(); g.fill();
    // cell 3: crack network (thin dark sealed cracks)
    g.strokeStyle = 'rgba(10,10,10,0.6)'; g.lineWidth = 1.6;
    for (let k = 0; k < 7; k++) {
      let x = 384 + r() * 128, y = r() * 128; g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 8; j++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(Math.max(386, Math.min(510, x)), Math.max(2, Math.min(126, y))); }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const wearGeos: THREE.BufferGeometry[] = [];
  let wear = 0;
  data.r.forEach(([line, width, kind]) => {
    if (kind === 2) return;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 4) continue;
      const yaw = Math.atan2(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let t = 3 + rng() * 14; t < len - 2; t += 9 + rng() * 22) {
        const x = ax + ((bx - ax) * t) / len, z = az + ((bz - az) * t) / len;
        if (Math.hypot(x - centre.x, z - centre.y) > 210 || grid.inWater(x, z) || town?.inPlaza(x, z)) continue;
        const cell = Math.floor(rng() * 4);
        // oil drips sit in the middle of a lane (under where engines stand); patches anywhere
        const off = cell === 1 ? (rng() < 0.5 ? -1 : 1) * width * 0.25 : (rng() - 0.5) * width * 0.6;
        const w = cell === 1 ? 0.9 + rng() * 0.6 : cell === 3 ? 2 + rng() * 2 : 1.2 + rng() * 2.4;
        const l = cell === 0 ? w * (0.8 + rng() * 1.4) : w * (0.8 + rng() * 0.4);
        const gq = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(yaw + (cell === 0 ? 0 : rng() * 6)).translate(x + nx * off, 0.083, z + nz * off);
        const uv = gq.getAttribute('uv') as THREE.BufferAttribute;
        for (let k = 0; k < uv.count; k++) uv.setX(k, (cell + uv.getX(k)) / 4);
        wearGeos.push(gq); wear++;
      }
    }
  });
  if (wearGeos.length) {
    const wearMat = new THREE.MeshStandardMaterial({ map: wearTex, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    wearMat.userData.noWet = true;
    const wm = new THREE.Mesh(mergeGeometries(wearGeos), wearMat);
    wm.receiveShadow = high;
    wm.renderOrder = 1;
    group.add(wm);
  }

  /** height of the walking surface at (x, z): pavement, road, plaza or plain ground */
  const ground = (x: number, z: number) => {
    if (paveCells.has(Math.floor(x * 2) + ',' + Math.floor(z * 2))) return Y_PAVE;
    if (town?.inPlaza(x, z)) return 0.035;
    if (grid.onRoad(x, z)) return 0.08;
    return 0.02;
  };
  return { group, ground, setWet, stats: { crossings, manholes, kerb: Math.round(kerbM), pave: Math.round(paveM), paveGaps, puddles: puddleSpots.length, wear, arrows, stopLines, yellowCentre: Math.round(centreM) } };
}
