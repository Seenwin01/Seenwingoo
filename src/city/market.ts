/**
 * Sunday walking street (ถนนคนเดินวันอาทิตย์).
 *
 * The real Sunday market starts at the Tha Phae Gate plaza and runs west through the gate along
 * Ratchadamnoen Road. This module finds that road in the OpenStreetMap data (the road that leaves
 * the gate going into the old city, followed as straight as possible), closes it to traffic with
 * barriers on every street that meets it, and lines both edges with market stalls: canopy, table,
 * goods that match the stall (food, Bo Sang umbrellas, Lanna lanterns, hand-woven cloth, silver…),
 * a Thai sign and a bulb. Two rows of stalls also fill the gate plaza.
 *
 * Everything is procedural and merged into a handful of meshes. Sign texts are generic stall types,
 * never real shop names.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData, CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';

export type StallKind =
  | 'khaosoi' | 'saiua' | 'padthai' | 'roti' | 'khanomkrok' | 'mango' | 'icecream' | 'coconut' | 'thaitea'
  | 'umbrella' | 'lantern' | 'cloth' | 'silver' | 'carving' | 'soap' | 'painting';

interface KindInfo { label: string; food: boolean; menu: Array<[string, number]>; canopy: string[] }
export const KINDS: Record<StallKind, KindInfo> = {
  khaosoi:    { label: 'ข้าวซอย',           food: true,  menu: [['ข้าวซอยไก่', 50], ['ข้าวซอยเนื้อ', 60]], canopy: ['#f4f1e8', '#c23b2e'] },
  saiua:      { label: 'ไส้อั่ว',            food: true,  menu: [['ไส้อั่ว 1 ขีด', 40], ['แคบหมู', 20]], canopy: ['#f4f1e8', '#2f6e3b'] },
  padthai:    { label: 'ผัดไทย',            food: true,  menu: [['ผัดไทยกุ้ง', 50], ['ผัดไทยไข่ห่อ', 45]], canopy: ['#e9a23b', '#f4f1e8'] },
  roti:       { label: 'โรตี',              food: true,  menu: [['โรตีกล้วยไข่', 35], ['โรตีนมข้น', 25]], canopy: ['#3a6ea5', '#f4f1e8'] },
  khanomkrok: { label: 'ขนมครก',            food: true,  menu: [['ขนมครก 1 กล่อง', 30]], canopy: ['#f4f1e8', '#d9822b'] },
  mango:      { label: 'ข้าวเหนียวมะม่วง',   food: true,  menu: [['ข้าวเหนียวมะม่วง', 60]], canopy: ['#f0c419', '#f4f1e8'] },
  icecream:   { label: 'ไอศกรีมกะทิ',        food: true,  menu: [['ไอศกรีมกะทิ', 25], ['ไอศกรีมใส่ขนมปัง', 30]], canopy: ['#8fc9e8', '#f4f1e8'] },
  coconut:    { label: 'น้ำมะพร้าว',          food: true,  menu: [['มะพร้าวเผา 1 ลูก', 40]], canopy: ['#3f8f4a', '#f4f1e8'] },
  thaitea:    { label: 'ชาไทย',             food: true,  menu: [['ชาไทยเย็น', 30], ['ชามะนาว', 30]], canopy: ['#e07b2a', '#f4f1e8'] },
  umbrella:   { label: 'ร่มบ่อสร้าง',         food: false, menu: [['ร่มกระดาษสาลายดอกไม้', 150], ['ร่มจิ๋วพวงกุญแจ', 30]], canopy: ['#f4f1e8', '#a33a52'] },
  lantern:    { label: 'โคมล้านนา',          food: false, menu: [['โคมกระดาษสา', 80], ['โคมดาว', 120]], canopy: ['#f4f1e8', '#b3322a'] },
  cloth:      { label: 'ผ้าทอมือ',           food: false, menu: [['ผ้าพันคอทอมือ', 120], ['กางเกงช้าง', 100]], canopy: ['#f4f1e8', '#5a3f8a'] },
  silver:     { label: 'เครื่องเงิน',         food: false, menu: [['กำไลเงิน', 200], ['ต่างหูเงิน', 90]], canopy: ['#f4f1e8', '#34495e'] },
  carving:    { label: 'ไม้แกะสลัก',          food: false, menu: [['ช้างไม้แกะสลัก', 150], ['แมวไม้ตัวจิ๋ว', 60]], canopy: ['#f4f1e8', '#7a4f2a'] },
  soap:       { label: 'สบู่ดอกไม้',          food: false, menu: [['สบู่แกะสลักดอกไม้', 40]], canopy: ['#f4f1e8', '#d47fa6'] },
  painting:   { label: 'ภาพวาด',            food: false, menu: [['ภาพวาดประตูท่าแพ', 180], ['โปสการ์ดวาดมือ', 20]], canopy: ['#f4f1e8', '#2d6a7a'] },
};
const KIND_LIST = Object.keys(KINDS) as StallKind[];
/** the five stalls of the stamp card, in the order they appear along the street */
export const STAMP_KINDS: StallKind[] = ['khaosoi', 'umbrella', 'lantern', 'cloth', 'silver'];

