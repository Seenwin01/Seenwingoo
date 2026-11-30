import { RotateCcw, Trophy, Scale, Home } from 'lucide-react';
import type { Color, PieceSymbol } from 'chess.js';
import type { PendingPromotion } from '../types/chess.ts';
import type { UnifiedGameOverState } from '../types/boardGame.ts';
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
  isOnline?: boolean;
  yourRole?: Color | 'spectator';
  rematchVotes?: Color[];
  onPlayAgain: () => void;
  onRequestRematch?: () => void;
  onBackToMenu: () => void;
}

export function GameOverModal({
  result,
  isOnline = false,
  yourRole = 'w',
  rematchVotes = [],
  onPlayAgain,
  onRequestRematch,
  onBackToMenu,
}: GameOverModalProps) {
  const isDraw = result.winner === 'draw';
  const winnerLabel =
    result.winner === 'w' ? 'ฝ่ายขาวชนะ' : result.winner === 'b' ? 'ฝ่ายดำชนะ' : 'เสมอกัน';

  const hasVotedRematch =
    isOnline && (yourRole === 'w' || yourRole === 'b') && rematchVotes.includes(yourRole);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#11151d] border border-[#d4af53]/45 p-7 shadow-2xl text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#1d2330] border border-[#d4af53]/40 flex items-center justify-center mb-4">
          {isDraw ? (
            <Scale className="w-7 h-7 text-[#93c5fd]" />
          ) : (
            <Trophy className="w-7 h-7 text-[#f5d061]" />
          )}
        </div>

        <h2 className="font-display text-2xl font-bold text-[#f6f1e6]">{winnerLabel}</h2>
        <p className="text-sm font-semibold text-[#d4af53] mt-1">{result.reasonTitle}</p>
        <p className="text-xs text-[#b5aea0] mt-2 leading-relaxed">{result.reasonDetail}</p>

        {result.finalScore && (
          <div className="mt-4 py-2.5 px-4 rounded-xl bg-[#171c26] border border-white/10 flex items-center justify-center gap-6 text-xs">
            <span className="text-[#f3efe6]">
              ฝ่ายขาว: <strong className="font-mono-num text-[#f5d27a]">{result.finalScore.w}</strong>
            </span>
            <span className="text-[#6b665c]">·</span>
            <span className="text-[#f3efe6]">
              ฝ่ายดำ: <strong className="font-mono-num text-[#f5d27a]">{result.finalScore.b}</strong>
            </span>
          </div>
        )}

        <div className="mt-3 py-2.5 px-4 rounded-xl bg-[#171c26] border border-white/8 text-xs text-[#c7c0b3]">
          จำนวนตาที่เดินทั้งหมด:{' '}
          <span className="font-mono-num font-semibold text-white">{result.totalMoves}</span> ตา
        </div>

        <div className="mt-6 flex items-center gap-3">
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
