/**
 * Walking-street UI: coins, the stall panel (buy food and souvenirs), the 5-stamp card,
 * and a little "yum" bubble over the cat after it eats.
 *
 * Saved in this browser only, under city_* keys — separate from the main game's profile and progress.
 */
import * as THREE from 'three';
import { KINDS, STAMP_KINDS, type Market, type Stall } from './market';
import type { CitySound } from './audio';

const START_COINS = 200;
const REWARD = 100;

function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: keep in memory */ }
}

const CSS = `
#marketHud { position: fixed; left: 10px; top: 66px; padding: 8px 12px; z-index: 5; font-size: 12px; min-width: 200px; }
#marketHud .row { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
#marketHud b { color: var(--gold); }
#marketHud .stamps { display: flex; gap: 5px; margin-top: 6px; }
#marketHud .st { width: 30px; height: 30px; border-radius: 50%; border: 2px dashed rgba(212,175,83,0.55); display: flex; align-items: center;
  justify-content: center; font-size: 9px; color: var(--muted); text-align: center; line-height: 1.05; }
#marketHud .st.on { border: 2px solid #d4af53; background: #d4af53; color: #3a1f0c; font-weight: 700; animation: pop 0.4s ease-out; }
#marketHud .hint { font-size: 10.5px; color: var(--muted); margin-top: 4px; }
#marketHud .btn { padding: 3px 8px; font-size: 10.5px; margin-top: 5px; }
@keyframes pop { 0% { transform: scale(1.8); } 100% { transform: scale(1); } }
#shopPanel { position: fixed; left: 50%; bottom: 20%; transform: translateX(-50%); z-index: 8; width: min(340px, 92vw); padding: 12px 14px; display: none; }
#shopPanel h3 { margin: 0 0 2px; font-size: 15px; color: var(--gold); }
#shopPanel .sub { font-size: 11px; color: var(--muted); margin-bottom: 8px; }
#shopPanel .item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 0; border-top: 1px solid rgba(255,255,255,0.08); font-size: 13px; }
#shopPanel .close { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: var(--muted); font-size: 18px; cursor: pointer; }
#shopPanel .stampBtn { width: 100%; margin-top: 8px; }
#shopPanel .btn[disabled] { opacity: 0.45; cursor: default; }
#toast { position: fixed; left: 50%; top: 22%; transform: translateX(-50%); z-index: 9; padding: 10px 16px; font-size: 14px; text-align: center;
  opacity: 0; transition: opacity 0.3s; pointer-events: none; max-width: 90vw; }
#toast.on { opacity: 1; }
@media (max-width: 640px) { #marketHud { top: 56px; min-width: 0; font-size: 11px; } #marketHud .st { width: 26px; height: 26px; } }
`;

const STAMP_SHORT: Record<string, string> = { khaosoi: 'ข้าว<br>ซอย', umbrella: 'ร่ม', lantern: 'โคม', cloth: 'ผ้า<br>ทอ', silver: 'เงิน' };

export class MarketUI {
  coins = load<number>('city_coins', START_COINS);
  stamps = new Set<number>(load<number[]>('city_stamps', []));
  bag = load<Record<string, number>>('city_bag', {});
  done = load<boolean>('city_market_done', false);
  near: Stall | null = null;
  open: Stall | null = null;
  private hud: HTMLDivElement;
  private panel: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastTimer = 0;
  private bubble: THREE.Sprite;
  private bubbleT = 0;

