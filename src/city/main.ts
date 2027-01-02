import * as THREE from 'three';
import { Cat } from './cat';
import { buildCity, buildingTest, clipRoadsThroughBuildings, fitRoadsBetweenBuildings, roadBuildingOverlap, CollisionGrid, treeSpots, type BuiltCity, type CityData } from './cityGeometry';
import { buildTrees, loadHdriSky, loadPhotoSurfaces, WIND } from './photo';
import { dressTown, type Town } from './plaza';
import { Atmosphere, type TimeOfDay } from './atmos';
import { Crowd } from './people';
import { Traffic } from './vehicles';
import { CitySound } from './audio';
import { buildMarket, marketDefaultOn, type Market } from './market';
import { MarketUI } from './marketUi';
import { Business } from './business';
import { buildPark, type Park } from './activity';
import { Games } from './games';
import { Jobs } from './jobs';
import { installJobs2 } from './jobs2';
import { installLife } from './life';
import { cityFeel } from './events';
import { SaveSystem, startZone, resumeFor } from './save';
import { CityOnline } from './online';
import { STREETS, buildStreetKit } from './streetkit';
import { Fx } from './fx';
import { CameraRig } from './camrig';
import { COATS } from './catfur';
import { BusinessUI } from './businessUi';
import { wallet } from './wallet';
import { tileStatic } from './tiles';
import { buildStreetDetails } from './streets';
import { Dogs } from './dogs';
import { buildTemples } from './temples';
import { Signals } from './signals';
import { Clouds } from './clouds';
import { buildProps } from './props';
import { buildStreetSigns } from './signs';
import { KINDS as STALL_KINDS } from './market';
const STALL_LABEL: Record<string, string> = Object.fromEntries(Object.entries(STALL_KINDS).map(([k, v]) => [k, v.label]));
import { DustParticles, setupSky } from './realism';
import { makePost, type Post } from './post';

const AREA = startZone();
const DEBUG = new URLSearchParams(location.search).has('debug');

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

let quality: 'high' | 'low' = (() => {
  try {
    const saved = localStorage.getItem('city_quality');
    if (saved === 'high' || saved === 'low') return saved;
  } catch {
    // ignore
  }
  return isTouch ? 'low' : 'high';
})();

// ---------------------------------------------------------------------------
// No WebGL (hardware acceleration off, very old browser, some remote/VM browsers): explain instead of a blank page
// ---------------------------------------------------------------------------
(() => {
  let ok = false;
  try {
    const c = document.createElement('canvas');
    ok = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { ok = false; }
  if (ok) return;
  $('spinner').style.display = 'none';
  $('loadTitle').textContent = 'เบราว์เซอร์นี้เปิดกราฟิก 3 มิติ (WebGL) ไม่ได้';
  $('loadText').innerHTML = 'ลองเปิด <b>การเร่งความเร็วด้วยฮาร์ดแวร์</b> (Hardware acceleration) ในการตั้งค่าเบราว์เซอร์ แล้วเปิดหน้านี้ใหม่<br>หรือใช้ Chrome, Edge, Safari หรือ Firefox รุ่นล่าสุด<br>เกมกระดานในหน้าหลักยังเล่นได้ตามปกติ';
  const retry = $('retryBtn');
  retry.textContent = 'กลับหน้าเกม';
  retry.style.display = 'inline-block';
  retry.onclick = () => (location.href = '/');
  throw new Error('WebGL not available');
})();

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
// Some GPU drivers occasionally fail to validate a shader on a cold start (empty info log, the sky lighting goes
// black). It never repeats on a second try, so note it and reload the page once, quietly.
let shaderFailed = false;
renderer.debug.onShaderError = (gl, program, vs, fs) => {
  shaderFailed = true;
  console.warn('shader validate failed', gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));
};
renderer.info.autoReset = false; // counted per frame (several passes)
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.74;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
// late-afternoon haze: fog matches the sky near the horizon
scene.fog = new THREE.Fog('#d9d3c3', 140, 480);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1500);
const rig = new CameraRig(camera);
/** signs & table rings: drawn after ambient occlusion / grading so they stay crisp and true-colour */
const uiScene = new THREE.Scene();
// Physical sky, also baked into an environment map → image-based lighting & reflections ("HDRI sky")
const { sky: proceduralSky, sunDir } = setupSky(renderer, scene, 26, -62);
// Debug-only lighting overrides for tuning on real devices: ?debug=1&exp=0.8&env=0.6&bg=1&sunI=2.6&hemi=0.2
const tune = (() => {
  const q = new URLSearchParams(location.search);
  const num = (k: string) => (DEBUG && q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);
  return { exp: num('exp'), env: num('env'), bg: num('bg'), sunI: num('sunI'), hemi: num('hemi') };
})();
if (tune.exp !== null) renderer.toneMappingExposure = tune.exp;
const hemi = new THREE.HemisphereLight('#e8f1ff', '#7a6a4f', 0.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe2b8', 2.3);
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 400;
// shadows must start at the feet: a big normal offset pushes them away from whatever casts them (by
// offset / tan(sun elevation) — ~1–3 m for a person in the late afternoon). About one shadow-map texel
// (140 m / 2048 ≈ 0.07 m) is enough to keep the ground free of acne.
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = DEBUG && new URLSearchParams(location.search).has('nb') ? Number(new URLSearchParams(location.search).get('nb')) : 0.05;
sun.shadow.radius = 5; // soft shadow edges (PCF filtering)
scene.add(sun, sun.target);

// time of day, rain, and the soundscape
const atmos = new Atmosphere({ renderer, scene, sun, hemi, sky: proceduralSky, sunDir, high: quality === 'high' });
const sound = new CitySound();
const startSound = () => sound.start();
window.addEventListener('pointerdown', startSound);
window.addEventListener('keydown', startSound);
const TIMES: TimeOfDay[] = ['day', 'sunset', 'night'];
const TIME_LABEL: Record<TimeOfDay, string> = { day: '☀️ กลางวัน', sunset: '🌇 เย็น', night: '🌙 กลางคืน' };
function setTimeOfDay(t: TimeOfDay) {
  const fade = $('fade');
  fade.classList.add('on');
  setTimeout(() => { atmos.setTime(t); $('timeBtn').textContent = TIME_LABEL[t]; fade.classList.remove('on'); }, 260);
}
$('timeBtn').addEventListener('click', () => setTimeOfDay(TIMES[(TIMES.indexOf(atmos.time) + 1) % TIMES.length]));

// Sunday walking street: on by itself on Sunday evenings (Chiang Mai time); the player's own choice
// lasts 12 hours. ?market=1 / ?market=0 forces it (tests).
const MARKET_ON = (() => {
  const q = new URLSearchParams(location.search).get('market');
  if (q === '1') return true;
  if (q === '0') return false;
  try {
    const c = JSON.parse(localStorage.getItem('city_market') || 'null') as { on: boolean; until: number } | null;
    if (c && c.until > Date.now()) return c.on;
  } catch { /* ignore */ }
  return marketDefaultOn();
})();
$('marketBtn').textContent = MARKET_ON ? '🏮 ถนนคนเดิน: เปิด' : '🏮 ถนนคนเดิน: ปิด';
$('marketBtn').classList.toggle('on', MARKET_ON);
$('marketBtn').addEventListener('click', () => {
  try { localStorage.setItem('city_market', JSON.stringify({ on: !MARKET_ON, until: Date.now() + 12 * 3600 * 1000 })); } catch { /* ignore */ }
  const u = new URL(location.href);
  u.searchParams.delete('market');
  $('fade').classList.add('on');
  setTimeout(() => location.replace(u.toString()), 260);
});
$('rainBtn').addEventListener('click', () => { atmos.rain = !atmos.rain; $('rainBtn').classList.toggle('on', atmos.rain); $('rainBtn').textContent = atmos.rain ? '🌧 ฝนตก' : '🌤 ฝนหยุด'; });
$('soundBtn').addEventListener('click', () => { sound.start(); sound.setMuted(!sound.muted); $('soundBtn').textContent = sound.muted ? '🔇' : '🔊'; });
let lastFlying = 0;
let justLanded = 0;

// Post-processing (high detail only): tone mapping → film colour grade.
// Ambient occlusion is baked into the geometry instead (free at runtime; screen-space AO halved
// the frame rate on integrated laptop GPUs).
let composer: Post | null = null;
function setupComposer() {
  // economy detail on a computer still gets bloom and the film grade (one merged pass: cheap);
  // phones in economy render straight to the screen
  if (quality !== 'high' && isTouch) return;
  composer = makePost(renderer, scene, uiScene, camera, { ao: quality === 'high', smaa: quality === 'high' && !isTouch });
}

// particles (three.quarks): steam, rain splashes, confetti, drum dust, coin sparkle
const fx = new Fx(scene, quality === 'high');
const clouds = new Clouds();
scene.add(clouds.mesh);
const dust = new DustParticles();
scene.add(dust.points);

function applyQuality() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.5 : 1));
  renderer.shadowMap.enabled = quality === 'high';
  sun.castShadow = quality === 'high';
  (scene.fog as THREE.Fog).far = quality === 'high' ? 480 : 320;
  camera.far = quality === 'high' ? 520 : 360;
  camera.updateProjectionMatrix();
  $('qualityBtn').textContent = 'รายละเอียด: ' + (quality === 'high' ? 'สูง' : 'ประหยัด');
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.material) (m.material as THREE.Material).needsUpdate = true;
  });
  resize();
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer?.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------------
// Loading city data from the Worker
// ---------------------------------------------------------------------------
async function loadCity(): Promise<CityData> {
  const resp = await fetch(`/api/city?area=${encodeURIComponent(AREA)}`);
  let data: unknown = null;
  try {
    data = await resp.json();
  } catch {
    // fall through
  }
  if (!resp.ok) {
    const msg = (data as { error?: string } | null)?.error;
    throw new Error(msg || 'โหลดแผนที่ไม่สำเร็จ');
  }
  const city = data as CityData;
  // roads whose centre line runs through a building would be drawn as asphalt under/through it
  const before = DEBUG ? roadBuildingOverlap(city) : 0;
  // ?debug=1&nofit=1 keeps the raw OSM roads, for before/after comparisons
  const raw = DEBUG && new URLSearchParams(location.search).has('nofit');
  const cut = raw ? 0 : clipRoadsThroughBuildings(city);
  // …and roads whose edge runs under a building: slide them clear / narrow them to the gap
  const fit = raw ? { shifted: 0, narrowed: 0 } : fitRoadsBetweenBuildings(city);
  // a second pass catches roads that the first pass moved next to another building
  // further passes catch roads that an earlier pass moved next to another building (stops when nothing changes)
  for (let pass = 0; pass < 3 && !raw; pass++) {
    const f2 = fitRoadsBetweenBuildings(city);
    fit.shifted += f2.shifted; fit.narrowed += f2.narrowed;
    if (!f2.shifted && !f2.narrowed) break;
  }
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityRoadCut = { cut: Math.round(cut), ...fit, overlapBefore: Math.round(before), overlapAfter: Math.round(roadBuildingOverlap(city)) };
  return city;
}

