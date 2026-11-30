import type { Color, Square } from 'chess.js';
import {
  coordsToSquare,
  inBounds,
  squareToCoords,
  type AIDifficulty,
  type BoardCellPiece,
  type BoardGrid,
  type UnifiedGameOverState,
  type UnifiedLegalTarget,
} from '../types/boardGame.ts';

export interface OthelloMove {
  square: Square;
  color: Color;
  flips: Square[];
  notation: string;
}

const DIRECTIONS: Array<[number, number]> = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

// Classic Othello positional weight matrix
const OTHELLO_WEIGHTS = [
  [120, -25,  20,   5,   5,  20, -25, 120],
  [-25, -45,  -5,  -5,  -5,  -5, -45, -25],
  [ 20,  -5,  15,   3,   3,  15,  -5,  20],
  [  5,  -5,   3,   3,   3,   3,  -5,   5],
  [  5,  -5,   3,   3,   3,   3,  -5,   5],
  [ 20,  -5,  15,   3,   3,  15,  -5,  20],
  [-25, -45,  -5,  -5,  -5,  -5, -45, -25],
  [120, -25,  20,   5,   5,  20, -25, 120],
];

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createInitialOthelloBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  // row 3 = rank 5, row 4 = rank 4; col 3 = d, col 4 = e
  grid[3][3] = { type: 'od', color: 'w' }; // d5
  grid[3][4] = { type: 'od', color: 'b' }; // e5
  grid[4][3] = { type: 'od', color: 'b' }; // d4
  grid[4][4] = { type: 'od', color: 'w' }; // e4
  return grid;
}

export function getFlipsForPlacement(
  board: BoardGrid,
  row: number,
  col: number,
  color: Color
): Square[] {
  if (board[row][col] !== null) return [];
  const opp: Color = color === 'w' ? 'b' : 'w';
  const flips: Square[] = [];

  for (const [dr, dc] of DIRECTIONS) {
    let r = row + dr;
    let c = col + dc;
    const line: Square[] = [];
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (!p) break;
      if (p.color === opp) {
        line.push(coordsToSquare(r, c));
        r += dr;
        c += dc;
      } else {
        if (line.length > 0) {
          flips.push(...line);
        }
        break;
      }
    }
  }

  return flips;
}

export function getOthelloLegalMoves(board: BoardGrid, turn: Color): OthelloMove[] {
  const moves: OthelloMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] !== null) continue;
      const flips = getFlipsForPlacement(board, r, c, turn);
      if (flips.length > 0) {
        const sq = coordsToSquare(r, c);
        moves.push({
          square: sq,
          color: turn,
          flips,
          notation: `${sq} (+${flips.length})`,
        });
      }
    }
  }
  return moves;
}

export function getOthelloLegalTargets(board: BoardGrid, turn: Color): UnifiedLegalTarget[] {
  return getOthelloLegalMoves(board, turn).map((m) => ({
    to: m.square,
    isCapture: false,
    flipsCount: m.flips.length,
  }));
}

export function applyOthelloMove(board: BoardGrid, move: OthelloMove): BoardGrid {
  const next = cloneGrid(board);
  const { row, col } = squareToCoords(move.square);
  next[row][col] = { type: 'od', color: move.color };
  for (const flipSq of move.flips) {
    const fc = squareToCoords(flipSq);
    next[fc.row][fc.col] = { type: 'od', color: move.color };
  }
  return next;
}

export function countOthelloDiscs(board: BoardGrid): { w: number; b: number; empty: number } {
  let w = 0;
  let b = 0;
  let empty = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) empty++;
      else if (p.color === 'w') w++;
      else b++;
    }
  }
  return { w, b, empty };
}

export function resolveOthelloTurnAndEnd(
  board: BoardGrid,
  justMoved: Color,
  totalMoves: number
): {
  nextTurn: Color;
  passedPlayer: Color | null;
  gameOver: UnifiedGameOverState | null;
} {
  const opp: Color = justMoved === 'w' ? 'b' : 'w';
  const oppMoves = getOthelloLegalMoves(board, opp);
  if (oppMoves.length > 0) {
    return { nextTurn: opp, passedPlayer: null, gameOver: null };
  }

  const selfMoves = getOthelloLegalMoves(board, justMoved);
  if (selfMoves.length > 0) {
    return { nextTurn: justMoved, passedPlayer: opp, gameOver: null };
  }

  // Neither player can move -> Game Over
  const counts = countOthelloDiscs(board);
  const winner: Color | 'draw' =
    counts.b > counts.w ? 'b' : counts.w > counts.b ? 'w' : 'draw';

  const reasonTitle =
    counts.empty === 0 ? 'วางหมากเต็มกระดาน' : 'ไม่มีตาเดินทั้งสองฝ่าย';
  const reasonDetail =
    winner === 'draw'
      ? `ทั้งสองฝ่ายมีหมากเท่ากันที่ ${counts.b} - ${counts.w} เม็ด`
      : `${winner === 'b' ? 'ฝ่ายดำ' : 'ฝ่ายขาว'} ชนะด้วยจำนวนหมาก ${counts.b} : ${counts.w} เม็ด`;

  return {
    nextTurn: opp,
    passedPlayer: null,
    gameOver: {
      winner,
      reasonTitle,
      reasonDetail,
      totalMoves,
      finalScore: { w: counts.w, b: counts.b },
    },
  };
}

