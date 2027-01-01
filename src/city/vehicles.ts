import * as THREE from 'three';
import { contactShadow } from './realism';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData, CollisionGrid } from './cityGeometry';

/*
 * Traffic for the old city — Thailand drives on the LEFT.
 *  - rot daeng (red songthaew): the pickup-truck shared taxi of Chiang Mai, roofed bed with benches
 *  - tuk-tuk: three-wheeler with a canopy, bright colours
 *  - scooters with helmeted riders, and ordinary cars
 * Models are procedural (rounded boxes with car-paint, glass, chrome, lights), wheels spin and the
 * front wheels steer. Lanes are built from the real OpenStreetMap roads (two lanes per street,
 * offset to the left of each direction), vehicles pick a new road at each junction, keep their
 * distance from the one ahead, brake for the cat and for people crossing, and honk if the cat
 * just sits in the road. At night headlights and tail-lights glow and throw light on the road.
 * Like the crowd, traffic follows the player.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export type Kind = 'songthaew' | 'tuktuk' | 'scooter' | 'car';

// shared materials
const mats = (() => {
  const paint = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#1c2630', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.82, clearcoat: 1 });
  const tyre = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.9 });
  const rim = new THREE.MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.3, metalness: 0.8 });
  const head = new THREE.MeshStandardMaterial({ color: '#f4f4ee', emissive: '#fff2d2', emissiveIntensity: 0.2, roughness: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ color: '#8a1010', emissive: '#ff0804', emissiveIntensity: 0.15, roughness: 0.3 });
  for (const m of [paint, matte, glass, tyre, rim, head, tail]) m.userData.noWet = true;
  return { paint, matte, glass, tyre, rim, head, tail };
})();

function coloured(g: THREE.BufferGeometry, c: THREE.Color | string): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const col = new THREE.Color(c);
  const n = ng.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (ng.attributes.uv) ng.deleteAttribute('uv');
  return ng;
}
const rbox = (w: number, h: number, d: number, r: number, at: THREE.Vector3) => new RoundedBoxGeometry(w, h, d, 3, r).translate(at.x, at.y, at.z);
const box = (w: number, h: number, d: number, at: THREE.Vector3) => new THREE.BoxGeometry(w, h, d).translate(at.x, at.y, at.z);
/** tilted pane: rotate about its own centre, then move into place */
const pane = (w: number, h: number, d: number, r: number, tilt: number, at: THREE.Vector3) => new RoundedBoxGeometry(w, h, d, 2, r).rotateX(tilt).translate(at.x, at.y, at.z);

interface Model {
  group: THREE.Group;
  wheels: Array<{ m: THREE.Object3D; front: boolean; r: number }>;
  length: number; width: number;
  lights: THREE.Mesh[]; // headlight glow cones
  tailMat: THREE.MeshStandardMaterial; // own copy: brake lights
  indL: THREE.MeshStandardMaterial; indR: THREE.MeshStandardMaterial; // turn signals (left = local +x)
}

function addWheel(group: THREE.Group, model: Model, x: number, z: number, r: number, w: number, front: boolean) {
  const pivot = new THREE.Group();
  pivot.position.set(x, r, z);
  const spin = new THREE.Group();
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2), mats.tyre);
  const rm = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, w + 0.01, 12).rotateZ(Math.PI / 2), mats.rim);
  spin.add(t, rm);
  pivot.add(spin);
  t.castShadow = true;
  group.add(pivot);
  model.wheels.push({ m: spin, front, r });
  if (front) spin.userData.pivot = pivot;
}

function glow(model: Model, at: THREE.Vector3) {
  // soft cone of headlight falling on the road ahead (additive, night only)
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 10, 2, 32, 40, 90);
  gr.addColorStop(0, 'rgba(255,240,200,0.9)'); gr.addColorStop(1, 'rgba(255,230,180,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(32, 0); g.lineTo(64, 128); g.lineTo(0, 128); g.fill();
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 11).rotateX(-Math.PI / 2).translate(0, 0, 5.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(at);
  m.renderOrder = 2;
  model.group.add(m);
  model.lights.push(m);
}

