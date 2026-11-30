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

export type CheckersPieceType = 'cp' | 'ck';

export interface CheckersStepMove {
  from: Square;
  to: Square;
  piece: CheckersPieceType;
  color: Color;
  capturedSquare?: Square;
  capturedPiece?: CheckersPieceType;
  promoted: boolean;
  canContinueJump: boolean;
  notation: string;
}

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createInitialCheckersBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  // Dark squares have (file + rankIdx) % 2 === 0 -> in row/col coords where row = 7 - rankIdx:
  // (col + (7 - row)) % 2 === 0  <=>  (col + row) % 2 === 1
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r <= 2) {
        grid[r][c] = { type: 'cp', color: 'b' };
      } else if (r >= 5) {
        grid[r][c] = { type: 'cp', color: 'w' };
      }
    }
  }
  return grid;
}

function getMoveDirs(type: CheckersPieceType, color: Color): Array<[number, number]> {
  if (type === 'ck') {
    return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  }
  const fwd = color === 'w' ? -1 : 1;
  return [[fwd, -1], [fwd, 1]];
}

function getJumpsFromSquare(board: BoardGrid, r: number, c: number): CheckersStepMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const type = piece.type as CheckersPieceType;
  const color = piece.color;
  const from = coordsToSquare(r, c);
  const dirs = getMoveDirs(type, color);
  const jumps: CheckersStepMove[] = [];

  for (const [dr, dc] of dirs) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + dr * 2;
    const lc = c + dc * 2;
    if (!inBounds(lr, lc)) continue;
    const mid = board[mr][mc];
    const land = board[lr][lc];
    if (mid && mid.color !== color && !land) {
      const to = coordsToSquare(lr, lc);
      const promoted = type === 'cp' && ((color === 'w' && lr === 0) || (color === 'b' && lr === 7));
      // Apply single jump to check if more jumps are possible (crowning ends the turn in standard Checkers)
      let canContinueJump = false;
      if (!promoted) {
        const temp = cloneGrid(board);
        temp[r][c] = null;
        temp[mr][mc] = null;
        temp[lr][lc] = { type, color };
        canContinueJump = hasJumpFromSquare(temp, lr, lc);
      }
      jumps.push({
        from,
        to,
        piece: type,
        color,
        capturedSquare: coordsToSquare(mr, mc),
        capturedPiece: mid.type as CheckersPieceType,
        promoted,
        canContinueJump,
        notation: `${from}×${to}${promoted ? '(ฮอส)' : ''}`,
      });
    }
  }
  return jumps;
}

function hasJumpFromSquare(board: BoardGrid, r: number, c: number): boolean {
  const piece = board[r][c];
  if (!piece) return false;
  const dirs = getMoveDirs(piece.type as CheckersPieceType, piece.color);
  for (const [dr, dc] of dirs) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + dr * 2;
    const lc = c + dc * 2;
    if (!inBounds(lr, lc)) continue;
    const mid = board[mr][mc];
    if (mid && mid.color !== piece.color && !board[lr][lc]) {
      return true;
    }
  }
  return false;
}

function getQuietMovesFromSquare(board: BoardGrid, r: number, c: number): CheckersStepMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const type = piece.type as CheckersPieceType;
  const color = piece.color;
  const from = coordsToSquare(r, c);
  const dirs = getMoveDirs(type, color);
  const moves: CheckersStepMove[] = [];

  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc) || board[nr][nc]) continue;
    const to = coordsToSquare(nr, nc);
    const promoted = type === 'cp' && ((color === 'w' && nr === 0) || (color === 'b' && nr === 7));
    moves.push({
      from,
      to,
      piece: type,
      color,
      promoted,
      canContinueJump: false,
      notation: `${from}-${to}${promoted ? '(ฮอส)' : ''}`,
    });
  }
  return moves;
}

export function getCheckersLegalMoves(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  filterSquare?: Square
): CheckersStepMove[] {
  if (chainSquare) {
    if (filterSquare && filterSquare !== chainSquare) return [];
    const { row, col } = squareToCoords(chainSquare);
    return getJumpsFromSquare(board, row, col);
  }

  // Check if any jump exists on the board (mandatory capture)
  const allJumps: CheckersStepMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === turn) {
        allJumps.push(...getJumpsFromSquare(board, r, c));
      }
    }
  }

  if (allJumps.length > 0) {
    return filterSquare ? allJumps.filter((m) => m.from === filterSquare) : allJumps;
  }

  // No jumps -> quiet diagonal steps
  const quiet: CheckersStepMove[] = [];
  if (filterSquare) {
    const { row, col } = squareToCoords(filterSquare);
    const p = board[row][col];
    if (p && p.color === turn) {
      quiet.push(...getQuietMovesFromSquare(board, row, col));
    }
    return quiet;
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === turn) {
        quiet.push(...getQuietMovesFromSquare(board, r, c));
      }
    }
  }
  return quiet;
}

