import { useCallback, useEffect, useState } from 'react';
import {
  Play,
  Users,
  Cpu,
  Globe,
  Link2,
  Check,
  RotateCcw,
  RefreshCw,
  LogIn,
  Flame,
  Store,
  Swords,
  Trophy,
  Coins,
  Lock,
  LogOut,
  Gamepad2,
  MapPin,
} from 'lucide-react';
import {
  computeLevelProgress,
  getRankForRating,
} from '../data/progressionCatalog.ts';
import {
  GAME_CATALOG,
  GAME_ORDER,
  type AIDifficulty,
  type BoardTheme,
  type ExtendedGameMode,
  type GameId,
  type OnlineRoomSummary,
  type PlayerSideChoice,
  type TimeControlKey,
  type UnifiedGameConfig,
} from '../types/boardGame.ts';
import {
  MINI_GAME_CATALOG,
  MINI_GAME_ORDER,
  type MiniBestScores,
  type MiniGameId,
} from '../types/miniGame.ts';
import type { PlayerProfile } from '../types/progression.ts';
import { BOARD_THEMES, TIME_CONTROLS } from '../types/chess.ts';
import { fetchOpenRooms } from '../net/onlineClient.ts';
import { ChessPieceIcon } from './ChessPieceIcon.tsx';
import type { HubTabId } from './PlatformPanels.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface TitleOverlayProps {
  config: UnifiedGameConfig;
  profile: PlayerProfile;
  isSignedIn: boolean;
  authBusy: boolean;
  readyQuestsCount: number;
  hasSavedMatch: boolean;
  savedGameName?: string;
  savedMovesCount: number;
  playerName: string;
  onlineBusy: boolean;
  onlineError: string | null;
  onChangePlayerName: (name: string) => void;
  onChangeConfig: (next: UnifiedGameConfig) => void;
  onStartGame: () => void;
  onResumeGame: () => void;
  onCreateOnlineRoom: () => void;
  onJoinOnlineRoom: (code: string) => void;
  onCopyAppLink: () => void;
  onOpenHub: (tab: HubTabId) => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  miniBestScores: MiniBestScores;
  onStartMiniGame: (miniId: MiniGameId, vsAI: boolean) => void;
  onOpenSongWat: () => void;
}

export function GameCardIcon({ gameId, size = 'w-6 h-6' }: { gameId: GameId; size?: string }) {
  switch (gameId) {
    case 'chess':
      return <ChessPieceIcon type="k" color="w" className={size} />;
    case 'makruk':
      return <ChessPieceIcon type="mk" color="w" className={size} />;
    case 'makhot':
      return <ChessPieceIcon type="ck" color="w" className={size} />;
    case 'checkers':
      return <ChessPieceIcon type="cp" color="w" className={size} />;
    case 'othello':
      return <ChessPieceIcon type="od" color="b" className={size} />;
    case 'makneep':
      return <ChessPieceIcon type="st" color="w" className={size} />;
    case 'chess960':
      return <ChessPieceIcon type="n" color="w" className={size} />;
    case 'antichess':
      return <ChessPieceIcon type="q" color="b" className={size} />;
    case 'breakthrough':
      return <ChessPieceIcon type="p" color="w" className={size} />;
    case 'loa':
      return <ChessPieceIcon type="st" color="b" className={size} />;
  }
}

