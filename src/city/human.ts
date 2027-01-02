/**
 * Procedural people for the city's named characters: real body proportions (7½ heads), a jointed skeleton
 * (hips → spine → chest → neck → head, shoulders → elbows → wrists, hips → knees → ankles), faces with eyes, lids,
 * brows, nose, lips and ears, hair styles, and Lanna / Thai everyday clothes painted on canvas
 * (ผ้าซิ่นตีนจก, เสื้อลายดอก, ผ้ากันเปื้อน, เสื้อโปโล …). Idle breathing, weight shifts, blinking, looking at the cat,
 * talking gestures and a walk cycle. No downloaded models: everything is built here.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Look {
  height: number; // metres
  build: number; // 0.85 slim … 1.2 plump
  skin: string;
  female: boolean;
  age: number; // years: greys the hair, softens the posture
  hair: { style: 'bun' | 'short' | 'pony'; color: string };
  top: { kind: 'blouse' | 'polo' | 'shirt'; tex: () => THREE.Texture; sleeve: 'short' | 'long' };
  bottom: { kind: 'phasin' | 'trousers' | 'skirt'; tex: () => THREE.Texture };
  shoes: string;
  extras?: Array<'apron' | 'cap' | 'glasses' | 'moustache' | 'lanyard' | 'clipboard' | 'ladle' | 'watch'>;
  eyes?: string;
}

// ------------------------------------------------------------------------------------------------------------
// cloth textures
// ------------------------------------------------------------------------------------------------------------
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, 1); t.anisotropy = 4;
  return t;
}
const weave = (g: CanvasRenderingContext2D, w: number, h: number, a = 0.06) => {
  for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(0,0,0,${a * (y % 4 ? 1 : 0.4)})`; g.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(255,255,255,${a * 0.5})`; g.fillRect(x, 0, 1, h); }
};
export const CLOTH = {
  /** ผ้าซิ่น: horizontal stripes with a ตีนจก (brocade) hem */
  phasin: (base = '#6b1424', stripe = '#1d4d3a', gold = '#d4a640') => () => tex(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    for (let y = 8; y < 196; y += 22) { g.fillStyle = stripe; g.fillRect(0, y, 256, 7); g.fillStyle = gold; g.fillRect(0, y + 9, 256, 2); }
    // the hem: rows of diamonds and hooks (ตีนจก)
    g.fillStyle = '#1a1010'; g.fillRect(0, 200, 256, 56);
    for (let x = 0; x < 256; x += 16) {
      g.fillStyle = gold; g.beginPath(); g.moveTo(x + 8, 206); g.lineTo(x + 15, 217); g.lineTo(x + 8, 228); g.lineTo(x + 1, 217); g.fill();
      g.fillStyle = '#c8102e'; g.beginPath(); g.moveTo(x + 8, 211); g.lineTo(x + 11, 217); g.lineTo(x + 8, 223); g.lineTo(x + 5, 217); g.fill();
      g.fillStyle = '#2e8b57'; g.fillRect(x + 2, 234, 12, 4);
      g.fillStyle = gold; g.fillRect(x, 244, 8, 3);
    }
    weave(g, 256, 256);
  }, 3),
  floral: (base = '#5a3f8c', petal = '#f4e9f4', leaf = '#7bbf6a') => () => tex(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 38; i++) {
      const x = r() * 256, y = r() * 256, k = 5 + r() * 5;
      g.fillStyle = leaf; g.beginPath(); g.ellipse(x + k, y + k * 0.6, k * 0.8, k * 0.35, 0.6, 0, Math.PI * 2); g.fill();
      for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2; g.fillStyle = petal; g.beginPath(); g.arc(x + Math.cos(a) * k * 0.6, y + Math.sin(a) * k * 0.6, k * 0.5, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(x, y, k * 0.3, 0, Math.PI * 2); g.fill();
    }
    weave(g, 256, 256, 0.04);
  }, 2),
  plain: (c: string, a = 0.05) => () => tex(64, 64, (g) => { g.fillStyle = c; g.fillRect(0, 0, 64, 64); weave(g, 64, 64, a); }, 4),
  gingham: (c = '#c8102e') => () => tex(64, 64, (g) => {
    g.fillStyle = '#f7f2ea'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = c + '88'; for (let i = 0; i < 64; i += 16) { g.fillRect(i, 0, 8, 64); g.fillRect(0, i, 64, 8); }
    weave(g, 64, 64, 0.05);
  }, 3),
};