// --- Othello AI ---
function evaluateOthelloBoard(board: BoardGrid, perspective: Color): number {
  const counts = countOthelloDiscs(board);
  const opp: Color = perspective === 'w' ? 'b' : 'w';
  const totalDiscs = counts.w + counts.b;

  // Endgame: pure disc count matters most
  if (counts.empty === 0) {
    const diff = (perspective === 'w' ? counts.w - counts.b : counts.b - counts.w);
    return diff > 0 ? 50000 + diff : diff < 0 ? -50000 + diff : 0;
  }

  let posScore = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      // Reduce corner-adjacent penalty if the corner is already owned by same player
      let w = OTHELLO_WEIGHTS[r][c];
      if ((r === 0 || r === 1) && (c === 0 || c === 1) && board[0][0]?.color === p.color) w = Math.max(w, 25);
      if ((r === 0 || r === 1) && (c === 6 || c === 7) && board[0][7]?.color === p.color) w = Math.max(w, 25);
      if ((r === 6 || r === 7) && (c === 0 || c === 1) && board[7][0]?.color === p.color) w = Math.max(w, 25);
      if ((r === 6 || r === 7) && (c === 6 || c === 7) && board[7][7]?.color === p.color) w = Math.max(w, 25);

      posScore += p.color === perspective ? w : -w;
    }
  }

  const myMobility = getOthelloLegalMoves(board, perspective).length;
  const oppMobility = getOthelloLegalMoves(board, opp).length;
  const mobilityScore = (myMobility - oppMobility) * (totalDiscs < 46 ? 12 : 4);

  const discDiff = perspective === 'w' ? counts.w - counts.b : counts.b - counts.w;
  const discWeight = totalDiscs > 48 ? 18 : 2;

  return posScore + mobilityScore + discDiff * discWeight;
}

function orderOthelloMoves(moves: OthelloMove[]): OthelloMove[] {
  return [...moves].sort((a, b) => {
    const ac = squareToCoords(a.square);
    const bc = squareToCoords(b.square);
    return OTHELLO_WEIGHTS[bc.row][bc.col] - OTHELLO_WEIGHTS[ac.row][ac.col];
  });
}

function othelloAlphaBeta(
  board: BoardGrid,
  turn: Color,
  depth: number,
  alpha: number,
  beta: number,
  perspective: Color,
  consecutivePasses: number
): number {
  if (depth === 0 || consecutivePasses >= 2) {
    return evaluateOthelloBoard(board, perspective);
  }

  const moves = orderOthelloMoves(getOthelloLegalMoves(board, turn));
  const opp: Color = turn === 'w' ? 'b' : 'w';
  const maximizing = turn === perspective;

  if (moves.length === 0) {
    return othelloAlphaBeta(board, opp, depth - 1, alpha, beta, perspective, consecutivePasses + 1);
  }

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const nb = applyOthelloMove(board, m);
      const val = othelloAlphaBeta(nb, opp, depth - 1, alpha, beta, perspective, 0);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const nb = applyOthelloMove(board, m);
      const val = othelloAlphaBeta(nb, opp, depth - 1, alpha, beta, perspective, 0);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseOthelloAIMove(
  board: BoardGrid,
  turn: Color,
  difficulty: AIDifficulty
): OthelloMove | null {
  const moves = orderOthelloMoves(getOthelloLegalMoves(board, turn));
  if (moves.length === 0) return null;

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score: evaluateOthelloBoard(applyOthelloMove(board, m), turn) + (Math.random() - 0.5) * 80,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 4;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: OthelloMove[] = [];

  for (const m of moves) {
    const nb = applyOthelloMove(board, m);
    const val = othelloAlphaBeta(nb, opp, depth - 1, -Infinity, Infinity, turn, 0);
    if (val > bestScore + 2) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 2) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
