import * as THREE from 'three';
import { contactShadow } from './realism';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { angDown, chainWeights, hash, loft, smooth, smoothSecs, type Sec } from './cat';
import type { CityData, CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';

/*
 * People on the streets of the old city.
 *
 * Model: one skinned mesh per person (clothes, skin and hair are vertex colours, so a person
 * is a single draw call). Skeleton: pelvis → spine → chest → neck → head, legs hip → knee →
 * ankle → toes, arms shoulder → elbow → wrist. Variety: locals, tourists (backpacks, sun hats,
 * elephant pants), and monks in saffron robes with the right shoulder bare; heights, builds,
 * skin tones, hair styles and colours are all randomised.
 *
 * Walk: feet are placed by IK with a real human gait — heel strike, flat foot, heel-off and
 * toe push, the pelvis bobbing twice per stride and twisting against the shoulders, arms
 * swinging opposite the legs.
 *
 * Life: walkers follow a footpath network built from the real OpenStreetMap roads (pavements on
 * both sides of streets + footways), window-shop at shop fronts, stop to photograph Tha Phae
 * Gate, stop and look down at the cat, keep a little distance from each other, and put up an
 * umbrella and hurry when it rains. The crowd follows the player: people who fall far behind
 * reappear ahead, out of sight.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// rest pose, 1.70 m person (+x = the person's left, +z = forward)
const J = {
  pelvis: V(0, 0.96, 0),
  spine: V(0, 1.1, -0.01),
  chest: V(0, 1.3, -0.01),
  neck: V(0, 1.49, 0),
  head: V(0, 1.58, 0.02),
};
const LEG = (s: number) => [V(0.09 * s, 0.93, 0), V(0.095 * s, 0.51, 0.015), V(0.095 * s, 0.09, -0.03), V(0.095 * s, 0.02, 0.13)];
const ARM = (s: number) => [V(0.185 * s, 1.42, -0.02), V(0.205 * s, 1.14, -0.05), V(0.215 * s, 0.89, -0.02), V(0.215 * s, 0.8, -0.01)];

// ---------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------
type Role = 'local' | 'tourist' | 'monk';
interface Look {
  role: Role; female: boolean; height: number; build: number;
  skin: THREE.Color; hair: THREE.Color; hairStyle: 'short' | 'long' | 'bun' | 'bald' | 'ponytail';
  top: THREE.Color; topPattern: 'plain' | 'stripes' | 'floral'; sleeve: number; // 0 sleeveless … 1 long sleeves
  bottom: THREE.Color; bottomPattern: 'plain' | 'elephant' | 'sarong'; bottomStyle: 'pants' | 'shorts' | 'skirt' | 'longskirt' | 'robe';
  shoes: THREE.Color; barefoot: boolean; backpack: THREE.Color | null; hat: 'none' | 'sunhat' | 'cap'; hatColor: THREE.Color;
}
const C = (h: string) => new THREE.Color(h);
const pick = <T,>(arr: T[], r: number) => arr[Math.floor(r * arr.length) % arr.length];

function makeLook(seed: number, forceRole?: Role): Look {
  const r = (k: number) => hash(seed * 1.37 + k, seed * 0.71 - k * 3.1);
  const roleR = r(1);
  const role: Role = forceRole ?? (roleR < 0.08 ? 'monk' : roleR < 0.55 ? 'tourist' : 'local');
  const female = role !== 'monk' && r(2) < 0.5;
  const thaiSkin = ['#e6bf9c', '#d9a882', '#c99770', '#b57f59', '#e9c9a9', '#a87250'];
  const anySkin = [...thaiSkin, '#f3d8c4', '#f0cdb3', '#8a5a3c', '#6b4430', '#e8b896'];
  const skin = C(pick(role === 'tourist' ? anySkin : thaiSkin, r(3)));
  const darkHair = ['#151210', '#1f1914', '#2b211a', '#3a2a1e'];
  const hair = C(role === 'tourist' && r(4) < 0.45 ? pick(['#7a5534', '#b98a52', '#d8b46e', '#5a3b24', '#9a4a2a'], r(5)) : r(6) < 0.08 ? '#8a8682' : pick(darkHair, r(7)));
  const hairStyle: Look['hairStyle'] = role === 'monk' ? 'bald' : female ? pick(['long', 'bun', 'ponytail', 'long', 'short'], r(8)) : pick(['short', 'short', 'short', 'bun'], r(9) * 0.9);
  const tops = ['#f2f2ee', '#1d1f24', '#2a3d66', '#b3302b', '#e2b93b', '#3d7a52', '#9cc3d9', '#e7a0ae', '#6b4f8a', '#f0e6cf', '#d96b2b', '#5c6b73'];
  const saffron = C(pick(['#d9731c', '#c8621a', '#e08a2a'], r(10)));
  const height = role === 'monk' ? 1.6 + r(11) * 0.15 : female ? 1.52 + r(12) * 0.18 : 1.62 + r(13) * 0.2;
  let bottomStyle: Look['bottomStyle'] = female ? pick(['pants', 'shorts', 'skirt', 'longskirt', 'pants'], r(14)) : pick(['pants', 'pants', 'shorts'], r(15));
  let bottomPattern: Look['bottomPattern'] = 'plain';
  let bottom = C(pick(['#2f4a78', '#23324f', '#1d1d1f', '#c9b48f', '#6b6f52', '#4a4a4e'], r(16)));
  if (role === 'tourist' && r(17) < 0.35) { bottomStyle = 'pants'; bottomPattern = 'elephant'; bottom = C(pick(['#2f5d8a', '#7a2f5a', '#2f7a5d', '#8a5a2f'], r(18))); }
  if (role === 'local' && female && bottomStyle === 'longskirt') bottomPattern = 'sarong';
  if (role === 'monk') bottomStyle = 'robe';
  return {
    role, female, height, build: 0.92 + r(19) * 0.2,
    skin, hair, hairStyle,
    top: role === 'monk' ? saffron : C(pick(tops, r(20))),
    topPattern: role === 'monk' ? 'plain' : r(21) < 0.15 ? 'stripes' : role === 'tourist' && r(22) < 0.2 ? 'floral' : 'plain',
    sleeve: role === 'monk' ? 0.5 : role === 'tourist' && r(23) < 0.3 ? 0 : role === 'local' && r(24) < 0.3 ? 1 : 0.35,
    bottom: role === 'monk' ? saffron : bottom, bottomPattern, bottomStyle,
    shoes: C(pick(['#2b2a28', '#f0f0ec', '#6b4a30', '#1f2a3a', '#a03a2a'], r(25))),
    barefoot: role === 'monk',
    backpack: role === 'tourist' && r(26) < 0.5 ? C(pick(['#2b3a4a', '#6b2a2a', '#3a4a2a', '#d9a23a', '#1d1d1f'], r(27))) : null,
    hat: role === 'tourist' ? (r(28) < 0.2 ? 'sunhat' : r(29) < 0.15 ? 'cap' : 'none') : role === 'local' && r(30) < 0.08 ? 'cap' : 'none',
    hatColor: C(pick(['#e8dcc0', '#c9b48f', '#1f3a5a', '#b3302b', '#f2f2ee'], r(31))),
  };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
type Paint = (t: number, u: number, p: THREE.Vector3) => THREE.Color;

/** colour a loft (uses its uv: u around, v along) and drop the uv so all parts merge */
function painted(g: THREE.BufferGeometry, fn: Paint): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const pos = ng.attributes.position as THREE.BufferAttribute;
  const uv = ng.attributes.uv as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = fn(uv.getY(i), uv.getX(i), p);
    col.set([c.r, c.g, c.b], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng; // keep the smooth normals computed on the indexed loft
}

/** rigid part bound to one bone */
function rigid(g: THREE.BufferGeometry, bone: number, color: THREE.Color | Paint): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(ng.attributes.position as THREE.BufferAttribute, i);
    const c = typeof color === 'function' ? color(0, 0, p) : color;
    col.set([c.r, c.g, c.b], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  ng.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  ng.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return ng;
}
const sphere = (r: number, at: THREE.Vector3, sc = V(1, 1, 1), w = 14, h = 10, thetaLen = Math.PI) => {
  const g = new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, 0, thetaLen);
  g.scale(sc.x, sc.y, sc.z);
  g.translate(at.x, at.y, at.z);
  return g;
};

