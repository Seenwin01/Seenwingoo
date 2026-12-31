import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  SONGWAT_BOAT_ROUTE,
  SONGWAT_BUILDINGS,
  SONGWAT_LANDMARKS,
  SONGWAT_MAIN_ROAD_PATH,
  SONGWAT_PIERS,
  SONGWAT_RIVER_POLY,
  SONGWAT_ROADS,
  SONGWAT_SPAWN,
  SONGWAT_STATIONS,
  type SongWatStation,
} from '../data/songwatMapData.ts';

export type SongWatQuality = 'high' | 'low';

export interface SongWatCallbacks {
  onNearbyStationChange?: (station: SongWatStation | null) => void;
  onStationClick?: (station: SongWatStation) => void;
  onStepSound?: () => void;
  onWebGLContextLost?: () => void;
  onWebGLContextRestored?: () => void;
}

interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  flat: number[];
}

interface TrafficActor {
  group: THREE.Group;
  t: number; // distance along polyline
  speed: number;
  baseSpeed: number;
  dir: 1 | -1;
  laneOffset: number;
  wheelMeshes: THREE.Mesh[];
}

interface BoatActor {
  group: THREE.Group;
  t: number;
  speed: number;
  dir: 1 | -1;
  laneOffset: number;
  phase: number;
}

