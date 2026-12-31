import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowUpCircle,
  Coins,
  Crosshair,
  Flame,
  Heart,
  Home,
  Lock,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import type { MiniGameFinishPayload } from './MiniGameCanvas3D.tsx';

interface TowerDefense3DProps {
  bestScore?: number;
  muted: boolean;
  onToggleMute: () => void;
  onFinish: (payload: MiniGameFinishPayload) => void;
  onBackToMenu: () => void;
}

type HeroType = 'archer' | 'mage' | 'cannon' | 'paladin';
type EnemyType = 'runner' | 'footman' | 'brute' | 'wisp' | 'boss';

interface HeroConfig {
  id: HeroType;
  nameTh: string;
  roleTh: string;
  cost: number;
  range: number;
  damage: number;
  fireRate: number; // shots per sec
  splashRadius: number;
  slowFactor: number; // 0..1 multiplier when hit
  slowDuration: number;
  chainCount: number;
  colorHex: string;
  colorNum: number;
  shortcut: string;
}

const HERO_ORDER: HeroType[] = ['archer', 'mage', 'cannon', 'paladin'];

const HERO_CONFIGS: Record<HeroType, HeroConfig> = {
  archer: {
    id: 'archer',
    nameTh: 'พลธนูเงา',
    roleTh: 'ยิงไว · เป้าเดี่ยว',
    cost: 50,
    range: 4.3,
    damage: 22,
    fireRate: 1.9,
    splashRadius: 0,
    slowFactor: 1,
    slowDuration: 0,
    chainCount: 0,
    colorHex: '#34d399',
    colorNum: 0x34d399,
    shortcut: '1',
  },
  mage: {
    id: 'mage',
    nameTh: 'จอมเวทน้ำแข็ง',
    roleTh: 'สโลว์ 40% · กลุ่ม',
    cost: 75,
    range: 3.9,
    damage: 24,
    fireRate: 1.15,
    splashRadius: 1.4,
    slowFactor: 0.6,
    slowDuration: 2.0,
    chainCount: 0,
    colorHex: '#a855f7',
    colorNum: 0xa855f7,
    shortcut: '2',
  },
  cannon: {
    id: 'cannon',
    nameTh: 'ปืนใหญ่เวท',
    roleTh: 'ระเบิดแรง · วงกว้าง',
    cost: 100,
    range: 4.7,
    damage: 54,
    fireRate: 0.72,
    splashRadius: 1.95,
    slowFactor: 1,
    slowDuration: 0,
    chainCount: 0,
    colorHex: '#f59e0b',
    colorNum: 0xf59e0b,
    shortcut: '3',
  },
  paladin: {
    id: 'paladin',
    nameTh: 'อัศวินแสง',
    roleTh: 'สายฟ้าชิ่ง + เร่งเพื่อน',
    cost: 90,
    range: 3.6,
    damage: 30,
    fireRate: 1.1,
    splashRadius: 0,
    slowFactor: 1,
    slowDuration: 0,
    chainCount: 2,
    colorHex: '#38bdf8',
    colorNum: 0x38bdf8,
    shortcut: '4',
  },
};

const PALADIN_AURA_RADIUS = 3.35;
const ULTIMATE_COOLDOWN = 18;
const ULTIMATE_RADIUS = 2.65;
const TOTAL_WAVES = 8;
const STARTING_GOLD = 190;
const STARTING_LIVES = 20;
const PLATFORM_TOP_Y = 0.28;
const ROAD_Y = 0.04;

// Winding S-curve path from Abyssal Spawn Portal to Royal Crystal Gate
const WAYPOINTS: [number, number][] = [
  [-7.2, -3.4],
  [-3.2, -3.4],
  [-3.2, 2.2],
  [0.8, 2.2],
  [0.8, -2.6],
  [4.4, -2.6],
  [4.4, 2.0],
  [7.2, 2.0],
];

// 12 elevated flanking deployment platforms with >= 1.7 unit clearance from lane centerlines
const PLATFORM_COORDS: [number, number][] = [
  [-5.2, -1.6],
  [-5.2, -5.1],
  [-5.0, 1.2],
  [-1.2, -1.4],
  [-1.2, 0.4],
  [-1.2, 4.0],
  [-1.1, -4.4],
  [2.6, -0.8],
  [2.6, 1.6],
  [2.6, -4.4],
  [6.2, -0.1],
  [6.2, 3.8],
];

interface WaveSpawnGroup {
  type: EnemyType;
  count: number;
  interval: number;
  hpScale: number;
}

const WAVE_DEFS: WaveSpawnGroup[][] = [
  // Wave 1: Gentle warm-up
  [{ type: 'runner', count: 8, interval: 0.9, hpScale: 1.0 }],
  // Wave 2: Runners + Footmen
  [
    { type: 'runner', count: 6, interval: 0.72, hpScale: 1.15 },
    { type: 'footman', count: 5, interval: 1.05, hpScale: 1.0 },
  ],
  // Wave 3: Footmen + Swift Wisps
  [
    { type: 'footman', count: 7, interval: 0.9, hpScale: 1.2 },
    { type: 'wisp', count: 6, interval: 0.65, hpScale: 1.0 },
  ],
  // Wave 4: Mid-Boss Wave!
  [
    { type: 'footman', count: 6, interval: 0.85, hpScale: 1.35 },
    { type: 'brute', count: 3, interval: 1.35, hpScale: 1.0 },
    { type: 'boss', count: 1, interval: 2.0, hpScale: 0.9 },
  ],
  // Wave 5: Fast swarm
  [
    { type: 'wisp', count: 10, interval: 0.55, hpScale: 1.35 },
    { type: 'runner', count: 10, interval: 0.5, hpScale: 1.65 },
  ],
  // Wave 6: Armored march
  [
    { type: 'brute', count: 6, interval: 1.2, hpScale: 1.35 },
    { type: 'footman', count: 9, interval: 0.7, hpScale: 1.6 },
  ],
  // Wave 7: Combined assault
  [
    { type: 'wisp', count: 8, interval: 0.55, hpScale: 1.65 },
    { type: 'brute', count: 6, interval: 1.05, hpScale: 1.6 },
    { type: 'runner', count: 10, interval: 0.45, hpScale: 2.0 },
  ],
  // Wave 8: Dread Lord Finale!
  [
    { type: 'brute', count: 6, interval: 1.0, hpScale: 1.85 },
    { type: 'wisp', count: 8, interval: 0.5, hpScale: 1.85 },
    { type: 'boss', count: 2, interval: 3.4, hpScale: 1.35 },
  ],
];

interface EnemySpec {
  hp: number;
  speed: number;
  gold: number;
  score: number;
  lifeCost: number;
  height: number;
  hpBarWidth: number;
}

const ENEMY_SPECS: Record<EnemyType, EnemySpec> = {
  runner: { hp: 58, speed: 2.35, gold: 10, score: 20, lifeCost: 1, height: 0.95, hpBarWidth: 0.72 },
  footman: { hp: 135, speed: 1.55, gold: 14, score: 35, lifeCost: 1, height: 1.25, hpBarWidth: 0.85 },
  brute: { hp: 320, speed: 1.08, gold: 24, score: 65, lifeCost: 2, height: 1.65, hpBarWidth: 1.15 },
  wisp: { hp: 92, speed: 3.0, gold: 15, score: 40, lifeCost: 1, height: 1.1, hpBarWidth: 0.75 },
  boss: { hp: 980, speed: 0.92, gold: 120, score: 300, lifeCost: 5, height: 2.55, hpBarWidth: 1.9 },
};

interface SelectedHeroSnapshot {
  platformIndex: number;
  type: HeroType;
  level: number;
  damage: number;
  range: number;
  fireRate: number;
  upgradeCost: number | null;
  sellRefund: number;
  hasted: boolean;
}

function getHeroUpgradeCost(type: HeroType, level: number): number | null {
  const base = HERO_CONFIGS[type].cost;
  if (level === 1) return Math.round(base * 0.8);
  if (level === 2) return Math.round(base * 1.35);
  return null;
}

function getHeroStats(type: HeroType, level: number) {
  const cfg = HERO_CONFIGS[type];
  const dmgMult = level === 1 ? 1 : level === 2 ? 1.55 : 2.25;
  const rangeMult = level === 1 ? 1 : level === 2 ? 1.12 : 1.24;
  const rateMult = level === 1 ? 1 : level === 2 ? 1.18 : 1.38;
  return {
    damage: Math.round(cfg.damage * dmgMult),
    range: Number((cfg.range * rangeMult).toFixed(2)),
    fireRate: Number((cfg.fireRate * rateMult).toFixed(2)),
  };
}

// Compute cumulative distances along the waypoint polyline
const SEG_LENGTHS: number[] = [];
let TOTAL_PATH_LENGTH = 0;
for (let i = 0; i < WAYPOINTS.length - 1; i++) {
  const dx = WAYPOINTS[i + 1][0] - WAYPOINTS[i][0];
  const dz = WAYPOINTS[i + 1][1] - WAYPOINTS[i][1];
  const len = Math.hypot(dx, dz);
  SEG_LENGTHS.push(len);
  TOTAL_PATH_LENGTH += len;
}

function samplePath(dist: number): { x: number; z: number; yaw: number } {
  const clamped = Math.max(0, Math.min(dist, TOTAL_PATH_LENGTH));
  let acc = 0;
  for (let i = 0; i < SEG_LENGTHS.length; i++) {
    const seg = SEG_LENGTHS[i];
    if (acc + seg >= clamped || i === SEG_LENGTHS.length - 1) {
      const t = seg > 0 ? Math.min(1, (clamped - acc) / seg) : 0;
      const [x0, z0] = WAYPOINTS[i];
      const [x1, z1] = WAYPOINTS[i + 1];
      return {
        x: x0 + (x1 - x0) * t,
        z: z0 + (z1 - z0) * t,
        yaw: Math.atan2(x1 - x0, z1 - z0),
      };
    }
    acc += seg;
  }
  const last = WAYPOINTS[WAYPOINTS.length - 1];
  return { x: last[0], z: last[1], yaw: 0 };
}

