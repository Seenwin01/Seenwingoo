/**
 * Traffic lights at the main junctions near the gate.
 *
 * A junction is where three or more car roads meet (at least one a main road). Its arms are
 * split into two groups by axis; the groups take turns: green 14 s → amber 3 s → all red 1.5 s.
 * Each approach gets a pole on its left kerb (Thailand drives on the left) with a three-lamp head
 * facing the oncoming traffic. Vehicles ask `blockFor` and stop at the line on red or amber.
 */
import * as THREE from 'three';
import type { CityData } from './cityGeometry';

interface Junction {
  x: number; z: number; r: number;
  axisA: number; // angle of group A's axis (radians, either direction)
  lamps: Array<{ red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial }>; // [A, B]
  /** pedestrian heads for people crossing the arms of group A / B */
  ped: Array<{ stop: THREE.MeshStandardMaterial; walk: THREE.MeshStandardMaterial }>;
  arms: number[];
  offset: number;
}

const GREEN = 14, AMBER = 3, ALLRED = 1.5, CYCLE = 2 * (GREEN + AMBER + ALLRED);

export class Signals {
  readonly group = new THREE.Group();
  private js: Junction[] = [];
  private t = 0;

  constructor(data: CityData, centre: THREE.Vector2, max = 4, offRoad: (x: number, z: number) => boolean = () => true) {
    // vertices of car roads, bucketed
    const cell = 6;
    const buckets = new Map<string, Array<{ x: number; z: number; ri: number; k: number; w: number; i: number }>>();
    data.r.forEach(([l, w, k], ri) => {
      if (k === 2 || k === 3) return;
      for (let i = 0; i < l.length; i += 2) {
        const key = Math.floor(l[i] / cell) + ',' + Math.floor(l[i + 1] / cell);
        let a = buckets.get(key);
        if (!a) buckets.set(key, (a = []));
        a.push({ x: l[i], z: l[i + 1], ri, k, w, i: i / 2 });
      }
    });
    const cands: Array<{ x: number; z: number; arms: number[]; w: number; d: number }> = [];
    const seen = new Set<string>();
    for (const list of buckets.values())
      for (const v of list) {
        const d = Math.hypot(v.x - centre.x, v.z - centre.y);
        if (d > 170) continue;
        const key = Math.round(v.x / 4) + ',' + Math.round(v.z / 4);
        if (seen.has(key)) continue;
        // arms: directions of every road leaving this point
        const arms: number[] = [];
        let major = false, wmax = 0;
        const cx = Math.floor(v.x / cell), cz = Math.floor(v.z / cell);
        for (let a = cx - 1; a <= cx + 1; a++)
          for (let b = cz - 1; b <= cz + 1; b++)
            for (const u of buckets.get(a + ',' + b) || []) {
              if (Math.hypot(u.x - v.x, u.z - v.z) > 2.5) continue;
              const l = data.r[u.ri][0];
              const n = l.length / 2;
              for (const j of [u.i - 1, u.i + 1]) {
                if (j < 0 || j >= n) continue;
                const ang = Math.atan2(l[j * 2] - u.x, l[j * 2 + 1] - u.z);
                if (!arms.some((q) => Math.abs(Math.atan2(Math.sin(q - ang), Math.cos(q - ang))) < 0.5)) arms.push(ang);
              }
              if (u.k === 0) major = true;
              wmax = Math.max(wmax, u.w);
            }
        if (arms.length >= 3 && major) { seen.add(key); cands.push({ x: v.x, z: v.z, arms, w: wmax, d }); }
      }
    cands.sort((a, b) => a.d - b.d);
    const picked: typeof cands = [];
    for (const c of cands) {
      if (picked.length >= max) break;
      if (picked.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 40)) continue;
      picked.push(c);
    }

