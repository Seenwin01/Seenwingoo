import { useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  History,
  Lightbulb,
  Link2,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { Color } from 'chess.js';
import {
  GAME_CATALOG,
  type BoardTheme,
  type CameraPreset,
  type ExtendedGameMode,
  type GameId,
  type OnlineRoomSnapshot,
  type UnifiedMoveRecord,
  type UnifiedPieceCode,
} from '../types/boardGame.ts';
import { BOARD_THEMES } from '../types/chess.ts';
import type { OnlineConnectionStatus } from '../net/onlineClient.ts';
import type { BossOpponentDef, ChessPuzzleDef } from '../types/progression.ts';
import { ChessPieceIcon } from './ChessPieceIcon.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface GameHUDProps {
  gameId: GameId;
  turn: Color;
  inCheck: boolean;
  isChainJump: boolean;
  passNotice: string | null;
  isAIThinking: boolean;
  mode: ExtendedGameMode;
  humanSide: Color;
  clocks: { w: number; b: number };
  isTimed: boolean;
  capturedByWhite: UnifiedPieceCode[];
  capturedByBlack: UnifiedPieceCode[];
  materialDiff: number;
  pieceCounts: { w: number; b: number };
  moves: UnifiedMoveRecord[];
  canUndo: boolean;
  cameraPreset: CameraPreset;
  boardTheme: BoardTheme;
  unlockedSkins?: string[];
  activeBoss?: BossOpponentDef | null;
  activePuzzle?: ChessPuzzleDef | null;
  puzzleStep?: number;
  puzzleFeedback?: string | null;
  muted: boolean;
  dockCollapsed: boolean;
  onlineSnapshot?: OnlineRoomSnapshot | null;
  onlineStatus?: OnlineConnectionStatus;
  onToggleDock: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onBoardTheme: (theme: BoardTheme) => void;
  onUndo: () => void;
  onHint: () => void;
  onToggleMute: () => void;
  onResign: () => void;
  onBackToMenu: () => void;
  onCopyBoardLink: () => void;
  boardLocked: boolean;
  onToggleBoardLock: () => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function GameHUD({
  gameId,
  turn,
  inCheck,
  isChainJump,
  passNotice,
  isAIThinking,
  mode,
  humanSide,
  clocks,
  isTimed,
  capturedByWhite,
  capturedByBlack,
  materialDiff,
  pieceCounts,
  moves,
  canUndo,
  cameraPreset,
  boardTheme,
  unlockedSkins,
  activeBoss,
  activePuzzle,
  puzzleStep = 0,
  puzzleFeedback,
  muted,
  dockCollapsed,
  onlineSnapshot,
  onlineStatus = 'connected',
  onToggleDock,
  onCameraPreset,
  onBoardTheme,
  onUndo,
  onHint,
  onToggleMute,
  onResign,
  onBackToMenu,
  onCopyBoardLink,
  boardLocked,
  onToggleBoardLock,
}: GameHUDProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const meta = GAME_CATALOG[gameId];
  const isCountGame = meta.scoreMode === 'count';
  const isOnline = mode === 'online' && Boolean(onlineSnapshot);
  const isSpectator = isOnline && onlineSnapshot?.yourRole === 'spectator';
  const drawerOpen = !dockCollapsed;

  // Pair moves into full-move rows
  const pairedMoves: Array<{ num: number; w?: UnifiedMoveRecord; b?: UnifiedMoveRecord }> = [];
  for (let i = 0; i < moves.length; i += 2) {
    pairedMoves.push({
      num: Math.floor(i / 2) + 1,
      w: moves[i],
      b: moves[i + 1],
    });
  }

  const whiteLabel = isOnline
    ? `${onlineSnapshot!.players.w?.name ?? 'รอผู้เล่นขาว...'}${
        onlineSnapshot!.yourRole === 'w' ? ' (คุณ)' : ''
      }`
    : mode === 'boss' && activeBoss
      ? humanSide === 'w'
        ? 'คุณ (ขาว)'
        : activeBoss.nameTh
      : mode === 'ai'
        ? humanSide === 'w'
          ? 'คุณ (ขาว)'
          : 'AI (ขาว)'
        : mode === 'puzzle'
          ? 'ผู้ท้าชิง (ขาว)'
          : 'ผู้เล่นขาว';

  const blackLabel = isOnline
    ? `${onlineSnapshot!.players.b?.name ?? 'รอผู้เล่นดำ...'}${
        onlineSnapshot!.yourRole === 'b' ? ' (คุณ)' : ''
      }`
    : mode === 'boss' && activeBoss
      ? humanSide === 'b'
        ? 'คุณ (ดำ)'
        : `${activeBoss.nameTh} (${activeBoss.ratingLabel})`
      : mode === 'ai'
        ? humanSide === 'b'
          ? 'คุณ (ดำ)'
          : 'AI (ดำ)'
        : mode === 'puzzle'
          ? 'ค่ายกลปริศนา (ดำ)'
          : 'ผู้เล่นดำ';

  const waitingForOpponent =
    isOnline && (!onlineSnapshot?.players.w || !onlineSnapshot?.players.b);

  const handleCopyLink = () => {
    onCopyBoardLink();
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Minimal Edge-Hugging Top Status Strip (never blocks the 3D board) */}
      <div
        className="absolute left-0 right-0 flex items-center justify-between gap-2 px-2.5 sm:px-3.5 pointer-events-none"
        style={{ top: 'max(0.45rem, env(safe-area-inset-top))' }}
      >
        {/* Ultra-compact left turn / score indicator */}
        <div className="pointer-events-auto flex items-center gap-2 sm:gap-3 px-2.5 py-1 rounded-lg bg-[#0c0f15]/88 border border-white/10 text-[11px] sm:text-xs shadow-lg max-w-[78vw] overflow-hidden">
          <span className="font-semibold text-[#f3efe6] whitespace-nowrap truncate max-w-[110px] sm:max-w-none">
            {meta.nameTh}
          </span>
          <span className="text-white/20" aria-hidden="true">
            ·
          </span>
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span
              className={`w-2.5 h-2.5 rounded-[3px] border shrink-0 ${
                turn === 'w'
                  ? 'bg-[#f6eedb] border-[#8c7244]'
                  : 'bg-[#1d212b] border-[#d4af53]'
              }`}
              aria-hidden="true"
            />
            <span className="font-medium text-[#f5efe2]">
              {isSpectator
                ? `ตา${turn === 'w' ? 'ขาว' : 'ดำ'}`
                : turn === 'w'
                  ? 'ขาว'
                  : 'ดำ'}
              {isOnline && onlineSnapshot?.yourRole === turn && (
                <span className="text-[#34d399] font-semibold"> (คุณ)</span>
              )}
              {isAIThinking && <span className="text-[#d4af53]"> · คิด...</span>}
            </span>
          </div>

          {isTimed && (
            <>
              <span className="text-white/20 hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span
                className={`font-mono-num text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 ${
                  turn === 'w' ? 'text-[#f6d982]' : 'text-[#b8b0a0]'
                }`}
              >
                {formatClock(clocks.w)}
              </span>
              <span className="text-white/25">/</span>
              <span
                className={`font-mono-num text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 ${
                  turn === 'b' ? 'text-[#f6d982]' : 'text-[#b8b0a0]'
                }`}
              >
                {formatClock(clocks.b)}
              </span>
            </>
          )}

          {isCountGame && (
            <>
              <span className="text-white/20" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-num text-[#d4af53] whitespace-nowrap shrink-0">
                {pieceCounts.w}:{pieceCounts.b}
              </span>
            </>
          )}

          {isOnline && (
            <>
              <span className="text-white/20 hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="flex items-center gap-1 font-mono-num text-[11px] text-[#d4af53] shrink-0">
                {onlineStatus === 'connected' ? (
                  <Wifi className="w-3 h-3 text-[#34d399]" />
                ) : (
                  <WifiOff className="w-3 h-3 text-[#f87171]" />
                )}
                <span>{onlineSnapshot!.code}</span>
              </span>
            </>
          )}
        </div>

        {/* Tiny top-right contextual notices (Check / Chain Jump / Waiting) */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {inCheck && (
            <span className="px-2 py-1 rounded-lg bg-[#3b1218]/92 border border-[#ef4444]/60 text-[11px] font-bold text-[#fca5a5] whitespace-nowrap">
              รุก!
            </span>
          )}
          {isChainJump && (
            <span className="px-2 py-1 rounded-lg bg-[#3a260a]/92 border border-[#f59e0b]/60 text-[11px] font-bold text-[#fde68a] whitespace-nowrap">
              กินต่อได้
            </span>
          )}
          {waitingForOpponent && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="px-2.5 py-1 rounded-lg bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-[11px] font-bold whitespace-nowrap cursor-pointer"
            >
              {copiedLink ? 'คัดลอกแล้ว' : 'เชิญเพื่อน'}
            </button>
          )}
        </div>
      </div>

      {/* Transient non-blocking notices tucked just below top strip */}
      {(passNotice || activePuzzle) && (
        <div
          className="absolute left-2.5 sm:left-3.5 flex flex-col gap-1.5 pointer-events-none max-w-[min(320px,82vw)]"
          style={{ top: 'calc(max(0.45rem, env(safe-area-inset-top)) + 2.35rem)' }}
        >
          {activePuzzle && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[#121926]/92 border border-[#38bdf8]/40 text-[11px] leading-snug">
              <div className="font-semibold text-[#93c5fd]">
                {activePuzzle.titleTh} ({puzzleStep}/{activePuzzle.solutionLine.length})
              </div>
              <div className="text-[#c5beb2]">{puzzleFeedback ?? activePuzzle.hintTh}</div>
            </div>
          )}
          {passNotice && (
            <div className="px-2.5 py-1 rounded-lg bg-[#161f2e]/92 border border-[#38bdf8]/45 text-[11px] text-[#93c5fd]">
              {passNotice}
            </div>
          )}
        </div>
      )}

      {/* Slim Floating Right-Edge Quick Rail (tucked strictly against the side edge, unobstructed center) */}
      <div
        className={`fixed top-1/2 -translate-y-1/2 z-20 flex flex-col items-stretch gap-1.5 transition-opacity duration-200 pointer-events-auto ${
          drawerOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        style={{ right: 'max(0.3rem, env(safe-area-inset-right))' }}
      >
        <button
          type="button"
          onClick={onToggleDock}
          title="เปิดแผงควบคุม (H)"
          aria-label="เปิดแผงควบคุม"
          className="flex flex-col items-center justify-center gap-0.5 w-10 sm:w-11 py-2.5 rounded-xl bg-[#0e1116]/88 border border-[#d4af53]/40 text-[#f3efe6] hover:border-[#d4af53] hover:bg-[#161b24] shadow-xl cursor-pointer transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-[#d4af53]" />
          <SlidersHorizontal className="w-4 h-4 text-[#f5d27a]" />
          <span className="text-[9px] font-semibold text-[#cfc8ba] whitespace-nowrap">เมนู</span>
        </button>

        <button
          type="button"
          onClick={() => onCameraPreset(cameraPreset === 'top' ? 'classic' : 'top')}
          title={cameraPreset === 'top' ? 'สลับเป็นมุมมอง 3 มิติ' : 'สลับเป็นมุมมองด้านบน'}
          aria-label={cameraPreset === 'top' ? 'มุมมอง 3D' : 'มุมมองด้านบน'}
          className={`flex flex-col items-center justify-center gap-0.5 w-10 sm:w-11 py-2 rounded-xl border shadow-lg cursor-pointer transition-colors ${
            cameraPreset === 'top'
              ? 'bg-[#d4af53] border-[#f5d27a] text-[#111318]'
              : 'bg-[#0e1116]/86 border-white/15 text-[#e6dfd3] hover:border-[#d4af53]/60'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          <span className="text-[9px] font-bold whitespace-nowrap">
            {cameraPreset === 'top' ? '3D' : 'ด้านบน'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleBoardLock}
          title={boardLocked ? 'ปลดล็อคกระดาน (L)' : 'ล็อคกระดานไม่ให้ขยับ (L)'}
          aria-pressed={boardLocked}
          aria-label={boardLocked ? 'ปลดล็อคกระดาน' : 'ล็อคกระดาน'}
          className={`flex flex-col items-center justify-center gap-0.5 w-10 sm:w-11 py-2 rounded-xl border shadow-lg cursor-pointer transition-colors ${
            boardLocked
              ? 'bg-[#3b2714]/95 border-[#f59e0b]/80 text-[#fcd34d]'
              : 'bg-[#0e1116]/86 border-white/15 text-[#e6dfd3] hover:border-[#d4af53]/60'
          }`}
        >
          {boardLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          <span className="text-[9px] font-bold whitespace-nowrap">
            {boardLocked ? 'ล็อคอยู่' : 'ล็อค'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
          className="flex items-center justify-center w-10 sm:w-11 h-9 rounded-xl bg-[#0e1116]/86 border border-white/15 hover:border-white/35 text-[#d7d1c5] shadow-lg cursor-pointer transition-colors"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-[#f87171]" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Collapsible Right-Side Control Drawer (slides neatly from right edge, zero backdrop blur) */}
      <aside
        aria-hidden={!drawerOpen}
        className={`fixed top-0 right-0 bottom-0 z-30 w-[min(290px,84vw)] bg-[#0d1016]/96 border-l border-[#d4af53]/25 shadow-2xl flex flex-col transition-transform duration-200 ease-out pointer-events-auto ${
          drawerOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
          paddingLeft: '0.85rem',
        }}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#f6f1e6] truncate">{meta.nameTh}</div>
            <div className="text-[11px] text-[#a59f92]">
              {isOnline ? `ห้องออนไลน์ ${onlineSnapshot!.code}` : `ตาเดินที่ ${moves.length}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleDock}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161b24] border border-white/10 hover:border-white/30 text-[11px] font-medium text-[#d7d1c5] cursor-pointer whitespace-nowrap"
            title="ซ่อนแผงด้านข้าง (H)"
          >
            <span>ซ่อน</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Scrollable Drawer Body */}
        <div className="flex-1 overflow-y-auto thin-scroll py-3 space-y-4">
          {/* Players & Score Cards */}
          <div className="space-y-2">
            {/* Black */}
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                turn === 'b'
                  ? 'bg-[#171c26] border-[#d4af53]/70'
                  : 'bg-[#12161f] border-white/8'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-3 h-3 rounded-sm bg-[#1f232d] border border-[#c7a454]/70 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#f3efe6] truncate">{blackLabel}</div>
                  {isCountGame ? (
                    <div className="text-[11px] font-mono-num text-[#d4af53]">
                      หมาก {pieceCounts.b} ตัว
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5 min-h-[14px] mt-0.5">
                      {capturedByBlack.slice(0, 8).map((p, idx) => (
                        <ChessPieceIcon key={idx} type={p} color="w" className="w-3 h-3" />
                      ))}
                      {materialDiff < 0 && (
                        <span className="text-[10px] font-mono-num text-[#d4af53] ml-1">
                          +{Math.abs(materialDiff)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {isTimed && (
                <span
                  className={`font-mono-num text-xs font-semibold ${
                    turn === 'b' ? 'text-[#f6d982]' : 'text-[#9e978a]'
                  }`}
                >
                  {formatClock(clocks.b)}
                </span>
              )}
            </div>

            {/* White */}
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                turn === 'w'
                  ? 'bg-[#171c26] border-[#d4af53]/70'
                  : 'bg-[#12161f] border-white/8'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-3 h-3 rounded-sm bg-[#f5edda] border border-[#8c7244] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#f3efe6] truncate">{whiteLabel}</div>
                  {isCountGame ? (
                    <div className="text-[11px] font-mono-num text-[#d4af53]">
                      หมาก {pieceCounts.w} ตัว
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5 min-h-[14px] mt-0.5">
                      {capturedByWhite.slice(0, 8).map((p, idx) => (
                        <ChessPieceIcon key={idx} type={p} color="b" className="w-3 h-3" />
                      ))}
                      {materialDiff > 0 && (
                        <span className="text-[10px] font-mono-num text-[#d4af53] ml-1">
                          +{materialDiff}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {isTimed && (
                <span
                  className={`font-mono-num text-xs font-semibold ${
                    turn === 'w' ? 'text-[#f6d982]' : 'text-[#9e978a]'
                  }`}
                >
                  {formatClock(clocks.w)}
                </span>
              )}
            </div>
          </div>

          {/* Camera Views & Board Lock */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[#b8b0a0]">มุมมองกล้อง</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['classic', '3D'],
                  ['top', 'ด้านบน'],
                  ['orbit', 'หมุน'],
                  ['white', 'ฝั่งขาว'],
                  ['black', 'ฝั่งดำ'],
                ] as Array<[CameraPreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onCameraPreset(preset)}
                  className={`py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    cameraPreset === preset
                      ? 'bg-[#d4af53] border-[#f5d27a] text-[#111318] font-bold'
                      : 'bg-[#161b24] border-white/10 text-[#d7d1c5] hover:border-[#d4af53]/50'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={onToggleBoardLock}
                aria-pressed={boardLocked}
                className={`flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  boardLocked
                    ? 'bg-[#3b2714] border-[#f59e0b]/80 text-[#fcd34d]'
                    : 'bg-[#161b24] border-white/10 text-[#d7d1c5] hover:border-[#d4af53]/50'
                }`}
              >
                {boardLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{boardLocked ? 'ล็อคอยู่' : 'ล็อค'}</span>
              </button>
            </div>
          </div>

          {/* Board Theme Swatches */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[#b8b0a0]">พื้นผิวกระดาน</div>
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(BOARD_THEMES) as BoardTheme[])
                .filter((key) => !unlockedSkins || unlockedSkins.includes(`board:${key}`))
                .map((key) => {
                  const t = BOARD_THEMES[key];
                  const active = boardTheme === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onBoardTheme(key)}
                      title={t.name}
                      className={`w-8 h-8 rounded-lg overflow-hidden border transition-transform cursor-pointer ${
                        active
                          ? 'border-[#f5d27a] scale-105'
                          : 'border-white/20 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span className="flex w-full h-full">
                        <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchLight }} />
                        <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchDark }} />
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Gameplay Actions */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[#b8b0a0]">เครื่องมือ</div>
            <div className="grid grid-cols-2 gap-1.5">
              {!isOnline && (
                <>
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo || isAIThinking}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#161b24] border border-white/10 hover:border-white/25 disabled:opacity-40 text-xs font-medium text-[#e9e3d7] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>ย้อนกลับ</span>
                  </button>

                  <button
                    type="button"
                    onClick={onHint}
                    disabled={isAIThinking}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#161b24] border border-white/10 hover:border-[#38bdf8]/50 disabled:opacity-40 text-xs font-medium text-[#93c5fd] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>แนะนำ</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onToggleMute}
                className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#161b24] border border-white/10 hover:border-white/25 text-xs font-medium text-[#e9e3d7] whitespace-nowrap cursor-pointer"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[#f87171]" />
                    <span>เปิดเสียง</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>ปิดเสียง</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopyLink}
                className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#161b24] border border-white/10 hover:border-[#d4af53]/50 text-xs font-medium text-[#e9e3d7] whitespace-nowrap cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#34d399]" />
                    <span className="text-[#34d399]">คัดลอกแล้ว</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-[#d4af53]" />
                    <span>{isOnline ? 'ลิ้งเชิญ' : 'แชร์ลิ้ง'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setHistoryOpen((prev) => !prev)}
                className={`col-span-2 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer ${
                  historyOpen
                    ? 'bg-[#1f2634] border-[#d4af53]/60 text-[#f6d982]'
                    : 'bg-[#161b24] border-white/10 text-[#e9e3d7] hover:border-[#d4af53]/40'
                }`}
              >
                <History className="w-3.5 h-3.5 text-[#d4af53]" />
                <span>บันทึกการเดิน ({moves.length})</span>
              </button>
            </div>
          </div>

          {/* Inline Move History List */}
          {historyOpen && (
            <div className="rounded-xl bg-[#12161f] border border-white/10 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 border-b border-white/8">
                <span className="text-[11px] font-semibold text-[#f3efe6]">บันทึกการเดิน</span>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="text-[#9e978a] hover:text-white cursor-pointer"
                  aria-label="ปิดบันทึกการเดิน"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto thin-scroll p-2 space-y-1 text-xs font-mono-num">
                {pairedMoves.length === 0 ? (
                  <div className="py-4 text-center text-[#8f897e] font-sans text-[11px]">
                    ยังไม่มีการเดินหมาก
                  </div>
                ) : (
                  pairedMoves.map((row) => (
                    <div
                      key={row.num}
                      className="grid grid-cols-[24px_1fr_1fr] items-center gap-1 px-2 py-0.5 rounded bg-white/[0.02]"
                    >
                      <span className="text-[#857f74]">{row.num}.</span>
                      <span className="text-[#f4efe4] truncate">{row.w?.notation ?? ''}</span>
                      <span className="text-[#cbc4b8] truncate">{row.b?.notation ?? ''}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <div className="pt-1 flex justify-center">
            <PWAInstallButton compact />
          </div>
        </div>

        {/* Drawer Footer Actions */}
        <div className="pt-3 border-t border-white/10 flex flex-col gap-1.5">
          {!isSpectator && (
            <button
              type="button"
              onClick={onResign}
              className="flex items-center justify-center gap-1.5 w-full py-2 rounded-lg bg-[#2a1619] border border-[#ef4444]/35 hover:border-[#ef4444]/70 text-xs font-semibold text-[#fca5a5] whitespace-nowrap cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>ยอมแพ้กระดานนี้</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToMenu}
            className="flex items-center justify-center gap-1.5 w-full py-2 rounded-lg bg-[#161b24] border border-white/12 hover:border-white/30 text-xs font-medium text-[#d7d1c5] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isOnline ? 'ออกจากห้อง' : 'เปลี่ยนเกม / หน้าหลัก'}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
