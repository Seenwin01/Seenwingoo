/**
 * More of the city: districts reached by red truck (รถแดง), and the jobs that live in them.
 *
 *  - 🚐 ป้ายรถแดง: ride to another district (a new real map: Kad Luang by the Ping river, Wat Chedi Luang / Wat Phra
 *    Singh, Si Phum corner of the moat), or drive the red truck yourself as a job.
 *  - 🎣 fisherman at the moat / the Ping, 🗺️ tour guide (lead tourists, answer a question about the place),
 *    📸 photographer (photo missions at landmarks), 🏮 walking-street vendor, ☕ barista, 🐱 find the lost kitten.
 *  - 🏮 Yi Peng festival: release sky lanterns, float a krathong; at night the sky fills with lanterns.
 *
 * In-game coins only; saved in this browser, separate from the main game's profile.
 */
import * as THREE from 'three';
import { Jobs, beacon, type JobDef, type Mission, type JobCat } from './jobs';
import { cityEvents, cityCollect, cityFeel } from './events';
import { wallet, fmt } from './wallet';
import { buildModel } from './vehicles';
import { Cat } from './cat';

export const ZONES: Array<{ id: string; name: string; blurb: string }> = [
  { id: 'thaphae', name: 'ประตูท่าแพ', blurb: 'ลานประตูเมือง ลานกิจกรรม สนามวิ่งแข่ง' },
  { id: 'kadluang', name: 'กาดหลวง · ริมปิง', blurb: 'ตลาดวโรรส สะพานนวรัฐ ตกปลาแม่น้ำปิง' },
  { id: 'chediluang', name: 'วัดเจดีย์หลวง · วัดพระสิงห์', blurb: 'ใจกลางเมืองเก่า วัดใหญ่ งานไกด์และช่างภาพ' },
  { id: 'siphum', name: 'แจ่งศรีภูมิ · คูเมือง', blurb: 'มุมคูเมืองตะวันออกเฉียงเหนือ สนามวิ่งริมคูเมือง' },
];
const FARE = 20;
export const FISH_LIST = [
  { n: 'ปลานิล', p: 20, w: 30, kg: 0.8 }, { n: 'ปลาตะเพียน', p: 25, w: 25, kg: 0.6 }, { n: 'ปลาช่อน', p: 40, w: 15, kg: 1.5 }, { n: 'ปลาแรด', p: 60, w: 10, kg: 3 },
  { n: 'กุ้งก้ามกราม', p: 70, w: 8, kg: 0.3 }, { n: 'รองเท้าแตะเก่า 😅', p: 0, w: 9, kg: 0.4 }, { n: 'ปลาบึก!! 🐟', p: 220, w: 3, kg: 60 },
];

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
const rnd = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const shortName = (n: string) => n.split('|')[0].trim();

/** named places worth visiting (temples, gates, corners, markets, monuments, bridges) */
export function landmarks(j: Jobs) {
  const re = /วัด|ประตู|แจ่ง|อนุสาวรีย์|ตลาด|กาด|สะพาน|เจดีย์|Wat |Gate|Corner|Monument|Market|Bridge|Chedi/i;
  const seen = new Set<string>();
  const out: Array<{ x: number; z: number; name: string }> = [];
  for (const [x, z, n] of j.host.data.p) {
    const name = shortName(n);
    if (!re.test(n) || seen.has(name)) continue;
    seen.add(name);
    const f = j.free(x, z, 0.6);
    if (f) out.push({ x: f.x, z: f.y, name });
  }
  return out;
}

/** a simple person (tourist, passenger): body, head, hat */
function person(seed: number) {
  const g = new THREE.Group();
  const cols = ['#e0483a', '#1f6fb2', '#f2c14e', '#2e8b57', '#7a1f8c', '#f07aa8'];
  const shirt = new THREE.MeshStandardMaterial({ color: cols[seed % cols.length], roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: ['#e8c09a', '#c99672', '#f1d2b4'][seed % 3], roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: '#3a3f4a', roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 4, 10), shirt); body.position.y = 1.05;
  const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.55, 4, 8), pants); legs.position.y = 0.45;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), skin); head.position.y = 1.6;
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.26, 0.08, 14), new THREE.MeshStandardMaterial({ color: '#efe2c0', roughness: 0.9 })); hat.position.y = 1.74;
  g.add(body, legs, head, hat);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}

function findWaterEdge(j: Jobs, near: THREE.Vector2, maxD = 160) {
  const d = j.host.data;
  const lines: number[][] = [...d.w, ...d.ww.map(([l]) => l)];
  let best: { p: THREE.Vector2; n: THREE.Vector2 } | null = null, bd = 1e9;
  for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) {
    const a = new THREE.Vector2(l[i], l[i + 1]), b = new THREE.Vector2(l[i + 2], l[i + 3]);
    const len = a.distanceTo(b);
    for (let s = 0; s < len; s += 6) {
      const p = a.clone().lerp(b, s / Math.max(len, 1e-6));
      const dist = p.distanceTo(near);
      if (dist > maxD || dist > bd) continue;
      const t = b.clone().sub(a).normalize();
      for (const sgn of [1, -1]) {
        const n = new THREE.Vector2(-t.y * sgn, t.x * sgn);
        for (const off of [2.5, 4, 6]) {
          const q = p.clone().addScaledVector(n, off);
          if (j.clear(q.x, q.y, 0.7) && !j.host.grid.onRoad(q.x, q.y)) { bd = dist; best = { p: q, n: n.clone().negate() }; break; }
        }
        if (best && bd === dist) break;
      }
    }
  }
  return best; // p = standing spot on the bank, n = towards the water
}

