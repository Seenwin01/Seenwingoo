/**
 * The activity park on the lawn north of the gate plaza: a tiled square with the board-game tables, a Lanna
 * pavilion (sala), benches, Lanna lanterns strung between poles, flower planters, an entrance arch, a takraw ball
 * with a little goal for the cat to kick, and a victory drum (กลองสะบัดชัย) to beat.
 *
 * Placement is found on the real map: the nearest clear lawn (no buildings, roads, pavements, plaza or water).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionGrid } from './cityGeometry';

export interface Seat { x: number; z: number; y: number; yaw: number }
export interface Park {
  group: THREE.Group;
  centre: THREE.Vector2;
  /** world positions for the board-game tables */
  tables: THREE.Vector2[];
  seats: Seat[];
  drum: THREE.Vector2;
  arch: THREE.Vector3;
  hit(x: number, z: number, r: number): boolean;
  /** pad height at (x, z), or null off the pad */
  ground(x: number, z: number): number | null;
  update(dt: number, cat: THREE.Vector3): void;
  /** load Rapier and switch the ball to real rigid-body physics (falls back to the simple model if it fails) */
  usePhysics(): Promise<boolean>;
  readonly physics: () => boolean;
  beat(): void;
  setNight(k: number): void;
  onKick: ((strength: number) => void) | null;
  onGoal: ((goals: number, x: number, z: number) => void) | null;
  stats: () => { goals: number; ball: number[]; kicks: number };
}

const W = 18, L = 24; // pad size (m): W across, L along the park
const PAD_Y = 0.045;

/** Find the nearest clear lawn rectangle (either orientation) to `from`. */
export function findClearing(grid: CollisionGrid, ground: (x: number, z: number) => number, inPlaza: (x: number, z: number) => boolean, from: THREE.Vector2, prefer: THREE.Vector2 | null) {
  const clear = (x: number, z: number) => !grid.blocked(x, z, 0.6) && !grid.onRoad(x, z) && !grid.inWater(x, z) && !inPlaza(x, z) && ground(x, z) < 0.05;
  let best: { x: number; z: number; along: 'x' | 'z'; score: number } | null = null;
  const cand: Array<[number, number, number]> = [];
  for (let dz = -90; dz <= 90; dz += 2) for (let dx = -90; dx <= 90; dx += 2) { const d = Math.hypot(dx, dz); if (d <= 95) cand.push([dx, dz, d]); }
  cand.sort((a, b) => a[2] - b[2]);
  for (const [dx, dz, d] of cand) {
    const cx = from.x + dx, cz = from.y + dz;
    if (best && d > best.score) break;
    for (const along of ['z', 'x'] as const) {
      const hx = (along === 'z' ? W : L) / 2 + 0.8, hz = (along === 'z' ? L : W) / 2 + 0.8;
      let ok = true;
      for (let sx = -hx; sx <= hx && ok; sx += 1.5) for (let sz = -hz; sz <= hz && ok; sz += 1.5) if (!clear(cx + sx, cz + sz)) ok = false;
      if (!ok) continue;
      // nearer to the player's start is better; a little pull towards the preferred side (the plaza)
      // and 'up' on the map (north, -z) is where the player looks from the start: south of the start costs extra
      const score = d + (prefer ? Math.hypot(cx - prefer.x, cz - prefer.y) * 0.3 : 0) + Math.max(0, cz - from.y) * 0.6;
      if (!best || score < best.score) best = { x: cx, z: cz, along, score };
    }
  }
  return best;
}

// ---- small geometry helpers (vertex-coloured, merged) -------------------------------------------------------
function coloured(g: THREE.BufferGeometry, col: string) {
  const c = new THREE.Color(col);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: string, ry = 0) =>
  coloured(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y + h / 2, z), col);
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, col: string, seg = 10) =>
  coloured(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z), col);
