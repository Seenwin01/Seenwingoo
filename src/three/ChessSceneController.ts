import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Chess, Color, Square } from 'chess.js';
import type { BoardTheme, CameraPreset, PieceSkinId } from '../types/chess';
import type {
  BoardGrid,
  UnifiedBoardSyncOptions,
  UnifiedLegalTarget,
  UnifiedPieceCode,
} from '../types/boardGame';
import {
  createBoardTextures,
  createContactShadowTexture,
  createCoordTexture,
  createGlowParticleTexture,
  shouldShowTopBadge,
} from './textures';
import { createPieceGeometryCache, type PieceMaterials } from './pieceGeometry';
import { createTopReliefCache, type TopReliefCache } from './topReliefGeometry';

const SQUARE_SIZE = 1.05;
const BOARD_SPAN = SQUARE_SIZE * 8;
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

// Pre-allocated scratch math objects (zero GC in tick)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();

export function squareToWorld(sq: Square, target = new THREE.Vector3()): THREE.Vector3 {
  const fileIdx = sq.charCodeAt(0) - 97; // a=0 .. h=7
  const rankIdx = Number(sq[1]) - 1; // 1=0 .. 8=7
  const x = (fileIdx - 3.5) * SQUARE_SIZE;
  const z = (3.5 - rankIdx) * SQUARE_SIZE;
  return target.set(x, 0, z);
}

interface ActivePieceEntry {
  key: string;
  square: Square;
  type: UnifiedPieceCode;
  color: Color;
  group: THREE.Group;
  anim: {
    active: boolean;
    from: THREE.Vector3;
    to: THREE.Vector3;
    elapsed: number;
    duration: number;
    arcHeight: number;
  };
  flipAnim?: {
    active: boolean;
    fromRotX: number;
    toRotX: number;
    elapsed: number;
    duration: number;
    delay: number;
  };
  targetScale: number;
}

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface ShockwaveRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
  duration: number;
  maxScale: number;
  active: boolean;
}

interface FlyingCapturedPiece {
  group: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  elapsed: number;
  duration: number;
  delay: number;
  arcHeight: number;
  spinAxis: THREE.Vector3;
  started: boolean;
}

interface PendingCaptureImpact {
  squareWorld: THREE.Vector3;
  timer: number;
  intensity: number;
  colorHex: number;
}

export interface ChessSceneCallbacks {
  onSquareClick: (square: Square) => void;
  onWebGLContextLost?: () => void;
  onWebGLContextRestored?: () => void;
}

export class ChessSceneController {
  private container: HTMLElement;
  private callbacks: ChessSceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;

  private frameId = 0;
  private disposed = false;
  private paused = false;
  private contextLost = false;
  private lastTime = performance.now();

  // Board & Materials
  private boardTextures: ReturnType<typeof createBoardTextures>;
  private pieceCache: ReturnType<typeof createPieceGeometryCache>;
  private pieceMaterials: PieceMaterials;
  private lightTileMat: THREE.MeshStandardMaterial;
  private darkTileMat: THREE.MeshStandardMaterial;
  private frameMat: THREE.MeshStandardMaterial;
  private brassMat: THREE.MeshStandardMaterial;

  // Interactive Meshes
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private pointerDownClient = { x: 0, y: 0 };
  private squareColliders: THREE.Mesh[] = [];
  private squareTiles = new Map<Square, THREE.Mesh>();
  private hoveredSquare: Square | null = null;

  // Highlight Overlays
  private hoverHighlight: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private selectedHighlight: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private lastMoveFromMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private lastMoveToMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private checkAuraMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private hintFromMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private hintToMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private legalMarkers: THREE.Mesh[] = [];
  private captureMarkers: THREE.Mesh[] = [];

  // Active Pieces & Captured Tray
  private piecesGroup = new THREE.Group();
  private pieceEntries = new Map<Square, ActivePieceEntry>();
  private capturedGroups: THREE.Group[] = [];
  private capturedCounts = { w: 0, b: 0 };
  private selectedSquare: Square | null = null;
  private checkSquare: Square | null = null;
  private hintActive = false;