// fabric patterns
function elephantPattern(base: THREE.Color, t: number, u: number) {
  const k = Math.sin(t * 70) * Math.sin(u * 40);
  return base.clone().lerp(C('#f0d9a0'), k > 0.55 ? 0.55 : 0);
}
function sarongPattern(base: THREE.Color, t: number) {
  return Math.sin(t * 90) > 0.6 ? base.clone().lerp(C('#e2b93b'), 0.5) : base.clone();
}

// ---------------------------------------------------------------------------
// Person
// ---------------------------------------------------------------------------
export type Pose = 'walk' | 'idle' | 'browse' | 'photo' | 'look' | 'sit';

export class Person {
  mesh!: THREE.SkinnedMesh;
  /** on a phone call: right hand to the ear */
  onPhone = false;
  private high = false;
  /** only people near the player cast shadows (they are cheap to draw but expensive to shadow) */
  setShadow(on: boolean) { const v = on && this.high; if (this.mesh.castShadow !== v) this.mesh.castShadow = v; }
  readonly root = new THREE.Group();
  readonly rig = new THREE.Group();
  readonly look: Look;
  private b: Record<string, THREE.Bone> = {};
  private legs: Array<{ bones: THREE.Bone[]; rest: number[]; lenA: number; lenB: number; side: number; toeVec: THREE.Vector3; ankleRest: THREE.Vector3 }> = [];
  private phase = 0;
  private time = Math.random() * 10;
  private v = 0;
  private armL = new THREE.Vector3(); // current [shoulderX, elbowX, shoulderZ]
  private armR = new THREE.Vector3();
  private headPitch = 0;
  private headYaw = 0;
  readonly umbrella: THREE.Group;
  readonly phone: THREE.Mesh;
  private k: number;

