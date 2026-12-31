import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { Color, PieceSymbol, Square } from 'chess.js';
import { soundEngine } from './audio/soundEngine.ts';
import { GameHUD } from './components/GameHUD.tsx';
import { MiniGameCanvas3D, type MiniGameFinishPayload } from './components/MiniGameCanvas3D.tsx';
import { TowerDefense3D } from './components/TowerDefense3D.tsx';
import { GameOverModal, PromotionModal } from './components/Modals.tsx';
import { PlatformPanels, type HubTabId } from './components/PlatformPanels.tsx';
import { OfflineBanner } from './components/PWAInstallButton.tsx';
import { TitleOverlay } from './components/TitleOverlay.tsx';
import { SongWatHub3D } from './components/SongWatHub3D.tsx';
import type { SongWatStation } from './data/songwatMapData.ts';
import { DAILY_QUESTS } from './data/progressionCatalog.ts';
import {
  BoardGameSession,
  type MoveExecutionResult,
  type SerializedSession,
} from './engine/boardSession.ts';
import {
  auth,
  signInWithGooglePopup,
  signOutAccount,
  testFirestoreConnection,
} from './firebase.ts';
import {
  getSavedNickname,
  OnlineGameClient,
  type OnlineConnectionStatus,
} from './net/onlineClient.ts';
import {
  activateRoyalSeasonPass,
  applyMatchOutcomeToProfile,
  applyPuzzleSolvedToProfile,
  buyAndEquipSkin,
  claimQuestReward,
  commitMatchRecord,
  createDefaultProfile,
  fetchTopLeaderboard,
  fetchUserMatches,
  getQuestProgressValue,
  loadLocalMatches,
  loadLocalProfile,
  persistCloudProfile,
  sanitizeDisplayName,
  saveLocalProfile,
  syncSignedInProfile,
} from './services/progressionService.ts';
import { ChessSceneController } from './three/ChessSceneController.ts';
import {
  GAME_CATALOG,
  type BoardTheme,
  type CameraPreset,
  type OnlineRoomSnapshot,
  type UnifiedGameConfig,
  type UnifiedGameOverState,
  type UnifiedLegalTarget,
  type UnifiedMoveRecord,
} from './types/boardGame.ts';
import {
  TIME_CONTROLS,
  type GamePhase,
  type PendingPromotion,
} from './types/chess.ts';
import type {
  BossOpponentDef,
  ChessPuzzleDef,
  LeaderboardEntry,
  MatchRecord,
  MatchRewardSummary,
  PlayerProfile,
} from './types/progression.ts';
import {
  loadMiniGameBestScores,
  saveMiniGameBestScore,
  type MiniBestScores,
  type MiniGameId,
} from './types/miniGame.ts';

const STORAGE_KEY = 'royal_board_games_saved_v1';
const SOLVED_PUZZLES_KEY = 'royal_solved_puzzles_v1';

interface SavedMatch {
  session: SerializedSession;
  moves: UnifiedMoveRecord[];
  config: UnifiedGameConfig;
  humanSide: Color;
  clocks: { w: number; b: number };
}

function encodeShareState(payload: SerializedSession): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

