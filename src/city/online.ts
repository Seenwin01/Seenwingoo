/**
 * Shared city: see the other players' cats in the same district, wave with emotes, chat, and invite each other
 * to race. Talks to /ws-city (worker/cityroom.ts), which cleans every chat line before relaying it.
 *
 * - remote cats are light "rival" cats (cat.ts), smoothed between the server's 5-per-second snapshots; only the
 *   nearest 25 within 140 m are drawn
 * - chat shows as a log in the chat panel and as a bubble over the cat for a few seconds
 * - tap a cat's name tag: invite to race, hide (mute) its messages, or report it
 * - "online" can be switched off in the chat panel; the choice is kept in this browser
 */
import * as THREE from 'three';
import { Cat } from './cat';

export interface OnlineHost {
  scene: THREE.Scene;
  uiScene: THREE.Scene;
  zone: string;
  ground: (x: number, z: number) => number;
  /** the player's cat: position, heading, speed, height above ground */
  me: () => { x: number; z: number; h: number; s: number; y: number };
  coat: () => string;
  name: () => string;
  label: (text: string, bg: string) => THREE.Sprite;
  /** register a tappable name tag with the game's label system */
  addTag: (sprite: THREE.Sprite, onTap: () => void) => void;
  removeTag: (sprite: THREE.Sprite) => void;
  toast: (html: string, secs?: number) => void;
  /** start (or join) an online race room and open its panel */
  race: (code: string) => void;
  high: boolean;
}

interface Remote {
  id: number; name: string; coat: string;
  cat: Cat | null; tag: THREE.Sprite | null; bubble: THREE.Sprite | null; bubbleT: number;
  tx: number; tz: number; th: number; ts: number; ty: number;
  x: number; z: number; h: number;
}

export const EMOTES = ['👋', '😺', '😂', '❤️', '👍', '😮', '😢', '🎉'];
export const PHRASES = ['สวัสดี 👋', 'ไปแข่งกันไหม 🏁', 'ตามมาเลย!', 'ขอบคุณนะ 🙏', 'เก่งมาก 👏', 'บ๊ายบาย'];
const MAX_DRAWN = 25;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const CSS = `
#chatBtn .n { background: #2e7d32; color: #fff; border-radius: 9px; padding: 0 6px; margin-left: 4px; font-size: 11px; }
#chatPanel { position: fixed; right: 10px; bottom: 10px; width: min(360px, calc(100vw - 20px)); max-height: min(60vh, 460px); display: none; flex-direction: column; z-index: 30; padding: 10px; gap: 6px; }
#chatPanel.open { display: flex; }
#chatPanel .head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
#chatPanel .head b { flex: 1; }
#chatLog { flex: 1; overflow-y: auto; font-size: 13px; line-height: 1.45; min-height: 90px; max-height: 240px; padding-right: 4px; }
#chatLog .m b { color: var(--gold); } #chatLog .me b { color: #7fd4ff; } #chatLog .sys { color: var(--muted); font-style: italic; }
#chatPanel .row2 { display: flex; gap: 6px; }
#chatIn { flex: 1; padding: 7px 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.22); background: rgba(0,0,0,0.35); color: #fff; font-size: 14px; }
#chatPanel .emos { display: flex; flex-wrap: wrap; gap: 4px; }
#chatPanel .emos button { font-size: 16px; padding: 2px 6px; }
#chatPanel .phr button { font-size: 11px; padding: 3px 7px; }
#chatPanel .note { color: var(--muted); font-size: 11px; }
@media (max-width: 760px), (max-height: 500px) { #actions > #chatBtn.btn { display: inline-block; } #actions.open > #chatBtn.btn { display: block; } #chatPanel { right: 6px; bottom: 6px; width: calc(100vw - 12px); } #chatLog { max-height: 26vh; } }
#catCard { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 31; padding: 14px; display: none; min-width: 240px; }
#catCard .btn { display: block; width: 100%; margin-top: 6px; }
`;

export class CityOnline {
  private ws: WebSocket | null = null;
  private myId = -1;
  private roomKey = '';
  private remotes = new Map<number, Remote>();
  private muted = new Set<number>();
  private sendT = 0;
  private last = { x: 0, z: 0, h: 0 };
  private retry = 0;
  private retryT = 0;
  private closedByUs = false;
  private panel: HTMLDivElement;
  private log: HTMLDivElement;
  private card: HTMLDivElement;
  private btn: HTMLButtonElement | null;
  private lines: string[] = [];
  enabled: boolean;

