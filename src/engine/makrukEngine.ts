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
  type UnifiedPieceCode,
} from '../types/boardGame.ts';

export type MakrukPieceType = 'mk' | 'mm' | 'mc' | 'mn' | 'mr' | 'mp' | 'mP';

export interface MakrukMove {
  from: Square;
  to: Square;
  piece: MakrukPieceType;
  color: Color;
  captured?: MakrukPieceType;
  promoted?: boolean;
  notation: string;
}

export interface MakrukSnapshot {
  board: BoardGrid;
  turn: Color;
  halfMoveClock: number;
  fullMoveNumber: number;
  positionCounts: Record<string, number>;
}

const MAKRUK_VALUES: Record<MakrukPieceType, number> = {
  mp: 100,
  mP: 165,
  mm: 170,
  mc: 280,
  mn: 320,
  mr: 520,
  mk: 20000,
};

const MAKRUK_LABELS: Record<MakrukPieceType, string> = {
  mk: 'ขุน',
  mm: 'เม็ด',
  mc: 'โคน',
  mn: 'ม้า',
  mr: 'เรือ',
  mp: 'เบี้ย',
  mP: 'หงาย',
};

// Positional tables from White's perspective (row 0 = rank 8 .. row 7 = rank 1)
const KHON_PST = [
  [-10, -5, 0, 0, 0, 0, -5, -10],
  [-5, 5, 10, 10, 10, 10, 5, -5],
  [0, 10, 15, 20, 20, 15, 10, 0],
  [0, 10, 20, 25, 25, 20, 10, 0],
  [0, 10, 18, 22, 22, 18, 10, 0],
  [0, 8, 12, 14, 14, 12, 8, 0],
  [-5, 4, 8, 10, 10, 8, 4, -5],
  [-10, -5, 0, 5, 5, 0, -5, -10],
];

const MA_PST = [
  [-40, -30, -20, -20, -20, -20, -30, -40],
  [-30, -10, 0, 5, 5, 0, -10, -30],
  [-20, 5, 12, 16, 16, 12, 5, -20],
  [-20, 5, 16, 22, 22, 16, 5, -20],
  [-20, 0, 14, 20, 20, 14, 0, -20],
  [-20, 5, 10, 14, 14, 10, 5, -20],
  [-30, -10, 0, 5, 5, 0, -10, -30],
  [-40, -30, -20, -20, -20, -20, -30, -40],
];

const BIA_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [45, 50, 55, 60, 60, 55, 50, 45], // rank 6 promotion zone
  [18, 22, 26, 30, 30, 26, 22, 18],
  [8, 12, 15, 18, 18, 15, 12, 8],
  [0, 2, 4, 6, 6, 4, 2, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createInitialMakrukBoard(): BoardGrid {
  const grid: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));

  // Black back rank (row 0 = rank 8): Rua, Ma, Khon, Met, Khun, Khon, Ma, Rua
  const blackBack: MakrukPieceType[] = ['mr', 'mn', 'mc', 'mm', 'mk', 'mc', 'mn', 'mr'];
  for (let c = 0; c < 8; c++) {
    grid[0][c] = { type: blackBack[c], color: 'b' };
    grid[2][c] = { type: 'mp', color: 'b' }; // rank 6
  }

  // White back rank (row 7 = rank 1): Rua, Ma, Khon, Khun, Met, Khon, Ma, Rua
  const whiteBack: MakrukPieceType[] = ['mr', 'mn', 'mc', 'mk', 'mm', 'mc', 'mn', 'mr'];
  for (let c = 0; c < 8; c++) {
    grid[7][c] = { type: whiteBack[c], color: 'w' };
    grid[5][c] = { type: 'mp', color: 'w' }; // rank 3
  }

  return grid;
}

export function serializeMakrukBoardKey(board: BoardGrid, turn: Color): string {
  let s = turn + ':';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      s += cell ? `${cell.color}${cell.type}` : '..';
    }
  }
  return s;
}

