import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/*
 * Photo-scanned surfaces + a real HDRI sky, all CC0 from Poly Haven (https://polyhaven.com),
 * served same-origin and edge-cached by the Worker at /api/ph/… (see worker/assets.ts).
 * If anything fails to download in time the game keeps its procedural look.
 */

export type PhotoKind = 'grass' | 'asphalt' | 'brick' | 'plaster' | 'roof' | 'paving';

/** Poly Haven id + real-world width of one texture tile in metres */
const SURFACES: Record<PhotoKind, { id: string; metres: number; diff?: string }> = {
  grass: { id: 'leafy_grass', metres: 2 },
  asphalt: { id: 'asphalt_02', metres: 3 },
  brick: { id: 'red_brick_plaster_patch_02', metres: 1.5 },
  plaster: { id: 'plastered_wall_04', metres: 3.2 },
  roof: { id: 'grey_plaster_02', metres: 2 },
  paving: { id: 'brick_floor_003', metres: 2, diff: 'diffuse' },
};
const SKY = 'kloofendal_48d_partly_cloudy_puresky';

export interface PhotoSurface {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
  /** packed AO (r) / roughness (g) / metalness (b) */
  arm: THREE.Texture | null;
  metres: number;
}
export type PhotoSet = Record<PhotoKind, PhotoSurface>;

const texUrl = (id: string, map: string) => `/api/ph/Textures/jpg/1k/${id}/${id}_${map}_1k.jpg`;

function timeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/**
 * Downloads the photo textures. Low detail fetches colour maps only (5 files);
 * high detail adds normal + AO/roughness maps (15 files).
 * Resolves null if a colour map is missing or the download takes longer than `ms`.
 */
export async function loadPhotoSurfaces(high: boolean, anisotropy: number, ms = 15000): Promise<PhotoSet | null> {
  const loader = new THREE.TextureLoader();
  const one = async (url: string, srgb: boolean): Promise<THREE.Texture | null> => {
    try {
      const t = await loader.loadAsync(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    } catch {
      return null;
    }
  };
  const job = (async () => {
    const kinds = Object.keys(SURFACES) as PhotoKind[];
    const loaded = await Promise.all(
      kinds.map(async (k) => {
        const { id, metres, diff } = SURFACES[k];
        const [map, normalMap, arm] = await Promise.all([
          one(texUrl(id, diff ?? 'diff'), true),
          high ? one(texUrl(id, 'nor_gl'), false) : Promise.resolve(null),
          high ? one(texUrl(id, 'arm'), false) : Promise.resolve(null),
        ]);
        return [k, map ? { map, normalMap, arm, metres } : null] as const;
      })
    );
    if (loaded.some(([, s]) => !s)) return null;
    return Object.fromEntries(loaded) as PhotoSet;
  })();
  return timeout(job, ms);
}

/** Texture repeat so one tile covers `metres` when the mesh's UVs count one unit per `uvMetres`. */
export function tileFor(s: PhotoSurface, uvMetres: number) {
  const r = uvMetres / s.metres;
  for (const t of [s.map, s.normalMap, s.arm]) if (t) t.repeat.set(r, r);
}

/** Material slots for a photo surface (roughness/AO come from the packed ARM map when present). */
export function photoMaterialParams(s: PhotoSurface, normal = 1): THREE.MeshStandardMaterialParameters {
  const p: THREE.MeshStandardMaterialParameters = { map: s.map, roughness: s.arm ? 1 : 0.92, metalness: 0 };
  if (s.normalMap) { p.normalMap = s.normalMap; p.normalScale = new THREE.Vector2(normal, normal); }
  if (s.arm) { p.roughnessMap = s.arm; p.aoMap = s.arm; p.aoMapIntensity = 0.9; }
  return p;
}

// ---------------------------------------------------------------------------
// HDRI sky: real photographed sky as background + image-based lighting
// ---------------------------------------------------------------------------
export interface HdriSky {
  /** direction towards the sun found in the photo (so the shadows agree with the sky) */
  sunDir: THREE.Vector3;
  /** average colour near the horizon, for the fog */
  horizon: THREE.Color;
}

/** Brightest pixel → sun direction; horizon band average → fog colour. */
function analyse(tex: THREE.DataTexture): HdriSky {
  const { data, width: w, height: h } = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const half = data instanceof Uint16Array;
  const get = (i: number) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  let best = -1, bx = 0, by = 0;
  // only the upper hemisphere can hold the sun of a "pure sky" HDRI
  for (let y = 0; y < h / 2; y++)
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const l = get(i) * 0.2126 + get(i + 1) * 0.7152 + get(i + 2) * 0.0722;
      if (l > best) { best = l; bx = x; by = y; }
    }
  const u = (bx + 0.5) / w, v = 1 - (by + 0.5) / h;
  const phi = (u - 0.5) * Math.PI * 2; // matches three's equirectUv(): u = atan(z, x) / 2π + 0.5
  const theta = (v - 0.5) * Math.PI; //                                   v = asin(y) / π + 0.5
  const sunDir = new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi)).normalize();

  let r = 0, g = 0, b = 0, n = 0;
  const y0 = Math.floor(h * 0.44), y1 = Math.floor(h * 0.49); // just above the horizon
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < w; x += 4) {
      const i = (y * w + x) * 4;
      r += get(i); g += get(i + 1); b += get(i + 2); n++;
    }
  const horizon = new THREE.Color().setRGB(r / n, g / n, b / n);
  return { sunDir, horizon };
}

