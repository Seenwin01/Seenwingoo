/**
 * Jobs (อาชีพ) and daily quests (ภารกิจรายวัน).
 *
 * One framework: take a job at the job board (ป้ายหางาน) or from the 💼 menu, finish the mission, get paid and gain
 * experience; every job levels up (Lv 1–10) and pays 10 % more per level. Three daily quests are drawn each day
 * from everything the city offers (jobs, races, mini-games) and pay a bonus.
 *
 * Jobs in this file: 🛵 delivery rider, 🐭 night watch-cat (catch mice), 🥁 victory-drum rhythm game.
 * More jobs register themselves through `Jobs.register` (see jobs2.ts).
 *
 * In-game coins only; saved in this browser (city_jobs, city_quests), separate from the main game's profile.
 */
import * as THREE from 'three';
import { wallet, fmt } from './wallet';
import { cityEvents, cityCollect, cityFeel, type CityEvent } from './events';
import type { CollisionGrid, CityData } from './cityGeometry';
import type { Town } from './plaza';
import type { CitySound } from './audio';
import type { Fx } from './fx';

export interface JobHost {
  scene: THREE.Scene;
  grid: CollisionGrid;
  town: Town;
  ground: (x: number, z: number) => number;
  solid: (x: number, z: number, r: number) => boolean;
  sound: CitySound;
  fx: Fx;
  high: boolean;
  touch: boolean;
  spawn: THREE.Vector2;
  /** 0 day … 1 night */
  night: () => number;
  addLabel: (text: string, x: number, y: number, z: number, bg: string) => void;
  drum: THREE.Vector2 | null;
  zone: string;
  data: CityData;
  /** which way the camera looks (unit x,z) */
  camDir: () => THREE.Vector2;
  hideCat: (hidden: boolean) => void;
}
export interface JobCat { pos: THREE.Vector3; airborne: boolean; crouch: boolean; heading: number; speed: number }

export interface Mission {
  /** 'go' keeps running; a number ends it and pays that many coins (0 = failed) */
  update(dt: number, c: JobCat): 'go' | number;
  hud(): string;
  /** where to go next (shown as a beacon and on the minimap) */
  target(): THREE.Vector2 | null;
  /** E / the action button during the mission; return true if used */
  action?(c: JobCat): boolean;
  end?(): void;
  /** a click on a HUD button with data-a / data-id (quiz answers, orders …), or a number key 1–4 */
  click?(a: string, id: string): void;
  actLabel?: string;
  /** the player controls something else (a red truck): hide the cat, change speeds */
  vehicle?: { speed: number; run: number; radius: number; obj: THREE.Object3D };
  result?: string;
}
export interface JobDef {
  id: string; icon: string; name: string; blurb: string; pay: string;
  /** null = available here; otherwise why not (e.g. needs the river zone) */
  available: (j: Jobs) => string | null;
  start: (j: Jobs, lv: number, c: JobCat) => Mission | null;
  /** a job that is run from its own panel (the landlord) */
  open?: () => void;
  event?: CityEvent;
}

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
const today = () => new Date().toLocaleDateString('sv');
const hashStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------------------------------------------------------------------------------------------------------------
// daily quests
// ---------------------------------------------------------------------------------------------------------------
interface QuestDef { k: CityEvent; n: number; pay: number; text: string }
export const QUESTS: QuestDef[] = [
  { k: 'deliver', n: 2, pay: 90, text: 'ส่งของ 2 ครั้ง' },
  { k: 'mice', n: 3, pay: 90, text: 'จับหนู 3 ตัว' },
  { k: 'race_win', n: 1, pay: 120, text: 'ชนะวิ่งแข่ง 1 ครั้ง' },
  { k: 'race', n: 2, pay: 60, text: 'ลงวิ่งแข่ง 2 ครั้ง' },
  { k: 'butterfly', n: 2, pay: 60, text: 'จับผีเสื้อ 2 ตัว' },
  { k: 'fish', n: 1, pay: 60, text: 'เล่นเก็บปลาทู 1 รอบ' },
  { k: 'goal', n: 3, pay: 60, text: 'ยิงตะกร้อเข้า 3 ลูก' },
  { k: 'drum', n: 1, pay: 50, text: 'เล่นเกมตีกลอง 1 รอบ' },
  { k: 'travel', n: 1, pay: 60, text: 'นั่งรถแดงไปย่านอื่น 1 ครั้ง' },
  { k: 'catch_fish', n: 3, pay: 90, text: 'ตกปลาได้ 3 ตัว' },
  { k: 'drive', n: 2, pay: 100, text: 'ขับรถแดงส่งผู้โดยสาร 2 คน' },
  { k: 'guide', n: 1, pay: 100, text: 'นำเที่ยว 1 รอบ' },
  { k: 'photo', n: 2, pay: 80, text: 'ถ่ายภาพตามโจทย์ 2 ภาพ' },
  { k: 'vendor', n: 1, pay: 80, text: 'ขายของถนนคนเดิน 1 กะ' },
  { k: 'barista', n: 1, pay: 80, text: 'ชงกาแฟ 1 กะ' },
  { k: 'lostcat', n: 1, pay: 100, text: 'ตามหาแมวหาย 1 ตัว' },
  { k: 'lantern', n: 3, pay: 70, text: 'ปล่อยโคมลอย 3 ลูก' },
];
interface QuestState { day: string; q: Array<{ i: number; got: number; paid: boolean }> }

