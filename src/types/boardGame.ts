import type { Color, PieceSymbol, Square } from 'chess.js';
import type { SerializedSession } from '../engine/boardSession.ts';
import type {
  AIDifficulty,
  BoardTheme,
  CameraPreset,
  PieceSkinId,
  PlayerSideChoice,
  TimeControlKey,
} from './chess.ts';

export type GameId =
  | 'chess'
  | 'makruk'
  | 'makhot'
  | 'checkers'
  | 'othello'
  | 'makneep'
  | 'chess960'
  | 'antichess'
  | 'breakthrough'
  | 'loa';

export type ExtendedGameMode = 'ai' | 'local' | 'online' | 'boss' | 'puzzle';

export type UnifiedPieceCode =
  | PieceSymbol // chess, chess960, antichess, breakthrough (p): p, r, n, b, q, k
  | 'mk' // Makruk Khun (ขุน)
  | 'mm' // Makruk Met (เม็ด)
  | 'mc' // Makruk Khon (โคน)
  | 'mn' // Makruk Ma (ม้า)
  | 'mr' // Makruk Rua (เรือ)
  | 'mp' // Makruk Bia (เบี้ยคว่ำ)
  | 'mP' // Makruk Bia Ngai (เบี้ยหงาย)
  | 'cp' // Checkers / Mak Hot Man (หมากเบี้ย)
  | 'ck' // Checkers / Mak Hot King (ตัวฮอส)
  | 'od' // Othello Disc (หมากหนีบโอเทลโล่)
  | 'st'; // Carved Royal Stone (หมากหนีบไทย / Lines of Action)

export interface BoardCellPiece {
  type: UnifiedPieceCode;
  color: Color;
}

export type BoardGrid = Array<Array<BoardCellPiece | null>>; // [row 0=rank8 .. row 7=rank1][col 0=a .. col 7=h]

export interface GameCatalogMeta {
  id: GameId;
  nameTh: string;
  subtitleTh: string;
  rulesSummaryTh: string;
  defaultTheme: BoardTheme;
  supportsPromotionModal: boolean;
  hasCheckState: boolean;
  firstTurn: Color;
  scoreMode: 'material' | 'count';
}

export const GAME_CATALOG: Record<GameId, GameCatalogMeta> = {
  chess: {
    id: 'chess',
    nameTh: 'หมากรุกสากล',
    subtitleTh: 'Royal Staunton · กติกา FIDE สากล',
    rulesSummaryTh: 'รุกฆาตคิงฝ่ายตรงข้าม ครบทุกกติกา Castling, En Passant และเลื่อนขั้นเบี้ย',
    defaultTheme: 'walnut',
    supportsPromotionModal: true,
    hasCheckState: true,
    firstTurn: 'w',
    scoreMode: 'material',
  },
  makruk: {
    id: 'makruk',
    nameTh: 'หมากรุกไทย',
    subtitleTh: 'Makruk Thai · ขุน เม็ด โคน ม้า เรือ เบี้ยหงาย',
    rulesSummaryTh: 'หมากรุกไทยแท้ 8×8 เบี้ยขึ้นแถว 6 หงายอัตโนมัติ รุกจนขุนเพื่อคว้าชัย',
    defaultTheme: 'walnut',
    supportsPromotionModal: false,
    hasCheckState: true,
    firstTurn: 'w',
    scoreMode: 'material',
  },
  makhot: {
    id: 'makhot',
    nameTh: 'หมากฮอสไทย',
    subtitleTh: 'Mak Hot · ฝ่ายละ 8 ตัว ฮอสบินไกลสุดกระดาน',
    rulesSummaryTh: 'ตั้งหมากฝ่ายละ 8 ตัว กินบังคับและกินหลายต่อ เมื่อเข้าฮอสเดินและกินได้ไกลตลอดแนวทแยง',
    defaultTheme: 'walnut',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'w',
    scoreMode: 'count',
  },
  checkers: {
    id: 'checkers',
    nameTh: 'หมากฮอสสากล',
    subtitleTh: 'Tournament Checkers · ฝ่ายละ 12 ตัว กินหลายต่อ',
    rulesSummaryTh: 'เดินทแยงบนช่องเข้ม กินบังคับและกระโดดกินต่อเนื่อง เข้าฮอสเดินได้ 4 ทิศ',
    defaultTheme: 'marble',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'w',
    scoreMode: 'count',
  },
  othello: {
    id: 'othello',
    nameTh: 'โอเทลโล่',
    subtitleTh: 'Othello Reversi · วางหนีบพลิกหมาก 3 มิติ',
    rulesSummaryTh: 'วางหมากหนีบแนวตรงหรือทแยงเพื่อพลิกหมากคู่แข่งเป็นสีเรา นับจำนวนเมื่อจบกระดาน',
    defaultTheme: 'emerald',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'b',
    scoreMode: 'count',
  },
  makneep: {
    id: 'makneep',
    nameTh: 'หมากหนีบไทย',
    subtitleTh: 'Mak Neep · เดินแนวตรงล้อมหนีบกินหมาก',
    rulesSummaryTh: 'เดินแนวตรงได้ไม่จำกัดระยะ หนีบหมากคู่แข่งให้อยู่ตรงกลางระหว่างหมากเราเพื่อกิน',
    defaultTheme: 'walnut',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'w',
    scoreMode: 'count',
  },
  chess960: {
    id: 'chess960',
    nameTh: 'หมากรุกสลับที่',
    subtitleTh: 'Chess960 · สุ่มตำแหน่งแถวหลัง 960 แบบ',
    rulesSummaryTh: 'สุ่มจัดทัพแถวหลังแบบสมมาตรทั้งสองฝั่ง ลดการจำสูตรเปิดเกม พร้อมกติการุกฆาตสากล',
    defaultTheme: 'marble',
    supportsPromotionModal: true,
    hasCheckState: true,
    firstTurn: 'w',
    scoreMode: 'material',
  },
  antichess: {
    id: 'antichess',
    nameTh: 'หมากรุกกินหมด',
    subtitleTh: 'Antichess · บังคับกิน เสียหมากหมดชนะ',
    rulesSummaryTh: 'ไม่มีการรุก คิงถูกกินได้ บังคับกินเมื่อมีโอกาส ใครเสียหมากหมดกระดานก่อนชนะทันที',
    defaultTheme: 'marble',
    supportsPromotionModal: true,
    hasCheckState: false,
    firstTurn: 'w',
    scoreMode: 'count',
  },
  breakthrough: {
    id: 'breakthrough',
    nameTh: 'Breakthrough',
    subtitleTh: 'ทะลวงแนวรุก · เบี้ยถึงฝั่งตรงข้ามก่อนชนะ',
    rulesSummaryTh: 'เดินเบี้ยตรงหรือทแยงหน้า 1 ช่อง กินทแยงหน้า พาเบี้ยถึงแถวหลังสุดอีกฝั่งได้ก่อนชนะ',
    defaultTheme: 'emerald',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'w',
    scoreMode: 'count',
  },
  loa: {
    id: 'loa',
    nameTh: 'Lines of Action',
    subtitleTh: 'ต่อสายกลยุทธ์ · รวมกลุ่มหมากเป็นหนึ่งเดียว',
    rulesSummaryTh: 'ระยะเดินเท่ากับจำนวนหมากทั้งหมดในแนวนั้น กระโดดข้ามพวกเดียวกันได้ ใครรวมกลุ่มสำเร็จก่อนชนะ',
    defaultTheme: 'emerald',
    supportsPromotionModal: false,
    hasCheckState: false,
    firstTurn: 'b',
    scoreMode: 'count',
  },
};

