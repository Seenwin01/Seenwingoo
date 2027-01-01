import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildEyes, type Eyes } from './cateyes';
import { bodyHair, COATS, furShellMaterial, headHair, legHair, shellGeometry, tailHair, type Coat, type FurUniforms } from './catfur';

/*
 * A long-haired Persian cat built like a real cat (cobby body, round head, flat face, big round eyes, small
 * low-set ears), drawn at 1.25× life size so it reads well from the third-person camera. Long fur comes from
 * shell rendering (catfur.ts): a full mane, bushy tail, "trousers" on the hind legs, short hair on the face.
 *
 * Anatomy (life-size metres, +z = forward, y = up, origin on the ground under the body)
 *  - spine chain  pelvis → mid-spine → chest → neck → head, flexes in the gallop
 *  - fore legs    shoulder → elbow (points back) → wrist → toes
 *  - hind legs    hip → knee (points forward) → hock → toes: cats are digitigrade and stand on
 *                 their toes, so the "backwards knee" is really the ankle (hock)
 *  - tail         10 bones, ~30 cm
 * Skin: one continuous skinned tube per body part (no visible joints), fur texture with tabby
 * stripes, white muzzle/chest/belly/socks, fibre normal map and a soft sheen like real fur.
 *
 * Motion
 *  - feet are placed by inverse kinematics, so paws plant on the ground and never slide
 *  - gait changes with speed like a real cat: walk (lateral sequence LH→LF→RH→RF),
 *    trot (diagonal pairs), rotary gallop (spine flexes and extends, all four feet leave the ground)
 *  - leans into turns and looks where it is going; head stays level while the body bobs
 *  - idle: breathing, blinking, ear twitches, looking around, tail tip flicks; after a few
 *    seconds it sits down and wraps its tail around its paws
 */

const S = 1.25; // display scale (close to life size; a touch bigger so it reads on a phone)

// ---------------------------------------------------------------------------
// Fur textures (canvas): u runs around a body part, v along it
// ---------------------------------------------------------------------------
// coat colours (Persian coats are solid or tipped: base, a darker and a lighter shade)
let coat: Coat = COATS[0];
/** set only while a rival cat is being built, so its coat never touches the player's saved one */
let coatOverride: string | null = null;
const loadCoat = () => { try { return COATS.find((c) => c.id === localStorage.getItem('city_cat_coat')) ?? COATS[0]; } catch { return COATS[0]; } };

export function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const mix3 = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

type FurFn = (u: number, v: number) => { stripe: number; white: number };