function isSquareAttackedBy(board: BoardGrid, targetR: number, targetC: number, attacker: Color): boolean {
  // Check knight attacks
  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const r = targetR + dr;
    const c = targetC + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.color === attacker && p.type === 'mn') return true;
    }
  }

  // Check orthogonal rays (Rua)
  const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of ortho) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === attacker && p.type === 'mr') return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Check diagonal 1-step (Met, Bia Ngai, Khon, Khun, Bia capture)
  const diag = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diag) {
    const r = targetR + dr;
    const c = targetC + dc;
    if (!inBounds(r, c)) continue;
    const p = board[r][c];
    if (!p || p.color !== attacker) continue;
    if (p.type === 'mm' || p.type === 'mP' || p.type === 'mc' || p.type === 'mk') {
      return true;
    }
    if (p.type === 'mp') {
      // White pawn attacks upward (attacker row = targetR + 1 -> dr = +1)
      // Black pawn attacks downward (attacker row = targetR - 1 -> dr = -1)
      if (attacker === 'w' && dr === 1) return true;
      if (attacker === 'b' && dr === -1) return true;
    }
  }

  // Check orthogonal 1-step (Khun, and Khon forward step)
  for (const [dr, dc] of ortho) {
    const r = targetR + dr;
    const c = targetC + dc;
    if (!inBounds(r, c)) continue;
    const p = board[r][c];
    if (!p || p.color !== attacker) continue;
    if (p.type === 'mk') return true;
    if (p.type === 'mc') {
      // White Khon moves forward (upward, so from r = targetR + 1 -> dr = +1)
      if (attacker === 'w' && dr === 1 && dc === 0) return true;
      if (attacker === 'b' && dr === -1 && dc === 0) return true;
    }
  }

  return false;
}

export function findKhunSquare(board: BoardGrid, color: Color): { row: number; col: number } | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'mk') {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

export function isMakrukInCheck(board: BoardGrid, color: Color): boolean {
  const kingPos = findKhunSquare(board, color);
  if (!kingPos) return false;
  const enemy: Color = color === 'w' ? 'b' : 'w';
  return isSquareAttackedBy(board, kingPos.row, kingPos.col, enemy);
}

function generatePseudoMovesForSquare(board: BoardGrid, r: number, c: number): MakrukMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const color = piece.color;
  const type = piece.type as MakrukPieceType;
  const from = coordsToSquare(r, c);
  const moves: MakrukMove[] = [];
  const fwd = color === 'w' ? -1 : 1;

  const pushMove = (nr: number, nc: number, promoted = false) => {
    const dest = board[nr][nc];
    if (dest && dest.color === color) return;
    const to = coordsToSquare(nr, nc);
    const cap = dest ? (dest.type as MakrukPieceType) : undefined;
    const promoSuffix = promoted ? '(หงาย)' : '';
    const capSymbol = cap ? '×' : '-';
    moves.push({
      from,
      to,
      piece: type,
      color,
      captured: cap,
      promoted,
      notation: `${MAKRUK_LABELS[type]} ${from}${capSymbol}${to}${promoSuffix}`,
    });
  };

  if (type === 'mp') {
    // 1 step straight forward (cannot capture forward)
    const nr = r + fwd;
    if (inBounds(nr, c) && !board[nr][c]) {
      const promo = (color === 'w' && nr === 2) || (color === 'b' && nr === 5);
      pushMove(nr, c, promo);
    }
    // 1 step diagonally forward (only capture)
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (inBounds(nr, nc)) {
        const dest = board[nr][nc];
        if (dest && dest.color !== color) {
          const promo = (color === 'w' && nr === 2) || (color === 'b' && nr === 5);
          pushMove(nr, nc, promo);
        }
      }
    }
  } else if (type === 'mm' || type === 'mP') {
    for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc)) pushMove(nr, nc);
    }
  } else if (type === 'mc') {
    const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1], [fwd, 0]];
    for (const [dr, dc] of dirs) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc)) pushMove(nr, nc);
    }
  } else if (type === 'mn') {
    const jumps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of jumps) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc)) pushMove(nr, nc);
    }
  } else if (type === 'mr') {
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const dest = board[nr][nc];
        if (!dest) {
          pushMove(nr, nc);
        } else {
          if (dest.color !== color) pushMove(nr, nc);
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'mk') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc)) pushMove(nr, nc);
      }
    }
  }

  return moves;
}

