import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/*
 * "Make it realistic" toolkit for the city prototype — every texture is generated in code,
 * so there are no image files to download.
 *   Surfaces : procedural noise → colour map, normal map (bumps), roughness map (gloss vs matte)
 *   Light    : physical sky + image-based lighting, soft shadows, ambient occlusion, mirror water
 *   Motion   : paw-dust particles, film colour grade
 */

// ---------------------------------------------------------------------------
// Procedural noise (value noise + fractal octaves), tileable on a square canvas
// ---------------------------------------------------------------------------
function makeNoise(size: number, seed: number) {
  const grid = (cells: number) => {
    const g = new Float32Array(cells * cells);
    let s = seed * 9301 + cells * 49297;
    for (let i = 0; i < g.length; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      g[i] = s / 0x7fffffff;
    }
    return g;
  };
  const octave = (cells: number) => {
    const g = grid(cells);
    const out = new Float32Array(size * size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const at = (i: number, j: number) => g[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
        const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
        out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
      }
    return out;
  };
  return (octaves: number[], weights: number[]) => {
    const total = new Float32Array(size * size);
    let wsum = 0;
    octaves.forEach((cells, k) => {
      const o = octave(cells);
      for (let i = 0; i < total.length; i++) total[i] += o[i] * weights[k];
      wsum += weights[k];
    });
    for (let i = 0; i < total.length; i++) total[i] /= wsum;
    return total;
  };
}

export interface SurfaceMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

type SurfaceKind = 'grass' | 'asphalt' | 'plaster' | 'brick';

/** Builds colour + normal + roughness textures for a surface type from one height field. */
export function makeSurface(kind: SurfaceKind, size = 256): SurfaceMaps {
  const noise = makeNoise(size, { grass: 3, asphalt: 7, plaster: 11, brick: 5 }[kind]);
  let height: Float32Array;
  let colorAt: (h: number, i: number) => [number, number, number];
  let roughAt: (h: number) => number;

  if (kind === 'grass') {
    height = noise([8, 32, 64, 128], [0.35, 0.3, 0.2, 0.15]);
    colorAt = (h) => [140 + h * 40, 150 + h * 40, 115 + h * 28];
    roughAt = () => 235;
  } else if (kind === 'asphalt') {
    const grain = noise([32, 64], [0.6, 0.4]);
    const patches = noise([3, 6], [0.6, 0.4]);
    height = new Float32Array(size * size);
    for (let i = 0; i < height.length; i++) height[i] = grain[i] * 0.75 + patches[i] * 0.25;
    colorAt = (h, i) => {
      const v = 158 + h * 18 + (patches[i] - 0.5) * 22;
      return [v + 2, v, v - 3];
    };
    // worn smooth patches are a little glossier than fresh, rough asphalt
    roughAt = (h) => 210 + h * 45;
  } else if (kind === 'plaster') {
    height = noise([6, 24, 96], [0.45, 0.35, 0.2]);
    colorAt = (h) => [188 + h * 36, 186 + h * 36, 182 + h * 36];
    roughAt = (h) => 215 + h * 30;
  } else {
    // brick courses with mortar lines
    const n = noise([16, 64], [0.5, 0.5]);
    height = new Float32Array(size * size);
    const rows = 16, cols = 8;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const r = Math.floor((y / size) * rows);
        const off = r % 2 ? 0.5 : 0;
        const fx = ((x / size) * cols + off) % 1;
        const fy = ((y / size) * rows) % 1;
        const mortar = fx < 0.06 || fy < 0.12;
        height[y * size + x] = mortar ? 0.1 + n[y * size + x] * 0.1 : 0.7 + n[y * size + x] * 0.3;
      }
    colorAt = (h, i) => (h < 0.3 ? [150, 142, 128] : [118 + n[i] * 40, 58 + n[i] * 22, 40 + n[i] * 16]);
    roughAt = (h) => (h < 0.3 ? 250 : 225);
  }

  const mk = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  };
  const colorC = mk(), normalC = mk(), roughC = mk();
  const cctx = colorC.getContext('2d')!, nctx = normalC.getContext('2d')!, rctx = roughC.getContext('2d')!;
  const cimg = cctx.createImageData(size, size), nimg = nctx.createImageData(size, size), rimg = rctx.createImageData(size, size);
  const strength = { grass: 1.6, asphalt: 0.7, plaster: 1.0, brick: 4.0 }[kind];
  const H = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x, p = i * 4;
      const h = height[i];
      const [r, g, b] = colorAt(h, i);
      cimg.data[p] = r; cimg.data[p + 1] = g; cimg.data[p + 2] = b; cimg.data[p + 3] = 255;
      // normal from height gradient (Sobel-lite)
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      nimg.data[p] = (-dx / len * 0.5 + 0.5) * 255;
      nimg.data[p + 1] = (-dy / len * 0.5 + 0.5) * 255;
      nimg.data[p + 2] = (1 / len * 0.5 + 0.5) * 255;
      nimg.data[p + 3] = 255;
      const rv = roughAt(h);
      rimg.data[p] = rimg.data[p + 1] = rimg.data[p + 2] = rv; rimg.data[p + 3] = 255;
    }
  cctx.putImageData(cimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(colorC, true), normalMap: tex(normalC, false), roughnessMap: tex(roughC, false) };
}

