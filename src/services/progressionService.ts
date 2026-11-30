import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ACHIEVEMENTS,
  computeLevelProgress,
  DAILY_QUESTS,
  SEASON_01_TIERS,
  SKIN_CATALOG,
} from '../data/progressionCatalog.ts';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type { BoardTheme, ExtendedGameMode, PieceSkinId } from '../types/boardGame.ts';
import type { AnyGameId } from '../types/miniGame.ts';
import type {
  AchievementDef,
  LeaderboardEntry,
  MatchRecord,
  MatchRewardSummary,
  PlayerProfile,
} from '../types/progression.ts';

const PROFILE_STORAGE_KEY = 'royal_kingdom_profile_v1';
const MATCHES_STORAGE_KEY = 'royal_kingdom_matches_v1';

export const DEFAULT_UNLOCKED_SKINS = [
  'board:walnut',
  'board:marble',
  'board:emerald',
  'piece:classic_staunton',
];

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 24);
  return cleaned || 'อัศวินนิรนาม';
}

export function createDefaultProfile(uid = 'guest', displayName = 'อัศวินผู้มาเยือน'): PlayerProfile {
  const today = getTodayDateStr();
  const now = Date.now();
  return {
    uid,
    displayName: sanitizeDisplayName(displayName),
    equippedTitle: 'นักรบแห่งอาณาจักร',
    rating: 850,
    xp: 0,
    level: 1,
    coins: 250,
    seasonXp: 0,
    seasonPassOwned: false,
    wins: 0,
    losses: 0,
    draws: 0,
    gamesPlayed: 0,
    winStreak: 0,
    puzzlesSolved: 0,
    equippedBoardTheme: 'walnut',
    equippedPieceSkin: 'classic_staunton',
    unlockedSkins: [...DEFAULT_UNLOCKED_SKINS],
    unlockedAchievements: [],
    claimedQuests: [],
    dailyDate: today,
    dailyGames: 0,
    dailyWins: 0,
    dailyPuzzles: 0,
    dailyAiGames: 0,
    dailyOnlineGames: 0,
    firstWinDate: '',
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export function normalizeDailyCounters(profile: PlayerProfile): PlayerProfile {
  const today = getTodayDateStr();
  if (profile.dailyDate === today) return profile;
  return {
    ...profile,
    dailyDate: today,
    dailyGames: 0,
    dailyWins: 0,
    dailyPuzzles: 0,
    dailyAiGames: 0,
    dailyOnlineGames: 0,
    claimedQuests: [],
  };
}

export function loadLocalProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const base = createDefaultProfile(parsed.uid || 'guest', parsed.displayName || 'อัศวินผู้มาเยือน');
    const merged: PlayerProfile = {
      ...base,
      ...parsed,
      unlockedSkins: Array.from(
        new Set([...DEFAULT_UNLOCKED_SKINS, ...(parsed.unlockedSkins ?? [])])
      ),
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements)
        ? parsed.unlockedAchievements
        : [],
      claimedQuests: Array.isArray(parsed.claimedQuests) ? parsed.claimedQuests : [],
    };
    const { level } = computeLevelProgress(merged.xp);
    merged.level = level;
    return normalizeDailyCounters(merged);
  } catch {
    return createDefaultProfile();
  }
}