// Procedural Canvas Textures
function createCourtyardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252333';
  ctx.fillRect(0, 0, 512, 512);

  // Flagstone grid with subtle color variance
  const tile = 64;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const jitter = ((x * 37 + y * 19) % 16) - 8;
      const r = 39 + jitter;
      const g = 37 + jitter;
      const b = 52 + jitter;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
      ctx.strokeStyle = 'rgba(15, 13, 24, 0.55)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
    }
  }
  // Subtle mossy grit speckles
  for (let i = 0; i < 600; i++) {
    const px = (i * 97) % 512;
    const py = (i * 193) % 512;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(65, 95, 78, 0.12)' : 'rgba(200, 195, 220, 0.04)';
    ctx.fillRect(px, py, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 3.5);
  return tex;
}

function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3b3340';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 24;
    for (let c = -1; c < 6; c++) {
      const shade = 68 + ((r * 23 + c * 17) % 24);
      ctx.fillStyle = `rgb(${shade + 8}, ${shade}, ${shade + 4})`;
      ctx.fillRect(c * 48 + offset + 2, r * rowH + 2, 44, rowH - 4);
    }
  }
  // Faint worn golden edge dust
  ctx.fillStyle = 'rgba(212, 175, 83, 0.12)';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 244, 256, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createPlatformTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3c394d';
  ctx.fillRect(0, 0, 256, 256);

  // Inner carved border
  ctx.strokeStyle = '#d4af53';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 228, 228);

  ctx.strokeStyle = 'rgba(212, 175, 83, 0.38)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 72, 0, Math.PI * 2);
  ctx.stroke();

  // Four corner diamond rivets
  ctx.fillStyle = '#f0cc70';
  for (const [cx, cy] of [
    [32, 32],
    [224, 32],
    [32, 224],
    [224, 224],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle cross rune at center
  ctx.strokeStyle = 'rgba(180, 195, 235, 0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 72);
  ctx.lineTo(128, 184);
  ctx.moveTo(72, 128);
  ctx.lineTo(184, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Composite 3D Hero Mesh Builders (bottom pivot at y = 0)
function buildHeroMesh(type: HeroType): {
  group: THREE.Group;
  turret: THREE.Group;
  orbitObj?: THREE.Object3D;
  rankRing1: THREE.Mesh;
  rankRing2: THREE.Mesh;
  hasteRing: THREE.Mesh;
} {
  const group = new THREE.Group();
  const cfg = HERO_CONFIGS[type];

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x383448,
    roughness: 0.55,
    metalness: 0.35,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4af53,
    roughness: 0.32,
    metalness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.colorNum,
    emissive: cfg.colorNum,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.4,
  });

  // Shared carved pedestal base
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.18, 8), baseMat);
  plinth.position.y = 0.09;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.035, 8, 16), brassMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.18;
  group.add(trim);

  // Rank upgrade rings (hidden at Lv.1)
  const rankRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.032, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
      metalness: 0.9,
      roughness: 0.2,
    })
  );
  rankRing1.rotation.x = Math.PI / 2;
  rankRing1.position.y = 0.06;
  rankRing1.visible = false;
  group.add(rankRing1);

  const rankRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.025, 8, 20),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.1,
      metalness: 0.9,
      roughness: 0.15,
    })
  );
  rankRing2.rotation.x = Math.PI / 2;
  rankRing2.position.y = 1.55;
  rankRing2.visible = false;
  group.add(rankRing2);

  // Haste aura ring (shown when Paladin aura applies or on Paladin itself)
  const hasteRing = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.64, 24),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  hasteRing.rotation.x = -Math.PI / 2;
  hasteRing.position.y = 0.03;
  hasteRing.visible = type === 'paladin';
  group.add(hasteRing);

  const turret = new THREE.Group();
  turret.position.y = 0.18;
  group.add(turret);

  let orbitObj: THREE.Object3D | undefined;

  if (type === 'archer') {
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x1e5c45,
      roughness: 0.7,
      metalness: 0.1,
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1cfa8, roughness: 0.65 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 0.72, 10), cloakMat);
    body.position.y = 0.36;
    body.castShadow = true;
    turret.add(body);

    const cape = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 8), cloakMat);
    cape.position.set(0, 0.38, -0.14);
    cape.rotation.x = 0.25;
    turret.add(cape);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skinMat);
    head.position.y = 0.82;
    head.castShadow = true;
    turret.add(head);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.34, 8), cloakMat);
    hood.position.set(0, 0.96, -0.02);
    hood.rotation.x = -0.15;
    turret.add(hood);

    // Golden bow facing +Z
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 8, 16, Math.PI * 1.1), brassMat);
    bow.position.set(0.18, 0.62, 0.24);
    bow.rotation.y = Math.PI / 2;
    bow.rotation.z = -Math.PI * 0.55;
    turret.add(bow);

    const arrowGlow = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 6), accentMat);
    arrowGlow.rotation.x = Math.PI / 2;
    arrowGlow.position.set(0.18, 0.62, 0.42);
    turret.add(arrowGlow);
  } else if (type === 'mage') {
    const robeMat = new THREE.MeshStandardMaterial({
      color: 0x3b1f63,
      roughness: 0.62,
      metalness: 0.18,
    });

    const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.34, 0.82, 10), robeMat);
    robe.position.y = 0.41;
    robe.castShadow = true;
    turret.add(robe);

    const shoulder = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.06, 8, 14), brassMat);
    shoulder.rotation.x = Math.PI / 2;
    shoulder.position.y = 0.72;
    turret.add(shoulder);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xe6d6ff, roughness: 0.5 })
    );
    head.position.y = 0.88;
    turret.add(head);

    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.46, 8), robeMat);
    hat.position.set(0, 1.14, 0);
    hat.castShadow = true;
    turret.add(hat);

    // Arcane staff + floating crystal
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.1, 8), brassMat);
    staff.position.set(0.26, 0.58, 0.22);
    staff.rotation.x = 0.12;
    turret.add(staff);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), accentMat);
    crystal.position.set(0.26, 1.22, 0.3);
    turret.add(crystal);
    orbitObj = crystal;
  } else if (type === 'cannon') {
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d46,
      roughness: 0.42,
      metalness: 0.78,
    });

    // Heavy carriage chassis
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.56), ironMat);
    carriage.position.y = 0.2;
    carriage.castShadow = true;
    turret.add(carriage);

    // Side brass wheels
    for (const sx of [-0.34, 0.34]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), brassMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx, 0.22, 0);
      wheel.castShadow = true;
      turret.add(wheel);
    }

    // Thick tilted cannon barrel pointing +Z
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.88, 14), ironMat);
    barrel.rotation.x = Math.PI / 2 - 0.18;
    barrel.position.set(0, 0.5, 0.18);
    barrel.castShadow = true;
    turret.add(barrel);

    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.04, 8, 14), brassMat);
    muzzleRing.position.set(0, 0.58, 0.6);
    muzzleRing.rotation.x = -0.18;
    turret.add(muzzleRing);

    const emberCore = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), accentMat);
    emberCore.position.set(0, 0.58, 0.57);
    turret.add(emberCore);
    orbitObj = emberCore;
  } else {
    // Paladin
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0xd9e3f0,
      roughness: 0.28,
      metalness: 0.85,
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.3), armorMat);
    torso.position.y = 0.45;
    torso.castShadow = true;
    turret.add(torso);

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.28, 8), accentMat);
    skirt.position.y = 0.16;
    turret.add(skirt);

    // Shoulder pauldrons
    for (const sx of [-0.28, 0.28]) {
      const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), brassMat);
      pauldron.position.set(sx, 0.72, 0);
      turret.add(pauldron);
    }

    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.26, 8), armorMat);
    helm.position.y = 0.9;
    helm.castShadow = true;
    turret.add(helm);

    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 6), accentMat);
    plume.position.set(0, 1.12, -0.05);
    plume.rotation.x = -0.3;
    turret.add(plume);

    // Tower Shield on left
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 0.38), brassMat);
    shield.position.set(-0.3, 0.5, 0.18);
    shield.rotation.y = 0.25;
    turret.add(shield);

    // Radiant greatsword on right
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.14), accentMat);
    blade.position.set(0.32, 0.76, 0.22);
    blade.rotation.x = 0.25;
    turret.add(blade);
    orbitObj = blade;
  }

  return { group, turret, orbitObj, rankRing1, rankRing2, hasteRing };
}

