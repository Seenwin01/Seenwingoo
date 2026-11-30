import type { Square } from 'chess.js';
import type { AIDifficulty, BoardTheme, ExtendedGameMode, GameId, PieceSkinId } from './boardGame.ts';
import type { AnyGameId } from './miniGame.ts';

export type RankTierId =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'master'
  | 'grandmaster'
  | 'legend';

export interface RankTier {
  id: RankTierId;
  nameEn: string;
  nameTh: string;
  minRating: number;
  maxRating: number | null;
  accentHex: string;
  emblem: string;
}

export type SkinRarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic';

export interface SkinCatalogItem {
  skinKey: string; // e.g. 'board:royal_gold' | 'piece:imperial_gold'
  kind: 'board' | 'piece';
  targetId: BoardTheme | PieceSkinId;
  nameTh: string;
  nameEn: string;
  descriptionTh: string;
  rarity: SkinRarity;
  priceCoins: number;
  swatchPrimary: string;
  swatchSecondary: string;
  seasonExclusive?: boolean;
}

export interface DailyQuestDef {
  id: string;
  titleTh: string;
  descriptionTh: string;
  metric: 'dailyGames' | 'dailyWins' | 'dailyPuzzles' | 'dailyAiGames' | 'dailyOnlineGames' | 'all';
  target: number;
  rewardXp: number;
  rewardCoins: number;
}

export interface AchievementDef {
  id: string;
  titleTh: string;
  descriptionTh: string;
  unlockTitleReward: string;
  rewardCoins: number;
  check: (profile: PlayerProfile) => boolean;
}

export interface SeasonTierDef {
  level: number;
  freeRewardLabel: string;
  freeCoins: number;
  passRewardLabel: string;
  passCoins: number;
  passUnlockSkin?: string;
  passTitleReward?: string;
}

export interface BossOpponentDef {
  id: string;
  nameTh: string;
  titleTh: string;
  ratingLabel: number;
  difficulty: AIDifficulty;
  gameId: GameId;
  rewardXp: number;
  rewardCoins: number;
  tauntTh: string;
  accentHex: string;
}

export interface ChessPuzzleDef {
  id: string;
  titleTh: string;
  difficultyTh: 'ระดับต้น' | 'ระดับกลาง' | 'ระดับสูง';
  hintTh: string;
  fen: string;
  solutionLine: Array<{ from: Square; to: Square; replyFrom?: Square; replyTo?: Square }>;
  rewardXp: number;
  rewardCoins: number;
}

export interface PlayerProfile {
  uid: string;
  displayName: string;
  equippedTitle: string;
  rating: number;
  xp: number;
  level: number;
  coins: number;
  seasonXp: number;
  seasonPassOwned: boolean;
  wins: number;
  losses: number;
  draws: number;
  gamesPlayed: number;
  winStreak: number;
  puzzlesSolved: number;
  equippedBoardTheme: BoardTheme;
  equippedPieceSkin: PieceSkinId;
  unlockedSkins: string[];
  unlockedAchievements: string[];
  claimedQuests: string[];
  dailyDate: string;
  dailyGames: number;
  dailyWins: number;
  dailyPuzzles: number;
  dailyAiGames: number;
  dailyOnlineGames: number;
  firstWinDate: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LeaderboardEntry {
  uid: string;
  displayName: string;
  equippedTitle: string;
  rating: number;
  level: number;
  wins: number;
  gamesPlayed: number;
}

export interface MatchRecord {
  id?: string;
  uid: string;
  gameId: AnyGameId;
  mode: ExtendedGameMode;
  outcome: 'win' | 'loss' | 'draw';
  totalMoves: number;
  ratingDelta: number;
  xpEarned: number;
  coinsEarned: number;
  createdAtMs: number;
}

export interface MatchRewardSummary {
  outcome: 'win' | 'loss' | 'draw';
  ratingDelta: number;
  newRating: number;
  xpEarned: number;
  coinsEarned: number;
  seasonXpEarned: number;
  firstWinBonus: boolean;
  leveledUpTo: number | null;
  newlyUnlockedAchievements: AchievementDef[];
}

export interface AiCoachResponse {
  accuracyEstimate: number;
  summaryTh: string;
  strengthTh: string;
  turningPointTh: string;
  nextDrillTh: string;
}
