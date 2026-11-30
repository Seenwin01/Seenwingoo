import { useMemo, useState } from 'react';
import {
  Award,
  Check,
  Coins,
  Crown,
  Flame,
  Lock,
  Puzzle,
  Sparkles,
  Store,
  Swords,
  TrendingUp,
  Trophy,
  User,
  X,
  Gamepad2,
} from 'lucide-react';
import {
  ACHIEVEMENTS,
  BOSS_OPPONENTS,
  computeLevelProgress,
  DAILY_PUZZLES,
  DAILY_QUESTS,
  getRankForRating,
  RANK_TIERS,
  SEASON_01_TIERS,
  SKIN_CATALOG,
} from '../data/progressionCatalog.ts';
import { GAME_CATALOG, type GameId } from '../types/boardGame.ts';
import {
  MINI_GAME_CATALOG,
  MINI_GAME_ORDER,
  type MiniBestScores,
  type MiniGameId,
} from '../types/miniGame.ts';
import type {
  BossOpponentDef,
  ChessPuzzleDef,
  LeaderboardEntry,
  MatchRecord,
  PlayerProfile,
} from '../types/progression.ts';
import { getQuestProgressValue } from '../services/progressionService.ts';

export type HubTabId = 'quests' | 'shop' | 'arena' | 'profile';

interface PlatformPanelsProps {
  open: boolean;
  activeTab: HubTabId;
  profile: PlayerProfile;
  isSignedIn: boolean;
  leaderboard: LeaderboardEntry[];
  recentMatches: MatchRecord[];
  solvedPuzzleIds: string[];
  onClose: () => void;
  onChangeTab: (tab: HubTabId) => void;
  onClaimQuest: (questId: string) => void;
  onBuyOrEquipSkin: (skinKey: string) => void;
  onUnlockSeasonPass: (coinCost: number) => void;
  onClaimBonusCoinsDemo: (coins: number) => void;
  onStartPuzzle: (puzzle: ChessPuzzleDef) => void;
  onStartBoss: (boss: BossOpponentDef) => void;
  onUpdateDisplayName: (name: string) => void;
  onEquipTitle: (title: string) => void;
  miniBestScores?: MiniBestScores;
  onStartMiniGame?: (miniId: MiniGameId, vsAI: boolean) => void;
}

const RARITY_COLOR: Record<string, string> = {
  Common: 'text-[#a8a194]',
  Uncommon: 'text-[#34d399]',
  Rare: 'text-[#38bdf8]',
  Epic: 'text-[#c084fc]',
  Legendary: 'text-[#fbbf24]',
  Mythic: 'text-[#fb7185]',
};

