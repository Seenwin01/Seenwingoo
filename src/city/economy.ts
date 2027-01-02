/**
 * Business game: the economy core. Pure data + maths (no three.js, no DOM), so the same rules can later run on the
 * server when everyone shares one city.
 *
 * Time: one game hour = one real minute, counted from a fixed epoch, so every player's clock agrees.
 * Each game hour every shop serves customers according to its plot's foot traffic, the hour of day, its price,
 * staff, stock, reputation, upgrades, nearby competitors, rain and the Sunday walking street.
 */

export const GAME_HOUR_MS = 60_000;
const EPOCH = Date.UTC(2027, 0, 1, 0, 0); // game day 0, 00:00
export const OFFLINE_CAP_H = 8; // a closed game still earns, for at most 8 game hours
export const START_GRANT = 20_000;

export const nowHour = (ms = Date.now()) => Math.floor((ms - EPOCH) / GAME_HOUR_MS);
export const hourFrac = (ms = Date.now()) => (((ms - EPOCH) % GAME_HOUR_MS) + GAME_HOUR_MS) % GAME_HOUR_MS / GAME_HOUR_MS;
export const clockText = (h: number, frac = 0) => {
  const d = Math.floor(h / 24) + 1, hh = ((h % 24) + 24) % 24, mm = Math.floor(frac * 60);
  return `วันที่ ${d} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------------------------------------------
// Business types
// ---------------------------------------------------------------------------------------------------------------
export type BizType = 'cafe' | 'noodle' | 'souvenir' | 'massage' | 'guesthouse';

export interface BizInfo {
  name: string; icon: string; blurb: string;
  /** average bill per customer */
  ticket: number;
  /** cost of the goods in one sale, as a share of the normal bill */
  cogs: number;
  /** customers one staff member can serve in an hour */
  perStaff: number;
  /** interested passers-by per hour on the best plot at the best hour */
  flow: number;
  /** fit-out cost to open */
  fitout: number;
  /** stock units at level 1 */
  stock: number;
  /** demand by hour of day (0..1) */
  curve: number[];
  rain: number; market: number;
  colours: [string, string];
}

/** build a 24-hour demand curve from peaks [hour, height, width] */
function curve(...peaks: Array<[number, number, number]>) {
  return Array.from({ length: 24 }, (_, h) => Math.min(1, peaks.reduce((a, [c, v, w]) => a + v * Math.exp(-((h - c) ** 2) / (2 * w * w)), 0)));
}

export const BIZ: Record<BizType, BizInfo> = {
  cafe: { name: 'ร้านกาแฟ', icon: '☕', blurb: 'ขายดีช่วงเช้าถึงบ่าย ฝนตกคนยิ่งแวะนั่ง', ticket: 75, cogs: 0.32, perStaff: 14, flow: 30, fitout: 9000, stock: 140,
    curve: curve([9, 1, 2.2], [14, 0.7, 2.5], [19, 0.25, 2]), rain: 1.15, market: 1.3, colours: ['#6b4226', '#f3e6cf'] },
  noodle: { name: 'ร้านก๋วยเตี๋ยว', icon: '🍜', blurb: 'คนแน่นมื้อเที่ยงกับมื้อเย็น ต้นทุนของสดสูง', ticket: 60, cogs: 0.42, perStaff: 16, flow: 38, fitout: 6000, stock: 160,
    curve: curve([12, 1, 1.4], [18.5, 0.9, 1.6], [8, 0.3, 1.2]), rain: 0.85, market: 1.6, colours: ['#b8322a', '#fbe9c8'] },
  souvenir: { name: 'ร้านของฝาก', icon: '🎁', blurb: 'บิลสูง ลูกค้านักท่องเที่ยวช่วงบ่ายถึงค่ำ', ticket: 160, cogs: 0.45, perStaff: 8, flow: 16, fitout: 7000, stock: 80,
    curve: curve([16, 0.8, 3], [20, 1, 1.6]), rain: 0.7, market: 1.8, colours: ['#5a3f8a', '#f6ecd2'] },
  massage: { name: 'ร้านนวด', icon: '💆', blurb: 'กำไรต่อคนดี ต้องมีหมอนวดพอ ขายดีตอนค่ำ', ticket: 280, cogs: 0.12, perStaff: 1.5, flow: 9, fitout: 11000, stock: 60,
    curve: curve([15, 0.5, 2.5], [20.5, 1, 1.8]), rain: 1.05, market: 1.25, colours: ['#2f6e5b', '#eef4e4'] },
  guesthouse: { name: 'เกสต์เฮาส์', icon: '🛏', blurb: 'ลงทุนสูง ห้องเต็มตอนเย็น รายได้มั่นคง', ticket: 520, cogs: 0.18, perStaff: 1.0, flow: 5, fitout: 24000, stock: 40,
    curve: curve([16, 0.9, 2.5], [21, 1, 1.5]), rain: 1.0, market: 1.2, colours: ['#2d5a8a', '#eef2f6'] },
};
export const BIZ_TYPES = Object.keys(BIZ) as BizType[];

export const HOURS = { day: [8, 17], all: [8, 22], late: [14, 24] } as const;
export type Hours = keyof typeof HOURS;
export const HOURS_LABEL: Record<Hours, string> = { day: '08–17 น.', all: '08–22 น.', late: '14–24 น.' };
export const PRICES = [0.8, 1, 1.25, 1.5];
export const PRICE_LABEL = ['ถูก', 'ปกติ', 'แพง', 'แพงมาก'];
export const WAGE = 70; // per staff per open hour
export const MAX_LEVEL = 3;
export const upgradeCost = (t: BizType, level: number) => Math.round(BIZ[t].fitout * (0.6 + level * 0.4));

// ---------------------------------------------------------------------------------------------------------------
// Plots and shops
// ---------------------------------------------------------------------------------------------------------------
export interface Plot { id: number; x: number; z: number; nx: number; nz: number; traffic: number; street: string }
export const plotRent = (p: Plot) => Math.round((300 + 2400 * p.traffic ** 1.3) / 50) * 50;
export const plotPrice = (p: Plot) => plotRent(p) * 45;

export interface Shop {
  id: number; plot: number; type: BizType; name: string;
  /** 'me' or a fictional local's name */
  owner: string;
  ownsPlot: boolean;
  level: number; price: number; staff: number; hours: Hours;
  stock: number; auto: boolean;
  rep: number;
  /** open hours' running totals for the current game day, and the last 7 days' profit */
  today: { rev: number; cost: number; cust: number; lost: number };
  days: number[];
  /** fractional customers carried between hours */
  carry: number;
  /** asking price when listed for sale (0 = not for sale) */
  ask: number;
  opened: number;
}

export interface Offer { shop: number; price: number; buyer: string; until: number }

export interface EconState {
  /** the district these plots belong to (saves before 2027-01-02 have none) */
  zone?: string;
  v: 1;
  hour: number;
  granted: boolean;
  nextId: number;
  shops: Shop[];
  offers: Offer[];
  /** fictional rivals' spare cash (for the leaderboard) */
  rivals: Record<string, number>;
  log: string[];
  /** lifetime profit (for the leaderboard) */
  earned: number;
}

/** the town's fictional business people: with the player, the 20 names on the rich list */
export const RIVALS = [
  'ป้าศรีนวล', 'ลุงคำแสง', 'พี่นิดหน่อย', 'เฮียเส็ง', 'แม่อุ๊ย บัวคำ', 'น้องมิ้นท์', 'คุณต้นกล้า', 'อาจารย์ทองดี', 'เจ๊หมวย', 'พ่อหลวงอินทร์',
  'คุณแพรวา', 'ลุงจันทร์แก้ว', 'พี่โอ๊ต', 'คุณยายบุญมา', 'เสี่ยวิชัย', 'น้องฟ้าใส', 'ป้าคำปุ่น', 'คุณภูผา', 'พี่แก้วตา',
];
export const RIVAL_SHOPS = 20;
const SHOP_NAMES: Record<BizType, string[]> = {
  cafe: ['กาแฟดอย', 'ม่อนกาแฟ', 'กาแฟลานนา', 'บ้านกาแฟ', 'กาแฟเมืองเก่า'],
  noodle: ['ก๋วยเตี๋ยวเรือ', 'เตี๋ยวต้มยำ', 'ข้าวซอยบ้านนา', 'ก๋วยเตี๋ยวไก่ตุ๋น', 'เส้นเล็กน้ำใส'],
  souvenir: ['ของฝากล้านนา', 'ผ้าทอบ้านเหนือ', 'ร่มสวย', 'ร้านเครื่องเงิน', 'ฝากจากเชียงใหม่'],
  massage: ['นวดเท้าสบาย', 'นวดไทยแผนโบราณ', 'บ้านนวด', 'นวดสมุนไพร'],
  guesthouse: ['บ้านพักท่าแพ', 'เรือนไม้เกสต์เฮาส์', 'ลานนาโฮม', 'บ้านสวนคูเมือง'],
};

export function shopName(t: BizType, seed: number) {
  const l = SHOP_NAMES[t] ?? SHOP_NAMES.cafe;
  // plot ids are negative west/north of the centre: a plain % would index l[-2] → "undefined" on the sign
  const n = Number.isFinite(seed) ? Math.abs(Math.round(seed)) : 0;
  return l[n % l.length];
}
/** deterministic 0..1 from a number (integer hash; evenly spread even for consecutive inputs) */
const rnd = (n: number) => {
  let t = (Math.round(n * 1000) + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function newShop(st: EconState, plot: Plot, type: BizType, owner: string, ownsPlot: boolean, name?: string): Shop {
  const id = st.nextId++;
  const s: Shop = {
    id, plot: plot.id, type, name: name || shopName(type, id * 3 + plot.id), owner, ownsPlot,
    level: 1, price: 1, staff: type === 'massage' || type === 'guesthouse' ? 3 : 2, hours: type === 'cafe' ? 'day' : type === 'noodle' ? 'all' : 'late',
    stock: BIZ[type].stock, auto: true, rep: 0.5, today: { rev: 0, cost: 0, cust: 0, lost: 0 }, days: [], carry: 0, ask: 0, opened: st.hour,
  };
  st.shops.push(s);
  return s;
}

/** fresh state: a handful of rival businesses already trading on good plots */
export function initState(plots: Plot[]): EconState {
  const st: EconState = { v: 1, hour: nowHour(), granted: false, nextId: 1, shops: [], offers: [], rivals: {}, log: [], earned: 0 };
  const byTraffic = plots.slice().sort((a, b) => b.traffic - a.traffic);
  // skip the very best plots so the player can still grab a prime spot
  const pool = byTraffic.filter((_, i) => i % 3 !== 0);
  topUpRivals(st, pool);
  return st;
}

/** every rival trades at least one shop, RIVAL_SHOPS rival shops in all (also tops up older saves) */
export function topUpRivals(st: EconState, plots: Plot[]) {
  RIVALS.forEach((r, i) => { if (st.rivals[r] === undefined) st.rivals[r] = 15_000 + Math.round(rnd(i + 5) * 40_000); });
  const used = new Set(st.shops.map((s) => s.plot));
  const free = plots.filter((p) => !used.has(p.id));
  let i = st.shops.filter((s) => s.owner !== 'me').length;
  let added = 0;
  while (st.shops.filter((s) => s.owner !== 'me').length < RIVAL_SHOPS && free.length) {
    const p = free.shift()!;
    const owner = RIVALS.find((r) => !st.shops.some((s) => s.owner === r)) ?? RIVALS[i % RIVALS.length];
    const t = BIZ_TYPES[i % BIZ_TYPES.length];
    const s = newShop(st, p, t, owner, rnd(i) < 0.5);
    s.rep = 0.45 + rnd(i + 9) * 0.35;
    s.level = 1 + (rnd(i + 3) < 0.3 ? 1 : 0);
    s.days = Array.from({ length: 3 }, (_, k) => Math.round(profitGuess(s, p) * (0.8 + rnd(i * 7 + k) * 0.4)));
    if (i % 3 === 0) s.ask = Math.round(valuation(s, p) * (1.1 + rnd(i + 1) * 0.2) / 100) * 100;
    i++; added++;
  }
  return added;
}

// ---------------------------------------------------------------------------------------------------------------
// The hourly simulation
// ---------------------------------------------------------------------------------------------------------------
export interface World { rain: number; market: boolean }
export interface HourResult { rev: number; cost: number; wages: number; cust: number; lost: number }

const isOpen = (s: Shop, hod: number) => { const [a, b] = HOURS[s.hours]; return hod >= a && hod < b; };
export const capacity = (s: Shop) => s.staff * BIZ[s.type].perStaff * (1 + 0.3 * (s.level - 1));
export const stockMax = (s: Shop) => BIZ[s.type].stock * s.level;
export const restockCost = (s: Shop, units: number) => Math.round(units * BIZ[s.type].ticket * BIZ[s.type].cogs);

function competition(st: EconState, s: Shop, plots: Map<number, Plot>) {
  const p = plots.get(s.plot)!;
  let n = 0;
  for (const o of st.shops) {
    if (o === s || o.type !== s.type) continue;
    const q = plots.get(o.plot);
    if (q && Math.hypot(q.x - p.x, q.z - p.z) < 45) n++;
  }
  return 1 / (1 + 0.45 * n);
}

/** expected demand this hour, before capacity and stock limits */
export function demand(st: EconState, s: Shop, p: Plot, hod: number, w: World, plots: Map<number, Plot>) {
  const info = BIZ[s.type];
  const price = PRICES[s.price] ?? 1;
  return info.flow * p.traffic * info.curve[hod] * (0.45 + s.rep) * price ** -1.6 *
    (1 + (info.rain - 1) * w.rain) * (w.market ? info.market : 1) * (1 + 0.2 * (s.level - 1)) * competition(st, s, plots);
}

function simShop(st: EconState, s: Shop, p: Plot, hod: number, w: World, plots: Map<number, Plot>, pay: (d: number) => boolean): HourResult {
  const r: HourResult = { rev: 0, cost: 0, wages: 0, cust: 0, lost: 0 };
  if (!isOpen(s, hod)) return r;
  const info = BIZ[s.type];
  const price = PRICES[s.price] ?? 1;
  const want = demand(st, s, p, hod, w, plots) + s.carry;
  const cap = capacity(s);
  const served = Math.min(Math.floor(want), Math.floor(cap), Math.floor(s.stock));
  s.carry = Math.min(1, want - Math.floor(want));
  r.cust = served;
  r.lost = Math.max(0, Math.floor(want) - served);
  r.rev = Math.round(served * info.ticket * price);
  s.stock -= served;
  r.wages = s.staff * WAGE;
  r.cost = r.wages;
  // reputation: fair prices, no queues left standing, shelves not empty
  const fair = 0.75 - (price - 1) * 0.5;
  const service = want > 0.5 ? served / Math.max(1, Math.floor(want)) : 1;
  const target = Math.max(0.05, Math.min(1, fair * 0.55 + service * 0.35 + (s.level - 1) * 0.08 + (s.stock > 0 ? 0.1 : -0.2)));
  s.rep += (target - s.rep) * 0.04;
  // restock automatically when a quarter is left (paid from the owner's money)
  if (s.auto && s.stock < stockMax(s) * 0.25) {
    const units = stockMax(s) - s.stock;
    const c = restockCost(s, units);
    if (pay(c)) { s.stock += units; r.cost += c; }
  }
  return r;
}

/** The player's money, as the simulation sees it. */
export interface Purse {
  /** optional spend (restocking): only if the balance covers it */
  pay(d: number): boolean;
  /** required costs (wages, rent) may take the balance below zero; negative = income */
  charge(d: number): void;
}

/**
 * Advance the simulation to `toHour`. Returns what the player's shops made, for the "while you were away" note.
 */
export function advance(st: EconState, plots: Map<number, Plot>, toHour: number, w: World, purse: Purse, offline = false) {
  const total = { rev: 0, cost: 0, cust: 0, hours: 0, skipped: 0 };
  let from = st.hour;
  if (offline && toHour - from > OFFLINE_CAP_H) { total.skipped = toHour - from - OFFLINE_CAP_H; from = toHour - OFFLINE_CAP_H; }
  for (let h = from + 1; h <= toHour; h++) {
    const hod = ((h % 24) + 24) % 24;
    const wh = offline ? { rain: 0, market: false } : w;
    for (const s of st.shops) {
      const p = plots.get(s.plot);
      if (!p) continue;
      const mine = s.owner === 'me';
      const r = simShop(st, s, p, hod, wh, plots, mine ? (d) => purse.pay(d) : () => true);
      if (mine) purse.charge(r.wages - r.rev); // restocking was paid inside simShop
      s.today.rev += r.rev; s.today.cost += r.cost; s.today.cust += r.cust; s.today.lost += r.lost;
      if (mine) { total.rev += r.rev; total.cost += r.cost; total.cust += r.cust; }
      if (!mine) st.rivals[s.owner] = (st.rivals[s.owner] ?? 0) + Math.round((r.rev - r.cost) * 0.5);
    }
    // midnight: close the day's books and pay the rent
    if (hod === 0) {
      for (const s of st.shops) {
        const p = plots.get(s.plot)!;
        const rent = s.ownsPlot ? 0 : plotRent(p);
        if (s.owner === 'me' && rent) { purse.charge(rent); total.cost += rent; }
        s.today.cost += rent;
        s.days.push(s.today.rev - s.today.cost);
        if (s.days.length > 7) s.days.shift();
        if (s.owner === 'me') st.earned += s.today.rev - s.today.cost;
        s.today = { rev: 0, cost: 0, cust: 0, lost: 0 };
      }
    }
    marketHour(st, plots, h);
    total.hours++;
  }
  st.hour = toHour;
  return total;
}

// ---------------------------------------------------------------------------------------------------------------
// Value, selling and buying
// ---------------------------------------------------------------------------------------------------------------
/** a rough daily profit from the model, for shops with no history yet */
export function profitGuess(s: Shop, p: Plot) {
  const info = BIZ[s.type];
  let rev = 0, cost = 0;
  const [a, b] = HOURS[s.hours];
  for (let h = a; h < b; h++) {
    const want = info.flow * p.traffic * info.curve[h] * (0.45 + s.rep) * (PRICES[s.price] ?? 1) ** -1.6 * (1 + 0.2 * (s.level - 1));
    const n = Math.min(want, capacity(s));
    rev += n * info.ticket * (PRICES[s.price] ?? 1);
    cost += n * info.ticket * info.cogs + s.staff * WAGE;
  }
  return Math.round(rev - cost - (s.ownsPlot ? 0 : plotRent(p)));
}

export function avgProfit(s: Shop, p: Plot) {
  if (!s.days.length) return profitGuess(s, p);
  const last = s.days.slice(-3);
  return Math.round(last.reduce((a, b) => a + b, 0) / last.length);
}

/** what the business is worth: fit-out and upgrades, the plot if owned, and about a week of profit */
export function valuation(s: Shop, p: Plot) {
  const info = BIZ[s.type];
  let up = 0;
  for (let l = 1; l < s.level; l++) up += upgradeCost(s.type, l);
  const assets = (info.fitout + up) * 0.7 + (s.ownsPlot ? plotPrice(p) : 0) + (s.stock / stockMax(s)) * restockCost(s, stockMax(s));
  // goodwill counts only real trading days: a shop opened an hour ago is worth its fit-out, not its hopes
  const proven = Math.min(1, s.days.length / 3);
  const goodwill = s.days.length ? Math.max(0, avgProfit(s, p)) * 6 * (0.6 + s.rep * 0.8) * proven : 0;
  return Math.round((assets + goodwill) / 100) * 100;
}
export const quickSale = (s: Shop, p: Plot) => Math.round(valuation(s, p) * 0.7 / 100) * 100;

/** each hour: rivals make offers on the player's listed shops; rivals list / unlist their own */
function marketHour(st: EconState, plots: Map<number, Plot>, h: number) {
  st.offers = st.offers.filter((o) => o.until > h && st.shops.some((s) => s.id === o.shop && s.ask > 0));
  for (const s of st.shops) {
    const p = plots.get(s.plot);
    if (!p || !s.ask) continue;
    const v = valuation(s, p);
    if (s.owner === 'me') {
      if (st.offers.some((o) => o.shop === s.id)) continue;
      const ratio = s.ask / Math.max(1, v);
      const chance = ratio <= 1 ? 0.35 : ratio <= 1.2 ? 0.15 : ratio <= 1.5 ? 0.04 : 0;
      if (rnd(h * 13 + s.id) < chance) {
        const buyer = RIVALS[Math.floor(rnd(h + s.id * 5) * RIVALS.length)];
        const price = Math.round(Math.min(s.ask, v * (0.92 + rnd(h * 3 + s.id) * 0.25)) / 100) * 100;
        st.offers.push({ shop: s.id, price, buyer, until: h + 6 });
        st.log.unshift(`${buyer} เสนอซื้อ ${s.name} ราคา ${price.toLocaleString('th-TH')}`);
      }
    }
  }
  // now and then a rival puts a shop up for sale, or takes one off
  if (rnd(h * 7.7) < 0.05) {
    const rivalShops = st.shops.filter((s) => s.owner !== 'me');
    const s = rivalShops[Math.floor(rnd(h * 1.3) * rivalShops.length)];
    const p = s && plots.get(s.plot);
    if (s && p) s.ask = s.ask ? 0 : Math.round(valuation(s, p) * (1.1 + rnd(h) * 0.25) / 100) * 100;
  }
  if (st.log.length > 12) st.log.length = 12;
}

export function netWorth(st: EconState, plots: Map<number, Plot>, owner: string, cash: number) {
  let v = cash;
  for (const s of st.shops) if (s.owner === owner) { const p = plots.get(s.plot); if (p) v += valuation(s, p); }
  return v;
}