// ---------------------------------------------------------------------------------------------------------------
// shared visuals
// ---------------------------------------------------------------------------------------------------------------
export function beacon(color: string) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.3, 36), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 6, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  beam.position.y = 3;
  g.add(ring, beam);
  g.visible = false;
  return g;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const CSS = `
#jobHud { position: fixed; left: 50%; top: 64px; transform: translateX(-50%); z-index: 6; padding: 8px 16px; font-size: 14px; display: none; text-align: center; min-width: 220px; }
#jobHud b { color: var(--gold); }
#jobHud .track { position: relative; height: 34px; width: 280px; margin: 6px auto 2px; background: rgba(255,255,255,0.07); border-radius: 17px; overflow: hidden; }
#jobHud .line { position: absolute; left: 40px; top: 3px; width: 28px; height: 28px; border-radius: 50%; border: 3px solid #ffd84a; box-sizing: border-box; }
#jobHud .note { position: absolute; top: 7px; width: 20px; height: 20px; border-radius: 50%; background: #e0483a; box-shadow: 0 0 6px #ff8a5a; }
#jobHud .note.ok { background: #4fd16b; }
#jobHud .note.miss { background: #666; }
#jobHud .act { margin-top: 6px; }
#jobPanel { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 9; width: min(440px, 94vw); max-height: 82vh; overflow: auto; padding: 14px 16px; display: none; }
#jobPanel h3 { margin: 0 0 4px; font-size: 16px; color: var(--gold); }
#jobPanel h4 { margin: 12px 0 2px; font-size: 14px; color: var(--gold); }
#jobPanel .sub { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
#jobPanel .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; }
#jobPanel .row small { display: block; color: var(--muted); font-size: 11px; }
#jobPanel .btn[disabled] { opacity: 0.45; cursor: default; }
#jobPanel .close { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: var(--muted); font-size: 20px; cursor: pointer; }
#jobPanel .bar { height: 5px; background: rgba(255,255,255,0.1); border-radius: 3px; margin-top: 3px; width: 140px; }
#jobPanel .bar i { display: block; height: 100%; background: #d4af53; border-radius: 3px; }
#jobToast { position: fixed; left: 50%; top: 36%; transform: translateX(-50%); z-index: 10; padding: 10px 18px; font-size: 15px; text-align: center; opacity: 0; transition: opacity 0.3s; pointer-events: none; max-width: 90vw; }
#jobToast.on { opacity: 1; }
#jobToast b { color: var(--gold); }
@media (max-width: 640px) { #jobHud { top: 54px; font-size: 12.5px; } #jobHud .track { width: 240px; } }
`;

export class Jobs {
  readonly group = new THREE.Group();
  readonly defs: JobDef[] = [];
  private xp = load<Record<string, number>>('city_jobs', {});
  private quests: QuestState;
  private mission: Mission | null = null;
  private missionDef: JobDef | null = null;
  private mark: THREE.Group;
  private board = new THREE.Vector2();
  private hits: Array<[number, number, number]> = [];
  private hudEl: HTMLDivElement;
  private panel: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastT = 0;
  private nearBoard = false;
  private nearDrum = false;
  private t = 0;
  private lastHud = '';
  panelOpen = false;
  /** extra places that host jobs (set by jobs2: the fishing pier, the taxi stand …) */
  spots: Array<{ x: number; z: number; r: number; label: string; btn: string; act: () => void }> = [];

