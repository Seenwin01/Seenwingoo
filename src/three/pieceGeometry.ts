import * as THREE from 'three';
import type { Color } from 'chess.js';
import type { UnifiedPieceCode } from '../types/boardGame';

export interface PieceMaterials {
  lightBody: THREE.MeshPhysicalMaterial;
  darkBody: THREE.MeshPhysicalMaterial;
  goldAccent: THREE.MeshStandardMaterial;
  feltBase: THREE.MeshStandardMaterial;
}

export interface PieceGeometryCache {
  dispose: () => void;
  buildPiece: (type: UnifiedPieceCode, color: Color, materials: PieceMaterials) => THREE.Group;
}

function makeLathe(points: Array<[number, number]>, segments = 32): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return geo;
}

function createKnightHeadGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Bold, sculpted equestrian stallion silhouette
  shape.moveTo(-0.21, 0.0);
  shape.lineTo(0.20, 0.0);
  shape.quadraticCurveTo(0.22, 0.14, 0.12, 0.30); // chest curve
  shape.quadraticCurveTo(0.11, 0.40, 0.30, 0.42); // lower jaw
  shape.lineTo(0.39, 0.47); // chin / lower lip
  shape.lineTo(0.37, 0.56); // broad muzzle front
  shape.quadraticCurveTo(0.24, 0.65, 0.13, 0.72); // bridge of nose
  shape.lineTo(0.16, 0.85); // front pointed ear
  shape.lineTo(0.06, 0.77); // ear notch
  shape.lineTo(0.01, 0.87); // rear pointed ear
  shape.quadraticCurveTo(-0.18, 0.82, -0.28, 0.60); // proud arched crest
  shape.quadraticCurveTo(-0.34, 0.36, -0.26, 0.12); // muscular neck back
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.21,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.045,
    bevelSegments: 4,
    curveSegments: 18,
  });

  geo.translate(0, 0, -0.105);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createKnightManeGeometry(): THREE.ExtrudeGeometry {
  // Distinct stepped mane ridge along the back of the stallion's neck
  const s = new THREE.Shape();
  s.moveTo(-0.25, 0.12);
  s.lineTo(-0.32, 0.32);
  s.lineTo(-0.36, 0.46);
  s.lineTo(-0.31, 0.64);
  s.lineTo(-0.19, 0.78);
  s.lineTo(-0.08, 0.83);
  s.lineTo(-0.12, 0.72);
  s.lineTo(-0.22, 0.55);
  s.lineTo(-0.24, 0.30);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.03);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createBishopMitreGeometry(): THREE.ExtrudeGeometry {
  // Sculpted teardrop bishop mitre with an unmistakable deep diagonal V-cleft
  const s = new THREE.Shape();
  s.moveTo(-0.17, 0.0);
  s.lineTo(0.17, 0.0);
  s.quadraticCurveTo(0.22, 0.15, 0.14, 0.28);
  // Deep mitre cleft cut on the right-upper flank
  s.lineTo(0.02, 0.20);
  s.lineTo(0.10, 0.35);
  s.quadraticCurveTo(0.05, 0.44, 0.0, 0.46);
  s.quadraticCurveTo(-0.16, 0.38, -0.20, 0.18);
  s.quadraticCurveTo(-0.21, 0.07, -0.17, 0.0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 4,
    curveSegments: 18,
  });
  geo.translate(0, 0, -0.11);
  geo.computeVertexNormals();
  return geo;
}

function createCrossFinialGeometry(): THREE.ExtrudeGeometry {
  // Large, unmistakable royal Maltese / sovereign cross
  const s = new THREE.Shape();
  const inner = 0.042;
  const outer = 0.062;
  const arm = 0.155;

  s.moveTo(-outer, -arm);
  s.lineTo(outer, -arm);
  s.lineTo(inner, -inner);
  s.lineTo(arm, -outer);
  s.lineTo(arm, outer);
  s.lineTo(inner, inner);
  s.lineTo(outer, arm);
  s.lineTo(-outer, arm);
  s.lineTo(-inner, inner);
  s.lineTo(-arm, outer);
  s.lineTo(-arm, -outer);
  s.lineTo(-inner, -inner);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.026);
  geo.computeVertexNormals();
  return geo;
}