// Reusable scratch math helpers (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function mergeSimpleGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;
  let totalVerts = 0;
  let hasNormal = true;
  let hasUv = true;
  for (const g of geometries) {
    const pos = g.attributes.position;
    if (!pos) continue;
    totalVerts += pos.count;
    if (!g.attributes.normal) hasNormal = false;
    if (!g.attributes.uv) hasUv = false;
  }
  if (totalVerts === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = hasNormal ? new Float32Array(totalVerts * 3) : null;
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;

  let offset = 0;
  for (const g of geometries) {
    const pos = g.attributes.position;
    if (!pos) continue;
    positions.set(pos.array as Float32Array, offset * 3);
    if (normals && g.attributes.normal) {
      normals.set(g.attributes.normal.array as Float32Array, offset * 3);
    }
    if (uvs && g.attributes.uv) {
      uvs.set(g.attributes.uv.array as Float32Array, offset * 2);
    }
    offset += pos.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

function createFacadeTexture(baseHex: string, shutterHex: string, trimHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle aged plaster grain
  for (let i = 0; i < 600; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,240,0.06)' : 'rgba(60,40,25,0.06)';
    ctx.fillRect(x, y, 4, 6);
  }

  // Horizontal cornice bands per floor
  const floorH = 64;
  for (let fy = 0; fy < 4; fy++) {
    const y = fy * floorH;
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, y, 256, 4);
    ctx.fillStyle = 'rgba(40,28,18,0.16)';
    ctx.fillRect(0, y + 4, 256, 2);

    // 4 louvered Sino-Portuguese windows per bay
    for (let wx = 0; wx < 4; wx++) {
      const px = wx * 64 + 14;
      const py = y + 14;
      if (fy === 3) {
        // Ground-floor rolling door / timber shopfront
        ctx.fillStyle = shutterHex;
        ctx.fillRect(px - 6, y + 10, 48, 52);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        for (let l = 0; l < 6; l++) {
          ctx.fillRect(px - 4, y + 14 + l * 8, 44, 2);
        }
      } else {
        // Upper window recess
        ctx.fillStyle = '#2e2924';
        ctx.fillRect(px + 2, py, 32, 34);
        // Warm subtle interior glow on occasional windows
        if ((fy + wx) % 3 === 0) {
          ctx.fillStyle = 'rgba(255, 224, 158, 0.28)';
          ctx.fillRect(px + 5, py + 4, 26, 26);
        }
        // Wooden shutters flanking window
        ctx.fillStyle = shutterHex;
        ctx.fillRect(px - 6, py, 8, 34);
        ctx.fillRect(px + 34, py, 8, 34);
        // Window sill
        ctx.fillStyle = trimHex;
        ctx.fillRect(px - 7, py + 34, 50, 4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3b6d7c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53) % 256;
    const w = 14 + (i % 24);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(180,224,235,0.16)' : 'rgba(28,62,76,0.18)';
    ctx.fillRect(x, y, w, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8beac';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      ctx.strokeStyle = 'rgba(90,78,60,0.08)';
      ctx.strokeRect(x, y, 32, 32);
    }
  }
  for (let i = 0; i < 700; i++) {
    const x = (i * 61) % 256;
    const y = (i * 113) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,235,0.07)' : 'rgba(70,60,48,0.06)';
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 28);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabelSprite(title: string, sub: string, accentHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(18, 22, 29, 0.88)';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 6, 10, 372, 76, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8f2e4';
  ctx.font = 'bold 28px "Noto Sans Thai", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 192, sub ? 37 : 48);

  if (sub) {
    ctx.fillStyle = '#d8cbb4';
    ctx.font = '500 18px "Noto Sans Thai", system-ui, sans-serif';
    ctx.fillText(sub, 192, 67);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(9.6, 2.4, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function createElephantMuralTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  // Sun-bleached Song Wat brick background
  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, '#c8724b');
  grad.addColorStop(1, '#9e4c32');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 192);

  // Decorative Thai motif frame
  ctx.strokeStyle = '#f3d28f';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 236, 172);

  // Stylized twin elephants silhouettes facing each other
  const drawElephant = (cx: number, flip: number) => {
    ctx.save();
    ctx.translate(cx, 128);
    ctx.scale(flip, 1);
    ctx.fillStyle = '#f8f0dc';
    // Body
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    // Legs
    ctx.fillRect(-26, 12, 12, 26);
    ctx.fillRect(10, 12, 12, 26);
    // Head
    ctx.beginPath();
    ctx.arc(32, -8, 18, 0, Math.PI * 2);
    ctx.fill();
    // Ear
    ctx.fillStyle = '#d4af53';
    ctx.beginPath();
    ctx.ellipse(22, -6, 10, 14, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // Trunk
    ctx.strokeStyle = '#f8f0dc';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(46, -4);
    ctx.quadraticCurveTo(58, 12, 46, 26);
    ctx.stroke();
    // Decorative caparison cloth
    ctx.fillStyle = '#2d6b66';
    ctx.fillRect(-16, -22, 30, 18);
    ctx.restore();
  };
  drawElephant(72, 1);
  drawElephant(184, -1);

  ctx.fillStyle = '#ffe5a3';
  ctx.font = 'bold 18px "Noto Sans Thai", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ทรงวาด · SONG WAT', 128, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBoardMiniTexture(gameId: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  if (gameId === 'othello') {
    ctx.fillStyle = '#1b5e43';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#0e3324';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 16, 0);
      ctx.lineTo(i * 16, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * 16);
      ctx.lineTo(128, i * 16);
      ctx.stroke();
    }
    ctx.fillStyle = '#f5f2ea';
    ctx.beginPath();
    ctx.arc(56, 56, 6, 0, Math.PI * 2);
    ctx.arc(72, 72, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15181e';
    ctx.beginPath();
    ctx.arc(72, 56, 6, 0, Math.PI * 2);
    ctx.arc(56, 72, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (gameId === 'towerdefense' || gameId === 'towerstack') {
    ctx.fillStyle = gameId === 'towerdefense' ? '#2c1e4a' : '#16354d';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = gameId === 'towerdefense' ? '#c084fc' : '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 108, 108);
    ctx.fillStyle = '#f8f0dc';
    ctx.font = 'bold 28px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gameId === 'towerdefense' ? 'TD' : '3D', 64, 64);
  } else {
    const light = gameId === 'makruk' ? '#d9bc86' : gameId === 'makhot' ? '#e7d5b5' : '#eadbc0';
    const dark = gameId === 'makruk' ? '#6c4223' : gameId === 'makhot' ? '#4a2c1c' : '#5e3d26';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? light : dark;
        ctx.fillRect(c * 16, r * 16, 16, 16);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function samplePolyline(pts: Array<[number, number]>, cumLens: number[], dist: number, outPos: THREE.Vector3, outDir: THREE.Vector3) {
  const total = cumLens[cumLens.length - 1];
  const d = THREE.MathUtils.clamp(dist, 0, total);
  let i = 0;
  while (i < cumLens.length - 2 && cumLens[i + 1] < d) i++;
  const segLen = Math.max(0.001, cumLens[i + 1] - cumLens[i]);
  const f = (d - cumLens[i]) / segLen;
  const p0 = pts[i];
  const p1 = pts[i + 1];
  outPos.set(THREE.MathUtils.lerp(p0[0], p1[0], f), 0, THREE.MathUtils.lerp(p0[1], p1[1], f));
  outDir.set(p1[0] - p0[0], 0, p1[1] - p0[1]).normalize();
}

function buildCumLens(pts: Array<[number, number]>): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return cum;
}

function pointInPoly(px: number, pz: number, flat: number[]): boolean {
  let inside = false;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2], zi = flat[i * 2 + 1];
    const xj = flat[j * 2], zj = flat[j * 2 + 1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildFlatExtrude(flat: number[], height: number, bevel = 0): THREE.BufferGeometry | null {
  const n = flat.length / 2;
  if (n < 3) return null;
  const shape = new THREE.Shape();
  // Map world (x, z) onto shape (x, -z) so rotating -PI/2 around X yields +X=x, +Z=z, +Y=up!
  shape.moveTo(flat[0], -flat[1]);
  for (let i = 1; i < n; i++) {
    shape.lineTo(flat[i * 2], -flat[i * 2 + 1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);

  // Normalize UVs cleanly for architectural tiling (1 tile ~ 12m wide x 12m tall)
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (pos && norm && uv) {
    for (let i = 0; i < pos.count; i++) {
      const ny = Math.abs(norm.getY(i));
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (ny > 0.6) {
        uv.setXY(i, x * 0.05, z * 0.05);
      } else {
        const horiz = Math.abs(norm.getX(i)) > Math.abs(norm.getZ(i)) ? z : x;
        uv.setXY(i, horiz * 0.085, y * 0.09);
      }
    }
    uv.needsUpdate = true;
  }

  return geo.index ? geo.toNonIndexed() : geo;
}

export class SongWatSceneController {
  private container: HTMLElement;
  private callbacks: SongWatCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private waterTexture: THREE.CanvasTexture;

  private disposables: Array<{ dispose: () => void }> = [];
  private colliders: BuildingCollider[] = [];
  private stationMeshes: Array<{ station: SongWatStation; group: THREE.Group; ring: THREE.Mesh }> = [];
  private clickableTargets: THREE.Object3D[] = [];

  // Player character & procedural walk animation rig
  private playerGroup: THREE.Group;
  private playerBody: THREE.Group;
  private playerLegL!: THREE.Group;
  private playerLegR!: THREE.Group;
  private playerArmL!: THREE.Group;
  private playerArmR!: THREE.Group;
  private playerPos = new THREE.Vector3(SONGWAT_SPAWN[0], 0, SONGWAT_SPAWN[1]);
  private playerYaw = Math.PI * 0.3;
  private walkPhase = 0;
  private stepAccum = 0;
  private walkTarget: THREE.Vector3 | null = null;
  private targetMarker: THREE.Mesh;

  // Input state
  private keys = new Set<string>();
  private virtualInput = new THREE.Vector2(0, 0);
  private camYaw = Math.PI * 0.25;
  private camPitch = 0.56;
  private camDist = 28;
  private camLookAt = new THREE.Vector3(SONGWAT_SPAWN[0], 1.5, SONGWAT_SPAWN[1]);
  private dragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointerId: number | null = null;

  // Autonomous street & river traffic
  private roadCumLens: number[] = [];
  private boatCumLens: number[] = [];
  private trafficActors: TrafficActor[] = [];
  private boatActors: BoatActor[] = [];

  private groundPlane: THREE.Mesh;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  private nearbyStationId: string | null = null;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private quality: SongWatQuality = 'high';
  private paused = false;

  constructor(container: HTMLElement, callbacks: SongWatCallbacks = {}, initialQuality: SongWatQuality = 'high') {
    this.container = container;
    this.callbacks = callbacks;
    this.quality = initialQuality;
    const width = Math.max(320, container.clientWidth || window.innerWidth);
    const height = Math.max(240, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.isSoftwareGl = isSoftwareRenderer(this.renderer.getContext());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.applyQualitySettings(initialQuality);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color('#e6d6c1');
    this.scene.background = skyColor;
    this.scene.fog = new THREE.Fog('#e6d6c1', 120, 410);

    // Subtle studio environment reflection without washing out matte Bangkok stucco
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.25;
    pmrem.dispose();
    this.disposables.push(envTex);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 650);

    // Balanced golden-hour lighting (warm afternoon sun + cool river sky fill, no harsh spotlight glare)
    const hemi = new THREE.HemisphereLight('#d6e6f7', '#7b5f46', 0.98);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffe4bc', 1.45);
    this.sunLight.position.set(60, 82, 48);
    this.sunLight.castShadow = !this.isSoftwareGl && initialQuality === 'high';
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 75;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const fill = new THREE.DirectionalLight('#bdd2ea', 0.42);
    fill.position.set(-70, 35, -60);
    this.scene.add(fill);

    // Ground & River
    this.waterTexture = createWaterTexture();
    this.waterTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.disposables.push(this.waterTexture);

    this.groundPlane = this.buildGroundAndRiver();
    this.buildRoadsAndPiers();
    this.buildOsmBuildings();
    this.buildLandmarks();
    this.buildTreesAndLamps();
    this.buildStations();

    // Player explorer
    const rig = this.buildPlayerCharacter();
    this.playerGroup = rig.group;
    this.playerBody = rig.body;
    this.playerGroup.position.copy(this.playerPos);
    this.playerGroup.rotation.y = this.playerYaw;
    this.scene.add(this.playerGroup);

    // Subtle walk target ring
    const tGeo = new THREE.RingGeometry(0.45, 0.72, 24);
    tGeo.rotateX(-Math.PI / 2);
    const tMat = new THREE.MeshBasicMaterial({
      color: '#f5d27a',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.targetMarker = new THREE.Mesh(tGeo, tMat);
    this.targetMarker.position.y = 0.09;
    this.targetMarker.visible = false;
    this.scene.add(this.targetMarker);
    this.disposables.push(tGeo, tMat);

    // Autonomous street vehicles & Chao Phraya river boats
    this.roadCumLens = buildCumLens(SONGWAT_MAIN_ROAD_PATH);
    this.boatCumLens = buildCumLens(SONGWAT_BOAT_ROUTE);
    this.buildTraffic();
    this.buildBoats();

    this.updateCamera(1);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.renderer.render(this.scene, this.camera);

    this.bindEvents();
    this.startLoop();
  }

  private buildGroundAndRiver(): THREE.Mesh {
    const gTex = createGroundTexture();
    gTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.disposables.push(gTex);

    const gGeo = new THREE.PlaneGeometry(1100, 1100);
    gGeo.rotateX(-Math.PI / 2);
    const gMat = new THREE.MeshStandardMaterial({
      map: gTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(gGeo, gMat);
    ground.position.y = 0;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.disposables.push(gGeo, gMat);

    // Chao Phraya River polygon slightly above ground or replacing riverbank visually
    const rShape = new THREE.Shape();
    rShape.moveTo(SONGWAT_RIVER_POLY[0][0], -SONGWAT_RIVER_POLY[0][1]);
    for (let i = 1; i < SONGWAT_RIVER_POLY.length; i++) {
      rShape.lineTo(SONGWAT_RIVER_POLY[i][0], -SONGWAT_RIVER_POLY[i][1]);
    }
    rShape.closePath();

    const rGeo = new THREE.ShapeGeometry(rShape);
    rGeo.rotateX(-Math.PI / 2);
    const rPos = rGeo.attributes.position;
    const rUv = rGeo.attributes.uv;
    if (rPos && rUv) {
      for (let i = 0; i < rPos.count; i++) {
        rUv.setXY(i, rPos.getX(i) * 0.008, rPos.getZ(i) * 0.008);
      }
      rUv.needsUpdate = true;
    }

    const rMat = new THREE.MeshStandardMaterial({
      map: this.waterTexture,
      color: '#4f8596',
      roughness: 0.28,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const river = new THREE.Mesh(rGeo, rMat);
    river.position.y = 0.02;
    this.scene.add(river);
    this.disposables.push(rGeo, rMat);

    // Low concrete embankment wall edging the Song Wat bank
    const bankPts: THREE.Vector3[] = [];
    for (let i = 1; i <= 10; i++) {
      bankPts.push(new THREE.Vector3(SONGWAT_RIVER_POLY[i][0], 0.28, SONGWAT_RIVER_POLY[i][1]));
    }
    const bankCurve = new THREE.CatmullRomCurve3(bankPts);
    const bankGeo = new THREE.TubeGeometry(bankCurve, 36, 0.9, 6, false);
    const bankMat = new THREE.MeshStandardMaterial({ color: '#9c9284', roughness: 0.9 });
    const bankMesh = new THREE.Mesh(bankGeo, bankMat);
    this.scene.add(bankMesh);
    this.disposables.push(bankGeo, bankMat);

    return ground;
  }

  private buildRoadsAndPiers() {
    const mainGeos: THREE.BufferGeometry[] = [];
    const alleyGeos: THREE.BufferGeometry[] = [];
    const lineGeos: THREE.BufferGeometry[] = [];

    const addRibbon = (pts: number[], width: number, y: number, target: THREE.BufferGeometry[], dashedCenter = false) => {
      for (let i = 0; i < pts.length - 2; i += 2) {
        const x1 = pts[i], z1 = pts[i + 1];
        const x2 = pts[i + 2], z2 = pts[i + 3];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        const angle = Math.atan2(dx, dz);
        const seg = new THREE.PlaneGeometry(width, len + width * 0.35);
        seg.rotateX(-Math.PI / 2);
        seg.rotateY(angle);
        seg.translate((x1 + x2) / 2, y, (z1 + z2) / 2);
        target.push(seg.toNonIndexed());

        if (dashedCenter && len > 6) {
          const dashCount = Math.floor(len / 8);
          for (let d = 0; d < dashCount; d++) {
            const f = (d + 0.5) / dashCount;
            const dash = new THREE.PlaneGeometry(0.24, 3.2);
            dash.rotateX(-Math.PI / 2);
            dash.rotateY(angle);
            dash.translate(x1 + dx * f, y + 0.015, z1 + dz * f);
            lineGeos.push(dash.toNonIndexed());
          }
        }
      }
    };

    for (const r of SONGWAT_ROADS) {
      if (r.k === 0) addRibbon(r.f, r.w, 0.05, mainGeos, true);
      else if (r.k === 2) addRibbon(r.f, r.w, 0.04, alleyGeos, false);
      else addRibbon(r.f, r.w, 0.035, alleyGeos, false);
    }

    if (mainGeos.length > 0) {
      const mGeo = mergeSimpleGeometries(mainGeos);
      if (mGeo) {
        const mMat = new THREE.MeshStandardMaterial({
          color: '#4e4b48',
          roughness: 0.92,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });
        const mesh = new THREE.Mesh(mGeo, mMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.disposables.push(mGeo, mMat);
      }
      mainGeos.forEach((g) => g.dispose());
    }

    if (alleyGeos.length > 0) {
      const aGeo = mergeSimpleGeometries(alleyGeos);
      if (aGeo) {
        const aMat = new THREE.MeshStandardMaterial({
          color: '#7a7267',
          roughness: 0.93,
          metalness: 0.0,
        });
        const mesh = new THREE.Mesh(aGeo, aMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.disposables.push(aGeo, aMat);
      }
      alleyGeos.forEach((g) => g.dispose());
    }

    if (lineGeos.length > 0) {
      const lGeo = mergeSimpleGeometries(lineGeos);
      if (lGeo) {
        const lMat = new THREE.MeshBasicMaterial({ color: '#e5cf8e' });
        const mesh = new THREE.Mesh(lGeo, lMat);
        this.scene.add(mesh);
        this.disposables.push(lGeo, lMat);
      }
      lineGeos.forEach((g) => g.dispose());
    }

    // Real OSM Pier decks
    const pierGeos: THREE.BufferGeometry[] = [];
    for (const p of SONGWAT_PIERS) {
      const g = buildFlatExtrude(p.f, 0.7);
      if (g) pierGeos.push(g);
    }
    if (pierGeos.length > 0) {
      const pGeo = mergeSimpleGeometries(pierGeos);
      if (pGeo) {
        const pMat = new THREE.MeshStandardMaterial({ color: '#8f6b47', roughness: 0.88 });
        const mesh = new THREE.Mesh(pGeo, pMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.disposables.push(pGeo, pMat);
      }
      pierGeos.forEach((g) => g.dispose());
    }
  }

  private buildOsmBuildings() {
    const paletteDefs = [
      { base: '#ebd9be', shutter: '#4f6d5a', trim: '#f5ece0', roof: '#8b4e38' }, // 0 cream + sage shutter
      { base: '#e4be73', shutter: '#69432a', trim: '#f3e2b7', roof: '#7c4330' }, // 1 ochre yellow
      { base: '#cc8a68', shutter: '#395249', trim: '#e8c4aa', roof: '#6b3828' }, // 2 terracotta brick
      { base: '#c7d3c2', shutter: '#5a3f2d', trim: '#e6eee1', roof: '#5e5850' }, // 3 heritage mint
      { base: '#d9cbb9', shutter: '#4a5562', trim: '#efe7da', roof: '#6f5c4d' }, // 4 warm stone
      { base: '#9e978e', shutter: '#3d3c3a', trim: '#bdb5aa', roof: '#5c5854' }, // 5 warehouse slate
      { base: '#a6332c', shutter: '#d4af53', trim: '#f2ca71', roof: '#96231d' }, // 6 shrine crimson
      { base: '#f0ece1', shutter: '#24664d', trim: '#d4af53', roof: '#215f47' }, // 7 mosque cream/emerald
    ];

    const buckets: THREE.BufferGeometry[][] = paletteDefs.map(() => []);
    const roofBuckets: THREE.BufferGeometry[][] = paletteDefs.map(() => []);

    for (const b of SONGWAT_BUILDINGS) {
      const styleIdx = Math.min(paletteDefs.length - 1, Math.max(0, b.s));
      const wall = buildFlatExtrude(b.f, b.h);
      if (wall) buckets[styleIdx].push(wall);

      // Subtle low roof cap so top-down angles feel rich and layered
      const roof = buildFlatExtrude(b.f, 0.35, 0.15);
      if (roof) {
        roof.translate(0, b.h, 0);
        roofBuckets[styleIdx].push(roof);
      }

      // Record bounding box collider for fast player collision checks
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < b.f.length; i += 2) {
        const x = b.f[i], z = b.f[i + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      this.colliders.push({ minX, maxX, minZ, maxZ, flat: b.f });
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    paletteDefs.forEach((pal, idx) => {
      const list = buckets[idx];
      if (list.length > 0) {
        const merged = mergeSimpleGeometries(list);
        if (merged) {
          const tex = createFacadeTexture(pal.base, pal.shutter, pal.trim);
          tex.anisotropy = maxAniso;
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: idx === 5 ? 0.85 : 0.88,
            metalness: idx === 5 ? 0.08 : 0.02,
          });
          const mesh = new THREE.Mesh(merged, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.scene.add(mesh);
          this.disposables.push(merged, mat, tex);
        }
        list.forEach((g) => g.dispose());
      }

      const rList = roofBuckets[idx];
      if (rList.length > 0) {
        const rMerged = mergeSimpleGeometries(rList);
        if (rMerged) {
          const rMat = new THREE.MeshStandardMaterial({
            color: pal.roof,
            roughness: 0.9,
            metalness: 0.04,
          });
          const rMesh = new THREE.Mesh(rMerged, rMat);
          rMesh.receiveShadow = true;
          this.scene.add(rMesh);
          this.disposables.push(rMerged, rMat);
        }
        rList.forEach((g) => g.dispose());
      }
    });
  }

  private buildLandmarks() {
    for (const lm of SONGWAT_LANDMARKS) {
      const g = new THREE.Group();
      g.position.set(lm.x, 0, lm.z);

      if (lm.kind === 'shrine') {
        // Hanging red lantern arch facing Song Wat Road
        const arch = new THREE.Group();
        arch.position.set(-6, 0, 12);
        arch.rotation.y = Math.PI * 0.16;
        const pillarMat = new THREE.MeshStandardMaterial({ color: '#9c241d', roughness: 0.72 });
        const goldMat = new THREE.MeshStandardMaterial({ color: '#d4af53', roughness: 0.38, metalness: 0.78 });
        const pGeo = new THREE.CylinderGeometry(0.32, 0.38, 6.2, 10);
        const pL = new THREE.Mesh(pGeo, pillarMat);
        pL.position.set(-3.2, 3.1, 0);
        const pR = new THREE.Mesh(pGeo, pillarMat);
        pR.position.set(3.2, 3.1, 0);
        const beamGeo = new THREE.BoxGeometry(8.2, 0.9, 1.1);
        const beam = new THREE.Mesh(beamGeo, pillarMat);
        beam.position.set(0, 6.1, 0);
        const roofGeo = new THREE.ConeGeometry(5.6, 2.2, 4);
        roofGeo.rotateY(Math.PI / 4);
        roofGeo.scale(1.25, 0.55, 0.45);
        const roof = new THREE.Mesh(roofGeo, goldMat);
        roof.position.set(0, 7.2, 0);
        const lanGeo = new THREE.SphereGeometry(0.38, 10, 8);
        const lanMat = new THREE.MeshStandardMaterial({
          color: '#e5392a',
          emissive: '#b82514',
          emissiveIntensity: 0.55,
          roughness: 0.7,
        });
        for (const lx of [-2.0, 0, 2.0]) {
          const lan = new THREE.Mesh(lanGeo, lanMat);
          lan.position.set(lx, 5.2, 0.5);
          arch.add(lan);
        }
        arch.add(pL, pR, beam, roof);
        g.add(arch);
        this.disposables.push(pGeo, beamGeo, roofGeo, lanGeo, pillarMat, goldMat, lanMat);
      } else if (lm.kind === 'mosque') {
        // Iconic emerald dome & minaret finial atop Masjid Luang Kocha Itsahak
        const domeMat = new THREE.MeshStandardMaterial({ color: '#1f6a50', roughness: 0.45, metalness: 0.25 });
        const goldMat = new THREE.MeshStandardMaterial({ color: '#dfbd62', roughness: 0.32, metalness: 0.85 });
        const dGeo = new THREE.SphereGeometry(4.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
        const dome = new THREE.Mesh(dGeo, domeMat);
        dome.position.y = 8.4;
        const spireGeo = new THREE.CylinderGeometry(0.08, 0.28, 2.6, 8);
        const spire = new THREE.Mesh(spireGeo, goldMat);
        spire.position.y = 13.0;
        const baseGeo = new THREE.CylinderGeometry(4.4, 4.6, 1.4, 16);
        const baseMat = new THREE.MeshStandardMaterial({ color: '#ece6d9', roughness: 0.86 });
        const base = new THREE.Mesh(baseGeo, baseMat);
        base.position.y = 8.1;
        g.add(base, dome, spire);
        this.disposables.push(dGeo, spireGeo, baseGeo, domeMat, goldMat, baseMat);
      } else if (lm.kind === 'pier') {
        // Ratchawong Pier canopy & bollards
        const roofGeo = new THREE.BoxGeometry(16, 0.5, 8);
        const roofMat = new THREE.MeshStandardMaterial({ color: '#2b5f7a', roughness: 0.65, metalness: 0.35 });
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.y = 4.6;
        const postGeo = new THREE.CylinderGeometry(0.18, 0.2, 4.6, 8);
        const postMat = new THREE.MeshStandardMaterial({ color: '#e6e0d4', roughness: 0.6, metalness: 0.4 });
        for (const px of [-6.5, 0, 6.5]) {
          for (const pz of [-3, 3]) {
            const p = new THREE.Mesh(postGeo, postMat);
            p.position.set(px, 2.3, pz);
            g.add(p);
          }
        }
        g.add(roof);
        this.disposables.push(roofGeo, postGeo, roofMat, postMat);
      } else if (lm.kind === 'mural') {
        // Twin Elephants Street Art billboard wall facing the roundabout
        const tex = createElephantMuralTexture();
        const wallGeo = new THREE.BoxGeometry(8.5, 6.2, 0.45);
        const wallMat = new THREE.MeshStandardMaterial({ color: '#7a4431', roughness: 0.9 });
        const artGeo = new THREE.PlaneGeometry(8.1, 5.8);
        const artMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86 });
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.y = 3.1;
        const art = new THREE.Mesh(artGeo, artMat);
        art.position.set(0, 3.1, 0.25);
        g.add(wall, art);
        g.rotation.y = -Math.PI * 0.22;
        this.disposables.push(wallGeo, artGeo, wallMat, artMat, tex);
      }

      const sprite = createLabelSprite(
        lm.nameTh,
        lm.nameEn,
        lm.kind === 'shrine' ? '#e5534b' : lm.kind === 'mosque' ? '#34d399' : lm.kind === 'pier' ? '#38bdf8' : '#f5d27a'
      );
      sprite.position.set(0, lm.kind === 'mosque' ? 17.5 : lm.kind === 'shrine' ? 12 : 10, 0);
      g.add(sprite);
      this.disposables.push(sprite.material, sprite.material.map!);
      this.scene.add(g);
    }
  }

  private buildTreesAndLamps() {
    // Place tropical street trees & vintage lamps along Song Wat Road edges (offset from road centerline)
    const treePositions: Array<[number, number, number]> = [];
    const lampPositions: Array<[number, number]> = [];

    for (let i = 0; i < SONGWAT_MAIN_ROAD_PATH.length - 1; i++) {
      const p0 = SONGWAT_MAIN_ROAD_PATH[i];
      const p1 = SONGWAT_MAIN_ROAD_PATH[i + 1];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len < 10) continue;
      const nx = -dz / len, nz = dx / len;
      const midX = (p0[0] + p1[0]) / 2;
      const midZ = (p0[1] + p1[1]) / 2;
      if (Math.abs(midX) > 250 || Math.abs(midZ) > 250) continue;
      const side = i % 2 === 0 ? 1 : -1;
      treePositions.push([midX + nx * side * 6.8, midZ + nz * side * 6.8, 0.85 + ((i * 37) % 35) / 100]);
      lampPositions.push([midX - nx * side * 5.2, midZ - nz * side * 5.2]);
    }

    if (treePositions.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 3.2, 7);
      trunkGeo.translate(0, 1.6, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.94 });
      const crownGeo = new THREE.IcosahedronGeometry(2.2, 1);
      crownGeo.scale(1.15, 0.78, 1.15);
      crownGeo.translate(0, 4.1, 0);
      const crownMat = new THREE.MeshStandardMaterial({ color: '#4d7c4a', roughness: 0.9 });

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
      trunks.castShadow = true;
      crowns.castShadow = true;

      const palette = [new THREE.Color('#477843'), new THREE.Color('#5a8a4b'), new THREE.Color('#3f6e40')];
      treePositions.forEach(([x, z, s], i) => {
        _scale.set(s, s, s);
        _quat.setFromAxisAngle(_up, i * 1.1);
        _mat4.compose(_v1.set(x, 0, z), _quat, _scale);
        trunks.setMatrixAt(i, _mat4);
        crowns.setMatrixAt(i, _mat4);
        crowns.setColorAt(i, palette[i % palette.length]);
      });
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      this.scene.add(trunks, crowns);
      this.disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);
    }

    if (lampPositions.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 4.8, 7);
      poleGeo.translate(0, 2.4, 0);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.5, metalness: 0.72 });
      const globeGeo = new THREE.SphereGeometry(0.28, 10, 8);
      globeGeo.translate(0, 4.95, 0);
      const globeMat = new THREE.MeshStandardMaterial({
        color: '#ffe8b3',
        emissive: '#f5b84c',
        emissiveIntensity: 0.5,
        roughness: 0.4,
      });

      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
      const globes = new THREE.InstancedMesh(globeGeo, globeMat, lampPositions.length);
      lampPositions.forEach(([x, z], i) => {
        _quat.identity();
        _scale.set(1, 1, 1);
        _mat4.compose(_v1.set(x, 0, z), _quat, _scale);
        poles.setMatrixAt(i, _mat4);
        globes.setMatrixAt(i, _mat4);
      });
      poles.computeBoundingSphere();
      globes.computeBoundingSphere();
      this.scene.add(poles, globes);
      this.disposables.push(poleGeo, poleMat, globeGeo, globeMat);
    }
  }

  private buildStations() {
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c3b24', roughness: 0.78 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#c8a24a', roughness: 0.38, metalness: 0.78 });
    const topGeo = new THREE.BoxGeometry(2.6, 0.18, 2.6);
    const legGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.05, 10);
    const footGeo = new THREE.CylinderGeometry(0.75, 0.85, 0.14, 14);
    const stoolGeo = new THREE.CylinderGeometry(0.36, 0.32, 0.58, 12);
    const ringGeo = new THREE.RingGeometry(2.55, 2.95, 36);
    ringGeo.rotateX(-Math.PI / 2);

    this.disposables.push(woodMat, brassMat, topGeo, legGeo, footGeo, stoolGeo, ringGeo);

    for (const st of SONGWAT_STATIONS) {
      const group = new THREE.Group();
      group.position.set(st.x, 0, st.z);

      const foot = new THREE.Mesh(footGeo, brassMat);
      foot.position.y = 0.07;
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.y = 0.6;
      const top = new THREE.Mesh(topGeo, woodMat);
      top.position.y = 1.18;
      top.castShadow = true;
      top.receiveShadow = true;

      const boardTex = createBoardMiniTexture(st.gameId);
      const boardGeo = new THREE.PlaneGeometry(2.1, 2.1);
      boardGeo.rotateX(-Math.PI / 2);
      const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.68 });
      const board = new THREE.Mesh(boardGeo, boardMat);
      board.position.y = 1.28;
      this.disposables.push(boardTex, boardGeo, boardMat);

      const stoolL = new THREE.Mesh(stoolGeo, woodMat);
      stoolL.position.set(-1.95, 0.29, 0);
      stoolL.castShadow = true;
      const stoolR = new THREE.Mesh(stoolGeo, woodMat);
      stoolR.position.set(1.95, 0.29, 0);
      stoolR.castShadow = true;

      // Subtle glowing halo ring around station
      const ringMat = new THREE.MeshBasicMaterial({
        color: st.accentHex,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.09;
      this.disposables.push(ringMat);

      // Station beacon sprite floating above table
      const label = createLabelSprite(st.labelTh, st.subtitleTh, st.accentHex);
      label.position.set(0, 4.1, 0);
      label.scale.set(7.4, 1.85, 1);
      this.disposables.push(label.material, label.material.map!);

      // Invisible generous click target box for easy tapping on mobile
      const hitGeo = new THREE.BoxGeometry(5.5, 4.5, 5.5);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitBox = new THREE.Mesh(hitGeo, hitMat);
      hitBox.position.y = 2.2;
      hitBox.userData = { station: st };
      this.disposables.push(hitGeo, hitMat);
      this.clickableTargets.push(hitBox);

      group.add(foot, leg, top, board, stoolL, stoolR, ring, label, hitBox);
      this.scene.add(group);
      this.stationMeshes.push({ station: st, group, ring });
    }
  }

  private buildPlayerCharacter(): { group: THREE.Group; body: THREE.Group } {
    const group = new THREE.Group();
    const body = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: '#ecc6a4', roughness: 0.78 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#d4af53', roughness: 0.82 });
    const pantMat = new THREE.MeshStandardMaterial({ color: '#27364a', roughness: 0.85 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#221c18', roughness: 0.7 });
    const packMat = new THREE.MeshStandardMaterial({ color: '#8f4c34', roughness: 0.88 });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#f3e5c2', roughness: 0.86 });

    // Legs pivoted at hip height (0.85m)
    const legGeo = new THREE.BoxGeometry(0.24, 0.7, 0.24);
    const shoeGeo = new THREE.BoxGeometry(0.26, 0.14, 0.38);
    this.playerLegL = new THREE.Group();
    this.playerLegL.position.set(-0.18, 0.82, 0);
    const legLM = new THREE.Mesh(legGeo, pantMat);
    legLM.position.y = -0.35;
    legLM.castShadow = true;
    const shoeLM = new THREE.Mesh(shoeGeo, shoeMat);
    shoeLM.position.set(0, -0.74, 0.06);
    this.playerLegL.add(legLM, shoeLM);

    this.playerLegR = new THREE.Group();
    this.playerLegR.position.set(0.18, 0.82, 0);
    const legRM = new THREE.Mesh(legGeo, pantMat);
    legRM.position.y = -0.35;
    legRM.castShadow = true;
    const shoeRM = new THREE.Mesh(shoeGeo, shoeMat);
    shoeRM.position.set(0, -0.74, 0.06);
    this.playerLegR.add(legRM, shoeRM);

    // Torso & backpack
    const torsoGeo = new THREE.BoxGeometry(0.68, 0.78, 0.42);
    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    torso.position.y = 1.24;
    torso.castShadow = true;

    const packGeo = new THREE.BoxGeometry(0.48, 0.52, 0.24);
    const pack = new THREE.Mesh(packGeo, packMat);
    pack.position.set(0, 1.28, -0.3);
    pack.castShadow = true;

    // Arms pivoted at shoulders
    const armGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
    this.playerArmL = new THREE.Group();
    this.playerArmL.position.set(-0.46, 1.54, 0);
    const armLM = new THREE.Mesh(armGeo, shirtMat);
    armLM.position.y = -0.26;
    armLM.castShadow = true;
    this.playerArmL.add(armLM);

    this.playerArmR = new THREE.Group();
    this.playerArmR.position.set(0.46, 1.54, 0);
    const armRM = new THREE.Mesh(armGeo, shirtMat);
    armRM.position.y = -0.26;
    armRM.castShadow = true;
    this.playerArmR.add(armRM);

    // Head & Bangkok straw hat
    const headGeo = new THREE.SphereGeometry(0.29, 14, 12);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.92;
    head.castShadow = true;

    const brimGeo = new THREE.CylinderGeometry(0.48, 0.52, 0.07, 16);
    const brim = new THREE.Mesh(brimGeo, hatMat);
    brim.position.y = 2.13;
    const crownGeo = new THREE.CylinderGeometry(0.26, 0.3, 0.2, 16);
    const crown = new THREE.Mesh(crownGeo, hatMat);
    crown.position.y = 2.24;

    body.add(this.playerLegL, this.playerLegR, torso, pack, this.playerArmL, this.playerArmR, head, brim, crown);

    // Soft contact shadow disc
    const shGeo = new THREE.CircleGeometry(0.68, 18);
    shGeo.rotateX(-Math.PI / 2);
    const shMat = new THREE.MeshBasicMaterial({
      color: '#1b1610',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shGeo, shMat);
    shadowDisc.position.y = 0.06;

    group.add(body, shadowDisc);
    this.disposables.push(
      skinMat, shirtMat, pantMat, shoeMat, packMat, hatMat,
      legGeo, shoeGeo, torsoGeo, packGeo, armGeo, headGeo, brimGeo, crownGeo, shGeo, shMat
    );
    return { group, body };
  }

  private buildVehicleMesh(kind: 'tuktuk' | 'taxi' | 'van'): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const g = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.9 });
    this.disposables.push(wheelGeo, wheelMat);

    const glassMat = new THREE.MeshStandardMaterial({ color: '#273a48', roughness: 0.22, metalness: 0.3 });
    this.disposables.push(glassMat);

    if (kind === 'tuktuk') {
      const bodyMat = new THREE.MeshStandardMaterial({ color: '#1f53a4', roughness: 0.45, metalness: 0.25 });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#f1c232', roughness: 0.45 });
      const roofMat = new THREE.MeshStandardMaterial({ color: '#21262c', roughness: 0.85 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.72, 2.3), bodyMat);
      base.position.y = 0.65;
      base.castShadow = true;
      const front = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.48, 0.65), trimMat);
      front.position.set(0, 0.85, 0.95);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 2.1), roofMat);
      roof.position.set(0, 1.88, -0.08);
      roof.castShadow = true;
      const ws = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.75, 0.08), glassMat);
      ws.position.set(0, 1.42, 0.88);
      g.add(base, front, roof, ws);
      for (const [wx, wz] of [[0, 0.95], [-0.72, -0.72], [0.72, -0.72]]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.32, wz);
        wheels.push(w);
        g.add(w);
      }
      this.disposables.push(bodyMat, trimMat, roofMat);
    } else if (kind === 'taxi') {
      const bodyMat = new THREE.MeshStandardMaterial({ color: '#e85a98', roughness: 0.38, metalness: 0.2 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 3.85), bodyMat);
      base.position.y = 0.66;
      base.castShadow = true;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.62, 2.05), bodyMat);
      cabin.position.set(0, 1.28, -0.15);
      cabin.castShadow = true;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.46, 1.72), glassMat);
      glass.position.set(0, 1.28, -0.15);
      const signMat = new THREE.MeshStandardMaterial({ color: '#ffdf6b', emissive: '#e5aa2a', emissiveIntensity: 0.4 });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.2), signMat);
      sign.position.set(0, 1.7, -0.05);
      g.add(base, cabin, glass, sign);
      for (const [wx, wz] of [[-0.86, 1.25], [0.86, 1.25], [-0.86, -1.2], [0.86, -1.2]]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.32, wz);
        wheels.push(w);
        g.add(w);
      }
      this.disposables.push(bodyMat, signMat);
    } else {
      const bodyMat = new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.48 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: '#d4af53', roughness: 0.5 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.48, 4.15), bodyMat);
      base.position.y = 1.05;
      base.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.22, 4.16), stripeMat);
      stripe.position.y = 0.85;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.12), glassMat);
      glass.position.set(0, 1.4, 2.04);
      g.add(base, stripe, glass);
      for (const [wx, wz] of [[-0.94, 1.35], [0.94, 1.35], [-0.94, -1.25], [0.94, -1.25]]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.32, wz);
        wheels.push(w);
        g.add(w);
      }
      this.disposables.push(bodyMat, stripeMat);
    }
    return { group: g, wheels };
  }

  private buildTraffic() {
    const total = this.roadCumLens[this.roadCumLens.length - 1] || 100;
    const specs: Array<{ kind: 'tuktuk' | 'taxi' | 'van'; frac: number; dir: 1 | -1; speed: number }> = [
      { kind: 'tuktuk', frac: 0.18, dir: 1, speed: 6.2 },
      { kind: 'taxi', frac: 0.42, dir: 1, speed: 7.4 },
      { kind: 'van', frac: 0.72, dir: 1, speed: 6.0 },
      { kind: 'tuktuk', frac: 0.3, dir: -1, speed: 5.8 },
      { kind: 'taxi', frac: 0.62, dir: -1, speed: 7.2 },
      { kind: 'taxi', frac: 0.88, dir: -1, speed: 6.8 },
    ];
    for (const sp of specs) {
      const built = this.buildVehicleMesh(sp.kind);
      this.scene.add(built.group);
      this.trafficActors.push({
        group: built.group,
        wheelMeshes: built.wheels,
        t: total * sp.frac,
        speed: sp.speed,
        baseSpeed: sp.speed,
        dir: sp.dir,
        laneOffset: sp.dir === 1 ? 2.1 : -2.1,
      });
    }
  }

  private buildBoats() {
    const total = this.boatCumLens[this.boatCumLens.length - 1] || 200;
    const configs: Array<{ color: string; flag: string; len: number; frac: number; dir: 1 | -1; lane: number; speed: number }> = [
      { color: '#f2ece1', flag: '#f26a21', len: 22, frac: 0.28, dir: 1, lane: -18, speed: 7.5 },
      { color: '#7a4b2a', flag: '#f5c542', len: 14, frac: 0.72, dir: -1, lane: 18, speed: 5.8 },
    ];
    for (const c of configs) {
      const g = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.72 });
      const cabinMat = new THREE.MeshStandardMaterial({ color: '#e6e0d4', roughness: 0.68 });
      const flagMat = new THREE.MeshStandardMaterial({ color: c.flag, roughness: 0.6 });
      const hull = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.3, c.len), hullMat);
      hull.position.y = 0.6;
      const bow = new THREE.Mesh(new THREE.ConeGeometry(2.6, 4.5, 4), hullMat);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.scale.set(1.05, 1, 0.35);
      bow.position.set(0, 0.65, c.len / 2 + 2.1);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.25, c.len * 0.72), cabinMat);
      roof.position.set(0, 2.35, -0.5);
      const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), cabinMat);
      flagPole.position.set(0, 3.2, -c.len * 0.34);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 1.4), flagMat);
      flag.position.set(0, 3.9, -c.len * 0.34 - 0.7);
      g.add(hull, bow, roof, flagPole, flag);
      this.scene.add(g);
      this.disposables.push(hullMat, cabinMat, flagMat);
      this.boatActors.push({
        group: g,
        t: total * c.frac,
        speed: c.speed,
        dir: c.dir,
        laneOffset: c.lane,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public setQuality(q: SongWatQuality) {
    this.quality = q;
    this.applyQualitySettings(q);
    this.sunLight.castShadow = !this.isSoftwareGl && q === 'high';
  }

  private applyQualitySettings(q: SongWatQuality) {
    const cap = this.isSoftwareGl ? 1 : q === 'low' ? 1.15 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(cap);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && q === 'high';
  }

  public setVirtualInput(dx: number, dz: number) {
    this.virtualInput.set(dx, dz);
  }

  public warpTo(x: number, z: number) {
    this.walkTarget = null;
    this.targetMarker.visible = false;
    this.playerPos.set(x, 0, z);
    this.playerGroup.position.copy(this.playerPos);
    this.camLookAt.set(x, 1.5, z);
    this.updateCamera(1);
    this.checkNearbyStation();
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
  }

  private canMoveTo(nx: number, nz: number): boolean {
    if (Math.abs(nx) > 255 || Math.abs(nz) > 255) return false;
    // Prevent walking into the Chao Phraya River channel
    if (pointInPoly(nx, nz, flattenPairs(SONGWAT_RIVER_POLY))) return false;
    // Check building footprints (AABB fast reject then exact point-in-polygon)
    for (const c of this.colliders) {
      if (nx < c.minX - 0.6 || nx > c.maxX + 0.6 || nz < c.minZ - 0.6 || nz > c.maxZ + 0.6) continue;
      if (pointInPoly(nx, nz, c.flat)) return false;
    }
    return true;
  }

  private checkNearbyStation() {
    let best: SongWatStation | null = null;
    let bestD = 5.4;
    for (const st of SONGWAT_STATIONS) {
      const d = Math.hypot(this.playerPos.x - st.x, this.playerPos.z - st.z);
      if (d < bestD) {
        bestD = d;
        best = st;
      }
    }
    const nextId = best ? best.id : null;
    if (nextId !== this.nearbyStationId) {
      this.nearbyStationId = nextId;
      this.callbacks.onNearbyStationChange?.(best);
    }
  }

  private updateCamera(alpha: number) {
    _v1.set(this.playerPos.x, 1.8, this.playerPos.z);
    this.camLookAt.lerp(_v1, alpha);
    const hDist = Math.cos(this.camPitch) * this.camDist;
    const vDist = Math.sin(this.camPitch) * this.camDist;
    _v2.set(
      this.camLookAt.x + Math.sin(this.camYaw) * hDist,
      Math.max(2.5, this.camLookAt.y + vDist),
      this.camLookAt.z + Math.cos(this.camYaw) * hDist
    );
    this.camera.position.lerp(_v2, alpha);
    this.camera.lookAt(this.camLookAt);

    // Keep shadow frustum centered around player for crisp nearby shadows
    this.sunLight.position.set(this.playerPos.x + 55, 82, this.playerPos.z + 45);
    this.sunLight.target.position.copy(this.playerPos);
  }

  private stepSimulation(dt: number, elapsed: number) {
    // 1. Movement input (keyboard + virtual pad + click-to-walk)
    let moveX = 0;
    let moveZ = 0;
    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    let keyF = 0;
    let keyR = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) keyF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) keyF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) keyR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) keyR -= 1;

    if (Math.abs(this.virtualInput.x) > 0.08 || Math.abs(this.virtualInput.y) > 0.08) {
      keyR += this.virtualInput.x;
      keyF -= this.virtualInput.y;
    }

    if (keyF !== 0 || keyR !== 0) {
      this.walkTarget = null;
      this.targetMarker.visible = false;
      moveX = forwardX * keyF + rightX * keyR;
      moveZ = forwardZ * keyF + rightZ * keyR;
    } else if (this.walkTarget) {
      const dx = this.walkTarget.x - this.playerPos.x;
      const dz = this.walkTarget.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6) {
        this.walkTarget = null;
        this.targetMarker.visible = false;
      } else {
        moveX = dx / dist;
        moveZ = dz / dist;
      }
    }

    const moveLen = Math.hypot(moveX, moveZ);
    const speed = 10.5;
    let actualSpeed = 0;

    if (moveLen > 0.01) {
      const nx = moveX / moveLen;
      const nz = moveZ / moveLen;
      const stepX = this.playerPos.x + nx * speed * dt;
      const stepZ = this.playerPos.z + nz * speed * dt;

      if (this.canMoveTo(stepX, stepZ)) {
        this.playerPos.x = stepX;
        this.playerPos.z = stepZ;
        actualSpeed = speed;
      } else if (this.canMoveTo(stepX, this.playerPos.z)) {
        this.playerPos.x = stepX;
        actualSpeed = speed * 0.65;
      } else if (this.canMoveTo(this.playerPos.x, stepZ)) {
        this.playerPos.z = stepZ;
        actualSpeed = speed * 0.65;
      }

      const desiredYaw = Math.atan2(nx, nz);
      let diff = desiredYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 11);
      this.playerGroup.rotation.y = this.playerYaw;
    }

    this.playerGroup.position.copy(this.playerPos);

    // 2. Procedural footstep walk cycle (grounded stride + torso sway, never hopping)
    if (actualSpeed > 0.5) {
      this.walkPhase += dt * (actualSpeed * 1.15);
      const swing = Math.sin(this.walkPhase) * 0.58;
      this.playerLegL.rotation.x = swing;
      this.playerLegR.rotation.x = -swing;
      this.playerArmL.rotation.x = -swing * 0.72;
      this.playerArmR.rotation.x = swing * 0.72;
      this.playerBody.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.07;

      this.stepAccum += dt;
      if (this.stepAccum > 0.34) {
        this.stepAccum = 0;
        this.callbacks.onStepSound?.();
      }
    } else {
      const k = Math.min(1, dt * 10);
      this.playerLegL.rotation.x = THREE.MathUtils.lerp(this.playerLegL.rotation.x, 0, k);
      this.playerLegR.rotation.x = THREE.MathUtils.lerp(this.playerLegR.rotation.x, 0, k);
      this.playerArmL.rotation.x = THREE.MathUtils.lerp(this.playerArmL.rotation.x, 0, k);
      this.playerArmR.rotation.x = THREE.MathUtils.lerp(this.playerArmR.rotation.x, 0, k);
      this.playerBody.position.y = THREE.MathUtils.lerp(this.playerBody.position.y, Math.sin(elapsed * 2.2) * 0.025, k);
    }

    // 3. Subtle river shimmer
    this.waterTexture.offset.x += dt * 0.022;
    this.waterTexture.offset.y += dt * 0.011;

    // 4. Gently pulse station halos
    for (let i = 0; i < this.stationMeshes.length; i++) {
      const s = this.stationMeshes[i];
      const sc = 1 + Math.sin(elapsed * 2.4 + i) * 0.045;
      s.ring.scale.set(sc, sc, sc);
    }

    // 5. Autonomous vehicles along Song Wat Road (yield gently to player & lead vehicle)
    const roadTotal = this.roadCumLens[this.roadCumLens.length - 1] || 100;
    for (let i = 0; i < this.trafficActors.length; i++) {
      const a = this.trafficActors[i];
      let targetSpeed = a.baseSpeed;
      // Polite braking near player
      const distPlayer = Math.hypot(a.group.position.x - this.playerPos.x, a.group.position.z - this.playerPos.z);
      if (distPlayer < 6.5) targetSpeed = 0;
      else if (distPlayer < 12) targetSpeed = a.baseSpeed * 0.4;

      // Keep safe headway behind same-direction vehicle
      for (let j = 0; j < this.trafficActors.length; j++) {
        if (i === j || this.trafficActors[j].dir !== a.dir) continue;
        const delta = (this.trafficActors[j].t - a.t) * a.dir;
        if (delta > 0 && delta < 11) {
          targetSpeed = Math.min(targetSpeed, 1.5);
        }
      }

      a.speed = THREE.MathUtils.lerp(a.speed, targetSpeed, Math.min(1, dt * 4));
      a.t += a.dir * a.speed * dt;
      if (a.t > roadTotal - 8) a.t = 8;
      if (a.t < 8) a.t = roadTotal - 8;

      samplePolyline(SONGWAT_MAIN_ROAD_PATH, this.roadCumLens, a.t, _v1, _v2);
      const nx = -_v2.z;
      const nz = _v2.x;
      a.group.position.set(_v1.x + nx * a.laneOffset, 0.05, _v1.z + nz * a.laneOffset);
      a.group.rotation.y = Math.atan2(_v2.x * a.dir, _v2.z * a.dir);
      for (const w of a.wheelMeshes) w.rotation.x += a.speed * dt * 1.4;
    }

    // 6. Chao Phraya river boats
    const boatTotal = this.boatCumLens[this.boatCumLens.length - 1] || 200;
    for (const b of this.boatActors) {
      b.t += b.dir * b.speed * dt;
      if (b.t > boatTotal) b.t = 0;
      if (b.t < 0) b.t = boatTotal;
      samplePolyline(SONGWAT_BOAT_ROUTE, this.boatCumLens, b.t, _v1, _v2);
      const nx = -_v2.z;
      const nz = _v2.x;
      b.group.position.set(_v1.x + nx * b.laneOffset, 0.04 + Math.sin(elapsed * 1.8 + b.phase) * 0.14, _v1.z + nz * b.laneOffset);
      b.group.rotation.y = Math.atan2(_v2.x * b.dir, _v2.z * b.dir);
      b.group.rotation.z = Math.sin(elapsed * 1.4 + b.phase) * 0.03;
    }

    this.checkNearbyStation();
    this.updateCamera(1 - Math.exp(-7 * dt));
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;
      if (!this.paused && !this.contextLost && !document.hidden) {
        this.stepSimulation(dt, elapsed);
        this.renderer.render(this.scene, this.camera);
      }
      if (this.isSoftwareGl) {
        const gl = this.renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (this.disposed) {
              gl.deleteSync(sync);
              return;
            }
            const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              this.frameId = window.setTimeout(poll, 5);
            } else {
              gl.deleteSync(sync);
              this.frameId = window.setTimeout(tick, 80);
            }
          };
          this.frameId = window.setTimeout(poll, 5);
          return;
        }
        this.frameId = window.setTimeout(tick, 80);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  private handleResize = () => {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keys.add(e.code);
    if ((e.code === 'KeyE' || e.code === 'Enter') && this.nearbyStationId) {
      const found = SONGWAT_STATIONS.find((s) => s.id === this.nearbyStationId);
      if (found) this.callbacks.onStationClick?.(found);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.activePointerId = e.pointerId;
    this.dragging = true;
    this.dragMoved = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.dragging || this.activePointerId !== e.pointerId) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    if (Math.abs(dx) + Math.abs(dy) > 4) this.dragMoved = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0065;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0055, 0.24, 1.25);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (this.activePointerId !== e.pointerId) return;
    this.dragging = false;
    this.activePointerId = null;

    if (!this.dragMoved) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      // First check if user clicked a game station beacon/table
      const stationHits = this.raycaster.intersectObjects(this.clickableTargets, false);
      if (stationHits.length > 0) {
        const st = stationHits[0].object.userData.station as SongWatStation | undefined;
        if (st) {
          this.callbacks.onStationClick?.(st);
          return;
        }
      }

      // Otherwise click-to-walk on the ground
      const groundHits = this.raycaster.intersectObject(this.groundPlane, false);
      if (groundHits.length > 0) {
        const pt = groundHits[0].point;
        if (this.canMoveTo(pt.x, pt.z)) {
          this.walkTarget = pt.clone();
          this.targetMarker.position.set(pt.x, 0.09, pt.z);
          this.targetMarker.visible = true;
        }
      }
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.022, 13, 62);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.callbacks.onWebGLContextLost?.();
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.callbacks.onWebGLContextRestored?.();
  };

  private bindEvents() {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.disposables.forEach((d) => {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    });
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}

function flattenPairs(pairs: Array<[number, number]>): number[] {
  const out: number[] = [];
  for (const p of pairs) out.push(p[0], p[1]);
  return out;
}