const ball = (r: number, x: number, y: number, z: number, col: string) => coloured(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), col);

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildPark(grid: CollisionGrid, ground: (x: number, z: number) => number, inPlaza: (x: number, z: number) => boolean,
  from: THREE.Vector2, plaza: [number, number, number] | null, high: boolean): Park | null {
  const spot = findClearing(grid, ground, inPlaza, from, plaza ? new THREE.Vector2(plaza[0], plaza[1]) : null);
  if (!spot) return null;
  const c = new THREE.Vector2(spot.x, spot.z);
  // the park's long axis; the entrance end faces the plaza (or the player's start)
  const target = plaza ? new THREE.Vector2(plaza[0], plaza[1]) : from;
  let az = spot.along === 'z' ? new THREE.Vector2(0, 1) : new THREE.Vector2(1, 0);
  if (az.dot(target.clone().sub(c)) > 0) az = az.negate(); // +z local points away from the entrance
  const yaw = Math.atan2(az.x, az.y);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const toWorld = (lx: number, lz: number) => new THREE.Vector2(c.x + lx * cos + lz * sin, c.y - lx * sin + lz * cos);
  const toLocal = (x: number, z: number) => { const dx = x - c.x, dz = z - c.y; return [dx * cos - dz * sin, dx * sin + dz * cos] as const; };

  const group = new THREE.Group();
  group.position.set(c.x, 0, c.y);
  group.rotation.y = yaw;
  group.userData.noTile = true;
  const parts: THREE.BufferGeometry[] = [];
  const solids: Array<[number, number, number]> = []; // local x, z, radius
  const seats: Seat[] = [];
  const seat = (lx: number, lz: number, faceLx: number, faceLz: number, y = PAD_Y) => {
    const w = toWorld(lx, lz);
    const fw = new THREE.Vector2(faceLx * cos + faceLz * sin, -faceLx * sin + faceLz * cos);
    seats.push({ x: w.x, z: w.y, y, yaw: Math.atan2(fw.x, fw.y) });
  };

  // ---- paving: terracotta tiles on the pad and a path to the plaza ----------------------------------------
  const tiles = canvasTex(256, 256, (g) => {
    g.fillStyle = '#b9735a'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const v = 0.88 + ((i * 7 + j * 13) % 5) * 0.04;
      g.fillStyle = `rgb(${Math.round(196 * v)},${Math.round(128 * v)},${Math.round(98 * v)})`;
      g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
    }
    g.strokeStyle = 'rgba(230,210,180,0.55)'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  }, true);
  const padMat = new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2), padMat);
  (pad.geometry.getAttribute('uv') as THREE.BufferAttribute).array.forEach((_, i, a) => { (a as Float32Array)[i] *= i % 2 ? L / 2 : W / 2; });
  pad.geometry.getAttribute('uv').needsUpdate = true;
  pad.position.y = PAD_Y;
  pad.receiveShadow = high;
  group.add(pad);
  // a border kerb of cream stone
  for (const s of [-1, 1]) { parts.push(box(W + 0.3, 0.12, 0.25, 0, 0, s * (L / 2 + 0.05), '#e3d9c4'), box(0.25, 0.12, L + 0.3, s * (W / 2 + 0.05), 0, 0, '#e3d9c4')); }
  // path from the entrance to the plaza edge
  let pathLen = 6;
  if (plaza) {
    const e = toWorld(0, -L / 2);
    pathLen = Math.max(2, Math.min(25, Math.hypot(e.x - plaza[0], e.y - plaza[1]) - plaza[2] + 1.5));
  }
  const path = new THREE.Mesh(new THREE.PlaneGeometry(3.2, pathLen).rotateX(-Math.PI / 2), padMat);
  (path.geometry.getAttribute('uv') as THREE.BufferAttribute).array.forEach((_, i, a) => { (a as Float32Array)[i] *= i % 2 ? pathLen / 2 : 1.6; });
  path.position.set(0, PAD_Y - 0.005, -L / 2 - pathLen / 2);
  path.receiveShadow = high;
  group.add(path);

  // ---- entrance arch with the park's name ---------------------------------------------------------------
  const teak = '#6b4527', teakDark = '#4a2f1a', roofRed = '#9c2f22', gold = '#d8b25a';
  for (const s of [-1, 1]) { parts.push(box(0.28, 3.2, 0.28, s * 2.3, 0, -L / 2, teak)); solids.push([s * 2.3, -L / 2, 0.3]); }
  parts.push(box(5.4, 0.25, 0.4, 0, 3.2, -L / 2, teakDark), box(5.9, 0.12, 0.8, 0, 3.45, -L / 2, roofRed));
  const archTex = canvasTex(512, 96, (g) => {
    g.fillStyle = '#5a3820'; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = gold; g.lineWidth = 5; g.strokeRect(5, 5, 502, 86);
    g.fillStyle = '#f5e3b0'; g.font = '700 46px "Noto Sans Thai", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ลานกิจกรรม ประตูท่าแพ', 256, 50);
  });
  const archMat = new THREE.MeshStandardMaterial({ map: archTex, emissive: '#ffffff', emissiveMap: archTex, emissiveIntensity: 0.15 });
  for (const s of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.78), archMat);
    sign.position.set(0, 2.72, -L / 2 + s * 0.16);
    if (s < 0) sign.rotation.y = Math.PI;
    group.add(sign);
  }
  parts.push(box(4.4, 0.9, 0.2, 0, 2.27, -L / 2, teakDark));

  // ---- board-game tables: stools around each (the tables themselves are the game kiosks) -------------------
  const tableLocal: Array<[number, number]> = [[-3.6, -8], [3.6, -8], [-3.6, -3], [3.6, -3]];
  tableLocal.forEach(([tx, tz], i) => {
    for (const s of [-1, 1]) {
      parts.push(cyl(0.2, 0.17, 0.08, tx + s * 1.05, 0.38, tz, '#8a5a36', 12), cyl(0.05, 0.07, 0.38, tx + s * 1.05, 0, tz, teakDark));
      // someone playing at two of the four tables
      if ((i === 0 && s < 0) || (i === 3 && s > 0)) seat(tx + s * 1.05, tz, -s, 0);
    }
    solids.push([tx, tz, 0.85]);
  });

  // ---- Lanna sala (pavilion) with benches ------------------------------------------------------------------
  const sx = -4.2, sz = 5.2, sw = 5.2, sd = 4.2;
  parts.push(box(sw + 0.4, 0.22, sd + 0.4, sx, 0, sz, '#cdbfa7'));
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push(box(0.22, 2.55, 0.22, sx + (px * sw) / 2, 0.22, sz + (pz * sd) / 2, teak));
    solids.push([sx + (px * sw) / 2, sz + (pz * sd) / 2, 0.22]);
  }
  parts.push(box(sw + 0.3, 0.2, sd + 0.3, sx, 2.75, sz, teakDark));
  // two-tier gabled roof (ridge along local z), red tiles with gold finials
  const roof = (y: number, halfW: number, len: number, rise: number) => {
    const g = new THREE.BufferGeometry();
    const v = [
      -halfW, 0, -len / 2, 0, rise, -len / 2, 0, rise, len / 2, -halfW, 0, -len / 2, 0, rise, len / 2, -halfW, 0, len / 2,
      halfW, 0, -len / 2, halfW, 0, len / 2, 0, rise, len / 2, halfW, 0, -len / 2, 0, rise, len / 2, 0, rise, -len / 2,
      -halfW, 0, -len / 2, halfW, 0, -len / 2, 0, rise, -len / 2, -halfW, 0, len / 2, 0, rise, len / 2, halfW, 0, len / 2,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return coloured(g.translate(sx, y, sz), roofRed);
  };
  parts.push(roof(2.95, sw / 2 + 0.9, sd + 1.2, 1.1), roof(3.55, sw / 2 - 0.3, sd - 0.4, 0.9));
  parts.push(box(0.08, 0.6, 0.08, sx, 4.4, sz - (sd - 0.4) / 2, gold), box(0.08, 0.6, 0.08, sx, 4.4, sz + (sd - 0.4) / 2, gold));
  for (const s of [-1, 1]) {
    const bx = sx + s * (sw / 2 - 0.55);
    parts.push(box(0.5, 0.08, sd - 0.9, bx, 0.62, sz, '#8a5a36'), box(0.08, 0.5, sd - 0.9, bx + s * 0.22, 0.62, sz, '#7a4d2d'));
    for (const lz of [-0.9, 0, 0.9]) parts.push(box(0.06, 0.4, 0.06, bx, 0.22, sz + lz * 1.4, teakDark));
    seat(bx, sz - 0.8, -s, 0, 0.22 + PAD_Y);
    if (s > 0) seat(bx, sz + 0.9, -s, 0, 0.22 + PAD_Y);
  }

  // ---- benches along the long edges, facing in -----------------------------------------------------------
  for (const [bx, bz] of [[-8.0, -7], [8.0, -7], [8.0, 2], [8.0, 7]] as Array<[number, number]>) {
    const s = bx < 0 ? 1 : -1; // facing direction (local x)
    parts.push(box(0.45, 0.07, 1.9, bx, 0.42, bz, '#9b6a3f'), box(0.07, 0.45, 1.9, bx - s * 0.22, 0.49, bz, '#8a5a36'));
    for (const e of [-0.8, 0.8]) parts.push(box(0.4, 0.42, 0.07, bx, 0, bz + e, '#3c3c3c'));
    solids.push([bx, bz - 0.55, 0.45], [bx, bz + 0.55, 0.45]);
    seat(bx, bz - 0.45, s, 0);
  }

  // ---- flower planters in the corners and by the entrance ------------------------------------------------
  const flowers = ['#e8455a', '#f2b233', '#f7f0f0', '#d96bb5', '#f07d2c'];
  const planter = (px: number, pz: number, k: number) => {
    parts.push(box(1.2, 0.5, 1.2, px, 0, pz, '#c9b79a'), box(1.05, 0.08, 1.05, px, 0.5, pz, '#5a3e27'));
    for (let i = 0; i < 9; i++) {
      const fx = px - 0.35 + (i % 3) * 0.35, fz = pz - 0.35 + Math.floor(i / 3) * 0.35;
      parts.push(ball(0.2, fx, 0.72, fz, '#3f7a33'), ball(0.09, fx + 0.05, 0.86, fz - 0.03, flowers[(i + k) % flowers.length]));
    }
    solids.push([px, pz, 0.8]);
  };
  planter(-8.0, -11, 0); planter(8.0, -11, 1); planter(-8.0, 11, 2); planter(8.0, 11, 3); planter(-3.6, -11.2, 4); planter(3.6, -11.2, 0);

  // ---- takraw corner: a little goal and a rattan ball ----------------------------------------------------
  const gx = 4.6, gz = L / 2 - 1.2, gw = 3.0, gh = 1.5;
  for (const s of [-1, 1]) { parts.push(box(0.1, gh, 0.1, gx + (s * gw) / 2, 0, gz, '#f2f2f2'), box(0.08, 0.08, 0.9, gx + (s * gw) / 2, gh - 0.04, gz + 0.45, '#f2f2f2')); solids.push([gx + (s * gw) / 2, gz, 0.15]); }
  parts.push(box(gw + 0.1, 0.1, 0.1, gx, gh, gz, '#f2f2f2'));
  const net = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), new THREE.MeshStandardMaterial({
    map: canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2; for (let i = 0; i <= 64; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.moveTo(0, i); g.lineTo(64, i); g.stroke(); } }, true),
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
  }));
  (net.material as THREE.MeshStandardMaterial).map!.repeat.set(4, 2);
  net.position.set(gx, gh / 2, gz + 0.9);
  group.add(net);
  // a painted penalty spot and a rattan ball
  parts.push(coloured(new THREE.CircleGeometry(0.18, 16).rotateX(-Math.PI / 2).translate(gx, PAD_Y + 0.005, gz - 6), '#f4f0e6'));
  const weave = canvasTex(64, 64, (g) => {
    g.fillStyle = '#c99a52'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#8a6330'; g.lineWidth = 3;
    for (let i = -64; i < 128; i += 11) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
  }, true);
  const BR = 0.16;
  const ballMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(BR, 2), new THREE.MeshStandardMaterial({ map: weave, roughness: 0.7 }));
  ballMesh.castShadow = high;
  scene2World(ballMesh);
  const home = new THREE.Vector2(gx, gz - 6);
  const bp = home.clone(), bv = new THREE.Vector2();
  let by = 0, bvy = 0, goals = 0, kicks = 0, resetT = 0, kickCool = 0;

  // ---- the victory drum on a stand -----------------------------------------------------------------------
  const dx = -7.3, dz = 0.2;
  parts.push(box(1.3, 0.55, 0.9, dx, 0, dz, teakDark));
  const drumBody = cyl(0.42, 0.42, 1.2, 0, 0, 0, '#a2311f', 20);
  drumBody.rotateZ(Math.PI / 2).translate(dx, 0.98, dz);
  parts.push(drumBody);
  for (const s of [-1, 1]) parts.push(coloured(new THREE.CircleGeometry(0.4, 20).rotateY((s * Math.PI) / 2).translate(dx + s * 0.61, 0.98, dz), '#e9dcc0'));
  parts.push(cyl(0.44, 0.44, 0.06, 0, 0, 0, gold, 20).rotateZ(Math.PI / 2).translate(dx - 0.5, 0.98, dz), cyl(0.44, 0.44, 0.06, 0, 0, 0, gold, 20).rotateZ(Math.PI / 2).translate(dx + 0.5, 0.98, dz));
  solids.push([dx, dz, 0.75]);
  const drumWorld = toWorld(dx + 0.95, dz);
  let drumT = 0;

  // ---- lantern poles and strings of Lanna lanterns -------------------------------------------------------
  const poles: Array<[number, number]> = [[-8.7, -11.6], [8.7, -11.6], [-8.7, 0], [8.7, 0], [-8.7, 11.6], [8.7, 11.6]];
  for (const [px, pz] of poles) { parts.push(cyl(0.07, 0.09, 4.2, px, 0, pz, '#3a3a3a', 8), box(0.3, 0.06, 0.3, px, 4.2, pz, '#3a3a3a')); solids.push([px, pz, 0.15]); }
  const lanternGeos: THREE.BufferGeometry[] = [];
  const lanternCols = ['#e03a2e', '#f29b2a', '#f6d14b', '#e03a2e', '#ffffff'];
  const string = (a: [number, number], b: [number, number]) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / 1.4);
    const wire: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; wire.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, 4.15 - Math.sin(t * Math.PI) * 0.7, a[1] + (b[1] - a[1]) * t)); }
    parts.push(coloured(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 24, 0.012, 3), '#2a2a2a'));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = 4.15 - Math.sin(t * Math.PI) * 0.7 - 0.2;
      lanternGeos.push(coloured(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 8).translate(x, y, z), lanternCols[(i + Math.round(a[1])) % lanternCols.length]));
      lanternGeos.push(coloured(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 4).translate(x, y - 0.25, z), '#f2c14e'));
    }
  };
  string(poles[0], poles[1]); string(poles[2], poles[3]); string(poles[4], poles[5]);
  string(poles[0], poles[3]); string(poles[1], poles[2]); string(poles[2], poles[5]); string(poles[3], poles[4]);
  const lanternMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.05 });
  lanternMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;'); };
  const lanterns = new THREE.Mesh(mergeGeometries(lanternGeos), lanternMat);
  group.add(lanterns);

  // ---- all the static wood, stone and metal in one mesh ----------------------------------------------------
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
  const props = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), propMat);
  props.castShadow = high; props.receiveShadow = high;
  group.add(props);

  // the ball lives in world space (it rolls across the pad)
  function scene2World(m: THREE.Mesh) { m.userData.world = true; }
  const ballRoot = new THREE.Group();
  ballRoot.add(ballMesh);
  const outer = new THREE.Group();
  outer.userData.noTile = true;
  outer.add(group, ballRoot);

  const worldSolids = solids.map(([lx, lz, r]) => { const w = toWorld(lx, lz); return [w.x, w.y, r] as [number, number, number]; });
  const placeBall = () => { const w = toWorld(bp.x, bp.y); ballRoot.position.set(w.x, PAD_Y + BR + by, w.y); };
  placeBall();
  let lastCat: THREE.Vector2 | null = null;

  // ---- Rapier rigid-body physics for the ball (park-local frame: x across, z along, y up) -------------------
  type RapierMod = typeof import('@dimforge/rapier3d-compat');
  let phys: { R: RapierMod; world: InstanceType<RapierMod['World']>; ball: import('@dimforge/rapier3d-compat').RigidBody; cat: import('@dimforge/rapier3d-compat').RigidBody } | null = null;
  let physLoading: Promise<boolean> | null = null;
  const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const usePhysics = () => {
    if (physLoading) return physLoading;
    physLoading = (async () => {
      try {
        const R = (await import('@dimforge/rapier3d-compat')).default as unknown as RapierMod;
        await (R as unknown as { init: () => Promise<void> }).init();
        const world = new R.World({ x: 0, y: -9.81, z: 0 });
        const fixed = (d: import('@dimforge/rapier3d-compat').ColliderDesc, x: number, y: number, z: number, rest = 0.45) => world.createCollider(d.setTranslation(x, y, z).setRestitution(rest).setFriction(0.7));
        fixed(R.ColliderDesc.cuboid(W / 2 + 1, 0.1, L / 2 + 1), 0, PAD_Y - 0.1, 0, 0.5);
        // low kerb walls round the pad keep the ball in play
        fixed(R.ColliderDesc.cuboid(0.1, 0.35, L / 2), W / 2 + 0.1, 0.35, 0); fixed(R.ColliderDesc.cuboid(0.1, 0.35, L / 2), -W / 2 - 0.1, 0.35, 0);
        fixed(R.ColliderDesc.cuboid(W / 2, 0.35, 0.1), 0, 0.35, L / 2 + 0.1); fixed(R.ColliderDesc.cuboid(W / 2, 0.35, 0.1), 0, 0.35, -L / 2 - 0.1);
        for (const [sx2, sz2, sr] of solids) fixed(R.ColliderDesc.cylinder(0.7, sr), sx2, 0.7, sz2, 0.3);
        // the goal: net at the back and sides (a bit springy), crossbar
        fixed(R.ColliderDesc.cuboid(gw / 2, gh / 2, 0.03), gx, gh / 2, gz + 0.9, 0.15);
        for (const sgn of [-1, 1]) fixed(R.ColliderDesc.cuboid(0.03, gh / 2, 0.45), gx + (sgn * gw) / 2, gh / 2, gz + 0.45, 0.15);
        fixed(R.ColliderDesc.cuboid(gw / 2, 0.05, 0.05), gx, gh, gz, 0.4);
        // the rattan ball: light and bouncy
        const ball = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(home.x, PAD_Y + BR + 0.01, home.y).setLinearDamping(0.45).setAngularDamping(0.6).setCcdEnabled(true));
        world.createCollider(R.ColliderDesc.ball(BR).setDensity(12).setRestitution(0.62).setFriction(0.5), ball);
        // the cat: a kinematic ball that shoves the takraw ball as it walks
        const catB = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -5, 0));
        world.createCollider(R.ColliderDesc.ball(0.26), catB);
        phys = { R, world, ball, cat: catB };
        return true;
      } catch (e) {
        console.warn('Rapier failed, simple ball physics', e);
        return false;
      }
    })();
    return physLoading;
  };

  const park: Park = {
    group: outer as unknown as THREE.Group,
    centre: c,
    tables: tableLocal.map(([x, z]) => toWorld(x, z)),
    seats,
    drum: drumWorld,
    arch: new THREE.Vector3(toWorld(0, -L / 2).x, 3.9, toWorld(0, -L / 2).y),
    hit(x, z, r) {
      for (const [sx2, sz2, sr] of worldSolids) if (Math.hypot(sx2 - x, sz2 - z) < sr + r) return true;
      return false;
    },
    ground(x, z) { const [lx, lz] = toLocal(x, z); return Math.abs(lx) <= W / 2 && Math.abs(lz) <= L / 2 ? PAD_Y : null; },
    onKick: null,
    onGoal: null,
    usePhysics,
    physics: () => !!phys,
    update(dt, cat) {
      dt = Math.min(dt, 0.05);
      const [clx, clz] = toLocal(cat.x, cat.z);
      const catL = new THREE.Vector2(clx, clz);
      const catV = lastCat ? catL.clone().sub(lastCat).divideScalar(Math.max(dt, 1e-3)) : new THREE.Vector2();
      lastCat = catL;
      kickCool -= dt;
      if (phys) {
        const { world, ball: rb, cat: cb } = phys;
        if (resetT > 0) { resetT -= dt; if (resetT <= 0) { rb.setTranslation({ x: home.x, y: PAD_Y + BR + 0.02, z: home.y }, true); rb.setLinvel({ x: 0, y: 0, z: 0 }, true); rb.setAngvel({ x: 0, y: 0, z: 0 }, true); } }
        cb.setNextKinematicTranslation({ x: clx, y: PAD_Y + 0.26, z: clz });
        // a proper kick when the cat runs into it (the kinematic shove alone is too gentle for a walking cat)
        const t0 = rb.translation();
        const off2 = new THREE.Vector2(t0.x - clx, t0.z - clz);
        if (off2.length() < BR + 0.36 && kickCool <= 0 && resetT <= 0 && t0.y < PAD_Y + 0.6) {
          const sp = Math.max(1.5, Math.min(9, catV.length() * 1.4));
          off2.normalize();
          rb.setLinvel({ x: off2.x * sp + catV.x * 0.3, y: Math.min(3.2, sp * 0.35), z: off2.y * sp + catV.y * 0.3 }, true);
          rb.setAngvel({ x: off2.y * sp * 4, y: (Math.random() - 0.5) * 4, z: -off2.x * sp * 4 }, true);
          kickCool = 0.25; kicks++;
          park.onKick?.(sp / 6);
        }
        world.timestep = dt;
        world.step();
        const t = rb.translation(), q = rb.rotation();
        bp.set(t.x, t.z); by = Math.max(0, t.y - PAD_Y - BR);
        const v = rb.linvel(); bv.set(v.x, v.z);
        if (resetT <= 0 && bp.y > gz && bp.y < gz + 0.9 && Math.abs(bp.x - gx) < gw / 2 - BR && by < gh) {
          goals++; resetT = 1.6;
          { const gw2 = toWorld(bp.x, bp.y); park.onGoal?.(goals, gw2.x, gw2.y); }
        }
        // stuck outside the pad somehow: bring it home
        if (Math.abs(bp.x) > W / 2 + 0.5 || Math.abs(bp.y) > L / 2 + 0.5 || t.y < -1) resetT = Math.max(resetT, 0.01);
        placeBall();
        ballMesh.quaternion.copy(yawQ).multiply(new THREE.Quaternion(q.x, q.y, q.z, q.w));
        if (drumT > 0) drumT -= dt;
        return;
      }
      if (resetT > 0) { resetT -= dt; if (resetT <= 0) { bp.copy(home); bv.set(0, 0); by = 0; bvy = 0; } }
      // the cat runs into the ball: kick it away, harder the faster it runs
      const off = bp.clone().sub(catL);
      const d = off.length();
      if (d < BR + 0.3 && kickCool <= 0 && resetT <= 0) {
        const sp = Math.max(1.5, Math.min(9, catV.length() * 1.4));
        off.normalize();
        bv.copy(off.multiplyScalar(sp)).add(catV.clone().multiplyScalar(0.3));
        bvy = Math.min(3.2, sp * 0.35);
        kickCool = 0.25; kicks++;
        park.onKick?.(sp / 6);
      }
      // roll, bounce, slow down
      bp.addScaledVector(bv, dt);
      bvy -= 9.8 * dt; by += bvy * dt;
      if (by < 0) { by = 0; bvy = Math.abs(bvy) > 0.6 ? -bvy * 0.45 : 0; }
      const fr = by > 0 ? 0.2 : 1.6;
      const spd = bv.length();
      if (spd > 0) bv.multiplyScalar(Math.max(0, spd - fr * dt) / spd);
      // goal: through the mouth, under the bar
      if (resetT <= 0 && bp.y > gz && bp.y < gz + 0.9 && Math.abs(bp.x - gx) < gw / 2 - BR && by < gh) {
        goals++; resetT = 1.6; bv.multiplyScalar(0.2);
        { const gw2 = toWorld(bp.x, bp.y); park.onGoal?.(goals, gw2.x, gw2.y); }
      }
      // the net and posts stop it; so does the pad's edge
      if (bp.y > gz + 0.9 - BR && Math.abs(bp.x - gx) < gw / 2) { bp.y = gz + 0.9 - BR; bv.y = -Math.abs(bv.y) * 0.3; }
      for (const [sxl, szl, sr] of solids) {
        const o = bp.clone().sub(new THREE.Vector2(sxl, szl));
        const od = o.length();
        if (od < sr + BR && od > 1e-4 && by < 1.2) { o.divideScalar(od); bp.set(sxl, szl).addScaledVector(o, sr + BR); const vn = bv.dot(o); if (vn < 0) bv.addScaledVector(o, -1.7 * vn); }
      }
      const hx = W / 2 - BR, hz = L / 2 - BR;
      if (Math.abs(bp.x) > hx) { bp.x = Math.sign(bp.x) * hx; bv.x *= -0.55; }
      if (Math.abs(bp.y) > hz) { bp.y = Math.sign(bp.y) * hz; bv.y *= -0.55; }
      placeBall();
      // roll the ball about the axis across its travel
      const travel = bv.length() * dt;
      if (travel > 1e-5) {
        const wv = new THREE.Vector3(bv.x * cos + bv.y * sin, 0, -bv.x * sin + bv.y * cos).normalize();
        ballMesh.rotateOnWorldAxis(new THREE.Vector3(wv.z, 0, -wv.x), travel / BR);
      }
      // drum skin wobble after a beat
      if (drumT > 0) drumT -= dt;
    },
    beat() { drumT = 0.4; },
    setNight(k) { lanternMat.emissiveIntensity = 0.05 + k * 1.6; archMat.emissiveIntensity = 0.15 + k * 0.6; },
    stats: () => ({ goals, ball: [Math.round(bp.x * 10) / 10, Math.round(bp.y * 10) / 10], kicks }),
  };
  return park;
}