export interface Stall {
  id: number;
  kind: StallKind;
  /** centre of the table, facing the aisle along (nx, nz) */
  x: number; z: number; nx: number; nz: number;
  /** where the vendor stands, and where the buyer stands */
  vx: number; vz: number; fx: number; fz: number;
  stamp: number; // index into STAMP_KINDS, or -1
}

export interface Market {
  group: THREE.Group;
  stalls: Stall[];
  /** aisle centre lines for people to walk along */
  aisles: number[][];
  /** true inside the closed street (no cars) */
  closed(x: number, z: number): boolean;
  hit(x: number, z: number, r: number): boolean;
  setNight(k: number): void;
  update(dt: number, cat: THREE.Vector3, collected: Set<number>): void;
  /** [x, z, r] circles to keep trees out of */
  keepClear: Array<[number, number, number]>;
  stats: { stalls: number; barriers: number; length: number };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Follow the road that leaves the gate into the old city, as straight as possible, up to maxLen. */
export function findMarketStreet(data: CityData, gate: NonNullable<Town['gate']>, maxLen = 300): { line: THREE.Vector2[]; width: number; used: Set<number> } | null {
  const G = new THREE.Vector2(gate.x, gate.z);
  const inward = new THREE.Vector2(-gate.nx, -gate.nz);
  // start: the closest car-road segment just inside the gate that heads inward
  let best: { ri: number; i: number; dir: 1 | -1; score: number; p: THREE.Vector2 } | null = null;
  const probe = G.clone().addScaledVector(inward, 6);
  data.r.forEach(([line, , kind], ri) => {
    if (kind === 2) return;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const a = new THREE.Vector2(line[i * 2], line[i * 2 + 1]), b = new THREE.Vector2(line[i * 2 + 2], line[i * 2 + 3]);
      const d = b.clone().sub(a);
      const len = d.length();
      if (len < 0.5) continue;
      d.divideScalar(len);
      const align = d.dot(inward);
      if (Math.abs(align) < 0.8) continue;
      const t = THREE.MathUtils.clamp(probe.clone().sub(a).dot(d), 0, len);
      const p = a.clone().addScaledVector(d, t);
      const rel = p.clone().sub(G);
      const along = rel.dot(inward), across = Math.abs(rel.x * inward.y - rel.y * inward.x);
      if (along < -2 || along > 30 || across > 8) continue;
      const score = Math.max(0, along) + across * 2;
      // continue towards the vertex that lies further inside
      if (!best || score < best.score) best = { ri, i: align > 0 ? i + 1 : i, dir: align > 0 ? 1 : -1, score, p };
    }
  });
  if (!best) return null;
  const b0 = best as { ri: number; i: number; dir: 1 | -1; p: THREE.Vector2 };
  const pts: THREE.Vector2[] = [G.clone()];
  if (b0.p.distanceTo(G) > 0.5) pts.push(b0.p.clone());
  const used = new Set<number>([b0.ri]);
  let width = data.r[b0.ri][1];
  let total = pts.length > 1 ? pts[0].distanceTo(pts[1]) : 0;
  let ri = b0.ri, i = b0.i, dir = b0.dir;
  const push = (p: THREE.Vector2) => {
    const last = pts[pts.length - 1];
    const d = last.distanceTo(p);
    if (d < 0.3) return true;
    if (total + d > maxLen + 20) { pts.push(last.clone().lerp(p, (maxLen + 20 - total) / d)); total = maxLen + 20; return false; }
    total += d; pts.push(p.clone()); return true;
  };
  for (let guard = 0; guard < 40; guard++) {
    const line = data.r[ri][0];
    const n = line.length / 2;
    let go = true;
    for (; i >= 0 && i < n; i += dir) if (!(go = push(new THREE.Vector2(line[i * 2], line[i * 2 + 1])))) break;
    if (!go) break;
    // continue onto another road whose end touches ours and keeps going the same way
    const end = pts[pts.length - 1];
    const prev = pts[Math.max(0, pts.length - 3)];
    const heading = end.clone().sub(prev).normalize();
    let next: { ri: number; i: number; dir: 1 | -1; align: number } | null = null;
    data.r.forEach(([l2, , k2], r2) => {
      if (k2 === 2 || used.has(r2)) return;
      const m = l2.length / 2;
      for (const [idx, d2] of [[0, 1], [m - 1, -1]] as const) {
        const p = new THREE.Vector2(l2[idx * 2], l2[idx * 2 + 1]);
        if (p.distanceTo(end) > 3) continue;
        const q = new THREE.Vector2(l2[(idx + d2) * 2], l2[(idx + d2) * 2 + 1]);
        const align = q.clone().sub(p).normalize().dot(heading);
        if (align > 0.8 && (!next || align > next.align)) next = { ri: r2, i: idx + d2, dir: d2 as 1 | -1, align };
      }
    });
    if (!next) break;
    const nx = next as { ri: number; i: number; dir: 1 | -1 };
    ri = nx.ri; i = nx.i; dir = nx.dir; used.add(ri);
    width = Math.min(width, data.r[ri][1]);
  }
  if (total < 40) return null;
  return { line: pts, width: Math.max(6, width), used };
}

