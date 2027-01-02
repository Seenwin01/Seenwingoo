import { adAtlas, ADS, BLADES } from './billboards';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CollisionGrid, hash01, isWallOutline, MeshBuilder, pointInRing, type BuiltCity, type CityData } from './cityGeometry';
import { photoMaterialParams, tileFor, type PhotoSet } from './photo';
import { macroVariation } from './realism';

/*
 * "Town dressing" around Tha Phae Gate — the details that make a Thai street read as real:
 *  - the gate: battlements on the old brick wall, a name plaque, the brick-paved plaza
 *  - shophouse fronts: rolling steel shutters, glass shop fronts, cafés, teak folding doors,
 *    wooden shutters and aluminium windows upstairs, canvas awnings, shop signs, AC units
 *  - concrete power poles with cross-arms, transformers, street lamps and the famous tangle
 *    of sagging power and telecom cables
 *  - a flock of pigeons on the plaza that walk, peck, and scatter into the air when the cat
 *    comes close, then circle and land again
 * Everything is merged or instanced so it costs only a handful of draw calls.
 */

const UP = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface Town {
  group: THREE.Group;
  /** plaza centre + radius (keeps trees off the open square) */
  plaza: [number, number, number] | null;
  update(dt: number, cat: THREE.Vector3, catSpeed: number): void;
  /** 0 = day … 1 = full night: shop interiors, signs and street lamps glow */
  setNight(k: number): void;
  lampPositions: THREE.Vector3[];
  /** ground-floor shop bays: centre on the pavement in front + outward normal (for window-shopping) */
  shopFronts: Array<{ x: number; z: number; nx: number; nz: number; w?: number; tile?: number }>;
  /** the gate opening on the wall's centre line, and the plaza's direction away from it */
  gate: { x: number; z: number; nx: number; nz: number } | null;
  inPlaza(x: number, z: number): boolean;
  stats: { facades: number; billboards: number; blades: number; poles: number; pigeons: number; flying: () => number; birds: () => number[][] };
}

// ---------------------------------------------------------------------------
// Canvas atlases
// ---------------------------------------------------------------------------
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}
const rnd = (i: number) => hash01(i * 7 + 13);

/**
 * 4×3 atlas of 256 px tiles: 0 shutter, 1 glass shop, 2 café, 3 teak doors, 4 teal shutters, 5 brown shutters,
 * 6 aluminium window, 7 louvres, 8–10 = copies of 4–6 whose rooms are lit at night (see nightAtlas)
 */
const ROWS = 3;
function facadeAtlas(): THREE.CanvasTexture {
  const T = 256;
  const [c, g] = canvas(T * 4, T * ROWS);
  const tile = (i: number, draw: (x: number, y: number) => void) => draw((i % 4) * T, Math.floor(i / 4) * T);
  const frame = (x: number, y: number, col: string, w = 10) => { g.fillStyle = col; g.fillRect(x, y, T, w); g.fillRect(x, y + T - w, T, w); g.fillRect(x, y, w, T); g.fillRect(x + T - w, y, w, T); };
  // 0 rolling steel shutter, half raised over a dim interior
  tile(0, (x, y) => {
    g.fillStyle = '#2a2622'; g.fillRect(x, y, T, T);
    for (let k = 0; k < 7; k++) { g.fillStyle = k % 2 ? '#5c4a3a' : '#3b3129'; g.fillRect(x + 20 + k * 32, y + 120, 24, 136 - (k % 3) * 20); } // goods
    for (let r = 0; r < 24; r++) { const v = 150 + (r % 2) * 18 + rnd(r) * 10; g.fillStyle = `rgb(${v},${v},${v + 4})`; g.fillRect(x, y + r * 5, T, 5); }
    g.fillStyle = 'rgba(120,70,30,0.35)'; for (let k = 0; k < 14; k++) g.fillRect(x + rnd(k + 3) * T, y + 10, 3, 90 + rnd(k) * 20); // rust streaks
    g.fillStyle = '#6a6a6e'; g.fillRect(x, y + 118, T, 6);
  });
  // 1 glass shop front with shelves of goods
  tile(1, (x, y) => {
    g.fillStyle = '#d9d3c4'; g.fillRect(x, y, T, T);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 9; k++) { g.fillStyle = ['#c0392b', '#e1a12a', '#2e86c1', '#27ae60', '#8e44ad', '#f4f1de'][Math.floor(rnd(r * 9 + k) * 6)]; g.fillRect(x + 18 + k * 25, y + 40 + r * 52, 18, 30); }
    g.fillStyle = 'rgba(160,190,210,0.28)'; g.fillRect(x, y, T, T);
    const gr = g.createLinearGradient(x, y, x + T, y + T); gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x, y, T, T);
    frame(x, y, '#9aa0a6', 9); g.fillStyle = '#9aa0a6'; g.fillRect(x + T / 2 - 4, y, 8, T);
  });
  // 2 café: warm wooden frame, lit interior, pendant lamps
  tile(2, (x, y) => {
    g.fillStyle = '#5a3a22'; g.fillRect(x, y, T, T);
    const gr = g.createLinearGradient(x, y, x, y + T); gr.addColorStop(0, '#f7d9a0'); gr.addColorStop(1, '#a8733f'); g.fillStyle = gr; g.fillRect(x + 16, y + 16, T - 32, T - 32);
    for (let k = 0; k < 3; k++) { g.fillStyle = '#fff1c4'; g.beginPath(); g.arc(x + 60 + k * 70, y + 60, 10, 0, Math.PI * 2); g.fill(); g.fillStyle = '#3a2615'; g.fillRect(x + 59 + k * 70, y + 16, 2, 36); }
    g.fillStyle = '#4a2f1a'; g.fillRect(x + 30, y + 170, 80, 12); g.fillRect(x + 150, y + 170, 80, 12); // tables
    g.fillStyle = '#5a3a22'; g.fillRect(x + T / 2 - 6, y, 12, T);
  });
  // 3 teak folding doors
  tile(3, (x, y) => {
    for (let k = 0; k < 4; k++) {
      const v = 95 + rnd(k) * 25; g.fillStyle = `rgb(${v},${v * 0.6},${v * 0.35})`; g.fillRect(x + k * 64, y, 64, T);
      g.strokeStyle = 'rgba(40,20,8,0.7)'; g.lineWidth = 4; g.strokeRect(x + k * 64 + 8, y + 14, 48, 100); g.strokeRect(x + k * 64 + 8, y + 132, 48, 110);
      for (let l = 0; l < 30; l++) { g.fillStyle = 'rgba(60,30,10,0.12)'; g.fillRect(x + k * 64 + rnd(l + k * 30) * 64, y, 1, T); }
    }
  });
  // 4/5 wooden shutters (teal, brown) in a plaster reveal
  const shutters = (i: number, col: string, dark: string) => tile(i, (x, y) => {
    g.fillStyle = '#2b2620'; g.fillRect(x, y, T, T);
    for (const half of [0, 1]) {
      g.fillStyle = col; g.fillRect(x + 14 + half * 116, y + 14, 112, T - 28);
      g.fillStyle = dark; for (let r = 0; r < 20; r++) g.fillRect(x + 22 + half * 116, y + 24 + r * 11, 96, 4);
    }
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, y, T, 40);
    frame(x, y, '#cfc6b4', 10);
  });
  shutters(4, '#3f8f86', '#2b6a63');
  shutters(5, '#7a4b2a', '#5a341c');
  // 6 aluminium sliding window, sky reflection + curtain
  tile(6, (x, y) => {
    const gr = g.createLinearGradient(x, y, x, y + T); gr.addColorStop(0, '#9fb8cc'); gr.addColorStop(1, '#4b5d6b'); g.fillStyle = gr; g.fillRect(x, y, T, T);
    g.fillStyle = 'rgba(240,230,210,0.55)'; g.fillRect(x + 20, y + 20, 70, T - 40);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.moveTo(x + 150, y); g.lineTo(x + 200, y); g.lineTo(x + 110, y + T); g.lineTo(x + 60, y + T); g.fill();
    frame(x, y, '#b8bcc0', 12); g.fillStyle = '#b8bcc0'; g.fillRect(x + T / 2 - 5, y, 10, T);
  });
  // 7 green louvres (ventilation blocks typical of old shophouses)
  tile(7, (x, y) => {
    g.fillStyle = '#d8d2c2'; g.fillRect(x, y, T, T);
    for (let r = 0; r < 6; r++) for (let k = 0; k < 6; k++) { g.fillStyle = '#3c4a3a'; g.fillRect(x + 16 + k * 38, y + 16 + r * 38, 30, 30); g.fillStyle = '#8fa07e'; g.fillRect(x + 20 + k * 38, y + 20 + r * 38, 22, 10); }
  });
  // lit twins look identical by day
  for (const [src, dst] of [[4, 8], [5, 9], [6, 10]]) g.drawImage(c, (src % 4) * T, Math.floor(src / 4) * T, T, T, (dst % 4) * T, Math.floor(dst / 4) * T, T, T);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Emissive atlas: what glows after dark (shop interiors, café, gaps in shutters, curtained windows). */
