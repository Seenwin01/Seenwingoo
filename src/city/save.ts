/**
 * 💾 Saving the city game so a player can pick up where they left off.
 *
 *  - Everything the city game keeps (coins, shops, rooms for rent, jobs, the book, things to wear …) lives in this
 *    browser under city_* keys and is saved the moment it changes. On top of that the cat's district and spot are
 *    saved every few seconds, so the next visit starts right there ("เล่นต่อ").
 *  - ☁️ Cloud save: one save code (16 letters) holds a copy on the server; type it on another phone or computer
 *    to carry on there. Auto backup every 5 minutes once a code exists.
 *  - 📁 A save file to download / load back, for keeping a copy yourself.
 *
 * The main game's profile and progress (non-city keys) are never touched. In-game coins only.
 */
import { ZONES } from './jobs2';

const SKIP = new Set(['city_gl_retry', 'city_travel_pending', 'city_backup_before_load', 'city_save_code', 'city_save_auto', 'city_save_last', 'city_save_cloud_at']);
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const fmtCode = (c: string) => c.replace(/(.{4})(?=.)/g, '$1-');
const clean = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface Resume { zone: string; x: number; z: number; h: number; at: number }

function ls(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } }

/** every city_* key → its raw stored string */
export function snapshot() {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith('city_') && !SKIP.has(k)) out[k] = localStorage.getItem(k) ?? '';
    }
  } catch { /* storage blocked */ }
  return out;
}
function restore(data: Record<string, string>) {
  lsSet('city_backup_before_load', JSON.stringify(snapshot()));
  // drop the city keys this save doesn't have (a fresh start in that part), then write the save
  const now = snapshot();
  for (const k of Object.keys(now)) if (!(k in data)) { try { localStorage.removeItem(k); } catch { /* */ } }
  for (const [k, v] of Object.entries(data)) if (k.startsWith('city_') && !SKIP.has(k) && typeof v === 'string') lsSet(k, v);
}

/** where to start: the district in the URL, else the one the cat was last in */
export function startZone(): string {
  const q = new URLSearchParams(location.search).get('area');
  if (q) return q;
  try {
    const r = JSON.parse(ls('city_resume') ?? 'null') as Resume | null;
    if (r && ZONES.some((z) => z.id === r.zone)) return r.zone;
  } catch { /* */ }
  return 'thaphae';
}
export function resumeFor(zone: string): Resume | null {
  try {
    const r = JSON.parse(ls('city_resume') ?? 'null') as Resume | null;
    return r && r.zone === zone && Number.isFinite(r.x) && Number.isFinite(r.z) ? r : null;
  } catch { return null; }
}

