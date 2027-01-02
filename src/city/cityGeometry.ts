import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { macroVariation, makeSurface } from './realism';
import { photoMaterialParams, tileFor, type PhotoSet } from './photo';

/** Matches the compact format produced by worker/city.ts */
export interface CityData {
  v: number;
  name: string;
  center: { lat: number; lon: number };
  half: number;
  attribution: string;
  b: Array<[number[], number, number]>;
  r: Array<[number[], number, number]>;
  /** road names parallel to r ("Thai|English"), format v2+ */
  rn?: string[];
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
export function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type UV = [number, number];

export class MeshBuilder {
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
/** Is this city-wall way a closed outline (OSM maps thick walls as an area) rather than a centre line? */
export function isWallOutline(line: number[]): boolean {
  const n = line.length;
  return n >= 8 && Math.hypot(line[0] - line[n - 2], line[1] - line[n - 1]) < 0.5 && Math.abs(signedArea(line)) > 8;
}

/** Solid brick block for a wall outline: side faces (ground grime → clean) plus a flat walkway on top. */
function addWallPrism(mb: MeshBuilder, ringIn: number[], height: number, color: THREE.Color, top: THREE.Color) {
  const ring = ringIn.slice(0, -2);
  if (signedArea(ring) < 0) {
    const rev: number[] = [];
    for (let i = ring.length - 2; i >= 0; i -= 2) rev.push(ring[i], ring[i + 1]);
    ring.splice(0, ring.length, ...rev);
  }
  const n = ring.length / 2;
  let run = 0;
  const dark = color.clone().multiplyScalar(0.62);
  for (let i = 0; i < n; i++) {
    const x0 = ring[i * 2], z0 = ring[i * 2 + 1];
    const j = (i + 1) % n;
    const x1 = ring[j * 2], z1 = ring[j * 2 + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    const nrm = new THREE.Vector3((z1 - z0) / len, 0, -(x1 - x0) / len);
    const u0 = run / 2.4, u1 = (run + len) / 2.4, vh = height / 2.4;
    mb.quadGrad(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, 0, z1), new THREE.Vector3(x1, height, z1), new THREE.Vector3(x0, height, z0), nrm, dark, color, [[u0, 0], [u1, 0], [u1, vh], [u0, vh]]);
    run += len;
  }
  addFlatPolygon(mb, ring, height, top);
}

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
const DIRT = new THREE.Color().setRGB(0.5, 0.46, 0.4);
const STAIN = new THREE.Color().setRGB(0.8, 0.79, 0.76);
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
  /** roughly rectangular temple buildings, left out of the box mesh: built as Lanna viharns by temples.ts */
  temples: Array<{ cx: number; cz: number; dx: number; dz: number; L: number; W: number; idx: number }>;
}

export function buildCity(data: CityData, quality: 'high' | 'low', photo: PhotoSet | null = null): BuiltCity {
  const group = new THREE.Group();
  const footprints: BuiltCity['footprints'] = [];

  const high = quality === 'high';
  // Procedural textures are only generated when the photo-scanned set isn't available
  const grassS = photo ? null : makeSurface('grass');
  const asphaltS = photo ? null : makeSurface('asphalt');
  const brickS = photo ? null : makeSurface('brick');
  const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
  if (photo) {
    // UV units per mesh: ground/parks 6 m, roads 9 m, city wall 2.4 m, buildings 3 m
    tileFor(photo.grass, 6);
    tileFor(photo.asphalt, 9);
    tileFor(photo.brick, 2.4);
    tileFor(photo.plaster, 3);
    tileFor(photo.roof, 3);
  }
  const grassParams = (): THREE.MeshStandardMaterialParameters =>
    photo ? photoMaterialParams(photo.grass, 0.9) : { map: grassS!.map, normalMap: grassS!.normalMap, roughnessMap: grassS!.roughnessMap };

  // Ground (grass)
  const groundSize = data.half * 2 + 600;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize);
  const uvAttr = groundGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) uvAttr.setXY(i, uvAttr.getX(i) * (groundSize / 6), uvAttr.getY(i) * (groundSize / 6));
  const ground = new THREE.Mesh(
    groundGeo,
    macroVariation(photo
      ? new THREE.MeshStandardMaterial({ ...grassParams(), color: lin(0.5, 0.95, 0.5) }) // photo grass is straw-coloured: push it to a tropical green
      : new THREE.MeshStandardMaterial({ color: '#8c9c6c', ...grassParams(), normalScale: new THREE.Vector2(0.8, 0.8) }), 14, 0.15, 0.06)
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = high;
  group.add(ground);

  // Parks (greener grass on top of the ground)
  const greenMb = new MeshBuilder(6);
  const green = photo ? lin(0.42, 1.02, 0.42) : new THREE.Color('#7f9a5c');
  for (const ring of data.g) addFlatPolygon(greenMb, ring, 0.02, green);
  // damp, mossy strip along moat and pond edges (imperfection: water-side grass is darker)
  const moss = photo ? lin(0.26, 0.55, 0.26) : new THREE.Color('#5f7a45');
  for (const ring of data.w) addRibbon(greenMb, ring, 3.2, 0.015, moss, true);
  if (!greenMb.empty) {
    const gm = new THREE.Mesh(greenMb.build(), macroVariation(new THREE.MeshStandardMaterial({ vertexColors: true, ...grassParams() }), 10, 0.14, 0.05));
    gm.receiveShadow = high;
    group.add(gm);
  }

  // Roads (asphalt grain, matte; footways lighter) — vertex colour tints the shared asphalt texture
  const roadMb = new MeshBuilder(9);
  const roadColors = photo
    ? [lin(1, 1, 1), lin(1.12, 1.12, 1.1), lin(1.9, 1.72, 1.4), lin(1.25, 1.24, 1.2)]
    : [new THREE.Color('#5d5e60'), new THREE.Color('#6e6f71'), new THREE.Color('#d8c7a6'), new THREE.Color('#77787a')];
  const order = [2, 3, 1, 0];
  const rc = new THREE.Color();
  for (const kind of order) {
    const y = 0.06 + order.indexOf(kind) * 0.012;
    data.r.forEach(([line, width, k], ri) => {
      if (k !== kind) return;
      // every street was resurfaced at a different time: ±9 % tone variation
      rc.copy(roadColors[k]).multiplyScalar(0.91 + hash01(ri + 101) * 0.18);
      addRibbon(roadMb, line, width, y, rc, true);
    });
  }
  if (!roadMb.empty) {
    const rm = new THREE.Mesh(
      roadMb.build(),
      macroVariation(photo
        ? new THREE.MeshStandardMaterial({ vertexColors: true, ...photoMaterialParams(photo.asphalt, 0.6) })
        : new THREE.MeshStandardMaterial({ vertexColors: true, map: asphaltS!.map, normalMap: asphaltS!.normalMap, roughnessMap: asphaltS!.roughnessMap, normalScale: new THREE.Vector2(0.25, 0.25) }), 7, 0.09, 0.02)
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
  for (const line of data.cw) {
    if (isWallOutline(line)) addWallPrism(wallMb, line, 5.2, new THREE.Color('#ffffff'), new THREE.Color('#c9b9a8'));
    else addWall(wallMb, line, 3.6, 5.2, new THREE.Color('#ffffff'), new THREE.Color('#c9b9a8'));
  }
  if (!wallMb.empty) {
    const wallMesh = new THREE.Mesh(
      wallMb.build(),
      macroVariation(photo
        ? new THREE.MeshStandardMaterial({ vertexColors: true, ...photoMaterialParams(photo.brick, 1.2), color: lin(1.15, 1.1, 1.08) })
        : new THREE.MeshStandardMaterial({ vertexColors: true, map: brickS!.map, normalMap: brickS!.normalMap, roughnessMap: brickS!.roughnessMap, normalScale: new THREE.Vector2(1.3, 1.3) }), 4, 0.2, 0.06)
    );
    wallMesh.userData.camCollide = true;
    wallMesh.castShadow = high;
    wallMesh.receiveShadow = high;
    group.add(wallMesh);
  }

  // Buildings — one merged mesh with vertex colours
  const temples: BuiltCity['temples'] = [];
  const bmb = new MeshBuilder(3);
  const roofMb = new MeshBuilder(3);
  const plasterS = photo ? null : makeSurface('plaster');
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
    // temples: fit an oriented rectangle along the longest edge; if it fits well, build a real Lanna viharn instead
    if (kind === 2 && area > 50 && area < 2500) {
      let bl = 0, bdx = 1, bdz = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ex = ring[j * 2] - ring[i * 2], ez = ring[j * 2 + 1] - ring[i * 2 + 1];
        const el = Math.hypot(ex, ez);
        if (el > bl) { bl = el; bdx = ex / el; bdz = ez / el; }
      }
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let i = 0; i < n; i++) {
        const x = ring[i * 2], z = ring[i * 2 + 1];
        const a = x * bdx + z * bdz, b = -x * bdz + z * bdx;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
      }
      const L = a1 - a0, W = b1 - b0;
      // L- or T-shaped outlines too: shrink the rectangle until its corners and edge midpoints sit inside the real outline
      let fit = 0;
      if (area / (L * W) > 0.5 && Math.min(L, W) > 5) {
        const ac0 = (a0 + a1) / 2, bc0 = (b0 + b1) / 2;
        for (let f = 1; f >= 0.55 && !fit; f -= 0.05) {
          let inside = true;
          for (const [ka, kb] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const a = ac0 + ka * (L / 2) * f * 0.97, bb = bc0 + kb * (W / 2) * f * 0.97;
            if (!pointInRing(a * bdx - bb * bdz, a * bdz + bb * bdx, ring)) { inside = false; break; }
          }
          if (inside) fit = f;
        }
      }
      if (fit && Math.min(L, W) * fit > 5) {
        const ac = (a0 + a1) / 2, bc = (b0 + b1) / 2;
        const cx = ac * bdx - bc * bdz, cz = ac * bdz + bc * bdx;
        // length axis = the longer side
        const along = L >= W;
        temples.push({ cx, cz, dx: along ? bdx : -bdz, dz: along ? bdz : bdx, L: Math.max(L, W) * fit, W: Math.min(L, W) * fit, idx });
        let mnx = Infinity, mnz = Infinity, mxx = -Infinity, mxz = -Infinity;
        for (let i = 0; i < n; i++) { mnx = Math.min(mnx, ring[i * 2]); mxx = Math.max(mxx, ring[i * 2]); mnz = Math.min(mnz, ring[i * 2 + 1]); mxz = Math.max(mxz, ring[i * 2 + 1]); }
        footprints.push({ ring, minX: mnx, minZ: mnz, maxX: mxx, maxZ: mxz, h: 9 });
        return;
      }
    }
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
      // grime: splash-back dirt is brownish, not just darker
      const aoTop = Math.min(2.5, height);
      const dirt = wallColor.clone().multiply(DIRT);
      wallBand(bmb, x0, z0, x1, z1, 0, aoTop, nrm, dirt, wallColor, edgeRun, len);
      const streak = height - 0.9; // rain-water stains just under the roof edge
      if (streak > aoTop + 0.3) {
        wallBand(bmb, x0, z0, x1, z1, aoTop, streak, nrm, wallColor, wallColor.clone().multiplyScalar(1.04), edgeRun, len);
        wallBand(bmb, x0, z0, x1, z1, streak, height, nrm, wallColor.clone().multiplyScalar(1.04), wallColor.clone().multiply(STAIN), edgeRun, len);
      } else if (height > aoTop) {
        wallBand(bmb, x0, z0, x1, z1, aoTop, height, nrm, wallColor, wallColor.clone().multiplyScalar(1.04), edgeRun, len);
      }
      edgeRun += len;
    }
    addFlatPolygon(roofMb, ring, height, roofColor);
    footprints.push({ ring, minX, minZ, maxX, maxZ, h: height });
  });
  // photo plaster is mid-grey (≈0.26 linear): brighten so the cream/white palette reads correctly
  const bMat = macroVariation(photo
    ? new THREE.MeshStandardMaterial({ vertexColors: true, ...photoMaterialParams(photo.plaster, 0.8), color: lin(2.5, 2.5, 2.5) })
    : new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: plasterS!.map,
        normalMap: plasterS!.normalMap,
        roughnessMap: plasterS!.roughnessMap,
        normalScale: new THREE.Vector2(0.6, 0.6),
        metalness: 0,
      }), 5, 0.1, 0.03);
  const roofMat = photo
    ? macroVariation(new THREE.MeshStandardMaterial({ vertexColors: true, ...photoMaterialParams(photo.roof, 0.9), color: lin(2.1, 2.1, 2.1) }), 6, 0.2, 0.05)
    : bMat;
  for (const [mb, mat] of [[bmb, bMat], [roofMb, roofMat]] as const) {
    if (mb.empty) continue;
    const mesh = new THREE.Mesh(mb.build(), mat);
    mesh.castShadow = high;
    mesh.receiveShadow = high;
    mesh.userData.camCollide = true; // the camera stops at buildings (BVH raycast)
    group.add(mesh);
  }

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
    temples,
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

  /** roads cars drive on (not footways): for keeping street furniture off the carriageway */
  private carSegs: Array<[number, number, number, number, number]> = [];
  private carCells = new Map<string, number[]>();
  /**
   * How far a point is inside the carriageway, in metres (positive = on the road, negative = that far outside
   * the kerb line). Only looks ~2.5 m beyond the kerb; further away returns -Infinity.
   */
  intoRoad(x: number, z: number): number {
    const list = this.carCells.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!list) return -Infinity;
    let best = -Infinity;
    for (const i of list) {
      const [ax, az, bx, bz, hw] = this.carSegs[i];
      const d = hw - distToSeg(x, z, ax, az, bx, bz);
      if (d > best) best = d;
    }
    return best;
  }
  /** at least `r` metres outside every carriageway */
  offRoad(x: number, z: number, r = 0.25): boolean { return this.intoRoad(x, z) < -r; }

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
    // pad the car-road cells wider so intoRoad() can see 2.5 m past the kerb
    this.indexSegments(city.roads.filter(([, , k]) => k !== 2).map(([l, w]) => [l, w + 3] as [number[], number]), this.carSegs, this.carCells);
    for (const sg of this.carSegs) sg[4] -= 1.5;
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
      if (isWallOutline(line)) {
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < line.length; i += 2) {
          minX = Math.min(minX, line[i]); maxX = Math.max(maxX, line[i]);
          minZ = Math.min(minZ, line[i + 1]); maxZ = Math.max(maxZ, line[i + 1]);
        }
        this.wallPolys.push({ ring: line, minX, minZ, maxX, maxZ });
        continue;
      }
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

  private trees = new Map<string, Array<[number, number]>>();
  private wallPolys: Array<{ ring: number[]; minX: number; minZ: number; maxX: number; maxZ: number }> = [];

  /** Tree trunks are solid too. */
  addTrees(points: Array<[number, number, number]>) {
    for (const [x, z] of points) {
      const k = Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell);
      let arr = this.trees.get(k);
      if (!arr) this.trees.set(k, (arr = []));
      arr.push([x, z]);
    }
  }

  private nearTree(x: number, z: number, r: number): boolean {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++) {
        const arr = this.trees.get(i + ',' + j);
        if (arr) for (const [tx, tz] of arr) if (Math.hypot(tx - x, tz - z) < r) return true;
      }
    return false;
  }

  /** Solid architecture only (buildings, walls) — what the camera must not pass through. */
  solid(x: number, z: number): boolean {
    const k = Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell);
    for (const i of this.cells.get(k) || []) {
      const f = this.city.footprints[i];
      if (x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ && pointInRing(x, z, f.ring)) return true;
    }
    for (const i of this.wallCells.get(k) || []) {
      const [ax, az, bx, bz] = this.wallSegs[i];
      if (distToSeg(x, z, ax, az, bx, bz) < 1.8) return true;
    }
    for (const w of this.wallPolys) if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ && pointInRing(x, z, w.ring)) return true;
    return false;
  }

  blocked(x: number, z: number, radius: number): boolean {
    if (this.trees.size && this.nearTree(x, z, 0.45 + radius)) return true;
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
    for (const w of this.wallPolys) {
      if (x < w.minX - radius || x > w.maxX + radius || z < w.minZ - radius || z > w.maxZ + radius) continue;
      if (pointInRing(x, z, w.ring)) return true;
      for (const [ox, oz] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) if (pointInRing(x + ox, z + oz, w.ring)) return true;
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

/**
 * Where trees go: rows along the moat banks (as around Chiang Mai's old city), scattered in parks,
 * and a few in open ground — never on roads, in water, inside buildings or too close to each other.
 * Returns [x, z, size 0..1].
 */
export function treeSpots(data: CityData, grid: CollisionGrid, avoid: Array<[number, number, number]> = []): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const taken = new Map<string, Array<[number, number]>>();
  const C = 4;
  const clear = (x: number, z: number, d: number) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let i = cx - 2; i <= cx + 2; i++)
      for (let j = cz - 2; j <= cz + 2; j++) for (const [a, b] of taken.get(i + ',' + j) || []) if (Math.hypot(a - x, b - z) < d) return false;
    return true;
  };
  const ok = (x: number, z: number, d: number) => {
    if (Math.abs(x) > data.half - 4 || Math.abs(z) > data.half - 4) return false;
    if (grid.blocked(x, z, 2.2) || grid.onRoad(x, z) || grid.onRoad(x + 2.5, z) || grid.onRoad(x - 2.5, z) || grid.onRoad(x, z + 2.5) || grid.onRoad(x, z - 2.5)) return false;
    for (const [ax, az, r] of avoid) if (Math.hypot(ax - x, az - z) < r) return false;
    return clear(x, z, d);
  };
  const add = (x: number, z: number, size: number) => {
    out.push([x, z, size]);
    const k = Math.floor(x / C) + ',' + Math.floor(z / C);
    let arr = taken.get(k);
    if (!arr) taken.set(k, (arr = []));
    arr.push([x, z]);
  };
  // 1) moat banks: walk each water ring, step 9 m, try 4.5 m out on either side
  data.w.forEach((ring, wi) => {
    for (let i = 0; i < ring.length - 2; i += 2) {
      const ax = ring[i], az = ring[i + 1], bx = ring[i + 2], bz = ring[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let t = 4; t < len; t += 9) {
        const px = ax + ((bx - ax) * t) / len, pz = az + ((bz - az) * t) / len;
        for (const side of [1, -1]) {
          const x = px + nx * 4.5 * side, z = pz + nz * 4.5 * side;
          if (ok(x, z, 7)) add(x, z, 0.55 + hash01(i * 7 + wi + t) * 0.45);
        }
      }
    }
  });
  // 2) parks and 3) open ground, on a jittered grid
  const inPark = (x: number, z: number) => data.g.some((r) => pointInRing(x, z, r));
  for (let x = -data.half; x < data.half; x += 7)
    for (let z = -data.half; z < data.half; z += 7) {
      const h = hash01(Math.floor(x * 13.1 + z * 7.7));
      const jx = x + (hash01(Math.floor(x * 3 + z * 11)) - 0.5) * 5;
      const jz = z + (hash01(Math.floor(x * 17 + z * 5)) - 0.5) * 5;
      const park = inPark(jx, jz);
      if (!park && h > 0.22) continue; // open ground: ~1 in 5 free spots
      if (ok(jx, jz, park ? 6 : 8)) add(jx, jz, 0.3 + hash01(Math.floor(jx * 31 + jz)) * 0.7);
    }
  return out.slice(0, 900);
}

