import type { Color, PieceSymbol, Square } from 'chess.js';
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

export interface ChessVariantMove {
  from: Square;
  to: Square;
  piece: PieceSymbol;
  color: Color;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
  isEnPassant?: boolean;
  isCastle?: 'k' | 'q';
  rookFrom?: Square;
  rookTo?: Square;
  notation: string;
}

export interface ChessVariantState {
  variant: 'chess960' | 'antichess';
  board: BoardGrid;
  turn: Color;
  castling: {
    wKCol: number | null; // null if lost kingside
    wQCol: number | null; // null if lost queenside
    bKCol: number | null;
    bQCol: number | null;
    wKingStartCol: number;
    bKingStartCol: number;
  };
  enPassantTarget: Square | null;
  halfMoveClock: number;
  fullMoveNumber: number;
  positionCounts: Record<string, number>;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function generateChess960BackRank(): PieceSymbol[] {
  const rank: Array<PieceSymbol | null> = Array(8).fill(null);
  // 1. Light-square Bishop (odd indices: 1,3,5,7) and Dark-square Bishop (even: 0,2,4,6)
  const evenCols = [0, 2, 4, 6];
  const oddCols = [1, 3, 5, 7];
  rank[evenCols[Math.floor(Math.random() * 4)]] = 'b';
  rank[oddCols[Math.floor(Math.random() * 4)]] = 'b';

  // 2. Queen on one of remaining 6 squares
  const emptyAfterB = rank.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  rank[emptyAfterB[Math.floor(Math.random() * emptyAfterB.length)]] = 'q';

  // 3. Knights on 2 of remaining 5 squares
  for (let k = 0; k < 2; k++) {
    const empty = rank.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    rank[empty[Math.floor(Math.random() * empty.length)]] = 'n';
  }

  // 4. Remaining 3 squares MUST be Rook, King, Rook in left-to-right order
  const lastThree = rank.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  rank[lastThree[0]] = 'r';
  rank[lastThree[1]] = 'k';
  rank[lastThree[2]] = 'r';

  return rank as PieceSymbol[];
}

export function createInitialChessVariantState(
  variant: 'chess960' | 'antichess'
): ChessVariantState {
  const backRank: PieceSymbol[] =
    variant === 'chess960'
      ? generateChess960BackRank()
      : ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

  const board: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCellPiece | null>(8).fill(null));
  for (let c = 0; c < 8; c++) {
    board[0][c] = { type: backRank[c], color: 'b' };
    board[1][c] = { type: 'p', color: 'b' };
    board[6][c] = { type: 'p', color: 'w' };
    board[7][c] = { type: backRank[c], color: 'w' };
  }

  const kingCol = backRank.indexOf('k');
  const qRookCol = backRank.indexOf('r');
  const kRookCol = backRank.lastIndexOf('r');

  const state: ChessVariantState = {
    variant,
    board,
    turn: 'w',
    castling:
      variant === 'chess960'
        ? {
            wKCol: kRookCol,
            wQCol: qRookCol,
            bKCol: kRookCol,
            bQCol: qRookCol,
            wKingStartCol: kingCol,
            bKingStartCol: kingCol,
          }
        : {
            wKCol: null,
            wQCol: null,
            bKCol: null,
            bQCol: null,
            wKingStartCol: kingCol,
            bKingStartCol: kingCol,
          },
    enPassantTarget: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    positionCounts: {},
  };
  state.positionCounts[serializeVariantKey(state)] = 1;
  return state;
}

export function serializeVariantKey(state: ChessVariantState): string {
  let s = `${state.turn}:${state.enPassantTarget ?? '-'}:`;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      s += p ? `${p.color}${p.type}` : '..';
    }
  }
  return s;
}

function isSquareAttacked(board: BoardGrid, tr: number, tc: number, attacker: Color): boolean {
  // Knights
  const kOff = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of kOff) {
    const r = tr + dr;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.color === attacker && p.type === 'n') return true;
    }
  }

  // Orthogonal rays (r, q)
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === attacker && (p.type === 'r' || p.type === 'q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Diagonal rays (b, q)
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === attacker && (p.type === 'b' || p.type === 'q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Pawns
  const pawnDir = attacker === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const r = tr + pawnDir;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.color === attacker && p.type === 'p') return true;
    }
  }

  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = tr + dr;
      const c = tc + dc;
      if (inBounds(r, c)) {
        const p = board[r][c];
        if (p && p.color === attacker && p.type === 'k') return true;
      }
    }
  }
  return false;
}