export class SaveSystem {
  private panel: HTMLDivElement;
  private posT = 0;
  /** set while leaving to load a save: the old spot must not overwrite the loaded one */
  hold = false;
  /** first cloud backup shortly after starting, then every 2 minutes when something changed */
  private cloudT = 45;
  private lastSent = '';
  private btnT = 0;
  private toastFn: (html: string) => void;
  constructor(private zone: string, private getPos: () => { x: number; z: number; h: number }, toast: (html: string) => void) {
    this.toastFn = toast;
    this.panel = document.createElement('div');
    this.panel.className = 'panel';
    this.panel.id = 'savePanel';
    this.panel.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9;width:min(420px,94vw);max-height:82vh;overflow:auto;padding:14px 16px;display:none;font-size:13px';
    document.body.appendChild(this.panel);
    this.panel.addEventListener('click', (e) => void this.onClick(e));
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    addEventListener('pagehide', () => this.savePos());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { this.savePos(); if (this.auto()) void this.cloud(true, true); } });
    this.label();
  }
  get open() { return this.panel.style.display === 'block'; }
  close() { this.panel.style.display = 'none'; }
  private code() { return ls('city_save_code'); }
  private auto() { return ls('city_save_auto') !== '0'; }

  savePos() {
    if (this.hold) return;
    const p = this.getPos();
    if (!Number.isFinite(p.x)) return;
    lsSet('city_resume', JSON.stringify({ zone: this.zone, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, h: Math.round(p.h * 100) / 100, at: Date.now() } satisfies Resume));
    lsSet('city_save_last', String(Date.now()));
  }
  update(dt: number) {
    this.posT -= dt;
    if (this.posT <= 0) { this.posT = 5; this.savePos(); }
    this.cloudT -= dt;
    if (this.cloudT <= 0) { this.cloudT = 120; if (this.auto()) void this.cloud(true, true); }
    if (this.btnT > 0) { this.btnT -= dt; if (this.btnT <= 0) this.label(); }
  }
  /** the 💾 button shows the auto-save state */
  label(flash?: string) {
    const b = document.getElementById('saveBtn');
    if (!b) return;
    if (flash) { b.textContent = flash; this.btnT = 2.5; return; }
    b.textContent = this.auto() ? '💾 เซฟอัตโนมัติ' : '💾 บันทึก';
  }

  /** upload this browser's city save under the save code (making one the first time) */
  async cloud(quiet = false, auto = false) {
    let code = this.code();
    if (!code) {
      if (quiet && !auto) return false;
      const a = new Uint32Array(16); crypto.getRandomValues(a);
      code = Array.from(a, (v) => ALPH[v % ALPH.length]).join('');
      lsSet('city_save_code', code);
    }
    this.savePos();
    const data = snapshot();
    // skip the upload when nothing but the clock changed since the last one
    const sig = JSON.stringify({ ...data, city_resume: (() => { try { const r = JSON.parse(data.city_resume ?? 'null') as Resume | null; return r ? `${r.zone}:${Math.round(r.x)}:${Math.round(r.z)}` : ''; } catch { return ''; } })() });
    if (quiet && sig === this.lastSent) return true;
    try {
      const r = await fetch('/api/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, data }), keepalive: quiet });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? String(r.status));
      lsSet('city_save_cloud_at', String(Date.now()));
      this.lastSent = sig;
      if (auto) this.label('✓ เซฟแล้ว');
      return true;
    } catch (e) {
      if (!quiet) this.toastFn(`บันทึกขึ้นคลาวด์ไม่สำเร็จ (${String((e as Error).message)}) ลองใหม่อีกครั้ง`);
      return false;
    }
  }
  /** earlier cloud versions of this save (the server keeps one every 20 minutes, the last 8) */
  private async listHistory() {
    const code = this.code(), box = this.panel.querySelector('#saveHist') as HTMLElement | null;
    if (!code || !box) return;
    box.innerHTML = '<div style="color:var(--muted);font-size:12px;margin-top:6px">กำลังโหลด…</div>';
    try {
      const j = (await (await fetch(`/api/save?code=${code}&list=1`)).json()) as { versions?: Array<{ v: number; at: number; coins: number; shops: number; rooms: number }> };
      const vs = j.versions ?? [];
      box.innerHTML = vs.length
        ? `<div style="font-size:12px;margin-top:8px">เลือกเวอร์ชันที่จะกู้คืน:</div>` + vs.map((x) => `<button class="btn" data-a="ver" data-v="${x.v}" style="display:block;width:100%;text-align:left;margin-top:4px">${new Date(x.at).toLocaleString('th-TH')} · 🪙 ${x.coins.toLocaleString()} · ร้าน ${x.shops} · ห้องเช่า ${x.rooms}</button>`).join('')
        : '<div style="color:var(--muted);font-size:12px;margin-top:6px">ยังไม่มีเซฟย้อนหลัง (เริ่มเก็บตั้งแต่ 2 ม.ค. 2027)</div>';
    } catch { box.innerHTML = '<div style="color:var(--muted);font-size:12px;margin-top:6px">โหลดรายการไม่สำเร็จ</div>'; }
  }
  private async loadVersion(v: number) {
    const code = this.code();
    if (!code) return;
    try {
      const j = (await (await fetch(`/api/save?code=${code}&v=${v}`)).json()) as { data?: Record<string, string>; at?: number };
      if (!j.data) { this.toastFn('ไม่พบเวอร์ชันนี้'); return; }
      if (!confirm(`กู้คืนเซฟเมื่อ ${new Date(j.at ?? 0).toLocaleString('th-TH')}?\nความคืบหน้าตอนนี้จะถูกแทนที่ (เก็บสำรองไว้ 1 ชุด และยังอยู่ในเซฟย้อนหลัง)`)) return;
      restore(j.data);
      this.go();
    } catch { this.toastFn('กู้คืนไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }
  private async loadCode(raw: string) {
    const code = clean(raw);
    if (code.length !== 16) { this.toastFn('รหัสบันทึกต้องมี 16 ตัวอักษร'); return; }
    try {
      const r = await fetch(`/api/save?code=${code}`);
      const j = (await r.json()) as { data?: Record<string, string>; at?: number; error?: string };
      if (!j.data) { this.toastFn(j.error === 'not_found' ? 'ไม่พบเซฟของรหัสนี้' : 'โหลดเซฟไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
      const when = j.at ? new Date(j.at).toLocaleString('th-TH') : '';
      if (!confirm(`โหลดเซฟที่บันทึกไว้เมื่อ ${when}?\nความคืบหน้าในเครื่องนี้จะถูกแทนที่ (เก็บสำรองไว้ 1 ชุด)`)) return;
      restore(j.data);
      lsSet('city_save_code', code);
      this.go();
    } catch { this.toastFn('โหลดเซฟไม่สำเร็จ ลองใหม่อีกครั้ง'); }
  }
  /** reload into the saved district and spot */
  private go() {
    this.hold = true;
    const u = new URL(location.href);
    u.searchParams.delete('area'); u.searchParams.delete('race');
    location.href = u.toString();
  }
  private download() {
    this.savePos();
    const blob = new Blob([JSON.stringify({ game: 'seenwingoo-city', v: 1, at: Date.now(), data: snapshot() })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `แมวท่าแพ-เซฟ-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  private pickFile() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text()) as { game?: string; data?: Record<string, string>; at?: number };
        if (j.game !== 'seenwingoo-city' || !j.data) throw new Error('bad');
        if (!confirm(`โหลดไฟล์เซฟ (${j.at ? new Date(j.at).toLocaleString('th-TH') : ''})?\nความคืบหน้าในเครื่องนี้จะถูกแทนที่ (เก็บสำรองไว้ 1 ชุด)`)) return;
        restore(j.data); this.go();
      } catch { this.toastFn('ไฟล์นี้ไม่ใช่ไฟล์เซฟของเกมเมืองแมว'); }
    };
    inp.click();
  }
  private undo() {
    const b = ls('city_backup_before_load');
    if (!b) return;
    if (!confirm('ย้อนกลับไปใช้ความคืบหน้าก่อนโหลดเซฟครั้งล่าสุด?')) return;
    try { restore(JSON.parse(b)); this.go(); } catch { /* */ }
  }

  openPanel() {
    const code = this.code();
    const last = Number(ls('city_save_last') ?? 0), cloudAt = Number(ls('city_save_cloud_at') ?? 0);
    const when = (t: number) => (t ? new Date(t).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '—');
    const size = Object.keys(snapshot()).length;
    const zoneName = ZONES.find((z) => z.id === this.zone)?.name ?? this.zone;
    this.panel.innerHTML = `<button data-a="close" aria-label="ปิด" style="position:absolute;right:8px;top:6px;background:none;border:0;color:var(--muted);font-size:20px;cursor:pointer">×</button>
      <h3 style="margin:0 0 4px;font-size:16px;color:var(--gold)">💾 บันทึกเกม</h3>
      <div style="color:var(--muted);font-size:12px;margin-bottom:8px">เกมบันทึกในเครื่องนี้ให้อัตโนมัติทุกครั้งที่มีอะไรเปลี่ยน (${size} รายการ) · ตำแหน่งแมวล่าสุด: ${zoneName} · ${when(last)}<br>เปิดเกมครั้งหน้าจะเริ่มตรงที่ค้างไว้เลย${this.auto() ? '<br>☁️ เซฟขึ้นคลาวด์อัตโนมัติทุก 2 นาทีที่มีความคืบหน้า และตอนปิด/สลับแอป' : ''}</div>
      <div style="border-top:1px solid rgba(255,255,255,0.08);padding:8px 0">
        <b>☁️ บันทึกขึ้นคลาวด์</b> — เล่นต่อเครื่องอื่นได้ด้วยรหัสบันทึก
        ${code ? `<div style="margin:6px 0;font-size:18px;letter-spacing:1px;color:#ffe08a;font-weight:700;user-select:all">${fmtCode(code)}</div><div style="color:var(--muted);font-size:11px">จดรหัสนี้ไว้ อย่าให้คนอื่น (ใครมีรหัสก็โหลดและเขียนทับเซฟได้) · บันทึกขึ้นคลาวด์ล่าสุด ${when(cloudAt)}</div>` : `<div style="color:var(--muted);font-size:11px;margin:4px 0">${this.auto() ? 'รหัสจะถูกสร้างและเซฟให้อัตโนมัติหลังเล่นไม่ถึง 1 นาที (หรือกดปุ่มเพื่อสร้างตอนนี้)' : 'ยังไม่มีรหัส กดปุ่มเพื่อสร้าง'}</div>`}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
          <button class="btn gold" data-a="cloud">${code ? 'บันทึกตอนนี้' : 'สร้างรหัส + บันทึก'}</button>
          ${code ? `<button class="btn" data-a="copy">คัดลอกรหัส</button>` : ''}<button class="btn" data-a="auto">เซฟขึ้นคลาวด์อัตโนมัติ: ${this.auto() ? 'เปิด' : 'ปิด'}</button>
        </div>
      </div>
      <div style="border-top:1px solid rgba(255,255,255,0.08);padding:8px 0">
        <b>📲 เล่นต่อจากเครื่องอื่น</b>
        <div style="display:flex;gap:6px;margin-top:6px"><input id="saveCodeIn" placeholder="XXXX-XXXX-XXXX-XXXX" maxlength="19" style="flex:1;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#fff;font-size:14px;letter-spacing:1px"><button class="btn gold" data-a="load">โหลด</button></div>
      </div>
      <div style="border-top:1px solid rgba(255,255,255,0.08);padding:8px 0">
        <b>📁 ไฟล์เซฟ</b>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn" data-a="file">ดาวน์โหลดไฟล์เซฟ</button><button class="btn" data-a="import">โหลดจากไฟล์</button>${ls('city_backup_before_load') ? '<button class="btn" data-a="undo">ย้อนการโหลดล่าสุด</button>' : ''}${code ? '<button class="btn" data-a="hist">🕘 เซฟย้อนหลัง</button>' : ''}</div>
        <div id="saveHist"></div>
      </div>
      <div style="color:var(--muted);font-size:11px">เซฟนี้เก็บเฉพาะเกมเมืองแมว (เหรียญ ร้าน ห้องเช่า อาชีพ สมุดสะสม ของแต่งตัว ตำแหน่ง) ไม่ยุ่งกับโปรไฟล์เกมกระดาน</div>`;
    this.panel.style.display = 'block';
  }
  private async onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') this.close();
    else if (a === 'cloud') { b.textContent = 'กำลังบันทึก…'; this.lastSent = ''; if (await this.cloud()) this.toastFn('☁️ บันทึกขึ้นคลาวด์แล้ว'); this.openPanel(); }
    else if (a === 'copy') { const c = this.code(); if (c) void navigator.clipboard?.writeText(fmtCode(c)).then(() => this.toastFn('คัดลอกรหัสแล้ว'), () => {}); }
    else if (a === 'auto') { lsSet('city_save_auto', this.auto() ? '0' : '1'); this.label(); this.openPanel(); }
    else if (a === 'load') await this.loadCode((this.panel.querySelector('#saveCodeIn') as HTMLInputElement).value);
    else if (a === 'file') this.download();
    else if (a === 'import') this.pickFile();
    else if (a === 'undo') this.undo();
    else if (a === 'hist') await this.listHistory();
    else if (a === 'ver') await this.loadVersion(Number(b.dataset.v));
  }
}