// Composite 3D Enemy Mesh Builders (bottom pivot at y = 0)
function buildEnemyMesh(type: EnemyType): {
  group: THREE.Group;
  bodyMaterials: THREE.MeshStandardMaterial[];
  hpBarGroup: THREE.Group;
  hpFill: THREE.Mesh;
} {
  const group = new THREE.Group();
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];

  const trackMat = (mat: THREE.MeshStandardMaterial) => {
    bodyMaterials.push(mat);
    return mat;
  };

  if (type === 'runner') {
    const skin = trackMat(new THREE.MeshStandardMaterial({ color: 0x4d7c43, roughness: 0.72 }));
    const cloth = trackMat(new THREE.MeshStandardMaterial({ color: 0x4a3122, roughness: 0.85 }));
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.45, 8), cloth);
    body.position.y = 0.25;
    body.castShadow = true;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), skin);
    head.position.set(0, 0.58, 0.05);
    head.castShadow = true;
    group.add(head);
    for (const sx of [-0.17, 0.17]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 6), skin);
      ear.position.set(sx, 0.64, -0.02);
      ear.rotation.z = sx < 0 ? 1.1 : -1.1;
      group.add(ear);
    }
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    for (const sx of [-0.06, 0.06]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eye.position.set(sx, 0.6, 0.18);
      group.add(eye);
    }
  } else if (type === 'footman') {
    const armor = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c6472, roughness: 0.42, metalness: 0.7 })
    );
    const trim = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55, metalness: 0.2 })
    );
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.28), armor);
    body.position.y = 0.34;
    body.castShadow = true;
    group.add(body);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.28, 8), armor);
    head.position.y = 0.8;
    head.castShadow = true;
    group.add(head);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.26), trim);
    crest.position.set(0, 0.98, 0);
    group.add(crest);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.34), trim);
    shield.position.set(-0.26, 0.42, 0.08);
    group.add(shield);
  } else if (type === 'brute') {
    const dark = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2f2536, roughness: 0.5, metalness: 0.55 })
    );
    const magma = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xb91c1c,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      })
    );
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.86, 0.52), dark);
    torso.position.y = 0.52;
    torso.castShadow = true;
    group.add(torso);
    for (const sx of [-0.46, 0.46]) {
      const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), dark);
      shoulder.position.set(sx, 0.82, 0);
      shoulder.castShadow = true;
      group.add(shoulder);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), magma);
      spike.position.set(sx, 1.06, 0);
      group.add(spike);
    }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.3), dark);
    head.position.set(0, 1.1, 0.06);
    group.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.08), magma);
    visor.position.set(0, 1.12, 0.21);
    group.add(visor);
  } else if (type === 'wisp') {
    const core = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc084fc,
        emissive: 0x7e22ce,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      })
    );
    const shell = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), core);
    shell.position.y = 0.62;
    shell.castShadow = true;
    group.add(shell);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.035, 8, 18),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    halo.position.y = 0.62;
    halo.rotation.x = Math.PI / 2.4;
    group.add(halo);
  } else {
    // Dread Lord Boss
    const obsidian = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e1628, roughness: 0.36, metalness: 0.72 })
    );
    const fiery = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff4d2a,
        emissive: 0xdc2626,
        emissiveIntensity: 0.95,
        roughness: 0.25,
      })
    );
    const gold = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.9 })
    );

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.68, 0.9, 8), obsidian);
    lower.position.y = 0.45;
    lower.castShadow = true;
    group.add(lower);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.95, 0.68), obsidian);
    chest.position.y = 1.25;
    chest.castShadow = true;
    group.add(chest);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), fiery);
    core.position.set(0, 1.32, 0.34);
    group.add(core);

    for (const sx of [-0.68, 0.68]) {
      const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), obsidian);
      pauldron.position.set(sx, 1.62, 0);
      group.add(pauldron);
    }

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.42), obsidian);
    head.position.set(0, 1.98, 0.04);
    group.add(head);

    // Sweeping demon horns
    for (const sx of [-0.28, 0.28]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.56, 7), gold);
      horn.position.set(sx, 2.28, 0);
      horn.rotation.z = sx < 0 ? 0.55 : -0.55;
      group.add(horn);
    }

    // Glowing eyes
    for (const sx of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.08), fiery);
      eye.position.set(sx, 2.02, 0.24);
      group.add(eye);
    }
  }

  // Billboarded HP bar floating cleanly above unit
  const spec = ENEMY_SPECS[type];
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.y = spec.height + 0.32;

  const bg = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.hpBarWidth, 0.13),
    new THREE.MeshBasicMaterial({ color: 0x0f0d16, transparent: true, opacity: 0.85, depthTest: false })
  );
  bg.renderOrder = 20;
  hpBarGroup.add(bg);

  const fillGeo = new THREE.PlaneGeometry(spec.hpBarWidth - 0.06, 0.08);
  fillGeo.translate((spec.hpBarWidth - 0.06) / 2, 0, 0);
  const hpFill = new THREE.Mesh(
    fillGeo,
    new THREE.MeshBasicMaterial({
      color: type === 'boss' ? 0xf97316 : 0xef4444,
      depthTest: false,
    })
  );
  hpFill.position.set(-(spec.hpBarWidth - 0.06) / 2, 0, 0.01);
  hpFill.renderOrder = 21;
  hpBarGroup.add(hpFill);
  hpBarGroup.visible = type === 'boss';

  group.add(hpBarGroup);
  return { group, bodyMaterials, hpBarGroup, hpFill };
}

