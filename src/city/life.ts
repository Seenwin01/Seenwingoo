/**
 * Life in the city: the named characters, the landlord job, the collection book, online leaderboards and
 * random happenings.
 *
 *  - 👵 ป้าศรี at the job board, 👴 ลุงจันทร์ at the red-truck stop, 👩‍💼 พี่นุ่น at the property office (human.ts):
 *    they look at the cat, gesture and speak when it comes near.
 *  - 🏠 landlord (ปล่อยเช่าห้องพัก): buy a real building of this district from พี่นุ่น, set the rent, keep it in repair;
 *    tenants move in or out with price and condition, rent comes in every game hour (1 real minute), offline up to
 *    8 game hours. Repairs: go to the building when something breaks.
 *  - 📖 collection book: fish (with the biggest weight), butterfly colours, landmarks photographed, districts, rivals
 *    beaten, things to wear, jobs tried; a full page pays a bonus and gives a title.
 *  - 🏅 online leaderboards: fastest lap per district, the biggest fish, the richest cat.
 *  - ✨ happenings: a stray cat dares you to a sprint, a tourist's lost wallet, a tung parade, the fish are biting.
 *
 * In-game coins only; saved in this browser (city_rent, city_book, city_title), leaderboards on the server.
 */
import * as THREE from 'three';
import { Human, CHARACTERS } from './human';
import { Jobs, beacon } from './jobs';
import { Games, RIVALS, ITEMS, fmtTime } from './games';
import { ZONES, landmarks, FISH_LIST } from './jobs2';
import { Cat } from './cat';
import { wallet, fmt } from './wallet';
import { cityCollect, cityEvents, cityFeel } from './events';

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
const rnd = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));

// speech bubble over a character's head
function bubble() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(2.4, 0.6, 1); sp.renderOrder = 10; sp.visible = false;
  const set = (text: string) => {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 512, 128);
    g.font = 'bold 30px sans-serif';
    const w = Math.min(500, g.measureText(text).width + 40);
    g.fillStyle = 'rgba(255,255,255,0.95)'; g.strokeStyle = '#5b3a1e'; g.lineWidth = 4;
    const x = (512 - w) / 2;
    g.beginPath(); g.roundRect(x, 8, w, 84, 24); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(246, 92); g.lineTo(256, 118); g.lineTo(268, 92); g.closePath(); g.fillStyle = 'rgba(255,255,255,0.95)'; g.fill();
    g.fillStyle = '#3a2410'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = text; while (g.measureText(s).width > w - 30 && s.length > 4) s = s.slice(0, -2);
    g.fillText(s === text ? s : s + '…', 256, 50);
    t.needsUpdate = true;
  };
  return { sp, set };
}

interface Prop { id: string; zone: string; x: number; z: number; rooms: number; price: number; name: string; ring: number[] }
interface Owned { rooms: number; level: number; cond: number; tenants: number; pending: number; last: number; issue: { what: string; since: number; cost: number } | null }