/** distance from p to the polyline, and the along-distance of the closest point */
function toLine(line: THREE.Vector2[], x: number, z: number) {
  let best = Infinity, at = 0, acc = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const dx = b.x - a.x, dz = b.y - a.y;
    const L2 = dx * dx + dz * dz || 1e-6;
    const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.y) * dz) / L2, 0, 1);
    const d = Math.hypot(a.x + dx * t - x, a.y + dz * t - z);
    if (d < best) { best = d; at = acc + t * Math.sqrt(L2); }
    acc += Math.sqrt(L2);
  }
  return { d: best, s: at };
}

function sample(line: THREE.Vector2[], s: number) {
  let acc = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const L = a.distanceTo(b);
    if (acc + L >= s || i === line.length - 2) {
      const t = L > 0 ? THREE.MathUtils.clamp((s - acc) / L, 0, 1) : 0;
      const dir = b.clone().sub(a).normalize();
      return { p: a.clone().lerp(b, t), dir };
    }
    acc += L;
  }
  return { p: line[0].clone(), dir: new THREE.Vector2(1, 0) };
}

function lineLength(line: THREE.Vector2[]) {
  let L = 0;
  for (let i = 0; i < line.length - 1; i++) L += line[i].distanceTo(line[i + 1]);
  return L;
}