export function getCheckersLegalTargets(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  square: Square
): UnifiedLegalTarget[] {
  return getCheckersLegalMoves(board, turn, chainSquare, square).map((m) => ({
    to: m.to,
    isCapture: Boolean(m.capturedSquare),
    isPromotion: m.promoted,
  }));
}

export function applyCheckersStepMove(board: BoardGrid, move: CheckersStepMove): BoardGrid {
  const next = cloneGrid(board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const moving = next[fromC.row][fromC.col];
  next[fromC.row][fromC.col] = null;
  if (move.capturedSquare) {
    const capC = squareToCoords(move.capturedSquare);
    next[capC.row][capC.col] = null;
  }
  if (moving) {
    next[toC.row][toC.col] = {
      type: move.promoted ? 'ck' : moving.type,
      color: moving.color,
    };
  }
  return next;
}

export function countCheckersPieces(board: BoardGrid): { w: number; b: number } {
  let w = 0;
  let b = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.color === 'w') w++;
      else b++;
    }
  }
  return { w, b };
}

export function evaluateCheckersGameOver(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  quietMoveClock: number,
  totalMoves: number
): UnifiedGameOverState | null {
  const counts = countCheckersPieces(board);
  if (counts.w === 0) {
    return {
      winner: 'b',
      reasonTitle: 'กินหมากหมดกระดาน',
      reasonDetail: 'ฝ่ายดำกินหมากฝ่ายขาวจนหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }
  if (counts.b === 0) {
    return {
      winner: 'w',
      reasonTitle: 'กินหมากหมดกระดาน',
      reasonDetail: 'ฝ่ายขาวกินหมากฝ่ายดำจนหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }

  const legal = getCheckersLegalMoves(board, turn, chainSquare);
  if (legal.length === 0) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    return {
      winner,
      reasonTitle: 'ปิดตาเดิน (No Legal Moves)',
      reasonDetail: `${turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ไม่มีตาเดินที่ถูกกติกาเหลืออยู่`,
      totalMoves,
      finalScore: counts,
    };
  }

  if (quietMoveClock >= 80) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอกัน (40-Move Rule)',
      reasonDetail: 'เดินครบ 40 ตาโดยไม่มีการกินหมากหรือขยับเบี้ย',
      totalMoves,
      finalScore: counts,
    };
  }

  return null;
}

// --- Checkers AI (Alpha-Beta with Multi-Jump Chain Handling) ---
function evaluateCheckersBoard(board: BoardGrid, perspective: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const isKing = p.type === 'ck';
      let val = isKing ? 330 : 140;

      if (!isKing) {
        // Advancement bonus
        const adv = p.color === 'w' ? 7 - r : r;
        val += adv * 8;
        // Back row defense bonus
        if ((p.color === 'w' && r === 7) || (p.color === 'b' && r === 0)) {
          val += 14;
        }
      } else {
        // Kings are strongest near center
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 7);
      }

      // Edge safety / center control
      if (c >= 2 && c <= 5 && r >= 2 && r <= 5) {
        val += 10;
      }

      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

function checkersAlphaBeta(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const moves = getCheckersLegalMoves(board, turn, chainSquare);
  if (moves.length === 0) {
    return turn === perspective ? -90000 - depth * 50 : 90000 + depth * 50;
  }
  if (depth <= 0 && !chainSquare) {
    return evaluateCheckersBoard(board, perspective);
  }

  const nextOpp: Color = turn === 'w' ? 'b' : 'w';

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const nb = applyCheckersStepMove(board, m);
      const val = m.canContinueJump
        ? checkersAlphaBeta(nb, turn, m.to, depth, alpha, beta, true, perspective)
        : checkersAlphaBeta(nb, nextOpp, null, depth - 1, alpha, beta, false, perspective);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const nb = applyCheckersStepMove(board, m);
      const val = m.canContinueJump
        ? checkersAlphaBeta(nb, turn, m.to, depth, alpha, beta, false, perspective)
        : checkersAlphaBeta(nb, nextOpp, null, depth - 1, alpha, beta, true, perspective);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseCheckersAIMove(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  difficulty: AIDifficulty
): CheckersStepMove | null {
  const moves = getCheckersLegalMoves(board, turn, chainSquare);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => {
      const nb = applyCheckersStepMove(board, m);
      return {
        move: m,
        score: evaluateCheckersBoard(nb, turn) + (Math.random() - 0.5) * 45,
      };
    });
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 3 : 5;
  const nextOpp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: CheckersStepMove[] = [];

  for (const m of moves) {
    const nb = applyCheckersStepMove(board, m);
    const val = m.canContinueJump
      ? checkersAlphaBeta(nb, turn, m.to, depth, -Infinity, Infinity, true, turn)
      : checkersAlphaBeta(nb, nextOpp, null, depth - 1, -Infinity, Infinity, false, turn);

    if (val > bestScore + 2) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 2) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
