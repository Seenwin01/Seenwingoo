/**
 * Thai street-name signs at junctions near the gate, from the real OpenStreetMap road names:
 * a pole on the corner with one blade per street, parallel to it — Thai name on top ("ถนน" shortened
 * to "ถ."), English below — white on blue like Thai municipal street signs, printed on both faces.
 * The same blades hang on the traffic-light mast arms (signals.ts), naming the street being crossed.
 */
import * as THREE from 'three';
import type { CityData } from './cityGeometry';

const bladeCache = new Map<string, THREE.CanvasTexture>();
export function bladeTexture(th: string, en: string) {
  const hit = bladeCache.get(th + '|' + en);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1a4f9e';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (txt: string, max: number, px: number, weight: number) => {
    let s = px;
    g.font = `${weight} ${s}px "Noto Sans Thai", system-ui, sans-serif`;
    while (g.measureText(txt).width > max && s > 14) { s -= 2; g.font = `${weight} ${s}px "Noto Sans Thai", system-ui, sans-serif`; }
  };
  if (th) { fit(th, 470, 56, 700); g.fillText(th, 256, en ? 50 : 66); }
  if (en) { fit(en, 470, th ? 28 : 48, 600); g.fillText(en, 256, th ? 96 : 66); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  bladeCache.set(th + '|' + en, t);
  return t;
}

export const shortTh = (s: string) => s.replace(/^ถนน\s*/, 'ถ.').replace(/^ซอย\s*/, 'ซ.');
export const shortEn = (s: string) => s.replace(/\bRoad\b/i, 'Rd.').replace(/\bSoi\b/i, 'Soi');

export function buildStreetSigns(data: CityData, centre: THREE.Vector2, max = 12) {
  const group = new THREE.Group();
  group.name = 'streetSigns';
  const names = data.rn;
  if (!names || names.length !== data.r.length) return { group, count: 0 };
  // named road vertices
  const cell = 6;
  const verts = new Map<string, Array<{ x: number; z: number; ri: number; i: number }>>();
  data.r.forEach(([l, , k], ri) => {
    if (k === 2 || !names[ri]) return;
    for (let i = 0; i < l.length; i += 2) {
      const key = Math.floor(l[i] / cell) + ',' + Math.floor(l[i + 1] / cell);
      let a = verts.get(key);
      if (!a) verts.set(key, (a = []));
      a.push({ x: l[i], z: l[i + 1], ri, i: i / 2 });
    }
  });
  const signs: Array<{ x: number; z: number; blades: Array<{ ang: number; th: string; en: string }> }> = [];
  const dir = (ri: number, i: number) => {
    const l = data.r[ri][0], n = l.length / 2;
    const j = i < n - 1 ? i + 1 : i - 1;
    return Math.atan2(l[j * 2] - l[i * 2], l[j * 2 + 1] - l[i * 2 + 1]);
  };
  const cand: Array<{ x: number; z: number; d: number; roads: Map<string, { ri: number; i: number }> }> = [];
  for (const list of verts.values())
    for (const v of list) {
      const d = Math.hypot(v.x - centre.x, v.z - centre.y);
      if (d > 170) continue;
      const roads = new Map<string, { ri: number; i: number }>();
      const cx = Math.floor(v.x / cell), cz = Math.floor(v.z / cell);
      for (let a = cx - 1; a <= cx + 1; a++)
        for (let b = cz - 1; b <= cz + 1; b++)
          for (const u of verts.get(a + ',' + b) || []) {
            if (Math.hypot(u.x - v.x, u.z - v.z) > 2.5) continue;
            const nm = names[u.ri];
            if (!roads.has(nm)) roads.set(nm, { ri: u.ri, i: u.i });
          }
      if (roads.size >= 2) cand.push({ x: v.x, z: v.z, d, roads });
    }
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand) {
    if (signs.length >= max) break;
    if (signs.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 25)) continue;
    const blades: Array<{ ang: number; th: string; en: string }> = [];
    let wmax = 6;
    for (const [nm, { ri, i }] of c.roads) {
      const [th, en] = nm.split('|');
      blades.push({ ang: dir(ri, i), th: th ? shortTh(th) : '', en: en ? shortEn(en) : '' });
      wmax = Math.max(wmax, data.r[ri][1]);
      if (blades.length >= 2) break;
    }
    // stand on the corner between the first two streets, off the carriageway
    const a0 = blades[0].ang, a1 = blades[1].ang;
    const mid = Math.atan2(Math.sin(a0) + Math.sin(a1), Math.cos(a0) + Math.cos(a1));
    const off = wmax / 2 + 2.2;
    signs.push({ x: c.x + Math.sin(mid) * off * 1.3, z: c.z + Math.cos(mid) * off * 1.3, blades });
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: '#8b9096', roughness: 0.5, metalness: 0.6 });
  const poleGeo = new THREE.CylinderGeometry(0.045, 0.05, 3.1, 8).translate(0, 1.55, 0);
  for (const s of signs) {
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(s.x, 0.1, s.z);
    pole.castShadow = true;
    group.add(pole);
    s.blades.forEach((b, k) => {
      // two single-sided faces back to back, so the text reads correctly from both sides
      const mat = new THREE.MeshStandardMaterial({ map: bladeTexture(b.th, b.en), roughness: 0.45 });
      for (const flip of [0, Math.PI]) {
        const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), mat);
        // parallel to the street, centred off the pole
        blade.position.set(s.x + Math.sin(b.ang) * 0.6, 3.0 - k * 0.34, s.z + Math.cos(b.ang) * 0.6);
        blade.rotation.y = b.ang + Math.PI / 2 + flip;
        group.add(blade);
      }
    });
  }
  return { group, count: signs.length };
}