export function findVariantKing(board: BoardGrid, color: Color): { row: number; col: number } | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') return { row: r, col: c };
    }
  }
  return null;
}

export function isVariantInCheck(state: ChessVariantState, color: Color): boolean {
  if (state.variant === 'antichess') return false;
  const kp = findVariantKing(state.board, color);
  if (!kp) return false;
  return isSquareAttacked(state.board, kp.row, kp.col, color === 'w' ? 'b' : 'w');
}

function generatePseudoMoves(state: ChessVariantState): ChessVariantMove[] {
  const { board, turn, variant, enPassantTarget } = state;
  const moves: ChessVariantMove[] = [];
  const promoPieces: PieceSymbol[] =
    variant === 'antichess' ? ['q', 'r', 'b', 'n', 'k'] : ['q', 'r', 'b', 'n'];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== turn) continue;
      const type = p.type as PieceSymbol;
      const from = coordsToSquare(r, c);

      if (type === 'p') {
        const fwd = turn === 'w' ? -1 : 1;
        const startRow = turn === 'w' ? 6 : 1;
        const promoRow = turn === 'w' ? 0 : 7;

        const nr = r + fwd;
        if (inBounds(nr, c) && !board[nr][c]) {
          const to = coordsToSquare(nr, c);
          if (nr === promoRow) {
            for (const pr of promoPieces) {
              moves.push({
                from,
                to,
                piece: 'p',
                color: turn,
                promotion: pr,
                notation: `${to}=${pr.toUpperCase()}`,
              });
            }
          } else {
            moves.push({ from, to, piece: 'p', color: turn, notation: to });
            if (r === startRow) {
              const nr2 = r + fwd * 2;
              if (!board[nr2][c]) {
                moves.push({
                  from,
                  to: coordsToSquare(nr2, c),
                  piece: 'p',
                  color: turn,
                  notation: coordsToSquare(nr2, c),
                });
              }
            }
          }
        }

        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const dest = board[nr][nc];
          const to = coordsToSquare(nr, nc);
          if (dest && dest.color !== turn) {
            const cap = dest.type as PieceSymbol;
            if (nr === promoRow) {
              for (const pr of promoPieces) {
                moves.push({
                  from,
                  to,
                  piece: 'p',
                  color: turn,
                  captured: cap,
                  promotion: pr,
                  notation: `${from[0]}x${to}=${pr.toUpperCase()}`,
                });
              }
            } else {
              moves.push({
                from,
                to,
                piece: 'p',
                color: turn,
                captured: cap,
                notation: `${from[0]}x${to}`,
              });
            }
          } else if (enPassantTarget && to === enPassantTarget) {
            moves.push({
              from,
              to,
              piece: 'p',
              color: turn,
              captured: 'p',
              isEnPassant: true,
              notation: `${from[0]}x${to}`,
            });
          }
        }
      } else if (type === 'n') {
        const jumps = [
          [-2, -1], [-2, 1], [-1, -2], [-1, 2],
          [1, -2], [1, 2], [2, -1], [2, 1],
        ];
        for (const [dr, dc] of jumps) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const dest = board[nr][nc];
          if (dest && dest.color === turn) continue;
          const to = coordsToSquare(nr, nc);
          moves.push({
            from,
            to,
            piece: 'n',
            color: turn,
            captured: dest ? (dest.type as PieceSymbol) : undefined,
            notation: `N${dest ? 'x' : ''}${to}`,
          });
        }
      } else if (type === 'b' || type === 'r' || type === 'q') {
        const dirs =
          type === 'b'
            ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
            : type === 'r'
              ? [[-1, 0], [1, 0], [0, -1], [0, 1]]
              : [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]];
        const sym = type.toUpperCase();
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const dest = board[nr][nc];
            const to = coordsToSquare(nr, nc);
            if (!dest) {
              moves.push({ from, to, piece: type, color: turn, notation: `${sym}${to}` });
            } else {
              if (dest.color !== turn) {
                moves.push({
                  from,
                  to,
                  piece: type,
                  color: turn,
                  captured: dest.type as PieceSymbol,
                  notation: `${sym}x${to}`,
                });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (type === 'k') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const dest = board[nr][nc];
            if (dest && dest.color === turn) continue;
            const to = coordsToSquare(nr, nc);
            moves.push({
              from,
              to,
              piece: 'k',
              color: turn,
              captured: dest ? (dest.type as PieceSymbol) : undefined,
              notation: `K${dest ? 'x' : ''}${to}`,
            });
          }
        }

        // Chess960 Castling (King lands on g/c file, Rook lands on f/d file)
        if (variant === 'chess960') {
          const homeRow = turn === 'w' ? 7 : 0;
          const kStart = turn === 'w' ? state.castling.wKingStartCol : state.castling.bKingStartCol;
          const kRookCol = turn === 'w' ? state.castling.wKCol : state.castling.bKCol;
          const qRookCol = turn === 'w' ? state.castling.wQCol : state.castling.bQCol;
          const opp: Color = turn === 'w' ? 'b' : 'w';

          const tryCastle = (rookCol: number | null, kingDestCol: number, rookDestCol: number, side: 'k' | 'q') => {
            if (rookCol === null || r !== homeRow || c !== kStart) return;
            const rookPiece = board[homeRow][rookCol];
            if (!rookPiece || rookPiece.color !== turn || rookPiece.type !== 'r') return;

            // Check all squares between min(kStart, rookCol, kingDestCol, rookDestCol) .. max(...) are empty except King and Rook themselves
            const minC = Math.min(kStart, rookCol, kingDestCol, rookDestCol);
            const maxC = Math.max(kStart, rookCol, kingDestCol, rookDestCol);
            for (let col = minC; col <= maxC; col++) {
              if (col === kStart || col === rookCol) continue;
              if (board[homeRow][col] !== null) return;
            }

            // King's path from kStart to kingDestCol (inclusive) must not be attacked
            const step = kingDestCol >= kStart ? 1 : -1;
            for (let col = kStart; ; col += step) {
              if (isSquareAttacked(board, homeRow, col, opp)) return;
              if (col === kingDestCol) break;
            }

            moves.push({
              from,
              to: coordsToSquare(homeRow, kingDestCol),
              piece: 'k',
              color: turn,
              isCastle: side,
              rookFrom: coordsToSquare(homeRow, rookCol),
              rookTo: coordsToSquare(homeRow, rookDestCol),
              notation: side === 'k' ? 'O-O' : 'O-O-O',
            });
          };

          tryCastle(kRookCol, 6, 5, 'k');
          tryCastle(qRookCol, 2, 3, 'q');
        }
      }
    }
  }
  return moves;
}

