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
import type { CheckersPieceType } from './checkersEngine.ts';

export interface MakHotStepMove {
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

// หมากฮอสไทย (Mak Hot): 8 pieces per side on dark squares of rows 0-1 (Black) and 6-7 (White)
export function createInitialMakHotBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r <= 1) {
        grid[r][c] = { type: 'cp', color: 'b' };
      } else if (r >= 6) {
        grid[r][c] = { type: 'cp', color: 'w' };
      }
    }
  }
  return grid;
}

function getManJumps(board: BoardGrid, r: number, c: number, color: Color): MakHotStepMove[] {
  const fwd = color === 'w' ? -1 : 1;
  const from = coordsToSquare(r, c);
  const jumps: MakHotStepMove[] = [];

  for (const dc of [-1, 1]) {
    const mr = r + fwd;
    const mc = c + dc;
    const lr = r + fwd * 2;
    const lc = c + dc * 2;
    if (!inBounds(lr, lc)) continue;
    const mid = board[mr][mc];
    if (mid && mid.color !== color && !board[lr][lc]) {
      const to = coordsToSquare(lr, lc);
      const promoted = (color === 'w' && lr === 0) || (color === 'b' && lr === 7);
      let canContinueJump = false;
      if (!promoted) {
        const temp = cloneGrid(board);
        temp[r][c] = null;
        temp[mr][mc] = null;
        temp[lr][lc] = { type: 'cp', color };
        canContinueJump = hasMakHotJumpFromSquare(temp, lr, lc);
      }
      jumps.push({
        from,
        to,
        piece: 'cp',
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

// Thai Mak Hot Flying King: slides along diagonal, jumps 1 enemy, lands on any empty square behind it
function getFlyingKingJumps(board: BoardGrid, r: number, c: number, color: Color): MakHotStepMove[] {
  const from = coordsToSquare(r, c);
  const jumps: MakHotStepMove[] = [];
  const dirs: Array<[number, number]> = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  for (const [dr, dc] of dirs) {
    let cr = r + dr;
    let cc = c + dc;
    while (inBounds(cr, cc) && !board[cr][cc]) {
      cr += dr;
      cc += dc;
    }
    if (!inBounds(cr, cc)) continue;
    const target = board[cr][cc];
    if (!target || target.color === color) continue;

    // Found enemy at (cr, cc); check empty landing squares immediately beyond
    let lr = cr + dr;
    let lc = cc + dc;
    const capSq = coordsToSquare(cr, cc);
    const capType = target.type as CheckersPieceType;

    while (inBounds(lr, lc) && !board[lr][lc]) {
      const to = coordsToSquare(lr, lc);
      const temp = cloneGrid(board);
      temp[r][c] = null;
      temp[cr][cc] = null;
      temp[lr][lc] = { type: 'ck', color };
      const canContinueJump = hasMakHotJumpFromSquare(temp, lr, lc);

      jumps.push({
        from,
        to,
        piece: 'ck',
        color,
        capturedSquare: capSq,
        capturedPiece: capType,
        promoted: false,
        canContinueJump,
        notation: `${from}×${to}`,
      });

      lr += dr;
      lc += dc;
    }
  }
  return jumps;
}

function hasMakHotJumpFromSquare(board: BoardGrid, r: number, c: number): boolean {
  const p = board[r][c];
  if (!p) return false;
  if (p.type === 'cp') {
    const fwd = p.color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const mr = r + fwd;
      const mc = c + dc;
      const lr = r + fwd * 2;
      const lc = c + dc * 2;
      if (inBounds(lr, lc)) {
        const mid = board[mr][mc];
        if (mid && mid.color !== p.color && !board[lr][lc]) return true;
      }
    }
    return false;
  }

  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let cr = r + dr;
    let cc = c + dc;
    while (inBounds(cr, cc) && !board[cr][cc]) {
      cr += dr;
      cc += dc;
    }
    if (!inBounds(cr, cc)) continue;
    const mid = board[cr][cc];
    if (mid && mid.color !== p.color) {
      const lr = cr + dr;
      const lc = cc + dc;
      if (inBounds(lr, lc) && !board[lr][lc]) return true;
    }
  }
  return false;
}

function getQuietMovesForSquare(board: BoardGrid, r: number, c: number): MakHotStepMove[] {
  const p = board[r][c];
  if (!p) return [];
  const color = p.color;
  const type = p.type as CheckersPieceType;
  const from = coordsToSquare(r, c);
  const moves: MakHotStepMove[] = [];

  if (type === 'cp') {
    const fwd = color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + fwd;
      const nc = c + dc;
      if (inBounds(nr, nc) && !board[nr][nc]) {
        const to = coordsToSquare(nr, nc);
        const promoted = (color === 'w' && nr === 0) || (color === 'b' && nr === 7);
        moves.push({
          from,
          to,
          piece: 'cp',
          color,
          promoted,
          canContinueJump: false,
          notation: `${from}-${to}${promoted ? '(ฮอส)' : ''}`,
        });
      }
    }
  } else {
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc) && !board[nr][nc]) {
        const to = coordsToSquare(nr, nc);
        moves.push({
          from,
          to,
          piece: 'ck',
          color,
          promoted: false,
          canContinueJump: false,
          notation: `${from}-${to}`,
        });
        nr += dr;
        nc += dc;
      }
    }
  }
  return moves;
}