// ---------------------------------------------------------------------------
// Sign atlas: 4 x 4 stall names
// ---------------------------------------------------------------------------
function signAtlas() {
  const W = 1024, H = 512, cw = W / 4, ch = H / 4;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  KIND_LIST.forEach((k, i) => {
    const x = (i % 4) * cw, y = Math.floor(i / 4) * ch;
    const info = KINDS[k];
    g.fillStyle = info.food ? '#fff6df' : '#f4efe4';
    g.fillRect(x + 4, y + 4, cw - 8, ch - 8);
    g.strokeStyle = info.canopy[1] === '#f4f1e8' ? info.canopy[0] : info.canopy[1];
    g.lineWidth = 8;
    g.strokeRect(x + 8, y + 8, cw - 16, ch - 16);
    g.fillStyle = '#2a1a12';
    let size = 54;
    g.font = `700 ${size}px "Noto Sans Thai", system-ui, sans-serif`;
    while (g.measureText(info.label).width > cw - 34 && size > 24) { size -= 3; g.font = `700 ${size}px "Noto Sans Thai", system-ui, sans-serif`; }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(info.label, x + cw / 2, y + ch / 2 + 4);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function stampTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d4af53';
  g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#fff6d6'; g.lineWidth = 6;
  g.beginPath(); g.arc(64, 64, 48, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#5a2a12';
  g.font = '700 46px "Noto Sans Thai", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ตรา', 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// Geometry buckets: many small parts merged per material, coloured per vertex
// ---------------------------------------------------------------------------
class Bucket {
  parts: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color | string) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    const col = color instanceof THREE.Color ? color : new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
  }
  build() {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }
}

// shared unit shapes
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
const CONE = new THREE.ConeGeometry(0.5, 0.35, 10, 1, true);
const SPHERE = new THREE.SphereGeometry(0.5, 8, 6);
const PLANE = new THREE.PlaneGeometry(1, 1);

export function buildMarket(data: CityData, grid: CollisionGrid, town: Town, high: boolean, avoid: Array<[number, number, number]>): Market | null {
  if (!town.gate) return null;
  const street = findMarketStreet(data, town.gate);
  if (!street) return null;
  const { line, width } = street;
  const half = width / 2;
  const length = lineLength(line);
  const rand = rng(20270103);
  const group = new THREE.Group();
  group.name = 'market';

  // ---- where the street is closed -------------------------------------------------------------
  const closed = (x: number, z: number) => toLine(line, x, z).d < half + 1.2;

  // ---- stall spots ---------------------------------------------------------------------------
  // other roads that cross the street: keep the junctions open
  const crossings: Array<[number, number, number]> = [];
  data.r.forEach(([l, w, k], ri) => {
    if (street.used.has(ri)) return;
    for (let i = 0; i < l.length; i += 2) {
      const d = toLine(line, l[i], l[i + 1]).d;
      if (d < half + w / 2 + 1) crossings.push([l[i], l[i + 1], w / 2 + 1.6]);
    }
    // a segment can cross the street between two vertices: add its crossing point
    for (let i = 0; i < l.length - 2; i += 2) {
      const a = new THREE.Vector2(l[i], l[i + 1]), b = new THREE.Vector2(l[i + 2], l[i + 3]);
      const L = a.distanceTo(b);
      for (let s = 0; s < L; s += 2) {
        const p = a.clone().lerp(b, s / L);
        if (toLine(line, p.x, p.y).d < 1.5) { crossings.push([p.x, p.y, w / 2 + 1.6]); break; }
      }
    }
  });
  const nearCrossing = (x: number, z: number) => crossings.some(([cx, cz, r]) => Math.hypot(cx - x, cz - z) < r + 1.4);
  const nearAvoid = (x: number, z: number, pad: number) => avoid.some(([ax, az, r]) => Math.hypot(ax - x, az - z) < r + pad);

  const stalls: Stall[] = [];
  const tryStall = (x: number, z: number, nx: number, nz: number) => {
    if (nearCrossing(x, z) || nearAvoid(x, z, 1.8)) return;
    // the whole stall must be on open ground
    for (const [ox, oz] of [[0, 0], [1.2, 0], [-1.2, 0]]) {
      const px = x + ox * nz + oz * nx, pz = z - ox * nx + oz * nz;
      if (grid.blocked(px, pz, 0.6) || grid.inWater(px, pz)) return;
    }
    if (stalls.some((s) => Math.hypot(s.x - x, s.z - z) < 2.7)) return;
    const id = stalls.length;
    stalls.push({ id, kind: KIND_LIST[Math.floor(rand() * KIND_LIST.length)], x, z, nx, nz, vx: x - nx * 0.75, vz: z - nz * 0.75, fx: x + nx * 1.25, fz: z + nz * 1.25, stamp: -1 });
  };
  // along the street: both edges, set back so the stall front is ~2.3 m from the centre line
  const startS = toLine(line, line[0].x, line[0].y).s + 14; // after the gate passage + first junction
  for (let s = startS; s < length - 2; s += 3.0) {
    const { p, dir } = sample(line, s);
    for (const side of [1, -1]) {
      const n = new THREE.Vector2(dir.y, -dir.x).multiplyScalar(side); // points from the centre out to this edge
      const off = half - 0.9;
      tryStall(p.x + n.x * off, p.y + n.y * off, -n.x, -n.y);
    }
  }
  // gate plaza: two rows facing a central aisle that leads to the gate
  const plazaAisle: number[] = [];
  if (town.plaza) {
    const g = town.gate;
    const nrm = new THREE.Vector2(g.nx, g.nz), dd = new THREE.Vector2(-g.nz, g.nx);
    const c = new THREE.Vector2(town.plaza[0], town.plaza[1]);
    for (const side of [1, -1])
      for (let a = -19; a <= 19; a += 3.0) {
        if (Math.abs(a) < 4) continue; // keep the view of the gate open
        const p = c.clone().addScaledVector(dd, a).addScaledVector(nrm, side * 6.5);
        tryStall(p.x, p.y, -nrm.x * side, -nrm.y * side);
      }
    // aisle: along the plaza middle, then out through the gate
    for (let a = -20; a <= 20; a += 4) { const p = c.clone().addScaledVector(dd, a); plazaAisle.push(p.x, p.y); }
  }
  // the stamp stalls: one of each, spread evenly along the street
  const streetStalls = stalls.filter((s) => toLine(line, s.x, s.z).d < half + 1).sort((a, b) => toLine(line, a.x, a.z).s - toLine(line, b.x, b.z).s);
  STAMP_KINDS.forEach((k, i) => {
    const pool = streetStalls.length ? streetStalls : stalls;
    const st = pool[Math.min(pool.length - 1, Math.floor(((i + 0.5) / STAMP_KINDS.length) * pool.length))];
    if (st && st.stamp < 0) { st.kind = k; st.stamp = i; }
  });

  // ---- stall geometry --------------------------------------------------------------------------
  const solid = new Bucket(), canvas = new Bucket(), glow = new Bucket(), signs = new Bucket(), shiny = new Bucket();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const put = (b: Bucket, geo: THREE.BufferGeometry, st: Stall, lx: number, y: number, lz: number, sx: number, sy: number, sz: number, color: THREE.Color | string, rx = 0, ry = 0, rz = 0) => {
    // local frame: +x along the street, +z towards the aisle
    const yaw = Math.atan2(st.nx, st.nz);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = st.x + lx * c + lz * s, wz = st.z - lx * s + lz * c;
    e.set(rx, yaw + ry, rz, 'YXZ');
    q.setFromEuler(e);
    m.compose(V(wx, y, wz), q, V(sx, sy, sz));
    b.add(geo, m, color);
  };
  const white = '#f4f1e8', metal = '#9aa1a8', wood = '#8a5a35', dark = '#2b2622';
  const palette = ['#c23b2e', '#e9a23b', '#2f6e3b', '#3a6ea5', '#a33a52', '#f0c419', '#5a3f8a', '#e07b2a', '#2d6a7a', '#d47fa6'];
  const signUv = (geo: THREE.BufferGeometry, i: number) => {
    const g = geo.clone();
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const u0 = (i % 4) / 4, v0 = 1 - (Math.floor(i / 4) + 1) / 4;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / 4, v0 + uv.getY(k) / 4);
    return g;
  };
  const bulbs: THREE.Vector3[] = [];
  const burners: Array<{ p: THREE.Vector3; smoke: boolean }> = [];
  const toWorld = (st: Stall, lx: number, y: number, lz: number) => { const yaw = Math.atan2(st.nx, st.nz); return V(st.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), y, st.z - lx * Math.sin(yaw) + lz * Math.cos(yaw)); };
  for (const st of stalls) {
    const info = KINDS[st.kind];
    const [c1, c2] = info.canopy;
    // table, legs, cloth skirt
    put(solid, BOX, st, 0, 0.74, 0.15, 2.3, 0.05, 0.85, wood);
    for (const [lx, lz] of [[-1.05, -0.2], [1.05, -0.2], [-1.05, 0.5], [1.05, 0.5]]) put(solid, BOX, st, lx, 0.36, lz, 0.05, 0.72, 0.05, metal);
    put(canvas, BOX, st, 0, 0.42, 0.58, 2.3, 0.6, 0.02, c2 === white ? c1 : c2);
    // canopy: 4 poles, a roof that slopes to the front, a valance strip
    for (const [lx, lz] of [[-1.35, -0.95], [1.35, -0.95], [-1.35, 0.85], [1.35, 0.85]]) put(solid, CYL, st, lx, 1.2, lz, 0.045, 2.4, 0.045, metal);
    put(canvas, BOX, st, 0, 2.42, -0.05, 2.9, 0.04, 2.0, c1, -0.12);
    put(canvas, BOX, st, 0, 2.18, 0.95, 2.9, 0.26, 0.03, c2);
    // sign on the valance
    put(signs, signUv(PLANE, KIND_LIST.indexOf(st.kind)), st, 0, 2.18, 0.975, 1.35, 0.34, 1, '#ffffff');
    // a bulb under the canopy
    put(glow, SPHERE, st, 0.6, 2.05, 0.2, 0.12, 0.14, 0.12, '#ffe2a8');
    const yaw = Math.atan2(st.nx, st.nz);
    bulbs.push(V(st.x + 0.6 * Math.cos(yaw) + 0.2 * Math.sin(yaw), 2.05, st.z - 0.6 * Math.sin(yaw) + 0.2 * Math.cos(yaw)));
    // goods
    const r = rng(st.id * 97 + 13);
    const pick = () => palette[Math.floor(r() * palette.length)];
    switch (st.kind) {
      case 'khaosoi': case 'padthai':
        burners.push({ p: toWorld(st, -0.6, 1.25, 0.0), smoke: false });
        put(solid, CYL, st, -0.6, 0.98, 0.0, 0.55, 0.42, 0.55, '#b7b9bb'); // pot / wok stand
        put(glow, CYL, st, -0.6, 0.72, -0.5, 0.5, 0.06, 0.5, '#ff7a2a'); // burner
        for (let i = 0; i < (high ? 6 : 3); i++) put(solid, CYL, st, 0.1 + (i % 3) * 0.32, 0.82, 0.1 + Math.floor(i / 3) * 0.3, 0.24, 0.09, 0.24, st.kind === 'khaosoi' ? '#e3a23a' : '#f0d9a8');
        break;
      case 'saiua':
        burners.push({ p: toWorld(st, -0.5, 1.05, 0.0), smoke: true });
        put(solid, BOX, st, -0.5, 0.9, 0.0, 0.9, 0.18, 0.5, dark); // grill
        put(glow, BOX, st, -0.5, 0.82, 0.0, 0.8, 0.04, 0.42, '#ff6a1a');
        for (let i = 0; i < (high ? 5 : 3); i++) put(solid, CYL, st, -0.8 + i * 0.15, 1.02, 0.0, 0.06, 0.6, 0.06, '#9a3b22', Math.PI / 2, 0, 0);
        for (let i = 0; i < 4; i++) put(solid, BOX, st, 0.3 + i * 0.2, 0.8, 0.2, 0.16, 0.06, 0.3, '#c9973c');
        break;
      case 'roti': case 'khanomkrok':
        burners.push({ p: toWorld(st, -0.4, 1.0, 0.05), smoke: st.kind === 'khanomkrok' });
        put(solid, CYL, st, -0.4, 0.86, 0.05, 0.75, 0.16, 0.75, st.kind === 'roti' ? '#6b6e70' : dark);
        put(glow, CYL, st, -0.4, 0.78, 0.05, 0.6, 0.02, 0.6, '#ff7a2a');
        for (let i = 0; i < 5; i++) put(solid, BOX, st, 0.35 + (i % 3) * 0.25, 0.8, -0.05 + Math.floor(i / 3) * 0.3, 0.18, 0.08, 0.16, '#f2c14e');
        break;
      case 'mango':
        for (let i = 0; i < (high ? 8 : 4); i++) put(solid, SPHERE, st, -0.9 + i * 0.25, 0.84, 0.05 + (i % 2) * 0.2, 0.16, 0.12, 0.11, '#f5c518');
        for (let i = 0; i < 4; i++) put(solid, BOX, st, -0.6 + i * 0.4, 0.8, 0.45, 0.3, 0.06, 0.2, '#f4f1e8');
        break;
      case 'icecream':
        put(solid, BOX, st, -0.2, 0.98, 0.0, 1.1, 0.42, 0.6, '#e8f2f8'); // cooler cart
        for (let i = 0; i < 4; i++) put(solid, CYL, st, -0.6 + i * 0.27, 1.24, 0.05, 0.16, 0.1, 0.16, ['#f4efe4', '#8fd18a', '#c48a5a', '#f2a7c0'][i]);
        break;
      case 'coconut':
        for (let i = 0; i < (high ? 9 : 5); i++) put(solid, SPHERE, st, -0.9 + (i % 5) * 0.42, 0.9 + Math.floor(i / 5) * 0.22, 0.0 + Math.floor(i / 5) * 0.1, 0.28, 0.3, 0.28, i % 3 ? '#e8d9b8' : '#5d8a3a');
        break;
      case 'thaitea':
        for (let i = 0; i < (high ? 8 : 4); i++) put(solid, CYL, st, -0.9 + i * 0.24, 0.85, 0.3, 0.1, 0.18, 0.1, '#e07b2a');
        put(solid, CYL, st, 0.5, 1.0, -0.1, 0.35, 0.5, 0.35, '#c0392b'); // cooler
        break;
      case 'umbrella':
        // Bo Sang paper umbrellas: open, tilted, on display behind and on the table
        for (let i = 0; i < (high ? 4 : 2); i++) {
          const lx = -0.9 + i * 0.6, col = pick();
          put(shiny, CONE, st, lx, 1.55 + (i % 2) * 0.15, -0.55, 1.0, 1.0, 1.0, col, -0.55, 0, 0);
          put(solid, CYL, st, lx, 1.2, -0.45, 0.02, 0.8, 0.02, wood, -0.55);
        }
        for (let i = 0; i < 5; i++) put(solid, CYL, st, -0.8 + i * 0.4, 0.8, 0.3, 0.05, 0.05, 0.6, pick(), 0, 0, Math.PI / 2);
        break;
      case 'lantern':
        for (let i = 0; i < (high ? 6 : 3); i++) {
          const col = i % 2 ? '#e0452f' : '#f2c14e';
          put(glow, CYL, st, -1.1 + i * 0.44, 1.75 - (i % 2) * 0.15, 0.6, 0.28, 0.38, 0.28, col);
          put(solid, CYL, st, -1.1 + i * 0.44, 2.08 - (i % 2) * 0.07, 0.6, 0.01, 0.3, 0.01, dark);
        }
        for (let i = 0; i < 4; i++) put(glow, SPHERE, st, -0.6 + i * 0.4, 0.88, 0.1, 0.26, 0.24, 0.26, pick());
        break;
      case 'cloth':
        put(solid, CYL, st, 0, 1.85, -0.7, 0.03, 2.4, 0.03, metal, 0, 0, Math.PI / 2); // rail
        for (let i = 0; i < (high ? 7 : 4); i++) put(canvas, BOX, st, -1.0 + i * 0.33, 1.35, -0.7, 0.3, 0.95, 0.03, pick());
        for (let i = 0; i < 6; i++) put(canvas, BOX, st, -0.9 + i * 0.36, 0.8, 0.15, 0.32, 0.06, 0.5, pick());
        break;
      case 'silver':
        put(solid, BOX, st, 0, 0.8, 0.15, 2.1, 0.06, 0.7, '#1f2a44'); // velvet board
        for (let i = 0; i < (high ? 12 : 6); i++) put(shiny, CYL, st, -0.9 + (i % 6) * 0.36, 0.85, -0.05 + Math.floor(i / 6) * 0.35, 0.16, 0.03, 0.16, '#dfe3e6');
        break;
      case 'carving':
        for (let i = 0; i < (high ? 6 : 3); i++) { const h = 0.2 + r() * 0.35; put(solid, BOX, st, -0.9 + i * 0.36, 0.77 + h / 2, 0.1, 0.22, h, 0.3, i % 2 ? '#8a5a35' : '#6b4226'); }
        break;
      case 'soap':
        for (let i = 0; i < (high ? 12 : 6); i++) put(solid, SPHERE, st, -0.95 + (i % 6) * 0.38, 0.82, -0.05 + Math.floor(i / 6) * 0.35, 0.2, 0.12, 0.2, ['#f2a7c0', '#f7e3a1', '#b9e1c5', '#d8c3f0', '#ffffff'][i % 5]);
        break;
      case 'painting':
        for (let i = 0; i < (high ? 3 : 2); i++) {
          put(solid, BOX, st, -0.8 + i * 0.8, 1.35, -0.6, 0.62, 0.8, 0.04, '#3a2b22');
          put(canvas, BOX, st, -0.8 + i * 0.8, 1.35, -0.575, 0.54, 0.7, 0.02, pick());
        }
        break;
    }
  }

  // ---- barriers where other streets meet the closed street --------------------------------------
  const barrierPts: Array<[number, number, number, number]> = []; // x, z, yaw, width
  data.r.forEach(([l, w, k], ri) => {
    if (k === 2 || street.used.has(ri)) return;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < l.length - 2; i += 2) {
      const a = new THREE.Vector2(l[i], l[i + 1]), b = new THREE.Vector2(l[i + 2], l[i + 3]);
      const L = a.distanceTo(b);
      for (let s = 0; s < L; s += 1) pts.push(a.clone().lerp(b, s / L));
    }
    if (l.length >= 2) pts.push(new THREE.Vector2(l[l.length - 2], l[l.length - 1]));
    for (let i = 1; i < pts.length; i++) {
      const inA = closed(pts[i - 1].x, pts[i - 1].y), inB = closed(pts[i].x, pts[i].y);
      if (inA === inB) continue;
      const out = inA ? pts[Math.min(pts.length - 1, i + 1)] : pts[Math.max(0, i - 2)];
      const d = pts[i].clone().sub(pts[i - 1]);
      if (barrierPts.some(([x, z]) => Math.hypot(x - out.x, z - out.y) < 3)) continue;
      barrierPts.push([out.x, out.y, Math.atan2(d.x, d.y), w]);
    }
  });
  // and across both ends of the street
  {
    const e1 = sample(line, length);
    barrierPts.push([e1.p.x, e1.p.y, Math.atan2(e1.dir.x, e1.dir.y), width]);
  }
  const barrierBoxes: Array<{ x: number; z: number; c: number; s: number; hl: number }> = [];
  {
    const stripe = (() => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 16;
      const g = c.getContext('2d')!;
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f4f4' : '#d62d20'; g.fillRect(i * 16, 0, 16, 16); }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      return t;
    })();
    const sb = new Bucket();
    const signB = new Bucket();
    for (const [x, z, yaw, w] of barrierPts) {
      const len = Math.min(w + 1, 12);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      // the barrier runs across the road: perpendicular to its direction
      q.setFromEuler(e.set(0, yaw, 0));
      for (const h of [0.55, 0.95]) { m.compose(V(x, h, z), q, V(len, 0.18, 0.06)); sb.add(BOX, m, '#ffffff'); }
      for (const t of [-0.5, 0, 0.5]) {
        const px = x + c * t * len, pz = z - s * t * len;
        m.compose(V(px, 0.5, pz), q, V(0.08, 1.0, 0.5)); signB.add(BOX, m, '#d8d8d8');
      }
      barrierBoxes.push({ x, z, c, s, hl: len / 2 });
    }
    const g1 = sb.build();
    if (g1) {
      // stretch the stripes along each bar
      const uv = g1.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 4);
      group.add(new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 })));
    }
    const g2 = signB.build();
    if (g2) group.add(new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })));
  }

  // ---- strings of festoon lights over the stalls ----------------------------------------------
  const lightB = new Bucket();
  const wire: number[] = [];
  for (const side of [1, -1]) {
    let prev: THREE.Vector3 | null = null;
    for (let s = startS; s < length - 2; s += 1.0) {
      const { p, dir } = sample(line, s);
      const n = new THREE.Vector2(dir.y, -dir.x).multiplyScalar(side);
      const sag = Math.sin(((s - startS) % 9) / 9 * Math.PI) * 0.35;
      const pt = V(p.x + n.x * (half - 2.1), 2.75 - sag, p.y + n.y * (half - 2.1));
      if (prev && prev.distanceTo(pt) < 2) wire.push(prev.x, prev.y, prev.z, pt.x, pt.y, pt.z);
      if (Math.round(s) % 2 === 0) { m.compose(pt.clone().setY(pt.y - 0.06), q.identity(), V(0.09, 0.11, 0.09)); lightB.add(SPHERE, m, ['#ffd27a', '#ffe9b0', '#ff9b6a', '#fff3c8'][Math.round(s / 2) % 4]); }
      prev = pt;
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: '#2a2a2a' })));

  // ---- materials + meshes ------------------------------------------------------------------------
  const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const canvasMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  const shinyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.25 });
  // emissive colour follows the vertex colour
  glowMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;');
  };
  const atlas = signAtlas();
  const signMat = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 });
  const festoonMat = glowMat.clone();
  festoonMat.onBeforeCompile = glowMat.onBeforeCompile;
  for (const mat of [solidMat, canvasMat, shinyMat, glowMat, signMat, festoonMat]) mat.userData.noWet = true;
  const addMesh = (b: Bucket, mat: THREE.Material, shadow: boolean) => {
    const g = b.build();
    if (!g) return;
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = shadow && high;
    mesh.receiveShadow = high;
    group.add(mesh);
  };
  addMesh(solid, solidMat, true);
  addMesh(canvas, canvasMat, true);
  addMesh(shiny, shinyMat, true);
  addMesh(glow, glowMat, false);
  addMesh(signs, signMat, false);
  addMesh(lightB, festoonMat, false);

  // warm pools of light on the ground under the stalls at night
  const poolMat = new THREE.MeshBasicMaterial({ color: '#ffb866', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, map: (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })() });
  {
    const pb = new Bucket();
    for (const b of bulbs) { m.compose(V(b.x, 0.06, b.z), q.setFromEuler(e.set(-Math.PI / 2, 0, 0)), V(4.2, 4.2, 1)); pb.add(PLANE, m, '#ffffff'); }
    const g = pb.build();
    if (g) { const mesh = new THREE.Mesh(g, poolMat); mesh.renderOrder = 2; group.add(mesh); }
  }

  // ---- floating stamp markers ------------------------------------------------------------------
  const stampTex = stampTexture();
  const markers: Array<{ sp: THREE.Sprite; st: Stall }> = [];
  for (const st of stalls) {
    if (st.stamp < 0) continue;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: stampTex, depthWrite: false }));
    sp.scale.set(0.8, 0.8, 1);
    sp.position.set(st.x, 3.2, st.z);
    group.add(sp);
    markers.push({ sp, st });
  }

  // ---- collision: tables (oriented boxes) + barriers ----------------------------------------------
  const cell = 6;
  const cells = new Map<string, Stall[]>();
  for (const st of stalls) {
    const key = Math.floor(st.x / cell) + ',' + Math.floor(st.z / cell);
    let a = cells.get(key);
    if (!a) cells.set(key, (a = []));
    a.push(st);
  }
  const hit = (x: number, z: number, r: number) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const st of cells.get(i + ',' + j) || []) {
          const dx = x - st.x, dz = z - st.z;
          // table frame: along = perpendicular to the normal, across = along the normal
          const along = dx * st.nz - dz * st.nx, across = dx * st.nx + dz * st.nz;
          if (Math.abs(along) < 1.2 + r && across > -1.0 - r && across < 0.6 + r) return true;
        }
    for (const b of barrierBoxes) {
      const dx = x - b.x, dz = z - b.z;
      const along = dx * b.c - dz * b.s, across = dx * b.s + dz * b.c;
      if (Math.abs(along) < b.hl + r && Math.abs(across) < 0.15 + r) return true;
    }
    return false;
  };

  // ---- aisles for people ---------------------------------------------------------------------
  const aisles: number[][] = [];
  for (const lat of [-1.1, 1.1]) {
    const pts: number[] = [];
    for (let s = 0; s <= length; s += 2.5) {
      const { p, dir } = sample(line, s);
      pts.push(p.x + dir.y * lat, p.y - dir.x * lat);
    }
    aisles.push(pts);
  }
  if (plazaAisle.length) aisles.push(plazaAisle);
  // plaza → gate → street start
  if (town.plaza) { const s0 = sample(line, 6); aisles.push([town.plaza[0], town.plaza[1], line[0].x, line[0].y, s0.p.x, s0.p.y]); }

  // ---- smoke from grills, steam from noodle pots (particles around the nearest burners) ----------
  const NP = high ? 240 : 110;
  const pPos = new Float32Array(NP * 3), pCol = new Float32Array(NP * 4);
  const pVel = new Float32Array(NP * 3), pLife = new Float32Array(NP), pMax = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 4));
  const puff = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const smokeMat = new THREE.PointsMaterial({ size: 0.75, map: puff, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true });
  const smoke = new THREE.Points(pGeo, smokeMat);
  smoke.frustumCulled = false;
  group.add(smoke);
  const pSmoke = new Uint8Array(NP);
  let pNext = 0, emitAcc = 0;

  let night = 0;
  let time = 0;
  return {
    group,
    stalls,
    aisles,
    closed,
    hit,
    keepClear: stalls.map((s) => [s.x, s.z, 2.2] as [number, number, number]).concat(barrierPts.map(([x, z]) => [x, z, 1.5] as [number, number, number])),
    setNight(k) {
      night = k;
      glowMat.emissiveIntensity = 0.35 + k * 2.2;
      festoonMat.emissiveIntensity = 0.15 + k * 3.2;
      signMat.emissiveIntensity = k * 0.45;
      poolMat.opacity = k * 0.4;
    },
    update(dt, cat, collected) {
      time += dt;
      // emit from the burners near the player
      const active = burners.filter((b) => Math.hypot(b.p.x - cat.x, b.p.z - cat.z) < 38);
      emitAcc += dt * active.length * 5;
      while (emitAcc >= 1 && active.length) {
        emitAcc -= 1;
        const b = active[Math.floor(Math.random() * active.length)];
        const i = pNext; pNext = (pNext + 1) % NP;
        pPos[i * 3] = b.p.x + (Math.random() - 0.5) * 0.3; pPos[i * 3 + 1] = b.p.y; pPos[i * 3 + 2] = b.p.z + (Math.random() - 0.5) * 0.3;
        pVel[i * 3] = 0.12 + (Math.random() - 0.5) * 0.1; pVel[i * 3 + 1] = 0.45 + Math.random() * 0.3; pVel[i * 3 + 2] = (Math.random() - 0.5) * 0.12;
        pMax[i] = 2.2 + Math.random() * 1.6; pLife[i] = 0; pSmoke[i] = b.smoke ? 1 : 0;
      }
      if (!active.length) emitAcc = 0;
      for (let i = 0; i < NP; i++) {
        if (pMax[i] <= 0) { pCol[i * 4 + 3] = 0; continue; }
        pLife[i] += dt;
        const t = pLife[i] / pMax[i];
        if (t >= 1) { pMax[i] = 0; pCol[i * 4 + 3] = 0; continue; }
        pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
        pVel[i * 3 + 1] *= 1 - dt * 0.25; // slows as it cools
        const a = Math.sin(Math.PI * Math.min(1, t * 1.4)) * (pSmoke[i] ? 0.5 : 0.35);
        const c = pSmoke[i] ? 0.62 : 0.92;
        // at night the smoke catches the stall light: a little warmer
        pCol[i * 4] = c + night * 0.08; pCol[i * 4 + 1] = c + night * 0.02; pCol[i * 4 + 2] = c - night * 0.05; pCol[i * 4 + 3] = a;
      }
      (pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (pGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      for (const mk of markers) {
        const done = collected.has(mk.st.stamp);
        mk.sp.visible = !done;
        if (done) continue;
        mk.sp.position.y = 3.15 + Math.sin(time * 2.2 + mk.st.id) * 0.12;
        const d = Math.hypot(cat.x - mk.st.x, cat.z - mk.st.z);
        const k = d < 40 ? 1 : 0.6;
        mk.sp.scale.setScalar(0.8 * k + (night * 0.1));
      }
    },
    stats: { stalls: stalls.length, barriers: barrierPts.length, length: Math.round(length) },
  };
}

// ---------------------------------------------------------------------------
// When is the market on? Sunday 16:00–24:00 Chiang Mai time, unless the player chose.
// ---------------------------------------------------------------------------
export function marketDefaultOn(now = new Date()): boolean {
  const bkk = new Date(now.getTime() + (now.getTimezoneOffset() + 7 * 60) * 60000);
  return bkk.getDay() === 0 && bkk.getHours() >= 16;
}
