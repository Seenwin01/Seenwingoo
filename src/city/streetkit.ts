/**
 * Street kit: dresses one real street segment as a Thai market street, from a preset — the reusable part of
 * the "hero street" work. A preset names the district, the two ends of the segment (map metres) and the style;
 * the kit finds the OSM road between them and, along both kerbs, lays out:
 *
 *  - market stalls: wooden tables on steel legs, sagging striped tarpaulin canopies on poles, goods on top
 *    (fruit piles, bananas, baskets, sacks of dried chilli and garlic, plastic crates under the table),
 *    price cards, a vendor behind most stalls (baked human.ts figures: a few draw calls each),
 *  - big market umbrellas, plastic stools, cool boxes, stacked boxes by the shop fronts,
 *  - red paper lanterns strung across the road and extra cable bundles overhead,
 *  - vertical shop signs on the facades (generic product words — no real shop names),
 *  - a gutter with drain grates, puddles and wet patches on the road.
 *
 * Goods use real CC0 Poly Haven models (assetlib.ts) on the high setting once they load; until then — and on
 * phones / the low setting — procedural stand-ins. Everything static is merged or instanced. The kit only adds
 * things beside and above the road: collision is the stall footprints (hit()), so walking and the road stay free.
 *
 * To dress another street (ถนนทรงวาด, เยาวราช, ถนนคนเดิน …) add a preset: no new code.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData, CollisionGrid } from './cityGeometry';
import { Human, CHARACTERS, CLOTH, type Look } from './human';
import { template, instances } from './assetlib';

export interface StreetPreset {
  id: string;
  zone: string;
  name: string;
  /** the two ends of the segment, map metres */
  a: [number, number];
  b: [number, number];
  style: 'fruit-market' | 'chinatown';
  /** words for the shop signs (generic goods, never shop names) */
  signs: string[];
  lanterns: boolean;
}

export const STREETS: StreetPreset[] = [
  {
    id: 'kadluang-wichayanon', zone: 'kadluang', name: 'ถนนวิชยานนท์ หน้ากาดหลวง',
    a: [-45, -130], b: [-19, -36], style: 'fruit-market', lanterns: true,
    signs: ['ผลไม้', 'ลำไย', 'ของฝาก', 'แคบหมู', 'น้ำพริกหนุ่ม', 'ไส้อั่ว', 'ผ้าฝ้าย', 'ขายส่ง', '金', '福', 'ดอกไม้', 'ชา กาแฟ'],
  },
];

interface Ctx {
  scene: THREE.Scene;
  data: CityData;
  grid: CollisionGrid;
  ground: (x: number, z: number) => number;
  high: boolean;
  touch: boolean;
  night: () => number;
}

// ------------------------------------------------------------------------------------------------------------
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let seed = 1;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

