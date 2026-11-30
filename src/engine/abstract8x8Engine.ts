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

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

// ============================================================================
// 1. BREAKTHROUGH (ทะลวงแนวรุก)
// ============================================================================

export interface BreakthroughMove {
  from: Square;
  to: Square;
  color: Color;
  captured: boolean;
  notation: string;
}

export function createInitialBreakthroughBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  for (let c = 0; c < 8; c++) {
    grid[0][c] = { type: 'p', color: 'b' };
    grid[1][c] = { type: 'p', color: 'b' };
    grid[6][c] = { type: 'p', color: 'w' };
    grid[7][c] = { type: 'p', color: 'w' };
  }
  return grid;
}

export function getBreakthroughLegalMoves(
  board: BoardGrid,
  turn: Color,
  filterSquare?: Square
): BreakthroughMove[] {
  const moves: BreakthroughMove[] = [];
  const fwd = turn === 'w' ? -1 : 1;

  const scan = (r: number, c: number) => {
    const p = board[r][c];
    if (!p || p.color !== turn) return;
    const from = coordsToSquare(r, c);
    const nr = r + fwd;
    if (!inBounds(nr, c)) return;

    // Straight forward into empty square
    if (!board[nr][c]) {
      const to = coordsToSquare(nr, c);
      moves.push({ from, to, color: turn, captured: false, notation: `${from}-${to}` });
    }

    // Diagonal forward into empty or enemy square
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const dest = board[nr][nc];
      if (!dest) {
        const to = coordsToSquare(nr, nc);
        moves.push({ from, to, color: turn, captured: false, notation: `${from}-${to}` });
      } else if (dest.color !== turn) {
        const to = coordsToSquare(nr, nc);
        moves.push({ from, to, color: turn, captured: true, notation: `${from}×${to}` });
      }
    }
  };

  if (filterSquare) {
    const { row, col } = squareToCoords(filterSquare);
    scan(row, col);
  } else {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        scan(r, c);
      }
    }
  }
  return moves;
}

export function getBreakthroughLegalTargets(
  board: BoardGrid,
  turn: Color,
  square: Square
): UnifiedLegalTarget[] {
  return getBreakthroughLegalMoves(board, turn, square).map((m) => ({
    to: m.to,
    isCapture: m.captured,
  }));
}

