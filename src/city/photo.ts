import * as THREE from 'three';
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

/** wind shared by all swaying foliage (main loop advances time; rain makes it gustier) */
export const WIND = { time: { value: 0 }, strength: { value: 1 } };

export function buildTrees(points: Array<[number, number, number]>, high: boolean): THREE.Group {
  const group = new THREE.Group();
  if (!points.length) return group;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b4636', roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: '#4f7a34', roughness: 0.9, flatShading: true });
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
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, points.length);
  const crowns = new THREE.InstancedMesh(crownGeometry(7), crownMat, points.length);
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