/** Copy of an HDR texture with every channel clipped to `limit` (positive half floats sort like uint16). */
function clampedCopy(tex: THREE.DataTexture, limit: number): THREE.DataTexture {
  const img = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const data = img.data.slice() as Uint16Array | Float32Array;
  if (data instanceof Uint16Array) {
    const H = THREE.DataUtils.toHalfFloat(limit);
    for (let i = 0; i < data.length; i++) if (data[i] > H && data[i] < 0x8000) data[i] = H;
  } else {
    for (let i = 0; i < data.length; i++) if (data[i] > limit) data[i] = limit;
  }
  const t = new THREE.DataTexture(data, img.width, img.height, tex.format as THREE.PixelFormat, tex.type);
  t.flipY = tex.flipY;
  t.colorSpace = tex.colorSpace;
  t.minFilter = tex.minFilter;
  t.magFilter = tex.magFilter;
  t.generateMipmaps = false;
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.needsUpdate = true;
  return t;
}

function loadHdr(url: string): Promise<THREE.DataTexture> {
  return new HDRLoader().loadAsync(url) as Promise<THREE.DataTexture>;
}

/**
 * Loads the 1k HDRI (≈1.4 MB) for lighting + sky; on high detail a sharper 2k sky (≈5.4 MB)
 * replaces the background afterwards. Calls onReady once the 1k sky is in place.
 */
export async function loadHdriSky(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  high: boolean,
  onReady: (sky: HdriSky) => void,
  onSharper?: (bg: THREE.Texture) => void,
  ms = 20000
): Promise<boolean> {
  const tex = await timeout(loadHdr(`/api/ph/HDRIs/hdr/1k/${SKY}_1k.hdr`).catch(() => null), ms);
  if (!tex) return false;
  const info = analyse(tex);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  // The photographed sun is thousands of times brighter than the sky; the DirectionalLight already
  // plays the sun, so clip it out of the lighting copy (otherwise everything is lit twice).
  const env = pmrem.fromEquirectangular(clampedCopy(tex, 24)).texture;
  pmrem.dispose();
  const oldEnv = scene.environment;
  scene.environment = env;
  scene.background = tex;
  oldEnv?.dispose();
  onReady(info);
  if (high) {
    loadHdr(`/api/ph/HDRIs/hdr/2k/${SKY}_2k.hdr`)
      .then((t2) => {
        t2.mapping = THREE.EquirectangularReflectionMapping;
        if (onSharper) onSharper(t2);
        else scene.background = t2;
      })
      .catch(() => {});
  }
  return true;
}