  constructor(readonly host: JobHost) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.hudEl = Object.assign(document.createElement('div'), { id: 'jobHud', className: 'panel' });
    this.panel = Object.assign(document.createElement('div'), { id: 'jobPanel', className: 'panel' });
    this.toastEl = Object.assign(document.createElement('div'), { id: 'jobToast', className: 'panel' });
    document.body.append(this.hudEl, this.panel, this.toastEl);
    this.panel.addEventListener('click', (e) => this.onClick(e));
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.hudEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.a === 'act') this.doAction();
      else if (b.dataset.a === 'quit') this.quit();
      else this.mission?.click?.(b.dataset.a!, b.dataset.id ?? '');
    });
    this.hudEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.group.name = this.group.name || 'อาชีพ (jobs)';
    host.scene.add(this.group);
    this.mark = beacon('#4fd16b');
    this.group.add(this.mark);
    // daily quests
    const q = load<QuestState | null>('city_quests', null);
    this.quests = q && q.day === today() ? q : this.newQuests();
    cityEvents.on((k, n) => this.onEvent(k, n));
    this.buildBoard();
    this.defs.push(deliveryJob, miceJob, drumJob);
  }

  register(d: JobDef) { this.defs.push(d); }

  // ---- helpers for missions ---------------------------------------------------------------------------------
  clear(x: number, z: number, r: number) { return !this.host.grid.blocked(x, z, r) && !this.host.solid(x, z, r); }
  free(x: number, z: number, r = 0.6) {
    if (this.clear(x, z, r)) return new THREE.Vector2(x, z);
    for (let d = 1; d < 12; d += 1) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos((a / 12) * Math.PI * 2) * d, pz = z + Math.sin((a / 12) * Math.PI * 2) * d;
      if (this.clear(px, pz, r)) return new THREE.Vector2(px, pz);
    }
    return null;
  }
  level(id: string) { return Math.min(10, Math.floor(Math.sqrt((this.xp[id] ?? 0) / 40)) + 1); }
  private xpInLevel(id: string) {
    const x = this.xp[id] ?? 0, l = this.level(id);
    if (l >= 10) return 1;
    const a = (l - 1) ** 2 * 40, b = l ** 2 * 40;
    return (x - a) / (b - a);
  }
  toast(html: string, secs = 2.6) { this.toastEl.innerHTML = html; this.toastEl.classList.add('on'); this.toastT = secs; }
  busy() { return !!this.mission; }
  vehicle() { return this.mission?.vehicle ?? null; }

  // ---- quests -------------------------------------------------------------------------------------------------
  private newQuests(): QuestState {
    const d = today();
    let h = hashStr(d + this.host.zone.slice(0, 0));
    const pool = QUESTS.map((_, i) => i).filter((i) => ['deliver', 'mice', 'race_win', 'race', 'butterfly', 'fish', 'goal', 'drum', 'travel', 'catch_fish', 'drive', 'guide', 'photo', 'vendor', 'barista', 'lostcat', 'lantern'].includes(QUESTS[i].k));
    const pick: number[] = [];
    while (pick.length < 3 && pool.length) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const k = h % pool.length; pick.push(pool.splice(k, 1)[0]); }
    const s = { day: d, q: pick.map((i) => ({ i, got: 0, paid: false })) };
    save('city_quests', s);
    return s;
  }
  private onEvent(k: CityEvent, n: number) {
    if (this.quests.day !== today()) this.quests = this.newQuests();
    for (const q of this.quests.q) {
      const d = QUESTS[q.i];
      if (d.k !== k || q.paid) continue;
      q.got = Math.min(d.n, q.got + n);
      if (q.got >= d.n) {
        q.paid = true;
        wallet.add(d.pay);
        this.host.sound.fanfare();
        setTimeout(() => this.toast(`📋 ภารกิจรายวันสำเร็จ: <b>${d.text}</b><br>+<b>${fmt(d.pay)}</b> 🪙`, 3.2), 900);
      }
    }
    save('city_quests', this.quests);
    this.updateChip();
  }
  questsDone() { return this.quests.q.filter((q) => q.paid).length; }
  updateChip() { const b = document.getElementById('jobsBtn'); if (b) b.textContent = `💼 งาน · ภารกิจ ${this.questsDone()}/3`; }

  // ---- the job board ------------------------------------------------------------------------------------------
  private buildBoard() {
    const h = this.host;
    let spot: THREE.Vector2 | null = null;
    for (let r = 7; r < 20 && !spot; r += 2) for (let a = 0; a < 16 && !spot; a++) {
      const x = h.spawn.x + Math.cos(a * 0.39 + 0.6) * r, z = h.spawn.y + Math.sin(a * 0.39 + 0.6) * r;
      if (this.clear(x, z, 1.0) && !h.grid.onRoad(x, z)) spot = new THREE.Vector2(x, z);
    }
    spot = spot ?? h.spawn.clone().add(new THREE.Vector2(3, 3));
    this.board.copy(spot);
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#6b4423', roughness: 0.85 });
    for (const s of [1, -1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.1), wood); p.position.set(s * 0.85, 1.1, 0); p.castShadow = true; g.add(p); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.5), new THREE.MeshStandardMaterial({ color: '#9e2418', roughness: 0.7 }));
    roof.position.set(0, 2.25, 0); roof.rotation.x = 0.15; g.add(roof);
    const tex = canvasTex(256, 160, (c) => {
      c.fillStyle = '#b48a55'; c.fillRect(0, 0, 256, 160);
      const notes = [['#fff8e0', '🛵 ส่งของ'], ['#e8f4ff', '🐭 จับหนู'], ['#ffe8e8', '🥁 ตีกลอง'], ['#e8ffe8', '🎣 ตกปลา'], ['#fff0d8', '🚐 รถแดง'], ['#f0e8ff', '🗺️ ไกด์']];
      notes.forEach(([bg, t], i) => {
        const x = 10 + (i % 3) * 82, y = 14 + Math.floor(i / 3) * 72;
        c.save(); c.translate(x + 36, y + 30); c.rotate((i % 2 ? 1 : -1) * 0.05);
        c.fillStyle = bg; c.fillRect(-36, -28, 72, 58);
        c.fillStyle = '#c8102e'; c.beginPath(); c.arc(0, -24, 4, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#333'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.fillText(t, 0, 6);
        c.restore();
      });
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.06), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    face.position.set(0, 1.5, 0.06);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.16, 0.08), wood); back.position.set(0, 1.5, 0);
    g.add(back, face);
    g.position.set(spot.x, h.ground(spot.x, spot.y), spot.y);
    g.rotation.y = Math.atan2(h.spawn.x - spot.x, h.spawn.y - spot.y);
    this.group.add(g);
    this.hits.push([spot.x, spot.y, 0.9]);
    h.addLabel('💼 ป้ายหางาน', spot.x, 3.2, spot.y, '#2e6b3a');
  }

  // ---- prompt / interaction -----------------------------------------------------------------------------------
  prompt(): { html: string; btn: string } | null {
    if (this.panelOpen) return null;
    if (this.mission) {
      if (this.mission.action) return null; // the HUD has the action button
      return null;
    }
    if (this.nearDrum) return { html: '<b>🥁 เกมตีกลองสะบัดชัย</b><br>ตีให้ตรงจังหวะ ได้เหรียญตามคะแนน', btn: 'เล่นเกมกลอง' };
    if (this.nearBoard) return { html: '<b>💼 ป้ายหางาน</b><br>รับงาน หาเงิน เก็บเลเวลอาชีพ', btn: 'ดูงาน' };
    for (const s of this.spots) if (this.atSpot(s)) return { html: s.label, btn: s.btn };
    return null;
  }
  private lastCat: JobCat | null = null;
  private atSpot(s: { x: number; z: number; r: number }) { const c = this.lastCat; return !!c && Math.hypot(c.pos.x - s.x, c.pos.z - s.z) < s.r; }
  interact() {
    if (this.mission) return this.doAction();
    if (this.nearDrum) { this.start('drum'); return true; }
    if (this.nearBoard) { this.openPanel(); return true; }
    for (const s of this.spots) if (this.atSpot(s)) { s.act(); return true; }
    return false;
  }
  doAction() { if (this.mission?.action && this.lastCat) return this.mission.action(this.lastCat); return false; }
  quit() {
    if (!this.mission) return;
    this.mission.end?.();
    this.mission = null; this.missionDef = null;
    this.hudEl.style.display = 'none'; this.mark.visible = false; this.lastHud = '';
    this.toast('ยกเลิกงานแล้ว', 1.4);
  }

  start(id: string) {
    const d = this.defs.find((x) => x.id === id);
    if (!d || this.mission || !this.lastCat) return;
    const why = d.available(this);
    if (why) { this.toast(why, 2.4); return; }
    if (d.open) { this.close(); d.open(); return; }
    const m = d.start(this, this.level(id), this.lastCat);
    if (!m) { this.toast('ตอนนี้ยังไม่มีงานนี้ใกล้ๆ ลองเดินไปที่อื่นก่อน', 2.4); return; }
    this.close();
    this.mission = m; this.missionDef = d;
    this.host.sound.stamp();
  }

  // ---- panel --------------------------------------------------------------------------------------------------
  openPanel() {
    if (this.quests.day !== today()) this.quests = this.newQuests();
    const jobs = this.defs.map((d) => {
      const lv = this.level(d.id), why = d.available(this);
      return `<div class="row"><div>${d.icon} <b>${d.name}</b> · Lv ${lv}<small>${d.blurb}<br>${d.pay}${why ? `<br>⚠️ ${why}` : ''}</small>
        <div class="bar"><i style="width:${Math.round(this.xpInLevel(d.id) * 100)}%"></i></div></div>
        <button class="btn gold" data-a="job" data-id="${d.id}" ${why || this.mission ? 'disabled' : ''}>${this.mission ? 'ทำงานอยู่' : 'รับงาน'}</button></div>`;
    }).join('');
    const qs = this.quests.q.map((q) => {
      const d = QUESTS[q.i];
      return `<div class="row"><div>${q.paid ? '✅' : '📋'} <b>${d.text}</b><small>${q.got}/${d.n} · รางวัล ${fmt(d.pay)} 🪙</small></div></div>`;
    }).join('');
    this.panel.innerHTML = `<button class="close" data-a="close" aria-label="ปิด">×</button><h3>💼 งานและอาชีพ</h3>
      <div class="sub">ทำงานได้เงินและแต้มประสบการณ์ เลเวลยิ่งสูงยิ่งได้ค่าจ้างมาก (+10% ต่อเลเวล) · มีเงิน <b>${fmt(wallet.get())}</b> 🪙</div>
      <h4>📋 ภารกิจวันนี้ (${this.questsDone()}/3)</h4>${qs}<h4>อาชีพ</h4>${jobs}`;
    this.panel.style.display = 'block'; this.panelOpen = true;
  }
  close() { this.panel.style.display = 'none'; this.panelOpen = false; this.custom = null; }
  private custom: ((a: string, id: string) => void) | null = null;
  /** a panel of someone else's (the red-truck stop, the festival) */
  openHtml(html: string, onClick: (a: string, id: string) => void) {
    this.panel.innerHTML = `<button class="close" data-a="close" aria-label="ปิด">×</button>${html}`;
    this.panel.style.display = 'block'; this.panelOpen = true; this.custom = onClick;
  }
  /** number keys 1–4 during a mission */
  key(n: number) { if (this.mission?.click) { this.mission.click('key', String(n)); return true; } return false; }
  private onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    if (b.dataset.a === 'close') this.close();
    else if (this.custom) this.custom(b.dataset.a!, b.dataset.id ?? '');
    else if (b.dataset.a === 'job') this.start(b.dataset.id!);
  }

  // ---- per frame ----------------------------------------------------------------------------------------------
  update(dt: number, c: JobCat) {
    this.t += dt;
    this.lastCat = c;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove('on'); }
    this.nearBoard = Math.hypot(c.pos.x - this.board.x, c.pos.z - this.board.y) < 2.6;
    this.nearDrum = !!this.host.drum && Math.hypot(c.pos.x - this.host.drum.x, c.pos.z - this.host.drum.y) < 1.9;
    const m = this.mission;
    if (!m) return;
    const r = m.update(dt, c);
    const tg = m.target();
    this.mark.visible = !!tg;
    if (tg) { this.mark.position.set(tg.x, this.host.ground(tg.x, tg.y), tg.y); this.mark.scale.setScalar(1 + Math.sin(this.t * 5) * 0.06); }
    if (r === 'go') {
      this.hudEl.style.display = 'block';
      const act = m.action ? `<div class="act"><button class="btn gold" data-a="act">${this.host.touch ? 'แตะ' : 'E'} · ${m.actLabel ?? 'ทำ'}</button></div>` : '';
      const html = `${m.hud()}${act}<div class="act"><button class="btn" data-a="quit" style="font-size:11px;padding:2px 8px">เลิกงาน</button></div>`;
      if (html !== this.lastHud) { this.hudEl.innerHTML = html; this.lastHud = html; }
      return;
    }
    // finished
    const d = this.missionDef!;
    const lv = this.level(d.id);
    const pay = Math.round(r * (1 + (lv - 1) * 0.1));
    m.end?.();
    this.mission = null; this.missionDef = null;
    this.hudEl.style.display = 'none'; this.mark.visible = false; this.lastHud = '';
    if (pay > 0) {
      wallet.add(pay);
      this.xp[d.id] = (this.xp[d.id] ?? 0) + 10 + Math.round(r / 6);
      save('city_jobs', this.xp);
      this.host.sound.coin();
      this.host.fx.sale(c.pos.x, c.pos.y + 0.8, c.pos.z);
      const nl = this.level(d.id);
      this.toast(`${d.icon} ${m.result ?? 'งานเสร็จ!'}<br>ค่าจ้าง +<b>${fmt(pay)}</b> 🪙${nl > lv ? `<br>⭐ ${d.name} เลเวลอัป! Lv ${nl}` : ''}`, 3);
      if (d.event) cityEvents.note(d.event);
      cityCollect.add('job', d.id);
    } else this.toast(`${d.icon} ${m.result ?? 'งานไม่สำเร็จ'}`, 2.6);
  }

  hit(x: number, z: number, r: number) { for (const [hx, hz, hr] of this.hits) if (Math.hypot(hx - x, hz - z) < hr + r) return true; return false; }
  addHit(x: number, z: number, r: number) { this.hits.push([x, z, r]); }
  target() { return this.mission?.target() ?? null; }
  boardPos() { return this.board.clone(); }
  stats() { return { board: [this.board.x, this.board.y], busy: this.missionDef?.id ?? null, xp: this.xp, quests: this.quests, hud: this.hudEl.innerText, spots: this.spots.map((s) => [s.btn, s.x, s.z]) }; }
}

