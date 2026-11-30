import type {
  AchievementDef,
  BossOpponentDef,
  ChessPuzzleDef,
  DailyQuestDef,
  RankTier,
  SeasonTierDef,
  SkinCatalogItem,
} from '../types/progression.ts';

export const RANK_TIERS: RankTier[] = [
  {
    id: 'bronze',
    nameEn: 'Bronze',
    nameTh: 'ทหารฝึกหัด',
    minRating: 0,
    maxRating: 799,
    accentHex: '#cd7f32',
    emblem: '♟',
  },
  {
    id: 'silver',
    nameEn: 'Silver',
    nameTh: 'อัศวิน',
    minRating: 800,
    maxRating: 999,
    accentHex: '#c0c7d1',
    emblem: '♞',
  },
  {
    id: 'gold',
    nameEn: 'Gold',
    nameTh: 'ผู้พิทักษ์',
    minRating: 1000,
    maxRating: 1199,
    accentHex: '#f5c542',
    emblem: '♜',
  },
  {
    id: 'platinum',
    nameEn: 'Platinum',
    nameTh: 'แม่ทัพ',
    minRating: 1200,
    maxRating: 1399,
    accentHex: '#38bdf8',
    emblem: '♝',
  },
  {
    id: 'diamond',
    nameEn: 'Diamond',
    nameTh: 'ขุนศึก',
    minRating: 1400,
    maxRating: 1599,
    accentHex: '#818cf8',
    emblem: '♛',
  },
  {
    id: 'master',
    nameEn: 'Master',
    nameTh: 'ราชัน',
    minRating: 1600,
    maxRating: 1799,
    accentHex: '#f472b6',
    emblem: '♚',
  },
  {
    id: 'grandmaster',
    nameEn: 'Grandmaster',
    nameTh: 'จักรพรรดิ',
    minRating: 1800,
    maxRating: 1999,
    accentHex: '#fb7185',
    emblem: '♔',
  },
  {
    id: 'legend',
    nameEn: 'Legend',
    nameTh: 'ราชันในตำนาน',
    minRating: 2000,
    maxRating: null,
    accentHex: '#fbbf24',
    emblem: '👑',
  },
];

export function getRankForRating(rating: number): RankTier {
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (rating >= RANK_TIERS[i].minRating) {
      return RANK_TIERS[i];
    }
  }
  return RANK_TIERS[0];
}

export function xpNeededForLevel(level: number): number {
  return 120 + Math.max(0, level - 1) * 45;
}

export function computeLevelProgress(totalXp: number): {
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progressPct: number;
} {
  let remaining = Math.max(0, Math.floor(totalXp));
  let level = 1;
  while (remaining >= xpNeededForLevel(level) && level < 500) {
    remaining -= xpNeededForLevel(level);
    level++;
  }
  const xpForNextLevel = xpNeededForLevel(level);
  const progressPct = Math.min(100, Math.round((remaining / xpForNextLevel) * 100));
  return {
    level,
    xpIntoLevel: remaining,
    xpForNextLevel,
    progressPct,
  };
}