export function buildModel(kind: Kind, seed: number, rider = true): Model {
  const group = new THREE.Group();
  const tailMat = mats.tail.clone();
  const indMat = () => new THREE.MeshStandardMaterial({ color: '#c98a1a', emissive: '#ffa21a', emissiveIntensity: 0, roughness: 0.3 });
  const model: Model = { group, wheels: [], length: 4.5, width: 1.8, lights: [], tailMat, indL: indMat(), indR: indMat() };
  const r = (k: number) => { const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
  const body: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const glassG: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [], tails: THREE.BufferGeometry[] = [];

  if (kind === 'songthaew') {
    model.length = 5.0; model.width = 1.8;
    const red = ['#c1211b', '#b01d18', '#cf2a20'][Math.floor(r(1) * 3)];
    body.push(coloured(rbox(1.78, 0.9, 1.9, 0.12, V(0, 0.95, 1.45)), red)); // bonnet + lower cab
    body.push(coloured(rbox(1.7, 0.75, 1.2, 0.12, V(0, 1.7, 0.85)), red)); // cab
    glassG.push(pane(1.5, 0.5, 0.05, 0.02, -0.25, V(0, 1.75, 1.45))); // windscreen
    glassG.push(box(0.04, 0.42, 0.95, V(0.86, 1.78, 0.82)), box(0.04, 0.42, 0.95, V(-0.86, 1.78, 0.82)));
    body.push(coloured(rbox(1.82, 0.6, 3.0, 0.08, V(0, 0.88, -0.95)), red)); // bed
    // roof over the bed + pillars + benches (open sides and back so passengers hop on)
    body.push(coloured(rbox(1.86, 0.12, 3.15, 0.05, V(0, 2.25, -0.95)), red));
    body.push(coloured(box(1.86, 0.18, 3.1, V(0, 2.12, -0.95)), '#f2f2ee')); // white roof band
    for (const x of [0.86, -0.86]) for (const z of [0.5, -0.95, -2.4]) trim.push(coloured(box(0.06, 1.1, 0.06, V(x, 1.65, z)), '#d8d8d8'));
    for (const x of [0.62, -0.62]) trim.push(coloured(box(0.38, 0.08, 2.7, V(x, 1.35, -0.95)), '#6a4a32'));
    trim.push(coloured(box(1.2, 0.35, 0.08, V(0, 1.3, -2.45)), red)); // tailgate step
    trim.push(coloured(box(1.7, 0.18, 0.12, V(0, 0.6, 2.42)), '#cfd3d6')); // bumper
    trim.push(coloured(box(1.2, 0.3, 0.06, V(0, 1.05, 2.41)), '#2a2a2a')); // grille
    heads.push(box(0.3, 0.16, 0.06, V(0.62, 1.12, 2.4)), box(0.3, 0.16, 0.06, V(-0.62, 1.12, 2.4)));
    tails.push(box(0.16, 0.3, 0.06, V(0.82, 0.95, -2.47)), box(0.16, 0.3, 0.06, V(-0.82, 0.95, -2.47)));
    for (const [x, z, f] of [[0.82, 1.6, true], [-0.82, 1.6, true], [0.82, -1.6, false], [-0.82, -1.6, false]] as const) addWheel(group, model, x, z, 0.36, 0.26, f);
  } else if (kind === 'tuktuk') {
    model.length = 2.8; model.width = 1.35;
    const col = ['#1e6fb8', '#2f8f4f', '#e2b93b', '#c1211b', '#7a3f9a'][Math.floor(r(2) * 5)];
    body.push(coloured(rbox(0.7, 0.55, 0.8, 0.15, V(0, 0.65, 1.0)), col)); // nose
    body.push(coloured(rbox(1.3, 0.5, 1.6, 0.1, V(0, 0.55, -0.35)), col)); // passenger tub
    trim.push(coloured(rbox(1.0, 0.18, 0.5, 0.08, V(0, 0.95, -0.65)), '#3a2a22')); // bench
    trim.push(coloured(rbox(0.45, 0.12, 0.35, 0.05, V(0, 1.0, 0.55)), '#1d1d1f')); // driver seat
    body.push(coloured(rbox(1.42, 0.08, 2.5, 0.04, V(0, 1.88, -0.1)), col)); // canopy roof
    body.push(coloured(box(1.44, 0.2, 2.5, V(0, 1.78, -0.1)), '#f0d24a')); // fringe band
    for (const x of [0.66, -0.66]) for (const z of [1.05, -1.25]) trim.push(coloured(box(0.05, 1.1, 0.05, V(x, 1.3, z)), '#c9c9c9'));
    glassG.push(pane(1.0, 0.45, 0.04, 0.015, -0.15, V(0, 1.45, 1.1)));
    trim.push(coloured(box(0.6, 0.05, 0.05, V(0, 1.15, 1.05)), '#1d1d1f')); // handlebar
    heads.push(box(0.2, 0.2, 0.05, V(0, 0.82, 1.42)));
    tails.push(box(0.14, 0.12, 0.05, V(0.55, 0.62, -1.17)), box(0.14, 0.12, 0.05, V(-0.55, 0.62, -1.17)));
    addWheel(group, model, 0, 1.05, 0.25, 0.14, true);
    addWheel(group, model, 0.62, -0.75, 0.27, 0.16, false);
    addWheel(group, model, -0.62, -0.75, 0.27, 0.16, false);
  } else if (kind === 'scooter') {
    model.length = 1.9; model.width = 0.7;
    const col = ['#f2f2ee', '#1d1f24', '#b3302b', '#2a3d66', '#e2b93b', '#8a8e95'][Math.floor(r(3) * 6)];
    body.push(coloured(rbox(0.36, 0.5, 0.75, 0.12, V(0, 0.55, -0.25)), col)); // rear body
    body.push(coloured(rbox(0.32, 0.15, 0.7, 0.06, V(0, 0.78, -0.3)), '#2a2a2a')); // seat
    body.push(coloured(rbox(0.34, 0.1, 0.55, 0.04, V(0, 0.3, 0.2)), '#2a2a2a')); // floorboard
    body.push(coloured(pane(0.4, 0.75, 0.2, 0.08, -0.25, V(0, 0.65, 0.55)), col)); // leg shield
    trim.push(coloured(box(0.62, 0.04, 0.05, V(0, 1.08, 0.58)), '#2a2a2a'));
    heads.push(box(0.16, 0.1, 0.05, V(0, 0.98, 0.66)));
    tails.push(box(0.12, 0.06, 0.04, V(0, 0.68, -0.64)));
    // rider: helmet, torso, arms to the handlebar, legs on the floorboard
    if (rider) {
    const shirt = ['#f2f2ee', '#2a3d66', '#1d1f24', '#3d7a52', '#b3302b', '#e58a2a'][Math.floor(r(4) * 6)];
    const skin = ['#d9a882', '#c99770', '#e6bf9c'][Math.floor(r(5) * 3)];
    trim.push(coloured(pane(0.36, 0.55, 0.24, 0.1, 0.15, V(0, 1.22, -0.2)), shirt));
    trim.push(coloured(new THREE.SphereGeometry(0.15, 14, 10).translate(0, 1.66, -0.12), ['#f2f2ee', '#1d1f24', '#c1211b', '#e2b93b'][Math.floor(r(6) * 4)]));
    glassG.push(new THREE.SphereGeometry(0.14, 12, 8, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.3).rotateX(-Math.PI / 2).translate(0, 1.64, -0.08));
    for (const s of [1, -1]) {
      trim.push(coloured(new THREE.CylinderGeometry(0.045, 0.04, 0.55, 8).rotateX(-1.0).translate(s * 0.2, 1.22, 0.22), shirt));
      trim.push(coloured(new THREE.CylinderGeometry(0.06, 0.05, 0.5, 8).rotateX(1.35).translate(s * 0.15, 0.84, 0.0), '#2a3040'));
      trim.push(coloured(new THREE.CylinderGeometry(0.05, 0.045, 0.45, 8).translate(s * 0.15, 0.55, 0.22), skin));
    }
    }
    addWheel(group, model, 0, 0.62, 0.24, 0.1, true);
    addWheel(group, model, 0, -0.62, 0.24, 0.1, false);
  } else {
    model.length = 4.5; model.width = 1.78;
    const col = ['#f2f2ee', '#1d1f24', '#8a8e95', '#a9adb3', '#6b1f1f', '#1f3a5a', '#c9c2b2'][Math.floor(r(7) * 7)];
    body.push(coloured(rbox(1.78, 0.72, 4.45, 0.2, V(0, 0.68, 0)), col));
    body.push(coloured(rbox(1.56, 0.58, 2.3, 0.22, V(0, 1.24, -0.25)), col));
    glassG.push(pane(1.4, 0.5, 0.05, 0.02, -0.75, V(0, 1.24, 0.95)));
    glassG.push(pane(1.36, 0.46, 0.05, 0.02, 0.75, V(0, 1.23, -1.45)));
    glassG.push(box(0.04, 0.4, 1.9, V(0.79, 1.27, -0.25)), box(0.04, 0.4, 1.9, V(-0.79, 1.27, -0.25)));
    trim.push(coloured(box(1.72, 0.16, 0.1, V(0, 0.42, 2.24)), '#2a2a2a'), coloured(box(1.72, 0.16, 0.1, V(0, 0.42, -2.24)), '#2a2a2a'));
    heads.push(box(0.38, 0.12, 0.06, V(0.6, 0.78, 2.22)), box(0.38, 0.12, 0.06, V(-0.6, 0.78, 2.22)));
    tails.push(box(0.36, 0.14, 0.06, V(0.62, 0.85, -2.23)), box(0.36, 0.14, 0.06, V(-0.62, 0.85, -2.23)));
    for (const [x, z, f] of [[0.8, 1.35, true], [-0.8, 1.35, true], [0.8, -1.35, false], [-0.8, -1.35, false]] as const) addWheel(group, model, x, z, 0.33, 0.22, f);
  }
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, shadow = true) => {
    if (!geos.length) return;
    const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { if (x.attributes.uv) x.deleteAttribute('uv'); return x; }));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
  };
  add(body, mats.paint);
  add(trim, mats.matte);
  add(glassG.map((g) => { const ng = g.index ? g.toNonIndexed() : g; if (ng.attributes.uv) ng.deleteAttribute('uv'); return ng; }), mats.glass, false);
  add(heads, mats.head, false);
  add(tails, tailMat, false);
  // turn signals on the four corners (scooters: two at the handlebar, two at the tail)
  const iy = kind === 'songthaew' ? 1.05 : kind === 'tuktuk' ? 0.7 : kind === 'scooter' ? 0.9 : 0.8;
  const ix = kind === 'scooter' ? 0.2 : model.width / 2 - 0.08;
  for (const [side, mat] of [[1, model.indL], [-1, model.indR]] as const) {
    const geos = [box(0.1, 0.07, 0.05, V(side * ix, iy, model.length / 2 - 0.02)), box(0.1, 0.07, 0.05, V(side * ix, iy - 0.05, -model.length / 2 + 0.02))];
    const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
    group.add(new THREE.Mesh(g, mat));
  }
  glow(model, V(0, 0.05, model.length / 2));
  // soft contact shadow under the body and tyres
  group.add(contactShadow(model.width * 1.25, model.length * 1.12, 0.02));
  return model;
}