// ---------------------------------------------------------------------------------------------------------------
// 🛵 delivery rider: pick up at one shop, deliver to another before the clock runs out
// ---------------------------------------------------------------------------------------------------------------
const PARCELS = ['ข้าวซอย', 'กาแฟเย็น', 'ดอกไม้', 'ผ้าทอ', 'ร่มบ่อสร้าง', 'ไส้อั่ว', 'ขนมจีนน้ำเงี้ยว', 'พัสดุ'];
const deliveryJob: JobDef = {
  id: 'deliver', icon: '🛵', name: 'ไรเดอร์ส่งของ', event: 'deliver',
  blurb: 'ไปรับของที่ร้าน แล้ววิ่งไปส่งอีกร้านให้ทันเวลา', pay: 'ค่าส่ง 40–140 🪙 ตามระยะ (ส่งช้าได้ครึ่งเดียว)',
  available: (j) => (j.host.town.shopFronts.length < 4 ? 'ย่านนี้ไม่มีร้านค้า' : null),
  start: (j, _lv, c) => {
    const fronts = j.host.town.shopFronts.map((f) => j.free(f.x + f.nx * 1.6, f.z + f.nz * 1.6, 0.5)).filter((v): v is THREE.Vector2 => !!v);
    const me = new THREE.Vector2(c.pos.x, c.pos.z);
    const near = fronts.filter((f) => f.distanceTo(me) > 12 && f.distanceTo(me) < 90).sort(() => Math.random() - 0.5)[0];
    if (!near) return null;
    const far = fronts.filter((f) => f.distanceTo(near) > 60 && f.distanceTo(near) < 190).sort(() => Math.random() - 0.5)[0];
    if (!far) return null;
    const what = PARCELS[Math.floor(Math.random() * PARCELS.length)];
    const dist = near.distanceTo(far);
    let got = false, time = 0;
    const limit = Math.round(dist / 3.2 + 25);
    // the parcel rides on the cat's back
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.28), new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.6 }));
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.3), new THREE.MeshStandardMaterial({ color: '#ffd84a', roughness: 0.5 }));
    lid.position.y = 0.11; box.add(lid); box.castShadow = true; box.visible = false;
    j.group.add(box);
    const m: Mission = {
      update(dt, cc) {
        if (got) { time += dt; box.visible = true; box.position.set(cc.pos.x, cc.pos.y + 0.44, cc.pos.z); box.rotation.y = cc.heading; }
        const tg = got ? far : near;
        if (Math.hypot(cc.pos.x - tg.x, cc.pos.z - tg.y) < 1.6) {
          if (!got) { got = true; j.host.sound.stamp(); j.toast(`📦 รับ <b>${what}</b> แล้ว! ส่งภายใน ${limit} วินาที`, 2); }
          else { const late = time > limit; m.result = late ? `ส่ง${what}ช้าไป ${Math.round(time - limit)} วิ` : `ส่ง${what}ทันเวลา! (${Math.round(time)} วิ)`; return Math.round((40 + dist * 0.5) * (late ? 0.5 : 1)); }
        }
        return 'go';
      },
      hud() {
        const p = j['lastCat']!.pos, tg = got ? far : near;
        const d = Math.round(Math.hypot(p.x - tg.x, p.z - tg.y));
        return got ? `🛵 ส่ง <b>${what}</b> · อีก <b>${d}</b> ม. · ${time > limit ? '<span style="color:#ff7a6a">เลยเวลาแล้ว</span>' : `เหลือ <b>${Math.ceil(limit - time)}</b> วิ`}`
          : `🛵 ไปรับ <b>${what}</b> ที่ร้าน · อีก <b>${d}</b> ม. <small>(ตามแสงสีเขียว)</small>`;
      },
      target: () => (got ? far : near),
      end() { box.removeFromParent(); },
    };
    return m;
  },
};