export const SKIN_CATALOG: SkinCatalogItem[] = [
  {
    skinKey: 'board:walnut',
    kind: 'board',
    targetId: 'walnut',
    nameTh: 'กระดานวอลนัทคลาสสิก',
    nameEn: 'Classic Walnut',
    descriptionTh: 'ไม้เมเปิลและวอลนัทขัดเงามาตรฐานทัวร์นาเมนต์',
    rarity: 'Common',
    priceCoins: 0,
    swatchPrimary: '#d8b98a',
    swatchSecondary: '#5b3621',
  },
  {
    skinKey: 'board:marble',
    kind: 'board',
    targetId: 'marble',
    nameTh: 'กระดานหินอ่อนอิตาลี',
    nameEn: 'Italian Marble',
    descriptionTh: 'หินอ่อนขาวคาราราตัดสลับแกรนิตดำลายเส้นทอง',
    rarity: 'Common',
    priceCoins: 0,
    swatchPrimary: '#eceae4',
    swatchSecondary: '#26292e',
  },
  {
    skinKey: 'board:emerald',
    kind: 'board',
    targetId: 'emerald',
    nameTh: 'กระดานมรกตทัวร์นาเมนต์',
    nameEn: 'Tournament Emerald',
    descriptionTh: 'พื้นผิวมรกตเข้มลดแสงสะท้อนเพื่อการแข่งขันจริงจัง',
    rarity: 'Common',
    priceCoins: 0,
    swatchPrimary: '#e3dac4',
    swatchSecondary: '#1c4d3a',
  },
  {
    skinKey: 'board:royal_gold',
    kind: 'board',
    targetId: 'royal_gold',
    nameTh: 'กระดานราชวังทองคำ',
    nameEn: 'Royal Gold Palace',
    descriptionTh: 'งาช้างเคลือบเงาสลับบรอนซ์ทองคำหรูหราประจำซีซั่น 01',
    rarity: 'Epic',
    priceCoins: 1200,
    swatchPrimary: '#f2dea3',
    swatchSecondary: '#5f4318',
    seasonExclusive: true,
  },
  {
    skinKey: 'board:frozen_empire',
    kind: 'board',
    targetId: 'frozen_empire',
    nameTh: 'กระดานจักรวรรดิเหมันต์',
    nameEn: 'Frozen Empire',
    descriptionTh: 'ผลึกน้ำแข็งคริสตัลสลับไพลินเข้มแสงสะท้อนเย็นตา',
    rarity: 'Epic',
    priceCoins: 1500,
    swatchPrimary: '#dbeeff',
    swatchSecondary: '#1f4e79',
  },
  {
    skinKey: 'board:dark_kingdom',
    kind: 'board',
    targetId: 'dark_kingdom',
    nameTh: 'กระดานอาณาจักรออบซิเดียน',
    nameEn: 'Dark Kingdom Obsidian',
    descriptionTh: 'หินภูเขาไฟดำขลับตัดโลหะเงินรมดำแห่งจอมทัพ',
    rarity: 'Legendary',
    priceCoins: 2400,
    swatchPrimary: '#494e5a',
    swatchSecondary: '#14171f',
  },
  {
    skinKey: 'piece:classic_staunton',
    kind: 'piece',
    targetId: 'classic_staunton',
    nameTh: 'ชุดหมากงาช้าง & ไม้มะเกลือ',
    nameEn: 'Classic Staunton',
    descriptionTh: 'หมากทรงสตอนตันมาตรฐานโลก เคลือบเงาธรรมชาติ',
    rarity: 'Common',
    priceCoins: 0,
    swatchPrimary: '#f6eedb',
    swatchSecondary: '#352c28',
  },
  {
    skinKey: 'piece:jade_dynasty',
    kind: 'piece',
    targetId: 'jade_dynasty',
    nameTh: 'ชุดหมากหยกจักรพรรดิ',
    nameEn: 'Jade Dynasty',
    descriptionTh: 'หมากหยกขาวนมและหยกเขียวมรกตเงางามประดับขอบทอง',
    rarity: 'Rare',
    priceCoins: 900,
    swatchPrimary: '#e3f4ec',
    swatchSecondary: '#19543e',
  },
  {
    skinKey: 'piece:imperial_gold',
    kind: 'piece',
    targetId: 'imperial_gold',
    nameTh: 'ชุดหมากทองคำ & เงินบริสุทธิ์',
    nameEn: 'Imperial Gold & Silver',
    descriptionTh: 'โลหะทองคำ 24K ปะทะโลหะเงินไทเทเนียมสะท้อนแสง 3D',
    rarity: 'Epic',
    priceCoins: 1400,
    swatchPrimary: '#f6d379',
    swatchSecondary: '#4c586b',
    seasonExclusive: true,
  },
  {
    skinKey: 'piece:crimson_king',
    kind: 'piece',
    targetId: 'crimson_king',
    nameTh: 'ชุดหมากราชันชาดออบซิเดียน',
    nameEn: 'Crimson King',
    descriptionTh: 'หมากแดงทับทิมราชวงศ์ปะทะออบซิเดียนดำขลับระดับตำนาน',
    rarity: 'Mythic',
    priceCoins: 2800,
    swatchPrimary: '#b92b3a',
    swatchSecondary: '#191b22',
  },
];