// ---------------------------------------------------------------------------
// Physical sky + image-based lighting ("HDRI sky" without an HDR file)
// ---------------------------------------------------------------------------
export function setupSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sunElevationDeg: number, sunAzimuthDeg: number) {
  const sky = new Sky();
  sky.scale.setScalar(4500);
  const u = sky.material.uniforms;
  u['turbidity'].value = 6;
  u['rayleigh'].value = 1.6;
  u['mieCoefficient'].value = 0.006;
  u['mieDirectionalG'].value = 0.82;
  const phi = THREE.MathUtils.degToRad(90 - sunElevationDeg);
  const theta = THREE.MathUtils.degToRad(sunAzimuthDeg);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
  u['sunPosition'].value.copy(sunDir);
  scene.add(sky);

  // bake the sky into an environment map so every material is lit (and reflects) like under an HDRI
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  for (const k of Object.keys(u)) {
    const v = u[k].value as unknown;
    envSky.material.uniforms[k].value = v && typeof (v as THREE.Vector3).clone === 'function' ? (v as THREE.Vector3).clone() : v;
  }
  envScene.add(envSky);
  const env = pmrem.fromScene(envScene, 0.02).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
  return { sky, sunDir };
}

// ---------------------------------------------------------------------------
// Film-style colour grade + vignette (one full-screen pass)
// ---------------------------------------------------------------------------
export function makeColorGradePass(): Pass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uLift: { value: new THREE.Vector3(0.01, 0.005, 0.0) }, // warm shadows
      uGain: { value: new THREE.Vector3(1.0, 0.97, 0.92) }, // golden highlights, never brighter
      uSaturation: { value: 1.06 },
      uContrast: { value: 1.08 },
      uVignette: { value: 0.28 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec3 uLift; uniform vec3 uGain;
      uniform float uSaturation; uniform float uContrast; uniform float uVignette;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 col = c.rgb * uGain + uLift * (1.0 - c.rgb);
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, uSaturation);
        col = (col - 0.5) * uContrast + 0.5;
        float d = distance(vUv, vec2(0.5));
        col *= 1.0 - uVignette * smoothstep(0.35, 0.85, d);
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
      }`,
  });
}

// ---------------------------------------------------------------------------
// Paw dust: small puffs kicked up when the cat runs
// ---------------------------------------------------------------------------
export class DustParticles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;
  private acc = 0;

  constructor(private count = 160) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 4);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.PointsMaterial({
      size: 0.32,
      map: tex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  /** speed in m/s; emits more when running */
  update(dt: number, origin: THREE.Vector3, heading: number, speed: number) {
    const rate = speed > 3.5 ? 70 : speed > 1.2 ? 8 : 0;
    this.acc += rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next;
      this.next = (this.next + 1) % this.count;
      const back = -0.25 - Math.random() * 0.15;
      this.pos[i * 3] = origin.x + Math.sin(heading) * back + (Math.random() - 0.5) * 0.3;
      this.pos[i * 3 + 1] = 0.05;
      this.pos[i * 3 + 2] = origin.z + Math.cos(heading) * back + (Math.random() - 0.5) * 0.3;
      this.vel[i * 3] = -Math.sin(heading) * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.5;
      this.vel[i * 3 + 1] = 0.35 + Math.random() * 0.5;
      this.vel[i * 3 + 2] = -Math.cos(heading) * (0.4 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.5;
      this.life[i] = 1;
    }
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        this.col[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt * 1.3;
      this.vel[i * 3 + 1] -= dt * 0.25;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] = Math.max(0.03, this.pos[i * 3 + 1] + this.vel[i * 3 + 1] * dt);
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const l = Math.max(0, this.life[i]);
      this.col[i * 4] = 0.78; this.col[i * 4 + 1] = 0.7; this.col[i * 4 + 2] = 0.56;
      this.col[i * 4 + 3] = l * 0.55;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Contact shadows: a soft dark patch where things touch the ground. Cheap, works with or without
// shadow maps, and stops cars, people and street clutter from looking like they float.
// ---------------------------------------------------------------------------
let contactTex: THREE.Texture | null = null;
export function contactShadowTexture() {
  if (contactTex) return contactTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  contactTex = new THREE.CanvasTexture(c);
  return contactTex;
}
let contactMat: THREE.MeshBasicMaterial | null = null;
export function contactShadowMaterial(opacity = 0.55) {
  if (!contactMat) contactMat = new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  return contactMat;
}
/** a flat soft shadow, `w` wide (x) and `l` long (z), centred under the object */
export function contactShadow(w: number, l: number, y = 0.015) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), contactShadowMaterial());
  m.scale.set(w, 1, l);
  m.position.y = y;
  m.renderOrder = 1;
  m.userData.contactShadow = true;
  return m;
}

/**
 * Break up visible texture tiling: a low-frequency world-space noise gently brightens/darkens and warms/cools the
 * surface every few metres, so a repeated photo tile no longer reads as a grid. `scale` is the size of a patch in
 * metres, `strength` how far brightness swings (0.15 = ±15 %).
 */
export function macroVariation<T extends THREE.Material>(mat: T, scale = 9, strength = 0.16, tint = 0.05): T {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uMacro = { value: new THREE.Vector3(1 / scale, strength, tint) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvMacroW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMacroW;
uniform vec3 uMacro;
float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1, 0)), f.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec2 mp = (vMacroW.xz + vMacroW.y * 0.37) * uMacro.x;
  float n = mNoise(mp) * 0.62 + mNoise(mp * 2.7 + 13.1) * 0.38;
  float t = mNoise(mp * 0.6 + 41.7);
  diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * uMacro.y;
  diffuseColor.rgb *= mix(vec3(1.0 - uMacro.z, 1.0, 1.0 + uMacro.z), vec3(1.0 + uMacro.z, 1.0, 1.0 - uMacro.z * 1.5), t);
}`
      );
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (key ? key() : '') + '|macro';
  return mat;
}