/** tarpaulin: stripes with a worn, sun-bleached look, subtle weave */
function tarpTex(a: string, b: string) {
  return canvasTex(256, 256, (g) => {
    for (let x = 0; x < 256; x += 32) { g.fillStyle = (x / 32) % 2 ? a : b; g.fillRect(x, 0, 32, 256); }
    const grad = g.createLinearGradient(0, 0, 0, 256); grad.addColorStop(0, 'rgba(255,255,255,0.18)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    for (let y = 0; y < 256; y += 3) { g.fillStyle = 'rgba(0,0,0,0.03)'; g.fillRect(0, y, 256, 1); }
  });
}
function woodTex() {
  return canvasTex(256, 64, (g) => {
    g.fillStyle = '#8a6238'; g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '60,35,15' : '170,130,80'},${0.15 + Math.random() * 0.2})`; g.lineWidth = 1 + Math.random() * 2; g.beginPath(); const y = Math.random() * 64; g.moveTo(0, y); g.bezierCurveTo(80, y + (Math.random() - 0.5) * 8, 170, y + (Math.random() - 0.5) * 8, 256, y); g.stroke(); }
    for (let x = 0; x < 256; x += 64) { g.fillStyle = 'rgba(20,10,5,0.5)'; g.fillRect(x, 0, 2, 64); }
  });
}
function signTex(word: string, bg: string, fg: string) {
  return canvasTex(96, 320, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 96, 320);
    g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(6, 6, 84, 308);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const chars = [...word.replace(/\s/g, '')];
    const size = Math.min(56, 280 / Math.max(1, chars.length));
    g.font = `bold ${size}px sans-serif`;
    // Thai words read better as a whole line rotated; single CJK glyphs stack
    if (/[\u0E00-\u0E7F]/.test(word)) { g.save(); g.translate(48, 160); g.rotate(Math.PI / 2); g.font = `bold ${Math.min(58, 300 / Math.max(2, word.length * 0.62))}px sans-serif`; g.fillText(word, 0, 0); g.restore(); }
    else chars.forEach((c, i) => g.fillText(c, 48, 160 + (i - (chars.length - 1) / 2) * size));
    // grime
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; g.fillRect(Math.random() * 96, Math.random() * 320, 3, 3); }
  });
}
function priceTex() {
  return canvasTex(256, 64, (g) => {
    g.fillStyle = '#fffdf5'; g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#c8102e'; g.font = 'bold 30px sans-serif'; g.textBaseline = 'middle';
    ['฿20', '฿35', '฿50', '3/100', '฿80', 'กก.40', '฿60', '2/50'].forEach((t, i) => g.fillText(t, (i % 4) * 64 + 4, i < 4 ? 18 : 48));
  });
}

// the stall line: points along a kerb, with the direction of the street
interface Slot { p: THREE.Vector2; along: THREE.Vector2; out: THREE.Vector2; side: 1 | -1 }

export function buildStreetKit(preset: StreetPreset, ctx: Ctx) {
  seed = 97;
  const group = new THREE.Group();
  group.name = `streetkit:${preset.id}`;
  const hits: Array<[number, number, number]> = [];
  const A = new THREE.Vector2(...preset.a), B = new THREE.Vector2(...preset.b);
  // the real road between the two ends (else a straight line)
  let line: THREE.Vector2[] = [A.clone(), B.clone()];
  let halfW = 3;
  {
    let best = 1e9;
    for (const [l, w] of ctx.data.r) {
      const pts: THREE.Vector2[] = []; for (let i = 0; i < l.length; i += 2) pts.push(new THREE.Vector2(l[i], l[i + 1]));
      const near = (q: THREE.Vector2) => pts.reduce((m, v, i) => (v.distanceTo(q) < pts[m].distanceTo(q) ? i : m), 0);
      const ia = near(A), ib = near(B);
      const d = pts[ia].distanceTo(A) + pts[ib].distanceTo(B);
      if (d < best && d < 12 && ia !== ib) {
        best = d; halfW = w / 2;
        const seg = ia < ib ? pts.slice(ia, ib + 1) : pts.slice(ib, ia + 1).reverse();
        line = [A.clone(), ...seg.slice(1, -1), B.clone()];
      }
    }
  }
  // resample every 0.5 m
  const path: THREE.Vector2[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.5));
    for (let k = 0; k < n; k++) path.push(a.clone().lerp(b, k / n));
  }
  path.push(line[line.length - 1].clone());
  const dirAt = (i: number) => path[Math.min(path.length - 1, i + 2)].clone().sub(path[Math.max(0, i - 2)]).normalize();
  const length = path.length * 0.5;
  const clearAt = (x: number, z: number, r: number) => !ctx.grid.blocked(x, z, r);

  const slots: Slot[] = [];
  const kerb = halfW + 1.0;
  for (const side of [1, -1] as const) {
    let lastI = -100;
    for (let i = 6; i < path.length - 6; i++) {
      if (i - lastI < 7) continue; // ~3.5 m apart
      const along = dirAt(i), out = new THREE.Vector2(-along.y, along.x).multiplyScalar(side);
      const p = path[i].clone().addScaledVector(out, kerb);
      // the stall (1.6 × 0.8 m) and the vendor behind it must fit on the pavement
      const back = p.clone().addScaledVector(out, 1.0);
      if (!clearAt(p.x, p.y, 0.7) || !clearAt(back.x, back.y, 0.35)) continue;
      // the front canopy poles and tarp edge (0.9 m toward the road) stay behind every kerb line, including the
      // kerbs of side streets near a junction
      if ([-1.15, 0, 1.15].some((lx) => { const q = p.clone().addScaledVector(along, lx).addScaledVector(out, -0.95); return !ctx.grid.offRoad(q.x, q.y, 0.15); })) continue;
      slots.push({ p, along, out, side });
      lastI = i;
    }
  }

  // ---- materials -----------------------------------------------------------------------------------------------
  const wood = new THREE.MeshStandardMaterial({ map: woodTex(), roughness: 0.82 });
  const steel = new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.45, metalness: 0.8 });
  const tarps = [['#1f5fae', '#e8eef5'], ['#c8102e', '#f4ede2'], ['#e07a1f', '#f6e8c8'], ['#2e8b57', '#eef3e6'], ['#1f5fae', '#1f5fae']].map(([a, b]) => new THREE.MeshStandardMaterial({ map: tarpTex(a, b), roughness: 0.78, side: THREE.DoubleSide }));
  const price = new THREE.MeshStandardMaterial({ map: priceTex(), roughness: 0.6 });
  const plasticCols = ['#c8102e', '#1f5fae', '#f2c14e', '#2e8b57'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));

  // collected geometry to merge per material
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, mtx: THREE.Matrix4) => {
    const gg = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(mtx);
    for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') gg.deleteAttribute(k);
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m)!.push(gg);
  };
  const M = (x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));

  // placements of real models (filled once they load) + their procedural stand-ins
  const place: Record<string, THREE.Matrix4[]> = { plastic_crate_01: [], wicker_basket_01: [], bananas: [], food_lychee_01: [], cardboard_box_01: [] };
  const standIn = new THREE.Group();

  // fruit piles (procedural, instanced spheres): oranges, mangoes, limes, dragon fruit, rambutan, longan
  const FRUIT: Array<[string, number, number, number]> = [['#f08c1a', 0.045, 1, 1], ['#f2c14e', 0.05, 0.78, 1.35], ['#6bb03a', 0.028, 1, 1], ['#e0407a', 0.06, 1, 1.25], ['#c8302a', 0.03, 1, 1], ['#b58a4a', 0.014, 1, 1], ['#e8d9a0', 0.07, 0.8, 1.6]];
  const fruitGeo = new THREE.SphereGeometry(1, 9, 6);
  const fruitMats = FRUIT.map(([c]) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 }));
  const fruitAt: THREE.Matrix4[][] = FRUIT.map(() => []);
  const pile = (kind: number, cx: number, cy: number, cz: number, yaw: number, w: number, d: number) => {
    const [, r, sy, sz] = FRUIT[kind];
    // tiny fruit (longan, lychee) are drawn as little bunches: keep the count per pile bounded
    const rr = Math.max(r, 0.035);
    const nx = Math.min(7, Math.max(2, Math.floor(w / (rr * 2.1)))), nz = Math.min(7, Math.max(2, Math.floor(d / (rr * 2.1 * sz))));
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let layer = 0; layer < 3; layer++) {
      const lx = nx - layer * 2, lz = nz - layer * 2;
      if (lx < 1 || lz < 1) break;
      for (let i = 0; i < lx; i++) for (let k = 0; k < lz; k++) {
        const ox = (i - (lx - 1) / 2) * rr * 2.05 + (rnd() - 0.5) * rr * 0.3, oz = (k - (lz - 1) / 2) * rr * 2.05 * sz + (rnd() - 0.5) * rr * 0.3;
        const y = cy + rr * sy + layer * rr * 1.6 * sy;
        const sc = r < 0.035 ? rr * 0.95 : r;
        const m = new THREE.Matrix4().compose(new THREE.Vector3(cx + ox * c + oz * s, y, cz - ox * s + oz * c), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)), new THREE.Vector3(sc, sc * sy, sc * sz));
        fruitAt[kind].push(m);
      }
    }
  };

  const unit = new THREE.BoxGeometry(1, 1, 1);
  const vendors: Human[] = [];
  const vendorLooks: Look[] = [CHARACTERS.sri.look, CHARACTERS.nun.look, CHARACTERS.jan.look];
  let vi = 0;

  for (const s of slots) {
    const yaw = Math.atan2(s.out.x, s.out.y); // +z of the stall faces away from the road
    const gy = ctx.ground(s.p.x, s.p.y);
    const at = (lx: number, lz: number) => new THREE.Vector2(s.p.x, s.p.y).addScaledVector(s.along, lx).addScaledVector(s.out, lz);
    // table: top, apron board, four legs
    add(unit, wood, M(s.p.x, gy + 0.78, s.p.y, yaw, 1.6, 0.05, 0.85));
    const apron = at(0, -0.42); add(unit, wood, M(apron.x, gy + 0.62, apron.y, yaw, 1.6, 0.28, 0.02));
    for (const [lx, lz] of [[-0.75, -0.38], [0.75, -0.38], [-0.75, 0.38], [0.75, 0.38]]) { const q = at(lx, lz); add(unit, steel, M(q.x, gy + 0.38, q.y, yaw, 0.035, 0.76, 0.035)); }
    // canopy: a sagging tarp from 2.5 m at the back to 2.05 m over the kerb, on two poles
    const tarp = pick(tarps);
    const cg = new THREE.PlaneGeometry(2.3, 2.1, 8, 6);
    const pos = cg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, -0.12 * (1 - (x / 1.15) ** 2) * (1 - (y / 1.05) ** 2) + (y / 1.05) * 0.0); }
    cg.rotateX(-Math.PI / 2 + 0.2); cg.computeVertexNormals();
    const cpos = at(0, 0.15);
    add(cg, tarp, M(cpos.x, gy + 2.3, cpos.y, yaw));
    for (const lx of [-1.1, 1.1]) for (const lz of [-0.85, 1.15]) { const q = at(lx, lz); const h = lz < 0 ? 2.12 : 2.5; add(unit, steel, M(q.x, gy + h / 2, q.y, yaw, 0.04, h, 0.04)); }
    // goods on the table
    const kind = rnd();
    if (kind < 0.55) {
      const k1 = Math.floor(rnd() * 5), k2 = (k1 + 1 + Math.floor(rnd() * 4)) % 6;
      const l = at(-0.4, 0), r = at(0.4, 0);
      pile(k1, l.x, gy + 0.81, l.y, yaw, 0.74, 0.78); pile(k2, r.x, gy + 0.81, r.y, yaw, 0.74, 0.78);
    } else if (kind < 0.75) {
      // bananas + lychee
      for (const lx of [-0.5, 0.1]) { const q = at(lx, 0.05); place.bananas.push(M(q.x, gy + 0.805, q.y, yaw + rnd())); }
      const q = at(0.55, 0); place.food_lychee_01.push(M(q.x, gy + 0.805, q.y, yaw)); pile(5, q.x, gy + 0.81, q.y, yaw, 0.45, 0.45);
    } else {
      // baskets of dried chilli / garlic / shallots
      for (const lx of [-0.55, 0, 0.55]) { const q = at(lx, 0); place.wicker_basket_01.push(M(q.x, gy + 0.805, q.y, yaw + rnd())); pile(pick([4, 6, 5]), q.x, gy + 0.86, q.y, yaw, 0.32, 0.32); }
    }
    // price cards
    for (const lx of [-0.5, 0.45]) { const q = at(lx, -0.36); const pc = new THREE.PlaneGeometry(0.12, 0.06); pc.rotateX(-0.6); add(pc, price, M(q.x, gy + 0.86, q.y, yaw + Math.PI)); }
    // crates under the table, boxes beside it
    for (const lx of [-0.45, 0.35]) { const q = at(lx, 0.1); place.plastic_crate_01.push(M(q.x, gy, q.y, yaw + (rnd() - 0.5) * 0.3)); }
    if (rnd() < 0.5) { const q = at(1.05, 0.55); place.cardboard_box_01.push(M(q.x, gy, q.y, yaw + rnd())); }
    // a plastic stool
    if (rnd() < 0.7) { const q = at(0.2, 1.0); const mat = pick(plasticCols); add(new THREE.CylinderGeometry(0.15, 0.18, 0.42, 14), mat, M(q.x, gy + 0.21, q.y, 0)); }
    // the vendor, behind the table
    if (vendors.length < (ctx.high ? 12 : 5) && rnd() < 0.7) {
      const base = vendorLooks[vi++ % vendorLooks.length];
      const look: Look = { ...base, height: base.height * (0.96 + rnd() * 0.08), top: { ...base.top, tex: pick([CLOTH.floral(pick(['#5a3f8c', '#1f6f7a', '#8c3f3f'])), CLOTH.plain(pick(['#e8e0d0', '#3d6f9a', '#7a2f3a'])), base.top.tex]) }, extras: (base.extras ?? []).filter((e) => e === 'apron' || e === 'glasses' || e === 'cap') };
      const hu = new Human(look);
      const q = at(rnd() - 0.5, 0.95);
      hu.root.position.set(q.x, gy, q.y);
      hu.root.rotation.y = yaw + Math.PI;
      hu.update(0.1, { lookAt: null });
      vendors.push(hu);
    }
    hits.push([s.p.x, s.p.y, 0.75]);
    const vb = at(0, 0.95); hits.push([vb.x, vb.y, 0.3]);
  }

  // ---- big umbrellas in the gaps ------------------------------------------------------------------------------
  const umbMats = [['#c8102e', '#f4ede2'], ['#2e8b57', '#f6f2e0'], ['#f2c14e', '#f2c14e']].map(([a, b]) => new THREE.MeshStandardMaterial({ map: tarpTex(a, b), roughness: 0.7, side: THREE.DoubleSide }));
  for (let i = 0; i + 1 < slots.length; i++) {
    const a = slots[i], b = slots[i + 1];
    if (a.side !== b.side || a.p.distanceTo(b.p) < 5 || rnd() < 0.4) continue;
    const m = a.p.clone().lerp(b.p, 0.5);
    if (!clearAt(m.x, m.y, 0.3)) continue;
    const gy = ctx.ground(m.x, m.y);
    add(new THREE.ConeGeometry(1.5, 0.55, 16, 1, true), pick(umbMats), M(m.x, gy + 2.55, m.y, rnd()));
    add(unit, steel, M(m.x, gy + 1.25, m.y, 0, 0.04, 2.5, 0.04));
    hits.push([m.x, m.y, 0.12]);
  }

  // ---- lanterns across the road and cable bundles ------------------------------------------------------------
  const lanternMat = new THREE.MeshStandardMaterial({ color: '#c8102e', emissive: '#ff3a1a', emissiveIntensity: 0.2, roughness: 0.6 });
  const tassel = new THREE.MeshStandardMaterial({ color: '#d4af53', roughness: 0.5, metalness: 0.4 });
  const cableMat = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.7 });
  const lanternAt: THREE.Matrix4[] = [];
  const cableGeos: THREE.BufferGeometry[] = [];
  for (let i = 10; i < path.length - 10; i += 18) {
    const along = dirAt(i), side = new THREE.Vector2(-along.y, along.x);
    const L = path[i].clone().addScaledVector(side, halfW + 1.6), R = path[i].clone().addScaledVector(side, -(halfW + 1.6));
    const yL = ctx.ground(L.x, L.y) + 5.2, yR = ctx.ground(R.x, R.y) + 5.2;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) { const f = k / 16; const v = L.clone().lerp(R, f); pts.push(new THREE.Vector3(v.x, yL + (yR - yL) * f - Math.sin(f * Math.PI) * 0.55, v.y)); }
    cableGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.008, 4, false));
    if (preset.lanterns) for (let k = 2; k <= 14; k += 2) { const p = pts[k]; lanternAt.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 0.32, p.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))); }
    // and a loose bundle of power/telecom cables running with the street, a little higher
    if (i + 18 < path.length) {
      for (let c = 0; c < 4; c++) {
        const o = side.clone().multiplyScalar(halfW + 0.6 + c * 0.12);
        const a = path[i].clone().add(o), b = path[Math.min(path.length - 1, i + 18)].clone().add(o);
        const ya = ctx.ground(a.x, a.y) + 6.2 + c * 0.1, yb = ctx.ground(b.x, b.y) + 6.2 + c * 0.1;
        const cp: THREE.Vector3[] = [];
        for (let k = 0; k <= 8; k++) { const f = k / 8; const v = a.clone().lerp(b, f); cp.push(new THREE.Vector3(v.x, ya + (yb - ya) * f - Math.sin(f * Math.PI) * (0.35 + c * 0.08), v.y)); }
        cableGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cp), 12, 0.012, 4, false));
      }
    }
  }
  if (cableGeos.length) { const m = new THREE.Mesh(mergeGeometries(cableGeos.map((g) => g.toNonIndexed()), false)!, cableMat); group.add(m); }
  const lanternGeo = new THREE.SphereGeometry(0.2, 14, 10); lanternGeo.scale(1, 1.15, 1);
  const lanterns = new THREE.InstancedMesh(lanternGeo, lanternMat, Math.max(1, lanternAt.length));
  lanternAt.forEach((m, i) => lanterns.setMatrixAt(i, m)); lanterns.count = lanternAt.length; lanterns.castShadow = true;
  group.add(lanterns);
  const tasselGeo = new THREE.CylinderGeometry(0.012, 0.03, 0.2, 6); tasselGeo.translate(0, -0.33, 0);
  const tassels = new THREE.InstancedMesh(tasselGeo, tassel, Math.max(1, lanternAt.length));
  lanternAt.forEach((m, i) => tassels.setMatrixAt(i, m)); tassels.count = lanternAt.length;
  group.add(tassels);

  // ---- vertical shop signs on the facades along the street ----------------------------------------------------
  const signMats = preset.signs.map((w, i) => new THREE.MeshStandardMaterial({ map: signTex(w, ['#8e1f16', '#f4ede2', '#1f3f6e', '#d4af53'][i % 4], ['#f2c14e', '#8e1f16', '#ffffff', '#5b1a10'][i % 4]), roughness: 0.6 }));
  let signN = 0;
  for (let i = 8; i < path.length - 8; i += 11) for (const sideS of [1, -1]) {
    const along = dirAt(i), out = new THREE.Vector2(-along.y, along.x).multiplyScalar(sideS);
    // walk out from the road until the facade
    let f: THREE.Vector2 | null = null;
    for (let d = halfW + 1.5; d < halfW + 9; d += 0.25) { const q = path[i].clone().addScaledVector(out, d); if (ctx.grid.blocked(q.x, q.y, 0.05)) { f = path[i].clone().addScaledVector(out, d - 0.35); break; } }
    if (!f) continue;
    const gy = ctx.ground(f.x, f.y);
    const mat = signMats[signN++ % signMats.length];
    const sg = new THREE.BoxGeometry(0.06, 2.0, 0.6);
    // the board sticks out from the wall, readable from up and down the street
    add(sg, mat, M(f.x, gy + 4.1 + rnd() * 0.6, f.y, Math.atan2(along.x, along.y)));
  }

  // ---- gutter, drain grates, puddles ----------------------------------------------------------------------------
  const gutterMat = new THREE.MeshStandardMaterial({ color: '#2b2a27', roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  const grateMat = new THREE.MeshStandardMaterial({ color: '#3a3733', roughness: 0.4, metalness: 0.7, polygonOffset: true, polygonOffsetFactor: -3 });
  const wetMat = new THREE.MeshStandardMaterial({ color: '#1d1c1a', roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false });
  for (const sideS of [1, -1]) for (let i = 0; i < path.length - 1; i += 2) {
    const along = dirAt(i), out = new THREE.Vector2(-along.y, along.x).multiplyScalar(sideS);
    const q = path[i].clone().addScaledVector(out, halfW - 0.18);
    const y = ctx.ground(q.x, q.y) + 0.012;
    const g = new THREE.PlaneGeometry(0.3, 1.02); g.rotateX(-Math.PI / 2);
    add(g, i % 14 === 0 ? grateMat : gutterMat, M(q.x, y + (i % 14 === 0 ? 0.002 : 0), q.y, Math.atan2(along.x, along.y)));
  }
  for (let n = 0; n < 7; n++) {
    const i = 10 + Math.floor(rnd() * (path.length - 20)), along = dirAt(i), out = new THREE.Vector2(-along.y, along.x).multiplyScalar(rnd() < 0.5 ? 1 : -1);
    const q = path[i].clone().addScaledVector(out, halfW - 0.6 - rnd() * 1.2);
    const g = new THREE.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2);
    const pp = g.attributes.position as THREE.BufferAttribute;
    for (let k = 1; k < pp.count; k++) { const a = Math.atan2(pp.getZ(k), pp.getX(k)); const w = 0.8 + Math.sin(a * 2 + n) * 0.12 + Math.sin(a * 3 - n * 2) * 0.07; pp.setX(k, pp.getX(k) * w); pp.setZ(k, pp.getZ(k) * w); }
    add(g, wetMat, M(q.x, ctx.ground(q.x, q.y) + 0.018, q.y, rnd() * 3, 0.5 + rnd() * 0.9, 1, 0.35 + rnd() * 0.5));
  }

  // ---- merge everything static -----------------------------------------------------------------------------------
  for (const [mat, gs] of buckets) {
    const g = mergeGeometries(gs, false);
    if (!g) continue;
    const m = new THREE.Mesh(g, mat);
    const transparent = (mat as THREE.MeshStandardMaterial).transparent;
    m.castShadow = !transparent && mat !== gutterMat && mat !== grateMat; m.receiveShadow = true;
    group.add(m);
  }
  fruitAt.forEach((list, k) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(fruitGeo, fruitMats[k], list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true; im.receiveShadow = true;
    group.add(im);
  });
  // baked vendors (a few draw calls each)
  for (const v of vendors) group.add(v.bake());
  // procedural stand-ins for the models, replaced when the real ones load
  const standInFor: Record<string, [THREE.BufferGeometry, THREE.Material]> = {
    plastic_crate_01: [new THREE.BoxGeometry(0.41, 0.26, 0.3).translate(0, 0.13, 0), plasticCols[1]],
    wicker_basket_01: [new THREE.CylinderGeometry(0.2, 0.15, 0.12, 16, 1, true).translate(0, 0.06, 0), new THREE.MeshStandardMaterial({ color: '#b48a4a', roughness: 0.9, side: THREE.DoubleSide })],
    bananas: [new THREE.SphereGeometry(0.12, 10, 8).scale(1.3, 0.5, 0.8).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: '#e8c33a', roughness: 0.6 })],
    food_lychee_01: [new THREE.SphereGeometry(0.02, 8, 6), fruitMats[4]],
    cardboard_box_01: [new THREE.BoxGeometry(0.45, 0.35, 0.35).translate(0, 0.175, 0), new THREE.MeshStandardMaterial({ color: '#b48a5a', roughness: 0.9 })],
  };
  const standIns: Record<string, THREE.InstancedMesh> = {};
  for (const [id, list] of Object.entries(place)) {
    if (!list.length) continue;
    const [g, m] = standInFor[id];
    const im = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = true; im.receiveShadow = true;
    standIn.add(im); standIns[id] = im;
  }
  group.add(standIn);
  group.name = `ถนนต้นแบบ (${preset.id})`;
  ctx.scene.add(group);

  // real models: high setting only, after the first frames
  const loaded: string[] = [];
  const modelTris: Record<string, number> = {};
  const wantModels = ctx.high && !ctx.touch && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (wantModels) {
    setTimeout(() => {
      for (const [id, list] of Object.entries(place)) {
        if (!list.length) continue;
        void template(id).then((t) => {
          if (!t) return;
          group.add(instances(t, list, id !== 'food_lychee_01' && id !== 'bananas'));
          modelTris[id] = Math.round(t.tris);
          standIns[id]?.removeFromParent();
          loaded.push(id);
        });
      }
    }, 2500);
  }

  return {
    group,
    hit(x: number, z: number, r: number) { for (const [hx, hz, hr] of hits) if (Math.abs(hx - x) < hr + r && Math.hypot(hx - x, hz - z) < hr + r) return true; return false; },
    update() {
      const n = ctx.night();
      lanternMat.emissiveIntensity = 0.2 + n * 2.2;
    },
    stats: () => ({ preset: preset.id, length: Math.round(length), stalls: slots.length, vendors: vendors.length, lanterns: lanternAt.length, signs: signN, models: loaded.slice(), modelTris: { ...modelTris }, wantModels, meshes: group.children.length }),
  };
}