export const DAILY_QUESTS: DailyQuestDef[] = [
  {
    id: 'q_play_3',
    titleTh: 'ลงสนามฝึกปรือ',
    descriptionTh: 'เล่นเกมกระดานให้จบ 3 กระดาน (แพ้หรือชนะก็ได้)',
    metric: 'dailyGames',
    target: 3,
    rewardXp: 100,
    rewardCoins: 60,
  },
  {
    id: 'q_win_2',
    titleTh: 'ผู้พิชิตประจำวัน',
    descriptionTh: 'คว้าชัยชนะ 2 เกมในโหมดใดก็ได้',
    metric: 'dailyWins',
    target: 2,
    rewardXp: 150,
    rewardCoins: 100,
  },
  {
    id: 'q_puzzle_2',
    titleTh: 'ถอดรหัสกลยุทธ์',
    descriptionTh: 'แก้โจทย์รุกฆาตประจำวันสำเร็จ 2 ข้อ',
    metric: 'dailyPuzzles',
    target: 2,
    rewardXp: 80,
    rewardCoins: 70,
  },
  {
    id: 'q_ai_1',
    titleTh: 'ท้าประลองบอสหรือ AI',
    descriptionTh: 'เล่นโหมด AI หรือ บอสอาณาจักร อย่างน้อย 1 เกม',
    metric: 'dailyAiGames',
    target: 1,
    rewardXp: 70,
    rewardCoins: 50,
  },
  {
    id: 'q_online_1',
    titleTh: 'ดวลกลยุทธ์กับผู้เล่นอื่น',
    descriptionTh: 'เล่นโหมดออนไลน์ หรือ เล่นกับเพื่อน 2 คน 1 เกม',
    metric: 'dailyOnlineGames',
    target: 1,
    rewardXp: 100,
    rewardCoins: 80,
  },
  {
    id: 'q_all_bonus',
    titleTh: 'โบนัสครบทุกภารกิจประจำวัน',
    descriptionTh: 'รับรางวัลโบนัสใหญ่เมื่อเคลียร์ภารกิจครบ 5 ข้อข้างต้น',
    metric: 'all',
    target: 5,
    rewardXp: 250,
    rewardCoins: 500,
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'ach_first_blood',
    titleTh: 'ชัยชนะแรกแห่งอาณาจักร',
    descriptionTh: 'คว้าชัยชนะเกมแรกในโหมดใดก็ได้',
    unlockTitleReward: 'อัศวินหน้าใหม่',
    rewardCoins: 100,
    check: (p) => p.wins >= 1,
  },
  {
    id: 'ach_streak_3',
    titleTh: 'ขุนศึกไร้พ่าย 3 ตาซ้อน',
    descriptionTh: 'ชนะต่อเนื่องครบ 3 กระดานติดกัน',
    unlockTitleReward: 'ขุนศึกผู้ไร้พ่าย',
    rewardCoins: 200,
    check: (p) => p.winStreak >= 3,
  },
  {
    id: 'ach_tactician',
    titleTh: 'จอมปราชญ์แก้กลศึก',
    descriptionTh: 'ไขโจทย์รุกฆาตสำเร็จสะสมครบ 3 ข้อ',
    unlockTitleReward: 'จอมปราชญ์กลยุทธ์',
    rewardCoins: 180,
    check: (p) => p.puzzlesSolved >= 3,
  },
  {
    id: 'ach_gold_rank',
    titleTh: 'ก้าวสู่ระดับผู้พิทักษ์ทองคำ',
    descriptionTh: 'ไต่อันดับ Rating แตะ 1,000 คะแนนขึ้นไป',
    unlockTitleReward: 'ผู้พิทักษ์ทองคำ',
    rewardCoins: 250,
    check: (p) => p.rating >= 1000,
  },
  {
    id: 'ach_collector',
    titleTh: 'นักสะสมคลังหลวง',
    descriptionTh: 'ปลดล็อกสกินกระดานหรือหมากครบ 5 ชิ้น',
    unlockTitleReward: 'ขุนคลังหลวง',
    rewardCoins: 220,
    check: (p) => p.unlockedSkins.length >= 5,
  },
  {
    id: 'ach_veteran_10',
    titleTh: 'ขุนพลสิบสมรภูมิ',
    descriptionTh: 'ลงแข่งขันครบ 10 เกมในทุกโหมด',
    unlockTitleReward: 'ขุนพลสิบสมรภูมิ',
    rewardCoins: 200,
    check: (p) => p.gamesPlayed >= 10,
  },
];

