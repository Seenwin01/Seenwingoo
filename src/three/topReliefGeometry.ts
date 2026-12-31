import * as THREE from 'three';
import type { Color } from 'chess.js';
import type { UnifiedPieceCode } from '../types/boardGame';

export interface TopReliefCache {
  buildMedallion: (type: UnifiedPieceCode, color: Color) => THREE.Group;
  dispose: () => void;
}

const MAKRUK_LABELS: Partial<Record<UnifiedPieceCode, string>> = {
  mk: 'ขุน',
  mm: 'เม็ด',
  mc: 'โคน',
  mr: 'เรือ',
  mn: 'ม้า',
  mp: 'เบี้ย',
  mP: 'หงาย',
};

/**
 * High-resolution procedural coin face texture:
 * - International Chess: pure museum-grade concentric carved medallion (zero clutter, zero rainbow rings)
 * - Makruk Thai: same refined metallic aesthetic with subtle bottom Thai emblem text for clarity
 */
function createMedallionFaceTexture(
  type: UnifiedPieceCode,
  color: Color,
  label?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const isWhite = color === 'w';
  const cx = 256;
  const cy = 256;

  // High-contrast non-glare radial coin surface (strong separation on both light & dark squares)
  const grad = ctx.createRadialGradient(cx - 28, cy - 36, 18, cx, cy, 256);
  if (isWhite) {
    grad.addColorStop(0, '#fffdf7');
    grad.addColorStop(0.68, '#f5ebd6');
    grad.addColorStop(0.88, '#e3d2ae');
    grad.addColorStop(1, '#261e16'); // Crisp dark outer rim stops bleeding into light maple squares
  } else {
    grad.addColorStop(0, '#222836');
    grad.addColorStop(0.62, '#131720');
    grad.addColorStop(0.88, '#0b0e14');
    grad.addColorStop(1, '#e8cd82'); // Crisp bright outer rim stops vanishing into dark walnut/obsidian squares
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Bold high-contrast inner framing rings (clear even at small phone sizes)
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.lineWidth = 10;
  ctx.strokeStyle = isWhite ? 'rgba(38, 28, 20, 0.78)' : 'rgba(240, 208, 122, 0.85)';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 204, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = isWhite ? 'rgba(84, 62, 36, 0.42)' : 'rgba(240, 208, 122, 0.35)';
  ctx.stroke();

  // Soft tinted center well behind the raised 3D figure for extra silhouette pop
  ctx.beginPath();
  ctx.arc(cx, cy, 192, 0, Math.PI * 2);
  ctx.fillStyle = isWhite ? 'rgba(58, 42, 24, 0.14)' : 'rgba(245, 215, 130, 0.06)';
  ctx.fill();

  // Subtle compass tick marks at N/E/S/W on outer border for craftsmanship
  ctx.strokeStyle = isWhite ? 'rgba(38, 28, 20, 0.6)' : 'rgba(240, 208, 122, 0.65)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 206, cy + Math.sin(a) * 206);
    ctx.lineTo(cx + Math.cos(a) * 222, cy + Math.sin(a) * 222);
    ctx.stroke();
  }

  // Optional tiny refined Thai label ONLY for Makruk Thai pieces (International Chess stays pure FIDE iconic)
  if (label && type !== 'mp') {
    const pillW = 152;
    const pillH = 46;
    const px = cx - pillW / 2;
    const py = 414 - pillH / 2;
    const r = 12;
    ctx.beginPath();
    ctx.moveTo(px + r, py);
    ctx.lineTo(px + pillW - r, py);
    ctx.quadraticCurveTo(px + pillW, py, px + pillW, py + r);
    ctx.lineTo(px + pillW, py + pillH - r);
    ctx.quadraticCurveTo(px + pillW, py + pillH, px + pillW - r, py + pillH);
    ctx.lineTo(px + r, py + pillH);
    ctx.quadraticCurveTo(px, py + pillH, px, py + pillH - r);
    ctx.lineTo(px, py + r);
    ctx.quadraticCurveTo(px, py, px + r, py);
    ctx.closePath();

    ctx.fillStyle = isWhite ? '#1e1812' : '#f0d07a';
    ctx.fill();

    ctx.fillStyle = isWhite ? '#fff8ea' : '#14110d';
    ctx.font = 'bold 28px system-ui, "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, 415);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Center a 2D THREE.Shape and extrude it flat on the XZ plane so +Y in 2D points to -Z (top of screen)
 * and the sculpted relief rises vertically along +Y.
 */
function extrudeCentered(
  shape: THREE.Shape,
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments = 3,
  targetZCenter = 0
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  geo.translate(-cx, -bb.min.y, -cz + targetZCenter);
  geo.computeVertexNormals();
  return geo;
}

// =============================================================================
// International Standard (FIDE / Staunton) Silhouettes
// Each returns a THREE.Shape designed cleanly around origin, ~0.58-0.66 units tall
// =============================================================================

function makeKingSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Broad stepped Staunton base
  s.moveTo(-0.23, -0.30);
  s.lineTo(0.23, -0.30);
  s.lineTo(0.23, -0.24);
  s.lineTo(0.18, -0.21);
  // Collar & waist
  s.lineTo(0.17, -0.15);
  s.quadraticCurveTo(0.13, -0.10, 0.14, -0.05);
  // Flared royal crown lobes (left & right imperial arches)
  s.quadraticCurveTo(0.29, 0.04, 0.25, 0.14);
  s.quadraticCurveTo(0.19, 0.22, 0.07, 0.15);
  // Central stem rising to imperial Maltese cross
  s.lineTo(0.045, 0.16);
  s.lineTo(0.045, 0.23);
  s.lineTo(0.125, 0.23);
  s.lineTo(0.125, 0.30);
  s.lineTo(0.045, 0.30);
  s.lineTo(0.045, 0.365);
  s.lineTo(-0.045, 0.365);
  s.lineTo(-0.045, 0.30);
  s.lineTo(-0.125, 0.30);
  s.lineTo(-0.125, 0.23);
  s.lineTo(-0.045, 0.23);
  s.lineTo(-0.045, 0.16);
  s.lineTo(-0.07, 0.15);
  s.quadraticCurveTo(-0.19, 0.22, -0.25, 0.14);
  s.quadraticCurveTo(-0.29, 0.04, -0.14, -0.05);
  s.quadraticCurveTo(-0.13, -0.10, -0.17, -0.15);
  s.lineTo(-0.18, -0.21);
  s.lineTo(-0.23, -0.24);
  s.closePath();
  return s;
}

function makeQueenSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Broad stepped Staunton base
  s.moveTo(-0.24, -0.30);
  s.lineTo(0.24, -0.30);
  s.lineTo(0.24, -0.24);
  s.lineTo(0.19, -0.20);
  s.lineTo(0.20, -0.14);
  // Iconic symmetric 5-point flared coronet
  s.lineTo(0.30, 0.13);
  s.lineTo(0.165, 0.01);
  s.lineTo(0.15, 0.22);
  s.lineTo(0.055, 0.04);
  s.lineTo(0.0, 0.27);
  s.lineTo(-0.055, 0.04);
  s.lineTo(-0.15, 0.22);
  s.lineTo(-0.165, 0.01);
  s.lineTo(-0.30, 0.13);
  s.lineTo(-0.20, -0.14);
  s.lineTo(-0.19, -0.20);
  s.lineTo(-0.24, -0.24);
  s.closePath();
  return s;
}

function makeRookSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Classic straight castle turret with 3 bold battlements (merlons)
  s.moveTo(-0.24, -0.30);
  s.lineTo(0.24, -0.30);
  s.lineTo(0.24, -0.22);
  s.lineTo(0.175, -0.18);
  // Slight sturdy tower taper
  s.lineTo(0.155, 0.08);
  // Wide cornice ledge
  s.lineTo(0.23, 0.14);
  s.lineTo(0.23, 0.30);
  // Right battlement
  s.lineTo(0.125, 0.30);
  s.lineTo(0.125, 0.205);
  // Center battlement
  s.lineTo(0.058, 0.205);
  s.lineTo(0.058, 0.30);
  s.lineTo(-0.058, 0.30);
  s.lineTo(-0.058, 0.205);
  // Left battlement
  s.lineTo(-0.125, 0.205);
  s.lineTo(-0.125, 0.30);
  s.lineTo(-0.23, 0.30);
  s.lineTo(-0.23, 0.14);
  s.lineTo(-0.155, 0.08);
  s.lineTo(-0.175, -0.18);
  s.lineTo(-0.24, -0.22);
  s.closePath();
  return s;
}

function makeBishopSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Broad stepped pedestal
  s.moveTo(-0.21, -0.30);
  s.lineTo(0.21, -0.30);
  s.lineTo(0.21, -0.235);
  s.lineTo(0.15, -0.195);
  // Collar flare
  s.lineTo(0.17, -0.13);
  // Teardrop mitre right curve with unmistakable deep diagonal cleft notch
  s.quadraticCurveTo(0.22, -0.02, 0.16, 0.105);
  s.lineTo(0.015, 0.01);
  s.lineTo(0.105, 0.165);
  // Pointed crown apex rising toward finial orb
  s.quadraticCurveTo(0.045, 0.25, 0.0, 0.285);
  s.quadraticCurveTo(-0.21, 0.145, -0.205, -0.02);
  s.quadraticCurveTo(-0.20, -0.095, -0.17, -0.13);
  s.lineTo(-0.15, -0.195);
  s.lineTo(-0.21, -0.235);
  s.closePath();
  return s;
}