// ---------------------------------------------------------------------------
// Trees: instanced trunks + lumpy crowns (two draw calls for hundreds of trees)
// ---------------------------------------------------------------------------
function crownGeometry(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs = [[0, 0, 0, 1.0], [0.55, -0.15, 0.2, 0.75], [-0.5, -0.1, -0.25, 0.8], [0.1, 0.45, -0.1, 0.7], [-0.15, -0.2, 0.55, 0.65]];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const k = 0.82 + rnd() * 0.3;
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.85 + y, p.getZ(i) * k + z);
    }
    parts.push(g.toNonIndexed());
  }
  // merge
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  const c = new THREE.Color();
  for (const g of parts) {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++, o++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], o * 3);
      // lighter on top (sky light), darker underneath and inside
      const t = THREE.MathUtils.clamp((p.getY(i) + 0.8) / 1.8, 0, 1);
      c.setRGB(0.5 + t * 0.55 + rnd() * 0.08, 0.5 + t * 0.55 + rnd() * 0.08, 0.5 + t * 0.5);
      col.set([c.r, c.g, c.b], o * 3);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

/** a cluster of leaves painted on a transparent card: overlapping cards read as a real, see-through crown */
function leafTexture(seed: number) {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 170; i++) {
    // leaves fill a round cluster, denser towards the middle, a few strays at the edge
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * N * 0.46;
    const x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d * 0.92;
    const L = 10 + r() * 12, W = L * (0.38 + r() * 0.2);
    const shade = 0.55 + r() * 0.45;
    // olive to fresh green, a few yellowing leaves
    const yellow = r() < 0.08 ? 45 : 0;
    const gr = Math.round(88 + 70 * shade), rr = Math.round(52 + 38 * shade + yellow), bb = Math.round(26 + 28 * shade);
    g.save();
    g.translate(x, y);
    g.rotate(a + Math.PI / 2 + (r() - 0.5) * 1.2);
    g.fillStyle = `rgb(${rr},${gr},${bb})`;
    g.beginPath(); g.ellipse(0, 0, W / 2, L / 2, 0, 0, Math.PI * 2); g.fill();
    // midrib highlight
    g.strokeStyle = `rgba(210,235,160,${0.25 * shade})`; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -L / 2); g.lineTo(0, L / 2); g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** crown of leaf cards around an ellipsoid; normals point out from the centre so light falls softly, like foliage */
function leafCrown(seed: number, cards: number): THREE.BufferGeometry {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  // the crown is a few irregular clumps, spread wider than tall, with gaps between them
  const lobes: THREE.Vector3[] = [];
  const nl = 4 + Math.floor(r() * 3);
  for (let i = 0; i < nl; i++) {
    const a = (i / nl) * Math.PI * 2 + r() * 0.8, d = i === 0 ? 0 : 0.45 + r() * 0.35;
    lobes.push(new THREE.Vector3(Math.cos(a) * d * 1.15, (r() - 0.35) * 0.45, Math.sin(a) * d * 1.15));
  }
  for (let i = 0; i < cards; i++) {
    const lobe = lobes[i % nl];
    const lr = 0.42 + ((i * 7) % 5) * 0.05;
    const u = r() * 2 - 1, th = r() * Math.PI * 2;
    const sq = Math.sqrt(1 - u * u);
    const rad = (0.6 + r() * 0.4) * lr;
    const c = new THREE.Vector3(Math.cos(th) * sq * rad, u * rad * (u < 0 ? 0.55 : 0.8), Math.sin(th) * sq * rad).add(lobe);
    const out = c.clone().normalize();
    // card faces outwards, tilted randomly
    const t1 = new THREE.Vector3().crossVectors(out, up).normalize();
    if (t1.lengthSq() < 0.01) t1.set(1, 0, 0);
    const t2 = new THREE.Vector3().crossVectors(out, t1).normalize();
    const rot = r() * Math.PI * 2;
    const a = t1.clone().multiplyScalar(Math.cos(rot)).addScaledVector(t2, Math.sin(rot));
    const b = t1.clone().multiplyScalar(-Math.sin(rot)).addScaledVector(t2, Math.cos(rot));
    const size = 0.38 + r() * 0.28;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => c.clone().addScaledVector(a, x * size).addScaledVector(b, y * size));
    // inner leaves darker (self-shadowing), top leaves catch the sky
    const lit = 0.55 + 0.45 * Math.max(0, out.y * 0.5 + 0.5) * Math.min(1, rad + 0.2);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const p = corners[k];
      pos.push(p.x, p.y, p.z);
      const n = p.clone().normalize();
      nrm.push(n.x, n.y, n.z);
      uv.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0);
      col.push(lit, lit, lit);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** wind shared by all swaying foliage (main loop advances time; rain makes it gustier) */
