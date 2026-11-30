import { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`flex items-center justify-center gap-1.5 rounded-xl bg-[#1a202c] hover:bg-[#242c3c] border border-[#d4af53]/40 text-xs font-semibold text-[#f5d27a] transition-colors whitespace-nowrap cursor-pointer ${
          compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
        }`}
        title="ติดตั้งเป็นเว็บแอปบนอุปกรณ์"
      >
        <Download className="w-3.5 h-3.5" />
        <span>ติดตั้งแอป</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center justify-center gap-1.5 rounded-xl bg-[#1a202c] hover:bg-[#242c3c] border border-white/15 text-xs font-medium text-[#e9e3d7] transition-colors whitespace-nowrap cursor-pointer ${
            compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-[#d4af53]" />
          <span>เพิ่มลงหน้าจอโฮม</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#11151d] border border-[#d4af53]/40 p-6 shadow-2xl">
              <h3 className="text-base font-bold text-[#f6f1e6]">
                ติดตั้งบน iPhone / iPad
              </h3>
              <p className="mt-2.5 text-xs text-[#c5beb2] leading-relaxed">
                1. แตะปุ่ม <strong className="text-white">แชร์ (Share)</strong> ในแถบเครื่องมือ Safari
                <br />
                2. เลื่อนลงแล้วเลือก <strong className="text-white">เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#d4af53] py-2 text-xs font-bold text-[#111318] cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-xl bg-[#1b1610] border border-[#f59e0b]/45 px-3.5 py-1.5 text-xs font-medium text-[#fde68a] shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-[#f59e0b]" />
      <span>โหมดออฟไลน์ — เล่นต่อได้ตามปกติจากแคชในเครื่อง</span>
    </div>
  );
}