// Iconic FIDE/Staunton Knight profile facing LEFT (universal standard on chess.com / Lichess / FIDE diagrams)
function makeKnightSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Broad classic base
  s.moveTo(-0.24, -0.30);
  s.lineTo(0.24, -0.30);
  s.lineTo(0.24, -0.23);
  s.lineTo(0.19, -0.19);
  // Powerful arched back crest/mane sweeping up to ears
  s.quadraticCurveTo(0.28, 0.04, 0.16, 0.22);
  s.quadraticCurveTo(0.09, 0.29, 0.02, 0.29);
  // Back pointed ear
  s.lineTo(0.01, 0.36);
  s.lineTo(-0.045, 0.285);
  // Front pointed ear
  s.lineTo(-0.095, 0.345);
  s.lineTo(-0.11, 0.245);
  // Forehead & bold horse snout pointing left
  s.quadraticCurveTo(-0.18, 0.18, -0.29, 0.07);
  s.lineTo(-0.30, -0.01);
  // Defined muzzle chin & jaw
  s.lineTo(-0.205, -0.05);
  s.lineTo(-0.15, -0.015);
  // Throat curve dropping into chest & base
  s.quadraticCurveTo(-0.06, -0.06, -0.08, -0.14);
  s.quadraticCurveTo(-0.14, -0.18, -0.19, -0.19);
  s.lineTo(-0.24, -0.23);
  s.closePath();
  return s;
}

function makePawnSilhouette(): THREE.Shape {
  const s = new THREE.Shape();
  // Classic Staunton Pawn base, flared graceful waist, collar, and bold head silhouette
  s.moveTo(-0.20, -0.28);
  s.lineTo(0.20, -0.28);
  s.lineTo(0.20, -0.22);
  // Concave graceful skirt
  s.quadraticCurveTo(0.115, -0.12, 0.095, -0.01);
  // Crisp collar ring bulge
  s.lineTo(0.135, 0.02);
  s.lineTo(0.135, 0.065);
  s.lineTo(0.075, 0.085);
  // Round pawn head arc
  const r = 0.135;
  const headCy = 0.19;
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const a = -0.34 * Math.PI + (i / steps) * (1.68 * Math.PI);
    s.lineTo(Math.cos(a) * r, headCy + Math.sin(a) * r);
  }
  s.lineTo(-0.075, 0.085);
  s.lineTo(-0.135, 0.065);
  s.lineTo(-0.135, 0.02);
  s.lineTo(-0.095, -0.01);
  s.quadraticCurveTo(-0.115, -0.12, -0.20, -0.22);
  s.closePath();
  return s;
}