    const poleMat = new THREE.MeshStandardMaterial({ color: '#3a3f45', roughness: 0.6, metalness: 0.4 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.5 });
    const lampMat = (c: string) => new THREE.MeshStandardMaterial({ color: '#222', emissive: c, emissiveIntensity: 0, roughness: 0.3 });
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 4.2, 8).translate(0, 2.1, 0);
    const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6).rotateZ(Math.PI / 2);
    const headGeo = new THREE.BoxGeometry(0.34, 1.0, 0.26);
    const lampGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const visorGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.18, 10, 1, true, 0, Math.PI).rotateX(Math.PI / 2);
    // walk / don't-walk figures
    const figure = (walking: boolean) => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath(); g.arc(32, 12, 6, 0, Math.PI * 2); g.fill();
      g.beginPath();
      if (walking) { g.moveTo(32, 20); g.lineTo(30, 38); g.moveTo(30, 38); g.lineTo(20, 56); g.moveTo(30, 38); g.lineTo(42, 54); g.moveTo(31, 24); g.lineTo(20, 34); g.moveTo(31, 24); g.lineTo(42, 32); }
      else { g.moveTo(32, 20); g.lineTo(32, 40); g.moveTo(32, 40); g.lineTo(26, 58); g.moveTo(32, 40); g.lineTo(38, 58); g.moveTo(32, 24); g.lineTo(24, 40); g.moveTo(32, 24); g.lineTo(40, 40); }
      g.stroke();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const stopTex = figure(false), walkTex = figure(true);
    const pedGeo = new THREE.PlaneGeometry(0.2, 0.2);
    const pedBox = new THREE.BoxGeometry(0.26, 0.5, 0.16);

    picked.forEach((c, ji) => {
      const axisA = c.arms[0];
      const lamps = [0, 1].map(() => ({ red: lampMat('#ff2a1a'), amber: lampMat('#ffb21a'), green: lampMat('#2aff7a') }));
      const ped = [0, 1].map(() => ({
        stop: new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ff3a2a', emissiveMap: stopTex, map: stopTex, emissiveIntensity: 0 }),
        walk: new THREE.MeshStandardMaterial({ color: '#111', emissive: '#3aff8a', emissiveMap: walkTex, map: walkTex, emissiveIntensity: 0 }),
      }));
      const r = c.w / 2 + 2.5;
      for (const ang of c.arms) {
        const g = Math.abs(Math.cos(ang - axisA)) > 0.707 ? 0 : 1;
        // approach comes in along -dir; traffic on it drives on its left: the kerb at (−dz, dx)·(w/2) of the outward arm
        const dx = Math.sin(ang), dz = Math.cos(ang);
        const base = new THREE.Vector3(c.x + dx * (r + 1.5), 0, c.z + dz * (r + 1.5));
        // left side of traffic heading into the junction (direction −d): left = (−dz, dx) rotated… (dz·-1, -dx·-1)
        const lx = -dz, lz = dx;
        base.x += lx * (c.w / 2 + 0.6); base.z += lz * (c.w / 2 + 0.6);
        // the pole stands on the pavement: step it further out (sideways, then back along the arm) until it is off
        // every carriageway; a corner with no pavement gets no pole rather than one in the lane
        let placed = offRoad(base.x, base.z);
        for (let k = 1; k <= 12 && !placed; k++) {
          const side = (k % 4) * 0.5, back = Math.floor(k / 4) * 1.2;
          const tx = base.x + lx * side + dx * back, tz = base.z + lz * side + dz * back;
          if (offRoad(tx, tz)) { base.set(tx, 0, tz); placed = true; }
        }
        if (!placed) continue;
        const pole = new THREE.Group();
        pole.position.copy(base);
        pole.rotation.y = ang; // head faces outward along the arm, towards oncoming traffic
        pole.add(new THREE.Mesh(poleGeo, poleMat));
        const arm = new THREE.Mesh(armGeo, poleMat);
        arm.position.set(0.8 * (lx * Math.cos(ang) - lz * Math.sin(ang)) * -1, 4.1, 0);
        pole.add(arm);
        const head = new THREE.Group();
        head.position.set(0, 3.2, 0.12);
        head.add(new THREE.Mesh(headGeo, headMat));
        const L = lamps[g];
        [[L.red, 0.32], [L.amber, 0], [L.green, -0.32]].forEach(([mat, y]) => {
          const lamp = new THREE.Mesh(lampGeo, mat as THREE.Material);
          lamp.position.set(0, y as number, 0.12);
          head.add(lamp);
          const visor = new THREE.Mesh(visorGeo, headMat);
          visor.position.set(0, (y as number) + 0.08, 0.2);
          head.add(visor);
        });
        pole.add(head);
        // pedestrian head, facing across this arm (towards the far kerb)
        const ph = new THREE.Group();
        ph.position.set(0.12, 2.35, 0);
        ph.rotation.y = Math.PI / 2;
        ph.add(new THREE.Mesh(pedBox, headMat));
        const ps = new THREE.Mesh(pedGeo, ped[g].stop); ps.position.set(0, 0.12, 0.085); ph.add(ps);
        const pw = new THREE.Mesh(pedGeo, ped[g].walk); pw.position.set(0, -0.12, 0.085); ph.add(pw);
        pole.add(ph);
        pole.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
        this.group.add(pole);
      }
      this.js.push({ x: c.x, z: c.z, r, axisA, lamps, ped, arms: c.arms, offset: ji * 7 });
    });
  }

  /** 'go' | 'amber' | 'red' for group g of junction j */
  private phase(j: Junction, g: number): 'go' | 'amber' | 'red' {
    const t = (this.t + j.offset) % CYCLE;
    const half = GREEN + AMBER + ALLRED;
    const local = g === 0 ? t : (t + half) % CYCLE;
    if (local < GREEN) return 'go';
    if (local < GREEN + AMBER) return 'amber';
    return 'red';
  }

  update(dt: number) {
    this.t += dt;
    for (const j of this.js)
      for (let g = 0; g < 2; g++) {
        const p = this.phase(j, g), L = j.lamps[g];
        L.green.emissiveIntensity = p === 'go' ? 3.2 : 0;
        L.amber.emissiveIntensity = p === 'amber' ? 3.2 : 0;
        L.red.emissiveIntensity = p === 'red' ? 3.2 : 0;
        L.green.color.set(p === 'go' ? '#2f8f55' : '#1a1d1f');
        L.amber.color.set(p === 'amber' ? '#b07a1a' : '#1a1d1f');
        L.red.color.set(p === 'red' ? '#a3241a' : '#1a1d1f');
        // people may cross group g's arms while g is red and the other way is flowing; the green figure flashes on amber
        const other = this.phase(j, 1 - g);
        const walk = p === 'red' && other === 'go';
        const flash = p === 'red' && other === 'amber' && (this.t * 2) % 1 < 0.5;
        j.ped[g].walk.emissiveIntensity = walk || flash ? 2.5 : 0;
        j.ped[g].stop.emissiveIntensity = walk || flash ? 0 : 2.5;
      }
  }

  /** distance to the stop line ahead if the light facing this vehicle says stop; Infinity otherwise */
  blockFor(x: number, z: number, heading: number, look: number): number {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let best = Infinity;
    for (const j of this.js) {
      const dx = j.x - x, dz = j.z - z;
      const along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
      if (along < 0 || across > j.r + 3) continue;
      const toLine = along - j.r;
      if (toLine < 0.5 || toLine > look) continue; // already in the junction (or past the line): clear it
      const g = Math.abs(Math.cos(heading - j.axisA)) > 0.707 ? 0 : 1;
      const p = this.phase(j, g);
      // amber: stop if there is room to, otherwise go through
      if (p === 'red' || (p === 'amber' && toLine > 6)) best = Math.min(best, toLine);
    }
    return best;
  }

  /** nearest junction within 30 m whose pedestrian signal is showing walk (for the crossing beeps) */
  walkingNear(x: number, z: number): { d: number; x: number; z: number; fast: boolean } | null {
    let best: { d: number; x: number; z: number; fast: boolean } | null = null;
    for (const j of this.js) {
      const d = Math.hypot(x - j.x, z - j.z);
      if (d > 30 || (best && d > best.d)) continue;
      for (let g = 0; g < 2; g++) {
        const p = this.phase(j, g), o = this.phase(j, 1 - g);
        if (p === 'red' && (o === 'go' || o === 'amber')) { best = { d, x: j.x, z: j.z, fast: o === 'amber' }; break; }
      }
    }
    return best;
  }

  /** may a pedestrian at (x, z) step off the kerb here? (only matters right at a signalled junction) */
  pedOk(x: number, z: number): boolean {
    for (const j of this.js) {
      const d = Math.hypot(x - j.x, z - j.z);
      if (d > j.r + 7) continue;
      // which arm is being crossed: the one whose centre line passes closest
      let best = -1, bd = Infinity;
      j.arms.forEach((a, i) => {
        const dx = Math.sin(a), dz = Math.cos(a);
        const along = (x - j.x) * dx + (z - j.z) * dz;
        if (along < 0) return;
        const across = Math.abs((x - j.x) * dz - (z - j.z) * dx);
        if (across < bd) { bd = across; best = i; }
      });
      if (best < 0) return true;
      const g = Math.abs(Math.cos(j.arms[best] - j.axisA)) > 0.707 ? 0 : 1;
      return this.phase(j, g) === 'red' && this.phase(j, 1 - g) === 'go';
    }
    return true;
  }

  stats() { return { junctions: this.js.length, at: this.js.map((j) => [Math.round(j.x), Math.round(j.z)]), phases: this.js.map((j) => [this.phase(j, 0), this.phase(j, 1)]) }; }
}