export function createPieceGeometryCache(): PieceGeometryCache {
  const disposables: THREE.BufferGeometry[] = [];
  const reg = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // Felt bases
  const feltPawn = reg(new THREE.CylinderGeometry(0.255, 0.265, 0.024, 28));
  const feltMed = reg(new THREE.CylinderGeometry(0.32, 0.33, 0.024, 32));
  const feltLarge = reg(new THREE.CylinderGeometry(0.365, 0.375, 0.024, 32));

  // Accent rings
  const ringRook = reg(new THREE.TorusGeometry(0.235, 0.022, 12, 32));
  const ringKnight = reg(new THREE.TorusGeometry(0.185, 0.02, 12, 32));
  const ringBishop = reg(new THREE.TorusGeometry(0.17, 0.02, 12, 32));
  const ringQueen = reg(new THREE.TorusGeometry(0.205, 0.022, 12, 32));
  const ringKing = reg(new THREE.TorusGeometry(0.225, 0.025, 12, 32));

  // 1. PAWN — Compact, stout, simple spherical head (height ~0.64)
  const pawnLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.26, 0.02],
      [0.26, 0.075],
      [0.21, 0.12],
      [0.16, 0.20],
      [0.12, 0.33],
      [0.095, 0.42],
      [0.145, 0.45],
      [0.10, 0.49],
      [0.0, 0.49],
    ])
  );
  const pawnHead = reg(new THREE.SphereGeometry(0.155, 24, 20));

  // 2. ROOK — Straight-walled architectural castle tower + 4 bold merlons (height ~0.92)
  const rookLathe = reg(
    makeLathe(
      [
        [0.0, 0.02],
        [0.325, 0.02],
        [0.325, 0.09],
        [0.275, 0.14],
        [0.245, 0.18], // heavy masonry base
        [0.235, 0.38],
        [0.245, 0.40], // horizontal stone band
        [0.225, 0.42],
        [0.215, 0.65], // straight sturdy tower wall (no pinched waist!)
        [0.275, 0.72], // wide flared parapet
        [0.275, 0.81],
        [0.175, 0.81], // deep recessed fortress well
        [0.175, 0.71],
        [0.0, 0.71],
      ],
      24
    )
  );
  const rookMerlon = reg(new THREE.BoxGeometry(0.155, 0.12, 0.095));
  const rookWellPlate = reg(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 24));

  // 3. KNIGHT — Short heavy base + large sculpted horse + mane fin (height ~1.06)
  const knightPedestal = reg(
    makeLathe([
      [0.0, 0.02],
      [0.325, 0.02],
      [0.325, 0.09],
      [0.27, 0.15],
      [0.28, 0.19],
      [0.20, 0.25],
      [0.185, 0.29],
      [0.0, 0.29],
    ])
  );
  const knightHead = reg(createKnightHeadGeometry());
  const knightMane = reg(createKnightManeGeometry());
  const knightBridle = reg(new THREE.TorusGeometry(0.115, 0.016, 10, 24));

  // 4. BISHOP — Tall slender clerical silhouette + deep-cleft mitre + big finial orb (height ~1.18)
  const bishopLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.325, 0.02],
      [0.325, 0.09],
      [0.26, 0.15],
      [0.27, 0.19],
      [0.18, 0.27],
      [0.115, 0.50], // extra slender stem
      [0.095, 0.66],
      [0.19, 0.70], // wide clerical flange
      [0.135, 0.74],
      [0.0, 0.74],
    ])
  );
  const bishopMitre = reg(createBishopMitreGeometry());
  const bishopFinial = reg(new THREE.SphereGeometry(0.068, 18, 16));

  // 5. QUEEN — Tall flared body + 8-spike starry coronet + pearl tips + dome (height ~1.34)
  const queenLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.37, 0.02],
      [0.37, 0.10],
      [0.30, 0.17],
      [0.31, 0.22],
      [0.21, 0.32],
      [0.145, 0.62],
      [0.13, 0.86],
      [0.225, 0.91],
      [0.165, 0.96],
      [0.245, 1.11], // wide flared coronet rim
      [0.18, 1.13],
      [0.14, 1.18], // central velvet dome
      [0.0, 1.20],
    ])
  );
  const queenSpike = reg(new THREE.ConeGeometry(0.044, 0.16, 12));
  const queenPearl = reg(new THREE.SphereGeometry(0.038, 12, 10));
  const queenFinial = reg(new THREE.SphereGeometry(0.068, 18, 16));

  // 6. KING — Towering broad sovereign + imperial collar + massive Maltese cross (height ~1.58)
  const kingLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.375, 0.02],
      [0.375, 0.11],
      [0.31, 0.18],
      [0.32, 0.24],
      [0.245, 0.34],
      [0.18, 0.68], // thicker royal pillar than Queen
      [0.165, 0.96],
      [0.26, 1.02], // broad royal shoulder
      [0.185, 1.08],
      [0.25, 1.27], // tall cylindrical imperial crown
      [0.21, 1.32],
      [0.0, 1.33],
    ])
  );
  const kingDomeCap = reg(new THREE.SphereGeometry(0.16, 22, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  const kingCross = reg(createCrossFinialGeometry());

  // =========================================================================
  // MAKRUK THAI (หมากรุกไทย) — Traditional Lathe + Lotus/Chedi Silhouettes
  // =========================================================================

  // เบี้ยคว่ำ (Bia - Cowrie Shell Dome)
  const biaLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.27, 0.02],
      [0.28, 0.07],
      [0.25, 0.14],
      [0.19, 0.21],
      [0.11, 0.26],
      [0.0, 0.28],
    ])
  );
  const biaRidge = reg(new THREE.TorusGeometry(0.12, 0.014, 10, 24));

  // เบี้ยหงาย (Bia Ngai - Flipped Golden Lotus Bowl)
  const biaNgaiLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.21, 0.02],
      [0.25, 0.09],
      [0.29, 0.18],
      [0.28, 0.25],
      [0.20, 0.25],
      [0.16, 0.17],
      [0.0, 0.17],
    ])
  );
  const biaNgaiRim = reg(new THREE.TorusGeometry(0.245, 0.022, 12, 28));
  const biaNgaiPearl = reg(new THREE.SphereGeometry(0.085, 18, 14));

  // เม็ด (Met - Thai Queen, 1-step diagonal)
  const metLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.29, 0.02],
      [0.29, 0.08],
      [0.23, 0.14],
      [0.16, 0.28],
      [0.12, 0.52],
      [0.19, 0.59],
      [0.14, 0.65],
      [0.0, 0.67],
    ])
  );
  const metOrb = reg(new THREE.OctahedronGeometry(0.12, 1));

  // โคน (Khon - Thai Lotus/Conical Mitre)
  const khonLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.32, 0.02],
      [0.32, 0.09],
      [0.26, 0.16],
      [0.21, 0.30],
      [0.16, 0.54],
      [0.22, 0.62],
      [0.18, 0.72],
      [0.13, 0.88],
      [0.07, 1.02],
      [0.0, 1.10],
    ])
  );
  const khonRing = reg(new THREE.TorusGeometry(0.20, 0.02, 12, 28));
  const khonTip = reg(new THREE.ConeGeometry(0.065, 0.16, 16));

  // เรือไทย (Rua - Sturdy Thai Fortress)
  const ruaLathe = reg(
    makeLathe(
      [
        [0.0, 0.02],
        [0.33, 0.02],
        [0.33, 0.09],
        [0.28, 0.15],
        [0.25, 0.42],
        [0.29, 0.50],
        [0.29, 0.62],
        [0.18, 0.62],
        [0.18, 0.50],
        [0.0, 0.50],
      ],
      16
    )
  );

  // ขุน (Khun - Royal Thai Stupa/Chada Crown Spire)
  const khunLathe = reg(
    makeLathe([
      [0.0, 0.02],
      [0.37, 0.02],
      [0.37, 0.10],
      [0.30, 0.18],
      [0.24, 0.35],
      [0.18, 0.62],
      [0.26, 0.72],
      [0.21, 0.80],
      [0.24, 0.94],
      [0.17, 1.04],
      [0.13, 1.18],
      [0.07, 1.32],
      [0.0, 1.42],
    ])
  );
  const khunSpire = reg(new THREE.ConeGeometry(0.055, 0.24, 16));

  // =========================================================================
  // CHECKERS 8×8 (หมากฮอส) — Grooved Tournament Disc & Crowned Double-King
  // =========================================================================
  const checkerDiscLathe = reg(
    makeLathe(
      [
        [0.0, 0.02],
        [0.38, 0.02],
        [0.39, 0.05],
        [0.39, 0.15],
        [0.36, 0.18],
        [0.32, 0.18],
        [0.30, 0.155],
        [0.23, 0.155],
        [0.21, 0.175],
        [0.14, 0.175],
        [0.12, 0.155],
        [0.0, 0.155],
      ],
      36
    )
  );
  const checkerRimRing = reg(new THREE.TorusGeometry(0.34, 0.018, 12, 36));
  const checkerCrownStar = reg(new THREE.CylinderGeometry(0.11, 0.14, 0.04, 6));

  // =========================================================================
  // OTHELLO / REVERSI (โอเทลโล่) — Bi-Color Beveled Flipping Disc
  // =========================================================================
  const othelloHalfLathe = reg(
    makeLathe(
      [
        [0.0, 0.014],
        [0.385, 0.014],
        [0.385, 0.045],
        [0.345, 0.072],
        [0.0, 0.072],
      ],
      36
    )
  );
  const othelloEquatorBand = reg(new THREE.CylinderGeometry(0.392, 0.392, 0.028, 36));

  // =========================================================================
  // CARVED ROYAL STONE (หมากหนีบไทย / Lines of Action) — Domed Go-Style Stone + Inlaid Ring
  // =========================================================================
  const stoneLathe = reg(
    makeLathe(
      [
        [0.0, 0.02],
        [0.36, 0.02],
        [0.395, 0.07],
        [0.395, 0.14],
        [0.34, 0.21],
        [0.21, 0.255],
        [0.0, 0.268],
      ],
      36
    )
  );
  const stoneInlayRing = reg(new THREE.TorusGeometry(0.22, 0.015, 10, 32));
  const stoneCenterGem = reg(new THREE.CylinderGeometry(0.08, 0.095, 0.03, 18));

  const buildPiece = (
    type: UnifiedPieceCode,
    color: Color,
    materials: PieceMaterials
  ): THREE.Group => {
    const group = new THREE.Group();
    const bodyMat = color === 'w' ? materials.lightBody : materials.darkBody;
    const accentMat = materials.goldAccent;
    const feltMat = materials.feltBase;

    const addMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x = 0,
      y = 0,
      z = 0,
      rx = 0,
      ry = 0,
      rz = 0,
      castShadow = true,
      parent: THREE.Object3D = group
    ) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    if (type === 'p') {
      addMesh(feltPawn, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(pawnLathe, bodyMat);
      addMesh(pawnHead, bodyMat, 0, 0.58, 0);
      addMesh(biaRidge, accentMat, 0, 0.45, 0, Math.PI / 2, 0, 0);
    } else if (type === 'r') {
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(rookLathe, bodyMat);
      addMesh(ringRook, accentMat, 0, 0.72, 0, Math.PI / 2, 0, 0);
      addMesh(rookWellPlate, feltMat, 0, 0.72, 0, 0, 0, 0, false);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const r = 0.22;
        addMesh(
          rookMerlon,
          bodyMat,
          Math.cos(angle) * r,
          0.86,
          Math.sin(angle) * r,
          0,
          -angle + Math.PI / 2,
          0
        );
      }
    } else if (type === 'n' || type === 'mn') {
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(knightPedestal, bodyMat);
      addMesh(ringKnight, accentMat, 0, 0.29, 0, Math.PI / 2, 0, 0);
      addMesh(knightHead, bodyMat, 0, 0.27, -0.03);
      addMesh(knightMane, accentMat, 0, 0.27, -0.03);
      addMesh(knightBridle, accentMat, 0, 0.74, 0.22, Math.PI / 3, 0, 0);
      group.rotation.y = color === 'w' ? Math.PI : 0;
    } else if (type === 'b') {
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(bishopLathe, bodyMat);
      addMesh(ringBishop, accentMat, 0, 0.70, 0, Math.PI / 2, 0, 0);
      addMesh(bishopMitre, bodyMat, 0, 0.72, 0, 0, Math.PI / 6, 0);
      addMesh(bishopFinial, accentMat, 0, 1.21, 0);
    } else if (type === 'q') {
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(queenLathe, bodyMat);
      addMesh(ringQueen, accentMat, 0, 0.91, 0, Math.PI / 2, 0, 0);
      addMesh(ringQueen, accentMat, 0, 1.11, 0, Math.PI / 2, 0, 0);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const baseR = 0.22;
        const tipR = 0.27;
        const spike = addMesh(
          queenSpike,
          bodyMat,
          Math.cos(angle) * baseR,
          1.17,
          Math.sin(angle) * baseR
        );
        spike.rotation.order = 'YXZ';
        spike.rotation.y = -angle + Math.PI / 2;
        spike.rotation.x = 0.28;
        addMesh(queenPearl, accentMat, Math.cos(angle) * tipR, 1.255, Math.sin(angle) * tipR);
      }
      addMesh(queenFinial, accentMat, 0, 1.26, 0);
    } else if (type === 'k') {
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(kingLathe, bodyMat);
      addMesh(ringKing, accentMat, 0, 1.02, 0, Math.PI / 2, 0, 0);
      addMesh(ringKing, accentMat, 0, 1.27, 0, Math.PI / 2, 0, 0);
      addMesh(kingDomeCap, bodyMat, 0, 1.29, 0);
      addMesh(kingCross, accentMat, 0, 1.54, 0);
      // Crossed top bar so the cross reads from straight overhead too
      addMesh(kingCross, accentMat, 0, 1.54, 0, 0, Math.PI / 2, 0);
    } else if (type === 'mp') {
      // Makruk Bia (เบี้ยคว่ำ)
      addMesh(feltPawn, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(biaLathe, bodyMat);
      addMesh(biaRidge, bodyMat, 0, 0.25, 0, Math.PI / 2, 0, 0);
    } else if (type === 'mP') {
      // Makruk Bia Ngai (เบี้ยหงาย)
      addMesh(feltPawn, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(biaNgaiLathe, bodyMat);
      addMesh(biaNgaiRim, accentMat, 0, 0.24, 0, Math.PI / 2, 0, 0);
      addMesh(biaNgaiPearl, accentMat, 0, 0.22, 0);
    } else if (type === 'mm') {
      // Makruk Met (เม็ด)
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(metLathe, bodyMat);
      addMesh(ringBishop, accentMat, 0, 0.59, 0, Math.PI / 2, 0, 0);
      addMesh(metOrb, accentMat, 0, 0.74, 0);
    } else if (type === 'mc') {
      // Makruk Khon (โคน)
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(khonLathe, bodyMat);
      addMesh(khonRing, accentMat, 0, 0.62, 0, Math.PI / 2, 0, 0);
      addMesh(ringKnight, accentMat, 0, 0.88, 0, Math.PI / 2, 0, 0);
      addMesh(khonTip, accentMat, 0, 1.12, 0);
    } else if (type === 'mr') {
      // Makruk Rua (เรือไทย)
      addMesh(feltMed, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(ruaLathe, bodyMat);
      addMesh(ringRook, accentMat, 0, 0.51, 0, Math.PI / 2, 0, 0);
      addMesh(rookWellPlate, feltMat, 0, 0.51, 0, 0, 0, 0, false);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2;
        const r = 0.23;
        addMesh(
          rookMerlon,
          bodyMat,
          Math.cos(angle) * r,
          0.66,
          Math.sin(angle) * r,
          0,
          -angle + Math.PI / 2,
          0
        );
      }
    } else if (type === 'mk') {
      // Makruk Khun (ขุน)
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(khunLathe, bodyMat);
      addMesh(ringKing, accentMat, 0, 0.72, 0, Math.PI / 2, 0, 0);
      addMesh(ringQueen, accentMat, 0, 0.94, 0, Math.PI / 2, 0, 0);
      addMesh(ringBishop, accentMat, 0, 1.18, 0, Math.PI / 2, 0, 0);
      addMesh(khunSpire, accentMat, 0, 1.48, 0);
    } else if (type === 'cp') {
      // Checkers Man
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(checkerDiscLathe, bodyMat);
      addMesh(checkerRimRing, accentMat, 0, 0.165, 0, Math.PI / 2, 0, 0);
    } else if (type === 'ck') {
      // Checkers King (Double-Stack + Royal Gold Crown Band & Star)
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(checkerDiscLathe, bodyMat, 0, 0, 0);
      addMesh(checkerRimRing, accentMat, 0, 0.175, 0, Math.PI / 2, 0, 0);
      addMesh(checkerDiscLathe, bodyMat, 0, 0.165, 0);
      addMesh(checkerRimRing, accentMat, 0, 0.33, 0, Math.PI / 2, 0, 0);
      addMesh(checkerCrownStar, accentMat, 0, 0.34, 0);
    } else if (type === 'od') {
      // Othello Bi-Color Disc with dedicated flipPivot at y = 0.074
      const flipPivot = new THREE.Group();
      flipPivot.name = 'flipPivot';
      flipPivot.position.set(0, 0.074, 0);
      flipPivot.rotation.x = color === 'w' ? 0 : Math.PI;
      group.add(flipPivot);

      addMesh(othelloHalfLathe, materials.lightBody, 0, 0, 0, 0, 0, 0, true, flipPivot);
      addMesh(othelloHalfLathe, materials.darkBody, 0, 0, 0, Math.PI, 0, 0, true, flipPivot);
      addMesh(othelloEquatorBand, accentMat, 0, 0, 0, 0, 0, 0, true, flipPivot);
    } else if (type === 'st') {
      // Carved Royal Stone (Mak Neep / LOA)
      addMesh(feltLarge, feltMat, 0, 0.012, 0, 0, 0, 0, false);
      addMesh(stoneLathe, bodyMat);
      addMesh(stoneInlayRing, accentMat, 0, 0.242, 0, Math.PI / 2, 0, 0);
      addMesh(stoneCenterGem, accentMat, 0, 0.262, 0);
    }

    group.userData.pieceType = type;
    group.userData.pieceColor = color;
    return group;
  };

  return {
    buildPiece,
    dispose: () => {
      disposables.forEach((g) => g.dispose());
    },
  };
}