export const SEASON_01_TIERS: SeasonTierDef[] = [
  { level: 1, freeRewardLabel: '+100 Royal Coins', freeCoins: 100, passRewardLabel: '+250 Royal Coins', passCoins: 250 },
  { level: 2, freeRewardLabel: '+120 Royal Coins', freeCoins: 120, passRewardLabel: '+300 Royal Coins', passCoins: 300 },
  { level: 3, freeRewardLabel: '+150 Royal Coins', freeCoins: 150, passRewardLabel: 'ปลดล็อก: หมากหยกจักรพรรดิ', passCoins: 150, passUnlockSkin: 'piece:jade_dynasty' },
  { level: 4, freeRewardLabel: '+150 Royal Coins', freeCoins: 150, passRewardLabel: '+350 Royal Coins', passCoins: 350 },
  { level: 5, freeRewardLabel: '+200 Royal Coins', freeCoins: 200, passRewardLabel: 'ปลดล็อก: กระดานราชวังทองคำ', passCoins: 200, passUnlockSkin: 'board:royal_gold' },
  { level: 6, freeRewardLabel: '+200 Royal Coins', freeCoins: 200, passRewardLabel: '+400 Royal Coins', passCoins: 400 },
  { level: 7, freeRewardLabel: '+250 Royal Coins', freeCoins: 250, passRewardLabel: 'ปลดล็อก: หมากทองคำจักรพรรดิ', passCoins: 250, passUnlockSkin: 'piece:imperial_gold' },
  { level: 8, freeRewardLabel: '+250 Royal Coins', freeCoins: 250, passRewardLabel: '+500 Royal Coins', passCoins: 500 },
  { level: 9, freeRewardLabel: '+300 Royal Coins', freeCoins: 300, passRewardLabel: 'ปลดล็อก: กระดานจักรวรรดิเหมันต์', passCoins: 300, passUnlockSkin: 'board:frozen_empire' },
  { level: 10, freeRewardLabel: '+500 Royal Coins', freeCoins: 500, passRewardLabel: 'ชุดราชันชาด + ฉายาซีซั่น 01', passCoins: 800, passUnlockSkin: 'piece:crimson_king', passTitleReward: 'ราชันแห่งซีซั่น 01' },
];

