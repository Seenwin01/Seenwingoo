import { useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  History,
  Lightbulb,
  Link2,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
  X,
  Wifi,
  WifiOff,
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
}: GameHUDProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const meta = GAME_CATALOG[gameId];
  const isCountGame = meta.scoreMode === 'count';
  const isOnline = mode === 'online' && Boolean(onlineSnapshot);
  const isSpectator = isOnline && onlineSnapshot?.yourRole === 'spectator';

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

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top-Left Player Turn, Score & Clock Cluster */}
      <div className="absolute top-4 left-4 flex flex-col gap-2 pointer-events-auto max-w-[310px]">
        {/* Game Name & Online Room Header Line */}
        <div className="px-3 py-1.5 rounded-lg bg-[#0e1116]/90 border border-white/10 text-xs flex items-center justify-between gap-3">
          <span className="font-semibold text-[#f3efe6] truncate">{meta.nameTh}</span>
          {isOnline ? (
            <span className="flex items-center gap-1.5 text-[11px] font-mono-num text-[#d4af53] shrink-0">
              {onlineStatus === 'connected' ? (
                <Wifi className="w-3 h-3 text-[#34d399]" />
              ) : (
                <WifiOff className="w-3 h-3 text-[#f87171]" />
              )}
              <span>ห้อง {onlineSnapshot!.code}</span>
            </span>
          ) : (
            <span className="text-[11px] font-mono-num text-[#9e978a] shrink-0">
              ตาที่ {moves.length}
            </span>
          )}
        </div>

        {/* Waiting for Opponent Notice */}
        {waitingForOpponent && (
          <div className="px-3 py-2 rounded-lg bg-[#161c28]/95 border border-[#d4af53]/45 text-xs text-[#f3efe6] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold text-[#f5d27a]">รอคู่แข่งเข้าร่วมห้อง</div>
              <div className="text-[11px] text-[#b8b0a0]">
                รหัสห้อง: <strong className="font-mono-num text-white">{onlineSnapshot!.code}</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onCopyBoardLink();
                setCopiedLink(true);
                window.setTimeout(() => setCopiedLink(false), 2000);
              }}
              className="px-2.5 py-1 rounded-md bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? 'คัดลอกแล้ว' : 'เชิญเพื่อน'}
            </button>
          </div>
        )}

        {/* Black Card */}
        <div
          className={`flex items-center justify-between gap-4 px-3.5 py-2 rounded-xl border transition-colors ${
            turn === 'b'
              ? 'bg-[#171b24]/95 border-[#d4af53]/70 shadow-lg'
              : 'bg-[#0e1116]/88 border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3.5 h-3.5 rounded-sm bg-[#232023] border border-[#c7a454]/60 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#f3efe6] truncate">
                {blackLabel}
                {turn === 'b' && isAIThinking && ' · กำลังคิด...'}
                {isOnline &&
                  onlineSnapshot?.players.b &&
                  !onlineSnapshot.players.b.connected &&
                  ' · ออฟไลน์'}
              </div>
              {isCountGame ? (
                <div className="text-[11px] font-mono-num text-[#d4af53] mt-0.5">
                  หมากบนกระดาน: {pieceCounts.b} ตัว
                </div>
              ) : (
                <div className="flex items-center gap-0.5 min-h-[16px] mt-0.5">
                  {capturedByBlack.slice(0, 10).map((p, idx) => (
                    <ChessPieceIcon key={idx} type={p} color="w" className="w-3.5 h-3.5" />
                  ))}
                  {materialDiff < 0 && (
                    <span className="text-[11px] font-mono-num text-[#d4af53] ml-1">
                      +{Math.abs(materialDiff)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {isTimed && (
            <div
              className={`font-mono-num text-sm font-semibold px-2 py-0.5 rounded-md ${
                turn === 'b'
                  ? 'bg-[#d4af53]/15 text-[#f6d982]'
                  : 'text-[#a39d92]'
              }`}
            >
              {formatClock(clocks.b)}
            </div>
          )}
        </div>

        {/* White Card */}
        <div
          className={`flex items-center justify-between gap-4 px-3.5 py-2 rounded-xl border transition-colors ${
            turn === 'w'
              ? 'bg-[#171b24]/95 border-[#d4af53]/70 shadow-lg'
              : 'bg-[#0e1116]/88 border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3.5 h-3.5 rounded-sm bg-[#f2ead8] border border-[#8c7244] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#f3efe6] truncate">
                {whiteLabel}
                {turn === 'w' && isAIThinking && ' · กำลังคิด...'}
                {isOnline &&
                  onlineSnapshot?.players.w &&
                  !onlineSnapshot.players.w.connected &&
                  ' · ออฟไลน์'}
              </div>
              {isCountGame ? (
                <div className="text-[11px] font-mono-num text-[#d4af53] mt-0.5">
                  หมากบนกระดาน: {pieceCounts.w} ตัว
                </div>
              ) : (
                <div className="flex items-center gap-0.5 min-h-[16px] mt-0.5">
                  {capturedByWhite.slice(0, 10).map((p, idx) => (
                    <ChessPieceIcon key={idx} type={p} color="b" className="w-3.5 h-3.5" />
                  ))}
                  {materialDiff > 0 && (
                    <span className="text-[11px] font-mono-num text-[#d4af53] ml-1">
                      +{materialDiff}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {isTimed && (
            <div
              className={`font-mono-num text-sm font-semibold px-2 py-0.5 rounded-md ${
                turn === 'w'
                  ? 'bg-[#d4af53]/15 text-[#f6d982]'
                  : 'text-[#a39d92]'
              }`}
            >
              {formatClock(clocks.w)}
            </div>
          )}
        </div>

        {/* Turn / Check / Chain Jump Status Line */}
        <div className="px-3 py-1.5 rounded-lg bg-[#0e1116]/88 border border-white/10 text-xs flex items-center justify-between gap-3">
          <span className="text-[#c5beb2]">
            {isSpectator ? (
              <span>
                ผู้ชม · ตา <strong className="text-[#f6f1e6]">{turn === 'w' ? 'ขาว' : 'ดำ'}</strong>
              </span>
            ) : (
              <span>
                ตาเดิน: <strong className="text-[#f6f1e6]">{turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'}</strong>
                {isOnline && onlineSnapshot?.yourRole === turn && (
                  <span className="text-[#34d399] font-semibold"> (ตาคุณ)</span>
                )}
              </span>
            )}
          </span>
          {inCheck && (
            <span className="font-semibold text-[#fca5a5]">
              รุก (Check)!
            </span>
          )}
          {isChainJump && (
            <span className="font-semibold text-[#fbbf24]">
              กินต่อได้! เลือกช่องกระโดด
            </span>
          )}
        </div>

        {activePuzzle && (
          <div className="px-3 py-2 rounded-lg bg-[#141c2b]/95 border border-[#38bdf8]/45 text-xs space-y-1">
            <div className="font-bold text-[#93c5fd]">
              โจทย์: {activePuzzle.titleTh} ({puzzleStep}/{activePuzzle.solutionLine.length} ตา)
            </div>
            <div className="text-[11px] text-[#b8b0a0]">{activePuzzle.hintTh}</div>
            {puzzleFeedback && (
              <div className="text-[11px] font-semibold text-[#fbbf24]">{puzzleFeedback}</div>
            )}
          </div>
        )}

        {passNotice && (
          <div className="px-3 py-1.5 rounded-lg bg-[#1c2331]/95 border border-[#38bdf8]/45 text-xs text-[#93c5fd]">
            {passNotice}
          </div>
        )}
      </div>

      {/* Top-Right Compact Action Buttons & Slide-out Move History */}
      <div className="absolute top-4 right-4 flex items-center gap-2 pointer-events-auto">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={() => {
            onCopyBoardLink();
            setCopiedLink(true);
            window.setTimeout(() => setCopiedLink(false), 2000);
          }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1116]/90 border border-white/12 hover:border-[#d4af53]/50 text-xs font-medium text-[#e9e3d7] transition-colors whitespace-nowrap cursor-pointer"
          title={isOnline ? 'คัดลอกลิ้งเชิญเข้าห้องออนไลน์' : 'คัดลอกลิ้งตำแหน่งกระดานปัจจุบัน'}
        >
          {copiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#34d399]" />
              <span className="text-[#34d399] hidden sm:inline">คัดลอกแล้ว</span>
            </>
          ) : (
            <>
              <Link2 className="w-3.5 h-3.5 text-[#d4af53]" />
              <span className="hidden sm:inline">{isOnline ? 'ลิ้งเชิญ' : 'แชร์ลิ้ง'}</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => setHistoryOpen((prev) => !prev)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1116]/90 border border-white/12 hover:border-[#d4af53]/50 text-xs font-medium text-[#e9e3d7] transition-colors whitespace-nowrap cursor-pointer"
        >
          <History className="w-3.5 h-3.5 text-[#d4af53]" />
          <span>บันทึกการเดิน ({moves.length})</span>
        </button>
        <button
          type="button"
          onClick={onBackToMenu}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1116]/90 border border-white/12 hover:border-white/30 text-xs font-medium text-[#c8c2b6] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          title="เปลี่ยนเกม / ออกจากห้อง"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{isOnline ? 'ออกห้อง' : 'เปลี่ยนเกม'}</span>
        </button>
      </div>

      {/* Collapsible Move History Drawer */}
      {historyOpen && (
        <div className="absolute top-16 right-4 w-64 max-h-[52vh] flex flex-col rounded-xl bg-[#0e1116]/95 border border-white/12 shadow-2xl pointer-events-auto overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
            <span className="text-xs font-semibold text-[#f3efe6]">บันทึกการเดิน</span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="text-[#a39d92] hover:text-white cursor-pointer"
              aria-label="ปิดบันทึกการเดิน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto thin-scroll p-2 space-y-1 text-xs font-mono-num">
            {pairedMoves.length === 0 ? (
              <div className="py-6 text-center text-[#8f897e] font-sans">
                ยังไม่มีการเดินหมาก
              </div>
            ) : (
              pairedMoves.map((row) => (
                <div
                  key={row.num}
                  className="grid grid-cols-[26px_1fr_1fr] items-center gap-1 px-2 py-1 rounded bg-white/[0.02]"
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

      {/* Unified Collapsible Bottom Control Dock */}
      <div
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center transition-transform duration-200 ease-out pointer-events-auto ${
          dockCollapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
        }`}
        style={{ maxWidth: 'min(940px, 95vw)' }}
      >
        <button
          type="button"
          onClick={onToggleDock}
          className="flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#0e1116]/92 border border-b-0 border-white/12 text-[11px] font-medium text-[#c8c2b6] hover:text-white cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'แสดงแผงควบคุม (H)' : 'ซ่อนแผงควบคุม (H)'}</span>
        </button>

        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 px-3.5 py-2.5 rounded-2xl bg-[#0e1116]/94 border border-[#d4af53]/25 shadow-2xl">
          {/* Camera View Presets */}
          <div className="flex items-center gap-1 bg-[#161b24] p-1 rounded-xl border border-white/8">
            <Camera className="w-3.5 h-3.5 text-[#d4af53] ml-1.5 mr-1 hidden sm:block" />
            {(
              [
                ['classic', '3D'],
                ['top', 'ด้านบน'],
                ['white', 'ขาว'],
                ['black', 'ดำ'],
                ['orbit', 'หมุน'],
              ] as Array<[CameraPreset, string]>
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => onCameraPreset(preset)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  cameraPreset === preset
                    ? 'bg-[#d4af53] text-[#111318] font-semibold'
                    : 'text-[#bdb6aa] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="hidden sm:block w-px h-6 bg-white/10" />

          {/* Board Material Swatches */}
          <div className="flex items-center gap-1.5" aria-label="เลือกพื้นผิวกระดาน">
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
                    className={`w-6 h-6 rounded-lg overflow-hidden border transition-transform cursor-pointer ${
                      active ? 'border-[#f5d27a] scale-110' : 'border-white/20 opacity-75 hover:opacity-100'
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

          <div className="hidden sm:block w-px h-6 bg-white/10" />

          {/* Gameplay Actions */}
          <div className="flex items-center gap-1.5">
            {!isOnline && (
              <>
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo || isAIThinking}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161b24] border border-white/10 hover:border-white/25 disabled:opacity-40 text-xs font-medium text-[#e9e3d7] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  title="เดินย้อนกลับ"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>ย้อนกลับ</span>
                </button>

                <button
                  type="button"
                  onClick={onHint}
                  disabled={isAIThinking}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161b24] border border-white/10 hover:border-[#38bdf8]/50 disabled:opacity-40 text-xs font-medium text-[#93c5fd] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                  title="แนะนำตาเดินที่ดีที่สุด"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>แนะนำ</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onToggleMute}
              className="p-1.5 rounded-lg bg-[#161b24] border border-white/10 hover:border-white/25 text-[#d7d1c5] cursor-pointer"
              title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
              aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#f87171]" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {!isSpectator && (
              <button
                type="button"
                onClick={onResign}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2a1619] border border-[#ef4444]/35 hover:border-[#ef4444]/70 text-xs font-medium text-[#fca5a5] whitespace-nowrap cursor-pointer"
                title="ยอมแพ้ในกระดานนี้"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>ยอมแพ้</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