  constructor(seed: number, mat: THREE.Material, high: boolean, role?: Role) {
    const L = makeLook(seed, role);
    this.look = L;
    this.k = L.height / 1.7;
    this.root.add(this.rig);
    this.rig.scale.set(this.k * L.build, this.k, this.k * (0.95 + (L.build - 1) * 0.7));

    // ---- skeleton
    const mk = (name: string, at: THREE.Vector3, parent: THREE.Object3D, parentAt: THREE.Vector3) => {
      const bone = new THREE.Bone();
      bone.position.copy(at).sub(parentAt);
      parent.add(bone);
      this.b[name] = bone;
      return bone;
    };
    const O = V(0, 0, 0);
    mk('pelvis', J.pelvis, this.rig, O);
    mk('spine', J.spine, this.b.pelvis, J.pelvis);
    mk('chest', J.chest, this.b.spine, J.spine);
    mk('neck', J.neck, this.b.chest, J.chest);
    mk('head', J.head, this.b.neck, J.neck);
    for (const [s, n] of [[1, 'L'], [-1, 'R']] as const) {
      const [h, kn, an, toe] = LEG(s);
      mk('thigh' + n, h, this.b.pelvis, J.pelvis);
      mk('shin' + n, kn, this.b['thigh' + n], h);
      mk('foot' + n, an, this.b['shin' + n], kn);
      this.legs.push({
        bones: [this.b['thigh' + n], this.b['shin' + n], this.b['foot' + n]],
        rest: [angDown(kn.y - h.y, kn.z - h.z), angDown(an.y - kn.y, an.z - kn.z), angDown(toe.y - an.y, toe.z - an.z)],
        lenA: h.distanceTo(kn), lenB: kn.distanceTo(an), side: s,
        toeVec: toe.clone().sub(an), ankleRest: an.clone(),
      });
      const [sh, el, wr] = ARM(s);
      mk('upper' + n, sh, this.b.chest, J.chest);
      mk('fore' + n, el, this.b['upper' + n], sh);
      mk('hand' + n, wr, this.b['fore' + n], el);
    }
    const bones: THREE.Bone[] = [];
    this.rig.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); });
    const bi = (n: string) => bones.indexOf(this.b[n]);
    this.rig.updateMatrixWorld(true);

    // ---- body
    const parts: THREE.BufferGeometry[] = [];
    const f = L.female;
    const shW = f ? 0.158 : 0.178, waW = f ? 0.118 : 0.142, hiW = f ? 0.172 : 0.16, chD = f ? 0.12 : 0.122;
    const torso: Sec[] = [
      [0.74, hiW * 0.55, 0.07, 0], [0.8, hiW * 0.86, 0.095, 0], [0.88, hiW, 0.105, -0.005], [0.96, hiW, 0.11, -0.012], [1.04, waW, 0.1, 0],
      [1.13, waW * 1.04, 0.102, 0.008], [1.22, shW * 0.9, chD, 0.012], [1.31, shW * 0.97, chD * 0.98, 0.006],
      [1.39, shW, 0.095, -0.015], [1.44, shW * 0.78, 0.082, -0.018], [1.48, 0.057, 0.056, -0.004], [1.56, 0.05, 0.05, 0.01],
    ].map(([y, w, d, z]) => ({ c: V(0, y, z), w, h: d }));
    const waistY = L.bottomStyle === 'robe' ? 0.5 : 1.0;
    const topCol = (t: number, u: number, p: THREE.Vector3) => {
      if (p.y > 1.465) return L.skin;
      if (L.role === 'monk') {
        // right shoulder bare, robe draped diagonally from the left shoulder
        if (p.x < -0.02 && p.y > 1.3 - (p.x + 0.18) * 0.9) return L.skin;
        return Math.sin((p.y + p.x * 0.9) * 60) > 0.75 ? L.top.clone().multiplyScalar(0.85) : L.top;
      }
      if (p.y < waistY) {
        if (L.bottomStyle === 'pants' && p.y > 0.975) return C('#2a221c'); // belt
        return L.bottomPattern === 'elephant' ? elephantPattern(L.bottom, t, u) : L.bottom;
      }
      if (L.topPattern === 'stripes') return Math.sin(p.y * 90) > 0.3 ? L.top : L.top.clone().lerp(C('#f4f4f0'), 0.8);
      if (L.topPattern === 'floral') return Math.sin(p.y * 55) * Math.sin(u * 30) > 0.45 ? C('#f2e4b0') : L.top;
      return L.top;
    };
    const torsoW = chainWeights([0.29, 0.47, 0.71, 0.93], [bi('pelvis'), bi('spine'), bi('chest'), bi('neck')]);
    parts.push(painted(loft(smoothSecs(torso, 3), torsoW, 20, [true, false]), topCol));

    // skirt / long skirt / robe: a flared cone from the waist, moving with the pelvis
    if (L.bottomStyle === 'skirt' || L.bottomStyle === 'longskirt' || L.bottomStyle === 'robe') {
      const hem = L.bottomStyle === 'skirt' ? 0.55 : L.bottomStyle === 'longskirt' ? 0.22 : 0.16;
      const flare = L.bottomStyle === 'skirt' ? 0.21 : 0.19;
      const secs: Sec[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const y = 1.0 - t * (1.0 - hem);
        secs.push({ c: V(0, y, -0.01), w: THREE.MathUtils.lerp(waW * 1.05, flare, Math.pow(t, 0.7)), h: THREE.MathUtils.lerp(0.11, 0.15, t) });
      }
      const pel = bi('pelvis');
      parts.push(painted(loft(secs, () => [[pel, 1]], 20, [false, false]), (t, u) => (L.bottomPattern === 'sarong' ? sarongPattern(L.bottom, t) : L.role === 'monk' ? (Math.sin(u * 60) > 0.7 ? L.bottom.clone().multiplyScalar(0.86) : L.bottom) : L.bottom)));
    }

    // legs
    for (const leg of this.legs) {
      const n = leg.side > 0 ? 'L' : 'R';
      const [h, kn, an] = LEG(leg.side);
      const lerp = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);
      const secs: Sec[] = [
        { c: h.clone().add(V(-leg.side * 0.02, 0.07, 0)), w: 0.08, h: 0.085 },
        { c: h.clone().add(V(-leg.side * 0.008, -0.03, 0)), w: 0.086, h: 0.09 },
        { c: lerp(h, kn, 0.45), w: 0.072, h: 0.075 },
        { c: kn.clone(), w: 0.054, h: 0.058 },
        { c: lerp(kn, an, 0.3).add(V(0, 0, -0.012)), w: 0.055, h: 0.062 },
        { c: lerp(kn, an, 0.75), w: 0.04, h: 0.042 },
        { c: an.clone().add(V(0, 0.02, 0)), w: 0.036, h: 0.038 },
      ];
      const hemY = L.bottomStyle === 'shorts' ? 0.6 : L.bottomStyle === 'pants' ? 0.12 : 2; // skirts: legs are skin
      const legCol: Paint = (t, u, p) => (p.y > hemY ? (L.bottomPattern === 'elephant' ? elephantPattern(L.bottom, t, u) : L.bottom) : L.skin);
      parts.push(painted(loft(smoothSecs(secs, 2), chainWeights([0.1, 0.22, 0.5, 0.58, 0.95], [bi('pelvis'), bi('thigh' + n), bi('thigh' + n), bi('shin' + n), bi('shin' + n)]), 12), legCol));
      // foot / shoe
      const footAt = an.clone().add(V(0, -0.045, 0.065));
      if (L.barefoot) parts.push(rigid(sphere(0.045, footAt, V(0.9, 0.5, 2.0)), bi('foot' + n), L.skin));
      else {
        parts.push(rigid(sphere(0.05, footAt.clone().add(V(0, 0.005, 0.005)), V(1, 0.62, 2.35)), bi('foot' + n), L.shoes));
        parts.push(rigid(sphere(0.046, footAt.clone().add(V(0, -0.018, 0.005)), V(1.06, 0.2, 2.4)), bi('foot' + n), L.shoes.clone().multiplyScalar(0.6))); // sole
      }
    }

    // arms
    for (const s of [1, -1]) {
      const n = s > 0 ? 'L' : 'R';
      const [sh, el, wr] = ARM(s);
      const lerp = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);
      const secs: Sec[] = [
        { c: sh.clone().add(V(-s * 0.055, -0.005, 0)), w: 0.045, h: 0.05 },
        { c: sh.clone().add(V(0, -0.02, 0)), w: 0.05, h: 0.053 },
        { c: lerp(sh, el, 0.5), w: 0.043, h: 0.045 },
        { c: el.clone(), w: 0.035, h: 0.037 },
        { c: lerp(el, wr, 0.45), w: 0.036, h: 0.033 },
        { c: wr.clone(), w: 0.026, h: 0.022 },
      ];
      const bareRight = L.role === 'monk' && s < 0;
      const sleeve = bareRight ? 0 : L.sleeve;
      const armCol: Paint = (t) => (t < 0.12 + sleeve * 0.85 && !(bareRight) ? L.top : L.skin);
      parts.push(painted(loft(smoothSecs(secs, 2), chainWeights([0.1, 0.25, 0.5, 0.62, 0.95], [bi('chest'), bi('upper' + n), bi('upper' + n), bi('fore' + n), bi('hand' + n)]), 10), armCol));
      parts.push(rigid(sphere(0.03, wr.clone().add(V(0, -0.055, 0.008)), V(0.8, 1.55, 0.55)), bi('hand' + n), L.skin));
    }

    // head
    const hc = V(0, 1.66, 0.025);
    const head = bi('head');
    parts.push(rigid(sphere(0.1, hc, V(0.86, 1.05, 0.97), 20, 14), head, L.skin));
    parts.push(rigid(sphere(0.06, hc.clone().add(V(0, -0.055, 0.035)), V(1, 0.9, 1)), head, L.skin)); // jaw
    parts.push(rigid(sphere(0.017, hc.clone().add(V(0, -0.005, 0.098)), V(1, 1, 1.35)), head, L.skin.clone().multiplyScalar(0.96))); // nose
    for (const s of [1, -1]) {
      parts.push(rigid(sphere(0.014, hc.clone().add(V(s * 0.034, 0.018, 0.08)), V(1.2, 0.8, 0.6), 8, 6), head, C('#f3efe8')));
      parts.push(rigid(sphere(0.008, hc.clone().add(V(s * 0.034, 0.018, 0.088)), V(1, 1, 0.6), 8, 6), head, C('#1b1410')));
      parts.push(rigid(new THREE.BoxGeometry(0.03, 0.006, 0.01).translate(hc.x + s * 0.034, hc.y + 0.04, hc.z + 0.086), head, L.hairStyle === 'bald' ? L.skin.clone().multiplyScalar(0.8) : L.hair));
      parts.push(rigid(sphere(0.02, hc.clone().add(V(s * 0.086, 0, 0)), V(0.5, 1.2, 0.9), 8, 6), head, L.skin.clone().multiplyScalar(0.95)));
    }
    parts.push(rigid(new THREE.BoxGeometry(0.03, 0.005, 0.01).translate(hc.x, hc.y - 0.048, hc.z + 0.089), head, C('#8a4a44'))); // mouth
    if (L.hairStyle !== 'bald') {
      const cap = sphere(0.106, V(0, 0, 0), V(0.9, 1.05, 1.02), 20, 12, Math.PI * 0.55);
      cap.rotateX(-0.2);
      cap.translate(hc.x, hc.y + 0.005, hc.z - 0.008);
      parts.push(rigid(cap, head, L.hair));
      if (L.hairStyle === 'long') parts.push(rigid(sphere(0.095, hc.clone().add(V(0, -0.1, -0.055)), V(1, 1.6, 0.55)), bi('neck'), L.hair));
      if (L.hairStyle === 'bun') parts.push(rigid(sphere(0.045, hc.clone().add(V(0, 0.07, -0.085))), head, L.hair));
      if (L.hairStyle === 'ponytail') parts.push(rigid(sphere(0.035, hc.clone().add(V(0, -0.02, -0.12)), V(1, 2.4, 1)), head, L.hair));
    }
    if (L.hat === 'sunhat') {
      parts.push(rigid(new THREE.CylinderGeometry(0.2, 0.21, 0.012, 20).translate(hc.x, hc.y + 0.07, hc.z), head, L.hatColor));
      parts.push(rigid(new THREE.CylinderGeometry(0.085, 0.1, 0.09, 16).translate(hc.x, hc.y + 0.11, hc.z - 0.005), head, L.hatColor));
    } else if (L.hat === 'cap') {
      parts.push(rigid(sphere(0.108, V(0, 0, 0), V(0.92, 0.9, 1.02), 16, 8, Math.PI * 0.45).translate(hc.x, hc.y + 0.02, hc.z), head, L.hatColor));
      parts.push(rigid(new THREE.BoxGeometry(0.15, 0.01, 0.1).translate(hc.x, hc.y + 0.045, hc.z + 0.12), head, L.hatColor.clone().multiplyScalar(0.8)));
    }
    if (L.backpack) parts.push(rigid(sphere(0.15, V(0, 1.24, -0.165), V(1, 1.35, 0.5)), bi('chest'), L.backpack));
    if (L.role === 'monk') parts.push(rigid(sphere(0.09, V(-0.17, 1.0, 0.06), V(0.6, 0.9, 0.5)), bi('chest'), L.top.clone().multiplyScalar(0.8))); // alms bag

    const geo = mergeGeometries(parts);
    const skel = new THREE.Skeleton(bones);
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.castShadow = high;
    // cull with a fixed body-sized sphere (animation stays inside it) instead of never culling
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.25);
    mesh.frustumCulled = true;
    this.rig.add(mesh);
    mesh.bind(skel);
    // soft contact shadow at the feet (outside the rig, so it stays flat on the ground)
    this.root.add(contactShadow(0.75, 0.6, 0.02));
    this.mesh = mesh;
    this.high = high;

    // props: umbrella (in rain) and phone (taking photos)
    this.umbrella = new THREE.Group();
    const canopyCol = C(pick(['#2a3d66', '#b3302b', '#1d1f24', '#3d7a52', '#e2b93b', '#6b4f8a'], hash(seed, 77)));
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.22, 8, 1, true), new THREE.MeshStandardMaterial({ color: canopyCol, roughness: 0.5, side: THREE.DoubleSide }));
    canopy.position.y = 0.82;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.85, 5), new THREE.MeshStandardMaterial({ color: '#2b2622' }));
    stick.position.y = 0.42;
    canopy.castShadow = high;
    this.umbrella.add(canopy, stick);
    this.umbrella.visible = false;
    this.root.add(this.umbrella);
    this.phone = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.01), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.3 }));
    this.phone.visible = false;
    this.b.handR.add(this.phone);
    this.phone.position.set(0.02, -0.07, 0.03);
  }

  /** speed in m/s; lookAt (world) or null; umbrella up? */
  update(dt: number, speed: number, pose: Pose, lookAt: THREE.Vector3 | null, umbrella: boolean) {
    // a zero-length frame must never poison the state with NaN (0/0 speed)
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (!Number.isFinite(speed)) speed = 0;
    if (!Number.isFinite(this.v)) this.v = 0;
    this.time += dt;
    const k = this.k;
    const vr = speed / k; // rig-space speed
    this.v += (vr - this.v) * Math.min(1, dt * 6);
    const v = this.v;
    const amp = smooth(0.05, 0.6, v);
    const stride = 0.9 + 0.38 * v;
    const duty = 0.62;
    this.phase = (this.phase + (v * dt) / stride) % 1;
    const ph = this.phase;
    const sweep = stride * duty * amp;
    const lift = 0.11 * amp;
    const tw = Math.PI * 2;

    // pelvis: twice-per-stride bob, twist with the legs, gentle weight shift when standing
    const b = this.b;
    const idleSway = (1 - amp) * Math.sin(this.time * 0.6) * 0.025;
    b.pelvis.position.set(idleSway * 0.6, J.pelvis.y - 0.02 * amp + -0.016 * Math.cos(ph * tw * 2) * amp, J.pelvis.z);
    b.pelvis.rotation.set(0.03 * amp, 0.07 * Math.sin(ph * tw) * amp, 0.035 * Math.sin(ph * tw) * amp + idleSway);
    b.spine.rotation.set(0.02, -0.04 * Math.sin(ph * tw) * amp, -idleSway * 0.6);
    const breathe = Math.sin(this.time * 1.7) * 0.01;
    b.chest.rotation.set(breathe, -0.08 * Math.sin(ph * tw) * amp, 0);
    if (pose === 'sit') {
      // on a low stool: hips down at seat height, leaning a little towards the table
      b.pelvis.position.set(0, 0.53 / k, J.pelvis.z - 0.04);
      b.pelvis.rotation.set(0, 0, 0);
      b.spine.rotation.set(0.1, 0, 0);
      b.chest.rotation.set(0.08 + breathe, 0, 0);
    }

    // head: keep level, look at the target (cat, shop window, the gate)
    let wantYaw = -b.pelvis.rotation.y - b.spine.rotation.y - b.chest.rotation.y;
    let wantPitch = 0;
    if (lookAt) {
      this.root.updateMatrixWorld(true);
      const loc = this.root.worldToLocal(lookAt.clone());
      const hy = J.head.y * k + 0.08;
      wantYaw += THREE.MathUtils.clamp(Math.atan2(loc.x, loc.z), -1.1, 1.1);
      wantPitch = THREE.MathUtils.clamp(-Math.atan2(loc.y - hy, Math.hypot(loc.x, loc.z)), -0.5, 0.7);
    } else if (pose === 'idle') {
      wantYaw += Math.sin(this.time * 0.35) * 0.5;
    }
    if (pose === 'browse') wantPitch += 0.2;
    if (pose === 'sit' && !lookAt) wantPitch += 0.25;
    this.headYaw += (wantYaw - this.headYaw) * Math.min(1, dt * 4);
    this.headPitch += (wantPitch - this.headPitch) * Math.min(1, dt * 4);
    b.neck.rotation.set(this.headPitch * 0.4 + 0.07, this.headYaw * 0.4, 0); // natural gaze slightly below the horizon
    b.head.rotation.set(this.headPitch * 0.6, this.headYaw * 0.6, 0);

    // arms: [shoulder pitch (- = forward), elbow bend (- = flex), shoulder abduction]
    const swing = 0.32 * amp * (0.6 + Math.min(v, 2) * 0.3);
    const fwdL = -swing * Math.cos(ph * tw), fwdR = swing * Math.cos(ph * tw);
    let tL = V(-fwdL, -0.12 - Math.max(0, fwdL) * 0.5, 0.08);
    let tR = V(-fwdR, -0.12 - Math.max(0, fwdR) * 0.5, -0.08);
    if (pose === 'browse') { tL = V(-0.25, -1.0, -0.15); tR = V(-0.25, -1.0, 0.15); }
    if (pose === 'photo') { tL = V(-1.15, -1.45, -0.28); tR = V(-1.15, -1.45, 0.28); }
    if (pose === 'look') { tL = V(0.05, -0.2, 0.1); tR = V(0.05, -0.2, -0.1); }
    if (pose === 'sit') {
      // forearms on the table; now and then the right hand brings food up to the mouth
      const e = Math.pow(Math.max(0, Math.sin(this.time * 1.1 + this.k * 9)), 3);
      tL = V(-0.75, -1.25, 0.12);
      tR = V(-0.7 - 0.45 * e, -1.3 - 0.9 * e, -0.12);
    }
    if (this.onPhone && !umbrella && pose !== 'photo') tR = V(-0.3, -2.35, -0.6);
    if (umbrella) tR = V(-0.5, -1.55, 0.05);
    this.armL.lerp(tL, Math.min(1, dt * 7));
    this.armR.lerp(tR, Math.min(1, dt * 7));
    b.upperL.rotation.set(this.armL.x, 0, this.armL.z);
    b.foreL.rotation.set(this.armL.y, 0, 0);
    b.upperR.rotation.set(this.armR.x, 0, this.armR.z);
    b.foreR.rotation.set(this.armR.y, 0, 0);
    this.phone.visible = pose === 'photo' || (this.onPhone && !umbrella);
    if (this.onPhone) b.head.rotation.z = -0.12; // head tipped towards the phone

    // legs: IK with heel strike → flat → heel-off → toe push
    this.rig.updateMatrixWorld(true);
    this.legs.forEach((leg, li) => {
      const p = (ph + (li === 0 ? 0 : 0.5)) % 1;
      let az: number, ay: number, pitch: number;
      if (p < duty) {
        const s = p / duty;
        az = sweep / 2 - s * sweep;
        pitch = s < 0.15 ? -0.28 * (1 - s / 0.15) : s > 0.68 ? 0.55 * ((s - 0.68) / 0.32) : 0;
        pitch *= amp;
        ay = 0;
      } else {
        const s = (p - duty) / (1 - duty);
        az = -sweep / 2 + smooth(0, 1, s) * sweep;
        ay = lift * Math.sin(Math.PI * s);
        pitch = THREE.MathUtils.lerp(0.55, -0.2, smooth(0, 1, s)) * amp;
      }
      const rest = leg.ankleRest;
      // heel lifting pivots the foot around the toes
      const ankle = pose === 'sit' ? V(rest.x * 1.3, rest.y, rest.z + 0.38 / k) : V(rest.x, rest.y + ay + Math.max(0, pitch) * 0.15, rest.z + az);
      const tv = leg.toeVec;
      const toe = ankle.clone().add(V(0, tv.y * Math.cos(pitch) - tv.z * Math.sin(pitch), tv.y * Math.sin(pitch) + tv.z * Math.cos(pitch)));
      const [b0, b1, b2] = leg.bones;
      const par = b0.parent as THREE.Object3D;
      const toLocal = (q: THREE.Vector3) => par.worldToLocal(this.rig.localToWorld(q.clone())).sub(b0.position);
      const T = toLocal(ankle), Toe = toLocal(toe);
      const a = leg.lenA, bb = leg.lenB;
      const d = THREE.MathUtils.clamp(Math.hypot(T.y, T.z), Math.abs(a - bb) + 1e-4, a + bb - 1e-4);
      const theta = angDown(T.y, T.z);
      const alpha = Math.acos(THREE.MathUtils.clamp((a * a + d * d - bb * bb) / (2 * a * d), -1, 1));
      const uA = theta + alpha; // knee points forward
      const kz = Math.sin(uA) * a, ky = -Math.cos(uA) * a;
      const uB = angDown(T.y - ky, T.z - kz);
      const uC = angDown(Toe.y - T.y, Toe.z - T.z);
      b0.rotation.x = -(uA - leg.rest[0]);
      b1.rotation.x = -((uB - uA) - (leg.rest[1] - leg.rest[0]));
      b2.rotation.x = -((uC - uB) - (leg.rest[2] - leg.rest[1]));
    });

    // umbrella follows the right hand, held upright
    this.umbrella.visible = umbrella;
    if (umbrella) {
      this.rig.updateMatrixWorld(true);
      const hp = b.handR.getWorldPosition(new THREE.Vector3());
      this.umbrella.position.copy(this.root.worldToLocal(hp)).add(V(0, -0.05, 0));
      this.umbrella.rotation.set(-0.12, 0, 0.05);
    }
  }
}

