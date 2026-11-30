import { RotateCcw, Trophy, Scale, Home } from 'lucide-react';
import type { Color, PieceSymbol } from 'chess.js';
import type { GameOverState, MoveRecord, PendingPromotion } from '../types/chess';
import { ChessPieceIcon } from './ChessPieceIcon';

interface PromotionModalProps {
  pending: PendingPromotion;
  onSelect: (piece: Exclude<PieceSymbol, 'p' | 'k'>) => void;
}

const PROMO_OPTIONS: Array<{ piece: Exclude<PieceSymbol, 'p' | 'k'>; label: string }> = [
  { piece: 'q', label: 'ควีน (Queen)' },
  { piece: 'r', label: 'เรือ (Rook)' },
  { piece: 'b', label: 'บิชอป (Bishop)' },
  { piece: 'n', label: 'ม้า (Knight)' },
];

export function PromotionModal({ pending, onSelect }: PromotionModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#11151d] border border-[#d4af53]/45 p-6 shadow-2xl">
        <h2 className="font-display text-lg font-bold text-[#f6f1e6] text-center">
          เลื่อนขั้นเบี้ย (Promotion)
        </h2>
        <p className="text-xs text-[#b5aea0] text-center mt-1 mb-5">
          เลือกหมากที่ต้องการเปลี่ยนบนช่อง {pending.to.toUpperCase()}
        </p>

        <div className="grid grid-cols-2 gap-3">
          {PROMO_OPTIONS.map((opt) => (
            <button
              key={opt.piece}
              type="button"
              onClick={() => onSelect(opt.piece)}
              className="flex flex-col items-center gap-2 p-3.5 rounded-xl bg-[#191f2b] hover:bg-[#232b3b] border border-white/10 hover:border-[#d4af53] transition-colors cursor-pointer"
            >
              <ChessPieceIcon type={opt.piece} color={pending.color} className="w-11 h-11" />
              <span className="text-xs font-semibold text-[#f3efe6]">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface GameOverModalProps {
  result: GameOverState;
  onPlayAgain: () => void;
  onBackToMenu: () => void;
}

export function GameOverModal({ result, onPlayAgain, onBackToMenu }: GameOverModalProps) {
  const isDraw = result.winner === 'draw';
  const winnerLabel =
    result.winner === 'w' ? 'ฝ่ายขาวชนะ' : result.winner === 'b' ? 'ฝ่ายดำชนะ' : 'เสมอกัน';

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

        <div className="mt-5 py-2.5 px-4 rounded-xl bg-[#171c26] border border-white/8 text-xs text-[#c7c0b3]">
          จำนวนตาที่เดินทั้งหมด:{' '}
          <span className="font-mono-num font-semibold text-white">{result.totalMoves}</span> ตา
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] text-[#111318] font-bold text-sm transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>เล่นอีกครั้ง</span>
          </button>
          <button
            type="button"
            onClick={onBackToMenu}
            className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1a202c] hover:bg-[#242c3d] border border-white/12 text-[#e9e3d7] font-semibold text-sm transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>หน้าหลัก</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function getCapturedAndMaterial(moves: MoveRecord[]) {
  const capturedByWhite: PieceSymbol[] = [];
  const capturedByBlack: PieceSymbol[] = [];
  const pts: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let diff = 0;

  for (const m of moves) {
    if (m.captured) {
      if (m.color === 'w') {
        capturedByWhite.push(m.captured);
        diff += pts[m.captured];
      } else {
        capturedByBlack.push(m.captured);
        diff -= pts[m.captured];
      }
    }
    // Promotion adds material difference
    if (m.promotion) {
      const gain = pts[m.promotion] - 1;
      diff += m.color === 'w' ? gain : -gain;
    }
  }

  return { capturedByWhite, capturedByBlack, materialDiff: diff };
}

export function resolveGameOverFromChess(
  isCheckmate: boolean,
  isStalemate: boolean,
  isThreefold: boolean,
  isInsufficient: boolean,
  isDraw: boolean,
  loserTurn: Color,
  totalMoves: number
): GameOverState | null {
  if (isCheckmate) {
    const winner = loserTurn === 'w' ? 'b' : 'w';
    return {
      winner,
      reasonTitle: 'รุกฆาต (Checkmate)',
      reasonDetail: `${winner === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} รุกฆาตคิงของฝ่ายตรงข้ามได้สำเร็จตามกติกาสากล`,
      totalMoves,
    };
  }
  if (isStalemate) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอแบบอับ (Stalemate)',
      reasonDetail: 'ฝ่ายที่ถึงตาเดินไม่มีตาเดินที่ถูกกติกาและไม่ได้ถูกรุก จึงถือว่าเสมอกัน',
      totalMoves,
    };
  }
  if (isThreefold) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอจากการเดินซ้ำ 3 ครั้ง (Threefold Repetition)',
      reasonDetail: 'รูปแบบตำแหน่งบนกระดานซ้ำกันครบ 3 ครั้งตามกติกา FIDE',
      totalMoves,
    };
  }
  if (isInsufficient) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอเพราะหมากไม่พอรุกฆาต (Insufficient Material)',
      reasonDetail: 'หมากที่เหลืออยู่บนกระดานของทั้งสองฝ่ายไม่สามารถทำรุกฆาตได้',
      totalMoves,
    };
  }
  if (isDraw) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอกันตามกติกา 50 ตา (Fifty-Move Rule)',
      reasonDetail: 'เดินครบ 50 ตาโดยไม่มีการเดินเบี้ยหรือกินหมาก',
      totalMoves,
    };
  }
  return null;
}