// ---------------------------------------------------------------------------
// Lanes
// ---------------------------------------------------------------------------
interface Lane { x: Float32Array; z: Float32Array; len: Float32Array; total: number; width: number; cut?: boolean }

function buildLanes(data: CityData, grid: CollisionGrid, centre: THREE.Vector2, closed?: (x: number, z: number) => boolean): Lane[] {
  const lanes: Lane[] = [];
  for (const [line, width, kind] of data.r) {
    if (kind === 2) continue; // footways: no cars
    // densify and keep the part near the play area
    const pts: number[] = [];
    for (let i = 0; i < line.length - 2; i += 2) {
      const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let k = 0; k < n; k++) pts.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
    }
    pts.push(line[line.length - 2], line[line.length - 1]);
    if (pts.length < 4) continue;
    const near = pts.some((_, i) => i % 2 === 0 && Math.hypot(pts[i] - centre.x, pts[i + 1] - centre.y) < 260);
    if (!near) continue;
    const off = width >= 6 ? width / 4 : 1.0;
    for (const dir of [1, -1]) {
      const src: number[] = [];
      if (dir > 0) src.push(...pts);
      else for (let i = pts.length - 2; i >= 0; i -= 2) src.push(pts[i], pts[i + 1]);
      // left of travel: (dz, -dx) with +x east, +z south
      const xs: number[] = [], zs: number[] = [];
      const n = src.length / 2;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        const dx = src[b * 2] - src[a * 2], dz = src[b * 2 + 1] - src[a * 2 + 1];
        const l = Math.hypot(dx, dz) || 1;
        xs.push(src[i * 2] + (dz / l) * off);
        zs.push(src[i * 2 + 1] - (dx / l) * off);
      }
      // a closed street (Sunday walking street) cuts lanes into the open parts
      const runs: Array<[number, number]> = [];
      let r0 = -1;
      for (let i = 0; i <= n; i++) {
        const open = i < n && !(closed && closed(xs[i], zs[i]));
        if (open && r0 < 0) r0 = i;
        if (!open && r0 >= 0) { runs.push([r0, i]); r0 = -1; }
      }
      for (const [r0a, r1a] of runs) {
        // stop short of the barrier
        const a0 = r0a > 0 ? r0a + 2 : r0a, a1 = r1a < n ? r1a - 2 : r1a;
        const rx = xs.slice(a0, a1), rz = zs.slice(a0, a1);
        const m = rx.length;
        if (m < 2) continue;
        const len = new Float32Array(m);
        for (let i = 1; i < m; i++) len[i] = len[i - 1] + Math.hypot(rx[i] - rx[i - 1], rz[i] - rz[i - 1]);
        if (len[m - 1] < 8) continue;
        // skip lanes that run through buildings (bad map data)
        let bad = 0;
        for (let i = 0; i < m; i += 3) if (grid.blocked(rx[i], rz[i], 0) && !grid.onRoad(rx[i], rz[i])) bad++;
        if (bad > m / 9) continue;
        lanes.push({ x: Float32Array.from(rx), z: Float32Array.from(rz), len, total: len[m - 1], width, cut: r1a < n });
      }
    }
  }
  return lanes;
}