  constructor(private market: Market, private sound: CitySound, scene: THREE.Scene) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.hud = document.createElement('div');
    this.hud.id = 'marketHud';
    this.hud.className = 'panel';
    this.panel = document.createElement('div');
    this.panel.id = 'shopPanel';
    this.panel.className = 'panel';
    this.toastEl = document.createElement('div');
    this.toastEl.id = 'toast';
    this.toastEl.className = 'panel';
    document.body.append(this.hud, this.panel, this.toastEl);
    // keep clicks in the UI from turning the camera
    for (const el of [this.hud, this.panel]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.bubbleTexture(), depthTest: false, transparent: true }));
    this.bubble.scale.set(1.3, 0.65, 1);
    this.bubble.renderOrder = 10;
    this.bubble.visible = false;
    scene.add(this.bubble);
    this.renderHud();
  }

  private bubbleTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.roundRect(8, 8, 240, 90, 40);
    g.moveTo(110, 96); g.lineTo(128, 122); g.lineTo(146, 96);
    g.fill();
    g.fillStyle = '#3a1f0c';
    g.font = '700 46px "Noto Sans Thai", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('😋 อร่อย!', 128, 56);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private renderHud() {
    const slots = STAMP_KINDS.map((k, i) => `<div class="st ${this.stamps.has(i) ? 'on' : ''}" title="${KINDS[k].label}">${this.stamps.has(i) ? 'ตรา' : STAMP_SHORT[k]}</div>`).join('');
    const got = this.stamps.size;
    const bagCount = Object.values(this.bag).reduce((a, b) => a + b, 0);
    this.hud.innerHTML = `
      <div class="row"><b>🏮 ถนนคนเดินวันอาทิตย์</b></div>
      <div class="row" style="margin-top:3px"><span>🪙 <b id="coinCount">${this.coins}</b> เหรียญ</span><span>🛍 ${bagCount} ชิ้น</span></div>
      <div class="stamps">${slots}</div>
      <div class="hint">${got >= 5 ? '✨ สะสมครบแล้ว! ได้ฉายา "นักช้อปถนนคนเดิน"' : `สะสมตรา ${got}/5 · ตามหาร้านที่มีตราสีทองลอยอยู่`}</div>
      ${got >= 5 ? '<button class="btn" id="stampReset" type="button">เริ่มสะสมใหม่</button>' : ''}`;
    this.hud.querySelector('#stampReset')?.addEventListener('click', () => {
      this.stamps.clear();
      save('city_stamps', []);
      this.renderHud();
    });
  }

  toast(html: string, secs = 2.6) {
    this.toastEl.innerHTML = html;
    this.toastEl.classList.add('on');
    this.toastTimer = secs;
  }

  /** open the panel for the stall the cat is standing at */
  openNear() {
    if (!this.near) return false;
    this.open = this.near;
    this.renderPanel();
    this.panel.style.display = 'block';
    return true;
  }

  close() {
    this.open = null;
    this.panel.style.display = 'none';
  }

  private renderPanel() {
    const st = this.open;
    if (!st) return;
    const info = KINDS[st.kind];
    const items = info.menu
      .map(([name, price], i) => `<div class="item"><span>${name}</span><button class="btn gold" data-i="${i}" type="button" ${this.coins < price ? 'disabled' : ''}>ซื้อ ${price} 🪙</button></div>`)
      .join('');
    const stampHtml = st.stamp >= 0
      ? this.stamps.has(st.stamp)
        ? '<div class="sub" style="margin-top:8px">✔ ร้านนี้ประทับตราให้แล้ว</div>'
        : '<button class="btn gold stampBtn" id="stampBtn" type="button">🖋 ขอประทับตรา (ฟรี)</button>'
      : '';
    this.panel.innerHTML = `
      <button class="close" type="button" aria-label="ปิด">×</button>
      <h3>ร้าน${info.label}</h3>
      <div class="sub">${info.food ? 'ของกิน' : 'ของที่ระลึก'} · มี 🪙 ${this.coins} เหรียญ</div>
      ${items}
      ${stampHtml}`;
    this.panel.querySelector('.close')!.addEventListener('click', () => this.close());
    this.panel.querySelectorAll<HTMLButtonElement>('button[data-i]').forEach((b) => b.addEventListener('click', () => this.buy(Number(b.dataset.i))));
    this.panel.querySelector('#stampBtn')?.addEventListener('click', () => this.stamp());
  }

  buy(i: number) {
    const st = this.open;
    if (!st) return false;
    const info = KINDS[st.kind];
    const [name, price] = info.menu[i] ?? [];
    if (!name || this.coins < price) return false;
    this.coins -= price;
    save('city_coins', this.coins);
    this.sound.coin();
    if (info.food) {
      this.bubbleT = 2.6;
      this.toast(`แมวได้กิน <b>${name}</b> อร่อยมาก!`);
    } else {
      this.bag[name] = (this.bag[name] ?? 0) + 1;
      save('city_bag', this.bag);
      this.toast(`ได้ <b>${name}</b> ใส่ถุงแล้ว 🛍`);
    }
    // a little pocket money comes back when you're broke, so nobody gets stuck
    if (this.coins < 20) {
      this.coins += 100;
      save('city_coins', this.coins);
      setTimeout(() => this.toast('เจ้าของร้านใจดี ให้เหรียญเพิ่ม 100 🪙'), 2800);
    }
    this.renderPanel();
    this.renderHud();
    return true;
  }

  stamp() {
    const st = this.open;
    if (!st || st.stamp < 0 || this.stamps.has(st.stamp)) return false;
    this.stamps.add(st.stamp);
    save('city_stamps', [...this.stamps]);
    this.sound.stamp();
    if (this.stamps.size >= 5) {
      this.coins += REWARD;
      save('city_coins', this.coins);
      if (!this.done) { this.done = true; save('city_market_done', true); }
      setTimeout(() => this.sound.fanfare(), 250);
      this.toast(`✨ สะสมครบ 5 ตราแล้ว! ✨<br>ได้รางวัล ${REWARD} 🪙 และฉายา <b>"นักช้อปถนนคนเดิน"</b>`, 4.5);
    } else {
      this.toast(`ประทับตรา <b>${KINDS[st.kind].label}</b> แล้ว (${this.stamps.size}/5)`);
    }
    this.renderPanel();
    this.renderHud();
    return true;
  }

  update(dt: number, cat: THREE.Vector3, catTop: number) {
    // the stall the cat stands in front of
    let best: Stall | null = null, bd = 1.9;
    for (const st of this.market.stalls) {
      const d = Math.hypot(st.fx - cat.x, st.fz - cat.z);
      if (d < bd) { bd = d; best = st; }
    }
    this.near = best;
    if (this.open && Math.hypot(this.open.fx - cat.x, this.open.fz - cat.z) > 3) this.close();
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toastEl.classList.remove('on');
    this.bubble.visible = this.bubbleT > 0;
    if (this.bubbleT > 0) {
      this.bubbleT -= dt;
      this.bubble.position.set(cat.x, catTop + 0.9 + Math.sin(this.bubbleT * 6) * 0.04, cat.z);
    }
  }

  /** uncollected stamp stalls, for the minimap */
  stampPoints(): Array<[number, number]> {
    return this.market.stalls.filter((s) => s.stamp >= 0 && !this.stamps.has(s.stamp)).map((s) => [s.x, s.z]);
  }
}