export const GAME_ORDER: GameId[] = [
  'chess',
  'makruk',
  'makhot',
  'checkers',
  'othello',
  'makneep',
  'chess960',
  'antichess',
  'breakthrough',
  'loa',
];

export interface UnifiedGameConfig {
  gameId: GameId;
  mode: ExtendedGameMode;
  difficulty: AIDifficulty;
  playerSide: PlayerSideChoice;
  timeControl: TimeControlKey;
  boardTheme: BoardTheme;
}

export interface UnifiedMoveRecord {
  moveNumber: number;
  notation: string;
  from: Square;
  to: Square;
  color: Color;
  piece: UnifiedPieceCode;
  captured?: UnifiedPieceCode;
  capturedCount?: number;
  flippedCount?: number;
  promotion?: UnifiedPieceCode;
  isCheck?: boolean;
  isCheckmate?: boolean;
  isCastle?: boolean;
  isMultiJump?: boolean;
}

export interface UnifiedLegalTarget {
  to: Square;
  isCapture: boolean;
  isCastle?: boolean;
  isEnPassant?: boolean;
  isPromotion?: boolean;
  flipsCount?: number;
}

export interface UnifiedGameOverState {
  winner: Color | 'draw';
  reasonTitle: string;
  reasonDetail: string;
  totalMoves: number;
  finalScore?: { w: number; b: number };
}

export interface UnifiedBoardSyncOptions {
  animateMove?: boolean;
  lastMove?: {
    from: Square;
    to: Square;
    isCapture?: boolean;
    isCastle?: boolean;
    castleRook?: { from: Square; to: Square };
    capturedSquares?: Square[];
    flippedSquares?: Square[];
    isPlacement?: boolean;
  };
  checkSquare?: Square | null;
  totalInitialPieces?: number;
}

export interface OnlineRoomSummary {
  code: string;
  gameId: GameId;
  timeControl: TimeControlKey;
  hostName: string;
  playersCount: number;
  createdAt: number;
}

export interface OnlineRoomSnapshot {
  code: string;
  gameId: GameId;
  timeControl: TimeControlKey;
  yourRole: Color | 'spectator';
  players: {
    w: { name: string; connected: boolean } | null;
    b: { name: string; connected: boolean } | null;
  };
  spectatorsCount: number;
  turn: Color;
  inCheck: boolean;
  checkSquare: Square | null;
  chainSquare: Square | null;
  board: BoardGrid;
  moves: UnifiedMoveRecord[];
  clocks: { w: number; b: number };
  gameOver: UnifiedGameOverState | null;
  lastMove?: UnifiedBoardSyncOptions['lastMove'];
  passedPlayer?: Color | null;
  rematchVotes: Color[];
  totalInitialPieces: number;
  serialized?: SerializedSession;
}

export type {
  AIDifficulty,
  BoardTheme,
  CameraPreset,
  PieceSkinId,
  PlayerSideChoice,
  TimeControlKey,
};

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export function squareToCoords(sq: Square): { row: number; col: number } {
  const col = sq.charCodeAt(0) - 97; // a=0..h=7
  const rank = Number(sq[1]); // 1..8
  const row = 8 - rank; // rank8=0 .. rank1=7
  return { row, col };
}

export function coordsToSquare(row: number, col: number): Square {
  return `${FILES[col]}${8 - row}` as Square;
}

export function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}
