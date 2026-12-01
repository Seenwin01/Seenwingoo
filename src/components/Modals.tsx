import { useEffect, useState } from 'react';
import {
  RotateCcw,
  Trophy,
  Scale,
  Home,
  Brain,
  Sparkles,
  Loader2,
  Coins,
  TrendingUp,
} from 'lucide-react';
import type { Color, PieceSymbol } from 'chess.js';
import type { PendingPromotion } from '../types/chess.ts';
import { GAME_CATALOG, type UnifiedGameOverState, type UnifiedMoveRecord } from '../types/boardGame.ts';
import type { AnyGameId } from '../types/miniGame.ts';
import type { AiCoachResponse, MatchRewardSummary } from '../types/progression.ts';
import { ChessPieceIcon } from './ChessPieceIcon.tsx';

interface PromotionModalProps {
  pending: PendingPromotion;
  allowKing?: boolean;
  onSelect: (piece: Exclude<PieceSymbol, 'p'>) => void;
}

const BASE_PROMO_OPTIONS: Array<{ piece: Exclude<PieceSymbol, 'p'>; label: string }> = [
  { piece: 'q', label: 'ควีน (Queen)' },
  { piece: 'r', label: 'เรือ (Rook)' },
  { piece: 'b', label: 'บิชอป (Bishop)' },
  { piece: 'n', label: 'ม้า (Knight)' },
];