export function getMakHotLegalMoves(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  filterSquare?: Square
): MakHotStepMove[] {
  if (chainSquare) {
    if (filterSquare && filterSquare !== chainSquare) return [];
    const { row, col } = squareToCoords(chainSquare);
    const p = board[row][col];
    if (!p || p.color !== turn) return [];
    return p.type === 'ck'
      ? getFlyingKingJumps(board, row, col, turn)
      : getManJumps(board, row, col, turn);
  }

  const allJumps: MakHotStepMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== turn) continue;
      if (p.type === 'ck') {
        allJumps.push(...getFlyingKingJumps(board, r, c, turn));
      } else {
        allJumps.push(...getManJumps(board, r, c, turn));
      }
    }
  }

  if (allJumps.length > 0) {
    return filterSquare ? allJumps.filter((m) => m.from === filterSquare) : allJumps;
  }

  const quiet: MakHotStepMove[] = [];
  if (filterSquare) {
    const { row, col } = squareToCoords(filterSquare);
    const p = board[row][col];
    if (p && p.color === turn) {
      quiet.push(...getQuietMovesForSquare(board, row, col));
    }
    return quiet;
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === turn) {
        quiet.push(...getQuietMovesForSquare(board, r, c));
      }
    }
  }
  return quiet;
}

export function getMakHotLegalTargets(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  square: Square
): UnifiedLegalTarget[] {
  return getMakHotLegalMoves(board, turn, chainSquare, square).map((m) => ({
    to: m.to,
    isCapture: Boolean(m.capturedSquare),
    isPromotion: m.promoted,
  }));
}

export function applyMakHotStepMove(board: BoardGrid, move: MakHotStepMove): BoardGrid {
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

export function countMakHotPieces(board: BoardGrid): { w: number; b: number } {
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

export function evaluateMakHotGameOver(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  quietMoveClock: number,
  totalMoves: number
): UnifiedGameOverState | null {
  const counts = countMakHotPieces(board);
  if (counts.w === 0) {
    return {
      winner: 'b',
      reasonTitle: 'กินหมากหมดกระดาน',
      reasonDetail: 'ฝ่ายดำกินหมากฝ่ายขาวหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }
  if (counts.b === 0) {
    return {
      winner: 'w',
      reasonTitle: 'กินหมากหมดกระดาน',
      reasonDetail: 'ฝ่ายขาวกินหมากฝ่ายดำหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }
  const legal = getMakHotLegalMoves(board, turn, chainSquare);
  if (legal.length === 0) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    return {
      winner,
      reasonTitle: 'เข้าอับ (No Legal Moves)',
      reasonDetail: `${turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ไม่มีตาเดินที่ถูกกติกาเหลืออยู่`,
      totalMoves,
      finalScore: counts,
    };
  }
  if (quietMoveClock >= 80) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอกัน',
      reasonDetail: 'เดินครบ 40 ตาโดยไม่มีการกินหมากหรือเดินเบี้ย',
      totalMoves,
      finalScore: counts,
    };
  }
  return null;
}

function evaluateMakHotBoard(board: BoardGrid, perspective: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const isKing = p.type === 'ck';
      let val = isKing ? 440 : 120;
      if (!isKing) {
        const adv = p.color === 'w' ? 7 - r : r;
        val += adv * 10;
      } else {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 8);
      }
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

function makHotAlphaBeta(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const moves = getMakHotLegalMoves(board, turn, chainSquare);
  if (moves.length === 0) {
    return turn === perspective ? -90000 - depth * 50 : 90000 + depth * 50;
  }
  if (depth <= 0 && !chainSquare) {
    return evaluateMakHotBoard(board, perspective);
  }
  const opp: Color = turn === 'w' ? 'b' : 'w';
  const capped = moves.slice(0, 18);

  if (maximizing) {
    let best = -Infinity;
    for (const m of capped) {
      const nb = applyMakHotStepMove(board, m);
      const val = m.canContinueJump
        ? makHotAlphaBeta(nb, turn, m.to, depth, alpha, beta, true, perspective)
        : makHotAlphaBeta(nb, opp, null, depth - 1, alpha, beta, false, perspective);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of capped) {
      const nb = applyMakHotStepMove(board, m);
      const val = m.canContinueJump
        ? makHotAlphaBeta(nb, turn, m.to, depth, alpha, beta, false, perspective)
        : makHotAlphaBeta(nb, opp, null, depth - 1, alpha, beta, true, perspective);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseMakHotAIMove(
  board: BoardGrid,
  turn: Color,
  chainSquare: Square | null,
  difficulty: AIDifficulty
): MakHotStepMove | null {
  const moves = getMakHotLegalMoves(board, turn, chainSquare);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score: evaluateMakHotBoard(applyMakHotStepMove(board, m), turn) + (Math.random() - 0.5) * 60,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 4;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: MakHotStepMove[] = [];

  for (const m of moves) {
    const nb = applyMakHotStepMove(board, m);
    const val = m.canContinueJump
      ? makHotAlphaBeta(nb, turn, m.to, depth, -Infinity, Infinity, true, turn)
      : makHotAlphaBeta(nb, opp, null, depth - 1, -Infinity, Infinity, false, turn);
    if (val > bestScore + 2) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 2) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