/**
 * OpenStreetMap sometimes runs a road centre line straight through a building footprint (service lanes and
 * alleys that pass under an arcade, or slightly misaligned traces). Drawn as asphalt, that looks like the
 * building stands in the road, and cars/people would route through it. Cut out the parts of every road whose
 * centre line lies inside a building; the outside pieces keep the road's width, kind and name (extra pieces
 * are appended, so road indices and `rn` stay aligned). Returns how many metres were removed.
 */
/** point-in-any-building test over a 20 m bucket grid of footprint bounding boxes */
export function buildingTest(data: CityData) {
  const CELL = 20;
  const cells = new Map<string, number[]>();
  const boxes = data.b.map(([ring]) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]); }
    return [x0, z0, x1, z1];
  });
  boxes.forEach(([x0, z0, x1, z1], bi) => {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = cx + ',' + cz; const l = cells.get(k); if (l) l.push(bi); else cells.set(k, [bi]);
      }
  });
  const inRing = (x: number, z: number, r: number[]) => {
    let c = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  return (x: number, z: number) => {
    const l = cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!l) return false;
    for (const bi of l) { const b = boxes[bi]; if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inRing(x, z, data.b[bi][0])) return true; }
    return false;
  };
}

/** metres of road surface (both edges, sampled every metre) lying inside buildings: for audits and tests */
export function roadBuildingOverlap(data: CityData): number {
  const inside = buildingTest(data);
  let m = 0;
  for (const [line, w] of data.r) {
    for (let i = 0; i < line.length - 2; i += 2) {
      const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
      const L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, hw = w / 2 - 0.15;
      for (let t = 0.5; t < L; t += 1) {
        const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L;
        if (inside(x + nx * hw, z + nz * hw)) m += 0.5;
        if (inside(x - nx * hw, z - nz * hw)) m += 0.5;
      }
    }
  }
  return m;
}

