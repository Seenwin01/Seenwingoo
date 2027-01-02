/**
 * Business game, the world side: which shophouse bays can be rented or bought (plots), how busy each is, and what
 * the street shows — a sign and a few things out front for every business, a "for rent" board on empty bays.
 * The rules live in economy.ts; the panels in businessUi.ts.
 *
 * Saved in this browser only (city_biz) — separate from the main game's profile and progress.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityData } from './cityGeometry';
import type { Town } from './plaza';
import { advance, BIZ, HOURS, initState, nowHour, shopName, topUpRivals, type EconState, type Plot, type Purse, type Shop, type World } from './economy';

/** one save per district (Tha Phae keeps the original key so older saves still load) */
const keyFor = (zone: string) => (zone === 'thaphae' ? 'city_biz' : `city_biz_${zone}`);
const PLOT_R = 170; // plots within this distance of the gate
const MAX_PLOTS = 70;

function loadKey(key: string): EconState | null {
  try { const v = localStorage.getItem(key); const s = v ? (JSON.parse(v) as EconState) : null; return s && s.v === 1 ? s : null; } catch { return null; }
}
function load(zone: string): { st: EconState | null; legacy: boolean } {
  const own = loadKey(keyFor(zone));
  if (own || zone === 'thaphae') return { st: own, legacy: zone === 'thaphae' && !!own && !own.zone };
  // before per-district saves, every district wrote 'city_biz': adopt it here only if it was written here
  const old = loadKey('city_biz');
  return old && (old.zone === zone || !old.zone) ? { st: old, legacy: !old.zone } : { st: null, legacy: false };
}
/** plot ids encode the shop front position: round(x) * 10007 + round(z) */
function plotPos(id: number): [number, number] { const x = Math.round(id / 10007); return [x, id - x * 10007]; }

/** distance from a point to a polyline, and that segment's index */
function distToLine(line: number[], x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i < line.length / 2 - 1; i++) {
    const ax = line[i * 2], az = line[i * 2 + 1], bx = line[i * 2 + 2], bz = line[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** Pick rentable bays from the street-facing shop fronts and rate how many people walk past each. */
export function makePlots(town: Town, data: CityData, centre: THREE.Vector2, avoid: (x: number, z: number) => boolean): Plot[] {
  const fronts = town.shopFronts
    .filter((f) => Math.hypot(f.x - centre.x, f.z - centre.y) < PLOT_R)
    .sort((a, b) => Math.hypot(a.x - centre.x, a.z - centre.y) - Math.hypot(b.x - centre.x, b.z - centre.y));
  const out: Plot[] = [];
  for (const f of fronts) {
    if (out.length >= MAX_PLOTS) break;
    if (out.some((p) => Math.hypot(p.x - f.x, p.z - f.z) < 7)) continue;
    if (avoid(f.x, f.z)) continue;
    // the nearest road: wider and better-known streets carry more people
    let rd = Infinity, width = 6, name = '';
    data.r.forEach(([line, w], i) => {
      const d = distToLine(line, f.x, f.z);
      if (d < rd) { rd = d; width = w; name = (data.rn?.[i] ?? '').split('|')[0]; }
    });
    const d = Math.hypot(f.x - centre.x, f.z - centre.y);
    let t = Math.exp(-d / 150) * (0.55 + 0.45 * Math.min(1, width / 12));
    if (/ราชดำเนิน|ท่าแพ/.test(name)) t += 0.15;
    if (town.inPlaza(f.x + f.nx * 4, f.z + f.nz * 4)) t += 0.15;
    t = Math.max(0.15, Math.min(1, t));
    // a stable id from the position: the same bay keeps its id when other plots change
    out.push({ id: Math.round(f.x) * 10007 + Math.round(f.z), x: f.x, z: f.z, nx: f.nx, nz: f.nz, traffic: Math.round(t * 100) / 100, street: name });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Street visuals
// ---------------------------------------------------------------------------------------------------------------
function signTexture(s: Shop) {
  const info = BIZ[s.type];
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = info.colours[0]; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = s.owner === 'me' ? '#e8c35a' : 'rgba(255,255,255,0.55)'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 116);
  g.fillStyle = info.colours[1]; g.textBaseline = 'middle';
  g.font = '64px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  g.textAlign = 'center'; g.fillText(info.icon, 68, 66);
  g.textAlign = 'left';
  let size = 52;
  g.font = `700 ${size}px "Noto Sans Thai", system-ui, sans-serif`;
  while (g.measureText(s.name).width > 360 && size > 28) { size -= 4; g.font = `700 ${size}px "Noto Sans Thai", system-ui, sans-serif`; }
  g.fillText(s.name, 128, 56);
  g.font = '500 22px "Noto Sans Thai", system-ui, sans-serif';
  g.globalAlpha = 0.85;
  g.fillText(s.owner === 'me' ? `★ ร้านของคุณ · ${info.name}` : info.name, 130, 102);
  g.globalAlpha = 1;
  if (s.ask) { g.fillStyle = '#d23a2a'; g.fillRect(430, 0, 82, 40); g.fillStyle = '#fff'; g.font = '700 26px "Noto Sans Thai", sans-serif'; g.textAlign = 'center'; g.fillText('ขาย', 471, 21); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const rentTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas'); c.width = 256; c.height = 192;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f7f3e8'; g.fillRect(0, 0, 256, 192);
    g.fillStyle = '#c0392b'; g.fillRect(0, 0, 256, 58);
    g.fillStyle = '#fff'; g.font = '700 40px "Noto Sans Thai", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ว่าง', 128, 30);
    g.fillStyle = '#2b2b2b'; g.font = '700 34px "Noto Sans Thai", system-ui, sans-serif';
    g.fillText('ให้เช่า / ขาย', 128, 98);
    g.font = '500 22px "Noto Sans Thai", system-ui, sans-serif'; g.fillStyle = '#555';
    g.fillText('เปิดร้านของคุณที่นี่', 128, 148);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
})();

const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: string) => {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const c = new THREE.Color(col);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3])), 3));
  return g;
};
const cyl = (r: number, h: number, x: number, y: number, z: number, col: string) => {
  const g = new THREE.CylinderGeometry(r, r, h, 10).translate(x, y + h / 2, z);
  const c = new THREE.Color(col);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3])), 3));
  g.deleteAttribute('uv');
  return g;
};
const strip = (g: THREE.BufferGeometry) => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g; };

