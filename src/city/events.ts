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
