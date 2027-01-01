/**
 * Business game panels: the HUD chip (money, clock), the plot/shop panel opened at a shop front or from the list,
 * and the "my businesses" overview with the shops for sale and the city's rich list.
 */
import type { Business } from './business';
import {
  avgProfit, BIZ, BIZ_TYPES, capacity, clockText, hourFrac, HOURS_LABEL, MAX_LEVEL, netWorth, newShop, nowHour, plotPrice, plotRent,
  PRICE_LABEL, PRICES, quickSale, restockCost, RIVALS, START_GRANT, stockMax, upgradeCost, valuation, WAGE,
  type BizType, type Hours, type Plot, type Shop,
} from './economy';
import { fmt, wallet } from './wallet';
import type { CitySound } from './audio';

const CSS = `
#bizHud { position: fixed; left: 10px; top: 66px; padding: 7px 11px; z-index: 5; font-size: 12px; cursor: pointer; display: flex; gap: 10px; align-items: center; }
#bizHud b { color: var(--gold); }
#bizHud #bizClock { font-variant-numeric: tabular-nums; }
#bizHud .neg { color: #ff8a7a; }
#bizHud .dot { width: 8px; height: 8px; border-radius: 50%; background: #e8c35a; display: none; }
#bizHud .dot.on { display: inline-block; animation: pulse 1s infinite alternate; }
@keyframes pulse { to { opacity: 0.3; } }
body.market #marketHud { top: 106px; }
#bizPanel { position: fixed; right: 12px; top: 64px; bottom: 12px; width: min(380px, 94vw); z-index: 9; padding: 12px 14px; display: none; overflow-y: auto; font-size: 13px; }
#bizPanel h3 { margin: 0 0 2px; font-size: 16px; color: var(--gold); padding-right: 24px; }
#bizPanel h4 { margin: 12px 0 4px; font-size: 13px; color: var(--gold); }
#bizPanel .sub { font-size: 11.5px; color: var(--muted); margin-bottom: 6px; }
#bizPanel .close { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: var(--muted); font-size: 20px; cursor: pointer; }
#bizPanel .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 0; }
#bizPanel .row + .row { border-top: 1px solid rgba(255,255,255,0.07); }
#bizPanel .seg { display: flex; gap: 4px; flex-wrap: wrap; }
#bizPanel .seg .btn { padding: 4px 8px; font-size: 11.5px; }
#bizPanel .btn.sel { background: var(--gold); color: #3a1f0c; }
#bizPanel .btn[disabled] { opacity: 0.4; cursor: default; }
#bizPanel .types { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
#bizPanel .type { border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; padding: 7px; cursor: pointer; font-size: 11.5px; line-height: 1.35; }
#bizPanel .type.sel { border-color: var(--gold); background: rgba(232,195,90,0.12); }
#bizPanel .type b { font-size: 13px; }
#bizPanel .bars { display: flex; gap: 3px; align-items: flex-end; height: 44px; margin-top: 4px; }
#bizPanel .bars div { flex: 1; background: #5fae6e; border-radius: 2px 2px 0 0; min-height: 2px; }
#bizPanel .bars div.neg { background: #c8544a; }
#bizPanel .meter { height: 7px; border-radius: 4px; background: rgba(255,255,255,0.1); overflow: hidden; flex: 1; }
#bizPanel .meter i { display: block; height: 100%; background: #e8c35a; }
#bizPanel .wide { width: 100%; margin-top: 6px; }
#bizPanel .pos { color: #7fd48c; } #bizPanel .negv { color: #ff8a7a; }
#bizPanel .item { cursor: pointer; }
#bizPanel .item:hover { background: rgba(255,255,255,0.05); }
#bizPanel input[type=number] { width: 110px; background: rgba(0,0,0,0.3); color: inherit; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; padding: 4px 6px; }
#bizToast { position: fixed; left: 50%; top: 30%; transform: translateX(-50%); z-index: 10; padding: 10px 16px; font-size: 14px; text-align: center;
  opacity: 0; transition: opacity 0.3s; pointer-events: none; max-width: 90vw; }
#bizToast.on { opacity: 1; }
@media (max-width: 760px), (max-height: 500px) {
  #bizHud { top: 52px; font-size: 11px; padding: 5px 9px; }
  body.market #marketHud { top: 86px; }
  #bizPanel { left: 6px; right: 6px; top: auto; bottom: 6px; width: auto; max-height: 64vh; }
}
`;

