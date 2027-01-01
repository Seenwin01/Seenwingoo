/**
 * Long fur for the Persian cat: shell rendering.
 *
 * The body surface is repeated N times (all shells in ONE geometry → one draw call), each copy pushed further out
 * along the skinned normal. The fragment shader keeps a pixel only where a hair strand of that length exists:
 * strands are columns of a 3D cell grid in the rest pose, so a hair stays in place through all its shells and
 * thins towards the tip. Hair droops with gravity, is combed back along the body and swings with the cat's motion.
 * Per-vertex hair length: long ruff round the neck and chest, bushy tail, short face and paws.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Coat {
  id: string; name: string;
  /** coat base, a slightly darker shade, a lighter shade (ruff / belly), the hair tip colour and how much of it */
  base: [number, number, number]; shade: [number, number, number]; light: [number, number, number];
  tip: [number, number, number]; tipAmt: number;
  /** how white the underside, ruff, muzzle and paws are (0..1) */
  under: number;
  eye: 'copper' | 'green' | 'blue';
  nose: string;
}

export const COATS: Coat[] = [
  { id: 'golden', name: 'ชินชิลล่าทอง', base: [216, 174, 120], shade: [178, 130, 78], light: [248, 240, 226], tip: [170, 122, 70], tipAmt: 0.18, under: 1, eye: 'green', nose: '#b0605a' },
  { under: 0.5, id: 'white', name: 'ขาว', base: [242, 238, 230], shade: [214, 204, 192], light: [252, 250, 246], tip: [255, 255, 255], tipAmt: 0.25, eye: 'copper', nose: '#eaa4a6' },
  { under: 0.5, id: 'cream', name: 'ครีม', base: [238, 210, 164], shade: [214, 178, 126], light: [248, 232, 204], tip: [250, 236, 210], tipAmt: 0.3, eye: 'copper', nose: '#e39a8c' },
  { under: 0.5, id: 'chinchilla', name: 'ชินชิลล่าเงิน', base: [236, 236, 234], shade: [206, 206, 208], light: [250, 250, 250], tip: [92, 92, 100], tipAmt: 0.55, eye: 'green', nose: '#d9828a' },
  { under: 0.5, id: 'red', name: 'ส้ม', base: [220, 128, 58], shade: [190, 100, 42], light: [240, 176, 112], tip: [236, 150, 80], tipAmt: 0.3, eye: 'copper', nose: '#c9725e' },
  { under: 0.5, id: 'black', name: 'ดำ', base: [46, 42, 40], shade: [30, 28, 28], light: [74, 66, 60], tip: [92, 78, 66], tipAmt: 0.3, eye: 'copper', nose: '#3a2f2e' },
];

/** Repeat a surface `layers` times as shells, with per-vertex hair length from `len(restPosition)`. */
export function shellGeometry(base: THREE.BufferGeometry, layers: number, len: (p: THREE.Vector3) => number, pattern: (u: number, v: number) => { stripe: number; white: number }) {
  const src = base.index ? base.toNonIndexed() : base.clone();
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const uv = src.getAttribute('uv') as THREE.BufferAttribute;
  const lenArr = new Float32Array(pos.count);
  // the coat pattern of each part (shade / white amount), baked per vertex: the colours come from uniforms
  const coatArr = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    lenArr[i] = len(p.fromBufferAttribute(pos, i));
    const c = pattern(uv.getX(i), uv.getY(i));
    coatArr[i * 2] = Math.min(1, c.stripe); coatArr[i * 2 + 1] = c.white;
  }
  src.setAttribute('aCoat', new THREE.BufferAttribute(coatArr, 2));
  const copies: THREE.BufferGeometry[] = [];
  for (let l = 1; l <= layers; l++) {
    const g = src.clone();
    g.setAttribute('aLen', new THREE.BufferAttribute(lenArr, 1));
    g.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(pos.count).fill(l / layers), 1));
    copies.push(g);
  }
  return mergeGeometries(copies)!;
}

/** the body's bones (pelvis … tail tip, 4 legs): at most this many get their own hair spring */
export const MAX_SWAY_BONES = 32;

export interface FurUniforms {
  uFurLen: { value: number }; uGravity: { value: number }; uComb: { value: number }; uSway: { value: THREE.Vector3 };
  uTip: { value: THREE.Color }; uTipAmt: { value: number }; uDensity: { value: number };
  uBase: { value: THREE.Color }; uShade: { value: THREE.Color }; uLight: { value: THREE.Color }; uUnder: { value: number };
  /** per-bone hair deflection from the spring-damper simulation (rig space) */
  uBoneSway: { value: THREE.Vector3[] };
  /** wind felt by the coat (rig space) and the clock, for gusts and ripples */
  uWind: { value: THREE.Vector3 }; uTime: { value: number };
}

