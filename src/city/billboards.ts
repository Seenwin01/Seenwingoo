/**
 * Billboards and hanging signs for shophouse upper floors, drawn on canvas.
 * Every brand here is invented for the game (cat-themed, in Thai with a line of English) — no real shop,
 * company or trademark names.
 */
import * as THREE from 'three';

/** [Thai name, small line, background, text colour, accent] — horizontal boards, 512×256 each */
export const ADS: Array<[string, string, string, string, string]> = [
  ['ห้างทอง แมวทอง', 'ทองคำแท้ 96.5%', '#b3121c', '#ffd54a', '#ffd54a'],
  ['แมวโฟน', 'มือถือ ผ่อน 0% 10 เดือน', '#1565c0', '#ffffff', '#ffeb3b'],
  ['ข้าวหอมแมวน้อย', 'หอม นุ่ม อร่อยทุกคำ', '#2e7d32', '#ffffff', '#fff59d'],
  ['เหมียวฟาร์มา', 'ร้านยา · เภสัชกรประจำร้าน', '#ffffff', '#1b7f4a', '#1b7f4a'],
  ['กาแฟเหมียวดอย', 'คั่วสดจากดอยเหนือ', '#4e342e', '#f3e2c7', '#e0a458'],
  ['คลินิกฟัน ยิ้มแมว', 'จัดฟัน · ขูดหินปูน', '#e3f2fd', '#0d47a1', '#29b6f6'],
  ['โรงแรมแมวหลับ', 'ห้องว่าง · ใจกลางเมือง', '#4a148c', '#ffffff', '#ce93d8'],
  ['ประกันเก้าชีวิต', 'อุ่นใจทุกการเดินทาง', '#ef6c00', '#ffffff', '#fff3e0'],
  ['ปุ๋ยตราแมวเขียว', 'ต้นโต ผลดก', '#f9a825', '#1b5e20', '#1b5e20'],
  ['สถาบันแมวฉลาด', 'กวดวิชา ม.1–ม.6', '#fffde7', '#c62828', '#c62828'],
  ['ร้านแว่น ตาแมว', 'ตรวจสายตาฟรี', '#212121', '#ffffff', '#ff5252'],
  ['ชาไข่มุกเหมียว', 'หวานน้อยได้ · เปิดถึงดึก', '#f8bbd0', '#6a1b4d', '#ad1457'],
];
/** vertical blade signs, 128×512 each: [big characters, small Thai line, background, text] */
export const BLADES: Array<[string, string, string, string]> = [
  ['金', 'ห้างทอง', '#c62828', '#ffd54a'],
  ['福', 'โชคดี', '#b71c1c', '#ffe082'],
  ['茶', 'ใบชา', '#1b5e20', '#fff8e1'],
  ['藥', 'ขายยา', '#0d47a1', '#ffffff'],
];

function wrapFit(g: CanvasRenderingContext2D, txt: string, max: number, px: number, weight: number, family: string) {
  let s = px;
  g.font = `${weight} ${s}px ${family}`;
  while (g.measureText(txt).width > max && s > 14) { s -= 2; g.font = `${weight} ${s}px ${family}`; }
}
const THAI = '"Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif';

/** one atlas: 12 boards (4 × 3 of 512×256) on top, the 4 blades (128×512) in the strip below */
export function adAtlas(): { tex: THREE.CanvasTexture; adUV: (i: number) => [number, number, number, number]; bladeUV: (i: number) => [number, number, number, number] } {
  const W = 2048, H = 768 + 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  ADS.forEach(([th, line, bg, fg, acc], i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 256;
    g.fillStyle = bg; g.fillRect(x, y, 512, 256);
    // a simple graphic band and a cat-ear logo so boards read as designed, not as plain text
    g.fillStyle = acc; g.globalAlpha = 0.9; g.fillRect(x, y + 196, 512, 14); g.globalAlpha = 1;
    g.beginPath(); g.moveTo(x + 40, y + 120); g.lineTo(x + 58, y + 62); g.lineTo(x + 80, y + 98); g.lineTo(x + 104, y + 62); g.lineTo(x + 122, y + 120); g.arc(x + 81, y + 120, 41, 0, Math.PI); g.closePath();
    g.fillStyle = acc; g.fill();
    g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'middle';
    wrapFit(g, th, 340, 64, 800, THAI); g.fillText(th, x + 146, y + 88);
    wrapFit(g, line, 340, 30, 600, THAI); g.fillText(line, x + 148, y + 152);
    // sun-faded edges and a little grime
    const grd = g.createLinearGradient(0, y, 0, y + 256); grd.addColorStop(0, 'rgba(255,255,255,0.06)'); grd.addColorStop(1, 'rgba(0,0,0,0.18)');
    g.fillStyle = grd; g.fillRect(x, y, 512, 256);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 8; g.strokeRect(x + 4, y + 4, 504, 248);
  });
  BLADES.forEach(([big, small, bg, fg], i) => {
    const x = i * 128, y = 768;
    g.fillStyle = bg; g.fillRect(x, y, 128, 512);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, 112, 496);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 96px "Noto Serif CJK SC", "Songti SC", serif`; g.fillText(big, x + 64, y + 150);
    g.font = `700 30px ${THAI}`;
    [...small].reduce<string[]>((rows, ch) => { const last = rows[rows.length - 1]; if (last !== undefined && /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/.test(ch)) rows[rows.length - 1] = last + ch; else rows.push(ch); return rows; }, [])
      .forEach((ch, k) => g.fillText(ch, x + 64, y + 270 + k * 34));
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const adUV = (i: number): [number, number, number, number] => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 256;
    return [x / W, 1 - (y + 256) / H, (x + 512) / W, 1 - y / H];
  };
  const bladeUV = (i: number): [number, number, number, number] => [(i * 128) / W, 1 - (768 + 512) / H, ((i + 1) * 128) / W, 1 - 768 / H];
  return { tex, adUV, bladeUV };
}
