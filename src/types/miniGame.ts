import type { GameId } from './boardGame.ts';

export type MiniGameId =
  | 'towerdefense'
  | 'connect4'
  | 'gomoku'
  | 'dotsboxes'
  | 'game2048'
  | 'memory'
  | 'minesweeper'
  | 'towerstack';

export type AnyGameId = GameId | MiniGameId;

export interface MiniGameMeta {
  id: MiniGameId;
  nameTh: string;
  subtitleTh: string;
  rulesSummaryTh: string;
  durationLabel: string;
  supportsTwoPlayer: boolean;
  scoreLabelTh: string;
  accentHex: string;
}

export const MINI_GAME_CATALOG: Record<MiniGameId, MiniGameMeta> = {
  towerdefense: {
    id: 'towerdefense',
    nameTh: 'Realm Defense 3D · ป้องกันป้อมแฟนตาซี',
    subtitleTh: '3D Tower Defense · แนว Watcher of Realms',
    rulesSummaryTh: 'วางฮีโร่ 4 สาย (พลธนู จอมเวท ปืนใหญ่ อัศวิน) บนแท่นหินรอบเส้นทางเพื่อป้องกันคริสตัลหลวงจากกองทัพมอนสเตอร์ 8 เวฟ อัปเกรดฮีโร่และปล่อยสกิลอุกกาบาตพิพากษา',
    durationLabel: '2–5 นาที',
    supportsTwoPlayer: false,
    scoreLabelTh: 'คะแนนสูงสุด',
    accentHex: '#a855f7',
  },
  connect4: {
    id: 'connect4',
    nameTh: 'Connect 4 · เรียง 4 ชนะ',
    subtitleTh: '3D Gravity Drop · แข่งกับ AI หรือ 2 คน',
    rulesSummaryTh: 'หยอดเหรียญ 3 มิติลงช่องตั้ง 7×6 ใครเรียงติดกันครบ 4 ตัวแนวตั้ง แนวนอน หรือทแยงก่อนชนะ',
    durationLabel: '1–3 นาที',
    supportsTwoPlayer: true,
    scoreLabelTh: 'จำนวนตา',
    accentHex: '#ef4444',
  },
  gomoku: {
    id: 'gomoku',
    nameTh: 'Gomoku · หมากเรียง 5',
    subtitleTh: '11×11 3D Stones · ดักทางเรียง 5',
    rulesSummaryTh: 'วางหมากขาวดำบนจุดตัดกระดานไม้ 11×11 ใครเรียงต่อเนื่อง 5 เม็ดในแนวใดก็ได้ก่อนชนะ',
    durationLabel: '2–5 นาที',
    supportsTwoPlayer: true,
    scoreLabelTh: 'จำนวนตา',
    accentHex: '#f59e0b',
  },
  dotsboxes: {
    id: 'dotsboxes',
    nameTh: 'Dots & Boxes · ลากเส้นยึดพื้นที่',
    subtitleTh: '4×4 3D Territory · ปิดกล่องได้เล่นต่อ',
    rulesSummaryTh: 'คลิกระหว่างเสาทองเหลืองเพื่อสร้างกำแพง ปิดช่องสี่เหลี่ยมครบ 4 ด้านเพื่อยึดพื้นที่และได้เดินต่อทันที',
    durationLabel: '2–4 นาที',
    supportsTwoPlayer: true,
    scoreLabelTh: 'พื้นที่ที่ยึดได้',
    accentHex: '#38bdf8',
  },
  game2048: {
    id: 'game2048',
    nameTh: '2048 3D · รวมลูกบาศก์',
    subtitleTh: '3D Sliding Cubes · ทำลายสถิติคะแนน',
    rulesSummaryTh: 'ใช้ปุ่มลูกศร WASD หรือปัดหน้าจอ เพื่อเลื่อนและรวมลูกบาศก์เลขเดียวกันให้ถึง 2048',
    durationLabel: '1–4 นาที',
    supportsTwoPlayer: false,
    scoreLabelTh: 'คะแนนสูงสุด',
    accentHex: '#fbbf24',
  },
  memory: {
    id: 'memory',
    nameTh: 'Memory Match 3D · จับคู่ไพ่',
    subtitleTh: '4×4 3D Royal Tiles · แข่งความจำ',
    rulesSummaryTh: 'คลิกพลิกแผ่นป้าย 3 มิติเพื่อจับคู่สัญลักษณ์ราชวงศ์ทั้ง 8 คู่ให้ครบโดยใช้ตาน้อยที่สุด',
    durationLabel: '30–90 วินาที',
    supportsTwoPlayer: false,
    scoreLabelTh: 'จำนวนครั้งที่เปิด',
    accentHex: '#c084fc',
  },
  minesweeper: {
    id: 'minesweeper',
    nameTh: 'Minesweeper 3D · กู้ระเบิด',
    subtitleTh: '8×8 3D Slate · ปักธงและวิเคราะห์ตัวเลข',
    rulesSummaryTh: 'คลิกเปิดแผ่นหิน 3 มิติเพื่ออ่านตัวเลขรอบข้าง และคลิกขวาหรือเปิดโหมดธงเพื่อมาร์กจุดระเบิดทั้ง 10 ลูก',
    durationLabel: '1–4 นาที',
    supportsTwoPlayer: false,
    scoreLabelTh: 'เวลา (วินาที)',
    accentHex: '#34d399',
  },
  towerstack: {
    id: 'towerstack',
    nameTh: 'Tower Stack 3D · ต่อหอคอย',
    subtitleTh: 'Precision 3D Timing · กดวางจังหวะแม่นยำ',
    rulesSummaryTh: 'คลิกหรือกด Spacebar เพื่อปล่อยแท่นหินให้ซ้อนกันเป๊ะที่สุด ส่วนที่เกินจะถูกตัดทิ้งทันที',
    durationLabel: '30–60 วินาที',
    supportsTwoPlayer: false,
    scoreLabelTh: 'ชั้นสูงสุด',
    accentHex: '#fb7185',
  },
};

export const MINI_GAME_ORDER: MiniGameId[] = [
  'towerdefense',
  'connect4',
  'gomoku',
  'dotsboxes',
  'game2048',
  'memory',
  'minesweeper',
  'towerstack',
];

const MINI_BEST_STORAGE_KEY = 'seenwingoo_mini_best_v1';

export type MiniBestScores = Partial<Record<MiniGameId, number>>;

export function loadMiniGameBestScores(): MiniBestScores {
  try {
    const raw = localStorage.getItem(MINI_BEST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as MiniBestScores) : {};
  } catch {
    return {};
  }
}

export function saveMiniGameBestScore(
  id: MiniGameId,
  score: number,
  lowerIsBetter = false
): MiniBestScores {
  const current = loadMiniGameBestScores();
  const prev = current[id];
  const improved =
    prev === undefined || (lowerIsBetter ? score < prev : score > prev);
  if (improved) {
    current[id] = score;
    try {
      localStorage.setItem(MINI_BEST_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // ignore
    }
  }
  return current;
}
