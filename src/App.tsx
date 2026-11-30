import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { soundEngine } from './audio/soundEngine';
import { GameHUD } from './components/GameHUD';
import {
  GameOverModal,
  getCapturedAndMaterial,
  PromotionModal,
  resolveGameOverFromChess,
} from './components/Modals';
import { TitleOverlay } from './components/TitleOverlay';
import { OfflineBanner } from './components/PWAInstallButton';
import { chooseAIMove, getBestHintMove } from './engine/chessAI';
import { ChessSceneController } from './three/ChessSceneController';
import {
  TIME_CONTROLS,
  type BoardTheme,
  type CameraPreset,
  type GameConfig,
  type GameOverState,
  type GamePhase,
  type LegalTarget,
  type MoveRecord,
  type PendingPromotion,
} from './types/chess';

const STORAGE_KEY = 'royal_chess_saved_match_v1';

interface SavedMatch {
  fen: string;
  moves: MoveRecord[];
  config: GameConfig;
  humanSide: Color;
  clocks: { w: number; b: number };
}

function loadSavedMatch(): SavedMatch | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedMatch;
    if (!parsed?.fen) return null;
    const test = new Chess(parsed.fen);
    if (test.isGameOver()) return null;
    return parsed;
  } catch {
    return null;
  }
}

