import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { makeSurface } from './realism';

/** Matches the compact format produced by worker/city.ts */
export interface CityData {
  v: number;
  name: string;
  center: { lat: number; lon: number };
  half: number;
  attribution: string;
  b: Array<[number[], number, number]>;
  r: Array<[number[], number, number]>;
  w: number[][];
  ww: Array<[number[], number]>;
  g: number[][];
  cw: number[][];
  p: Array<[number, number, string]>;
  fetchedAt: string;
}

/** Signed area in the x/z plane (positive = counter-clockwise when +z points "up" on paper). */
export function signedArea(ring: number[]): number {
  let a = 0;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
  }
  return a / 2;
}

export function pointInRing(x: number, z: number, ring: number[]): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2], zi = ring[i * 2 + 1];
    const xj = ring[j * 2], zj = ring[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Small deterministic PRNG so the city looks the same on every visit. */
function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type UV = [number, number];

class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  /** metres per texture tile for automatic (top-down) UVs */
  constructor(private uvScale = 4) {}

  private auto(v: THREE.Vector3): UV {
    return [v.x / this.uvScale, v.z / this.uvScale];
  }

  /** Adds a triangle, flipping winding if needed so its face normal agrees with `want`. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, want: THREE.Vector3, color: THREE.Color, ua?: UV, ub?: UV, uc?: UV, cb?: THREE.Color, cc?: THREE.Color) {
    ua = ua ?? this.auto(a); ub = ub ?? this.auto(b); uc = uc ?? this.auto(c);
    const ca = color;
    cb = cb ?? color; cc = cc ?? color;
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac);
    if (n.dot(want) < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
      [cb, cc] = [cc, cb];
    }
    const verts: Array<[THREE.Vector3, UV, THREE.Color]> = [[a, ua, ca], [b, ub, cb], [c, uc, cc]];
    for (const [v, t, k] of verts) {
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(want.x, want.y, want.z);
      this.col.push(k.r, k.g, k.b);
      this.uv.push(t[0], t[1]);
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, want: THREE.Vector3, color: THREE.Color, uvs?: [UV, UV, UV, UV]) {
    this.tri(a, b, c, want, color, uvs?.[0], uvs?.[1], uvs?.[2]);
    this.tri(a, c, d, want, color, uvs?.[0], uvs?.[2], uvs?.[3]);
  }

  /** Vertical wall quad a,b (bottom) → c,d (top) with a colour gradient: baked ambient occlusion. */
  quadGrad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, want: THREE.Vector3, bottom: THREE.Color, top: THREE.Color, uvs: [UV, UV, UV, UV]) {
    this.tri(a, b, c, want, bottom, uvs[0], uvs[1], uvs[2], bottom, top);
    this.tri(a, c, d, want, bottom, uvs[0], uvs[2], uvs[3], top, top);
  }

  get empty() {
    return this.pos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Flat filled polygons (water, parks) at height y. */
function addFlatPolygon(mb: MeshBuilder, ring: number[], y: number, color: THREE.Color) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
  if (pts.length < 3) return;
  let tris: number[][];
  try {
    tris = THREE.ShapeUtils.triangulateShape(pts, []);
  } catch {
    return;
  }
  for (const [i, j, k] of tris) {
    mb.tri(
      new THREE.Vector3(pts[i].x, y, pts[i].y),
      new THREE.Vector3(pts[j].x, y, pts[j].y),
      new THREE.Vector3(pts[k].x, y, pts[k].y),
      UP,
      color
    );
  }
}

/** Ribbon along a polyline with round-ish joints (roads, canals). */
function addRibbon(mb: MeshBuilder, line: number[], width: number, y: number, color: THREE.Color, joints: boolean) {
  const hw = width / 2;
  const n = line.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const x0 = line[i * 2], z0 = line[i * 2 + 1];
    const x1 = line[i * 2 + 2], z1 = line[i * 2 + 3];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const px = (-dz / len) * hw, pz = (dx / len) * hw;
    mb.quad(
      new THREE.Vector3(x0 + px, y, z0 + pz),
      new THREE.Vector3(x1 + px, y, z1 + pz),
      new THREE.Vector3(x1 - px, y, z1 - pz),
      new THREE.Vector3(x0 - px, y, z0 - pz),
      UP,
      color
    );
  }
  if (!joints) return;
  const seg = 8;
  for (let i = 0; i < n; i++) {
    const cx = line[i * 2], cz = line[i * 2 + 1];
    const c = new THREE.Vector3(cx, y + 0.001, cz);
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
      mb.tri(
        c,
        new THREE.Vector3(cx + Math.cos(a0) * hw, y + 0.001, cz + Math.sin(a0) * hw),
        new THREE.Vector3(cx + Math.cos(a1) * hw, y + 0.001, cz + Math.sin(a1) * hw),
        UP,
        color
      );
    }
  }
}