  // Camera Transition
  private cameraTransition: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
  } = {
    active: false,
    targetPos: new THREE.Vector3(0, 7.2, 8.2),
    targetLook: new THREE.Vector3(0, 0, 0),
  };
  private orbitMode = false;
  private activePreset: CameraPreset | null = 'orbit';
  private boardLocked = false;
  private lastCamAzimuth = 0;
  private currentTopRelief = 0;
  private topReliefCache: TopReliefCache;

  // Particle, Shockwave & Impact FX
  private readonly MAX_PARTICLES = 240;
  private particles: Particle[] = [];
  private particleGeo: THREE.BufferGeometry;
  private particlePoints: THREE.Points;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private shockwaves: ShockwaveRing[] = [];
  private ambientMotes: THREE.Points;
  private checkmateTimer = 0;
  private captureFlashLight: THREE.PointLight;
  private captureBeamMesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private captureBeamAge = -1;
  private flyingCaptured: FlyingCapturedPiece[] = [];
  private pendingImpacts: PendingCaptureImpact[] = [];
  private cameraShake = 0;
  private shakeOffset = new THREE.Vector3();

  // Bound event listeners
  private onResizeBound: () => void;
  private resizeObserver: ResizeObserver | null = null;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onVisibilityChangeBound: () => void;
  private lastHoverRaycast = 0;

  private disposableMaterials: THREE.Material[] = [];
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableTextures: THREE.Texture[] = [];

  constructor(
    container: HTMLElement,
    callbacks: ChessSceneCallbacks,
    initialTheme: BoardTheme,
    initialPieceSkin: PieceSkinId = 'classic_staunton'
  ) {
    this.container = container;
    this.callbacks = callbacks;

    // 1. Detect software WebGL
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(this.renderer.domElement);

    // 3. Scene & Atmospheric Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d11);
    this.scene.fog = new THREE.FogExp2(0x0b0d11, 0.024);

    // 4. Studio Environment Reflections (kept gentle so the board never catches ceiling lamp glare)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    pmremGenerator.dispose();

    // 5. Camera & Controls
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    this.camera.position.set(0, 7.2, 8.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = Math.PI / 2.15;
    this.controls.minDistance = 5.2;
    this.controls.maxDistance = 32;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.target.set(0, 0, 0);

    // Cancel camera preset transitions if user manually grabs the view
    this.controls.addEventListener('start', () => {
      this.cameraTransition.active = false;
      this.activePreset = null;
    });

    // 6. Lighting Rig (3-Point Warm/Cool Contrast)
    this.setupLighting();

    // 7. Procedural Textures & Materials
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.boardTextures = createBoardTextures(maxAniso);
    Object.values(this.boardTextures).forEach((t) => this.disposableTextures.push(t));

    this.topReliefCache = createTopReliefCache();

    this.pieceCache = createPieceGeometryCache();
    this.pieceMaterials = {
      lightBody: new THREE.MeshPhysicalMaterial({
        color: 0xf6eedb,
        map: this.boardTextures.ivoryPieceTex,
        roughness: 0.28,
        metalness: 0.02,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
      }),
      darkBody: new THREE.MeshPhysicalMaterial({
        color: 0x352c28,
        map: this.boardTextures.ebonyPieceTex,
        roughness: 0.25,
        metalness: 0.05,
        clearcoat: 0.62,
        clearcoatRoughness: 0.14,
      }),
      goldAccent: new THREE.MeshStandardMaterial({
        color: 0xd6b15c,
        metalness: 0.88,
        roughness: 0.22,
      }),
      feltBase: new THREE.MeshStandardMaterial({
        color: 0x16422c,
        roughness: 0.94,
        metalness: 0.0,
      }),
    };

    this.lightTileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16,
    });
    this.darkTileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.16,
    });
    this.frameMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.boardTextures.mahoganyTex,
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.2,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: 0xc9a64c,
      metalness: 0.82,
      roughness: 0.36,
      envMapIntensity: 0.55,
    });

    this.disposableMaterials.push(
      this.pieceMaterials.lightBody,
      this.pieceMaterials.darkBody,
      this.pieceMaterials.goldAccent,
      this.pieceMaterials.feltBase,
      this.lightTileMat,
      this.darkTileMat,
      this.frameMat,
      this.brassMat
    );

    // 8. Build Table, Board, Overlays & Effects
    this.buildEnvironmentAndBoard(maxAniso);
    this.setBoardTheme(initialTheme);
    this.setPieceSkin(initialPieceSkin);
    this.scene.add(this.piecesGroup);

    const {
      hover,
      selected,
      lastFrom,
      lastTo,
      checkAura,
      hintFrom,
      hintTo,
    } = this.buildHighlightMeshes();
    this.hoverHighlight = hover;
    this.selectedHighlight = selected;
    this.lastMoveFromMesh = lastFrom;
    this.lastMoveToMesh = lastTo;
    this.checkAuraMesh = checkAura;
    this.hintFromMesh = hintFrom;
    this.hintToMesh = hintTo;

    // 9. Particle System & Shockwaves
    const glowTex = createGlowParticleTexture();
    this.disposableTextures.push(glowTex);

    this.particlePositions = new Float32Array(this.MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(this.MAX_PARTICLES * 3);
    for (let i = 0; i < this.MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0xffd27d),
      });
      this.particlePositions[i * 3 + 1] = -100;
    }
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    this.particleGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.disposableGeometries.push(this.particleGeo);

    const particleMat = new THREE.PointsMaterial({
      size: 0.30,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.disposableMaterials.push(particleMat);
    this.particlePoints = new THREE.Points(this.particleGeo, particleMat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    this.ambientMotes = this.buildAmbientMotes(glowTex);
    this.scene.add(this.ambientMotes);

    for (let i = 0; i < 8; i++) {
      const geo = new THREE.RingGeometry(0.18, 0.30, 36);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf4c55b,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.disposableGeometries.push(geo);
      this.disposableMaterials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({ mesh, age: 0, duration: 0.5, maxScale: 2.2, active: false });
    }

    // Impact Flash PointLight & Vertical Energy Pillar for captures
    this.captureFlashLight = new THREE.PointLight(0xffb84d, 0, 7.5, 2);
    this.captureFlashLight.position.set(0, 1.1, 0);
    this.scene.add(this.captureFlashLight);

    const beamGeo = new THREE.CylinderGeometry(0.36, 0.48, 2.2, 24, 1, true);
    beamGeo.translate(0, 1.1, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeometries.push(beamGeo);
    this.disposableMaterials.push(beamMat);
    this.captureBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.captureBeamMesh.visible = false;
    this.scene.add(this.captureBeamMesh);

    // 10. Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 11. Bind Events
    this.onResizeBound = this.handleResize.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.callbacks.onWebGLContextLost?.();
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.lastTime = performance.now();
      this.callbacks.onWebGLContextRestored?.();
      this.scheduleNextTick();
    };
    this.onVisibilityChangeBound = () => {
      if (!document.hidden && !this.paused && !this.contextLost && !this.disposed) {
        this.lastTime = performance.now();
        this.scheduleNextTick();
      }
    };

    window.addEventListener('resize', this.onResizeBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.onResizeBound);
      this.resizeObserver.observe(this.container);
    }
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDownBound);
    dom.addEventListener('pointermove', this.onPointerMoveBound);
    dom.addEventListener('pointerup', this.onPointerUpBound);
    dom.addEventListener('webglcontextlost', this.onContextLostBound);
    dom.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    // 12. Start Render Loop
    this.lastTime = performance.now();
    this.tick();
  }

  private setupLighting() {
    // Even, soft natural hemisphere daylight so all 64 squares read uniformly without a bright lamp cone
    const hemi = new THREE.HemisphereLight(0xdce6f5, 0x3b3228, 0.95);
    this.scene.add(hemi);

    // Gentle directional key light for crisp piece shadows without creating a board glare hotspot
    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.32);
    keyLight.position.set(8.5, 13.5, 8.5);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 32;
    const d = 6.8;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    // Balanced cool fill light from opposite side
    const fillLight = new THREE.DirectionalLight(0xc2d2ea, 0.62);
    fillLight.position.set(-7.5, 6.5, -5.0);
    this.scene.add(fillLight);

    // Soft wide directional rim light (replaces harsh SpotLight so there is no circular spotlight glow on the board)
    const rimLight = new THREE.DirectionalLight(0xffe7c2, 0.38);
    rimLight.position.set(-3.0, 9.0, -9.5);
    this.scene.add(rimLight);
  }

  private buildEnvironmentAndBoard(maxAniso: number) {
    // Ground tabletop plane (matte charcoal so no bright light ring appears around the board)
    const tableGeo = new THREE.CylinderGeometry(28, 28, 0.4, 64);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x101318,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.12,
    });
    this.disposableGeometries.push(tableGeo);
    this.disposableMaterials.push(tableMat);
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.y = -0.58;
    table.receiveShadow = true;
    this.scene.add(table);

    // Soft radial contact shadow under the chess board box
    const contactTex = createContactShadowTexture();
    this.disposableTextures.push(contactTex);
    const contactGeo = new THREE.PlaneGeometry(BOARD_SPAN + 3.4, BOARD_SPAN + 3.4);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.disposableGeometries.push(contactGeo);
    this.disposableMaterials.push(contactMat);
    const contactPlane = new THREE.Mesh(contactGeo, contactMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = -0.36;
    this.scene.add(contactPlane);

    // Mahogany outer board cabinet
    const cabinetW = BOARD_SPAN + 1.15;
    const cabinetGeo = new THREE.BoxGeometry(cabinetW, 0.34, cabinetW);
    this.disposableGeometries.push(cabinetGeo);
    const cabinet = new THREE.Mesh(cabinetGeo, this.frameMat);
    cabinet.position.y = -0.19;
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    this.scene.add(cabinet);

    // Brass inlaid bezel around playing surface
    const bezelOuter = BOARD_SPAN + 0.14;
    const bezelGeo = new THREE.BoxGeometry(bezelOuter, 0.04, bezelOuter);
    this.disposableGeometries.push(bezelGeo);
    const bezel = new THREE.Mesh(bezelGeo, this.brassMat);
    bezel.position.y = -0.025;
    bezel.receiveShadow = true;
    this.scene.add(bezel);

    // 64 individual slightly beveled tile meshes + invisible raycast colliders
    const tileGeo = new THREE.BoxGeometry(SQUARE_SIZE * 0.992, 0.06, SQUARE_SIZE * 0.992);
    const colliderGeo = new THREE.PlaneGeometry(SQUARE_SIZE, SQUARE_SIZE);
    const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
    this.disposableGeometries.push(tileGeo, colliderGeo);
    this.disposableMaterials.push(colliderMat);

    for (let rankIdx = 0; rankIdx < 8; rankIdx++) {
      for (let fileIdx = 0; fileIdx < 8; fileIdx++) {
        const sq = `${FILES[fileIdx]}${rankIdx + 1}` as Square;
        const isDark = (fileIdx + rankIdx) % 2 === 0;
        const tile = new THREE.Mesh(tileGeo, isDark ? this.darkTileMat : this.lightTileMat);
        squareToWorld(sq, _v3A);
        tile.position.set(_v3A.x, -0.03, _v3A.z);
        tile.receiveShadow = true;
        tile.userData.square = sq;
        this.scene.add(tile);
        this.squareTiles.set(sq, tile);

        const colPlane = new THREE.Mesh(colliderGeo, colliderMat);
        colPlane.rotation.x = -Math.PI / 2;
        colPlane.position.set(_v3A.x, 0.005, _v3A.z);
        colPlane.layers.set(1);
        colPlane.userData.square = sq;
        this.scene.add(colPlane);
        this.squareColliders.push(colPlane);
      }
    }

    // Gold coordinate plaques (A-H along front/back, 1-8 along left/right)
    const coordGeo = new THREE.PlaneGeometry(0.32, 0.32);
    this.disposableGeometries.push(coordGeo);
    const borderOffset = BOARD_SPAN / 2 + 0.31;

    for (let i = 0; i < 8; i++) {
      const fileTex = createCoordTexture(FILES[i].toUpperCase(), maxAniso);
      this.disposableTextures.push(fileTex);
      const fileMat = new THREE.MeshBasicMaterial({
        map: fileTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      this.disposableMaterials.push(fileMat);

      const x = (i - 3.5) * SQUARE_SIZE;
      const frontCoord = new THREE.Mesh(coordGeo, fileMat);
      frontCoord.rotation.x = -Math.PI / 2;
      frontCoord.position.set(x, -0.015, borderOffset);
      this.scene.add(frontCoord);

      const backCoord = new THREE.Mesh(coordGeo, fileMat);
      backCoord.rotation.x = -Math.PI / 2;
      backCoord.rotation.z = Math.PI;
      backCoord.position.set(x, -0.015, -borderOffset);
      this.scene.add(backCoord);

      const rankTex = createCoordTexture(String(i + 1), maxAniso);
      this.disposableTextures.push(rankTex);
      const rankMat = new THREE.MeshBasicMaterial({
        map: rankTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      this.disposableMaterials.push(rankMat);

      const z = (3.5 - i) * SQUARE_SIZE;
      const leftCoord = new THREE.Mesh(coordGeo, rankMat);
      leftCoord.rotation.x = -Math.PI / 2;
      leftCoord.position.set(-borderOffset, -0.015, z);
      this.scene.add(leftCoord);

      const rightCoord = new THREE.Mesh(coordGeo, rankMat);
      rightCoord.rotation.x = -Math.PI / 2;
      rightCoord.rotation.z = Math.PI;
      rightCoord.position.set(borderOffset, -0.015, z);
      this.scene.add(rightCoord);
    }
  }

  private buildHighlightMeshes() {
    const sqPlaneGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.94, SQUARE_SIZE * 0.94);
    const ringGeo = new THREE.RingGeometry(SQUARE_SIZE * 0.34, SQUARE_SIZE * 0.44, 36);
    const dotGeo = new THREE.CircleGeometry(SQUARE_SIZE * 0.16, 28);
    const captureRingGeo = new THREE.RingGeometry(SQUARE_SIZE * 0.34, SQUARE_SIZE * 0.46, 36);
    this.disposableGeometries.push(sqPlaneGeo, ringGeo, dotGeo, captureRingGeo);

    const mkPlane = (color: number, opacity: number) => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      this.disposableMaterials.push(mat);
      const m = new THREE.Mesh(sqPlaneGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.008;
      m.visible = false;
      this.scene.add(m);
      return m;
    };

    const mkRing = (color: number, opacity: number) => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      this.disposableMaterials.push(mat);
      const m = new THREE.Mesh(ringGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.014;
      m.visible = false;
      this.scene.add(m);
      return m;
    };

    const hover = mkPlane(0xf5d078, 0.22);
    const selected = mkRing(0xf7c948, 0.92);
    const lastFrom = mkPlane(0xd4a24c, 0.25);
    const lastTo = mkPlane(0xe3b85d, 0.34);
    const checkAura = mkRing(0xef4444, 0.95);
    const hintFrom = mkRing(0x38bdf8, 0.95);
    const hintTo = mkRing(0x22d3ee, 0.95);

    // Pre-allocate 32 legal-move dot markers & 16 capture rings
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const capMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.disposableMaterials.push(dotMat, capMat);

    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(dotGeo, dotMat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.015;
      m.visible = false;
      this.scene.add(m);
      this.legalMarkers.push(m);
    }
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(captureRingGeo, capMat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.015;
      m.visible = false;
      this.scene.add(m);
      this.captureMarkers.push(m);
    }

    return { hover, selected, lastFrom, lastTo, checkAura, hintFrom, hintTo };
  }

  private buildAmbientMotes(glowTex: THREE.Texture) {
    const count = 48;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 14;
      pos[i * 3 + 1] = 0.5 + Math.random() * 5.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.disposableGeometries.push(geo);

    const mat = new THREE.PointsMaterial({
      size: 0.14,
      map: glowTex,
      color: 0xf5deb3,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMaterials.push(mat);

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  public setBoardTheme(theme: BoardTheme) {
    if (theme === 'walnut') {
      this.lightTileMat.map = this.boardTextures.mapleTex;
      this.darkTileMat.map = this.boardTextures.walnutTex;
      this.lightTileMat.roughness = 0.9;
      this.darkTileMat.roughness = 0.88;
      this.lightTileMat.metalness = 0.0;
      this.darkTileMat.metalness = 0.0;
      this.lightTileMat.envMapIntensity = 0.15;
      this.darkTileMat.envMapIntensity = 0.15;
      this.frameMat.color.setHex(0xffffff);
      this.brassMat.color.setHex(0xc9a64c);
    } else if (theme === 'marble') {
      this.lightTileMat.map = this.boardTextures.whiteMarbleTex;
      this.darkTileMat.map = this.boardTextures.blackMarbleTex;
      this.lightTileMat.roughness = 0.82;
      this.darkTileMat.roughness = 0.8;
      this.lightTileMat.metalness = 0.0;
      this.darkTileMat.metalness = 0.0;
      this.lightTileMat.envMapIntensity = 0.18;
      this.darkTileMat.envMapIntensity = 0.18;
      this.frameMat.color.setHex(0x8c847c);
      this.brassMat.color.setHex(0xd1bc8a);
    } else if (theme === 'royal_gold') {
      this.lightTileMat.map = this.boardTextures.royalGoldLightTex;
      this.darkTileMat.map = this.boardTextures.royalGoldDarkTex;
      this.lightTileMat.roughness = 0.76;
      this.darkTileMat.roughness = 0.74;
      this.lightTileMat.metalness = 0.06;
      this.darkTileMat.metalness = 0.12;
      this.lightTileMat.envMapIntensity = 0.22;
      this.darkTileMat.envMapIntensity = 0.24;
      this.frameMat.color.setHex(0x7c5a24);
      this.brassMat.color.setHex(0xe5bf5e);
    } else if (theme === 'dark_kingdom') {
      this.lightTileMat.map = this.boardTextures.obsidianLightTex;
      this.darkTileMat.map = this.boardTextures.obsidianDarkTex;
      this.lightTileMat.roughness = 0.8;
      this.darkTileMat.roughness = 0.78;
      this.lightTileMat.metalness = 0.06;
      this.darkTileMat.metalness = 0.08;
      this.lightTileMat.envMapIntensity = 0.2;
      this.darkTileMat.envMapIntensity = 0.2;
      this.frameMat.color.setHex(0x2d313d);
      this.brassMat.color.setHex(0x9aa6ba);
    } else if (theme === 'frozen_empire') {
      this.lightTileMat.map = this.boardTextures.frozenLightTex;
      this.darkTileMat.map = this.boardTextures.frozenDarkTex;
      this.lightTileMat.roughness = 0.8;
      this.darkTileMat.roughness = 0.78;
      this.lightTileMat.metalness = 0.02;
      this.darkTileMat.metalness = 0.04;
      this.lightTileMat.envMapIntensity = 0.18;
      this.darkTileMat.envMapIntensity = 0.18;
      this.frameMat.color.setHex(0x3b658f);
      this.brassMat.color.setHex(0xb3d6f2);
    } else {
      this.lightTileMat.map = this.boardTextures.emeraldLightTex;
      this.darkTileMat.map = this.boardTextures.emeraldDarkTex;
      this.lightTileMat.roughness = 0.88;
      this.darkTileMat.roughness = 0.86;
      this.lightTileMat.metalness = 0.0;
      this.darkTileMat.metalness = 0.0;
      this.lightTileMat.envMapIntensity = 0.15;
      this.darkTileMat.envMapIntensity = 0.15;
      this.frameMat.color.setHex(0xc9b496);
      this.brassMat.color.setHex(0xc9a64c);
    }
    this.lightTileMat.needsUpdate = true;
    this.darkTileMat.needsUpdate = true;
    this.frameMat.needsUpdate = true;
    this.brassMat.needsUpdate = true;
  }

  public setPieceSkin(skin: PieceSkinId) {
    if (skin === 'imperial_gold') {
      this.pieceMaterials.lightBody.color.setHex(0xffdf80);
      this.pieceMaterials.lightBody.map = this.boardTextures.goldMetalTex;
      this.pieceMaterials.lightBody.roughness = 0.18;
      this.pieceMaterials.lightBody.metalness = 0.85;
      this.pieceMaterials.lightBody.clearcoat = 0.45;

      this.pieceMaterials.darkBody.color.setHex(0x8896ab);
      this.pieceMaterials.darkBody.map = this.boardTextures.obsidianLightTex;
      this.pieceMaterials.darkBody.roughness = 0.22;
      this.pieceMaterials.darkBody.metalness = 0.82;
      this.pieceMaterials.darkBody.clearcoat = 0.4;

      this.pieceMaterials.goldAccent.color.setHex(0xfbe18d);
      this.pieceMaterials.feltBase.color.setHex(0x521721);
    } else if (skin === 'jade_dynasty') {
      this.pieceMaterials.lightBody.color.setHex(0xeaf8f0);
      this.pieceMaterials.lightBody.map = this.boardTextures.jadeLightTex;
      this.pieceMaterials.lightBody.roughness = 0.16;
      this.pieceMaterials.lightBody.metalness = 0.08;
      this.pieceMaterials.lightBody.clearcoat = 0.82;

      this.pieceMaterials.darkBody.color.setHex(0x287856);
      this.pieceMaterials.darkBody.map = this.boardTextures.jadeDarkTex;
      this.pieceMaterials.darkBody.roughness = 0.15;
      this.pieceMaterials.darkBody.metalness = 0.1;
      this.pieceMaterials.darkBody.clearcoat = 0.85;

      this.pieceMaterials.goldAccent.color.setHex(0xe8c468);
      this.pieceMaterials.feltBase.color.setHex(0x133827);
    } else if (skin === 'crimson_king') {
      this.pieceMaterials.lightBody.color.setHex(0xdf4554);
      this.pieceMaterials.lightBody.map = this.boardTextures.crimsonPieceTex;
      this.pieceMaterials.lightBody.roughness = 0.19;
      this.pieceMaterials.lightBody.metalness = 0.28;
      this.pieceMaterials.lightBody.clearcoat = 0.78;

      this.pieceMaterials.darkBody.color.setHex(0x222630);
      this.pieceMaterials.darkBody.map = this.boardTextures.obsidianDarkTex;
      this.pieceMaterials.darkBody.roughness = 0.2;
      this.pieceMaterials.darkBody.metalness = 0.42;
      this.pieceMaterials.darkBody.clearcoat = 0.72;

      this.pieceMaterials.goldAccent.color.setHex(0xf4be52);
      this.pieceMaterials.feltBase.color.setHex(0x3a0f18);
    } else {
      // classic_staunton
      this.pieceMaterials.lightBody.color.setHex(0xf6eedb);
      this.pieceMaterials.lightBody.map = this.boardTextures.ivoryPieceTex;
      this.pieceMaterials.lightBody.roughness = 0.28;
      this.pieceMaterials.lightBody.metalness = 0.02;
      this.pieceMaterials.lightBody.clearcoat = 0.55;

      this.pieceMaterials.darkBody.color.setHex(0x352c28);
      this.pieceMaterials.darkBody.map = this.boardTextures.ebonyPieceTex;
      this.pieceMaterials.darkBody.roughness = 0.25;
      this.pieceMaterials.darkBody.metalness = 0.05;
      this.pieceMaterials.darkBody.clearcoat = 0.62;

      this.pieceMaterials.goldAccent.color.setHex(0xd6b15c);
      this.pieceMaterials.feltBase.color.setHex(0x16422c);
    }
    this.pieceMaterials.lightBody.needsUpdate = true;
    this.pieceMaterials.darkBody.needsUpdate = true;
    this.pieceMaterials.goldAccent.needsUpdate = true;
    this.pieceMaterials.feltBase.needsUpdate = true;
  }

  public setBoardLocked(locked: boolean) {
    this.boardLocked = locked;
    this.controls.enableRotate = !locked;
    this.controls.enableZoom = !locked;
    this.controls.enablePan = false;
    if (locked) {
      this.orbitMode = false;
      this.controls.autoRotate = false;
      this.cameraTransition.active = false;
    }
  }

  public setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    } else if (!this.disposed && !this.contextLost) {
      this.lastTime = performance.now();
      this.scheduleNextTick();
    }
  }

  private scheduleNextTick() {
    if (this.disposed || this.paused || this.contextLost || document.hidden) return;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(this.tick, 16);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private buildPieceWithRelief(type: UnifiedPieceCode, color: Color): THREE.Group {
    const body = this.pieceCache.buildPiece(type, color, this.pieceMaterials);
    if (!shouldShowTopBadge(type)) {
      return body;
    }

    const wrapper = new THREE.Group();
    body.name = 'pieceBodyPivot';
    wrapper.add(body);

    const reliefPivot = new THREE.Group();
    reliefPivot.name = 'topBadgePivot';
    reliefPivot.position.set(0, 0.015, 0);
    const medallion = this.topReliefCache.buildMedallion(type, color);
    reliefPivot.add(medallion);
    reliefPivot.visible = this.currentTopRelief > 0.03;
    wrapper.add(reliefPivot);

    return wrapper;
  }

  private computePresetPosition(preset: CameraPreset, out: THREE.Vector3): THREE.Vector3 {
    const aspect = Math.max(0.38, this.camera.aspect || 1);
    const halfFovV = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const tanV = Math.tan(halfFovV);
    const tanH = tanV * aspect;

    // Exact tight full-screen fit covering the 8x8 cabinet + slight brass frame breathing margin
    const halfBoard = BOARD_SPAN / 2 + 0.55;
    const distTopV = halfBoard / (tanV * 0.92);
    const distTopH = halfBoard / (tanH * 0.94);
    const topY = THREE.MathUtils.clamp(Math.max(distTopV, distTopH), 11.2, 30);

    // Angled 3D fit (widens gracefully on portrait phones and iPads so edge files never clip)
    const angleScale = aspect < 1 ? Math.min(2.15, (1.02 / aspect) * 0.94) : aspect < 1.35 ? 1.08 : 0.96;

    if (preset === 'orbit') {
      return out.set(6.4 * angleScale, 6.2 * angleScale, 6.8 * angleScale);
    }
    if (preset === 'top') {
      return out.set(0, topY, 0.08);
    }
    if (preset === 'white') {
      return out.set(0, 6.0 * angleScale, 8.3 * angleScale);
    }
    if (preset === 'black') {
      return out.set(0, 6.0 * angleScale, -8.3 * angleScale);
    }
    // classic
    return out.set(0, 6.9 * angleScale, 7.9 * angleScale);
  }

  public setCameraPreset(preset: CameraPreset) {
    this.activePreset = preset;
    this.orbitMode = preset === 'orbit' && !this.boardLocked;
    this.controls.autoRotate = false;

    this.cameraTransition.active = true;
    this.cameraTransition.targetLook.set(0, 0, 0);
    this.computePresetPosition(preset, this.cameraTransition.targetPos);
  }

  public syncBoard(
    chess: Chess,
    options?: {
      lastMove?: { from: Square; to: Square; isCapture?: boolean; isCastle?: boolean };
      animateMove?: boolean;
    }
  ) {
    const board = chess.board();
    const grid: BoardGrid = board.map((row) =>
      row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null))
    );
    let checkSq: Square | null = null;
    if (chess.inCheck()) {
      const turn = chess.turn();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (p && p.type === 'k' && p.color === turn) {
            checkSq = `${FILES[c]}${8 - r}` as Square;
          }
        }
      }
    }
    this.syncBoardGrid(grid, {
      animateMove: options?.animateMove,
      lastMove: options?.lastMove,
      checkSquare: checkSq,
      totalInitialPieces: 32,
    });
    if (chess.isCheckmate()) {
      this.checkmateTimer = 2.6;
    }
  }

  public syncBoardGrid(grid: BoardGrid, options?: UnifiedBoardSyncOptions) {
    const desired = new Map<Square, { type: UnifiedPieceCode; color: Color }>();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = grid[r]?.[c];
        if (cell) {
          const sq = `${FILES[c]}${8 - r}` as Square;
          desired.set(sq, { type: cell.type, color: cell.color });
        }
      }
    }

    const animateMove = Boolean(options?.animateMove && options?.lastMove);
    const lastMove = options?.lastMove;

    if (animateMove && lastMove && !lastMove.isCapture) {
      const targetWorld = squareToWorld(lastMove.to, new THREE.Vector3());
      this.spawnShockwave(targetWorld, 0xd4af53, 0.42, 1.8);
    }

    const nextEntries = new Map<Square, ActivePieceEntry>();

    if (animateMove && lastMove) {
      // Handle Othello disc placement drop-in
      if (lastMove.isPlacement) {
        const spec = desired.get(lastMove.to);
        if (spec) {
          const group = this.buildPieceWithRelief(spec.type, spec.color);
          const toPos = squareToWorld(lastMove.to, new THREE.Vector3());
          const fromPos = toPos.clone();
          fromPos.y = 0.78;
          group.position.copy(fromPos);
          this.tagPieceGroup(group, lastMove.to);
          this.piecesGroup.add(group);
          nextEntries.set(lastMove.to, {
            key: `${spec.color}${spec.type}`,
            square: lastMove.to,
            type: spec.type,
            color: spec.color,
            group,
            anim: {
              active: true,
              from: fromPos,
              to: toPos,
              elapsed: 0,
              duration: 0.24,
              arcHeight: 0.08,
            },
            targetScale: 1,
          });
        }
      }

      // Handle Othello flipped discs (smooth 180-degree mid-air flip)
      if (lastMove.flippedSquares && lastMove.flippedSquares.length > 0) {
        lastMove.flippedSquares.forEach((flipSq, idx) => {
          const existing = this.pieceEntries.get(flipSq);
          const spec = desired.get(flipSq);
          if (existing && spec && existing.type === 'od' && spec.type === 'od') {
            this.pieceEntries.delete(flipSq);
            const flipPivot = existing.group.getObjectByName('flipPivot');
            const currentRotX = flipPivot ? flipPivot.rotation.x : existing.color === 'w' ? 0 : Math.PI;
            const targetRotX = currentRotX + Math.PI;
            existing.color = spec.color;
            existing.key = `${spec.color}${spec.type}`;
            existing.flipAnim = {
              active: true,
              fromRotX: currentRotX,
              toRotX: targetRotX,
              elapsed: 0,
              duration: 0.36,
              delay: Math.min(idx * 0.045, 0.28),
            };
            const fxPos = squareToWorld(flipSq, new THREE.Vector3());
            this.spawnShockwave(fxPos, 0x38bdf8, 0.42, 1.45);
            nextEntries.set(flipSq, existing);
          }
        });
      }

      // Handle captured squares (Chess single/en-passant, Makruk, or Checkers)
      const capSquares: Square[] =
        lastMove.capturedSquares ??
        (lastMove.isCapture ? [lastMove.to] : []);

      for (const capSq of capSquares) {
        const victim = this.pieceEntries.get(capSq);
        if (victim) {
          this.pieceEntries.delete(capSq);
          const impactPos = squareToWorld(lastMove.to, new THREE.Vector3());
          const weightIntensity =
            victim.type === 'q' || victim.type === 'mk'
              ? 1.45
              : victim.type === 'r' || victim.type === 'mr' || victim.type === 'ck'
                ? 1.2
                : 0.95;

          this.pendingImpacts.push({
            squareWorld: impactPos,
            timer: 0.19,
            intensity: weightIntensity,
            colorHex: victim.color === 'w' ? 0xfbbf24 : 0xf97316,
          });
          this.movePieceToCapturedTray(victim, true, 0.19);
        }
      }

      // Transfer moving piece (when not a placement-only game)
      if (!lastMove.isPlacement) {
        const mover = this.pieceEntries.get(lastMove.from);
        const targetSpec = desired.get(lastMove.to);
        if (mover && targetSpec) {
          this.pieceEntries.delete(lastMove.from);
          if (mover.type !== targetSpec.type) {
            // Promotion (Chess / Makruk Bia Ngai / Checkers King): replace mesh cleanly
            this.piecesGroup.remove(mover.group);
            const promotedGroup = this.buildPieceWithRelief(targetSpec.type, targetSpec.color);
            const fromPos = mover.group.position.clone();
            const toPos = squareToWorld(lastMove.to, new THREE.Vector3());
            promotedGroup.position.copy(fromPos);
            this.tagPieceGroup(promotedGroup, lastMove.to);
            this.piecesGroup.add(promotedGroup);
            this.spawnCaptureBurst(toPos, 0x38bdf8);

            nextEntries.set(lastMove.to, {
              key: `${targetSpec.color}${targetSpec.type}`,
              square: lastMove.to,
              type: targetSpec.type,
              color: targetSpec.color,
              group: promotedGroup,
              anim: {
                active: true,
                from: fromPos,
                to: toPos,
                elapsed: 0,
                duration: 0.28,
                arcHeight: 0.72,
              },
              targetScale: 1,
            });
          } else {
            const fromPos = mover.group.position.clone();
            const toPos = squareToWorld(lastMove.to, new THREE.Vector3());
            mover.square = lastMove.to;
            this.tagPieceGroup(mover.group, lastMove.to);
            mover.anim = {
              active: true,
              from: fromPos,
              to: toPos,
              elapsed: 0,
              duration: 0.28,
              arcHeight:
                targetSpec.type === 'n' || targetSpec.type === 'mn' || lastMove.isCapture
                  ? 0.85
                  : 0.52,
            };
            nextEntries.set(lastMove.to, mover);
          }
        }
      }

      // If castling in Chess / Chess960, also slide the Rook smoothly!
      if (lastMove.isCastle) {
        const rank = lastMove.to[1];
        const isKingside = lastMove.to[0] === 'g';
        const rookFrom =
          lastMove.castleRook?.from ?? (`${isKingside ? 'h' : 'a'}${rank}` as Square);
        const rookTo =
          lastMove.castleRook?.to ?? (`${isKingside ? 'f' : 'd'}${rank}` as Square);
        const rook = this.pieceEntries.get(rookFrom);
        if (rook) {
          this.pieceEntries.delete(rookFrom);
          const fromPos = rook.group.position.clone();
          const toPos = squareToWorld(rookTo, new THREE.Vector3());
          rook.square = rookTo;
          this.tagPieceGroup(rook.group, rookTo);
          rook.anim = {
            active: true,
            from: fromPos,
            to: toPos,
            elapsed: 0,
            duration: 0.34,
            arcHeight: 0.38,
          };
          nextEntries.set(rookTo, rook);
        }
      }
    }

    // Reconcile all remaining squares
    desired.forEach((spec, sq) => {
      if (nextEntries.has(sq)) return;
      const existing = this.pieceEntries.get(sq);
      if (existing && existing.type === spec.type && existing.color === spec.color) {
        this.pieceEntries.delete(sq);
        nextEntries.set(sq, existing);
      } else {
        const group = this.buildPieceWithRelief(spec.type, spec.color);
        squareToWorld(sq, group.position);
        this.tagPieceGroup(group, sq);
        this.piecesGroup.add(group);
        nextEntries.set(sq, {
          key: `${spec.color}${spec.type}`,
          square: sq,
          type: spec.type,
          color: spec.color,
          group,
          anim: {
            active: false,
            from: group.position.clone(),
            to: group.position.clone(),
            elapsed: 0,
            duration: 0.25,
            arcHeight: 0.5,
          },
          targetScale: 1,
        });
      }
    });

    // Clean up any leftover pieces not in desired
    this.pieceEntries.forEach((entry) => {
      this.piecesGroup.remove(entry.group);
    });
    this.pieceEntries = nextEntries;

    // Reset captured tray if initial board reset
    const initTotal = options?.totalInitialPieces ?? 32;
    if (!animateMove && desired.size === initTotal && this.capturedGroups.length > 0) {
      this.clearCapturedTray();
    }

    // Update Last Move markers
    if (lastMove) {
      squareToWorld(lastMove.from, this.lastMoveFromMesh.position);
      this.lastMoveFromMesh.position.y = 0.008;
      this.lastMoveFromMesh.visible = !lastMove.isPlacement;

      squareToWorld(lastMove.to, this.lastMoveToMesh.position);
      this.lastMoveToMesh.position.y = 0.009;
      this.lastMoveToMesh.visible = true;
    } else {
      this.lastMoveFromMesh.visible = false;
      this.lastMoveToMesh.visible = false;
    }

    // Update Check Aura
    const checkSq = options?.checkSquare ?? null;
    this.checkSquare = checkSq;
    if (checkSq) {
      squareToWorld(checkSq, this.checkAuraMesh.position);
      this.checkAuraMesh.position.y = 0.016;
      this.checkAuraMesh.visible = true;
    } else {
      this.checkAuraMesh.visible = false;
    }
  }

  public triggerVictoryFireworks() {
    this.checkmateTimer = 2.6;
  }

  public clearCapturedTray() {
    this.capturedGroups.forEach((g) => this.scene.remove(g));
    this.capturedGroups = [];
    this.flyingCaptured = [];
    this.pendingImpacts = [];
    this.capturedCounts = { w: 0, b: 0 };
  }

  private movePieceToCapturedTray(entry: ActivePieceEntry, animateFly = false, delay = 0) {
    // Keep up to 16 captured pieces per side neatly lined up beside the board cabinet
    const side = entry.color; // 'w' or 'b'
    const idx = this.capturedCounts[side];
    this.capturedCounts[side] = idx + 1;

    const col = Math.floor(idx / 8); // 0 or 1
    const row = idx % 8;
    const sideX = side === 'w' ? -(BOARD_SPAN / 2 + 1.15 + col * 0.65) : BOARD_SPAN / 2 + 1.15 + col * 0.65;
    const z = (3.5 - row) * 0.66;

    this.piecesGroup.remove(entry.group);
    const bodyPivot = entry.group.getObjectByName('pieceBodyPivot');
    if (bodyPivot) {
      bodyPivot.visible = true;
      bodyPivot.scale.set(1, 1, 1);
    }
    const badgePivot = entry.group.getObjectByName('topBadgePivot');
    if (badgePivot) badgePivot.visible = false;
    entry.group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.square = undefined;
      }
    });
    this.scene.add(entry.group);
    this.capturedGroups.push(entry.group);

    if (animateFly) {
      const from = entry.group.position.clone();
      const to = new THREE.Vector3(sideX, -0.36, z);
      this.flyingCaptured.push({
        group: entry.group,
        from,
        to,
        elapsed: 0,
        duration: 0.56,
        delay,
        arcHeight: 1.95,
        spinAxis: new THREE.Vector3(Math.random() - 0.5, 1.4, Math.random() - 0.5).normalize(),
        started: false,
      });
    } else {
      entry.group.scale.setScalar(0.66);
      entry.group.position.set(sideX, -0.36, z);
    }
  }

  private tagPieceGroup(group: THREE.Group, sq: Square) {
    group.userData.square = sq;
    group.traverse((child) => {
      child.userData.square = sq;
    });
  }

  public setSelectionAndLegalMoves(selected: Square | null, legalTargets: UnifiedLegalTarget[]) {
    this.selectedSquare = selected;

    if (selected) {
      squareToWorld(selected, this.selectedHighlight.position);
      this.selectedHighlight.position.y = 0.014;
      this.selectedHighlight.visible = true;
    } else {
      this.selectedHighlight.visible = false;
    }

    // Hide all markers first
    this.legalMarkers.forEach((m) => (m.visible = false));
    this.captureMarkers.forEach((m) => (m.visible = false));

    let dotIdx = 0;
    let capIdx = 0;

    for (const target of legalTargets) {
      if (target.isCapture) {
        if (capIdx < this.captureMarkers.length) {
          const m = this.captureMarkers[capIdx++];
          squareToWorld(target.to, m.position);
          m.position.y = 0.015;
          m.visible = true;
        }
      } else {
        if (dotIdx < this.legalMarkers.length) {
          const m = this.legalMarkers[dotIdx++];
          squareToWorld(target.to, m.position);
          m.position.y = 0.015;
          m.visible = true;
        }
      }
    }
  }

  public showHint(from: Square | null, to: Square | null) {
    if (from && to) {
      this.hintActive = true;
      squareToWorld(from, this.hintFromMesh.position);
      this.hintFromMesh.position.y = 0.018;
      this.hintFromMesh.visible = true;

      squareToWorld(to, this.hintToMesh.position);
      this.hintToMesh.position.y = 0.018;
      this.hintToMesh.visible = true;

      this.spawnShockwave(this.hintToMesh.position, 0x38bdf8);
    } else {
      this.hintActive = false;
      this.hintFromMesh.visible = false;
      this.hintToMesh.visible = false;
    }
  }

  public spawnCaptureBurst(origin: THREE.Vector3, hexColor = 0xf5b942, count = 56) {
    let spawned = 0;
    for (let i = 0; i < this.MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.pos.set(
          origin.x + (Math.random() - 0.5) * 0.3,
          0.25 + Math.random() * 0.55,
          origin.z + (Math.random() - 0.5) * 0.3
        );
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.6 + Math.random() * 3.8;
        p.vel.set(Math.cos(angle) * speed, 2.8 + Math.random() * 3.4, Math.sin(angle) * speed);
        p.life = 0;
        p.maxLife = 0.65 + Math.random() * 0.55;
        const palette = [0xfffbeb, hexColor, 0xef4444, 0xfde047];
        p.color.setHex(palette[spawned % palette.length]);
        spawned++;
      }
    }
  }

  private triggerCaptureImpact(origin: THREE.Vector3, intensity: number, colorHex: number) {
    this.spawnCaptureBurst(origin, colorHex, Math.round(52 * intensity));
    this.spawnShockwave(origin, 0xfde047, 0.44, 2.3);
    this.spawnShockwave(origin, 0xef4444, 0.68, 3.2);

    // Real-time flash light over the impact square
    this.captureFlashLight.position.set(origin.x, 1.05, origin.z);
    this.captureFlashLight.color.setHex(colorHex);
    this.captureFlashLight.intensity = 16 * intensity;

    // Rising vertical glow cylinder pillar
    this.captureBeamMesh.position.set(origin.x, 0.01, origin.z);
    this.captureBeamMesh.scale.set(1, 0.5, 1);
    this.captureBeamMesh.material.color.setHex(colorHex);
    this.captureBeamMesh.material.opacity = 0.55;
    this.captureBeamMesh.visible = true;
    this.captureBeamAge = 0;

    // Subtle decaying camera impact shake (clamped so it feels punchy, never jarring)
    if (!this.isSoftwareGl) {
      this.cameraShake = Math.min(0.14, 0.075 * intensity);
    }
  }

  private spawnShockwave(origin: THREE.Vector3, hexColor: number, duration = 0.52, maxScale = 2.2) {
    const ring = this.shockwaves.find((s) => !s.active);
    if (!ring) return;
    ring.active = true;
    ring.age = 0;
    ring.duration = duration;
    ring.maxScale = maxScale;
    ring.mesh.position.set(origin.x, 0.018, origin.z);
    ring.mesh.scale.setScalar(1);
    ring.mesh.material.color.setHex(hexColor);
    ring.mesh.material.opacity = 0.92;
    ring.mesh.visible = true;
  }

  private getSquareFromEvent(clientX: number, clientY: number): Square | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.layers.set(0);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const pieceHits = this.raycaster.intersectObjects(this.piecesGroup.children, true);
    if (pieceHits.length > 0 && pieceHits[0].object.userData.square) {
      return pieceHits[0].object.userData.square as Square;
    }

    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const squareHits = this.raycaster.intersectObjects(this.squareColliders, false);
    if (squareHits.length > 0 && squareHits[0].object.userData.square) {
      return squareHits[0].object.userData.square as Square;
    }

    return null;
  }

  private handlePointerDown(e: PointerEvent) {
    this.pointerDownClient.x = e.clientX;
    this.pointerDownClient.y = e.clientY;
  }

  private handlePointerMove(e: PointerEvent) {
    const now = performance.now();
    if (now - this.lastHoverRaycast < 45) return;
    this.lastHoverRaycast = now;

    const sq = this.getSquareFromEvent(e.clientX, e.clientY);
    if (sq !== this.hoveredSquare) {
      this.hoveredSquare = sq;
      if (sq) {
        squareToWorld(sq, this.hoverHighlight.position);
        this.hoverHighlight.position.y = 0.008;
        this.hoverHighlight.visible = true;
        this.renderer.domElement.style.cursor = 'pointer';
      } else {
        this.hoverHighlight.visible = false;
        this.renderer.domElement.style.cursor = this.boardLocked ? 'default' : 'grab';
      }
    }
  }

  private handlePointerUp(e: PointerEvent) {
    const dx = e.clientX - this.pointerDownClient.x;
    const dy = e.clientY - this.pointerDownClient.y;
    if (Math.hypot(dx, dy) > 7) return; // User was orbiting camera

    const sq = this.getSquareFromEvent(e.clientX, e.clientY);
    if (sq) {
      this.callbacks.onSquareClick(sq);
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.activePreset) {
      this.computePresetPosition(this.activePreset, this.cameraTransition.targetPos);
      this.cameraTransition.targetLook.set(0, 0, 0);
      this.cameraTransition.active = true;
    }
  }

  private updateAnimations(dt: number, elapsedSec: number) {
    // Smooth camera preset transition (never fight OrbitControls autoRotate during transition)
    if (this.cameraTransition.active) {
      this.controls.autoRotate = false;
      const k = 4.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.cameraTransition.targetPos.x,
        k,
        dt
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.cameraTransition.targetPos.y,
        k,
        dt
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.cameraTransition.targetPos.z,
        k,
        dt
      );
      this.controls.target.lerp(this.cameraTransition.targetLook, 1 - Math.exp(-k * dt));

      if (this.camera.position.distanceTo(this.cameraTransition.targetPos) < 0.05) {
        this.cameraTransition.active = false;
        this.controls.autoRotate = this.orbitMode && !this.boardLocked && !this.isSoftwareGl;
      }
    }

    this.controls.update();

    // Raised 3D embossed relief medallions: smoothly morph standing pieces into square-centered 3D medallions when viewing from overhead/vertical
    const dxCam = this.camera.position.x - this.controls.target.x;
    const dyCam = this.camera.position.y - this.controls.target.y;
    const dzCam = this.camera.position.z - this.controls.target.z;
    const camDist = Math.max(0.01, Math.hypot(dxCam, dyCam, dzCam));
    const polarAngle = Math.acos(THREE.MathUtils.clamp(dyCam / camDist, -1, 1));
    const rawRelief = THREE.MathUtils.clamp((0.84 - polarAngle) / 0.34, 0, 1);
    const targetRelief = rawRelief * rawRelief * (3 - 2 * rawRelief);
    this.currentTopRelief = THREE.MathUtils.damp(
      this.currentTopRelief,
      targetRelief,
      11,
      dt
    );
    if (Math.hypot(dxCam, dzCam) > 0.03) {
      this.lastCamAzimuth = Math.atan2(dxCam, dzCam);
    }
    const r = this.currentTopRelief;
    const showRelief = r > 0.03;
    const showBody = r < 0.78;
    const reliefXZ = 0.62 + 0.38 * r;
    const reliefY = Math.max(0.08, r);
    const bodyXZ = 1 - 0.14 * r;
    const bodyY = Math.max(0.06, 1 - r * 1.15);

    this.pieceEntries.forEach((entry) => {
      const badgePivot = entry.group.getObjectByName('topBadgePivot');
      const bodyPivot = entry.group.getObjectByName('pieceBodyPivot');
      if (bodyPivot) {
        bodyPivot.visible = showBody;
        if (showBody) {
          bodyPivot.scale.set(bodyXZ, bodyY, bodyXZ);
        }
      }
      if (badgePivot) {
        badgePivot.visible = showRelief;
        if (showRelief) {
          badgePivot.scale.set(reliefXZ, reliefY, reliefXZ);
          badgePivot.rotation.y = this.lastCamAzimuth - entry.group.rotation.y;
        }
      }
    });

    // Piece movement arcs, Othello disc flips & selected hover lift
    this.pieceEntries.forEach((entry, sq) => {
      if (entry.anim.active) {
        entry.anim.elapsed += dt;
        const rawT = Math.min(entry.anim.elapsed / entry.anim.duration, 1);
        // Smooth easeOutCubic
        const t = 1 - Math.pow(1 - rawT, 3);
        entry.group.position.lerpVectors(entry.anim.from, entry.anim.to, t);
        entry.group.position.y += Math.sin(rawT * Math.PI) * entry.anim.arcHeight;
        if (rawT >= 1) {
          entry.anim.active = false;
          entry.group.position.copy(entry.anim.to);
        }
      } else if (entry.flipAnim?.active) {
        if (entry.flipAnim.delay > 0) {
          entry.flipAnim.delay -= dt;
        } else {
          entry.flipAnim.elapsed += dt;
          const rawT = Math.min(entry.flipAnim.elapsed / entry.flipAnim.duration, 1);
          const ease = 1 - Math.pow(1 - rawT, 3);
          const flipPivot = entry.group.getObjectByName('flipPivot');
          if (flipPivot) {
            flipPivot.rotation.x = THREE.MathUtils.lerp(
              entry.flipAnim.fromRotX,
              entry.flipAnim.toRotX,
              ease
            );
            flipPivot.position.y = 0.074 + Math.sin(rawT * Math.PI) * 0.56;
          }
          if (rawT >= 1) {
            entry.flipAnim.active = false;
            if (flipPivot) {
              flipPivot.rotation.x = entry.color === 'w' ? 0 : Math.PI;
              flipPivot.position.y = 0.074;
            }
          }
        }
      } else {
        const targetY = this.selectedSquare === sq ? 0.16 + Math.sin(elapsedSec * 4) * 0.025 : 0;
        entry.group.position.y = THREE.MathUtils.damp(entry.group.position.y, targetY, 12, dt);
      }
    });

    // Check aura ring modulation
    if (this.checkSquare && this.checkAuraMesh.visible) {
      const pulse = 1 + Math.sin(elapsedSec * 5.2) * 0.08;
      this.checkAuraMesh.scale.setScalar(pulse);
    }

    // Hint ring gentle scale modulation
    if (this.hintActive) {
      const s = 1 + Math.sin(elapsedSec * 4.5) * 0.07;
      this.hintFromMesh.scale.setScalar(s);
      this.hintToMesh.scale.setScalar(s);
    }

    // Pending capture impacts synced to attacker landing
    for (let i = this.pendingImpacts.length - 1; i >= 0; i--) {
      const imp = this.pendingImpacts[i];
      imp.timer -= dt;
      if (imp.timer <= 0) {
        this.triggerCaptureImpact(imp.squareWorld, imp.intensity, imp.colorHex);
        this.pendingImpacts.splice(i, 1);
      }
    }

    // Flying captured pieces spinning onto the side tray
    for (let i = this.flyingCaptured.length - 1; i >= 0; i--) {
      const fc = this.flyingCaptured[i];
      if (fc.delay > 0) {
        fc.delay -= dt;
        // Slight anticipatory shudder before knockback
        fc.group.position.y = Math.sin(elapsedSec * 45) * 0.025;
        continue;
      }
      if (!fc.started) {
        fc.started = true;
        fc.group.position.y = 0;
      }
      fc.elapsed += dt;
      const rawT = Math.min(fc.elapsed / fc.duration, 1);
      const ease = 1 - Math.pow(1 - rawT, 2.4);
      fc.group.position.lerpVectors(fc.from, fc.to, ease);
      fc.group.position.y += Math.sin(rawT * Math.PI) * fc.arcHeight;
      const s = THREE.MathUtils.lerp(1, 0.66, ease);
      fc.group.scale.setScalar(s);
      // Dramatic mid-air tumble that settles upright at the end
      const tumbleAngle = Math.sin(rawT * Math.PI) * 0.65;
      fc.group.rotation.x = fc.spinAxis.x * tumbleAngle;
      fc.group.rotation.z = fc.spinAxis.z * tumbleAngle;
      if (rawT >= 1) {
        fc.group.position.copy(fc.to);
        fc.group.scale.setScalar(0.66);
        fc.group.rotation.set(0, fc.group.rotation.y, 0);
        this.flyingCaptured.splice(i, 1);
      }
    }

    // Decay impact flash light & vertical beam
    if (this.captureFlashLight.intensity > 0.01) {
      this.captureFlashLight.intensity = THREE.MathUtils.damp(
        this.captureFlashLight.intensity,
        0,
        10,
        dt
      );
    } else {
      this.captureFlashLight.intensity = 0;
    }

    if (this.captureBeamAge >= 0) {
      this.captureBeamAge += dt;
      const bp = this.captureBeamAge / 0.42;
      if (bp >= 1) {
        this.captureBeamAge = -1;
        this.captureBeamMesh.visible = false;
      } else {
        this.captureBeamMesh.scale.set(1 + bp * 0.95, 0.6 + bp * 1.4, 1 + bp * 0.95);
        this.captureBeamMesh.material.opacity = (1 - bp) * 0.48;
      }
    }

    // Shockwave rings
    for (const ring of this.shockwaves) {
      if (!ring.active) continue;
      ring.age += dt;
      const p = ring.age / ring.duration;
      if (p >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
      } else {
        ring.mesh.scale.setScalar(1 + p * ring.maxScale);
        ring.mesh.material.opacity = (1 - p) * 0.85;
      }
    }

    // Checkmate celebration fireworks
    if (this.checkmateTimer > 0) {
      this.checkmateTimer -= dt;
      if (Math.random() < dt * 8) {
        _v3B.set((Math.random() - 0.5) * 5.5, 0.2, (Math.random() - 0.5) * 5.5);
        this.spawnCaptureBurst(_v3B, Math.random() > 0.5 ? 0xfbbf24 : 0xfef3c7, 26);
      }
    }

    // Update pooled particles
    let dirty = false;
    for (let i = 0; i < this.MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.particlePositions[i * 3 + 1] = -100;
        continue;
      }
      p.vel.y -= 7.4 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.03) {
        p.pos.y = 0.03;
        p.vel.y *= -0.38;
        p.vel.x *= 0.76;
        p.vel.z *= 0.76;
      }
      const fade = 1 - p.life / p.maxLife;
      this.particlePositions[i * 3] = p.pos.x;
      this.particlePositions[i * 3 + 1] = p.pos.y;
      this.particlePositions[i * 3 + 2] = p.pos.z;
      this.particleColors[i * 3] = p.color.r * fade;
      this.particleColors[i * 3 + 1] = p.color.g * fade;
      this.particleColors[i * 3 + 2] = p.color.b * fade;
    }

    if (dirty) {
      this.particleGeo.attributes.position.needsUpdate = true;
      this.particleGeo.attributes.color.needsUpdate = true;
    }

    // Subtle floating dust motes
    this.ambientMotes.rotation.y = elapsedSec * 0.03;
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed || this.paused || this.contextLost || document.hidden) {
      this.frameId = 0;
      return;
    }

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.updateAnimations(dt, now / 1000);

    // Apply decaying camera impact shake only during render and restore cleanly
    if (this.cameraShake > 0.001) {
      this.shakeOffset.set(
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake * 0.7,
        (Math.random() - 0.5) * this.cameraShake
      );
      this.camera.position.add(this.shakeOffset);
      this.renderer.render(this.scene, this.camera);
      this.camera.position.sub(this.shakeOffset);
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 14, dt);
    } else {
      this.cameraShake = 0;
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResizeBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDownBound);
    dom.removeEventListener('pointermove', this.onPointerMoveBound);
    dom.removeEventListener('pointerup', this.onPointerUpBound);
    dom.removeEventListener('webglcontextlost', this.onContextLostBound);
    dom.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.controls.dispose();
    this.pieceCache.dispose();
    this.topReliefCache.dispose();
    this.disposableGeometries.forEach((g) => g.dispose());
    this.disposableMaterials.forEach((m) => m.dispose());
    this.disposableTextures.forEach((t) => t.dispose());
    this.renderer.dispose();

    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