interface Car {
  kind: Kind; model: Model; lane: number; s: number; speed: number; max: number;
  pos: THREE.Vector3; heading: number; steer: number; stopped: number; honked: number;
  next: number; // lane to join at the end (-1 = choose)
}

export class Traffic {
  readonly group = new THREE.Group();
  private lanes: Lane[];
  private cars: Car[] = [];
  private starts = new Map<string, number[]>();
  private night = 0;
  private time = 0;
  /** horn callback (sound) */
  onHorn: ((kind: Kind, dist: number, x?: number, z?: number) => void) | null = null;
  honks = 0;
  /** traffic lights (optional) */
  signals: { blockFor(x: number, z: number, heading: number, look: number): number } | null = null;

  constructor(data: CityData, grid: CollisionGrid, centre: THREE.Vector2, high: boolean, closed?: (x: number, z: number) => boolean) {
    this.lanes = buildLanes(data, grid, centre, closed);
    this.lanes.forEach((l, i) => {
      const k = Math.floor(l.x[0] / 8) + ',' + Math.floor(l.z[0] / 8);
      let arr = this.starts.get(k);
      if (!arr) this.starts.set(k, (arr = []));
      arr.push(i);
    });
    if (!this.lanes.length) return;
    const mix: Kind[] = high
      ? ['songthaew', 'songthaew', 'songthaew', 'songthaew', 'tuktuk', 'tuktuk', 'tuktuk', 'scooter', 'scooter', 'scooter', 'scooter', 'car', 'car', 'car']
      : ['songthaew', 'songthaew', 'tuktuk', 'tuktuk', 'scooter', 'scooter', 'car', 'car'];
    mix.forEach((kind, i) => {
      const model = buildModel(kind, i * 7 + 3);
      this.group.add(model.group);
      const max = kind === 'scooter' ? 9 : kind === 'tuktuk' ? 7 : kind === 'songthaew' ? 7.5 : 8.5;
      const car: Car = { kind, model, lane: 0, s: 0, speed: max * 0.6, max: max * (0.85 + Math.random() * 0.3), pos: new THREE.Vector3(), heading: 0, steer: 0, stopped: 0, honked: 0, next: -1 };
      this.cars.push(car);
      this.respawn(car, centre, i < 5 ? 10 : 30, i < 5 ? 60 : 160);
    });
  }