/** Extruded wall band along a polyline (the old city wall). */
function addWall(mb: MeshBuilder, line: number[], width: number, height: number, color: THREE.Color, top: THREE.Color) {
  const hw = width / 2;
  const n = line.length / 2;
  let run = 0;
  for (let i = 0; i < n - 1; i++) {
    const x0 = line[i * 2], z0 = line[i * 2 + 1];
    const x1 = line[i * 2 + 2], z1 = line[i * 2 + 3];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len, nz = dx / len;
    const px = nx * hw, pz = nz * hw;
    const a = [x0 + px, z0 + pz], b = [x1 + px, z1 + pz], c = [x1 - px, z1 - pz], d = [x0 - px, z0 - pz];
    const v = (p: number[], y: number) => new THREE.Vector3(p[0], y, p[1]);
    const sideA = new THREE.Vector3(nx, 0, nz);
    const sideB = new THREE.Vector3(-nx, 0, -nz);
    const u0 = run / 2.4, u1 = (run + len) / 2.4, vh = height / 2.4;
    const side: [UV, UV, UV, UV] = [[u0, 0], [u1, 0], [u1, vh], [u0, vh]];
    const dark = color.clone().multiplyScalar(0.62);
    mb.quadGrad(v(a, 0), v(b, 0), v(b, height), v(a, height), sideA, dark, color, side);
    mb.quadGrad(v(d, 0), v(c, 0), v(c, height), v(d, height), sideB, dark, color, side);
    mb.quad(v(a, height), v(b, height), v(c, height), v(d, height), UP, top);
    run += len;
    const endA = new THREE.Vector3(-dx / len, 0, -dz / len);
    const endB = new THREE.Vector3(dx / len, 0, dz / len);
    mb.quad(v(a, 0), v(d, 0), v(d, height), v(a, height), endA, color);
    mb.quad(v(b, 0), v(c, 0), v(c, height), v(b, height), endB, color);
  }
}

const BUILDING_PALETTES: Record<number, string[]> = {
  0: ['#e9dfcf', '#d9cbb3', '#efe7da', '#cfc2ad', '#e3d6c1', '#d7c7a8'],
  1: ['#e8d3b0', '#d8b98c', '#f0e1c6', '#c9b08e', '#e2c9a2'],
  2: ['#f1e6cf', '#f6edd8', '#efe0c2'],
  3: ['#d9d4c8', '#cfc8ba', '#e2ddd2'],
  4: ['#f3ede2', '#e6ddd0', '#ece3d3'],
};
const ROOF_COLORS: Record<number, string[]> = {
  0: ['#a6543d', '#8f4a37', '#7f6a5a', '#9c8b78', '#b0684e'],
  1: ['#8c7a68', '#9a8c7b', '#7d6e60'],
  2: ['#c2462e', '#d4a134', '#b8372a'],
  3: ['#7b7f86', '#8a8e95'],
  4: ['#6f6a64', '#857d74'],
};

export interface BuiltCity {
  group: THREE.Group;
  /** footprints for collision, grouped in a spatial hash */
  footprints: Array<{ ring: number[]; minX: number; minZ: number; maxX: number; maxZ: number; h: number }>;
  walls: number[][];
  /** mirror (high detail) and glossy (fallback) water meshes, swapped at runtime */
  waterHigh: THREE.Mesh | null;
  waterLow: THREE.Mesh | null;
  /** water areas (moats, ponds) and waterway ribbons — not walkable except on a road (bridge) */
  water: Array<{ ring: number[]; minX: number; minZ: number; maxX: number; maxZ: number }>;
  waterways: Array<[number[], number]>;
  roads: Array<[number[], number, number]>;
  counts: { buildings: number; roads: number; water: number; green: number };
}

