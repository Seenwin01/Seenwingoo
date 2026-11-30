import { useEffect, useState } from 'react';
import { Play, Users, Cpu, Link2, Check, RotateCcw } from 'lucide-react';
import type {
  AIDifficulty,
  BoardTheme,
  GameConfig,
  GameMode,
  PlayerSideChoice,
  TimeControlKey,
} from '../types/chess';
import { BOARD_THEMES, TIME_CONTROLS } from '../types/chess';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleOverlayProps {
  config: GameConfig;
  hasSavedMatch: boolean;
  savedMovesCount: number;
  onChangeConfig: (next: GameConfig) => void;
  onStartGame: () => void;
  onResumeGame: () => void;
  onCopyAppLink: () => void;
}

export function TitleOverlay({
  config,
  hasSavedMatch,
  savedMovesCount,
  onChangeConfig,
  onStartGame,
  onResumeGame,
  onCopyAppLink,
}: TitleOverlayProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT') return;
        e.preventDefault();
        onStartGame();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartGame]);

  const setMode = (mode: GameMode) => onChangeConfig({ ...config, mode });
  const setDifficulty = (difficulty: AIDifficulty) => onChangeConfig({ ...config, difficulty });
  const setSide = (playerSide: PlayerSideChoice) => onChangeConfig({ ...config, playerSide });
  const setTime = (timeControl: TimeControlKey) => onChangeConfig({ ...config, timeControl });
  const setTheme = (boardTheme: BoardTheme) => onChangeConfig({ ...config, boardTheme });

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-5 sm:p-8 lg:p-10">
      {/* Left/Side Panel leaving 60%+ live 3D board unobstructed */}
      <div className="my-auto w-full max-w-[420px] pointer-events-auto rounded-2xl bg-[#0e1116]/92 border border-[#d4af53]/25 shadow-2xl p-6 sm:p-7">
        {/* Bespoke Brand Emblem & Title */}
        <div className="flex items-center gap-4 mb-5">
          <div className="w-12 h-12 rounded-xl bg-[#1a1f28] border border-[#d4af53]/35 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 40 40" className="w-8 h-8" aria-hidden="true">
              <path
                d="M20 5v5m-2.5-2.5h5M14 33h12l1.5-5.5c2.8-2 4.5-4.8 4.5-8 0-4.2-3-7.5-6.8-7.5-2.2 0-4 1.1-5.2 2.8-1.2-1.7-3-2.8-5.2-2.8-3.8 0-6.8 3.3-6.8 7.5 0 3.2 1.7 6 4.5 8L14 33zm-2 3h16"
                fill="none"
                stroke="#e2bf6b"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-[#f6f1e6] leading-tight">
              หมากรุกสากล 3 มิติ
            </h1>
            <p className="text-xs text-[#b8b0a0] mt-1">
              Royal Staunton · กติกา FIDE สากลครบถ้วน
            </p>
          </div>
        </div>

        <div className="h-px bg-white/10 my-4" />

        {/* Match Setup Controls */}
        <div className="space-y-4 text-sm">
          {/* Mode */}
          <div>
            <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
              รูปแบบการเล่น
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#151922] border border-white/8">
              <button
                type="button"
                onClick={() => setMode('ai')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  config.mode === 'ai'
                    ? 'bg-[#d4af53] text-[#111318]'
                    : 'text-[#c9c3b8] hover:text-white'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>เล่นกับ AI</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('local')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  config.mode === 'local'
                    ? 'bg-[#d4af53] text-[#111318]'
                    : 'text-[#c9c3b8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>เล่น 2 คนบนเครื่อง</span>
              </button>
            </div>
          </div>

          {/* AI Difficulty + Player Color */}
          {config.mode === 'ai' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
                  ระดับความยาก AI
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#151922] border border-white/8">
                  {(
                    [
                      ['beginner', 'ง่าย'],
                      ['intermediate', 'กลาง'],
                      ['grandmaster', 'เซียน'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDifficulty(val)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        config.difficulty === val
                          ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                          : 'text-[#a8a194] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
                  เลือกฝั่งหมาก
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#151922] border border-white/8">
                  {(
                    [
                      ['w', 'ขาว'],
                      ['b', 'ดำ'],
                      ['random', 'สุ่ม'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSide(val)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        config.playerSide === val
                          ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                          : 'text-[#a8a194] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Time Control */}
          <div>
            <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
              นาฬิกาจับเวลา
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#151922] border border-white/8">
              {(Object.keys(TIME_CONTROLS) as TimeControlKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTime(key)}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                    config.timeControl === key
                      ? 'bg-[#2a3140] text-[#f5d27a] border border-[#d4af53]/40'
                      : 'text-[#a8a194] hover:text-white'
                  }`}
                >
                  {TIME_CONTROLS[key].label}
                </button>
              ))}
            </div>
          </div>

          {/* Board Finish Swatches */}
          <div>
            <label className="block text-xs font-medium text-[#b8b0a0] mb-1.5">
              วัสดุกระดาน
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((themeKey) => {
                const t = BOARD_THEMES[themeKey];
                const active = config.boardTheme === themeKey;
                return (
                  <button
                    key={themeKey}
                    type="button"
                    onClick={() => setTheme(themeKey)}
                    className={`flex items-center gap-2 py-2 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#1c222d] border-[#d4af53] text-[#f6f1e6]'
                        : 'bg-[#151922] border-white/8 text-[#a8a194] hover:border-white/20'
                    }`}
                  >
                    <span className="flex w-4 h-4 rounded overflow-hidden shrink-0 border border-white/20">
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchLight }} />
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.swatchDark }} />
                    </span>
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Primary CTA & Resume / Share */}
        <div className="mt-6 space-y-2.5">
          {hasSavedMatch && (
            <button
              type="button"
              onClick={onResumeGame}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-[#1b2434] hover:bg-[#232f44] border border-[#d4af53]/55 text-[#f7da86] font-semibold text-sm transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>เล่นต่อจากที่ค้างไว้ ({savedMovesCount} ตา)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onStartGame}
            className="w-full flex items-center justify-center gap-2.5 py-3.5 px-6 rounded-xl bg-[#d4af53] hover:bg-[#e1be64] active:scale-[0.99] text-[#111318] font-bold text-base transition-all shadow-lg cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{hasSavedMatch ? 'เริ่มเกมใหม่' : 'เริ่มเกม'}</span>
          </button>

          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onCopyAppLink();
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151922] hover:bg-[#1d2330] border border-white/10 text-xs font-medium text-[#d7d1c5] transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#34d399]" />
                  <span className="text-[#34d399]">คัดลอกลิ้งแล้ว</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-[#d4af53]" />
                  <span>คัดลอกลิ้งเข้าเล่น</span>
                </>
              )}
            </button>
            <PWAInstallButton />
          </div>
        </div>

        <p className="mt-3 text-[11px] text-[#9b9488] text-center">
          Enter เริ่มเกม · ลากเมาส์หมุนกระดาน 360° · สกอร์ลซูม
        </p>
      </div>

      {/* Subtle bottom control hint bar */}
      <div className="hidden sm:flex items-center justify-center">
        <div className="px-4 py-1.5 rounded-lg bg-[#0e1116]/85 border border-white/10 text-xs text-[#b8b0a0]">
          คลิกหมากเพื่อเดิน · ลากเพื่อหมุนมุมกล้อง · สกอร์ลเพื่อซูม · กด H ซ่อน/แสดงแผงควบคุม
        </div>
      </div>
    </div>
  );
}