export const BOSS_OPPONENTS: BossOpponentDef[] = [
  {
    id: 'boss_iron',
    nameTh: 'ขุนพลเหล็กกล้า (Iron Vanguard)',
    titleTh: 'ผู้เฝ้าประตูอาณาจักร',
    ratingLabel: 950,
    difficulty: 'beginner',
    gameId: 'chess',
    rewardXp: 120,
    rewardCoins: 120,
    tauntTh: 'ผ่านแนวป้องกันเบี้ยของข้าให้ได้ก่อน ค่อยคิดบุกปราสาท!',
    accentHex: '#94a3b8',
  },
  {
    id: 'boss_obsidian',
    nameTh: 'แม่ทัพมังกรทมิฬ (Obsidian Dragon)',
    titleTh: 'จอมทัพหมากรุกไทย & สากล',
    ratingLabel: 1250,
    difficulty: 'intermediate',
    gameId: 'makruk',
    rewardXp: 180,
    rewardCoins: 180,
    tauntTh: 'ระวังการประสานกำลังโคนและเรือของข้าในกระดานหมากรุกไทย',
    accentHex: '#f59e0b',
  },
  {
    id: 'boss_frost',
    nameTh: 'จักรพรรดินีเหมันต์ (Frost Empress)',
    titleTh: 'ราชินีแห่งกลยุทธ์ไร้ช่องโหว่',
    ratingLabel: 1580,
    difficulty: 'grandmaster',
    gameId: 'chess',
    rewardXp: 260,
    rewardCoins: 260,
    tauntTh: 'ทุกตาเดินที่ประมาท จะถูกสวนกลับด้วยหมากรุกฆาตอย่างเยือกเย็น',
    accentHex: '#38bdf8',
  },
  {
    id: 'boss_sovereign',
    nameTh: 'ราชันทองคำนิรันดร์ (Eternal Sovereign)',
    titleTh: 'บอสสูงสุดแห่งซีซั่น 01',
    ratingLabel: 1850,
    difficulty: 'grandmaster',
    gameId: 'chess960',
    rewardXp: 350,
    rewardCoins: 380,
    tauntTh: 'พิสูจน์ฝีมือบนกระดานสุ่ม Chess960 ที่จำสูตรเปิดเกมไม่ได้!',
    accentHex: '#fbbf24',
  },
];

export const DAILY_PUZZLES: ChessPuzzleDef[] = [
  {
    id: 'pz_backrank_1',
    titleTh: 'รุกฆาตแถวหลัง (Back Rank Mate)',
    difficultyTh: 'ระดับต้น',
    hintTh: 'ส่งเรือขึ้นไปแถว 8 เพื่อปิดทางหนีคิงดำที่ติดเบี้ยตัวเอง',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    solutionLine: [{ from: 'd1', to: 'd8' }],
    rewardXp: 40,
    rewardCoins: 35,
  },
  {
    id: 'pz_scholars_1',
    titleTh: 'กลยุทธ์ควีนประสานบิชอป (Scholar Strike)',
    difficultyTh: 'ระดับต้น',
    hintTh: 'บิชอป c4 เล็งจุดอ่อน f7 อยู่แล้ว ใช้ควีนกินตัดเกมได้ทันที',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    solutionLine: [{ from: 'h5', to: 'f7' }],
    rewardXp: 40,
    rewardCoins: 35,
  },
  {
    id: 'pz_smothered_1',
    titleTh: 'อัศวินปิดชีพในมุมอับ (Smothered Mate)',
    difficultyTh: 'ระดับกลาง',
    hintTh: 'ม้าสามารถกระโดดรุกคิงที่ถูกล้อมด้วยเรือและเบี้ยของตัวเอง',
    fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
    solutionLine: [{ from: 'g5', to: 'f7' }],
    rewardXp: 55,
    rewardCoins: 50,
  },
  {
    id: 'pz_arabian_1',
    titleTh: 'ค่ายกลอาหรับ (Arabian Mate)',
    difficultyTh: 'ระดับกลาง',
    hintTh: 'ใช้ม้า f6 คอยคุ้มกันช่อง g8 และ h7 แล้วนำเรือเข้าประชิดคิง',
    fen: '7k/R7/5N2/8/8/8/8/6K1 w - - 0 1',
    solutionLine: [{ from: 'a7', to: 'h7' }],
    rewardXp: 55,
    rewardCoins: 50,
  },
  {
    id: 'pz_deflection_2',
    titleTh: 'สังเวยควีนทะลวงแถวหลัง (2 ตารุกฆาต)',
    difficultyTh: 'ระดับสูง',
    hintTh: 'ส่งควีนบุกกินเรือ d8 เพื่อล่อเรือ c8 ออกมา แล้วให้เรือ d1 ปิดบัญชี',
    fen: '2rr2k1/5ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 1',
    solutionLine: [
      { from: 'd2', to: 'd8', replyFrom: 'c8', replyTo: 'd8' },
      { from: 'd1', to: 'd8' },
    ],
    rewardXp: 85,
    rewardCoins: 75,
  },
];