  constructor(private host: OnlineHost) {
    let on = true;
    try { on = localStorage.getItem('city_online') !== '0'; } catch { /* */ }
    this.enabled = on && !new URLSearchParams(location.search).has('offline');
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    // toolbar button
    this.btn = document.createElement('button');
    this.btn.className = 'btn'; this.btn.id = 'chatBtn'; this.btn.type = 'button';
    { const act = document.getElementById('actions'), menu = document.getElementById('menuBtn'); if (menu && menu.parentElement === act) menu.after(this.btn); else act?.appendChild(this.btn); }
    this.btn.addEventListener('click', () => this.toggle());
    // chat panel
    this.panel = document.createElement('div');
    this.panel.id = 'chatPanel'; this.panel.className = 'panel';
    this.panel.innerHTML = `<div class="head"><b>💬 แชทในย่าน</b><span id="chatCount"></span><button class="btn" data-a="onoff" type="button"></button><button class="btn" data-a="close" type="button" aria-label="ปิด">×</button></div>
      <div id="chatLog" aria-live="polite"></div>
      <div class="emos">${EMOTES.map((e, i) => `<button class="btn" data-e="${i}" type="button">${e}</button>`).join('')}</div>
      <div class="emos phr">${PHRASES.map((p, i) => `<button class="btn" data-p="${i}" type="button">${p}</button>`).join('')}</div>
      <div class="row2"><input id="chatIn" maxlength="120" placeholder="พิมพ์ข้อความ… (Enter ส่ง)" autocomplete="off"><button class="btn gold" data-a="send" type="button">ส่ง</button></div>
      <div class="note">🛡️ ระบบซ่อนคำหยาบ ลิงก์ และเบอร์โทรให้อัตโนมัติ · อย่าบอกที่อยู่ เบอร์โทร หรือรหัสเซฟกับคนที่ไม่รู้จัก · แตะชื่อแมวเพื่อซ่อนหรือรายงาน</div>`;
    document.body.appendChild(this.panel);
    this.log = this.panel.querySelector('#chatLog')!;
    this.panel.addEventListener('click', (e) => this.onPanel(e));
    const input = this.panel.querySelector('#chatIn') as HTMLInputElement;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { this.sendChat(input.value); input.value = ''; }
      if (e.key === 'Escape') { input.blur(); this.toggle(false); }
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    // Enter anywhere opens the chat (desktop)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (!this.enabled) return;
      this.toggle(true); input.focus(); e.preventDefault();
    });
    // cat card (tap a name tag)
    this.card = document.createElement('div');
    this.card.id = 'catCard'; this.card.className = 'panel';
    document.body.appendChild(this.card);
    this.card.addEventListener('click', (e) => this.onCard(e));
    this.refreshUi();
    if (this.enabled) this.connect();
  }

  // ---- connection -------------------------------------------------------------------------------------------------
  private connect() {
    this.closedByUs = false;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws-city?zone=${encodeURIComponent(this.host.zone)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      const m = this.host.me();
      this.send({ t: 'hi', name: this.host.name(), coat: this.host.coat(), x: m.x, z: m.z });
    };
    ws.onmessage = (ev) => { let m: Record<string, unknown>; try { m = JSON.parse(String(ev.data)); } catch { return; } this.onMsg(m); };
    ws.onclose = () => {
      this.ws = null;
      this.clearRemotes();
      this.refreshUi();
      if (!this.closedByUs && this.enabled) { this.retry = Math.min(this.retry + 1, 6); this.retryT = 2 ** this.retry; }
    };
    ws.onerror = () => { /* onclose follows */ };
  }
  private disconnect() { this.closedByUs = true; try { this.ws?.close(); } catch { /* */ } this.ws = null; this.clearRemotes(); this.myId = -1; }
  private send(m: unknown) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  get online() { return this.ws?.readyState === 1 && this.myId >= 0; }
  get count() { return this.online ? this.remotes.size + 1 : 0; }

  private onMsg(m: Record<string, unknown>) {
    if (m.t === 'welcome') {
      this.myId = Number(m.id); this.roomKey = String(m.room);
      for (const p of m.peers as Array<{ id: number; name: string; coat: string; x: number; z: number }>) this.add(p.id, p.name, p.coat, p.x, p.z);
      this.sys(`เข้าห้อง ${this.roomName()} แล้ว · มีแมวออนไลน์ ${this.count} ตัว`);
      this.refreshUi();
    } else if (m.t === 'join') {
      this.add(Number(m.id), String(m.name), String(m.coat), Number(m.x), Number(m.z));
      this.sys(`🐈 ${esc(String(m.name))} เข้ามาในย่าน`);
      this.refreshUi();
    } else if (m.t === 'leave') {
      const r = this.remotes.get(Number(m.id));
      if (r) { this.sys(`${esc(r.name)} ออกไปแล้ว`); this.drop(r); this.remotes.delete(r.id); }
      this.refreshUi();
    } else if (m.t === 's') {
      const c = m.c as number[];
      for (let i = 0; i + 5 < c.length; i += 6) {
        const id = c[i];
        if (id === this.myId) continue;
        const r = this.remotes.get(id);
        if (!r) continue;
        r.tx = c[i + 1]; r.tz = c[i + 2]; r.th = c[i + 3]; r.ts = c[i + 4]; r.ty = c[i + 5];
      }
    } else if (m.t === 'chat') {
      const id = Number(m.id), name = String(m.name), text = String(m.text);
      if (this.muted.has(id)) return;
      const mine = id === this.myId;
      this.line(`<div class="m${mine ? ' me' : ''}"><b>${esc(name)}</b>: ${esc(text)}</div>`);
      const r = this.remotes.get(id);
      if (r) this.bubble(r, text);
      if (!mine && !this.panel.classList.contains('open')) this.flash();
    } else if (m.t === 'emo') {
      const id = Number(m.id), i = Number(m.i);
      if (this.muted.has(id)) return;
      const r = this.remotes.get(id);
      if (r) this.bubble(r, i < EMOTES.length ? EMOTES[i] : PHRASES[i - EMOTES.length] ?? '');
    } else if (m.t === 'invite') {
      const id = Number(m.id);
      if (this.muted.has(id)) return;
      this.showCard(`<h3>🏁 ${esc(String(m.name))} ชวนคุณวิ่งแข่ง!</h3><div class="sub">แข่งรอบสนามวิ่งในย่านนี้</div>
        <button class="btn gold" data-a="accept" data-room="${esc(String(m.room))}" type="button">ไปแข่งเลย</button><button class="btn" data-a="cclose" type="button">ไว้ก่อน</button>`);
    } else if (m.t === 'sys') {
      this.sys(esc(String(m.msg)));
      this.host.toast(esc(String(m.msg)), 2.4);
    } else if (m.t === 'err') {
      this.sys(esc(String(m.msg)));
    }
  }
  private roomName() { const n = this.roomKey.split('#')[1]; return n ? `ห้อง ${n}` : 'หลัก'; }

  // ---- remote cats ------------------------------------------------------------------------------------------------
  private add(id: number, name: string, coat: string, x: number, z: number) {
    if (id === this.myId || this.remotes.has(id)) return;
    this.remotes.set(id, { id, name, coat, cat: null, tag: null, bubble: null, bubbleT: 0, tx: x, tz: z, th: 0, ts: 0, ty: 0, x, z, h: 0 });
  }
  private spawn(r: Remote) {
    const cat = Cat.rival(this.host.high ? 5 : 3, r.coat);
    cat.root.position.set(r.x, this.host.ground(r.x, r.z), r.z);
    this.host.scene.add(cat.root);
    r.cat = cat;
    const tag = this.host.label(`🐈 ${r.name}`, '#1f5f99');
    tag.userData.fixed = 0.42;
    tag.userData.ratio = tag.scale.x / tag.scale.y;
    tag.userData.player = r.id;
    this.host.uiScene.add(tag);
    this.host.addTag(tag, () => this.openCat(r.id));
    r.tag = tag;
  }
  private drop(r: Remote) {
    if (r.cat) { r.cat.root.removeFromParent(); r.cat.root.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); r.cat = null; }
    if (r.tag) { this.host.removeTag(r.tag); r.tag.removeFromParent(); (r.tag.material as THREE.SpriteMaterial).map?.dispose(); r.tag = null; }
    if (r.bubble) { r.bubble.removeFromParent(); (r.bubble.material as THREE.SpriteMaterial).map?.dispose(); r.bubble = null; }
  }
  private clearRemotes() { for (const r of this.remotes.values()) this.drop(r); this.remotes.clear(); }
  private bubble(r: Remote, text: string) {
    if (!text) return;
    if (r.bubble) { r.bubble.removeFromParent(); (r.bubble.material as THREE.SpriteMaterial).map?.dispose(); }
    const short = [...text].length > 38 ? [...text].slice(0, 36).join('') + '…' : text;
    const b = this.host.label(short, '#ffffff');
    (b.material as THREE.SpriteMaterial).color.set('#ffffff');
    b.userData.ratio = b.scale.x / b.scale.y;
    const k = 0.38 / b.scale.y; b.scale.multiplyScalar(k);
    this.host.uiScene.add(b);
    r.bubble = b; r.bubbleT = 5;
  }

  // ---- per frame ----------------------------------------------------------------------------------------------------
  update(dt: number) {
    if (!this.enabled) return;
    if (!this.ws && this.retryT > 0) { this.retryT -= dt; if (this.retryT <= 0) this.connect(); }
    const me = this.host.me();
    // send our cat ~8 times a second while moving, every 2 s when still (keeps the room from timing us out)
    this.sendT -= dt;
    const moved = Math.hypot(me.x - this.last.x, me.z - this.last.z) > 0.05 || Math.abs(me.h - this.last.h) > 0.05;
    if (this.online && (this.sendT <= 0 && (moved || this.sendT < -2))) {
      this.send({ t: 'p', x: me.x, z: me.z, h: me.h, s: me.s, y: me.y });
      this.last = { x: me.x, z: me.z, h: me.h };
      this.sendT = 0.125;
    }
    // draw the nearest cats only
    const order = [...this.remotes.values()].map((r) => ({ r, d: Math.hypot(r.tx - me.x, r.tz - me.z) })).sort((a, b) => a.d - b.d);
    order.forEach(({ r, d }, i) => {
      const show = i < MAX_DRAWN && d < 140;
      if (show && !r.cat) this.spawn(r);
      if (!show && r.cat) { this.drop(r); return; }
      if (!r.cat) return;
      const k = Math.min(1, dt * 8);
      const ox = r.x, oz = r.z;
      r.x += (r.tx - r.x) * k; r.z += (r.tz - r.z) * k;
      // a jump across the map (teleport, red truck) snaps instead of sliding
      if (Math.hypot(r.tx - r.x, r.tz - r.z) > 25) { r.x = r.tx; r.z = r.tz; }
      let dh = r.th - r.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); r.h += dh * k;
      const o = r.cat.root;
      const gy = this.host.ground(r.x, r.z);
      o.position.set(r.x, gy + Math.max(0, r.ty), r.z);
      o.rotation.y = r.h;
      r.cat.update(dt, Math.hypot(r.x - ox, r.z - oz) / Math.max(dt, 1e-3), {});
      if (r.tag) r.tag.position.set(r.x, gy + 0.75 + Math.max(0, r.ty), r.z);
      if (r.bubble) {
        r.bubbleT -= Math.min(dt, 0.25); // on a very slow frame rate the bubble still stays up for several frames
        r.bubble.position.set(r.x, gy + 1.2 + Math.max(0, r.ty), r.z);
        (r.bubble.material as THREE.SpriteMaterial).opacity = Math.min(1, r.bubbleT);
        if (r.bubbleT <= 0) { r.bubble.removeFromParent(); (r.bubble.material as THREE.SpriteMaterial).map?.dispose(); r.bubble = null; }
      }
    });
  }

  // ---- chat / UI ------------------------------------------------------------------------------------------------
  sendChat(text: string) {
    const t = text.trim();
    if (!t) return;
    if (!this.online) { this.sys('ยังไม่ได้เชื่อมต่อออนไลน์'); return; }
    this.send({ t: 'chat', text: t.slice(0, 120) });
  }
  emote(i: number) { if (this.online) this.send({ t: 'emo', i }); }
  private line(html: string) {
    this.lines.push(html);
    if (this.lines.length > 60) this.lines.shift();
    this.log.insertAdjacentHTML('beforeend', html);
    while (this.log.children.length > 60) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }
  private sys(html: string) { this.line(`<div class="sys">${html}</div>`); }
  private flash() { this.btn?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 400 }); }
  toggle(open?: boolean) {
    const want = open ?? !this.panel.classList.contains('open');
    this.panel.classList.toggle('open', want);
    if (want) this.log.scrollTop = this.log.scrollHeight;
    this.refreshUi();
  }
  private refreshUi() {
    if (this.btn) this.btn.innerHTML = `💬 แชท${this.enabled ? `<span class="n">${this.online ? this.count : '…'}</span>` : ''}`;
    const c = this.panel.querySelector('#chatCount'); if (c) c.textContent = this.enabled ? (this.online ? `🟢 ${this.count} ตัว` : '⏳ กำลังเชื่อมต่อ') : '⚪ ออฟไลน์';
    const b = this.panel.querySelector('[data-a=onoff]'); if (b) b.textContent = this.enabled ? 'ออนไลน์: เปิด' : 'ออนไลน์: ปิด';
  }
  private onPanel(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!el) return;
    const input = this.panel.querySelector('#chatIn') as HTMLInputElement;
    if (el.dataset.e !== undefined) this.emote(Number(el.dataset.e));
    else if (el.dataset.p !== undefined) this.sendChat(PHRASES[Number(el.dataset.p)]);
    else if (el.dataset.a === 'send') { this.sendChat(input.value); input.value = ''; input.focus(); }
    else if (el.dataset.a === 'close') this.toggle(false);
    else if (el.dataset.a === 'onoff') {
      this.enabled = !this.enabled;
      try { localStorage.setItem('city_online', this.enabled ? '1' : '0'); } catch { /* */ }
      if (this.enabled) this.connect(); else { this.disconnect(); this.sys('ปิดออนไลน์แล้ว (คนอื่นจะไม่เห็นแมวของคุณ)'); }
      this.refreshUi();
    }
  }
  private showCard(html: string) { this.card.innerHTML = html; this.card.style.display = 'block'; }
  private openCat(id: number) {
    const r = this.remotes.get(id);
    if (!r) return;
    const muted = this.muted.has(id);
    this.showCard(`<h3>🐈 ${esc(r.name)}</h3><div class="sub">ผู้เล่นออนไลน์ในย่านนี้</div>
      <button class="btn gold" data-a="invite" data-id="${id}" type="button">🏁 ชวนวิ่งแข่ง</button>
      <button class="btn" data-a="wave" type="button">👋 โบกมือ</button>
      <button class="btn" data-a="mute" data-id="${id}" type="button">${muted ? '🔈 เลิกซ่อนข้อความ' : '🔇 ซ่อนข้อความของแมวตัวนี้'}</button>
      <button class="btn" data-a="report" data-id="${id}" type="button">🚩 รายงานข้อความไม่เหมาะสม</button>
      <button class="btn" data-a="cclose" type="button">ปิด</button>`);
  }
  private onCard(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!el) return;
    const id = Number(el.dataset.id);
    const a = el.dataset.a;
    if (a === 'invite') {
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      this.send({ t: 'invite', id, room: code });
      this.host.race(code);
      this.host.toast('🏁 ส่งคำชวนแล้ว รอเพื่อนเข้าห้องแข่ง', 2.4);
    } else if (a === 'wave') this.emote(0);
    else if (a === 'mute') {
      if (this.muted.has(id)) this.muted.delete(id); else { this.muted.add(id); const r = this.remotes.get(id); if (r?.bubble) r.bubbleT = 0; }
      this.host.toast(this.muted.has(id) ? '🔇 ซ่อนข้อความของแมวตัวนี้แล้ว' : '🔈 แสดงข้อความอีกครั้ง', 1.8);
    } else if (a === 'report') {
      this.send({ t: 'report', id });
      this.muted.add(id);
    } else if (a === 'accept') this.host.race(String(el.dataset.room));
    this.card.style.display = 'none';
  }
  stats() { return { online: this.online, id: this.myId, room: this.roomKey, remotes: [...this.remotes.values()].map((r) => ({ id: r.id, name: r.name, drawn: !!r.cat, x: Math.round(r.x * 10) / 10, z: Math.round(r.z * 10) / 10 })), lines: this.log.innerText.split('\n').slice(-8), muted: [...this.muted] }; }
}