  private at(l: Lane, s: number, out: THREE.Vector3) {
    s = THREE.MathUtils.clamp(s, 0, l.total);
    let i = 0;
    // lanes are short (≤ ~100 points): linear scan is fine
    while (i < l.len.length - 2 && l.len[i + 1] < s) i++;
    const seg = l.len[i + 1] - l.len[i] || 1;
    const t = (s - l.len[i]) / seg;
    out.set(l.x[i] + (l.x[i + 1] - l.x[i]) * t, 0, l.z[i] + (l.z[i + 1] - l.z[i]) * t);
    return Math.atan2(l.x[i + 1] - l.x[i], l.z[i + 1] - l.z[i]);
  }

  private respawn(c: Car, around: THREE.Vector2, rMin: number, rMax: number) {
    for (let k = 0; k < 60; k++) {
      const li = Math.floor(Math.random() * this.lanes.length);
      const l = this.lanes[li];
      const s = Math.random() * l.total;
      const p = new THREE.Vector3();
      const h = this.at(l, s, p);
      const d = Math.hypot(p.x - around.x, p.z - around.y);
      if (d < rMin || d > rMax) continue;
      if (this.cars.some((o) => o !== c && o.pos.distanceTo(p) < 12)) continue;
      c.lane = li; c.s = s; c.pos.copy(p); c.heading = h; c.next = -1; c.stopped = 0;
      return;
    }
  }