export function applyChessVariantMove(
  state: ChessVariantState,
  move: ChessVariantMove
): ChessVariantState {
  const nextBoard = cloneGrid(state.board);
  const fromC = squareToCoords(move.from);
  const toC = squareToCoords(move.to);
  const nextCastling = { ...state.castling };

  if (move.isCastle && move.rookFrom && move.rookTo) {
    const rf = squareToCoords(move.rookFrom);
    const rt = squareToCoords(move.rookTo);
    nextBoard[fromC.row][fromC.col] = null;
    nextBoard[rf.row][rf.col] = null;
    nextBoard[toC.row][toC.col] = { type: 'k', color: move.color };
    nextBoard[rt.row][rt.col] = { type: 'r', color: move.color };
  } else {
    nextBoard[fromC.row][fromC.col] = null;
    if (move.isEnPassant) {
      nextBoard[fromC.row][toC.col] = null;
    }
    nextBoard[toC.row][toC.col] = {
      type: move.promotion ?? move.piece,
      color: move.color,
    };
  }

  // Revoke castling rights when King or Rook moves or is captured
  if (move.color === 'w') {
    if (move.piece === 'k') {
      nextCastling.wKCol = null;
      nextCastling.wQCol = null;
    } else if (move.piece === 'r' && fromC.row === 7) {
      if (fromC.col === nextCastling.wKCol) nextCastling.wKCol = null;
      if (fromC.col === nextCastling.wQCol) nextCastling.wQCol = null;
    }
  } else {
    if (move.piece === 'k') {
      nextCastling.bKCol = null;
      nextCastling.bQCol = null;
    } else if (move.piece === 'r' && fromC.row === 0) {
      if (fromC.col === nextCastling.bKCol) nextCastling.bKCol = null;
      if (fromC.col === nextCastling.bQCol) nextCastling.bQCol = null;
    }
  }
  if (toC.row === 7) {
    if (toC.col === nextCastling.wKCol) nextCastling.wKCol = null;
    if (toC.col === nextCastling.wQCol) nextCastling.wQCol = null;
  } else if (toC.row === 0) {
    if (toC.col === nextCastling.bKCol) nextCastling.bKCol = null;
    if (toC.col === nextCastling.bQCol) nextCastling.bQCol = null;
  }

  // En passant square
  let nextEp: Square | null = null;
  if (move.piece === 'p' && Math.abs(toC.row - fromC.row) === 2) {
    nextEp = coordsToSquare((fromC.row + toC.row) / 2, fromC.col);
  }

  const nextTurn: Color = move.color === 'w' ? 'b' : 'w';
  const nextHalf = move.piece === 'p' || move.captured ? 0 : state.halfMoveClock + 1;
  const nextFull = move.color === 'b' ? state.fullMoveNumber + 1 : state.fullMoveNumber;

  const nextState: ChessVariantState = {
    variant: state.variant,
    board: nextBoard,
    turn: nextTurn,
    castling: nextCastling,
    enPassantTarget: nextEp,
    halfMoveClock: nextHalf,
    fullMoveNumber: nextFull,
    positionCounts: { ...state.positionCounts },
  };
  const key = serializeVariantKey(nextState);
  nextState.positionCounts[key] = (nextState.positionCounts[key] ?? 0) + 1;
  return nextState;
}