export function saveLocalProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalMatches(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(MATCHES_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as MatchRecord[]).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveLocalMatch(record: MatchRecord): void {
  try {
    const existing = loadLocalMatches();
    const next = [record, ...existing].slice(0, 20);
    localStorage.setItem(MATCHES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function toFirestoreProfilePayload(profile: PlayerProfile, isCreate: boolean) {
  return {
    uid: profile.uid,
    displayName: sanitizeDisplayName(profile.displayName),
    equippedTitle: profile.equippedTitle.slice(0, 40),
    rating: Math.max(100, Math.min(4000, Math.round(profile.rating))),
    xp: Math.max(0, Math.round(profile.xp)),
    level: Math.max(1, Math.min(500, Math.round(profile.level))),
    coins: Math.max(0, Math.round(profile.coins)),
    seasonXp: Math.max(0, Math.round(profile.seasonXp)),
    seasonPassOwned: Boolean(profile.seasonPassOwned),
    wins: Math.max(0, Math.round(profile.wins)),
    losses: Math.max(0, Math.round(profile.losses)),
    draws: Math.max(0, Math.round(profile.draws)),
    gamesPlayed: Math.max(0, Math.round(profile.gamesPlayed)),
    winStreak: Math.max(0, Math.round(profile.winStreak)),
    puzzlesSolved: Math.max(0, Math.round(profile.puzzlesSolved)),
    equippedBoardTheme: profile.equippedBoardTheme,
    equippedPieceSkin: profile.equippedPieceSkin,
    unlockedSkins: profile.unlockedSkins.slice(0, 24),
    unlockedAchievements: profile.unlockedAchievements.slice(0, 24),
    claimedQuests: profile.claimedQuests.slice(0, 16),
    dailyDate: profile.dailyDate,
    dailyGames: Math.max(0, Math.round(profile.dailyGames)),
    dailyWins: Math.max(0, Math.round(profile.dailyWins)),
    dailyPuzzles: Math.max(0, Math.round(profile.dailyPuzzles)),
    dailyAiGames: Math.max(0, Math.round(profile.dailyAiGames)),
    dailyOnlineGames: Math.max(0, Math.round(profile.dailyOnlineGames)),
    firstWinDate: profile.firstWinDate,
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

function fromFirestoreTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  return Date.now();
}

export async function syncSignedInProfile(
  uid: string,
  fallbackName: string,
  guestProfile: PlayerProfile
): Promise<PlayerProfile> {
  const userRef = doc(db, 'users', uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  let resolved: PlayerProfile;
  if (snap.exists()) {
    const data = snap.data();
    const base = createDefaultProfile(uid, fallbackName);
    resolved = normalizeDailyCounters({
      ...base,
      uid,
      displayName: typeof data.displayName === 'string' ? data.displayName : base.displayName,
      equippedTitle: typeof data.equippedTitle === 'string' ? data.equippedTitle : base.equippedTitle,
      rating: typeof data.rating === 'number' ? data.rating : base.rating,
      xp: typeof data.xp === 'number' ? data.xp : base.xp,
      level: typeof data.level === 'number' ? data.level : base.level,
      coins: typeof data.coins === 'number' ? data.coins : base.coins,
      seasonXp: typeof data.seasonXp === 'number' ? data.seasonXp : base.seasonXp,
      seasonPassOwned: Boolean(data.seasonPassOwned),
      wins: typeof data.wins === 'number' ? data.wins : 0,
      losses: typeof data.losses === 'number' ? data.losses : 0,
      draws: typeof data.draws === 'number' ? data.draws : 0,
      gamesPlayed: typeof data.gamesPlayed === 'number' ? data.gamesPlayed : 0,
      winStreak: typeof data.winStreak === 'number' ? data.winStreak : 0,
      puzzlesSolved: typeof data.puzzlesSolved === 'number' ? data.puzzlesSolved : 0,
      equippedBoardTheme: (data.equippedBoardTheme as BoardTheme) || 'walnut',
      equippedPieceSkin: (data.equippedPieceSkin as PieceSkinId) || 'classic_staunton',
      unlockedSkins: Array.isArray(data.unlockedSkins)
        ? Array.from(new Set([...DEFAULT_UNLOCKED_SKINS, ...data.unlockedSkins]))
        : [...DEFAULT_UNLOCKED_SKINS],
      unlockedAchievements: Array.isArray(data.unlockedAchievements) ? data.unlockedAchievements : [],
      claimedQuests: Array.isArray(data.claimedQuests) ? data.claimedQuests : [],
      dailyDate: typeof data.dailyDate === 'string' ? data.dailyDate : getTodayDateStr(),
      dailyGames: typeof data.dailyGames === 'number' ? data.dailyGames : 0,
      dailyWins: typeof data.dailyWins === 'number' ? data.dailyWins : 0,
      dailyPuzzles: typeof data.dailyPuzzles === 'number' ? data.dailyPuzzles : 0,
      dailyAiGames: typeof data.dailyAiGames === 'number' ? data.dailyAiGames : 0,
      dailyOnlineGames: typeof data.dailyOnlineGames === 'number' ? data.dailyOnlineGames : 0,
      firstWinDate: typeof data.firstWinDate === 'string' ? data.firstWinDate : '',
      createdAtMs: fromFirestoreTimestampMs(data.createdAt),
      updatedAtMs: fromFirestoreTimestampMs(data.updatedAt),
    });
  } else {
    // Carry over local guest progress cleanly when creating new cloud profile
    resolved = normalizeDailyCounters({
      ...guestProfile,
      uid,
      displayName: sanitizeDisplayName(
        guestProfile.uid === 'guest' && guestProfile.gamesPlayed === 0
          ? fallbackName
          : guestProfile.displayName || fallbackName
      ),
      updatedAtMs: Date.now(),
    });
    try {
      await setDoc(userRef, toFirestoreProfilePayload(resolved, true));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
  }

  saveLocalProfile(resolved);
  await syncLeaderboardEntry(resolved);
  return resolved;
}

export async function persistCloudProfile(profile: PlayerProfile): Promise<void> {
  saveLocalProfile(profile);
  if (!profile.uid || profile.uid === 'guest') return;

  const userRef = doc(db, 'users', profile.uid);
  try {
    await updateDoc(userRef, toFirestoreProfilePayload(profile, false));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
  await syncLeaderboardEntry(profile);
}

export async function syncLeaderboardEntry(profile: PlayerProfile): Promise<void> {
  if (!profile.uid || profile.uid === 'guest') return;
  const lbRef = doc(db, 'leaderboard', profile.uid);
  const payload = {
    uid: profile.uid,
    displayName: sanitizeDisplayName(profile.displayName),
    equippedTitle: profile.equippedTitle.slice(0, 40),
    rating: Math.max(100, Math.min(4000, Math.round(profile.rating))),
    level: Math.max(1, Math.min(500, Math.round(profile.level))),
    wins: Math.max(0, Math.round(profile.wins)),
    gamesPlayed: Math.max(0, Math.round(profile.gamesPlayed)),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(lbRef, payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leaderboard/${profile.uid}`);
  }
}

export async function fetchTopLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const q = query(collection(db, 'leaderboard'), orderBy('rating', 'desc'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        displayName: String(data.displayName ?? 'ผู้เล่น'),
        equippedTitle: String(data.equippedTitle ?? 'นักรบแห่งอาณาจักร'),
        rating: Number(data.rating ?? 850),
        level: Number(data.level ?? 1),
        wins: Number(data.wins ?? 0),
        gamesPlayed: Number(data.gamesPlayed ?? 0),
      };
    });
  } catch (error) {
    console.warn('Leaderboard fetch warning:', error);
    return [];
  }
}

export async function fetchUserMatches(uid: string): Promise<MatchRecord[]> {
  if (!uid || uid === 'guest') {
    return loadLocalMatches();
  }
  try {
    const q = query(collection(db, 'matches'), where('uid', '==', uid), limit(20));
    const snap = await getDocs(q);
    const list: MatchRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid),
        gameId: data.gameId as AnyGameId,
        mode: data.mode as ExtendedGameMode,
        outcome: data.outcome as 'win' | 'loss' | 'draw',
        totalMoves: Number(data.totalMoves ?? 0),
        ratingDelta: Number(data.ratingDelta ?? 0),
        xpEarned: Number(data.xpEarned ?? 0),
        coinsEarned: Number(data.coinsEarned ?? 0),
        createdAtMs: fromFirestoreTimestampMs(data.createdAt),
      };
    });
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list.slice(0, 12);
  } catch (error) {
    console.warn('Match history fetch warning:', error);
    return loadLocalMatches();
  }
}

function evaluateNewAchievements(profile: PlayerProfile): {
  updated: PlayerProfile;
  newlyUnlocked: AchievementDef[];
} {
  const newlyUnlocked: AchievementDef[] = [];
  let bonusCoins = 0;
  const nextAchievements = [...profile.unlockedAchievements];

  for (const ach of ACHIEVEMENTS) {
    if (!nextAchievements.includes(ach.id) && ach.check(profile)) {
      nextAchievements.push(ach.id);
      newlyUnlocked.push(ach);
      bonusCoins += ach.rewardCoins;
    }
  }

  return {
    updated: {
      ...profile,
      unlockedAchievements: nextAchievements,
      coins: profile.coins + bonusCoins,
    },
    newlyUnlocked,
  };
}

export function applyMatchOutcomeToProfile(
  prev: PlayerProfile,
  params: {
    gameId: AnyGameId;
    mode: ExtendedGameMode;
    outcome: 'win' | 'loss' | 'draw';
    totalMoves: number;
    bonusXp?: number;
    bonusCoins?: number;
  }
): {
  nextProfile: PlayerProfile;
  reward: MatchRewardSummary;
  matchRecord: MatchRecord;
} {
  const profile = normalizeDailyCounters(prev);
  const today = getTodayDateStr();

  // Elo/Rating delta: meaningful in online & boss & AI, neutral in local pass-and-play
  let ratingDelta = 0;
  if (params.mode === 'online' || params.mode === 'boss') {
    ratingDelta = params.outcome === 'win' ? 24 : params.outcome === 'draw' ? 4 : -14;
  } else if (params.mode === 'ai') {
    ratingDelta = params.outcome === 'win' ? 14 : params.outcome === 'draw' ? 2 : -8;
  }

  // Base XP & Coins (players ALWAYS earn XP/Coins even on defeat!)
  let xpEarned = 30;
  let coinsEarned = 15;
  if (params.outcome === 'win') {
    xpEarned = params.mode === 'online' ? 110 : params.mode === 'boss' ? 95 : 65;
    coinsEarned = params.mode === 'online' ? 65 : params.mode === 'boss' ? 55 : 35;
  } else if (params.outcome === 'draw') {
    xpEarned = 55;
    coinsEarned = 25;
  }

  if (params.bonusXp) xpEarned += params.bonusXp;
  if (params.bonusCoins) coinsEarned += params.bonusCoins;

  const isFirstWinToday = params.outcome === 'win' && profile.firstWinDate !== today;
  if (isFirstWinToday) {
    xpEarned += 100;
    coinsEarned += 50;
  }

  const seasonXpEarned = Math.round(xpEarned * 0.8);
  const nextRating = Math.max(400, Math.min(3500, profile.rating + ratingDelta));
  const nextXp = profile.xp + xpEarned;
  const levelInfo = computeLevelProgress(nextXp);
  const leveledUpTo = levelInfo.level > profile.level ? levelInfo.level : null;

  const drafted: PlayerProfile = {
    ...profile,
    rating: nextRating,
    xp: nextXp,
    level: levelInfo.level,
    coins: profile.coins + coinsEarned,
    seasonXp: Math.min(1000, profile.seasonXp + seasonXpEarned),
    wins: profile.wins + (params.outcome === 'win' ? 1 : 0),
    losses: profile.losses + (params.outcome === 'loss' ? 1 : 0),
    draws: profile.draws + (params.outcome === 'draw' ? 1 : 0),
    gamesPlayed: profile.gamesPlayed + 1,
    winStreak: params.outcome === 'win' ? profile.winStreak + 1 : 0,
    dailyGames: profile.dailyGames + 1,
    dailyWins: profile.dailyWins + (params.outcome === 'win' ? 1 : 0),
    dailyAiGames:
      profile.dailyAiGames + (params.mode === 'ai' || params.mode === 'boss' ? 1 : 0),
    dailyOnlineGames:
      profile.dailyOnlineGames + (params.mode === 'online' || params.mode === 'local' ? 1 : 0),
    firstWinDate: isFirstWinToday ? today : profile.firstWinDate,
    updatedAtMs: Date.now(),
  };

  const { updated: afterAch, newlyUnlocked } = evaluateNewAchievements(drafted);

  const matchRecord: MatchRecord = {
    uid: afterAch.uid,
    gameId: params.gameId,
    mode: params.mode,
    outcome: params.outcome,
    totalMoves: params.totalMoves,
    ratingDelta,
    xpEarned,
    coinsEarned,
    createdAtMs: Date.now(),
  };

  return {
    nextProfile: afterAch,
    reward: {
      outcome: params.outcome,
      ratingDelta,
      newRating: afterAch.rating,
      xpEarned,
      coinsEarned,
      seasonXpEarned,
      firstWinBonus: isFirstWinToday,
      leveledUpTo,
      newlyUnlockedAchievements: newlyUnlocked,
    },
    matchRecord,
  };
}

export async function commitMatchRecord(
  profile: PlayerProfile,
  record: MatchRecord
): Promise<void> {
  saveLocalMatch(record);
  await persistCloudProfile(profile);
  if (!profile.uid || profile.uid === 'guest') return;
  try {
    await addDoc(collection(db, 'matches'), {
      uid: profile.uid,
      gameId: record.gameId,
      mode: record.mode,
      outcome: record.outcome,
      totalMoves: Math.max(0, Math.min(2000, Math.round(record.totalMoves))),
      ratingDelta: Math.max(-100, Math.min(100, Math.round(record.ratingDelta))),
      xpEarned: Math.max(0, Math.min(2000, Math.round(record.xpEarned))),
      coinsEarned: Math.max(0, Math.min(2000, Math.round(record.coinsEarned))),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'matches');
  }
}

export function applyPuzzleSolvedToProfile(
  prev: PlayerProfile,
  rewardXp: number,
  rewardCoins: number
): { nextProfile: PlayerProfile; newlyUnlocked: AchievementDef[]; leveledUpTo: number | null } {
  const profile = normalizeDailyCounters(prev);
  const nextXp = profile.xp + rewardXp;
  const levelInfo = computeLevelProgress(nextXp);
  const leveledUpTo = levelInfo.level > profile.level ? levelInfo.level : null;
  const drafted: PlayerProfile = {
    ...profile,
    xp: nextXp,
    level: levelInfo.level,
    coins: profile.coins + rewardCoins,
    seasonXp: Math.min(1000, profile.seasonXp + Math.round(rewardXp * 0.7)),
    puzzlesSolved: profile.puzzlesSolved + 1,
    dailyPuzzles: profile.dailyPuzzles + 1,
    updatedAtMs: Date.now(),
  };
  const { updated, newlyUnlocked } = evaluateNewAchievements(drafted);
  return { nextProfile: updated, newlyUnlocked, leveledUpTo };
}

export function getQuestProgressValue(profile: PlayerProfile, questId: string): number {
  const p = normalizeDailyCounters(profile);
  const quest = DAILY_QUESTS.find((q) => q.id === questId);
  if (!quest) return 0;
  if (quest.metric === 'all') {
    return DAILY_QUESTS.filter(
      (q) => q.metric !== 'all' && p[q.metric] >= q.target
    ).length;
  }
  return p[quest.metric];
}

export function claimQuestReward(prev: PlayerProfile, questId: string): PlayerProfile | null {
  const profile = normalizeDailyCounters(prev);
  const quest = DAILY_QUESTS.find((q) => q.id === questId);
  if (!quest) return null;
  if (profile.claimedQuests.includes(questId)) return null;
  const current = getQuestProgressValue(profile, questId);
  if (current < quest.target) return null;

  const nextXp = profile.xp + quest.rewardXp;
  const levelInfo = computeLevelProgress(nextXp);
  return {
    ...profile,
    xp: nextXp,
    level: levelInfo.level,
    coins: profile.coins + quest.rewardCoins,
    seasonXp: Math.min(1000, profile.seasonXp + Math.round(quest.rewardXp * 0.5)),
    claimedQuests: [...profile.claimedQuests, questId],
    updatedAtMs: Date.now(),
  };
}

export function buyAndEquipSkin(prev: PlayerProfile, skinKey: string): PlayerProfile | null {
  const item = SKIN_CATALOG.find((s) => s.skinKey === skinKey);
  if (!item) return null;
  if (prev.unlockedSkins.includes(skinKey)) {
    return equipSkinOnProfile(prev, skinKey);
  }
  if (prev.coins < item.priceCoins) return null;

  const nextSkins = [...prev.unlockedSkins, skinKey];
  const drafted: PlayerProfile = {
    ...prev,
    coins: prev.coins - item.priceCoins,
    unlockedSkins: nextSkins,
    equippedBoardTheme:
      item.kind === 'board' ? (item.targetId as BoardTheme) : prev.equippedBoardTheme,
    equippedPieceSkin:
      item.kind === 'piece' ? (item.targetId as PieceSkinId) : prev.equippedPieceSkin,
    updatedAtMs: Date.now(),
  };
  return evaluateNewAchievements(drafted).updated;
}

export function equipSkinOnProfile(prev: PlayerProfile, skinKey: string): PlayerProfile {
  const item = SKIN_CATALOG.find((s) => s.skinKey === skinKey);
  if (!item || !prev.unlockedSkins.includes(skinKey)) return prev;
  return {
    ...prev,
    equippedBoardTheme:
      item.kind === 'board' ? (item.targetId as BoardTheme) : prev.equippedBoardTheme,
    equippedPieceSkin:
      item.kind === 'piece' ? (item.targetId as PieceSkinId) : prev.equippedPieceSkin,
    updatedAtMs: Date.now(),
  };
}

export function activateRoyalSeasonPass(
  prev: PlayerProfile,
  coinCost: number
): PlayerProfile | null {
  if (prev.seasonPassOwned) return null;
  if (prev.coins < coinCost) return null;

  const seasonLevel = Math.min(10, Math.floor(prev.seasonXp / 100) + 1);
  let bonusCoins = 0;
  const unlockedSkins = new Set(prev.unlockedSkins);
  let equippedTitle = prev.equippedTitle;

  for (const tier of SEASON_01_TIERS) {
    if (tier.level <= seasonLevel) {
      bonusCoins += tier.passCoins;
      if (tier.passUnlockSkin) unlockedSkins.add(tier.passUnlockSkin);
      if (tier.passTitleReward) equippedTitle = tier.passTitleReward;
    }
  }

  const drafted: PlayerProfile = {
    ...prev,
    coins: prev.coins - coinCost + bonusCoins,
    seasonPassOwned: true,
    unlockedSkins: Array.from(unlockedSkins),
    equippedTitle,
    updatedAtMs: Date.now(),
  };
  return evaluateNewAchievements(drafted).updated;
}