// ---------------------------------------------------------------------------------------------------------------
// 🐭 night watch-cat: mice scurry out by the shops; stalk low (C) so they don't hear you, then pounce (F / Space)
// ---------------------------------------------------------------------------------------------------------------
function makeMouse() {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: '#6e6258', roughness: 0.95 });
  const pink = new THREE.MeshStandardMaterial({ color: '#d99a9a', roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), fur); body.scale.set(0.8, 0.7, 1.4); body.position.y = 0.045;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), fur); head.scale.set(0.9, 0.85, 1.3); head.position.set(0, 0.05, 0.085);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), pink); nose.position.set(0, 0.05, 0.128);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.007, 0.16, 5), pink); tail.rotation.x = Math.PI / 2 - 0.3; tail.position.set(0, 0.03, -0.16);
  g.add(body, head, nose, tail);
  for (const s of [1, -1]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), pink); ear.scale.set(1, 1, 0.3); ear.position.set(s * 0.025, 0.085, 0.07); g.add(ear); }
  g.scale.setScalar(1.6);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
const miceJob: JobDef = {
  id: 'mice', icon: '🐭', name: 'ยามแมวจับหนู', event: 'mice',
  blurb: 'หนูออกมาแถวร้านค้า หมอบย่อง (C) แล้วตะครุบ (F) ถ้าเดินเสียงดังหนูจะหนี · กลางคืนหนูเยอะ ได้เงินเพิ่ม', pay: 'ตัวละ 25 🪙 · กลางคืน ×1.5 · กะละ 90 วินาที',
  available: (j) => (j.host.town.shopFronts.length < 4 ? 'ย่านนี้ไม่มีร้านค้า' : null),
  start: (j, _lv, c) => {
    const me = new THREE.Vector2(c.pos.x, c.pos.z);
    const spots = j.host.town.shopFronts.map((f) => j.free(f.x + f.nx * 0.9, f.z + f.nz * 0.9, 0.25)).filter((v): v is THREE.Vector2 => !!v && v.distanceTo(me) < 55 && v.distanceTo(me) > 6);
    if (spots.length < 3) return null;
    const night = j.host.night() > 0.5;
    const N = night ? 7 : 5;
    const mice: Array<{ o: THREE.Group; p: THREE.Vector2; home: THREE.Vector2; dir: number; flee: number; got: boolean; pause: number }> = [];
    for (let i = 0; i < N; i++) {
      const home = spots[Math.floor(Math.random() * spots.length)].clone();
      const o = makeMouse(); j.group.add(o);
      mice.push({ o, p: home.clone(), home, dir: Math.random() * 6.28, flee: 0, got: false, pause: Math.random() * 2 });
    }
    let time = 90, got = 0, pay = 0;
    const each = Math.round(25 * (night ? 1.5 : 1));
    const m: Mission = {
      update(dt, cc) {
        time -= dt;
        for (const mo of mice) {
          if (mo.got) continue;
          const d = Math.hypot(cc.pos.x - mo.p.x, cc.pos.z - mo.p.y);
          // a loud cat (walking/running, not stalking) within 4 m scares it off
          if (d < 4 && !cc.crouch && !cc.airborne && cc.speed > 1.2 && mo.flee <= 0) { mo.flee = 1.6; mo.dir = Math.atan2(mo.p.x - cc.pos.x, mo.p.y - cc.pos.z); }
          let sp = 0;
          if (mo.flee > 0) { mo.flee -= dt; sp = 5.5; }
          else if (mo.pause > 0) mo.pause -= dt;
          else { sp = 1.2; mo.dir += (Math.random() - 0.5) * dt * 4; if (Math.random() < dt * 0.5) mo.pause = 0.6 + Math.random() * 1.5; }
          // stay near its shop
          if (mo.p.distanceTo(mo.home) > 6 && mo.flee <= 0) mo.dir = Math.atan2(mo.home.x - mo.p.x, mo.home.y - mo.p.y);
          const nx = mo.p.x + Math.sin(mo.dir) * sp * dt, nz = mo.p.y + Math.cos(mo.dir) * sp * dt;
          if (j.clear(nx, nz, 0.15)) mo.p.set(nx, nz); else mo.dir += Math.PI * (0.5 + Math.random());
          mo.o.position.set(mo.p.x, j.host.ground(mo.p.x, mo.p.y), mo.p.y);
          mo.o.rotation.y = mo.dir;
          mo.o.position.y += sp > 0 ? Math.abs(Math.sin(j['t'] * 30)) * 0.01 : 0;
          // caught: a pounce (or a jump) lands on it
          if (cc.airborne && d < 0.85) {
            mo.got = true; mo.o.visible = false; got++; pay += each;
            j.host.sound.coin(); j.host.fx.sale(mo.p.x, 0.4, mo.p.y);
            cityEvents.note('mice'); cityFeel.slowmo(0.4);
          }
        }
        if (got >= N) { m.result = `จับหนูได้ครบ ${got} ตัว!`; return pay + 40; }
        if (time <= 0) { m.result = got ? `หมดกะ จับหนูได้ ${got} ตัว` : 'หมดกะ ยังจับหนูไม่ได้เลย'; return pay; }
        return 'go';
      },
      hud: () => `🐭 จับหนู <b>${got}/${N}</b> · เหลือ <b>${Math.ceil(time)}</b> วิ<br><small>หมอบย่อง (C) เข้าใกล้ แล้วตะครุบ (F)${night ? ' · กลางคืน ×1.5' : ''}</small>`,
      target() {
        const p = j['lastCat']!.pos;
        let best: THREE.Vector2 | null = null, bd = 1e9;
        for (const mo of mice) if (!mo.got) { const d = Math.hypot(mo.p.x - p.x, mo.p.y - p.z); if (d < bd && d > 5) { bd = d; best = mo.p; } }
        return best;
      },
      end() { for (const mo of mice) mo.o.removeFromParent(); },
    };
    return m;
  },
};
// quests count each mouse, not the shift: the job's own event stays off
miceJob.event = undefined;