export function getChessVariantLegalMoves(
  state: ChessVariantState,
  filterSquare?: Square
): ChessVariantMove[] {
  const pseudo = generatePseudoMoves(state);
  let legal: ChessVariantMove[] = [];

  if (state.variant === 'antichess') {
    const captures = pseudo.filter((m) => Boolean(m.captured));
    legal = captures.length > 0 ? captures : pseudo;
  } else {
    for (const m of pseudo) {
      const ns = applyChessVariantMove(state, m);
      if (!isVariantInCheck(ns, state.turn)) {
        legal.push(m);
      }
    }
  }

  return filterSquare ? legal.filter((m) => m.from === filterSquare) : legal;
}

export function getChessVariantLegalTargets(
  state: ChessVariantState,
  square: Square
): UnifiedLegalTarget[] {
  const moves = getChessVariantLegalMoves(state, square);
  const seen = new Set<Square>();
  const out: UnifiedLegalTarget[] = [];
  for (const m of moves) {
    if (seen.has(m.to)) continue;
    seen.add(m.to);
    out.push({
      to: m.to,
      isCapture: Boolean(m.captured),
      isCastle: Boolean(m.isCastle),
      isEnPassant: Boolean(m.isEnPassant),
      isPromotion: Boolean(m.promotion),
    });
  }
  return out;
}

