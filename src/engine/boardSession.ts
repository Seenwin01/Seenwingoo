import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  applyBreakthroughMove,
  applyLOAMove,
  chooseBreakthroughAIMove,
  chooseLOAAIMove,
  countPieces as countAbstractPieces,
  createInitialBreakthroughBoard,
  createInitialLOABoard,
  evaluateBreakthroughGameOver,
  evaluateLOAGameOver,
  getBreakthroughLegalMoves,
  getBreakthroughLegalTargets,
  getLOALegalMoves,
  getLOALegalTargets,
} from './abstract8x8Engine.ts';
import { chooseAIMove as chooseChessAI, getBestHintMove as getChessHint } from './chessAI.ts';
import {
  applyCheckersStepMove,
  chooseCheckersAIMove,
  countCheckersPieces,
  createInitialCheckersBoard,
  evaluateCheckersGameOver,
  getCheckersLegalMoves,
  getCheckersLegalTargets,
} from './checkersEngine.ts';
import {
  applyChessVariantMove,
  chooseChessVariantAIMove,
  countVariantPieces,
  createInitialChessVariantState,
  evaluateChessVariantGameOver,
  findVariantKing,
  getChessVariantLegalMoves,
  getChessVariantLegalTargets,
  isVariantInCheck,
  type ChessVariantState,
} from './chessVariantsEngine.ts';
import {
  applyMakHotStepMove,
  chooseMakHotAIMove,
  countMakHotPieces,
  createInitialMakHotBoard,
  evaluateMakHotGameOver,
  getMakHotLegalMoves,
  getMakHotLegalTargets,
} from './makhotEngine.ts';
import {
  applyMakNeepMove,
  chooseMakNeepAIMove,
  countMakNeepPieces,
  createInitialMakNeepBoard,
  evaluateMakNeepGameOver,
  getMakNeepLegalMoves,
  getMakNeepLegalTargets,
} from './makneepEngine.ts';
import {
  applyMakrukMoveToBoard,
  chooseMakrukAIMove,
  createInitialMakrukBoard,
  evaluateMakrukGameOver,
  findKhunSquare,
  getMakrukLegalMoves,
  getMakrukLegalTargets,
  getMakrukPieceValue,
  isMakrukInCheck,
  serializeMakrukBoardKey,
} from './makrukEngine.ts';
import {
  applyOthelloMove,
  chooseOthelloAIMove,
  countOthelloDiscs,
  createInitialOthelloBoard,
  getOthelloLegalMoves,
  getOthelloLegalTargets,
  resolveOthelloTurnAndEnd,
} from './othelloEngine.ts';
import {
  coordsToSquare,
  FILES,
  GAME_CATALOG,
  type AIDifficulty,
  type BoardCellPiece,
  type BoardGrid,
  type GameId,
  type UnifiedBoardSyncOptions,
  type UnifiedGameOverState,
  type UnifiedLegalTarget,
  type UnifiedMoveRecord,
  type UnifiedPieceCode,
} from '../types/boardGame.ts';

interface UndoEntry {
  board: BoardGrid;
  turn: Color;
  chainSquare: Square | null;
  halfMoveClock: number;
  fullMoveNumber: number;
  positionCounts?: Record<string, number>;
  variantState?: ChessVariantState;
}

export interface MoveExecutionResult {
  ok: boolean;
  needsPromotion?: { from: Square; to: Square; color: Color };
  record?: UnifiedMoveRecord;
  syncOptions?: UnifiedBoardSyncOptions;
  gameOver?: UnifiedGameOverState | null;
  passedPlayer?: Color | null;
  soundType?: 'move' | 'capture' | 'castle' | 'flip' | 'illegal';
  chainContinues?: boolean;
}

export interface SerializedSession {
  gameId: GameId;
  fen?: string;
  board?: BoardGrid;
  turn: Color;
  chainSquare?: Square | null;
  halfMoveClock?: number;
  fullMoveNumber?: number;
  variantState?: ChessVariantState;
}

function cloneGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function cloneVariantState(st: ChessVariantState): ChessVariantState {
  return {
    variant: st.variant,
    board: cloneGrid(st.board),
    turn: st.turn,
    castling: { ...st.castling },
    enPassantTarget: st.enPassantTarget,
    halfMoveClock: st.halfMoveClock,
    fullMoveNumber: st.fullMoveNumber,
    positionCounts: { ...st.positionCounts },
  };
}

export class BoardGameSession {
  public readonly gameId: GameId;
  private chess: Chess | null = null;
  private variantState: ChessVariantState | null = null;
  private grid: BoardGrid;
  private turn: Color;
  private chainSquare: Square | null = null;
  private halfMoveClock = 0;
  private fullMoveNumber = 1;
  private positionCounts: Record<string, number> = {};
  private undoStack: UndoEntry[] = [];
  private totalMovesPlayed = 0;

