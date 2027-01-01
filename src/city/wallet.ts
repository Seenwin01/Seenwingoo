/**
 * The city wallet: one coin balance shared by the walking-street stalls and the business game.
 * Saved in this browser only (city_coins) — separate from the main game's profile and progress.
 */
const KEY = 'city_coins';
const START = 200;
let mem: number | null = null;
const subs = new Set<(v: number) => void>();

function read(): number {
  if (mem !== null) return mem;
  try { const v = localStorage.getItem(KEY); mem = v === null ? START : Math.round(Number(JSON.parse(v)) || 0); } catch { mem = START; }
  return mem;
}

export const wallet = {
  get: read,
  set(v: number) {
    mem = Math.round(v);
    try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* private mode: memory only */ }
    for (const f of subs) f(mem);
  },
  add(d: number) { wallet.set(read() + d); },
  /** take `d` coins if the balance covers it */
  spend(d: number) { if (read() < d) return false; wallet.set(read() - d); return true; },
  on(f: (v: number) => void) { subs.add(f); return () => subs.delete(f); },
};

/** Thai number formatting for coins: 12,345 */
export const fmt = (n: number) => Math.round(n).toLocaleString('th-TH');