export function buildCity(data: CityData, quality: 'high' | 'low'): BuiltCity {
  const group = new THREE.Group();
  const footprints: BuiltCity['footprints'] = [];

  const high = quality === 'high';
  const grassS = makeSurface('grass');
  const asphaltS = makeSurface('asphalt');
  const brickS = makeSurface('brick');

  // Ground (grass)
  const groundSize = data.half * 2 + 600;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize);
  const uvAttr = groundGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) uvAttr.setXY(i, uvAttr.getX(i) * (groundSize / 6), uvAttr.getY(i) * (groundSize / 6));
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({ color: '#8c9c6c', map: grassS.map, normalMap: grassS.normalMap, roughnessMap: grassS.roughnessMap, normalScale: new THREE.Vector2(0.8, 0.8) })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = high;
  group.add(ground);

  // Parks (greener grass on top of the ground)
  const greenMb = new MeshBuilder(6);
  const green = new THREE.Color('#7f9a5c');
  for (const ring of data.g) addFlatPolygon(greenMb, ring, 0.02, green);
  if (!greenMb.empty) {
    const gm = new THREE.Mesh(greenMb.build(), new THREE.MeshStandardMaterial({ vertexColors: true, map: grassS.map, normalMap: grassS.normalMap, roughnessMap: grassS.roughnessMap }));
    gm.receiveShadow = high;
    group.add(gm);
  }

  // Roads (asphalt grain, matte; footways lighter) — vertex colour tints the shared asphalt texture
  const roadMb = new MeshBuilder(9);
  const roadColors = [new THREE.Color('#5d5e60'), new THREE.Color('#6e6f71'), new THREE.Color('#d8c7a6'), new THREE.Color('#77787a')];
  const order = [2, 3, 1, 0];
  for (const kind of order) {
    const y = 0.06 + order.indexOf(kind) * 0.012;
    for (const [line, width, k] of data.r) if (k === kind) addRibbon(roadMb, line, width, y, roadColors[k], true);
  }
  if (!roadMb.empty) {
    const rm = new THREE.Mesh(
      roadMb.build(),
      new THREE.MeshStandardMaterial({ vertexColors: true, map: asphaltS.map, normalMap: asphaltS.normalMap, roughnessMap: asphaltS.roughnessMap, normalScale: new THREE.Vector2(0.25, 0.25) })
    );
    rm.receiveShadow = high;
    group.add(rm);
  }

  // Water (moat, ponds, canals): a true planar mirror on high detail, glossy env-mapped surface on low.
  // Geometry is built in the XY plane (y = -z) and rotated flat, as Reflector expects.
  let waterLow: THREE.Mesh | null = null;
  let waterHigh: THREE.Mesh | null = null;
  const waterMb = new MeshBuilder(8);
  const blue = new THREE.Color('#ffffff');
  const flip = (ring: number[]) => ring;
  for (const ring of data.w) addFlatPolygon(waterMb, flip(ring), 0, blue);
  for (const [line, width] of data.ww) addRibbon(waterMb, line, width, 0, blue, true);
  if (!waterMb.empty) {
    const wgeo = waterMb.build();
    // convert x,0,z → x,-z,0 so the plane faces +Z before rotation
    const pa = wgeo.attributes.position as THREE.BufferAttribute;
    const na = wgeo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      pa.setXYZ(i, pa.getX(i), -pa.getZ(i), 0);
      na.setXYZ(i, 0, 0, 1);
    }
    wgeo.computeBoundingSphere();
    const glossy = new THREE.Mesh(wgeo, new THREE.MeshStandardMaterial({ color: '#3d7593', roughness: 0.06, metalness: 0.35 }));
    glossy.rotation.x = -Math.PI / 2;
    glossy.position.y = 0.04;
    group.add(glossy);
    waterLow = glossy;
    if (high) {
      // half-resolution mirror: plenty for rippled-free moat water, ~4× cheaper than full size
      const mirror = new Reflector(wgeo, {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: new THREE.Color('#6f8f9e'),
      });
      mirror.rotation.x = -Math.PI / 2;
      mirror.position.y = 0.045;
      group.add(mirror);
      glossy.visible = false;
      waterHigh = mirror;
    }
  }

  // Old city wall (brick with mortar bumps)
  const wallMb = new MeshBuilder(2.4);
  for (const line of data.cw) addWall(wallMb, line, 3.6, 5.2, new THREE.Color('#ffffff'), new THREE.Color('#c9b9a8'));
  if (!wallMb.empty) {
    const wallMesh = new THREE.Mesh(
      wallMb.build(),
      new THREE.MeshStandardMaterial({ vertexColors: true, map: brickS.map, normalMap: brickS.normalMap, roughnessMap: brickS.roughnessMap, normalScale: new THREE.Vector2(1.3, 1.3) })
    );
    wallMesh.castShadow = high;
    wallMesh.receiveShadow = high;
    group.add(wallMesh);
  }

  // Buildings — one merged mesh with vertex colours
  const bmb = new MeshBuilder(3);
  const plasterS = makeSurface('plaster');
  const tmp = new THREE.Color();
  data.b.forEach(([ringIn, h, kind], idx) => {
    const ring = ringIn.slice();
    if (ring.length < 6) return;
    // make counter-clockwise
    if (signedArea(ring) < 0) {
      const rev: number[] = [];
      for (let i = ring.length - 2; i >= 0; i -= 2) rev.push(ring[i], ring[i + 1]);
      ring.splice(0, ring.length, ...rev);
    }
    const area = Math.abs(signedArea(ring));
    if (area < 4) return;
    const pal = BUILDING_PALETTES[kind] || BUILDING_PALETTES[0];
    const roofs = ROOF_COLORS[kind] || ROOF_COLORS[0];
    const wallColor = tmp.set(pal[Math.floor(hash01(idx) * pal.length)]).clone();
    const shade = 0.9 + hash01(idx + 7) * 0.16;
    wallColor.multiplyScalar(shade);
    const roofColor = new THREE.Color(roofs[Math.floor(hash01(idx + 3) * roofs.length)]);
    const height = Math.max(3, h);
    const n = ring.length / 2;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    let edgeRun = 0;
    for (let i = 0; i < n; i++) {
      const x0 = ring[i * 2], z0 = ring[i * 2 + 1];
      const j = (i + 1) % n;
      const x1 = ring[j * 2], z1 = ring[j * 2 + 1];
      minX = Math.min(minX, x0); maxX = Math.max(maxX, x0);
      minZ = Math.min(minZ, z0); maxZ = Math.max(maxZ, z0);
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      // outward normal for a CCW ring (math orientation in x/z)
      const nrm = new THREE.Vector3(dz / len, 0, -dx / len);
      // slightly darker plinth line at the bottom for depth
      // baked ambient occlusion: darkest where the wall meets the ground, fading out by ~2.5 m
      const aoTop = Math.min(2.5, height);
      wallBand(bmb, x0, z0, x1, z1, 0, aoTop, nrm, wallColor.clone().multiplyScalar(0.5), wallColor, edgeRun, len);
      if (height > aoTop) wallBand(bmb, x0, z0, x1, z1, aoTop, height, nrm, wallColor, wallColor.clone().multiplyScalar(1.04), edgeRun, len);
      edgeRun += len;
    }
    addFlatPolygon(bmb, ring, height, roofColor);
    footprints.push({ ring, minX, minZ, maxX, maxZ, h: height });
  });
  const bMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: plasterS.map,
    normalMap: plasterS.normalMap,
    roughnessMap: plasterS.roughnessMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    metalness: 0,
  });
  const bMesh = new THREE.Mesh(bmb.build(), bMat);
  bMesh.castShadow = high;
  bMesh.receiveShadow = high;
  group.add(bMesh);

  return {
    group,
    footprints,
    walls: data.cw,
    waterHigh,
    waterLow,
    water: data.w.map((ring) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < ring.length; i += 2) {
        minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]);
        minZ = Math.min(minZ, ring[i + 1]); maxZ = Math.max(maxZ, ring[i + 1]);
      }
      return { ring, minX, minZ, maxX, maxZ };
    }),
    waterways: data.ww,
    roads: data.r,
    counts: { buildings: footprints.length, roads: data.r.length, water: data.w.length + data.ww.length, green: data.g.length },
  };
}