export function PromotionModal({ pending, allowKing = false, onSelect }: PromotionModalProps) {
  const options = allowKing
    ? [...BASE_PROMO_OPTIONS, { piece: 'k' as const, label: 'คิง (King)' }]
    : BASE_PROMO_OPTIONS;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#11151d] border border-[#d4af53]/45 p-6 shadow-2xl">
        <h2 className="font-display text-lg font-bold text-[#f6f1e6] text-center">
          เลื่อนขั้นเบี้ย (Promotion)
        </h2>
        <p className="text-xs text-[#b5aea0] text-center mt-1 mb-5">
          เลือกหมากที่ต้องการเปลี่ยนบนช่อง {pending.to.toUpperCase()}
        </p>

        <div className={`grid ${allowKing ? 'grid-cols-3' : 'grid-cols-2'} gap-3`}>
          {options.map((opt) => (
            <button
              key={opt.piece}
              type="button"
              onClick={() => onSelect(opt.piece)}
              className="flex flex-col items-center gap-2 p-3 rounded-xl bg-[#191f2b] hover:bg-[#232b3b] border border-white/10 hover:border-[#d4af53] transition-colors cursor-pointer"
            >
              <ChessPieceIcon type={opt.piece} color={pending.color} className="w-10 h-10" />
              <span className="text-[11px] font-semibold text-[#f3efe6] text-center">
                {opt.label}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface GameOverModalProps {
  result: UnifiedGameOverState;
  gameId: AnyGameId;
  playerSide: Color;
  moves: UnifiedMoveRecord[];
  rewardSummary?: MatchRewardSummary | null;
  isOnline?: boolean;
  yourRole?: Color | 'spectator';
  rematchVotes?: Color[];
  onPlayAgain: () => void;
  onRequestRematch?: () => void;
  onBackToMenu: () => void;
}

export function GameOverModal({
  result,
  gameId,
  playerSide,
  moves,
  rewardSummary,
  isOnline = false,
  yourRole = 'w',
  rematchVotes = [],
  onPlayAgain,
  onRequestRematch,
  onBackToMenu,
}: GameOverModalProps) {
  const [coachLoading, setCoachLoading] = useState(false);
  // AI Coach is only offered when the server reports it is configured.
  const [coachAvailable, setCoachAvailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((h: { aiCoachReady?: boolean } | null) => {
        if (!cancelled) setCoachAvailable(Boolean(h?.aiCoachReady));
      })
      .catch(() => {
        if (!cancelled) setCoachAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [coachReport, setCoachReport] = useState<AiCoachResponse | null>(null);

  const isBoardGame = gameId in GAME_CATALOG;
  const isDraw = result.winner === 'draw';
  const winnerLabel = isBoardGame
    ? result.winner === 'w'
      ? 'ฝ่ายขาวชนะ'
      : result.winner === 'b'
        ? 'ฝ่ายดำชนะ'
        : 'เสมอกัน'
    : result.winner === 'w'
      ? 'จบเกม — ชัยชนะ!'
      : result.winner === 'b'
        ? 'จบเกม — พ่ายแพ้'
        : 'จบเกม — เสมอกัน';

  const hasVotedRematch =
    isOnline && (yourRole === 'w' || yourRole === 'b') && rematchVotes.includes(yourRole);

  const handleAnalyzeMatch = async () => {
    setCoachLoading(true);
    setCoachError(null);
    const side = isOnline && (yourRole === 'w' || yourRole === 'b') ? yourRole : playerSide;
    const outcome =
      result.winner === 'draw' ? 'draw' : result.winner === side ? 'win' : 'loss';

    try {
      const resp = await fetch('/api/ai-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId,
          outcome,
          playerSide: side,
          totalMoves: result.totalMoves,
          moves: moves.map((m) => m.notation),
        }),
      });
      const data = (await resp.json()) as Partial<AiCoachResponse> & { error?: string };
      if (!resp.ok) {
        setCoachError(data.error || 'ไม่สามารถวิเคราะห์เกมได้ในขณะนี้');
      } else {
        setCoachReport({
          accuracyEstimate: Number(data.accuracyEstimate ?? 78),
          summaryTh: String(data.summaryTh ?? ''),
          strengthTh: String(data.strengthTh ?? ''),
          turningPointTh: String(data.turningPointTh ?? ''),
          nextDrillTh: String(data.nextDrillTh ?? ''),
        });
      }
    } catch {
      setCoachError('เชื่อมต่อ AI Coach ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setCoachLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto thin-scroll rounded-2xl bg-[#11151d] border border-[#d4af53]/45 p-6 shadow-2xl text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#1d2330] border border-[#d4af53]/40 flex items-center justify-center mb-3">
          {isDraw ? (
            <Scale className="w-6 h-6 text-[#93c5fd]" />
          ) : (
            <Trophy className="w-6 h-6 text-[#f5d061]" />
          )}
        </div>

        <h2 className="font-display text-2xl font-bold text-[#f6f1e6]">{winnerLabel}</h2>
        <p className="text-sm font-semibold text-[#d4af53] mt-1">{result.reasonTitle}</p>
        <p className="text-xs text-[#b5aea0] mt-1.5 leading-relaxed">{result.reasonDetail}</p>

        {result.finalScore && (
          <div className="mt-3 py-2 px-4 rounded-xl bg-[#171c26] border border-white/10 flex items-center justify-center gap-6 text-xs">
            <span className="text-[#f3efe6]">
              ฝ่ายขาว: <strong className="font-mono-num text-[#f5d27a]">{result.finalScore.w}</strong>
            </span>
            <span className="text-[#6b665c]">·</span>
            <span className="text-[#f3efe6]">
              ฝ่ายดำ: <strong className="font-mono-num text-[#f5d27a]">{result.finalScore.b}</strong>
            </span>
          </div>
        )}

        {/* Progression Reward Breakdown */}
        {rewardSummary && (
          <div className="mt-3 p-3.5 rounded-xl bg-[#161c27] border border-[#d4af53]/30 text-left space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#f6f1e6]">
              <span>รางวัลหลังจบเกม</span>
              <span className="font-mono-num text-[#a8a194]">{result.totalMoves} ตา</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 rounded-lg bg-[#10141d] border border-white/8">
                <div className="text-[10px] text-[#9e978a] flex items-center justify-center gap-1">
                  <TrendingUp className="w-3 h-3 text-[#38bdf8]" />
                  <span>Rating</span>
                </div>
                <div
                  className={`text-xs font-mono-num font-bold mt-0.5 ${
                    rewardSummary.ratingDelta > 0
                      ? 'text-[#34d399]'
                      : rewardSummary.ratingDelta < 0
                        ? 'text-[#f87171]'
                        : 'text-[#d7d1c5]'
                  }`}
                >
                  {rewardSummary.ratingDelta >= 0
                    ? `+${rewardSummary.ratingDelta}`
                    : rewardSummary.ratingDelta}{' '}
                  ({rewardSummary.newRating})
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#10141d] border border-white/8">
                <div className="text-[10px] text-[#9e978a] flex items-center justify-center gap-1">
                  <Sparkles className="w-3 h-3 text-[#38bdf8]" />
                  <span>ประสบการณ์</span>
                </div>
                <div className="text-xs font-mono-num font-bold text-[#38bdf8] mt-0.5">
                  +{rewardSummary.xpEarned} XP
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#10141d] border border-white/8">
                <div className="text-[10px] text-[#9e978a] flex items-center justify-center gap-1">
                  <Coins className="w-3 h-3 text-[#fbbf24]" />
                  <span>Royal Coins</span>
                </div>
                <div className="text-xs font-mono-num font-bold text-[#fbbf24] mt-0.5">
                  +{rewardSummary.coinsEarned}
                </div>
              </div>
            </div>

            {rewardSummary.firstWinBonus && (
              <div className="text-[11px] text-[#34d399] font-semibold">
                โบนัสชนะครั้งแรกของวัน: +100 XP · +50 Royal Coins รวมอยู่แล้ว
              </div>
            )}
            {rewardSummary.leveledUpTo && (
              <div className="text-[11px] text-[#fbbf24] font-semibold">
                เลื่อนระดับสู่ Level {rewardSummary.leveledUpTo}!
              </div>
            )}
            {rewardSummary.newlyUnlockedAchievements.length > 0 && (
              <div className="text-[11px] text-[#f5d27a]">
                ปลดล็อกความสำเร็จ:{' '}
                {rewardSummary.newlyUnlockedAchievements.map((a) => a.titleTh).join(', ')}
              </div>
            )}
          </div>
        )}

        {/* AI Coach Post-Match Review Section (Board Games) */}
        {isBoardGame && coachAvailable && (
        <div className="mt-3 text-left">
          {!coachReport && (
            <button
              type="button"
              disabled={coachLoading}
              onClick={handleAnalyzeMatch}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#1a2232] hover:bg-[#232e44] disabled:opacity-60 border border-[#38bdf8]/40 text-xs font-semibold text-[#93c5fd] cursor-pointer"
            >
              {coachLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>AI Coach กำลังวิเคราะห์ตาเดิน...</span>
                </>
              ) : (
                <>
                  <Brain className="w-4 h-4" />
                  <span>วิเคราะห์เกมนี้โดย AI Coach (ภาษาไทย)</span>
                </>
              )}
            </button>
          )}

          {coachError && (
            <div className="mt-2 px-3 py-2 rounded-lg bg-[#2a1619] border border-[#ef4444]/40 text-xs text-[#fca5a5]">
              {coachError}
            </div>
          )}

          {coachReport && (
            <div className="p-3.5 rounded-xl bg-[#131a26] border border-[#38bdf8]/40 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#93c5fd] flex items-center gap-1.5">
                  <Brain className="w-4 h-4" />
                  <span>บทวิเคราะห์จาก AI Coach</span>
                </span>
                <span className="font-mono-num font-bold text-[#34d399]">
                  ความแม่นยำ ~{coachReport.accuracyEstimate}%
                </span>
              </div>
              <p className="text-[#e8e2d5] leading-relaxed">{coachReport.summaryTh}</p>
              <div className="text-[#9e978a] space-y-1 pt-1 border-t border-white/8">
                <div>
                  <strong className="text-[#34d399]">จุดแข็ง:</strong> {coachReport.strengthTh}
                </div>
                <div>
                  <strong className="text-[#fbbf24]">จุดเปลี่ยนสำคัญ:</strong>{' '}
                  {coachReport.turningPointTh}
                </div>
                <div>
                  <strong className="text-[#93c5fd]">แบบฝึกแนะนำ:</strong>{' '}
                  {coachReport.nextDrillTh}
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Action Buttons */}
        <div className="mt-5 flex items-center gap-3">
          {isOnline ? (
            yourRole !== 'spectator' && onRequestRematch ? (
              <button
                type="button"
                disabled={hasVotedRematch}
                onClick={onRequestRematch}
                className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] disabled:bg-[#232b3b] disabled:text-[#f5d27a] text-[#111318] font-bold text-sm transition-colors cursor-pointer disabled:cursor-default"
              >
                <RotateCcw className="w-4 h-4" />
                <span>
                  {hasVotedRematch
                    ? `รออีกฝ่ายยืนยัน (${rematchVotes.length}/2)`
                    : `ขอเล่นอีกครั้ง (${rematchVotes.length}/2)`}
                </span>
              </button>
            ) : null
          ) : (
            <button
              type="button"
              onClick={onPlayAgain}
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] font-bold text-sm transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>เล่นอีกครั้ง</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToMenu}
            className={`${
              isOnline && yourRole === 'spectator' ? 'flex-1' : ''
            } flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1a202c] hover:bg-[#242c3d] border border-white/12 text-[#e9e3d7] font-semibold text-sm transition-colors cursor-pointer`}
          >
            <Home className="w-4 h-4" />
            <span>หน้าหลัก</span>
          </button>
        </div>
      </div>
    </div>
  );
}