export function TitleOverlay({
  config,
  profile,
  isSignedIn,
  authBusy,
  readyQuestsCount,
  hasSavedMatch,
  savedGameName,
  savedMovesCount,
  playerName,
  onlineBusy,
  onlineError,
  onChangePlayerName,
  onChangeConfig,
  onStartGame,
  onResumeGame,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onCopyAppLink,
  onOpenHub,
  onSignInGoogle,
  onSignOut,
  miniBestScores,
  onStartMiniGame,
  onOpenSongWat,
}: TitleOverlayProps) {
  const [copied, setCopied] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [openRooms, setOpenRooms] = useState<OnlineRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [catalogCategory, setCatalogCategory] = useState<'board' | 'mini'>('board');
  const [selectedMiniId, setSelectedMiniId] = useState<MiniGameId>('connect4');
  const [miniVsAI, setMiniVsAI] = useState(true);

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    const list = await fetchOpenRooms();
    setOpenRooms(list);
    setLoadingRooms(false);
  }, []);

  useEffect(() => {
    if (config.mode !== 'online' || catalogCategory !== 'board') return;
    loadRooms();
    const timer = window.setInterval(loadRooms, 6000);
    return () => window.clearInterval(timer);
  }, [config.mode, catalogCategory, loadRooms]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT') return;
        e.preventDefault();
        if (catalogCategory === 'mini') {
          onStartMiniGame(selectedMiniId, miniVsAI);
        } else if (config.mode === 'online') {
          onCreateOnlineRoom();
        } else {
          onStartGame();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [catalogCategory, config.mode, miniVsAI, onCreateOnlineRoom, onStartGame, onStartMiniGame, selectedMiniId]);

  const activeMeta = GAME_CATALOG[config.gameId];
  const rank = getRankForRating(profile.rating);
  const levelInfo = computeLevelProgress(profile.xp);

  const selectGame = (gameId: GameId) => {
    const fallbackTheme = GAME_CATALOG[gameId].defaultTheme;
    const themeToUse = profile.unlockedSkins.includes(`board:${config.boardTheme}`)
      ? config.boardTheme
      : fallbackTheme;
    onChangeConfig({
      ...config,
      gameId,
      boardTheme: themeToUse,
    });
  };
  const setMode = (mode: ExtendedGameMode) => onChangeConfig({ ...config, mode });
  const setDifficulty = (difficulty: AIDifficulty) => onChangeConfig({ ...config, difficulty });
  const setSide = (playerSide: PlayerSideChoice) => onChangeConfig({ ...config, playerSide });
  const setTime = (timeControl: TimeControlKey) => onChangeConfig({ ...config, timeControl });
  const setTheme = (boardTheme: BoardTheme) => {
    if (!profile.unlockedSkins.includes(`board:${boardTheme}`)) {
      onOpenHub('shop');
      return;
    }
    onChangeConfig({ ...config, boardTheme });
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-7 lg:p-9">
      {/* Left/Side Panel leaving 60%+ live 3D board unobstructed */}
      <div className="my-auto w-full max-w-[475px] max-h-[92vh] overflow-y-auto thin-scroll pointer-events-auto rounded-2xl bg-[#0e1116]/94 border border-[#d4af53]/25 shadow-2xl p-5 sm:p-6">
        {/* Kingdom Player Strip & Google Cloud Sync */}
        <div className="p-3 rounded-xl bg-[#141923] border border-[#d4af53]/25 mb-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenHub('profile')}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
            >
              <span
                className="w-9 h-9 rounded-lg bg-[#1d2433] border border-[#d4af53]/35 flex items-center justify-center text-base shrink-0"
                style={{ color: rank.accentHex }}
              >
                {rank.emblem}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#f6f1e6] group-hover:text-[#f5d27a] truncate">
                  {profile.displayName}
                </div>
                <div className="text-[11px] font-mono-num text-[#b8b0a0] truncate">
                  {rank.nameEn} {profile.rating} · Lv.{levelInfo.level}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 text-xs font-mono-num font-bold text-[#fbbf24]">
                <Coins className="w-3.5 h-3.5" />
                <span>{profile.coins.toLocaleString()}</span>
              </div>
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  disabled={authBusy}
                  title="ออกจากระบบบัญชี Google"
                  className="p-1.5 rounded-lg bg-[#1b2230] hover:bg-[#252e42] border border-white/10 text-[#b8b0a0] hover:text-white cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  disabled={authBusy}
                  className="px-2.5 py-1 rounded-lg bg-[#232b3b] hover:bg-[#2e394e] border border-[#d4af53]/40 text-[11px] font-semibold text-[#f5d27a] cursor-pointer"
                >
                  {authBusy ? 'กำลังเข้าสู่ระบบ...' : 'ซิงก์ Google'}
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 h-1 rounded bg-white/8 overflow-hidden">
            <div
              className="h-full bg-[#d4af53]"
              style={{ width: `${levelInfo.progressPct}%` }}
            />
          </div>

          {/* 4-Way Platform Hub Tabs */}
          <div className="grid grid-cols-4 gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={() => onOpenHub('quests')}
              className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-[#1a202d] hover:bg-[#232b3d] border border-white/8 text-[11px] font-semibold text-[#f3efe6] cursor-pointer"
            >
              <Flame className="w-3 h-3 text-[#fb923c] shrink-0" />
              <span className="truncate">
                ภารกิจ{readyQuestsCount > 0 ? ` (${readyQuestsCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenHub('shop')}
              className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-[#1a202d] hover:bg-[#232b3d] border border-white/8 text-[11px] font-semibold text-[#f3efe6] cursor-pointer"
            >
              <Store className="w-3 h-3 text-[#fbbf24] shrink-0" />
              <span className="truncate">ร้านสกิน 3D</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenHub('arena')}
              className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-[#1a202d] hover:bg-[#232b3d] border border-white/8 text-[11px] font-semibold text-[#f3efe6] cursor-pointer"
            >
              <Swords className="w-3 h-3 text-[#38bdf8] shrink-0" />
              <span className="truncate">โจทย์ & บอส</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenHub('profile')}
              className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg bg-[#1a202d] hover:bg-[#232b3d] border border-white/8 text-[11px] font-semibold text-[#f3efe6] cursor-pointer"
            >
              <Trophy className="w-3 h-3 text-[#d4af53] shrink-0" />
              <span className="truncate">อันดับโลก</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenSongWat}
            className="mt-2 w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#24302d] hover:bg-[#2d3e3a] border border-[#56a88a]/45 text-xs font-semibold text-[#c9f0df] transition-colors cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5 text-[#5eead4] shrink-0" />
            <span>เดินเล่นถนนทรงวาด 3D · ลานเกมเมืองจริง</span>
          </button>
        </div>

        {/* Category Switcher: 10 Board Games vs 7 3D Mini-Games */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#141923] border border-white/10 mb-3.5">
          <button
            type="button"
            onClick={() => setCatalogCategory('board')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              catalogCategory === 'board'
                ? 'bg-[#d4af53] text-[#111318]'
                : 'text-[#c9c3b8] hover:text-white'
            }`}
          >
            <GameCardIcon gameId={config.gameId} size="w-4 h-4" />
            <span>หมากกระดาน ({GAME_ORDER.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setCatalogCategory('mini')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              catalogCategory === 'mini'
                ? 'bg-[#d4af53] text-[#111318]'
                : 'text-[#c9c3b8] hover:text-white'
            }`}
          >
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span>มินิเกม 3 มิติ ({MINI_GAME_ORDER.length} ใหม่)</span>
          </button>
        </div>

        {catalogCategory === 'mini' ? (
          <div className="space-y-3.5">
            <div className="flex items-center gap-3.5">
              <div
                className="w-10 h-10 rounded-xl bg-[#1a1f28] border border-[#d4af53]/35 flex items-center justify-center shrink-0"
                style={{ color: MINI_GAME_CATALOG[selectedMiniId].accentHex }}
              >
                <Gamepad2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-wide text-[#f6f1e6] leading-tight truncate">
                  {MINI_GAME_CATALOG[selectedMiniId].nameTh}
                </h1>
                <p className="text-xs text-[#b8b0a0] mt-0.5 truncate">
                  {MINI_GAME_CATALOG[selectedMiniId].subtitleTh}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#b8b0a0]">
                  เลือกมินิเกม 3D เล่นไว (30 วิ – 5 นาที)
                </label>
                <span className="text-[11px] font-mono-num text-[#d4af53]">
                  ใช้บัญชี & EXP ร่วมกัน
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {MINI_GAME_ORDER.map((id) => {
                  const m = MINI_GAME_CATALOG[id];
                  const selected = selectedMiniId === id;
                  const best = miniBestScores[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedMiniId(id)}
                      className={`flex flex-col gap-0.5 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#1f2532] border-[#d4af53] text-[#f6f1e6]'
                          : 'bg-[#151922] border-white/8 text-[#b4ada0] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span className="text-xs font-semibold truncate">{m.nameTh}</span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#8f897e] w-full">
                        <span>{m.durationLabel}</span>
                        {best !== undefined && (
                          <span className="font-mono-num text-[#34d399]">สถิติ: {best}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#9e978a] mt-2 leading-relaxed">
                {MINI_GAME_CATALOG[selectedMiniId].rulesSummaryTh}
              </p>
            </div>

            {MINI_GAME_CATALOG[selectedMiniId].supportsTwoPlayer ? (
              <div>
                <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
                  คู่แข่งขัน
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#151922] border border-white/8">
                  <button
                    type="button"
                    onClick={() => setMiniVsAI(true)}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      miniVsAI ? 'bg-[#d4af53] text-[#111318]' : 'text-[#c9c3b8] hover:text-white'
                    }`}
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>แข่งกับ AI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMiniVsAI(false)}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      !miniVsAI ? 'bg-[#d4af53] text-[#111318]' : 'text-[#c9c3b8] hover:text-white'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>เล่น 2 คน (เครื่องเดียว)</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-3 py-2.5 rounded-xl bg-[#141923] border border-white/10 text-xs text-[#b8b0a0] flex items-center justify-between">
                <span>โหมดทำลายสถิติส่วนบุคคล</span>
                <span className="font-mono-num text-[#fbbf24]">
                  {miniBestScores[selectedMiniId] !== undefined
                    ? `${MINI_GAME_CATALOG[selectedMiniId].scoreLabelTh}: ${miniBestScores[selectedMiniId]}`
                    : 'ยังไม่มีสถิติ'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => onStartMiniGame(selectedMiniId, miniVsAI)}
              className="w-full flex items-center justify-center gap-2.5 py-3 px-6 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] active:scale-[0.99] text-[#111318] font-bold text-base transition-all shadow-lg cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>เข้าเล่น {MINI_GAME_CATALOG[selectedMiniId].nameTh}</span>
            </button>
          </div>
        ) : (
        <>
        {/* Brand Emblem & Active Game Title */}
        <div className="flex items-center gap-3.5 mb-3">
          <div className="w-10 h-10 rounded-xl bg-[#1a1f28] border border-[#d4af53]/35 flex items-center justify-center shrink-0">
            <GameCardIcon gameId={config.gameId} size="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-wide text-[#f6f1e6] leading-tight truncate">
              คลังเกมกระดาน 3 มิติ
            </h1>
            <p className="text-xs text-[#b8b0a0] mt-0.5 truncate">
              {activeMeta.subtitleTh}
            </p>
          </div>
        </div>

        {/* 10-Game Selector Grid */}
        <div className="mb-3.5">
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-medium text-[#b8b0a0]">
              เลือกเกมกระดาน ({GAME_ORDER.length} เกม)
            </label>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {GAME_ORDER.map((id) => {
              const g = GAME_CATALOG[id];
              const selected = config.gameId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectGame(id)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1f2532] border-[#d4af53] text-[#f6f1e6]'
                      : 'bg-[#151922] border-white/8 text-[#b4ada0] hover:border-white/20 hover:text-white'
                  }`}
                >
                  <GameCardIcon gameId={id} size="w-5 h-5 shrink-0" />
                  <span className="text-xs font-semibold truncate">{g.nameTh}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#9e978a] mt-2 leading-relaxed">
            {activeMeta.rulesSummaryTh}
          </p>
        </div>

        <div className="h-px bg-white/10 my-3.5" />

        {/* Match Setup Controls */}
        <div className="space-y-3.5 text-sm">
          {/* 3-Way Mode Selector */}
          <div>
            <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
              รูปแบบการเล่น
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#151922] border border-white/8">
              <button
                type="button"
                onClick={() => setMode('ai')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.mode === 'ai'
                    ? 'bg-[#d4af53] text-[#111318]'
                    : 'text-[#c9c3b8] hover:text-white'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>เล่นกับ AI</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('local')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.mode === 'local'
                    ? 'bg-[#d4af53] text-[#111318]'
                    : 'text-[#c9c3b8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>เล่น 2 คน</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('online')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  config.mode === 'online'
                    ? 'bg-[#d4af53] text-[#111318]'
                    : 'text-[#c9c3b8] hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>ออนไลน์</span>
              </button>
            </div>
          </div>

          {/* Online Lobby Controls */}
          {config.mode === 'online' && (
            <div className="space-y-3 rounded-xl bg-[#141821] border border-[#d4af53]/25 p-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-[#b8b0a0] mb-1">
                    ชื่อผู้เล่นของคุณ
                  </label>
                  <input
                    type="text"
                    value={playerName}
                    maxLength={24}
                    onChange={(e) => onChangePlayerName(e.target.value)}
                    placeholder="กรอกชื่อ..."
                    className="w-full px-3 py-1.5 rounded-lg bg-[#0d1016] border border-white/12 focus:border-[#d4af53] outline-none text-xs text-[#f6f1e6] placeholder:text-[#6f6a60]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#b8b0a0] mb-1">
                    ฝั่งหมากเมื่อสร้างห้อง
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0d1016] border border-white/10">
                    {(
                      [
                        ['w', 'ขาว'],
                        ['b', 'ดำ'],
                        ['random', 'สุ่ม'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSide(val)}
                        className={`py-1 px-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          config.playerSide === val
                            ? 'bg-[#2a3140] text-[#f5d27a]'
                            : 'text-[#a8a194] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Join by Room Code */}
              <div>
                <label className="block text-[11px] font-medium text-[#b8b0a0] mb-1">
                  เข้าห้องด้วยรหัส 6 หลัก
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={roomCodeInput}
                    maxLength={8}
                    onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && roomCodeInput.trim().length >= 4) {
                        onJoinOnlineRoom(roomCodeInput.trim());
                      }
                    }}
                    placeholder="เช่น A7K9P2"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#0d1016] border border-white/12 focus:border-[#d4af53] outline-none text-xs font-mono-num uppercase tracking-wider text-[#f6f1e6] placeholder:text-[#6f6a60]"
                  />
                  <button
                    type="button"
                    disabled={onlineBusy || roomCodeInput.trim().length < 4}
                    onClick={() => onJoinOnlineRoom(roomCodeInput.trim())}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#232b3b] hover:bg-[#2d384d] disabled:opacity-45 border border-[#d4af53]/40 text-xs font-semibold text-[#f5d27a] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>เข้าห้อง</span>
                  </button>
                </div>
              </div>

              {/* Public Open Rooms */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-[#b8b0a0]">
                    ห้องที่เปิดรอคู่แข่ง ({openRooms.length})
                  </span>
                  <button
                    type="button"
                    onClick={loadRooms}
                    disabled={loadingRooms}
                    className="flex items-center gap-1 text-[11px] text-[#d4af53] hover:text-[#f5d27a] cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingRooms ? 'animate-spin' : ''}`} />
                    <span>รีเฟรช</span>
                  </button>
                </div>
                {openRooms.length === 0 ? (
                  <div className="py-2.5 px-3 rounded-lg bg-[#0d1016] border border-white/8 text-[11px] text-[#8a8377] text-center">
                    ยังไม่มีห้องเปิดสาธารณะ — กดสร้างห้องเพื่อรอเพื่อนได้ทันที
                  </div>
                ) : (
                  <div className="max-h-28 overflow-y-auto thin-scroll space-y-1.5">
                    {openRooms.map((rm) => (
                      <div
                        key={rm.code}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d1016] border border-white/10"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#f3efe6] truncate">
                            {GAME_CATALOG[rm.gameId]?.nameTh ?? rm.gameId}{' '}
                            <span className="font-mono-num text-[#d4af53]">#{rm.code}</span>
                          </div>
                          <div className="text-[10px] text-[#9b9488] truncate">
                            เจ้าห้อง: {rm.hostName} · {TIME_CONTROLS[rm.timeControl]?.label}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={onlineBusy}
                          onClick={() => onJoinOnlineRoom(rm.code)}
                          className="px-2.5 py-1 rounded-md bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          เข้าร่วม
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {onlineError && (
                <div className="px-3 py-2 rounded-lg bg-[#2a1619] border border-[#ef4444]/40 text-xs text-[#fca5a5]">
                  {onlineError}
                </div>
              )}
            </div>
          )}

          {/* AI Difficulty + Player Color */}
          {config.mode === 'ai' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
                  ระดับความยาก AI
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#151922] border border-white/8">
                  {(
                    [
                      ['beginner', 'ง่าย'],
                      ['intermediate', 'กลาง'],
                      ['grandmaster', 'เซียน'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDifficulty(val)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        config.difficulty === val
                          ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                          : 'text-[#a8a194] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
                  เลือกฝั่งหมาก
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#151922] border border-white/8">
                  {(
                    [
                      ['w', 'ขาว'],
                      ['b', 'ดำ'],
                      ['random', 'สุ่ม'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSide(val)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        config.playerSide === val
                          ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                          : 'text-[#a8a194] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Time Control */}
          <div>
            <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
              นาฬิกาจับเวลา
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#151922] border border-white/8">
              {(Object.keys(TIME_CONTROLS) as TimeControlKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTime(key)}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                    config.timeControl === key
                      ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                      : 'text-[#a8a194] hover:text-white'
                  }`}
                >
                  {TIME_CONTROLS[key].label}
                </button>
              ))}
            </div>
          </div>

          {/* Board Finish Swatches */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[#b8b0a0]">
                วัสดุกระดาน 3D
              </label>
              <button
                type="button"
                onClick={() => onOpenHub('shop')}
                className="text-[11px] text-[#d4af53] hover:text-[#f5d27a] cursor-pointer"
              >
                ปลดล็อกเพิ่มในร้านค้า
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((themeKey) => {
                const t = BOARD_THEMES[themeKey];
                const active = config.boardTheme === themeKey;
                const unlocked = profile.unlockedSkins.includes(`board:${themeKey}`);
                return (
                  <button
                    key={themeKey}
                    type="button"
                    onClick={() => setTheme(themeKey)}
                    className={`flex items-center gap-1.5 py-2 px-2 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1c222d] border-[#d4af53] text-[#f6f1e6]'
                        : unlocked
                          ? 'bg-[#151922] border-white/8 text-[#a8a194] hover:border-white/20'
                          : 'bg-[#12151d] border-white/6 text-[#756f64] hover:border-[#d4af53]/35'
                    }`}
                  >
                    <span className="flex w-3.5 h-3.5 rounded overflow-hidden shrink-0 border border-white/20">
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchLight }} />
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchDark }} />
                    </span>
                    <span className="truncate">{t.name}</span>
                    {!unlocked && <Lock className="w-3 h-3 shrink-0 ml-auto text-[#d4af53]/70" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Primary CTA & Resume / Share */}
        <div className="mt-5 space-y-2">
          {config.mode !== 'online' && hasSavedMatch && (
            <button
              type="button"
              onClick={onResumeGame}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-[#1b2434] hover:bg-[#232f44] border border-[#d4af53]/55 text-[#f7da86] font-semibold text-sm transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>
                เล่นต่อ{savedGameName ? ` (${savedGameName} · ` : ' ('}
                {savedMovesCount} ตา)
              </span>
            </button>
          )}

          {config.mode === 'online' ? (
            <button
              type="button"
              disabled={onlineBusy}
              onClick={onCreateOnlineRoom}
              className="w-full flex items-center justify-center gap-2.5 py-3 px-6 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] disabled:opacity-50 active:scale-[0.99] text-[#111318] font-bold text-base transition-all shadow-lg cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              <span>
                {onlineBusy ? 'กำลังสร้างห้อง...' : `สร้างห้องออนไลน์ · ${activeMeta.nameTh}`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartGame}
              className="w-full flex items-center justify-center gap-2.5 py-3 px-6 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] active:scale-[0.99] text-[#111318] font-bold text-base transition-all shadow-lg cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>เริ่มเล่น {activeMeta.nameTh}</span>
            </button>
          )}
        </div>
        </>
        )}

          <div className="mt-2.5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                onCopyAppLink();
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151922] hover:bg-[#1d2330] border border-white/10 text-xs font-medium text-[#d7d1c5] transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#34d399]" />
                  <span className="text-[#34d399]">คัดลอกลิ้งแล้ว</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-[#d4af53]" />
                  <span>คัดลอกลิ้งเข้าเล่น</span>
                </>
              )}
            </button>
            <PWAInstallButton />
          </div>

        <p className="mt-2.5 text-[11px] text-[#9b9488] text-center">
          Enter เริ่มเกม · ลากเมาส์หมุนกระดาน 360° · สกอร์ลซูม
        </p>
      </div>

      {/* Subtle bottom control hint bar */}
      <div className="hidden sm:flex items-center justify-center">
        <div className="px-4 py-1.5 rounded-lg bg-[#0e1116]/85 border border-white/10 text-xs text-[#b8b0a0]">
          คลิกหมากหรือช่องเป้าหมายเพื่อเดิน · ลากเพื่อหมุนมุมกล้อง · กด H ซ่อน/แสดงแผงควบคุม
        </div>
      </div>
    </div>
  );
}