// ------------------------------------------------------------------------------------------------------------
// geometry helpers
// ------------------------------------------------------------------------------------------------------------
/** a lathed body part along -y from the origin: profile = [[y, radius], …] (y ≤ 0 going down) */
function lathe(profile: Array<[number, number]>, seg = 20, sx = 1, sz = 1) {
  // LatheGeometry faces outwards when the profile runs bottom → top
  const prof = profile[0][0] > profile[profile.length - 1][0] ? [...profile].reverse() : profile;
  const pts = prof.map(([y, r]) => new THREE.Vector2(Math.max(r, 0.0005), y));
  const g = new THREE.LatheGeometry(pts, seg);
  g.scale(sx, 1, sz);
  g.computeVertexNormals();
  return g;
}
/** tapered limb from r0 (top) to r1 (bottom), length L, rounded ends */
function limb(L: number, r0: number, r1: number, seg = 14, cloth = false) {
  const p: Array<[number, number]> = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let r = r0 + (r1 - r0) * t;
    // a little muscle belly in the upper third, rounded caps
    if (!cloth) {
      r *= 1 + Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.08;
      if (i === 0) r *= 0.55; if (i === 1) r *= 0.92; if (i === n - 1) r *= 0.93; if (i === n) r *= 0.6;
    } else if (i === n) r *= 0.9;
    p.push([-t * L, r]);
  }
  return lathe(p, seg);
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
};
const ell = (r: number, sx: number, sy: number, sz: number, seg = 18) => { const g = new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7))); g.scale(sx, sy, sz); return g; };