export function applyBreakthroughMove(board: BoardGrid, move: BreakthroughMove): BoardGrid {
  const next = cloneGrid(board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const moving = next[fromC.row][fromC.col];
  next[fromC.row][fromC.col] = null;
  if (moving) {
    next[toC.row][toC.col] = { ...moving };
  }
  return next;
}

export function countPieces(board: BoardGrid): { w: number; b: number } {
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

export function evaluateBreakthroughGameOver(
  board: BoardGrid,
  totalMoves: number
): UnifiedGameOverState | null {
  const counts = countPieces(board);
  for (let c = 0; c < 8; c++) {
    if (board[0][c]?.color === 'w') {
      return {
        winner: 'w',
        reasonTitle: 'ทะลวงถึงแนวหลัง (Breakthrough)',
        reasonDetail: 'ฝ่ายขาวส่งเบี้ยขึ้นถึงแถว 8 ได้สำเร็จ',
        totalMoves,
        finalScore: counts,
      };
    }
    if (board[7][c]?.color === 'b') {
      return {
        winner: 'b',
        reasonTitle: 'ทะลวงถึงแนวหลัง (Breakthrough)',
        reasonDetail: 'ฝ่ายดำส่งเบี้ยลงถึงแถว 1 ได้สำเร็จ',
        totalMoves,
        finalScore: counts,
      };
    }
  }
  if (counts.b === 0) {
    return {
      winner: 'w',
      reasonTitle: 'กวาดเบี้ยหมดกระดาน',
      reasonDetail: 'ฝ่ายขาวกินเบี้ยฝ่ายดำหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }
  if (counts.w === 0) {
    return {
      winner: 'b',
      reasonTitle: 'กวาดเบี้ยหมดกระดาน',
      reasonDetail: 'ฝ่ายดำกินเบี้ยฝ่ายขาวหมดกระดาน',
      totalMoves,
      finalScore: counts,
    };
  }
  return null;
}

function evaluateBreakthroughBoard(board: BoardGrid, perspective: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const adv = p.color === 'w' ? 7 - r : r;
      if (adv === 7) return p.color === perspective ? 90000 : -90000;
      const val = 100 + adv * adv * 8 + (c >= 2 && c <= 5 ? 8 : 0);
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

function breakthroughAlphaBeta(
  board: BoardGrid,
  turn: Color,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const over = evaluateBreakthroughGameOver(board, 0);
  if (over) {
    return over.winner === perspective ? 90000 + depth * 100 : -90000 - depth * 100;
  }
  if (depth === 0) return evaluateBreakthroughBoard(board, perspective);

  const moves = getBreakthroughLegalMoves(board, turn).sort(
    (a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0)
  );
  const opp: Color = turn === 'w' ? 'b' : 'w';

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const val = breakthroughAlphaBeta(
        applyBreakthroughMove(board, m),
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
      const val = breakthroughAlphaBeta(
        applyBreakthroughMove(board, m),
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

export function chooseBreakthroughAIMove(
  board: BoardGrid,
  turn: Color,
  difficulty: AIDifficulty
): BreakthroughMove | null {
  const moves = getBreakthroughLegalMoves(board, turn).sort(
    (a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0)
  );
  if (moves.length === 0) return null;

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score:
        evaluateBreakthroughBoard(applyBreakthroughMove(board, m), turn) +
        (Math.random() - 0.5) * 60,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(4, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 3;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: BreakthroughMove[] = [];

  for (const m of moves) {
    const nb = applyBreakthroughMove(board, m);
    const over = evaluateBreakthroughGameOver(nb, 0);
    if (over && over.winner === turn) return m;
    const val = breakthroughAlphaBeta(nb, opp, depth - 1, -Infinity, Infinity, false, turn);
    if (val > bestScore + 3) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 3) {
      bestMoves.push(m);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}

// ============================================================================
// 2. LINES OF ACTION (LOA — ต่อสายกลยุทธ์)
// ============================================================================

export interface LOAMove {
  from: Square;
  to: Square;
  color: Color;
  captured: boolean;
  notation: string;
}

export function createInitialLOABoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  // White on top and bottom edges (cols 1..6)
  for (let c = 1; c <= 6; c++) {
    grid[0][c] = { type: 'st', color: 'w' };
    grid[7][c] = { type: 'st', color: 'w' };
  }
  // Black on left and right edges (rows 1..6)
  for (let r = 1; r <= 6; r++) {
    grid[r][0] = { type: 'st', color: 'b' };
    grid[r][7] = { type: 'st', color: 'b' };
  }
  return grid;
}

const LOA_AXES: Array<[number, number]> = [
  [0, 1],  // horizontal
  [1, 0],  // vertical
  [1, 1],  // diag \
  [1, -1], // diag /
];

function countPiecesOnLine(board: BoardGrid, r: number, c: number, dr: number, dc: number): number {
  let count = board[r][c] ? 1 : 0;
  let cr = r + dr;
  let cc = c + dc;
  while (inBounds(cr, cc)) {
    if (board[cr][cc]) count++;
    cr += dr;
    cc += dc;
  }
  cr = r - dr;
  cc = c - dc;
  while (inBounds(cr, cc)) {
    if (board[cr][cc]) count++;
    cr -= dr;
    cc -= dc;
  }
  return count;
}

export function getLOALegalMoves(
  board: BoardGrid,
  turn: Color,
  filterSquare?: Square
): LOAMove[] {
  const moves: LOAMove[] = [];

  const scan = (r: number, c: number) => {
    const p = board[r][c];
    if (!p || p.color !== turn) return;
    const from = coordsToSquare(r, c);

    for (const [adr, adc] of LOA_AXES) {
      const dist = countPiecesOnLine(board, r, c, adr, adc);
      for (const dirSign of [1, -1]) {
        const dr = adr * dirSign;
        const dc = adc * dirSign;
        const tr = r + dr * dist;
        const tc = c + dc * dist;
        if (!inBounds(tr, tc)) continue;

        // Cannot jump over enemy pieces in between
        let blocked = false;
        for (let step = 1; step < dist; step++) {
          const mid = board[r + dr * step][c + dc * step];
          if (mid && mid.color !== turn) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const dest = board[tr][tc];
        if (dest && dest.color === turn) continue;

        const to = coordsToSquare(tr, tc);
        const cap = Boolean(dest);
        moves.push({
          from,
          to,
          color: turn,
          captured: cap,
          notation: cap ? `${from}×${to}` : `${from}-${to}`,
        });
      }
    }
  };

  if (filterSquare) {
    const { row, col } = squareToCoords(filterSquare);
    scan(row, col);
  } else {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        scan(r, c);
      }
    }
  }
  return moves;
}

export function getLOALegalTargets(
  board: BoardGrid,
  turn: Color,
  square: Square
): UnifiedLegalTarget[] {
  return getLOALegalMoves(board, turn, square).map((m) => ({
    to: m.to,
    isCapture: m.captured,
  }));
}

export function applyLOAMove(board: BoardGrid, move: LOAMove): BoardGrid {
  const next = cloneGrid(board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const moving = next[fromC.row][fromC.col];
  next[fromC.row][fromC.col] = null;
  if (moving) {
    next[toC.row][toC.col] = { ...moving };
  }
  return next;
}

export function isLOAConnected(board: BoardGrid, color: Color): boolean {
  const coords: Array<[number, number]> = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c]?.color === color) coords.push([r, c]);
    }
  }
  if (coords.length <= 1) return true;

  const visited = new Set<string>();
  const queue: Array<[number, number]> = [coords[0]];
  visited.add(`${coords[0][0]},${coords[0][1]}`);

  while (queue.length > 0) {
    const [cr, cc] = queue.shift()!;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = cr + dr;
        const nc = cc + dc;
        if (!inBounds(nr, nc)) continue;
        const key = `${nr},${nc}`;
        if (visited.has(key)) continue;
        if (board[nr][nc]?.color === color) {
          visited.add(key);
          queue.push([nr, nc]);
        }
      }
    }
  }

  return visited.size === coords.length;
}

export function evaluateLOAGameOver(
  board: BoardGrid,
  justMoved: Color,
  nextTurn: Color,
  totalMoves: number
): UnifiedGameOverState | null {
  const counts = countPieces(board);
  const moverWin = isLOAConnected(board, justMoved);
  const oppWin = isLOAConnected(board, nextTurn);

  if (moverWin) {
    return {
      winner: justMoved,
      reasonTitle: 'รวมกลุ่มหมากสำเร็จ (Connected Group)',
      reasonDetail: `${justMoved === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} เชื่อมต่อหมากทุกตัวเป็นกลุ่มเดียวกันได้สำเร็จ`,
      totalMoves,
      finalScore: counts,
    };
  }
  if (oppWin) {
    return {
      winner: nextTurn,
      reasonTitle: 'รวมกลุ่มหมากสำเร็จ (Connected Group)',
      reasonDetail: `${nextTurn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} เชื่อมต่อหมากทุกตัวเป็นกลุ่มเดียวกันได้สำเร็จ`,
      totalMoves,
      finalScore: counts,
    };
  }
  if (getLOALegalMoves(board, nextTurn).length === 0) {
    return {
      winner: 'draw',
      reasonTitle: 'ไม่มีตาเดินเหลืออยู่',
      reasonDetail: 'ฝ่ายที่ถึงตาเดินไม่มีตาเดินที่ถูกกติกา',
      totalMoves,
      finalScore: counts,
    };
  }
  return null;
}

function evaluateLOABoard(board: BoardGrid, perspective: Color): number {
  const opp: Color = perspective === 'w' ? 'b' : 'w';
  if (isLOAConnected(board, perspective)) return 90000;
  if (isLOAConnected(board, opp)) return -90000;

  const cohesion = (color: Color) => {
    const pts: Array<[number, number]> = [];
    let sumR = 0;
    let sumC = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (board[r][c]?.color === color) {
          pts.push([r, c]);
          sumR += r;
          sumC += c;
        }
      }
    }
    if (pts.length === 0) return 0;
    const comR = sumR / pts.length;
    const comC = sumC / pts.length;
    let totalDist = 0;
    let adjBonus = 0;
    for (const [r, c] of pts) {
      totalDist += Math.abs(r - comR) + Math.abs(c - comC);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc) && board[nr][nc]?.color === color) adjBonus += 4;
        }
      }
    }
    return adjBonus - totalDist * 8;
  };

  return cohesion(perspective) - cohesion(opp);
}