// Makruk Thai shapes (refined matching silhouettes)
function makeKhunSpireShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.21, -0.27);
  s.lineTo(0.21, -0.27);
  s.lineTo(0.18, -0.13);
  s.lineTo(0.25, -0.05);
  s.lineTo(0.15, 0.02);
  s.lineTo(0.19, 0.11);
  s.lineTo(0.09, 0.18);
  s.lineTo(0.0, 0.34);
  s.lineTo(-0.09, 0.18);
  s.lineTo(-0.19, 0.11);
  s.lineTo(-0.15, 0.02);
  s.lineTo(-0.25, -0.05);
  s.lineTo(-0.18, -0.13);
  s.closePath();
  return s;
}

function makeLotusBudShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0.28);
  s.quadraticCurveTo(0.14, 0.12, 0.23, -0.05);
  s.lineTo(0.16, -0.24);
  s.lineTo(-0.16, -0.24);
  s.lineTo(-0.23, -0.05);
  s.quadraticCurveTo(-0.14, 0.12, 0, 0.28);
  s.closePath();
  return s;
}

function makeStarShape(): THREE.Shape {
  const s = new THREE.Shape();
  const outer = 0.25;
  const inner = 0.115;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

interface ReliefPair {
  contour: THREE.BufferGeometry; // slightly wider lower contour plate for crisp figure-ground pop
  body: THREE.BufferGeometry;    // sculpted main hero relief
}

export function createTopReliefCache(): TopReliefCache {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const faceMatMap = new Map<string, THREE.MeshStandardMaterial>();

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const makePair = (shape: THREE.Shape, zOffset = 0, scale = 1.0): ReliefPair => {
    // Wider lower contour plate (bevelSize 0.050) guarantees a razor-sharp 3D outline from every board square
    const contour = regGeo(extrudeCentered(shape, 0.038, 0.014, 0.05, 3, zOffset));
    const body = regGeo(extrudeCentered(shape, 0.095, 0.022, 0.012, 3, zOffset));
    if (scale !== 1.0) {
      contour.scale(scale, 1, scale);
      body.scale(scale, 1, scale);
    }
    return { contour, body };
  };

  // Medallion base puck (generous inside SQUARE_SIZE = 1.05 with crisp hairline margin)
  const flangeGeo = regGeo(new THREE.CylinderGeometry(0.472, 0.49, 0.048, 48));
  const coreGeo = regGeo(new THREE.CylinderGeometry(0.45, 0.465, 0.088, 48));
  const facePlaneGeo = regGeo(new THREE.CircleGeometry(0.444, 48));
  const outerRimGeo = regGeo(new THREE.TorusGeometry(0.448, 0.03, 14, 48));
  const innerRimGeo = regGeo(new THREE.TorusGeometry(0.398, 0.011, 10, 48));

  // Two-layer extruded FIDE / Staunton silhouettes (pure, balanced, centered)
  const kingPair = makePair(makeKingSilhouette(), -0.01, 1.02);
  const queenPair = makePair(makeQueenSilhouette(), 0.0, 1.0);
  const rookPair = makePair(makeRookSilhouette(), 0.0, 0.96);
  const bishopPair = makePair(makeBishopSilhouette(), -0.01, 1.0);
  const knightPair = makePair(makeKnightSilhouette(), -0.005, 1.01);
  const pawnPair = makePair(makePawnSilhouette(), 0.0, 0.88);

  // Makruk & Checkers relief pairs (shifted slightly upward to clear small Thai emblem when shown)
  const khunPair = makePair(makeKhunSpireShape(), -0.045, 0.88);
  const lotusPair = makePair(makeLotusBudShape(), -0.045, 0.88);
  const starPair = makePair(makeStarShape(), -0.035, 0.9);
  const diamondGeo = regGeo(new THREE.OctahedronGeometry(0.19, 0));
  const cowrieGeo = regGeo(new THREE.SphereGeometry(0.18, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  const checkerRingGeo = regGeo(new THREE.TorusGeometry(0.22, 0.052, 14, 36));

  // Fine dimensional 3D accent geometries
  const pearlGeo = regGeo(new THREE.SphereGeometry(0.036, 16, 12));
  const finialOrbGeo = regGeo(new THREE.SphereGeometry(0.056, 18, 14));
  const kingJewelGeo = regGeo(new THREE.SphereGeometry(0.038, 14, 12));
  const knightEyeGeo = regGeo(new THREE.SphereGeometry(0.025, 12, 10));
  const bishopSlashGeo = regGeo(new THREE.BoxGeometry(0.19, 0.028, 0.024));
  const baseBandWideGeo = regGeo(new THREE.BoxGeometry(0.36, 0.022, 0.028));
  const baseBandMedGeo = regGeo(new THREE.BoxGeometry(0.31, 0.022, 0.026));
  const pawnNeckRingGeo = regGeo(new THREE.BoxGeometry(0.21, 0.022, 0.024));
  const pawnDomeGeo = regGeo(new THREE.SphereGeometry(0.112, 22, 16));
  const rookCrestBarGeo = regGeo(new THREE.BoxGeometry(0.37, 0.024, 0.028));
  const queenDiademBarGeo = regGeo(new THREE.BoxGeometry(0.32, 0.024, 0.028));

  // ===========================================================================
  // High-Contrast Glare-Free Materials (instant White vs Black at ANY angle!)
  // ===========================================================================
  const whiteCoreMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4e8ce,
      emissive: 0x2a2216,
      emissiveIntensity: 0.12,
      roughness: 0.72,
      metalness: 0.02,
    })
  );
  const blackCoreMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x141821,
      roughness: 0.78,
      metalness: 0.06,
    })
  );

  // Hero sculpted figures match TRUE chess color with matte-satin finish (zero ceiling glare!)
  const whiteHeroMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xfffcf4,
      emissive: 0x453d2e,
      emissiveIntensity: 0.16,
      roughness: 0.56,
      metalness: 0.0,
    })
  );
  const blackHeroMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x0e1118,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  // Bold high-contrast contour outline plate (ink-dark bronze on White, luminous gold on Black!)
  const whiteContourMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a130e,
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const blackContourMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xf5d477,
      emissive: 0x6b4d0c,
      emissiveIntensity: 0.38,
      roughness: 0.32,
      metalness: 0.68,
    })
  );

  // Outer bezel rings (separates White coins from light tiles & Black coins from dark tiles!)
  const whiteBezelMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x241b14,
      roughness: 0.62,
      metalness: 0.35,
    })
  );
  const blackBezelMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xefd07a,
      emissive: 0x523b08,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.72,
    })
  );

  // Fine interior accent trims (dark espresso lines on White ivory, bright gold lines on Black ebony)
  const whiteTrimMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c2017,
      roughness: 0.65,
      metalness: 0.25,
    })
  );
  const blackTrimMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8dc87,
      emissive: 0x63480b,
      emissiveIntensity: 0.34,
      roughness: 0.28,
      metalness: 0.74,
    })
  );

  const getFaceMat = (type: UnifiedPieceCode, color: Color): THREE.MeshStandardMaterial => {
    const key = `${color}_${type}`;
    const existing = faceMatMap.get(key);
    if (existing) return existing;
    const tex = createMedallionFaceTexture(type, color, MAKRUK_LABELS[type]);
    texs.push(tex);
    const mat = regMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: color === 'w' ? 0x282114 : 0x05070c,
        emissiveIntensity: color === 'w' ? 0.12 : 0.0,
        roughness: 0.84,
        metalness: 0.0,
      })
    );
    faceMatMap.set(key, mat);
    return mat;
  };

  const addLayeredPair = (
    parent: THREE.Group,
    pair: ReliefPair,
    heroMat: THREE.Material,
    contourMat: THREE.Material
  ) => {
    const under = new THREE.Mesh(pair.contour, contourMat);
    under.position.y = 0.0;
    under.castShadow = true;
    under.receiveShadow = true;
    parent.add(under);

    const top = new THREE.Mesh(pair.body, heroMat);
    top.position.y = 0.042;
    top.castShadow = true;
    top.receiveShadow = true;
    parent.add(top);
  };

  const buildMedallion = (type: UnifiedPieceCode, color: Color): THREE.Group => {
    const group = new THREE.Group();
    const isWhite = color === 'w';

    const coreMat = isWhite ? whiteCoreMat : blackCoreMat;
    const heroMat = isWhite ? whiteHeroMat : blackHeroMat;
    const contourMat = isWhite ? whiteContourMat : blackContourMat;
    const bezelMat = isWhite ? whiteBezelMat : blackBezelMat;
    const trimMat = isWhite ? whiteTrimMat : blackTrimMat;

    // 1. Stepped lower flange seated flush on the square
    const flange = new THREE.Mesh(flangeGeo, bezelMat);
    flange.position.y = 0.023;
    flange.castShadow = true;
    flange.receiveShadow = true;
    group.add(flange);

    // 2. Main thick coin plinth
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.066;
    core.castShadow = true;
    core.receiveShadow = true;
    group.add(core);

    // 3. Turned concentric disc face
    const face = new THREE.Mesh(facePlaneGeo, getFaceMat(type, color));
    face.rotation.x = -Math.PI / 2;
    face.position.y = 0.111;
    face.receiveShadow = true;
    group.add(face);

    // 4. Outer metallic bezel & crisp inner hairline ring
    const outerRim = new THREE.Mesh(outerRimGeo, bezelMat);
    outerRim.rotation.x = Math.PI / 2;
    outerRim.position.y = 0.109;
    group.add(outerRim);

    const innerRim = new THREE.Mesh(innerRimGeo, contourMat);
    innerRim.rotation.x = Math.PI / 2;
    innerRim.position.y = 0.112;
    group.add(innerRim);

    // 5. Layered 3D sculpted international figure rising off the medallion face
    const fig = new THREE.Group();
    fig.position.set(0, 0.112, 0);
    group.add(fig);

    const reliefTopY = 0.183;

    if (type === 'k') {
      addLayeredPair(fig, kingPair, heroMat, contourMat);
      // Raised gold/bronze crown band + royal jewel at cross junction
      const band = new THREE.Mesh(baseBandWideGeo, trimMat);
      band.position.set(0, reliefTopY + 0.002, 0.165);
      fig.add(band);

      const jewel = new THREE.Mesh(kingJewelGeo, trimMat);
      jewel.position.set(0, reliefTopY + 0.012, -0.065);
      jewel.castShadow = true;
      fig.add(jewel);
    } else if (type === 'q') {
      addLayeredPair(fig, queenPair, heroMat, contourMat);
      // Classic 5 crown pearls at the tips of the flared coronet
      const tips: Array<[number, number]> = [
        [-0.295, -0.145],
        [-0.148, -0.235],
        [0, -0.285],
        [0.148, -0.235],
        [0.295, -0.145],
      ];
      for (const [px, pz] of tips) {
        const pearl = new THREE.Mesh(pearlGeo, trimMat);
        pearl.position.set(px, reliefTopY - 0.016, pz);
        pearl.castShadow = true;
        fig.add(pearl);
      }
      const diadem = new THREE.Mesh(queenDiademBarGeo, trimMat);
      diadem.position.set(0, reliefTopY + 0.002, 0.145);
      fig.add(diadem);
    } else if (type === 'r') {
      addLayeredPair(fig, rookPair, heroMat, contourMat);
      // Subtle sculpted stone cornice line + base molding
      const cornice = new THREE.Mesh(rookCrestBarGeo, trimMat);
      cornice.position.set(0, reliefTopY + 0.002, -0.115);
      fig.add(cornice);

      const plinth = new THREE.Mesh(baseBandWideGeo, trimMat);
      plinth.position.set(0, reliefTopY + 0.002, 0.215);
      fig.add(plinth);
    } else if (type === 'b') {
      addLayeredPair(fig, bishopPair, heroMat, contourMat);
      // Classic finial orb at tip of bishop mitre + engraved diagonal cleft accent
      const orb = new THREE.Mesh(finialOrbGeo, trimMat);
      orb.position.set(0, reliefTopY - 0.018, -0.32);
      orb.castShadow = true;
      fig.add(orb);

      const slash = new THREE.Mesh(bishopSlashGeo, contourMat);
      slash.position.set(0.085, reliefTopY + 0.006, -0.095);
      slash.rotation.y = 0.56;
      fig.add(slash);

      const collar = new THREE.Mesh(baseBandMedGeo, trimMat);
      collar.position.set(0, reliefTopY + 0.002, 0.145);
      fig.add(collar);
    } else if (type === 'n') {
      addLayeredPair(fig, knightPair, heroMat, contourMat);
      // Subtle sculpted eye bead & curved base collar (clean, unmistakable Staunton stallion)
      const eye = new THREE.Mesh(knightEyeGeo, contourMat);
      eye.position.set(-0.075, reliefTopY + 0.008, -0.145);
      fig.add(eye);

      const collar = new THREE.Mesh(baseBandWideGeo, trimMat);
      collar.position.set(0, reliefTopY + 0.002, 0.22);
      fig.add(collar);
    } else if (type === 'p') {
      addLayeredPair(fig, pawnPair, heroMat, contourMat);
      // Smooth domed spherical highlight on Pawn head + crisp collar line
      const dome = new THREE.Mesh(pawnDomeGeo, heroMat);
      dome.scale.set(0.92, 0.36, 0.92);
      dome.position.set(0, reliefTopY - 0.012, -0.155);
      dome.castShadow = true;
      fig.add(dome);

      const neck = new THREE.Mesh(pawnNeckRingGeo, trimMat);
      neck.position.set(0, reliefTopY + 0.002, -0.032);
      fig.add(neck);
    } else if (type === 'mk') {
      addLayeredPair(fig, khunPair, heroMat, contourMat);
      const tip = new THREE.Mesh(finialOrbGeo, trimMat);
      tip.scale.setScalar(0.75);
      tip.position.set(0, reliefTopY - 0.02, -0.34);
      fig.add(tip);
    } else if (type === 'mm') {
      const gem = new THREE.Mesh(diamondGeo, heroMat);
      gem.scale.set(1.0, 0.72, 1.0);
      gem.position.set(0, 0.11, -0.04);
      gem.castShadow = true;
      fig.add(gem);
      const ring = new THREE.Mesh(checkerRingGeo, contourMat);
      ring.rotation.x = Math.PI / 2;
      ring.scale.setScalar(0.82);
      ring.position.set(0, 0.035, -0.04);
      fig.add(ring);
    } else if (type === 'mc') {
      addLayeredPair(fig, lotusPair, heroMat, contourMat);
      const tip = new THREE.Mesh(pearlGeo, trimMat);
      tip.position.set(0, reliefTopY - 0.016, -0.29);
      fig.add(tip);
    } else if (type === 'mn') {
      addLayeredPair(fig, knightPair, heroMat, contourMat);
      fig.position.z = -0.045;
      fig.scale.set(0.86, 0.95, 0.86);
      const eye = new THREE.Mesh(knightEyeGeo, contourMat);
      eye.position.set(-0.075, reliefTopY + 0.008, -0.145);
      fig.add(eye);
    } else if (type === 'mr') {
      addLayeredPair(fig, rookPair, heroMat, contourMat);
      fig.position.z = -0.045;
      fig.scale.set(0.86, 0.95, 0.86);
      const cornice = new THREE.Mesh(rookCrestBarGeo, trimMat);
      cornice.position.set(0, reliefTopY + 0.002, -0.115);
      fig.add(cornice);
    } else if (type === 'mp') {
      const dome = new THREE.Mesh(cowrieGeo, heroMat);
      dome.scale.set(1.0, 0.82, 1.25);
      dome.position.set(0, 0, 0);
      dome.castShadow = true;
      fig.add(dome);
      const groove = new THREE.Mesh(bishopSlashGeo, contourMat);
      groove.scale.set(1.15, 1.0, 1.0);
      groove.position.set(0, 0.145, 0);
      groove.rotation.y = Math.PI / 2;
      fig.add(groove);
    } else if (type === 'mP' || type === 'ck') {
      addLayeredPair(fig, starPair, isWhite ? heroMat : trimMat, contourMat);
      const center = new THREE.Mesh(finialOrbGeo, isWhite ? trimMat : heroMat);
      center.scale.setScalar(0.85);
      center.position.set(0, reliefTopY - 0.014, -0.035);
      fig.add(center);
    } else if (type === 'cp') {
      const ring = new THREE.Mesh(checkerRingGeo, contourMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, 0.04, 0);
      ring.castShadow = true;
      fig.add(ring);
    }

    return group;
  };

  return {
    buildMedallion,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