const DEFAULT_CONFIG: GameConfig = {
  mode: 'ai',
  difficulty: 'intermediate',
  playerSide: 'w',
  timeControl: 'rapid10',
  boardTheme: 'walnut',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ChessSceneController | null>(null);
  const chessRef = useRef<Chess>(new Chess());
  const aiTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<GamePhase>('TITLE');
  const [config, setConfig] = useState<GameConfig>(DEFAULT_CONFIG);
  const [humanSide, setHumanSide] = useState<Color>('w');
  const [turn, setTurn] = useState<Color>('w');
  const [inCheck, setInCheck] = useState(false);
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [gameOver, setGameOver] = useState<GameOverState | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('orbit');
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglLost, setWebglLost] = useState(false);

  const [clocks, setClocks] = useState<{ w: number; b: number }>({ w: 600, b: 600 });
  const [savedMatch, setSavedMatch] = useState<SavedMatch | null>(() => loadSavedMatch());

  // Refs for stable access inside WebGL event callbacks (never recreate scene)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const configRef = useRef(config);
  configRef.current = config;
  const humanSideRef = useRef(humanSide);
  humanSideRef.current = humanSide;
  const clocksRef = useRef(clocks);
  clocksRef.current = clocks;
  const selectedSqRef = useRef<Square | null>(null);
  const legalTargetsRef = useRef<LegalTarget[]>([]);
  const pendingPromoRef = useRef(pendingPromo);
  pendingPromoRef.current = pendingPromo;
  const isAIThinkingRef = useRef(isAIThinking);
  isAIThinkingRef.current = isAIThinking;
  const onSquareClickRef = useRef<(sq: Square) => void>(() => {});

  const clearTimers = useCallback(() => {
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
  }, []);

  const clearSelection = useCallback(() => {
    selectedSqRef.current = null;
    legalTargetsRef.current = [];
    sceneRef.current?.setSelectionAndLegalMoves(null, []);
  }, []);

  const applyMoveInternal = useCallback(
    (moveInput: { from: Square; to: Square; promotion?: PieceSymbol }) => {
      const chess = chessRef.current;
      let executed: Move | null = null;
      try {
        executed = chess.move(moveInput);
      } catch {
        soundEngine.playIllegal();
        return false;
      }
      if (!executed) return false;

      // Clear any hint & selection
      sceneRef.current?.showHint(null, null);
      clearSelection();

      const isCastle = executed.isKingsideCastle() || executed.isQueensideCastle();
      const isEnPassant = executed.isEnPassant();
      const isCapture = Boolean(executed.captured) || isEnPassant;
      const nowInCheck = chess.inCheck();
      const nowCheckmate = chess.isCheckmate();

      // Audio feedback
      if (isCastle) {
        soundEngine.playCastle();
      } else if (isCapture) {
        soundEngine.playCapture();
      } else {
        soundEngine.playMove();
      }

      if (nowCheckmate) {
        const winnerIsHuman =
          configRef.current.mode === 'local' || executed.color === humanSideRef.current;
        soundEngine.playCheckmate(winnerIsHuman);
      } else if (nowInCheck) {
        soundEngine.playCheck();
      }

      // Sync 3D board with animated arc & particle FX
      sceneRef.current?.syncBoard(chess, {
        animateMove: true,
        lastMove: {
          from: executed.from,
          to: executed.to,
          isCapture,
          isCastle,
        },
      });

      // Add classical increment to player who just moved
      const tc = TIME_CONTROLS[configRef.current.timeControl];
      if (tc.initialSeconds > 0 && tc.incrementSeconds > 0) {
        const movedColor = executed.color;
        setClocks((prev) => ({
          ...prev,
          [movedColor]: prev[movedColor] + tc.incrementSeconds,
        }));
      }

      const record: MoveRecord = {
        moveNumber: chess.moveNumber(),
        san: executed.san,
        from: executed.from,
        to: executed.to,
        color: executed.color,
        piece: executed.piece,
        captured: executed.captured,
        promotion: executed.promotion,
        isCheck: nowInCheck,
        isCheckmate: nowCheckmate,
        isCastle,
        isEnPassant,
      };

      setMoves((prev) => {
        const nextMoves = [...prev, record];
        const result = resolveGameOverFromChess(
          nowCheckmate,
          chess.isStalemate(),
          chess.isThreefoldRepetition(),
          chess.isInsufficientMaterial(),
          chess.isDraw(),
          chess.turn(),
          nextMoves.length
        );
        if (result) {
          setGameOver(result);
          setPhase('GAME_OVER');
          localStorage.removeItem(STORAGE_KEY);
          setSavedMatch(null);
        } else {
          try {
            const payload: SavedMatch = {
              fen: chess.fen(),
              moves: nextMoves,
              config: configRef.current,
              humanSide: humanSideRef.current,
              clocks: clocksRef.current,
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
            setSavedMatch(payload);
          } catch {
            // Ignore quota errors
          }
        }
        return nextMoves;
      });

      setTurn(chess.turn());
      setInCheck(nowInCheck);

      return true;
    },
    [clearSelection]
  );

  const scheduleAITurnIfNeeded = useCallback(() => {
    const chess = chessRef.current;
    if (chess.isGameOver()) return;
    if (configRef.current.mode !== 'ai') return;
    if (chess.turn() === humanSideRef.current) return;

    setIsAIThinking(true);
    const delay = configRef.current.difficulty === 'beginner' ? 380 : 480;

    aiTimerRef.current = window.setTimeout(() => {
      aiTimerRef.current = null;
      if (phaseRef.current !== 'PLAYING') {
        setIsAIThinking(false);
        return;
      }
      const aiMove = chooseAIMove(chess.fen(), configRef.current.difficulty);
      setIsAIThinking(false);
      if (aiMove) {
        applyMoveInternal({
          from: aiMove.from,
          to: aiMove.to,
          promotion: aiMove.promotion,
        });
      }
    }, delay);
  }, [applyMoveInternal]);

  const handleSquareClick = useCallback(
    (sq: Square) => {
      if (phaseRef.current !== 'PLAYING') return;
      if (pendingPromoRef.current) return;
      if (isAIThinkingRef.current) return;

      const chess = chessRef.current;
      if (chess.isGameOver()) return;

      const currentTurn = chess.turn();
      if (configRef.current.mode === 'ai' && currentTurn !== humanSideRef.current) {
        return;
      }

      // Check if clicking a legal move destination
      const selectedSq = selectedSqRef.current;
      if (selectedSq) {
        const target = legalTargetsRef.current.find((t) => t.to === sq);
        if (target) {
          if (target.isPromotion) {
            setPendingPromo({ from: selectedSq, to: sq, color: currentTurn });
            return;
          }
          const ok = applyMoveInternal({ from: selectedSq, to: sq });
          if (ok) {
            scheduleAITurnIfNeeded();
          }
          return;
        }
      }

      // Otherwise check if clicking own piece
      const piece = chess.get(sq);
      if (piece && piece.color === currentTurn) {
        if (selectedSq === sq) {
          clearSelection();
          return;
        }
        const verboseMoves = chess.moves({ square: sq, verbose: true });
        const targets: LegalTarget[] = [];
        const seen = new Set<Square>();
        for (const m of verboseMoves) {
          if (seen.has(m.to)) continue;
          seen.add(m.to);
          targets.push({
            to: m.to,
            isCapture: Boolean(m.captured) || m.isEnPassant(),
            isCastle: m.isKingsideCastle() || m.isQueensideCastle(),
            isEnPassant: m.isEnPassant(),
            isPromotion: Boolean(m.promotion),
          });
        }
        selectedSqRef.current = sq;
        legalTargetsRef.current = targets;
        sceneRef.current?.setSelectionAndLegalMoves(sq, targets);
        soundEngine.playSelect();
      } else {
        clearSelection();
      }
    },
    [applyMoveInternal, clearSelection, scheduleAITurnIfNeeded]
  );

  onSquareClickRef.current = handleSquareClick;

  // Mount Three.js scene strictly ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const controller = new ChessSceneController(
      mount,
      {
        onSquareClick: (sq) => onSquareClickRef.current(sq),
        onWebGLContextLost: () => setWebglLost(true),
      },
      DEFAULT_CONFIG.boardTheme
    );
    sceneRef.current = controller;

    // Check if opened via shared board link (?fen=...)
    const params = new URLSearchParams(window.location.search);
    const sharedFen = params.get('fen');
    if (sharedFen) {
      try {
        const loaded = new Chess(sharedFen);
        chessRef.current = loaded;
        controller.syncBoard(loaded);
        setTurn(loaded.turn());
        setInCheck(loaded.inCheck());
        setConfig((prev) => ({ ...prev, mode: 'local', timeControl: 'untimed' }));
        setCameraPreset(loaded.turn() === 'b' ? 'black' : 'classic');
        controller.setCameraPreset(loaded.turn() === 'b' ? 'black' : 'classic');
        setPhase('PLAYING');
      } catch {
        controller.syncBoard(chessRef.current);
        controller.setCameraPreset('orbit');
      }
    } else {
      controller.syncBoard(chessRef.current);
      controller.setCameraPreset('orbit');
    }

    return () => {
      clearTimers();
      controller.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts (H to collapse dock, Escape to deselect)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection]);

  // Chess clock countdown
  const isTimed = TIME_CONTROLS[config.timeControl].initialSeconds > 0;
  useEffect(() => {
    if (phase !== 'PLAYING' || !isTimed || pendingPromo) return;

    const interval = window.setInterval(() => {
      setClocks((prev) => {
        const nextVal = prev[turn] - 1;
        if (nextVal <= 0) {
          const winner: Color = turn === 'w' ? 'b' : 'w';
          const flaggedName = turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ';
          soundEngine.playCheckmate(
            configRef.current.mode === 'local' || winner === humanSideRef.current
          );
          setGameOver({
            winner,
            reasonTitle: 'หมดเวลา (Flag Fall)',
            reasonDetail: `${flaggedName} ใช้เวลาหมดก่อนจบกระดาน`,
            totalMoves: chessRef.current.history().length,
          });
          setPhase('GAME_OVER');
          return { ...prev, [turn]: 0 };
        }
        return { ...prev, [turn]: nextVal };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [phase, isTimed, turn, pendingPromo]);

  const startNewGame = useCallback(
    (overrideConfig?: GameConfig) => {
      clearTimers();
      const activeCfg = overrideConfig ?? configRef.current;
      const chosenSide: Color =
        activeCfg.mode === 'local'
          ? 'w'
          : activeCfg.playerSide === 'random'
            ? Math.random() < 0.5
              ? 'w'
              : 'b'
            : activeCfg.playerSide;

      const freshChess = new Chess();
      chessRef.current = freshChess;
      humanSideRef.current = chosenSide;
      setHumanSide(chosenSide);
      setTurn('w');
      setInCheck(false);
      setIsAIThinking(false);
      setMoves([]);
      setPendingPromo(null);
      setGameOver(null);
      clearSelection();
      localStorage.removeItem(STORAGE_KEY);
      setSavedMatch(null);
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }

      const initialSec = TIME_CONTROLS[activeCfg.timeControl].initialSeconds;
      setClocks({ w: initialSec, b: initialSec });

      sceneRef.current?.clearCapturedTray();
      sceneRef.current?.showHint(null, null);
      sceneRef.current?.setBoardTheme(activeCfg.boardTheme);
      sceneRef.current?.syncBoard(freshChess);

      const startPreset: CameraPreset =
        activeCfg.mode === 'ai' && chosenSide === 'b' ? 'black' : 'classic';
      setCameraPreset(startPreset);
      sceneRef.current?.setCameraPreset(startPreset);

      setPhase('PLAYING');
      phaseRef.current = 'PLAYING';
      soundEngine.playSelect();

      // If human plays Black vs AI, AI plays White's opening move
      if (activeCfg.mode === 'ai' && chosenSide === 'b') {
        scheduleAITurnIfNeeded();
      }
    },
    [clearSelection, clearTimers, scheduleAITurnIfNeeded]
  );

  const resumeSavedGame = useCallback(() => {
    const saved = loadSavedMatch();
    if (!saved) return;
    clearTimers();
    clearSelection();

    const loaded = new Chess(saved.fen);
    chessRef.current = loaded;
    setConfig(saved.config);
    configRef.current = saved.config;
    setHumanSide(saved.humanSide);
    humanSideRef.current = saved.humanSide;
    setMoves(saved.moves);
    setClocks(saved.clocks);
    setTurn(loaded.turn());
    setInCheck(loaded.inCheck());
    setPendingPromo(null);
    setGameOver(null);

    sceneRef.current?.clearCapturedTray();
    sceneRef.current?.showHint(null, null);
    sceneRef.current?.setBoardTheme(saved.config.boardTheme);
    const last = saved.moves[saved.moves.length - 1];
    sceneRef.current?.syncBoard(loaded, {
      animateMove: false,
      lastMove: last ? { from: last.from, to: last.to } : undefined,
    });

    const preset: CameraPreset =
      saved.config.mode === 'ai' && saved.humanSide === 'b' ? 'black' : 'classic';
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
    setPhase('PLAYING');
    phaseRef.current = 'PLAYING';
    soundEngine.playSelect();

    if (saved.config.mode === 'ai' && loaded.turn() !== saved.humanSide) {
      scheduleAITurnIfNeeded();
    }
  }, [clearSelection, clearTimers, scheduleAITurnIfNeeded]);

  const copyShareUrl = useCallback((includeBoardFen: boolean) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = includeBoardFen
      ? `${base}?fen=${encodeURIComponent(chessRef.current.fen())}`
      : base;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {
        const el = document.createElement('textarea');
        el.value = url;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      });
    } else {
      const el = document.createElement('textarea');
      el.value = url;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
  }, []);

  const handlePromotionSelect = (piece: Exclude<PieceSymbol, 'p' | 'k'>) => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    const ok = applyMoveInternal({ from, to, promotion: piece });
    if (ok) {
      scheduleAITurnIfNeeded();
    }
  };

  const handleUndo = () => {
    if (phase !== 'PLAYING' || isAIThinking) return;
    const chess = chessRef.current;
    if (chess.history().length === 0) return;

    clearTimers();
    clearSelection();
    sceneRef.current?.showHint(null, null);

    let pliesToUndo = 1;
    if (config.mode === 'ai' && chess.turn() === humanSide && chess.history().length >= 2) {
      pliesToUndo = 2;
    }

    for (let i = 0; i < pliesToUndo; i++) {
      chess.undo();
    }

    setMoves((prev) => {
      const next = prev.slice(0, Math.max(0, prev.length - pliesToUndo));
      try {
        if (next.length === 0) {
          localStorage.removeItem(STORAGE_KEY);
          setSavedMatch(null);
        } else {
          const payload: SavedMatch = {
            fen: chess.fen(),
            moves: next,
            config: configRef.current,
            humanSide: humanSideRef.current,
            clocks,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
          setSavedMatch(payload);
        }
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setTurn(chess.turn());
    setInCheck(chess.inCheck());

    const history = chess.history({ verbose: true });
    const prevLast = history[history.length - 1];
    sceneRef.current?.clearCapturedTray();
    sceneRef.current?.syncBoard(chess, {
      animateMove: false,
      lastMove: prevLast ? { from: prevLast.from, to: prevLast.to } : undefined,
    });
    soundEngine.playSelect();
  };

  const handleHint = () => {
    if (phase !== 'PLAYING' || isAIThinking) return;
    const best = getBestHintMove(chessRef.current.fen());
    if (!best) return;
    sceneRef.current?.showHint(best.from, best.to);
    soundEngine.playSelect();
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      sceneRef.current?.showHint(null, null);
    }, 3500);
  };

  const handleResign = () => {
    if (phase !== 'PLAYING') return;
    clearTimers();
    clearSelection();
    const loser = config.mode === 'ai' ? humanSide : turn;
    const winner: Color = loser === 'w' ? 'b' : 'w';
    soundEngine.playCheckmate(false);
    localStorage.removeItem(STORAGE_KEY);
    setSavedMatch(null);
    setGameOver({
      winner,
      reasonTitle: 'ยอมแพ้ (Resignation)',
      reasonDetail: `${loser === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ขอยอมแพ้ในกระดานนี้`,
      totalMoves: moves.length,
    });
    setPhase('GAME_OVER');
  };

  const handleBackToMenu = () => {
    clearTimers();
    clearSelection();
    const fresh = new Chess();
    chessRef.current = fresh;
    sceneRef.current?.clearCapturedTray();
    sceneRef.current?.showHint(null, null);
    sceneRef.current?.syncBoard(fresh);
    setCameraPreset('orbit');
    sceneRef.current?.setCameraPreset('orbit');
    setGameOver(null);
    setPendingPromo(null);
    setIsAIThinking(false);
    setPhase('TITLE');
  };

  const handleChangeConfig = (next: GameConfig) => {
    setConfig(next);
    if (next.boardTheme !== config.boardTheme) {
      sceneRef.current?.setBoardTheme(next.boardTheme);
    }
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  };

  const handleBoardTheme = (theme: BoardTheme) => {
    setConfig((prev) => ({ ...prev, boardTheme: theme }));
    sceneRef.current?.setBoardTheme(theme);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const { capturedByWhite, capturedByBlack, materialDiff } = useMemo(
    () => getCapturedAndMaterial(moves),
    [moves]
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0d11]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {webglLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d11] p-6 text-center">
          <div className="max-w-md rounded-2xl bg-[#141821] border border-white/15 p-6">
            <h2 className="text-lg font-bold text-[#f6f1e6]">การแสดงผล 3 มิติถูกระงับชั่วคราว</h2>
            <p className="text-xs text-[#b5aea0] mt-2">
              กรุณารีเฟรชหน้าเว็บเพื่อกู้คืนบริบท WebGL สำหรับกระดานหมากรุก
            </p>
          </div>
        </div>
      )}

      <OfflineBanner />

      {phase === 'TITLE' && (
        <TitleOverlay
          config={config}
          hasSavedMatch={Boolean(savedMatch)}
          savedMovesCount={savedMatch?.moves.length ?? 0}
          onChangeConfig={handleChangeConfig}
          onStartGame={() => startNewGame()}
          onResumeGame={resumeSavedGame}
          onCopyAppLink={() => copyShareUrl(false)}
        />
      )}

      {phase !== 'TITLE' && (
        <GameHUD
          turn={turn}
          inCheck={inCheck}
          isAIThinking={isAIThinking}
          mode={config.mode}
          humanSide={humanSide}
          clocks={clocks}
          isTimed={isTimed}
          capturedByWhite={capturedByWhite}
          capturedByBlack={capturedByBlack}
          materialDiff={materialDiff}
          moves={moves}
          canUndo={moves.length > 0 && phase === 'PLAYING'}
          cameraPreset={cameraPreset}
          boardTheme={config.boardTheme}
          muted={muted}
          dockCollapsed={dockCollapsed}
          onToggleDock={() => setDockCollapsed((p) => !p)}
          onCameraPreset={handleCameraPreset}
          onBoardTheme={handleBoardTheme}
          onUndo={handleUndo}
          onHint={handleHint}
          onToggleMute={handleToggleMute}
          onResign={handleResign}
          onBackToMenu={handleBackToMenu}
          onCopyBoardLink={() => copyShareUrl(true)}
        />
      )}

      {pendingPromo && (
        <PromotionModal pending={pendingPromo} onSelect={handlePromotionSelect} />
      )}

      {phase === 'GAME_OVER' && gameOver && (
        <GameOverModal
          result={gameOver}
          onPlayAgain={() => startNewGame()}
          onBackToMenu={handleBackToMenu}
        />
      )}
    </div>
  );
}