export function countVariantPieces(board: BoardGrid): { w: number; b: number } {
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

export function evaluateChessVariantGameOver(
  state: ChessVariantState,
  totalMoves: number
): UnifiedGameOverState | null {
  const legal = getChessVariantLegalMoves(state);
  const counts = countVariantPieces(state.board);

  if (state.variant === 'antichess') {
    if (counts.w === 0) {
      return {
        winner: 'w',
        reasonTitle: 'เสียหมากหมดกระดาน (Antichess)',
        reasonDetail: 'ฝ่ายขาวสละหมากจนหมดกระดานเป็นฝ่ายแรก จึงเป็นผู้ชนะ',
        totalMoves,
        finalScore: counts,
      };
    }
    if (counts.b === 0) {
      return {
        winner: 'b',
        reasonTitle: 'เสียหมากหมดกระดาน (Antichess)',
        reasonDetail: 'ฝ่ายดำสละหมากจนหมดกระดานเป็นฝ่ายแรก จึงเป็นผู้ชนะ',
        totalMoves,
        finalScore: counts,
      };
    }
    if (legal.length === 0) {
      return {
        winner: state.turn,
        reasonTitle: 'อับหมากชนะ (Stalemate Win)',
        reasonDetail: `${state.turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ไม่มีตาเดินเหลืออยู่ จึงเป็นผู้ชนะตามกติกา Antichess`,
        totalMoves,
        finalScore: counts,
      };
    }
    if (state.halfMoveClock >= 100) {
      return {
        winner: 'draw',
        reasonTitle: 'เสมอตามกติกา 50 ตา',
        reasonDetail: 'เดินครบ 50 ตาโดยไม่มีการเดินเบี้ยหรือกินหมาก',
        totalMoves,
        finalScore: counts,
      };
    }
    return null;
  }

  // Chess960
  if (legal.length === 0) {
    if (isVariantInCheck(state, state.turn)) {
      const winner: Color = state.turn === 'w' ? 'b' : 'w';
      return {
        winner,
        reasonTitle: 'รุกฆาต (Checkmate)',
        reasonDetail: `${winner === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} รุกฆาตคิงฝ่ายตรงข้ามสำเร็จ`,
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
  const key = serializeVariantKey(state);
  if ((state.positionCounts[key] ?? 0) >= 3) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอจากการเดินซ้ำ 3 ครั้ง',
      reasonDetail: 'รูปกระดานซ้ำตำแหน่งเดิมครบ 3 ครั้ง',
      totalMoves,
    };
  }
  if (state.halfMoveClock >= 100) {
    return {
      winner: 'draw',
      reasonTitle: 'เสมอตามกติกา 50 ตา',
      reasonDetail: 'เดินครบ 50 ตาโดยไม่มีการเดินเบี้ยหรือกินหมาก',
      totalMoves,
    };
  }
  return null;
}

function evaluateVariantBoard(state: ChessVariantState, perspective: Color): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p) continue;
      const type = p.type as PieceSymbol;
      const base = type === 'k' && state.variant === 'antichess' ? 280 : PIECE_VALUES[type];
      const center = (3.5 - Math.abs(3.5 - r)) + (3.5 - Math.abs(3.5 - c));
      const val = base + Math.round(center * 4);
      if (state.variant === 'antichess') {
        // In antichess, having FEWER / weaker pieces is BETTER!
        score += p.color === perspective ? -val : val;
      } else {
        score += p.color === perspective ? val : -val;
      }
    }
  }
  return score;
}

function variantAlphaBeta(
  state: ChessVariantState,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  perspective: Color
): number {
  const over = evaluateChessVariantGameOver(state, 0);
  if (over) {
    if (over.winner === 'draw') return 0;
    return over.winner === perspective ? 900000 + depth * 100 : -900000 - depth * 100;
  }
  if (depth === 0) return evaluateVariantBoard(state, perspective);

  const moves = getChessVariantLegalMoves(state).slice(0, 26);

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const val = variantAlphaBeta(
        applyChessVariantMove(state, m),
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
      const val = variantAlphaBeta(
        applyChessVariantMove(state, m),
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

export function chooseChessVariantAIMove(
  state: ChessVariantState,
  difficulty: AIDifficulty
): ChessVariantMove | null {
  const moves = getChessVariantLegalMoves(state);
  if (moves.length === 0) return null;

  const turn = state.turn;
  if (difficulty === 'beginner') {
    const scored = moves.map((m) => ({
      move: m,
      score:
        evaluateVariantBoard(applyChessVariantMove(state, m), turn) + (Math.random() - 0.5) * 90,
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }

  const depth = difficulty === 'intermediate' ? 2 : 3;
  let bestScore = -Infinity;
  let bestMoves: ChessVariantMove[] = [];

  for (const m of moves) {
    const ns = applyChessVariantMove(state, m);
    const over = evaluateChessVariantGameOver(ns, 0);
    if (over && over.winner === turn) return m;
    const val = variantAlphaBeta(ns, depth - 1, -Infinity, Infinity, false, turn);
    if (val > bestScore + 4) {
      bestScore = val;
      bestMoves = [m];
    } else if (Math.abs(val - bestScore) <= 4) {
      bestMoves.push(m);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)] ?? moves[0];
}