function roadPoints(j: Jobs) {
  const pts: THREE.Vector2[] = [];
  for (const [l, , k] of j.host.data.r) {
    if (k > 1) continue;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const a = new THREE.Vector2(l[i], l[i + 1]), b = new THREE.Vector2(l[i + 2], l[i + 3]);
      const n = Math.max(1, Math.floor(a.distanceTo(b) / 15));
      for (let s = 0; s < n; s++) {
        const p = a.clone().lerp(b, s / n);
        if (Math.abs(p.x) < j.host.data.half - 8 && Math.abs(p.y) < j.host.data.half - 8 && !j.host.grid.blocked(p.x, p.y, 1.2)) pts.push(p);
      }
    }
  }
  return pts;
}

export function installJobs2(j: Jobs) {
  const h = j.host;
  const zone = ZONES.find((z) => z.id === h.zone) ?? ZONES[0];
  // a trip just made (the page reloaded into the new district)
  cityCollect.add('zone', zone.id);
  if (load<string | null>('city_travel_pending', null)) { save('city_travel_pending', null); setTimeout(() => { cityEvents.note('travel'); j.toast(`🚐 ถึงแล้ว: <b>${zone.name}</b><br>${zone.blurb}`, 3.5); }, 2500); }

  // ---- name boards over the landmarks of this district ---------------------------------------------------------
  for (const L of landmarks(j).slice(0, 10)) {
    if (/ท่าแพ|Tha Phae/i.test(L.name)) continue;
    const icon = /วัด|Wat|เจดีย์|Chedi/i.test(L.name) ? '🛕' : /ตลาด|กาด|Market/i.test(L.name) ? '🛒' : /สะพาน|Bridge/i.test(L.name) ? '🌉' : /อนุสาวรีย์|Monument/i.test(L.name) ? '🗿' : '🏯';
    h.addLabel(`${icon} ${L.name}`, L.x, 6, L.z, '#5b3a1e');
  }

  // ---- the red-truck stop ---------------------------------------------------------------------------------------
  let stop: THREE.Vector2 | null = null, stopDir = new THREE.Vector2(1, 0);
  for (let r = 10; r < 60 && !stop; r += 3) for (let a = 0; a < 20 && !stop; a++) {
    const x = h.spawn.x + Math.cos(a * 0.314 + 2) * r, z = h.spawn.y + Math.sin(a * 0.314 + 2) * r;
    if (!j.clear(x, z, 1.0) || h.grid.onRoad(x, z) || !h.grid.offRoad(x, z, 0.5)) continue;
    for (let k = 0; k < 8; k++) {
      const dx = Math.cos((k / 8) * Math.PI * 2), dz = Math.sin((k / 8) * Math.PI * 2);
      if (h.grid.onRoad(x + dx * 3.5, z + dz * 3.5) && !h.grid.blocked(x + dx * 3.5, z + dz * 3.5, 1.2)) { stop = new THREE.Vector2(x, z); stopDir = new THREE.Vector2(dx, dz); break; }
    }
  }
  if (stop) {
    const s = stop;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), new THREE.MeshStandardMaterial({ color: '#d8d8d8', metalness: 0.6, roughness: 0.4 }));
    pole.position.y = 1.3; g.add(pole);
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x2 = c.getContext('2d')!; x2.fillStyle = '#c8102e'; x2.beginPath(); x2.arc(64, 64, 60, 0, Math.PI * 2); x2.fill();
    x2.fillStyle = '#fff'; x2.font = 'bold 56px sans-serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillText('🚐', 64, 60);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.6 }));
    sign.position.y = 2.5; g.add(sign);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.4), new THREE.MeshStandardMaterial({ color: '#7a4a24', roughness: 0.85 }));
    bench.position.set(0.9, 0.45, 0); g.add(bench);
    g.position.set(s.x, h.ground(s.x, s.y), s.y);
    g.rotation.y = Math.atan2(stopDir.x, stopDir.y);
    j.group.add(g);
    // a parked red truck waiting at the kerb
    const truck = buildModel('songthaew', 11, true).group;
    // parked in the kerb lane: its near side 0.3 m from the kerb line, not out in the traffic lane
    let kerb = 0.5;
    while (kerb < 6 && h.grid.intoRoad(s.x + stopDir.x * kerb, s.y + stopDir.y * kerb) < 0) kerb += 0.1;
    const tp = s.clone().addScaledVector(stopDir, kerb + 1.1);
    truck.name = 'รถจอดริมถนน (parked)';
    truck.position.set(tp.x, h.ground(tp.x, tp.y), tp.y);
    truck.rotation.y = Math.atan2(stopDir.y, -stopDir.x);
    j.group.add(truck);
    j.addHit(s.x, s.y, 0.3);
    j.addHit(tp.x, tp.y, 1.6);
    h.addLabel('🚐 ป้ายรถแดง', s.x, 3.3, s.y, '#c8102e');
    j.spots.push({ x: s.x, z: s.y, r: 3.0, label: '<b>🚐 ป้ายรถแดง</b><br>นั่งรถไปย่านอื่น หรือรับงานขับรถแดง', btn: 'ขึ้นรถแดง', act: () => openTravel() });
  }
  function openTravel() {
    const rows = ZONES.map((z) => `<div class="row"><div><b>${z.name}</b>${z.id === zone.id ? ' (อยู่ที่นี่)' : ''}<small>${z.blurb}</small></div>
      <button class="btn gold" data-a="go" data-id="${z.id}" ${z.id === zone.id || wallet.get() < FARE ? 'disabled' : ''}>${z.id === zone.id ? 'อยู่ที่นี่' : `ไป · ${FARE} 🪙`}</button></div>`).join('');
    j.openHtml(`<h3>🚐 รถแดง · ไปย่านไหนดี</h3><div class="sub">แต่ละย่านเป็นแผนที่จริงคนละส่วนของเชียงใหม่ (โหลดแผนที่ใหม่ ~5–10 วินาที) · เงินและของทั้งหมดติดตัวไปด้วย</div>${rows}
      <h4>🚐 อาชีพคนขับรถแดง</h4><div class="row"><div><b>ขับรถแดงรับส่งผู้โดยสาร</b> · Lv ${j.level('drive')}<small>รับผู้โดยสารริมถนนไปส่งปลายทาง ค่าโดยสาร 40–150 🪙</small></div><button class="btn gold" data-a="drive">ขับเลย</button></div>`,
      (a, id) => {
        if (a === 'go' && wallet.spend(FARE)) {
          save('city_travel_pending', id);
          h.sound.stamp();
          const u = new URL(location.href); u.searchParams.set('area', id); u.searchParams.delete('race');
          setTimeout(() => { location.href = u.toString(); }, 400);
          j.toast('🚐 ขึ้นรถแล้ว กำลังไป…', 3);
        } else if (a === 'drive') j.start('drive');
      });
  }

  // ---- 🚐 drive the red truck ------------------------------------------------------------------------------------
  const driveJob: JobDef = {
    id: 'drive', icon: '🚐', name: 'คนขับรถแดง', event: undefined,
    blurb: 'เริ่มที่ป้ายรถแดง ขับไปรับผู้โดยสารที่ยืนรอริมถนน แล้วไปส่งปลายทาง (Shift = เร่ง)', pay: 'ค่าโดยสาร 40–150 🪙 ต่อคน · กะละ 3 คน',
    available: () => (stop ? null : 'ย่านนี้ไม่มีป้ายรถแดง'),
    start: (jj, _lv, c) => {
      const pts = roadPoints(jj);
      if (pts.length < 6) return null;
      const truck = buildModel('songthaew', 23, true).group;
      jj.group.add(truck);
      h.hideCat(true);
      const me = () => new THREE.Vector2(jj['lastCat']!.pos.x, jj['lastCat']!.pos.z);
      const pickNear = (from: THREE.Vector2, lo: number, hi: number) => rnd(pts.filter((p) => p.distanceTo(from) > lo && p.distanceTo(from) < hi)) ?? null;
      let pax = 0, paid = 0, phase: 'pick' | 'drop' = 'pick', time = 240;
      let tgt = pickNear(new THREE.Vector2(c.pos.x, c.pos.z), 40, 170);
      if (!tgt) { truck.removeFromParent(); h.hideCat(false); return null; }
      let rider = person(Math.floor(Math.random() * 9)); rider.position.set(tgt.x + 1.5, h.ground(tgt.x, tgt.y), tgt.y); jj.group.add(rider);
      let from = tgt.clone();
      const m: Mission = {
        vehicle: { speed: 7, run: 12, radius: 1.1, obj: truck },
        update(dt, cc) {
          time -= dt;
          truck.position.set(cc.pos.x, h.ground(cc.pos.x, cc.pos.z), cc.pos.z);
          truck.rotation.y = cc.heading;
          if (tgt && Math.hypot(cc.pos.x - tgt.x, cc.pos.z - tgt.y) < 3.5) {
            if (phase === 'pick') {
              rider.visible = false; phase = 'drop'; from = tgt.clone();
              tgt = pickNear(from, 70, 260) ?? pickNear(from, 40, 400);
              h.sound.stamp(); jj.toast('🧳 ผู้โดยสารขึ้นรถแล้ว ไปส่งตามจุดสีเขียว', 2);
            } else {
              const fare = Math.round(30 + from.distanceTo(tgt) * 0.4);
              paid += fare; pax++; cityEvents.note('drive');
              h.sound.coin(); jj.toast(`ส่งผู้โดยสารแล้ว ค่าโดยสาร +${fare} 🪙`, 1.8);
              rider.removeFromParent();
              if (pax >= 3) { m.result = `ขับรถแดงครบกะ ส่ง ${pax} คน`; return paid; }
              phase = 'pick'; tgt = pickNear(me(), 40, 170);
              if (!tgt) { m.result = `ส่ง ${pax} คน`; return paid; }
              rider = person(Math.floor(Math.random() * 9)); rider.position.set(tgt.x + 1.5, h.ground(tgt.x, tgt.y), tgt.y); jj.group.add(rider);
            }
          }
          if (time <= 0) { m.result = `หมดกะ ส่งผู้โดยสาร ${pax} คน`; return paid; }
          return 'go';
        },
        hud() {
          const p = me(); const d = tgt ? Math.round(p.distanceTo(tgt)) : 0;
          return `🚐 ${phase === 'pick' ? 'ไปรับผู้โดยสาร' : 'ไปส่งผู้โดยสาร'} · อีก <b>${d}</b> ม. · ส่งแล้ว <b>${pax}/3</b> · เหลือ ${Math.ceil(time)} วิ`;
        },
        target: () => tgt,
        end() { truck.removeFromParent(); rider.removeFromParent(); h.hideCat(false); },
      };
      return m;
    },
  };
  j.register(driveJob);

  // ---- 🎣 fishing ---------------------------------------------------------------------------------------------------
  const water = findWaterEdge(j, h.spawn, 200);
  const FISH = FISH_LIST;
  if (water) {
    const w = water;
    const g = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 2.6), new THREE.MeshStandardMaterial({ color: '#8a6238', roughness: 0.9 }));
    deck.position.set(0, 0.12, 0.6); deck.receiveShadow = true; g.add(deck);
    for (let i = -1; i <= 1; i += 2) for (let k = 0; k < 2; k++) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), deck.material); post.position.set(i * 1.0, 0.1, -0.5 + k * 2.2); g.add(post); }
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.3, 12, 1, true), new THREE.MeshStandardMaterial({ color: '#1f6fb2', side: THREE.DoubleSide, roughness: 0.5 }));
    bucket.position.set(-0.7, 0.33, 0); g.add(bucket);
    g.position.set(w.p.x, h.ground(w.p.x, w.p.y), w.p.y);
    g.rotation.y = Math.atan2(w.n.x, w.n.y);
    j.group.add(g);
    h.addLabel('🎣 จุดตกปลา', w.p.x, 2.6, w.p.y, '#1f6fb2');
    j.spots.push({ x: w.p.x, z: w.p.y, r: 2.4, label: '<b>🎣 จุดตกปลา</b><br>ตกปลาขาย · ลอยกระทง', btn: 'ตกปลา', act: () => j.start('fishing') });
  }
  const fishJob: JobDef = {
    id: 'fishing', icon: '🎣', name: 'ชาวประมง', event: undefined,
    blurb: 'ที่จุดตกปลาริมน้ำ: กด E เหวี่ยงเบ็ด รอทุ่นจม (!) แล้วกด E ดึงทันที', pay: 'ปลา 20–70 🪙 · ปลาบึกหายาก 220 🪙 · 8 ครั้งต่อกะ',
    available: () => (water ? null : 'ย่านนี้ไม่มีริมน้ำ (ลองกาดหลวง · ริมปิง)'),
    start: (jj, lv) => {
      if (!water) return null;
      const w = water;
      const bob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: '#e0483a', emissive: '#551010', roughness: 0.4 }));
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#eeeeee' }));
      jj.group.add(bob, line);
      bob.visible = line.visible = false;
      let state: 'idle' | 'wait' | 'bite' = 'idle', t = 0, biteAt = 0, casts = 8, pay = 0, caught: string[] = [];
      const spot = w.p.clone().addScaledVector(w.n, 4.5);
      const waterY = h.ground(w.p.x, w.p.y) - 0.35;
      const m: Mission = {
        actLabel: 'เหวี่ยงเบ็ด / ดึง',
        update(dt, cc) {
          t += dt;
          if (Math.hypot(cc.pos.x - w.p.x, cc.pos.z - w.p.y) > 6) { m.result = caught.length ? `เลิกตกปลา ได้ ${caught.length} ตัว` : 'เดินออกจากจุดตกปลา'; return pay; }
          if (state !== 'idle') {
            const bobY = waterY + (state === 'bite' ? -0.06 + Math.sin(t * 30) * 0.03 : Math.sin(t * 2.5) * 0.02);
            bob.position.set(spot.x, bobY, spot.y);
            const pos = lineGeo.attributes.position as THREE.BufferAttribute;
            pos.setXYZ(0, cc.pos.x + w.n.x * 0.4, cc.pos.y + 0.9, cc.pos.z + w.n.y * 0.4); pos.setXYZ(1, spot.x, bobY, spot.y); pos.needsUpdate = true;
            if (state === 'wait' && t > biteAt) { state = 'bite'; t = 0; h.sound.kick(0.5); }
            else if (state === 'bite' && t > 0.9 - lv * 0.02) { state = 'idle'; bob.visible = line.visible = false; casts--; jj.toast('ปลากินเหยื่อแล้วหนีไป… ดึงไม่ทัน', 1.4); }
          }
          if (casts <= 0 && state === 'idle') { m.result = `ตกปลาครบ 8 ครั้ง ได้ ${caught.length} ตัว`; return pay; }
          return 'go';
        },
        action() {
          if (state === 'idle') { state = 'wait'; t = 0; biteAt = 1.5 + Math.random() * 4; bob.visible = line.visible = true; h.sound.thump(0.4); return true; }
          if (state === 'wait') { state = 'idle'; bob.visible = line.visible = false; casts--; jj.toast('ดึงเร็วไป ปลายังไม่กิน', 1.2); return true; }
          // a bite: what is on the hook? (higher level = better luck)
          const pool = FISH.map((f) => ({ ...f, w: f.p >= 60 ? f.w * (1 + lv * 0.15) : f.w }));
          let r = Math.random() * pool.reduce((a, f) => a + f.w, 0);
          const f = pool.find((x) => (r -= x.w) < 0) ?? pool[0];
          state = 'idle'; bob.visible = line.visible = false; casts--;
          const kg = Math.round(f.kg * (0.6 + Math.random() * 0.9) * 10) / 10;
          const earn = Math.round(f.p * cityFeel.fishBoost);
          pay += earn; if (f.p > 0) { caught.push(f.n); cityEvents.note('catch_fish'); }
          cityCollect.add('fish', f.n, f.p > 0 ? kg : 0);
          if (f.p >= 100) cityFeel.slowmo(0.7);
          h.sound.coin(); h.fx.sale(spot.x, waterY + 0.5, spot.y);
          jj.toast(`🎣 ได้<b>${f.n}</b>${f.p ? ` หนัก ${kg} กก. · ${earn} 🪙${cityFeel.fishBoost > 1 ? ' (ปลาชุม ×2!)' : ''}` : ''}`, 1.8);
          return true;
        },
        hud: () => `🎣 ${state === 'idle' ? 'กด E เหวี่ยงเบ็ด' : state === 'wait' ? 'รอปลากินเหยื่อ…' : '<b style="color:#ff5a4a;font-size:20px">! ดึงเลย !</b>'} · เหลือ <b>${casts}</b> ครั้ง · ได้ ${caught.length} ตัว (${pay} 🪙)`,
        target: () => null,
        end() { bob.removeFromParent(); line.removeFromParent(); },
      };
      return m;
    },
  };
  j.register(fishJob);

  // ---- 🗺️ tour guide -------------------------------------------------------------------------------------------------
  const QUIZ: Array<{ re: RegExp; q: string; a: string[]; ok: number }> = [
    { re: /ท่าแพ|Tha Phae/i, q: 'ประตูท่าแพเป็นประตูเมืองด้านไหน?', a: ['ทิศตะวันออก', 'ทิศเหนือ', 'ทิศตะวันตก'], ok: 0 },
    { re: /เจดีย์หลวง|Chedi Luang/i, q: 'ยอดเจดีย์หลวงพังลงมาเพราะอะไร?', a: ['แผ่นดินไหว', 'น้ำท่วม', 'ฟ้าผ่า'], ok: 0 },
    { re: /พระสิงห์|Phra Singh|Phra Sing/i, q: 'วัดพระสิงห์เป็นที่ประดิษฐานพระพุทธรูปองค์ใด?', a: ['พระพุทธสิหิงค์', 'พระแก้วมรกต', 'พระพุทธชินราช'], ok: 0 },
    { re: /วโรรส|กาดหลวง|Warorot/i, q: 'คนเชียงใหม่เรียกตลาดวโรรสว่าอะไร?', a: ['กาดหลวง', 'กาดหน้ามอ', 'กาดทุ่งเกวียน'], ok: 0 },
    { re: /ศรีภูมิ|Si Phum|Sri Phum/i, q: 'แจ่งศรีภูมิอยู่มุมไหนของคูเมือง?', a: ['ตะวันออกเฉียงเหนือ', 'ตะวันตกเฉียงใต้', 'ตะวันออกเฉียงใต้'], ok: 0 },
    { re: /สะพาน|Bridge|นวรัฐ/i, q: 'สะพานนวรัฐข้ามแม่น้ำอะไร?', a: ['แม่น้ำปิง', 'แม่น้ำกก', 'แม่น้ำวัง'], ok: 0 },
    { re: /อนุสาวรีย์|Monument/i, q: 'อนุสาวรีย์สามกษัตริย์ มีพญามังรายกับกษัตริย์อีกสองพระองค์คือใคร?', a: ['พญางำเมือง และพ่อขุนรามคำแหง', 'พระนเรศวร และพระเอกาทศรถ', 'พระเจ้าตากสิน และรัชกาลที่ 1'], ok: 0 },
  ];
  const GENERAL = [
    { q: 'ใครเป็นผู้สร้างเมืองเชียงใหม่?', a: ['พญามังราย', 'พ่อขุนรามคำแหง', 'พระเจ้าอู่ทอง'], ok: 0 },
    { q: 'แม่น้ำสายหลักที่ไหลผ่านเมืองเชียงใหม่คือ?', a: ['แม่น้ำปิง', 'แม่น้ำเจ้าพระยา', 'แม่น้ำโขง'], ok: 0 },
    { q: 'ตุงล้านนาใช้ทำอะไร?', a: ['ประดับและบูชาในงานบุญ', 'ใช้จับปลา', 'ใช้กันฝน'], ok: 0 },
    { q: 'เทศกาลปล่อยโคมลอยของเชียงใหม่ชื่ออะไร?', a: ['ยี่เป็ง', 'สงกรานต์', 'ผีตาโขน'], ok: 0 },
  ];
  const guideJob: JobDef = {
    id: 'guide', icon: '🗺️', name: 'ไกด์นำเที่ยว', event: 'guide',
    blurb: 'พานักท่องเที่ยวเดินไปสถานที่สำคัญ (ห้ามเดินเร็วจนทิ้งกลุ่ม) แล้วตอบคำถามเกี่ยวกับที่นั่น', pay: 'ค่าไกด์ 60–150 🪙 · ตอบถูกได้ทิปอีก 40',
    available: (jj) => (landmarks(jj).length ? null : 'ย่านนี้ยังไม่มีสถานที่สำคัญให้นำเที่ยว'),
    start: (jj, _lv, c) => {
      const me = new THREE.Vector2(c.pos.x, c.pos.z);
      const lm = landmarks(jj).filter((l) => Math.hypot(l.x - me.x, l.z - me.y) > 25 && Math.hypot(l.x - me.x, l.z - me.y) < 280);
      const L = rnd(lm.length ? lm : landmarks(jj));
      if (!L) return null;
      const dest = new THREE.Vector2(L.x, L.z);
      const dist = dest.distanceTo(me);
      const group = [0, 1, 2].map((i) => { const p = person(i * 3 + 1); p.position.set(c.pos.x - 2 - i, 0, c.pos.z - 2); jj.group.add(p); return p; });
      const trail: THREE.Vector2[] = [];
      let phase: 'walk' | 'quiz' = 'walk', lostT = 0, wait = 0;
      const quiz = QUIZ.find((q) => q.re.test(L.name)) ?? rnd(GENERAL);
      const order = [0, 1, 2].sort(() => Math.random() - 0.5);
      let answer = -1;
      const m: Mission = {
        update(dt, cc) {
          const p = new THREE.Vector2(cc.pos.x, cc.pos.z);
          if (!trail.length || trail[trail.length - 1].distanceTo(p) > 0.8) trail.push(p.clone());
          if (trail.length > 60) trail.shift();
          // the tourists stroll along behind (1.6 m/s — walk, don't run)
          group.forEach((g, i) => {
            const goal = trail[Math.max(0, trail.length - 4 - i * 3)] ?? p;
            const cur = new THREE.Vector2(g.position.x, g.position.z);
            const d = cur.distanceTo(goal);
            if (d > 0.6) { cur.addScaledVector(goal.clone().sub(cur).normalize(), Math.min(d, 1.7 * dt)); g.rotation.y = Math.atan2(goal.x - g.position.x, goal.y - g.position.z); }
            g.position.set(cur.x, h.ground(cur.x, cur.y) + Math.abs(Math.sin(jj['t'] * 7 + i)) * 0.03, cur.y);
          });
          const gap = Math.hypot(group[0].position.x - p.x, group[0].position.z - p.y);
          lostT = gap > 14 ? lostT + dt : 0;
          if (lostT > 12) { m.result = 'นักท่องเที่ยวหลงกลุ่ม… เดินช้าลงหน่อยนะ'; return 0; }
          if (phase === 'walk' && p.distanceTo(dest) < 6 && gap < 8) { phase = 'quiz'; h.sound.fanfare(); }
          if (phase === 'quiz' && answer >= 0) {
            wait += dt;
            if (wait > 1.2) { const right = answer === quiz.ok; m.result = `นำเที่ยว${L.name}เสร็จ! ${right ? 'ตอบถูก ได้ทิป 😊' : `เฉลย: ${quiz.a[quiz.ok]}`}`; return Math.round(50 + dist * 0.35 + (right ? 40 : 0)); }
          }
          return 'go';
        },
        click(a, id) {
          if (phase !== 'quiz' || answer >= 0) return;
          if (a === 'ans') answer = Number(id);
          else if (a === 'key') answer = order[Number(id) - 1] ?? -1;
        },
        hud() {
          const p = jj['lastCat']!.pos;
          if (phase === 'walk') return `🗺️ พานักท่องเที่ยวไป <b>${L.name}</b> · อีก <b>${Math.round(Math.hypot(p.x - dest.x, p.z - dest.y))}</b> ม.<br><small>เดินปกติ อย่าวิ่งทิ้งกลุ่ม</small>`;
          const btns = order.map((i, k) => `<button class="btn ${answer < 0 ? 'gold' : i === quiz.ok ? 'gold' : ''}" data-a="ans" data-id="${i}" style="margin:3px">${k + 1}. ${quiz.a[i]}</button>`).join('');
          return `🗺️ นักท่องเที่ยวถามว่า: <b>${quiz.q}</b><div>${btns}</div>`;
        },
        target: () => (phase === 'walk' ? dest : null),
        end() { for (const g of group) g.removeFromParent(); },
      };
      return m;
    },
  };
  j.register(guideJob);

  // ---- 📸 photographer -----------------------------------------------------------------------------------------------
  const photoJob: JobDef = {
    id: 'photo', icon: '📸', name: 'ช่างภาพ', event: undefined,
    blurb: 'ไปยืนห่างสถานที่ 8–40 ม. หมุนกล้องให้สถานที่อยู่กลางจอ แล้วกด E ถ่าย', pay: 'ภาพละ 35–60 🪙 (ตอนเย็น/กลางคืนได้เพิ่ม) · 3 ภาพต่องาน',
    available: (jj) => (landmarks(jj).length ? null : 'ย่านนี้ยังไม่มีสถานที่สำคัญให้ถ่ายภาพ'),
    start: (jj) => {
      const all = landmarks(jj).sort(() => Math.random() - 0.5);
      const list = (all.length >= 3 ? all.slice(0, 3) : [...all, ...all, ...all].slice(0, 3));
      if (!list.length) return null;
      let i = 0, pay = 0;
      const flash = document.createElement('div');
      flash.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:20;transition:opacity 0.4s';
      document.body.appendChild(flash);
      const m: Mission = {
        actLabel: 'ถ่าย!',
        update() { if (i >= list.length) { m.result = `ส่งภาพครบ ${list.length} ภาพ`; return pay; } return 'go'; },
        action(cc) {
          const L = list[i];
          const to = new THREE.Vector2(L.x - cc.pos.x, L.z - cc.pos.z);
          const d = to.length();
          const cam = h.camDir();
          const ang = Math.acos(Math.max(-1, Math.min(1, to.clone().normalize().dot(cam)))) * 180 / Math.PI;
          flash.style.transition = 'none'; flash.style.opacity = '0.85';
          requestAnimationFrame(() => { flash.style.transition = 'opacity 0.5s'; flash.style.opacity = '0'; });
          h.sound.stamp();
          if (d < 8) jj.toast('ใกล้เกินไป ถอยออกมาอีกหน่อย', 1.4);
          else if (d > 40) jj.toast('ไกลเกินไป เดินเข้าไปใกล้อีก', 1.4);
          else if (ang > 22) jj.toast('สถานที่ไม่อยู่กลางภาพ หมุนกล้องให้ตรง', 1.4);
          else {
            const p = Math.round(35 + (h.night() > 0.3 ? 25 : 0));
            pay += p; i++; cityEvents.note('photo'); cityCollect.add('photo', L.name); h.sound.coin();
            jj.toast(`📸 ภาพสวย! <b>${L.name}</b> +${p} 🪙`, 1.8);
          }
          return true;
        },
        hud() {
          const L = list[Math.min(i, list.length - 1)], p = jj['lastCat']!.pos;
          return `📸 ภาพที่ ${i + 1}/${list.length}: <b>${L.name}</b> · ห่าง ${Math.round(Math.hypot(p.x - L.x, p.z - L.z))} ม.<br><small>ยืนห่าง 8–40 ม. หมุนกล้องให้สถานที่อยู่กลางจอ</small>`;
        },
        target: () => (i < list.length ? new THREE.Vector2(list[i].x, list[i].z) : null),
        end() { flash.remove(); },
      };
      return m;
    },
  };
  j.register(photoJob);

  // ---- 🏮 walking-street vendor & ☕ barista (quick hands) -----------------------------------------------------
  const counterGame = (id: string, icon: string, title: string, items: Array<[string, string]>, n: number, each: number, ev: 'vendor' | 'barista', seq: number): JobDef['start'] => (jj, lv) => {
    const orders = Array.from({ length: n }, () => Array.from({ length: seq }, () => Math.floor(Math.random() * items.length)));
    let k = 0, step = 0, t = 0, pay = 0, ok = 0, total = 0;
    const limit = Math.max(3.5, 7 - lv * 0.25) + seq * 1.5;
    const m: Mission = {
      update(dt) {
        t += dt;
        if (t > limit) { k++; step = 0; t = 0; h.sound.thump(0.5); }
        if (k >= n) { m.result = `${title}จบกะ! ลูกค้าพอใจ ${ok}/${n} คน`; return pay; }
        return 'go';
      },
      click(a, v) {
        if (k >= n) return;
        const pick = a === 'key' ? Number(v) - 1 : a === 'item' ? Number(v) : -1;
        if (pick < 0) return;
        if (pick === orders[k][step]) {
          step++; h.sound.stamp();
          if (step >= seq) { const tip = Math.round(each * Math.max(0, 1 - t / limit)); pay += each + tip; total += each + tip; ok++; k++; step = 0; t = 0; h.sound.coin(); cityEvents.note(ev, 0); }
        } else { h.sound.thump(0.4); t += 1.2; }
      },
      hud() {
        if (k >= n) return '';
        const want = orders[k].map((o, s) => `<span style="opacity:${s < step ? 0.35 : 1}">${items[o][0]}</span>`).join(' → ');
        const btns = items.map(([e, name], i) => `<button class="btn gold" data-a="item" data-id="${i}" style="margin:2px;min-width:64px">${i + 1}. ${e}<br><small>${name}</small></button>`).join('');
        const bar = Math.max(0, 1 - t / limit);
        return `${icon} ลูกค้าคนที่ ${k + 1}/${n} สั่ง: <b style="font-size:20px">${want}</b>
          <div style="height:5px;background:rgba(255,255,255,0.1);border-radius:3px;margin:5px 0"><i style="display:block;height:100%;width:${Math.round(bar * 100)}%;background:${bar > 0.35 ? '#4fd16b' : '#e0483a'};border-radius:3px"></i></div>
          <div>${btns}</div><small>กดปุ่ม หรือเลข 1–${items.length} · ได้แล้ว ${total} 🪙</small>`;
      },
      target: () => null,
      end() { if (ok) cityEvents.note(ev); },
    };
    void id;
    return m;
  };
  j.register({
    id: 'vendor', icon: '🏮', name: 'แม่ค้าถนนคนเดิน', event: undefined,
    blurb: 'ลูกค้าสั่งของ หยิบให้ถูกและเร็ว ยิ่งเร็วยิ่งได้ทิป', pay: '12 🪙 ต่อลูกค้า + ทิป · 8 คนต่อกะ',
    available: () => null,
    start: counterGame('vendor', '🏮', 'ขายของ', [['🍜', 'ข้าวซอย'], ['🌭', 'ไส้อั่ว'], ['🍡', 'ขนม'], ['☂️', 'ร่มบ่อสร้าง']], 8, 12, 'vendor', 1),
  });
  j.register({
    id: 'barista', icon: '☕', name: 'บาริสต้า', event: undefined,
    blurb: 'ชงตามสูตรที่ลูกค้าสั่ง กดส่วนผสมให้ถูกลำดับ', pay: '22 🪙 ต่อแก้ว + ทิป · 6 แก้วต่อกะ',
    available: () => null,
    start: counterGame('barista', '☕', 'ชงกาแฟ', [['☕', 'เอสเปรสโซ'], ['🥛', 'นม'], ['🧊', 'น้ำแข็ง'], ['🍯', 'น้ำผึ้ง']], 6, 22, 'barista', 3),
  });

  // ---- 🐱 find the lost kitten ------------------------------------------------------------------------------------------
  const lostJob: JobDef = {
    id: 'lostcat', icon: '🐱', name: 'นักสืบตามหาแมวหาย', event: 'lostcat',
    blurb: 'ลูกแมวหลงทาง ฟังคำใบ้ทิศทางและระยะ แล้วเดินตามหา (ใช้มุมกล้องช่วยมอง)', pay: '100 🪙 + โบนัสถ้าหาเจอเร็ว · เวลา 150 วินาที',
    available: () => null,
    start: (jj, _lv, c) => {
      const me = new THREE.Vector2(c.pos.x, c.pos.z);
      let spot: THREE.Vector2 | null = null;
      for (let i = 0; i < 60 && !spot; i++) {
        const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 120;
        const x = me.x + Math.cos(a) * d, z = me.y + Math.sin(a) * d;
        if (jj.clear(x, z, 0.5) && Math.abs(x) < h.data.half - 10 && Math.abs(z) < h.data.half - 10) spot = new THREE.Vector2(x, z);
      }
      if (!spot) return null;
      const coats = ['cream', 'chinchilla', 'black', 'red', 'white'];
      const kit = Cat.rival(3, rnd(coats));
      kit.root.scale.setScalar(0.55);
      kit.root.position.set(spot.x, h.ground(spot.x, spot.y), spot.y);
      jj.group.add(kit.root);
      let time = 150, meowT = 0;
      const dirWord = (dx: number, dz: number) => {
        const a = (Math.atan2(dx, -dz) * 180) / Math.PI; // 0 = north
        const w = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้', 'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'];
        return w[Math.round(((a + 360) % 360) / 45) % 8];
      };
      const m: Mission = {
        update(dt, cc) {
          time -= dt;
          kit.update(dt, 0, {});
          const d = Math.hypot(cc.pos.x - spot!.x, cc.pos.z - spot!.y);
          meowT -= dt;
          if (d < 25 && meowT <= 0) { h.sound.stamp(); meowT = 2.5; }
          if (d < 2) { m.result = `เจอลูกแมวแล้ว! ส่งคืนเจ้าของเรียบร้อย`; return Math.round(100 + time * 0.6); }
          if (time <= 0) { m.result = 'หมดเวลา ลูกแมวกลับบ้านเองแล้ว'; return 0; }
          return 'go';
        },
        hud() {
          const p = jj['lastCat']!.pos;
          const dx = spot!.x - p.x, dz = spot!.y - p.z, d = Math.hypot(dx, dz);
          const far = d > 100 ? 'ไกลมาก (>100 ม.)' : d > 50 ? 'ไกล (50–100 ม.)' : d > 25 ? 'ใกล้แล้ว (25–50 ม.)' : 'ได้ยินเสียงเหมียว! อยู่แถวนี้';
          return `🐱 ตามหาลูกแมว · ทาง<b>${dirWord(dx, dz)}</b> · ${far} · เหลือ ${Math.ceil(time)} วิ`;
        },
        target: () => null,
        end() { kit.root.removeFromParent(); },
      };
      return m;
    },
  };
  j.register(lostJob);

  // ---- 🏮 Yi Peng festival: sky lanterns + krathong ------------------------------------------------------------------
  const lanterns: Array<{ o: THREE.Object3D; v: THREE.Vector3; life: number }> = [];
  const lanternGeo = new THREE.CylinderGeometry(0.28, 0.2, 0.5, 12, 1, true);
  const lanternMat = new THREE.MeshStandardMaterial({ color: '#ffcf80', emissive: '#ff9a2a', emissiveIntensity: 2.2, side: THREE.DoubleSide, roughness: 0.8, transparent: true, opacity: 0.95, fog: false });
  let sky: THREE.InstancedMesh | null = null;
  const skyN = h.high ? 160 : 70;
  const skyData: Array<{ x: number; y: number; z: number; s: number }> = [];
  const festivalOn = () => load<boolean>('city_yipeng', false);
  function releaseLantern(x: number, y: number, z: number) {
    const o = new THREE.Mesh(lanternGeo, lanternMat);
    o.position.set(x, y, z);
    j.group.add(o);
    lanterns.push({ o, v: new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.0 + Math.random() * 0.3, (Math.random() - 0.5) * 0.4), life: 40 });
  }
  function floatKrathong() {
    if (!water) return;
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.08, 16), new THREE.MeshStandardMaterial({ color: '#3b7a35', roughness: 0.9 }));
    const petals = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.2, 10), new THREE.MeshStandardMaterial({ color: '#f6f3e6', roughness: 0.8 }));
    petals.position.y = 0.12;
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffb347', emissiveIntensity: 2 }));
    candle.position.y = 0.26;
    g.add(base, petals, candle);
    const s = water.p.clone().addScaledVector(water.n, 2.5);
    g.position.set(s.x, h.ground(water.p.x, water.p.y) - 0.38, s.y);
    j.group.add(g);
    lanterns.push({ o: g, v: new THREE.Vector3(water.n.x * 0.25 + 0.15, 0, water.n.y * 0.25), life: 50 });
  }
  function openFestival() {
    const on = festivalOn();
    j.openHtml(`<h3>🏮 เทศกาลยี่เป็ง</h3><div class="sub">ปล่อยโคมลอยอธิษฐาน และลอยกระทงที่ริมน้ำ · ตอนกลางคืนช่วงเทศกาลท้องฟ้าจะเต็มไปด้วยโคม</div>
      <div class="row"><div><b>บรรยากาศเทศกาล</b><small>โคมลอยเต็มฟ้าตอนกลางคืน</small></div><button class="btn gold" data-a="toggle">${on ? 'ปิดเทศกาล' : 'เปิดเทศกาล'}</button></div>
      <div class="row"><div><b>🏮 ปล่อยโคมลอย</b><small>ลูกละ 10 🪙 · ปล่อยตรงที่แมวยืน</small></div><button class="btn gold" data-a="lantern" ${wallet.get() < 10 ? 'disabled' : ''}>ปล่อยโคม</button></div>
      <div class="row"><div><b>🪷 ลอยกระทง</b><small>ใบละ 20 🪙 · ต้องอยู่ที่จุดตกปลาริมน้ำ</small></div><button class="btn gold" data-a="krathong" ${!water || wallet.get() < 20 ? 'disabled' : ''}>ลอยกระทง</button></div>`,
      (a) => {
        const c = j['lastCat'];
        if (a === 'toggle') { save('city_yipeng', !on); openFestival(); }
        else if (a === 'lantern' && c && wallet.spend(10)) { releaseLantern(c.pos.x, c.pos.y + 1.2, c.pos.z); cityEvents.note('lantern'); h.sound.fanfare(); j.toast('🏮 ปล่อยโคมแล้ว ขอให้สมหวังนะ', 1.8); }
        else if (a === 'krathong' && c && water && Math.hypot(c.pos.x - water.p.x, c.pos.z - water.p.y) < 6 && wallet.spend(20)) { floatKrathong(); cityEvents.note('krathong'); h.sound.fanfare(); j.toast('🪷 ลอยกระทงแล้ว', 1.8); }
        else if (a === 'krathong') j.toast('ต้องไปยืนที่จุดตกปลาริมน้ำก่อน', 1.8);
      });
  }
  (j as unknown as { openFestival: () => void }).openFestival = openFestival;

  // per-frame: lanterns drift up; the festival sky at night
  const baseUpdate = j.update.bind(j);
  const mtx = new THREE.Matrix4();
  j.update = (dt: number, c: JobCat) => {
    baseUpdate(dt, c);
    for (let i = lanterns.length - 1; i >= 0; i--) {
      const L = lanterns[i];
      L.life -= dt;
      L.o.position.addScaledVector(L.v, dt);
      L.o.rotation.y += dt * 0.3;
      if (L.life <= 0) { L.o.removeFromParent(); lanterns.splice(i, 1); }
    }
    const show = festivalOn() && h.night() > 0.4;
    if (show && !sky) {
      sky = new THREE.InstancedMesh(lanternGeo, lanternMat, skyN);
      sky.frustumCulled = false;
      for (let i = 0; i < skyN; i++) skyData.push({ x: (Math.random() - 0.5) * 360, y: 10 + Math.random() * 70, z: (Math.random() - 0.5) * 360, s: 2 + Math.random() * 2.5 });
      j.group.add(sky);
    }
    if (sky) {
      sky.visible = show;
      if (show) {
        for (let i = 0; i < skyN; i++) {
          const d = skyData[i];
          d.y += dt * 0.9; if (d.y > 90) d.y = 10;
          d.x += Math.sin(d.y * 0.05 + i) * dt * 0.3;
          mtx.makeScale(d.s, d.s, d.s); mtx.setPosition(c.pos.x + d.x, d.y, c.pos.z + d.z);
          sky.setMatrixAt(i, mtx);
        }
        sky.instanceMatrix.needsUpdate = true;
      }
    }
  };
  void beacon; void fmt;
  return { zone, stop, water, openTravel, openFestival };
}