// ---------------------------------------------------------------------------------------------------------------
// 🥁 drum rhythm game on the victory drum
// ---------------------------------------------------------------------------------------------------------------
const drumJob: JobDef = {
  id: 'drum', icon: '🥁', name: 'มือกลองสะบัดชัย', event: 'drum',
  blurb: 'ยืนที่กลองในลานกิจกรรม กด E (หรือปุ่ม) ให้ตรงตอนวงกลมแดงเข้าวงทอง', pay: 'ตรงเป๊ะ 6 · ดี 3 🪙 ต่อจังหวะ (20 จังหวะ)',
  available: (j) => (j.host.drum ? null : 'ย่านนี้ไม่มีกลองสะบัดชัย (อยู่ที่ลานกิจกรรมประตูท่าแพ)'),
  start: (j, lv) => {
    if (!j.host.drum) return null;
    const bpm = 96 + lv * 4, beat = 60 / bpm;
    // a Lanna-style pattern: steady, then rolls
    const pattern = [0, 1, 2, 3, 4, 4.5, 5, 6, 7, 8, 8.5, 9, 9.5, 10, 11, 12, 12.5, 13, 14, 15];
    const notes = pattern.map((b) => ({ t: 2 + b * beat, res: '' as '' | 'ok' | 'good' | 'miss' }));
    let t = 0, score = 0, perfect = 0;
    const m: Mission = {
      actLabel: 'ตี!',
      update(dt) {
        t += dt;
        for (const n of notes) if (!n.res && t - n.t > 0.25) n.res = 'miss';
        if (t > notes[notes.length - 1].t + 1) {
          m.result = `ตีกลองจบเพลง! ตรงเป๊ะ ${perfect}/${notes.length}`;
          return score;
        }
        return 'go';
      },
      action() {
        j.host.sound.drum(1); j.host.fx.drum(j.host.drum!.x, 0.6, j.host.drum!.y);
        (j as unknown as { onBeat?: () => void }).onBeat?.();
        let best: typeof notes[number] | null = null, bd = 1e9;
        for (const n of notes) if (!n.res && Math.abs(n.t - t) < bd) { bd = Math.abs(n.t - t); best = n; }
        if (best && bd < 0.1) { best.res = 'ok'; score += 6; perfect++; }
        else if (best && bd < 0.22) { best.res = 'good'; score += 3; }
        return true;
      },
      hud() {
        const px = (n: { t: number }) => 40 + (n.t - t) * 120;
        const dots = notes.filter((n) => px(n) > -20 && px(n) < 300).map((n) => `<div class="note ${n.res === 'ok' || n.res === 'good' ? 'ok' : n.res === 'miss' ? 'miss' : ''}" style="left:${px(n) + 4}px"></div>`).join('');
        return `🥁 คะแนน <b>${score}</b> · ตรงเป๊ะ ${perfect}<div class="track"><div class="line"></div>${dots}</div>`;
      },
      target: () => null,
    };
    return m;
  },
};