export function PlatformPanels({
  open,
  activeTab,
  profile,
  isSignedIn,
  leaderboard,
  recentMatches,
  solvedPuzzleIds,
  onClose,
  onChangeTab,
  onClaimQuest,
  onBuyOrEquipSkin,
  onUnlockSeasonPass,
  onClaimBonusCoinsDemo,
  onStartPuzzle,
  onStartBoss,
  onUpdateDisplayName,
  onEquipTitle,
  miniBestScores = {},
  onStartMiniGame,
}: PlatformPanelsProps) {
  const [editingName, setEditingName] = useState(profile.displayName);
  const [nameSaved, setNameSaved] = useState(false);

  // Interactive Revenue & Monetization Simulator State (Section 12)
  const [simMau, setSimMau] = useState(25000);
  const [simConversionPct, setSimConversionPct] = useState(3.2);
  const [simArpuThb, setSimArpuThb] = useState(149);

  const revenueProjection = useMemo(() => {
    const payingUsers = Math.round(simMau * (simConversionPct / 100));
    const monthlyThb = payingUsers * simArpuThb;
    const yearlyThb = monthlyThb * 12;
    return { payingUsers, monthlyThb, yearlyThb };
  }, [simMau, simConversionPct, simArpuThb]);

  if (!open) return null;

  const rank = getRankForRating(profile.rating);
  const levelInfo = computeLevelProgress(profile.xp);
  const seasonLevel = Math.min(10, Math.floor(profile.seasonXp / 100) + 1);
  const seasonProgressPct = Math.min(100, profile.seasonXp % 100);
  const winRate =
    profile.gamesPlayed > 0
      ? Math.round((profile.wins / profile.gamesPlayed) * 100)
      : 0;

  const availableTitles = Array.from(
    new Set([
      'นักรบแห่งอาณาจักร',
      ...ACHIEVEMENTS.filter((a) => profile.unlockedAchievements.includes(a.id)).map(
        (a) => a.unlockTitleReward
      ),
      ...(profile.seasonPassOwned && seasonLevel >= 10 ? ['ราชันแห่งซีซั่น 01'] : []),
    ])
  );

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0f131b] border border-[#d4af53]/35 shadow-2xl overflow-hidden">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-[#131823]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl bg-[#1b2230] border border-[#d4af53]/40 flex items-center justify-center text-lg shrink-0"
              style={{ color: rank.accentHex }}
            >
              {rank.emblem}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f6f1e6] truncate">
                  {profile.displayName}
                </h2>
                <span className="text-xs font-medium text-[#d4af53] truncate">
                  · {profile.equippedTitle}
                </span>
              </div>
              <div className="text-[11px] text-[#a8a194] font-mono-num">
                {rank.nameEn} ({rank.nameTh}) · Rating {profile.rating} · Level {levelInfo.level} ·{' '}
                <span className="text-[#fbbf24] font-semibold">
                  {profile.coins.toLocaleString()} Royal Coins
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-[#1a202d] hover:bg-[#242c3d] border border-white/10 text-[#c8c2b6] hover:text-white cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 px-5 py-3 bg-[#11151f] border-b border-white/10">
          {(
            [
              ['quests', 'ภารกิจ & Season 01', Flame],
              ['shop', 'คลังสกิน 3D & รายได้', Store],
              ['arena', 'โจทย์ฝึก & บอส AI', Swords],
              ['profile', 'โปรไฟล์ & อันดับโลก', Trophy],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === id
                  ? 'bg-[#d4af53] text-[#111318]'
                  : 'bg-[#171d29] text-[#bdb6aa] hover:text-white border border-white/8'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5">
          {/* TAB 1: DAILY QUESTS & SEASON 01 */}
          {activeTab === 'quests' && (
            <div className="space-y-5">
              {/* Daily Quests */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#f6f1e6]">
                      ภารกิจประจำวัน (Daily Quests)
                    </h3>
                    <p className="text-xs text-[#9e978a]">
                      รีเซ็ตทุกวันอัตโนมัติ · เคลียร์ครบ 5 ข้อรับโบนัสใหญ่ 500 Royal Coins
                    </p>
                  </div>
                  <div className="text-xs font-mono-num text-[#d4af53]">
                    รับแล้ว {profile.claimedQuests.length}/{DAILY_QUESTS.length}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {DAILY_QUESTS.map((quest) => {
                    const progress = Math.min(
                      quest.target,
                      getQuestProgressValue(profile, quest.id)
                    );
                    const isDone = progress >= quest.target;
                    const isClaimed = profile.claimedQuests.includes(quest.id);
                    const pct = Math.min(100, Math.round((progress / quest.target) * 100));

                    return (
                      <div
                        key={quest.id}
                        className={`p-3.5 rounded-xl border ${
                          quest.metric === 'all'
                            ? 'bg-[#1a1f2b] border-[#d4af53]/45 md:col-span-2'
                            : 'bg-[#151a24] border-white/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#f6f1e6]">
                              {quest.titleTh}
                            </div>
                            <p className="text-[11px] text-[#9e978a] mt-0.5">
                              {quest.descriptionTh}
                            </p>
                            <div className="text-[11px] font-mono-num text-[#d4af53] mt-1.5">
                              +{quest.rewardXp} XP · +{quest.rewardCoins} Royal Coins
                            </div>
                          </div>

                          {isClaimed ? (
                            <span className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#163628] text-[#34d399] text-[11px] font-semibold shrink-0">
                              <Check className="w-3 h-3" />
                              <span>รับแล้ว</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!isDone}
                              onClick={() => onClaimQuest(quest.id)}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 transition-colors ${
                                isDone
                                  ? 'bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] cursor-pointer'
                                  : 'bg-[#1d2433] text-[#7e786d] cursor-not-allowed'
                              }`}
                            >
                              {isDone ? 'รับรางวัล' : `${progress}/${quest.target}`}
                            </button>
                          )}
                        </div>

                        <div className="mt-2.5 h-1.5 w-full rounded bg-white/8 overflow-hidden">
                          <div
                            className="h-full bg-[#d4af53] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Season 01 Battle Pass */}
              <div className="p-4 rounded-xl bg-[#151a24] border border-[#d4af53]/30">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Crown className="w-4 h-4 text-[#fbbf24]" />
                      <h3 className="text-sm font-bold text-[#f6f1e6]">
                        Season 01 — Rise of the King (30 วัน)
                      </h3>
                    </div>
                    <p className="text-xs text-[#9e978a] mt-0.5">
                      Season Level {seasonLevel}/10 · {profile.seasonXp}/1,000 Season XP (
                      {seasonProgressPct}% สู่เลเวลถัดไป)
                    </p>
                  </div>

                  {profile.seasonPassOwned ? (
                    <span className="px-3 py-1.5 rounded-lg bg-[#282012] border border-[#d4af53]/50 text-xs font-bold text-[#fbbf24]">
                      Royal Pass เปิดใช้งานแล้ว
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={profile.coins < 1200}
                      onClick={() => onUnlockSeasonPass(1200)}
                      className="px-3.5 py-2 rounded-lg bg-[#d4af53] hover:bg-[#e1be64] disabled:bg-[#232a38] disabled:text-[#847e72] text-[#111318] text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
                    >
                      ปลดล็อก Royal Pass (1,200 Coins)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {SEASON_01_TIERS.map((tier) => {
                    const reached = seasonLevel >= tier.level;
                    return (
                      <div
                        key={tier.level}
                        className={`p-2.5 rounded-lg border text-[11px] ${
                          reached
                            ? 'bg-[#1c2331] border-[#d4af53]/55'
                            : 'bg-[#10141d] border-white/8 opacity-75'
                        }`}
                      >
                        <div className="font-mono-num font-bold text-[#f6f1e6] mb-1">
                          Lv.{tier.level} {reached ? '· ปลดล็อก' : ''}
                        </div>
                        <div className="text-[#9e978a]">ฟรี: {tier.freeRewardLabel}</div>
                        <div className="text-[#fbbf24] mt-1 font-medium">
                          Royal: {tier.passRewardLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 3D SKIN SHOP & MONETIZATION / REVENUE SIMULATOR */}
          {activeTab === 'shop' && (
            <div className="space-y-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#f6f1e6]">
                      คลังสกิน 3 มิติ (ตกแต่งสวยงามเท่านั้น · ไม่ใช่ Pay-to-Win)
                    </h3>
                    <p className="text-xs text-[#9e978a]">
                      ซื้อด้วย Royal Coins จากการเล่นหรือแก้โจทย์ แล้วสวมใส่บนกระดาน 3D ได้ทันที
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-mono-num font-bold text-[#fbbf24]">
                    <Coins className="w-4 h-4" />
                    <span>{profile.coins.toLocaleString()} Coins</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SKIN_CATALOG.map((item) => {
                    const unlocked = profile.unlockedSkins.includes(item.skinKey);
                    const equipped =
                      (item.kind === 'board' && profile.equippedBoardTheme === item.targetId) ||
                      (item.kind === 'piece' && profile.equippedPieceSkin === item.targetId);
                    const canAfford = profile.coins >= item.priceCoins;

                    return (
                      <div
                        key={item.skinKey}
                        className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                          equipped
                            ? 'bg-[#1b2231] border-[#d4af53]'
                            : 'bg-[#151a24] border-white/10'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-lg overflow-hidden border border-white/20 shrink-0 flex">
                            <span
                              className="w-1/2 h-full"
                              style={{ backgroundColor: item.swatchPrimary }}
                            />
                            <span
                              className="w-1/2 h-full"
                              style={{ backgroundColor: item.swatchSecondary }}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#f6f1e6] truncate">
                              {item.nameTh}
                            </div>
                            <div className="text-[11px] mt-0.5">
                              <span className={RARITY_COLOR[item.rarity] ?? 'text-[#a8a194]'}>
                                {item.rarity}
                              </span>
                              <span className="text-[#8e887c]">
                                {' '}
                                · {item.kind === 'board' ? 'พื้นกระดาน 3D' : 'ชุดหมาก 3D'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#9e978a] mt-0.5 line-clamp-1">
                              {item.descriptionTh}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!unlocked && !canAfford}
                          onClick={() => onBuyOrEquipSkin(item.skinKey)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                            equipped
                              ? 'bg-[#163628] text-[#34d399] cursor-default'
                              : unlocked
                                ? 'bg-[#252e40] hover:bg-[#313c52] text-[#f6f1e6] cursor-pointer'
                                : canAfford
                                  ? 'bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] cursor-pointer'
                                  : 'bg-[#1c212c] text-[#726d63] cursor-not-allowed'
                          }`}
                        >
                          {equipped
                            ? 'สวมใส่อยู่'
                            : unlocked
                              ? 'สวมใส่'
                              : `${item.priceCoins.toLocaleString()} Coins`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Monetization Packs Preview + Interactive Revenue Simulator */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#151a24] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#f6f1e6]">
                      โครงสร้างแพ็กเกจสร้างรายได้ (ตัวอย่างหน้าร้านค้า)
                    </h4>
                    <span className="text-[10px] text-[#9e978a]">Preview Mode</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div>
                        <div className="font-semibold text-[#f6f1e6]">
                          Royal Season 01 Pass (30 วัน)
                        </div>
                        <div className="text-[11px] text-[#9e978a]">
                          ปลดล็อกสกิน Epic + เหรียญโบนัส 3,250 Coins
                        </div>
                      </div>
                      <span className="font-mono-num font-bold text-[#fbbf24]">฿149</span>
                    </div>
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div>
                        <div className="font-semibold text-[#f6f1e6]">
                          Founder&apos;s Crown Collector Pack
                        </div>
                        <div className="text-[11px] text-[#9e978a]">
                          สกินอาณาจักรออบซิเดียน + ชุดหมากทองคำ + 2,000 Coins
                        </div>
                      </div>
                      <span className="font-mono-num font-bold text-[#fbbf24]">฿299</span>
                    </div>
                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div>
                        <div className="font-semibold text-[#f6f1e6]">
                          Grandmaster AI Coach Pro
                        </div>
                        <div className="text-[11px] text-[#9e978a]">
                          วิเคราะห์กระดานเชิงลึกไม่จำกัด + โจทย์ฝึกเฉพาะจุดอ่อน
                        </div>
                      </div>
                      <span className="font-mono-num font-bold text-[#fbbf24]">฿99/ด.</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onClaimBonusCoinsDemo(500)}
                    className="w-full py-2 px-3 rounded-lg bg-[#222a3a] hover:bg-[#2c374c] border border-[#d4af53]/40 text-xs font-semibold text-[#f5d27a] cursor-pointer"
                  >
                    ทดสอบรับ Royal Coins ตัวอย่าง (+500 Coins สำหรับทดสอบปลดล็อกสกิน 3D)
                  </button>
                </div>

                {/* Revenue & Retention Simulator */}
                <div className="p-4 rounded-xl bg-[#151a24] border border-[#d4af53]/30 space-y-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#34d399]" />
                    <h4 className="text-xs font-bold text-[#f6f1e6]">
                      เครื่องคำนวณโมเดลรายได้แพลตฟอร์ม (Revenue Simulator)
                    </h4>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex justify-between text-[#b8b0a0] mb-1">
                        <span>ผู้เล่นประจำรายเดือน (MAU)</span>
                        <span className="font-mono-num text-white">
                          {simMau.toLocaleString()} คน
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1000}
                        max={200000}
                        step={1000}
                        value={simMau}
                        onChange={(e) => setSimMau(Number(e.target.value))}
                        className="w-full accent-[#d4af53]"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[#b8b0a0] mb-1">
                        <span>อัตราซื้อสกิน / Season Pass (Conversion)</span>
                        <span className="font-mono-num text-white">
                          {simConversionPct.toFixed(1)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={10}
                        step={0.1}
                        value={simConversionPct}
                        onChange={(e) => setSimConversionPct(Number(e.target.value))}
                        className="w-full accent-[#d4af53]"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[#b8b0a0] mb-1">
                        <span>ยอดจ่ายเฉลี่ยต่อผู้ซื้อ (ARPPU)</span>
                        <span className="font-mono-num text-white">฿{simArpuThb}/เดือน</span>
                      </div>
                      <input
                        type="range"
                        min={49}
                        max={599}
                        step={10}
                        value={simArpuThb}
                        onChange={(e) => setSimArpuThb(Number(e.target.value))}
                        className="w-full accent-[#d4af53]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div className="text-[11px] text-[#9e978a]">
                        ผู้สนับสนุน ({revenueProjection.payingUsers.toLocaleString()} คน)
                      </div>
                      <div className="text-base font-mono-num font-bold text-[#34d399] mt-0.5">
                        ฿{revenueProjection.monthlyThb.toLocaleString()} / เดือน
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div className="text-[11px] text-[#9e978a]">ประมาณการรายปี</div>
                      <div className="text-base font-mono-num font-bold text-[#fbbf24] mt-0.5">
                        ฿{revenueProjection.yearlyThb.toLocaleString()} / ปี
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PUZZLES & AI BOSS CHALLENGE */}
          {activeTab === 'arena' && (
            <div className="space-y-5">
              {/* Daily Tactical Puzzles */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Puzzle className="w-4 h-4 text-[#38bdf8]" />
                      <h3 className="text-sm font-bold text-[#f6f1e6]">
                        โจทย์ฝึกกลยุทธ์รุกฆาตบนกระดาน 3D (Daily Tactical Puzzles)
                      </h3>
                    </div>
                    <p className="text-xs text-[#9e978a] mt-0.5">
                      ไขโจทย์บนกระดานจริงเพื่อฝึกมองตารุกฆาต รับ XP, Royal Coins และผ่านภารกิจประจำวัน
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {DAILY_PUZZLES.map((pz) => {
                    const solved = solvedPuzzleIds.includes(pz.id);
                    return (
                      <div
                        key={pz.id}
                        className="p-3.5 rounded-xl bg-[#151a24] border border-white/10 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#f6f1e6] truncate">
                            {pz.titleTh}
                          </div>
                          <div className="text-[11px] text-[#9e978a] mt-0.5">
                            {pz.difficultyTh} · +{pz.rewardXp} XP · +{pz.rewardCoins} Coins
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onStartPuzzle(pz)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                            solved
                              ? 'bg-[#192825] border border-[#34d399]/40 text-[#34d399]'
                              : 'bg-[#38bdf8] hover:bg-[#60cbf9] text-[#0c121b]'
                          }`}
                        >
                          {solved ? 'เล่นซ้ำ (ผ่านแล้ว)' : 'เริ่มแก้โจทย์'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* AI Boss Challenge */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles className="w-4 h-4 text-[#fbbf24]" />
                  <h3 className="text-sm font-bold text-[#f6f1e6]">
                    ท้าประลองบอสอาณาจักร (AI Boss Challenge)
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {BOSS_OPPONENTS.map((boss) => (
                    <div
                      key={boss.id}
                      className="p-4 rounded-xl bg-[#151a24] border border-white/10 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-bold truncate"
                            style={{ color: boss.accentHex }}
                          >
                            {boss.nameTh}
                          </span>
                          <span className="text-[11px] font-mono-num text-[#d4af53] shrink-0">
                            Rating ~{boss.ratingLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#b8b0a0] mt-0.5">
                          {boss.titleTh} · กระดาน {GAME_CATALOG[boss.gameId].nameTh}
                        </div>
                        <p className="text-[11px] text-[#8f897e] mt-2 italic">
                          &ldquo;{boss.tauntTh}&rdquo;
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/8">
                        <span className="text-[11px] font-mono-num text-[#fbbf24]">
                          รางวัลชัยชนะ: +{boss.rewardXp} XP · +{boss.rewardCoins} Coins
                        </span>
                        <button
                          type="button"
                          onClick={() => onStartBoss(boss)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-xs font-bold cursor-pointer"
                        >
                          ท้าดวลบอส
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* 3D Mini-Games Arcade */}
              {onStartMiniGame && (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Gamepad2 className="w-4 h-4 text-[#d4af53]" />
                    <h3 className="text-sm font-bold text-[#f6f1e6]">
                      มินิเกม 3 มิติเล่นไว (30 วินาที – 5 นาที · สะสม XP & Coins ร่วมกัน)
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {MINI_GAME_ORDER.map((id) => {
                      const m = MINI_GAME_CATALOG[id];
                      const best = miniBestScores[id];
                      return (
                        <div
                          key={id}
                          className="p-3.5 rounded-xl bg-[#151a24] border border-white/10 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div
                              className="text-xs font-bold truncate"
                              style={{ color: m.accentHex }}
                            >
                              {m.nameTh}
                            </div>
                            <div className="text-[11px] text-[#9e978a] mt-0.5 truncate">
                              {m.durationLabel} · {m.subtitleTh}
                              {best !== undefined ? ` · สถิติ ${best}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onStartMiniGame(id, true)}
                            className="px-3 py-1.5 rounded-lg bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            เล่น 3D
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PROFILE, RANK TIERS, ACHIEVEMENTS & LEADERBOARD */}
          {activeTab === 'profile' && (
            <div className="space-y-5">
              {/* Profile Overview & Name / Title Customization */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#151a24] border border-white/10 space-y-3">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-[#d4af53]" />
                    <h3 className="text-xs font-bold text-[#f6f1e6]">ข้อมูลนักรบ & ฉายาประจำตัว</h3>
                    <span className="text-[10px] text-[#9e978a] ml-auto">
                      {isSignedIn ? 'ซิงก์บัญชี Google แล้ว' : 'โหมดผู้มาเยือน (Local)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div className="text-[10px] text-[#9e978a]">Rating</div>
                      <div className="text-base font-mono-num font-bold text-[#f5d27a]">
                        {profile.rating}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div className="text-[10px] text-[#9e978a]">เกมทั้งหมด</div>
                      <div className="text-base font-mono-num font-bold text-white">
                        {profile.gamesPlayed}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#10141d] border border-white/8">
                      <div className="text-[10px] text-[#9e978a]">อัตราชนะ</div>
                      <div className="text-base font-mono-num font-bold text-[#34d399]">
                        {winRate}%
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-[#b8b0a0] mb-1">
                      <span>Level {levelInfo.level}</span>
                      <span className="font-mono-num">
                        {levelInfo.xpIntoLevel} / {levelInfo.xpForNextLevel} XP
                      </span>
                    </div>
                    <div className="h-2 rounded bg-white/8 overflow-hidden">
                      <div
                        className="h-full bg-[#38bdf8]"
                        style={{ width: `${levelInfo.progressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#0d1016] border border-white/12 focus:border-[#d4af53] outline-none text-xs text-[#f6f1e6]"
                      placeholder="ชื่อในอาณาจักร..."
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateDisplayName(editingName);
                        setNameSaved(true);
                        window.setTimeout(() => setNameSaved(false), 1800);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#232b3b] hover:bg-[#2d384d] border border-[#d4af53]/40 text-xs font-semibold text-[#f5d27a] cursor-pointer"
                    >
                      {nameSaved ? 'บันทึกแล้ว' : 'เปลี่ยนชื่อ'}
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#9e978a] mb-1">
                      เลือกฉายาที่ปลดล็อกแล้ว ({availableTitles.length})
                    </label>
                    <select
                      value={profile.equippedTitle}
                      onChange={(e) => onEquipTitle(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg bg-[#0d1016] border border-white/12 text-xs text-[#f6f1e6] outline-none"
                    >
                      {availableTitles.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Kingdom Rank Ladder */}
                <div className="p-4 rounded-xl bg-[#151a24] border border-white/10 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#fbbf24]" />
                    <h3 className="text-xs font-bold text-[#f6f1e6]">
                      ทำเนียบยศอาณาจักร 8 ระดับ (Kingdom Ranks)
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {RANK_TIERS.map((tier) => {
                      const isCurrent = tier.id === rank.id;
                      return (
                        <div
                          key={tier.id}
                          className={`px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                            isCurrent
                              ? 'bg-[#1c2331] border-[#d4af53]'
                              : 'bg-[#10141d] border-white/8'
                          }`}
                        >
                          <div className="min-w-0">
                            <div
                              className="font-bold truncate"
                              style={{ color: tier.accentHex }}
                            >
                              {tier.emblem} {tier.nameEn}
                            </div>
                            <div className="text-[10px] text-[#9e978a] truncate">
                              {tier.nameTh}
                            </div>
                          </div>
                          <span className="text-[10px] font-mono-num text-[#c8c2b6] shrink-0">
                            {tier.maxRating ? `${tier.minRating}-${tier.maxRating}` : `${tier.minRating}+`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Achievements */}
              <div className="p-4 rounded-xl bg-[#151a24] border border-white/10">
                <h3 className="text-xs font-bold text-[#f6f1e6] mb-2.5">
                  ความสำเร็จและฉายา ({profile.unlockedAchievements.length}/{ACHIEVEMENTS.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {ACHIEVEMENTS.map((ach) => {
                    const unlocked = profile.unlockedAchievements.includes(ach.id);
                    return (
                      <div
                        key={ach.id}
                        className={`p-3 rounded-lg border text-xs ${
                          unlocked
                            ? 'bg-[#1a2230] border-[#d4af53]/50'
                            : 'bg-[#10141d] border-white/8 opacity-65'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-bold text-[#f6f1e6]">
                          <span className="truncate">{ach.titleTh}</span>
                          {unlocked ? (
                            <Check className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                          ) : (
                            <Lock className="w-3 h-3 text-[#7a746a] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-[#9e978a] mt-1">{ach.descriptionTh}</p>
                        <div className="text-[10px] text-[#d4af53] mt-1">
                          ฉายา: {ach.unlockTitleReward} · +{ach.rewardCoins} Coins
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Public Leaderboard & Match History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#151a24] border border-white/10">
                  <h3 className="text-xs font-bold text-[#f6f1e6] mb-2.5">
                    อันดับผู้เล่นอาณาจักร (Top Leaderboard)
                  </h3>
                  {leaderboard.length === 0 ? (
                    <div className="py-5 text-center text-xs text-[#8f897e]">
                      เข้าสู่ระบบ Google เพื่อบันทึกคะแนนขึ้นกระดานอันดับโลก
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto thin-scroll">
                      {leaderboard.map((entry, idx) => {
                        const r = getRankForRating(entry.rating);
                        const isMe = entry.uid === profile.uid;
                        return (
                          <div
                            key={entry.uid}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs border ${
                              isMe
                                ? 'bg-[#1f2636] border-[#d4af53]'
                                : 'bg-[#10141d] border-white/8'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono-num font-bold text-[#d4af53] w-5">
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="font-semibold text-[#f6f1e6] truncate">
                                  {entry.displayName}
                                </div>
                                <div className="text-[10px] text-[#9e978a] truncate">
                                  {r.emblem} {r.nameEn} · Lv.{entry.level} · {entry.equippedTitle}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono-num font-bold text-[#f5d27a] shrink-0">
                              {entry.rating}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-[#151a24] border border-white/10">
                  <h3 className="text-xs font-bold text-[#f6f1e6] mb-2.5">
                    ประวัติการแข่งขันล่าสุด ({recentMatches.length})
                  </h3>
                  {recentMatches.length === 0 ? (
                    <div className="py-5 text-center text-xs text-[#8f897e]">
                      ยังไม่มีประวัติการแข่ง — เริ่มเล่นสักกระดานเพื่อสะสม XP!
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto thin-scroll">
                      {recentMatches.map((m, i) => (
                        <div
                          key={m.id ?? `${m.createdAtMs}-${i}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#10141d] border border-white/8 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#f6f1e6] truncate">
                              {GAME_CATALOG[m.gameId as GameId]?.nameTh ??
                                MINI_GAME_CATALOG[m.gameId as MiniGameId]?.nameTh ??
                                m.gameId}{' '}
                              ·{' '}
                              <span
                                className={
                                  m.outcome === 'win'
                                    ? 'text-[#34d399]'
                                    : m.outcome === 'loss'
                                      ? 'text-[#f87171]'
                                      : 'text-[#93c5fd]'
                                }
                              >
                                {m.outcome === 'win'
                                  ? 'ชนะ'
                                  : m.outcome === 'loss'
                                    ? 'แพ้'
                                    : 'เสมอ'}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#9e978a] font-mono-num">
                              {m.totalMoves} ตา · +{m.xpEarned} XP · +{m.coinsEarned} Coins
                            </div>
                          </div>
                          <span
                            className={`font-mono-num font-bold shrink-0 ${
                              m.ratingDelta > 0
                                ? 'text-[#34d399]'
                                : m.ratingDelta < 0
                                  ? 'text-[#f87171]'
                                  : 'text-[#9e978a]'
                            }`}
                          >
                            {m.ratingDelta > 0 ? `+${m.ratingDelta}` : m.ratingDelta}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