function decodeShareState(encoded: string): SerializedSession | null {
  try {
    const bin = atob(encoded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as SerializedSession;
    if (!parsed?.gameId || !GAME_CATALOG[parsed.gameId]) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadSavedMatch(): SavedMatch | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedMatch;
    if (!parsed?.session?.gameId || !GAME_CATALOG[parsed.session.gameId]) return null;
    const testSession = new BoardGameSession(parsed.session.gameId, parsed.session);
    if (testSession.isGameOver()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadSolvedPuzzles(): string[] {
  try {
    const raw = localStorage.getItem(SOLVED_PUZZLES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? (arr as string[]) : [];
  } catch {
    return [];
  }
}

const DEFAULT_CONFIG: UnifiedGameConfig = {
  gameId: 'chess',
  mode: 'ai',
  difficulty: 'intermediate',
  playerSide: 'w',
  timeControl: 'rapid10',
  boardTheme: 'walnut',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ChessSceneController | null>(null);
  const sessionRef = useRef<BoardGameSession>(new BoardGameSession(DEFAULT_CONFIG.gameId));
  const onlineClientRef = useRef<OnlineGameClient>(new OnlineGameClient());
  const aiTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const passTimerRef = useRef<number | null>(null);

  // Progression, Auth & Hub State
  const [profile, setProfile] = useState<PlayerProfile>(() => loadLocalProfile());
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubTab, setHubTab] = useState<HubTabId>('quests');
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchRecord[]>(() => loadLocalMatches());
  const [solvedPuzzleIds, setSolvedPuzzleIds] = useState<string[]>(() => loadSolvedPuzzles());
  const [matchReward, setMatchReward] = useState<MatchRewardSummary | null>(null);

  // Competitive Boss & Puzzle & Mini-Game State
  const [activeBoss, setActiveBoss] = useState<BossOpponentDef | null>(null);
  const [activePuzzle, setActivePuzzle] = useState<ChessPuzzleDef | null>(null);
  const [puzzleStep, setPuzzleStep] = useState(0);
  const [puzzleFeedback, setPuzzleFeedback] = useState<string | null>(null);
  const [activeMiniGame, setActiveMiniGame] = useState<{
    id: MiniGameId;
    vsAI: boolean;
    runId: number;
  } | null>(null);
  const [miniBestScores, setMiniBestScores] = useState<MiniBestScores>(() =>
    loadMiniGameBestScores()
  );
  const [songWatOpen, setSongWatOpen] = useState(false);

  // Core Game State
  const [phase, setPhase] = useState<GamePhase>('TITLE');
  const [config, setConfig] = useState<UnifiedGameConfig>(() => ({
    ...DEFAULT_CONFIG,
    boardTheme: loadLocalProfile().equippedBoardTheme,
  }));
  const [humanSide, setHumanSide] = useState<Color>('w');
  const [turn, setTurn] = useState<Color>('w');
  const [inCheck, setInCheck] = useState(false);
  const [isChainJump, setIsChainJump] = useState(false);
  const [passNotice, setPassNotice] = useState<string | null>(null);
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [moves, setMoves] = useState<UnifiedMoveRecord[]>([]);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [gameOver, setGameOver] = useState<UnifiedGameOverState | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('orbit');
  const [boardLocked, setBoardLocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(true);
  const [webglLost, setWebglLost] = useState(false);

  const [clocks, setClocks] = useState<{ w: number; b: number }>({ w: 600, b: 600 });
  const [savedMatch, setSavedMatch] = useState<SavedMatch | null>(() => loadSavedMatch());

  // Online Multiplayer State
  const [playerName, setPlayerName] = useState<string>(
    () => getSavedNickname() || loadLocalProfile().displayName || 'ผู้เล่น'
  );
  const [onlineSnapshot, setOnlineSnapshot] = useState<OnlineRoomSnapshot | null>(null);
  const [onlineStatus, setOnlineStatus] = useState<OnlineConnectionStatus>('disconnected');
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  // Refs for stable access inside WebGL / WebSocket / Timers
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const configRef = useRef(config);
  configRef.current = config;
  const humanSideRef = useRef(humanSide);
  humanSideRef.current = humanSide;
  const clocksRef = useRef(clocks);
  clocksRef.current = clocks;
  const movesRef = useRef(moves);
  movesRef.current = moves;
  const onlineSnapshotRef = useRef(onlineSnapshot);
  onlineSnapshotRef.current = onlineSnapshot;
  const activeBossRef = useRef(activeBoss);
  activeBossRef.current = activeBoss;
  const activePuzzleRef = useRef(activePuzzle);
  activePuzzleRef.current = activePuzzle;
  const puzzleStepRef = useRef(puzzleStep);
  puzzleStepRef.current = puzzleStep;
  const matchRewardedRef = useRef(false);

  const selectedSqRef = useRef<Square | null>(null);
  const legalTargetsRef = useRef<UnifiedLegalTarget[]>([]);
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
    if (passTimerRef.current !== null) {
      window.clearTimeout(passTimerRef.current);
      passTimerRef.current = null;
    }
  }, []);

  // Initialize Firebase connection check & Auth listener
  useEffect(() => {
    void testFirestoreConnection();
    void fetchTopLeaderboard().then(setLeaderboard);

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user && user.emailVerified) {
        setIsSignedIn(true);
        try {
          const synced = await syncSignedInProfile(
            user.uid,
            user.displayName || profileRef.current.displayName,
            profileRef.current
          );
          setProfile(synced);
          profileRef.current = synced;
          setPlayerName(synced.displayName);
          setConfig((prev) => ({
            ...prev,
            boardTheme: synced.equippedBoardTheme,
          }));
          sceneRef.current?.setBoardTheme(synced.equippedBoardTheme);
          sceneRef.current?.setPieceSkin(synced.equippedPieceSkin);
          const [lb, history] = await Promise.all([
            fetchTopLeaderboard(),
            fetchUserMatches(user.uid),
          ]);
          setLeaderboard(lb);
          setRecentMatches(history);
        } catch (err) {
          console.error('Auth sync error:', err);
        }
      } else {
        setIsSignedIn(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const finalizeMatchProgression = useCallback(
    (winner: Color | 'draw', totalMoves: number) => {
      if (matchRewardedRef.current) return;
      if (configRef.current.mode === 'puzzle') return;
      if (
        configRef.current.mode === 'online' &&
        onlineSnapshotRef.current?.yourRole === 'spectator'
      ) {
        return;
      }

      matchRewardedRef.current = true;
      const mode = configRef.current.mode;
      const side =
        mode === 'online' &&
        (onlineSnapshotRef.current?.yourRole === 'w' ||
          onlineSnapshotRef.current?.yourRole === 'b')
          ? onlineSnapshotRef.current.yourRole
          : humanSideRef.current;

      const outcome: 'win' | 'loss' | 'draw' =
        winner === 'draw'
          ? 'draw'
          : mode === 'local'
            ? 'win'
            : winner === side
              ? 'win'
              : 'loss';

      const boss = activeBossRef.current;
      const { nextProfile, reward, matchRecord } = applyMatchOutcomeToProfile(
        profileRef.current,
        {
          gameId: configRef.current.gameId,
          mode,
          outcome,
          totalMoves,
          bonusXp: mode === 'boss' && outcome === 'win' && boss ? boss.rewardXp : 0,
          bonusCoins: mode === 'boss' && outcome === 'win' && boss ? boss.rewardCoins : 0,
        }
      );

      setProfile(nextProfile);
      profileRef.current = nextProfile;
      setMatchReward(reward);
      setRecentMatches((prev) => [matchRecord, ...prev].slice(0, 12));
      void commitMatchRecord(nextProfile, matchRecord).then(() =>
        fetchTopLeaderboard().then(setLeaderboard)
      );
    },
    []
  );

  const refreshOthelloLegalMarkers = useCallback(() => {
    const session = sessionRef.current;
    if (session.gameId !== 'othello' || phaseRef.current !== 'PLAYING') return;
    if (
      (configRef.current.mode === 'ai' || configRef.current.mode === 'boss') &&
      session.getTurn() !== humanSideRef.current
    ) {
      sceneRef.current?.setSelectionAndLegalMoves(null, []);
      return;
    }
    if (configRef.current.mode === 'online') {
      const snap = onlineSnapshotRef.current;
      if (!snap || snap.yourRole !== session.getTurn()) {
        sceneRef.current?.setSelectionAndLegalMoves(null, []);
        return;
      }
    }
    const placements = session.getOthelloPlacements();
    sceneRef.current?.setSelectionAndLegalMoves(null, placements);
  }, []);

  const clearSelection = useCallback(() => {
    selectedSqRef.current = null;
    legalTargetsRef.current = [];
    if (sessionRef.current.gameId === 'othello') {
      refreshOthelloLegalMarkers();
    } else {
      sceneRef.current?.setSelectionAndLegalMoves(null, []);
    }
  }, [refreshOthelloLegalMarkers]);

  const showPassToast = useCallback((passed: Color) => {
    const name = passed === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ';
    setPassNotice(`${name}ไม่มีตาเดิน — ข้ามตาอัตโนมัติ`);
    if (passTimerRef.current !== null) window.clearTimeout(passTimerRef.current);
    passTimerRef.current = window.setTimeout(() => {
      setPassNotice(null);
    }, 2800);
  }, []);

  // Reconcile server-authoritative OnlineRoomSnapshot onto local 3D scene & React state
  const applyOnlineSnapshot = useCallback(
    (snapshot: OnlineRoomSnapshot, isInitialJoin: boolean) => {
      const prevLen = movesRef.current.length;
      const isNewMove = !isInitialJoin && snapshot.moves.length > prevLen;
      const isRematchReset =
        !isInitialJoin && snapshot.moves.length === 0 && prevLen > 0;

      if (isInitialJoin || isRematchReset) {
        matchRewardedRef.current = false;
        setMatchReward(null);
        setActiveBoss(null);
        setActivePuzzle(null);
      }

      const syncedSession = new BoardGameSession(
        snapshot.gameId,
        snapshot.serialized ?? {
          gameId: snapshot.gameId,
          board: snapshot.board,
          turn: snapshot.turn,
          chainSquare: snapshot.chainSquare,
        }
      );
      sessionRef.current = syncedSession;

      const theme = profileRef.current.equippedBoardTheme || GAME_CATALOG[snapshot.gameId].defaultTheme;
      const nextCfg: UnifiedGameConfig = {
        ...configRef.current,
        gameId: snapshot.gameId,
        mode: 'online',
        timeControl: snapshot.timeControl,
        boardTheme: isInitialJoin ? theme : configRef.current.boardTheme,
      };
      setConfig(nextCfg);
      configRef.current = nextCfg;

      const roleSide: Color = snapshot.yourRole === 'b' ? 'b' : 'w';
      setHumanSide(roleSide);
      humanSideRef.current = roleSide;
      setOnlineSnapshot(snapshot);
      onlineSnapshotRef.current = snapshot;
      setOnlineBusy(false);
      setOnlineError(null);
      setMoves(snapshot.moves);
      movesRef.current = snapshot.moves;
      setClocks(snapshot.clocks);
      setTurn(snapshot.turn);
      setInCheck(snapshot.inCheck);
      setIsChainJump(Boolean(snapshot.chainSquare));
      setPendingPromo(null);
      setGameOver(snapshot.gameOver);

      if (isInitialJoin || isRematchReset) {
        sceneRef.current?.clearCapturedTray();
        sceneRef.current?.showHint(null, null);
        if (isInitialJoin) {
          sceneRef.current?.setBoardTheme(nextCfg.boardTheme);
          sceneRef.current?.setPieceSkin(profileRef.current.equippedPieceSkin);
        }
        const preset: CameraPreset = snapshot.yourRole === 'b' ? 'black' : 'classic';
        setCameraPreset(preset);
        sceneRef.current?.setCameraPreset(preset);
        soundEngine.playSelect();

        const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(snapshot.code)}`;
        if (window.location.search !== `?room=${encodeURIComponent(snapshot.code)}`) {
          window.history.replaceState({}, '', nextUrl);
        }
      }

      if (isNewMove) {
        const lastRec = snapshot.moves[snapshot.moves.length - 1];
        if (lastRec?.isCastle) {
          soundEngine.playCastle();
        } else if (lastRec?.flippedCount || snapshot.gameId === 'othello') {
          soundEngine.playFlip();
        } else if (lastRec?.captured) {
          soundEngine.playCapture();
        } else {
          soundEngine.playMove();
        }
        if (snapshot.gameOver && snapshot.gameOver.winner !== 'draw') {
          const isWinner = snapshot.yourRole === snapshot.gameOver.winner;
          soundEngine.playCheckmate(isWinner || snapshot.yourRole === 'spectator');
          sceneRef.current?.triggerVictoryFireworks();
        } else if (snapshot.inCheck) {
          soundEngine.playCheck();
        }
      }

      if (snapshot.gameOver) {
        finalizeMatchProgression(snapshot.gameOver.winner, snapshot.gameOver.totalMoves);
      }

      if (snapshot.passedPlayer && isNewMove) {
        showPassToast(snapshot.passedPlayer);
      }

      sceneRef.current?.syncBoardGrid(syncedSession.getBoardGrid(), {
        animateMove: isNewMove,
        lastMove: snapshot.lastMove,
        checkSquare: snapshot.checkSquare,
        totalInitialPieces: snapshot.totalInitialPieces,
      });

      if (!snapshot.gameOver && snapshot.yourRole === snapshot.turn) {
        if (snapshot.chainSquare) {
          const targets = syncedSession.getLegalTargets(snapshot.chainSquare);
          selectedSqRef.current = snapshot.chainSquare;
          legalTargetsRef.current = targets;
          sceneRef.current?.setSelectionAndLegalMoves(snapshot.chainSquare, targets);
        } else if (snapshot.gameId === 'othello') {
          selectedSqRef.current = null;
          legalTargetsRef.current = [];
          sceneRef.current?.setSelectionAndLegalMoves(null, syncedSession.getOthelloPlacements());
        } else {
          selectedSqRef.current = null;
          legalTargetsRef.current = [];
          sceneRef.current?.setSelectionAndLegalMoves(null, []);
        }
      } else {
        selectedSqRef.current = null;
        legalTargetsRef.current = [];
        sceneRef.current?.setSelectionAndLegalMoves(null, []);
      }

      const nextPhase: GamePhase = snapshot.gameOver ? 'GAME_OVER' : 'PLAYING';
      setPhase(nextPhase);
      phaseRef.current = nextPhase;
    },
    [finalizeMatchProgression, showPassToast]
  );

  useEffect(() => {
    const client = onlineClientRef.current;
    client.setHandlers({
      onStatusChange: (st) => setOnlineStatus(st),
      onJoined: (snapshot) => applyOnlineSnapshot(snapshot, true),
      onState: (snapshot) => applyOnlineSnapshot(snapshot, false),
      onClock: (nextClocks) => setClocks(nextClocks),
      onError: (message) => {
        setOnlineBusy(false);
        setOnlineError(message);
        soundEngine.playIllegal();
      },
    });
  }, [applyOnlineSnapshot]);

  const applyExecutionResult = useCallback(
    (res: MoveExecutionResult): boolean => {
      if (!res.ok || !res.record || !res.syncOptions) return false;
      const session = sessionRef.current;

      sceneRef.current?.showHint(null, null);

      if (res.soundType === 'castle') {
        soundEngine.playCastle();
      } else if (res.soundType === 'capture') {
        soundEngine.playCapture();
      } else if (res.soundType === 'flip') {
        soundEngine.playFlip();
      } else {
        soundEngine.playMove();
      }

      if (res.gameOver && res.gameOver.winner !== 'draw') {
        const winnerIsHuman =
          configRef.current.mode === 'local' || res.gameOver.winner === humanSideRef.current;
        soundEngine.playCheckmate(winnerIsHuman);
        sceneRef.current?.triggerVictoryFireworks();
      } else if (res.record.isCheck) {
        soundEngine.playCheck();
      }

      sceneRef.current?.syncBoardGrid(session.getBoardGrid(), res.syncOptions);

      const tc = TIME_CONTROLS[configRef.current.timeControl];
      if (tc.initialSeconds > 0 && tc.incrementSeconds > 0 && !res.chainContinues) {
        const movedColor = res.record.color;
        setClocks((prev) => ({
          ...prev,
          [movedColor]: prev[movedColor] + tc.incrementSeconds,
        }));
      }

      if (res.passedPlayer) {
        showPassToast(res.passedPlayer);
      }

      const nextTurn = session.getTurn();
      const nowCheck = session.isInCheck();
      const chainSq = session.getChainSquare();

      setTurn(nextTurn);
      setInCheck(nowCheck);
      setIsChainJump(Boolean(chainSq));

      if (chainSq && (configRef.current.mode === 'local' || nextTurn === humanSideRef.current)) {
        const nextJumps = session.getLegalTargets(chainSq);
        selectedSqRef.current = chainSq;
        legalTargetsRef.current = nextJumps;
        sceneRef.current?.setSelectionAndLegalMoves(chainSq, nextJumps);
      } else {
        selectedSqRef.current = null;
        legalTargetsRef.current = [];
        if (session.gameId === 'othello') {
          if (
            !res.gameOver &&
            (configRef.current.mode === 'local' || nextTurn === humanSideRef.current)
          ) {
            sceneRef.current?.setSelectionAndLegalMoves(null, session.getOthelloPlacements());
          } else {
            sceneRef.current?.setSelectionAndLegalMoves(null, []);
          }
        } else {
          sceneRef.current?.setSelectionAndLegalMoves(null, []);
        }
      }

      setMoves((prev) => {
        const nextMoves = [...prev, res.record!];
        if (res.gameOver) {
          if (configRef.current.mode !== 'puzzle') {
            finalizeMatchProgression(res.gameOver.winner, res.gameOver.totalMoves);
          }
          setGameOver(res.gameOver);
          setPhase('GAME_OVER');
          phaseRef.current = 'GAME_OVER';
          localStorage.removeItem(STORAGE_KEY);
          setSavedMatch(null);
        } else if (configRef.current.mode !== 'puzzle') {
          try {
            const payload: SavedMatch = {
              session: session.serialize(),
              moves: nextMoves,
              config: configRef.current,
              humanSide: humanSideRef.current,
              clocks: clocksRef.current,
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
            setSavedMatch(payload);
          } catch {
            // Ignore storage quota errors
          }
        }
        return nextMoves;
      });

      return true;
    },
    [finalizeMatchProgression, showPassToast]
  );

  const scheduleAITurnIfNeeded = useCallback(() => {
    const session = sessionRef.current;
    if (session.isGameOver()) return;
    const mode = configRef.current.mode;
    if (mode !== 'ai' && mode !== 'boss') return;
    if (session.getTurn() === humanSideRef.current) return;

    setIsAIThinking(true);
    const delay = session.getChainSquare()
      ? 320
      : configRef.current.difficulty === 'beginner'
        ? 380
        : 480;

    aiTimerRef.current = window.setTimeout(() => {
      aiTimerRef.current = null;
      if (phaseRef.current !== 'PLAYING') {
        setIsAIThinking(false);
        return;
      }
      const aiMove = session.chooseAIMove(configRef.current.difficulty);
      setIsAIThinking(false);
      if (aiMove) {
        const res = session.tryMove(aiMove);
        applyExecutionResult(res);
        if (
          !res.gameOver &&
          phaseRef.current === 'PLAYING' &&
          session.getTurn() !== humanSideRef.current
        ) {
          scheduleAITurnIfNeeded();
        }
      }
    }, delay);
  }, [applyExecutionResult]);

  const completePuzzleWin = useCallback((puzzle: ChessPuzzleDef, totalMoves: number) => {
    const { nextProfile, newlyUnlocked, leveledUpTo } = applyPuzzleSolvedToProfile(
      profileRef.current,
      puzzle.rewardXp,
      puzzle.rewardCoins
    );
    setProfile(nextProfile);
    profileRef.current = nextProfile;
    void persistCloudProfile(nextProfile);

    setSolvedPuzzleIds((prev) => {
      const next = prev.includes(puzzle.id) ? prev : [...prev, puzzle.id];
      try {
        localStorage.setItem(SOLVED_PUZZLES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    setMatchReward({
      outcome: 'win',
      ratingDelta: 0,
      newRating: nextProfile.rating,
      xpEarned: puzzle.rewardXp,
      coinsEarned: puzzle.rewardCoins,
      seasonXpEarned: Math.round(puzzle.rewardXp * 0.7),
      firstWinBonus: false,
      leveledUpTo,
      newlyUnlockedAchievements: newlyUnlocked,
    });
    setGameOver({
      winner: 'w',
      reasonTitle: 'ไขโจทย์รุกฆาตสำเร็จ!',
      reasonDetail: `${puzzle.titleTh} · รับ +${puzzle.rewardXp} XP และ +${puzzle.rewardCoins} Royal Coins`,
      totalMoves,
    });
    setPhase('GAME_OVER');
    phaseRef.current = 'GAME_OVER';
  }, []);

  const handleSquareClick = useCallback(
    (sq: Square) => {
      if (phaseRef.current !== 'PLAYING') return;
      if (pendingPromoRef.current) return;
      if (isAIThinkingRef.current) return;

      const session = sessionRef.current;
      if (session.isGameOver()) return;

      const currentTurn = session.getTurn();
      const activeMode = configRef.current.mode;

      if ((activeMode === 'ai' || activeMode === 'boss') && currentTurn !== humanSideRef.current) {
        return;
      }

      if (activeMode === 'puzzle' && currentTurn !== 'w') {
        return;
      }

      if (activeMode === 'online') {
        const snap = onlineSnapshotRef.current;
        if (!snap || snap.yourRole !== currentTurn) {
          soundEngine.playIllegal();
          return;
        }
      }

      // Puzzle verification mode
      if (activeMode === 'puzzle' && activePuzzleRef.current) {
        const selectedSq = selectedSqRef.current;
        if (selectedSq) {
          const target = legalTargetsRef.current.find((t) => t.to === sq);
          if (target) {
            const puzzle = activePuzzleRef.current;
            const stepIdx = puzzleStepRef.current;
            const expected = puzzle.solutionLine[stepIdx];
            if (expected && selectedSq === expected.from && sq === expected.to) {
              const res = session.tryMove({ from: selectedSq, to: sq, promotion: 'q' });
              if (res.ok) {
                setPuzzleFeedback('เยี่ยมมาก! ตาเดินถูกต้อง');
                applyExecutionResult(res);

                if (expected.replyFrom && expected.replyTo && !res.gameOver) {
                  setIsAIThinking(true);
                  const nextIdx = stepIdx + 1;
                  setPuzzleStep(nextIdx);
                  puzzleStepRef.current = nextIdx;
                  aiTimerRef.current = window.setTimeout(() => {
                    aiTimerRef.current = null;
                    setIsAIThinking(false);
                    const reply = session.tryMove({
                      from: expected.replyFrom!,
                      to: expected.replyTo!,
                    });
                    applyExecutionResult(reply);
                  }, 380);
                } else {
                  const nextIdx = stepIdx + 1;
                  setPuzzleStep(nextIdx);
                  puzzleStepRef.current = nextIdx;
                  if (nextIdx >= puzzle.solutionLine.length || res.gameOver) {
                    completePuzzleWin(puzzle, movesRef.current.length + 1);
                  }
                }
              }
            } else {
              soundEngine.playIllegal();
              clearSelection();
              setPuzzleFeedback('ยังไม่ใช่นะ ลองหาตาเดินที่รุกหรือบีบคิงให้จนมุม');
            }
            return;
          }
        }

        const piece = session.getPieceAt(sq);
        if (piece && piece.color === 'w') {
          if (selectedSq === sq) {
            clearSelection();
            return;
          }
          const targets = session.getLegalTargets(sq);
          selectedSqRef.current = sq;
          legalTargetsRef.current = targets;
          sceneRef.current?.setSelectionAndLegalMoves(sq, targets);
          soundEngine.playSelect();
        } else {
          clearSelection();
        }
        return;
      }

      // Othello: direct placement on legal square
      if (session.gameId === 'othello') {
        if (activeMode === 'online') {
          const legal = session.getOthelloPlacements().some((t) => t.to === sq);
          if (!legal) {
            soundEngine.playIllegal();
            return;
          }
          onlineClientRef.current.sendMove({ to: sq });
          return;
        }
        const res = session.tryMove({ to: sq });
        if (!res.ok) {
          soundEngine.playIllegal();
          return;
        }
        applyExecutionResult(res);
        if (!res.gameOver) {
          scheduleAITurnIfNeeded();
        }
        return;
      }

      // Checkers / Mak Hot multi-jump lock
      const chainSq = session.getChainSquare();
      if (chainSq) {
        const target = legalTargetsRef.current.find((t) => t.to === sq);
        if (target) {
          if (activeMode === 'online') {
            onlineClientRef.current.sendMove({ from: chainSq, to: sq });
            return;
          }
          const res = session.tryMove({ from: chainSq, to: sq });
          if (res.ok && !res.gameOver && !res.chainContinues) {
            applyExecutionResult(res);
            scheduleAITurnIfNeeded();
          } else {
            applyExecutionResult(res);
          }
        } else {
          soundEngine.playIllegal();
        }
        return;
      }

      // Standard 2-click move execution
      const selectedSq = selectedSqRef.current;
      if (selectedSq) {
        const target = legalTargetsRef.current.find((t) => t.to === sq);
        if (target) {
          if (activeMode === 'online') {
            if (target.isPromotion) {
              setPendingPromo({ from: selectedSq, to: sq, color: currentTurn });
              return;
            }
            onlineClientRef.current.sendMove({ from: selectedSq, to: sq });
            return;
          }
          const res = session.tryMove({ from: selectedSq, to: sq });
          if (res.needsPromotion) {
            setPendingPromo(res.needsPromotion);
            return;
          }
          if (res.ok) {
            applyExecutionResult(res);
            if (!res.gameOver && !res.chainContinues) {
              scheduleAITurnIfNeeded();
            }
          }
          return;
        }
      }

      // Select own piece
      const piece = session.getPieceAt(sq);
      if (piece && piece.color === currentTurn) {
        if (selectedSq === sq) {
          clearSelection();
          return;
        }
        const targets = session.getLegalTargets(sq);
        selectedSqRef.current = sq;
        legalTargetsRef.current = targets;
        sceneRef.current?.setSelectionAndLegalMoves(sq, targets);
        soundEngine.playSelect();
      } else {
        clearSelection();
      }
    },
    [applyExecutionResult, clearSelection, completePuzzleWin, scheduleAITurnIfNeeded]
  );

  onSquareClickRef.current = handleSquareClick;

  // Mount Three.js scene strictly ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialProfile = profileRef.current;
    const controller = new ChessSceneController(
      mount,
      {
        onSquareClick: (sq) => onSquareClickRef.current(sq),
        onWebGLContextLost: () => setWebglLost(true),
        onWebGLContextRestored: () => setWebglLost(false),
      },
      initialProfile.equippedBoardTheme,
      initialProfile.equippedPieceSkin
    );
    sceneRef.current = controller;

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const sharedState = params.get('state');
    const sharedFen = params.get('fen');

    if (roomParam) {
      controller.syncBoardGrid(sessionRef.current.getBoardGrid(), {
        totalInitialPieces: sessionRef.current.getTotalInitialPieces(),
      });
      controller.setCameraPreset('orbit');
      setConfig((prev) => ({ ...prev, mode: 'online' }));
      setOnlineBusy(true);
      onlineClientRef.current
        .joinRoom(roomParam, getSavedNickname() || initialProfile.displayName)
        .catch((err) => {
          setOnlineBusy(false);
          setOnlineError(err instanceof Error ? err.message : 'ไม่สามารถเข้าร่วมห้องได้');
        });
    } else {
      let restored: SerializedSession | null = null;
      if (sharedState) {
        restored = decodeShareState(sharedState);
      } else if (sharedFen) {
        restored = { gameId: 'chess', fen: sharedFen, turn: 'w' };
      }

      if (restored) {
        try {
          const loaded = new BoardGameSession(restored.gameId, restored);
          sessionRef.current = loaded;
          const theme = initialProfile.equippedBoardTheme || GAME_CATALOG[restored.gameId].defaultTheme;
          setConfig((prev) => ({
            ...prev,
            gameId: restored!.gameId,
            mode: 'local',
            timeControl: 'untimed',
            boardTheme: theme,
          }));
          controller.setBoardTheme(theme);
          controller.syncBoardGrid(loaded.getBoardGrid(), {
            checkSquare: loaded.getCheckSquare(),
            totalInitialPieces: loaded.getTotalInitialPieces(),
          });
          setTurn(loaded.getTurn());
          setInCheck(loaded.isInCheck());
          const preset: CameraPreset = loaded.getTurn() === 'b' ? 'black' : 'classic';
          setCameraPreset(preset);
          controller.setCameraPreset(preset);
          setPhase('PLAYING');
          phaseRef.current = 'PLAYING';
          if (loaded.gameId === 'othello') {
            controller.setSelectionAndLegalMoves(null, loaded.getOthelloPlacements());
          }
        } catch {
          controller.syncBoardGrid(sessionRef.current.getBoardGrid(), {
            totalInitialPieces: sessionRef.current.getTotalInitialPieces(),
          });
          controller.setCameraPreset('orbit');
        }
      } else {
        controller.syncBoardGrid(sessionRef.current.getBoardGrid(), {
          totalInitialPieces: sessionRef.current.getTotalInitialPieces(),
        });
        controller.setCameraPreset('orbit');
      }
    }

    return () => {
      clearTimers();
      onlineClientRef.current.leaveRoom();
      controller.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pause background 3D chess renderer while a mini-game or Song Wat 3D hub WebGL canvas is active (prevents double-context GPU crashes)
  useEffect(() => {
    const other3DActive = songWatOpen || Boolean(activeMiniGame && phase !== 'TITLE');
    sceneRef.current?.setPaused(other3DActive);
  }, [activeMiniGame, phase, songWatOpen]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'l' || e.key === 'L') {
        setBoardLocked((prev) => {
          const next = !prev;
          sceneRef.current?.setBoardLocked(next);
          soundEngine.playSelect();
          return next;
        });
      } else if (e.key === 'Escape') {
        if (!sessionRef.current.getChainSquare()) {
          clearSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection]);

  // Local Clock countdown
  const isTimed = TIME_CONTROLS[config.timeControl].initialSeconds > 0;
  useEffect(() => {
    if (
      config.mode === 'online' ||
      config.mode === 'puzzle' ||
      phase !== 'PLAYING' ||
      !isTimed ||
      pendingPromo
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      setClocks((prev) => {
        const nextVal = prev[turn] - 1;
        if (nextVal <= 0) {
          const winner: Color = turn === 'w' ? 'b' : 'w';
          const flaggedName = turn === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ';
          soundEngine.playCheckmate(
            configRef.current.mode === 'local' || winner === humanSideRef.current
          );
          finalizeMatchProgression(winner, moves.length);
          setGameOver({
            winner,
            reasonTitle: 'หมดเวลา (Flag Fall)',
            reasonDetail: `${flaggedName} ใช้เวลาหมดก่อนจบกระดาน`,
            totalMoves: moves.length,
          });
          setPhase('GAME_OVER');
          phaseRef.current = 'GAME_OVER';
          return { ...prev, [turn]: 0 };
        }
        return { ...prev, [turn]: nextVal };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [config.mode, phase, isTimed, turn, pendingPromo, moves.length, finalizeMatchProgression]);

  const startNewGame = useCallback(
    (overrideConfig?: UnifiedGameConfig) => {
      clearTimers();
      setActiveMiniGame(null);
      const activeCfg = overrideConfig ?? configRef.current;
      if (activeCfg.mode === 'online') return;
      if (activeCfg.mode === 'puzzle' && activePuzzleRef.current) {
        // Replay active puzzle
        const pz = activePuzzleRef.current;
        const freshPz = new BoardGameSession('chess', {
          gameId: 'chess',
          fen: pz.fen,
          turn: 'w',
        });
        sessionRef.current = freshPz;
        matchRewardedRef.current = false;
        setMatchReward(null);
        setPuzzleStep(0);
        puzzleStepRef.current = 0;
        setPuzzleFeedback(null);
        setMoves([]);
        setGameOver(null);
        setPendingPromo(null);
        setTurn('w');
        setInCheck(freshPz.isInCheck());
        selectedSqRef.current = null;
        legalTargetsRef.current = [];
        sceneRef.current?.clearCapturedTray();
        sceneRef.current?.showHint(null, null);
        sceneRef.current?.setSelectionAndLegalMoves(null, []);
        sceneRef.current?.syncBoardGrid(freshPz.getBoardGrid(), {
          checkSquare: freshPz.getCheckSquare(),
          totalInitialPieces: freshPz.getTotalInitialPieces(),
        });
        setPhase('PLAYING');
        phaseRef.current = 'PLAYING';
        return;
      }

      if (activeCfg.mode !== 'boss') {
        setActiveBoss(null);
      }
      setActivePuzzle(null);
      matchRewardedRef.current = false;
      setMatchReward(null);

      const chosenSide: Color =
        activeCfg.mode === 'local'
          ? 'w'
          : activeCfg.playerSide === 'random'
            ? Math.random() < 0.5
              ? 'w'
              : 'b'
            : activeCfg.playerSide;

      const freshSession = new BoardGameSession(activeCfg.gameId);
      sessionRef.current = freshSession;

      const firstTurn = freshSession.getTurn();
      humanSideRef.current = chosenSide;
      setHumanSide(chosenSide);
      setTurn(firstTurn);
      setInCheck(false);
      setIsChainJump(false);
      setPassNotice(null);
      setIsAIThinking(false);
      setMoves([]);
      setPendingPromo(null);
      setGameOver(null);
      selectedSqRef.current = null;
      legalTargetsRef.current = [];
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
      sceneRef.current?.setPieceSkin(profileRef.current.equippedPieceSkin);
      sceneRef.current?.syncBoardGrid(freshSession.getBoardGrid(), {
        totalInitialPieces: freshSession.getTotalInitialPieces(),
      });

      const startPreset: CameraPreset =
        (activeCfg.mode === 'ai' || activeCfg.mode === 'boss') && chosenSide === 'b'
          ? 'black'
          : 'classic';
      setCameraPreset(startPreset);
      sceneRef.current?.setCameraPreset(startPreset);

      setPhase('PLAYING');
      phaseRef.current = 'PLAYING';
      soundEngine.playSelect();

      if (
        freshSession.gameId === 'othello' &&
        (activeCfg.mode === 'local' || firstTurn === chosenSide)
      ) {
        sceneRef.current?.setSelectionAndLegalMoves(null, freshSession.getOthelloPlacements());
      } else {
        sceneRef.current?.setSelectionAndLegalMoves(null, []);
      }

      if ((activeCfg.mode === 'ai' || activeCfg.mode === 'boss') && firstTurn !== chosenSide) {
        scheduleAITurnIfNeeded();
      }
    },
    [clearTimers, scheduleAITurnIfNeeded]
  );

  const handleStartPuzzle = useCallback(
    (puzzle: ChessPuzzleDef) => {
      clearTimers();
      setHubOpen(false);
      setActiveBoss(null);
      setActivePuzzle(puzzle);
      activePuzzleRef.current = puzzle;
      setPuzzleStep(0);
      puzzleStepRef.current = 0;
      setPuzzleFeedback(null);
      matchRewardedRef.current = false;
      setMatchReward(null);

      const puzzleCfg: UnifiedGameConfig = {
        ...configRef.current,
        gameId: 'chess',
        mode: 'puzzle',
        difficulty: 'grandmaster',
        playerSide: 'w',
        timeControl: 'untimed',
      };
      setConfig(puzzleCfg);
      configRef.current = puzzleCfg;

      const freshPz = new BoardGameSession('chess', {
        gameId: 'chess',
        fen: puzzle.fen,
        turn: 'w',
      });
      sessionRef.current = freshPz;

      setHumanSide('w');
      humanSideRef.current = 'w';
      setTurn('w');
      setInCheck(freshPz.isInCheck());
      setIsChainJump(false);
      setPassNotice(null);
      setIsAIThinking(false);
      setMoves([]);
      setPendingPromo(null);
      setGameOver(null);
      selectedSqRef.current = null;
      legalTargetsRef.current = [];

      sceneRef.current?.clearCapturedTray();
      sceneRef.current?.showHint(null, null);
      sceneRef.current?.setSelectionAndLegalMoves(null, []);
      sceneRef.current?.setBoardTheme(puzzleCfg.boardTheme);
      sceneRef.current?.setPieceSkin(profileRef.current.equippedPieceSkin);
      sceneRef.current?.syncBoardGrid(freshPz.getBoardGrid(), {
        checkSquare: freshPz.getCheckSquare(),
        totalInitialPieces: freshPz.getTotalInitialPieces(),
      });
      setCameraPreset('classic');
      sceneRef.current?.setCameraPreset('classic');
      setPhase('PLAYING');
      phaseRef.current = 'PLAYING';
      soundEngine.playSelect();
    },
    [clearTimers]
  );

  const handleStartMiniGame = useCallback(
    (miniId: MiniGameId, vsAI: boolean) => {
      clearTimers();
      setHubOpen(false);
      setActiveBoss(null);
      setActivePuzzle(null);
      setPuzzleFeedback(null);
      setMatchReward(null);
      matchRewardedRef.current = false;
      setGameOver(null);
      setPendingPromo(null);
      setActiveMiniGame({ id: miniId, vsAI, runId: Date.now() });
      setPhase('PLAYING');
      phaseRef.current = 'PLAYING';
      soundEngine.playSelect();
    },
    [clearTimers]
  );

  const handleSelectSongWatStation = useCallback(
    (station: SongWatStation) => {
      setSongWatOpen(false);
      if (station.kind === 'mini') {
        handleStartMiniGame(station.gameId as MiniGameId, true);
      } else {
        const nextCfg: UnifiedGameConfig = {
          ...configRef.current,
          gameId: station.gameId as UnifiedGameConfig['gameId'],
          mode: 'ai',
        };
        setConfig(nextCfg);
        configRef.current = nextCfg;
        startNewGame(nextCfg);
      }
    },
    [handleStartMiniGame, startNewGame]
  );

  const handleMiniGameFinish = useCallback(
    (payload: MiniGameFinishPayload) => {
      if (
        payload.outcome === 'win' ||
        payload.gameId === 'game2048' ||
        payload.gameId === 'towerstack' ||
        payload.gameId === 'towerdefense'
      ) {
        const updatedBest = saveMiniGameBestScore(
          payload.gameId,
          payload.scoreValue,
          Boolean(payload.lowerIsBetter)
        );
        setMiniBestScores(updatedBest);
      }

      if (!matchRewardedRef.current) {
        matchRewardedRef.current = true;
        const mode = activeMiniGame?.vsAI ? 'ai' : 'local';
        const { nextProfile, reward, matchRecord } = applyMatchOutcomeToProfile(
          profileRef.current,
          {
            gameId: payload.gameId,
            mode,
            outcome: payload.outcome,
            totalMoves: payload.totalMoves,
          }
        );
        setProfile(nextProfile);
        profileRef.current = nextProfile;
        setMatchReward(reward);
        setRecentMatches((prev) => [matchRecord, ...prev].slice(0, 12));
        void commitMatchRecord(nextProfile, matchRecord).then(() =>
          fetchTopLeaderboard().then(setLeaderboard)
        );
      }

      setGameOver({
        winner: payload.winner,
        reasonTitle: payload.reasonTitle,
        reasonDetail: payload.reasonDetail,
        totalMoves: payload.totalMoves,
        finalScore: payload.finalScore,
      });
      setPhase('GAME_OVER');
      phaseRef.current = 'GAME_OVER';
    },
    [activeMiniGame?.vsAI]
  );

  const handleStartBoss = useCallback(
    (boss: BossOpponentDef) => {
      setHubOpen(false);
      setActiveBoss(boss);
      activeBossRef.current = boss;
      const bossCfg: UnifiedGameConfig = {
        ...configRef.current,
        gameId: boss.gameId,
        mode: 'boss',
        difficulty: boss.difficulty,
        playerSide: 'w',
        timeControl: 'rapid10',
      };
      setConfig(bossCfg);
      configRef.current = bossCfg;
      startNewGame(bossCfg);
    },
    [startNewGame]
  );

  const handleCreateOnlineRoom = useCallback(async () => {
    setOnlineBusy(true);
    setOnlineError(null);
    try {
      await onlineClientRef.current.createRoom({
        gameId: configRef.current.gameId,
        timeControl: configRef.current.timeControl,
        name: playerName,
        preferredSide: configRef.current.playerSide,
        isPublic: true,
      });
    } catch (err) {
      setOnlineBusy(false);
      setOnlineError(err instanceof Error ? err.message : 'ไม่สามารถสร้างห้องได้');
    }
  }, [playerName]);

  const handleJoinOnlineRoom = useCallback(
    async (code: string) => {
      setOnlineBusy(true);
      setOnlineError(null);
      try {
        await onlineClientRef.current.joinRoom(code, playerName);
      } catch (err) {
        setOnlineBusy(false);
        setOnlineError(err instanceof Error ? err.message : 'ไม่สามารถเข้าร่วมห้องได้');
      }
    },
    [playerName]
  );

  const resumeSavedGame = useCallback(() => {
    const saved = loadSavedMatch();
    if (!saved) return;
    clearTimers();
    matchRewardedRef.current = false;
    setMatchReward(null);
    setActiveBoss(null);
    setActivePuzzle(null);

    const loaded = new BoardGameSession(saved.session.gameId, saved.session);
    sessionRef.current = loaded;
    setConfig(saved.config);
    configRef.current = saved.config;
    setHumanSide(saved.humanSide);
    humanSideRef.current = saved.humanSide;
    setMoves(saved.moves);
    setClocks(saved.clocks);
    setTurn(loaded.getTurn());
    setInCheck(loaded.isInCheck());
    setIsChainJump(Boolean(loaded.getChainSquare()));
    setPassNotice(null);
    setPendingPromo(null);
    setGameOver(null);

    sceneRef.current?.clearCapturedTray();
    sceneRef.current?.showHint(null, null);
    sceneRef.current?.setBoardTheme(saved.config.boardTheme);
    sceneRef.current?.setPieceSkin(profileRef.current.equippedPieceSkin);
    const last = saved.moves[saved.moves.length - 1];
    sceneRef.current?.syncBoardGrid(loaded.getBoardGrid(), {
      animateMove: false,
      lastMove: last
        ? { from: last.from, to: last.to, isPlacement: loaded.gameId === 'othello' }
        : undefined,
      checkSquare: loaded.getCheckSquare(),
      totalInitialPieces: loaded.getTotalInitialPieces(),
    });

    const preset: CameraPreset =
      saved.config.mode === 'ai' && saved.humanSide === 'b' ? 'black' : 'classic';
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
    setPhase('PLAYING');
    phaseRef.current = 'PLAYING';
    soundEngine.playSelect();

    const chainSq = loaded.getChainSquare();
    if (chainSq) {
      const nextJumps = loaded.getLegalTargets(chainSq);
      selectedSqRef.current = chainSq;
      legalTargetsRef.current = nextJumps;
      sceneRef.current?.setSelectionAndLegalMoves(chainSq, nextJumps);
    } else if (loaded.gameId === 'othello') {
      refreshOthelloLegalMarkers();
    } else {
      sceneRef.current?.setSelectionAndLegalMoves(null, []);
    }

    if (
      (saved.config.mode === 'ai' || saved.config.mode === 'boss') &&
      loaded.getTurn() !== saved.humanSide
    ) {
      scheduleAITurnIfNeeded();
    }
  }, [clearTimers, refreshOthelloLegalMarkers, scheduleAITurnIfNeeded]);

  const copyShareUrl = useCallback((includeBoardState: boolean) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    let url = base;

    if (includeBoardState && configRef.current.mode === 'online' && onlineSnapshotRef.current) {
      url = `${base}?room=${encodeURIComponent(onlineSnapshotRef.current.code)}`;
    } else if (includeBoardState) {
      const serialized = sessionRef.current.serialize();
      url =
        serialized.gameId === 'chess' && serialized.fen
          ? `${base}?fen=${encodeURIComponent(serialized.fen)}`
          : `${base}?state=${encodeURIComponent(encodeShareState(serialized))}`;
    }

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
  }, []);

  const handlePromotionSelect = (piece: Exclude<PieceSymbol, 'p'>) => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    if (configRef.current.mode === 'online') {
      onlineClientRef.current.sendMove({ from, to, promotion: piece });
      return;
    }
    const res = sessionRef.current.tryMove({ from, to, promotion: piece });
    if (res.ok) {
      applyExecutionResult(res);
      if (!res.gameOver) {
        scheduleAITurnIfNeeded();
      }
    }
  };

  const handleUndo = () => {
    if (config.mode === 'online' || config.mode === 'puzzle') return;
    if (phase !== 'PLAYING' || isAIThinking) return;
    const session = sessionRef.current;
    if (!session.canUndo()) return;

    clearTimers();
    sceneRef.current?.showHint(null, null);

    const undonePlies = session.undo(
      humanSide,
      config.mode === 'ai' || config.mode === 'boss'
    );
    if (undonePlies <= 0) return;

    setMoves((prev) => {
      const next = prev.slice(0, Math.max(0, prev.length - undonePlies));
      try {
        if (next.length === 0) {
          localStorage.removeItem(STORAGE_KEY);
          setSavedMatch(null);
        } else {
          const payload: SavedMatch = {
            session: session.serialize(),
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

      const prevLast = next[next.length - 1];
      sceneRef.current?.clearCapturedTray();
      sceneRef.current?.syncBoardGrid(session.getBoardGrid(), {
        animateMove: false,
        lastMove: prevLast
          ? { from: prevLast.from, to: prevLast.to, isPlacement: session.gameId === 'othello' }
          : undefined,
        checkSquare: session.getCheckSquare(),
        totalInitialPieces: session.getTotalInitialPieces(),
      });
      return next;
    });

    setTurn(session.getTurn());
    setInCheck(session.isInCheck());
    setIsChainJump(Boolean(session.getChainSquare()));
    setPassNotice(null);
    clearSelection();
    soundEngine.playSelect();
  };

  const handleHint = () => {
    if (config.mode === 'online') return;
    if (phase !== 'PLAYING' || isAIThinking) return;
    if (config.mode === 'puzzle' && activePuzzle) {
      const step = activePuzzle.solutionLine[puzzleStep];
      if (step) {
        sceneRef.current?.showHint(step.from, step.to);
        soundEngine.playSelect();
      }
      return;
    }
    const hint = sessionRef.current.getHintMove();
    if (!hint) return;
    sceneRef.current?.showHint(hint.from, hint.to);
    soundEngine.playSelect();
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      sceneRef.current?.showHint(null, null);
    }, 3500);
  };

  const handleResign = () => {
    if (phase !== 'PLAYING') return;
    if (config.mode === 'online') {
      onlineClientRef.current.resign();
      return;
    }
    clearTimers();
    clearSelection();
    const loser = config.mode === 'ai' || config.mode === 'boss' ? humanSide : turn;
    const winner: Color = loser === 'w' ? 'b' : 'w';
    soundEngine.playCheckmate(false);
    localStorage.removeItem(STORAGE_KEY);
    setSavedMatch(null);
    finalizeMatchProgression(winner, moves.length);
    setGameOver({
      winner,
      reasonTitle: 'ยอมแพ้ (Resignation)',
      reasonDetail: `${loser === 'w' ? 'ฝ่ายขาว' : 'ฝ่ายดำ'} ขอยอมแพ้ในกระดานนี้`,
      totalMoves: moves.length,
    });
    setPhase('GAME_OVER');
    phaseRef.current = 'GAME_OVER';
  };

  const handleBackToMenu = () => {
    clearTimers();
    if (configRef.current.mode === 'online') {
      onlineClientRef.current.leaveRoom();
      setOnlineSnapshot(null);
      onlineSnapshotRef.current = null;
      setOnlineBusy(false);
      setOnlineError(null);
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }

    const restoreMode =
      config.mode === 'boss' || config.mode === 'puzzle' ? 'ai' : config.mode;
    const freshCfg: UnifiedGameConfig = { ...config, mode: restoreMode };
    setConfig(freshCfg);
    configRef.current = freshCfg;
    setActiveMiniGame(null);
    setActiveBoss(null);
    setActivePuzzle(null);
    setPuzzleFeedback(null);
    setMatchReward(null);

    const fresh = new BoardGameSession(freshCfg.gameId);
    sessionRef.current = fresh;
    selectedSqRef.current = null;
    legalTargetsRef.current = [];
    sceneRef.current?.clearCapturedTray();
    sceneRef.current?.showHint(null, null);
    sceneRef.current?.setSelectionAndLegalMoves(null, []);
    sceneRef.current?.syncBoardGrid(fresh.getBoardGrid(), {
      totalInitialPieces: fresh.getTotalInitialPieces(),
    });
    setCameraPreset('orbit');
    sceneRef.current?.setCameraPreset('orbit');
    setGameOver(null);
    setPendingPromo(null);
    setIsChainJump(false);
    setPassNotice(null);
    setIsAIThinking(false);
    setPhase('TITLE');
    phaseRef.current = 'TITLE';
  };

  const handleChangeConfig = (next: UnifiedGameConfig) => {
    const gameChanged = next.gameId !== config.gameId;
    setConfig(next);
    configRef.current = next;
    setOnlineError(null);

    if (next.boardTheme !== config.boardTheme) {
      sceneRef.current?.setBoardTheme(next.boardTheme);
    }

    if (gameChanged && phaseRef.current === 'TITLE') {
      const preview = new BoardGameSession(next.gameId);
      sessionRef.current = preview;
      sceneRef.current?.clearCapturedTray();
      sceneRef.current?.setSelectionAndLegalMoves(null, []);
      sceneRef.current?.syncBoardGrid(preview.getBoardGrid(), {
        totalInitialPieces: preview.getTotalInitialPieces(),
      });
    }
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  };

  const handleToggleBoardLock = () => {
    const next = !boardLocked;
    setBoardLocked(next);
    sceneRef.current?.setBoardLocked(next);
    soundEngine.playSelect();
  };

  const handleBoardTheme = (theme: BoardTheme) => {
    setConfig((prev) => ({ ...prev, boardTheme: theme }));
    sceneRef.current?.setBoardTheme(theme);
    if (profileRef.current.unlockedSkins.includes(`board:${theme}`)) {
      const updated: PlayerProfile = {
        ...profileRef.current,
        equippedBoardTheme: theme,
        updatedAtMs: Date.now(),
      };
      setProfile(updated);
      profileRef.current = updated;
      void persistCloudProfile(updated);
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  // Hub & Auth Actions
  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      console.warn('Google sign-in cancelled or failed:', err);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
      const guest = createDefaultProfile();
      saveLocalProfile(guest);
      setProfile(guest);
      profileRef.current = guest;
      setRecentMatches(loadLocalMatches());
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOpenHub = (tab: HubTabId) => {
    setHubTab(tab);
    setHubOpen(true);
    if (tab === 'profile') {
      void fetchTopLeaderboard().then(setLeaderboard);
      if (isSignedIn) {
        void fetchUserMatches(profileRef.current.uid).then(setRecentMatches);
      }
    }
  };

  const handleClaimQuest = (questId: string) => {
    const updated = claimQuestReward(profileRef.current, questId);
    if (!updated) return;
    soundEngine.playCastle();
    setProfile(updated);
    profileRef.current = updated;
    void persistCloudProfile(updated);
  };

  const handleBuyOrEquipSkin = (skinKey: string) => {
    const updated = buyAndEquipSkin(profileRef.current, skinKey);
    if (!updated) return;
    soundEngine.playSelect();
    setProfile(updated);
    profileRef.current = updated;
    setConfig((prev) => ({ ...prev, boardTheme: updated.equippedBoardTheme }));
    sceneRef.current?.setBoardTheme(updated.equippedBoardTheme);
    sceneRef.current?.setPieceSkin(updated.equippedPieceSkin);
    void persistCloudProfile(updated);
  };

  const handleUnlockSeasonPass = (coinCost: number) => {
    const updated = activateRoyalSeasonPass(profileRef.current, coinCost);
    if (!updated) return;
    soundEngine.playCheckmate(true);
    setProfile(updated);
    profileRef.current = updated;
    void persistCloudProfile(updated);
  };

  const handleClaimBonusCoinsDemo = (coins: number) => {
    const updated: PlayerProfile = {
      ...profileRef.current,
      coins: profileRef.current.coins + coins,
      updatedAtMs: Date.now(),
    };
    soundEngine.playSelect();
    setProfile(updated);
    profileRef.current = updated;
    void persistCloudProfile(updated);
  };

  const handleUpdateDisplayName = (raw: string) => {
    const cleaned = sanitizeDisplayName(raw);
    const updated: PlayerProfile = {
      ...profileRef.current,
      displayName: cleaned,
      updatedAtMs: Date.now(),
    };
    setPlayerName(cleaned);
    setProfile(updated);
    profileRef.current = updated;
    void persistCloudProfile(updated);
  };

  const handleEquipTitle = (title: string) => {
    const updated: PlayerProfile = {
      ...profileRef.current,
      equippedTitle: title.slice(0, 40),
      updatedAtMs: Date.now(),
    };
    setProfile(updated);
    profileRef.current = updated;
    void persistCloudProfile(updated);
  };

  const readyQuestsCount = useMemo(() => {
    return DAILY_QUESTS.filter((q) => {
      if (profile.claimedQuests.includes(q.id)) return false;
      return getQuestProgressValue(profile, q.id) >= q.target;
    }).length;
  }, [profile]);

  const scoreSummary = useMemo(
    () => sessionRef.current.getScoreSummary(moves),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moves, config.gameId, onlineSnapshot]
  );

  const savedGameName = savedMatch
    ? GAME_CATALOG[savedMatch.config.gameId]?.nameTh
    : undefined;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0d11]">
      {/* Isolated WebGL Canvas Container for Core 10 Board Games */}
      <div
        ref={canvasMountRef}
        className={
          songWatOpen || (activeMiniGame && phase !== 'TITLE')
            ? 'fixed inset-0 z-0 invisible pointer-events-none'
            : 'fixed inset-0 z-0'
        }
      />

      {songWatOpen && (
        <SongWatHub3D
          muted={muted}
          onToggleMute={handleToggleMute}
          onSelectStation={handleSelectSongWatStation}
          onBackToMenu={() => setSongWatOpen(false)}
        />
      )}

      {activeMiniGame && phase !== 'TITLE' &&
        (activeMiniGame.id === 'towerdefense' ? (
          <TowerDefense3D
            key={activeMiniGame.runId}
            bestScore={miniBestScores[activeMiniGame.id]}
            muted={muted}
            onToggleMute={handleToggleMute}
            onFinish={handleMiniGameFinish}
            onBackToMenu={handleBackToMenu}
          />
        ) : (
          <MiniGameCanvas3D
            key={activeMiniGame.runId}
            gameId={activeMiniGame.id}
            vsAI={activeMiniGame.vsAI}
            bestScore={miniBestScores[activeMiniGame.id]}
            muted={muted}
            onToggleMute={handleToggleMute}
            onFinish={handleMiniGameFinish}
            onBackToMenu={handleBackToMenu}
          />
        ))}

      {webglLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d11]/95 p-6 text-center">
          <div className="max-w-md rounded-2xl bg-[#141821] border border-white/15 p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-[#f6f1e6]">การแสดงผล 3 มิติถูกระงับชั่วคราว</h2>
              <p className="text-xs text-[#b5aea0] mt-2">
                หน่วยความจำกราฟิกเต็มชั่วคราว กดรีเฟรชด้านล่างเพื่อกลับเข้าเกมทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#d4af53] hover:bg-[#e2c064] px-5 py-2.5 text-xs font-bold text-[#111318] transition-colors cursor-pointer"
            >
              รีเฟรชเพื่อกู้คืนเกม
            </button>
          </div>
        </div>
      )}

      <OfflineBanner />

      {phase === 'TITLE' && !songWatOpen && (
        <TitleOverlay
          config={config}
          profile={profile}
          isSignedIn={isSignedIn}
          authBusy={authBusy}
          readyQuestsCount={readyQuestsCount}
          hasSavedMatch={Boolean(savedMatch)}
          savedGameName={savedGameName}
          savedMovesCount={savedMatch?.moves.length ?? 0}
          playerName={playerName}
          onlineBusy={onlineBusy}
          onlineError={onlineError}
          onChangePlayerName={setPlayerName}
          onChangeConfig={handleChangeConfig}
          onStartGame={() => startNewGame()}
          onResumeGame={resumeSavedGame}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          onCopyAppLink={() => copyShareUrl(false)}
          onOpenHub={handleOpenHub}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOut}
          miniBestScores={miniBestScores}
          onStartMiniGame={handleStartMiniGame}
          onOpenSongWat={() => {
            soundEngine.playSelect();
            setSongWatOpen(true);
          }}
        />
      )}

      {phase !== 'TITLE' && !activeMiniGame && (
        <GameHUD
          gameId={config.gameId}
          turn={turn}
          inCheck={inCheck}
          isChainJump={isChainJump}
          passNotice={passNotice}
          isAIThinking={isAIThinking}
          mode={config.mode}
          humanSide={humanSide}
          clocks={clocks}
          isTimed={isTimed && config.mode !== 'puzzle'}
          capturedByWhite={scoreSummary.capturedByWhite}
          capturedByBlack={scoreSummary.capturedByBlack}
          materialDiff={scoreSummary.materialDiff}
          pieceCounts={scoreSummary.counts}
          moves={moves}
          canUndo={moves.length > 0 && phase === 'PLAYING' && config.mode !== 'puzzle'}
          cameraPreset={cameraPreset}
          boardTheme={config.boardTheme}
          unlockedSkins={profile.unlockedSkins}
          activeBoss={activeBoss}
          activePuzzle={activePuzzle}
          puzzleStep={puzzleStep}
          puzzleFeedback={puzzleFeedback}
          muted={muted}
          dockCollapsed={dockCollapsed}
          onlineSnapshot={onlineSnapshot}
          onlineStatus={onlineStatus}
          onToggleDock={() => setDockCollapsed((p) => !p)}
          onCameraPreset={handleCameraPreset}
          onBoardTheme={handleBoardTheme}
          onUndo={handleUndo}
          onHint={handleHint}
          onToggleMute={handleToggleMute}
          onResign={handleResign}
          onBackToMenu={handleBackToMenu}
          onCopyBoardLink={() => copyShareUrl(true)}
          boardLocked={boardLocked}
          onToggleBoardLock={handleToggleBoardLock}
        />
      )}

      {pendingPromo && (
        <PromotionModal
          pending={pendingPromo}
          allowKing={config.gameId === 'antichess'}
          onSelect={handlePromotionSelect}
        />
      )}

      {phase === 'GAME_OVER' && gameOver && (
        <GameOverModal
          result={gameOver}
          gameId={activeMiniGame ? activeMiniGame.id : config.gameId}
          playerSide={humanSide}
          moves={moves}
          rewardSummary={matchReward}
          isOnline={!activeMiniGame && config.mode === 'online'}
          yourRole={onlineSnapshot?.yourRole}
          rematchVotes={onlineSnapshot?.rematchVotes}
          onPlayAgain={() =>
            activeMiniGame
              ? handleStartMiniGame(activeMiniGame.id, activeMiniGame.vsAI)
              : startNewGame()
          }
          onRequestRematch={() => onlineClientRef.current.requestRematch()}
          onBackToMenu={handleBackToMenu}
        />
      )}

      <PlatformPanels
        open={hubOpen}
        activeTab={hubTab}
        profile={profile}
        isSignedIn={isSignedIn}
        leaderboard={leaderboard}
        recentMatches={recentMatches}
        solvedPuzzleIds={solvedPuzzleIds}
        onClose={() => setHubOpen(false)}
        onChangeTab={handleOpenHub}
        onClaimQuest={handleClaimQuest}
        onBuyOrEquipSkin={handleBuyOrEquipSkin}
        onUnlockSeasonPass={handleUnlockSeasonPass}
        onClaimBonusCoinsDemo={handleClaimBonusCoinsDemo}
        onStartPuzzle={handleStartPuzzle}
        onStartBoss={handleStartBoss}
        onUpdateDisplayName={handleUpdateDisplayName}
        onEquipTitle={handleEquipTitle}
        miniBestScores={miniBestScores}
        onStartMiniGame={handleStartMiniGame}
      />
    </div>
  );
}