export function installLife(j: Jobs, g: Games | null, opts: { uiScene: THREE.Scene; camera: THREE.Camera }) {
  const h = j.host;
  const zone = h.zone;
  const group = j.group;
  const hours = () => Date.now() / 60000; // 1 real minute = 1 game hour

  // ---- the characters ---------------------------------------------------------------------------------------------
  const people: Array<{ hu: Human; key: string; line: number; lineT: number; b: ReturnType<typeof bubble> }> = [];
  const place = (key: string, at: THREE.Vector2 | null, face: THREE.Vector2) => {
    if (!at) return;
    const spot = j.free(at.x, at.y, 0.45);
    if (!spot) return;
    const hu = new Human(CHARACTERS[key].look);
    hu.root.position.set(spot.x, h.ground(spot.x, spot.y), spot.y);
    hu.root.rotation.y = Math.atan2(face.x - spot.x, face.y - spot.y);
    group.add(hu.root);
    j.addHit(spot.x, spot.y, 0.35);
    const b = bubble(); opts.uiScene.add(b.sp);
    people.push({ hu, key, line: 0, lineT: 0, b });
  };
  const board = j.boardPos();
  place('sri', board.clone().add(new THREE.Vector2(1.6, 0.9)), h.spawn);
  const stopSpot = j.spots.find((s) => s.btn === 'ขึ้นรถแดง');
  if (stopSpot) place('jan', new THREE.Vector2(stopSpot.x - 1.2, stopSpot.z + 1.0), h.spawn);
  // the property office: a little table with a parasol on the other side of the start
  let office: THREE.Vector2 | null = null;
  for (let r = 8; r < 30 && !office; r += 2) for (let a = 0; a < 16 && !office; a++) {
    const x = h.spawn.x + Math.cos(a * 0.39 + 4) * r, z = h.spawn.y + Math.sin(a * 0.39 + 4) * r;
    if (j.clear(x, z, 1.2) && !h.grid.onRoad(x, z) && board.distanceTo(new THREE.Vector2(x, z)) > 6) office = new THREE.Vector2(x, z);
  }
  if (office) {
    const og = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.6), wood); top.position.y = 0.74; og.add(top);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.74, 0.04), new THREE.MeshStandardMaterial({ color: '#333' })); l.position.set(sx * 0.55, 0.37, sz * 0.26); og.add(l); }
    const sign = document.createElement('canvas'); sign.width = 256; sign.height = 96;
    const sg = sign.getContext('2d')!; sg.fillStyle = '#1f2a44'; sg.fillRect(0, 0, 256, 96); sg.fillStyle = '#d4af53'; sg.font = 'bold 30px sans-serif'; sg.textAlign = 'center'; sg.fillText('🏠 ห้องพักให้เช่า', 128, 42); sg.font = '20px sans-serif'; sg.fillStyle = '#fff'; sg.fillText('ซื้อ · เช่า · ลงทุน', 128, 76);
    const st = new THREE.CanvasTexture(sign); st.colorSpace = THREE.SRGBColorSpace;
    const board2 = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.42), new THREE.MeshStandardMaterial({ map: st })); board2.position.set(0, 0.98, 0.31); og.add(board2);
    const para = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.4, 14, 1, true), new THREE.MeshStandardMaterial({ color: '#1f6fb2', side: THREE.DoubleSide, roughness: 0.7 })); para.position.y = 2.3; og.add(para);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.3, 6), new THREE.MeshStandardMaterial({ color: '#ddd' })); pole.position.set(0.5, 1.15, -0.2); og.add(pole);
    og.position.set(office.x, h.ground(office.x, office.y), office.y);
    og.rotation.y = Math.atan2(h.spawn.x - office.x, h.spawn.y - office.y);
    og.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    group.add(og);
    j.addHit(office.x, office.y, 0.8);
    const back = new THREE.Vector2(Math.sin(og.rotation.y), Math.cos(og.rotation.y)).multiplyScalar(-0.75);
    place('nun', office.clone().add(back), h.spawn);
    h.addLabel('🏠 ห้องพักให้เช่า', office.x, 3.2, office.y, '#1f2a44');
    j.spots.push({ x: office.x, z: office.y, r: 2.6, label: '<b>👩‍💼 พี่นุ่น · ห้องพักให้เช่า</b><br>ซื้อตึกในย่านนี้ ปล่อยเช่า เก็บค่าเช่าทุกวัน', btn: 'คุยเรื่องห้องเช่า', act: () => openRent() });
  }
  j.spots.push({ x: board.x + 1.6, z: board.y + 0.9, r: 1.6, label: '<b>👵 ป้าศรี</b><br>"มาแล้วเหรอลูก มีงานให้ทำเยอะเลยเจ้า"', btn: 'ดูงาน', act: () => j.openPanel() });

  // ---- 🏠 landlord --------------------------------------------------------------------------------------------------
  const rent = load<{ owned: Record<string, Owned> }>('city_rent', { owned: {} });
  const saveRent = () => save('city_rent', rent);
  const RENT = [160, 230, 320]; // per occupied room per game day
  const LEVEL = ['ถูก', 'กลาง', 'แพง'];
  const ISSUES = [['🚿 น้ำรั่ว', 80], ['❄️ แอร์เสีย', 150], ['💡 ไฟดับ', 60], ['🚪 ประตูพัง', 90], ['🪳 แมลงสาบบุก', 70]] as const;
  // buildings for sale in this district: real footprints, a few near the start
  const props: Prop[] = [];
  {
    const cands = h.data.b.map(([ring, height, kind]) => {
      let cx = 0, cz = 0, n = ring.length / 2, area = 0;
      for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; const k = (i + 2) % ring.length; area += ring[i] * ring[k + 1] - ring[k] * ring[i + 1]; }
      return { ring, height, kind, cx: cx / n, cz: cz / n, area: Math.abs(area) / 2 };
    }).filter((b) => b.kind !== 2 && b.area > 90 && b.area < 700 && Math.hypot(b.cx - h.spawn.x, b.cz - h.spawn.y) < 170 && Math.hypot(b.cx - h.spawn.x, b.cz - h.spawn.y) > 20);
    cands.sort((a, b) => Math.hypot(a.cx - h.spawn.x, a.cz - h.spawn.y) - Math.hypot(b.cx - h.spawn.x, b.cz - h.spawn.y));
    const names = ['บ้านพักลำไย', 'ท่าแพเรสซิเดนซ์', 'หอพักดอกเอื้อง', 'ล้านนาเฮาส์', 'เรือนคำ', 'บ้านสวนมะลิ'];
    for (const c of cands) {
      if (props.length >= 5) break;
      if (props.some((p) => Math.hypot(p.x - c.cx, p.z - c.cz) < 25)) continue;
      // the door: the nearest walkable point outside the footprint
      let door: THREE.Vector2 | null = null;
      for (let i = 0; i < c.ring.length && !door; i += 2) {
        const dx = c.ring[i] - c.cx, dz = c.ring[i + 1] - c.cz, l = Math.hypot(dx, dz) || 1;
        door = j.free(c.ring[i] + (dx / l) * 1.6, c.ring[i + 1] + (dz / l) * 1.6, 0.5);
      }
      if (!door) continue;
      const rooms = Math.max(3, Math.min(14, Math.round(c.area / 22) * Math.max(1, Math.round(c.height / 3.5))));
      const tourist = zone === 'thaphae' || zone === 'kadluang' ? 1.25 : 1;
      props.push({ id: `${zone}:${Math.round(c.cx)}:${Math.round(c.cz)}`, zone, x: door.x, z: door.y, rooms, price: Math.round(rooms * 2800 * tourist / 100) * 100, name: names[props.length % names.length], ring: c.ring });
    }
  }
  const issueMark = beacon('#b06cff');
  group.add(issueMark);
  const ownedHere = () => props.filter((p) => rent.owned[p.id]);
  // label each owned building
  const labelled = new Set<string>();
  const labelOwned = () => { for (const p of ownedHere()) if (!labelled.has(p.id)) { labelled.add(p.id); h.addLabel(`🏠 ${p.name} (ของคุณ)`, p.x, 4.5, p.z, '#6b3fa0'); } };
  labelOwned();
  function tick(o: Owned, p: { rooms: number }) {
    const now = hours();
    let dtH = Math.min(8, Math.max(0, now - o.last));
    o.last = now;
    while (dtH > 0) {
      const step = Math.min(1, dtH); dtH -= step;
      // tenants drift towards what the price and condition attract
      const want = THREE.MathUtils.clamp(0.95 - o.level * 0.17 - (100 - o.cond) / 180 - (o.issue ? 0.15 : 0), 0.1, 1) * p.rooms;
      if (o.tenants < want && Math.random() < 0.18 * step) o.tenants++;
      if (o.tenants > want && Math.random() < 0.12 * step) o.tenants--;
      o.pending += (o.tenants * RENT[o.level] * step) / 24;
      o.cond = Math.max(20, o.cond - 0.15 * step);
      if (!o.issue && Math.random() < 0.02 * step) { const [what, cost] = rnd([...ISSUES]); o.issue = { what, since: now, cost }; }
      if (o.issue && now - o.issue.since > 12) { o.cond = Math.max(20, o.cond - 0.6 * step); if (Math.random() < 0.08 * step && o.tenants > 0) o.tenants--; }
    }
  }
  function openRent() {
    for (const p of props) { const o = rent.owned[p.id]; if (o) tick(o, p); }
    saveRent();
    const rows = props.map((p) => {
      const o = rent.owned[p.id];
      if (!o) return `<div class="row"><div>🏢 <b>${p.name}</b><small>${p.rooms} ห้อง · ราคา ${fmt(p.price)} 🪙 · ค่าเช่า ${RENT[0]}–${RENT[2]} ต่อห้องต่อวันเกม</small></div>
        <button class="btn gold" data-a="buy" data-id="${p.id}" ${wallet.get() < p.price ? 'disabled' : ''}>${wallet.get() < p.price ? 'เงินไม่พอ' : 'ซื้อ'}</button></div>`;
      const perDay = Math.round(o.tenants * RENT[o.level]);
      return `<div class="row"><div>🏠 <b>${p.name}</b> (ของคุณ)<small>ผู้เช่า ${o.tenants}/${p.rooms} ห้อง · สภาพ ${Math.round(o.cond)}% · ราคา${LEVEL[o.level]} · ~${fmt(perDay)} 🪙/วันเกม
        ${o.issue ? `<br><b style="color:#ffb86b">${o.issue.what}</b> — ไปที่ตึก (แสงม่วง) เพื่อซ่อม ${o.issue.cost} 🪙` : ''}<br>ค่าเช่ารอเก็บ <b>${fmt(o.pending)}</b> 🪙</small></div>
        <div style="display:flex;flex-direction:column;gap:4px"><button class="btn gold" data-a="collect" data-id="${p.id}" ${o.pending < 1 ? 'disabled' : ''}>เก็บค่าเช่า</button>
        <button class="btn" data-a="level" data-id="${p.id}">ราคา: ${LEVEL[o.level]}</button>
        <button class="btn" data-a="reno" data-id="${p.id}" ${wallet.get() < p.rooms * 900 ? 'disabled' : ''}>รีโนเวท ${fmt(p.rooms * 900)}</button>
        <button class="btn" data-a="sell" data-id="${p.id}">ขาย ${fmt(p.price * 0.8)}</button></div></div>`;
    }).join('');
    const elsewhere = Object.keys(rent.owned).filter((id) => !id.startsWith(zone + ':')).length;
    j.openHtml(`<h3>👩‍💼 พี่นุ่น · ห้องพักให้เช่า</h3><div class="sub">"${esc(rnd(CHARACTERS.nun.lines))}"<br>ค่าเช่าเข้าทุกชั่วโมงเกม (1 นาทีจริง) · ตอนปิดเกมสะสมได้สูงสุด 8 ชม.เกม · ราคาแพงคนเช่าน้อยลง · มีของเสียต้องรีบซ่อม${elsewhere ? `<br>คุณมีตึกในย่านอื่นอีก ${elsewhere} หลัง (จัดการได้เมื่อไปย่านนั้น)` : ''}</div>${rows || '<div class="sub">ย่านนี้ยังไม่มีตึกขาย</div>'}`,
      (a, id) => {
        const p = props.find((x) => x.id === id); if (!p) return;
        const o = rent.owned[id];
        if (a === 'buy' && !o && wallet.spend(p.price)) { rent.owned[id] = { rooms: p.rooms, level: 1, cond: 85, tenants: 1, pending: 0, last: hours(), issue: null }; h.sound.fanfare(); j.toast(`🏠 ซื้อ<b>${p.name}</b>แล้ว! รอผู้เช่าย้ายเข้า`, 2.6); cityEvents.note('buy'); cityCollect.add('job', 'landlord'); labelOwned(); }
        else if (a === 'collect' && o && o.pending >= 1) { const n = Math.floor(o.pending); o.pending -= n; wallet.add(n); h.sound.coin(); j.toast(`เก็บค่าเช่า +<b>${fmt(n)}</b> 🪙`, 1.8); }
        else if (a === 'level' && o) o.level = (o.level + 1) % 3;
        else if (a === 'reno' && o && wallet.spend(p.rooms * 900)) { o.cond = 100; o.issue = null; h.sound.stamp(); j.toast('🔨 รีโนเวทเสร็จ ห้องใหม่เอี่ยม', 1.8); }
        else if (a === 'sell' && o) { wallet.add(Math.round(p.price * 0.8 + o.pending)); delete rent.owned[id]; h.sound.coin(); j.toast(`ขาย${p.name}แล้ว`, 1.8); }
        saveRent();
        openRent();
      });
  }
  j.register({
    id: 'landlord', icon: '🏠', name: 'เจ้าของห้องพักให้เช่า', blurb: 'ซื้อตึกจริงในย่านนี้จากพี่นุ่น ตั้งราคา ดูแลซ่อมแซม เก็บค่าเช่า', pay: 'ค่าเช่า 160–320 🪙 ต่อห้องต่อวันเกม',
    available: () => (props.length ? null : 'ย่านนี้ยังไม่มีตึกขาย'), start: () => null, open: () => openRent(),
  });

  // ---- 📖 the collection book ------------------------------------------------------------------------------------------
  const FLY = ['ผีเสื้อส้ม', 'ผีเสื้อเหลือง', 'ผีเสื้อขาว', 'ผีเสื้อฟ้า', 'ผีเสื้อชมพู'];
  const book = load<Record<string, Record<string, number>>>('city_book', {});
  const paid = new Set<string>(load<string[]>('city_book_paid', []));
  const PAGES: Array<{ id: string; icon: string; name: string; items: () => Array<[string, string]>; reward: number; title: string }> = [
    { id: 'fish', icon: '🐟', name: 'ปลาแม่ปิงและคูเมือง', items: () => FISH_LIST.filter((f) => f.p > 0).map((f) => [f.n, f.n]), reward: 400, title: 'เซียนตกปลาแม่ปิง' },
    { id: 'butterfly', icon: '🦋', name: 'ผีเสื้อลานกิจกรรม', items: () => FLY.map((n, i) => [String(i), n]), reward: 200, title: 'นักล่าผีเสื้อ' },
    { id: 'zone', icon: '🗺️', name: 'ย่านของเชียงใหม่', items: () => ZONES.map((z) => [z.id, z.name]), reward: 250, title: 'แมวเที่ยวทั่วเมือง' },
    { id: 'rival', icon: '🏁', name: 'คู่แข่งที่ชนะ', items: () => RIVALS.map((r) => [r.id, r.name]), reward: 500, title: 'เจ้าความเร็วท่าแพ' },
    { id: 'item', icon: '🛍️', name: 'ของแต่งตัว', items: () => ITEMS.filter((i) => i.slot !== 'snack').map((i) => [i.id, i.name]), reward: 300, title: 'แมวแฟชั่นนิสต้า' },
    { id: 'job', icon: '💼', name: 'อาชีพที่เคยทำ', items: () => j.defs.map((d) => [d.id, `${d.icon} ${d.name}`]), reward: 600, title: 'แมวร้อยอาชีพ' },
    { id: 'photo', icon: '📸', name: 'สถานที่ที่ถ่ายภาพ (ย่านนี้)', items: () => landmarks(j).slice(0, 8).map((l) => [l.name, l.name]), reward: 250, title: 'ช่างภาพเมืองเก่า' },
  ];
  const titles = () => PAGES.filter((p) => paid.has(p.id)).map((p) => p.title);
  function collect(kind: string, id: string, v: number) {
    const page = (book[kind] = book[kind] ?? {});
    const isNew = page[id] === undefined;
    page[id] = Math.max(page[id] ?? 0, v);
    save('city_book', book);
    if (isNew && PAGES.some((p) => p.id === kind)) setTimeout(() => j.toast(`📖 ลงสมุดสะสมใหม่!`, 1.4), 1800);
    for (const p of PAGES) {
      if (p.id !== kind || paid.has(p.id)) continue;
      const items = p.items();
      if (items.length && items.every(([k]) => book[p.id]?.[k] !== undefined)) {
        paid.add(p.id); save('city_book_paid', [...paid]);
        wallet.add(p.reward); h.sound.fanfare(); cityFeel.slowmo(0.6);
        setTimeout(() => j.toast(`📖 สะสมครบหน้า <b>${p.name}</b>!<br>ได้ฉายา "<b>${p.title}</b>" · +${fmt(p.reward)} 🪙`, 4), 2600);
      }
    }
    if (kind === 'fish' && v > 0) submit('fish', v);
    if (kind === 'racetime') submit(`race:${id}`, v);
  }
  cityCollect.on(collect);
  collect('zone', zone, 0);

  // ---- 🏅 leaderboards -------------------------------------------------------------------------------------------------
  const myName = () => (g ? g.myName : load<string>('city_racer_name', 'แมว'));
  const best = load<Record<string, number>>('city_lb_best', {});
  function submit(b: string, v: number) {
    const lower = b.startsWith('race:');
    if (best[b] !== undefined && (lower ? v >= best[b] : v <= best[b])) return;
    best[b] = v; save('city_lb_best', best);
    void fetch('/api/lb', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ b, name: myName(), v }) }).catch(() => {});
  }
  let richT = 0;
  async function openBook(tab: 'book' | 'lb' = 'book') {
    const pages = PAGES.map((p) => {
      const items = p.items();
      const got = items.filter(([k]) => book[p.id]?.[k] !== undefined).length;
      const cells = items.map(([k, n]) => { const have = book[p.id]?.[k] !== undefined; const kg = p.id === 'fish' && have && book.fish[k] ? ` ${book.fish[k]} กก.` : ''; return `<span style="display:inline-block;margin:2px 3px;padding:2px 7px;border-radius:10px;font-size:11px;background:${have ? 'rgba(212,175,83,0.25)' : 'rgba(255,255,255,0.06)'};color:${have ? '#ffe08a' : '#888'}">${have ? '✔ ' + esc(n) + kg : '？'}</span>`; }).join('');
      return `<div class="row" style="display:block"><b>${p.icon} ${p.name}</b> · ${got}/${items.length}${paid.has(p.id) ? ` · 🏆 ${p.title}` : ` · ครบได้ ${fmt(p.reward)} 🪙 + ฉายา`}<div>${cells}</div></div>`;
    }).join('');
    const t = titles();
    let lbHtml = '<div class="sub">กำลังโหลดอันดับ…</div>';
    const html = () => `<h3>📖 สมุดสะสม & 🏅 อันดับ</h3>
      <div style="display:flex;gap:6px;margin-bottom:6px"><button class="btn ${tab === 'book' ? 'gold' : ''}" data-a="tab" data-id="book">📖 สมุดสะสม</button><button class="btn ${tab === 'lb' ? 'gold' : ''}" data-a="tab" data-id="lb">🏅 อันดับออนไลน์</button></div>
      ${tab === 'book' ? `<div class="sub">ฉายาของคุณ: <b>${t.length ? t.map(esc).join(' · ') : 'ยังไม่มี'}</b></div>${pages}` : lbHtml}`;
    const onClick = (a: string, id: string) => {
      if (a === 'tab') void openBook(id as 'book' | 'lb');
      else if (a === 'rename') {
        const n = prompt('ชื่อแมวของคุณ (แสดงในอันดับ)', myName());
        if (n && n.trim()) { const clean = n.trim().replace(/[<>&"]/g, '').slice(0, 16); if (g) g.myName = clean; save('city_racer_name', clean); void openBook('lb'); }
      }
    };
    j.openHtml(html(), onClick);
    if (tab !== 'lb') return;
    // the richest: send ours now and then
    if (Date.now() - richT > 60000) { richT = Date.now(); delete best.rich; submit('rich', wallet.get()); }
    const boards: Array<[string, string, boolean]> = [[`race:${zone}`, `🏁 วิ่งเร็วที่สุด · ${ZONES.find((z) => z.id === zone)?.name ?? zone}`, true], ['fish', '🐟 ปลาตัวใหญ่ที่สุด (กก.)', false], ['rich', '💰 แมวรวยที่สุด (เหรียญ)', false]];
    try {
      const res = await Promise.all(boards.map(([b]) => fetch(`/api/lb?b=${encodeURIComponent(b)}`).then((r) => r.json() as Promise<{ top: Array<{ name: string; v: number }> }>)));
      lbHtml = `<div class="sub">ชื่อของคุณ: <b>${esc(myName())}</b> <button class="btn" data-a="rename" style="font-size:11px;padding:2px 8px">เปลี่ยนชื่อ</button></div>` + boards.map(([, title, time], i) => {
        const top = res[i].top ?? [];
        const rows = top.slice(0, 10).map((e, k) => `<div style="display:flex;justify-content:space-between;font-size:12.5px;padding:2px 0;${e.name === myName() ? 'color:#ffe08a;font-weight:700' : ''}"><span>${k + 1}. ${esc(e.name)}</span><span>${time ? fmtTime(e.v) : fmt(e.v)}</span></div>`).join('');
        return `<h4>${title}</h4>${rows || '<div class="sub">ยังไม่มีใครลงอันดับ — เป็นคนแรกเลย!</div>'}`;
      }).join('');
    } catch { lbHtml = '<div class="sub">โหลดอันดับไม่สำเร็จ ลองใหม่อีกครั้ง</div>'; }
    if (j.panelOpen) j.openHtml(html(), onClick);
  }

  // ---- ✨ happenings ---------------------------------------------------------------------------------------------------------
  type Hap = { kind: string; update: (dt: number, p: THREE.Vector3, airborne: boolean) => boolean; target: () => THREE.Vector2 | null; end: () => void };
  let hap: Hap | null = null;
  let nextHap = 90 + Math.random() * 60;
  const hapMark = beacon('#ff7ad9');
  group.add(hapMark);
  const spotNear = (p: THREE.Vector3, lo: number, hi: number) => {
    for (let i = 0; i < 50; i++) {
      const a = Math.random() * Math.PI * 2, d = lo + Math.random() * (hi - lo);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (Math.abs(x) < h.data.half - 10 && Math.abs(z) < h.data.half - 10 && j.clear(x, z, 0.6) && !h.grid.onRoad(x, z)) return new THREE.Vector2(x, z);
    }
    return null;
  };
  const banner = (html: string) => j.toast(`✨ <b>เหตุการณ์!</b><br>${html}`, 4);
  function startHap(p: THREE.Vector3, force?: string) {
    const kinds = ['stray', 'wallet', 'parade', ...(j.spots.some((s) => s.btn === 'ตกปลา') ? ['fishrush'] : [])];
    const kind = force ?? rnd(kinds);
    if (kind === 'fishrush') {
      cityFeel.fishBoost = 2; let t = 180;
      banner('🐟 ปลาชุม! ตกปลาได้เงิน ×2 ในอีก 3 นาที (ไปที่ 🎣 จุดตกปลา)');
      hap = { kind, update: (dt) => (t -= dt) > 0, target: () => { const s = j.spots.find((x) => x.btn === 'ตกปลา'); return s ? new THREE.Vector2(s.x, s.z) : null; }, end: () => { cityFeel.fishBoost = 1; } };
      return;
    }
    if (kind === 'stray') {
      const at = spotNear(p, 4, 7), goal = spotNear(p, 45, 80);
      if (!at || !goal) return;
      const kit = Cat.rival(3, rnd(['red', 'black', 'cream', 'chinchilla']));
      kit.root.scale.setScalar(0.85);
      kit.root.position.set(at.x, h.ground(at.x, at.y), at.y);
      group.add(kit.root);
      const flag = beacon('#ff7ad9'); flag.visible = true; flag.position.set(goal.x, h.ground(goal.x, goal.y), goal.y); group.add(flag);
      let state: 'dare' | 'run' = 'dare', t = 40, pos = at.clone();
      banner('🐈 แมวจรมาท้าวิ่ง! วิ่งไปถึงแสงชมพูก่อนมันได้ 60 🪙');
      hap = {
        kind,
        update(dt, pp) {
          t -= dt;
          const d = Math.hypot(pp.x - at.x, pp.z - at.y);
          if (state === 'dare') {
            kit.root.rotation.y = Math.atan2(pp.x - pos.x, pp.z - pos.y);
            kit.update(dt, 0, {});
            if (d < 3) { state = 'run'; t = 30; j.toast('🏁 ไป!', 0.8); h.sound.drum(0.8); }
            return t > 0;
          }
          const dir = goal.clone().sub(pos); const L = dir.length();
          const step = Math.min(L, 6.1 * dt); pos.addScaledVector(dir.normalize(), step);
          kit.root.position.set(pos.x, h.ground(pos.x, pos.y), pos.y); kit.root.rotation.y = Math.atan2(dir.x, dir.y);
          kit.update(dt, L > 0.1 ? 6.1 : 0, {});
          if (Math.hypot(pp.x - goal.x, pp.z - goal.y) < 2) { wallet.add(60); h.sound.fanfare(); cityFeel.slowmo(0.5); j.toast('🏆 ชนะแมวจร! +<b>60</b> 🪙', 2.4); cityEvents.note('race_win'); return false; }
          if (L < 0.5) { j.toast('😼 แมวจรถึงก่อน… ไว้เจอกันใหม่', 2.2); return false; }
          return t > 0;
        },
        target: () => (state === 'dare' ? pos : goal),
        end() { kit.root.removeFromParent(); flag.removeFromParent(); },
      };
      return;
    }
    if (kind === 'wallet') {
      const who = spotNear(p, 5, 9), lost = spotNear(p, 40, 100);
      if (!who || !lost) return;
      const tourist = new Human({ ...CHARACTERS.nun.look, hair: { style: 'short', color: '#c9a35d' }, skin: '#e8c4a8', height: 1.74, female: false, build: 1.0, age: 35, top: { kind: 'polo', tex: CHARACTERS.jan.look.top.tex, sleeve: 'short' }, extras: [] });
      tourist.root.position.set(who.x, h.ground(who.x, who.y), who.y); group.add(tourist.root);
      const wal = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.12), new THREE.MeshStandardMaterial({ color: '#6b3a1e', roughness: 0.6 }));
      wal.position.set(lost.x, h.ground(lost.x, lost.y) + 0.03, lost.y); group.add(wal);
      let got = false, t = 120;
      banner('👛 นักท่องเที่ยวทำกระเป๋าเงินหาย! ช่วยหาแล้วเอามาคืน (ตามแสงชมพู)');
      hap = {
        kind,
        update(dt, pp) {
          t -= dt;
          tourist.update(dt, { lookAt: pp, talk: Math.hypot(pp.x - who.x, pp.z - who.y) < 4 });
          if (!got && Math.hypot(pp.x - lost.x, pp.z - lost.y) < 1.4) { got = true; wal.visible = false; h.sound.stamp(); j.toast('👛 เจอกระเป๋าแล้ว! เอาไปคืนเจ้าของ', 2); }
          if (got && Math.hypot(pp.x - who.x, pp.z - who.y) < 2.2) { wallet.add(80); h.sound.fanfare(); j.toast('🙏 "Thank you so much! ขอบคุณมากครับ" +<b>80</b> 🪙', 2.6); return false; }
          return t > 0;
        },
        target: () => (got ? who : lost),
        end() { tourist.root.removeFromParent(); wal.removeFromParent(); },
      };
      return;
    }
    // a tung parade along a road
    // the stretch of a nearby road closest to the cat: 90 m of it
    let pts: THREE.Vector2[] = [];
    let bestD = 1e9;
    for (const [l, , k] of h.data.r) {
      if (k > 2) continue;
      const dense: THREE.Vector2[] = [];
      for (let i = 0; i + 3 < l.length; i += 2) {
        const a2 = new THREE.Vector2(l[i], l[i + 1]), b2 = new THREE.Vector2(l[i + 2], l[i + 3]);
        const n = Math.max(1, Math.ceil(a2.distanceTo(b2) / 3));
        for (let t2 = 0; t2 < n; t2++) dense.push(a2.clone().lerp(b2, t2 / n));
      }
      let bi = -1, bd = 1e9;
      dense.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.z); if (d < bd) { bd = d; bi = i; } });
      if (bi < 0 || bd > 120 || bd > bestD) continue;
      const slice = dense.slice(Math.max(0, bi - 10), bi + 22).filter((q) => Math.abs(q.x) < h.data.half - 5 && Math.abs(q.y) < h.data.half - 5);
      if (slice.length < 12) continue;
      bestD = bd; pts = slice;
    }
    if (pts.length < 12) return;
    const walkers = Array.from({ length: 6 }, (_, i) => {
      const hu = new Human({ ...rnd([CHARACTERS.sri.look, CHARACTERS.nun.look, CHARACTERS.jan.look]), extras: [] });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.6, 5), new THREE.MeshStandardMaterial({ color: '#b89b5e' }));
      pole.position.set(0.3, 1.9, 0.1); hu.root.add(pole);
      const tung = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.2), new THREE.MeshStandardMaterial({ color: ['#c8102e', '#f2c14e', '#ffffff', '#2e8b57'][i % 4], side: THREE.DoubleSide }));
      tung.position.set(0.42, 2.4, 0.1); hu.root.add(tung);
      group.add(hu.root);
      return hu;
    });
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const total = cum[cum.length - 1];
    let s = 0, near = 0;
    const at = (d: number) => { d = Math.max(0, Math.min(total, d)); let k = 0; while (k < pts.length - 2 && cum[k + 1] < d) k++; const f = (d - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]); return { p: pts[k].clone().lerp(pts[k + 1], f), dir: pts[k + 1].clone().sub(pts[k]).normalize() }; };
    banner('🎏 ขบวนแห่ตุงกำลังผ่าน! เดินตามขบวน 20 วินาทีได้ 50 🪙');
    let done = false;
    hap = {
      kind: 'parade',
      update(dt, pp) {
        s += 1.1 * dt;
        walkers.forEach((hu, i) => {
          const { p: q, dir } = at(s - i * 2.2);
          const side = new THREE.Vector2(-dir.y, dir.x).multiplyScalar((i % 2 ? 1 : -1) * 1.2);
          hu.root.position.set(q.x + side.x, h.ground(q.x, q.y), q.y + side.y);
          hu.root.rotation.y = Math.atan2(dir.x, dir.y);
          hu.update(dt, { speed: 1.1 });
        });
        const head = at(s - 5).p;
        if (!done && Math.hypot(pp.x - head.x, pp.z - head.y) < 9) { near += dt; if (near > 20) { done = true; wallet.add(50); h.sound.fanfare(); h.fx.goal(pp.x, 1, pp.z); j.toast('🎏 ร่วมขบวนแห่ตุงแล้ว! +<b>50</b> 🪙', 2.4); } }
        return s < total + 14;
      },
      target: () => at(s - 5).p,
      end() { for (const hu of walkers) hu.root.removeFromParent(); },
    };
  }

  // ---- per frame ----------------------------------------------------------------------------------------------------------
  let saveT = 0, lineT = 0;
  const upd = (dt: number, p: THREE.Vector3, airborne: boolean) => {
    lastP = p;
    // characters
    for (const c of people) {
      const d = c.hu.root.position.distanceTo(p);
      c.hu.root.visible = d < 90;
      if (d > 90) { c.b.sp.visible = false; continue; }
      const near = d < 4.5;
      c.hu.update(dt, { lookAt: d < 10 ? p.clone().setY(p.y + 0.3) : null, talk: near && (c.lineT % 7) < 2.5 });
      c.lineT += dt;
      if (near && (c.b.sp.visible === false || c.lineT > 7)) { if (c.lineT > 7) c.lineT = 0; c.b.set(CHARACTERS[c.key].lines[c.line++ % CHARACTERS[c.key].lines.length]); }
      c.b.sp.visible = near;
      c.b.sp.position.set(c.hu.root.position.x, c.hu.root.position.y + c.hu.look.height + 0.55, c.hu.root.position.z);
    }
    void lineT;
    // rent ticks; the issue beacon at the building that needs a repair
    saveT -= dt;
    if (saveT <= 0) { saveT = 20; for (const pr of ownedHere()) tick(rent.owned[pr.id], pr); saveRent(); }
    const broken = ownedHere().find((pr) => rent.owned[pr.id].issue);
    issueMark.visible = !!broken;
    if (broken) {
      issueMark.position.set(broken.x, h.ground(broken.x, broken.z), broken.z);
      const o = rent.owned[broken.id];
      if (Math.hypot(p.x - broken.x, p.z - broken.z) < 2.2 && o.issue) {
        if (wallet.spend(o.issue.cost)) { j.toast(`🔧 ซ่อม${o.issue.what}ที่${broken.name}แล้ว (−${o.issue.cost} 🪙) ผู้เช่าพอใจ`, 2.4); o.cond = Math.min(100, o.cond + 10); o.issue = null; h.sound.stamp(); saveRent(); }
        else j.toast('เงินไม่พอซ่อม', 1.5);
      }
    }
    // happenings
    if (hap) {
      const keep = hap.update(dt, p, airborne);
      const tg = hap.target();
      hapMark.visible = !!tg && hap.kind !== 'fishrush';
      if (tg) hapMark.position.set(tg.x, h.ground(tg.x, tg.y), tg.y);
      if (!keep) { hap.end(); hap = null; hapMark.visible = false; nextHap = 180 + Math.random() * 180; }
    } else if (!j.busy() && !(g && g.racing())) {
      nextHap -= dt;
      if (nextHap <= 0) { startHap(p); if (!hap) nextHap = 60; }
    }
  };
  return {
    update: upd,
    openBook,
    target: () => (hap ? hap.target() : null) ?? (broken() ? new THREE.Vector2(broken()!.x, broken()!.z) : null),
    startHap: (kind?: string) => { if (hap) { hap.end(); hap = null; } startHap(lastP, kind); },
    stats: () => ({ people: people.length, props: props.map((p) => [p.id, p.rooms, p.price, p.x, p.z]), owned: rent.owned, hap: hap?.kind ?? null, book, office: office && [office.x, office.y] }),
    setPos: (p: THREE.Vector3) => { lastP = p; },
  };
  function broken() { return ownedHere().find((pr) => rent.owned[pr.id].issue) ?? null; }
}
let lastP = new THREE.Vector3();
