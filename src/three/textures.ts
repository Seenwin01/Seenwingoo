import * as THREE from 'three';
import type { Color } from 'chess.js';
import type { UnifiedPieceCode } from '../types/boardGame';

function createWoodCanvas(
  baseHex: string,
  grainHex1: string,
  grainHex2: string,
  seed: number,
  size = 512
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Organic wood fibers & knots
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin(y * 0.045 + seed) * 14 + Math.cos(y * 0.015) * 8;
    ctx.strokeStyle = rand() > 0.5 ? grainHex1 : grainHex2;
    ctx.globalAlpha = 0.06 + rand() * 0.14;
    ctx.lineWidth = 1 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      size * 0.33,
      y + wave * 0.6,
      size * 0.66,
      y - wave * 0.5,
      size,
      y + (rand() - 0.5) * 6
    );
    ctx.stroke();
  }

  // Subtle fine pores
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 26;
    ctx.fillStyle = grainHex2;
    ctx.fillRect(x, y, len, 1);
  }

  ctx.globalAlpha = 1;
  return canvas;
}

function createMarbleCanvas(
  baseHex: string,
  veinHex1: string,
  veinHex2: string,
  seed: number,
  size = 512
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Soft cloudy mineral patches
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 60 + rand() * 140;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
    grad.addColorStop(0, veinHex1);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Diagonal mineral veins
  for (let v = 0; v < 10; v++) {
    let x = rand() * size;
    let y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = v % 3 === 0 ? veinHex2 : veinHex1;
    ctx.lineWidth = 0.6 + rand() * 1.8;
    ctx.globalAlpha = 0.14 + rand() * 0.18;

    const steps = 16;
    for (let k = 0; k < steps; k++) {
      x += (rand() - 0.25) * 44;
      y += (rand() - 0.35) * 44;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  return canvas;
}

export function createBoardTextures(maxAnisotropy: number) {
  const mkTex = (canvas: HTMLCanvasElement, repeat = 1) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  const mapleTex = mkTex(createWoodCanvas('#dfc496', '#c6a26b', '#a8814a', 101));
  const walnutTex = mkTex(createWoodCanvas('#5a3520', '#3d2011', '#271309', 203));
  const mahoganyTex = mkTex(createWoodCanvas('#3b1a12', '#260e09', '#58281b', 307), 2);
  const ivoryPieceTex = mkTex(createWoodCanvas('#efe5d0', '#dfd0b3', '#cbb792', 409));
  const ebonyPieceTex = mkTex(createWoodCanvas('#222022', '#141315', '#322d2d', 503));

  const whiteMarbleTex = mkTex(createMarbleCanvas('#eeece6', '#cfc9be', '#9f998e', 607));
  const blackMarbleTex = mkTex(createMarbleCanvas('#20242a', '#39404a', '#c9a66b', 709));

  const emeraldLightTex = mkTex(createWoodCanvas('#e7dec9', '#d2c6ab', '#bcae90', 811));
  const emeraldDarkTex = mkTex(createWoodCanvas('#184836', '#0e2e22', '#26614a', 919));

  const royalGoldLightTex = mkTex(createMarbleCanvas('#f5e6bd', '#e5c77e', '#fff6dc', 1013));
  const royalGoldDarkTex = mkTex(createMarbleCanvas('#654516', '#8a6220', '#e3b95c', 1109));

  const obsidianLightTex = mkTex(createMarbleCanvas('#4b515e', '#656d7d', '#8e97a8', 1201));
  const obsidianDarkTex = mkTex(createMarbleCanvas('#14171f', '#212633', '#3b4254', 1307));

  const frozenLightTex = mkTex(createMarbleCanvas('#e0f0ff', '#bad8f5', '#ffffff', 1409));
  const frozenDarkTex = mkTex(createMarbleCanvas('#1d4b75', '#2c689e', '#8ec5f7', 1511));

  const jadeLightTex = mkTex(createMarbleCanvas('#dff2e8', '#b7dec9', '#f5fff9', 1607));
  const jadeDarkTex = mkTex(createMarbleCanvas('#16543d', '#247858', '#68b895', 1709));
  const crimsonPieceTex = mkTex(createMarbleCanvas('#b82838', '#df5262', '#70121e', 1811));
  const goldMetalTex = mkTex(createMarbleCanvas('#f2cd6d', '#ffe7a3', '#bd8f2c', 1907));

  return {
    mapleTex,
    walnutTex,
    mahoganyTex,
    ivoryPieceTex,
    ebonyPieceTex,
    whiteMarbleTex,
    blackMarbleTex,
    emeraldLightTex,
    emeraldDarkTex,
    royalGoldLightTex,
    royalGoldDarkTex,
    obsidianLightTex,
    obsidianDarkTex,
    frozenLightTex,
    frozenDarkTex,
    jadeLightTex,
    jadeDarkTex,
    crimsonPieceTex,
    goldMetalTex,
  };
}

export function createCoordTexture(label: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#d4b46a';
  ctx.font = '600 66px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(256, 256, 40, 256, 256, 250);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlowParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.3, 'rgba(255, 235, 175, 0.85)');
  grad.addColorStop(0.7, 'rgba(212, 165, 65, 0.25)');
  grad.addColorStop(1, 'rgba(212, 165, 65, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const PIECE_BADGE_META: Record<
  UnifiedPieceCode,
  { glyph: string; label: string; skip?: boolean }
> = {
  k: { glyph: '♔', label: 'คิง K' },
  q: { glyph: '♕', label: 'ควีน Q' },
  r: { glyph: '♖', label: 'เรือ R' },
  b: { glyph: '♗', label: 'บิชอป B' },
  n: { glyph: '♘', label: 'ม้า N' },
  p: { glyph: '♙', label: 'เบี้ย P' },
  mk: { glyph: '♔', label: 'ขุน' },
  mm: { glyph: '◆', label: 'เม็ด' },
  mc: { glyph: '▲', label: 'โคน' },
  mr: { glyph: '♖', label: 'เรือ' },
  mn: { glyph: '♘', label: 'ม้า' },
  mp: { glyph: '●', label: 'เบี้ย' },
  mP: { glyph: '✦', label: 'หงาย' },
  cp: { glyph: '◎', label: 'หมาก' },
  ck: { glyph: '♛', label: 'ฮอส' },
  od: { glyph: '', label: '', skip: true },
  st: { glyph: '', label: '', skip: true },
};

export function shouldShowTopBadge(type: UnifiedPieceCode): boolean {
  return !PIECE_BADGE_META[type]?.skip;
}

export function createTopPieceBadgeTexture(
  type: UnifiedPieceCode,
  color: Color,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const meta = PIECE_BADGE_META[type] ?? { glyph: '●', label: '' };
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;
  const radius = 114;

  // Disc background: high-contrast Cream Ivory (white) vs Deep Obsidian (black)
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color === 'w' ? '#fbf5e6' : '#181c24';
  ctx.fill();

  // Outer brass ring
  ctx.lineWidth = 14;
  ctx.strokeStyle = color === 'w' ? '#b88e2e' : '#e0b857';
  ctx.stroke();

  // Inner subtle contrast ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 14, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = color === 'w' ? 'rgba(40,28,12,0.28)' : 'rgba(245,210,122,0.38)';
  ctx.stroke();

  // Piece Glyph
  const fg = color === 'w' ? '#1c1813' : '#f8da84';
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 98px system-ui, "Segoe UI Symbol", "Apple Symbols", sans-serif';
  ctx.fillText(meta.glyph, cx, cy - 18);

  // Thai / Short Label underneath
  if (meta.label) {
    ctx.font = 'bold 42px system-ui, "Noto Sans Thai", sans-serif';
    ctx.fillStyle = color === 'w' ? '#3d2a0d' : '#f3efe6';
    ctx.fillText(meta.label, cx, cy + 58);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