// ------------------------------------------------------------------------------------------------------------
export class Human {
  readonly root = new THREE.Group();
  private hips = new THREE.Group();
  private spine = new THREE.Group();
  private chest = new THREE.Group();
  private neck = new THREE.Group();
  private head = new THREE.Group();
  private arms: Array<{ sh: THREE.Group; el: THREE.Group; wr: THREE.Group; s: number }> = [];
  private legs: Array<{ hip: THREE.Group; knee: THREE.Group; ank: THREE.Group; s: number }> = [];
  private lids: THREE.Mesh[] = [];
  private t = Math.random() * 10;
  private blinkT = 2;
  private walkPh = 0;
  private yaw = 0;
  private talkT = 0;
  private H: number;
  constructor(readonly look: Look) {
    const H = (this.H = look.height), B = look.build, F = look.female;
    const skin = new THREE.MeshPhysicalMaterial({ color: look.skin, roughness: 0.6, sheen: 0.15, sheenColor: new THREE.Color('#ff8a6a'), sheenRoughness: 0.7 });
    const cloth = (t: THREE.Texture, rough = 0.88) => new THREE.MeshStandardMaterial({ map: t, roughness: rough });
    const topMat = cloth(look.top.tex());
    const botMat = cloth(look.bottom.tex());
    const grey = Math.min(1, Math.max(0, (look.age - 40) / 35));
    const hairCol = new THREE.Color(look.hair.color).lerp(new THREE.Color('#b8b4ae'), grey * 0.7);
    // hair: fine strands combed back, a sheen band
    const hairTex = tex(128, 128, (g) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 700; i++) { const x = Math.random() * 128, l = 20 + Math.random() * 60, a = 0.3 + Math.random() * 0.5; g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${a * 0.35})`; g.lineWidth = 0.6 + Math.random(); g.beginPath(); g.moveTo(x, Math.random() * 128); g.lineTo(x + (Math.random() - 0.5) * 6, Math.random() * 128 + l); g.stroke(); }
    });
    hairTex.colorSpace = THREE.NoColorSpace;
    const hairMat = new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.5, metalness: 0.05, map: hairTex, bumpMap: hairTex, bumpScale: 0.6 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: look.shoes, roughness: 0.7 });
    // joint heights (fractions of the height, adult proportions)
    const hipY = 0.52 * H, shY = 0.815 * H, neckY = 0.845 * H;
    const shW = (F ? 0.107 : 0.121) * H * (0.9 + B * 0.1);
    const hipW = (F ? 0.058 : 0.052) * H * B;
    this.root.add(this.hips);
    this.hips.position.y = hipY;
    // ---- torso: pelvis + waist + ribcage + shoulders as one lathe in shirt cloth, the lower part in the bottom garment
    const stoop = Math.max(0, look.age - 50) / 100;
    this.hips.add(this.spine);
    this.spine.position.y = 0.06 * H;
    this.spine.add(this.chest);
    this.chest.position.y = 0.12 * H;
    const r = (f: number) => f * H;
    const chestProfile: Array<[number, number]> = F
      ? [[0.025, r(0.03)], [0.005, r(0.078)], [-0.03 * H / 1.6, r(0.1) * B], [-r(0.06), r(0.107) * B], [-r(0.1), r(0.1) * B], [-r(0.15), r(0.093) * B], [-r(0.2), r(0.1) * B], [-r(0.24), r(0.105) * B], [-r(0.27), r(0.106) * B]]
      : [[0.025, r(0.033)], [0.005, r(0.085)], [-0.03 * H / 1.6, r(0.112) * B], [-r(0.06), r(0.112) * B], [-r(0.1), r(0.105) * B], [-r(0.15), r(0.096) * B], [-r(0.2), r(0.096) * B], [-r(0.24), r(0.1) * B], [-r(0.28), r(0.102) * B]];
    // chest lathe hangs from the shoulder line down to the hips
    const torso = mesh(lathe(chestProfile.map(([y, rr]) => [y, rr]), 24, 1.0, 0.66), topMat, this.chest, 0, shY - hipY - 0.18 * H, 0);
    torso.scale.z = 1;
    if (F) { // bust
      for (const s of [1, -1]) mesh(ell(r(0.032) * B, 1.1, 0.85, 0.5), topMat, this.chest, s * r(0.038), shY - hipY - 0.18 * H - r(0.092), r(0.05) * B);
    }
    // belly for a plump build
    if (B > 1.05) mesh(ell(r(0.085) * B, 1.05, 0.9, 0.8), topMat, this.chest, 0, shY - hipY - 0.18 * H - r(0.17), r(0.035) * (B - 0.9) * 2);
    // ---- lower garment
    const waistY = 0.6 * H - hipY;
    if (look.bottom.kind === 'phasin' || look.bottom.kind === 'skirt') {
      const hem = look.bottom.kind === 'phasin' ? 0.1 * H : 0.33 * H;
      const top = waistY + 0.01 * H;
      const prof: Array<[number, number]> = [[top, r(0.09) * B], [top - r(0.05), r(0.1) * B], [-r(0.02), r(0.108) * B], [-r(0.12), r(0.104) * B], [hem - hipY + r(0.08), r(0.1) * B], [hem - hipY, r(0.102) * B]];
      const sk = new THREE.Mesh(lathe(prof, 28, 1, 0.78), botMat);
      sk.castShadow = true;
      this.hips.add(sk);
      // a wrap-over fold line at the front
      mesh(new THREE.BoxGeometry(0.004, (top - (hem - hipY)) * 0.95, 0.004), new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.25 }), this.hips, r(0.035), (top + hem - hipY) / 2, r(0.083) * B);
    } else {
      mesh(lathe([[waistY + 0.01 * H, r(0.09) * B], [0, r(0.1) * B], [-r(0.04), r(0.098) * B]], 24, 1, 0.7), botMat, this.hips);
    }
    // ---- neck + head
    this.chest.add(this.neck);
    this.neck.position.set(0, neckY - hipY - 0.18 * H - 0.005, -0.005);
    mesh(limb(0.07, r(0.026), r(0.028)), skin, this.neck, 0, 0.055, 0).rotation.x = 0;
    this.neck.add(this.head);
    this.head.position.y = 0.016;
    this.buildHead(skin, hairMat, grey);
    const hs = H / 1.62;
    this.head.scale.setScalar(hs * (F ? 0.97 : 1));
    // ---- arms
    const upperL = 0.186 * H, foreL = 0.146 * H;
    for (const s of [1, -1]) {
      const sh = new THREE.Group(); sh.position.set(s * shW, shY - hipY - 0.18 * H - r(0.02), -r(0.005)); this.chest.add(sh);
      mesh(ell(r(0.034) * B, 1, 1, 1), topMat, sh, 0, -r(0.004), 0);
      mesh(limb(upperL, r(0.034) * B, r(0.026) * B), look.top.sleeve === 'long' ? topMat : skin, sh);
      if (look.top.sleeve === 'short') mesh(lathe([[0.01, r(0.04) * B], [-upperL * 0.45, r(0.037) * B], [-upperL * 0.46, r(0.033) * B]], 14), topMat, sh);
      const el = new THREE.Group(); el.position.y = -upperL; sh.add(el);
      mesh(ell(r(0.025) * B, 1, 1, 1), look.top.sleeve === 'long' ? topMat : skin, el);
      mesh(limb(foreL, r(0.025) * B, r(0.019) * B), look.top.sleeve === 'long' ? topMat : skin, el);
      const wr = new THREE.Group(); wr.position.y = -foreL; el.add(wr);
      mesh(ell(r(0.018) * B, 1.1, 1, 0.8), look.top.sleeve === 'long' ? topMat : skin, wr);
      // hand: palm, fingers (as a soft mitten), thumb
      mesh(ell(r(0.025), 0.55, 1, 0.95), skin, wr, 0, -r(0.03), 0);
      mesh(ell(r(0.02), 0.5, 1.15, 0.85), skin, wr, 0, -r(0.068), r(0.004));
      mesh(ell(r(0.01), 0.8, 1.6, 0.8), skin, wr, s * -r(0.004), -r(0.035), r(0.022)).rotation.x = 0.5;
      if (look.extras?.includes('watch') && s === -1) mesh(new THREE.TorusGeometry(r(0.021), r(0.004), 6, 16), new THREE.MeshStandardMaterial({ color: '#c0c0c0', metalness: 0.9, roughness: 0.3 }), el, 0, -foreL + r(0.02), 0).rotation.x = Math.PI / 2;
      sh.rotation.z = s * 0.08;
      el.rotation.x = -0.15;
      this.arms.push({ sh, el, wr, s });
    }
    // ---- legs
    const thighL = 0.245 * H, shinL = 0.246 * H;
    const trousers = look.bottom.kind === 'trousers';
    for (const s of [1, -1]) {
      const hip = new THREE.Group(); hip.position.set(s * hipW, 0, 0); this.hips.add(hip);
      mesh(trousers ? limb(thighL, r(0.062) * B, r(0.047) * B, 16, true) : limb(thighL, r(0.058) * B, r(0.037) * B), trousers ? botMat : skin, hip);
      const knee = new THREE.Group(); knee.position.y = -thighL; hip.add(knee);
      mesh(ell(trousers ? r(0.046) * B : r(0.037) * B, 1, 1, 1), trousers ? botMat : skin, knee);
      mesh(trousers ? limb(shinL * 0.93, r(0.046) * B, r(0.04) * B, 16, true) : limb(shinL, r(0.036) * B, r(0.022) * B), trousers ? botMat : skin, knee);
      // calf muscle
      if (!trousers) mesh(ell(r(0.03) * B, 1, 2.2, 1), skin, knee, 0, -shinL * 0.3, -r(0.01));
      const ank = new THREE.Group(); ank.position.y = -shinL; knee.add(ank);
      mesh(ell(r(0.022), 1, 1, 1), skin, ank);
      // foot + sandal sole
      mesh(ell(r(0.028), 0.9, 0.55, 2.0), skin, ank, 0, -r(0.02), r(0.03));
      mesh(new THREE.BoxGeometry(r(0.06), r(0.012), r(0.155)), shoeMat, ank, 0, -r(0.038), r(0.03));
      mesh(new THREE.BoxGeometry(r(0.055), r(0.008), r(0.012)), shoeMat, ank, 0, -r(0.022), r(0.065)); // strap
      this.legs.push({ hip, knee, ank, s });
    }
    this.hips.position.y = hipY + 0.0;
    // the ankle sits at ~0.04 H: lift so soles meet the ground
    this.root.position.y = 0;
    this.spine.rotation.x = stoop * 0.6;
    this.buildExtras(look, topMat, r);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  }

  private buildHead(skin: THREE.Material, hairMat: THREE.Material, grey: number) {
    const h = this.head, L = this.look;
    const F = L.female;
    // skull, cheeks + jaw, chin
    mesh(ell(0.094, 0.8, 0.96, 0.94, 28), skin, h, 0, 0.115, -0.008);
    mesh(ell(0.072, F ? 0.9 : 0.97, 0.86, 0.95, 24), skin, h, 0, 0.066, 0.018);
    mesh(ell(0.024, 1.1, 0.75, 0.85), skin, h, 0, 0.03, 0.052);
    // cheekbones
    // brow ridge: the eyes sit in sockets under it
    mesh(ell(0.05, 1.2, 0.24, 0.42), skin, h, 0, 0.13, 0.056);
    // nose: bridge, tip, wings
    const nb = mesh(new THREE.CapsuleGeometry(0.0068, 0.026, 4, 8), skin, h, 0, 0.1, 0.082); nb.rotation.x = -0.35;
    mesh(ell(0.0098, 1.15, 0.85, 0.95), skin, h, 0, 0.083, 0.09);
    for (const s of [1, -1]) mesh(ell(0.0075, 1, 0.8, 1), skin, h, s * 0.011, 0.079, 0.086);
    const nostril = new THREE.MeshStandardMaterial({ color: '#2a1612', roughness: 0.9 });
    for (const s of [1, -1]) mesh(ell(0.0035, 1.3, 0.6, 1), nostril, h, s * 0.007, 0.075, 0.094);
    // eyes
    const sclera = new THREE.MeshStandardMaterial({ color: '#f3efe8', roughness: 0.25 });
    const iris = new THREE.MeshStandardMaterial({ color: L.eyes ?? '#3a2216', roughness: 0.2 });
    const pupil = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.1 });
    const lash = new THREE.MeshStandardMaterial({ color: '#15100d', roughness: 0.7 });
    for (const s of [1, -1]) {
      const e = new THREE.Group(); e.position.set(s * 0.03, 0.112, 0.066); h.add(e);
      mesh(ell(0.0108, 1, 0.78, 0.9), sclera, e);
      const ir = mesh(new THREE.CircleGeometry(0.0058, 20), iris, e, 0, -0.0005, 0.0099);
      mesh(new THREE.CircleGeometry(0.003, 14), pupil, ir, 0, 0, 0.0004);
      const glint = mesh(new THREE.CircleGeometry(0.0011, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), ir, 0.0018, 0.0018, 0.0008); void glint;
      // upper lid (skin) that blinks, lash line, lower lid
      const lid = mesh(new THREE.SphereGeometry(0.0128, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), skin, e, 0, 0, 0);
      lid.rotation.x = -0.12; this.lids.push(lid);
      const ll = mesh(new THREE.TorusGeometry(0.0115, 0.0011, 4, 16, Math.PI), lash, e, 0, 0.0006, 0.002); ll.rotation.z = 0; ll.scale.set(1, 0.7, 1);
      const lower = mesh(new THREE.TorusGeometry(0.011, 0.0012, 4, 16, Math.PI), skin, e, 0, -0.001, 0.002); lower.rotation.z = Math.PI; lower.scale.set(1, 0.55, 1);
      // eyebrow
      const br = mesh(new THREE.CapsuleGeometry(F ? 0.0022 : 0.0032, 0.024, 3, 6), new THREE.MeshStandardMaterial({ color: new THREE.Color(L.hair.color).lerp(new THREE.Color('#a8a29c'), grey * 0.6), roughness: 0.8 }), h, s * 0.032, 0.132, 0.079);
      br.rotation.z = Math.PI / 2 + s * (F ? 0.18 : 0.08); br.rotation.y = s * 0.25;
    }
    // lips + mouth line
    const lipCol = F ? '#a85a5a' : '#8e5a50';
    const lip = new THREE.MeshStandardMaterial({ color: lipCol, roughness: 0.45 });
    const ul = mesh(new THREE.CapsuleGeometry(0.0036, 0.022, 4, 8), lip, h, 0, 0.0505, 0.0805); ul.rotation.z = Math.PI / 2; ul.scale.z = 0.7;
    const lo = mesh(new THREE.CapsuleGeometry(0.0042, 0.018, 4, 8), lip, h, 0, 0.0425, 0.0795); lo.rotation.z = Math.PI / 2; lo.scale.z = 0.7;
    const ml = mesh(new THREE.CapsuleGeometry(0.0009, 0.028, 3, 6), new THREE.MeshStandardMaterial({ color: '#3a1a16' }), h, 0, 0.0465, 0.0835); ml.rotation.z = Math.PI / 2;
    // smile lines for the older faces
    if (L.age > 45) for (const s of [1, -1]) { const w = mesh(new THREE.CapsuleGeometry(0.0009, 0.018, 3, 4), new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.18 }), h, s * 0.027, 0.058, 0.08); w.rotation.z = s * 0.35; }
    // ears
    for (const s of [1, -1]) { const e = mesh(ell(0.028, 0.35, 1, 0.68), skin, h, s * 0.077, 0.1, -0.008); e.rotation.y = s * 0.3; }
    // hair
    const st = L.hair.style;
    const cap = new THREE.SphereGeometry(0.098, 28, 16, 0, Math.PI * 2, 0, Math.PI * (st === 'short' ? 0.5 : 0.56));
    const c = mesh(cap, hairMat, h, 0, 0.116, -0.014); c.scale.set(0.84, 1.0, 0.98); c.rotation.x = -0.5;
    if (st === 'bun') {
      mesh(ell(0.042, 1, 0.9, 0.9), hairMat, h, 0, 0.17, -0.085);
      mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 16), hairMat, h, 0, 0.165, -0.078).rotation.x = 0.4;
      // a hairpin with a flower
      mesh(ell(0.01, 1, 1, 0.6), new THREE.MeshStandardMaterial({ color: '#f2c14e' }), h, 0.03, 0.18, -0.07);
    } else if (st === 'pony') {
      mesh(ell(0.03, 1, 1, 1), hairMat, h, 0, 0.13, -0.1);
      const tail = mesh(limb(0.2, 0.026, 0.012), hairMat, h, 0, 0.13, -0.115); tail.rotation.x = 0.25;
      // a side fringe
      const fr = mesh(ell(0.05, 1.05, 0.22, 0.5), hairMat, h, 0.018, 0.168, 0.05); fr.rotation.z = -0.3; fr.rotation.x = -0.35;
      // longer sides
      for (const s of [1, -1]) mesh(ell(0.03, 0.5, 1.4, 0.9), hairMat, h, s * 0.072, 0.11, -0.03);
    } else {
      // short, a little brushed back
      if (!L.extras?.includes('cap')) mesh(ell(0.05, 1.5, 0.45, 1.2), hairMat, h, 0, 0.19, 0.0);
      for (const s of [1, -1]) mesh(ell(0.024, 0.55, 1.0, 1.4), hairMat, h, s * 0.074, 0.13, -0.025);
    }
    if (L.extras?.includes('moustache')) { const m = mesh(new THREE.CapsuleGeometry(0.005, 0.034, 3, 6), hairMat, h, 0, 0.061, 0.088); m.rotation.z = Math.PI / 2; }
    if (L.extras?.includes('glasses')) {
      const gm = new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: 0.4, roughness: 0.3 });
      for (const s of [1, -1]) mesh(new THREE.TorusGeometry(0.016, 0.0016, 6, 20), gm, h, s * 0.031, 0.112, 0.088);
      mesh(new THREE.CapsuleGeometry(0.0012, 0.012, 3, 4), gm, h, 0, 0.114, 0.09).rotation.z = Math.PI / 2;
      for (const s of [1, -1]) { const arm = mesh(new THREE.CapsuleGeometry(0.0012, 0.07, 3, 4), gm, h, s * 0.065, 0.114, 0.05); arm.rotation.x = Math.PI / 2; }
    }
  }

  private buildExtras(L: Look, topMat: THREE.Material, r: (f: number) => number) {
    const ex = L.extras ?? [];
    const H = this.H;
    const front = (y: number) => [0, y - L.height * 0.52 - 0.18 * H + 0.815 * H - 0.815 * H] as const;
    void front; void topMat;
    if (ex.includes('apron')) {
      const apron = new THREE.Mesh(new THREE.CylinderGeometry(r(0.112) * L.build, r(0.118) * L.build, 0.34 * H, 20, 1, true, -0.9, 1.8), new THREE.MeshStandardMaterial({ map: CLOTH.gingham('#c8102e')(), roughness: 0.85, side: THREE.DoubleSide }));
      apron.position.set(0, 0.6 * H - 0.52 * H - 0.17 * H + 0.02 * H, 0.004);
      apron.scale.z = 0.82;
      this.hips.add(apron);
      // the bib and a pocket
      const bib = mesh(new THREE.PlaneGeometry(r(0.11), r(0.11)), apron.material as THREE.Material, this.chest, 0, -r(0.21), r(0.078) * L.build + r(0.012));
      bib.rotation.x = -0.15;
    }
    if (ex.includes('cap')) {
      const capMat = new THREE.MeshStandardMaterial({ color: '#2f4f7a', roughness: 0.8 });
      const cap = mesh(new THREE.SphereGeometry(0.103, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.46), capMat, this.head, 0, 0.118, -0.01); cap.scale.set(0.86, 0.9, 1.0); cap.rotation.x = -0.12;
      const bill = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.006, 20, 1, false, -Math.PI / 2, Math.PI), capMat, this.head, 0, 0.152, 0.062); bill.scale.z = 0.85; bill.rotation.x = 0.18;
    }
    if (ex.includes('lanyard')) {
      const lm = new THREE.MeshStandardMaterial({ color: '#1f6fb2', roughness: 0.7 });
      const ln = mesh(new THREE.TorusGeometry(r(0.07), r(0.0025), 4, 24, Math.PI), lm, this.chest, 0, -r(0.05), r(0.03)); ln.rotation.set(Math.PI / 2 + 0.9, 0, Math.PI);
      mesh(new THREE.BoxGeometry(r(0.035), r(0.05), 0.004), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }), this.chest, 0, -r(0.115), r(0.09));
      for (let i = 0; i < 3; i++) mesh(new THREE.CylinderGeometry(0.002, 0.002, r(0.025), 5), new THREE.MeshStandardMaterial({ color: '#d4af53', metalness: 0.9, roughness: 0.3 }), this.chest, r(0.004) * (i - 1), -r(0.15), r(0.09));
    }
    if (ex.includes('clipboard')) {
      const hand = this.arms[1].wr;
      const cb = mesh(new THREE.BoxGeometry(r(0.13), r(0.17), 0.006), new THREE.MeshStandardMaterial({ color: '#8a5a2e', roughness: 0.8 }), hand, 0.02, -r(0.08), r(0.03));
      mesh(new THREE.PlaneGeometry(r(0.115), r(0.14)), new THREE.MeshStandardMaterial({ color: '#f8f6ef' }), cb, 0, -r(0.01), 0.0035);
      cb.rotation.set(-0.9, 0.2, 0);
    }
    if (ex.includes('ladle')) {
      const hand = this.arms[0].wr;
      const st = mesh(new THREE.CylinderGeometry(0.006, 0.006, r(0.2), 6), new THREE.MeshStandardMaterial({ color: '#c0c0c0', metalness: 0.9, roughness: 0.3 }), hand, 0, -r(0.1), 0.01);
      mesh(new THREE.SphereGeometry(0.03, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), st.material as THREE.Material, st, 0, -r(0.1), 0);
    }
  }

  /**
   * Freeze the current pose into one mesh per material (a handful of draw calls instead of ~70): for the many
   * background people (vendors behind stalls) who don't need to move.
   */
  bake(): THREE.Group {
    this.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.visible) return;
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g = g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      const mat = m.material as THREE.Material;
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat)!.push(g);
    });
    const out = new THREE.Group();
    for (const [mat, gs] of byMat) {
      const merged = mergeGeometries(gs, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      out.add(mesh);
    }
    out.position.copy(this.root.position); out.quaternion.copy(this.root.quaternion); out.scale.copy(this.root.scale);
    return out;
  }

  /** the character looks at a point (world), talks (waves a hand), or walks at `speed` m/s */
  update(dt: number, o: { lookAt?: THREE.Vector3 | null; talk?: boolean; speed?: number } = {}) {
    this.t += dt;
    const t = this.t;
    const sp = o.speed ?? 0;
    // blink every few seconds
    this.blinkT -= dt;
    const b = this.blinkT < 0.12 ? 1 - Math.abs(this.blinkT - 0.06) / 0.06 : 0;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 3.5;
    for (const l of this.lids) l.rotation.x = -0.12 + b * 1.2;
    // breathing + weight shift
    const breathe = Math.sin(t * 1.6) * 0.012;
    this.chest.scale.set(1 + breathe * 0.5, 1 + breathe, 1 + breathe);
    if (sp < 0.1) {
      this.hips.position.x = Math.sin(t * 0.35) * 0.012;
      this.hips.rotation.z = Math.sin(t * 0.35) * 0.02;
      for (const L of this.legs) { L.hip.rotation.set(0, 0, -L.s * 0.02); L.knee.rotation.x = 0.03 + (Math.sin(t * 0.35) * L.s > 0 ? 0.06 : 0); L.ank.rotation.x = -0.03; }
      for (const A of this.arms) { A.sh.rotation.x = Math.sin(t * 1.6 + A.s) * 0.02; A.el.rotation.x = -0.2; }
    } else {
      this.walkPh += dt * (1.4 + sp * 0.9) * Math.PI;
      const ph = this.walkPh;
      for (const L of this.legs) {
        const a = Math.sin(ph + (L.s > 0 ? 0 : Math.PI));
        L.hip.rotation.x = -a * 0.42;
        L.knee.rotation.x = Math.max(0, Math.cos(ph + (L.s > 0 ? 0 : Math.PI))) * 0.75;
        L.ank.rotation.x = a * 0.15;
      }
      for (const A of this.arms) { const a = Math.sin(ph + (A.s > 0 ? Math.PI : 0)); A.sh.rotation.x = -a * 0.35; A.el.rotation.x = -0.3 - Math.max(0, a) * 0.2; }
      this.hips.position.y = this.look.height * 0.52 + Math.abs(Math.cos(ph)) * 0.018;
      this.hips.rotation.y = Math.sin(ph) * 0.08;
    }
    // talking: a friendly wave / gesture with the right hand
    this.talkT = Math.max(0, Math.min(1, this.talkT + (o.talk ? dt * 3 : -dt * 3)));
    if (this.talkT > 0) {
      const A = this.arms[1];
      A.sh.rotation.x = THREE.MathUtils.lerp(A.sh.rotation.x, -1.1, this.talkT);
      A.sh.rotation.z = THREE.MathUtils.lerp(-0.08, -0.35, this.talkT);
      A.el.rotation.x = THREE.MathUtils.lerp(A.el.rotation.x, -1.3 + Math.sin(t * 7) * 0.25, this.talkT);
    } else this.arms[1].sh.rotation.z = -0.08;
    // look at the cat (head first, then a little of the body)
    let want = 0;
    if (o.lookAt) {
      const w = this.root.worldToLocal(o.lookAt.clone());
      want = THREE.MathUtils.clamp(Math.atan2(w.x, w.z), -1.1, 1.1);
    }
    this.yaw += (want - this.yaw) * Math.min(1, dt * 4);
    this.neck.rotation.y = this.yaw * 0.45;
    this.head.rotation.y = this.yaw * 0.45;
    this.head.rotation.x = Math.sin(t * 0.7) * 0.03 + (o.lookAt ? 0.12 : 0);
    this.spine.rotation.y = this.yaw * 0.15;
  }
}

// ------------------------------------------------------------------------------------------------------------
// the three named characters
// ------------------------------------------------------------------------------------------------------------
export const CHARACTERS: Record<string, { name: string; role: string; look: Look; lines: string[] }> = {
  sri: {
    name: 'ป้าศรี', role: 'แม่ค้าข้าวซอย · ดูแลป้ายหางาน',
    look: {
      height: 1.54, build: 1.16, skin: '#b07a55', female: true, age: 58, eyes: '#2e1b10',
      hair: { style: 'bun', color: '#1d1714' },
      top: { kind: 'blouse', tex: CLOTH.floral('#5a3f8c'), sleeve: 'short' },
      bottom: { kind: 'phasin', tex: CLOTH.phasin('#6b1424', '#1d4d3a') },
      shoes: '#5a3a22', extras: ['apron', 'ladle', 'glasses'],
    },
    lines: ['มาแล้วเหรอลูก วันนี้มีงานให้ทำเยอะเลยเจ้า', 'ส่งข้าวซอยให้ป้าหน่อยได้ก่อ ร้อนๆ อย่าให้เย็นนะ', 'กินข้าวกินปลาแล้วยังลูก', 'ขยันๆ เดี๋ยวก็รวยเหมือนเจ้าสัวท่าแพ'],
  },
  jan: {
    name: 'ลุงจันทร์', role: 'คนขับรถแดง 30 ปี',
    look: {
      height: 1.67, build: 0.92, skin: '#93603e', female: false, age: 62, eyes: '#2a1a10',
      hair: { style: 'short', color: '#262220' },
      top: { kind: 'polo', tex: CLOTH.plain('#3d6f9a'), sleeve: 'short' },
      bottom: { kind: 'trousers', tex: CLOTH.plain('#4a4238') },
      shoes: '#2a2420', extras: ['cap', 'moustache', 'watch'],
    },
    lines: ['ไปไหนครับ รถแดงลุงวิ่งทั่วเชียงใหม่', 'สมัยก่อนลุงขับจากท่าแพไปกาดหลวง วันละสิบเที่ยว', 'อยากลองขับเองไหม ลุงให้ยืม', 'นั่งดีๆ นะ ทางนี้คนเยอะ'],
  },
  nun: {
    name: 'พี่นุ่น', role: 'นายหน้าอสังหา · ห้องพักให้เช่า',
    look: {
      height: 1.62, build: 0.9, skin: '#c28f68', female: true, age: 31, eyes: '#3a2418',
      hair: { style: 'pony', color: '#15110f' },
      top: { kind: 'shirt', tex: CLOTH.plain('#f4f1ea', 0.03), sleeve: 'long' },
      bottom: { kind: 'trousers', tex: CLOTH.plain('#1f2a44') },
      shoes: '#1a1a1a', extras: ['lanyard', 'clipboard', 'watch'],
    },
    lines: ['สวัสดีค่ะ สนใจลงทุนห้องพักไหมคะ', 'ย่านนี้นักท่องเที่ยวเยอะ ห้องเต็มทุกคืนเลยค่ะ', 'ดูแลผู้เช่าดีๆ เขาจะอยู่นาน ค่าเช่าก็ไหลเข้าทุกวัน', 'มีเรื่องซ่อมแซมเมื่อไหร่ รีบไปดูนะคะ ผู้เช่าจะได้ไม่ย้ายออก'],
  },
};