// ---------------------------------------------------------------------------
// Game kiosks — walk up to one and press E / tap to open the games
// ---------------------------------------------------------------------------
interface Kiosk { pos: THREE.Vector3; label: string; ring: THREE.Mesh; }
const kiosks: Kiosk[] = [];

function textSprite(text: string, opts: { size?: number; bg?: string; fg?: string } = {}): THREE.Sprite {
  const size = opts.size ?? 44;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `700 ${size}px "Noto Sans Thai", sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = w;
  c.height = Math.ceil(size * 1.7);
  ctx.font = `700 ${size}px "Noto Sans Thai", sans-serif`;
  ctx.fillStyle = opts.bg ?? 'rgba(14,17,22,0.82)';
  const r = c.height / 2;
  ctx.beginPath();
  ctx.roundRect(0, 0, c.width, c.height, r);
  ctx.fill();
  ctx.fillStyle = opts.fg ?? '#f5d27a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + size * 0.06);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // UI-like labels keep their exact colours: no tone mapping, no fog
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false }));
  sp.userData.text = text.replace(/^[^\p{L}\p{N}]+/u, '');
  sp.scale.set((c.width / c.height) * 0.9, 0.9, 1);
  sp.renderOrder = 10;
  return sp;
}

function addKiosk(x: number, z: number, label: string, color: string) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const wood = new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: 0.8 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 24), wood);
  top.position.y = 0.8;
  top.castShadow = true;
  g.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.8, 10), wood);
  leg.position.y = 0.4;
  g.add(leg);
  // little checkerboard on the table
  const boardC = document.createElement('canvas');
  boardC.width = boardC.height = 64;
  const bx = boardC.getContext('2d')!;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    bx.fillStyle = (i + j) % 2 ? '#3b2a1c' : '#e9d9b8';
    bx.fillRect(i * 8, j * 8, 8, 8);
  }
  const btex = new THREE.CanvasTexture(boardC);
  btex.magFilter = THREE.NearestFilter;
  btex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.03, 0.8), new THREE.MeshStandardMaterial({ map: btex }));
  board.position.y = 0.855;
  g.add(board);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 1.75, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.09, z);
  uiScene.add(ring);
  const sp = textSprite(label, { fg: '#ffffff', bg: color });
  sp.position.set(x, 1.75, z);
  sp.scale.multiplyScalar(0.55);
  uiScene.add(sp);
  // game-table labels keep their own size but join the de-cluttering (and can be tapped)
  sp.userData.ratio = sp.scale.x / sp.scale.y;
  sp.userData.fixed = sp.scale.y;
  labels.push({ sprite: sp, pos: sp.position });
  scene.add(g);
  kiosks.push({ pos: g.position, label, ring });
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  // typing a price into a panel: don't walk the cat or press E
  if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
  keys.add(e.code);
  if (/^Digit[1-4]$/.test(e.code) && jobs?.key(Number(e.code.slice(5)))) { e.preventDefault(); return; }
  if (e.code === 'KeyE' || e.code === 'Enter') tryEnter();
  if (e.code === 'Escape') { marketUi?.close(); bizUi?.close(); games?.close(); jobs?.close(); saver?.close(); }
  if (e.code === 'KeyV' && !e.repeat) toggleView();
  if (e.code === 'Space' && !e.repeat) doJump();
  if (e.code === 'KeyF' && !e.repeat) startPounce();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let camYaw = 0; // camera sits south of the cat, looking north over its back
/** first-person (cat's-eye) view, toggled with V or the eye button */
let firstPerson = false;
function toggleView() {
  firstPerson = !firstPerson;
  rig.setFirstPerson(firstPerson);
  $('viewBtn').classList.toggle('on', firstPerson);
  $('viewBtn').textContent = firstPerson ? '👁 มุมแมว' : '🎥 มุมกล้อง';
}
/** stereo position of a sound at (x, z): -1 left … +1 right of the camera */
function panOf(x: number, z: number) {
  const dx = x - camera.position.x, dz = z - camera.position.z;
  const d = Math.hypot(dx, dz) || 1;
  return (dx * Math.cos(camYaw) - dz * Math.sin(camYaw)) / d;
}
let camPitch = 0.42;
const camEye = new THREE.Vector3(), camLook = new THREE.Vector3(), camOrbit = new THREE.Vector3();
let camSnap = true;
let camDist = 3.9; // close enough to see the cat's face and gait
let dragging: { id: number; x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (dragging) return;
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging || dragging.id !== e.pointerId) return;
  const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
  dragging.x = e.clientX;
  dragging.y = e.clientY;
  camYaw -= dx * 0.006;
  camPitch = Math.max(0.05, Math.min(1.25, camPitch + dy * 0.004));
});
let tapStart: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (e) => { tapStart = { x: e.clientX, y: e.clientY, t: e.timeStamp }; });
const endDrag = (e: PointerEvent) => {
  if (dragging?.id === e.pointerId) dragging = null;
  // a short tap without dragging: did it land on a place label?
  if (e.type === 'pointerup' && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 8 && e.timeStamp - tapStart.t < 450) {
    const r = canvas.getBoundingClientRect();
    tapLabel(e.clientX - r.left, e.clientY - r.top);
  }
  tapStart = null;
};
/** the label under a screen point (the nearest one wins); used for taps and the hover cursor */
function labelAt(x: number, y: number) {
  let best: (typeof labels)[number] | null = null, bd = Infinity;
  for (const l of labels) {
    if (!l.rect || !l.sprite.visible) continue;
    const [a0, b0, a1, b1] = l.rect;
    if (x < a0 || x > a1 || y < b0 || y > b1) continue;
    const d = l.pos.distanceTo(camera.position);
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}
function tapLabel(x: number, y: number) {
  const l = labelAt(x, y);
  if (!l) return;
  const onTap = l.sprite.userData.onTap as (() => void) | undefined;
  if (onTap) { onTap(); return; }
  const p = cat.root.position;
  const name = String(l.sprite.userData.text ?? '').trim();
  // a job / service point under the label (the board, the red-truck stop, the rooms office…)
  const spot = jobs?.spots.find((sp) => Math.hypot(sp.x - l.pos.x, sp.z - l.pos.z) < 6) ?? null;
  const dist = Math.hypot(l.pos.x - p.x, l.pos.z - p.z);
  if (spot && Math.hypot(spot.x - p.x, spot.z - p.z) < 30) { sound.start(); spot.act(); return; }
  // otherwise say where it is, relative to where the camera looks
  const ang = Math.atan2(l.pos.x - p.x, l.pos.z - p.z), look = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
  const rel = Math.atan2(Math.sin(ang - look), Math.cos(ang - look));
  const arrow = Math.abs(rel) < 0.4 ? '⬆️ ตรงไป' : Math.abs(rel) > 2.7 ? '⬇️ ข้างหลัง' : rel > 0 ? '⬅️ ทางซ้าย' : '➡️ ทางขวา';
  const msg = `📍 <b>${name || 'ที่นี่'}</b> อยู่ห่าง ${Math.round(dist)} ม. ${arrow}${spot ? '<br>เดินเข้าไปใกล้ ๆ แล้วแตะป้ายอีกครั้ง' : ''}`;
  if (jobs) jobs.toast(msg, 2.6); else bizUi?.toast(msg, 2.6);
}
canvas.addEventListener('pointermove', (e) => {
  if (dragging || e.pointerType !== 'mouse') return;
  const r = canvas.getBoundingClientRect();
  canvas.style.cursor = labelAt(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : '';
});
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camDist = Math.max(1.8, Math.min(40, camDist * (1 + Math.sign(e.deltaY) * 0.1)));
}, { passive: false });

// touch joystick
const joy = $('joy');
const knob = joy.querySelector('.knob') as HTMLElement;
const joyVec = { x: 0, y: 0 };
let joyId: number | null = null;
function joyMove(e: PointerEvent) {
  const r = joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2);
  let dy = e.clientY - (r.top + r.height / 2);
  const max = r.width / 2;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  joyVec.x = dx / max;
  joyVec.y = dy / max;
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
}
joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); e.stopPropagation(); });
joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyMove(e); });
const joyEnd = (e: PointerEvent) => {
  if (e.pointerId !== joyId) return;
  joyId = null; joyVec.x = joyVec.y = 0; knob.style.transform = '';
};
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);
let runHeld = false;
// jump / crouch / pounce (touch)
$('jumpBtn').addEventListener('pointerdown', (e) => { doJump(); e.stopPropagation(); });
$('pounceBtn').addEventListener('pointerdown', (e) => { startPounce(); e.stopPropagation(); });
const crouchBtn = $('crouchBtn');
crouchBtn.addEventListener('pointerdown', (e) => { crouchToggle = !crouchToggle; crouchBtn.classList.toggle('on', crouchToggle); e.stopPropagation(); });

const runBtn = $('runBtn');
runBtn.addEventListener('pointerdown', (e) => { runHeld = true; e.stopPropagation(); });
runBtn.addEventListener('pointerup', () => (runHeld = false));
runBtn.addEventListener('pointercancel', () => (runHeld = false));

$('backBtn').addEventListener('click', () => (location.href = '/'));
$('viewBtn').addEventListener('click', toggleView);
// phones: the settings live in a ☰ menu; tapping the scene closes it
$('menuBtn').addEventListener('click', (e) => { $('actions').classList.toggle('open'); e.stopPropagation(); });
canvas.addEventListener('pointerdown', () => $('actions').classList.remove('open'));
$('qualityBtn').addEventListener('click', () => {
  quality = autoLowered ? 'high' : quality === 'high' ? 'low' : 'high';
  try {
    localStorage.setItem('city_quality', quality);
    localStorage.setItem('city_quality_user', '1'); // the player chose: never auto-lower again
  } catch { /* ignore */ }
  // reflections, ambient occlusion and shadows are set up at load time, so rebuild cleanly
  location.reload();
});

// ---------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------
let town: Town | null = null;
let crowd: Crowd | null = null;
let traffic: Traffic | null = null;
let market: Market | null = null;
let dogs: Dogs | null = null;
let signals: Signals | null = null;
let templeHit: (x: number, z: number, r: number) => boolean = () => false;
let props: ReturnType<typeof buildProps> | null = null;
let games: Games | null = null;
let jobs: Jobs | null = null;
let catHidden = false;
let life: ReturnType<typeof installLife> | null = null;
let saver: SaveSystem | null = null;
let kits: Array<ReturnType<typeof buildStreetKit>> = [];
/** walking-surface height: pavements, roads, the plaza */
let groundAt: (x: number, z: number) => number = () => 0;
let groundY = 0;
let setPuddles: (k: number) => void = () => {};
let beepT = 0;
let marketUi: MarketUI | null = null;
let business: Business | null = null;
let park: Park | null = null;
let nearDrum = false;
let parkPhysAsked = false;
let bizUi: BusinessUI | null = null;
let nearPlot: ReturnType<Business['nearest']> = null;
let visitSoundT = 0;
/** solid for the cat: buildings, walls, trees, poles, water — and people */
const solidFor = (x: number, z: number, r: number) => !!grid && (grid.blocked(x, z, r) || !!crowd?.hit(x, z, r) || !!traffic?.hit(x, z, r) || !!market?.hit(x, z, r) || !!dogs?.hit(x, z, r) || templeHit(x, z, r) || !!props?.hit(x, z, r) || !!business?.hit(x, z, r) || !!park?.hit(x, z, r) || !!games?.hit(x, z, r) || !!jobs?.hit(x, z, r) || kits.some((k) => k.hit(x, z, r)));
// a long-haired Persian: fur shells (more layers = fuller coat)
const cat = new Cat(quality === 'high' ? 14 : isTouch ? 7 : 10);
{
  const coatBtn = document.getElementById('coatBtn');
  const label = () => { if (coatBtn) coatBtn.textContent = `🐈 ขน: ${cat.coat.name}`; };
  label();
  coatBtn?.addEventListener('click', () => {
    const i = COATS.findIndex((c) => c.id === cat.coat.id);
    cat.setCoat(COATS[(i + 1) % COATS.length].id);
    label();
  });
}
scene.add(cat.root);
$('shopBtn').addEventListener('click', () => games?.openShop());
$('gamesBtn').addEventListener('click', () => games?.openGames());
$('jobsBtn').addEventListener('click', () => jobs?.openPanel());
$('bookBtn').addEventListener('click', () => void life?.openBook());
$('saveBtn').addEventListener('click', () => saver?.openPanel());
/** put the cat somewhere (the games' "take me there" and the race start) */
function teleport(x: number, z: number, h: number) {
  const f = findFree(x, z);
  cat.root.position.set(f.x, cat.root.position.y, f.y);
  heading = h; airborne = false; catY = 0; vy = 0; windup = -1;
  camYaw = h + Math.PI;
  camTarget.set(f.x, 0.6, f.y);
}
let city: BuiltCity | null = null;
let grid: CollisionGrid | null = null;
let data: CityData | null = null;
const labels: Array<{ sprite: THREE.Sprite; pos: THREE.Vector3; rect?: [number, number, number, number] | null }> = [];
let uiRects: Array<[number, number, number, number]> = [], uiRectsAt = -1e9;
let online: CityOnline | null = null;
let lastSpeed = 0;
let nearKiosk: Kiosk | null = null;

function tryEnter() {
  if (jobs?.busy()) { jobs.interact(); return; }
  if (nearKiosk) location.href = '/';
  else if (games?.prompt()) games.interact();
  else if (jobs?.prompt()) jobs.interact();
  else if (nearDrum && park) { park.beat(); sound.drum(1); fx.drum(park.drum.x, 0.6, park.drum.y); bizUi?.toast('🥁 ตึง! ตึง! กลองสะบัดชัย', 1.4); }
  else if (marketUi?.near && !marketUi.open) marketUi.openNear();
  else if (nearPlot && bizUi) bizUi.openPlot(nearPlot);
}
$('enterBtn').addEventListener('click', tryEnter);

// the district title can wrap to two lines (e.g. Kad Luang): keep the business / market boxes stacked below it
// instead of at a fixed height where the title covers them
function stackHud() {
  const t = document.getElementById('title');
  if (!t) return;
  let y = t.getBoundingClientRect().bottom + 6;
  for (const id of ['bizHud', 'marketHud']) {
    const el = document.getElementById(id);
    if (!el || getComputedStyle(el).display === 'none') continue;
    const top = Math.round(y) + 'px';
    if (el.style.top !== top) el.style.top = top;
    const h = el.getBoundingClientRect().height;
    if (h > 0) y += h + 6;
  }
  // the minimap sits below the right-hand toolbar, however many rows it wraps to
  const mm = document.getElementById('minimap'), act = document.getElementById('actions');
  if (mm && act) {
    const r = mm.getBoundingClientRect();
    let bottom = 0;
    for (const c of Array.from(act.children) as HTMLElement[]) {
      const b = c.getBoundingClientRect();
      if (b.width > 0 && b.right > r.left - 4) bottom = Math.max(bottom, b.bottom);
    }
    if (bottom > 0) { const top = Math.round(bottom + 6) + 'px'; if (mm.style.top !== top) mm.style.top = top; }
  }
}
window.addEventListener('resize', stackHud);
setInterval(stackHud, 400);

/** Find the closest walkable spot to (x, z), searching outward in rings. */
function findFree(x: number, z: number): THREE.Vector2 {
  if (!grid) return new THREE.Vector2(x, z);
  if (!grid.blocked(x, z, 0.9)) return new THREE.Vector2(x, z);
  for (let r = 2; r < 120; r += 2) {
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      const px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
      if (!grid.blocked(px, pz, 0.9)) return new THREE.Vector2(px, pz);
    }
  }
  return new THREE.Vector2(x, z);
}

// minimap: roads + buildings rendered once, cat arrow drawn each frame
const mini = $<HTMLCanvasElement>('minimap');
const miniCtx = mini.getContext('2d')!;
let miniBase: HTMLCanvasElement | null = null;
const MINI_RANGE = 140; // metres shown from centre to edge
function drawMiniBase(d: CityData, c: BuiltCity) {
  const size = 1024;
  const base = document.createElement('canvas');
  base.width = base.height = size;
  const ctx = base.getContext('2d')!;
  const span = (d.half + 60) * 2;
  const s = size / span;
  const tx = (x: number) => (x + span / 2) * s;
  ctx.fillStyle = '#26301f';
  ctx.fillRect(0, 0, size, size);
  const poly = (ring: number[], fill: string) => {
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, tx(ring[i]), tx(ring[i + 1]));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  d.g.forEach((r) => poly(r, '#3f5a33'));
  d.w.forEach((r) => poly(r, '#2f6f96'));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (l: number[], w: number, color: string) => {
    ctx.beginPath();
    for (let i = 0; i < l.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, tx(l[i]), tx(l[i + 1]));
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, w * s);
    ctx.stroke();
  };
  d.ww.forEach(([l, w]) => line(l, w, '#2f6f96'));
  d.r.forEach(([l, w, k]) => line(l, w, k === 2 ? '#8f8570' : '#a7a49d'));
  d.cw.forEach((l) => line(l, 3.6, '#b45a3c'));
  c.footprints.forEach((f) => poly(f.ring, '#d9cdb8'));
  miniBase = base;
}
function drawMini(px: number, pz: number, heading: number) {
  if (!miniBase || !data) return;
  const W = mini.width;
  const span = (data.half + 60) * 2;
  const s = miniBase.width / span;
  const sx = (px + span / 2) * s - MINI_RANGE * s;
  const sz = (pz + span / 2) * s - MINI_RANGE * s;
  miniCtx.fillStyle = '#26301f';
  miniCtx.fillRect(0, 0, W, W);
  miniCtx.drawImage(miniBase, sx, sz, MINI_RANGE * 2 * s, MINI_RANGE * 2 * s, 0, 0, W, W);
  const k = W / (MINI_RANGE * 2);
  for (const [sx2, sz2] of marketUi?.stampPoints() ?? []) {
    miniCtx.fillStyle = '#ffd34d';
    miniCtx.strokeStyle = '#5a2a12';
    miniCtx.lineWidth = 2;
    miniCtx.beginPath();
    miniCtx.arc(W / 2 + (sx2 - px) * k, W / 2 + (sz2 - pz) * k, 5, 0, Math.PI * 2);
    miniCtx.fill();
    miniCtx.stroke();
  }
  // where to go: the job's next stop (green) and the race's next checkpoint (yellow)
  for (const [tg, col] of [[jobs?.target(), '#4fd16b'], [games?.target(), '#ffd84a'], [life?.target(), '#ff7ad9']] as const) {
    if (!tg) continue;
    const mx = Math.max(6, Math.min(W - 6, W / 2 + (tg.x - px) * k)), mz = Math.max(6, Math.min(W - 6, W / 2 + (tg.y - pz) * k));
    miniCtx.fillStyle = col; miniCtx.strokeStyle = '#102010'; miniCtx.lineWidth = 2;
    miniCtx.beginPath(); miniCtx.moveTo(mx, mz - 7); miniCtx.lineTo(mx + 6, mz); miniCtx.lineTo(mx, mz + 7); miniCtx.lineTo(mx - 6, mz); miniCtx.closePath(); miniCtx.fill(); miniCtx.stroke();
  }
  // business game: your shops in gold, shops for sale in red
  for (const sh of business?.st.shops ?? []) {
    if (sh.owner !== 'me' && !sh.ask) continue;
    const pl = business!.plotOf(sh);
    miniCtx.fillStyle = sh.owner === 'me' ? '#ffcf3f' : '#e0483a';
    miniCtx.fillRect(W / 2 + (pl.x - px) * k - 3, W / 2 + (pl.z - pz) * k - 3, 6, 6);
  }
  for (const kk of kiosks) {
    miniCtx.fillStyle = '#f5d27a';
    miniCtx.beginPath();
    miniCtx.arc(W / 2 + (kk.pos.x - px) * k, W / 2 + (kk.pos.z - pz) * k, 4, 0, Math.PI * 2);
    miniCtx.fill();
  }
  miniCtx.save();
  miniCtx.translate(W / 2, W / 2);
  miniCtx.rotate(-heading + Math.PI);
  miniCtx.fillStyle = '#ff7a45';
  miniCtx.strokeStyle = '#fff';
  miniCtx.lineWidth = 2;
  miniCtx.beginPath();
  miniCtx.moveTo(0, -11);
  miniCtx.lineTo(7, 8);
  miniCtx.lineTo(0, 4);
  miniCtx.lineTo(-7, 8);
  miniCtx.closePath();
  miniCtx.fill();
  miniCtx.stroke();
  miniCtx.restore();
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();

// Automatic fallback: if high detail runs below 30 fps for a few seconds, drop to the light mode
// in place (no reload) — unless the player picked a mode themselves.
let autoLowered = false;
const userChoseQuality = (() => {
  try { return localStorage.getItem('city_quality_user') === '1'; } catch { return false; }
})();
let perfWatchT = 0, perfFrames = 0, perfSlowWindows = 0, perfStarted = false;
function watchPerformance(realDt: number) {
  if (quality !== 'high' || autoLowered || userChoseQuality) return;
  perfWatchT += realDt;
  perfFrames++;
  if (!perfStarted) {
    if (perfWatchT > 3) { perfStarted = true; perfWatchT = 0; perfFrames = 0; } // skip shader warm-up
    return;
  }
  if (perfWatchT < 2) return;
  const f = perfFrames / perfWatchT;
  perfWatchT = 0; perfFrames = 0;
  perfSlowWindows = f < 30 ? perfSlowWindows + 1 : 0;
  if (perfSlowWindows >= 2) lowerQualityInPlace();
}
function lowerQualityInPlace() {
  autoLowered = true;
  composer?.dispose();
  composer = null;
  renderer.shadowMap.enabled = false;
  sun.castShadow = false;
  renderer.setPixelRatio(1);
  if (city?.waterHigh) city.waterHigh.visible = false;
  if (city?.waterLow) city.waterLow.visible = true;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.material) (m.material as THREE.Material).needsUpdate = true;
  });
  resize();
  $('qualityBtn').textContent = 'รายละเอียด: ประหยัด (อัตโนมัติ)';
}
let heading = Math.PI; // cat faces -z (north) initially

// ---- jumping, crouching, pouncing --------------------------------------------
const GRAVITY = 16;
let catY = 0, vy = 0, airborne = false, airPounce = false;
const airVel = new THREE.Vector2(); // horizontal velocity carried through the air
const lastVel = new THREE.Vector2();
let windup = -1; // seconds into the pounce wind-up, -1 = none
let landT = 0;
let crouchToggle = false;
const crouching = () => keys.has('KeyC') || keys.has('ControlLeft') || crouchToggle;
function doJump() {
  if (airborne || windup >= 0 || jobs?.vehicle()) return;
  if (crouching()) { startPounce(); return; } // from a crouch, jump = pounce
  airborne = true; airPounce = false;
  vy = 5.8; // ≈1 m high
  airVel.copy(lastVel);
}
function startPounce() {
  if (airborne || windup >= 0 || jobs?.vehicle()) return;
  windup = 0;
}
let frames = 0, fpsT = 0, fps = 0;
let simTime = 0;
const camTarget = new THREE.Vector3();

let firstFrame = true;
let dbg: { begin(): void; end(): void } | null = null;
function tick() {
  dbg?.begin();
  if (firstFrame) { firstFrame = false; requestAnimationFrame(() => {
    try {
      if (shaderFailed && !sessionStorage.getItem('city_gl_retry')) { sessionStorage.setItem('city_gl_retry', '1'); location.reload(); return; }
      if (!shaderFailed) sessionStorage.removeItem('city_gl_retry');
    } catch { /* storage blocked: carry on */ }
    mark('firstFrame'); if (DEBUG) (window as unknown as Record<string, unknown>).__cityLoad = loadMarks; }); }
  const realDt = clock.getDelta();
  // cap long stalls (tab switch) but keep slow devices walking at true speed
  const dt = Math.min(0.25, Math.max(realDt, 0.001)) * cityFeel.scale(realDt); // never 0: speeds are distance / dt; a slow-motion beat on great moments
  simTime += dt;
  watchPerformance(realDt);
  // input → desired direction in camera space
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += joyVec.x;
  iz += joyVec.y;
  const mag = Math.min(1, Math.hypot(ix, iz));
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || runHeld || Math.hypot(joyVec.x, joyVec.y) > 0.95;
  const stalking = crouching();
  const veh = jobs?.vehicle();
  const maxSpeed = veh ? (running ? veh.run : veh.speed) : windup >= 0 || games?.frozen() || games?.panelOpen || jobs?.panelOpen ? 0 : stalking ? 1.0 : running ? 7 * (games?.speedMul() ?? 1) : 2.4 * (landT > 0.5 ? 0.5 : 1);
  let moved = 0;
  lastVel.set(0, 0);
  if (windup >= 0) {
    // wind-up: hold still, wiggle… then launch along the heading
    windup += dt;
    if (windup > (stalking ? 0.35 : 0.55)) {
      windup = -1; airborne = true; airPounce = true;
      vy = 3.6;
      airVel.set(Math.sin(heading), Math.cos(heading)).multiplyScalar(6.5);
    }
  }
  if (airborne && grid) {
    const p = cat.root.position;
    // a little air control in a jump; a pounce is committed
    if (!airPounce && mag > 0.08) {
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      airVel.x += (fx * -iz + -fz * ix) * dt * 4;
      airVel.y += (fz * -iz + fx * ix) * dt * 4;
    }
    // fixed 1/120 s sub-steps: the same arc at 60 fps or on a slow phone
    const ox = p.x, oz = p.z;
    let left = dt;
    while (left > 1e-6 && airborne) {
      const h = Math.min(1 / 120, left);
      left -= h;
      vy -= GRAVITY * h;
      catY += vy * h;
      const nx = p.x + airVel.x * h, nz = p.z + airVel.y * h;
      if (!solidFor(nx, nz, 0.32)) { p.x = nx; p.z = nz; } else airVel.set(0, 0);
      if (catY <= 0) {
        catY = 0; vy = 0; airborne = false;
        landT = airPounce ? 1 : 0.7;
        justLanded = landT;
        airPounce = false;
      }
    }
    moved = Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 1e-4);
  }
  landT = Math.max(0, landT - dt * 2.5);
  if (!airborne && windup < 0 && mag > 0.08 && grid) {
    // camera-relative: forward is away from the camera
    const fwdX = -Math.sin(camYaw), fwdZ = -Math.cos(camYaw);
    const rgtX = -fwdZ, rgtZ = fwdX;
    let dx = (fwdX * -iz + rgtX * ix), dz = (fwdZ * -iz + rgtZ * ix);
    const l = Math.hypot(dx, dz);
    dx /= l; dz /= l;
    // turn smoothly toward the movement direction
    const want = Math.atan2(dx, dz);
    let diff = want - heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    heading += diff * Math.min(1, dt * 10);
    const p = cat.root.position;
    // a vehicle that spawns overlapping something (the red-truck sign pole, a stall) would be blocked in every
    // direction: while it overlaps, test moves at cat size so it can always drive out, never into walls
    const r = veh && !solidFor(cat.root.position.x, cat.root.position.z, veh.radius) ? veh.radius : 0.32;
    const lim = (data?.half ?? 300) + 40;
    const inBounds = (x: number, z: number) => Math.abs(x) < lim && Math.abs(z) < lim;
    const ox = p.x, oz = p.z;
    // sub-steps of at most 0.25 m so fast movement on slow frames can't tunnel through walls
    const total = maxSpeed * mag * dt;
    const n = Math.max(1, Math.ceil(total / 0.25));
    const step = total / n;
    for (let i = 0; i < n; i++) {
      const nx = p.x + dx * step, nz = p.z + dz * step;
      if (!solidFor(nx, nz, r) && inBounds(nx, nz)) { p.x = nx; p.z = nz; }
      else if (!solidFor(nx, p.z, r) && inBounds(nx, p.z)) p.x = nx; // slide along walls
      else if (!solidFor(p.x, nz, r) && inBounds(p.x, nz)) p.z = nz;
      else break;
    }
    moved = Math.hypot(p.x - ox, p.z - oz) / dt;
    lastVel.set(p.x - ox, p.z - oz).divideScalar(dt);
  }
  cat.root.rotation.y = heading;
  // step up onto kerbs / pavements smoothly
  groundY += (groundAt(cat.root.position.x, cat.root.position.z) - groundY) * Math.min(1, dt * 14);
  cat.root.position.y = groundY + catY;
  cat.update(dt, moved, { crouch: stalking && !airborne, windup: windup >= 0, airborne, pounce: airPounce, vy, landing: landT });
  // pigeons read a leaping cat as a fast one
  town?.update(dt, cat.root.position, airborne || windup >= 0 ? Math.max(moved, 6) : moved);
  atmos.update(dt, camera, cat.root.position);
  WIND.time.value += dt;
  setPuddles(atmos.wet);
  WIND.strength.value = 1 + atmos.rainAmt * 1.6;
  // fewer people out at night and in the rain (the market keeps everyone out)
  crowd?.setDensity(market ? 1 : (atmos.time === 'night' ? 0.55 : 1) * (1 - atmos.rainAmt * 0.3));
  crowd?.update(dt, cat.root.position, moved, atmos.rainAmt);
  dogs?.update(dt, cat.root.position, moved > 4.5 || airborne || windup >= 0);
  if (market) {
    market.setNight(atmos.night);
    // market murmur: loudest among the stalls
    let md = Infinity;
    for (let i = 0; i < market.stalls.length; i += 3) md = Math.min(md, Math.hypot(market.stalls[i].x - cat.root.position.x, market.stalls[i].z - cat.root.position.z));
    sound.setCrowd(Math.max(0, 1 - md / 60) * (1 - atmos.rainAmt * 0.6));
  }
  signals?.update(dt);
  props?.setNight(atmos.night);
  if (traffic) {
    traffic.update(dt, cat.root.position, crowd ? crowd.positions() : []);
    traffic.setNight(atmos.night);
    const ne = traffic.nearest(cat.root.position);
    sound.setEngine(ne ? { ...ne, pan: panOf(ne.x, ne.z) } : null);
  }
  sound.update(atmos.time, atmos.rainAmt);
  // crossing beeps while the green figure shows (faster as it is about to change)
  if (signals) {
    const w = signals.walkingNear(cat.root.position.x, cat.root.position.z);
    beepT -= dt;
    if (w && beepT <= 0) { beepT = w.fast ? 0.18 : 0.42; sound.crossingBeep(Math.max(0, 1 - w.d / 30), panOf(w.x, w.z)); }
  }
  // street chatter from the people around (the market has its own murmur), and the breeze
  if (!market && crowd) {
    const cp = cat.root.position;
    let near = 0;
    for (const [x, z] of crowd.positions()) if (Math.abs(x - cp.x) < 14 && Math.abs(z - cp.z) < 14) near++;
    sound.setCrowd(Math.min(1, near / 7) * 0.55 * (1 - atmos.rainAmt * 0.6));
  }
  sound.setWind(0.35 + atmos.rainAmt * 0.9 + (atmos.time === 'night' ? -0.1 : 0));
  cat.setWind(0.35 + atmos.rainAmt * 0.9 + (atmos.time === 'night' ? -0.1 : 0)); // the coat feels the same breeze
  if (town) {
    const f = town.stats.flying();
    if (f > lastFlying) sound.flutter(f - lastFlying);
    lastFlying = f;
  }
  if (justLanded) { sound.thump(justLanded); justLanded = 0; }

  // camera follows behind, gently
  const p = cat.root.position;
  camTarget.lerp(new THREE.Vector3(p.x, 0.45 + groundY + catY * 0.5, p.z), Math.min(1, dt * 8));
  // camera collision: march from the cat towards the camera and stop just before a wall or building
  // follow camera (camera-controls: smoothing + BVH collision with the buildings) blended with the cat's eyes
  {
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const eyeY = groundY + catY + (stalking ? 0.23 : 0.36);
    camEye.set(p.x + Math.sin(heading) * 0.3, eyeY, p.z + Math.cos(heading) * 0.3);
    const pitch = THREE.MathUtils.clamp(0.3 - camPitch, -0.9, 0.7);
    camLook.set(camEye.x + fx, eyeY + Math.tan(pitch), camEye.z + fz);
    camOrbit.set(camTarget.x, camTarget.y + 0.35, camTarget.z);
    rig.update(dt, camOrbit, camYaw, camPitch, camDist, camEye, camLook, camSnap);
    camSnap = false;
  }
  cat.root.visible = rig.firstPersonAmount < 0.6 && !catHidden;

  clouds.update(dt, camera, sunDir, atmos.night, atmos.time === 'sunset', atmos.rainAmt);
  composer?.setNight(atmos.night);
  fx.update(dt, cat.root.position, atmos.rainAmt);
  cat.setLight(atmos.night); // pupils narrow in daylight, open wide (with eyeshine) at night
  // sun & shadow box follow the player
  sun.position.set(p.x + sunDir.x * 200, sunDir.y * 200, p.z + sunDir.z * 200);
  sun.target.position.set(p.x, 0, p.z);
  dust.update(dt, p, heading, landT > 0.9 ? 9 : airborne ? 0 : moved); // puff of dust on landing

  // kiosks
  nearKiosk = null;
  const t = clock.elapsedTime;
  for (const k of kiosks) {
    const d = Math.hypot(k.pos.x - p.x, k.pos.z - p.z);
    (k.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(t * 3) * 0.15 + (d < 2.6 ? 0.35 : 0);
    if (d < 2.6) nearKiosk = k;
  }
  const prompt = $('prompt');
  // activity park: the takraw ball, lanterns at night, the drum within reach
  if (park) {
    // real ball physics (Rapier) is a big download: fetch it only when the cat heads for the park
    if (!parkPhysAsked && Math.hypot(park.centre.x - p.x, park.centre.y - p.z) < 45) { parkPhysAsked = true; if (!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) void park.usePhysics(); }
    park.update(dt, p);
    park.setNight(atmos.night);
    nearDrum = !nearKiosk && Math.hypot(park.drum.x - p.x, park.drum.y - p.z) < 1.7;
  }
  games?.update(dt, { pos: p, airborne, catY, heading });
  lastSpeed = moved;
  jobs?.update(dt, { pos: p, airborne, crouch: stalking, heading, speed: moved });
  life?.update(dt, p, airborne);
  saver?.update(realDt);
  online?.update(realDt);
  for (const k of kits) k.update();
  // business game: run any game hours that passed, the shop front the cat stands at
  if (business && bizUi) {
    business.update({ rain: atmos.rainAmt, market: !!market });
    business.setNight(atmos.night);
    bizUi.update(dt);
    nearPlot = business.nearest(p.x, p.z);
    visitSoundT -= dt;
  }
  if (marketUi && market) {
    marketUi.update(dt, p, catY + 1.1);
    market.update(dt, p, marketUi.stamps);
  }
  if (nearKiosk) {
    $('promptText').innerHTML = `<b>${nearKiosk.label}</b><br>${isTouch ? 'แตะปุ่มเพื่อเข้าเล่น' : 'กด E หรือคลิกปุ่มเพื่อเข้าเล่น'}`;
    $('enterBtn').textContent = 'เข้าเล่น';
    prompt.style.display = 'block';
  } else if (jobs?.prompt()) {
    const jp = jobs.prompt()!;
    $('promptText').innerHTML = `${jp.html}<br>${isTouch ? 'แตะปุ่ม' : 'กด E หรือคลิกปุ่ม'}`;
    $('enterBtn').textContent = jp.btn;
    prompt.style.display = 'block';
  } else if (games?.prompt()) {
    const gp = games.prompt()!;
    $('promptText').innerHTML = `${gp.html}<br>${isTouch ? 'แตะปุ่มเพื่อเริ่ม' : 'กด E หรือคลิกปุ่มเพื่อเริ่ม'}`;
    $('enterBtn').textContent = gp.btn;
    prompt.style.display = 'block';
  } else if (nearDrum && !jobs) {
    $('promptText').innerHTML = `<b>🥁 กลองสะบัดชัย</b><br>${isTouch ? 'แตะปุ่มเพื่อตีกลอง' : 'กด E หรือคลิกปุ่มเพื่อตีกลอง'}`;
    $('enterBtn').textContent = 'ตีกลอง';
    prompt.style.display = 'block';
  } else if (marketUi?.near && !marketUi.open) {
    const st = marketUi.near;
    const label = st.kind in STALL_LABEL ? STALL_LABEL[st.kind] : '';
    const stampNote = st.stamp >= 0 && !marketUi.stamps.has(st.stamp) ? '<br>⭐ ร้านนี้มีตราประทับ!' : '';
    $('promptText').innerHTML = `<b>ร้าน${label}</b>${stampNote}<br>${isTouch ? 'แตะปุ่มเพื่อดูร้าน' : 'กด E หรือคลิกปุ่มเพื่อดูร้าน'}`;
    $('enterBtn').textContent = 'ดูร้าน';
    prompt.style.display = 'block';
  } else if (nearPlot && bizUi && !bizUi.isOpen) {
    $('promptText').innerHTML = `${bizUi.promptFor(nearPlot)}<br>${isTouch ? 'แตะปุ่มเพื่อดู' : 'กด E หรือคลิกปุ่มเพื่อดู'}`;
    $('enterBtn').textContent = business?.shopAt(nearPlot.id) ? 'ดูร้าน' : 'ดูห้อง';
    prompt.style.display = 'block';
  } else prompt.style.display = 'none';

  // place-name labels: show only nearby ones, and never on top of each other — nearest first, a label that would
  // overlap one already shown waits until the camera or the cat moves (so every shown label can be tapped)
  {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const pxPerUnit = H / (2 * Math.tan((camera.fov * Math.PI) / 360));
    // on-screen UI (toolbar, title, minimap, boxes, joystick) counts as taken space: a label behind a button
    // could be neither read nor tapped
    const nowMs = performance.now();
    if (nowMs - uiRectsAt > 500) {
      uiRectsAt = nowMs;
      const cr = canvas.getBoundingClientRect();
      uiRects = [...document.querySelectorAll<HTMLElement>('.panel, .btn, #mini, #minimap, #joy, #prompt')]
        .filter((e) => { if (e.offsetWidth === 0) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05; })
        .map((e) => { const b = e.getBoundingClientRect(); return [b.left - cr.left, b.top - cr.top, b.right - cr.left, b.bottom - cr.top] as [number, number, number, number]; })
        .filter(([a0, b0, a1, b1]) => a1 - a0 < W * 0.9 || b1 - b0 < H * 0.5);
    }
    const shown: Array<[number, number, number, number]> = [...uiRects];
    const order = labels.map((l) => ({ l, d: l.pos.distanceTo(camera.position) })).sort((a, b) => a.d - b.d);
    for (const { l, d } of order) {
      l.rect = null;
      const dc = Math.hypot(l.pos.x - p.x, l.pos.z - p.z);
      const fixed = l.sprite.userData.fixed as number | undefined;
      const s = fixed ?? Math.max(1.6, dc * 0.06);
      const ratio = l.sprite.userData.ratio as number;
      l.sprite.scale.set(ratio * s, s, 1);
      if (dc >= (fixed ? 40 : 110) || shown.length - uiRects.length >= 9) { l.sprite.visible = false; continue; }
      const q = l.pos.clone().project(camera);
      if (q.z > 1 || q.z < -1) { l.sprite.visible = false; continue; }
      const cx = (q.x * 0.5 + 0.5) * W, cy = (-q.y * 0.5 + 0.5) * H;
      const hh = (s * pxPerUnit) / Math.max(0.1, d) / 2, hw = hh * ratio;
      const r: [number, number, number, number] = [cx - hw - 3, cy - hh - 3, cx + hw + 3, cy + hh + 3];
      const clash = shown.some(([a0, b0, a1, b1]) => r[0] < a1 && r[2] > a0 && r[1] < b1 && r[3] > b0);
      l.sprite.visible = !clash;
      if (!clash) { shown.push(r); l.rect = r; }
    }
  }

  drawMini(p.x, p.z, heading);
  // draw only as far as the fog lets you see (night and rain are much shorter)
  const farWant = Math.min(quality === 'high' ? 520 : 360, (scene.fog as THREE.Fog).far + 30);
  if (Math.abs(camera.far - farWant) > 5) { camera.far = farWant; camera.updateProjectionMatrix(); }
  renderer.info.reset();
  if (composer) composer.render(dt);
  else {
    renderer.render(scene, camera);
    renderer.autoClear = false;
    renderer.render(uiScene, camera);
    renderer.autoClear = true;
  }

  frames++;
  fpsT += realDt;
  if (fpsT > 1) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
  if (DEBUG) {
    const w = window as unknown as Record<string, unknown>;
    w.__city = { fps, pos: [p.x, p.z], counts: city?.counts, near: nearKiosk?.label ?? null, heading, camYaw, dt, simTime, speed: moved, autoLowered, catY, airborne, airPounce, windup, stalking };
    w.__cityBlocked = (x: number, z: number) => grid?.blocked(x, z, 0.45);
    // physics / placement audit of the whole loaded city: things that overlap buildings, float or sink
    // debug: the worst spot where a road edge lies inside a building [x, z, camera yaw looking along the road]
    w.__cityRoadSpots = () => {
      if (!data) return null;
      const inB = buildingTest(data);
      let best: [number, number, number] | null = null, bestN = 0;
      for (const [line, wd] of data.r) for (let i = 0; i < line.length - 2; i += 2) {
        const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3], L = Math.hypot(bx - ax, bz - az);
        if (L < 1) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L; let n = 0;
        for (let t = 0.5; t < L; t += 1) { const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L; if (!inB(x, z) && (inB(x + nx * (wd / 2 - 0.15), z + nz * (wd / 2 - 0.15)) || inB(x - nx * (wd / 2 - 0.15), z - nz * (wd / 2 - 0.15)))) n++; }
        if (n > bestN) { bestN = n; best = [(ax + bx) / 2, (az + bz) / 2, Math.atan2(-(bx - ax), -(bz - az)) + 0.6]; }
      }
      return best;
    };
    // objects standing on the carriageway (where cars drive): every mesh vertex / instance 0.3–2.5 m above a
    // vehicle road (OSM kind ≠ footway), grouped by the module that placed it. Moving things are skipped.
    w.__cityRoadAudit = (margin = 0.3, minDepth = 0.01) => {
      if (!data) return null;
      const CELL = 16, cells = new Map<string, number[][]>();
      for (const [line, wd, k] of data.r) {
        if (k === 2) continue;
        const hw = wd / 2 - margin;
        if (hw <= 0.2) continue;
        for (let i = 0; i < line.length - 2; i += 2) {
          const seg = [line[i], line[i + 1], line[i + 2], line[i + 3], hw];
          const x0 = Math.min(seg[0], seg[2]) - hw, x1 = Math.max(seg[0], seg[2]) + hw, z0 = Math.min(seg[1], seg[3]) - hw, z1 = Math.max(seg[1], seg[3]) + hw;
          for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
            const key = cx + ',' + cz; const l = cells.get(key); if (l) l.push(seg); else cells.set(key, [seg]);
          }
        }
      }
      // how far inside the carriageway (metres past the kerb line + margin); 0 = not on it
      const onCarriage = (x: number, z: number) => {
        const l = cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
        if (!l) return 0;
        let best = 0;
        for (const [ax, az, bx, bz, hw] of l) {
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          const d = hw - Math.hypot(ax + dx * t - x, az + dz * t - z);
          if (d > best) best = d;
        }
        return best;
      };
      const SKIP = /คนเดิน|รถวิ่ง|หมา|crowd|traffic|dogs|BatchedRenderer/;
      const out: Record<string, { n: number; deep: number; at: Array<[number, number, number]>; parts: Record<string, number> }> = {};
      const v = new THREE.Vector3(), m4 = new THREE.Matrix4(), box = new THREE.Box3();
      scene.updateMatrixWorld(true);
      for (const top of scene.children) {
        const label = top.name || top.type;
        if (SKIP.test(label) || top === cat.root) continue;
        // the sky dome, clouds and star field: huge spheres whose rim touches the ground far away
        const tg = (top as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if (!top.name && tg) { if (!tg.boundingSphere) tg.computeBoundingSphere(); if ((tg.boundingSphere?.radius ?? 0) > 50) continue; }
        top.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible) return;
          // animals and other things that walk about (pigeons) may cross the road
          for (let q: THREE.Object3D | null = mesh; q && q !== top; q = q.parent) if (/moving/.test(q.name)) return;
          const g = mesh.geometry as THREE.BufferGeometry, pos = g.getAttribute('position');
          if (!pos) return;
          const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
          let chain = ''; for (let q: THREE.Object3D | null = mesh; q && q !== top; q = q.parent) if (q.name) { chain = q.name; break; }
          const part = (chain || mat?.name || g.type) + (mat?.color ? '#' + mat.color.getHexString() : '');
          // a vehicle parked at the kerb may use the kerb lane (a car is ~2 m wide)
          let parked = false; for (let q: THREE.Object3D | null = mesh; q && q !== top; q = q.parent) if (/parked/.test(q.name)) parked = true;
          const hit = (x: number, z: number, d: number) => {
            if (d < minDepth || (parked && d <= 2.9)) return;
            const r = (out[label] ??= { n: 0, deep: 0, at: [], parts: {} });
            r.n++; r.parts[part] = (r.parts[part] ?? 0) + 1; r.deep = Math.max(r.deep, Math.round(d * 10) / 10);
            if (r.at.length < 12 && !r.at.some(([a, b]) => Math.hypot(a - x, b - z) < 6)) r.at.push([Math.round(x), Math.round(z), Math.round(d * 10) / 10]);
          };
          const im = mesh as THREE.InstancedMesh;
          if (im.isInstancedMesh) {
            if (!g.boundingBox) g.computeBoundingBox();
            for (let i = 0; i < im.count; i++) {
              im.getMatrixAt(i, m4); m4.premultiply(im.matrixWorld);
              box.copy(g.boundingBox!).applyMatrix4(m4);
              if (box.max.y < 0.3 || box.min.y > 2.5) continue;
              const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
              hit(cx, cz, onCarriage(cx, cz));
            }
            return;
          }
          // plain / merged meshes: test the raised vertices themselves (one sample per ~0.5 m)
          const step = Math.max(1, Math.floor(pos.count / 400000));
          const seen = new Set<string>();
          for (let i = 0; i < pos.count; i += step) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            if (v.y < 0.3 || v.y > 2.5) continue;
            const k = Math.round(v.x * 2) + ',' + Math.round(v.z * 2);
            if (seen.has(k)) continue;
            seen.add(k);
            hit(v.x, v.z, onCarriage(v.x, v.z));
          }
        });
      }
      return out;
    };
    w.__cityAudit = async (secs = 8) => {
      if (!data || !grid) return null;
      const inB = buildingTest(data);
      const g = grid;
      const res: Record<string, unknown> = { roadUnderBuildings_m: Math.round(roadBuildingOverlap(data)) };
      const spots = (w.__cityTreeSpots as Array<[number, number, number]> | undefined) ?? [];
      res.trees = spots.length;
      res.treesInBuildings = spots.filter(([x, z]) => inB(x, z)).length;
      res.treesOnRoad = spots.filter(([x, z]) => g.onRoad(x, z)).length;
      const t = traffic as unknown as { cars?: Array<{ pos: THREE.Vector3; kind: unknown }> } | null;
      const c = crowd as unknown as { agents?: Array<{ pos: THREE.Vector3; hidden?: boolean }> } | null;
      let carS = 0, carInB = 0, carOff = 0, carHit = 0, pplS = 0, pplInB = 0, pplOff = 0;
      const carsInB = new Set<number>(), pplInBSet = new Set<number>();
      const end = performance.now() + secs * 1000;
      while (performance.now() < end) {
        const cars = t?.cars ?? [];
        cars.forEach((car, i) => {
          carS++;
          if (inB(car.pos.x, car.pos.z)) { carInB++; carsInB.add(i); }
          if (Math.abs(car.pos.y - groundAt(car.pos.x, car.pos.z)) > 0.35) carOff++;
          for (let j = i + 1; j < cars.length; j++) if (Math.hypot(cars[j].pos.x - car.pos.x, cars[j].pos.z - car.pos.z) < 1.6) carHit++;
        });
        (c?.agents ?? []).forEach((a, i) => {
          if (a.hidden) return;
          pplS++;
          if (inB(a.pos.x, a.pos.z)) { pplInB++; pplInBSet.add(i); }
          if (Math.abs(a.pos.y - groundAt(a.pos.x, a.pos.z)) > 0.35) pplOff++;
        });
        await new Promise((r) => setTimeout(r, 250));
      }
      Object.assign(res, { carSamples: carS, carInBuilding: carInB, carsThatEnteredBuildings: carsInB.size, carOffGround: carOff, carOverlaps: carHit, peopleSamples: pplS, peopleInBuilding: pplInB, peopleThatEnteredBuildings: pplInBSet.size, peopleOffGround: pplOff });
      const p = cat.root.position;
      res.catInBuilding = inB(p.x, p.z);
      return res;
    };
    w.__cityLabels = () => labels.map((l) => ({ t: String(l.sprite.userData.text ?? ''), vis: l.sprite.visible, r: l.rect }));
    w.__citySolid = (x: number, z: number, r: number) => ({ grid: !!grid?.blocked(x, z, r), crowd: !!crowd?.hit(x, z, r), traffic: !!traffic?.hit(x, z, r), market: !!market?.hit(x, z, r), dogs: !!dogs?.hit(x, z, r), temple: templeHit(x, z, r), props: !!props?.hit(x, z, r), business: !!business?.hit(x, z, r), park: !!park?.hit(x, z, r), games: !!games?.hit(x, z, r), jobs: !!jobs?.hit(x, z, r), kits: kits.some((k) => k.hit(x, z, r)) });
    w.__cityTeleport = (x: number, z: number) => { p.x = x; p.z = z; camTarget.set(x, 0.6, z); camSnap = true; };
    w.__cityCam = (yaw: number, pitch: number, dist: number) => { camYaw = yaw; camPitch = pitch; camDist = dist; camSnap = true; };
    w.__cityRig = () => ({ colliders: rig.colliders, dist: rig.distance, fp: rig.firstPersonAmount });
    w.__cityView = toggleView;
    w.__cityCat = cat;
    w.__cityTeleport = teleport;
    w.__cityKiosks = kiosks.map((k) => [k.pos.x, k.pos.z, k.label]);
  }
  dbg?.end();
  requestAnimationFrame(tick);
}

const loadMarks: Array<[string, number]> = [];
const mark = (name: string) => loadMarks.push([name, Math.round(performance.now())]);
async function start() {
  const loading = $('loading');
  const retry = $('retryBtn');
  const t0 = performance.now();
  // photo-scanned textures download in parallel with the map data
  const photoJob = loadPhotoSurfaces(quality === 'high', renderer.capabilities.getMaxAnisotropy() >= 8 ? 8 : 4);
  try {
    data = await loadCity();
  } catch (e) {
    $('spinner').style.display = 'none';
    $('loadTitle').textContent = 'โหลดแผนที่ไม่สำเร็จ';
    $('loadText').textContent = (e as Error).message || 'กรุณาลองใหม่อีกครั้ง';
    retry.style.display = 'inline-block';
    retry.onclick = () => location.reload();
    return;
  }
  $('loadText').textContent = 'กำลังโหลดพื้นผิวจากภาพถ่ายจริง...';
  mark('data');
  const photo = await photoJob;
  mark('photo');
  $('loadText').textContent = `กำลังสร้างอาคาร ${data.b.length.toLocaleString('th-TH')} หลัง และถนน ${data.r.length.toLocaleString('th-TH')} เส้น...`;
  await new Promise((r) => setTimeout(r, 30));

  city = buildCity(data, quality, photo);
  mark('city');
  city.group.name = 'อาคาร/ถนน (city)'; scene.add(city.group);
  grid = new CollisionGrid(city);
  // Lanna viharns (and chedis) on the real temple footprints
  const temples = buildTemples(city, grid, quality === 'high');
  temples.group.name = 'วัด (temples)'; scene.add(temples.group);
  templeHit = temples.hit;
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityTemples = { temples: temples.count, chedis: temples.chedis, list: city.temples.map((t) => [Math.round(t.cx), Math.round(t.cz), Math.round(t.L), Math.round(t.W)]) };
  $('placeName').textContent = data.name;

  // spawn just outside the gate (east side, on Tha Phae road) and place kiosks around it
  const spawn = findFree(18, 0);
  cat.root.position.set(spawn.x, 0, spawn.y);
  camTarget.set(spawn.x, 0.6, spawn.y);
  const kioskDefs: Array<[number, string, string]> = [
    [0, 'หมากรุกสากล', '#a16207'],
    [1, 'หมากรุกไทย', '#b91c1c'],
    [2, 'มินิเกม 3D', '#1d4ed8'],
    [3, 'เล่นออนไลน์', '#047857'],
  ];

  // gate plaza, shop fronts, power poles + cables, pigeons
  town = dressTown(data, city, grid, quality === 'high', photo, new THREE.Vector2(spawn.x, spawn.y));
  mark('town');
  // lane markings, zebra crossings, kerbs, pavements, manholes
  const streets = buildStreetDetails(data, grid, town, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high');
  streets.group.name = 'รายละเอียดถนน (streets)'; scene.add(streets.group);
  groundAt = streets.ground;
  setPuddles = streets.setWet;
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityStreets = { ...streets.stats, ground: streets.ground };
  mark('streets');
  // activity park on the lawn beside the gate plaza: the board-game tables, a sala, benches, lanterns, takraw, a drum
  park = buildPark(grid, streets.ground, (x, z) => !!town?.inPlaza(x, z), new THREE.Vector2(spawn.x, spawn.y), town.plaza, quality === 'high');
  if (park) {
    const pk = park;
    pk.group.name = 'สวน (park)'; scene.add(pk.group);
    groundAt = (x, z) => pk.ground(x, z) ?? streets.ground(x, z);
    pk.onKick = (k) => sound.kick(k);
    pk.onGoal = (n, gx, gz) => { fx.goal(gx, 0.4, gz); sound.fanfare(); const paid = games?.rewardGoal(gx, gz); bizUi?.toast(`⚽ เข้าประตู! (${n} ลูก)${paid ? ' +20 🪙' : ''}`, 2); };
    const sign = textSprite('🎲 ลานกิจกรรม', { size: 36, fg: '#ffffff', bg: '#7a3b1c' });
    sign.userData.ratio = sign.scale.x / sign.scale.y;
    sign.position.set(pk.arch.x, pk.arch.y + 1.6, pk.arch.z);
    uiScene.add(sign);
    labels.push({ sprite: sign, pos: sign.position });
    if (DEBUG) (window as unknown as Record<string, unknown>).__cityPark = { centre: [pk.centre.x, pk.centre.y], tables: pk.tables.map((t) => [t.x, t.y]), drum: [pk.drum.x, pk.drum.y], stats: pk.stats, physics: pk.physics };
  }
  kioskDefs.forEach(([i, label, color]) => {
    if (park) { const t = park.tables[i]; addKiosk(t.x, t.y, label, color); return; }
    const ang = Math.PI / 4 + (i * Math.PI) / 2;
    const k = findFree(spawn.x + Math.cos(ang) * 7, spawn.y + Math.sin(ang) * 7);
    addKiosk(k.x, k.y, label, color);
  });
  town.group.name = 'หน้าร้าน/ตึกแถว (town)'; scene.add(town.group);
  atmos.setTown(town, [city.group, town.group]);
  // people on the pavements
  // Sunday walking street: stalls along Ratchadamnoen Road and in the gate plaza, road closed to cars
  if (MARKET_ON) {
    market = buildMarket(data, grid, town, quality === 'high', [[spawn.x, spawn.y, 4], ...kiosks.map((k) => [k.pos.x, k.pos.z, 3] as [number, number, number])]);
    if (market) {
      market.group.name = 'ตลาด (market)'; scene.add(market.group);
      marketUi = new MarketUI(market, sound, uiScene);
      document.body.classList.add('market');
      $('subTitle').textContent = 'ถนนคนเดินวันอาทิตย์ · เดินดูร้าน กด E ซื้อของ สะสมตรา 5 ร้าน';
      atmos.setTime('sunset');
      $('timeBtn').textContent = TIME_LABEL.sunset;
    }
  }
  mark('market');
  crowd = new Crowd(data, grid, town, quality === 'high', new THREE.Vector2(spawn.x, spawn.y), market ?? undefined);
  crowd.ground = streets.ground;
  // soi dogs asleep in front of the shops
  dogs = new Dogs(grid, town, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high' ? 6 : 4,
    (x, z) => !!market?.hit(x, z, 1.2) || kiosks.some((k) => Math.hypot(k.pos.x - x, k.pos.z - z) < 4) || Math.hypot(spawn.x - x, spawn.y - z) < 6, streets.ground);
  dogs.onBark = (dist, x, z) => sound.bark(dist, panOf(x, z));
  dogs.group.name = 'หมา (dogs)'; scene.add(dogs.group);
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityDogs = () => dogs?.stats();
  // parked motorbikes, a street-food corner, bins, potted plants, night shutters
  props = buildProps(town, grid, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high',
    (x, z) => !!market?.hit(x, z, 1.2) || !!dogs?.hit(x, z, 1.2) || kiosks.some((k) => Math.hypot(k.pos.x - x, k.pos.z - z) < 4) || Math.hypot(spawn.x - x, spawn.y - z) < 5 || !!town?.inPlaza(x, z), streets.ground);
  props.group.name = 'ของริมทาง (props)'; scene.add(props.group);
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityProps = props.stats;
  crowd.addDiners(props.seats, quality === 'high');
  if (park) crowd.addDiners(park.seats, quality === 'high', quality === 'high' ? 10 : 6, 8600);
  // hero streets: market stalls, goods, lanterns, signs … from presets (streetkit.ts)
  for (const pr of STREETS.filter((s) => s.zone === AREA)) {
    try { kits.push(buildStreetKit(pr, { scene, data, grid, ground: (x, z) => groundAt(x, z), high: quality === 'high', touch: isTouch, night: () => atmos.night })); }
    catch (e) { console.warn('street kit failed', pr.id, e); }
  }
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityKits = kits;
  // mini-games round the plaza (race track, fish hunt, butterflies) and the cat shop
  {
    const g2 = grid, tw = town;
    const staticSolid = (x: number, z: number, r: number) => kits.some((k) => k.hit(x, z, r)) || !!market?.hit(x, z, r) || !!dogs?.hit(x, z, r) || templeHit(x, z, r) || !!props?.hit(x, z, r) || !!business?.hit(x, z, r) || !!park?.hit(x, z, r) || kiosks.some((k) => Math.hypot(k.pos.x - x, k.pos.z - z) < 2 + r);
    try {
      games = new Games({
        scene, grid: g2, town: tw, ground: (x, z) => groundAt(x, z), solid: staticSolid, sound, fx, high: quality === 'high', touch: isTouch, cat,
        parkCentre: park ? park.centre.clone() : null, spawn: new THREE.Vector2(spawn.x, spawn.y),
        addLabel: (text, x, y, z, bg) => {
          const sp = textSprite(text, { size: 34, fg: '#ffffff', bg });
          sp.userData.ratio = sp.scale.x / sp.scale.y;
          sp.position.set(x, y, z);
          uiScene.add(sp);
          labels.push({ sprite: sp, pos: sp.position });
        },
        teleport, zone: AREA,
      });
      if (DEBUG) (window as unknown as Record<string, unknown>).__cityGames = games;
    } catch (e) { console.warn('mini-games unavailable', e); games = null; }
    try {
      jobs = new Jobs({
        scene, grid: g2, town: tw, ground: (x, z) => groundAt(x, z), solid: (x, z, r) => staticSolid(x, z, r) || !!games?.hit(x, z, r), sound, fx, high: quality === 'high', touch: isTouch,
        spawn: new THREE.Vector2(spawn.x, spawn.y), night: () => atmos.night, drum: park ? park.drum.clone() : null, zone: AREA, data,
        camDir: () => new THREE.Vector2(-Math.sin(camYaw), -Math.cos(camYaw)), hideCat: (hd) => { catHidden = hd; },
        addLabel: (text, x, y, z, bg) => {
          const sp = textSprite(text, { size: 34, fg: '#ffffff', bg });
          sp.userData.ratio = sp.scale.x / sp.scale.y;
          sp.position.set(x, y, z);
          uiScene.add(sp);
          labels.push({ sprite: sp, pos: sp.position });
        },
      });
      const pk2 = park;
      (jobs as unknown as { onBeat?: () => void }).onBeat = () => pk2?.beat();
      jobs.updateChip();
      const j2 = installJobs2(jobs);
      try { life = installLife(jobs, games, { uiScene, camera }); if (DEBUG) (window as unknown as Record<string, unknown>).__cityLife = life; } catch (e) { console.warn('life unavailable', e); }
      if (games) { games.onTravel = () => { if (j2.stop) { games!.close(); j2.openTravel(); } }; games.onFestival = () => { games!.close(); j2.openFestival(); }; }
      if (DEBUG) (window as unknown as Record<string, unknown>).__cityJobs = jobs;
    } catch (e) { console.warn('jobs unavailable', e); jobs = null; }
  }
  // 💾 saving: the cat's district + spot every few seconds; cloud / file saves from the menu
  saver = new SaveSystem(AREA, () => ({ x: cat.root.position.x, z: cat.root.position.z, h: heading }), (html) => (jobs ? jobs.toast(html, 2.6) : bizUi?.toast(html, 2.6)));
  // shared city: other players' cats, chat, emotes and race invites (online.ts / worker/cityroom.ts)
  try {
    const g3 = games;
    online = new CityOnline({
      scene, uiScene, zone: AREA, ground: (x, z) => groundAt(x, z), high: quality === 'high',
      me: () => ({ x: cat.root.position.x, z: cat.root.position.z, h: heading, s: airborne ? 3 : Math.min(12, lastSpeed), y: catY }),
      coat: () => cat.coat.id,
      name: () => { try { return JSON.parse(localStorage.getItem('city_racer_name') ?? '""') || 'แมว'; } catch { return 'แมว'; } },
      label: (text, bg) => textSprite(text, { size: 34, fg: bg === '#ffffff' ? '#1b1b1b' : '#ffffff', bg }),
      addTag: (sprite, onTap) => { sprite.userData.onTap = onTap; labels.push({ sprite, pos: sprite.position }); },
      removeTag: (sprite) => { const k = labels.findIndex((l) => l.sprite === sprite); if (k >= 0) labels.splice(k, 1); },
      toast: (html, secs = 2.4) => (jobs ? jobs.toast(html, secs) : bizUi?.toast(html, secs)),
      race: (code) => { if (!g3) return; g3.connect(code); g3.openOnline(); },
    });
    if (DEBUG) (window as unknown as Record<string, unknown>).__cityOnline = online;
  } catch (e) { console.warn('online unavailable', e); online = null; }
  if (DEBUG) (window as unknown as Record<string, unknown>).__citySave = saver;
  {
    const r = resumeFor(AREA);
    if (r && Math.abs(r.x) < data.half - 5 && Math.abs(r.z) < data.half - 5 && Math.hypot(r.x - spawn.x, r.z - spawn.y) > 1.5) {
      teleport(r.x, r.z, r.h);
      setTimeout(() => (jobs ? jobs.toast('💾 เล่นต่อจากที่ค้างไว้', 2.2) : undefined), 1200);
    }
  }
  // business game: rentable shophouse bays, signs of every business, customers from the crowd
  {
    const centre = town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y);
    const pr = props;
    business = new Business(town, data, centre, quality === 'high',
      (x, z) => !!pr.hit(x, z, 1.0) || !!market?.hit(x, z, 1.5) || kiosks.some((k) => Math.hypot(k.pos.x - x, k.pos.z - z) < 4) || Math.hypot(spawn.x - x, spawn.y - z) < 5,
      { pay: (d) => (d <= 0 ? (wallet.add(-d), true) : wallet.spend(d)), charge: (d) => wallet.add(-d) }, AREA);
    business.group.name = 'ร้านธุรกิจ (business)'; scene.add(business.group);
    bizUi = new BusinessUI(business, sound);
    crowd.pull = (x, z) => business!.pull(x, z);
    crowd.keeperSpots = () => business!.keeperSpots();
    fx.steamSpots = () => business!.steamSpots();
    crowd.addKeepers(quality === 'high' ? 10 : 6, quality === 'high');
    crowd.onVisit = (x, z, mine) => {
      if (!mine) return;
      const d = Math.hypot(x - cat.root.position.x, z - cat.root.position.z);
      if (d < 25) fx.sale(x, 2.0, z);
      if (d < 14 && visitSoundT <= 0) { sound.coin(); visitSoundT = 2.5; }
    };
    if (DEBUG) {
      const w = window as unknown as Record<string, unknown>;
      w.__cityBiz = business; w.__cityBizUi = bizUi; w.__cityWallet = wallet;
    }
  }
  mark('crowd');
  crowd.group.name = 'คนเดิน (crowd)'; scene.add(crowd.group);
  if (DEBUG) { (window as unknown as Record<string, unknown>).__cityCrowd = () => crowd?.stats(); (window as unknown as Record<string, unknown>).__cityCrowdObj = crowd; }
  // traffic: rot daeng, tuk-tuks, scooters, cars — driving on the left
  traffic = new Traffic(data, grid, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high', market ? market.closed : undefined);
  signals = new Signals(data, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high' ? 4 : 3, (x, z) => !!grid && grid.offRoad(x, z, 0.35) && !grid.blocked(x, z, 0.2));
  signals.group.name = 'ไฟจราจร (signals)'; scene.add(signals.group);
  traffic.signals = signals;
  crowd.crossOk = (x, z) => signals!.pedOk(x, z);
  // Thai street-name signs at the junctions (from the map's road names)
  const signs = buildStreetSigns(data, town.gate ? new THREE.Vector2(town.gate.x, town.gate.z) : new THREE.Vector2(spawn.x, spawn.y), quality === 'high' ? 22 : 12);
  signs.group.name = 'ป้ายถนน (signs)'; scene.add(signs.group);
  if (DEBUG) (window as unknown as Record<string, unknown>).__citySigns = signs.count;
  if (DEBUG) (window as unknown as Record<string, unknown>).__citySignals = () => signals?.stats();
  traffic.onHorn = (kind, dist, x, z) => sound.horn(kind, dist, x !== undefined && z !== undefined ? panOf(x, z) : 0);
  traffic.group.name = 'รถวิ่ง (traffic)'; scene.add(traffic.group);
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityTraffic = () => traffic?.stats();
  if (DEBUG) {
    const w = window as unknown as Record<string, unknown>;
    w.__cityMarket = () => market && marketUi ? { on: true, ...market.stats, stamps: [...marketUi.stamps], coins: marketUi.coins, near: marketUi.near?.id ?? null, open: marketUi.open?.id ?? null,
      stalls: market.stalls.map((s) => [Math.round(s.x * 10) / 10, Math.round(s.z * 10) / 10, s.kind, s.stamp, Math.round(s.fx * 10) / 10, Math.round(s.fz * 10) / 10]) } : { on: false };
    w.__cityMarketUi = marketUi;
    w.__cityMarketClosed = (x: number, z: number) => market?.closed(x, z) ?? false;
  }
  if (DEBUG) {
    const w = window as unknown as Record<string, unknown>;
    w.__cityTown = { ...town.stats, plaza: town.plaza };
    w.__citySetTime = (t: TimeOfDay) => atmos.setTime(t);
    w.__citySetRain = (on: boolean) => { atmos.rain = on; };
    w.__cityAtmos = () => ({ time: atmos.time, rain: atmos.rain, rainAmt: atmos.rainAmt, wet: atmos.wet });
  }

  // cut the big merged meshes into 64 m tiles: the renderer then skips what's off-screen or outside the shadow box
  if (city.waterLow) city.waterLow.userData.noTile = true;
  if (city.waterHigh) city.waterHigh.userData.noTile = true;
  mark('traffic');
  const noTile = DEBUG && new URLSearchParams(location.search).has('notile');
  const tiled = noTile ? [] : [tileStatic(city.group), tileStatic(town.group), tileStatic(streets.group), tileStatic(temples.group), props ? tileStatic(props.group) : { split: 0, tiles: 0 }, market ? tileStatic(market.group) : { split: 0, tiles: 0 }];
  // the camera stops at buildings, the wall and temples (BVH per tile)
  rig.setColliders([city.group, temples.group]);
  if (DEBUG) {
    const w = window as unknown as Record<string, unknown>;
    w.__cityTiles = tiled;
    w.__cityScene = scene;
    w.__cityInfo = () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, far: camera.far });
  }

  mark('tiles');
  // trees (kept clear of the spawn point, the game tables and the open plaza)
  const spots = treeSpots(data, grid, [[spawn.x, spawn.y, 13], ...(town.plaza ? [town.plaza] : []), ...(market ? market.keepClear : []), ...(park ? [[park.centre.x, park.centre.y, 17] as [number, number, number]] : [])]);
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityTreeSpots = spots;
  grid.addTrees(spots);
  { const tg = buildTrees(spots, quality === 'high'); tg.name = 'ต้นไม้ (trees)'; scene.add(tg); }

  // real photographed sky: swaps in when downloaded; shadows follow the sun in the photo
  loadHdriSky(renderer, scene, quality === 'high', (hdri) => {
    proceduralSky.visible = false;
    if (hdri.sunDir.y > 0.12) sunDir.copy(hdri.sunDir);
    sun.color.set('#fff3e2');
    sun.intensity = tune.sunI ?? 2.6;
    hemi.intensity = tune.hemi ?? 0.15;
    scene.environmentIntensity = tune.env ?? 0.75;
    scene.backgroundIntensity = tune.bg ?? 1;
    // fog takes the sky's own horizon colour so distant streets melt into it
    (scene.fog as THREE.Fog).color.copy(hdri.horizon).multiplyScalar(scene.backgroundIntensity);
    if (DEBUG) (window as unknown as Record<string, unknown>).__citySky = { sun: sunDir.toArray(), horizon: hdri.horizon.toArray() };
    atmos.setHdri(scene.background as THREE.Texture, scene.environment as THREE.Texture, sunDir, (scene.fog as THREE.Fog).color.clone());
  }, (sharp) => atmos.setHdriBg(sharp)).then((ok) => {
    if (DEBUG) (window as unknown as Record<string, unknown>).__cityHdri = ok;
  });
  if (DEBUG) (window as unknown as Record<string, unknown>).__cityPhoto = { photo: !!photo, trees: spots.length };

  // place-name labels (de-duplicated, nearest first)
  const seen = new Set<string>();
  const pois = data.p
    .filter(([, , n]) => (seen.has(n) ? false : (seen.add(n), true)))
    .sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]))
    .slice(0, 40);
  for (const [x, z, n] of pois) {
    const sp = textSprite(n, { size: 36, fg: '#ffffff' });
    sp.userData.ratio = sp.scale.x / sp.scale.y;
    sp.position.set(x, 9, z);
    uiScene.add(sp);
    labels.push({ sprite: sp, pos: sp.position });
  }

  mark('trees+labels');
  drawMiniBase(data, city);
  setupComposer();
  applyQuality();
  // compile every shader up front (in parallel where the browser can), so the first frames don't stall
  $('loadText').textContent = 'กำลังเตรียมกราฟิก...';
  // one synchronous pass: never overlaps with the sky-lighting (PMREM) build when the sky photo arrives
  await new Promise((r) => setTimeout(r, 20));
  try { renderer.compile(scene, camera); renderer.compile(uiScene, camera); } catch { /* compile on first frame instead */ }
  mark('compile');
  loading.style.display = 'none';
  if (DEBUG) console.log('city ready', city.counts, Math.round(performance.now() - t0) + 'ms');
  canvas.focus();
  // developer panel: lil-gui + stats.js, downloaded only with ?debug=1&gui
  if (DEBUG && new URLSearchParams(location.search).has('gui')) {
    void import('./debugPanel').then((m) => {
      dbg = m.setupDebug({
        renderer, scene, fog: scene.fog as THREE.Fog, rig, business, park,
        setTime: (t) => { atmos.setTime(t); $('timeBtn').textContent = TIME_LABEL[t]; },
        setRain: (on) => { atmos.rain = on; },
        info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
      });
    });
  }
  requestAnimationFrame(tick);
}

resize();
start();
