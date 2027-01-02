/**
 * Mini-games that earn coins, and a cat shop to spend them in.
 *
 *  - 🏁 Race track round the gate plaza: challenge a soi dog or another cat (five rivals, each unlocks the next),
 *    checkpoints, laps, countdown, prize money, best times on a scoreboard. Decorated with Lanna tung flags,
 *    bunting, a start/finish arch and a chequered line.
 *  - 🐟 Fish hunt: collect 12 dried fish (ปลาทู) round the plaza and park in 60 seconds.
 *  - 🦋 Butterflies over the park: pounce or jump to catch one.
 *  - ⚽ Takraw goals pay a little (a daily cap).
 *  - 🛍️ Cat shop: a race snack (speed boost) and things to wear (collar with bell, pha sin scarf, bow, ngob hat,
 *    jasmine garland).
 *
 * In-game coins only (the shared city wallet); saved in this browser under city_* keys, separate from the
 * main game's profile and progress.
 */
import * as THREE from 'three';
import { Cat } from './cat';
import { wallet, fmt } from './wallet';
import type { CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';
import type { CitySound } from './audio';
import type { Fx } from './fx';
import { cityEvents, cityCollect, cityFeel } from './events';

export interface GameHost {
  scene: THREE.Scene;
  grid: CollisionGrid;
  town: Town;
  ground: (x: number, z: number) => number;
  /** static obstacles besides buildings (stalls, props, park furniture, dogs) */
  solid: (x: number, z: number, r: number) => boolean;
  sound: CitySound;
  fx: Fx;
  high: boolean;
  touch: boolean;
  cat: Cat;
  parkCentre: THREE.Vector2 | null;
  spawn: THREE.Vector2;
  addLabel: (text: string, x: number, y: number, z: number, bg: string) => void;
  teleport: (x: number, z: number, heading: number) => void;
  zone: string;
}
export interface CatState { pos: THREE.Vector3; airborne: boolean; catY: number; heading: number }

// ---------------------------------------------------------------------------------------------------------------
// storage
// ---------------------------------------------------------------------------------------------------------------
function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
const today = () => new Date().toLocaleDateString('sv');

// ---------------------------------------------------------------------------------------------------------------
// rivals and shop items
// ---------------------------------------------------------------------------------------------------------------
interface Rival { id: string; name: string; kind: 'dog' | 'cat'; coat: string; speed: number; fee: number; prize: number; blurb: string }
export const RIVALS: Rival[] = [
  { id: 'dang', name: 'เจ้าด่าง', kind: 'dog', coat: '#c9955a', speed: 5.4, fee: 0, prize: 80, blurb: 'หมาซอยขี้เซา วิ่งช้าแต่ใจสู้' },
  { id: 'som', name: 'ส้มจี๊ด', kind: 'cat', coat: 'red', speed: 6.0, fee: 20, prize: 150, blurb: 'แมวส้มประจำตลาด ตัวเบา' },
  { id: 'toob', name: 'ไอ้ตูบ', kind: 'dog', coat: '#2b2724', speed: 6.45, fee: 40, prize: 250, blurb: 'หมาดำเฝ้าประตูท่าแพ ขายาว' },
  { id: 'mek', name: 'ดำเมฆ', kind: 'cat', coat: 'black', speed: 6.8, fee: 60, prize: 400, blurb: 'แมวดำวัดพันเตา เร็วมาก' },
  { id: 'manee', name: 'ขาวมณี', kind: 'cat', coat: 'white', speed: 7.15, fee: 100, prize: 800, blurb: 'แชมป์เมือง ต้องกินปลาทูแห้งก่อนวิ่งถึงจะชนะ' },
];

interface Item { id: string; name: string; price: number; slot: 'head' | 'neck' | 'snack'; note: string }
export const ITEMS: Item[] = [
  { id: 'snack', name: '🐟 ปลาทูแห้ง', price: 50, slot: 'snack', note: 'กินก่อนวิ่งแข่ง วิ่งเร็วขึ้น 8% (ใช้ได้ 1 ครั้ง)' },
  { id: 'collar', name: '🔔 ปลอกคอกระดิ่ง', price: 300, slot: 'neck', note: 'ปลอกคอแดง กระดิ่งทอง' },
  { id: 'bow', name: '🎀 โบว์สีชมพู', price: 400, slot: 'head', note: 'ติดข้างหู' },
  { id: 'scarf', name: '🧣 ผ้าพันคอลายผ้าซิ่น', price: 500, slot: 'neck', note: 'ลายผ้าซิ่นตีนจกล้านนา' },
  { id: 'ngob', name: '👒 งอบจิ๋ว', price: 800, slot: 'head', note: 'หมวกชาวนาสานไม้ไผ่' },
  { id: 'garland', name: '🌼 พวงมาลัยมะลิ', price: 1200, slot: 'neck', note: 'มะลิร้อยกับดาวเรือง' },
];

// ---------------------------------------------------------------------------------------------------------------
// small canvas textures
// ---------------------------------------------------------------------------------------------------------------
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function checkerTex() {
  return canvasTex(128, 32, (g) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#f4f1ea' : '#1b1b1b'; g.fillRect(x * 8, y * 8, 8, 8); }
  });
}
function bannerTex() {
  return canvasTex(512, 96, (g) => {
    g.fillStyle = '#8e1f16'; g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#d4af53'; g.fillRect(0, 6, 512, 5); g.fillRect(0, 85, 512, 5);
    for (let x = 0; x < 512; x += 24) { g.beginPath(); g.moveTo(x, 11); g.lineTo(x + 12, 22); g.lineTo(x + 24, 11); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('🏁 สนามวิ่งแข่งท่าแพ 🏁', 256, 52);
  });
}
/** Lanna tung: a long narrow temple flag with bands, little stepped pagodas and a fringe */
function tungTex(seed: number) {
  const pal = [['#c8102e', '#f2c14e'], ['#f2c14e', '#7a1f8c'], ['#ffffff', '#c8102e'], ['#1f6fb2', '#f2c14e'], ['#2e8b57', '#ffffff']][seed % 5];
  return canvasTex(64, 256, (g) => {
    g.fillStyle = pal[0]; g.fillRect(0, 0, 64, 256);
    g.fillStyle = pal[1];
    for (let y = 12; y < 236; y += 36) {
      g.fillRect(0, y, 64, 4);
      g.beginPath(); g.moveTo(32, y + 8); g.lineTo(46, y + 28); g.lineTo(18, y + 28); g.fill(); // little chedi
      g.fillRect(28, y + 4, 8, 6);
    }
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 240, 4, 16); // fringe
  });
}
function scarfTex() {
  return canvasTex(256, 32, (g) => {
    g.fillStyle = '#7a1f3d'; g.fillRect(0, 0, 256, 32);
    g.fillStyle = '#d4af53'; g.fillRect(0, 3, 256, 3); g.fillRect(0, 26, 256, 3);
    g.fillStyle = '#1e5d6b';
    for (let x = 0; x < 256; x += 16) { g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 8, 9); g.lineTo(x + 16, 16); g.lineTo(x + 8, 23); g.fill(); }
    g.fillStyle = '#f2c14e';
    for (let x = 8; x < 256; x += 16) g.fillRect(x - 1, 15, 2, 2);
  });
}
function strawTex() {
  return canvasTex(128, 128, (g) => {
    g.fillStyle = '#c9a35d'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 128; i += 4) {
      g.strokeStyle = i % 8 ? '#b38a45' : '#dcbb78'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 128); g.stroke();
      g.beginPath(); g.moveTo(i, 128); g.lineTo(i + 64, 0); g.stroke();
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// accessories (head-local metres: +z = face, +y = up)
// ---------------------------------------------------------------------------------------------------------------
export function makeAccessory(id: string): THREE.Object3D | null {
  const g = new THREE.Group();
  const std = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
  // the neck ring sits behind the jaw, tilted with the neck
  const neckRing = (radius: number, tube: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 40), mat);
    m.position.set(0, -0.042, -0.022);
    m.rotation.x = Math.PI / 2 - 0.62;
    m.scale.set(1, 1.08, 1);
    m.castShadow = true;
    return m;
  };
  if (id === 'collar') {
    const ring = neckRing(0.05, 0.0045, std('#b3202a', { roughness: 0.5 }));
    g.add(ring);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 16, 12), std('#e0b545', { metalness: 0.9, roughness: 0.25 }));
    bell.position.set(0, -0.078, 0.02);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0012, 0.004), std('#3a2a10'));
    slot.position.set(0, -0.082, 0.027);
    g.add(bell, slot);
  } else if (id === 'scarf') {
    const t = scarfTex(); t.wrapS = THREE.RepeatWrapping;
    const mat = std('#ffffff', { map: t, roughness: 0.85 });
    g.add(neckRing(0.05, 0.011, mat));
    // the knot and two tails hanging at the front
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), mat);
    knot.position.set(0.012, -0.08, 0.02);
    g.add(knot);
    for (const [x, rz] of [[0.004, 0.25], [0.02, -0.15]]) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.04, 0.004), mat);
      tail.position.set(x, -0.1, 0.022); tail.rotation.z = rz; tail.rotation.x = -0.3;
      g.add(tail);
    }
  } else if (id === 'garland') {
    const ring = new THREE.Group();
    const white = std('#f6f3e6', { roughness: 0.7 }), gold = std('#f0a21a', { roughness: 0.7 }), green = std('#3b7a35');
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.SphereGeometry(i % 6 === 0 ? 0.009 : 0.0065, 8, 6), i % 6 === 0 ? gold : white);
      b.position.set(Math.cos(a) * 0.052, Math.sin(a) * 0.056, 0);
      ring.add(b);
    }
    ring.position.set(0, -0.042, -0.022);
    ring.rotation.x = Math.PI / 2 - 0.62;
    g.add(ring);
    // a tassel of marigold and green at the front
    const tas = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.03, 8), green);
    tas.position.set(0, -0.11, 0.024); tas.rotation.x = Math.PI;
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), gold);
    top.position.set(0, -0.092, 0.024);
    g.add(tas, top);
  } else if (id === 'bow') {
    const mat = std('#f07aa8', { roughness: 0.5 });
    for (const s of [1, -1]) {
      const loop = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.024, 12), mat);
      loop.rotation.z = (s * Math.PI) / 2;
      loop.position.set(s * 0.012, 0, 0);
      g.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), mat);
    g.add(knot);
    g.position.set(0.03, 0.05, 0.008);
    g.rotation.set(0.2, 0.3, -0.5);
  } else if (id === 'ngob') {
    const straw = strawTex(); straw.wrapS = straw.wrapT = THREE.RepeatWrapping;
    const mat = std('#ffffff', { map: straw, roughness: 0.9, side: THREE.DoubleSide });
    const brim = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.03, 28, 1, true), mat);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 0.024, 20), mat);
    crown.position.y = 0.018;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0025, 6, 24), std('#8e1f16'));
    band.rotation.x = Math.PI / 2; band.position.y = 0.01;
    g.add(brim, crown, band);
    for (const m of [brim, crown]) m.castShadow = true;
    g.position.set(0, 0.062, -0.012);
    g.rotation.x = -0.2;
  } else return null;
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// a running soi dog (rigid parts, gallop cycle)
// ---------------------------------------------------------------------------------------------------------------
class DogRunner {
  readonly root = new THREE.Group();
  private legs: Array<{ hip: THREE.Group; knee: THREE.Group; front: boolean; side: number }> = [];
  private body: THREE.Group;
  private head: THREE.Group;
  private tail: THREE.Group;
  private ears: THREE.Mesh[] = [];
  private phase = 0;
  constructor(colour: string) {
    const coat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.92 });
    const light = new THREE.MeshStandardMaterial({ color: new THREE.Color(colour).lerp(new THREE.Color('#efe2cc'), 0.55), roughness: 0.92 });
    const dark = new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.5 });
    const sph = (r: number, m: THREE.Material, sx: number, sy: number, sz: number) => {
      const o = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m); o.scale.set(sx, sy, sz); o.castShadow = true; return o;
    };
    this.body = new THREE.Group();
    this.body.position.y = 0.5;
    this.root.add(this.body);
    const torso = sph(0.5, coat, 0.3, 0.3, 0.72); this.body.add(torso);
    const chest = sph(0.5, light, 0.24, 0.24, 0.3); chest.position.set(0, -0.05, 0.22); this.body.add(chest);
    const belly = sph(0.5, light, 0.22, 0.14, 0.45); belly.position.set(0, -0.09, -0.02); this.body.add(belly);
    // head on a neck
    this.head = new THREE.Group();
    this.head.position.set(0, 0.16, 0.36);
    this.body.add(this.head);
    const neck = sph(0.5, coat, 0.16, 0.2, 0.2); neck.position.set(0, -0.06, -0.06); this.head.add(neck);
    const skull = sph(0.5, coat, 0.2, 0.18, 0.22); skull.position.set(0, 0.03, 0.03); this.head.add(skull);
    const snout = sph(0.5, light, 0.1, 0.09, 0.17); snout.position.set(0, -0.01, 0.15); this.head.add(snout);
    const nose = sph(0.5, dark, 0.04, 0.03, 0.03); nose.position.set(0, 0.015, 0.235); this.head.add(nose);
    const jaw = sph(0.5, light, 0.08, 0.04, 0.13); jaw.position.set(0, -0.045, 0.12); this.head.add(jaw);
    for (const s of [1, -1]) {
      const eye = sph(0.5, dark, 0.025, 0.025, 0.02); eye.position.set(s * 0.055, 0.06, 0.12); this.head.add(eye);
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.11, 8), coat);
      ear.position.set(s * 0.065, 0.13, 0.0); ear.rotation.z = -s * 0.25; ear.castShadow = true;
      this.head.add(ear); this.ears.push(ear);
    }
    // legs: hip → knee → paw
    const legDefs: Array<[number, boolean]> = [[1, true], [-1, true], [1, false], [-1, false]];
    for (const [side, front] of legDefs) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.1, -0.05, front ? 0.22 : -0.24);
      this.body.add(hip);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(front ? 0.045 : 0.06, 0.16, 4, 8), front ? light : coat);
      upper.position.y = -0.1; upper.castShadow = true; hip.add(upper);
      const knee = new THREE.Group(); knee.position.y = -0.2; hip.add(knee);
      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.16, 4, 8), light);
      lower.position.y = -0.1; lower.castShadow = true; knee.add(lower);
      const paw = sph(0.5, light, 0.07, 0.04, 0.09); paw.position.set(0, -0.2, 0.02); knee.add(paw);
      this.legs.push({ hip, knee, front, side });
    }
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.08, -0.34);
    this.body.add(this.tail);
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.26, 4, 8), coat);
    tail.position.set(0, 0.0, -0.13); tail.rotation.x = Math.PI / 2; tail.castShadow = true;
    this.tail.add(tail);
  }
  /** speed in m/s */
  update(dt: number, speed: number, t: number) {
    const run = Math.min(1, speed / 5);
    const freq = 1.2 + speed * 0.42; // strides per second
    this.phase += dt * freq * Math.PI * 2;
    const ph = this.phase;
    // rotary gallop: fronts and hinds a little out of step, the body rocks and stretches
    this.body.position.y = 0.5 + Math.abs(Math.sin(ph)) * 0.05 * run;
    this.body.rotation.x = Math.sin(ph) * 0.09 * run;
    this.head.rotation.x = -Math.sin(ph) * 0.12 * run - 0.05;
    for (const L of this.legs) {
      const off = (L.front ? 0 : Math.PI * 0.9) + (L.side > 0 ? 0 : 0.5);
      const a = Math.sin(ph + off);
      L.hip.rotation.x = a * (L.front ? 0.75 : 0.85) * run;
      L.knee.rotation.x = (L.front ? -1 : 1) * Math.max(0, Math.cos(ph + off)) * 0.9 * run;
    }
    this.tail.rotation.x = 0.35 + Math.sin(ph * 2) * 0.15 * run;
    this.tail.rotation.y = Math.sin(t * 7) * 0.35;
    for (const e of this.ears) e.rotation.x = -0.5 * run;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// the games
// ---------------------------------------------------------------------------------------------------------------
const CSS = `
#gameHud { position: fixed; left: 50%; top: 64px; transform: translateX(-50%); z-index: 6; padding: 8px 16px; font-size: 15px; display: none; text-align: center; }
#gameHud b { color: var(--gold); }
#gameHud .big { font-size: 46px; font-weight: 800; color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,0.6); }
#gamePanel { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 9; width: min(420px, 94vw); max-height: 80vh; overflow: auto; padding: 14px 16px; display: none; }
#gamePanel h3 { margin: 0 0 4px; font-size: 16px; color: var(--gold); }
#gamePanel .sub { font-size: 12px; color: var(--muted); margin-bottom: 8px; }
#gamePanel .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; }
#gamePanel .row small { display: block; color: var(--muted); font-size: 11px; }
#gamePanel .btn[disabled] { opacity: 0.45; cursor: default; }
#gamePanel .close { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: var(--muted); font-size: 20px; cursor: pointer; }
#gameToast { position: fixed; left: 50%; top: 30%; transform: translateX(-50%); z-index: 10; padding: 10px 18px; font-size: 15px; text-align: center; opacity: 0; transition: opacity 0.3s; pointer-events: none; max-width: 90vw; }
#gameToast.on { opacity: 1; }
#gameToast b { color: var(--gold); }
@media (max-width: 640px) { #gameHud { top: 54px; font-size: 13px; } #gameHud .big { font-size: 38px; } }
`;

type RaceState = 'idle' | 'count' | 'run' | 'done';

export class Games {
  readonly group = new THREE.Group();
  /** the race loop (closed), its cumulative lengths */
  private route: THREE.Vector2[] = [];
  private cum: number[] = [];
  private loopLen = 0;
  private laps = 2;
  private start = new THREE.Vector2();
  private startHeading = 0;
  private fishSpot = new THREE.Vector2();
  private hits: Array<[number, number, number]> = [];
  private flags: THREE.Object3D[] = [];
  // race
  private race: RaceState = 'idle';
  private rival: Rival | null = null;
  private rivalObj: THREE.Object3D | null = null;
  private rivalCat: Cat | null = null;
  private rivalDog: DogRunner | null = null;
  private rivalCache = new Map<string, { obj: THREE.Object3D; cat: Cat | null; dog: DogRunner | null }>();
  private rivalS = 0;
  private rivalV = 0;
  private rivalDone = -1;
  private next = 1; // index of the checkpoint the player must reach next (1 … N*laps, then the finish = N*laps)
  private raceT = 0;
  private countT = 0;
  private boost = 1;
  private doneT = 0;
  private cpRing: THREE.Mesh;
  private cpBeam: THREE.Mesh;
  private board: { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D } | null = null;
  // fish hunt
  private fish: Array<{ mesh: THREE.Object3D; x: number; z: number; got: boolean }> = [];
  private fishT = -1;
  private fishGot = 0;
  private fishTemplate: THREE.Object3D;
  // butterflies
  private flies: Array<{ obj: THREE.Group; wings: THREE.Mesh[]; home: THREE.Vector2; y: number; seed: number; away: number; x: number; z: number; h: number }> = [];
  private caught = load<number>('city_butterflies', 0);
  // progress + shop
  private won = new Set<string>(load<string[]>('city_race_won', []));
  private best = load<Record<string, number>>('city_race_best', {});
  private owned = new Set<string>(load<string[]>('city_cat_items', []));
  private wear = load<Record<string, string | null>>('city_cat_wear', { head: null, neck: null });
  private snacks = load<number>('city_snacks', 0);
  private goalDay = load<{ day: string; n: number }>('city_goal_pay', { day: today(), n: 0 });
  // ui
  private hud: HTMLDivElement;
  private panel: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastT = 0;
  private near: 'race' | 'fish' | null = null;
  private time = 0;
  private hostHeading = 0;
  panelOpen = false;
  onTravel: (() => void) | null = null;
  onFestival: (() => void) | null = null;
  /** false where no running track fits (no open square) */
  enabled = true;
  // racing friends online (a relay room on the server)
  private ws: WebSocket | null = null;
  private room = '';
  private myId = 0;
  private peers = new Map<number, { name: string; coat: string; cat: Cat; x: number; z: number; h: number; s: number; p: number; fin: number }>();
  private online = false;
  private sendT = 0;
  myName = load<string>('city_racer_name', `แมว${Math.floor(100 + Math.random() * 900)}`);

  constructor(private host: GameHost) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.hud = document.createElement('div'); this.hud.id = 'gameHud'; this.hud.className = 'panel'; document.body.appendChild(this.hud);
    this.panel = document.createElement('div'); this.panel.id = 'gamePanel'; this.panel.className = 'panel'; document.body.appendChild(this.panel);
    this.toastEl = document.createElement('div'); this.toastEl.id = 'gameToast'; this.toastEl.className = 'panel'; document.body.appendChild(this.toastEl);
    this.panel.addEventListener('click', (e) => this.onPanelClick(e));
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.group.name = this.group.name || 'มินิเกม (games)';
    host.scene.add(this.group);

    // checkpoint marker: a glowing ring on the ground and a soft beam of light
    this.cpRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.1, 40), new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.cpRing.rotation.x = -Math.PI / 2;
    this.cpBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 5, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.cpRing.visible = this.cpBeam.visible = false;
    this.group.add(this.cpRing, this.cpBeam);

    this.fishTemplate = this.makeFish();
    this.buildTrack();
    this.buildButterflies();
    this.applyWear();
    save('city_racer_name', this.myName);
    const code = new URLSearchParams(location.search).get('race');
    if (code && this.enabled) setTimeout(() => { this.connect(code); this.openOnline(); }, 1500);
  }

  // ---- building ---------------------------------------------------------------------------------------------
  private clear(x: number, z: number, r: number) {
    const h = this.host;
    return !h.grid.blocked(x, z, r) && !h.grid.onRoad(x, z) && !h.grid.onRoad(x + r, z) && !h.grid.onRoad(x - r, z) && !h.grid.onRoad(x, z + r) && !h.grid.onRoad(x, z - r) && !h.solid(x, z, r);
  }

  private buildTrack() {
    const h = this.host;
    const pl = h.town.plaza;
    const c0 = pl ? new THREE.Vector2(pl[0], pl[1]) : (h.parkCentre ?? h.spawn).clone();
    const R = pl ? pl[2] : 36;
    // the open, car-free part of the square: centre the loop on the middle of it
    const open: THREE.Vector2[] = [];
    for (let x = -R; x <= R; x += 1.5) for (let z = -R; z <= R; z += 1.5) {
      const px = c0.x + x, pz = c0.y + z;
      if (x * x + z * z < R * R && (!pl || h.town.inPlaza(px, pz)) && this.clear(px, pz, 1.2)) open.push(new THREE.Vector2(px, pz));
    }
    const centre = c0.clone();
    if (open.length) {
      const avg = open.reduce((acc, v) => acc.add(v), new THREE.Vector2()).divideScalar(open.length);
      centre.copy(open.reduce((best, v) => (v.distanceTo(avg) < best.distanceTo(avg) ? v : best), open[0]));
    }
    const N = 16;
    const inside = (x: number, z: number) => (pl ? h.town.inPlaza(x, z) || Math.hypot(x - centre.x, z - centre.y) < R * 0.5 : true);
    let radii: number[] = [];
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      let r = 2;
      while (r < R * 1.2 && this.clear(centre.x + Math.cos(a) * r, centre.y + Math.sin(a) * r, 0.9) && inside(centre.x + Math.cos(a) * r, centre.y + Math.sin(a) * r)) r += 0.5;
      radii.push(Math.max(3, r - 2.2));
    }
    // smooth: no sudden spikes in the loop
    for (let it = 0; it < 3; it++) radii = radii.map((r, k) => Math.min(r, (radii[(k + N - 1) % N] + radii[(k + 1) % N]) / 2 + 1.5));
    const pts = () => radii.map((r, k) => new THREE.Vector2(centre.x + Math.cos((k / N) * Math.PI * 2) * r, centre.y + Math.sin((k / N) * Math.PI * 2) * r));
    // make every straight between checkpoints runnable
    for (let it = 0; it < 12; it++) {
      const p = pts();
      let bad = false;
      for (let k = 0; k < N; k++) {
        const a = p[k], b = p[(k + 1) % N];
        const n = Math.ceil(a.distanceTo(b) / 0.5);
        for (let i = 0; i <= n; i++) {
          const x = a.x + ((b.x - a.x) * i) / n, z = a.y + ((b.y - a.y) * i) / n;
          if (!this.clear(x, z, 0.5)) { radii[k] *= 0.9; radii[(k + 1) % N] *= 0.9; bad = true; break; }
        }
      }
      if (!bad) break;
    }
    this.route = pts();
    // start where the loop comes closest to the spawn (the gate side)
    let s0 = 0;
    for (let k = 1; k < N; k++) if (this.route[k].distanceTo(h.spawn) < this.route[s0].distanceTo(h.spawn)) s0 = k;
    this.route = [...this.route.slice(s0), ...this.route.slice(0, s0)];
    this.cum = [0];
    for (let k = 1; k <= N; k++) this.cum.push(this.cum[k - 1] + this.route[k - 1].distanceTo(this.route[k % N]));
    this.loopLen = this.cum[N];
    this.laps = Math.max(2, Math.min(4, Math.round(170 / this.loopLen)));
    if (this.loopLen < 35) { this.enabled = false; this.start.set(1e6, 1e6); this.fishSpot.set(1e6, 1e6); return; }
    this.start.copy(this.route[0]);
    const d0 = this.route[1].clone().sub(this.route[0]);
    this.startHeading = Math.atan2(d0.x, d0.y);
    this.decorate(centre);
  }

  private decorate(centre: THREE.Vector2) {
    const h = this.host;
    const N = this.route.length;
    const out = (k: number) => this.route[k].clone().sub(centre).normalize();
    // chequered start/finish line across the track
    const a = this.route[0], t = this.route[1].clone().sub(a).normalize();
    const side = new THREE.Vector2(-t.y, t.x);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.55), new THREE.MeshStandardMaterial({ map: checkerTex(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = Math.atan2(side.y, side.x) * -1;
    line.position.set(a.x, h.ground(a.x, a.y) + 0.02, a.y);
    line.receiveShadow = true;
    this.group.add(line);
    // the arch: two red posts, a gold-trimmed banner
    const red = new THREE.MeshStandardMaterial({ color: '#9e2418', roughness: 0.6 });
    const gold = new THREE.MeshStandardMaterial({ color: '#d4af53', roughness: 0.35, metalness: 0.6 });
    const arch = new THREE.Group();
    for (const s of [1, -1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.3, 12), red);
      post.position.set(s * 2.6, 1.65, 0); post.castShadow = true; arch.add(post);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 12), gold);
      cap.position.set(s * 2.6, 3.5, 0); arch.add(cap);
      const px = a.x + side.x * s * 2.6, pz = a.y + side.y * s * 2.6;
      this.hits.push([px, pz, 0.2]);
    }
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 0.85), new THREE.MeshStandardMaterial({ map: bannerTex(), roughness: 0.8, side: THREE.DoubleSide }));
    banner.position.set(0, 2.85, 0);
    arch.add(banner);
    arch.position.set(a.x, h.ground(a.x, a.y), a.y);
    arch.rotation.y = Math.atan2(t.x, t.y);
    this.group.add(arch);
    // tung flags on bamboo poles round the outside of the loop, bunting strung between them
    const bamboo = new THREE.MeshStandardMaterial({ color: '#b89b5e', roughness: 0.8 });
    const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, 3.2, 6);
    const tops: THREE.Vector3[] = [];
    for (let k = 1; k < N; k += 2) {
      const o = out(k);
      const x = this.route[k].x + o.x * 2.4, z = this.route[k].y + o.y * 2.4;
      if (!this.clear(x, z, 0.3)) continue;
      const y0 = h.ground(x, z);
      const pole = new THREE.Mesh(poleGeo, bamboo);
      pole.position.set(x, y0 + 1.6, z); pole.castShadow = true;
      this.group.add(pole);
      this.hits.push([x, z, 0.12]);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 1.5, 1, 6), new THREE.MeshStandardMaterial({ map: tungTex(k), side: THREE.DoubleSide, roughness: 0.85 }));
      flag.geometry.translate(0, -0.75, 0);
      const holder = new THREE.Group();
      holder.position.set(x, y0 + 3.1, z);
      holder.rotation.y = Math.atan2(o.x, o.y) + Math.PI / 2;
      flag.position.x = 0.19;
      holder.add(flag);
      this.group.add(holder);
      this.flags.push(holder);
      tops.push(new THREE.Vector3(x, y0 + 2.5, z));
    }
    // bunting: little triangles hanging on a sagging string between neighbouring poles
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.13, 0, 0, 0.13, 0, 0, 0, -0.26, 0], 3));
    tri.computeVertexNormals();
    const cols = ['#c8102e', '#f2c14e', '#1f6fb2', '#2e8b57', '#f07aa8', '#ffffff'].map((c) => new THREE.Color(c));
    const mats: Array<{ p: THREE.Vector3; yaw: number }> = [];
    for (let i = 0; i < tops.length; i++) {
      const p = tops[i], q = tops[(i + 1) % tops.length];
      const dist = p.distanceTo(q);
      if (dist > 16) continue;
      const n = Math.floor(dist / 0.45);
      for (let j = 1; j < n; j++) {
        const f = j / n;
        const v = p.clone().lerp(q, f);
        v.y -= Math.sin(f * Math.PI) * Math.min(0.8, dist * 0.06);
        mats.push({ p: v, yaw: Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2 });
      }
    }
    if (mats.length) {
      const inst = new THREE.InstancedMesh(tri, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), mats.length);
      const m = new THREE.Matrix4();
      mats.forEach((b, i) => {
        m.makeRotationY(b.yaw); m.setPosition(b.p);
        inst.setMatrixAt(i, m); inst.setColorAt(i, cols[i % cols.length]);
      });
      this.group.add(inst);
    }
    // scoreboard + the fish seller's stand just outside the start
    const bx = a.x - side.x * 4.2 - t.x * 1.5, bz = a.y - side.y * 4.2 - t.y * 1.5;
    const boardSpot = this.clear(bx, bz, 0.8) ? new THREE.Vector2(bx, bz) : new THREE.Vector2(a.x + side.x * 4.2, a.y + side.y * 4.2);
    {
      const c = document.createElement('canvas'); c.width = 256; c.height = 192;
      const ctx = c.getContext('2d')!;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      this.board = { tex, ctx };
      const g = new THREE.Group();
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.25 }));
      face.position.y = 1.5;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.35, 0.08), new THREE.MeshStandardMaterial({ color: '#5b3a1e', roughness: 0.8 }));
      frame.position.set(0, 1.5, -0.05);
      for (const s of [1, -1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), frame.material); leg.position.set(s * 0.7, 0.45, -0.05); g.add(leg); }
      g.add(frame, face);
      g.position.set(boardSpot.x, h.ground(boardSpot.x, boardSpot.y), boardSpot.y);
      g.rotation.y = Math.atan2(a.x - boardSpot.x, a.y - boardSpot.y);
      this.group.add(g);
      this.hits.push([boardSpot.x, boardSpot.y, 0.8]);
      this.drawBoard();
    }
    const fx = boardSpot.x - t.x * 6, fz = boardSpot.y - t.y * 6;
    this.fishSpot.set(...(this.clear(fx, fz, 0.8) ? [fx, fz] as const : [boardSpot.x + t.x * 6, boardSpot.y + t.y * 6] as const));
    {
      const g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: '#8a5a2e', roughness: 0.85 });
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.7), wood); top.position.y = 0.75; g.add(top);
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.75, 0.06), wood); l.position.set(sx * 0.55, 0.37, sz * 0.3); g.add(l); }
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.2, 16, 1, true), new THREE.MeshStandardMaterial({ map: strawTex(), roughness: 0.9, side: THREE.DoubleSide }));
      basket.position.y = 0.88; g.add(basket);
      for (let i = 0; i < 5; i++) { const f = this.fishTemplate.clone(); f.position.set(-0.15 + i * 0.075, 0.95, (i % 2) * 0.08 - 0.04); f.rotation.set(Math.PI / 2, 0, i); g.add(f); }
      // a red and white umbrella over it
      const umb = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.35, 12, 1, true), new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.7, side: THREE.DoubleSide }));
      umb.position.y = 2.1; g.add(umb);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 6), wood); stick.position.y = 1.4; g.add(stick);
      g.position.set(this.fishSpot.x, h.ground(this.fishSpot.x, this.fishSpot.y), this.fishSpot.y);
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      this.group.add(g);
      this.hits.push([this.fishSpot.x, this.fishSpot.y, 0.75]);
    }
    h.addLabel('🏁 สนามวิ่งแข่ง', a.x, 4.6, a.y, '#8e1f16');
    h.addLabel('🐟 ท้าเก็บปลาทู', this.fishSpot.x, 3.0, this.fishSpot.y, '#1f6fb2');
  }

  private makeFish() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: '#b9c4cc', roughness: 0.3, metalness: 0.55 });
    const back = new THREE.MeshStandardMaterial({ color: '#4d6b7a', roughness: 0.35, metalness: 0.4 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), mat); body.scale.set(0.35, 0.8, 1.4);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.6), back); top.scale.set(0.37, 0.82, 1.42);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.1, 4), back); tail.rotation.x = -Math.PI / 2; tail.position.z = -0.17; tail.scale.set(0.3, 1, 1);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshStandardMaterial({ color: '#111' })); eye.position.set(0.03, 0.02, 0.09);
    g.add(body, top, tail, eye);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  }

  private buildButterflies() {
    const h = this.host;
    const c = h.parkCentre ?? h.spawn;
    const cols = [['#f28c28', '#2b1a0c'], ['#ffe04a', '#3a2a10'], ['#ffffff', '#555'], ['#4aa3ff', '#10243a'], ['#ff6fae', '#3a1020']];
    const wingTex = cols.map(([a, b]) => canvasTex(64, 64, (g) => {
      g.clearRect(0, 0, 64, 64);
      g.fillStyle = b; g.beginPath(); g.ellipse(32, 24, 30, 22, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(24, 50, 18, 13, 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = a; g.beginPath(); g.ellipse(32, 24, 25, 17, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(24, 50, 14, 9, 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; for (const [x, y] of [[50, 14], [44, 30], [30, 12]]) { g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill(); }
    }));
    const n = h.high ? 8 : 5;
    for (let i = 0; i < n; i++) {
      const obj = new THREE.Group();
      const tex = wingTex[i % wingTex.length];
      const wings: THREE.Mesh[] = [];
      for (const s of [1, -1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.7 }));
        w.geometry.translate(0.055, 0, 0);
        w.scale.x = s;
        const hinge = new THREE.Group(); hinge.add(w); hinge.rotation.x = -Math.PI / 2;
        obj.add(hinge);
        wings.push(w);
      }
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.05, 3, 6), new THREE.MeshStandardMaterial({ color: '#1a120a' }));
      body.rotation.x = Math.PI / 2; obj.add(body);
      this.group.add(obj);
      const home = this.randomSpot(c, 14, 0.4) ?? c.clone();
      this.flies.push({ obj, wings, home, y: 0.8, seed: i * 13.7, away: 0, x: home.x, z: home.y, h: 0.8 });
    }
  }

  private randomSpot(c: THREE.Vector2, R: number, r: number) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * R;
      const x = c.x + Math.cos(a) * d, z = c.y + Math.sin(a) * d;
      if (this.clear(x, z, r)) return new THREE.Vector2(x, z);
    }
    return null;
  }

  private drawBoard() {
    if (!this.board) return;
    const { ctx: g, tex } = this.board;
    g.fillStyle = '#183a28'; g.fillRect(0, 0, 256, 192);
    g.fillStyle = '#d4af53'; g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.fillText('🏆 สถิติสนามท่าแพ', 128, 26);
    g.font = '15px sans-serif'; g.textAlign = 'left';
    RIVALS.forEach((r, i) => {
      const y = 56 + i * 27;
      g.fillStyle = this.won.has(r.id) ? '#ffe08a' : '#cfe3d6';
      g.fillText(`${this.won.has(r.id) ? '✔' : '·'} ${r.name}`, 14, y);
      g.textAlign = 'right';
      g.fillText(this.best[r.id] ? fmtTime(this.best[r.id]) : '—', 242, y);
      g.textAlign = 'left';
    });
    tex.needsUpdate = true;
  }

  // ---- ui -------------------------------------------------------------------------------------------------
  toast(html: string, secs = 2.5) { this.toastEl.innerHTML = html; this.toastEl.classList.add('on'); this.toastT = secs; }
  private pay(n: number, why: string, at?: THREE.Vector3) {
    wallet.add(n);
    this.host.sound.coin();
    if (at) this.host.fx.sale(at.x, at.y + 0.6, at.z);
    this.toast(`${why}<br>+<b>${fmt(n)}</b> 🪙`, 2.4);
  }

  /** what the cat stands next to, for the on-screen prompt */
  prompt(): { html: string; btn: string } | null {
    if (this.race !== 'idle' || this.fishT >= 0 || this.panelOpen) return null;
    if (this.near === 'race') return { html: '<b>🏁 สนามวิ่งแข่ง</b><br>ท้าหมาและแมวตัวอื่นวิ่งแข่ง ชนะได้เงินรางวัล', btn: 'ท้าวิ่งแข่ง' };
    if (this.near === 'fish') return { html: '<b>🐟 ท้าเก็บปลาทู</b><br>เก็บปลา 12 ตัวใน 60 วินาที', btn: 'เริ่มเกม' };
    return null;
  }
  interact() {
    if (this.near === 'race') { this.openRace(); return true; }
    if (this.near === 'fish') { this.startFish(); return true; }
    return false;
  }

  private open(html: string) { this.panel.innerHTML = `<button class="close" data-a="close" aria-label="ปิด">×</button>${html}`; this.panel.style.display = 'block'; this.panelOpen = true; }
  close() { this.panel.style.display = 'none'; this.panelOpen = false; }

  openRace() {
    const rows = RIVALS.map((r, i) => {
      const locked = i > 0 && !this.won.has(RIVALS[i - 1].id);
      const poor = wallet.get() < r.fee;
      const best = this.best[r.id] ? ` · สถิติ ${fmtTime(this.best[r.id])}` : '';
      return `<div class="row"><div>${r.kind === 'dog' ? '🐕' : '🐈'} <b>${r.name}</b>${this.won.has(r.id) ? ' ✔' : ''}<small>${r.blurb}<br>ค่าสมัคร ${fmt(r.fee)} · รางวัล ${fmt(r.prize)} 🪙${best}</small></div>
        <button class="btn gold" data-a="race" data-id="${r.id}" ${locked || poor ? 'disabled' : ''}>${locked ? '🔒 ชนะตัวก่อน' : poor ? 'เงินไม่พอ' : 'ท้าแข่ง'}</button></div>`;
    }).join('');
    const snack = this.snacks > 0 ? `🐟 มีปลาทูแห้ง ${this.snacks} ชิ้น (จะกินก่อนออกตัว วิ่งเร็วขึ้น 8%)` : 'ยังไม่มีปลาทูแห้ง (ซื้อที่ 🛍️ ร้านของแมว)';
    this.open(`<h3>🏁 ท้าวิ่งแข่ง · ${this.laps} รอบสนาม (${Math.round(this.loopLen * this.laps)} ม.)</h3>
      <div class="sub">วิ่งผ่านวงแหวนสีทองตามลำดับ กด Shift (หรือดันจอยสุด) เพื่อวิ่งเร็ว<br>${snack}</div>${rows}
      <div class="row"><div>🌐 <b>แข่งกับเพื่อนออนไลน์</b><small>สร้างห้องแล้วส่งลิงก์ให้เพื่อน (สูงสุด 4 ตัว) · ที่ 1 ได้ 150 🪙</small></div><button class="btn gold" data-a="online">สร้างห้อง</button></div>`);
  }

  openShop() {
    const rows = ITEMS.map((it) => {
      const own = it.slot !== 'snack' && this.owned.has(it.id);
      const on = own && this.wear[it.slot] === it.id;
      const btn = it.slot === 'snack'
        ? `<button class="btn gold" data-a="buy" data-id="${it.id}" ${wallet.get() < it.price ? 'disabled' : ''}>ซื้อ ${fmt(it.price)}</button>`
        : own ? `<button class="btn ${on ? '' : 'gold'}" data-a="wear" data-id="${it.id}">${on ? 'ถอด' : 'ใส่'}</button>`
          : `<button class="btn gold" data-a="buy" data-id="${it.id}" ${wallet.get() < it.price ? 'disabled' : ''}>ซื้อ ${fmt(it.price)}</button>`;
      const extra = it.slot === 'snack' ? ` · มี ${this.snacks} ชิ้น` : own ? ' · เป็นของคุณแล้ว' : '';
      return `<div class="row"><div><b>${it.name}</b><small>${it.note}${extra}</small></div>${btn}</div>`;
    }).join('');
    this.open(`<h3>🛍️ ร้านของแมว</h3><div class="sub">มีเงิน <b>${fmt(wallet.get())}</b> 🪙 · หาเงินได้จากวิ่งแข่ง เก็บปลา จับผีเสื้อ ยิงตะกร้อ และเกมธุรกิจ</div>${rows}`);
  }

  openGames() {
    const wins = this.won.size;
    this.open(`<h3>🏆 มินิเกมหาเงิน</h3><div class="sub">เงินในเกมใช้ซื้อของใน 🛍️ ร้านของแมว และเปิดร้านในเกมธุรกิจ</div>
      <div class="row"><div><b>🏁 วิ่งแข่ง</b><small>ท้าคู่แข่ง 5 ตัว (หมา 2 แมว 3) · ชนะแล้ว ${wins}/5 · รางวัล 80–800 🪙</small></div><button class="btn gold" data-a="goRace" ${this.enabled ? '' : 'disabled'}>${this.enabled ? 'ไปที่สนาม' : 'ไม่มีในย่านนี้'}</button></div>
      <div class="row"><div><b>🐟 เก็บปลาทู</b><small>60 วินาที ตัวละ 8 🪙 · ครบ 12 ตัวโบนัส 100 🪙</small></div><button class="btn gold" data-a="goFish" ${this.enabled ? '' : 'disabled'}>${this.enabled ? 'ไปที่ร้านปลา' : 'ไม่มีในย่านนี้'}</button></div>
      <div class="row"><div><b>🦋 จับผีเสื้อ</b><small>กระโดดหรือตะครุบผีเสื้อที่ลานกิจกรรม ตัวละ 15 🪙 · จับได้แล้ว ${this.caught} ตัว</small></div></div>
      <div class="row"><div><b>🚐 ไปย่านอื่น</b><small>นั่งรถแดงไปกาดหลวง วัดเจดีย์หลวง หรือแจ่งศรีภูมิ · 20 🪙</small></div><button class="btn gold" data-a="travel">ดูเส้นทาง</button></div>
      <div class="row"><div><b>🏮 เทศกาลยี่เป็ง</b><small>ปล่อยโคมลอย ลอยกระทง ท้องฟ้าเต็มไปด้วยโคม</small></div><button class="btn gold" data-a="festival">เข้าร่วม</button></div>
      <div class="row"><div><b>⚽ ยิงตะกร้อ</b><small>ที่ลานกิจกรรม ลูกละ 20 🪙 (วันละ 25 ลูก) · วันนี้ ${this.goalDay.day === today() ? this.goalDay.n : 0}/25</small></div></div>`);
  }

  private onPanelClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.a, id = b.dataset.id ?? '';
    if (a === 'close') this.close();
    else if (a === 'race') { this.close(); this.startRace(id); }
    else if (a === 'buy') this.buy(id);
    else if (a === 'wear') this.toggleWear(id);
    else if (a === 'goRace') { this.close(); this.host.teleport(this.start.x - Math.sin(this.startHeading) * 3, this.start.y - Math.cos(this.startHeading) * 3, this.startHeading); }
    else if (a === 'online') { if (!this.ws) this.connect(Math.random().toString(36).slice(2, 8).toUpperCase()); this.openOnline(); }
    else if (a === 'ostart') { this.wsSend({ t: 'start' }); }
    else if (a === 'copy') { const link = this.shareLink(); void navigator.clipboard?.writeText(link).then(() => this.toast('คัดลอกลิงก์แล้ว ส่งให้เพื่อนได้เลย', 1.8), () => this.toast(link, 4)); }
    else if (a === 'oleave') { this.disconnect(); this.close(); }
    else if (a === 'travel') this.onTravel?.();
    else if (a === 'festival') this.onFestival?.();
    else if (a === 'goFish') { this.close(); this.host.teleport(this.fishSpot.x + 1.6, this.fishSpot.y + 1.6, 0); }
  }

  private buy(id: string) {
    const it = ITEMS.find((i) => i.id === id);
    if (!it || !wallet.spend(it.price)) return;
    this.host.sound.stamp();
    cityEvents.note('buy');
    if (it.slot !== 'snack') cityCollect.add('item', it.id);
    if (it.slot === 'snack') { this.snacks++; save('city_snacks', this.snacks); }
    else { this.owned.add(id); save('city_cat_items', [...this.owned]); this.wear[it.slot] = id; save('city_cat_wear', this.wear); this.applyWear(); }
    this.toast(`ซื้อ <b>${it.name}</b> แล้ว`, 1.8);
    this.openShop();
  }
  private toggleWear(id: string) {
    const it = ITEMS.find((i) => i.id === id);
    if (!it || it.slot === 'snack') return;
    this.wear[it.slot] = this.wear[it.slot] === id ? null : id;
    save('city_cat_wear', this.wear);
    this.applyWear();
    this.openShop();
  }
  private applyWear() {
    for (const slot of ['head', 'neck'] as const) {
      const id = this.wear[slot];
      this.host.cat.wear(slot, id && this.owned.has(id) ? makeAccessory(id) : null);
    }
  }

  /** a takraw goal: pays a little, up to 25 goals a day */
  rewardGoal(x: number, z: number) {
    if (this.goalDay.day !== today()) this.goalDay = { day: today(), n: 0 };
    if (this.goalDay.n >= 25) return false;
    this.goalDay.n++;
    save('city_goal_pay', this.goalDay);
    wallet.add(20);
    this.host.sound.coin();
    this.host.fx.sale(x, 0.8, z);
    cityEvents.note('goal');
    return true;
  }

  // ---- race -------------------------------------------------------------------------------------------------
  /** during the countdown the cat waits on the line */
  frozen() { return this.race === 'count'; }
  speedMul() { return this.race === 'run' || this.race === 'count' ? this.boost : 1; }
  racing() { return this.race === 'count' || this.race === 'run'; }

  private getRival(r: Rival) {
    let c = this.rivalCache.get(r.id);
    if (!c) {
      if (r.kind === 'cat') {
        const cat = Cat.rival(this.host.high ? 6 : 4, r.coat);
        c = { obj: cat.root, cat, dog: null };
      } else {
        const dog = new DogRunner(r.coat);
        dog.root.scale.setScalar(0.62);
        c = { obj: dog.root, cat: null, dog };
      }
      this.rivalCache.set(r.id, c);
    }
    return c;
  }

  startRace(id: string) {
    const r = RIVALS.find((x) => x.id === id);
    if (!r || this.race !== 'idle' || this.online || !wallet.spend(r.fee)) return;
    this.rival = r;
    const c = this.getRival(r);
    this.rivalObj = c.obj; this.rivalCat = c.cat; this.rivalDog = c.dog;
    this.group.add(c.obj);
    this.rivalS = 0; this.rivalV = 0; this.rivalDone = -1;
    this.next = 1; this.raceT = 0; this.countT = 3.2; this.doneT = 0;
    this.boost = 1;
    if (this.snacks > 0) { this.snacks--; save('city_snacks', this.snacks); this.boost = 1.08; }
    this.race = 'count';
    this.host.teleport(this.start.x, this.start.y, this.startHeading);
    this.placeRival();
    if (this.boost > 1) this.toast('🐟 กินปลาทูแห้งแล้ว วิ่งเร็วขึ้น!', 2);
  }

  /** point on the loop at distance s (wraps), with its direction */
  private at(s: number) {
    const N = this.route.length;
    s = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    let k = 0;
    while (k < N - 1 && this.cum[k + 1] < s) k++;
    const a = this.route[k], b = this.route[(k + 1) % N];
    const f = (s - this.cum[k]) / Math.max(1e-6, this.cum[k + 1] - this.cum[k]);
    const p = a.clone().lerp(b, f);
    const d = b.clone().sub(a).normalize();
    return { p, d, k, f };
  }

  private placeRival() {
    if (!this.rivalObj) return;
    // look ahead a little and blend, so the rival rounds the corners instead of snapping
    const A = this.at(this.rivalS), B = this.at(this.rivalS + 2.5);
    const d = A.d.clone().lerp(B.d, 0.5).normalize();
    const side = new THREE.Vector2(-d.y, d.x);
    const lane = this.race === 'count' || this.rivalS < 6 ? 1.2 : 0.9;
    const x = A.p.x + side.x * lane, z = A.p.y + side.y * lane;
    this.rivalObj.position.set(x, this.host.ground(x, z), z);
    this.rivalObj.rotation.y = Math.atan2(d.x, d.y);
  }

  /** player's progress in metres along the race */
  private playerProgress(p: THREE.Vector3) {
    const N = this.route.length;
    const tgt = this.route[this.next % N];
    const prev = this.route[(this.next - 1) % N];
    const seg = prev.distanceTo(tgt);
    const d = Math.hypot(tgt.x - p.x, tgt.y - p.z);
    const lapBase = Math.floor((this.next - 1) / N) * this.loopLen + this.cum[(this.next - 1) % N];
    return lapBase + Math.max(0, seg - d);
  }

  private endRace(win: boolean) {
    const r = this.rival!;
    this.race = 'done';
    this.doneT = 3.5;
    this.cpRing.visible = this.cpBeam.visible = false;
    cityEvents.note('race');
    if (win) {
      cityEvents.note('race_win');
      cityCollect.add('rival', r.id);
      cityCollect.add('racetime', this.host.zone, this.raceT);
      cityFeel.slowmo(0.6);
      const first = !this.won.has(r.id);
      this.won.add(r.id); save('city_race_won', [...this.won]);
      if (!this.best[r.id] || this.raceT < this.best[r.id]) { this.best[r.id] = this.raceT; save('city_race_best', this.best); }
      wallet.add(r.prize);
      this.host.sound.fanfare();
      this.host.fx.goal(this.start.x, 1.2, this.start.y);
      const nextR = RIVALS[RIVALS.indexOf(r) + 1];
      this.hud.innerHTML = `<div class="big">🏆 ชนะ!</div>เวลา <b>${fmtTime(this.raceT)}</b> · รางวัล +<b>${fmt(r.prize)}</b> 🪙${first && nextR ? `<br>ปลดล็อกคู่แข่งใหม่: <b>${nextR.name}</b>` : ''}`;
    } else {
      wallet.add(10);
      this.host.sound.thump(0.6);
      this.hud.innerHTML = `<div class="big">😿 แพ้</div><b>${r.name}</b> เข้าเส้นชัยก่อน · ค่าขนมปลอบใจ +<b>10</b> 🪙<br>ลองซื้อ 🐟 ปลาทูแห้ง แล้ววิ่งเข้าโค้งให้ชิดวงแหวน`;
    }
    this.drawBoard();
  }

  giveUp() { if (this.racing()) { this.race = 'done'; this.doneT = 0.01; this.toast('ออกจากการแข่งขัน', 1.5); } if (this.fishT >= 0) this.endFish(); }

  // ---- fish hunt ----------------------------------------------------------------------------------------------
  startFish() {
    if (this.fishT >= 0 || this.racing()) return;
    for (const f of this.fish) f.mesh.removeFromParent();
    this.fish = [];
    const c = this.fishSpot;
    for (let tries = 0; this.fish.length < 12 && tries < 200; tries++) {
      const s = this.randomSpot(c, 26, 0.6);
      if (!s || s.distanceTo(c) < 3 || this.fish.some((f) => Math.hypot(f.x - s.x, f.z - s.y) < 3)) continue;
      const m = this.fishTemplate.clone();
      m.scale.setScalar(1.6);
      m.position.set(s.x, this.host.ground(s.x, s.y) + 0.45, s.y);
      this.group.add(m);
      this.fish.push({ mesh: m, x: s.x, z: s.y, got: false });
    }
    this.fishGot = 0;
    this.fishT = 60;
    this.host.sound.stamp();
    this.toast('🐟 เก็บปลาทูให้ครบ 12 ตัวใน 60 วินาที!', 2);
  }
  private endFish() {
    const bonus = this.fishGot >= this.fish.length ? 100 : 0;
    const pay = this.fishGot * 8 + bonus;
    for (const f of this.fish) f.mesh.removeFromParent();
    this.fish = [];
    this.fishT = -1;
    this.hud.style.display = 'none';
    if (pay > 0) { wallet.add(pay); this.host.sound.fanfare(); }
    cityEvents.note('fish');
    this.toast(`🐟 เก็บได้ <b>${this.fishGot}</b> ตัว${bonus ? ' · ครบทุกตัว! โบนัส 100' : ''}<br>+<b>${fmt(pay)}</b> 🪙`, 3.2);
  }

  // ---- per frame ----------------------------------------------------------------------------------------------
  update(dt: number, s: CatState) {
    this.time += dt;
    const t = this.time;
    const p = s.pos;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove('on'); }
    // flags flutter in the breeze
    this.flags.forEach((f, i) => { f.children[0].rotation.y = Math.sin(t * 2.1 + i) * 0.35; f.children[0].rotation.z = Math.sin(t * 1.3 + i * 2) * 0.05; });
    // what is the cat next to?
    this.near = null;
    if (Math.hypot(p.x - this.start.x, p.z - this.start.y) < 3.2) this.near = 'race';
    else if (Math.hypot(p.x - this.fishSpot.x, p.z - this.fishSpot.y) < 2.4) this.near = 'fish';
    this.hostHeading = s.heading;
    this.updateRace(dt, p);
    this.updateFish(dt, p);
    this.updateFlies(dt, s);
  }

  // ---- online ------------------------------------------------------------------------------------------------
  private shareLink() { const u = new URL(location.origin + '/city'); u.searchParams.set('area', this.host.zone); u.searchParams.set('race', this.room); return u.toString(); }
  private wsSend(m: unknown) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  connect(code: string) {
    this.disconnect();
    this.room = code.toUpperCase();
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws-race`);
    this.ws = ws;
    ws.onopen = () => this.wsSend({ t: 'join', room: this.room, area: this.host.zone, name: this.myName, coat: this.host.cat.coat.id });
    ws.onmessage = (ev) => {
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.t === 'hello') { this.myId = Number(m.id); for (const pr of m.peers as Array<{ id: number; name: string; coat: string }>) this.addPeer(pr.id, pr.name, pr.coat); this.refreshOnline(); }
      else if (m.t === 'peer') { this.addPeer(Number(m.id), String(m.name), String(m.coat)); this.toast(`🐈 <b>${String(m.name)}</b> เข้าห้องแล้ว`, 1.8); this.refreshOnline(); }
      else if (m.t === 'left') { const pr = this.peers.get(Number(m.id)); if (pr) { pr.cat.root.removeFromParent(); this.peers.delete(Number(m.id)); } this.refreshOnline(); }
      else if (m.t === 'pos') { const pr = this.peers.get(Number(m.id)); if (pr) Object.assign(pr, { x: m.x, z: m.z, h: m.h, s: m.s, p: m.p }); }
      else if (m.t === 'go') this.startOnline(Number(m.in) / 1000);
      else if (m.t === 'fin') { const pr = this.peers.get(Number(m.id)); if (pr) { pr.fin = Number(m.time); this.toast(`🏁 <b>${pr.name}</b> เข้าเส้นชัย ${fmtTime(pr.fin)}`, 1.8); } }
      else if (m.t === 'err') { this.toast(String(m.msg), 2.5); this.disconnect(); }
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.refreshOnline(); } };
  }
  disconnect() {
    const ws = this.ws; this.ws = null;
    try { ws?.close(); } catch { /* ignore */ }
    for (const pr of this.peers.values()) pr.cat.root.removeFromParent();
    this.peers.clear();
  }
  private addPeer(id: number, name: string, coat: string) {
    if (this.peers.has(id) || id === this.myId) return;
    const cat = Cat.rival(this.host.high ? 6 : 4, coat);
    cat.root.position.set(this.start.x + 2, this.host.ground(this.start.x, this.start.y), this.start.y);
    this.group.add(cat.root);
    this.peers.set(id, { name, coat, cat, x: cat.root.position.x, z: cat.root.position.z, h: 0, s: 0, p: 0, fin: -1 });
  }
  openOnline() {
    const list = [`<div class="row"><div>🐈 <b>${this.myName}</b> (คุณ)</div></div>`, ...[...this.peers.values()].map((pr) => `<div class="row"><div>🐈 <b>${pr.name}</b></div></div>`)].join('');
    this.open(`<h3>🌐 แข่งกับเพื่อนออนไลน์</h3><div class="sub">${this.ws ? `ห้อง <b>${this.room}</b> · ส่งลิงก์ให้เพื่อนเปิด แล้วมายืนที่เส้นชัย` : 'กำลังเชื่อมต่อ…'}</div>
      <div class="row"><div><small>${this.shareLink()}</small></div><button class="btn" data-a="copy">คัดลอกลิงก์</button></div>
      <h3 style="margin-top:10px">ในห้อง (${this.peers.size + 1}/4)</h3>${list}
      <div class="row"><button class="btn gold" data-a="ostart" ${this.peers.size ? '' : 'disabled'}>${this.peers.size ? 'เริ่มแข่ง! (นับถอยหลัง 5 วิ)' : 'รอเพื่อนเข้าห้อง…'}</button><button class="btn" data-a="oleave">ออกจากห้อง</button></div>`);
  }
  private refreshOnline() { if (this.panelOpen && this.panel.innerHTML.includes('แข่งกับเพื่อนออนไลน์')) this.openOnline(); }
  private startOnline(secs: number) {
    if (this.race !== 'idle') return;
    this.close();
    this.online = true; this.rival = null;
    this.next = 1; this.raceT = 0; this.countT = Math.max(1, secs); this.doneT = 0;
    this.boost = 1;
    for (const pr of this.peers.values()) pr.fin = -1;
    this.race = 'count';
    this.host.teleport(this.start.x, this.start.y, this.startHeading);
  }
  private updatePeers(dt: number) {
    for (const pr of this.peers.values()) {
      const o = pr.cat.root;
      const k = Math.min(1, dt * 10);
      const ox = o.position.x, oz = o.position.z;
      o.position.x += (pr.x - o.position.x) * k; o.position.z += (pr.z - o.position.z) * k;
      o.position.y = this.host.ground(o.position.x, o.position.z);
      o.rotation.y = pr.h;
      pr.cat.update(dt, Math.hypot(o.position.x - ox, o.position.z - oz) / Math.max(dt, 1e-3), {});
    }
  }
  private updateOnlineRace(dt: number, p: THREE.Vector3) {
    const N = this.route.length;
    if (this.race === 'count') {
      const before = Math.ceil(this.countT);
      this.countT -= dt;
      const now = Math.ceil(this.countT);
      if (now !== before && now > 0) this.host.sound.drum(0.7);
      this.hud.style.display = 'block';
      this.hud.innerHTML = `<div class="big">${Math.max(1, now)}</div>🌐 แข่งกับเพื่อน ${this.peers.size} ตัว · ${this.laps} รอบ`;
      if (this.countT <= 0) { this.race = 'run'; this.host.sound.fanfare(); this.toast('<b>ไป!</b>', 0.8); }
      this.showCheckpoint();
      return;
    }
    if (this.race === 'done') {
      this.doneT -= dt;
      if (this.doneT <= 0) { this.race = 'idle'; this.online = false; this.hud.style.display = 'none'; this.cpRing.visible = this.cpBeam.visible = false; }
      return;
    }
    this.raceT += dt;
    const tgt = this.route[this.next % N];
    if (Math.hypot(tgt.x - p.x, tgt.y - p.z) < 2.6) {
      this.next++;
      if (this.next > N * this.laps) {
        const rank = 1 + [...this.peers.values()].filter((pr) => pr.fin >= 0 && pr.fin < this.raceT).length;
        this.wsSend({ t: 'fin', time: this.raceT });
        const prize = rank === 1 ? 150 : 30;
        wallet.add(prize);
        cityEvents.note('race'); if (rank === 1) cityEvents.note('race_win');
        cityCollect.add('racetime', this.host.zone, this.raceT);
        this.host.sound.fanfare();
        this.race = 'done'; this.doneT = 5;
        this.cpRing.visible = this.cpBeam.visible = false;
        this.hud.innerHTML = `<div class="big">${rank === 1 ? '🏆 ที่ 1!' : `ที่ ${rank}`}</div>เวลา <b>${fmtTime(this.raceT)}</b> · +<b>${prize}</b> 🪙`;
        return;
      }
      this.host.sound.stamp();
    }
    if (this.raceT > 40 + (this.loopLen * this.laps) / 3) { this.race = 'done'; this.doneT = 2; this.hud.innerHTML = 'หมดเวลา'; return; }
    const pp = this.playerProgress(p);
    const ahead = [...this.peers.values()].filter((pr) => pr.fin >= 0 || pr.p > pp).length;
    const lap = Math.min(this.laps, Math.floor((this.next - 1) / N) + 1);
    this.hud.style.display = 'block';
    this.hud.innerHTML = `🌐 รอบ <b>${lap}/${this.laps}</b> · อันดับ <b>${ahead + 1}</b>/${this.peers.size + 1} · ${fmtTime(this.raceT)}`;
    this.showCheckpoint();
  }

  private updateRace(dt: number, p: THREE.Vector3) {
    if (this.ws) {
      this.updatePeers(dt);
      this.sendT -= dt;
      if (this.sendT <= 0) { this.sendT = 0.12; this.wsSend({ t: 'pos', x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, h: this.hostHeading, s: 0, p: this.race === 'run' ? this.playerProgress(p) : 0 }); }
    }
    if (this.online) return this.updateOnlineRace(dt, p);
    if (this.race === 'idle') return;
    const N = this.route.length;
    const r = this.rival!;
    if (this.race === 'count') {
      const before = Math.ceil(this.countT);
      this.countT -= dt;
      const now = Math.ceil(this.countT);
      if (now !== before && now > 0) this.host.sound.drum(0.7);
      this.hud.style.display = 'block';
      this.hud.innerHTML = `<div class="big">${Math.max(1, now)}</div>คู่แข่ง: <b>${r.name}</b> · ${this.laps} รอบ`;
      this.placeRival();
      this.rivalCat?.update(dt, 0, {});
      this.rivalDog?.update(dt, 0, this.time);
      if (this.countT <= 0) { this.race = 'run'; this.host.sound.fanfare(); this.toast('<b>ไป!</b>', 0.8); }
      this.showCheckpoint();
      return;
    }
    if (this.race === 'done') {
      this.doneT -= dt;
      this.rivalV = Math.max(0, this.rivalV - dt * 4);
      this.rivalCat?.update(dt, this.rivalV, {});
      this.rivalDog?.update(dt, this.rivalV, this.time);
      if (this.doneT <= 0) {
        this.race = 'idle'; this.hud.style.display = 'none';
        this.rivalObj?.removeFromParent(); this.rivalObj = null; this.rivalCat = null; this.rivalDog = null;
        this.cpRing.visible = this.cpBeam.visible = false;
      }
      return;
    }
    // running
    this.raceT += dt;
    const total = this.loopLen * this.laps;
    const pp = this.playerProgress(p);
    // the rival: speeds up from the line, a touch of wobble, eases off if far ahead, pushes if far behind
    let want = r.speed * (1 + Math.sin(this.raceT * 0.7 + r.speed) * 0.025);
    const lead = this.rivalS - pp;
    if (lead > 14) want *= 0.93; else if (lead < -14) want *= 1.04;
    this.rivalV += (want - this.rivalV) * Math.min(1, dt * 1.6);
    if (this.rivalDone < 0) {
      this.rivalS += this.rivalV * dt;
      if (this.rivalS >= total) { this.rivalS = total; this.rivalDone = this.raceT; }
    }
    this.placeRival();
    this.rivalCat?.update(dt, this.rivalDone < 0 ? this.rivalV : 0, {});
    this.rivalDog?.update(dt, this.rivalDone < 0 ? this.rivalV : 0, this.time);
    // the player's checkpoints
    const tgt = this.route[this.next % N];
    if (Math.hypot(tgt.x - p.x, tgt.y - p.z) < 2.6) {
      this.next++;
      if (this.next > N * this.laps) { this.endRace(this.rivalDone < 0); return; }
      this.host.sound.stamp();
      if ((this.next - 1) % N === 0) this.toast(`รอบ ${Math.floor((this.next - 1) / N) + 1}/${this.laps}`, 1.2);
    }
    if (this.rivalDone >= 0 && this.raceT - this.rivalDone > 1.5) { this.endRace(false); return; }
    if (this.raceT > 40 + total / 3 || Math.hypot(p.x - tgt.x, p.z - tgt.y) > 60) { this.endRace(false); return; }
    const lap = Math.min(this.laps, Math.floor((this.next - 1) / N) + 1);
    const ahead = pp >= this.rivalS;
    this.hud.style.display = 'block';
    this.hud.innerHTML = `🏁 รอบ <b>${lap}/${this.laps}</b> · อันดับ <b>${ahead ? 1 : 2}</b>/2 · ${fmtTime(this.raceT)}<br><small>${ahead ? 'นำหน้า' : 'ตามหลัง'} ${r.name} ${Math.abs(Math.round(pp - this.rivalS))} ม.</small>`;
    this.showCheckpoint();
  }

  private showCheckpoint() {
    const N = this.route.length;
    const c = this.route[this.next % N];
    const y = this.host.ground(c.x, c.y);
    this.cpRing.visible = this.cpBeam.visible = true;
    this.cpRing.position.set(c.x, y + 0.05, c.y);
    this.cpBeam.position.set(c.x, y + 2.5, c.y);
    const pulse = 1 + Math.sin(this.time * 6) * 0.05;
    this.cpRing.scale.setScalar(pulse);
    const last = this.next === N * this.laps;
    (this.cpRing.material as THREE.MeshBasicMaterial).color.set(last ? '#ffffff' : '#ffd84a');
  }

  private updateFish(dt: number, p: THREE.Vector3) {
    if (this.fishT < 0) return;
    this.fishT -= dt;
    for (const f of this.fish) {
      if (f.got) continue;
      f.mesh.rotation.y += dt * 2;
      f.mesh.position.y = this.host.ground(f.x, f.z) + 0.45 + Math.sin(this.time * 3 + f.x) * 0.08;
      if (Math.hypot(f.x - p.x, f.z - p.z) < 1.0) {
        f.got = true; f.mesh.visible = false; this.fishGot++;
        this.host.sound.coin(); this.host.fx.sale(f.x, 0.6, f.z);
        if (this.fishGot >= this.fish.length) { this.endFish(); return; }
      }
    }
    this.hud.style.display = 'block';
    this.hud.innerHTML = `🐟 เก็บปลาทู <b>${this.fishGot}/${this.fish.length}</b> · เหลือ <b>${Math.ceil(Math.max(0, this.fishT))}</b> วิ`;
    if (this.fishT <= 0) this.endFish();
  }

  private updateFlies(dt: number, s: CatState) {
    const p = s.pos;
    const c = this.host.parkCentre ?? this.host.spawn;
    for (const b of this.flies) {
      if (b.away > 0) { b.away -= dt; b.obj.visible = false; if (b.away <= 0) { b.home = this.randomSpot(c, 14, 0.4) ?? b.home; b.x = b.home.x; b.z = b.home.y; } continue; }
      b.obj.visible = true;
      const k = this.time * 0.6 + b.seed;
      // drift round its flower patch in lazy loops; lift up out of reach when the cat comes close on the ground
      const tx = b.home.x + Math.sin(k) * 1.8 + Math.sin(k * 2.3) * 0.6, tz = b.home.y + Math.cos(k * 0.8) * 1.8;
      const dCat = Math.hypot(b.x - p.x, b.z - p.z);
      const shy = dCat < 2.2 && !s.airborne ? 0.35 : 0;
      b.x += (tx - b.x) * Math.min(1, dt * 1.5);
      b.z += (tz - b.z) * Math.min(1, dt * 1.5);
      b.h += (0.75 + Math.sin(k * 3.1) * 0.25 + shy - b.h) * Math.min(1, dt * 2);
      const y = this.host.ground(b.x, b.z) + b.h;
      b.obj.position.set(b.x, y, b.z);
      b.obj.rotation.y = Math.atan2(tx - b.x, tz - b.z);
      const flap = Math.sin(this.time * 22 + b.seed) * 1.1;
      b.wings[0].parent!.rotation.z = flap; b.wings[1].parent!.rotation.z = -flap;
      // caught: the cat leaps and its front paws reach it
      if (s.airborne && dCat < 1.0 && Math.abs(y - (p.y + 0.45)) < 0.7 && !this.racing()) {
        b.away = 25;
        this.caught++; save('city_butterflies', this.caught);
        cityEvents.note('butterfly');
        cityCollect.add('butterfly', String(this.flies.indexOf(b) % 5));
        cityFeel.slowmo(0.5);
        this.pay(15, '🦋 จับผีเสื้อได้!', new THREE.Vector3(b.x, y, b.z));
      }
    }
  }

  /** the next checkpoint during a race, for the minimap */
  target() { if (this.race !== 'count' && this.race !== 'run') return null; return this.route[this.next % this.route.length]; }

  /** static obstacles the games add (arch posts, flag poles, the scoreboard, the fish stand) */
  hit(x: number, z: number, r: number) {
    for (const [hx, hz, hr] of this.hits) if (Math.hypot(hx - x, hz - z) < hr + r) return true;
    return false;
  }

  stats() {
    return {
      route: this.route.map((v) => [Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10]), loop: Math.round(this.loopLen), laps: this.laps,
      start: [this.start.x, this.start.y], fish: [this.fishSpot.x, this.fishSpot.y], race: this.race, next: this.next, rivalS: this.rivalS,
      flies: this.flies.map((b) => [b.x, b.z, b.h, b.away]), wear: this.wear, owned: [...this.owned], snacks: this.snacks, won: [...this.won], fishLeft: this.fish.filter((f) => !f.got).map((f) => [f.x, f.z]),
    };
  }
}

export function fmtTime(s: number) {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}