/** things out front, in shop-local space: +z out of the shop, x along the wall, the wall at z = 0 */
function frontProps(s: Shop): { geo: THREE.BufferGeometry; solids: Array<[number, number, number]> } {
  const g: THREE.BufferGeometry[] = [];
  const solids: Array<[number, number, number]> = [];
  const [main] = BIZ[s.type].colours;
  if (s.type === 'cafe' || s.type === 'noodle') {
    const top = s.type === 'cafe' ? '#d9c6a3' : '#c9ced2';
    const tables = s.type === 'noodle' ? (s.level >= 2 ? [0.0, 1.25] : [0.7]) : s.level >= 2 ? [-0.9, 0.9] : [0.6];
    for (const x of tables) {
      g.push(cyl(0.32, 0.03, x, 0.72, 0.75, top), cyl(0.04, 0.72, x, 0, 0.75, '#3a3a3a'));
      for (const dx of [-0.42, 0.42]) g.push(cyl(0.15, 0.03, x + dx, 0.42, 0.75, s.type === 'cafe' ? '#7a5030' : '#d03a2a'), cyl(0.025, 0.42, x + dx, 0, 0.75, '#333'));
      solids.push([x, 0.75, 0.55]);
    }
    if (s.type === 'noodle') { g.push(box(0.8, 0.85, 0.5, -1.35, 0, 0.4, '#b9bfc4'), box(0.8, 0.35, 0.5, -1.35, 0.85, 0.4, '#dfe9ee'), cyl(0.16, 0.22, -1.5, 0.85, 0.4, '#8a8f94')); solids.push([-1.35, 0.4, 0.5]); }
    if (s.type === 'cafe') { g.push(box(0.5, 0.9, 0.08, -0.95, 0, 0.9, '#2c2c2c'), box(0.44, 0.6, 0.02, -0.95, 0.2, 0.95, '#3f5b3d')); }
  } else if (s.type === 'souvenir') {
    for (const x of [-0.8, 0.8]) {
      g.push(box(0.9, 1.5, 0.35, x, 0, 0.3, '#6b4a2f'));
      const cols = ['#c0392b', '#e0a52c', '#3a6ea5', '#8e44ad', '#2e8b57'];
      for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) g.push(box(0.16, 0.2, 0.12, x - 0.3 + j * 0.2, 0.35 + k * 0.42, 0.48, cols[(k * 4 + j + s.id) % 5]));
      solids.push([x, 0.35, 0.55]);
    }
  } else if (s.type === 'massage') {
    for (const x of [-0.7, 0.7]) {
      g.push(box(0.6, 0.4, 1.0, x, 0, 0.75, '#3c6e57'), box(0.6, 0.55, 0.15, x, 0.4, 0.3, '#3c6e57'), box(0.5, 0.12, 0.4, x, 0.4, 0.95, '#e9efe3'));
      solids.push([x, 0.75, 0.55]);
    }
  } else {
    g.push(box(0.08, 1.2, 0.08, 0, 0, 0.95, '#444'), box(0.7, 0.5, 0.05, 0, 1.0, 0.95, main));
    for (const x of [-1.0, 1.0]) g.push(cyl(0.22, 0.4, x, 0, 0.5, '#8b5a3c'), cyl(0.3, 0.45, x, 0.4, 0.5, '#3f7d3a'));
    solids.push([-1.0, 0.5, 0.35], [1.0, 0.5, 0.35]);
  }
  return { geo: mergeGeometries(g.map(strip)), solids };
}