function furTexture(fn: FurFn, w = 256, h = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w, v = 1 - y / h; // canvas top row = v 1 (flipY)
      const { stripe, white } = fn(u, v);
      // fine fibre noise + broad colour variation so the coat isn't flat
      const fib = vnoise(u * 90, v * 14) * 0.5 + vnoise(u * 200, v * 30) * 0.5;
      let col = mix3(coat.base, coat.shade, Math.min(1, stripe));
      col = mix3(col, coat.light, Math.min(1, white * coat.under));
      const k = 0.86 + fib * 0.26;
      const i = (y * w + x) * 4;
      img.data[i] = Math.min(255, col[0] * k);
      img.data[i + 1] = Math.min(255, col[1] * k);
      img.data[i + 2] = Math.min(255, col[2] * k);
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Fibre normal map: thin streaks running along the hair direction (v). */
function furNormal(): THREE.CanvasTexture {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const img = g.createImageData(n, n);
  const H = (x: number, y: number) => vnoise(x * 0.9, y * 0.12) * 0.6 + vnoise(x * 2.1, y * 0.3) * 0.4;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * 2.2;
      const dy = (H(x, y + 1) - H(x, y - 1)) * 0.6;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      img.data[i] = (-dx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (-dy / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

function furMaterial(fn: FurFn, normal: THREE.Texture): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    map: furTexture(fn),
    normalMap: normal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.82,
    sheen: 1,
    sheenColor: new THREE.Color('#ffd9ad'),
    sheenRoughness: 0.55,
  });
}

// ---------------------------------------------------------------------------
// Loft: a smooth skinned tube through elliptical cross-sections
// ---------------------------------------------------------------------------
export interface Sec { c: THREE.Vector3; w: number; h: number }
export type Weights = (t: number) => Array<[number, number]>; // arc position 0..1 → [bone index, weight]

export function loft(secs: Sec[], weights: Weights, radial = 18, caps: [boolean, boolean] = [true, true]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
  const X = new THREE.Vector3(1, 0, 0);
  const lens = [0];
  for (let i = 1; i < secs.length; i++) lens.push(lens[i - 1] + secs[i].c.distanceTo(secs[i - 1].c));
  const total = lens[lens.length - 1];
  const skin = (t: number) => {
    const w = weights(t).slice(0, 4);
    while (w.length < 4) w.push([0, 0]);
    const sum = w.reduce((a, b) => a + b[1], 0) || 1;
    si.push(...w.map((x) => x[0]));
    sw.push(...w.map((x) => x[1] / sum));
  };
  secs.forEach((s, i) => {
    const prev = secs[Math.max(0, i - 1)].c, next = secs[Math.min(secs.length - 1, i + 1)].c;
    const T = next.clone().sub(prev).normalize();
    const B = new THREE.Vector3().crossVectors(T, X).normalize();
    const Xs = new THREE.Vector3().crossVectors(B, T).normalize();
    const t = lens[i] / total;
    for (let r = 0; r <= radial; r++) {
      const a = (r / radial) * Math.PI * 2;
      const p = s.c.clone().addScaledVector(Xs, Math.cos(a) * s.w).addScaledVector(B, Math.sin(a) * s.h);
      pos.push(p.x, p.y, p.z);
      uv.push(r / radial, t);
      skin(t);
    }
  });
  const ring = radial + 1;
  for (let i = 0; i < secs.length - 1; i++)
    for (let r = 0; r < radial; r++) {
      const a = i * ring + r, b = a + 1, c = a + ring, d = c + 1;
      idx.push(a, b, c, b, d, c); // outward-facing
    }
  // rounded end caps: a centre vertex pushed slightly outwards
  const cap = (i: number, dir: number, t: number) => {
    const s = secs[i];
    const other = secs[i + dir].c;
    const out = s.c.clone().sub(other).normalize();
    const p = s.c.clone().addScaledVector(out, Math.min(s.w, s.h) * 0.8);
    const ci = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    uv.push(0.5, t);
    skin(t);
    for (let r = 0; r < radial; r++) {
      const a = i * ring + r, b = a + 1;
      if (dir > 0) idx.push(ci, b, a);
      else idx.push(ci, a, b);
    }
  };
  if (caps[0]) cap(0, 1, 0);
  if (caps[1]) cap(secs.length - 1, -1, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Catmull-Rom subdivision of cross-sections → smooth, organic silhouettes instead of facets. */
export function smoothSecs(secs: Sec[], n = 3): Sec[] {
  const out: Sec[] = [];
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  for (let i = 0; i < secs.length - 1; i++) {
    const a = secs[Math.max(0, i - 1)], b = secs[i], c = secs[i + 1], d = secs[Math.min(secs.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({
        c: new THREE.Vector3(cr(a.c.x, b.c.x, c.c.x, d.c.x, t), cr(a.c.y, b.c.y, c.c.y, d.c.y, t), cr(a.c.z, b.c.z, c.c.z, d.c.z, t)),
        w: Math.max(0.002, cr(a.w, b.w, c.w, d.w, t)),
        h: Math.max(0.002, cr(a.h, b.h, c.h, d.h, t)),
      });
    }
  }
  out.push(secs[secs.length - 1]);
  return out;
}

/** Linear blend between bones anchored at arc positions (anchors ascending). */
export function chainWeights(anchors: number[], bones: number[]): Weights {
  return (t) => {
    if (t <= anchors[0]) return [[bones[0], 1]];
    for (let i = 0; i < anchors.length - 1; i++) {
      if (t <= anchors[i + 1]) {
        const k = smooth(0, 1, (t - anchors[i]) / (anchors[i + 1] - anchors[i]));
        return [[bones[i], 1 - k], [bones[i + 1], k]];
      }
    }
    return [[bones[bones.length - 1], 1]];
  };
}

// ---------------------------------------------------------------------------
// Rig
// ---------------------------------------------------------------------------
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// rest-pose joint positions (life size)
const J = {
  pelvis: V(0, 0.21, -0.12),
  spine: V(0, 0.222, 0.0),
  chest: V(0, 0.215, 0.11),
  neck: V(0, 0.238, 0.178),
  head: V(0, 0.268, 0.222),
  tail: V(0, 0.228, -0.19),
};
interface LegDef { side: number; front: boolean; joints: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] }
const LEGS: LegDef[] = [
  // order: LH, LF, RH, RF   (left = +x)
  { side: 1, front: false, joints: [V(0.045, 0.2, -0.135), V(0.045, 0.13, -0.085), V(0.045, 0.06, -0.165), V(0.045, 0.008, -0.145)] },
  { side: 1, front: true, joints: [V(0.042, 0.205, 0.135), V(0.042, 0.125, 0.115), V(0.042, 0.035, 0.14), V(0.042, 0.008, 0.165)] },
  { side: -1, front: false, joints: [V(-0.045, 0.2, -0.135), V(-0.045, 0.13, -0.085), V(-0.045, 0.06, -0.165), V(-0.045, 0.008, -0.145)] },
  { side: -1, front: true, joints: [V(-0.042, 0.205, 0.135), V(-0.042, 0.125, 0.115), V(-0.042, 0.035, 0.14), V(-0.042, 0.008, 0.165)] },
];
const TAIL_N = 10;
const TAIL_SEG = 0.03;

interface LegRig {
  def: LegDef;
  bones: [THREE.Bone, THREE.Bone, THREE.Bone];
  lenA: number; lenB: number; lenC: number;
  rest: [number, number, number]; // rest global angles in the parent frame (0 = straight down, + = forward)
  neutralZ: number;
}

/** angle of vector (dy, dz) measured from straight down, positive towards +z */
export const angDown = (dy: number, dz: number) => Math.atan2(dz, -dy);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What the player is doing with the cat this frame (set by the game loop). */
export interface CatAction {
  crouch?: boolean; // stalking low to the ground
  windup?: boolean; // the butt-wiggle just before a pounce
  airborne?: boolean;
  pounce?: boolean; // airborne in a pounce (front paws reaching) rather than a jump
  vy?: number; // vertical speed, game units/s (+ = rising)
  landing?: number; // 1 → 0 just after touching down (absorbs the impact)
}

export class Cat {
  readonly root = new THREE.Group();
  private rig = new THREE.Group();
  private pelvis = new THREE.Bone();
  private spine = new THREE.Bone();
  private chest = new THREE.Bone();
  private neck = new THREE.Bone();
  private headBone = new THREE.Bone();
  private tail: THREE.Bone[] = [];
  private legs: LegRig[] = [];
  private eyes: THREE.Group[] = [];
  private ears: THREE.Group[] = [];
  private shadowBlob: THREE.Mesh;
  /** coat-coloured materials and the pattern that paints them (rebuilt when the coat changes) */
  private coatMats: Array<[THREE.MeshPhysicalMaterial, FurFn]> = [];
  private furU: FurUniforms[] = [];
  private eyesRig!: Eyes;
  private skeleton!: THREE.Skeleton;
  private headGroup!: THREE.Group;
  private worn: Record<string, THREE.Object3D | null> = { head: null, neck: null };
  private bodyFurU!: FurUniforms;
  private headFurU!: FurUniforms;
  /** hair dynamics: one spring-damper per bone (rig space) fed by the bone's real acceleration and air drag */
  private hair: Array<{ prev: THREE.Vector3; vel: THREE.Vector3; x: THREE.Vector3; xv: THREE.Vector3; init: boolean }> = [];
  private windDir = new THREE.Vector3(0.55, 0, -0.83); // prevailing breeze (world)
  private windK = 0.35;
  private hairT = 0;
  private noseMat!: THREE.MeshStandardMaterial;
  coat: Coat;

  private phase = 0;
  private time = 0;
  private v = 0; // smoothed speed (life-size m/s)
  private lastYaw = 0;
  private turn = 0; // smoothed turn rate rad/s
  private idle = 0;
  private sit = 0;
  private blinkAt = 1.5;
  private blink = 0;
  private lookAt = 0;
  private lookTarget = new THREE.Vector2();
  private look = new THREE.Vector2();
  private earTwitch = [0, 0];
  private tailFlick = 0;
  private crouchT = 0;
  private airT = 0;
  private wiggleT = 0;

  constructor(private layers = 12) {
    coat = coatOverride ? (COATS.find((c) => c.id === coatOverride) ?? COATS[0]) : loadCoat();
    this.coat = coat;
    this.root.add(this.rig);
    this.rig.scale.setScalar(S);

    // ---- skeleton ------------------------------------------------------
    const rel = (b: THREE.Bone, at: THREE.Vector3, parentAt: THREE.Vector3) => b.position.copy(at).sub(parentAt);
    this.pelvis.position.copy(J.pelvis);
    this.rig.add(this.pelvis);
    rel(this.spine, J.spine, J.pelvis); this.pelvis.add(this.spine);
    rel(this.chest, J.chest, J.spine); this.spine.add(this.chest);
    rel(this.neck, J.neck, J.chest); this.chest.add(this.neck);
    rel(this.headBone, J.head, J.neck); this.neck.add(this.headBone);
    let parent: THREE.Bone = this.pelvis;
    let parentAt = J.pelvis;
    for (let i = 0; i < TAIL_N; i++) {
      const b = new THREE.Bone();
      const at = J.tail.clone().add(V(0, 0, -TAIL_SEG * i));
      rel(b, at, parentAt);
      parent.add(b);
      this.tail.push(b);
      parent = b; parentAt = at;
    }
    for (const def of LEGS) {
      const par = def.front ? this.chest : this.pelvis;
      const parAt = def.front ? J.chest : J.pelvis;
      const [a, b, c, d] = def.joints;
      const b0 = new THREE.Bone(), b1 = new THREE.Bone(), b2 = new THREE.Bone();
      rel(b0, a, parAt); par.add(b0);
      rel(b1, b, a); b0.add(b1);
      rel(b2, c, b); b1.add(b2);
      const rA = angDown(b.y - a.y, b.z - a.z), rB = angDown(c.y - b.y, c.z - b.z), rC = angDown(d.y - c.y, d.z - c.z);
      this.legs.push({
        def, bones: [b0, b1, b2],
        lenA: a.distanceTo(b), lenB: b.distanceTo(c), lenC: c.distanceTo(d),
        rest: [rA, rB, rC], neutralZ: d.z,
      });
    }
    this.rig.updateMatrixWorld(true);

    // ---- fur materials -------------------------------------------------
    const nrm = furNormal();
    // Persian: a solid coat, slightly darker along the back, lighter in the ruff, bib and belly
    // body: up = u 0.25, belly = u 0.75; v 0 = rump, 1 = neck
    const bodyFn: FurFn = (u, v) => {
      const up = Math.cos((u - 0.25) * Math.PI * 2);
      const n = vnoise(u * 10, v * 6) * 0.25;
      const bib = smooth(0.7, 0.92, v) * smooth(0.55, -0.1, up); // chest and the ruff under the chin
      return { stripe: smooth(0.2, 1, up) * 0.35 + n, white: Math.min(1, smooth(-0.1, -0.6, up) + bib * 1.2) };
    };
    const legFn: FurFn = (u, v) => ({ stripe: 0.12 + vnoise(v * 9, 3) * 0.15, white: Math.min(1, smooth(0.25, 0.7, v) + smooth(0.2, -0.6, Math.cos((u - 0.25) * Math.PI * 2)) * 0.6) });
    const tailFn: FurFn = (u, v) => ({ stripe: 0.15 + vnoise(u * 6, v * 12) * 0.2, white: 0.3 + vnoise(u * 5, v * 8) * 0.2 });
    const headFn: FurFn = (u, v) => {
      const du = Math.abs(((u - 0.25 + 1.5) % 1) - 0.5);
      // faint darker lines on the forehead, golden crown, white muzzle, chin and lower cheeks
      const lines = smooth(0.72, 0.92, Math.sin(du * 38 * Math.PI) * 0.5 + 0.5) * smooth(0.6, 0.72, v) * smooth(0.16, 0.06, du) * 0.45;
      const tear = smooth(0.012, 0.0, Math.abs(du - (0.035 + (0.52 - v) * 0.15))) * smooth(0.36, 0.44, v) * smooth(0.55, 0.5, v) * 0.6;
      return { stripe: smooth(0.7, 0.95, v) * 0.3 + lines + tear, white: Math.min(1, smooth(0.54, 0.4, v) + smooth(0.5, 0.42, v) * smooth(0.3, 0.2, du) * 0.3) };
    };
    const bodyMat = furMaterial(bodyFn, nrm), legMat = furMaterial(legFn, nrm), tailMat = furMaterial(tailFn, nrm), headMat = furMaterial(headFn, nrm);
    this.coatMats.push([bodyMat, bodyFn], [legMat, legFn], [tailMat, tailFn], [headMat, headFn]);
    const whiteFn: FurFn = () => ({ stripe: 0, white: 0.35 });
    const whiteMat = furMaterial(whiteFn, nrm);
    this.coatMats.push([whiteMat, whiteFn]);

    // ---- skinned body parts ---------------------------------------------
    const bones: THREE.Bone[] = [];
    this.rig.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); });
    const skeleton = new THREE.Skeleton(bones);
    this.skeleton = skeleton;
    const bi = (b: THREE.Bone) => bones.indexOf(b);
    const addSkinned = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.SkinnedMesh(geo, mat);
      m.castShadow = true;
      m.frustumCulled = false;
      this.rig.add(m);
      m.bind(skeleton);
      return m;
    };

    // torso + neck: rump → haunches → waist → ribcage → chest → neck
    const torsoSecs: Sec[] = [
      [-0.212, 0.016, 0.018, 0.222], [-0.2, 0.042, 0.046, 0.222], [-0.178, 0.06, 0.066, 0.218], [-0.13, 0.068, 0.074, 0.212],
      [-0.075, 0.06, 0.063, 0.214], [-0.02, 0.058, 0.063, 0.21], [0.03, 0.063, 0.073, 0.2], [0.08, 0.066, 0.08, 0.193],
      [0.125, 0.061, 0.078, 0.194], [0.158, 0.054, 0.07, 0.205], [0.18, 0.047, 0.058, 0.222], [0.2, 0.043, 0.05, 0.24],
      [0.218, 0.04, 0.044, 0.258],
    ].map(([z, w, h, y]) => ({ c: V(0, y, z), w: w * 1.12, h: h * 1.08 })); // cobby: broad, deep chest
    const furParts: Array<[THREE.BufferGeometry, (p: THREE.Vector3) => number, FurFn]> = [];
    const torsoGeo = loft(smoothSecs(torsoSecs, 4), chainWeights([0.2, 0.47, 0.75, 0.93], [bi(this.pelvis), bi(this.spine), bi(this.chest), bi(this.neck)]), 28);
    addSkinned(torsoGeo, bodyMat);
    furParts.push([torsoGeo, bodyHair, bodyFn]);

    // legs: tube through the joint chain, thick at the thigh/shoulder, slim at the wrist, round paw
    for (const leg of this.legs) {
      const [a, b, c, d] = leg.def.joints;
      const lerp = (p: THREE.Vector3, q: THREE.Vector3, t: number) => p.clone().lerp(q, t);
      // Persian legs: short and thick-boned
      const thick = (leg.def.front ? [0.036, 0.027, 0.019, 0.0145] : [0.056, 0.036, 0.019, 0.0135]).map((t) => t * 1.22);
      // upper limb starts inside the body so the haunch / shoulder blends into the torso
      const top = a.clone().add(V(-leg.def.side * 0.012, 0.045, leg.def.front ? 0.0 : 0.005));
      const secs: Sec[] = [
        { c: top, w: thick[0] * 0.55, h: thick[0] * 0.75 },
        { c: a.clone().add(V(0, 0.012, 0)), w: thick[0] * 0.68, h: thick[0] * 0.95 },
        { c: lerp(a, b, 0.4), w: thick[0] * 0.56, h: thick[0] * 0.8 },
        { c: lerp(a, b, 0.75), w: thick[1] * 0.7, h: thick[1] * 0.9 },
        { c: b.clone(), w: thick[1] * 0.62, h: thick[1] * 0.8 },
        { c: lerp(b, c, 0.5), w: thick[2] * 0.7, h: thick[2] * 0.85 },
        { c: c.clone(), w: thick[3] * 0.85, h: thick[3] * 0.9 },
        { c: lerp(c, d, 0.6), w: thick[3] * 1.05, h: thick[3] * 0.95 },
        { c: d.clone().add(V(0, 0.002, 0.006)), w: thick[3] * 0.9, h: thick[3] * 0.6 },
      ];
      const [b0, b1, b2] = leg.bones;
      const par = leg.def.front ? this.chest : this.pelvis;
      const legGeo = loft(smoothSecs(secs, 3), chainWeights([0.12, 0.28, 0.45, 0.72, 0.82], [bi(par), bi(b0), bi(b1), bi(b1), bi(b2)]), 14);
      addSkinned(legGeo, legMat);
      furParts.push([legGeo, legHair, legFn]);
    }

    // tail: tapering tube with a rounded tip
    const tailSecs: Sec[] = [];
    for (let i = 0; i <= TAIL_N; i++) {
      const r = 0.016 - (i / TAIL_N) * 0.005;
      tailSecs.push({ c: J.tail.clone().add(V(0, 0, 0.012 - TAIL_SEG * i)), w: r, h: r });
    }
    const tailIdx = this.tail.map(bi);
    const tailGeo = loft(smoothSecs(tailSecs, 2), chainWeights(tailSecs.map((_, i) => i / TAIL_N), [bi(this.pelvis), ...tailIdx]), 12);
    addSkinned(tailGeo, tailMat);
    furParts.push([tailGeo, tailHair, tailFn]);

    // ---- long fur: all body shells in one skinned mesh (one draw call) ----
    const bodyShells = mergeGeometries(furParts.map(([g, fn, pat]) => shellGeometry(g, this.layers, fn, pat)))!;
    const bodyFur = furShellMaterial({ length: 0.026, comb: 0.3, density: 900 });
    this.furU.push(bodyFur.u);
    const shells = new THREE.SkinnedMesh(bodyShells, bodyFur.mat);
    shells.frustumCulled = false;
    shells.renderOrder = 1;
    this.rig.add(shells);
    shells.bind(skeleton);

    // ---- head (rigid, parented to the head bone) --------------------------
    const head = new THREE.Group();
    this.headBone.add(head);
    this.headGroup = head;
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Vector3, s = V(1, 1, 1)) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.copy(p);
      mesh.scale.copy(s);
      mesh.castShadow = true;
      head.add(mesh);
      return mesh;
    };
    // Persian head: big round cranium, full cheeks and a flat face (short broad muzzle set back into the face)
    const furry: THREE.Mesh[] = [];
    furry.push(mk(new THREE.SphereGeometry(0.052, 30, 22), headMat, V(0, 0.004, -0.006), V(1.12, 0.97, 0.82))); // flat-faced
    furry.push(mk(new THREE.SphereGeometry(0.03, 18, 14), headMat, V(0.027, -0.013, 0.012), V(1, 0.9, 0.9)));
    furry.push(mk(new THREE.SphereGeometry(0.03, 18, 14), headMat, V(-0.027, -0.013, 0.012), V(1, 0.9, 0.9)));
    furry.push(mk(new THREE.SphereGeometry(0.02, 16, 12), whiteMat, V(0, -0.017, 0.037), V(1.3, 0.78, 0.55)));
    furry.push(mk(new THREE.SphereGeometry(0.0125, 14, 10), whiteMat, V(0.0095, -0.02, 0.043), V(1, 0.8, 0.6)));
    furry.push(mk(new THREE.SphereGeometry(0.0125, 14, 10), whiteMat, V(-0.0095, -0.02, 0.043), V(1, 0.8, 0.6)));
    furry.push(mk(new THREE.SphereGeometry(0.011, 12, 8), whiteMat, V(0, -0.031, 0.034), V(1, 0.6, 0.8)));
    // the short nose bridge the leather sits on (Persian: short and broad)
    furry.push(mk(new THREE.SphereGeometry(0.0115, 16, 12), headMat, V(0, -0.003, 0.034), V(1.05, 0.95, 0.9)));
    // nose: short and set high, right between the eyes (the Persian "break")
    // nose leather: a rounded inverted triangle with two comma-shaped nostrils
    this.noseMat = new THREE.MeshStandardMaterial({ color: coat.nose, roughness: 0.55 });
    {
      const sh = new THREE.Shape();
      sh.moveTo(-0.0062, 0.0032); sh.quadraticCurveTo(0, 0.0046, 0.0062, 0.0032);
      sh.quadraticCurveTo(0.0068, 0.0018, 0.0046, -0.0004); sh.quadraticCurveTo(0.0016, -0.0034, 0, -0.0046);
      sh.quadraticCurveTo(-0.0016, -0.0034, -0.0046, -0.0004); sh.quadraticCurveTo(-0.0068, 0.0018, -0.0062, 0.0032);
      const ng = new THREE.ExtrudeGeometry(sh, { depth: 0.0006, bevelEnabled: true, bevelThickness: 0.0011, bevelSize: 0.0008, bevelSegments: 4, curveSegments: 10 });
      const nose = mk(ng, this.noseMat, V(0, -0.0015, 0.0433), V(0.88, 0.88, 0.88));
      nose.rotation.x = -0.5; // tipped to face forward and a little down
      const nostril = new THREE.MeshStandardMaterial({ color: '#2a1614', roughness: 0.8 });
      for (const sx of [1, -1]) {
        const n = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 8, 6), nostril);
        n.position.set(sx * 0.0026, -0.0006, 0.0032);
        n.scale.set(1.2, 0.6, 0.5); n.rotation.z = sx * 0.6;
        nose.add(n);
      }
    }
    // philtrum and the "Y" of the mouth between the whisker pads
    {
      const mouthMat = new THREE.MeshStandardMaterial({ color: '#6a4a44', roughness: 0.7 });
      const line = (pts: THREE.Vector3[]) => mk(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0003, 4), mouthMat, V(0, 0, 0));
      line([V(0, -0.0068, 0.0492), V(0, -0.0105, 0.0488), V(0, -0.0135, 0.0482)]);
      for (const sx of [1, -1]) line([V(0, -0.0135, 0.0482), V(sx * 0.004, -0.0162, 0.0472), V(sx * 0.0085, -0.0158, 0.0455)]);
    }
    // eyes: real-size eyeballs set into the face, painted iris, pupil that follows the light, clear cornea, lids
    this.eyesRig = buildEyes(head, coat.eye, { r: 0.0112, x: 0.0196, y: 0.008, z: 0.029, yaw: 0.22 });
    this.eyes = this.eyesRig.rigs.map((e) => e.group);
    // ears: curved triangular shells with pink insides and ear tufts
    const earGeo = (() => {
      const g = new THREE.ConeGeometry(0.023, 0.04, 14, 3, true, -Math.PI * 0.6, Math.PI * 1.2);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * 0.55); // flatten front-to-back
      g.computeVertexNormals();
      return g;
    })();
    const earIn = new THREE.MeshStandardMaterial({ color: '#f1ddd0', roughness: 0.9, side: THREE.DoubleSide }); // pale: full of ear tufts
    const earFn: FurFn = () => ({ stripe: 0.35, white: 0 });
    const earOut = furMaterial(earFn, nrm);
    this.coatMats.push([earOut, earFn]);
    earOut.side = THREE.DoubleSide;
    for (const sx of [1, -1]) {
      const ear = new THREE.Group();
      ear.position.set(sx * 0.034, 0.042, -0.012);
      ear.scale.set(1.0, 0.95, 1.0); // medium ears, rounded tips, tufts inside (doll-face Persian)
      ear.rotation.set(-0.12, sx * 0.25, sx * -0.38);
      head.add(ear);
      const outer = new THREE.Mesh(earGeo, earOut);
      outer.position.y = 0.019;
      outer.rotation.y = Math.PI; // open side faces forward
      outer.castShadow = true;
      ear.add(outer);
      const inner = new THREE.Mesh(earGeo, earIn);
      inner.position.set(0, 0.017, 0.002);
      inner.rotation.y = Math.PI;
      inner.scale.set(0.78, 0.82, 0.6);
      ear.add(inner);
      this.ears.push(ear);
    }
    // whiskers: fine translucent lines fanning out from the whisker pads
    const wpos: number[] = [];
    for (const sx of [1, -1])
      for (let i = 0; i < 4; i++) {
        const y = -0.014 - i * 0.004;
        const start = V(sx * 0.013, y + 0.002, 0.048);
        const end = V(sx * (0.085 + i * 0.006), y - 0.004 + i * -0.006, 0.03 - i * 0.012);
        wpos.push(start.x, start.y, start.z, end.x, end.y, end.z);
      }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    head.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#fffaf0', transparent: true, opacity: 0.85 })));

    // long fur on the head: shells of the cranium, cheeks and muzzle, baked into head space
    const headGeo = mergeGeometries(furry.map((m) => {
      m.updateMatrix();
      const g = m.geometry.clone().applyMatrix4(m.matrix);
      g.deleteAttribute('uv'); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      return g.index ? g.toNonIndexed() : g;
    }))!;
    // uv for the head texture: spherical around the cranium
    {
      const pa = headGeo.getAttribute('position') as THREE.BufferAttribute, ua = headGeo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); ua.setXY(i, ((Math.atan2(z, -x) / (Math.PI * 2)) + 1) % 1, Math.acos(Math.max(-1, Math.min(1, y / (Math.hypot(x, y, z) || 1)))) / Math.PI * -1 + 1); }
    }
    const headFur = furShellMaterial({ length: 0.017, comb: 0.12, density: 1100 });
    headFur.u.uGravity.value = 0.12; // face hair doesn't hang over the eyes
    this.furU.push(headFur.u);
    this.headFurU = headFur.u;
    this.bodyFurU = bodyFur.u;
    const headShells = new THREE.Mesh(shellGeometry(headGeo, this.layers, headHair, headFn), headFur.mat);
    headShells.renderOrder = 1;
    head.add(headShells);

    this.applyCoatUniforms();

    // soft contact shadow so the paws feel grounded even with shadows off
    const blobTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.55)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    this.shadowBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2 * S, 0.5 * S),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.6 })
    );
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.012;
    this.root.add(this.shadowBlob);
  }

  /** breeze strength (0 calm … 1 strong): from the weather */
  setWind(k: number) { this.windK = k; }

  /**
   * Fur dynamics. Each bone carries a damped spring (natural frequency ~1.3 Hz, damping ratio 0.3): the hair on it
   * is pushed by inertia (opposite to the bone's acceleration) and by air drag (relative wind = wind − bone velocity).
   * So the coat lags when the cat sets off, swings forward when it stops, bounces on landing, streams back at a
   * gallop and lifts in gusts; tail hair follows every flick of the tail.
   */
  private updateHair(dt: number) {
    if (!(dt > 0)) return;
    this.hairT += dt;
    this.rig.updateMatrixWorld(true);
    const invQ = this.rig.getWorldQuaternion(new THREE.Quaternion()).invert();
    // gusts: slow swells with quicker puffs on top
    const t = this.hairT;
    const gust = this.windK * (0.55 + 0.3 * Math.sin(t * 0.43) * Math.sin(t * 0.19 + 1.3) + 0.25 * Math.max(0, Math.sin(t * 1.7 + Math.sin(t * 0.6))));
    const wind = this.windDir.clone().multiplyScalar(gust * 3.2); // m/s
    const bones = this.skeleton.bones;
    const K = 42, C = 2 * 0.42 * Math.sqrt(K); // heavy hair: slower, calmer swing
    const steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
    const p = new THREE.Vector3(), v = new THREE.Vector3(), a = new THREE.Vector3(), f = new THREE.Vector3();
    for (let i = 0; i < bones.length && i < this.bodyFurU.uBoneSway.value.length; i++) {
      let st = this.hair[i];
      if (!st) st = this.hair[i] = { prev: new THREE.Vector3(), vel: new THREE.Vector3(), x: new THREE.Vector3(), xv: new THREE.Vector3(), init: false };
      bones[i].getWorldPosition(p);
      if (!st.init || p.distanceTo(st.prev) > 1.5) { st.prev.copy(p); st.vel.set(0, 0, 0); st.init = true; }
      v.copy(p).sub(st.prev).divideScalar(dt);
      a.copy(v).sub(st.vel).divideScalar(dt);
      if (a.length() > 45) a.setLength(45);
      st.prev.copy(p);
      st.vel.lerp(v, Math.min(1, dt * 25));
      // force (world) → rig space: inertia + drag
      f.copy(a).multiplyScalar(-0.024).addScaledVector(wind.clone().sub(st.vel), 0.085).applyQuaternion(invQ);
      if (f.length() > 1.6) f.setLength(1.6);
      for (let k = 0; k < steps; k++) {
        st.xv.x += (K * (f.x - st.x.x) - C * st.xv.x) * h;
        st.xv.y += (K * (f.y - st.x.y) - C * st.xv.y) * h;
        st.xv.z += (K * (f.z - st.x.z) - C * st.xv.z) * h;
        st.x.addScaledVector(st.xv, h);
      }
      this.bodyFurU.uBoneSway.value[i].copy(st.x);
    }
    // the head (a separate mesh) follows the head bone's spring, a little stiffer (shorter hair)
    const hi = bones.indexOf(this.headBone);
    if (hi >= 0 && this.hair[hi]) this.headFurU.uSway.value.copy(this.hair[hi].x).multiplyScalar(0.7);
    // ripples of the breeze over the coat
    const wl = this.windDir.clone().applyQuaternion(invQ).multiplyScalar(gust * 0.18);
    for (const u of this.furU) { u.uWind.value.copy(wl); u.uTime.value = t; }
  }

  /** pupils follow the light: 0 = bright day … 1 = dark night */
  setLight(dark: number) { this.eyesRig.setLight(dark); }

  private applyCoatUniforms() {
    const rgb = (c: THREE.Color, a: number[]) => c.setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace);
    for (const u of this.furU) {
      const c = this.coat;
      rgb(u.uTip.value, c.tip); u.uTipAmt.value = c.tipAmt;
      rgb(u.uBase.value, c.base); rgb(u.uShade.value, c.shade); rgb(u.uLight.value, c.light); u.uUnder.value = c.under;
    }
    // lids: the fur round the eyes (between the golden crown and the white cheeks)
    const lid = new THREE.Color(); rgb(lid, this.coat.base.map((v, i) => (v + this.coat.light[i]) / 2));
    this.eyesRig?.setLidColour(lid);
  }

  /** another cat (a race rival) in its own coat; the player's coat and saved choice stay as they are */
  static rival(layers: number, coatId: string) {
    const keep = coat;
    coatOverride = coatId;
    try { return new Cat(layers); } finally { coatOverride = null; coat = keep; }
  }

  /**
   * Put something on the cat (head-local metres: +z = face, +y = up), or null to take it off.
   * 'head' sits on the crown, 'neck' round the neck just behind the jaw; both move with the head.
   */
  wear(slot: 'head' | 'neck', obj: THREE.Object3D | null) {
    const old = this.worn[slot];
    if (old) old.removeFromParent();
    this.worn[slot] = obj;
    if (obj) this.headGroup.add(obj);
  }

  /** switch the coat (white, cream, silver chinchilla, red, black): repaints the fur, eyes and nose */
  setCoat(id: string) {
    coat = COATS.find((c) => c.id === id) ?? COATS[0];
    this.coat = coat;
    try { localStorage.setItem('city_cat_coat', coat.id); } catch { /* private mode */ }
    const cache = new Map<FurFn, THREE.CanvasTexture>();
    const tex = (fn: FurFn) => { let t = cache.get(fn); if (!t) { t = furTexture(fn); cache.set(fn, t); } return t; };
    for (const [m, fn] of this.coatMats) { m.map?.dispose(); m.map = tex(fn); m.needsUpdate = true; }
    this.eyesRig.setColour(coat.eye);
    this.noseMat.color.set(coat.nose);
    this.applyCoatUniforms();
  }

  /**
   * @param dt seconds
   * @param speed metres/second the cat actually moved this frame (game units)
   */
  update(dt: number, speed: number, act: CatAction = {}) {
    dt = Math.min(dt, 0.1);
    const air = !!act.airborne;
    this.airT += ((air ? 1 : 0) - this.airT) * Math.min(1, dt * (air ? 16 : 22));
    const airB = smooth(0, 1, this.airT);
    const wantCrouch = act.windup || act.crouch ? 1 : 0;
    this.crouchT += (Math.max(wantCrouch, (act.landing ?? 0) * 0.75) - this.crouchT) * Math.min(1, dt * (wantCrouch ? 9 : 6));
    const stalk = smooth(0, 1, this.crouchT) * (1 - airB);
    this.wiggleT += ((act.windup ? 1 : 0) - this.wiggleT) * Math.min(1, dt * 12);
    const up = smooth(-1.2, 1.2, (act.vy ?? 0) / S);
    const pounceAir = act.pounce ? airB : 0;
    this.time += dt;
    const vr = speed / S; // life-size speed
    this.v += (vr - this.v) * Math.min(1, dt * 8);
    const v = this.v;

    // turning rate from the heading the game set this frame
    const yaw = this.root.rotation.y;
    const dyaw = wrapPi(yaw - this.lastYaw);
    this.lastYaw = yaw;
    this.turn += ((dt > 0 ? dyaw / dt : 0) - this.turn) * Math.min(1, dt * 6);
    const turn = THREE.MathUtils.clamp(this.turn, -4, 4);

    // ---- gait mix ----------------------------------------------------------
    const moving = v > 0.04 || air || !!act.windup || !!act.crouch;
    const wTrot = smooth(1.35, 1.75, v) * (1 - smooth(2.4, 2.9, v));
    const wGallop = smooth(2.4, 2.9, v);
    const wWalk = Math.max(0, 1 - wTrot - wGallop);
    const duty = wWalk * 0.62 + wTrot * 0.45 + wGallop * 0.32;
    const reach = wWalk * 0.2 + wTrot * 0.24 + wGallop * 0.4; // max foot sweep under the body
    const natural = wWalk * (0.26 + v * 0.18) + wTrot * (0.45 + v * 0.15) + wGallop * (0.75 + v * 0.18);
    const stride = Math.max(0.12, Math.min(natural, reach / duty));
    this.phase = (this.phase + (v * dt) / stride) % 1;
    const sweep = stride * duty * smooth(0.02, 0.3, v); // foot travel during stance → no sliding
    const lift = (wWalk * 0.03 + wTrot * 0.042 + wGallop * 0.06) * smooth(0.02, 0.25, v) * (1 - stalk * 0.45); // stalking: paws barely lift
    // leg phase offsets [LH, LF, RH, RF]
    const offs = [0, 0, 0, 0].map((_, i) => {
      const walk = [0, 0.25, 0.5, 0.75][i];
      const trot = [0, 0.5, 0.5, 1.0][i];
      const gal = [0, 0.56, 0.1, 0.46][i];
      return walk * wWalk + trot * wTrot + gal * wGallop;
    });

    // ---- idle, sitting, blinking -------------------------------------------
    this.idle = moving ? 0 : this.idle + dt;
    const wantSit = this.idle > 4 ? 1 : 0;
    this.sit += (wantSit - this.sit) * Math.min(1, dt * (wantSit ? 1.6 : 7));
    const sit = smooth(0, 1, this.sit);
    if (this.time > this.blinkAt) {
      this.blink = 1;
      this.blinkAt = this.time + 2 + hash(this.time, 1) * 4;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    const lidScale = 1 - Math.sin(Math.min(1, this.blink) * Math.PI) * 0.92;
    for (const e of this.eyesRig.rigs) e.setBlink(1 - lidScale);

    // ---- body pose ---------------------------------------------------------
    const ph = this.phase * Math.PI * 2;
    const amp = smooth(0.02, 0.4, v);
    const bob = (wWalk * 0.004 + wTrot * 0.007) * Math.abs(Math.sin(ph * 2)) * amp;
    const flex = Math.sin(ph - 0.6) * wGallop; // gallop: spine flexes (gathered) and extends (stretched)
    const rise = wGallop * Math.max(0, Math.sin(ph + 0.9)) * 0.025;
    const breathe = Math.sin(this.time * 2.4) * 0.0025 * (1 - amp);
    const crouch = wGallop * 0.02;

    this.pelvis.position.set(
      0,
      THREE.MathUtils.lerp(J.pelvis.y + bob + rise + breathe - crouch, 0.085, sit),
      THREE.MathUtils.lerp(J.pelvis.z, -0.075, sit)
    );
    this.pelvis.rotation.set(
      THREE.MathUtils.lerp(flex * 0.22, -0.7, sit),
      -turn * 0.05 * amp + wWalk * Math.sin(ph) * 0.05 * amp,
      wWalk * Math.sin(ph) * 0.03 * amp
    );
    this.spine.rotation.set(-flex * 0.12 + sit * 0.06, turn * 0.07 * amp, 0);
    this.chest.rotation.set(-flex * 0.2 + sit * 0.16, turn * 0.07 * amp, -wWalk * Math.sin(ph) * 0.03 * amp);
    // lean into turns like a running animal
    this.rig.rotation.z = THREE.MathUtils.clamp(-turn * v * 0.05, -0.3, 0.3) * (1 - airB);

    // stalk / stalk: belly close to the ground, shoulder blades up, head low and level
    if (stalk > 0.001) {
      this.pelvis.position.y = THREE.MathUtils.lerp(this.pelvis.position.y, 0.13, stalk);
      this.pelvis.rotation.x += stalk * 0.06;
      this.chest.rotation.x += stalk * 0.14;
    }
    // wind-up: rump up and the classic side-to-side wiggle
    if (this.wiggleT > 0.001) {
      const w = this.wiggleT;
      this.pelvis.position.y += w * 0.018;
      this.pelvis.rotation.x += w * 0.1;
      this.pelvis.rotation.z += Math.sin(this.time * 38) * 0.13 * w;
      this.pelvis.rotation.y += Math.sin(this.time * 38) * 0.05 * w;
    }
    // airborne: nose up on the way up, down towards the landing; a pounce flies long and flat
    if (airB > 0.001) {
      const jumpPitch = THREE.MathUtils.lerp(0.28, -0.32, up);
      const pitch = THREE.MathUtils.lerp(jumpPitch, -0.08, pounceAir);
      this.pelvis.position.y = THREE.MathUtils.lerp(this.pelvis.position.y, J.pelvis.y, airB);
      this.pelvis.rotation.x = THREE.MathUtils.lerp(this.pelvis.rotation.x, pitch, airB);
      // body stretches out in the pounce (like the extended phase of a gallop)
      this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, 0.1 * pounceAir - 0.06 * (1 - pounceAir) * up, airB);
      this.chest.rotation.x = THREE.MathUtils.lerp(this.chest.rotation.x, -0.12 * pounceAir, airB);
    }

    // ---- head: level gaze, looks into turns, looks around when idle -------
    if (!moving && this.time > this.lookAt) {
      this.lookAt = this.time + 1.5 + hash(this.time, 7) * 3;
      this.lookTarget.set((hash(this.time, 2) - 0.5) * 1.3, (hash(this.time, 5) - 0.6) * 0.5);
    }
    if (moving) this.lookTarget.set(THREE.MathUtils.clamp(turn * 0.25, -0.7, 0.7), 0);
    this.look.lerp(this.lookTarget, Math.min(1, dt * (moving ? 6 : 3)));
    const parentPitch = this.pelvis.rotation.x + this.spine.rotation.x + this.chest.rotation.x;
    this.neck.rotation.set(-parentPitch * 0.55 - 0.05 + sit * 0.1 + stalk * 0.42 - airB * pounceAir * 0.1, this.look.x * 0.45, 0);
    this.headBone.rotation.set(-parentPitch * 0.45 + this.look.y - bob * 3 - stalk * 0.5, this.look.x * 0.55, this.look.x * -0.12);

    // ears: forward and alert; flick now and then; pressed back a little at a gallop
    for (let i = 0; i < 2; i++) {
      if (hash(Math.floor(this.time * 2), i + 11) > 0.985 && this.earTwitch[i] <= 0) this.earTwitch[i] = 1;
      this.earTwitch[i] = Math.max(0, this.earTwitch[i] - dt * 5);
      const sx = i === 0 ? 1 : -1;
      const tw = Math.sin(this.earTwitch[i] * Math.PI) * 0.5;
      this.ears[i].rotation.set(-0.12 - wGallop * 0.45 - pounceAir * 0.4, sx * (0.25 + tw - stalk * 0.15), sx * (-0.5 - tw * 0.4 - stalk * 0.25));
    }

    // ---- legs (IK) ---------------------------------------------------------
    this.rig.updateMatrixWorld(true);
    this.legs.forEach((leg, li) => {
      const front = leg.def.front;
      const p = (this.phase + offs[li] + 1) % 1;
      let fz: number, fy: number, swing = 0;
      if (p < duty) {
        fz = sweep / 2 - (p / duty) * sweep;
        fy = 0;
      } else {
        const s = (p - duty) / (1 - duty);
        swing = Math.sin(Math.PI * s);
        fz = -sweep / 2 + smooth(0, 1, s) * sweep;
        fy = lift * Math.sin(Math.PI * Math.pow(s, 0.8));
      }
      let toe = V(leg.def.joints[3].x, fy + 0.008, leg.neutralZ + fz + (front ? 0 : 0) + wGallop * (front ? 0.02 : -0.02));
      let upper: THREE.Vector3; // wrist (front) / hock (hind) target
      if (front) {
        const curl = swing * (0.9 + wGallop * 0.6);
        upper = toe.clone().add(V(0, Math.cos(curl) * 0.027 + 0.001, -Math.sin(curl) * 0.027 - 0.012));
      } else {
        const g = 0.37 + swing * (0.6 + wGallop * 0.4);
        upper = toe.clone().add(V(0, Math.cos(g) * leg.lenC, -Math.sin(g) * leg.lenC));
      }
      if (sit > 0) {
        // sitting: fore paws together under the chest, hind legs folded with hocks on the ground
        // fore paws go straight under the shoulders (legs vertical = full reach), hind paws forward under the belly
        const sh = front ? this.rig.worldToLocal(leg.bones[0].getWorldPosition(new THREE.Vector3())) : null;
        const sitToe = sh ? V(leg.def.joints[3].x * 0.75, 0.008, sh.z + 0.018) : V(leg.def.joints[3].x * 1.3, 0.008, -0.005);
        const sitUp = front ? sitToe.clone().add(V(0, 0.028, -0.012)) : sitToe.clone().add(V(0, 0.012, -leg.lenC));
        toe = toe.lerp(sitToe, sit);
        upper = upper.lerp(sitUp, sit);
      }
      if (airB > 0.001) {
        // in the air the paws follow the body: tuck → reach for the ground; pounce = paws out front
        const x = leg.def.joints[3].x;
        const dy = this.pelvis.position.y - J.pelvis.y;
        const P = (y: number, z: number) => V(x, y + dy, z);
        let aT: THREE.Vector3, aU: THREE.Vector3;
        if (front) {
          const tuckT = P(0.085, 0.19), tuckU = P(0.118, 0.165);
          const reachT = P(0.005, 0.235), reachU = P(0.04, 0.205);
          const outT = P(0.135, 0.34), outU = P(0.13, 0.3);
          aT = reachT.clone().lerp(tuckT, up).lerp(outT, pounceAir);
          aU = reachU.clone().lerp(tuckU, up).lerp(outU, pounceAir);
        } else {
          const pushT = P(0.045, -0.3), pushU = P(0.07, -0.25);
          const tuckT = P(0.085, -0.13), tuckU = P(0.115, -0.19);
          const backT = P(0.11, -0.335), backU = P(0.12, -0.275);
          aT = tuckT.clone().lerp(pushT, up).lerp(backT, pounceAir);
          aU = tuckU.clone().lerp(pushU, up).lerp(backU, pounceAir);
        }
        toe = toe.lerp(aT, airB);
        upper = upper.lerp(aU, airB);
      }
      // rig space → this leg's parent-bone space, relative to the hip/shoulder joint
      const [b0, b1, b2] = leg.bones;
      const par = b0.parent as THREE.Object3D;
      const toLocal = (q: THREE.Vector3) => par.worldToLocal(this.rig.localToWorld(q.clone())).sub(b0.position);
      const T = toLocal(upper), Toe = toLocal(toe);
      // two-bone IK in the leg's sagittal plane
      const a = leg.lenA, b = leg.lenB;
      const d = THREE.MathUtils.clamp(Math.hypot(T.y, T.z), Math.abs(a - b) + 1e-4, a + b - 1e-4);
      const theta = angDown(T.y, T.z);
      const alpha = Math.acos(THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
      const uA = theta + (front ? -alpha : alpha); // elbow bends back, knee forward
      const kz = Math.sin(uA) * a, ky = -Math.cos(uA) * a;
      const uB = angDown(T.y - ky, T.z - kz);
      const uC = angDown(Toe.y - T.y, Toe.z - T.z);
      b0.rotation.x = -(uA - leg.rest[0]);
      b1.rotation.x = -((uB - uA) - (leg.rest[1] - leg.rest[0]));
      b2.rotation.x = -((uC - uB) - (leg.rest[2] - leg.rest[1]));
    });

    // ---- tail moods --------------------------------------------------------
    // walking: proud upright tail with a soft hook at the tip; gallop: streams out behind;
    // idle: low curve with a lazy sway and flicks; sitting: wraps round the paws
    if (!moving && hash(Math.floor(this.time * 1.5), 21) > 0.97 && this.tailFlick <= 0) this.tailFlick = 1;
    this.tailFlick = Math.max(0, this.tailFlick - dt * 2.5);
    this.tail.forEach((seg, i) => {
      const k = i / (TAIL_N - 1);
      const wave = Math.sin(this.time * (moving ? 4 : 1.3) - i * 0.6);
      const walkX = i === 0 ? 1.25 : i < 6 ? 0.03 : -0.22;
      const gallX = i === 0 ? 0.25 : Math.sin(ph - i * 0.5) * 0.08;
      const idleX = i === 0 ? 0.35 : -0.14 + k * 0.1;
      const sitX = i === 0 ? -0.75 : -0.12;
      const sitY = i === 0 ? 0.5 : 0.26;
      const rx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(idleX, walkX * (1 - wGallop) + gallX * wGallop, amp), sitX, sit);
      const flick = this.tailFlick > 0 && i > 6 ? Math.sin(this.tailFlick * Math.PI) * 0.6 : 0;
      const ry = THREE.MathUtils.lerp(wave * (moving ? 0.05 : 0.12) * (0.4 + k) + flick, sitY, sit) - turn * 0.04 * amp;
      let fx = rx, fy = ry;
      if (stalk > 0.001 || this.wiggleT > 0.001) {
        // stalking: tail low along the ground, tip twitching with excitement
        const twitch = i > 6 ? Math.sin(this.time * (9 + this.wiggleT * 10) - i) * (0.25 + this.wiggleT * 0.35) : 0;
        fx = THREE.MathUtils.lerp(fx, i === 0 ? -0.15 : i > 7 ? 0.12 : 0.0, Math.max(stalk, this.wiggleT));
        fy = THREE.MathUtils.lerp(fy, twitch, Math.max(stalk, this.wiggleT));
      }
      if (airB > 0.001) {
        // the tail is a counterweight: up-and-back in a jump, streaming straight behind in a pounce
        const jx = i === 0 ? 0.55 - up * 0.25 : 0.02;
        const px = i === 0 ? 0.12 : 0.0;
        fx = THREE.MathUtils.lerp(fx, THREE.MathUtils.lerp(jx, px, pounceAir), airB);
        fy = THREE.MathUtils.lerp(fy, Math.sin(this.time * 6 - i) * 0.03, airB);
      }
      seg.rotation.set(fx, fy, 0);
    });

    const h = Math.max(0, this.root.position.y);
    this.shadowBlob.position.y = 0.012 - h;
    const k = 1 / (1 + h * 0.8);
    this.shadowBlob.scale.set(k, (1 - sit * 0.3) * k, 1);
    (this.shadowBlob.material as THREE.MeshBasicMaterial).opacity = 0.6 * k;
    // hair follows the pose just set
    this.updateHair(dt);
  }
}
