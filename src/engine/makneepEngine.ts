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

export interface MakNeepMove {
  from: Square;
  to: Square;
  color: Color;
  capturedSquares: Square[];
  notation: string;
}

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

// หมากหนีบไทย (Mak Neep): 8 stones per side on Rank 1 (White) and Rank 8 (Black)
export function createInitialMakNeepBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  for (let c = 0; c < 8; c++) {
    grid[0][c] = { type: 'st', color: 'b' };
    grid[7][c] = { type: 'st', color: 'w' };
  }
  return grid;
}

export function getMakNeepLegalMoves(
  board: BoardGrid,
  turn: Color,
  filterSquare?: Square
): MakNeepMove[] {
  const moves: MakNeepMove[] = [];
  const ortho: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  const scanSquare = (r: number, c: number) => {
    const p = board[r][c];
    if (!p || p.color !== turn) return;
    const from = coordsToSquare(r, c);

    for (const [dr, dc] of ortho) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc) && !board[nr][nc]) {
        // Compute what enemy stones would be sandwiched after moving from (r,c) to (nr,nc)
        const simulated = cloneGrid(board);
        simulated[r][c] = null;
        simulated[nr][nc] = { type: 'st', color: turn };
        const capturedSquares: Square[] = [];

        for (const [cr, cc] of ortho) {
          let sr = nr + cr;
          let sc = nc + cc;
          const run: Square[] = [];
          while (inBounds(sr, sc)) {
            const cell = simulated[sr][sc];
            if (!cell) break;
            if (cell.color !== turn) {
              run.push(coordsToSquare(sr, sc));
              sr += cr;
              sc += cc;
            } else {
              if (run.length > 0) {
                capturedSquares.push(...run);
              }
              break;
            }
          }
        }

        const to = coordsToSquare(nr, nc);
        moves.push({
          from,
          to,
          color: turn,
          capturedSquares,
          notation:
            capturedSquares.length > 0
              ? `${from}-${to} (หนีบ ${capturedSquares.length})`
              : `${from}-${to}`,
        });

        nr += dr;
        nc += dc;
      }
    }
  };

  if (filterSquare) {
    const { row, col } = squareToCoords(filterSquare);
    scanSquare(row, col);
  } else {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        scanSquare(r, c);
      }
    }
  }
  return moves;
}

export function getMakNeepLegalTargets(
  board: BoardGrid,
  turn: Color,
  square: Square
): UnifiedLegalTarget[] {
  return getMakNeepLegalMoves(board, turn, square).map((m) => ({
    to: m.to,
    isCapture: m.capturedSquares.length > 0,
  }));
}

export function applyMakNeepMove(board: BoardGrid, move: MakNeepMove): BoardGrid {
  const next = cloneGrid(board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const moving = next[fromC.row][fromC.col];
  next[fromC.row][fromC.col] = null;
  if (moving) {
    next[toC.row][toC.col] = { ...moving };
  }
  for (const capSq of move.capturedSquares) {
    const capC = squareToCoords(capSq);
    next[capC.row][capC.col] = null;
  }
  return next;
}

export function countMakNeepPieces(board: BoardGrid): { w: number; b: number } {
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

export function evaluateMakNeepGameOver(
  board: BoardGrid,
  turn: Color,
  quietMoveClock: number,
  totalMoves: number
): UnifiedGameOverState | null {
  const counts = countMakNeepPieces(board);
  if (counts.w <= 1) {
    return {
      winner: 'b',
      reasonTitle: 'หนีบหมากสำเร็จ',
      reasonDetail: 'ฝ่ายดำลดจำนวนหมากฝ่ายขาวจนไม่สามารถหนีบต่อได้',
      totalMoves,
      finalScore: counts,
    };
  }
  if (counts.b <= 1) {
    return {
      winner: 'w',
      reasonTitle: 'หนีบหมากสำเร็จ',
      reasonDetail: 'ฝ่ายขาวลดจำนวนหมากฝ่ายดำจนไม่สามารถหนีบต่อได้',
      totalMoves,
      finalScore: counts,
    };
  }
  if (getMakNeepLegalMoves(board, turn).length === 0) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    return {
      winner,
      reasonTitle: 'ปิดตาเดิน (No Legal Moves)',
      reasonDetail: `${turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ไม่มีตาเดินเหลืออยู่`,
      totalMoves,
      finalScore: counts,
    };
  }
  if (quietMoveClock >= 80) {
    const winner: Color | 'draw' =
      counts.w > counts.b ? 'w' : counts.b > counts.w ? 'b' : 'draw';
    return {
      winner,
      reasonTitle: 'ครบกำหนด 40 ตาโดยไม่มีการกิน',
      reasonDetail:
        winner === 'draw'
          ? 'จำนวนหมากทั้งสองฝ่ายเท่ากัน'
          : `${winner === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} มีหมากมากกว่า (${counts.w}:${counts.b})`,
      totalMoves,
      finalScore: counts,
    };
  }
  return null;
}

function evaluateMakNeepBoard(board: BoardGrid, perspective: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const centerBonus = Math.round((7 - (Math.abs(3.5 - r) + Math.abs(3.5 - c))) * 4);
      const val = 150 + centerBonus;
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

function orderMakNeepMoves(moves: MakNeepMove[]): MakNeepMove[] {
  return [...moves].sort((a, b) => b.capturedSquares.length - a.capturedSquares.length);
}

function makNeepAlphaBeta(
  board: BoardGrid,
  turn: Color,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const counts = countMakNeepPieces(board);
  if (counts.w <= 1) return perspective === 'b' ? 90000 + depth * 50 : -90000 - depth * 50;
  if (counts.b <= 1) return perspective === 'w' ? 90000 + depth * 50 : -90000 - depth * 50;
  if (depth === 0) return evaluateMakNeepBoard(board, perspective);

  const moves = orderMakNeepMoves(getMakNeepLegalMoves(board, turn)).slice(0, 22);
  if (moves.length === 0) {
    return turn === perspective ? -80000 : 80000;
  }
  const opp: Color = turn === 'w' ? 'b' : 'w';

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const val = makNeepAlphaBeta(
        applyMakNeepMove(board, m),
        opp,
        depth - 1,
        alpha,
        beta,
        false,
        perspective
      );
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const val = makNeepAlphaBeta(
        applyMakNeepMove(board, m),
        opp,
        depth - 1,
        alpha,
        beta,
        true,
        perspective
      );
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseMakNeepAIMove(
  board: BoardGrid,
  turn: Color,
  difficulty: AIDifficulty
): MakNeepMove | null {
  const moves = orderMakNeepMoves(getMakNeepLegalMoves(board, turn));
  if (moves.length === 0) return null;

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score: evaluateMakNeepBoard(applyMakNeepMove(board, m), turn) + (Math.random() - 0.5) * 65,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(4, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 3;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: MakNeepMove[] = [];

  for (const m of moves.slice(0, 28)) {
    const score = makNeepAlphaBeta(
      applyMakNeepMove(board, m),
      opp,
      depth - 1,
      -Infinity,
      Infinity,
      false,
      turn
    );
    if (score > bestScore + 3) {
      bestScore = score;
      bestMoves = [m];
    } else if (Math.abs(score - bestScore) <= 3) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