  constructor(gameId: GameId, restored?: SerializedSession) {
    this.gameId = gameId;

    if (gameId === 'chess') {
      this.chess = restored?.fen ? new Chess(restored.fen) : new Chess();
      this.turn = this.chess.turn();
      this.grid = this.readChessGrid();
      this.totalMovesPlayed = this.chess.history().length;
    } else if (gameId === 'chess960' || gameId === 'antichess') {
      this.variantState = restored?.variantState
        ? cloneVariantState(restored.variantState)
        : createInitialChessVariantState(gameId);
      this.turn = this.variantState.turn;
      this.grid = cloneGrid(this.variantState.board);
      this.fullMoveNumber = this.variantState.fullMoveNumber;
      this.halfMoveClock = this.variantState.halfMoveClock;
    } else if (gameId === 'makruk') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialMakrukBoard();
      this.turn = restored?.turn ?? 'w';
      this.halfMoveClock = restored?.halfMoveClock ?? 0;
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
      const key = serializeMakrukBoardKey(this.grid, this.turn);
      this.positionCounts[key] = 1;
    } else if (gameId === 'makhot') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialMakHotBoard();
      this.turn = restored?.turn ?? 'w';
      this.chainSquare = restored?.chainSquare ?? null;
      this.halfMoveClock = restored?.halfMoveClock ?? 0;
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    } else if (gameId === 'checkers') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialCheckersBoard();
      this.turn = restored?.turn ?? 'w';
      this.chainSquare = restored?.chainSquare ?? null;
      this.halfMoveClock = restored?.halfMoveClock ?? 0;
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    } else if (gameId === 'makneep') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialMakNeepBoard();
      this.turn = restored?.turn ?? 'w';
      this.halfMoveClock = restored?.halfMoveClock ?? 0;
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    } else if (gameId === 'breakthrough') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialBreakthroughBoard();
      this.turn = restored?.turn ?? 'w';
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    } else if (gameId === 'loa') {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialLOABoard();
      this.turn = restored?.turn ?? 'b';
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    } else {
      this.grid = restored?.board ? cloneGrid(restored.board) : createInitialOthelloBoard();
      this.turn = restored?.turn ?? 'b';
      this.fullMoveNumber = restored?.fullMoveNumber ?? 1;
    }
  }

  private readChessGrid(): BoardGrid {
    const chess = this.chess!;
    const raw = chess.board();
    return raw.map((row) =>
      row.map((cell) => (cell ? { type: cell.type as UnifiedPieceCode, color: cell.color } : null))
    );
  }

  public getBoardGrid(): BoardGrid {
    if (this.gameId === 'chess' && this.chess) {
      return this.readChessGrid();
    }
    if (this.variantState) {
      return this.variantState.board;
    }
    return this.grid;
  }

  public getTurn(): Color {
    if (this.gameId === 'chess' && this.chess) return this.chess.turn();
    if (this.variantState) return this.variantState.turn;
    return this.turn;
  }

  public getChainSquare(): Square | null {
    return this.gameId === 'checkers' || this.gameId === 'makhot' ? this.chainSquare : null;
  }

  public isInCheck(): boolean {
    if (this.gameId === 'chess' && this.chess) return this.chess.inCheck();
    if (this.gameId === 'chess960' && this.variantState) {
      return isVariantInCheck(this.variantState, this.variantState.turn);
    }
    if (this.gameId === 'makruk') return isMakrukInCheck(this.grid, this.turn);
    return false;
  }

  public getCheckSquare(): Square | null {
    if (!this.isInCheck()) return null;
    const t = this.getTurn();
    if (this.gameId === 'chess' && this.chess) {
      const b = this.chess.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = b[r][c];
          if (p && p.type === 'k' && p.color === t) {
            return `${FILES[c]}${8 - r}` as Square;
          }
        }
      }
      return null;
    }
    if (this.gameId === 'chess960' && this.variantState) {
      const kp = findVariantKing(this.variantState.board, t);
      return kp ? coordsToSquare(kp.row, kp.col) : null;
    }
    if (this.gameId === 'makruk') {
      const pos = findKhunSquare(this.grid, t);
      return pos ? coordsToSquare(pos.row, pos.col) : null;
    }
    return null;
  }

  public getPieceAt(sq: Square): BoardCellPiece | null {
    const grid = this.getBoardGrid();
    const col = sq.charCodeAt(0) - 97;
    const row = 8 - Number(sq[1]);
    return grid[row]?.[col] ?? null;
  }

  public getTotalInitialPieces(): number {
    switch (this.gameId) {
      case 'chess':
      case 'chess960':
      case 'antichess':
      case 'makruk':
      case 'breakthrough':
        return 32;
      case 'checkers':
      case 'loa':
        return 24;
      case 'makhot':
      case 'makneep':
        return 16;
      case 'othello':
        return 64;
    }
  }

  public getLegalTargets(square: Square): UnifiedLegalTarget[] {
    if (this.gameId === 'chess' && this.chess) {
      const verbose = this.chess.moves({ square, verbose: true });
      const seen = new Set<Square>();
      const out: UnifiedLegalTarget[] = [];
      for (const m of verbose) {
        if (seen.has(m.to)) continue;
        seen.add(m.to);
        out.push({
          to: m.to,
          isCapture: Boolean(m.captured) || m.isEnPassant(),
          isCastle: m.isKingsideCastle() || m.isQueensideCastle(),
          isEnPassant: m.isEnPassant(),
          isPromotion: Boolean(m.promotion),
        });
      }
      return out;
    }
    if ((this.gameId === 'chess960' || this.gameId === 'antichess') && this.variantState) {
      return getChessVariantLegalTargets(this.variantState, square);
    }
    if (this.gameId === 'makruk') {
      return getMakrukLegalTargets(this.grid, this.turn, square);
    }
    if (this.gameId === 'makhot') {
      return getMakHotLegalTargets(this.grid, this.turn, this.chainSquare, square);
    }
    if (this.gameId === 'checkers') {
      return getCheckersLegalTargets(this.grid, this.turn, this.chainSquare, square);
    }
    if (this.gameId === 'makneep') {
      return getMakNeepLegalTargets(this.grid, this.turn, square);
    }
    if (this.gameId === 'breakthrough') {
      return getBreakthroughLegalTargets(this.grid, this.turn, square);
    }
    if (this.gameId === 'loa') {
      return getLOALegalTargets(this.grid, this.turn, square);
    }
    return [];
  }

  public getOthelloPlacements(): UnifiedLegalTarget[] {
    if (this.gameId !== 'othello') return [];
    return getOthelloLegalTargets(this.grid, this.turn);
  }

  public getMovesCountForCurrentTurn(): number {
    if (this.gameId === 'chess' && this.chess) return this.chess.moves().length;
    if (this.variantState) return getChessVariantLegalMoves(this.variantState).length;
    if (this.gameId === 'makruk') return getMakrukLegalMoves(this.grid, this.turn).length;
    if (this.gameId === 'makhot') return getMakHotLegalMoves(this.grid, this.turn, this.chainSquare).length;
    if (this.gameId === 'checkers') return getCheckersLegalMoves(this.grid, this.turn, this.chainSquare).length;
    if (this.gameId === 'makneep') return getMakNeepLegalMoves(this.grid, this.turn).length;
    if (this.gameId === 'breakthrough') return getBreakthroughLegalMoves(this.grid, this.turn).length;
    if (this.gameId === 'loa') return getLOALegalMoves(this.grid, this.turn).length;
    return getOthelloLegalMoves(this.grid, this.turn).length;
  }

  public tryMove(input: {
    from?: Square;
    to: Square;
    promotion?: PieceSymbol;
  }): MoveExecutionResult {
    // 1. STANDARD CHESS
    if (this.gameId === 'chess' && this.chess) {
      const chess = this.chess;
      if (!input.from) return { ok: false, soundType: 'illegal' };

      if (!input.promotion) {
        const verbose = chess.moves({ square: input.from, verbose: true });
        const target = verbose.find((m) => m.to === input.to);
        if (target && target.promotion) {
          return {
            ok: false,
            needsPromotion: { from: input.from, to: input.to, color: chess.turn() },
          };
        }
      }

      try {
        const executed = chess.move({
          from: input.from,
          to: input.to,
          promotion: input.promotion,
        });
        if (!executed) return { ok: false, soundType: 'illegal' };

        this.totalMovesPlayed++;
        const isCastle = executed.isKingsideCastle() || executed.isQueensideCastle();
        const isEnPassant = executed.isEnPassant();
        const isCapture = Boolean(executed.captured) || isEnPassant;
        const nowCheck = chess.inCheck();
        const nowMate = chess.isCheckmate();

        let capturedSquares: Square[] | undefined;
        if (isEnPassant) {
          capturedSquares = [`${executed.to[0]}${executed.from[1]}` as Square];
        } else if (isCapture) {
          capturedSquares = [executed.to];
        }

        let gameOver: UnifiedGameOverState | null = null;
        if (nowMate) {
          const winner: Color = chess.turn() === 'w' ? 'b' : 'w';
          gameOver = {
            winner,
            reasonTitle: 'รุกฆาต (Checkmate)',
            reasonDetail: `${winner === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} รุกฆาตคิงฝ่ายตรงข้ามสำเร็จ`,
            totalMoves: this.totalMovesPlayed,
          };
        } else if (chess.isStalemate()) {
          gameOver = {
            winner: 'draw',
            reasonTitle: 'เสมอแบบอับ (Stalemate)',
            reasonDetail: 'ฝ่ายที่ถึงตาเดินไม่มีตาเดินที่ถูกกติกาและไม่ได้ถูกรุก',
            totalMoves: this.totalMovesPlayed,
          };
        } else if (chess.isThreefoldRepetition()) {
          gameOver = {
            winner: 'draw',
            reasonTitle: 'เสมอจากการเดินซ้ำ 3 ครั้ง',
            reasonDetail: 'รูปกระดานซ้ำตำแหน่งเดิมครบ 3 ครั้งตามกติกา FIDE',
            totalMoves: this.totalMovesPlayed,
          };
        } else if (chess.isInsufficientMaterial()) {
          gameOver = {
            winner: 'draw',
            reasonTitle: 'เสมอเพราะหมากไม่พอรุกฆาต',
            reasonDetail: 'หมากที่เหลืออยู่บนกระดานไม่สามารถทำรุกฆาตได้',
            totalMoves: this.totalMovesPlayed,
          };
        } else if (chess.isDraw()) {
          gameOver = {
            winner: 'draw',
            reasonTitle: 'เสมอตามกติกา 50 ตา',
            reasonDetail: 'เดินครบ 50 ตาโดยไม่มีการเดินเบี้ยหรือกินหมาก',
            totalMoves: this.totalMovesPlayed,
          };
        }

        return {
          ok: true,
          record: {
            moveNumber: chess.moveNumber(),
            notation: executed.san,
            from: executed.from,
            to: executed.to,
            color: executed.color,
            piece: executed.piece,
            captured: executed.captured,
            promotion: executed.promotion,
            isCheck: nowCheck,
            isCheckmate: nowMate,
            isCastle,
          },
          syncOptions: {
            animateMove: true,
            lastMove: {
              from: executed.from,
              to: executed.to,
              isCapture,
              isCastle,
              capturedSquares,
            },
            checkSquare: this.getCheckSquare(),
            totalInitialPieces: 32,
          },
          gameOver,
          soundType: isCastle ? 'castle' : isCapture ? 'capture' : 'move',
        };
      } catch {
        return { ok: false, soundType: 'illegal' };
      }
    }

    // 2. CHESS960 & ANTICHESS
    if ((this.gameId === 'chess960' || this.gameId === 'antichess') && this.variantState) {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legalFromSq = getChessVariantLegalMoves(this.variantState, input.from);
      const matchingTo = legalFromSq.filter((m) => m.to === input.to);
      if (matchingTo.length === 0) return { ok: false, soundType: 'illegal' };

      if (!input.promotion && matchingTo.some((m) => Boolean(m.promotion))) {
        return {
          ok: false,
          needsPromotion: {
            from: input.from,
            to: input.to,
            color: this.variantState.turn,
          },
        };
      }

      const found = input.promotion
        ? matchingTo.find((m) => m.promotion === input.promotion)
        : matchingTo[0];
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.variantState.board),
        turn: this.variantState.turn,
        chainSquare: null,
        halfMoveClock: this.variantState.halfMoveClock,
        fullMoveNumber: this.variantState.fullMoveNumber,
        variantState: cloneVariantState(this.variantState),
      });

      this.variantState = applyChessVariantMove(this.variantState, found);
      this.grid = cloneGrid(this.variantState.board);
      this.turn = this.variantState.turn;
      this.halfMoveClock = this.variantState.halfMoveClock;
      this.fullMoveNumber = this.variantState.fullMoveNumber;
      this.totalMovesPlayed++;

      const inCheck = isVariantInCheck(this.variantState, this.variantState.turn);
      const gameOver = evaluateChessVariantGameOver(this.variantState, this.totalMovesPlayed);
      const isMate = Boolean(
        gameOver && this.gameId === 'chess960' && gameOver.winner !== 'draw'
      );
      const isCapture = Boolean(found.captured);
      const isCastle = Boolean(found.isCastle);

      let capturedSquares: Square[] | undefined;
      if (found.isEnPassant) {
        capturedSquares = [`${found.to[0]}${found.from[1]}` as Square];
      } else if (isCapture) {
        capturedSquares = [found.to];
      }

      return {
        ok: true,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation + (isMate ? '#' : inCheck ? '+' : ''),
          from: found.from,
          to: found.to,
          color: found.color,
          piece: found.piece,
          captured: found.captured,
          promotion: found.promotion,
          isCheck: inCheck,
          isCheckmate: isMate,
          isCastle,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture,
            isCastle,
            castleRook:
              found.rookFrom && found.rookTo
                ? { from: found.rookFrom, to: found.rookTo }
                : undefined,
            capturedSquares,
          },
          checkSquare: this.getCheckSquare(),
          totalInitialPieces: 32,
        },
        gameOver,
        soundType: isCastle ? 'castle' : isCapture ? 'capture' : 'move',
      };
    }

    // 3. MAKRUK THAI
    if (this.gameId === 'makruk') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getMakrukLegalMoves(this.grid, this.turn, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: null,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
        positionCounts: { ...this.positionCounts },
      });

      this.grid = applyMakrukMoveToBoard(this.grid, found);
      this.totalMovesPlayed++;
      if (found.captured || found.piece === 'mp') {
        this.halfMoveClock = 0;
      } else {
        this.halfMoveClock++;
      }
      if (this.turn === 'b') this.fullMoveNumber++;
      this.turn = this.turn === 'w' ? 'b' : 'w';

      const posKey = serializeMakrukBoardKey(this.grid, this.turn);
      this.positionCounts[posKey] = (this.positionCounts[posKey] ?? 0) + 1;

      const inCheck = isMakrukInCheck(this.grid, this.turn);
      const gameOver = evaluateMakrukGameOver(
        this.grid,
        this.turn,
        this.halfMoveClock,
        this.positionCounts,
        this.totalMovesPlayed
      );
      const isMate = Boolean(gameOver && gameOver.winner !== 'draw');
      const isCapture = Boolean(found.captured);

      return {
        ok: true,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation + (isMate ? '#' : inCheck ? '+' : ''),
          from: found.from,
          to: found.to,
          color: found.color,
          piece: found.piece,
          captured: found.captured,
          promotion: found.promoted ? 'mP' : undefined,
          isCheck: inCheck,
          isCheckmate: isMate,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture,
            capturedSquares: isCapture ? [found.to] : undefined,
          },
          checkSquare: this.getCheckSquare(),
          totalInitialPieces: 32,
        },
        gameOver,
        soundType: isCapture ? 'capture' : 'move',
      };
    }

    // 4. MAK HOT THAI (หมากฮอสไทย)
    if (this.gameId === 'makhot') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getMakHotLegalMoves(this.grid, this.turn, this.chainSquare, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: this.chainSquare,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
      });

      this.grid = applyMakHotStepMove(this.grid, found);
      this.totalMovesPlayed++;

      if (found.capturedSquare || found.piece === 'cp') {
        this.halfMoveClock = 0;
      } else {
        this.halfMoveClock++;
      }

      if (found.canContinueJump) {
        this.chainSquare = found.to;
      } else {
        this.chainSquare = null;
        if (this.turn === 'b') this.fullMoveNumber++;
        this.turn = this.turn === 'w' ? 'b' : 'w';
      }

      const gameOver = evaluateMakHotGameOver(
        this.grid,
        this.turn,
        this.chainSquare,
        this.halfMoveClock,
        this.totalMovesPlayed
      );
      const isCapture = Boolean(found.capturedSquare);

      return {
        ok: true,
        chainContinues: found.canContinueJump,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation,
          from: found.from,
          to: found.to,
          color: found.color,
          piece: found.piece,
          captured: found.capturedPiece,
          promotion: found.promoted ? 'ck' : undefined,
          isMultiJump: found.canContinueJump,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture,
            capturedSquares: found.capturedSquare ? [found.capturedSquare] : undefined,
          },
          totalInitialPieces: 16,
        },
        gameOver,
        soundType: isCapture ? 'capture' : 'move',
      };
    }

    // 5. CHECKERS 8x8
    if (this.gameId === 'checkers') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getCheckersLegalMoves(this.grid, this.turn, this.chainSquare, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: this.chainSquare,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
      });

      this.grid = applyCheckersStepMove(this.grid, found);
      this.totalMovesPlayed++;

      if (found.capturedSquare || found.piece === 'cp') {
        this.halfMoveClock = 0;
      } else {
        this.halfMoveClock++;
      }

      if (found.canContinueJump) {
        this.chainSquare = found.to;
      } else {
        this.chainSquare = null;
        if (this.turn === 'b') this.fullMoveNumber++;
        this.turn = this.turn === 'w' ? 'b' : 'w';
      }

      const gameOver = evaluateCheckersGameOver(
        this.grid,
        this.turn,
        this.chainSquare,
        this.halfMoveClock,
        this.totalMovesPlayed
      );
      const isCapture = Boolean(found.capturedSquare);

      return {
        ok: true,
        chainContinues: found.canContinueJump,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation,
          from: found.from,
          to: found.to,
          color: found.color,
          piece: found.piece,
          captured: found.capturedPiece,
          promotion: found.promoted ? 'ck' : undefined,
          isMultiJump: found.canContinueJump,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture,
            capturedSquares: found.capturedSquare ? [found.capturedSquare] : undefined,
          },
          totalInitialPieces: 24,
        },
        gameOver,
        soundType: isCapture ? 'capture' : 'move',
      };
    }

    // 6. MAK NEEP THAI (หมากหนีบไทย)
    if (this.gameId === 'makneep') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getMakNeepLegalMoves(this.grid, this.turn, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: null,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
      });

      this.grid = applyMakNeepMove(this.grid, found);
      this.totalMovesPlayed++;
      this.halfMoveClock = found.capturedSquares.length > 0 ? 0 : this.halfMoveClock + 1;
      if (this.turn === 'b') this.fullMoveNumber++;
      this.turn = this.turn === 'w' ? 'b' : 'w';

      const gameOver = evaluateMakNeepGameOver(
        this.grid,
        this.turn,
        this.halfMoveClock,
        this.totalMovesPlayed
      );
      const isCapture = found.capturedSquares.length > 0;

      return {
        ok: true,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation,
          from: found.from,
          to: found.to,
          color: found.color,
          piece: 'st',
          captured: isCapture ? 'st' : undefined,
          capturedCount: found.capturedSquares.length || undefined,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture,
            capturedSquares: isCapture ? found.capturedSquares : undefined,
          },
          totalInitialPieces: 16,
        },
        gameOver,
        soundType: isCapture ? 'capture' : 'move',
      };
    }

    // 7. BREAKTHROUGH
    if (this.gameId === 'breakthrough') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getBreakthroughLegalMoves(this.grid, this.turn, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: null,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
      });

      this.grid = applyBreakthroughMove(this.grid, found);
      this.totalMovesPlayed++;
      if (this.turn === 'b') this.fullMoveNumber++;
      this.turn = this.turn === 'w' ? 'b' : 'w';

      const gameOver = evaluateBreakthroughGameOver(this.grid, this.totalMovesPlayed);

      return {
        ok: true,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation,
          from: found.from,
          to: found.to,
          color: found.color,
          piece: 'p',
          captured: found.captured ? 'p' : undefined,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture: found.captured,
            capturedSquares: found.captured ? [found.to] : undefined,
          },
          totalInitialPieces: 32,
        },
        gameOver,
        soundType: found.captured ? 'capture' : 'move',
      };
    }

    // 8. LINES OF ACTION (LOA)
    if (this.gameId === 'loa') {
      if (!input.from) return { ok: false, soundType: 'illegal' };
      const legal = getLOALegalMoves(this.grid, this.turn, input.from);
      const found = legal.find((m) => m.to === input.to);
      if (!found) return { ok: false, soundType: 'illegal' };

      this.undoStack.push({
        board: cloneGrid(this.grid),
        turn: this.turn,
        chainSquare: null,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
      });

      this.grid = applyLOAMove(this.grid, found);
      this.totalMovesPlayed++;
      if (this.turn === 'w') this.fullMoveNumber++;
      const justMoved = this.turn;
      this.turn = this.turn === 'w' ? 'b' : 'w';

      const gameOver = evaluateLOAGameOver(
        this.grid,
        justMoved,
        this.turn,
        this.totalMovesPlayed
      );

      return {
        ok: true,
        record: {
          moveNumber: this.fullMoveNumber,
          notation: found.notation,
          from: found.from,
          to: found.to,
          color: found.color,
          piece: 'st',
          captured: found.captured ? 'st' : undefined,
        },
        syncOptions: {
          animateMove: true,
          lastMove: {
            from: found.from,
            to: found.to,
            isCapture: found.captured,
            capturedSquares: found.captured ? [found.to] : undefined,
          },
          totalInitialPieces: 24,
        },
        gameOver,
        soundType: found.captured ? 'capture' : 'move',
      };
    }

    // 9. OTHELLO
    const legal = getOthelloLegalMoves(this.grid, this.turn);
    const found = legal.find((m) => m.square === input.to);
    if (!found) return { ok: false, soundType: 'illegal' };

    this.undoStack.push({
      board: cloneGrid(this.grid),
      turn: this.turn,
      chainSquare: null,
      halfMoveClock: this.halfMoveClock,
      fullMoveNumber: this.fullMoveNumber,
    });

    this.grid = applyOthelloMove(this.grid, found);
    this.totalMovesPlayed++;
    if (this.turn === 'w') this.fullMoveNumber++;

    const resolution = resolveOthelloTurnAndEnd(this.grid, found.color, this.totalMovesPlayed);
    this.turn = resolution.nextTurn;

    return {
      ok: true,
      passedPlayer: resolution.passedPlayer,
      gameOver: resolution.gameOver,
      record: {
        moveNumber: this.fullMoveNumber,
        notation: found.notation,
        from: found.square,
        to: found.square,
        color: found.color,
        piece: 'od',
        flippedCount: found.flips.length,
      },
      syncOptions: {
        animateMove: true,
        lastMove: {
          from: found.square,
          to: found.square,
          flippedSquares: found.flips,
          isPlacement: true,
        },
        totalInitialPieces: 64,
      },
      soundType: 'flip',
    };
  }

  public chooseAIMove(difficulty: AIDifficulty): {
    from: Square;
    to: Square;
    promotion?: PieceSymbol;
  } | null {
    if (this.gameId === 'chess' && this.chess) {
      const m = chooseChessAI(this.chess.fen(), difficulty);
      return m ? { from: m.from, to: m.to, promotion: m.promotion } : null;
    }
    if ((this.gameId === 'chess960' || this.gameId === 'antichess') && this.variantState) {
      const m = chooseChessVariantAIMove(this.variantState, difficulty);
      return m ? { from: m.from, to: m.to, promotion: m.promotion } : null;
    }
    if (this.gameId === 'makruk') {
      const m = chooseMakrukAIMove(this.grid, this.turn, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    if (this.gameId === 'makhot') {
      const m = chooseMakHotAIMove(this.grid, this.turn, this.chainSquare, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    if (this.gameId === 'checkers') {
      const m = chooseCheckersAIMove(this.grid, this.turn, this.chainSquare, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    if (this.gameId === 'makneep') {
      const m = chooseMakNeepAIMove(this.grid, this.turn, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    if (this.gameId === 'breakthrough') {
      const m = chooseBreakthroughAIMove(this.grid, this.turn, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    if (this.gameId === 'loa') {
      const m = chooseLOAAIMove(this.grid, this.turn, difficulty);
      return m ? { from: m.from, to: m.to } : null;
    }
    const m = chooseOthelloAIMove(this.grid, this.turn, difficulty);
    return m ? { from: m.square, to: m.square } : null;
  }

  public getHintMove(): { from: Square; to: Square } | null {
    if (this.gameId === 'chess' && this.chess) {
      const m = getChessHint(this.chess.fen());
      return m ? { from: m.from, to: m.to } : null;
    }
    const m = this.chooseAIMove('grandmaster');
    return m ? { from: m.from, to: m.to } : null;
  }

  public canUndo(): boolean {
    if (this.gameId === 'chess' && this.chess) {
      return this.chess.history().length > 0;
    }
    return this.undoStack.length > 0;
  }

  public undo(humanSide: Color, isAIMode: boolean): number {
    if (this.gameId === 'chess' && this.chess) {
      const hist = this.chess.history().length;
      if (hist === 0) return 0;
      let plies = 1;
      if (isAIMode && this.chess.turn() === humanSide && hist >= 2) {
        plies = 2;
      }
      for (let i = 0; i < plies; i++) {
        this.chess.undo();
      }
      this.totalMovesPlayed = this.chess.history().length;
      this.turn = this.chess.turn();
      this.grid = this.readChessGrid();
      return plies;
    }

    if (this.undoStack.length === 0) return 0;
    let undone = 0;
    const popOne = () => {
      const prev = this.undoStack.pop();
      if (!prev) return false;
      this.grid = cloneGrid(prev.board);
      this.turn = prev.turn;
      this.chainSquare = prev.chainSquare;
      this.halfMoveClock = prev.halfMoveClock;
      this.fullMoveNumber = prev.fullMoveNumber;
      if (prev.positionCounts) {
        this.positionCounts = { ...prev.positionCounts };
      }
      if (prev.variantState) {
        this.variantState = cloneVariantState(prev.variantState);
      }
      this.totalMovesPlayed = Math.max(0, this.totalMovesPlayed - 1);
      undone++;
      return true;
    };

    popOne();
    if (isAIMode) {
      while (this.undoStack.length > 0 && this.getTurn() !== humanSide) {
        popOne();
      }
    }
    return undone;
  }

  public getScoreSummary(moves: UnifiedMoveRecord[]): {
    capturedByWhite: UnifiedPieceCode[];
    capturedByBlack: UnifiedPieceCode[];
    materialDiff: number;
    counts: { w: number; b: number };
  } {
    const activeGrid = this.getBoardGrid();

    if (this.gameId === 'othello') {
      const counts = countOthelloDiscs(activeGrid);
      return {
        capturedByWhite: [],
        capturedByBlack: [],
        materialDiff: counts.w - counts.b,
        counts,
      };
    }

    if (
      this.gameId === 'checkers' ||
      this.gameId === 'makhot' ||
      this.gameId === 'makneep' ||
      this.gameId === 'breakthrough' ||
      this.gameId === 'loa' ||
      this.gameId === 'antichess'
    ) {
      const counts =
        this.gameId === 'checkers'
          ? countCheckersPieces(activeGrid)
          : this.gameId === 'makhot'
            ? countMakHotPieces(activeGrid)
            : this.gameId === 'makneep'
              ? countMakNeepPieces(activeGrid)
              : this.gameId === 'antichess'
                ? countVariantPieces(activeGrid)
                : countAbstractPieces(activeGrid);

      const capturedByWhite: UnifiedPieceCode[] = [];
      const capturedByBlack: UnifiedPieceCode[] = [];
      for (const m of moves) {
        if (m.captured) {
          const repeat = m.capturedCount ?? 1;
          for (let i = 0; i < repeat; i++) {
            if (m.color === 'w') capturedByWhite.push(m.captured);
            else capturedByBlack.push(m.captured);
          }
        }
      }
      return {
        capturedByWhite,
        capturedByBlack,
        materialDiff: counts.w - counts.b,
        counts,
      };
    }

    // Chess / Chess960 / Makruk
    const capturedByWhite: UnifiedPieceCode[] = [];
    const capturedByBlack: UnifiedPieceCode[] = [];
    const chessPts: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let diff = 0;

    for (const m of moves) {
      if (m.captured) {
        if (m.color === 'w') {
          capturedByWhite.push(m.captured);
        } else {
          capturedByBlack.push(m.captured);
        }
        const val =
          this.gameId === 'makruk'
            ? Math.round(getMakrukPieceValue(m.captured) / 100)
            : chessPts[m.captured] ?? 0;
        diff += m.color === 'w' ? val : -val;
      }
      if (m.promotion && (this.gameId === 'chess' || this.gameId === 'chess960')) {
        const gain = (chessPts[m.promotion] ?? 1) - 1;
        diff += m.color === 'w' ? gain : -gain;
      }
    }

    return {
      capturedByWhite,
      capturedByBlack,
      materialDiff: diff,
      counts: { w: 0, b: 0 },
    };
  }

  public serialize(): SerializedSession {
    if (this.gameId === 'chess' && this.chess) {
      return {
        gameId: 'chess',
        fen: this.chess.fen(),
        turn: this.chess.turn(),
      };
    }
    if (this.variantState) {
      return {
        gameId: this.gameId,
        turn: this.variantState.turn,
        variantState: cloneVariantState(this.variantState),
      };
    }
    return {
      gameId: this.gameId,
      board: cloneGrid(this.grid),
      turn: this.turn,
      chainSquare: this.chainSquare,
      halfMoveClock: this.halfMoveClock,
      fullMoveNumber: this.fullMoveNumber,
    };
  }

  public isGameOver(): boolean {
    if (this.gameId === 'chess' && this.chess) {
      return this.chess.isGameOver();
    }
    if (this.variantState) {
      return Boolean(evaluateChessVariantGameOver(this.variantState, this.totalMovesPlayed));
    }
    if (this.gameId === 'makruk') {
      return Boolean(
        evaluateMakrukGameOver(
          this.grid,
          this.turn,
          this.halfMoveClock,
          this.positionCounts,
          this.totalMovesPlayed
        )
      );
    }
    if (this.gameId === 'makhot') {
      return Boolean(
        evaluateMakHotGameOver(
          this.grid,
          this.turn,
          this.chainSquare,
          this.halfMoveClock,
          this.totalMovesPlayed
        )
      );
    }
    if (this.gameId === 'checkers') {
      return Boolean(
        evaluateCheckersGameOver(
          this.grid,
          this.turn,
          this.chainSquare,
          this.halfMoveClock,
          this.totalMovesPlayed
        )
      );
    }
    if (this.gameId === 'makneep') {
      return Boolean(
        evaluateMakNeepGameOver(
          this.grid,
          this.turn,
          this.halfMoveClock,
          this.totalMovesPlayed
        )
      );
    }
    if (this.gameId === 'breakthrough') {
      return Boolean(evaluateBreakthroughGameOver(this.grid, this.totalMovesPlayed));
    }
    if (this.gameId === 'loa') {
      const justMoved: Color = this.turn === 'w' ? 'b' : 'w';
      return Boolean(evaluateLOAGameOver(this.grid, justMoved, this.turn, this.totalMovesPlayed));
    }
    const movesW = getOthelloLegalMoves(this.grid, 'w').length;
    const movesB = getOthelloLegalMoves(this.grid, 'b').length;
    return movesW === 0 && movesB === 0;
  }

  public getMeta() {
    return GAME_CATALOG[this.gameId];
  }
}