function loaAlphaBeta(
  board: BoardGrid,
  turn: Color,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const opp: Color = turn === 'w' ? 'b' : 'w';
  if (isLOAConnected(board, perspective)) return 90000 + depth * 100;
  if (isLOAConnected(board, opp)) return -90000 - depth * 100;
  if (depth === 0) return evaluateLOABoard(board, perspective);

  const moves = getLOALegalMoves(board, turn).slice(0, 22);
  if (moves.length === 0) return 0;

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const val = loaAlphaBeta(
        applyLOAMove(board, m),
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
      const val = loaAlphaBeta(
        applyLOAMove(board, m),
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

export function chooseLOAAIMove(
  board: BoardGrid,
  turn: Color,
  difficulty: AIDifficulty
): LOAMove | null {
  const moves = getLOALegalMoves(board, turn);
  if (moves.length === 0) return null;

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score: evaluateLOABoard(applyLOAMove(board, m), turn) + (Math.random() - 0.5) * 45,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(4, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 3;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: LOAMove[] = [];

  for (const m of moves.slice(0, 28)) {
    const nb = applyLOAMove(board, m);
    if (isLOAConnected(nb, turn)) return m;
    const val = loaAlphaBeta(nb, opp, depth - 1, -Infinity, Infinity, false, turn);
    if (val > bestScore + 2) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 2) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