function wallBand(mb: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, n: THREE.Vector3, bottom: THREE.Color, top: THREE.Color, run: number, len: number) {
  const s = 3; // metres per plaster tile
  mb.quadGrad(
    new THREE.Vector3(x0, y0, z0),
    new THREE.Vector3(x1, y0, z1),
    new THREE.Vector3(x1, y1, z1),
    new THREE.Vector3(x0, y1, z0),
    n,
    bottom,
    top,
    [[run / s, y0 / s], [(run + len) / s, y0 / s], [(run + len) / s, y1 / s], [run / s, y1 / s]]
  );
}

/** Uniform grid for fast "is this point inside a building/wall?" queries. */
export class CollisionGrid {
  private cells = new Map<string, number[]>();
  private wallSegs: Array<[number, number, number, number]> = [];
  private wallCells = new Map<string, number[]>();
  private roadSegs: Array<[number, number, number, number, number]> = [];
  private roadCells = new Map<string, number[]>();
  private wwSegs: Array<[number, number, number, number, number]> = [];
  private wwCells = new Map<string, number[]>();

  private indexSegments(
    lines: Array<[number[], number]>,
    segs: Array<[number, number, number, number, number]>,
    cells: Map<string, number[]>
  ) {
    const cell = this.cell;
    for (const [line, width] of lines) {
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const seg: [number, number, number, number, number] = [line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3], width / 2];
        const idx = segs.push(seg) - 1;
        const pad = width / 2 + 1;
        const x0 = Math.min(seg[0], seg[2]) - pad, x1 = Math.max(seg[0], seg[2]) + pad;
        const z0 = Math.min(seg[1], seg[3]) - pad, z1 = Math.max(seg[1], seg[3]) + pad;
        for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++)
          for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
            const k = cx + ',' + cz;
            let arr = cells.get(k);
            if (!arr) cells.set(k, (arr = []));
            arr.push(idx);
          }
      }
    }
  }

  /** On a road surface (incl. bridges over water)? */
  onRoad(x: number, z: number): boolean {
    const list = this.roadCells.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!list) return false;
    for (const i of list) {
      const [ax, az, bx, bz, hw] = this.roadSegs[i];
      if (distToSeg(x, z, ax, az, bx, bz) <= hw) return true;
    }
    return false;
  }

  inWater(x: number, z: number): boolean {
    for (const w of this.city.water) {
      if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      if (pointInRing(x, z, w.ring)) return true;
    }
    const list = this.wwCells.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (list) {
      for (const i of list) {
        const [ax, az, bx, bz, hw] = this.wwSegs[i];
        if (distToSeg(x, z, ax, az, bx, bz) <= hw) return true;
      }
    }
    return false;
  }

  constructor(private city: BuiltCity, private cell = 10) {
    this.indexSegments(city.roads.map(([l, w]) => [l, w] as [number[], number]), this.roadSegs, this.roadCells);
    this.indexSegments(city.waterways, this.wwSegs, this.wwCells);
    city.footprints.forEach((f, i) => {
      for (let cx = Math.floor(f.minX / cell); cx <= Math.floor(f.maxX / cell); cx++)
        for (let cz = Math.floor(f.minZ / cell); cz <= Math.floor(f.maxZ / cell); cz++) {
          const k = cx + ',' + cz;
          let arr = this.cells.get(k);
          if (!arr) this.cells.set(k, (arr = []));
          arr.push(i);
        }
    });
    for (const line of city.walls) {
      for (let i = 0; i < line.length / 2 - 1; i++) {
        const seg: [number, number, number, number] = [line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3]];
        const idx = this.wallSegs.push(seg) - 1;
        const x0 = Math.min(seg[0], seg[2]) - 3, x1 = Math.max(seg[0], seg[2]) + 3;
        const z0 = Math.min(seg[1], seg[3]) - 3, z1 = Math.max(seg[1], seg[3]) + 3;
        for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++)
          for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
            const k = cx + ',' + cz;
            let arr = this.wallCells.get(k);
            if (!arr) this.wallCells.set(k, (arr = []));
            arr.push(idx);
          }
      }
    }
  }

  blocked(x: number, z: number, radius: number): boolean {
    const k = Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell);
    const list = this.cells.get(k);
    if (list) {
      for (const i of list) {
        const f = this.city.footprints[i];
        if (x < f.minX - radius || x > f.maxX + radius || z < f.minZ - radius || z > f.maxZ + radius) continue;
        if (pointInRing(x, z, f.ring)) return true;
        for (const [ox, oz] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
          if (pointInRing(x + ox, z + oz, f.ring)) return true;
        }
      }
    }
    const wl = this.wallCells.get(k);
    if (wl) {
      for (const i of wl) {
        const [ax, az, bx, bz] = this.wallSegs[i];
        if (distToSeg(x, z, ax, az, bx, bz) < 1.8 + radius) return true;
      }
    }
    // water blocks, unless a road (bridge) crosses it here
    if (this.inWater(x, z) && !this.onRoad(x, z)) return true;
    return false;
  }
}

function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