/**
 * Roads whose EDGE runs under a building (the centre line is clear but the carriageway is wider than the gap
 * OSM leaves, or the trace is a metre off): measure the clear distance to buildings on both sides every 1.5 m,
 * slide the centre line toward the free side just enough (never more than the half width, smoothed so the road
 * bends gently), and where the gap between buildings is narrower than the road, narrow that stretch to the gap.
 * Narrowed stretches become their own road pieces (appended, same kind and name). Returns metres changed.
 */
export function fitRoadsBetweenBuildings(data: CityData): { shifted: number; narrowed: number } {
  const inside = buildingTest(data);
  const STEP = 1.5, MARGIN = 0.25, RAY = 0.25;
  let shifted = 0, narrowed = 0;
  const extra: Array<{ r: [number[], number, number]; n: string | undefined }> = [];
  data.r.forEach((road, ri) => {
    const [line, w, k] = road;
    const hw = w / 2;
    // resample, remembering each sample's normal (vertices take the average of both segments)
    const P: number[] = [], N: number[] = [];
    const segN = (i: number) => { const dx = line[i + 2] - line[i], dz = line[i + 3] - line[i + 1]; const L = Math.hypot(dx, dz) || 1; return [-dz / L, dx / L]; };
    const nSeg = line.length / 2 - 1;
    for (let si = 0; si < nSeg; si++) {
      const i = si * 2;
      const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / STEP));
      const [nx, nz] = segN(i);
      for (let s = si === 0 ? 0 : 1; s <= n; s++) {
        P.push(ax + (bx - ax) * s / n, az + (bz - az) * s / n);
        if (s === n && si < nSeg - 1) { const [mx, mz] = segN(i + 2); const l = Math.hypot(nx + mx, nz + mz) || 1; N.push((nx + mx) / l, (nz + mz) / l); }
        else N.push(nx, nz);
      }
    }
    const m = P.length / 2;
    if (m < 2) return;
    const reach = hw + MARGIN + 0.5;
    const clear = (x: number, z: number, dx: number, dz: number) => { for (let d = 0; d <= reach; d += RAY) if (inside(x + dx * d, z + dz * d)) return d; return Infinity; };
    const off = new Float32Array(m), wid = new Float32Array(m).fill(w);
    let any = false;
    for (let j = 0; j < m; j++) {
      const x = P[j * 2], z = P[j * 2 + 1], nx = N[j * 2], nz = N[j * 2 + 1];
      if (inside(x, z)) continue; // handled by clipRoadsThroughBuildings
      const cl = clear(x, z, nx, nz), cr = clear(x, z, -nx, -nz);
      const need = hw + MARGIN;
      if (cl >= need && cr >= need) continue;
      any = true;
      // allowed offsets o (toward +n): need - cr <= o <= cl - need
      const lo = need - cr, hi = cl - need;
      if (lo <= hi) off[j] = lo > 0 ? lo : hi < 0 ? hi : 0;
      else { off[j] = (cl - cr) / 2; wid[j] = Math.max(2, Math.min(w, cl + cr - 2 * MARGIN)); }
      off[j] = Math.max(-hw, Math.min(hw, off[j]));
    }
    if (!any) return;
    // smooth the offsets (a road doesn't jog sideways) but keep the full push where it is needed
    // envelope: every sample keeps the full push it needs, tapering linearly to zero over ~12 m either side
    // (a real street bends gently, it does not jog around each building)
    const TAPER = 8;
    const env = new Float32Array(m);
    for (let j = 0; j < m; j++) {
      let pos = 0, neg = 0;
      for (let q = Math.max(0, j - TAPER); q <= Math.min(m - 1, j + TAPER); q++) {
        const v = off[q] * (1 - Math.abs(q - j) / (TAPER + 1));
        if (v > pos) pos = v; else if (v < neg) neg = v;
      }
      // a sample that needs a push gets exactly that push; in between, the bigger of the tapered neighbours
      env[j] = off[j] !== 0 ? off[j] : pos >= -neg ? pos : neg;
    }
    // then two passes of a 5-tap average to round off the corners of the taper
    let sm = env;
    for (let pass = 0; pass < 2; pass++) {
      const nx2 = new Float32Array(m);
      for (let j = 0; j < m; j++) { let a = 0, c = 0; for (let q = Math.max(0, j - 2); q <= Math.min(m - 1, j + 2); q++) { a += sm[q]; c++; } nx2[j] = a / c; }
      sm = nx2;
    }
    // the averaging must not take back a push a sample really needs (same direction, at least as far)
    for (let j = 0; j < m; j++) if (off[j] !== 0 && Math.sign(off[j]) === Math.sign(sm[j] || off[j]) && Math.abs(off[j]) > Math.abs(sm[j])) sm[j] = off[j];
    const Q: number[] = [];
    for (let j = 0; j < m; j++) {
      Q.push(P[j * 2] + N[j * 2] * sm[j], P[j * 2 + 1] + N[j * 2 + 1] * sm[j]);
      if (Math.abs(sm[j]) > 0.05) shifted += STEP;
    }
    // width runs: split where the width has to change (0.5 m steps)
    const qw = Array.from(wid, (v) => Math.min(w, Math.floor(v * 2) / 2));
    const runs: Array<{ a: number; b: number; w: number }> = [];
    let a = 0;
    for (let j = 1; j <= m; j++) if (j === m || qw[j] !== qw[a]) { runs.push({ a, b: j - 1, w: qw[a] }); a = j; }
    // a narrow run shorter than 3 samples is merged into its neighbours' narrower width (no flicker)
    const simplify = (pts: number[]) => {
      // drop samples that lie on the straight line between their neighbours (keeps the polyline light)
      const out = [pts[0], pts[1]];
      for (let j = 1; j < pts.length / 2 - 1; j++) {
        const px = out[out.length - 2], pz = out[out.length - 1], x = pts[j * 2], z = pts[j * 2 + 1], qx = pts[j * 2 + 2], qz = pts[j * 2 + 3];
        const L = Math.hypot(qx - px, qz - pz) || 1;
        const dev = Math.abs((qx - px) * (pz - z) - (px - x) * (qz - pz)) / L;
        if (dev > 0.04) out.push(x, z);
      }
      out.push(pts[pts.length - 2], pts[pts.length - 1]);
      return out;
    };
    const piece = (r: { a: number; b: number }) => simplify(Q.slice(r.a * 2, Math.min(m, r.b + 2) * 2));
    if (runs.length === 1) { road[0] = simplify(Q); return; }
    for (const r of runs) if (r.w < w) narrowed += (r.b - r.a + 1) * STEP;
    road[0] = piece(runs[0]); road[1] = runs[0].w;
    for (const r of runs.slice(1)) { const p = piece(r); if (p.length >= 4) extra.push({ r: [p, r.w, k], n: data.rn?.[ri] }); }
  });
  for (const e of extra) { data.r.push(e.r); if (data.rn) data.rn.push(e.n ?? ''); }
  return { shifted: Math.round(shifted), narrowed: Math.round(narrowed) };
}