const stars = (v: number) => '★★★★★'.slice(0, Math.max(1, Math.round(v * 5))) + '☆☆☆☆☆'.slice(0, 5 - Math.max(1, Math.round(v * 5)));
const money = (n: number) => `${n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;

type View = { kind: 'list' } | { kind: 'plot'; plot: number } | { kind: 'shop'; shop: number };

export class BusinessUI {
  private hud: HTMLDivElement;
  private panel: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastT = 0;
  view: View | null = null;
  private pick: BizType = 'noodle';
  private buyPlot = false;
  private lastClock = '';

  constructor(private biz: Business, private sound: CitySound) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.hud = document.createElement('div'); this.hud.id = 'bizHud'; this.hud.className = 'panel';
    this.panel = document.createElement('div'); this.panel.id = 'bizPanel'; this.panel.className = 'panel';
    this.toastEl = document.createElement('div'); this.toastEl.id = 'bizToast'; this.toastEl.className = 'panel';
    document.body.append(this.hud, this.panel, this.toastEl);
    for (const el of [this.hud, this.panel]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    for (const el of [this.hud, this.panel]) el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    this.hud.addEventListener('click', () => (this.view?.kind === 'list' ? this.close() : this.openList()));
    wallet.on(() => { this.renderHud(); });
    biz.onChange = () => { this.renderHud(); if (this.view) this.render(); };
    this.renderHud();
    if (biz.away) {
      const a = biz.away, net = a.rev - a.cost;
      setTimeout(() => this.toast(`ระหว่างที่คุณไม่อยู่ ${a.hours} ชม.เกม${a.skipped ? ' (เก็บได้สูงสุด 8 ชม.)' : ''}<br>ร้านของคุณได้ลูกค้า ${fmt(a.cust)} คน · ${net >= 0 ? 'กำไร' : 'ขาดทุน'} <b>${money(net)}</b> 🪙`, 6), 1500);
    }
  }

  get isOpen() { return !!this.view; }

  toast(html: string, secs = 3) { this.toastEl.innerHTML = html; this.toastEl.classList.add('on'); this.toastT = secs; }

  update(dt: number) {
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.toastEl.classList.remove('on');
    const c = clockText(nowHour(), hourFrac());
    if (c !== this.lastClock) { this.lastClock = c; const el = this.hud.querySelector('#bizClock'); if (el) el.textContent = c; else this.renderHud(); }
  }

  private renderHud() {
    const cash = wallet.get();
    const n = this.biz.mine().length;
    const offers = this.biz.st.offers.length;
    this.hud.innerHTML = `<span>🏪 <b>${n ? `ธุรกิจ ${n} ร้าน` : 'เริ่มธุรกิจ'}</b></span><span class="${cash < 0 ? 'neg' : ''}">🪙 ${money(cash)}</span><span>🕑 <span id="bizClock">${this.lastClock || clockText(nowHour(), hourFrac())}</span></span><span class="dot ${offers ? 'on' : ''}" title="มีข้อเสนอซื้อ"></span>`;
  }

  openList() { this.view = { kind: 'list' }; this.render(); this.panel.style.display = 'block'; }
  openPlot(p: Plot) {
    const s = this.biz.shopAt(p.id);
    this.view = s ? { kind: 'shop', shop: s.id } : { kind: 'plot', plot: p.id };
    this.render(); this.panel.style.display = 'block';
  }
  close() { this.view = null; this.panel.style.display = 'none'; }

  /** one line for the on-screen prompt at a shop front */
  promptFor(p: Plot) {
    const s = this.biz.shopAt(p.id);
    if (!s) return `<b>ห้องว่าง ให้เช่า</b> · ${fmt(plotRent(p))} 🪙/วัน<br>คนเดินผ่าน ${stars(p.traffic)}`;
    if (s.owner === 'me') return `<b>${BIZ[s.type].icon} ${s.name}</b> · ร้านของคุณ<br>${this.biz.isOpen(s) ? 'เปิดอยู่' : 'ปิดอยู่'} · วันนี้ ${money(s.today.rev - s.today.cost)} 🪙`;
    return `<b>${BIZ[s.type].icon} ${s.name}</b> · ของ${s.owner}${s.ask ? `<br>🔴 ประกาศขาย ${fmt(s.ask)} 🪙` : ''}`;
  }

  private render(): void {
    const v = this.view;
    if (!v) return;
    let html = '<button class="close" type="button" aria-label="ปิด">×</button>';
    if (v.kind === 'list') html += this.listHtml();
    else if (v.kind === 'plot') {
      if (this.biz.shopAt(v.plot)) { this.view = { kind: 'shop', shop: this.biz.shopAt(v.plot)!.id }; return this.render(); }
      html += this.plotHtml(this.biz.plotMap.get(v.plot)!);
    } else {
      const s = this.biz.st.shops.find((q) => q.id === v.shop);
      if (!s) { this.view = { kind: 'list' }; return this.render(); }
      html += s.owner === 'me' ? this.mineHtml(s) : this.rivalHtml(s);
    }
    const top = this.panel.scrollTop;
    this.panel.innerHTML = html;
    this.panel.scrollTop = top;
    this.panel.querySelector('.close')!.addEventListener('click', () => this.close());
    this.panel.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => el.addEventListener('click', () => this.act(el.dataset.a!, el.dataset.v ?? '')));
  }

  // --------------------------------------------------------------------------------------------------------------
  private grantHtml() {
    return this.biz.st.granted ? '' : `<button class="btn gold wide" data-a="grant" type="button">🏦 รับทุนตั้งต้น ${fmt(START_GRANT)} 🪙 (ครั้งเดียว)</button>`;
  }

  private listHtml() {
    const st = this.biz.st, cash = wallet.get();
    const mine = this.biz.mine();
    const worth = netWorth(st, this.biz.plotMap, 'me', cash);
    const rows = mine.map((s) => {
      const p = this.biz.plotOf(s);
      return `<div class="row item" data-a="shop" data-v="${s.id}"><span>${BIZ[s.type].icon} ${s.name}<br><small class="sub">${this.biz.isOpen(s) ? 'เปิด' : 'ปิด'} · ${stars(s.rep)}</small></span><span style="text-align:right">วันนี้ <b class="${s.today.rev - s.today.cost >= 0 ? 'pos' : 'negv'}">${money(s.today.rev - s.today.cost)}</b><br><small class="sub">มูลค่า ${fmt(valuation(s, p))}</small></span></div>`;
    }).join('');
    const offers = st.offers.map((o) => {
      const s = st.shops.find((q) => q.id === o.shop);
      return s ? `<div class="row"><span>${o.buyer} ขอซื้อ <b>${s.name}</b><br><small class="sub">${fmt(o.price)} 🪙 · หมดเวลาใน ${o.until - nowHour()} ชม.</small></span><span><button class="btn gold" data-a="accept" data-v="${o.shop}" type="button">ขาย</button> <button class="btn" data-a="decline" data-v="${o.shop}" type="button">ไม่</button></span></div>` : '';
    }).join('');
    const sale = st.shops.filter((s) => s.owner !== 'me' && s.ask).map((s) => {
      const p = this.biz.plotOf(s);
      return `<div class="row item" data-a="shop" data-v="${s.id}"><span>${BIZ[s.type].icon} ${s.name}<br><small class="sub">ของ${s.owner} · กำไร ~${fmt(avgProfit(s, p))}/วัน</small></span><b>${fmt(s.ask)} 🪙</b></div>`;
    }).join('');
    const empty = this.biz.plots.filter((p) => !this.biz.shopAt(p.id)).sort((a, b) => b.traffic - a.traffic).slice(0, 5).map((p) =>
      `<div class="row item" data-a="plot" data-v="${p.id}"><span>ห้องว่าง${p.street ? ` ถ.${p.street.replace(/^ถนน/, '')}` : ''}<br><small class="sub">คนเดินผ่าน ${stars(p.traffic)}</small></span><span>${fmt(plotRent(p))}/วัน</span></div>`).join('');
    const board = [{ who: 'คุณ', v: worth, me: true }, ...RIVALS.map((r) => ({ who: r, v: netWorth(st, this.biz.plotMap, r, st.rivals[r] ?? 0), me: false }))]
      .sort((a, b) => b.v - a.v).map((e, i) => `<div class="row"><span>${i + 1}. ${e.me ? '<b>คุณ</b>' : e.who}</span><span>${fmt(e.v)}</span></div>`).join('');
    return `<h3>🏪 ธุรกิจของฉัน</h3>
      <div class="sub">${clockText(nowHour(), hourFrac())} · 1 นาทีจริง = 1 ชั่วโมงในเกม · ปิดเกมแล้วร้านยังขายต่อได้สูงสุด 8 ชม.</div>
      <div class="row"><span>เงินสด</span><b class="${cash < 0 ? 'negv' : ''}">${money(cash)} 🪙</b></div>
      <div class="row"><span>ทรัพย์สินรวม</span><b>${fmt(worth)} 🪙</b></div>
      <div class="row"><span>กำไรสะสม</span><span>${money(st.earned)} 🪙</span></div>
      ${this.grantHtml()}
      ${cash < 0 ? '<div class="sub negv">เงินติดลบ: ซื้อหรือเปิดร้านเพิ่มไม่ได้จนกว่าจะมีกำไร (หรือขายร้านบางร้าน)</div>' : ''}
      ${offers ? `<h4>📩 ข้อเสนอซื้อร้านของคุณ</h4>${offers}` : ''}
      <h4>ร้านของฉัน</h4>${rows || '<div class="sub">ยังไม่มีร้าน · เดินไปที่ป้าย "ว่าง ให้เช่า" หน้าตึกแถว แล้วกด E หรือเลือกห้องด้านล่าง</div>'}
      <h4>ห้องว่างทำเลดี</h4>${empty || '<div class="sub">ห้องเต็มหมดแล้ว</div>'}
      <h4>กิจการประกาศขาย</h4>${sale || '<div class="sub">ตอนนี้ยังไม่มีใครประกาศขาย</div>'}
      <h4>🏆 เศรษฐีท่าแพ (ทรัพย์สินรวม)</h4>${board}
      ${st.log.length ? `<h4>ความเคลื่อนไหว</h4>${st.log.slice(0, 5).map((l) => `<div class="sub">• ${l}</div>`).join('')}` : ''}`;
  }

  private plotHtml(p: Plot) {
    const info = BIZ[this.pick];
    const rent = plotRent(p), price = plotPrice(p);
    const cost = info.fitout + (this.buyPlot ? price : rent * 2);
    const cash = wallet.get();
    const types = BIZ_TYPES.map((t) => `<div class="type ${t === this.pick ? 'sel' : ''}" data-a="pick" data-v="${t}"><b>${BIZ[t].icon} ${BIZ[t].name}</b><br>ตกแต่ง ${fmt(BIZ[t].fitout)}<br><span class="sub">${BIZ[t].blurb}</span></div>`).join('');
    return `<h3>ห้องว่าง ให้เช่า / ขาย</h3>
      <div class="sub">${p.street || 'ตึกแถว'} · คนเดินผ่าน ${stars(p.traffic)} (${Math.round(p.traffic * 100)}%)</div>
      <div class="row"><span>ค่าเช่า</span><b>${fmt(rent)} 🪙/วันเกม</b></div>
      <div class="row"><span>ซื้อขาด (ไม่ต้องจ่ายค่าเช่า)</span><b>${fmt(price)} 🪙</b></div>
      ${this.grantHtml()}
      <h4>เลือกประเภทร้าน</h4><div class="types">${types}</div>
      <h4>วิธีได้ห้อง</h4>
      <div class="seg"><button class="btn ${!this.buyPlot ? 'sel' : ''}" data-a="mode" data-v="rent" type="button">เช่า (มัดจำ 2 วัน ${fmt(rent * 2)})</button><button class="btn ${this.buyPlot ? 'sel' : ''}" data-a="mode" data-v="buy" type="button">ซื้อขาด ${fmt(price)}</button></div>
      <div class="row" style="margin-top:6px"><span>ใช้เงินทั้งหมด</span><b>${fmt(cost)} 🪙</b></div>
      <div class="sub">มีอยู่ ${money(cash)} 🪙 · กำไรโดยประมาณ ~${fmt(this.guess(p))} 🪙/วัน</div>
      <button class="btn gold wide" data-a="open" type="button" ${cash < cost ? 'disabled' : ''}>เปิด${info.name}</button>`;
  }

  private guess(p: Plot) {
    const tmp = { ...newShopPreview(this.pick, p.id), ownsPlot: this.buyPlot } as Shop;
    return avgProfit(tmp, p);
  }

  private mineHtml(s: Shop) {
    const p = this.biz.plotOf(s), info = BIZ[s.type];
    const net = s.today.rev - s.today.cost;
    const mx = Math.max(1, ...s.days.map(Math.abs));
    const bars = s.days.length ? `<div class="bars">${s.days.map((d) => `<div class="${d < 0 ? 'neg' : ''}" style="height:${Math.max(4, (Math.abs(d) / mx) * 100)}%" title="${money(d)}"></div>`).join('')}</div>` : '<div class="sub">ยังไม่ครบวัน (ปิดบัญชีตอนเที่ยงคืนเกม)</div>';
    const sm = stockMax(s), need = sm - s.stock;
    const val = valuation(s, p);
    const offer = this.biz.st.offers.find((o) => o.shop === s.id);
    const seg = (a: string, opts: Array<[string, string]>, cur: string) => `<div class="seg">${opts.map(([v, l]) => `<button class="btn ${v === cur ? 'sel' : ''}" data-a="${a}" data-v="${v}" type="button">${l}</button>`).join('')}</div>`;
    return `<h3>${info.icon} ${s.name}</h3>
      <div class="sub">${info.name} · ระดับ ${s.level}/${MAX_LEVEL} · ${s.ownsPlot ? 'เป็นเจ้าของห้อง' : `เช่า ${fmt(plotRent(p))}/วัน`} · ${this.biz.isOpen(s) ? '🟢 เปิดอยู่' : '⚫ ปิดอยู่'}</div>
      <div class="row"><span>ชื่อเสียง</span><span>${stars(s.rep)}</span></div>
      <div class="row"><span>วันนี้: ลูกค้า ${fmt(s.today.cust)} คน${s.today.lost ? ` · รอไม่ไหว ${fmt(s.today.lost)}` : ''}</span><b class="${net >= 0 ? 'pos' : 'negv'}">${money(net)}</b></div>
      <div class="row"><span>รายได้ ${fmt(s.today.rev)} · ค่าใช้จ่าย ${fmt(s.today.cost)}</span><span></span></div>
      <h4>กำไร 7 วันล่าสุด</h4>${bars}
      <h4>ราคา (บิลเฉลี่ย ${fmt(info.ticket * (PRICES[s.price] ?? 1))})</h4>${seg('price', PRICE_LABEL.map((l, i) => [String(i), l]), String(s.price))}
      <div class="sub">ถูกลงคนเข้ามากขึ้นและชื่อเสียงดีขึ้น · แพงขึ้นได้ต่อบิลมากแต่คนน้อยลง</div>
      <h4>พนักงาน ${s.staff} คน (รับได้ ~${Math.round(capacity(s))} คน/ชม. · ค่าจ้าง ${WAGE}/คน/ชม.)</h4>
      <div class="seg"><button class="btn" data-a="staff" data-v="-1" type="button" ${s.staff <= 1 ? 'disabled' : ''}>− ลด</button><button class="btn" data-a="staff" data-v="1" type="button" ${s.staff >= 8 ? 'disabled' : ''}>+ จ้างเพิ่ม</button></div>
      <h4>เวลาเปิด</h4>${seg('hours', (Object.keys(HOURS_LABEL) as Hours[]).map((h) => [h, HOURS_LABEL[h]]), s.hours)}
      <h4>ของในร้าน ${Math.floor(s.stock)}/${sm}</h4>
      <div class="row"><div class="meter"><i style="width:${(s.stock / sm) * 100}%"></i></div></div>
      <div class="seg"><button class="btn" data-a="restock" type="button" ${need < 1 ? 'disabled' : ''}>สั่งของเต็ม ${fmt(restockCost(s, need))}</button><button class="btn ${s.auto ? 'sel' : ''}" data-a="auto" type="button">สั่งอัตโนมัติ ${s.auto ? 'เปิด' : 'ปิด'}</button></div>
      <h4>ขยายกิจการ</h4>
      ${s.level < MAX_LEVEL ? `<button class="btn wide" data-a="upgrade" type="button">⬆ อัปเกรดเป็นระดับ ${s.level + 1} · ${fmt(upgradeCost(s.type, s.level))} 🪙<br><small>รับลูกค้าได้มากขึ้น ของเก็บได้มากขึ้น คนอยากเข้ามากขึ้น</small></button>` : '<div class="sub">อัปเกรดสูงสุดแล้ว</div>'}
      ${!s.ownsPlot ? `<button class="btn wide" data-a="buyplot" type="button">🏠 ซื้อห้องขาด ${fmt(plotPrice(p))} 🪙 (เลิกจ่ายค่าเช่า)</button>` : ''}
      <h4>ขายกิจการ (มูลค่าประเมิน ${fmt(val)} 🪙)</h4>
      ${offer ? `<div class="row"><span>${offer.buyer} เสนอ <b>${fmt(offer.price)}</b></span><span><button class="btn gold" data-a="accept" data-v="${s.id}" type="button">ขาย</button> <button class="btn" data-a="decline" data-v="${s.id}" type="button">ไม่</button></span></div>` : ''}
      ${s.ask
        ? `<div class="row"><span>ประกาศขายอยู่ ${fmt(s.ask)} 🪙 · รอคนเสนอซื้อ</span><button class="btn" data-a="unlist" type="button">ยกเลิก</button></div>`
        : `<div class="row"><span>ตั้งราคาขาย</span><span><input type="number" id="askIn" min="100" step="100" value="${Math.round(val * 1.1 / 100) * 100}"> <button class="btn" data-a="list" type="button">ประกาศขาย</button></span></div>
           <div class="sub">ตั้งใกล้มูลค่าประเมินจะมีคนมาเสนอเร็ว ตั้งสูงเกินไปอาจไม่มีใครซื้อ</div>`}
      <button class="btn wide" data-a="quick" type="button">ขายให้เมืองทันที ${fmt(quickSale(s, p))} 🪙 (70%)</button>`;
  }

  private rivalHtml(s: Shop) {
    const p = this.biz.plotOf(s), info = BIZ[s.type];
    const val = valuation(s, p), cash = wallet.get();
    const bid = Math.round(val * 1.35 / 100) * 100;
    return `<h3>${info.icon} ${s.name}</h3>
      <div class="sub">${info.name} ของ${s.owner} · ระดับ ${s.level} · ${s.ownsPlot ? 'เจ้าของห้อง' : 'เช่าห้อง'} · ${this.biz.isOpen(s) ? '🟢 เปิดอยู่' : '⚫ ปิดอยู่'}</div>
      <div class="row"><span>ชื่อเสียง</span><span>${stars(s.rep)}</span></div>
      <div class="row"><span>กำไรเฉลี่ย</span><b>~${fmt(avgProfit(s, p))} 🪙/วัน</b></div>
      <div class="row"><span>คนเดินผ่าน</span><span>${stars(p.traffic)}</span></div>
      <div class="row"><span>มูลค่าประเมิน</span><span>${fmt(val)} 🪙</span></div>
      ${s.ask
        ? `<button class="btn gold wide" data-a="buy" data-v="${s.ask}" type="button" ${cash < s.ask ? 'disabled' : ''}>ซื้อกิจการนี้ ${fmt(s.ask)} 🪙</button>`
        : `<div class="sub" style="margin-top:6px">เจ้าของยังไม่ได้ประกาศขาย แต่ลองเสนอราคาสูงได้ (รับหรือไม่รับแล้วแต่เจ้าของ)</div>
           <button class="btn wide" data-a="bid" data-v="${bid}" type="button" ${cash < bid ? 'disabled' : ''}>เสนอซื้อ ${fmt(bid)} 🪙</button>`}
      <div class="sub">ซื้อแล้วได้ทั้งร้าน พนักงาน ของในร้าน และชื่อเสียงเดิม · มีอยู่ ${money(cash)} 🪙</div>`;
  }

  // --------------------------------------------------------------------------------------------------------------
  private act(a: string, v: string) {
    const st = this.biz.st;
    const view = this.view;
    const s = view?.kind === 'shop' ? st.shops.find((q) => q.id === view.shop) : undefined;
    const p = s ? this.biz.plotOf(s) : view?.kind === 'plot' ? this.biz.plotMap.get(view.plot) : undefined;
    switch (a) {
      case 'grant':
        if (!st.granted) { st.granted = true; wallet.add(START_GRANT); this.sound.fanfare(); this.toast(`ธนาคารเมืองให้ทุนตั้งต้น <b>${fmt(START_GRANT)}</b> 🪙<br>ไปหาห้องว่างทำเลดีแล้วเปิดร้านเลย!`, 4); }
        break;
      case 'shop': this.view = { kind: 'shop', shop: Number(v) }; this.panel.scrollTop = 0; break;
      case 'plot': this.view = { kind: 'plot', plot: Number(v) }; this.panel.scrollTop = 0; break;
      case 'pick': this.pick = v as BizType; break;
      case 'mode': this.buyPlot = v === 'buy'; break;
      case 'open': {
        if (!p || this.biz.shopAt(p.id)) break;
        const info = BIZ[this.pick];
        const cost = info.fitout + (this.buyPlot ? plotPrice(p) : plotRent(p) * 2);
        if (!wallet.spend(cost)) { this.toast('เงินไม่พอ'); break; }
        const n = newShop(st, p, this.pick, 'me', this.buyPlot);
        st.log.unshift(`คุณเปิด ${n.name} (${info.name})`);
        this.sound.fanfare();
        this.toast(`🎉 เปิด <b>${n.name}</b> แล้ว!<br>คนเดินผ่านจะเริ่มแวะเข้าร้าน ดูยอดขายได้ที่ปุ่ม 🏪 ด้านซ้ายบน`, 4.5);
        this.view = { kind: 'shop', shop: n.id };
        break;
      }
      case 'price': if (s) s.price = Number(v); break;
      case 'staff': if (s) s.staff = Math.max(1, Math.min(8, s.staff + Number(v))); break;
      case 'hours': if (s) s.hours = v as Hours; break;
      case 'auto': if (s) s.auto = !s.auto; break;
      case 'restock': if (s) { const units = stockMax(s) - Math.floor(s.stock); if (wallet.spend(restockCost(s, units))) { s.stock += units; this.sound.coin(); } else this.toast('เงินไม่พอสั่งของ'); } break;
      case 'upgrade': if (s && s.level < MAX_LEVEL) { if (wallet.spend(upgradeCost(s.type, s.level))) { s.level++; this.sound.fanfare(); this.toast(`⬆ ${s.name} เป็นระดับ ${s.level} แล้ว`); } else this.toast('เงินไม่พออัปเกรด'); } break;
      case 'buyplot': if (s && p && !s.ownsPlot) { if (wallet.spend(plotPrice(p))) { s.ownsPlot = true; this.sound.coin(); this.toast('ซื้อห้องขาดแล้ว ไม่ต้องจ่ายค่าเช่าอีก'); } else this.toast('เงินไม่พอ'); } break;
      case 'list': if (s) { const el = this.panel.querySelector<HTMLInputElement>('#askIn'); const ask = Math.max(100, Math.round(Number(el?.value || 0) / 100) * 100); s.ask = ask; this.toast(`ประกาศขาย ${s.name} ราคา ${fmt(ask)} 🪙`); } break;
      case 'unlist': if (s) { s.ask = 0; st.offers = st.offers.filter((o) => o.shop !== s.id); } break;
      case 'accept': {
        const o = st.offers.find((q) => q.shop === Number(v));
        const shop = o && st.shops.find((q) => q.id === o.shop);
        if (o && shop) this.sellTo(shop, o.buyer, o.price);
        break;
      }
      case 'decline': st.offers = st.offers.filter((o) => o.shop !== Number(v)); break;
      case 'quick': if (s && p) this.sellTo(s, 'เทศบาลเมือง', quickSale(s, p)); break;
      case 'buy': case 'bid': {
        if (!s || !p || s.owner === 'me') break;
        const price = Number(v);
        if (a === 'bid') {
          // a high offer is usually taken; the owner may still say no (decided from the shop and the hour)
          const yes = Math.sin(s.id * 91.7 + nowHour() * 13.1) > -0.2;
          if (!yes) { this.toast(`${s.owner} ขอบคุณ แต่ยังไม่อยากขายตอนนี้`); s.ask = Math.round(price * 1.15 / 100) * 100; break; }
        }
        if (!wallet.spend(price)) { this.toast('เงินไม่พอ'); break; }
        st.rivals[s.owner] = (st.rivals[s.owner] ?? 0) + price;
        st.log.unshift(`คุณซื้อ ${s.name} จาก${s.owner} ${fmt(price)}`);
        s.owner = 'me'; s.ask = 0; s.days = []; s.today = { rev: 0, cost: 0, cust: 0, lost: 0 };
        this.sound.fanfare();
        this.toast(`🤝 ซื้อ <b>${s.name}</b> แล้ว! ตอนนี้เป็นร้านของคุณ`, 4);
        break;
      }
    }
    this.biz.changed();
    this.renderHud();
    this.render();
  }

  private sellTo(s: Shop, buyer: string, price: number) {
    const st = this.biz.st;
    wallet.add(price);
    st.offers = st.offers.filter((o) => o.shop !== s.id);
    st.log.unshift(`คุณขาย ${s.name} ให้${buyer} ${fmt(price)}`);
    if (RIVALS.includes(buyer)) { s.owner = buyer; s.ask = 0; st.rivals[buyer] = Math.max(0, (st.rivals[buyer] ?? 0) - price); }
    else st.shops = st.shops.filter((q) => q !== s); // the town clears the bay: it goes back up for rent
    this.sound.coin();
    this.toast(`💰 ขาย <b>${s.name}</b> ได้ ${fmt(price)} 🪙`, 4);
    this.view = { kind: 'list' };
  }
}

/** a throwaway shop for the "expected profit" line on the open-a-shop panel */
function newShopPreview(type: BizType, plot: number): Shop {
  return { id: 0, plot, type, name: '', owner: 'me', ownsPlot: false, level: 1, price: 1, staff: type === 'massage' || type === 'guesthouse' ? 3 : 2,
    hours: type === 'cafe' ? 'day' : type === 'noodle' ? 'all' : 'late', stock: BIZ[type].stock, auto: true, rep: 0.6, today: { rev: 0, cost: 0, cust: 0, lost: 0 }, days: [], carry: 0, ask: 0, opened: 0 };
}
