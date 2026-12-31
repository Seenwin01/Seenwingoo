import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Gamepad2,
  MapPin,
  Play,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import {
  SONGWAT_ATTRIBUTION,
  SONGWAT_LANDMARKS,
  SONGWAT_STATIONS,
  type SongWatStation,
} from '../data/songwatMapData.ts';
import {
  SongWatSceneController,
  type SongWatQuality,
} from '../three/SongWatSceneController.ts';

interface SongWatHub3DProps {
  muted: boolean;
  onToggleMute: () => void;
  onSelectStation: (station: SongWatStation) => void;
  onBackToMenu: () => void;
}

export function SongWatHub3D({
  muted,
  onToggleMute,
  onSelectStation,
  onBackToMenu,
}: SongWatHub3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<SongWatSceneController | null>(null);
  const onSelectRef = useRef(onSelectStation);
  onSelectRef.current = onSelectStation;

  const [nearby, setNearby] = useState<SongWatStation | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quality, setQuality] = useState<SongWatQuality>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'low' : 'high'
  );
  const [contextLost, setContextLost] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [padActive, setPadActive] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let ctrl: SongWatSceneController | null = null;
    try {
      ctrl = new SongWatSceneController(
        mount,
        {
          onNearbyStationChange: (st) => setNearby(st),
          onStationClick: (st) => onSelectRef.current(st),
          onStepSound: () => soundEngine.playFootstep(),
          onWebGLContextLost: () => setContextLost(true),
          onWebGLContextRestored: () => setContextLost(false),
        },
        quality
      );
      controllerRef.current = ctrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถสร้างฉาก 3 มิติได้';
      console.error('SongWatSceneController init error:', err);
      setInitError(msg);
    }
    return () => {
      ctrl?.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setQuality(quality);
  }, [quality]);

  const warpToStation = (st: SongWatStation) => {
    // Land cleanly 3.2m south-west beside the table so the explorer faces it
    controllerRef.current?.warpTo(st.x - 2.6, st.z + 2.4);
    setDrawerOpen(false);
    soundEngine.playSelect();
  };

  const warpToLandmark = (x: number, z: number) => {
    controllerRef.current?.warpTo(x - 6, z + 10);
    setDrawerOpen(false);
    soundEngine.playSelect();
  };

  const setDir = (dx: number, dz: number) => {
    controllerRef.current?.setVirtualInput(dx, dz);
    setPadActive(dx === 0 && dz === 0 ? null : { x: dx, y: dz });
  };

  return (
    <div className="fixed inset-0 z-30 select-none overflow-hidden bg-[#e6d6c1]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 z-0 touch-none" />

      {/* Minimal Top-Left Title & Return Button */}
      <div
        className="pointer-events-none fixed left-3 top-3 z-20 flex items-center gap-2"
        style={{
          paddingLeft: 'env(safe-area-inset-left)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <button
          type="button"
          onClick={onBackToMenu}
          className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#d4af53]/40 bg-[#12161f]/90 px-3 py-2 text-xs font-semibold text-[#f5efe2] shadow-lg transition-colors hover:bg-[#1c2331] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#d4af53]" />
          <span>เมนูหลัก</span>
        </button>

        <div className="rounded-xl border border-white/15 bg-[#12161f]/88 px-3 py-1.5 text-left shadow-lg">
          <div className="text-xs font-bold leading-tight text-[#f6f1e6]">
            ถนนทรงวาด 3D · ลานเกมเมืองจริง
          </div>
          <div className="text-[10px] leading-tight text-[#cabfa9]">
            คลิกพื้นเพื่อเดิน · แตะโต๊ะเพื่อเข้าเล่น
          </div>
        </div>
      </div>

      {/* Slim Right-Edge Quick Rail */}
      <div
        className="pointer-events-auto fixed right-3 top-3 z-20 flex flex-col items-end gap-2"
        style={{
          paddingRight: 'env(safe-area-inset-right)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((p) => !p)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-lg transition-colors cursor-pointer ${
              drawerOpen
                ? 'border-[#d4af53] bg-[#d4af53] text-[#111318]'
                : 'border-white/15 bg-[#12161f]/90 text-[#f5efe2] hover:bg-[#1c2331]'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">วาร์ปจุดสำคัญ</span>
            {drawerOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}
              title="สลับคุณภาพกราฟิก"
              className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#12161f]/90 px-2.5 py-2 text-[11px] font-semibold text-[#e6dfd1] shadow-lg hover:bg-[#1c2331] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#d4af53]" />
              <span>{quality === 'high' ? 'ภาพสวย' : 'ลื่น'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-[#12161f]/90 text-[#f5efe2] shadow-lg hover:bg-[#1c2331] cursor-pointer"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[#f87171]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#d4af53]" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Quick-Warp Drawer */}
        {drawerOpen && (
          <div className="w-60 max-h-[70dvh] overflow-y-auto thin-scroll rounded-2xl border border-[#d4af53]/30 bg-[#12161f]/95 p-3 shadow-2xl space-y-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[#d4af53]">
                <Gamepad2 className="h-3.5 w-3.5" />
                <span>โต๊ะเกมบนถนนทรงวาด</span>
              </div>
              <div className="space-y-1">
                {SONGWAT_STATIONS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSelectStation(st)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#1b2130] px-2.5 py-1.5 text-left transition-colors hover:border-[#d4af53]/60 hover:bg-[#232b3e] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#f6f1e6]">
                        {st.labelTh}
                      </div>
                      <div className="truncate text-[10px] text-[#a9a091]">
                        {st.subtitleTh}
                      </div>
                    </div>
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: st.accentHex }}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[#8fd3f4]">
                <MapPin className="h-3.5 w-3.5" />
                <span>เดินไปจุดเช็กอินจริง</span>
              </div>
              <div className="space-y-1">
                {SONGWAT_LANDMARKS.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => warpToLandmark(lm.x, lm.z)}
                    className="w-full rounded-lg border border-white/8 bg-[#171c27] px-2.5 py-1.5 text-left text-xs text-[#e5dece] hover:border-white/25 hover:bg-[#202736] cursor-pointer"
                  >
                    <div className="font-semibold truncate">{lm.nameTh}</div>
                    <div className="text-[10px] text-[#9b9384] truncate">{lm.nameEn}</div>
                  </button>
                ))}
                {SONGWAT_STATIONS.slice(0, 2).map((st) => (
                  <button
                    key={`walk_${st.id}`}
                    type="button"
                    onClick={() => warpToStation(st)}
                    className="w-full rounded-lg border border-white/8 bg-[#171c27] px-2.5 py-1 text-left text-[11px] text-[#d9cfb9] hover:border-[#d4af53]/40 cursor-pointer"
                  >
                    วาร์ปหน้าโต๊ะ {st.labelTh}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Touch Directional Pad */}
      <div
        className="pointer-events-auto fixed bottom-4 left-4 z-20 grid grid-cols-3 gap-1 lg:hidden"
        style={{
          paddingLeft: 'env(safe-area-inset-left)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div />
        <button
          type="button"
          onPointerDown={() => setDir(0, -1)}
          onPointerUp={() => setDir(0, 0)}
          onPointerLeave={() => setDir(0, 0)}
          onPointerCancel={() => setDir(0, 0)}
          className={`flex h-11 w-11 items-center justify-center rounded-xl border text-base font-bold shadow ${
            padActive?.y === -1
              ? 'border-[#d4af53] bg-[#d4af53] text-[#111318]'
              : 'border-white/15 bg-[#12161f]/82 text-[#f5efe2]'
          }`}
          aria-label="เดินไปข้างหน้า"
        >
          ▲
        </button>
        <div />
        <button
          type="button"
          onPointerDown={() => setDir(-1, 0)}
          onPointerUp={() => setDir(0, 0)}
          onPointerLeave={() => setDir(0, 0)}
          onPointerCancel={() => setDir(0, 0)}
          className={`flex h-11 w-11 items-center justify-center rounded-xl border text-base font-bold shadow ${
            padActive?.x === -1
              ? 'border-[#d4af53] bg-[#d4af53] text-[#111318]'
              : 'border-white/15 bg-[#12161f]/82 text-[#f5efe2]'
          }`}
          aria-label="เดินไปทางซ้าย"
        >
          ◀
        </button>
        <button
          type="button"
          onPointerDown={() => setDir(0, 1)}
          onPointerUp={() => setDir(0, 0)}
          onPointerLeave={() => setDir(0, 0)}
          onPointerCancel={() => setDir(0, 0)}
          className={`flex h-11 w-11 items-center justify-center rounded-xl border text-base font-bold shadow ${
            padActive?.y === 1
              ? 'border-[#d4af53] bg-[#d4af53] text-[#111318]'
              : 'border-white/15 bg-[#12161f]/82 text-[#f5efe2]'
          }`}
          aria-label="เดินถอยหลัง"
        >
          ▼
        </button>
        <button
          type="button"
          onPointerDown={() => setDir(1, 0)}
          onPointerUp={() => setDir(0, 0)}
          onPointerLeave={() => setDir(0, 0)}
          onPointerCancel={() => setDir(0, 0)}
          className={`flex h-11 w-11 items-center justify-center rounded-xl border text-base font-bold shadow ${
            padActive?.x === 1
              ? 'border-[#d4af53] bg-[#d4af53] text-[#111318]'
              : 'border-white/15 bg-[#12161f]/82 text-[#f5efe2]'
          }`}
          aria-label="เดินไปทางขวา"
        >
          ▶
        </button>
      </div>

      {/* Nearby Station Action CTA */}
      {nearby && (
        <div
          className="pointer-events-auto fixed bottom-5 left-1/2 z-20 -translate-x-1/2"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <button
            type="button"
            onClick={() => onSelectStation(nearby)}
            className="flex items-center gap-2.5 rounded-2xl border border-[#f5d27a] bg-[#12161f]/95 px-5 py-3 text-sm font-bold text-[#f8f2e4] shadow-2xl transition-transform hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#111318]"
              style={{ backgroundColor: nearby.accentHex }}
            >
              <Play className="h-4 w-4 fill-current" />
            </span>
            <div className="text-left leading-tight">
              <div>เล่น {nearby.labelTh}</div>
              <div className="text-[10px] font-normal text-[#c8bea9]">
                {nearby.subtitleTh} · กด E หรือแตะ
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Keyboard hint on desktop when not near a table */}
      {!nearby && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-10 hidden -translate-x-1/2 rounded-lg border border-white/10 bg-[#12161f]/78 px-3.5 py-1.5 text-[11px] text-[#e0d8c6] lg:block">
          WASD / ลูกศร เดิน · คลิกพื้นเดินอัตโนมัติ · ลากเมาส์หมุนกล้อง · คลิกโต๊ะเพื่อเข้าเล่น
        </div>
      )}

      {/* Mandatory OpenStreetMap Attribution */}
      <div
        className="pointer-events-none fixed bottom-2.5 right-3 z-20 rounded-md bg-[#12161f]/78 px-2 py-0.5 text-[10px] text-[#d9d0be]"
        style={{
          paddingRight: 'env(safe-area-inset-right)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        แผนที่ {SONGWAT_ATTRIBUTION}
      </div>

      {/* WebGL Context Lost / Init Error Guard */}
      {(contextLost || initError) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#12161f]/95 p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-white/15 bg-[#19202d] p-5 space-y-3">
            <div className="text-sm font-bold text-[#f6f1e6]">
              {initError ? 'เปิดฉาก 3 มิติไม่สำเร็จ' : 'หน่วยความจำกราฟิกเต็มชั่วคราว'}
            </div>
            {initError && (
              <div className="text-[11px] text-[#cbbda4] break-words">
                {initError}
              </div>
            )}
            <button
              type="button"
              onClick={onBackToMenu}
              className="rounded-xl bg-[#d4af53] px-4 py-2 text-xs font-bold text-[#111318] cursor-pointer"
            >
              กลับเมนูหลัก
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
