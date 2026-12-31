import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Flag,
  Home,
  Layers,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import { MINI_GAME_CATALOG, type MiniGameId } from '../types/miniGame.ts';

export interface MiniGameFinishPayload {
  gameId: MiniGameId;
  outcome: 'win' | 'loss' | 'draw';
  winner: 'w' | 'b' | 'draw';
  totalMoves: number;
  scoreValue: number;
  lowerIsBetter?: boolean;
  reasonTitle: string;
  reasonDetail: string;
  finalScore?: { w: number; b: number };
}

interface MiniGameCanvas3DProps {
  gameId: MiniGameId;
  vsAI: boolean;
  bestScore?: number;
  muted: boolean;
  onToggleMute: () => void;
  onFinish: (payload: MiniGameFinishPayload) => void;
  onBackToMenu: () => void;
}

interface ActiveAnim {
  update: (dt: number) => boolean; // returns true when finished
}

function makeRoundedBoxGeo(w: number, h: number, d: number, r = 0.06): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = w / 2 - r;
  const hd = d / 2 - r;
  shape.moveTo(-hw, -d / 2);
  shape.lineTo(hw, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -hd);
  shape.lineTo(w / 2, hd);
  shape.quadraticCurveTo(w / 2, d / 2, hw, d / 2);
  shape.lineTo(-hw, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, hd);
  shape.lineTo(-w / 2, -hd);
  shape.quadraticCurveTo(-w / 2, -d / 2, -hw, -d / 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: Math.min(0.03, r * 0.45),
    bevelSize: Math.min(0.03, r * 0.45),
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function makeLabelTexture(
  text: string,
  bgHex: string,
  fgHex: string,
  borderHex = '#d4af53',
  fontSize = 112
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);

  if (text) {
    ctx.fillStyle = fgHex;
    ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGomokuBoardTexture(size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, '#c89b5d');
  grad.addColorStop(0.5, '#b88749');
  grad.addColorStop(1, '#a6763c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle wood grain lines
  ctx.strokeStyle = 'rgba(65, 36, 12, 0.1)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 64; i++) {
    const y = i * 16 + ((i * 7) % 9);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(340, y + 6, 680, y - 6, 1024, y);
    ctx.stroke();
  }

  const pad = 68;
  const span = 1024 - pad * 2;
  const step = span / (size - 1);

  ctx.strokeStyle = '#2a1b0d';
  ctx.lineWidth = 3;
  for (let i = 0; i < size; i++) {
    const pos = pad + i * step;
    ctx.beginPath();
    ctx.moveTo(pad, pos);
    ctx.lineTo(1024 - pad, pos);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pos, pad);
    ctx.lineTo(pos, 1024 - pad);
    ctx.stroke();
  }

  // Star points (hoshi)
  const stars = [2, 5, 8];
  ctx.fillStyle = '#2a1b0d';
  for (const r of stars) {
    for (const c of stars) {
      if ((r === 5 && c === 5) || (r !== 5 && c !== 5)) {
        ctx.beginPath();
        ctx.arc(pad + c * step, pad + r * step, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const TILE_2048_STYLE: Record<number, { bg: string; fg: string; font: number }> = {
  2: { bg: '#efe5d8', fg: '#3b332b', font: 118 },
  4: { bg: '#e8d7bd', fg: '#3b332b', font: 118 },
  8: { bg: '#f2a463', fg: '#ffffff', font: 118 },
  16: { bg: '#eb7d44', fg: '#ffffff', font: 108 },
  32: { bg: '#e35642', fg: '#ffffff', font: 108 },
  64: { bg: '#d63229', fg: '#ffffff', font: 108 },
  128: { bg: '#e8c456', fg: '#1a150b', font: 92 },
  256: { bg: '#e6b83a', fg: '#1a150b', font: 92 },
  512: { bg: '#e2a822', fg: '#1a150b', font: 92 },
  1024: { bg: '#7c3aed', fg: '#ffffff', font: 76 },
  2048: { bg: '#d4af53', fg: '#111318', font: 76 },
  4096: { bg: '#10b981', fg: '#ffffff', font: 76 },
};

const MEMORY_SYMBOLS = [
  { glyph: '♛', bg: '#2b1e3d', fg: '#f5d27a' },
  { glyph: '♞', bg: '#1b2d45', fg: '#7dd3fc' },
  { glyph: '♜', bg: '#3b1e26', fg: '#fda4af' },
  { glyph: '♦', bg: '#17372d', fg: '#6ee7b7' },
  { glyph: '★', bg: '#3c2b12', fg: '#fde047' },
  { glyph: '⚔', bg: '#2f2438', fg: '#e9d5ff' },
  { glyph: '🛡', bg: '#1c2b36', fg: '#93c5fd' },
  { glyph: '☀', bg: '#3d2217', fg: '#fdba74' },
];

const MINE_NUMBER_COLORS: Record<number, string> = {
  1: '#60a5fa',
  2: '#34d399',
  3: '#f87171',
  4: '#a78bfa',
  5: '#fbbf24',
  6: '#2dd4bf',
  7: '#f472b6',
  8: '#e5e7eb',
};

export function MiniGameCanvas3D({
  gameId,
  vsAI,
  bestScore,
  muted,
  onToggleMute,
  onFinish,
  onBackToMenu,
}: MiniGameCanvas3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [restartNonce, setRestartNonce] = useState(0);
  const [turnLabel, setTurnLabel] = useState('ตาของคุณ');
  const [scoreLabel, setScoreLabel] = useState('คะแนน: 0');
  const [subHint, setSubHint] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [flagMode, setFlagMode] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [finished, setFinished] = useState(false);
  const [perfectFlash, setPerfectFlash] = useState<string | null>(null);
  const [boardLocked, setBoardLocked] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);

  const controlsRef = useRef<OrbitControls | null>(null);
  const boardLockedRef = useRef(boardLocked);
  boardLockedRef.current = boardLocked;
  const flagModeRef = useRef(flagMode);
  flagModeRef.current = flagMode;
  const finishedRef = useRef(finished);
  finishedRef.current = finished;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  // Imperative actions wired by active 3D scene
  const slide2048Ref = useRef<(dir: 'up' | 'down' | 'left' | 'right') => void>(() => {});
  const dropTowerRef = useRef<() => void>(() => {});

  const triggerRestart = useCallback(() => {
    setFinished(false);
    finishedRef.current = false;
    setAiThinking(false);
    setElapsedSec(0);
    setFlagMode(false);
    setPerfectFlash(null);
    setRestartNonce((n) => n + 1);
  }, []);

  // Timer for live HUD
  useEffect(() => {
    if (finished) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [finished, restartNonce]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    setFinished(false);
    finishedRef.current = false;
    setAiThinking(false);
    setElapsedSec(0);
    setPerfectFlash(null);

    // Software WebGL capability probe
    let isSoftwareGl = false;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const str = dbg
          ? `${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)} ${gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)}`
          : String(gl.getParameter(gl.RENDERER));
        isSoftwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(str);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      // ignore
    }

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);
    scene.fog = new THREE.FogExp2(0x0b0e14, 0.022);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;

    const camera = new THREE.PerspectiveCamera(
      44,
      (mount.clientWidth || 1) / (mount.clientHeight || 1),
      0.1,
      140
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 5;
    controls.maxDistance = 26;
    controls.enableRotate = !boardLockedRef.current && gameId !== 'game2048';
    controls.enableZoom = !boardLockedRef.current;
    controlsRef.current = controls;

    // 3-Point Royal Lighting
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x161b26, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff2d6, 2.0);
    keyLight.position.set(7, 13, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.75);
    rimLight.position.set(-8, 6, -7);
    scene.add(rimLight);

    // Subtle tabletop / floor plane
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x10141c,
      roughness: 0.85,
      metalness: 0.12,
    });
    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(24, 48), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.35;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const disposables: Array<{ dispose: () => void }> = [floorMat, floorMesh.geometry];
    const anims: ActiveAnim[] = [];
    const timers: number[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const clickTargets: THREE.Object3D[] = [];
    let onRayClick: (hit: THREE.Intersection, button: number) => void = () => {};
    let onRayHover: (hit: THREE.Intersection | null) => void = () => {};
    let onSwipe2048: ((dir: 'up' | 'down' | 'left' | 'right') => void) | null = null;
    let towerTargetCamY = 3.2;
    let isTowerGame = false;

    const completeGame = (payload: MiniGameFinishPayload) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setFinished(true);
      if (payload.outcome === 'win') {
        soundEngine.playCheckmate(true);
      } else if (payload.outcome === 'loss') {
        soundEngine.playCheckmate(false);
      } else {
        soundEngine.playCastle();
      }
      const tid = window.setTimeout(() => {
        onFinishRef.current(payload);
      }, 650);
      timers.push(tid);
    };

    // =========================================================================
    // 1. CONNECT 4 (7 cols x 6 rows vertical 3D rack + gravity drop)
    // =========================================================================
    if (gameId === 'connect4') {
      const COLS = 7;
      const ROWS = 6;
      const SPACING = 1.08;
      camera.position.set(0, 4.6, 11.4);
      controls.target.set(0, 3.0, 0);
      controls.update();

      setTurnLabel('ฝ่ายทอง (ตาคุณ)');
      setScoreLabel('เรียง 4 ชนะ');
      setSubHint('คลิกที่คอลัมน์เพื่อหยอดเหรียญ 3 มิติ');

      const woodMat = track(
        new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 0.42, metalness: 0.12 })
      );
      const brassMat = track(
        new THREE.MeshStandardMaterial({ color: 0xd4af53, roughness: 0.25, metalness: 0.85 })
      );
      const p1Mat = track(
        new THREE.MeshStandardMaterial({ color: 0xebbc4e, roughness: 0.22, metalness: 0.58 })
      );
      const p2Mat = track(
        new THREE.MeshStandardMaterial({ color: 0xd9383a, roughness: 0.26, metalness: 0.32 })
      );
      const winGlowMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xfbbf24,
          emissiveIntensity: 0.85,
          roughness: 0.15,
          metalness: 0.7,
        })
      );

      // Base pedestal
      const baseMesh = new THREE.Mesh(track(makeRoundedBoxGeo(8.8, 0.42, 2.2, 0.1)), woodMat);
      baseMesh.position.y = -0.1;
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      stageGroup.add(baseMesh);

      // Left & right pillars + top rail
      const pillarGeo = track(makeRoundedBoxGeo(0.38, 6.9, 0.72, 0.06));
      for (const sx of [-4.05, 4.05]) {
        const p = new THREE.Mesh(pillarGeo, woodMat);
        p.position.set(sx, 3.55, 0);
        p.castShadow = true;
        stageGroup.add(p);

        const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 16, 16)), brassMat);
        cap.position.set(sx, 7.12, 0);
        stageGroup.add(cap);
      }

      // Vertical rack back slats & column guides
      const slotPlateMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x161b26,
          roughness: 0.55,
          metalness: 0.35,
          transparent: true,
          opacity: 0.65,
        })
      );
      const backPlate = new THREE.Mesh(track(new THREE.BoxGeometry(7.7, 6.45, 0.08)), slotPlateMat);
      backPlate.position.set(0, 3.45, -0.26);
      stageGroup.add(backPlate);

      const dividerGeo = track(new THREE.BoxGeometry(0.08, 6.45, 0.58));
      for (let c = 0; c <= COLS; c++) {
        const x = (c - COLS / 2) * SPACING;
        const div = new THREE.Mesh(dividerGeo, brassMat);
        div.position.set(x, 3.45, 0);
        stageGroup.add(div);
      }

      // Clickable invisible column hitboxes + hover indicator disc
      const colHitGeo = track(new THREE.BoxGeometry(SPACING * 0.94, 7.2, 1.1));
      const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
      for (let c = 0; c < COLS; c++) {
        const hitbox = new THREE.Mesh(colHitGeo, hitMat);
        hitbox.position.set((c - 3) * SPACING, 3.6, 0);
        hitbox.userData = { col: c };
        stageGroup.add(hitbox);
        clickTargets.push(hitbox);
      }

      const discGeo = track(new THREE.CylinderGeometry(0.43, 0.43, 0.34, 28));
      discGeo.rotateX(Math.PI / 2);

      const previewMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.65,
          roughness: 0.25,
        })
      );
      const previewDisc = new THREE.Mesh(discGeo, previewMat);
      previewDisc.position.set(0, 7.45, 0);
      previewDisc.visible = false;
      stageGroup.add(previewDisc);

      // Game logic
      const grid: number[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
      const discMeshes: (THREE.Mesh | null)[][] = Array.from({ length: ROWS }, () =>
        Array(COLS).fill(null)
      );
      let currentPlayer: 1 | 2 = 1;
      let moveCount = 0;
      let busyAnim = false;

      const checkConnect4Win = (b: number[][], player: number): Array<[number, number]> | null => {
        const dirs = [
          [0, 1],
          [1, 0],
          [1, 1],
          [1, -1],
        ];
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (b[r][c] !== player) continue;
            for (const [dr, dc] of dirs) {
              const cells: Array<[number, number]> = [[r, c]];
              for (let k = 1; k < 4; k++) {
                const nr = r + dr * k;
                const nc = c + dc * k;
                if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && b[nr][nc] === player) {
                  cells.push([nr, nc]);
                } else break;
              }
              if (cells.length === 4) return cells;
            }
          }
        }
        return null;
      };

      const findDropRow = (b: number[][], col: number) => {
        for (let r = 0; r < ROWS; r++) {
          if (b[r][col] === 0) return r;
        }
        return -1;
      };

      const pickConnect4AICol = (): number => {
        const validCols = [];
        for (let c = 0; c < COLS; c++) {
          if (findDropRow(grid, c) !== -1) validCols.push(c);
        }
        // 1. Immediate AI win
        for (const c of validCols) {
          const r = findDropRow(grid, c);
          grid[r][c] = 2;
          const win = checkConnect4Win(grid, 2);
          grid[r][c] = 0;
          if (win) return c;
        }
        // 2. Block player immediate win
        for (const c of validCols) {
          const r = findDropRow(grid, c);
          grid[r][c] = 1;
          const win = checkConnect4Win(grid, 1);
          grid[r][c] = 0;
          if (win) return c;
        }
        // 3. Score heuristic avoiding blunder above
        const order = [3, 2, 4, 1, 5, 0, 6];
        let bestCol = validCols[0];
        let bestScore = -9999;
        for (const c of order) {
          const r = findDropRow(grid, c);
          if (r === -1) continue;
          let sc = 10 - Math.abs(3 - c) * 2;
          if (r + 1 < ROWS) {
            grid[r][c] = 2;
            grid[r + 1][c] = 1;
            if (checkConnect4Win(grid, 1)) sc -= 500;
            grid[r + 1][c] = 0;
            grid[r][c] = 0;
          }
          if (sc > bestScore) {
            bestScore = sc;
            bestCol = c;
          }
        }
        return bestCol;
      };

      const dropInColumn = (col: number) => {
        if (finishedRef.current || busyAnim) return;
        const row = findDropRow(grid, col);
        if (row === -1) {
          soundEngine.playIllegal();
          return;
        }

        const player = currentPlayer;
        grid[row][col] = player;
        moveCount += 1;
        setScoreLabel(`ตาที่ ${moveCount}`);

        const mesh = new THREE.Mesh(discGeo, player === 1 ? p1Mat : p2Mat);
        const targetX = (col - 3) * SPACING;
        const targetY = 0.65 + row * 1.02;
        mesh.position.set(targetX, 7.6, 0);
        mesh.castShadow = true;
        stageGroup.add(mesh);
        discMeshes[row][col] = mesh;

        busyAnim = true;
        previewDisc.visible = false;
        let velY = 0;
        anims.push({
          update: (dt) => {
            velY -= 38 * dt;
            mesh.position.y += velY * dt;
            if (mesh.position.y <= targetY) {
              mesh.position.y = targetY;
              soundEngine.playMove();
              busyAnim = false;

              const winLine = checkConnect4Win(grid, player);
              if (winLine) {
                for (const [wr, wc] of winLine) {
                  const m = discMeshes[wr][wc];
                  if (m) m.material = winGlowMat;
                }
                const winnerSide = player === 1 ? 'w' : 'b';
                completeGame({
                  gameId: 'connect4',
                  outcome: !vsAI || player === 1 ? 'win' : 'loss',
                  winner: winnerSide,
                  totalMoves: moveCount,
                  scoreValue: moveCount,
                  lowerIsBetter: true,
                  reasonTitle: player === 1 ? 'ฝ่ายทองเรียง 4 สำเร็จ!' : 'ฝ่ายแดงเรียง 4 สำเร็จ!',
                  reasonDetail: `จบเกมใน ${moveCount} ตา`,
                });
                return true;
              }

              if (moveCount >= ROWS * COLS) {
                completeGame({
                  gameId: 'connect4',
                  outcome: 'draw',
                  winner: 'draw',
                  totalMoves: moveCount,
                  scoreValue: moveCount,
                  reasonTitle: 'กระดานเต็ม — เสมอกัน!',
                  reasonDetail: 'วางหมากครบ 42 ช่องโดยไม่มีฝ่ายใดเรียง 4',
                });
                return true;
              }

              currentPlayer = player === 1 ? 2 : 1;
              if (vsAI && currentPlayer === 2) {
                setTurnLabel('AI กำลังคิด...');
                setAiThinking(true);
                const t = window.setTimeout(() => {
                  setAiThinking(false);
                  dropInColumn(pickConnect4AICol());
                }, 420);
                timers.push(t);
              } else {
                setTurnLabel(currentPlayer === 1 ? 'ฝ่ายทอง (ตาคุณ)' : 'ฝ่ายแดง (ผู้เล่น 2)');
              }
              return true;
            }
            return false;
          },
        });
      };

      onRayHover = (hit) => {
        if (!hit || busyAnim || finishedRef.current || (vsAI && currentPlayer === 2)) {
          previewDisc.visible = false;
          return;
        }
        const col = hit.object.userData.col as number | undefined;
        if (col === undefined || findDropRow(grid, col) === -1) {
          previewDisc.visible = false;
          return;
        }
        previewDisc.visible = true;
        previewDisc.position.x = (col - 3) * SPACING;
        previewMat.color.setHex(currentPlayer === 1 ? 0xfbbf24 : 0xef4444);
      };

      onRayClick = (hit) => {
        if (vsAI && currentPlayer === 2) return;
        const col = hit.object.userData.col as number | undefined;
        if (col !== undefined) dropInColumn(col);
      };
    }

    // =========================================================================
    // 2. GOMOKU 3D (11x11 wooden board + biconvex stones)
    // =========================================================================
    else if (gameId === 'gomoku') {
      const N = 11;
      const BOARD_SIZE = 9.4;
      const PAD_RATIO = 68 / 1024;
      const STEP = (BOARD_SIZE * (1 - PAD_RATIO * 2)) / (N - 1);

      camera.position.set(0, 9.6, 8.2);
      controls.target.set(0, 0, 0);
      controls.update();

      setTurnLabel('หมากดำ (ตาคุณ)');
      setScoreLabel('เรียง 5 ชนะ');
      setSubHint('คลิกจุดตัดบนกระดานไม้ 11×11 เพื่อวางหมาก');

      const boardTex = track(makeGomokuBoardTexture(N));
      const boardTopMat = track(
        new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.42, metalness: 0.05 })
      );
      const trimMat = track(
        new THREE.MeshStandardMaterial({ color: 0x3b2513, roughness: 0.48, metalness: 0.14 })
      );
      const blackStoneMat = track(
        new THREE.MeshStandardMaterial({ color: 0x161922, roughness: 0.22, metalness: 0.25 })
      );
      const whiteStoneMat = track(
        new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.24, metalness: 0.08 })
      );
      const winStoneMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xf5d27a,
          emissive: 0xd4af53,
          emissiveIntensity: 0.6,
          roughness: 0.2,
          metalness: 0.65,
        })
      );

      const frame = new THREE.Mesh(track(makeRoundedBoxGeo(9.9, 0.48, 9.9, 0.12)), trimMat);
      frame.position.y = -0.14;
      frame.receiveShadow = true;
      frame.castShadow = true;
      stageGroup.add(frame);

      const boardTop = new THREE.Mesh(track(new THREE.BoxGeometry(BOARD_SIZE, 0.12, BOARD_SIZE)), boardTopMat);
      boardTop.position.y = 0.09;
      boardTop.receiveShadow = true;
      stageGroup.add(boardTop);

      // Biconvex Go stone via LatheGeometry
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI - Math.PI / 2;
        const r = Math.cos(a) * 0.34;
        const y = Math.sin(a) * 0.14 + 0.14;
        pts.push(new THREE.Vector2(Math.max(0, r), y));
      }
      const stoneGeo = track(new THREE.LatheGeometry(pts, 28));

      const hoverRing = new THREE.Mesh(
        track(new THREE.RingGeometry(0.22, 0.34, 24)),
        track(
          new THREE.MeshBasicMaterial({
            color: 0xd4af53,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
          })
        )
      );
      hoverRing.rotation.x = -Math.PI / 2;
      hoverRing.position.y = 0.165;
      hoverRing.visible = false;
      stageGroup.add(hoverRing);

      const hitGeo = track(new THREE.BoxGeometry(STEP * 0.92, 0.2, STEP * 0.92));
      const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const hit = new THREE.Mesh(hitGeo, hitMat);
          hit.position.set((c - (N - 1) / 2) * STEP, 0.18, (r - (N - 1) / 2) * STEP);
          hit.userData = { r, c };
          stageGroup.add(hit);
          clickTargets.push(hit);
        }
      }

      const grid: number[][] = Array.from({ length: N }, () => Array(N).fill(0));
      const stoneMeshes: (THREE.Mesh | null)[][] = Array.from({ length: N }, () =>
        Array(N).fill(null)
      );
      let currentPlayer: 1 | 2 = 1;
      let moveCount = 0;

      const checkGomokuWin = (r: number, c: number, p: number): Array<[number, number]> | null => {
        const dirs = [
          [0, 1],
          [1, 0],
          [1, 1],
          [1, -1],
        ];
        for (const [dr, dc] of dirs) {
          const line: Array<[number, number]> = [[r, c]];
          for (const sign of [1, -1]) {
            let k = 1;
            while (true) {
              const nr = r + dr * k * sign;
              const nc = c + dc * k * sign;
              if (nr >= 0 && nr < N && nc >= 0 && nc < N && grid[nr][nc] === p) {
                line.push([nr, nc]);
                k++;
              } else break;
            }
          }
          if (line.length >= 5) return line;
        }
        return null;
      };

      const scoreGomokuCell = (r: number, c: number, p: number): number => {
        const dirs = [
          [0, 1],
          [1, 0],
          [1, 1],
          [1, -1],
        ];
        let total = 0;
        for (const [dr, dc] of dirs) {
          let count = 1;
          let openEnds = 0;
          for (const sign of [1, -1]) {
            let k = 1;
            while (true) {
              const nr = r + dr * k * sign;
              const nc = c + dc * k * sign;
              if (nr < 0 || nr >= N || nc < 0 || nc >= N) break;
              if (grid[nr][nc] === p) {
                count++;
                k++;
              } else {
                if (grid[nr][nc] === 0) openEnds++;
                break;
              }
            }
          }
          if (count >= 5) total += 100000;
          else if (count === 4 && openEnds === 2) total += 12000;
          else if (count === 4 && openEnds === 1) total += 2500;
          else if (count === 3 && openEnds === 2) total += 1800;
          else if (count === 3 && openEnds === 1) total += 220;
          else if (count === 2 && openEnds === 2) total += 140;
          else total += count * 12;
        }
        return total;
      };

      const pickGomokuAI = (): [number, number] => {
        if (moveCount === 0) return [5, 5];
        let bestScore = -1;
        let bestPos: [number, number] = [5, 5];
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) {
            if (grid[r][c] !== 0) continue;
            const attack = scoreGomokuCell(r, c, 2);
            const defend = scoreGomokuCell(r, c, 1) * 0.92;
            const centerBonus = 10 - (Math.abs(r - 5) + Math.abs(c - 5));
            const sc = Math.max(attack, defend) + attack * 0.15 + centerBonus;
            if (sc > bestScore) {
              bestScore = sc;
              bestPos = [r, c];
            }
          }
        }
        return bestPos;
      };

      const placeStone = (r: number, c: number) => {
        if (finishedRef.current || grid[r][c] !== 0) return;
        const p = currentPlayer;
        grid[r][c] = p;
        moveCount += 1;
        setScoreLabel(`ตาที่ ${moveCount}`);

        const stone = new THREE.Mesh(stoneGeo, p === 1 ? blackStoneMat : whiteStoneMat);
        const tx = (c - (N - 1) / 2) * STEP;
        const tz = (r - (N - 1) / 2) * STEP;
        stone.position.set(tx, 0.75, tz);
        stone.castShadow = true;
        stageGroup.add(stone);
        stoneMeshes[r][c] = stone;
        soundEngine.playMove();

        anims.push({
          update: (dt) => {
            stone.position.y = Math.max(0.15, stone.position.y - 5.5 * dt);
            return stone.position.y <= 0.15;
          },
        });

        const winLine = checkGomokuWin(r, c, p);
        if (winLine) {
          for (const [wr, wc] of winLine) {
            const sm = stoneMeshes[wr][wc];
            if (sm) sm.material = winStoneMat;
          }
          completeGame({
            gameId: 'gomoku',
            outcome: !vsAI || p === 1 ? 'win' : 'loss',
            winner: p === 1 ? 'w' : 'b',
            totalMoves: moveCount,
            scoreValue: moveCount,
            lowerIsBetter: true,
            reasonTitle: p === 1 ? 'หมากดำเรียง 5 สำเร็จ!' : 'หมากขาวเรียง 5 สำเร็จ!',
            reasonDetail: `ชนะการเรียง 5 ใน ${moveCount} ตา`,
          });
          return;
        }

        if (moveCount >= N * N) {
          completeGame({
            gameId: 'gomoku',
            outcome: 'draw',
            winner: 'draw',
            totalMoves: moveCount,
            scoreValue: moveCount,
            reasonTitle: 'กระดานเต็ม — เสมอกัน!',
            reasonDetail: 'ไม่มีจุดตัดว่างบนกระดานแล้ว',
          });
          return;
        }

        currentPlayer = p === 1 ? 2 : 1;
        if (vsAI && currentPlayer === 2) {
          setTurnLabel('AI กำลังคำนวณจุดตัด...');
          setAiThinking(true);
          const tid = window.setTimeout(() => {
            setAiThinking(false);
            const [ar, ac] = pickGomokuAI();
            placeStone(ar, ac);
          }, 380);
          timers.push(tid);
        } else {
          setTurnLabel(currentPlayer === 1 ? 'หมากดำ (ตาคุณ)' : 'หมากขาว (ผู้เล่น 2)');
        }
      };

      onRayHover = (hit) => {
        if (!hit || finishedRef.current || (vsAI && currentPlayer === 2)) {
          hoverRing.visible = false;
          return;
        }
        const { r, c } = hit.object.userData as { r?: number; c?: number };
        if (r === undefined || c === undefined || grid[r][c] !== 0) {
          hoverRing.visible = false;
          return;
        }
        hoverRing.visible = true;
        hoverRing.position.set((c - (N - 1) / 2) * STEP, 0.165, (r - (N - 1) / 2) * STEP);
      };

      onRayClick = (hit) => {
        if (vsAI && currentPlayer === 2) return;
        const { r, c } = hit.object.userData as { r?: number; c?: number };
        if (r !== undefined && c !== undefined) placeStone(r, c);
      };
    }

    // =========================================================================
    // 3. DOTS & BOXES 3D (4x4 boxes, 5x5 brass pillars, rising walls & crests)
    // =========================================================================
    else if (gameId === 'dotsboxes') {
      const BOXES = 4;
      const DOTS = 5;
      const SP = 1.85;
      camera.position.set(0, 8.8, 7.6);
      controls.target.set(0, 0, 0);
      controls.update();

      setTurnLabel('ฝ่ายทอง (ตาคุณ)');
      setScoreLabel('ทอง 0 — แดง 0');
      setSubHint('คลิกช่องระหว่างเสาทองเหลืองเพื่อสร้างกำแพง ปิด 4 ด้านได้เล่นต่อ');

      const slateMat = track(
        new THREE.MeshStandardMaterial({ color: 0x181e29, roughness: 0.7, metalness: 0.18 })
      );
      const brassMat = track(
        new THREE.MeshStandardMaterial({ color: 0xd4af53, roughness: 0.24, metalness: 0.85 })
      );
      const slotMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x2a3244,
          roughness: 0.55,
          metalness: 0.25,
          transparent: true,
          opacity: 0.75,
        })
      );
      const slotHoverMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.35,
          roughness: 0.3,
        })
      );
      const p1WallMat = track(
        new THREE.MeshStandardMaterial({ color: 0xf0be4b, roughness: 0.28, metalness: 0.5 })
      );
      const p2WallMat = track(
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.35 })
      );
      const p1FillMat = track(
        new THREE.MeshStandardMaterial({ color: 0x7a5c1c, roughness: 0.4, metalness: 0.35 })
      );
      const p2FillMat = track(
        new THREE.MeshStandardMaterial({ color: 0x6e1f24, roughness: 0.4, metalness: 0.3 })
      );

      const base = new THREE.Mesh(track(makeRoundedBoxGeo(9.2, 0.36, 9.2, 0.14)), slateMat);
      base.position.y = -0.1;
      base.receiveShadow = true;
      stageGroup.add(base);

      // 5x5 Brass Pillars
      const postGeo = track(new THREE.CylinderGeometry(0.14, 0.17, 0.55, 16));
      const postCapGeo = track(new THREE.SphereGeometry(0.16, 16, 16));
      for (let r = 0; r < DOTS; r++) {
        for (let c = 0; c < DOTS; c++) {
          const x = (c - BOXES / 2) * SP;
          const z = (r - BOXES / 2) * SP;
          const post = new THREE.Mesh(postGeo, brassMat);
          post.position.set(x, 0.3, z);
          post.castShadow = true;
          stageGroup.add(post);
          const cap = new THREE.Mesh(postCapGeo, brassMat);
          cap.position.set(x, 0.58, z);
          stageGroup.add(cap);
        }
      }

      const hWalls: number[][] = Array.from({ length: DOTS }, () => Array(BOXES).fill(0));
      const vWalls: number[][] = Array.from({ length: BOXES }, () => Array(DOTS).fill(0));
      const boxOwners: number[][] = Array.from({ length: BOXES }, () => Array(BOXES).fill(0));

      const edgeGeoH = track(new THREE.BoxGeometry(SP - 0.34, 0.16, 0.28));
      const edgeGeoV = track(new THREE.BoxGeometry(0.28, 0.16, SP - 0.34));
      const edgeMeshesH: THREE.Mesh[][] = Array.from({ length: DOTS }, () => []);
      const edgeMeshesV: THREE.Mesh[][] = Array.from({ length: BOXES }, () => []);

      for (let r = 0; r < DOTS; r++) {
        for (let c = 0; c < BOXES; c++) {
          const m = new THREE.Mesh(edgeGeoH, slotMat);
          m.position.set((c - BOXES / 2 + 0.5) * SP, 0.13, (r - BOXES / 2) * SP);
          m.userData = { kind: 'h', r, c };
          stageGroup.add(m);
          edgeMeshesH[r][c] = m;
          clickTargets.push(m);
        }
      }
      for (let r = 0; r < BOXES; r++) {
        for (let c = 0; c < DOTS; c++) {
          const m = new THREE.Mesh(edgeGeoV, slotMat);
          m.position.set((c - BOXES / 2) * SP, 0.13, (r - BOXES / 2 + 0.5) * SP);
          m.userData = { kind: 'v', r, c };
          stageGroup.add(m);
          edgeMeshesV[r][c] = m;
          clickTargets.push(m);
        }
      }

      let currentPlayer: 1 | 2 = 1;
      let scores = { 1: 0, 2: 0 };
      let moveCount = 0;
      let hoveredEdge: THREE.Mesh | null = null;

      const countWallsOfBox = (br: number, bc: number) => {
        let cnt = 0;
        if (hWalls[br][bc]) cnt++;
        if (hWalls[br + 1][bc]) cnt++;
        if (vWalls[br][bc]) cnt++;
        if (vWalls[br][bc + 1]) cnt++;
        return cnt;
      };

      const checkCompletedBoxes = (player: 1 | 2): number => {
        let gained = 0;
        for (let br = 0; br < BOXES; br++) {
          for (let bc = 0; bc < BOXES; bc++) {
            if (boxOwners[br][bc] === 0 && countWallsOfBox(br, bc) === 4) {
              boxOwners[br][bc] = player;
              scores[player] += 1;
              gained += 1;

              const plate = new THREE.Mesh(
                track(makeRoundedBoxGeo(SP - 0.36, 0.22, SP - 0.36, 0.06)),
                player === 1 ? p1FillMat : p2FillMat
              );
              plate.position.set((bc - BOXES / 2 + 0.5) * SP, 0.05, (br - BOXES / 2 + 0.5) * SP);
              plate.scale.set(0.2, 0.2, 0.2);
              stageGroup.add(plate);
              anims.push({
                update: (dt) => {
                  const s = Math.min(1, plate.scale.x + dt * 5.2);
                  plate.scale.set(s, s, s);
                  plate.position.y = Math.min(0.18, plate.position.y + dt * 1.1);
                  return s >= 1;
                },
              });
            }
          }
        }
        return gained;
      };

      const pickDotsAI = (): { kind: 'h' | 'v'; r: number; c: number } | null => {
        type EdgeMove = { kind: 'h' | 'v'; r: number; c: number; priority: number };
        const candidates: EdgeMove[] = [];

        const evalEdge = (kind: 'h' | 'v', r: number, c: number): number => {
          const adj: Array<[number, number]> = [];
          if (kind === 'h') {
            if (r > 0) adj.push([r - 1, c]);
            if (r < BOXES) adj.push([r, c]);
          } else {
            if (c > 0) adj.push([r, c - 1]);
            if (c < BOXES) adj.push([r, c]);
          }
          let completes = false;
          let givesThird = false;
          for (const [br, bc] of adj) {
            const w = countWallsOfBox(br, bc);
            if (w === 3) completes = true;
            if (w === 2) givesThird = true;
          }
          if (completes) return 100 + Math.random();
          if (!givesThird) return 50 + Math.random();
          return Math.random();
        };

        for (let r = 0; r < DOTS; r++) {
          for (let c = 0; c < BOXES; c++) {
            if (hWalls[r][c] === 0) candidates.push({ kind: 'h', r, c, priority: evalEdge('h', r, c) });
          }
        }
        for (let r = 0; r < BOXES; r++) {
          for (let c = 0; c < DOTS; c++) {
            if (vWalls[r][c] === 0) candidates.push({ kind: 'v', r, c, priority: evalEdge('v', r, c) });
          }
        }
        candidates.sort((a, b) => b.priority - a.priority);
        return candidates[0] ?? null;
      };

      const claimEdge = (kind: 'h' | 'v', r: number, c: number) => {
        if (finishedRef.current) return;
        if (kind === 'h' && hWalls[r][c] !== 0) return;
        if (kind === 'v' && vWalls[r][c] !== 0) return;

        const p = currentPlayer;
        const mesh = kind === 'h' ? edgeMeshesH[r][c] : edgeMeshesV[r][c];
        if (kind === 'h') hWalls[r][c] = p;
        else vWalls[r][c] = p;

        moveCount += 1;
        mesh.material = p === 1 ? p1WallMat : p2WallMat;
        mesh.castShadow = true;
        anims.push({
          update: (dt) => {
            mesh.scale.y = Math.min(2.7, mesh.scale.y + dt * 14);
            mesh.position.y = 0.08 + (mesh.scale.y * 0.16) / 2;
            return mesh.scale.y >= 2.7;
          },
        });

        const gained = checkCompletedBoxes(p);
        setScoreLabel(`ทอง ${scores[1]} — แดง ${scores[2]}`);
        if (gained > 0) soundEngine.playCapture();
        else soundEngine.playMove();

        const totalCaptured = scores[1] + scores[2];
        if (totalCaptured >= BOXES * BOXES) {
          const winner = scores[1] > scores[2] ? 'w' : scores[2] > scores[1] ? 'b' : 'draw';
          completeGame({
            gameId: 'dotsboxes',
            outcome: winner === 'draw' ? 'draw' : !vsAI || winner === 'w' ? 'win' : 'loss',
            winner,
            totalMoves: moveCount,
            scoreValue: scores[1],
            reasonTitle:
              winner === 'w'
                ? 'ฝ่ายทองยึดพื้นที่มากกว่า!'
                : winner === 'b'
                  ? 'ฝ่ายแดงยึดพื้นที่มากกว่า!'
                  : 'ยึดพื้นที่เสมอกัน!',
            reasonDetail: `ทอง ${scores[1]} ช่อง · แดง ${scores[2]} ช่อง`,
            finalScore: { w: scores[1], b: scores[2] },
          });
          return;
        }

        if (gained === 0) {
          currentPlayer = p === 1 ? 2 : 1;
        }

        if (vsAI && currentPlayer === 2) {
          setTurnLabel(gained > 0 ? 'AI ยึดกล่องได้ — เดินต่อ...' : 'AI กำลังเลือกเส้น...');
          setAiThinking(true);
          const tid = window.setTimeout(() => {
            setAiThinking(false);
            const mv = pickDotsAI();
            if (mv) claimEdge(mv.kind, mv.r, mv.c);
          }, 400);
          timers.push(tid);
        } else {
          setTurnLabel(
            currentPlayer === 1
              ? gained > 0
                ? 'ฝ่ายทองได้โบนัสเดินต่อ!'
                : 'ฝ่ายทอง (ตาคุณ)'
              : gained > 0
                ? 'ฝ่ายแดงได้โบนัสเดินต่อ!'
                : 'ฝ่ายแดง (ผู้เล่น 2)'
          );
        }
      };

      onRayHover = (hit) => {
        if (hoveredEdge) {
          const { kind, r, c } = hoveredEdge.userData as { kind: 'h' | 'v'; r: number; c: number };
          const taken = kind === 'h' ? hWalls[r][c] !== 0 : vWalls[r][c] !== 0;
          if (!taken) hoveredEdge.material = slotMat;
          hoveredEdge = null;
        }
        if (!hit || finishedRef.current || (vsAI && currentPlayer === 2)) return;
        const m = hit.object as THREE.Mesh;
        const { kind, r, c } = m.userData as { kind?: 'h' | 'v'; r?: number; c?: number };
        if (!kind || r === undefined || c === undefined) return;
        const taken = kind === 'h' ? hWalls[r][c] !== 0 : vWalls[r][c] !== 0;
        if (!taken) {
          m.material = slotHoverMat;
          hoveredEdge = m;
        }
      };

      onRayClick = (hit) => {
        if (vsAI && currentPlayer === 2) return;
        const { kind, r, c } = hit.object.userData as { kind?: 'h' | 'v'; r?: number; c?: number };
        if (kind && r !== undefined && c !== undefined) {
          claimEdge(kind, r, c);
        }
      };
    }

    // =========================================================================
    // 4. 2048 3D (4x4 sliding 3D cubes with procedural CanvasTexture values)
    // =========================================================================
    else if (gameId === 'game2048') {
      camera.position.set(0, 7.6, 5.8);
      controls.target.set(0, 0, 0);
      controls.enableRotate = false; // reserve pointer drag for swiping tiles cleanly!
      controls.update();

      setTurnLabel('ใช้ปุ่มลูกศร / WASD / ปัดหน้าจอ');
      setScoreLabel('คะแนน: 0');
      setSubHint('รวมลูกบาศก์เลขเดียวกันให้ถึง 2048');

      const trayMat = track(
        new THREE.MeshStandardMaterial({ color: 0x1a1f29, roughness: 0.55, metalness: 0.2 })
      );
      const wellMat = track(
        new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.72, metalness: 0.1 })
      );
      const tray = new THREE.Mesh(track(makeRoundedBoxGeo(6.4, 0.34, 6.4, 0.14)), trayMat);
      tray.position.y = -0.12;
      tray.receiveShadow = true;
      stageGroup.add(tray);

      const SP = 1.42;
      const wellGeo = track(makeRoundedBoxGeo(1.24, 0.06, 1.24, 0.08));
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const well = new THREE.Mesh(wellGeo, wellMat);
          well.position.set((c - 1.5) * SP, 0.07, (r - 1.5) * SP);
          stageGroup.add(well);
        }
      }

      const tileGeo = track(new THREE.BoxGeometry(1.18, 0.44, 1.18));
      const tileMatCache = new Map<number, THREE.MeshStandardMaterial[]>();
      const getTileMats = (val: number) => {
        if (tileMatCache.has(val)) return tileMatCache.get(val)!;
        const st = TILE_2048_STYLE[val] ?? { bg: '#d4af53', fg: '#111318', font: 72 };
        const topTex = track(makeLabelTexture(String(val), st.bg, st.fg, '#d4af53', st.font));
        const sideMat = track(
          new THREE.MeshStandardMaterial({ color: st.bg, roughness: 0.3, metalness: 0.2 })
        );
        const topMat = track(
          new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.25, metalness: 0.15 })
        );
        const mats = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat];
        tileMatCache.set(val, mats);
        return mats;
      };

      const board: number[][] = Array.from({ length: 4 }, () => Array(4).fill(0));
      const meshes: (THREE.Mesh | null)[][] = Array.from({ length: 4 }, () => Array(4).fill(null));
      let score = 0;
      let moveCount = 0;
      let reached2048 = false;

      const syncMeshes = (spawnPos?: [number, number]) => {
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const old = meshes[r][c];
            if (old) {
              stageGroup.remove(old);
              meshes[r][c] = null;
            }
            const val = board[r][c];
            if (val > 0) {
              const m = new THREE.Mesh(tileGeo, getTileMats(val));
              m.position.set((c - 1.5) * SP, 0.32, (r - 1.5) * SP);
              m.castShadow = true;
              if (spawnPos && spawnPos[0] === r && spawnPos[1] === c) {
                m.scale.set(0.25, 0.25, 0.25);
                anims.push({
                  update: (dt) => {
                    const s = Math.min(1, m.scale.x + dt * 7);
                    m.scale.set(s, s, s);
                    return s >= 1;
                  },
                });
              }
              stageGroup.add(m);
              meshes[r][c] = m;
            }
          }
        }
      };

      const spawnTile = (): [number, number] | undefined => {
        const empties: Array<[number, number]> = [];
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            if (board[r][c] === 0) empties.push([r, c]);
          }
        }
        if (empties.length === 0) return undefined;
        const [r, c] = empties[Math.floor(Math.random() * empties.length)];
        board[r][c] = Math.random() < 0.9 ? 2 : 4;
        return [r, c];
      };

      const hasMovesLeft = () => {
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            if (board[r][c] === 0) return true;
            if (r < 3 && board[r][c] === board[r + 1][c]) return true;
            if (c < 3 && board[r][c] === board[r][c + 1]) return true;
          }
        }
        return false;
      };

      const slideRowLeft = (row: number[]): { next: number[]; gained: number; merged: boolean } => {
        const filtered = row.filter((v) => v !== 0);
        const out: number[] = [];
        let gained = 0;
        let merged = false;
        for (let i = 0; i < filtered.length; i++) {
          if (i + 1 < filtered.length && filtered[i] === filtered[i + 1]) {
            const val = filtered[i] * 2;
            out.push(val);
            gained += val;
            merged = true;
            if (val >= 2048 && !reached2048) {
              reached2048 = true;
              setPerfectFlash('2048 UNLOCKED!');
            }
            i++;
          } else {
            out.push(filtered[i]);
          }
        }
        while (out.length < 4) out.push(0);
        return { next: out, gained, merged };
      };

      const performMove = (dir: 'up' | 'down' | 'left' | 'right') => {
        if (finishedRef.current) return;
        let changed = false;
        let gainedTotal = 0;
        let anyMerged = false;

        if (dir === 'left' || dir === 'right') {
          for (let r = 0; r < 4; r++) {
            const line = dir === 'left' ? [...board[r]] : [...board[r]].reverse();
            const { next, gained, merged } = slideRowLeft(line);
            const finalLine = dir === 'left' ? next : next.reverse();
            for (let c = 0; c < 4; c++) {
              if (board[r][c] !== finalLine[c]) changed = true;
              board[r][c] = finalLine[c];
            }
            gainedTotal += gained;
            if (merged) anyMerged = true;
          }
        } else {
          for (let c = 0; c < 4; c++) {
            const col = [board[0][c], board[1][c], board[2][c], board[3][c]];
            const line = dir === 'up' ? col : [...col].reverse();
            const { next, gained, merged } = slideRowLeft(line);
            const finalCol = dir === 'up' ? next : next.reverse();
            for (let r = 0; r < 4; r++) {
              if (board[r][c] !== finalCol[r]) changed = true;
              board[r][c] = finalCol[r];
            }
            gainedTotal += gained;
            if (merged) anyMerged = true;
          }
        }

        if (!changed) {
          soundEngine.playIllegal();
          return;
        }

        moveCount += 1;
        score += gainedTotal;
        setScoreLabel(`คะแนน: ${score.toLocaleString()}`);
        if (anyMerged) soundEngine.playCapture();
        else soundEngine.playMove();

        const spawned = spawnTile();
        syncMeshes(spawned);

        if (!hasMovesLeft()) {
          let maxVal = 0;
          board.forEach((row) => row.forEach((v) => (maxVal = Math.max(maxVal, v))));
          completeGame({
            gameId: 'game2048',
            outcome: maxVal >= 512 ? 'win' : 'draw',
            winner: maxVal >= 512 ? 'w' : 'draw',
            totalMoves: moveCount,
            scoreValue: score,
            reasonTitle: maxVal >= 2048 ? 'ยอดเยี่ยม! สร้าง 2048 สำเร็จ' : `จบกระดาน 2048 (สูงสุด ${maxVal})`,
            reasonDetail: `คะแนนรวม ${score.toLocaleString()} คะแนน จาก ${moveCount} ตา`,
          });
        }
      };

      spawnTile();
      spawnTile();
      syncMeshes();
      slide2048Ref.current = performMove;
      onSwipe2048 = performMove;
    }

    // =========================================================================
    // 5. MEMORY MATCH 3D (4x4 = 8 royal pairs with smooth 180° flip)
    // =========================================================================
    else if (gameId === 'memory') {
      camera.position.set(0, 7.8, 5.8);
      controls.target.set(0, 0, 0);
      controls.update();

      setTurnLabel('จับคู่สัญลักษณ์ราชวงศ์');
      setScoreLabel('คู่ที่พบ: 0/8 · เปิด 0 ครั้ง');
      setSubHint('คลิกเปิดแผ่นป้าย 3 มิติ เพื่อจับคู่สัญลักษณ์ทั้ง 8 คู่');

      const tray = new THREE.Mesh(
        track(makeRoundedBoxGeo(6.8, 0.32, 6.8, 0.14)),
        track(new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.65, metalness: 0.15 }))
      );
      tray.position.y = -0.14;
      tray.receiveShadow = true;
      stageGroup.add(tray);

      const backTex = track(makeLabelTexture('❖', '#1e2536', '#d4af53', '#d4af53', 100));
      const backMat = track(
        new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.35, metalness: 0.45 })
      );
      const edgeMat = track(
        new THREE.MeshStandardMaterial({ color: 0xb08b36, roughness: 0.28, metalness: 0.72 })
      );
      const matchedEdgeMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x34d399,
          emissive: 0x10b981,
          emissiveIntensity: 0.45,
          roughness: 0.25,
        })
      );

      const deck: number[] = [];
      for (let i = 0; i < 8; i++) deck.push(i, i);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }

      const cardGeo = track(new THREE.BoxGeometry(1.22, 0.16, 1.22));
      const SP = 1.48;
      interface CardState {
        mesh: THREE.Mesh;
        pairId: number;
        flipped: boolean;
        matched: boolean;
        targetRotX: number;
      }
      const cards: CardState[] = [];

      deck.forEach((pairId, idx) => {
        const r = Math.floor(idx / 4);
        const c = idx % 4;
        const sym = MEMORY_SYMBOLS[pairId];
        const faceTex = track(makeLabelTexture(sym.glyph, sym.bg, sym.fg, '#f5d27a', 120));
        const faceMat = track(
          new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.25, metalness: 0.2 })
        );
        // BoxGeometry face order: +x, -x, +y(top=back), -y(bottom=face), +z, -z
        const cardMesh = new THREE.Mesh(cardGeo, [
          edgeMat,
          edgeMat,
          backMat,
          faceMat,
          edgeMat,
          edgeMat,
        ]);
        cardMesh.position.set((c - 1.5) * SP, 0.12, (r - 1.5) * SP);
        cardMesh.castShadow = true;
        cardMesh.userData = { cardIndex: idx };
        stageGroup.add(cardMesh);
        clickTargets.push(cardMesh);
        cards.push({ mesh: cardMesh, pairId, flipped: false, matched: false, targetRotX: 0 });
      });

      let firstIdx: number | null = null;
      let locked = false;
      let flips = 0;
      let matchedPairs = 0;

      const animateFlip = (card: CardState, faceUp: boolean) => {
        card.flipped = faceUp;
        card.targetRotX = faceUp ? Math.PI : 0;
        anims.push({
          update: (dt) => {
            const diff = card.targetRotX - card.mesh.rotation.x;
            card.mesh.rotation.x += diff * Math.min(1, dt * 13);
            card.mesh.position.y = 0.12 + Math.sin(Math.min(Math.PI, Math.abs(card.mesh.rotation.x))) * 0.42;
            if (Math.abs(diff) < 0.02) {
              card.mesh.rotation.x = card.targetRotX;
              card.mesh.position.y = card.matched ? 0.16 : 0.12;
              return true;
            }
            return false;
          },
        });
      };

      onRayClick = (hit) => {
        if (locked || finishedRef.current) return;
        const idx = hit.object.userData.cardIndex as number | undefined;
        if (idx === undefined) return;
        const card = cards[idx];
        if (!card || card.flipped || card.matched) return;

        soundEngine.playFlip();
        animateFlip(card, true);

        if (firstIdx === null) {
          firstIdx = idx;
          return;
        }

        flips += 1;
        const prev = cards[firstIdx];
        if (prev.pairId === card.pairId) {
          prev.matched = true;
          card.matched = true;
          matchedPairs += 1;
          soundEngine.playCapture();
          const prevMats = prev.mesh.material as THREE.Material[];
          const curMats = card.mesh.material as THREE.Material[];
          [0, 1, 4, 5].forEach((mi) => {
            prevMats[mi] = matchedEdgeMat;
            curMats[mi] = matchedEdgeMat;
          });
          firstIdx = null;
          setScoreLabel(`คู่ที่พบ: ${matchedPairs}/8 · เปิด ${flips} ครั้ง`);

          if (matchedPairs === 8) {
            completeGame({
              gameId: 'memory',
              outcome: 'win',
              winner: 'w',
              totalMoves: flips,
              scoreValue: flips,
              lowerIsBetter: true,
              reasonTitle: 'จับคู่ราชวงศ์ครบทั้ง 8 คู่!',
              reasonDetail: `ใช้การเปิดทั้งหมด ${flips} ครั้ง`,
            });
          }
        } else {
          setScoreLabel(`คู่ที่พบ: ${matchedPairs}/8 · เปิด ${flips} ครั้ง`);
          locked = true;
          const prevIdx = firstIdx;
          firstIdx = null;
          const tid = window.setTimeout(() => {
            animateFlip(cards[prevIdx], false);
            animateFlip(card, false);
            locked = false;
          }, 680);
          timers.push(tid);
        }
      };
    }

    // =========================================================================
    // 6. MINESWEEPER 3D (8x8 slate grid, 10 mines, safe first click, 3D flags)
    // =========================================================================
    else if (gameId === 'minesweeper') {
      const N = 8;
      const MINES = 10;
      const SP = 1.04;
      camera.position.set(0, 8.8, 6.2);
      controls.target.set(0, 0, 0);
      controls.update();

      setTurnLabel('เหลือระเบิด 10 ลูก');
      setScoreLabel('เปิดแล้ว 0/54 ช่อง');
      setSubHint('คลิกซ้ายเปิดช่อง · คลิกขวา (หรือเปิดโหมดธง) เพื่อปักธงแดง');

      const bedMesh = new THREE.Mesh(
        track(makeRoundedBoxGeo(8.9, 0.34, 8.9, 0.14)),
        track(new THREE.MeshStandardMaterial({ color: 0x131722, roughness: 0.65, metalness: 0.2 }))
      );
      bedMesh.position.y = -0.14;
      bedMesh.receiveShadow = true;
      stageGroup.add(bedMesh);

      const coverMat = track(
        new THREE.MeshStandardMaterial({ color: 0x2a3346, roughness: 0.42, metalness: 0.22 })
      );
      const coverHoverMat = track(
        new THREE.MeshStandardMaterial({ color: 0x3b4863, roughness: 0.35, metalness: 0.28 })
      );
      const blankRevealedMat = track(
        new THREE.MeshStandardMaterial({ color: 0x141923, roughness: 0.72, metalness: 0.1 })
      );
      const mineMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0x991b1b,
          emissiveIntensity: 0.5,
          roughness: 0.25,
          metalness: 0.5,
        })
      );
      const poleMat = track(
        new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.3, metalness: 0.8 })
      );
      const pennantMat = track(
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4, metalness: 0.15 })
      );

      const numMats = new Map<number, THREE.MeshStandardMaterial>();
      for (let n = 1; n <= 8; n++) {
        const tex = track(
          makeLabelTexture(String(n), '#171d29', MINE_NUMBER_COLORS[n] || '#ffffff', '#2d3748', 130)
        );
        numMats.set(
          n,
          track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.1 }))
        );
      }

      const tileGeo = track(makeRoundedBoxGeo(0.92, 0.24, 0.92, 0.06));
      const poleGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 10));
      const pennantGeo = track(new THREE.BoxGeometry(0.26, 0.16, 0.04));
      const mineGeo = track(new THREE.SphereGeometry(0.28, 18, 16));

      interface Cell {
        r: number;
        c: number;
        mine: boolean;
        adj: number;
        revealed: boolean;
        flagged: boolean;
        mesh: THREE.Mesh;
        flagGroup: THREE.Group | null;
      }

      const cells: Cell[][] = [];
      for (let r = 0; r < N; r++) {
        const row: Cell[] = [];
        for (let c = 0; c < N; c++) {
          const m = new THREE.Mesh(tileGeo, coverMat);
          m.position.set((c - 3.5) * SP, 0.14, (r - 3.5) * SP);
          m.castShadow = true;
          m.receiveShadow = true;
          m.userData = { r, c };
          stageGroup.add(m);
          clickTargets.push(m);
          row.push({
            r,
            c,
            mine: false,
            adj: 0,
            revealed: false,
            flagged: false,
            mesh: m,
            flagGroup: null,
          });
        }
        cells.push(row);
      }

      let minesPlaced = false;
      let revealedSafe = 0;
      let flagsCount = 0;
      let clickCount = 0;
      let hoveredTile: THREE.Mesh | null = null;
      const startTimeMs = Date.now();

      const placeMinesSafe = (safeR: number, safeC: number) => {
        const pool: Array<[number, number]> = [];
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) {
            if (Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) continue;
            pool.push([r, c]);
          }
        }
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        for (let i = 0; i < MINES; i++) {
          const [mr, mc] = pool[i];
          cells[mr][mc].mine = true;
        }
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) {
            let cnt = 0;
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < N && nc >= 0 && nc < N && cells[nr][nc].mine) cnt++;
              }
            }
            cells[r][c].adj = cnt;
          }
        }
        minesPlaced = true;
      };

      const toggleFlag = (cell: Cell) => {
        if (cell.revealed || finishedRef.current) return;
        cell.flagged = !cell.flagged;
        if (cell.flagged) {
          const fg = new THREE.Group();
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.y = 0.34;
          const pen = new THREE.Mesh(pennantGeo, pennantMat);
          pen.position.set(0.12, 0.48, 0);
          fg.add(pole, pen);
          fg.position.copy(cell.mesh.position);
          stageGroup.add(fg);
          cell.flagGroup = fg;
          flagsCount += 1;
          soundEngine.playSelect();
        } else {
          if (cell.flagGroup) {
            stageGroup.remove(cell.flagGroup);
            cell.flagGroup = null;
          }
          flagsCount -= 1;
          soundEngine.playMove();
        }
        setTurnLabel(`เหลือระเบิด ${Math.max(0, MINES - flagsCount)} ลูก`);
      };

      const revealCell = (sr: number, sc: number) => {
        const stack: Array<[number, number]> = [[sr, sc]];
        while (stack.length > 0) {
          const [r, c] = stack.pop()!;
          const cell = cells[r][c];
          if (cell.revealed || cell.flagged) continue;

          cell.revealed = true;
          if (cell.mine) {
            // Explode all mines
            for (let mr = 0; mr < N; mr++) {
              for (let mc = 0; mc < N; mc++) {
                const mcCell = cells[mr][mc];
                if (mcCell.mine) {
                  mcCell.mesh.material = mineMat;
                  const orb = new THREE.Mesh(mineGeo, mineMat);
                  orb.position.set(mcCell.mesh.position.x, 0.34, mcCell.mesh.position.z);
                  stageGroup.add(orb);
                }
              }
            }
            soundEngine.playIllegal();
            const sec = Math.max(1, Math.round((Date.now() - startTimeMs) / 1000));
            completeGame({
              gameId: 'minesweeper',
              outcome: 'loss',
              winner: 'b',
              totalMoves: clickCount,
              scoreValue: sec,
              reasonTitle: 'เหยียบกับระเบิด!',
              reasonDetail: `เปิดได้ ${revealedSafe}/54 ช่องปลอดภัยในเวลา ${sec} วินาที`,
            });
            return;
          }

          revealedSafe += 1;
          cell.mesh.position.y = 0.06;
          cell.mesh.scale.y = 0.5;
          cell.mesh.material = cell.adj > 0 ? numMats.get(cell.adj)! : blankRevealedMat;

          if (cell.adj === 0) {
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < N && nc >= 0 && nc < N && !cells[nr][nc].revealed) {
                  stack.push([nr, nc]);
                }
              }
            }
          }
        }
        setScoreLabel(`เปิดแล้ว ${revealedSafe}/${N * N - MINES} ช่อง`);
      };

      onRayHover = (hit) => {
        if (hoveredTile) {
          const { r, c } = hoveredTile.userData as { r: number; c: number };
          if (!cells[r][c].revealed) cells[r][c].mesh.material = coverMat;
          hoveredTile = null;
        }
        if (!hit || finishedRef.current) return;
        const m = hit.object as THREE.Mesh;
        const { r, c } = m.userData as { r?: number; c?: number };
        if (r !== undefined && c !== undefined && !cells[r][c].revealed) {
          m.material = coverHoverMat;
          hoveredTile = m;
        }
      };

      onRayClick = (hit, button) => {
        if (finishedRef.current) return;
        const { r, c } = hit.object.userData as { r?: number; c?: number };
        if (r === undefined || c === undefined) return;
        const cell = cells[r][c];

        if (button === 2 || flagModeRef.current) {
          toggleFlag(cell);
          return;
        }
        if (cell.revealed || cell.flagged) return;
        clickCount += 1;
        if (!minesPlaced) placeMinesSafe(r, c);

        revealCell(r, c);
        if (!finishedRef.current) {
          soundEngine.playMove();
          if (revealedSafe >= N * N - MINES) {
            const sec = Math.max(1, Math.round((Date.now() - startTimeMs) / 1000));
            completeGame({
              gameId: 'minesweeper',
              outcome: 'win',
              winner: 'w',
              totalMoves: clickCount,
              scoreValue: sec,
              lowerIsBetter: true,
              reasonTitle: 'กู้ระเบิดทั้งหมดสำเร็จ!',
              reasonDetail: `เคลียร์สนาม 8×8 ครบใน ${sec} วินาที`,
            });
          }
        }
      };
    }

    // =========================================================================
    // 7. TOWER STACK 3D (Alternating X/Z sliding blocks + real 3D slicing)
    // =========================================================================
    else if (gameId === 'towerstack') {
      isTowerGame = true;
      camera.position.set(5.6, 5.2, 5.6);
      controls.target.set(0, 1.4, 0);
      controls.update();

      setTurnLabel('จังหวะแม่นยำ · Perfect ได้โบนัส');
      setScoreLabel('ชั้นที่ 0');
      setSubHint('คลิกหน้าจอ หรือกด Spacebar เพื่อปล่อยบล็อกให้ซ้อนตรงฐาน');

      const BLOCK_H = 0.48;
      let floor = 0;
      let prevX = 0;
      let prevZ = 0;
      let prevW = 3.0;
      let prevD = 3.0;

      const makeSlabMat = (idx: number) => {
        const hue = (38 + idx * 17) % 360;
        const col = new THREE.Color(`hsl(${hue}, 68%, 54%)`);
        return track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.28, metalness: 0.35 }));
      };

      // Pedestal
      const pedestal = new THREE.Mesh(
        track(new THREE.BoxGeometry(3.0, 1.6, 3.0)),
        track(new THREE.MeshStandardMaterial({ color: 0x252d3d, roughness: 0.45, metalness: 0.3 }))
      );
      pedestal.position.set(0, -0.55, 0);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      stageGroup.add(pedestal);

      interface MovingBlock {
        mesh: THREE.Mesh;
        axis: 'x' | 'z';
        dir: number;
        speed: number;
        w: number;
        d: number;
        y: number;
      }

      const spawnNextBlock = (): MovingBlock => {
        const axis: 'x' | 'z' = floor % 2 === 0 ? 'x' : 'z';
        const y = 0.25 + BLOCK_H / 2 + floor * BLOCK_H;
        const geo = track(new THREE.BoxGeometry(prevW, BLOCK_H, prevD));
        const m = new THREE.Mesh(geo, makeSlabMat(floor));
        const startOffset = -3.8;
        m.position.set(axis === 'x' ? startOffset : prevX, y, axis === 'z' ? startOffset : prevZ);
        m.castShadow = true;
        m.receiveShadow = true;
        stageGroup.add(m);
        towerTargetCamY = y + 2.4;
        return {
          mesh: m,
          axis,
          dir: 1,
          speed: Math.min(7.5, 3.3 + floor * 0.2),
          w: prevW,
          d: prevD,
          y,
        };
      };

      let activeBlock: MovingBlock | null = spawnNextBlock();

      // Animate moving active block
      anims.push({
        update: (dt) => {
          if (!activeBlock || finishedRef.current) return false;
          const pos = activeBlock.mesh.position;
          const delta = activeBlock.dir * activeBlock.speed * dt;
          if (activeBlock.axis === 'x') {
            pos.x += delta;
            if (pos.x > 3.9) {
              pos.x = 3.9;
              activeBlock.dir = -1;
            } else if (pos.x < -3.9) {
              pos.x = -3.9;
              activeBlock.dir = 1;
            }
          } else {
            pos.z += delta;
            if (pos.z > 3.9) {
              pos.z = 3.9;
              activeBlock.dir = -1;
            } else if (pos.z < -3.9) {
              pos.z = -3.9;
              activeBlock.dir = 1;
            }
          }
          return false;
        },
      });

      const spawnDebris = (x: number, y: number, z: number, w: number, d: number, mat: THREE.Material) => {
        if (w <= 0.02 || d <= 0.02) return;
        const deb = new THREE.Mesh(track(new THREE.BoxGeometry(w, BLOCK_H, d)), mat);
        deb.position.set(x, y, z);
        stageGroup.add(deb);
        let vy = -0.5;
        const rx = (Math.random() - 0.5) * 3;
        const rz = (Math.random() - 0.5) * 3;
        anims.push({
          update: (dt) => {
            vy -= 14 * dt;
            deb.position.y += vy * dt;
            deb.rotation.x += rx * dt;
            deb.rotation.z += rz * dt;
            if (deb.position.y < -6) {
              stageGroup.remove(deb);
              return true;
            }
            return false;
          },
        });
      };

      const dropTowerBlock = () => {
        if (!activeBlock || finishedRef.current) return;
        const blk = activeBlock;
        const ax = blk.axis;
        const curPos = ax === 'x' ? blk.mesh.position.x : blk.mesh.position.z;
        const prevPos = ax === 'x' ? prevX : prevZ;
        const size = ax === 'x' ? blk.w : blk.d;
        const delta = curPos - prevPos;
        const overlap = size - Math.abs(delta);

        if (overlap <= 0.04) {
          // Missed completely
          activeBlock = null;
          stageGroup.remove(blk.mesh);
          spawnDebris(blk.mesh.position.x, blk.y, blk.mesh.position.z, blk.w, blk.d, blk.mesh.material as THREE.Material);
          soundEngine.playIllegal();
          completeGame({
            gameId: 'towerstack',
            outcome: floor >= 8 ? 'win' : 'draw',
            winner: floor >= 8 ? 'w' : 'draw',
            totalMoves: floor,
            scoreValue: floor,
            reasonTitle: `สร้างหอคอยสูง ${floor} ชั้น!`,
            reasonDetail: floor >= 8 ? 'ความแม่นยำยอดเยี่ยม ผ่านเกณฑ์ผู้พิทักษ์หอคอย' : 'ลองกดจังหวะซ้อนใหม่อีกครั้งเพื่อทำลายสถิติ',
          });
          return;
        }

        const isPerfect = Math.abs(delta) < 0.09;
        const newSize = isPerfect ? size : overlap;
        const newCenter = isPerfect ? prevPos : prevPos + delta / 2;

        stageGroup.remove(blk.mesh);
        const keptW = ax === 'x' ? newSize : blk.w;
        const keptD = ax === 'z' ? newSize : blk.d;
        const keptX = ax === 'x' ? newCenter : prevX;
        const keptZ = ax === 'z' ? newCenter : prevZ;

        const placed = new THREE.Mesh(
          track(new THREE.BoxGeometry(keptW, BLOCK_H, keptD)),
          blk.mesh.material
        );
        placed.position.set(keptX, blk.y, keptZ);
        placed.castShadow = true;
        placed.receiveShadow = true;
        stageGroup.add(placed);

        if (!isPerfect) {
          const cutSize = Math.abs(delta);
          const cutCenter = newCenter + (delta > 0 ? newSize / 2 + cutSize / 2 : -(newSize / 2 + cutSize / 2));
          spawnDebris(
            ax === 'x' ? cutCenter : prevX,
            blk.y,
            ax === 'z' ? cutCenter : prevZ,
            ax === 'x' ? cutSize : blk.w,
            ax === 'z' ? cutSize : blk.d,
            blk.mesh.material as THREE.Material
          );
          soundEngine.playMove();
          setPerfectFlash(null);
        } else {
          soundEngine.playSelect();
          setPerfectFlash('PERFECT!');
          const tid = window.setTimeout(() => setPerfectFlash(null), 650);
          timers.push(tid);
        }

        floor += 1;
        prevX = keptX;
        prevZ = keptZ;
        prevW = keptW;
        prevD = keptD;
        setScoreLabel(`ชั้นที่ ${floor}`);
        activeBlock = spawnNextBlock();
      };

      dropTowerRef.current = dropTowerBlock;
      onRayClick = () => dropTowerBlock();
    }

    // =========================================================================
    // POINTER, KEYBOARD & RESIZE LISTENERS
    // =========================================================================
    const domEl = renderer.domElement;
    let downX = 0;
    let downY = 0;
    let downBtn = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = domEl.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      downBtn = e.button;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (clickTargets.length === 0) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      onRayHover(hits[0] ?? null);
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dx = e.clientX - downX;
      const dy = e.clientY - downY;
      if (onSwipe2048 && (Math.abs(dx) > 26 || Math.abs(dy) > 26)) {
        if (Math.abs(dx) > Math.abs(dy)) {
          onSwipe2048(dx > 0 ? 'right' : 'left');
        } else {
          onSwipe2048(dy > 0 ? 'down' : 'up');
        }
        return;
      }

      if (Math.hypot(dx, dy) > 8) return; // dragged camera

      if (isTowerGame) {
        dropTowerRef.current();
        return;
      }
      if (clickTargets.length === 0) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      if (hits[0]) {
        onRayClick(hits[0], downBtn);
      }
    };

    const handleContextMenu = (e: MouseEvent) => e.preventDefault();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (finishedRef.current) return;
      if (gameId === 'game2048') {
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          slide2048Ref.current('up');
        } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
          e.preventDefault();
          slide2048Ref.current('down');
        } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          slide2048Ref.current('left');
        } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          slide2048Ref.current('right');
        }
      } else if (gameId === 'towerstack' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        dropTowerRef.current();
      }
    };

    domEl.addEventListener('pointerdown', handlePointerDown);
    domEl.addEventListener('pointermove', handlePointerMove);
    domEl.addEventListener('pointerup', handlePointerUp);
    domEl.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    const resizeObserver = new ResizeObserver(() => {
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(mount);

    // Render loop with software-WebGL fence pacing
    let rafId = 0;
    let lastTime = performance.now();
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let fence: WebGLSync | null = null;
    let disposed = false;

    const animate = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);

      if (isSoftwareGl && fence && typeof gl.clientWaitSync === 'function') {
        const res = gl.clientWaitSync(fence, 0, 0);
        if (res === gl.TIMEOUT_EXPIRED) return;
        gl.deleteSync(fence);
        fence = null;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      for (let i = anims.length - 1; i >= 0; i--) {
        if (anims[i].update(dt)) {
          anims.splice(i, 1);
        }
      }

      if (isTowerGame) {
        const desiredTargetY = Math.max(1.2, towerTargetCamY - 2.1);
        controls.target.y += (desiredTargetY - controls.target.y) * Math.min(1, dt * 4);
        camera.position.y += (towerTargetCamY + 1.6 - camera.position.y) * Math.min(1, dt * 4);
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl && typeof gl.fenceSync === 'function') {
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      timers.forEach((id) => window.clearTimeout(id));
      if (fence && typeof gl.deleteSync === 'function') gl.deleteSync(fence);
      resizeObserver.disconnect();
      domEl.removeEventListener('pointerdown', handlePointerDown);
      domEl.removeEventListener('pointermove', handlePointerMove);
      domEl.removeEventListener('pointerup', handlePointerUp);
      domEl.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      controlsRef.current = null;
      controls.dispose();
      disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (domEl.parentElement === mount) {
        mount.removeChild(domEl);
      }
    };
  }, [gameId, vsAI, restartNonce]);

  useEffect(() => {
    const c = controlsRef.current;
    if (!c) return;
    c.enableRotate = !boardLocked && gameId !== 'game2048';
    c.enableZoom = !boardLocked;
  }, [boardLocked, gameId]);

  const meta = MINI_GAME_CATALOG[gameId];
  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-10">
      <div ref={mountRef} className="w-full h-full touch-none" />

      {/* Ultra-compact Top Status Strip (safe-area aware, never covers the playfield) */}
      <div
        className="fixed left-2.5 right-2.5 z-20 pointer-events-none flex items-center justify-between gap-2"
        style={{ top: 'max(0.45rem, env(safe-area-inset-top))' }}
      >
        <div className="pointer-events-auto flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#0e1116]/88 border border-[#d4af53]/25 shadow-lg max-w-full overflow-hidden">
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs font-bold text-[#f6f1e6] truncate">
              {meta.nameTh}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#b8b0a0] truncate">
              {aiThinking ? 'AI กำลังตัดสินใจ...' : turnLabel}
            </div>
          </div>
          <span className="h-5 w-px bg-white/12 shrink-0" />
          <span className="font-mono-num text-[11px] sm:text-xs font-bold text-[#f5d27a] whitespace-nowrap shrink-0">
            {scoreLabel}
          </span>
          {bestScore !== undefined && (
            <span className="hidden sm:inline font-mono-num text-[11px] text-[#34d399] whitespace-nowrap shrink-0">
              · สถิติ {bestScore}
            </span>
          )}
          <span className="font-mono-num text-[11px] text-[#cfc8ba] whitespace-nowrap shrink-0">
            · {mins}:{secs}
          </span>
        </div>
      </div>

      {/* Slim Right-Edge Quick Rail & Expandable Utility Strip */}
      <div
        className="fixed top-1/2 -translate-y-1/2 z-20 flex flex-col items-end gap-1.5 pointer-events-auto"
        style={{ right: 'max(0.3rem, env(safe-area-inset-right))' }}
      >
        {!sideOpen ? (
          <>
            <button
              type="button"
              onClick={() => setSideOpen(true)}
              title="เปิดเมนูเกม"
              className="flex flex-col items-center justify-center gap-0.5 w-10 py-2.5 rounded-xl bg-[#0e1116]/88 border border-[#d4af53]/40 text-[#f3efe6] hover:border-[#d4af53] shadow-xl cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-[#d4af53]" />
              <SlidersHorizontal className="w-4 h-4 text-[#f5d27a]" />
              <span className="text-[9px] font-semibold">เมนู</span>
            </button>
            <button
              type="button"
              onClick={() => setBoardLocked((prev) => !prev)}
              aria-pressed={boardLocked}
              title={boardLocked ? 'ปลดล็อคกระดาน' : 'ล็อคกระดานไม่ให้ขยับ'}
              className={`flex flex-col items-center justify-center gap-0.5 w-10 py-2 rounded-xl border shadow-lg cursor-pointer ${
                boardLocked
                  ? 'bg-[#3b2714]/95 border-[#f59e0b]/80 text-[#fcd34d]'
                  : 'bg-[#0e1116]/86 border-white/15 text-[#d7d1c5]'
              }`}
            >
              {boardLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span className="text-[9px] font-bold">{boardLocked ? 'ล็อคอยู่' : 'ล็อค'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
              className="flex items-center justify-center w-10 h-9 rounded-xl bg-[#0e1116]/86 border border-white/15 text-[#d7d1c5] shadow-lg cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#f87171]" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </>
        ) : (
          <div className="flex flex-col gap-1.5 p-2 rounded-2xl bg-[#0e1116]/95 border border-[#d4af53]/35 shadow-2xl w-36">
            <button
              type="button"
              onClick={() => setSideOpen(false)}
              className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#161b24] text-[11px] font-semibold text-[#d7d1c5] cursor-pointer"
            >
              <span>ซ่อนเมนู</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setBoardLocked((prev) => !prev)}
              aria-pressed={boardLocked}
              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                boardLocked
                  ? 'bg-[#3b2714] border-[#f59e0b]/70 text-[#fcd34d]'
                  : 'bg-[#1a202d] border-white/10 text-[#e6dfd3]'
              }`}
            >
              {boardLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{boardLocked ? 'ล็อคอยู่' : 'ล็อคกระดาน'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#1a202d] border border-white/10 text-xs font-medium text-[#e6dfd3] cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-[#f87171]" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{muted ? 'เปิดเสียง' : 'ปิดเสียง'}</span>
            </button>
            <button
              type="button"
              onClick={triggerRestart}
              className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#232b3b] border border-[#d4af53]/40 text-xs font-semibold text-[#f5d27a] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>เริ่มใหม่</span>
            </button>
            <button
              type="button"
              onClick={onBackToMenu}
              className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#161b24] border border-white/10 text-xs font-medium text-[#e6dfd3] cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-[#d4af53]" />
              <span>หน้าหลัก</span>
            </button>
          </div>
        )}
      </div>

      {/* Perfect Flash Banner */}
      {perfectFlash && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-20 pointer-events-none px-4 py-1.5 rounded-xl bg-[#d4af53] text-[#111318] font-display font-bold text-sm shadow-lg"
          style={{ top: 'calc(max(0.45rem, env(safe-area-inset-top)) + 3.4rem)' }}
        >
          {perfectFlash}
        </div>
      )}

      {/* Compact Game-Specific Action Controls (only shown when needed) */}
      {(gameId === 'minesweeper' || gameId === 'game2048' || gameId === 'towerstack') && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex flex-col items-center gap-1.5"
          style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          {gameId === 'minesweeper' && (
            <button
              type="button"
              onClick={() => setFlagMode((f) => !f)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-bold shadow-lg cursor-pointer transition-colors ${
                flagMode
                  ? 'bg-[#ef4444] border-[#fca5a5] text-white'
                  : 'bg-[#131823]/92 border-[#d4af53]/35 text-[#f6f1e6] hover:bg-[#1e2536]'
              }`}
            >
              <Flag className="w-4 h-4" />
              <span>{flagMode ? 'โหมดปักธง (เปิดอยู่)' : 'สลับเป็นโหมดปักธง'}</span>
            </button>
          )}

          {gameId === 'game2048' && (
            <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-[#0e1116]/90 border border-[#d4af53]/30 shadow-xl">
              <button
                type="button"
                onClick={() => slide2048Ref.current('left')}
                className="p-2.5 rounded-lg bg-[#1a202d] hover:bg-[#283247] text-[#f6f1e6] cursor-pointer"
                aria-label="เลื่อนซ้าย"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => slide2048Ref.current('up')}
                className="p-2.5 rounded-lg bg-[#1a202d] hover:bg-[#283247] text-[#f6f1e6] cursor-pointer"
                aria-label="เลื่อนขึ้น"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => slide2048Ref.current('down')}
                className="p-2.5 rounded-lg bg-[#1a202d] hover:bg-[#283247] text-[#f6f1e6] cursor-pointer"
                aria-label="เลื่อนลง"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => slide2048Ref.current('right')}
                className="p-2.5 rounded-lg bg-[#1a202d] hover:bg-[#283247] text-[#f6f1e6] cursor-pointer"
                aria-label="เลื่อนขวา"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {gameId === 'towerstack' && (
            <button
              type="button"
              onClick={() => dropTowerRef.current()}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] active:scale-[0.98] text-[#111318] font-bold text-sm shadow-xl cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>วางแท่นหิน (Space)</span>
            </button>
          )}
        </div>
      )}

      {subHint && (
        <div
          className="fixed left-3 z-10 pointer-events-none hidden sm:block px-2.5 py-1 rounded-lg bg-[#0e1116]/78 border border-white/8 text-[10px] text-[#a69f92] max-w-xs"
          style={{ bottom: 'max(0.6rem, env(safe-area-inset-bottom))' }}
        >
          {subHint}
        </div>
      )}
    </div>
  );
}