// ---------------------------------------------------------------------------
// Footpath network
// ---------------------------------------------------------------------------
interface Path { x: Float32Array; z: Float32Array }

function densify(line: number[], maxSeg: number): number[] {
  const out: number[] = [line[0], line[1]];
  for (let i = 0; i < line.length - 2; i += 2) {
    const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxSeg));
    for (let k = 1; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
  }
  return out;
}
function offsetLine(line: number[], off: number): number[] {
  const out: number[] = [];
  const n = line.length / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = line[b * 2] - line[a * 2], dz = line[b * 2 + 1] - line[a * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    out.push(line[i * 2] - (dz / l) * off, line[i * 2 + 1] + (dx / l) * off);
  }
  return out;
}

function buildPaths(data: CityData, grid: CollisionGrid, centre: THREE.Vector2, town: Town | null, market?: CrowdMarket): Path[] {
  const paths: Path[] = [];
  const ok = (x: number, z: number) => Math.hypot(x - centre.x, z - centre.y) < 240 && !grid.blocked(x, z, 0.4) && !grid.inWater(x, z);
  const add = (line: number[]) => {
    // split into runs of walkable points
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 6) paths.push({ x: Float32Array.from(run.filter((_, i) => i % 2 === 0)), z: Float32Array.from(run.filter((_, i) => i % 2 === 1)) });
      run = [];
    };
    for (let i = 0; i < line.length; i += 2) {
      if (ok(line[i], line[i + 1])) run.push(line[i], line[i + 1]);
      else flush();
    }
    flush();
  };
  for (const [line, width, kind] of data.r) {
    const d = densify(line, 2.5);
    if (kind === 2) add(d);
    else for (const side of [1, -1]) add(offsetLine(d, side * (width / 2 + 1.1)));
  }
  // market aisles (the closed street is longer than the usual walking radius)
  if (market) for (const l of market.aisles) {
    const d = densify(l, 2.5);
    let run: number[] = [];
    const flush = () => { if (run.length >= 6) paths.push({ x: Float32Array.from(run.filter((_, i) => i % 2 === 0)), z: Float32Array.from(run.filter((_, i) => i % 2 === 1)) }); run = []; };
    for (let i = 0; i < d.length; i += 2) { if (!grid.blocked(d[i], d[i + 1], 0.3) && !market.hit(d[i], d[i + 1], 0.3)) run.push(d[i], d[i + 1]); else flush(); }
    flush();
  }
  // loops around and across the gate plaza (the market fills it with stalls instead)
  if (town?.plaza && !market) {
    const [cx, cz, r] = town.plaza;
    for (const rr of [r * 0.45, r * 0.75]) {
      const loop: number[] = [];
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.25) loop.push(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr * 0.6);
      add(loop);
    }
  }
  return paths;
}

