import type { Color, PieceSymbol, Square } from 'chess.js';

export type GamePhase = 'TITLE' | 'PLAYING' | 'GAME_OVER';
export type GameMode = 'ai' | 'local';
export type AIDifficulty = 'beginner' | 'intermediate' | 'grandmaster';
export type PlayerSideChoice = 'w' | 'b' | 'random';
export type BoardTheme =
  | 'walnut'
  | 'marble'
  | 'emerald'
  | 'royal_gold'
  | 'dark_kingdom'
  | 'frozen_empire';
export type PieceSkinId =
  | 'classic_staunton'
  | 'imperial_gold'
  | 'jade_dynasty'
  | 'crimson_king';
export type CameraPreset = 'classic' | 'top' | 'white' | 'black' | 'orbit';
export type TimeControlKey = 'untimed' | 'blitz5' | 'rapid10' | 'classical15';

export interface GameConfig {
  mode: GameMode;
  difficulty: AIDifficulty;
  playerSide: PlayerSideChoice;
  timeControl: TimeControlKey;
  boardTheme: BoardTheme;
}

export interface MoveRecord {
  moveNumber: number;
  san: string;
  from: Square;
  to: Square;
  color: Color;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
  isCheck: boolean;
  isCheckmate: boolean;
  isCastle: boolean;
  isEnPassant: boolean;
}

export interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

export interface GameOverState {
  winner: Color | 'draw';
  reasonTitle: string;
  reasonDetail: string;
  totalMoves: number;
}

export interface LegalTarget {
  to: Square;
  isCapture: boolean;
  isCastle: boolean;
  isEnPassant: boolean;
  isPromotion: boolean;
}

export const TIME_CONTROLS: Record<
  TimeControlKey,
  { label: string; initialSeconds: number; incrementSeconds: number }
> = {
  untimed: { label: 'ไม่จำกัดเวลา', initialSeconds: 0, incrementSeconds: 0 },
  blitz5: { label: '5 นาที (Blitz)', initialSeconds: 300, incrementSeconds: 0 },
  rapid10: { label: '10 นาที (Rapid)', initialSeconds: 600, incrementSeconds: 0 },
  classical15: { label: '15+10 (Classical)', initialSeconds: 900, incrementSeconds: 10 },
};

export const BOARD_THEMES: Record<
  BoardTheme,
  { name: string; swatchLight: string; swatchDark: string }
> = {
  walnut: {
    name: 'วอลนัทคลาสสิก',
    swatchLight: '#d8b98a',
    swatchDark: '#5b3621',
  },
  marble: {
    name: 'หินอ่อนอิตาลี',
    swatchLight: '#eceae4',
    swatchDark: '#26292e',
  },
  emerald: {
    name: 'มรกตทัวร์นาเมนต์',
    swatchLight: '#e3dac4',
    swatchDark: '#1c4d3a',
  },
  royal_gold: {
    name: 'ราชวังทองคำ',
    swatchLight: '#f2dea3',
    swatchDark: '#5f4318',
  },
  dark_kingdom: {
    name: 'อาณาจักรออบซิเดียน',
    swatchLight: '#494e5a',
    swatchDark: '#14171f',
  },
  frozen_empire: {
    name: 'จักรวรรดิเหมันต์',
    swatchLight: '#dbeeff',
    swatchDark: '#1f4e79',
  },
};

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};