export function TowerDefense3D({
  bestScore,
  muted,
  onToggleMute,
  onFinish,
  onBackToMenu,
}: TowerDefense3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // React HUD state
  const [gold, setGold] = useState(STARTING_GOLD);
  const [lives, setLives] = useState(STARTING_LIVES);
  const [score, setScore] = useState(0);
  const [wave, setWave] = useState(0); // 0 = prep before wave 1
  const [waveActive, setWaveActive] = useState(false);
  const [speedMult, setSpeedMult] = useState<1 | 2>(1);
  const [boardLocked, setBoardLocked] = useState(false);
  const [selectedHeroCard, setSelectedHeroCard] = useState<HeroType>('archer');
  const [selectedTower, setSelectedTower] = useState<SelectedHeroSnapshot | null>(null);
  const [ultimateCd, setUltimateCd] = useState(0);
  const [ultimateAiming, setUltimateAiming] = useState(false);
  const [restartTick, setRestartTick] = useState(0);
  const [waveBanner, setWaveBanner] = useState<string | null>('เตรียมวางฮีโร่ แล้วกดเริ่มเวฟ 1');

  // Refs synced to Three.js loop
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const speedRef = useRef(1);
  speedRef.current = speedMult;
  const selectedHeroCardRef = useRef<HeroType>('archer');
  selectedHeroCardRef.current = selectedHeroCard;
  const ultimateAimingRef = useRef(false);
  ultimateAimingRef.current = ultimateAiming;
  const boardLockedRef = useRef(false);
  boardLockedRef.current = boardLocked;

  const actionsRef = useRef<{
    startNextWave: () => void;
    upgradeSelected: () => void;
    sellSelected: () => void;
    clearSelected: () => void;
    triggerUltimateAtCluster: () => void;
    setBoardLocked: (locked: boolean) => void;
  }>({
    startNextWave: () => {},
    upgradeSelected: () => {},
    sellSelected: () => {},
    clearSelected: () => {},
    triggerUltimateAtCluster: () => {},
    setBoardLocked: () => {},
  });

  const handleToggleLock = useCallback(() => {
    setBoardLocked((prev) => {
      const next = !prev;
      actionsRef.current.setBoardLocked(next);
      soundEngine.playSelect();
      return next;
    });
  }, []);

  const handleRestart = useCallback(() => {
    soundEngine.playSelect();
    setGold(STARTING_GOLD);
    setLives(STARTING_LIVES);
    setScore(0);
    setWave(0);
    setWaveActive(false);
    setSpeedMult(1);
    setSelectedHeroCard('archer');
    setSelectedTower(null);
    setUltimateCd(0);
    setUltimateAiming(false);
    setWaveBanner('เตรียมวางฮีโร่ แล้วกดเริ่มเวฟ 1');
    setRestartTick((t) => t + 1);
  }, []);

  const handleUltimateClick = useCallback(() => {
    if (ultimateCd > 0) {
      soundEngine.playIllegal();
      return;
    }
    if (ultimateAiming) {
      // Pressing a second time auto-strikes the densest enemy cluster immediately
      setUltimateAiming(false);
      actionsRef.current.triggerUltimateAtCluster();
    } else {
      soundEngine.playSelect();
      setSelectedTower(null);
      setUltimateAiming(true);
    }
  }, [ultimateCd, ultimateAiming]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '1') {
        setSelectedHeroCard('archer');
        setUltimateAiming(false);
        soundEngine.playSelect();
      } else if (e.key === '2') {
        setSelectedHeroCard('mage');
        setUltimateAiming(false);
        soundEngine.playSelect();
      } else if (e.key === '3') {
        setSelectedHeroCard('cannon');
        setUltimateAiming(false);
        soundEngine.playSelect();
      } else if (e.key === '4') {
        setSelectedHeroCard('paladin');
        setUltimateAiming(false);
        soundEngine.playSelect();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (ultimateCd <= 0 && waveActive) {
          actionsRef.current.triggerUltimateAtCluster();
        } else if (!waveActive && wave < TOTAL_WAVES) {
          actionsRef.current.startNextWave();
        }
      } else if (e.key === 'l' || e.key === 'L') {
        handleToggleLock();
      } else if (e.key === 'Escape') {
        setUltimateAiming(false);
        actionsRef.current.clearSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleToggleLock, ultimateCd, waveActive, wave]);

  // Main Three.js scene & Tower Defense simulation
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Software WebGL probe
    let isSoftwareGl = false;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) {
          const info = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
          isSoftwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(info);
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      isSoftwareGl = false;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x14111f);
    scene.fog = new THREE.FogExp2(0x14111f, 0.022);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 110);
    camera.position.set(0, 14.5, 15.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.2, 0.2);
    controls.minDistance = 8.5;
    controls.maxDistance = 28;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.update();

    // Lighting — twilight citadel atmosphere
    const hemi = new THREE.HemisphereLight(0x9cb5f0, 0x2c2236, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe5b8, 2.3);
    keyLight.position.set(10, 18, 11);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8b5cf6, 0.9);
    rimLight.position.set(-12, 9, -11);
    scene.add(rimLight);

    const portalLight = new THREE.PointLight(0xff3b5c, 4.5, 9, 1.8);
    portalLight.position.set(-7.2, 1.8, -3.4);
    scene.add(portalLight);

    const crystalLight = new THREE.PointLight(0x38bdf8, 4.8, 10, 1.8);
    crystalLight.position.set(7.2, 2.1, 2.0);
    scene.add(crystalLight);

    // Textures
    const courtyardTex = createCourtyardTexture();
    const roadTex = createRoadTexture();
    const platformTex = createPlatformTexture();

    // Ground Courtyard Plateau (floating fantasy citadel island)
    const groundMat = new THREE.MeshStandardMaterial({
      map: courtyardTex,
      roughness: 0.88,
      metalness: 0.08,
    });
    const plateau = new THREE.Mesh(new THREE.BoxGeometry(18.6, 1.2, 13.4), groundMat);
    plateau.position.set(0, -0.6, 0);
    plateau.receiveShadow = true;
    scene.add(plateau);

    const cliffSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(11.6, 8.2, 3.2, 10),
      new THREE.MeshStandardMaterial({ color: 0x1b1726, roughness: 0.96, metalness: 0.05 })
    );
    cliffSkirt.position.set(0, -2.75, 0);
    cliffSkirt.rotation.y = Math.PI / 10;
    scene.add(cliffSkirt);

    // Low stone border walls & corner turrets
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x353147, roughness: 0.82, metalness: 0.14 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4af53, roughness: 0.35, metalness: 0.82 });

    const borderNorth = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.52, 0.45), wallMat);
    borderNorth.position.set(0, 0.26, -6.7);
    borderNorth.receiveShadow = true;
    scene.add(borderNorth);

    const borderSouth = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.52, 0.45), wallMat);
    borderSouth.position.set(0, 0.26, 6.7);
    borderSouth.receiveShadow = true;
    scene.add(borderSouth);

    for (const [bx, bz] of [
      [-9.2, -6.5],
      [9.2, -6.5],
      [-9.2, 6.5],
      [9.2, 6.5],
    ]) {
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.78, 1.5, 8), wallMat);
      turret.position.set(bx, 0.75, bz);
      turret.castShadow = true;
      scene.add(turret);
      const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.24, 8), brassMat);
      brazier.position.set(bx, 1.6, bz);
      scene.add(brazier);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.55, 7),
        new THREE.MeshBasicMaterial({ color: bx < 0 ? 0xf97316 : 0x38bdf8 })
      );
      flame.position.set(bx, 1.98, bz);
      scene.add(flame);
    }

    // Background jagged mountain outcrops for horizon depth
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x1e1a2c, roughness: 0.96, metalness: 0.04 });
    const rockSpots: [number, number, number, number][] = [
      [-14, -9, 3.8, 7.5],
      [-7, -12, 3.2, 5.8],
      [2, -13, 4.4, 8.2],
      [11, -11, 3.5, 6.4],
      [15, -4, 2.8, 4.8],
      [-15, 2, 2.9, 4.5],
    ];
    for (const [rx, rz, rad, h] of rockSpots) {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 6), rockMat);
      spire.position.set(rx, h / 2 - 2.2, rz);
      spire.rotation.y = rx * 0.4;
      scene.add(spire);
    }

    // Cobblestone winding road segments + runic curb trim
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.85,
      metalness: 0.06,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x5c4f44,
      roughness: 0.8,
      metalness: 0.18,
    });

    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      const [x0, z0] = WAYPOINTS[i];
      const [x1, z1] = WAYPOINTS[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const angle = Math.atan2(x1 - x0, z1 - z0);

      const segGroup = new THREE.Group();
      segGroup.position.set(cx, 0, cz);
      segGroup.rotation.y = angle;

      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.38, ROAD_Y * 2, len + 1.38), roadMat);
      slab.receiveShadow = true;
      segGroup.add(slab);

      const curbL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, len + 1.48), curbMat);
      curbL.position.set(-0.75, 0.03, 0);
      segGroup.add(curbL);
      const curbR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, len + 1.48), curbMat);
      curbR.position.set(0.75, 0.03, 0);
      segGroup.add(curbR);

      scene.add(segGroup);
    }

    // Invisible hit plane for aiming Meteor Ultimate
    const groundHitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(18.6, 13.4),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    groundHitPlane.rotation.x = -Math.PI / 2;
    groundHitPlane.position.y = 0.06;
    scene.add(groundHitPlane);

    // Abyssal Spawn Portal at WAYPOINTS[0]
    const portalGroup = new THREE.Group();
    portalGroup.position.set(WAYPOINTS[0][0], 0, WAYPOINTS[0][1]);
    portalGroup.rotation.y = Math.PI / 2;
    const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x201829, roughness: 0.45, metalness: 0.6 });
    for (const sx of [-0.95, 0.95]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.5, 0.45), obsidianMat);
      pillar.position.set(sx, 1.25, 0);
      pillar.castShadow = true;
      portalGroup.add(pillar);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.22, 8, 18, Math.PI), obsidianMat);
    arch.position.set(0, 2.2, 0);
    arch.castShadow = true;
    portalGroup.add(arch);
    const portalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.09, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xff3b5c })
    );
    portalRing.position.set(0, 1.45, 0);
    portalGroup.add(portalRing);
    const portalCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.72, 24),
      new THREE.MeshBasicMaterial({
        color: 0xbe123c,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
      })
    );
    portalCore.position.set(0, 1.45, 0);
    portalGroup.add(portalCore);
    scene.add(portalGroup);

    // Royal Crystal Gate at WAYPOINTS[last]
    const gateGroup = new THREE.Group();
    const lastWp = WAYPOINTS[WAYPOINTS.length - 1];
    gateGroup.position.set(lastWp[0], 0, lastWp[1]);
    const citadelMat = new THREE.MeshStandardMaterial({ color: 0x626b82, roughness: 0.48, metalness: 0.35 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.15, 0.65, 8), citadelMat);
    pedestal.position.y = 0.32;
    pedestal.castShadow = true;
    gateGroup.add(pedestal);
    const pedTrim = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.06, 8, 16), brassMat);
    pedTrim.rotation.x = Math.PI / 2;
    pedTrim.position.y = 0.64;
    gateGroup.add(pedTrim);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.3,
    });
    const heartCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), crystalMat);
    heartCrystal.position.y = 1.65;
    heartCrystal.scale.set(0.85, 1.45, 0.85);
    heartCrystal.castShadow = true;
    gateGroup.add(heartCrystal);
    const crystalHalo = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.045, 8, 28), brassMat);
    crystalHalo.position.y = 1.65;
    crystalHalo.rotation.x = Math.PI / 2.6;
    gateGroup.add(crystalHalo);
    scene.add(gateGroup);

    // Deployment Platforms (12)
    interface PlatformNode {
      index: number;
      x: number;
      z: number;
      mesh: THREE.Mesh;
      rimMesh: THREE.Mesh;
      tower: PlacedTower | null;
    }

    interface PlacedTower {
      platformIndex: number;
      type: HeroType;
      level: number;
      investedGold: number;
      cooldown: number;
      recoil: number;
      hasted: boolean;
      meshObj: ReturnType<typeof buildHeroMesh>;
    }

    const platformMeshes: THREE.Mesh[] = [];
    const platforms: PlatformNode[] = PLATFORM_COORDS.map(([x, z], index) => {
      const mat = new THREE.MeshStandardMaterial({
        map: platformTex,
        roughness: 0.56,
        metalness: 0.25,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.22, PLATFORM_TOP_Y, 1.22), mat);
      mesh.position.set(x, PLATFORM_TOP_Y / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { platformIndex: index };
      scene.add(mesh);
      platformMeshes.push(mesh);

      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.06, 1.3),
        new THREE.MeshBasicMaterial({
          color: 0xd4af53,
          transparent: true,
          opacity: 0.22,
        })
      );
      rim.position.set(x, PLATFORM_TOP_Y + 0.01, z);
      scene.add(rim);

      return { index, x, z, mesh, rimMesh: rim, tower: null };
    });

    // Range & Ultimate Target Indicator Rings
    const rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    rangeRing.rotation.x = -Math.PI / 2;
    rangeRing.position.y = 0.09;
    rangeRing.visible = false;
    scene.add(rangeRing);

    const rangeFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 48),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    rangeFill.rotation.x = -Math.PI / 2;
    rangeFill.position.y = 0.085;
    rangeFill.visible = false;
    scene.add(rangeFill);

    const meteorReticle = new THREE.Mesh(
      new THREE.RingGeometry(ULTIMATE_RADIUS - 0.16, ULTIMATE_RADIUS, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    meteorReticle.rotation.x = -Math.PI / 2;
    meteorReticle.position.y = 0.12;
    meteorReticle.visible = false;
    scene.add(meteorReticle);

    // Simulation State
    interface ActiveEnemy {
      id: number;
      type: EnemyType;
      dist: number;
      x: number;
      z: number;
      hp: number;
      maxHp: number;
      speed: number;
      slowTimer: number;
      slowFactor: number;
      bobPhase: number;
      dead: boolean;
      reachedEnd: boolean;
      meshObj: ReturnType<typeof buildEnemyMesh>;
    }

    interface ActiveProjectile {
      mesh: THREE.Mesh;
      from: THREE.Vector3;
      targetId: number | null;
      lastTargetPos: THREE.Vector3;
      progress: number;
      duration: number;
      arcHeight: number;
      damage: number;
      splashRadius: number;
      slowFactor: number;
      slowDuration: number;
      chainCount: number;
      color: number;
    }

    interface ShockwaveEffect {
      mesh: THREE.Mesh;
      life: number;
      maxLife: number;
      startScale: number;
      endScale: number;
    }

    interface Particle {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      life: number;
      maxLife: number;
    }

    interface FallingMeteor {
      mesh: THREE.Mesh;
      pillar: THREE.Mesh;
      target: THREE.Vector3;
      elapsed: number;
      duration: number;
      damage: number;
    }

    interface BeamFx {
      line: THREE.Line;
      life: number;
      maxLife: number;
    }

    let simGold = STARTING_GOLD;
    let simLives = STARTING_LIVES;
    let simScore = 0;
    let simWave = 0;
    let simWaveActive = false;
    let simGameOver = false;
    let simTotalKills = 0;
    let simUltimateCd = 0;
    let shakeTimer = 0;
    let enemyIdSeq = 1;
    let hoveredPlatformIdx: number | null = null;
    let inspectedPlatformIdx: number | null = null;
    let spawnQueue: { type: EnemyType; hpScale: number; delay: number }[] = [];
    let spawnTimer = 0;

    const enemies: ActiveEnemy[] = [];
    const projectiles: ActiveProjectile[] = [];
    const shockwaves: ShockwaveEffect[] = [];
    const particles: Particle[] = [];
    const meteors: FallingMeteor[] = [];
    const beams: BeamFx[] = [];

    const sharedParticleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const sharedProjGeo = new THREE.SphereGeometry(0.14, 8, 8);
    const sharedRingGeo = new THREE.RingGeometry(0.65, 0.95, 28);

    const showRangeAt = (x: number, z: number, radius: number, colorHex: number) => {
      rangeRing.position.set(x, 0.1, z);
      rangeRing.scale.set(radius, radius, 1);
      (rangeRing.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      rangeRing.visible = true;

      rangeFill.position.set(x, 0.095, z);
      rangeFill.scale.set(radius, radius, 1);
      (rangeFill.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      rangeFill.visible = true;
    };

    const hideRange = () => {
      rangeRing.visible = false;
      rangeFill.visible = false;
    };

    const spawnShockwave = (x: number, z: number, maxRadius: number, colorHex: number, maxLife = 0.36) => {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedRingGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.14, z);
      scene.add(mesh);
      shockwaves.push({ mesh, life: maxLife, maxLife, startScale: 0.18, endScale: maxRadius });
    };

    const burstMaterialCache = new Map<number, THREE.MeshBasicMaterial>();
    const disposeSubtree = (root: THREE.Object3D) => {
      const seenMats = new Set<THREE.Material>();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            if (!seenMats.has(m)) {
              seenMats.add(m);
              m.dispose();
            }
          });
        } else if (mat && !seenMats.has(mat)) {
          seenMats.add(mat);
          mat.dispose();
        }
      });
    };

    const spawnBurst = (pos: THREE.Vector3, colorHex: number, count = 8, speed = 3.2) => {
      let mat = burstMaterialCache.get(colorHex);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({ color: colorHex });
        burstMaterialCache.set(colorHex, mat);
      }
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(sharedParticleGeo, mat);
        mesh.position.copy(pos);
        const angle = Math.random() * Math.PI * 2;
        const spd = (0.4 + Math.random() * 0.6) * speed;
        const vel = new THREE.Vector3(Math.cos(angle) * spd, 2.0 + Math.random() * 2.8, Math.sin(angle) * spd);
        scene.add(mesh);
        particles.push({ mesh, vel, life: 0.48 + Math.random() * 0.25, maxLife: 0.65 });
      }
    };

    const spawnLightningBeam = (a: THREE.Vector3, b: THREE.Vector3, colorHex: number) => {
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y += 0.35;
      mid.x += (Math.random() - 0.5) * 0.3;
      const geo = new THREE.BufferGeometry().setFromPoints([a, mid, b]);
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      scene.add(line);
      beams.push({ line, life: 0.16, maxLife: 0.16 });
    };

    const recomputeHasteAuras = () => {
      const paladins = platforms.filter((p) => p.tower?.type === 'paladin');
      for (const p of platforms) {
        if (!p.tower) continue;
        if (p.tower.type === 'paladin') {
          p.tower.hasted = false;
          p.tower.meshObj.hasteRing.visible = true;
        } else {
          const isBuffed = paladins.some(
            (pal) => Math.hypot(pal.x - p.x, pal.z - p.z) <= PALADIN_AURA_RADIUS
          );
          p.tower.hasted = isBuffed;
          p.tower.meshObj.hasteRing.visible = isBuffed;
        }
      }
    };

    const syncSelectedTowerUI = () => {
      if (inspectedPlatformIdx === null) {
        setSelectedTower(null);
        return;
      }
      const p = platforms[inspectedPlatformIdx];
      if (!p?.tower) {
        inspectedPlatformIdx = null;
        setSelectedTower(null);
        hideRange();
        return;
      }
      const stats = getHeroStats(p.tower.type, p.tower.level);
      const effectiveRate = p.tower.hasted ? Number((stats.fireRate * 1.25).toFixed(2)) : stats.fireRate;
      setSelectedTower({
        platformIndex: p.index,
        type: p.tower.type,
        level: p.tower.level,
        damage: stats.damage,
        range: stats.range,
        fireRate: effectiveRate,
        upgradeCost: getHeroUpgradeCost(p.tower.type, p.tower.level),
        sellRefund: Math.round(p.tower.investedGold * 0.7),
        hasted: p.tower.hasted,
      });
      showRangeAt(p.x, p.z, stats.range, HERO_CONFIGS[p.tower.type].colorNum);
    };

    const finishGame = (won: boolean) => {
      if (simGameOver) return;
      simGameOver = true;
      simWaveActive = false;
      setWaveActive(false);
      soundEngine.playCheckmate(won);
      const finalPts = simScore + (won ? simLives * 40 + simGold : 0);
      setScore(finalPts);
      onFinishRef.current({
        gameId: 'towerdefense',
        outcome: won ? 'win' : 'loss',
        winner: won ? 'w' : 'b',
        totalMoves: simTotalKills,
        scoreValue: finalPts,
        reasonTitle: won ? 'ปกป้องคริสตัลหลวงสำเร็จ!' : 'คริสตัลหลวงแตกพ่าย',
        reasonDetail: won
          ? `พิชิตครบ ${TOTAL_WAVES} เวฟ · กำจัดศัตรู ${simTotalKills} ตัว · คะแนน ${finalPts}`
          : `ต้านได้ถึงเวฟ ${simWave}/${TOTAL_WAVES} · กำจัดศัตรู ${simTotalKills} ตัว · คะแนน ${finalPts}`,
      });
    };

    const damageEnemy = (enemy: ActiveEnemy, dmg: number) => {
      if (enemy.dead || enemy.reachedEnd) return;
      enemy.hp -= dmg;
      enemy.meshObj.hpBarGroup.visible = true;
      const ratio = Math.max(0, enemy.hp / enemy.maxHp);
      enemy.meshObj.hpFill.scale.x = ratio;
      if (enemy.hp <= 0) {
        enemy.dead = true;
        const spec = ENEMY_SPECS[enemy.type];
        simGold += spec.gold;
        simScore += spec.score;
        simTotalKills += 1;
        setGold(simGold);
        setScore(simScore);
        spawnBurst(
          new THREE.Vector3(enemy.x, 0.7, enemy.z),
          enemy.type === 'boss' ? 0xf97316 : 0xfbbf24,
          enemy.type === 'boss' ? 18 : 7,
          enemy.type === 'boss' ? 4.8 : 2.8
        );
        if (enemy.type === 'boss') {
          spawnShockwave(enemy.x, enemy.z, 2.5, 0xf97316, 0.55);
          soundEngine.playCapture();
        }
        scene.remove(enemy.meshObj.group);
        disposeSubtree(enemy.meshObj.group);
      }
    };

    const launchMeteorAt = (tx: number, tz: number) => {
      if (simUltimateCd > 0 || simGameOver) return;
      simUltimateCd = ULTIMATE_COOLDOWN;
      setUltimateCd(ULTIMATE_COOLDOWN);
      setUltimateAiming(false);
      meteorReticle.visible = false;
      soundEngine.playCastle();

      const meteorMesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.65, 1),
        new THREE.MeshBasicMaterial({ color: 0xff6b2c })
      );
      meteorMesh.position.set(tx - 1.6, 12.5, tz - 1.6);
      scene.add(meteorMesh);

      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(ULTIMATE_RADIUS * 0.25, ULTIMATE_RADIUS * 0.85, 10, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.26,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      pillar.position.set(tx, 5, tz);
      scene.add(pillar);

      meteors.push({
        mesh: meteorMesh,
        pillar,
        target: new THREE.Vector3(tx, 0.2, tz),
        elapsed: 0,
        duration: 0.45,
        damage: 170 + Math.max(0, simWave) * 45,
      });
    };

    const triggerUltimateAtCluster = () => {
      if (simUltimateCd > 0 || simGameOver) return;
      const alive = enemies.filter((e) => !e.dead && !e.reachedEnd);
      if (alive.length === 0) {
        soundEngine.playIllegal();
        return;
      }
      // Find enemy with most neighbors within ULTIMATE_RADIUS
      let bestTarget = alive[0];
      let bestCount = -1;
      for (const e of alive) {
        let count = 0;
        for (const o of alive) {
          if (Math.hypot(o.x - e.x, o.z - e.z) <= ULTIMATE_RADIUS) {
            count += o.type === 'boss' ? 4 : 1;
          }
        }
        if (count > bestCount) {
          bestCount = count;
          bestTarget = e;
        }
      }
      launchMeteorAt(bestTarget.x, bestTarget.z);
    };

    const startNextWave = () => {
      if (simGameOver || simWaveActive || simWave >= TOTAL_WAVES) return;
      const nextWaveIdx = simWave;
      simWave += 1;
      simWaveActive = true;
      setWave(simWave);
      setWaveActive(true);
      soundEngine.playCheck();

      const def = WAVE_DEFS[nextWaveIdx];
      spawnQueue = [];
      for (const grp of def) {
        for (let i = 0; i < grp.count; i++) {
          spawnQueue.push({
            type: grp.type,
            hpScale: grp.hpScale,
            delay: grp.interval,
          });
        }
      }
      spawnTimer = 0.25;
      const isBossWave = def.some((g) => g.type === 'boss');
      setWaveBanner(
        isBossWave
          ? `เวฟ ${simWave}/${TOTAL_WAVES} · ระวังบอสปีศาจ!`
          : `เวฟ ${simWave}/${TOTAL_WAVES} · กองทัพบุกแล้ว`
      );
      window.setTimeout(() => {
        setWaveBanner((cur) =>
          cur && cur.startsWith(`เวฟ ${simWave}/${TOTAL_WAVES}`) ? null : cur
        );
      }, 2800);
    };

    const deployHero = (platformIdx: number, type: HeroType) => {
      const p = platforms[platformIdx];
      if (!p || p.tower || simGameOver) return;
      const cfg = HERO_CONFIGS[type];
      if (simGold < cfg.cost) {
        soundEngine.playIllegal();
        return;
      }
      simGold -= cfg.cost;
      setGold(simGold);

      const meshObj = buildHeroMesh(type);
      meshObj.group.position.set(p.x, PLATFORM_TOP_Y, p.z);
      scene.add(meshObj.group);

      p.tower = {
        platformIndex: platformIdx,
        type,
        level: 1,
        investedGold: cfg.cost,
        cooldown: 0.1,
        recoil: 0,
        hasted: false,
        meshObj,
      };
      inspectedPlatformIdx = platformIdx;
      recomputeHasteAuras();
      syncSelectedTowerUI();
      spawnShockwave(p.x, p.z, 1.35, cfg.colorNum, 0.35);
      soundEngine.playMove();
    };

    const upgradeSelected = () => {
      if (inspectedPlatformIdx === null || simGameOver) return;
      const p = platforms[inspectedPlatformIdx];
      if (!p?.tower) return;
      const cost = getHeroUpgradeCost(p.tower.type, p.tower.level);
      if (cost === null || simGold < cost) {
        soundEngine.playIllegal();
        return;
      }
      simGold -= cost;
      setGold(simGold);
      p.tower.level += 1;
      p.tower.investedGold += cost;
      const sc = p.tower.level === 2 ? 1.1 : 1.2;
      p.tower.meshObj.group.scale.setScalar(sc);
      p.tower.meshObj.rankRing1.visible = p.tower.level >= 2;
      p.tower.meshObj.rankRing2.visible = p.tower.level >= 3;
      spawnShockwave(p.x, p.z, 1.55, 0xfbbf24, 0.42);
      spawnBurst(new THREE.Vector3(p.x, 1.0, p.z), 0xfbbf24, 12, 3.0);
      soundEngine.playCastle();
      syncSelectedTowerUI();
    };

    const sellSelected = () => {
      if (inspectedPlatformIdx === null || simGameOver) return;
      const p = platforms[inspectedPlatformIdx];
      if (!p?.tower) return;
      const refund = Math.round(p.tower.investedGold * 0.7);
      simGold += refund;
      setGold(simGold);
      scene.remove(p.tower.meshObj.group);
      disposeSubtree(p.tower.meshObj.group);
      p.tower = null;
      inspectedPlatformIdx = null;
      recomputeHasteAuras();
      hideRange();
      setSelectedTower(null);
      soundEngine.playSelect();
    };

    const clearSelected = () => {
      inspectedPlatformIdx = null;
      hideRange();
      setSelectedTower(null);
    };

    const applyBoardLock = (locked: boolean) => {
      controls.enableRotate = !locked;
      controls.enablePan = !locked;
      if (locked) {
        camera.position.set(0, 15.8, 13.8);
        controls.target.set(0, 0.2, 0.3);
        controls.update();
      }
    };
    applyBoardLock(boardLockedRef.current);

    actionsRef.current = {
      startNextWave,
      upgradeSelected,
      sellSelected,
      clearSelected,
      triggerUltimateAtCluster,
      setBoardLocked: applyBoardLock,
    };

    // Raycasting & Pointer Interactions
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);

      if (ultimateAimingRef.current) {
        const hit = raycaster.intersectObject(groundHitPlane);
        if (hit.length > 0) {
          meteorReticle.position.set(hit[0].point.x, 0.14, hit[0].point.z);
          meteorReticle.visible = true;
        }
        return;
      } else {
        meteorReticle.visible = false;
      }

      const hits = raycaster.intersectObjects(platformMeshes);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.platformIndex as number;
        hoveredPlatformIdx = idx;
        renderer.domElement.style.cursor = 'pointer';
        const p = platforms[idx];
        if (!p.tower && inspectedPlatformIdx === null) {
          const cfg = HERO_CONFIGS[selectedHeroCardRef.current];
          showRangeAt(p.x, p.z, cfg.range, cfg.colorNum);
        }
      } else {
        hoveredPlatformIdx = null;
        renderer.domElement.style.cursor = ultimateAimingRef.current ? 'crosshair' : 'grab';
        if (inspectedPlatformIdx === null) hideRange();
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 6) return; // Ignore orbit drags
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);

      if (ultimateAimingRef.current) {
        const hit = raycaster.intersectObject(groundHitPlane);
        if (hit.length > 0) {
          launchMeteorAt(hit[0].point.x, hit[0].point.z);
        }
        return;
      }

      const hits = raycaster.intersectObjects(platformMeshes);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.platformIndex as number;
        const p = platforms[idx];
        if (p.tower) {
          inspectedPlatformIdx = idx;
          syncSelectedTowerUI();
          soundEngine.playSelect();
        } else {
          deployHero(idx, selectedHeroCardRef.current);
        }
      } else {
        clearSelected();
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Animation loop
    let rafId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let cdSyncAccum = 0;
    const baseCamOffset = new THREE.Vector3();

    const gl = renderer.getContext() as WebGL2RenderingContext;
    let fence: WebGLSync | null = null;

    const stepSimulation = (rawDt: number, nowSec: number) => {
      const dt = rawDt * speedRef.current;

      // Ambient portal & crystal animation
      portalRing.rotation.z = nowSec * 1.6;
      portalCore.rotation.z = -nowSec * 0.8;
      heartCrystal.rotation.y = nowSec * 0.7;
      heartCrystal.position.y = 1.65 + Math.sin(nowSec * 2.1) * 0.14;
      crystalHalo.rotation.z = nowSec * 0.9;

      // Update crystal color by remaining lives
      if (simLives <= 5) {
        crystalMat.color.setHex(0xef4444);
        crystalMat.emissive.setHex(0xb91c1c);
        crystalLight.color.setHex(0xef4444);
      } else if (simLives <= 10) {
        crystalMat.color.setHex(0xf59e0b);
        crystalMat.emissive.setHex(0xd97706);
        crystalLight.color.setHex(0xf59e0b);
      }

      // Highlight platforms
      for (const p of platforms) {
        const rm = p.rimMesh.material as THREE.MeshBasicMaterial;
        if (inspectedPlatformIdx === p.index) {
          rm.color.setHex(0xfbbf24);
          rm.opacity = 0.95;
        } else if (hoveredPlatformIdx === p.index && !p.tower) {
          rm.color.setHex(HERO_CONFIGS[selectedHeroCardRef.current].colorNum);
          rm.opacity = 0.9;
        } else if (!p.tower) {
          rm.color.setHex(0xd4af53);
          rm.opacity = 0.25 + Math.sin(nowSec * 2.5 + p.index) * 0.08;
        } else {
          rm.opacity = 0.1;
        }
      }

      // Ultimate cooldown
      if (simUltimateCd > 0) {
        simUltimateCd = Math.max(0, simUltimateCd - dt);
        cdSyncAccum += rawDt;
        if (cdSyncAccum > 0.15 || simUltimateCd === 0) {
          cdSyncAccum = 0;
          setUltimateCd(Math.ceil(simUltimateCd));
        }
      }

      // Wave spawner
      if (simWaveActive && !simGameOver) {
        if (spawnQueue.length > 0) {
          spawnTimer -= dt;
          if (spawnTimer <= 0) {
            const next = spawnQueue.shift()!;
            spawnTimer = next.delay;
            const spec = ENEMY_SPECS[next.type];
            const meshObj = buildEnemyMesh(next.type);
            const pos = samplePath(0);
            meshObj.group.position.set(pos.x, 0, pos.z);
            meshObj.group.rotation.y = pos.yaw;
            scene.add(meshObj.group);
            const maxHp = Math.round(spec.hp * next.hpScale);
            enemies.push({
              id: enemyIdSeq++,
              type: next.type,
              dist: 0,
              x: pos.x,
              z: pos.z,
              hp: maxHp,
              maxHp,
              speed: spec.speed,
              slowTimer: 0,
              slowFactor: 1,
              bobPhase: Math.random() * Math.PI * 2,
              dead: false,
              reachedEnd: false,
              meshObj,
            });
          }
        } else if (enemies.every((e) => e.dead || e.reachedEnd)) {
          simWaveActive = false;
          setWaveActive(false);
          if (simWave >= TOTAL_WAVES) {
            finishGame(true);
          } else {
            const bonus = 30 + simWave * 10;
            simGold += bonus;
            simScore += 100 * simWave;
            setGold(simGold);
            setScore(simScore);
            setWaveBanner(`ผ่านเวฟ ${simWave}! รับโบนัส +${bonus}G`);
            soundEngine.playCastle();
          }
        }
      }

      // Update enemies
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        if (e.dead || e.reachedEnd) {
          enemies.splice(i, 1);
          continue;
        }
        if (e.slowTimer > 0) {
          e.slowTimer -= dt;
          if (e.slowTimer <= 0) {
            e.slowFactor = 1;
            for (const mat of e.meshObj.bodyMaterials) mat.emissive.setHex(0x000000);
          }
        }
        e.dist += e.speed * e.slowFactor * dt;
        if (e.dist >= TOTAL_PATH_LENGTH) {
          e.reachedEnd = true;
          scene.remove(e.meshObj.group);
          disposeSubtree(e.meshObj.group);
          const cost = ENEMY_SPECS[e.type].lifeCost;
          simLives = Math.max(0, simLives - cost);
          setLives(simLives);
          shakeTimer = 0.25;
          spawnShockwave(lastWp[0], lastWp[1], 1.8, 0xef4444, 0.4);
          soundEngine.playIllegal();
          if (simLives <= 0) {
            finishGame(false);
          }
          continue;
        }
        const sample = samplePath(e.dist);
        e.x = sample.x;
        e.z = sample.z;
        const bob = e.type === 'wisp' ? 0.16 * Math.sin(nowSec * 5 + e.bobPhase) : Math.abs(Math.sin(nowSec * 7 + e.bobPhase)) * 0.08;
        e.meshObj.group.position.set(sample.x, bob, sample.z);
        e.meshObj.group.rotation.y = sample.yaw;
        e.meshObj.hpBarGroup.quaternion.copy(camera.quaternion);
      }

      // Update towers (aiming, cooldown, firing)
      for (const p of platforms) {
        const t = p.tower;
        if (!t) continue;
        if (t.meshObj.orbitObj) {
          t.meshObj.orbitObj.rotation.y = nowSec * 1.9;
        }
        if (t.recoil > 0) {
          t.recoil = Math.max(0, t.recoil - dt * 4);
          t.meshObj.turret.scale.set(1 + t.recoil * 0.06, 1 - t.recoil * 0.08, 1 + t.recoil * 0.06);
        }
        const stats = getHeroStats(t.type, t.level);
        const fireRate = t.hasted ? stats.fireRate * 1.25 : stats.fireRate;
        t.cooldown = Math.max(0, t.cooldown - dt);

        if (t.cooldown > 0 || simGameOver) continue;

        // Target furthest enemy along lane within range
        let best: ActiveEnemy | null = null;
        let maxDist = -1;
        for (const e of enemies) {
          if (e.dead || e.reachedEnd) continue;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d <= stats.range && e.dist > maxDist) {
            maxDist = e.dist;
            best = e;
          }
        }
        if (!best) continue;

        // Rotate hero turret smoothly to target
        const angle = Math.atan2(best.x - p.x, best.z - p.z);
        t.meshObj.turret.rotation.y = angle;
        t.cooldown = 1 / fireRate;
        t.recoil = 1;

        const cfg = HERO_CONFIGS[t.type];
        const muzzle = new THREE.Vector3(p.x, PLATFORM_TOP_Y + 0.9, p.z);

        if (t.type === 'paladin') {
          // Instant radiant lightning strike + chain bounce!
          const hitSet = new Set<number>([best.id]);
          const targetPos = new THREE.Vector3(best.x, 0.75, best.z);
          spawnLightningBeam(muzzle, targetPos, 0x38bdf8);
          damageEnemy(best, stats.damage);

          let prevPos = targetPos;
          for (let c = 0; c < cfg.chainCount; c++) {
            let nextChain: ActiveEnemy | null = null;
            let nearest = 2.8;
            for (const o of enemies) {
              if (o.dead || o.reachedEnd || hitSet.has(o.id)) continue;
              const d = Math.hypot(o.x - prevPos.x, o.z - prevPos.z);
              if (d < nearest) {
                nearest = d;
                nextChain = o;
              }
            }
            if (!nextChain) break;
            hitSet.add(nextChain.id);
            const nPos = new THREE.Vector3(nextChain.x, 0.75, nextChain.z);
            spawnLightningBeam(prevPos, nPos, 0x7dd3fc);
            damageEnemy(nextChain, Math.round(stats.damage * 0.72));
            prevPos = nPos;
          }
        } else {
          // Launch projectile
          const projMesh = new THREE.Mesh(
            sharedProjGeo,
            new THREE.MeshBasicMaterial({ color: cfg.colorNum })
          );
          if (t.type === 'cannon') projMesh.scale.setScalar(1.55);
          if (t.type === 'archer') projMesh.scale.set(0.7, 0.7, 1.8);
          projMesh.position.copy(muzzle);
          scene.add(projMesh);

          projectiles.push({
            mesh: projMesh,
            from: muzzle.clone(),
            targetId: best.id,
            lastTargetPos: new THREE.Vector3(best.x, 0.65, best.z),
            progress: 0,
            duration: t.type === 'cannon' ? 0.38 : t.type === 'mage' ? 0.28 : 0.18,
            arcHeight: t.type === 'cannon' ? 1.8 : 0.35,
            damage: stats.damage,
            splashRadius: cfg.splashRadius,
            slowFactor: cfg.slowFactor,
            slowDuration: cfg.slowDuration,
            chainCount: 0,
            color: cfg.colorNum,
          });
        }
      }

      // Update projectiles
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        const liveTarget = pr.targetId !== null ? enemies.find((e) => e.id === pr.targetId && !e.dead && !e.reachedEnd) : undefined;
        if (liveTarget) {
          pr.lastTargetPos.set(liveTarget.x, 0.65, liveTarget.z);
        }
        pr.progress += dt / pr.duration;
        if (pr.progress >= 1) {
          scene.remove(pr.mesh);
          (pr.mesh.material as THREE.Material).dispose();
          projectiles.splice(i, 1);

          if (pr.splashRadius > 0) {
            spawnShockwave(pr.lastTargetPos.x, pr.lastTargetPos.z, pr.splashRadius, pr.color, 0.32);
            spawnBurst(pr.lastTargetPos, pr.color, 6, 2.5);
            for (const e of enemies) {
              if (e.dead || e.reachedEnd) continue;
              if (Math.hypot(e.x - pr.lastTargetPos.x, e.z - pr.lastTargetPos.z) <= pr.splashRadius) {
                damageEnemy(e, pr.damage);
                if (pr.slowDuration > 0 && !e.dead) {
                  e.slowFactor = Math.min(e.slowFactor, pr.slowFactor);
                  e.slowTimer = Math.max(e.slowTimer, pr.slowDuration);
                  for (const mat of e.meshObj.bodyMaterials) mat.emissive.setHex(0x2e1065);
                }
              }
            }
          } else if (liveTarget) {
            damageEnemy(liveTarget, pr.damage);
            spawnBurst(pr.lastTargetPos, pr.color, 3, 1.8);
          }
          continue;
        }
        const t = pr.progress;
        pr.mesh.position.lerpVectors(pr.from, pr.lastTargetPos, t);
        pr.mesh.position.y += Math.sin(t * Math.PI) * pr.arcHeight;
        pr.mesh.lookAt(pr.lastTargetPos);
      }

      // Update falling meteors
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.elapsed += rawDt;
        const frac = Math.min(1, m.elapsed / m.duration);
        m.mesh.position.set(
          m.target.x - (1 - frac) * 1.6,
          12.5 * (1 - frac) + 0.35,
          m.target.z - (1 - frac) * 1.6
        );
        m.mesh.rotation.x += rawDt * 6;
        m.mesh.rotation.y += rawDt * 4;
        if (frac >= 1) {
          scene.remove(m.mesh);
          scene.remove(m.pillar);
          m.mesh.geometry.dispose();
          (m.mesh.material as THREE.Material).dispose();
          m.pillar.geometry.dispose();
          (m.pillar.material as THREE.Material).dispose();
          meteors.splice(i, 1);

          shakeTimer = 0.42;
          spawnShockwave(m.target.x, m.target.z, ULTIMATE_RADIUS * 1.15, 0xf97316, 0.52);
          spawnShockwave(m.target.x, m.target.z, ULTIMATE_RADIUS * 0.72, 0xfef08a, 0.38);
          spawnBurst(m.target, 0xf97316, 22, 5.6);
          soundEngine.playCapture();

          for (const e of enemies) {
            if (e.dead || e.reachedEnd) continue;
            if (Math.hypot(e.x - m.target.x, e.z - m.target.z) <= ULTIMATE_RADIUS) {
              damageEnemy(e, m.damage);
            }
          }
        }
      }

      // Update visual FX
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.life -= rawDt;
        if (sw.life <= 0) {
          scene.remove(sw.mesh);
          (sw.mesh.material as THREE.Material).dispose();
          shockwaves.splice(i, 1);
          continue;
        }
        const f = 1 - sw.life / sw.maxLife;
        const sc = sw.startScale + (sw.endScale - sw.startScale) * f;
        sw.mesh.scale.set(sc, sc, 1);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - f) * 0.78;
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life -= rawDt;
        if (pt.life <= 0) {
          scene.remove(pt.mesh);
          particles.splice(i, 1);
          continue;
        }
        pt.vel.y -= 9.5 * rawDt;
        pt.mesh.position.addScaledVector(pt.vel, rawDt);
        pt.mesh.scale.setScalar(Math.max(0.01, pt.life / pt.maxLife));
      }

      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i];
        b.life -= rawDt;
        if (b.life <= 0) {
          scene.remove(b.line);
          b.line.geometry.dispose();
          (b.line.material as THREE.Material).dispose();
          beams.splice(i, 1);
          continue;
        }
        (b.line.material as THREE.LineBasicMaterial).opacity = b.life / b.maxLife;
      }
    };

    let tdContextLost = false;
    const onTdContextLost = (e: Event) => {
      e.preventDefault();
      tdContextLost = true;
    };
    const onTdContextRestored = () => {
      tdContextLost = false;
      lastTime = performance.now();
    };
    renderer.domElement.addEventListener('webglcontextlost', onTdContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onTdContextRestored);

    const tick = () => {
      if (disposed) return;

      if (tdContextLost || document.hidden) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (isSoftwareGl && fence && typeof gl.clientWaitSync === 'function') {
        const status = gl.clientWaitSync(fence, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        gl.deleteSync(fence);
        fence = null;
      }

      const now = performance.now();
      const rawDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      stepSimulation(rawDt, now * 0.001);

      if (!boardLockedRef.current) {
        controls.update();
      }
      if (shakeTimer > 0) {
        shakeTimer = Math.max(0, shakeTimer - rawDt);
        baseCamOffset.set(
          (Math.random() - 0.5) * 0.28 * shakeTimer * 2,
          (Math.random() - 0.5) * 0.22 * shakeTimer * 2,
          0
        );
        camera.position.add(baseCamOffset);
        renderer.render(scene, camera);
        camera.position.sub(baseCamOffset);
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl && typeof gl.fenceSync === 'function') {
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (fence && typeof gl.deleteSync === 'function') {
        gl.deleteSync(fence);
        fence = null;
      }
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onTdContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onTdContextRestored);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      envRT.dispose();
      courtyardTex.dispose();
      roadTex.dispose();
      platformTex.dispose();
      sharedParticleGeo.dispose();
      sharedProjGeo.dispose();
      sharedRingGeo.dispose();
      burstMaterialCache.forEach((m) => m.dispose());
      burstMaterialCache.clear();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [restartTick]);

  return (
    <div className="fixed inset-0 z-10 overflow-hidden bg-[#14111f]">
      {/* Full-viewport Three.js Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Compact Top Status Strip (safe-area aware) */}
      <div
        className="pointer-events-none fixed left-0 right-0 z-20 flex items-center justify-between gap-2 px-2.5 sm:px-4"
        style={{ top: 'max(0.45rem, env(safe-area-inset-top))' }}
      >
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-[#11131b]/88 border border-white/12 px-2.5 py-1.5 shadow-lg">
          <div className="flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-[#a855f7]" />
            <span className="font-display text-xs sm:text-sm font-bold text-[#f6f1e6] hidden sm:inline">
              Realm Defense
            </span>
          </div>
          <div className="h-4 w-px bg-white/12 hidden sm:block" />
          <div className="flex items-center gap-3 text-xs font-mono-num">
            <span className="flex items-center gap-1 text-[#d4af53]" title="เวฟ">
              <Swords className="w-3.5 h-3.5" />
              {wave}/{TOTAL_WAVES}
            </span>
            <span className="flex items-center gap-1 text-[#fb7185]" title="พลังชีวิตคริสตัล">
              <Heart className="w-3.5 h-3.5 fill-current" />
              {lives}
            </span>
            <span className="flex items-center gap-1 text-[#fbbf24]" title="ทองสำหรับวาง/อัปเกรด">
              <Coins className="w-3.5 h-3.5" />
              {gold}
            </span>
            <span className="hidden md:flex items-center gap-1 text-[#38bdf8]" title="คะแนน">
              <Sparkles className="w-3.5 h-3.5" />
              {score}
              {bestScore !== undefined && (
                <span className="text-[10px] text-[#9e978a] ml-1">(สถิติ {bestScore})</span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Slim Right-Edge Action Rail (keeps center battlefield completely clear) */}
      <div
        className="pointer-events-auto fixed top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5"
        style={{ right: 'max(0.3rem, env(safe-area-inset-right))' }}
      >
        <button
          type="button"
          onClick={handleToggleLock}
          title="ล็อคมุมกระดาน (L)"
          className={`flex flex-col items-center justify-center w-9 sm:w-10 py-2 rounded-xl border shadow-lg transition-colors cursor-pointer ${
            boardLocked
              ? 'bg-[#d4af53] border-[#f5d27a] text-[#111318]'
              : 'bg-[#11131b]/86 border-white/15 text-[#d9d2c4] hover:border-[#d4af53]/50'
          }`}
        >
          {boardLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          <span className="text-[8px] font-bold mt-0.5">{boardLocked ? 'ล็อค' : 'อิสระ'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSpeedMult((s) => (s === 1 ? 2 : 1))}
          title="สลับความเร็ว"
          className={`flex items-center justify-center w-9 sm:w-10 h-9 rounded-xl border text-[11px] font-bold font-mono-num shadow-lg transition-colors cursor-pointer ${
            speedMult === 2
              ? 'bg-[#a855f7] border-[#d8b4fe] text-white'
              : 'bg-[#11131b]/86 border-white/15 text-[#d9d2c4] hover:border-[#a855f7]/50'
          }`}
        >
          {speedMult}×
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          className="flex items-center justify-center w-9 sm:w-10 h-9 rounded-xl bg-[#11131b]/86 border border-white/15 hover:border-white/35 text-[#d9d2c4] shadow-lg transition-colors cursor-pointer"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5 text-[#f87171]" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={handleRestart}
          title="เริ่มใหม่"
          className="flex items-center justify-center w-9 sm:w-10 h-9 rounded-xl bg-[#11131b]/86 border border-white/15 hover:border-[#d4af53]/50 text-[#d9d2c4] shadow-lg transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onBackToMenu}
          title="กลับหน้าหลัก"
          className="flex items-center justify-center w-9 sm:w-10 h-9 rounded-xl bg-[#11131b]/86 border border-white/15 hover:border-white/35 text-[#d9d2c4] shadow-lg transition-colors cursor-pointer"
        >
          <Home className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Wave Announcement Banner */}
      {waveBanner && (
        <div
          className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-20"
          style={{ top: 'calc(max(0.45rem, env(safe-area-inset-top)) + 2.7rem)' }}
        >
          <div className="rounded-xl bg-[#161324]/92 border border-[#d4af53]/50 px-4 py-1.5 text-xs sm:text-sm font-bold text-[#f6f1e6] shadow-xl">
            {waveBanner}
          </div>
        </div>
      )}

      {/* Selected Hero Inspect / Upgrade / Sell Card */}
      {selectedTower && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-20 w-[92vw] max-w-md rounded-2xl bg-[#131521]/94 border border-[#d4af53]/45 p-3 shadow-2xl"
          style={{ bottom: 'calc(max(0.5rem, env(safe-area-inset-bottom)) + 5.2rem)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: HERO_CONFIGS[selectedTower.type].colorHex }}
              />
              <span className="text-sm font-bold text-[#f6f1e6] truncate">
                {HERO_CONFIGS[selectedTower.type].nameTh} · Lv.{selectedTower.level}
              </span>
              {selectedTower.hasted && (
                <span className="text-[10px] font-bold text-[#38bdf8]">+25% ความเร็ว</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => actionsRef.current.clearSelected()}
              className="rounded-lg p-1 text-[#9e978a] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 text-[11px] text-[#c7c0b4] mb-2.5 font-mono-num">
            <span>พลังโจมตี: {selectedTower.damage}</span>
            <span>ระยะ: {selectedTower.range}</span>
            <span>อัตรา: {selectedTower.fireRate}/วิ</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={selectedTower.upgradeCost === null || gold < selectedTower.upgradeCost}
              onClick={() => actionsRef.current.upgradeSelected()}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-3 text-xs font-bold transition-colors ${
                selectedTower.upgradeCost !== null && gold >= selectedTower.upgradeCost
                  ? 'bg-[#d4af53] text-[#111318] hover:bg-[#e3c267] cursor-pointer'
                  : 'bg-[#252836] text-[#7b756b] cursor-not-allowed'
              }`}
            >
              <ArrowUpCircle className="w-4 h-4" />
              <span>
                {selectedTower.upgradeCost === null
                  ? 'ระดับสูงสุด'
                  : `อัปเกรด (${selectedTower.upgradeCost}G)`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => actionsRef.current.sellSelected()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#3b1c24] hover:bg-[#4e222e] border border-[#fb7185]/35 py-2 px-3 text-xs font-bold text-[#fda4af] transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>ขาย (+{selectedTower.sellRefund}G)</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom Deployment & Command Dock (safe-area aware) */}
      <div
        className="pointer-events-none fixed left-0 right-0 z-20 flex justify-center px-2.5 sm:px-4"
        style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        <div className="pointer-events-auto flex flex-wrap sm:flex-nowrap items-stretch gap-1.5 sm:gap-2 max-w-4xl w-full rounded-2xl bg-[#11131b]/92 border border-white/12 p-1.5 sm:p-2 shadow-2xl">
          {/* 4 Hero Deployment Cards */}
          <div className="grid grid-cols-4 gap-1.5 flex-1 min-w-[260px]">
            {HERO_ORDER.map((id) => {
              const h = HERO_CONFIGS[id];
              const isSelected = !ultimateAiming && selectedHeroCard === id;
              const canAfford = gold >= h.cost;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSelectedHeroCard(id);
                    setUltimateAiming(false);
                    actionsRef.current.clearSelected();
                    soundEngine.playSelect();
                  }}
                  className={`flex flex-col items-start justify-between rounded-xl border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#1f2433] border-[#d4af53]'
                      : 'bg-[#171a24] border-white/8 hover:border-white/20'
                  } ${!canAfford ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between w-full gap-1">
                    <span
                      className="text-[11px] font-bold truncate"
                      style={{ color: isSelected ? '#f6f1e6' : h.colorHex }}
                    >
                      {h.nameTh}
                    </span>
                    <span className="hidden sm:inline text-[9px] font-mono-num text-[#8f897e]">
                      [{h.shortcut}]
                    </span>
                  </div>
                  <div className="flex items-center justify-between w-full mt-0.5">
                    <span className="text-[9px] text-[#9e978a] truncate hidden md:inline">
                      {h.roleTh}
                    </span>
                    <span
                      className={`text-[11px] font-bold font-mono-num ${
                        canAfford ? 'text-[#fbbf24]' : 'text-[#fb7185]'
                      }`}
                    >
                      {h.cost}G
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Ultimate Skill & Next Wave Button */}
          <div className="flex items-stretch gap-1.5 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleUltimateClick}
              disabled={ultimateCd > 0}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-colors ${
                ultimateCd > 0
                  ? 'bg-[#1c1f2b] border-white/8 text-[#7a756c] cursor-not-allowed'
                  : ultimateAiming
                    ? 'bg-[#ea580c] border-[#fdba74] text-white cursor-pointer'
                    : 'bg-[#3b1d14] border-[#f97316]/60 text-[#fdba74] hover:bg-[#522719] cursor-pointer'
              }`}
              title="สกิลอุกกาบาตพิพากษา (Spacebar)"
            >
              {ultimateAiming ? (
                <Crosshair className="w-4 h-4" />
              ) : (
                <Flame className="w-4 h-4" />
              )}
              <span>
                {ultimateCd > 0
                  ? `อุกกาบาต (${ultimateCd}วิ)`
                  : ultimateAiming
                    ? 'คลิกพื้นเพื่อยิง'
                    : 'อุกกาบาต'}
              </span>
            </button>

            {!waveActive && wave < TOTAL_WAVES && (
              <button
                type="button"
                onClick={() => actionsRef.current.startNextWave()}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-xl bg-[#d4af53] hover:bg-[#e5c266] px-3.5 py-2 text-xs font-bold text-[#111318] transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>เริ่มเวฟ {wave + 1}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