/** A lit fur-shell material; `map` colours the coat, the shader cuts it into hair strands. */
export function furShellMaterial(opts: { length: number; comb: number; density: number }) {
  const u: FurUniforms = {
    uFurLen: { value: opts.length }, uGravity: { value: 0.22 }, uComb: { value: opts.comb }, uSway: { value: new THREE.Vector3() },
    uTip: { value: new THREE.Color(1, 1, 1) }, uTipAmt: { value: 0.25 }, uDensity: { value: opts.density },
    uBase: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, uUnder: { value: 1 },
    uBoneSway: { value: Array.from({ length: MAX_SWAY_BONES }, () => new THREE.Vector3()) },
    uWind: { value: new THREE.Vector3() }, uTime: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aLayer; attribute float aLen; attribute vec2 aCoat;
uniform float uFurLen; uniform float uGravity; uniform float uComb; uniform vec3 uSway;
uniform vec3 uBoneSway[${MAX_SWAY_BONES}]; uniform vec3 uWind; uniform float uTime;
varying vec3 vRest; varying float vLayer; varying vec2 vCoat; varying vec3 vTan; varying vec3 vTanO;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
vRest = position; vLayer = aLayer; vCoat = aCoat;
float fl = uFurLen * aLen;
vec3 hn = normalize(objectNormal);
// forces bending this hair: gravity, the groomed direction, inertia + air drag from the body's motion
// hair has weight: the longer it is, the more it hangs
vec3 bend = vec3(0.0, -uGravity * (0.55 + 0.45 * aLen), -uComb) + uSway;
#ifdef USE_SKINNING
  bend += uBoneSway[int(skinIndex.x)] * skinWeight.x + uBoneSway[int(skinIndex.y)] * skinWeight.y
        + uBoneSway[int(skinIndex.z)] * skinWeight.z + uBoneSway[int(skinIndex.w)] * skinWeight.w;
#endif
// wind: gusts with ripples travelling across the coat (longer hair catches more of it)
float ph = dot(position, vec3(55.0, 31.0, 73.0));
float ripple = sin(uTime * 4.3 + ph) * 0.6 + sin(uTime * 7.1 - ph * 1.7) * 0.4;
bend += uWind * (0.75 + 0.3 * ripple) * (0.5 + 0.5 * aLen);
// a hair of fixed length: it leaves the skin along the normal and curves more towards the tip
vec3 hdir = hn + bend * aLayer * 2.6; // weighted hair leaves the skin, then lies down along the body
float into = dot(hdir, hn);
if (into < 0.12) hdir += hn * (0.12 - into); // never folds into the body
transformed += normalize(hdir) * fl * aLayer;
// direction the hair lies along the skin (for the silky highlight)
vec3 tg = bend - hn * dot(bend, hn);
if (dot(tg, tg) < 1e-6) tg = vec3(0.0, 0.0, -1.0) + hn * hn.z;
vTanO = normalize(tg);
vTan = normalize((modelViewMatrix * vec4(tg, 0.0)).xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uTip; uniform float uTipAmt; uniform float uDensity;
uniform vec3 uBase; uniform vec3 uShade; uniform vec3 uLight; uniform float uUnder;
varying vec3 vRest; varying float vLayer; varying vec2 vCoat; varying vec3 vTan; varying vec3 vTanO;
float furHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float lockEdge = 0.0;
{
  // hair grows in locks: many fine hairs that gather into a point at the tip, all lying the same way
  // cells are stretched along the hair, so each hair (and lock) is a long streak that runs from shell to shell
  vec3 to = normalize(vTanO);
  vec3 ra = vRest - to * dot(vRest, to) * 0.6;   // locks ~2.5x longer than wide
  vec3 rf = vRest - to * dot(vRest, to) * 0.88;  // hairs ~8x longer than wide
  vec3 q = ra * uDensity * 0.17;
  vec3 lc = floor(q);
  float lockR = furHash(lc + 17.0);
  vec3 lj = vec3(furHash(lc + 5.3), furHash(lc + 9.1), furHash(lc + 13.7)) - 0.5;
  float ld = length(fract(q) - 0.5 - lj * 0.3);
  float lockRad = 0.95 - 0.78 * pow(vLayer, 1.8); // the lock tapers towards its tip
  if (vLayer > 0.02 && ld > lockRad) discard;
  lockEdge = smoothstep(0.35, 1.0, ld / max(lockRad, 0.05));
  // fine hairs inside the lock, only where a hair is bigger than a pixel (no sparkle at a distance)
  vec3 f = rf * uDensity;
  vec3 fc = floor(f);
  vec3 fj = vec3(furHash(fc + 3.1), furHash(fc + 7.7), furHash(fc + 11.3)) - 0.5;
  float fib = length(fract(f) - 0.5 - fj * 0.35);
  float fibreOn = 1.0 - smoothstep(0.35, 0.9, length(fwidth(f)));
  if (vLayer > 0.02 && fib > mix(1.0, 0.62 * (1.0 - vLayer * 0.45), fibreOn)) discard;
  // each lock has one length, so the coat ends in a tidy edge
  if (0.72 + 0.28 * lockR < vLayer * 0.97) discard;
  float strand = furHash(fc);
  // coat colour: base → darker shade → white underside; small, smooth variation lock to lock
  diffuseColor.rgb = mix(mix(uBase, uShade, vCoat.x), uLight, min(1.0, vCoat.y * uUnder)) * (0.95 + 0.1 * lockR) * (0.985 + 0.03 * strand);
  // shadow between the locks and near the skin; lighter or tipped at the ends
  diffuseColor.rgb *= mix(1.0, 0.88, lockEdge * (1.0 - vLayer * 0.5));
  diffuseColor.rgb *= mix(0.76 + 0.12 * min(1.0, vCoat.y * uUnder), 1.04, vLayer);
  diffuseColor.rgb = mix(diffuseColor.rgb, uTip, smoothstep(0.5, 1.0, vLayer) * uTipAmt);
}`)
      .replace('#include <opaque_fragment>', `
#if NUM_DIR_LIGHTS > 0
{
  // silky sheen along the combed hair (Kajiya-Kay): a white band and a softer coloured one below it
  vec3 T = normalize(vTan);
  vec3 V = normalize(vViewPosition);
  vec3 Ld = directionalLights[0].direction;
  vec3 H = normalize(Ld + V);
  float t1 = dot(normalize(T - normal * 0.12), H);
  float t2 = dot(normalize(T + normal * 0.2), H);
  float s1 = pow(max(0.0, 1.0 - t1 * t1), 60.0);
  float s2 = pow(max(0.0, 1.0 - t2 * t2), 12.0);
  float ndl = clamp(dot(normal, Ld) * 0.6 + 0.4, 0.0, 1.0);
  outgoingLight += directionalLights[0].color * ndl * (s1 * 0.09 + s2 * 0.07 * diffuseColor.rgb) * (0.3 + 0.7 * vLayer) * (1.0 - 0.6 * lockEdge);
}
#endif
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'catfur';
  return { mat, u };
}

/** hair length over the body (rest pose, life-size metres, rig space: +z forward, y up) */
export function bodyHair(p: THREE.Vector3) {
  const ruff = Math.exp(-((p.z - 0.18) ** 2) / (2 * 0.045 ** 2)); // the mane round the neck and chest
  const belly = 1 - THREE.MathUtils.smoothstep(p.y, 0.15, 0.2); // (three's smoothstep is (x, min, max))
  const rump = (1 - THREE.MathUtils.smoothstep(p.z, -0.2, -0.12)) * 0.3;
  return 1 + ruff * 0.75 + belly * 0.35 + rump;
}
export function legHair(p: THREE.Vector3) {
  // full "trousers" on the hind legs, short on the lower leg, tufts between the toes
  return 0.2 + THREE.MathUtils.smoothstep(p.y, 0.02, 0.15) * (p.z < 0 ? 1.0 : 0.75);
}
export const tailHair = () => 2.0;
/** head (head-local metres: +z = face): short on the flat face, full cheeks, longer at the back */
export function headHair(p: THREE.Vector3) {
  const ss = THREE.MathUtils.smoothstep;
  const front = ss(p.z, -0.01, 0.02); // the face: short, velvety hair
  const eye = Math.exp(-(((Math.abs(p.x) - 0.0196) ** 2) + (p.y - 0.008) ** 2) / (2 * 0.0095 ** 2)) * ss(p.z, 0.0, 0.02);
  const nose = Math.exp(-((p.x ** 2) + (p.y + 0.004) ** 2) / (2 * 0.012 ** 2)) * ss(p.z, 0.02, 0.04);
  const cheek = ss(Math.abs(p.x), 0.022, 0.045) * ss(-p.y, 0.0, 0.02) * 0.7; // full cheeks below the eyes
  const back = ss(-p.z, 0.0, 0.04) * 0.6;
  return Math.max(0.04, 0.9 - front * 0.6 - eye * 0.95 - nose * 0.95 + cheek + back);
}