export function clipRoadsThroughBuildings(data: CityData): number {
  const CELL = 20;
  const cells = new Map<string, number[]>();
  const boxes = data.b.map(([ring]) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]); }
    return [x0, z0, x1, z1];
  });
  boxes.forEach(([x0, z0, x1, z1], bi) => {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = cx + ',' + cz; const l = cells.get(k); if (l) l.push(bi); else cells.set(k, [bi]);
      }
  });
  const inRing = (x: number, z: number, r: number[]) => {
    let c = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const inside = (x: number, z: number) => {
    const l = cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!l) return false;
    for (const bi of l) { const b = boxes[bi]; if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inRing(x, z, data.b[bi][0])) return true; }
    return false;
  };
  let removed = 0;
  const extra: Array<{ r: [number[], number, number]; n: string | undefined }> = [];
  const keep: boolean[] = [];
  data.r.forEach((road, ri) => {
    const [line, w, k] = road;
    const pieces: number[][] = [];
    let cur: number[] = [];
    let cut = 0;
    for (let i = 0; i < line.length - 2; i += 2) {
      const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / 0.5));
      for (let s = i === 0 ? 0 : 1; s <= n; s++) {
        const t = s / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (inside(x, z)) { cut += L / n; if (cur.length >= 4) pieces.push(cur); cur = []; continue; }
        // keep original vertices and the points where the line leaves/enters a building
        if (s === n || cur.length === 0 || s === 0) cur.push(x, z);
        else if (inside(ax + (bx - ax) * ((s + 1) / n), az + (bz - az) * ((s + 1) / n))) cur.push(x, z);
      }
    }
    if (cur.length >= 4) pieces.push(cur);
    if (cut < 1) { keep.push(true); return; }
    removed += cut;
    const len = (p: number[]) => { let d = 0; for (let i = 0; i < p.length - 2; i += 2) d += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return d; };
    const good = pieces.filter((p) => len(p) >= 1.5);
    if (!good.length) { keep.push(false); return; }
    road[0] = good[0];
    keep.push(true);
    for (const p of good.slice(1)) extra.push({ r: [p, w, k], n: data.rn?.[ri] });
  });
  if (removed > 0) {
    const rn = data.rn;
    data.r = data.r.filter((_, i) => keep[i]);
    if (rn) data.rn = rn.filter((_, i) => keep[i]);
    for (const e of extra) { data.r.push(e.r); if (data.rn) data.rn.push(e.n ?? ''); }
  }
  return removed;
}