export function applyMakrukMoveToBoard(board: BoardGrid, move: MakrukMove): BoardGrid {
  const next = cloneGrid(board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const moving = next[fromC.row][fromC.col];
  next[fromC.row][fromC.col] = null;
  if (moving) {
    next[toC.row][toC.col] = {
      type: move.promoted ? 'mP' : moving.type,
      color: moving.color,
    };
  }
  return next;
}

export function getMakrukLegalMoves(board: BoardGrid, turn: Color, square?: Square): MakrukMove[] {
  const legal: MakrukMove[] = [];
  const targets: Array<{ r: number; c: number }> = [];

  if (square) {
    const { row, col } = squareToCoords(square);
    const p = board[row][col];
    if (!p || p.color !== turn) return [];
    targets.push({ r: row, c: col });
  } else {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.color === turn) targets.push({ r: r, c: c });
      }
    }
  }

  for (const { r, c } of targets) {
    const pseudo = generatePseudoMovesForSquare(board, r, c);
    for (const m of pseudo) {
      const nextBoard = applyMakrukMoveToBoard(board, m);
      if (!isMakrukInCheck(nextBoard, turn)) {
        legal.push(m);
      }
    }
  }

  return legal;
}

export function getMakrukLegalTargets(board: BoardGrid, turn: Color, square: Square): UnifiedLegalTarget[] {
  return getMakrukLegalMoves(board, turn, square).map((m) => ({
    to: m.to,
    isCapture: Boolean(m.captured),
    isPromotion: m.promoted,
  }));
}

export function evaluateMakrukGameOver(
  board: BoardGrid,
  turn: Color,
  halfMoveClock: number,
  positionCounts: Record<string, number>,
  totalMoves: number
): UnifiedGameOverState | null {
  const legal = getMakrukLegalMoves(board, turn);
  const inCheck = isMakrukInCheck(board, turn);

  if (legal.length === 0) {
    if (inCheck) {
      const winner: Color = turn === 'w' ? 'b' : 'w';
      return {
        winner,
        reasonTitle: 'รุกจน (Checkmate)',
        reasonDetail: `${winner === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} รุกจนขุนฝ่ายตรงข้ามสำเร็จ`,
        totalMoves,
      };
    }
    return {
      winner: 'draw',
      reasonTitle: 'เสมอแบบอับ (Stalemate)',
      reasonDetail: 'ฝ่ายที่ถึงตาเดินไม่มีตาเดินที่ถูกกติกาและไม่ได้ถูกรุก',
      totalMoves,
    };
  }

  // Check insufficient material (only 2 Khuns left)
  let nonKingCount = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'mk') nonKingCount++;
    }
  }
  if (nonKingCount === 0) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอเพราะเหลือขุนเพียงสองฝ่าย',
      reasonDetail: 'ไม่สามารถทำรุกจนได้ตามกติกาหมากรุกไทย',
      totalMoves,
    };
  }

  const key = serializeMakrukBoardKey(board, turn);
  if ((positionCounts[key] ?? 0) >= 3) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอจากการเดินซ้ำ 3 ครั้ง',
      reasonDetail: 'รูปกระดานซ้ำตำแหน่งเดิมครบ 3 ครั้ง',
      totalMoves,
    };
  }

  if (halfMoveClock >= 128) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอตามกติกานับศักดิ์ 64 ตา',
      reasonDetail: 'เดินครบ 64 ตาเต็มโดยไม่มีการกินหมากหรือเดินเบี้ย',
      totalMoves,
    };
  }

  return null;
}