// ---------------------------------------------------------------------------
// Crowd
// ---------------------------------------------------------------------------
interface Agent {
  p: Person; path: number; i: number; t: number; dir: 1 | -1; speed: number; lateral: number;
  heading: number; mode: Pose; timer: number; face: number; check: number; lookAt: THREE.Vector3 | null;
  pos: THREE.Vector3;
  /** walking together: a follower copies its leader's route, side by side */
  leader: Agent | null; follower: Agent | null; side: number;
  phoneT: number; chat: boolean; hidden: boolean; waiting: boolean;
}

/** what the crowd needs from the Sunday market */
export interface CrowdMarket {
  aisles: number[][];
  stalls: Array<{ x: number; z: number; nx: number; nz: number; vx: number; vz: number; fx: number; fz: number }>;
  hit(x: number, z: number, r: number): boolean;
}

export class Crowd {
  readonly group = new THREE.Group();
  private agents: Agent[] = [];
  private vendors: Array<{ p: Person; stall: number }> = [];
  /** walking-surface height (pavements are raised) */
  ground: ((x: number, z: number) => number) | null = null;
  /** traffic-light check for stepping off the kerb (pedestrian signals) */
  crossOk: ((x: number, z: number) => boolean) | null = null;
  /** an open business at (x, z) that draws window-shoppers in (set by the business game) */
  pull: ((x: number, z: number) => { nx: number; nz: number; chance: number; mine: boolean; x: number; z: number } | null) | null = null;
  /** someone stepped into a business (for the little coin sound at the player's shops) */
  onVisit: ((x: number, z: number, mine: boolean) => void) | null = null;
  private vendorTimer = 0;
  private paths: Path[];
  private vertexCells = new Map<string, Array<[number, number]>>();
  private shops: Town['shopFronts'];
  private frame = 0;