export const WIND = { time: { value: 0 }, strength: { value: 1 } };

export function buildTrees(points: Array<[number, number, number]>, high: boolean): THREE.Group {
  const group = new THREE.Group();
  if (!points.length) return group;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b4636', roughness: 0.95 });
  // see-through leaf cards (alpha-tested so they sort and cast dappled shadows correctly)
  const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: leafTexture(11), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82, color: '#d8e6c8' });
  // crowns sway in the breeze: whole crown leans, leaves flutter; each tree has its own phase
  crownMat.onBeforeCompile = (sh) => {
    sh.uniforms.uWindT = WIND.time;
    sh.uniforms.uWindK = WIND.strength;
    sh.vertexShader = 'uniform float uWindT;\nuniform float uWindK;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec2 wp = instanceMatrix[3].xz;
      #else
        vec2 wp = vec2(0.0);
      #endif
      float ph = wp.x * 0.37 + wp.y * 0.23;
      float up = clamp(position.y + 0.6, 0.0, 1.6);
      float sway = sin(uWindT * 1.1 + ph) * 0.06 + sin(uWindT * 2.3 + ph * 1.7) * 0.025;
      float flutter = sin(uWindT * 7.0 + position.x * 9.0 + position.z * 7.0 + ph) * 0.012;
      transformed.x += (sway * up + flutter) * uWindK;
      transformed.z += (sway * 0.6 * up + flutter) * uWindK;`
    );
  };
  // trunk with a few limbs reaching into the crown
  const limbs: THREE.BufferGeometry[] = [trunkGeo];
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.4;
    const limb = new THREE.CylinderGeometry(0.05, 0.1, 0.55, 5).translate(0, 0.27, 0);
    limb.rotateZ(0.7 + (k % 2) * 0.2).rotateY(a).translate(0, 0.85 + k * 0.04, 0);
    limbs.push(limb);
  }
  const trunkAll = mergeGeometries(limbs.map((g) => (g.index ? g.toNonIndexed() : g)));
  const trunks = new THREE.InstancedMesh(trunkAll, trunkMat, points.length);
  const crowns = new THREE.InstancedMesh(leafCrown(7, high ? 120 : 70), crownMat, points.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  points.forEach(([x, z, size], i) => {
    const h = 2.2 + size * 2.4;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 2.399) % (Math.PI * 2));
    m.compose(p.set(x, 0, z), q, sc.set(1 + size * 0.5, h, 1 + size * 0.5));
    trunks.setMatrixAt(i, m);
    const cr = 1.6 + size * 1.9;
    m.compose(p.set(x, h + cr * 0.55, z), q, sc.set(cr, cr, cr));
    crowns.setMatrixAt(i, m);
    // a little variety between trees: some yellower, some darker
    const v = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    tint.setRGB(0.85 + Math.abs(v) * 0.3, 0.9 + Math.abs(v) * 0.15, 0.8);
    crowns.setColorAt(i, tint);
  });
  trunks.castShadow = crowns.castShadow = high;
  crowns.receiveShadow = high;
  group.add(trunks, crowns);
  return group;
}