// --- Makruk AI (Alpha-Beta Pruning) ---
function evaluateMakrukBoard(board: BoardGrid, perspective: Color, turn: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const type = p.type as MakrukPieceType;
      const pstRow = p.color === 'w' ? r : 7 - r;
      let val = MAKRUK_VALUES[type];
      if (type === 'mc') val += KHON_PST[pstRow][c];
      else if (type === 'mn') val += MA_PST[pstRow][c];
      else if (type === 'mp') val += BIA_PST[pstRow][c];
      else if (type === 'mm' || type === 'mP') {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 4);
      }
      score += p.color === perspective ? val : -val;
    }
  }

  if (isMakrukInCheck(board, turn)) {
    score += turn === perspective ? -40 : 40;
  }

  return score;
}

function orderMakrukMoves(moves: MakrukMove[]): MakrukMove[] {
  return [...moves].sort((a, b) => {
    const sa = (a.captured ? MAKRUK_VALUES[a.captured] * 10 - MAKRUK_VALUES[a.piece] : 0) + (a.promoted ? 90 : 0);
    const sb = (b.captured ? MAKRUK_VALUES[b.captured] * 10 - MAKRUK_VALUES[b.piece] : 0) + (b.promoted ? 90 : 0);
    return sb - sa;
  });
}

function makrukAlphaBeta(
  board: BoardGrid,
  turn: Color,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const moves = getMakrukLegalMoves(board, turn);
  if (moves.length === 0) {
    if (isMakrukInCheck(board, turn)) {
      return turn === perspective ? -900000 - depth * 100 : 900000 + depth * 100;
    }
    return 0;
  }
  if (depth === 0) {
    return evaluateMakrukBoard(board, perspective, turn);
  }

  const ordered = orderMakrukMoves(moves);
  const nextTurn: Color = turn === 'w' ? 'b' : 'w';

  if (maximizing) {
    let best = -Infinity;
    for (const m of ordered) {
      const nb = applyMakrukMoveToBoard(board, m);
      const val = makrukAlphaBeta(nb, nextTurn, depth - 1, alpha, beta, false, perspective);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of ordered) {
      const nb = applyMakrukMoveToBoard(board, m);
      const val = makrukAlphaBeta(nb, nextTurn, depth - 1, alpha, beta, true, perspective);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseMakrukAIMove(
  board: BoardGrid,
  turn: Color,
  difficulty: AIDifficulty
): MakrukMove | null {
  const moves = orderMakrukMoves(getMakrukLegalMoves(board, turn));
  if (moves.length === 0) return null;

  if (difficulty === 'beginner') {
    const scored = moves.map((m) => {
      const nb = applyMakrukMoveToBoard(board, m);
      return {
        move: m,
        score: evaluateMakrukBoard(nb, turn, turn === 'w' ? 'b' : 'w') + (Math.random() - 0.5) * 95,
      };
    });
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 3;
  const nextTurn: Color = turn === 'w' ? 'b' : 'w';
  let bestScore = -Infinity;
  let bestMoves: MakrukMove[] = [];

  for (const m of moves) {
    const nb = applyMakrukMoveToBoard(board, m);
    // Immediate checkmate shortcut
    const oppMoves = getMakrukLegalMoves(nb, nextTurn);
    if (oppMoves.length === 0 && isMakrukInCheck(nb, nextTurn)) {
      return m;
    }
    const score = makrukAlphaBeta(nb, nextTurn, depth - 1, -Infinity, Infinity, false, turn);
    if (score > bestScore + 5) {
      bestScore = score;
      bestMoves = [m];
    } else if (Math.abs(score - bestScore) <= 5) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}

export function getMakrukPieceValue(code: UnifiedPieceCode): number {
  return MAKRUK_VALUES[code as MakrukPieceType] ?? 0;
}