function nightAtlas(): THREE.CanvasTexture {
  const T = 256;
  const [c, g] = canvas(T * 4, T * ROWS);
  g.fillStyle = '#000'; g.fillRect(0, 0, T * 4, T * ROWS);
  const at = (i: number) => [(i % 4) * T, Math.floor(i / 4) * T] as const;
  const warm = (x: number, y: number, w: number, h: number, a = 1) => {
    const gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, `rgba(255,214,150,${a})`); gr.addColorStop(1, `rgba(255,170,90,${a * 0.75})`);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  };
  { const [x, y] = at(0); warm(x + 10, y + 124, T - 20, T - 130, 0.35); }       // half-open shutter: lit shop inside
  { const [x, y] = at(1); g.fillStyle = 'rgba(235,245,255,0.95)'; g.fillRect(x + 10, y + 10, T - 20, T - 20); } // glass shop: cool white
  { const [x, y] = at(2); warm(x + 16, y + 16, T - 32, T - 32, 1); }            // café: warm
  { const [x, y] = at(3); for (let k = 1; k < 4; k++) { g.fillStyle = 'rgba(255,190,110,0.6)'; g.fillRect(x + k * 64 - 2, y + 10, 4, T - 20); } } // light through the door gaps
  { const [x, y] = at(8); for (const half of [0, 1]) for (let r = 0; r < 20; r++) { g.fillStyle = 'rgba(255,200,130,0.85)'; g.fillRect(x + 22 + half * 116, y + 28 + r * 11, 96, 5); } }
  { const [x, y] = at(9); for (const half of [0, 1]) for (let r = 0; r < 20; r++) { g.fillStyle = 'rgba(255,190,120,0.8)'; g.fillRect(x + 22 + half * 116, y + 28 + r * 11, 96, 5); } }
  { const [x, y] = at(10); warm(x + 14, y + 14, T - 28, T - 28, 0.9); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Shop signs (fictional, generic Thai shop types): 8 rows of 512×128 */
const SIGNS: Array<[string, string, string, string]> = [
  ['ร้านกาแฟ', 'COFFEE', '#2f4f3e', '#f4e9d0'],
  ['ข้าวซอย', 'KHAO SOI', '#b8342a', '#fff4dc'],
  ['เกสต์เฮาส์', 'GUEST HOUSE', '#1f4e79', '#ffffff'],
  ['นวดแผนไทย', 'THAI MASSAGE', '#6b2e6b', '#fbe9ff'],
  ['ของที่ระลึก', 'SOUVENIR', '#c98a1b', '#2b1a05'],
  ['ก๋วยเตี๋ยว', 'NOODLES', '#f2c230', '#5a1a0a'],
  ['ผ้าไหม ผ้าฝ้าย', 'SILK & COTTON', '#7a1f2b', '#ffe9c9'],
  ['มินิมาร์ท', 'MINI MART', '#e9eef2', '#0f5b8a'],
];
function signAtlas(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128 * SIGNS.length);
  SIGNS.forEach(([th, en, bg, fg], i) => {
    const y = i * 128;
    g.fillStyle = bg; g.fillRect(0, y, 512, 128);
    g.strokeStyle = fg; g.lineWidth = 6; g.globalAlpha = 0.5; g.strokeRect(8, y + 8, 496, 112); g.globalAlpha = 1;
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 56px "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif'; g.fillText(th, 256, y + 54);
    g.font = 'bold 22px Arial, sans-serif'; g.fillText(en, 256, y + 102);
    // weathering
    g.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 0; k < 30; k++) g.fillRect(rnd(i * 50 + k) * 512, y + 112 + rnd(k) * 14, 2, 10);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function plaqueTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 192);
  g.fillStyle = '#3b2414'; g.fillRect(0, 0, 512, 192);
  g.strokeStyle = '#c9a45c'; g.lineWidth = 8; g.strokeRect(12, 12, 488, 168);
  g.fillStyle = '#e8c77a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 80px "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif'; g.fillText('ประตูท่าแพ', 256, 82);
  g.font = 'bold 30px Georgia, serif'; g.fillText('THA PHAE GATE', 256, 148);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// atlas UV rects
const tileUV = (i: number): [number, number, number, number] => {
  const x = (i % 4) / 4, y = 1 - (Math.floor(i / 4) + 1) / ROWS;
  return [x + 0.002, y + 0.003, x + 0.248, y + 1 / ROWS - 0.003];
};
const signUV = (i: number): [number, number, number, number] => [0, 1 - (i + 1) / SIGNS.length, 1, 1 - i / SIGNS.length];

/** Upright quad on a wall: base corners p0→p1 (along the wall), offset out along n, from y0 to y1. */
function wallQuad(mb: MeshBuilder, p0: THREE.Vector3, p1: THREE.Vector3, n: THREE.Vector3, y0: number, y1: number, off: number, uv: [number, number, number, number], col = new THREE.Color(1, 1, 1)) {
  const a = p0.clone().addScaledVector(n, off), b = p1.clone().addScaledVector(n, off);
  const [u0, v0, u1, v1] = uv;
  // seen from the street, p0→p1 runs right-to-left, so map u backwards to keep text readable
  mb.quad(V(a.x, y0, a.z), V(b.x, y0, b.z), V(b.x, y1, b.z), V(a.x, y1, a.z), n, col, [[u1, v0], [u0, v0], [u0, v1], [u1, v1]]);
}

// ---------------------------------------------------------------------------
export function dressTown(data: CityData, city: BuiltCity, grid: CollisionGrid, high: boolean, photo: PhotoSet | null, spawnHint: THREE.Vector2): Town {
  const group = new THREE.Group();
  const updaters: Array<(dt: number, cat: THREE.Vector3, v: number) => void> = [];
  let plaza: Town['plaza'] = null;
  let gateInfo: Town['gate'] = null;
  const shopFronts: Town['shopFronts'] = [];

  // ---- gate + plaza --------------------------------------------------------
  const gate = data.p.find(([, , n]) => /ประตูท่าแพ|tha\s*phae\s*gate/i.test(n));
  let plazaRect: { c: THREE.Vector2; d: THREE.Vector2; n: THREE.Vector2; hl: number; hw: number } | null = null;
  if (gate) {
    // the wall runs along the longest city-wall edge within 40 m of the gate
    let best: { d: THREE.Vector2; len: number; a: THREE.Vector2 } | null = null;
    for (const line of data.cw)
      for (let i = 0; i < line.length - 2; i += 2) {
        const a = new THREE.Vector2(line[i], line[i + 1]), b = new THREE.Vector2(line[i + 2], line[i + 3]);
        const len = a.distanceTo(b);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        if (mid.distanceTo(new THREE.Vector2(gate[0], gate[1])) > 60 + len / 2) continue;
        if (!best || len > best.len) best = { d: b.clone().sub(a).normalize(), len, a };
      }
    if (best) {
      const d = best.d;
      let n = new THREE.Vector2(-d.y, d.x);
      const g0 = new THREE.Vector2(gate[0], gate[1]);
      // centre line of the wall through the gate
      const t = g0.clone().sub(best.a).dot(d);
      const onLine = best.a.clone().addScaledVector(d, t);
      if (n.dot(spawnHint.clone().sub(onLine)) < 0) n = n.negate(); // plaza faces the spawn side (outside the old city)
      // wall half thickness: step out from the centre line until free
      let half = 1.5;
      for (let s = 0; s < 8; s += 0.25) {
        const p = onLine.clone().addScaledVector(n, s);
        if (!grid.blocked(p.x, p.y, 0) && !grid.blocked(p.x + d.x * 12, p.y + d.y * 12, 0) && !grid.blocked(p.x - d.x * 12, p.y - d.y * 12, 0)) { half = s; break; }
      }
      const depth = 24, width = 48;
      const c = onLine.clone().addScaledVector(n, half + depth / 2);
      plazaRect = { c, d, n, hl: width / 2, hw: depth / 2 };
      gateInfo = { x: onLine.x, z: onLine.y, nx: n.x, nz: n.y };
      plaza = [c.x, c.y, Math.max(depth, width) / 2 + 2];

      // brick paving
      const mb = new MeshBuilder(3);
      const corner = (sa: number, sb: number) => {
        const p = c.clone().addScaledVector(d, sa * width / 2).addScaledVector(n, sb * depth / 2);
        return V(p.x, 0.035, p.y);
      };
      const white = new THREE.Color(1, 1, 1);
      mb.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), UP, white);
      const pave = new THREE.Mesh(
        mb.build(),
        photo
          ? (tileFor(photo.paving, 3), macroVariation(new THREE.MeshStandardMaterial({ ...photoMaterialParams(photo.paving, 0.8), color: new THREE.Color().setRGB(2.5, 2.0, 1.8) }), 6, 0.16, 0.04))
          : new THREE.MeshStandardMaterial({ color: '#9a6f5a', roughness: 0.9 })
      );
      pave.receiveShadow = high;
      group.add(pave);

      // name plaque on the plaza face of the wall, beside the opening
      const face = onLine.clone().addScaledVector(n, half + 0.06).addScaledVector(d, 7);
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.2), new THREE.MeshStandardMaterial({ map: plaqueTexture(), roughness: 0.5, metalness: 0.1 }));
      plaque.position.set(face.x, 2.6, face.y);
      plaque.lookAt(face.x + n.x, 2.6, face.y + n.y);
      group.add(plaque);
    }
  }
  const inPlaza = (x: number, z: number, pad = 0) => {
    if (!plazaRect) return false;
    const p = new THREE.Vector2(x, z).sub(plazaRect.c);
    return Math.abs(p.dot(plazaRect.d)) < plazaRect.hl + pad && Math.abs(p.dot(plazaRect.n)) < plazaRect.hw + pad;
  };

  // ---- battlements along the city wall --------------------------------------
  {
    const merlons: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const addRow = (x0: number, z0: number, x1: number, z1: number, inset: THREE.Vector2) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 4) return;
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      q.setFromAxisAngle(UP, yaw);
      const step = 1.8;
      for (let s = step / 2; s < len - 0.5; s += step) {
        const x = x0 + ((x1 - x0) * s) / len + inset.x, z = z0 + ((z1 - z0) * s) / len + inset.y;
        merlons.push(m.compose(V(x, 5.2 + 0.45, z), q, V(0.45, 0.9, 0.95)).clone());
      }
    };
    for (const line of data.cw) {
      const closed = isWallOutline(line);
      const n = line.length / 2;
      for (let i = 0; i < n - 1; i++) {
        const x0 = line[i * 2], z0 = line[i * 2 + 1], x1 = line[i * 2 + 2], z1 = line[i * 2 + 3];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.1) continue;
        const nx = (z1 - z0) / len, nz = -(x1 - x0) / len;
        if (closed) {
          // parapet sits just inside the outline edge; which side is "inside" depends on winding
          const mid = new THREE.Vector2((x0 + x1) / 2, (z0 + z1) / 2);
          const inside = pointInRing(mid.x - nx * 0.5, mid.y - nz * 0.5, line) ? -1 : 1;
          addRow(x0, z0, x1, z1, new THREE.Vector2(nx * 0.3 * inside, nz * 0.3 * inside));
        } else {
          addRow(x0, z0, x1, z1, new THREE.Vector2(nx * 1.5, nz * 1.5));
          addRow(x0, z0, x1, z1, new THREE.Vector2(-nx * 1.5, -nz * 1.5));
        }
      }
    }
    if (merlons.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = photo
        ? new THREE.MeshStandardMaterial({ ...photoMaterialParams(photo.brick, 1), color: new THREE.Color().setRGB(1.05, 1.0, 0.98) })
        : new THREE.MeshStandardMaterial({ color: '#9c5a3c', roughness: 0.9 });
      const im = new THREE.InstancedMesh(geo, mat, merlons.length);
      merlons.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = im.receiveShadow = high;
      group.add(im);
    }
  }

  // ---- shophouse fronts -----------------------------------------------------
  const centre = gate ? new THREE.Vector2(gate[0], gate[1]) : spawnHint.clone();
  const facadeMb = new MeshBuilder(1), signMb = new MeshBuilder(1), awnMb = new MeshBuilder(1), acMb = new MeshBuilder(1);
  // billboards on upper floors and vertical blade signs (fictional brands, billboards.ts)
  const adMb = new MeshBuilder(1);
  const ads = adAtlas();
  let billboards = 0, blades = 0;
  const frameCol = new THREE.Color('#2b2d30');
  let facades = 0;
  const awningCols = ['#2f7d4f', '#b23a2e', '#1f5f99', '#d98c1f', '#e6e1d3', '#6b3f8c'].map((c) => new THREE.Color(c));
  // ---- depth on the fronts: pilasters, window hoods/sills, balconies, roof parapets, water tanks ----
  const detailMb = acMb;
  /** box against a wall: from `along0` to `along1` on the wall line, `out0`..`out1` metres out, y0..y1 high */
  const wallBox = (ox: number, oz: number, dir: THREE.Vector3, nrm: THREE.Vector3, along0: number, along1: number, out0: number, out1: number, y0: number, y1: number, col: THREE.Color) => {
    const P = (al: number, o: number, y: number) => V(ox + dir.x * al + nrm.x * o, y, oz + dir.z * al + nrm.z * o);
    const dark = col.clone().multiplyScalar(0.82), under = col.clone().multiplyScalar(0.62);
    detailMb.quad(P(along0, out1, y0), P(along1, out1, y0), P(along1, out1, y1), P(along0, out1, y1), nrm, col); // front
    detailMb.quad(P(along0, out0, y1), P(along0, out1, y1), P(along1, out1, y1), P(along1, out0, y1), UP, col.clone().multiplyScalar(1.05)); // top
    if (y0 > 0.2) detailMb.quad(P(along0, out0, y0), P(along1, out0, y0), P(along1, out1, y0), P(along0, out1, y0), UP.clone().negate(), under); // underside
    detailMb.quad(P(along0, out0, y0), P(along0, out1, y0), P(along0, out1, y1), P(along0, out0, y1), dir.clone().negate(), dark);
    detailMb.quad(P(along1, out1, y0), P(along1, out0, y0), P(along1, out0, y1), P(along1, out1, y1), dir, dark);
  };
  const concrete = new THREE.Color('#d9d3c6'), trimCol = new THREE.Color('#c9c1b0'), steel = new THREE.Color('#c3c8cc'), rail = new THREE.Color('#3a3936');
  const tanked = new Set<number>();
  city.footprints.forEach((f, fi) => {
    const cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2;
    if (Math.hypot(cx - centre.x, cz - centre.y) > 190) return;
    const ring = f.ring;
    const n = ring.length / 2;
    const floors = Math.max(1, Math.floor(f.h / 3.2));
    for (let i = 0; i < n; i++) {
      const x0 = ring[i * 2], z0 = ring[i * 2 + 1], j = (i + 1) % n;
      const x1 = ring[j * 2], z1 = ring[j * 2 + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 3) continue;
      const nrm = V((z1 - z0) / len, 0, -(x1 - x0) / len);
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      // only street-facing walls get a shop front (road or plaza within 9 m)
      let facing = false;
      for (let s = 1.5; s <= 9 && !facing; s += 1.5) {
        const px = mx + nrm.x * s, pz = mz + nrm.z * s;
        if (grid.onRoad(px, pz) || inPlaza(px, pz)) facing = true;
        else if (grid.blocked(px, pz, 0)) break;
      }
      if (!facing) continue;
      facades++;
      const bays = Math.max(1, Math.round(len / 3.8));
      const bw = len / bays;
      const dir = V((x1 - x0) / len, 0, (z1 - z0) / len);
      const seed = fi * 31 + i * 7;
      const awnCol = awningCols[Math.floor(rnd(seed) * awningCols.length)];
      const tint = concrete.clone().multiplyScalar(0.9 + rnd(seed + 401) * 0.15);
      // pilasters between the bays, floor to roof
      for (let b = 0; b <= bays; b++) wallBox(x0, z0, dir, nrm, b * bw - 0.13, b * bw + 0.13, 0, 0.1, 0, f.h, tint.clone().multiplyScalar(0.96));
      // a parapet along the roof edge, with a cap
      if (f.h > 3.5) {
        wallBox(x0, z0, dir, nrm, 0, len, 0, 0.16, f.h, f.h + 0.7, tint);
        wallBox(x0, z0, dir, nrm, -0.05, len + 0.05, -0.05, 0.22, f.h + 0.7, f.h + 0.8, trimCol);
      }
      // a continuous floor ledge at every storey line: the Thai shophouse "กันสาด" rhythm
      for (let fl = 1; fl < floors; fl++) wallBox(x0, z0, dir, nrm, 0, len, 0, 0.32, fl * 3.2 - 0.08, fl * 3.2 + 0.06, trimCol);
      // a stainless water tank on a stand on some roofs (once per building)
      if (f.h > 3.5 && !tanked.has(fi) && rnd(seed + 77) < 0.45) {
        tanked.add(fi);
        const tx = cx + (rnd(seed + 78) - 0.5) * (f.maxX - f.minX) * 0.4, tz = cz + (rnd(seed + 79) - 0.5) * (f.maxZ - f.minZ) * 0.4;
        const ty = f.h + 1.0, tr = 0.55, th = 1.15;
        const seg = 10;
        for (let k = 0; k < seg; k++) {
          const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
          const p0 = V(tx + Math.cos(a0) * tr, 0, tz + Math.sin(a0) * tr), p1 = V(tx + Math.cos(a1) * tr, 0, tz + Math.sin(a1) * tr);
          const nn = V(Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2));
          detailMb.quad(V(p0.x, ty, p0.z), V(p1.x, ty, p1.z), V(p1.x, ty + th, p1.z), V(p0.x, ty + th, p0.z), nn, steel.clone().multiplyScalar(0.85 + 0.15 * Math.max(0, nn.x)));
          detailMb.tri(V(tx, ty + th + 0.12, tz), V(p0.x, ty + th, p0.z), V(p1.x, ty + th, p1.z), UP, steel);
        }
        // stand: four legs
        for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const lxp = tx + lx * tr * 0.6, lzp = tz + lz * tr * 0.6;
          wallBox(lxp, lzp, V(1, 0, 0), V(0, 0, 1), -0.04, 0.04, -0.04, 0.04, f.h + 0.8, ty, rail);
        }
        wallBox(tx - tr * 0.7, tz - tr * 0.7, V(1, 0, 0), V(0, 0, 1), 0, tr * 1.4, 0, tr * 1.4, ty - 0.08, ty, rail);
        // a TV antenna mast beside it now and then
        if (rnd(seed + 80) < 0.5) {
          const ax = tx + tr + 0.6, az = tz;
          wallBox(ax, az, V(1, 0, 0), V(0, 0, 1), -0.025, 0.025, -0.025, 0.025, f.h + 0.8, f.h + 3.6, rail);
          for (let k = 0; k < 4; k++) wallBox(ax, az, V(1, 0, 0), V(0, 0, 1), -0.5 + k * 0.08, 0.5 - k * 0.08, -0.015, 0.015, f.h + 2.6 + k * 0.25, f.h + 2.63 + k * 0.25, rail);
        }
      }
      for (let b = 0; b < bays; b++) {
        const s0 = b * bw + 0.25, s1 = (b + 1) * bw - 0.25;
        const p0 = V(x0, 0, z0).addScaledVector(dir, s0), p1 = V(x0, 0, z0).addScaledVector(dir, s1);
        const k = rnd(seed + b * 3);
        // ground floor: shutter / glass shop / café / teak doors
        const gTile = k < 0.32 ? 0 : k < 0.66 ? 1 : k < 0.82 ? 2 : 3;
        wallQuad(facadeMb, p0, p1, nrm, 0.06, Math.min(2.75, f.h - 0.3), 0.03, tileUV(gTile));
        if (gTile !== 0 || rnd(seed + b * 29) < 0.5) {
          const mid = p0.clone().lerp(p1, 0.5).addScaledVector(nrm, 1.3);
          // the pavement spot in front of the shop must be off the carriageway, or nothing is placed there
          if (grid.offRoad(mid.x, mid.z, 0.4))
          shopFronts.push({ x: mid.x, z: mid.z, nx: nrm.x, nz: nrm.z, w: s1 - s0, tile: gTile });
        }
        // canvas awning on ~60 % of bays + shop sign above it
        // the awning stops 0.3 m short of the kerb line (it never hangs over the carriageway)
        let reach = 1.15;
        for (const t of [0, 0.5, 1]) {
          const px = p0.x + (p1.x - p0.x) * t, pz = p0.z + (p1.z - p0.z) * t;
          for (let d = 0.2; d <= reach; d += 0.1) if (!grid.offRoad(px + nrm.x * d, pz + nrm.z * d, 0.3)) { reach = d - 0.1; break; }
        }
        if (rnd(seed + b * 5) < 0.6 && f.h > 3.2 && reach >= 0.5) {
          const a0 = p0.clone().addScaledVector(nrm, 0.03), a1 = p1.clone().addScaledVector(nrm, 0.03);
          const o0 = a0.clone().addScaledVector(nrm, reach), o1 = a1.clone().addScaledVector(nrm, reach);
          const slope = V(nrm.x, 0.35, nrm.z).normalize();
          const top = 2.95, low = 2.55;
          awnMb.quad(V(a0.x, top, a0.z), V(a1.x, top, a1.z), V(o1.x, low, o1.z), V(o0.x, low, o0.z), slope, awnCol, [[0, 1], [1, 1], [1, 0], [0, 0]]);
          awnMb.quad(V(o0.x, low, o0.z), V(o1.x, low, o1.z), V(o1.x, low - 0.22, o1.z), V(o0.x, low - 0.22, o0.z), nrm, awnCol.clone().multiplyScalar(0.85), [[0, 1], [1, 1], [1, 0], [0, 0]]);
        }
        if (rnd(seed + b * 11) < 0.55 && f.h > 3.5) {
          wallQuad(signMb, p0, p1, nrm, 2.98, 3.6, 0.08, signUV(Math.floor(rnd(seed + b * 13) * SIGNS.length)));
        }
        // a vertical blade sign on the pilaster at the start of this bay (Chinese-Thai shophouse style)
        if (b > 0 && floors >= 2 && f.h > 6.6 && rnd(seed + b * 71) < 0.14) {
          const w0 = V(x0, 0, z0).addScaledVector(dir, b * bw);
          const a0 = w0.clone().addScaledVector(nrm, 0.18), a1 = w0.clone().addScaledVector(nrm, 0.98);
          const [u0, v0, u1, v1] = ads.bladeUV(Math.floor(rnd(seed + b * 73) * BLADES.length));
          const y0 = 3.9, y1 = Math.min(f.h - 0.3, 6.5);
          const white = new THREE.Color(1, 1, 1);
          adMb.quad(V(a0.x, y0, a0.z), V(a1.x, y0, a1.z), V(a1.x, y1, a1.z), V(a0.x, y1, a0.z), dir, white, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
          adMb.quad(V(a1.x, y0, a1.z), V(a0.x, y0, a0.z), V(a0.x, y1, a0.z), V(a1.x, y1, a1.z), dir.clone().negate(), white, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
          wallBox(x0, z0, dir, nrm, b * bw - 0.03, b * bw + 0.03, 0.1, 1.0, y1, y1 + 0.06, frameCol);
          blades++;
        }
        // upper floors: windows, some with an AC unit below
        for (let fl = 1; fl < floors; fl++) {
          const y = fl * 3.2;
          // now and then this floor of the bay carries a billboard instead of a window (more often at the top)
          if (bw > 2.4 && rnd(seed + b * 61 + fl * 13) < (fl === floors - 1 ? 0.24 : 0.1)) {
            const q0 = V(x0, 0, z0).addScaledVector(dir, s0 + 0.05), q1 = V(x0, 0, z0).addScaledVector(dir, s1 - 0.05);
            wallBox(x0, z0, dir, nrm, s0, s1, 0, 0.09, y + 0.45, y + 2.75, frameCol);
            wallQuad(adMb, q0, q1, nrm, y + 0.55, y + 2.65, 0.1, ads.adUV(Math.floor(rnd(seed + b * 67 + fl) * ADS.length)));
            billboards++;
            continue;
          }
          const w = Math.min(1.7, bw - 0.9);
          const c0 = (s0 + s1) / 2 - w / 2;
          const q0 = V(x0, 0, z0).addScaledVector(dir, c0), q1 = V(x0, 0, z0).addScaledVector(dir, c0 + w);
          const wk = rnd(seed + b * 17 + fl * 5);
          let wTile = wk < 0.3 ? 4 : wk < 0.55 ? 5 : wk < 0.85 ? 6 : 7;
          if (wTile !== 7 && rnd(seed + b * 23 + fl * 3) < 0.45) wTile += 4; // this room has its light on after dark
          wallQuad(facadeMb, q0, q1, nrm, y + 0.85, y + 2.55, 0.03, tileUV(wTile));
          // window surround: sill, lintel, and a concrete sun hood above
          wallBox(x0, z0, dir, nrm, c0 - 0.12, c0 + w + 0.12, 0, 0.16, y + 0.75, y + 0.86, trimCol);
          wallBox(x0, z0, dir, nrm, c0 - 0.1, c0 + w + 0.1, 0, 0.07, y + 2.55, y + 2.68, trimCol);
          if (rnd(seed + b * 41 + fl) < 0.6) wallBox(x0, z0, dir, nrm, c0 - 0.3, c0 + w + 0.3, 0, 0.55, y + 2.78, y + 2.86, tint);
          // a balcony with a solid parapet on about a third of the upper floors
          if (rnd(seed + b * 43 + fl * 7) < 0.33 && bw > 2.6) {
            const bo = 0.95;
            wallBox(x0, z0, dir, nrm, s0, s1, 0, bo, y - 0.02, y + 0.12, tint); // slab
            wallBox(x0, z0, dir, nrm, s0, s1, bo - 0.08, bo, y + 0.12, y + 1.0, tint.clone().multiplyScalar(0.97)); // front parapet
            wallBox(x0, z0, dir, nrm, s0, s0 + 0.08, 0.1, bo - 0.08, y + 0.12, y + 1.0, tint.clone().multiplyScalar(0.9));
            wallBox(x0, z0, dir, nrm, s1 - 0.08, s1, 0.1, bo - 0.08, y + 0.12, y + 1.0, tint.clone().multiplyScalar(0.9));
            wallBox(x0, z0, dir, nrm, s0, s1, bo - 0.1, bo + 0.02, y + 1.0, y + 1.06, trimCol); // coping
          }
          if (rnd(seed + b * 19 + fl) < 0.3) {
            // AC condenser: grey box hung under the window
            const a = q1.clone().addScaledVector(dir, 0.1).addScaledVector(nrm, 0.03);
            const bx = a.clone().addScaledVector(dir, 0.8);
            const out = nrm.clone().multiplyScalar(0.32);
            const y0 = y + 0.2, y1 = y + 0.75;
            const grey = new THREE.Color('#d7d9d6');
            const P = (p: THREE.Vector3, yy: number, o = false) => V(p.x + (o ? out.x : 0), yy, p.z + (o ? out.z : 0));
            acMb.quad(P(a, y0, true), P(bx, y0, true), P(bx, y1, true), P(a, y1, true), nrm, grey);
            acMb.quad(P(a, y1), P(bx, y1), P(bx, y1, true), P(a, y1, true), UP, grey);
            acMb.quad(P(a, y0), P(a, y0, true), P(a, y1, true), P(a, y1), dir.clone().negate(), grey.clone().multiplyScalar(0.85));
            acMb.quad(P(bx, y0, true), P(bx, y0), P(bx, y1), P(bx, y1, true), dir, grey.clone().multiplyScalar(0.85));
          }
        }
      }
    }
  });
  const facadeMat = new THREE.MeshStandardMaterial({ map: facadeAtlas(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1, emissive: '#ffffff', emissiveMap: nightAtlas(), emissiveIntensity: 0 });
  const signTex = signAtlas();
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55, emissive: '#ffffff', emissiveMap: signTex, emissiveIntensity: 0 });
  facadeMat.userData.noWet = signMat.userData.noWet = true;
  const awnTex = (() => {
    const [c, g] = canvas(64, 64);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(0,0,0,0.13)'; for (let k = 0; k < 4; k++) g.fillRect(k * 16, 0, 8, 64); // canvas stripes
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); return t;
  })();
  const awnMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: awnTex, roughness: 0.85, side: THREE.DoubleSide });
  awnMat.userData.noWet = true;
  const acMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const adMat = new THREE.MeshStandardMaterial({ map: ads.tex, roughness: 0.5, emissive: '#ffffff', emissiveMap: ads.tex, emissiveIntensity: 0.04 });
  adMat.userData.noWet = true;
  for (const [mb, mat] of [[facadeMb, facadeMat], [signMb, signMat], [awnMb, awnMat], [acMb, acMat], [adMb, adMat]] as const) {
    if (mb.empty) continue;
    const mesh = new THREE.Mesh(mb.build(), mat);
    mesh.castShadow = high && mat !== facadeMat;
    mesh.receiveShadow = high;
    group.add(mesh);
  }

  // ---- power poles, cables, lamps ---------------------------------------------
  const poles: Array<{ p: THREE.Vector3; yaw: number; road: number; side: number }> = [];
  const lampPositions: THREE.Vector3[] = [];
  let bulbMat: THREE.MeshStandardMaterial | null = null;
  let poolMat: THREE.MeshBasicMaterial | null = null;
  data.r.forEach(([line, width, kind], ri) => {
    if (kind !== 0 && kind !== 1) return;
    let acc = 14;
    const side = ri % 2 ? 1 : -1;
    for (let i = 0; i < line.length / 2 - 1; i++) {
      const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      let s = 0;
      while (acc + (len - s) >= 30) {
        s += 30 - acc; acc = 0;
        const px = ax + dx * s + -dz * side * (width / 2 + 0.9), pz = az + dz * s + dx * side * (width / 2 + 0.9);
        if (Math.hypot(px - centre.x, pz - centre.y) > 230) continue;
        if (grid.blocked(px, pz, 0.3) || grid.onRoad(px, pz) || inPlaza(px, pz, 1)) continue;
        if (poles.some((q) => Math.hypot(q.p.x - px, q.p.z - pz) < 6)) continue;
        poles.push({ p: V(px, 0, pz), yaw: Math.atan2(dx, dz), road: ri, side });
      }
      acc += len - s;
    }
  });
  if (poles.length) {
    const concrete = new THREE.MeshStandardMaterial({ color: '#a9a7a0', roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#3a3b3d', roughness: 0.6, metalness: 0.3 });
    const poleGeo = (() => {
      const shaft = new THREE.CylinderGeometry(0.11, 0.17, 9, 6); shaft.translate(0, 4.5, 0);
      const arm1 = new THREE.BoxGeometry(1.8, 0.12, 0.12); arm1.translate(0, 8.4, 0);
      const arm2 = new THREE.BoxGeometry(1.4, 0.1, 0.1); arm2.translate(0, 7.8, 0);
      const parts = [shaft, arm1, arm2];
      for (const x of [-0.8, -0.3, 0.3, 0.8]) { const ins = new THREE.CylinderGeometry(0.05, 0.06, 0.2, 6); ins.translate(x, 8.56, 0); parts.push(ins); }
      return mergeGeometries(parts.map((g) => g.toNonIndexed()));
    })();
    const trafoGeo = (() => {
      const a = new THREE.CylinderGeometry(0.32, 0.32, 0.9, 10); a.translate(0.38, 6.6, 0.25);
      const b = new THREE.CylinderGeometry(0.32, 0.32, 0.9, 10); b.translate(-0.38, 6.6, 0.25);
      const shelf = new THREE.BoxGeometry(1.6, 0.1, 0.7); shelf.translate(0, 6.1, 0.25);
      return mergeGeometries([a, b, shelf].map((g) => g.toNonIndexed()));
    })();
    const lampGeo = (() => {
      const arm = new THREE.CylinderGeometry(0.04, 0.04, 2.0, 5); arm.rotateX(Math.PI / 2); arm.translate(0, 7.0, 1.0);
      const head = new THREE.BoxGeometry(0.28, 0.12, 0.6); head.translate(0, 6.95, 2.05);
      return mergeGeometries([arm, head].map((g) => g.toNonIndexed()));
    })();
    const bulbGeo = new THREE.BoxGeometry(0.22, 0.04, 0.5); bulbGeo.translate(0, 6.88, 2.05);
    const pm = new THREE.InstancedMesh(poleGeo, concrete, poles.length);
    const trafos = poles.filter((_, i) => i % 4 === 1);
    const lamps = poles.filter((_, i) => i % 2 === 0);
    const tm = new THREE.InstancedMesh(trafoGeo, dark, Math.max(1, trafos.length));
    const lm = new THREE.InstancedMesh(lampGeo, dark, Math.max(1, lamps.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
    // cross-arms (local x) run across the road
    poles.forEach((p, i) => pm.setMatrixAt(i, m.compose(p.p, q.setFromAxisAngle(UP, p.yaw), one)));
    trafos.forEach((p, i) => tm.setMatrixAt(i, m.compose(p.p, q.setFromAxisAngle(UP, p.yaw), one)));
    // lamp arms reach out over the road
    lamps.forEach((p, i) => lm.setMatrixAt(i, m.compose(p.p, q.setFromAxisAngle(UP, p.yaw + (p.side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI), one)));
    tm.count = trafos.length; lm.count = lamps.length;
    for (const im of [pm, tm, lm]) { im.castShadow = high; group.add(im); }
    // glowing lamp lenses and the pool of light they throw on the road (visible after dark)
    bulbMat = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffd59a', emissiveIntensity: 0, roughness: 0.3 });
    const bm = new THREE.InstancedMesh(bulbGeo, bulbMat, Math.max(1, lamps.length));
    const poolTex = (() => {
      const [c, g] = canvas(128, 128);
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.45, 'rgba(255,190,120,0.45)'); gr.addColorStop(1, 'rgba(255,170,100,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const poolGeo = new THREE.PlaneGeometry(10, 10); poolGeo.rotateX(-Math.PI / 2);
    const pl = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, lamps.length));
    lamps.forEach((p, i) => {
      const yaw = p.yaw + (p.side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI;
      q.setFromAxisAngle(UP, yaw);
      bm.setMatrixAt(i, m.compose(p.p, q, one));
      const head = V(0, 0, 2.05).applyQuaternion(q).add(p.p);
      lampPositions.push(head.clone().setY(6.8));
      pl.setMatrixAt(i, m.compose(head.setY(0.09), new THREE.Quaternion(), one));
    });
    bm.count = pl.count = lamps.length;
    pl.renderOrder = 2;
    group.add(bm, pl);

    // cables: sagging catenaries between neighbouring poles of the same road
    const wpos: number[] = [];
    const sagLine = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
      const N = 10;
      let prev = a;
      for (let k = 1; k <= N; k++) {
        const t = k / N;
        const p = a.clone().lerp(b, t);
        p.y -= sag * 4 * t * (1 - t);
        wpos.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        prev = p;
      }
    };
    for (let i = 0; i < poles.length; i++)
      for (let j = i + 1; j < poles.length; j++) {
        const A = poles[i], B = poles[j];
        if (A.road !== B.road) continue;
        const dist = A.p.distanceTo(B.p);
        if (dist > 42) continue;
        const across = (p: typeof A) => V(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
        const ax = across(A), bx = across(B);
        for (const o of [-0.8, -0.3, 0.3, 0.8]) sagLine(A.p.clone().addScaledVector(ax, o).setY(8.62), B.p.clone().addScaledVector(bx, o).setY(8.62), 0.5);
        // the telecom tangle: many loose cables at 5–6.5 m with uneven sag
        for (let k = 0; k < 7; k++) {
          const h = 5.2 + rnd(i * 13 + k) * 1.3, o = (rnd(i * 7 + k) - 0.5) * 0.5;
          sagLine(A.p.clone().addScaledVector(ax, o).setY(h), B.p.clone().addScaledVector(bx, o).setY(h + (rnd(j + k) - 0.5) * 0.4), 0.6 + rnd(k + i) * 0.9);
        }
      }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#1b1b1d' })));
    grid.addTrees(poles.map((p) => [p.p.x, p.p.z, 0]));
  }

  // ---- pigeons ----------------------------------------------------------------
  const flock = makePigeons(plazaRect, grid, high);
  if (flock) {
    flock.group.name = 'นกพิราบ (moving)';
    group.add(flock.group);
    updaters.push(flock.update);
  }

  return {
    group,
    plaza,
    update: (dt, cat, v) => { for (const u of updaters) u(dt, cat, v); },
    setNight: (k) => {
      facadeMat.emissiveIntensity = k * 1.1;
      signMat.emissiveIntensity = k * 0.55;
      adMat.emissiveIntensity = 0.04 + k * 0.6;
      if (bulbMat) bulbMat.emissiveIntensity = k * 6;
      if (poolMat) poolMat.opacity = k * 0.75;
    },
    lampPositions,
    shopFronts,
    gate: gateInfo,
    inPlaza: (x, z) => inPlaza(x, z),
    stats: { facades, billboards, blades, poles: poles.length, pigeons: flock?.count ?? 0, flying: () => flock?.flying() ?? 0, birds: () => flock?.birds() ?? [] },
  };
}

// ---------------------------------------------------------------------------
// Pigeons
// ---------------------------------------------------------------------------
function pigeonGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const col = (g: THREE.BufferGeometry, c: string, c2?: string) => {
    const a = new THREE.Color(c), b = new THREE.Color(c2 || c);
    const p = g.attributes.position as THREE.BufferAttribute;
    const arr = new Float32Array(p.count * 3);
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < p.count; i++) { minY = Math.min(minY, p.getY(i)); maxY = Math.max(maxY, p.getY(i)); }
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) - minY) / (maxY - minY || 1);
      const k = a.clone().lerp(b, t);
      arr.set([k.r, k.g, k.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g.toNonIndexed());
  };
  const body = new THREE.SphereGeometry(0.1, 12, 8); body.scale(0.85, 0.8, 1.45); body.translate(0, 0.16, 0); col(body, '#7d8593', '#a3aab6');
  const neck = new THREE.SphereGeometry(0.06, 10, 8); neck.scale(1, 1.2, 1); neck.translate(0, 0.24, 0.09); col(neck, '#4f7f6a', '#7b5d8c'); // iridescent green → purple
  const head = new THREE.SphereGeometry(0.045, 10, 8); head.translate(0, 0.3, 0.13); col(head, '#8d95a3');
  const beak = new THREE.ConeGeometry(0.012, 0.04, 6); beak.rotateX(Math.PI / 2); beak.translate(0, 0.295, 0.18); col(beak, '#3a3434');
  const cere = new THREE.SphereGeometry(0.01, 6, 4); cere.translate(0, 0.305, 0.163); col(cere, '#f0eeea');
  const tail = new THREE.BoxGeometry(0.11, 0.02, 0.14); tail.translate(0, 0.15, -0.19); tail.rotateX(-0.15); col(tail, '#3e434c', '#596070');
  for (const sx of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.009, 6, 4); eye.translate(sx * 0.035, 0.31, 0.14); col(eye, '#d9651c');
    const leg = new THREE.CylinderGeometry(0.008, 0.008, 0.08, 4); leg.translate(sx * 0.03, 0.045, 0.01); col(leg, '#c9606a');
  }
  const bodyGeo = mergeGeometries(parts);
  bodyGeo.computeVertexNormals();
  // wing: hinged at x = 0 (shoulder), spans out along +x, with two dark wing bars
  const wing = new THREE.BufferGeometry();
  const wpos = [0, 0, 0.08, 0.3, 0, 0.0, 0.26, 0, -0.14, 0, 0, -0.12];
  wing.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
  wing.setIndex([0, 1, 2, 0, 2, 3]);
  const wc = new THREE.Color('#8a92a0'), tip = new THREE.Color('#3d424b');
  wing.setAttribute('color', new THREE.Float32BufferAttribute([wc.r, wc.g, wc.b, tip.r, tip.g, tip.b, tip.r, tip.g, tip.b, wc.r, wc.g, wc.b], 3));
  wing.computeVertexNormals();
  return { bodyGeo, wing };
}

interface Bird {
  p: THREE.Vector3; yaw: number; state: 0 | 1 | 2; // 0 ground, 1 flying away/circling, 2 landing
  t: number; target: THREE.Vector3; vel: THREE.Vector3; flap: number; peck: number; walk: number; delay: number; circle: number;
}

function makePigeons(rect: { c: THREE.Vector2; d: THREE.Vector2; n: THREE.Vector2; hl: number; hw: number } | null, grid: CollisionGrid, high: boolean) {
  if (!rect) return null;
  const N = 36, S = 1.5;
  const { bodyGeo, wing } = pigeonGeometry();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const wmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  const bodies = new THREE.InstancedMesh(bodyGeo, mat, N);
  const wl = new THREE.InstancedMesh(wing, wmat, N), wr = new THREE.InstancedMesh(wing, wmat, N);
  bodies.castShadow = high;
  const group = new THREE.Group();
  group.add(bodies, wl, wr);
  const spot = (seed: number) => {
    for (let k = 0; k < 20; k++) {
      const a = (hash01(seed * 17 + k) - 0.5) * 2 * (rect.hl - 2), b = (hash01(seed * 29 + k + 5) - 0.5) * 2 * (rect.hw - 2);
      const p = rect.c.clone().addScaledVector(rect.d, a).addScaledVector(rect.n, b);
      if (!grid.blocked(p.x, p.y, 0.3)) return V(p.x, 0.04, p.y);
    }
    return V(rect.c.x, 0.04, rect.c.y);
  };
  // pigeons gather in a few loose groups
  const birds: Bird[] = [];
  for (let i = 0; i < N; i++) {
    const g = spot(Math.floor(i / 9) + 1);
    const p = g.add(V((hash01(i * 3) - 0.5) * 5, 0, (hash01(i * 5) - 0.5) * 5));
    birds.push({ p, yaw: hash01(i) * 6.28, state: 0, t: hash01(i + 9) * 3, target: p.clone(), vel: V(0, 0, 0), flap: 0, peck: hash01(i * 11) * 2, walk: 0, delay: -1, circle: hash01(i * 13) * 6.28 });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = V(S, S, S);
  const wingM = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  const centre = V(rect.c.x, 0, rect.c.y);
  let clock = 0;
  const flying = () => birds.filter((b) => b.state !== 0).length;

  const update = (dt: number, cat: THREE.Vector3, v: number) => {
    dt = Math.min(dt, 0.1);
    clock += dt;
    const fear = v > 3 ? 7 : 3.6;
    birds.forEach((b, i) => {
      const dCat = Math.hypot(b.p.x - cat.x, b.p.z - cat.z);
      if (b.state === 0) {
        if (dCat < fear && b.delay < 0) b.delay = 0;
        if (b.delay >= 0) {
          b.delay -= dt;
          if (b.delay <= 0) {
            // take off away from the cat, and alarm the neighbours
            b.state = 1; b.t = 0; b.delay = -1;
            const away = V(b.p.x - cat.x, 0, b.p.z - cat.z).normalize();
            b.vel.copy(away).multiplyScalar(4.5).setY(4.2);
            for (const o of birds) if (o !== b && o.state === 0 && o.delay < 0 && o.p.distanceTo(b.p) < 5) o.delay = 0.05 + hash01(clock * 100 + i) * 0.35;
          }
        } else {
          // wander, bob the head while walking, peck at crumbs
          b.t -= dt;
          if (b.t <= 0) {
            b.t = 1.5 + hash01(clock + i) * 3;
            b.target.copy(b.p).add(V((hash01(clock * 3 + i) - 0.5) * 3, 0, (hash01(clock * 7 + i) - 0.5) * 3));
          }
          const to = V(b.target.x - b.p.x, 0, b.target.z - b.p.z);
          const dist = to.length();
          if (dist > 0.15) {
            const want = Math.atan2(to.x, to.z);
            b.yaw += Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw)) * Math.min(1, dt * 5);
            const step = Math.min(dist, 0.45 * dt);
            const nx = b.p.x + Math.sin(b.yaw) * step, nz = b.p.z + Math.cos(b.yaw) * step;
            if (!grid.blocked(nx, nz, 0.15)) { b.p.x = nx; b.p.z = nz; }
            else b.t = 0;
            b.walk += dt * 9;
          } else b.peck -= dt;
          if (b.peck < -0.35) b.peck = 0.8 + hash01(clock + i * 3) * 2.2;
        }
      } else if (b.state === 1) {
        // climb out, then circle above the plaza
        b.t += dt;
        b.flap += dt * 26;
        if (b.t < 1.2) {
          b.vel.y = Math.max(1.5, b.vel.y - dt * 2);
          b.p.addScaledVector(b.vel, dt);
        } else {
          b.circle += dt * 0.7;
          const r = 11 + (i % 5);
          const goal = centre.clone().add(V(Math.cos(b.circle) * r, 8 + (i % 4), Math.sin(b.circle) * r));
          b.vel.lerp(goal.sub(b.p).multiplyScalar(0.9), Math.min(1, dt * 1.5));
          b.p.addScaledVector(b.vel, dt);
          if (b.t > 6 + (i % 5)) {
            b.state = 2;
            // land somewhere on the plaza far from the cat
            let best = spot(i + Math.floor(clock));
            for (let k = 0; k < 6; k++) { const s = spot(i * 7 + k + Math.floor(clock)); if (s.distanceTo(cat) > best.distanceTo(cat)) best = s; }
            b.target.copy(best);
          }
        }
        b.yaw = Math.atan2(b.vel.x, b.vel.z);
      } else {
        // glide down to the landing spot, flaring at the end
        b.flap += dt * 14;
        const to = b.target.clone().sub(b.p);
        const dist = to.length();
        b.vel.lerp(to.normalize().multiplyScalar(Math.min(5, dist * 1.4 + 0.5)), Math.min(1, dt * 2));
        b.p.addScaledVector(b.vel, dt);
        b.yaw = Math.atan2(b.vel.x, b.vel.z);
        if (dist < 0.25 || b.p.y <= 0.04) { b.p.y = 0.04; b.state = 0; b.t = 0.5; b.vel.set(0, 0, 0); }
        if (Math.hypot(b.p.x - cat.x, b.p.z - cat.z) < fear && b.p.y < 2) { b.state = 1; b.t = 0.5; b.vel.setY(3.5); }
      }
      // pose
      const onGround = b.state === 0;
      const pitch = onGround ? (b.peck < 0 ? 0.55 * Math.sin(Math.min(1, -b.peck / 0.35) * Math.PI) : 0) : -0.15 + Math.max(-0.4, Math.min(0.4, -b.vel.y * 0.08));
      const bob = onGround ? Math.abs(Math.sin(b.walk)) * 0.012 : 0;
      e.set(pitch, b.yaw, 0, 'YXZ');
      m.compose(V(b.p.x, b.p.y + bob, b.p.z), q.setFromEuler(e), sc);
      bodies.setMatrixAt(i, m);
      // wings: folded on the ground, flapping in the air
      const flapA = Math.sin(b.flap) * 0.9 + (b.state === 2 ? 0.2 : 0);
      for (const [im, sx] of [[wl, 1], [wr, -1]] as const) {
        wingM.makeTranslation(sx * 0.045, 0.21, 0.02);
        if (onGround) {
          // folded: swept back along the body, resting on the back
          wingM.multiply(tmp.makeRotationY(sx * 1.42));
          wingM.multiply(tmp.makeRotationZ(sx * -0.2));
        } else {
          wingM.multiply(tmp.makeRotationZ(sx * flapA));
        }
        if (sx < 0) wingM.multiply(tmp.makeScale(-1, 1, 1));
        im.setMatrixAt(i, tmp.multiplyMatrices(m, wingM));
      }
    });
    bodies.instanceMatrix.needsUpdate = true;
    wl.instanceMatrix.needsUpdate = true;
    wr.instanceMatrix.needsUpdate = true;
  };
  update(0, V(1e6, 0, 1e6), 0);
  return { group, update, count: N, flying, birds: () => birds.map((b) => [b.p.x, b.p.y, b.p.z, b.state]) };
}