  constructor(data: CityData, private grid: CollisionGrid, private town: Town | null, high: boolean, spawnAt: THREE.Vector2, private market?: CrowdMarket) {
    const centre = town?.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : spawnAt.clone();
    this.paths = buildPaths(data, grid, centre, town, market);
    this.shops = (town?.shopFronts ?? []).concat(market ? market.stalls.map((st) => ({ x: st.fx, z: st.fz, nx: st.nx, nz: st.nz })) : []);
    this.paths.forEach((pa, pi) => {
      for (let i = 0; i < pa.x.length; i++) {
        const key = Math.floor(pa.x[i] / 4) + ',' + Math.floor(pa.z[i] / 4);
        let arr = this.vertexCells.get(key);
        if (!arr) this.vertexCells.set(key, (arr = []));
        arr.push([pi, i]);
      }
    });
    if (!this.paths.length) return;
    // fabric: fine weave noise shared by everyone
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const img = g.createImageData(64, 64);
    for (let i = 0; i < 64 * 64; i++) { const v = 225 + Math.random() * 30; img.data.set([v, v, v, 255], i * 4); }
    g.putImageData(img, 0, 0);
    const weave = new THREE.CanvasTexture(c);
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, map: weave });
    mat.userData.noWet = true;
    const N = market ? (high ? 48 : 22) : high ? 36 : 18;
    if (market) for (let n = 0; n < (high ? 14 : 6); n++) {
      const person = new Person(5000 + n * 31, mat, high, 'local');
      person.root.visible = false;
      this.group.add(person.root);
      this.vendors.push({ p: person, stall: -1 });
    }
    for (let n = 0; n < N; n++) {
      const person = new Person(1000 + n * 17 + Math.floor(Math.random() * 1000), mat, high);
      this.group.add(person.root);
      const a: Agent = { p: person, path: 0, i: 0, t: 0, dir: 1, speed: 1.15 + Math.random() * 0.35, lateral: (Math.random() - 0.5) * 0.9, heading: 0, mode: 'walk', timer: 0, face: 0, check: Math.random(), lookAt: null, pos: new THREE.Vector3(), leader: null, follower: null, side: 1, phoneT: 0, chat: false, hidden: false, waiting: false };
      // about one in five walks with the person before them (couples, friends, a parent and child)
      const prevA = this.agents[this.agents.length - 1];
      if (n % 5 === 2 && prevA && !prevA.leader && !prevA.follower && prevA.p.look.role !== 'monk' && person.look.role !== 'monk') {
        a.leader = prevA; prevA.follower = a; a.side = prevA.lateral > 0 ? -1 : 1; a.speed = prevA.speed;
      }
      if (person.look.role === 'monk') a.speed = 0.95;
      this.agents.push(a);
      if (!a.leader) this.respawn(a, spawnAt, n < 12 ? 6 : 15, n < 12 ? 35 : 85);
    }
  }

  private pointOf(a: Agent, out = new THREE.Vector3()) {
    const pa = this.paths[a.path];
    const j = Math.min(pa.x.length - 1, a.i + 1);
    const x = pa.x[a.i] + (pa.x[j] - pa.x[a.i]) * a.t, z = pa.z[a.i] + (pa.z[j] - pa.z[a.i]) * a.t;
    const dx = pa.x[j] - pa.x[a.i], dz = pa.z[j] - pa.z[a.i];
    const l = Math.hypot(dx, dz) || 1;
    return out.set(x - (dz / l) * a.lateral, 0, z + (dx / l) * a.lateral);
  }

  private respawn(a: Agent, around: THREE.Vector2, rMin: number, rMax: number) {
    for (let tries = 0; tries < 40; tries++) {
      const pi = Math.floor(Math.random() * this.paths.length);
      const pa = this.paths[pi];
      const i = Math.floor(Math.random() * (pa.x.length - 1));
      const d = Math.hypot(pa.x[i] - around.x, pa.z[i] - around.y);
      if (d < rMin || d > rMax) continue;
      if (this.agents.some((o) => o !== a && Math.hypot(o.pos.x - pa.x[i], o.pos.z - pa.z[i]) < 2)) continue;
      a.path = pi; a.i = i; a.t = Math.random(); a.dir = Math.random() < 0.5 ? 1 : -1;
      a.mode = 'walk'; a.timer = 0;
      this.pointOf(a, a.pos);
      a.p.root.position.copy(a.pos);
      if (this.ground) a.p.root.position.y = this.ground(a.pos.x, a.pos.z);
      return;
    }
  }

  /** at a vertex: maybe switch to another footpath that passes nearby */
  private junction(a: Agent) {
    const pa = this.paths[a.path];
    const x = pa.x[a.i], z = pa.z[a.i];
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
    const opts: Array<[number, number]> = [];
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const [pi, vi] of this.vertexCells.get(i + ',' + j) || []) {
          if (pi === a.path) continue;
          const q = this.paths[pi];
          if (Math.hypot(q.x[vi] - x, q.z[vi] - z) < 3) opts.push([pi, vi]);
        }
    const atEnd = (a.dir > 0 && a.i >= pa.x.length - 2) || (a.dir < 0 && a.i <= 0);
    if (opts.length && (atEnd || Math.random() < 0.18)) {
      const [pi, vi] = opts[Math.floor(Math.random() * opts.length)];
      const q = this.paths[pi];
      a.path = pi;
      a.dir = vi >= q.x.length - 2 ? -1 : vi <= 0 ? 1 : Math.random() < 0.5 ? 1 : -1;
      a.i = a.dir > 0 ? Math.min(vi, q.x.length - 2) : Math.max(0, Math.min(vi, q.x.length - 1) - 1);
      a.t = a.dir > 0 ? 0 : 1;
    } else if (atEnd) {
      a.dir = a.dir > 0 ? -1 : 1;
    }
  }

  /** walk beside the leader (same route, offset sideways); when the leader stops to chat, face them */
  private follow(a: Agent, dt: number, cat: THREE.Vector3, rain: number) {
    const L = a.leader!;
    a.path = L.path; a.i = L.i; a.t = L.t; a.dir = L.dir;
    a.lateral = THREE.MathUtils.clamp(L.lateral + a.side * 0.62, -1.1, 1.1);
    const prev = a.pos.clone();
    this.pointOf(a, a.pos);
    if (!Number.isFinite(a.pos.x)) a.pos.copy(L.pos);
    const walking = L.mode === 'walk';
    const moved = walking ? Math.min(prev.distanceTo(a.pos) / dt, 2.2) : 0;
    let look: THREE.Vector3 | null = null;
    if (walking) {
      a.mode = 'walk';
      a.heading += Math.atan2(Math.sin(L.heading - a.heading), Math.cos(L.heading - a.heading)) * Math.min(1, dt * 5);
      // a glance at the friend now and then while walking
      if (Math.sin(performance.now() * 0.0007 + a.side) > 0.8) look = new THREE.Vector3(L.pos.x, 1.55, L.pos.z);
    } else if (L.mode === 'browse') {
      a.mode = 'browse';
      a.heading += Math.atan2(Math.sin(L.face - a.heading), Math.cos(L.face - a.heading)) * Math.min(1, dt * 4);
    } else {
      a.mode = 'idle';
      const want = Math.atan2(L.pos.x - a.pos.x, L.pos.z - a.pos.z);
      a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dt * 3);
      look = L.mode === 'photo' || L.mode === 'look' ? L.lookAt : new THREE.Vector3(L.pos.x, 1.55, L.pos.z);
    }
    const dCat = Math.hypot(a.pos.x - cat.x, a.pos.z - cat.z);
    a.p.root.position.copy(a.pos);
    if (this.ground) a.p.root.position.y = this.ground(a.pos.x, a.pos.z);
    a.p.root.rotation.y = a.heading;
    a.p.setShadow(dCat < 35);
    a.p.onPhone = false;
    if (dCat < 70 || this.frame % 2 === 0) a.p.update(dCat < 70 ? dt : dt * 2, moved, a.mode, look, rain > 0.35);
  }

  /** how busy the streets are (1 = everyone out; night thins the crowd) */
  private density = 1;
  setDensity(k: number) {
    if (Math.abs(k - this.density) < 0.02) return;
    this.density = k;
    const keep = Math.round(this.agents.length * k);
    this.agents.forEach((a, i) => { a.hidden = i >= keep; });
  }

  /** people eating at the street-food tables (fixed seats, animated when the player is near) */
  private diners: Array<{ p: Person; x: number; z: number; y: number; yaw: number }> = [];
  addDiners(seats: Array<{ x: number; z: number; y: number; yaw: number }>, high: boolean, max = high ? 8 : 4, seed = 8000) {
    const mat = this.agents[0]?.p.mesh.material as THREE.Material | undefined;
    if (!mat) return;
    for (const [i, st] of seats.slice(0, max).entries()) {
      const person = new Person(seed + i * 37, mat, high, i % 3 === 2 ? 'tourist' : 'local');
      person.root.position.set(st.x, st.y, st.z);
      person.root.rotation.y = st.yaw;
      this.group.add(person.root);
      person.update(0.016, 0, 'sit', null, false);
      this.diners.push({ p: person, ...st });
    }
  }

  /** shopkeepers: stand beside the door of the open businesses nearest the player (set by the business game) */
  keeperSpots: (() => Array<{ x: number; z: number; nx: number; nz: number; id: number }>) | null = null;
  private keepers: Array<{ p: Person; spot: { x: number; z: number; nx: number; nz: number; id: number } | null }> = [];
  private keeperTimer = 0;
  addKeepers(n: number, high: boolean) {
    const mat = this.agents[0]?.p.mesh.material as THREE.Material | undefined;
    if (!mat) return;
    for (let i = 0; i < n; i++) {
      const person = new Person(9100 + i * 53, mat, high, 'local');
      person.root.visible = false;
      this.group.add(person.root);
      this.keepers.push({ p: person, spot: null });
    }
  }
  private updateKeepers(dt: number, cat: THREE.Vector3) {
    if (!this.keepers.length || !this.keeperSpots) return;
    this.keeperTimer -= dt;
    if (this.keeperTimer <= 0) {
      this.keeperTimer = 1;
      const near = this.keeperSpots().map((sp) => ({ sp, d: Math.hypot(sp.x - cat.x, sp.z - cat.z) })).filter((e) => e.d < 45).sort((a, b) => a.d - b.d).slice(0, this.keepers.length);
      const want = new Map(near.map((e) => [e.sp.id, e.sp]));
      // keep people where they are if their shop is still wanted; hand the rest new shops
      for (const k of this.keepers) if (k.spot && want.has(k.spot.id)) { k.spot = want.get(k.spot.id)!; want.delete(k.spot.id); } else k.spot = null;
      for (const k of this.keepers) if (!k.spot) { const nx = want.values().next(); if (nx.done) break; k.spot = nx.value; want.delete(nx.value.id); }
    }
    for (const k of this.keepers) {
      k.p.root.visible = !!k.spot;
      if (!k.spot) continue;
      const g = this.ground ? this.ground(k.spot.x, k.spot.z) : 0;
      k.p.root.position.set(k.spot.x, g, k.spot.z);
      k.p.root.rotation.y = Math.atan2(k.spot.nx, k.spot.nz);
      const d = Math.hypot(cat.x - k.spot.x, cat.z - k.spot.z);
      k.p.update(dt, 0, 'idle', d < 5 ? cat : null, false);
    }
  }

  /** vendors stand behind the stalls nearest the player (re-assigned every second) */
  private updateVendors(dt: number, cat: THREE.Vector3) {
    if (!this.market || !this.vendors.length) return;
    const stalls = this.market.stalls;
    this.vendorTimer -= dt;
    if (this.vendorTimer <= 0) {
      this.vendorTimer = 1;
      const near = stalls.map((st, i) => [Math.hypot(st.x - cat.x, st.z - cat.z), i]).filter(([d]) => d < 50).sort((a, b) => a[0] - b[0]).slice(0, this.vendors.length).map(([, i]) => i);
      const keep = new Set(near);
      const free = this.vendors.filter((v) => !keep.has(v.stall));
      const taken = new Set(this.vendors.map((v) => v.stall));
      for (const i of near) if (!taken.has(i)) { const v = free.shift(); if (!v) break; v.stall = i; }
      for (const v of free) v.stall = -1;
    }
    for (const v of this.vendors) {
      const st = stalls[v.stall];
      v.p.root.visible = !!st;
      if (!st) continue;
      v.p.root.position.set(st.vx, 0, st.vz);
      v.p.root.rotation.y = Math.atan2(st.nx, st.nz);
      const d = Math.hypot(cat.x - st.x, cat.z - st.z);
      v.p.update(dt, 0, 'idle', d < 5 ? cat : null, false);
    }
  }

  hit(x: number, z: number, r: number): boolean {
    for (const a of this.agents) if (!a.hidden && !a.leader?.hidden && Math.hypot(a.pos.x - x, a.pos.z - z) < 0.3 + r) return true;
    return false;
  }

  get count() { return this.agents.length; }
  positions(): Array<[number, number]> { return this.agents.filter((a) => !a.hidden && !a.leader?.hidden).map((a) => [a.pos.x, a.pos.z]); }
  stats() {
    const m: Record<string, number> = {};
    for (const a of this.agents) m[a.mode] = (m[a.mode] ?? 0) + 1;
    return { waiting: this.agents.filter((a) => a.waiting).length, diners: this.diners.length, pairs: this.agents.filter((a) => a.leader).length, onPhone: this.agents.filter((a) => a.p.onPhone).length, chatting: this.agents.filter((a) => a.chat).length, visible: this.agents.filter((a) => !a.hidden && !a.leader?.hidden).length, vendors: this.vendors.filter((v) => v.stall >= 0).length, people: this.agents.length, paths: this.paths.length, modes: m, roles: this.agents.map((a) => a.p.look.role), pos: this.agents.map((a) => [Math.round(a.pos.x), Math.round(a.pos.z)]) };
  }

  update(dt: number, cat: THREE.Vector3, catSpeed: number, rain: number) {
    if (!this.agents.length || !(dt > 0) || !Number.isFinite(dt)) return;
    dt = Math.min(dt, 0.1);
    this.frame++;
    this.updateVendors(dt, cat);
    this.updateKeepers(dt, cat);
    for (const d of this.diners) {
      const dd = Math.hypot(d.x - cat.x, d.z - cat.z);
      if (dd < 60 && (dd < 25 || this.frame % 3 === 0)) d.p.update(dd < 25 ? dt : dt * 3, 0, 'sit', dd < 3 ? cat : null, false);
    }
    const catV = new THREE.Vector2(cat.x, cat.z);
    const gate = this.town?.gate;
    for (const a of this.agents) {
      if (a.hidden || a.leader?.hidden) { if (a.p.root.visible) a.p.root.visible = false; continue; }
      if (!a.p.root.visible) a.p.root.visible = true;
      if (a.leader) { this.follow(a, dt, cat, rain); continue; }
      const dCat = Math.hypot(a.pos.x - cat.x, a.pos.z - cat.z);
      // crowd follows the player: far-behind people reappear somewhere ahead
      if (dCat > 120) { this.respawn(a, catV, 35, 85); continue; }
      const umbrella = rain > 0.35;
      let speed = 0;
      a.lookAt = null;
      if (a.mode !== 'walk') {
        a.timer -= dt;
        if (a.mode === 'browse' || a.mode === 'photo') a.heading += Math.atan2(Math.sin(a.face - a.heading), Math.cos(a.face - a.heading)) * Math.min(1, dt * 4);
        if (a.mode === 'photo' && gate) a.lookAt = new THREE.Vector3(gate.x, 3, gate.z);
        if (a.mode === 'look') a.lookAt = cat.clone();
        if (a.mode === 'idle' && a.chat && a.follower) {
          // stopped for a chat: turn to face the friend and look at them
          const f = a.follower;
          const want = Math.atan2(f.pos.x - a.pos.x, f.pos.z - a.pos.z);
          a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dt * 3);
          a.lookAt = new THREE.Vector3(f.pos.x, 1.55, f.pos.z);
        }
        if (a.timer <= 0) { a.mode = 'walk'; a.chat = false; }
      }
      if (a.mode === 'walk') {
        speed = a.speed * (umbrella ? 1.2 : 1);
        // the cat in the way: stop and have a look at it
        const fwdX = Math.sin(a.heading), fwdZ = Math.cos(a.heading);
        const toCatX = cat.x - a.pos.x, toCatZ = cat.z - a.pos.z;
        if (dCat < 1.6 && toCatX * fwdX + toCatZ * fwdZ > 0) { a.mode = 'look'; a.timer = 1.5 + Math.random() * 2; speed = 0; }
        else if (dCat < 4 && catSpeed < 0.5) a.lookAt = cat.clone(); // glance at a cat sitting nearby
        // keep a little distance from the person ahead
        for (const o of this.agents) {
          if (o === a || o === a.follower || o.hidden) continue;
          const dx = o.pos.x - a.pos.x, dz = o.pos.z - a.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.1 && dx * fwdX + dz * fwdZ > 0.2) { speed *= d < 0.6 ? 0 : 0.4; a.lateral += (a.lateral >= o.lateral ? 1 : -1) * dt * 0.6; }
        }
        a.lateral = THREE.MathUtils.clamp(a.lateral, -0.6, 0.6);
        // window-shopping, photos of the gate, a pause now and then
        a.check -= dt;
        if (a.check <= 0 && a.mode === 'walk') {
          a.check = 1.2 + Math.random();
          const biz = this.pull?.(a.pos.x, a.pos.z) ?? null;
          const shop = this.shops.find((s) => Math.hypot(s.x - a.pos.x, s.z - a.pos.z) < 2.0);
          if (biz && !umbrella && Math.random() < biz.chance) { a.mode = 'browse'; a.timer = 4 + Math.random() * 6; a.face = Math.atan2(-biz.nx, -biz.nz); this.onVisit?.(biz.x, biz.z, biz.mine); }
          else if (shop && Math.random() < (umbrella ? 0.05 : this.market ? 0.45 : 0.28)) { a.mode = 'browse'; a.timer = 3 + Math.random() * 5; a.face = Math.atan2(-shop.nx, -shop.nz); }
          else if (gate && this.town?.inPlaza(a.pos.x, a.pos.z) && !umbrella && Math.random() < 0.3) { a.mode = 'photo'; a.timer = 3.5 + Math.random() * 3; a.face = Math.atan2(gate.x - a.pos.x, gate.z - a.pos.z); }
          else if (a.follower && Math.random() < 0.1) { a.mode = 'idle'; a.chat = true; a.timer = 5 + Math.random() * 5; }
          else if (Math.random() < 0.04) { a.mode = 'idle'; a.timer = 2 + Math.random() * 3; }
          // phone calls: start one now and then, while walking alone
          if (!a.follower && a.phoneT <= 0 && a.p.look.role !== 'monk' && Math.random() < 0.035) a.phoneT = 8 + Math.random() * 22;
        }
        // at a signalled crossing: wait on the kerb for the green figure
        a.waiting = false;
        if (this.crossOk && speed > 0) {
          const ax = a.pos.x + Math.sin(a.heading) * 0.9, az = a.pos.z + Math.cos(a.heading) * 0.9;
          if (this.grid.onRoad(ax, az) && !this.grid.onRoad(a.pos.x, a.pos.z) && !this.crossOk(ax, az)) { speed = 0; a.waiting = true; }
        }
        // advance along the path
        if (a.mode === 'walk' && speed > 0) {
          let left = speed * dt;
          for (let guard = 0; guard < 8 && left > 0; guard++) {
            const pa = this.paths[a.path];
            const j = a.i + 1;
            const segLen = Math.hypot(pa.x[j] - pa.x[a.i], pa.z[j] - pa.z[a.i]) || 0.01;
            if (a.dir > 0) {
              const room = (1 - a.t) * segLen;
              if (left < room) { a.t += left / segLen; left = 0; }
              else { left -= room; a.i++; a.t = 0; if (a.i >= pa.x.length - 1) { a.i = pa.x.length - 2; a.t = 1; this.junction(a); } else if (Math.random() < 0.3) this.junction(a); }
            } else {
              const room = a.t * segLen;
              if (left < room) { a.t -= left / segLen; left = 0; }
              else { left -= room; a.t = 1; a.i--; if (a.i < 0) { a.i = 0; a.t = 0; this.junction(a); } else if (Math.random() < 0.3) this.junction(a); }
            }
          }
          const pa = this.paths[a.path];
          const j = Math.min(pa.x.length - 1, a.i + 1);
          const want = Math.atan2((pa.x[j] - pa.x[a.i]) * a.dir, (pa.z[j] - pa.z[a.i]) * a.dir);
          a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dt * 5);
        }
      }
      const prev = a.pos.clone();
      if (a.mode === 'walk') this.pointOf(a, a.pos);
      const moved = a.mode === 'walk' ? prev.distanceTo(a.pos) / dt : 0;
      a.p.root.position.copy(a.pos);
      if (this.ground) a.p.root.position.y = this.ground(a.pos.x, a.pos.z);
      a.p.root.rotation.y = a.heading;
      a.p.setShadow(dCat < 35);
      a.phoneT -= dt;
      a.p.onPhone = a.phoneT > 0;
      // far people animate every other frame (they're small on screen)
      if (dCat < 70 || this.frame % 2 === 0) a.p.update(dCat < 70 ? dt : dt * 2, Math.min(moved, 2.2), a.mode, a.lookAt, umbrella);
    }
  }
}