/** where the shopkeeper stands, clear of the tables, carts and racks frontProps puts out (shop-local x, z) */
function keeperLocal(s: Shop): [number, number] {
  switch (s.type) {
    case 'cafe': return s.level >= 2 ? [0, 0.45] : [-0.3, 0.45];
    case 'noodle': return s.level >= 2 ? [-0.68, 0.6] : [-0.6, 0.75];
    case 'souvenir': return [0, 0.5];
    case 'massage': return [0, 0.6];
    default: return [0.5, 0.5];
  }
}

export class Business {
  readonly group = new THREE.Group();
  readonly plots: Plot[];
  readonly plotMap: Map<number, Plot>;
  st: EconState;
  private shopMeshes = new Map<number, { obj: THREE.Group; key: string; mat: THREE.MeshStandardMaterial }>();
  private rentMesh: THREE.Mesh | null = null;
  private propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  private solids: Array<[number, number, number]> = [];
  private night = 0;
  /** what the last offline catch-up earned (shown once by the UI) */
  away: { rev: number; cost: number; cust: number; hours: number; skipped: number } | null = null;
  /** called after every simulated hour and every change */
  onChange: (() => void) | null = null;
  readonly purse: Purse;

  private key = 'city_biz';

  constructor(town: Town, data: CityData, centre: THREE.Vector2, private high: boolean, avoid: (x: number, z: number) => boolean, purse: Purse, zone = 'thaphae') {
    this.purse = purse;
    this.plots = makePlots(town, data, centre, avoid);
    this.plotMap = new Map(this.plots.map((p) => [p.id, p]));
    this.key = keyFor(zone);
    const { st: saved, legacy } = load(zone);
    // never throw a save away: when the map moved a little (roads refitted, new OSM data) move each shop to the
    // plot nearest to where it stood; keep a copy of the untouched save first
    let fits = false;
    if (saved) {
      const used = new Set<number>();
      let matched = 0;
      // the player's shops first, so they get the closest plots
      const order = saved.shops.map((_, i) => i).sort((a, b) => Number(saved.shops[b].owner === 'me') - Number(saved.shops[a].owner === 'me'));
      // plot ids are negative west/north of the centre, so "not found" is null, not -1
      const moved = new Array<number | null>(saved.shops.length).fill(null);
      for (const i of order) {
        const sh = saved.shops[i];
        if (this.plotMap.has(sh.plot) && !used.has(sh.plot)) { used.add(sh.plot); moved[i] = sh.plot; matched++; continue; }
        const [x, z] = plotPos(sh.plot);
        // the player's own shops are never dropped: they take the nearest free plot however far the map moved
        let best: number | null = null, bd = sh.owner === 'me' ? Infinity : 10;
        for (const p of this.plots) { if (used.has(p.id)) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p.id; } }
        if (best !== null) { used.add(best); moved[i] = best; if (bd < 10) matched++; }
      }
      // "foreign": an untagged save found while a district OTHER than Tha Phae looks for one (before per-district
      // saves every district wrote 'city_biz'), whose plots don't match here — leave it alone for Tha Phae.
      // Tha Phae owns 'city_biz', so a save there is always its own, however far the plots moved.
      const foreign = legacy && zone !== 'thaphae' && saved.shops.length > 0 && matched / saved.shops.length < 0.6;
      if (moved.some((m, i) => m !== saved.shops[i].plot) || foreign) try { localStorage.setItem(`${this.key}_backup`, JSON.stringify(saved)); } catch { /* */ }
      if (!foreign) {
        saved.shops = saved.shops.filter((sh, i) => { const m = moved[i]; if (m === null) return false; sh.plot = m; return true; });
        saved.offers = (saved.offers ?? []).filter((o) => saved.shops.some((sh) => sh.id === o.shop));
        fits = true;
      }
    }
    this.st = fits ? saved! : initState(this.plots);
    this.st.zone = zone;
    // older saves may hold shops named "undefined" (the negative-index bug): give them a real name
    for (const sh of this.st.shops) if (!sh.name || sh.name === 'undefined') sh.name = shopName(sh.type, sh.id * 3 + sh.plot);
    if (fits) {
      // older saves: bring the rival shops up to the full set
      topUpRivals(this.st, this.plots.slice().sort((a, b) => b.traffic - a.traffic).filter((_, i) => i % 3 !== 0));
      const now = nowHour();
      if (now > this.st.hour) {
        const r = advance(this.st, this.plotMap, now, { rain: 0, market: false }, purse, true);
        if (r.hours && this.st.shops.some((s) => s.owner === 'me')) this.away = r;
      }
    }
    this.save();
    this.rebuild();
  }

  save() { try { localStorage.setItem(this.key, JSON.stringify(this.st)); } catch { /* private mode */ } }

  shopAt(plotId: number) { return this.st.shops.find((s) => s.plot === plotId) ?? null; }
  plotOf(s: Shop) { return this.plotMap.get(s.plot)!; }
  mine() { return this.st.shops.filter((s) => s.owner === 'me'); }
  isOpen(s: Shop, hod = ((nowHour() % 24) + 24) % 24) { const [a, b] = HOURS[s.hours]; return hod >= a && hod < b; }

  /** the plot whose front the cat stands at */
  nearest(x: number, z: number, r = 2.0) {
    let best: Plot | null = null, bd = r;
    for (const p of this.plots) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  /** pedestrians: an open business right here draws people in (used by the crowd's window-shopping) */
  pull(x: number, z: number): { nx: number; nz: number; chance: number; mine: boolean; x: number; z: number } | null {
    const p = this.nearest(x, z, 3.2);
    if (!p) return null;
    const s = this.shopAt(p.id);
    if (!s || !this.isOpen(s)) return null;
    return { nx: p.nx, nz: p.nz, chance: Math.min(0.8, 0.25 + s.rep * 0.5), mine: s.owner === 'me', x: p.x, z: p.z };
  }

  /** where shopkeepers stand: beside the door of each open business */
  keeperSpots() {
    const out: Array<{ x: number; z: number; nx: number; nz: number; id: number }> = [];
    const hod = ((nowHour() % 24) + 24) % 24;
    for (const s of this.st.shops) {
      const p = this.plotMap.get(s.plot);
      if (!p || !this.isOpen(s, hod)) continue;
      // a free spot among the things out front (shop-local: x along the wall, z out from it)
      const [lx, lz] = keeperLocal(s);
      const wx = p.x - p.nx * 1.3, wz = p.z - p.nz * 1.3;
      out.push({ x: wx + lx * p.nz + lz * p.nx, z: wz - lx * p.nx + lz * p.nz, nx: p.nx, nz: p.nz, id: s.id });
    }
    return out;
  }

  /** steam sources: the noodle pot and the coffee on the table of each open food business */
  steamSpots() {
    const out: Array<{ x: number; y: number; z: number }> = [];
    const hod = ((nowHour() % 24) + 24) % 24;
    for (const s of this.st.shops) {
      if ((s.type !== 'noodle' && s.type !== 'cafe') || !this.isOpen(s, hod)) continue;
      const p = this.plotMap.get(s.plot);
      if (!p) continue;
      const [lx, lz, y] = s.type === 'noodle' ? [-1.5, 0.4, 1.35] : [s.level >= 2 ? 0.9 : 0.6, 0.75, 0.95];
      const wx = p.x - p.nx * 1.3, wz = p.z - p.nz * 1.3;
      out.push({ x: wx + lx * p.nz + lz * p.nx, y, z: wz - lx * p.nx + lz * p.nz });
    }
    return out;
  }

  hit(x: number, z: number, r: number) {
    for (const [sx, sz, sr] of this.solids) if (Math.hypot(sx - x, sz - z) < sr + r) return true;
    return false;
  }

  /** one call per frame: runs any game hours that have passed */
  update(world: World) {
    const now = nowHour();
    if (now > this.st.hour) {
      advance(this.st, this.plotMap, now, world, this.purse);
      this.save();
      this.rebuild();
      this.onChange?.();
    }
  }

  /** after the player changes something */
  changed() { this.save(); this.rebuild(); this.onChange?.(); }

  setNight(k: number) {
    this.night = k;
    const hod = ((nowHour() % 24) + 24) % 24;
    for (const [id, m] of this.shopMeshes) {
      const s = this.st.shops.find((q) => q.id === id);
      m.mat.emissiveIntensity = s && this.isOpen(s, hod) ? 0.25 + k * 0.9 : 0.05;
    }
  }

  /** (re)build the signs and front props; unchanged shops keep their meshes */
  rebuild() {
    const seen = new Set<number>();
    this.solids = [];
    for (const s of this.st.shops) {
      const p = this.plotMap.get(s.plot);
      if (!p) continue;
      seen.add(s.id);
      const key = `${s.type}|${s.name}|${s.owner}|${s.level}|${s.ask ? 1 : 0}`;
      const yaw = Math.atan2(p.nx, p.nz);
      // the wall is 1.3 m behind the front point (see plaza.ts)
      const wx = p.x - p.nx * 1.3, wz = p.z - p.nz * 1.3;
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const old = this.shopMeshes.get(s.id);
      if (!old || old.key !== key) {
        if (old) { this.group.remove(old.obj); old.obj.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); old.mat.map?.dispose(); old.mat.dispose(); }
        const obj = new THREE.Group();
        const tex = signTexture(s);
        const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.25, roughness: 0.6 });
        mat.userData.noWet = true;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), mat);
        sign.position.set(0, 3.32, 0.16);
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.75, 0.1), this.propMat);
        back.position.set(0, 3.32, 0.1);
        const fp = frontProps(s);
        const props = new THREE.Mesh(fp.geo, this.propMat);
        props.castShadow = props.receiveShadow = this.high;
        obj.add(sign, back, props);
        obj.position.set(wx, 0.1, wz);
        obj.rotation.y = yaw;
        obj.userData.noTile = true;
        this.group.add(obj);
        this.shopMeshes.set(s.id, { obj, key, mat });
      }
      for (const [lx, lz, r] of frontProps(s).solids) this.solids.push([wx + lx * cos + lz * sin, wz - lx * sin + lz * cos, r]);
    }
    for (const [id, m] of this.shopMeshes) if (!seen.has(id)) { this.group.remove(m.obj); m.mat.map?.dispose(); m.mat.dispose(); this.shopMeshes.delete(id); }
    // one merged mesh of "for rent" boards on every empty plot
    if (this.rentMesh) { this.group.remove(this.rentMesh); this.rentMesh.geometry.dispose(); }
    const geos: THREE.BufferGeometry[] = [];
    for (const p of this.plots) {
      if (this.shopAt(p.id)) continue;
      const yaw = Math.atan2(p.nx, p.nz);
      const bx = p.x - p.nx * 0.6, bz = p.z - p.nz * 0.6;
      // an A-frame board leaning slightly back, facing the street
      geos.push(new THREE.PlaneGeometry(0.62, 0.46).rotateX(-0.12).translate(0, 0.62, 0.02).rotateY(yaw).translate(bx, 0.1, bz));
      this.solids.push([bx, bz, 0.3]);
    }
    if (geos.length) {
      const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: rentTexture(), roughness: 0.7, side: THREE.DoubleSide }));
      m.userData.noTile = true;
      this.rentMesh = m;
      this.group.add(m);
    } else this.rentMesh = null;
    this.setNight(this.night);
  }
}