  private chooseNext(c: Car): number {
    const l = this.lanes[c.lane];
    const ex = l.x[l.x.length - 1], ez = l.z[l.z.length - 1];
    const cx = Math.floor(ex / 8), cz = Math.floor(ez / 8);
    const opts: number[] = [];
    let uTurn = -1;
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const li of this.starts.get(i + ',' + j) || []) {
          if (li === c.lane) continue;
          const o = this.lanes[li];
          if (Math.hypot(o.x[0] - ex, o.z[0] - ez) > 9) continue;
          // the same street in the other direction starts here too: only use it at a dead end
          const back = Math.hypot(o.x[o.x.length - 1] - l.x[0], o.z[o.z.length - 1] - l.z[0]) < 6 && Math.abs(o.total - l.total) < 3;
          if (back) uTurn = li; else opts.push(li);
        }
    if (opts.length) return opts[Math.floor(Math.random() * opts.length)];
    return uTurn;
  }

  /** does a vehicle occupy this spot? (oriented box test) */
  hit(x: number, z: number, r: number): boolean {
    for (const c of this.cars) {
      const dx = x - c.pos.x, dz = z - c.pos.z;
      const s = Math.sin(c.heading), co = Math.cos(c.heading);
      const along = dx * s + dz * co, across = dx * co - dz * s;
      if (Math.abs(along) < c.model.length / 2 + r && Math.abs(across) < c.model.width / 2 + r) return true;
    }
    return false;
  }

  setNight(k: number) {
    if (Math.abs(k - this.night) < 0.01) return;
    this.night = k;
    mats.head.emissiveIntensity = 0.2 + k * 3;
    for (const c of this.cars) for (const l of c.model.lights) (l.material as THREE.MeshBasicMaterial).opacity = k * 0.55;
  }

  /** nearest engine for the soundscape */
  nearest(p: THREE.Vector3): { kind: Kind; dist: number; speed: number; x: number; z: number } | null {
    let best: Car | null = null, bd = Infinity;
    for (const c of this.cars) { const d = c.pos.distanceTo(p); if (d < bd) { bd = d; best = c; } }
    return best ? { kind: best.kind, dist: bd, speed: best.speed, x: best.pos.x, z: best.pos.z } : null;
  }

  stats() {
    return { braking: this.cars.filter((c) => c.model.tailMat.emissiveIntensity > 1.5).length, signalling: this.cars.filter((c) => c.next >= 0 || c.model.indL.emissiveIntensity + c.model.indR.emissiveIntensity > 0).length, honks: this.honks, heading: this.cars.map((c) => +c.heading.toFixed(2)), vehicles: this.cars.length, lanes: this.lanes.length, kinds: this.cars.map((c) => c.kind), moving: this.cars.filter((c) => c.speed > 0.5).length, pos: this.cars.map((c) => [Math.round(c.pos.x), Math.round(c.pos.z), Math.round(c.speed * 10) / 10]) };
  }

  update(dt: number, cat: THREE.Vector3, people: Array<[number, number]>) {
    if (!this.cars.length || !(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const catV = new THREE.Vector2(cat.x, cat.z);
    for (const c of this.cars) {
      if (c.pos.distanceTo(cat) > 190) { this.respawn(c, catV, 80, 160); continue; }
      const l = this.lanes[c.lane];
      // look ahead along the heading for the cat, people and other vehicles
      const s = Math.sin(c.heading), co = Math.cos(c.heading);
      const look = 4 + c.speed * 1.2;
      let block = Infinity, isCat = false;
      const test = (x: number, z: number, pad: number) => {
        const dx = x - c.pos.x, dz = z - c.pos.z;
        const along = dx * s + dz * co, across = Math.abs(dx * co - dz * s);
        if (along > 0 && along < look + c.model.length / 2 && across < c.model.width / 2 + pad) return along - c.model.length / 2;
        return Infinity;
      };
      const dCat = test(cat.x, cat.z, 0.8);
      if (dCat < block) { block = dCat; isCat = true; }
      for (const [x, z] of people) { const d = test(x, z, 0.7); if (d < block) { block = d; isCat = false; } }
      for (const o of this.cars) {
        if (o === c) continue;
        const d = test(o.pos.x, o.pos.z, o.model.width / 2);
        if (d - o.model.length / 2 < block) { block = d - o.model.length / 2; isCat = false; }
      }
      // traffic lights: stop at the line on red (and on amber if there is room)
      if (this.signals) {
        const sb = this.signals.blockFor(c.pos.x, c.pos.z, c.heading, look + 8) - c.model.length / 2;
        if (sb < block) { block = sb; isCat = false; }
      }
      // slow for corners: compare heading now with heading a few metres on
      const ahead = new THREE.Vector3();
      const hAhead = this.at(l, c.s + 8, ahead);
      const bend = Math.abs(Math.atan2(Math.sin(hAhead - c.heading), Math.cos(hAhead - c.heading)));
      let want = c.max * (1 - Math.min(0.6, bend * 0.9));
      if (l.cut) want = Math.min(want, Math.max(2, (l.total - c.s) * 0.6)); // turning back at a barrier
      if (block < Infinity) want = Math.min(want, Math.max(0, (block - 1.5) * 1.2));
      c.speed += THREE.MathUtils.clamp(want - c.speed, -6 * dt, 2.5 * dt);
      // brake lights when slowing or held
      const braking = want < c.speed - 0.15 || (c.speed < 0.3 && block < 4);
      c.model.tailMat.emissiveIntensity = 0.15 + this.night * 0.9 + (braking ? 1.8 : 0);
      // turn signals: pick the next lane early and signal the way it turns (or a sharp bend in this one)
      let turn = 0;
      if (l.total - c.s < 18 && !l.cut) {
        if (c.next < 0) c.next = this.chooseNext(c);
        const nl = c.next >= 0 ? this.lanes[c.next] : null;
        if (nl && nl.x.length > 1) {
          const hEnd = Math.atan2(l.x[l.x.length - 1] - l.x[l.x.length - 2], l.z[l.z.length - 1] - l.z[l.z.length - 2]);
          const k = Math.min(nl.x.length - 1, 3);
          const hNext = Math.atan2(nl.x[k] - nl.x[0], nl.z[k] - nl.z[0]);
          const d = Math.atan2(Math.sin(hNext - hEnd), Math.cos(hNext - hEnd));
          if (Math.abs(d) > 0.5) turn = Math.sign(d);
        }
      }
      if (!turn) {
        const hFar = this.at(l, c.s + 14, ahead);
        const d = Math.atan2(Math.sin(hFar - c.heading), Math.cos(hFar - c.heading));
        if (Math.abs(d) > 0.6) turn = Math.sign(d);
      }
      const blink = (this.time * 1.6) % 1 < 0.5;
      c.model.indL.emissiveIntensity = turn > 0 && blink ? 3 : 0;
      c.model.indR.emissiveIntensity = turn < 0 && blink ? 3 : 0;
      if (c.speed < 0.2 && block < 3) {
        c.stopped += dt;
        // a cat sitting in the road gets a toot after a couple of seconds
        if (isCat && c.stopped > 2.2 && c.honked <= 0) { c.honked = 5; this.honks++; this.onHorn?.(c.kind, c.pos.distanceTo(cat), c.pos.x, c.pos.z); }
      } else c.stopped = 0;
      c.honked -= dt;
      // advance; at the end of the lane join the next one
      c.s += c.speed * dt;
      if (c.s >= l.total) {
        const nxt = c.next >= 0 ? c.next : this.chooseNext(c);
        c.next = -1;
        if (nxt < 0) { this.respawn(c, catV, 80, 160); continue; }
        c.s -= l.total; c.lane = nxt;
      }
      const p = new THREE.Vector3();
      const h = this.at(this.lanes[c.lane], c.s, p);
      const dh = Math.atan2(Math.sin(h - c.heading), Math.cos(h - c.heading));
      c.heading += dh * Math.min(1, dt * 6);
      c.steer += (THREE.MathUtils.clamp(dh * 3, -0.5, 0.5) - c.steer) * Math.min(1, dt * 5);
      c.pos.lerp(p, Math.min(1, dt * 10));
      const g = c.model.group;
      g.position.copy(c.pos);
      g.rotation.set(0, c.heading, c.kind === 'scooter' ? -c.steer * 0.35 : -c.steer * 0.03); // scooters lean into turns
      for (const w of c.model.wheels) {
        w.m.rotation.x += (c.speed * dt) / w.r;
        const pv = w.m.userData.pivot as THREE.Group | undefined;
        if (pv) pv.rotation.y = c.steer;
      }
    }
  }
}
