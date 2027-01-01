/**
 * A tiny event bus for the city's games and jobs: anything that happens (a delivery, a race won, a butterfly
 * caught…) is noted here, and the daily quests listen.
 */
export type CityEvent = 'deliver' | 'mice' | 'race' | 'race_win' | 'butterfly' | 'fish' | 'goal' | 'drum' | 'buy' | 'travel' | 'catch_fish' | 'drive' | 'guide' | 'photo' | 'lantern' | 'krathong' | 'vendor' | 'barista' | 'lostcat';
const subs = new Set<(k: CityEvent, n: number) => void>();
export const cityEvents = {
  note(k: CityEvent, n = 1) { for (const f of subs) f(k, n); },
  on(f: (k: CityEvent, n: number) => void) { subs.add(f); return () => subs.delete(f); },
};

/** things to collect in the 📖 book (fish species, butterfly colours, landmarks photographed, districts …) */
const csubs = new Set<(kind: string, id: string, v: number) => void>();
export const cityCollect = {
  add(kind: string, id: string, v = 0) { for (const f of csubs) f(kind, id, v); },
  on(f: (kind: string, id: string, v: number) => void) { csubs.add(f); return () => csubs.delete(f); },
};

/** game feel: a short slow-motion beat on a great moment (a catch, a win) */
export const cityFeel = {
  slow: 0,
  slowmo(secs = 0.45) { cityFeel.slow = Math.max(cityFeel.slow, secs); },
  /** scale factor for this frame's dt; call once per frame with the real dt */
  scale(realDt: number) { if (cityFeel.slow <= 0) return 1; cityFeel.slow -= realDt; return 0.35; },
  /** multipliers set by city happenings (e.g. the fish are biting) */
  fishBoost: 1,
};
