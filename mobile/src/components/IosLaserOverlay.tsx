import React, { useEffect, useRef, useState } from 'react';
import { JubaoDeskIosHost } from 'jubaodesk-ios-host';
import { detectMobilePlatform } from '../lib/hostIdentity';

export const IosLaserOverlay: React.FC = () => {
  const isIos = detectMobilePlatform() === 'ios';
  const [dot, setDot] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0.5,
    y: 0.5,
    visible: false,
  });
  const fadeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isIos) return;
    let removeHandle: (() => void) | null = null;

    JubaoDeskIosHost.addListener('pointerHint', (ev) => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
      if (!ev.active) {
        setDot((prev) => ({ ...prev, visible: false }));
        return;
      }
      const x = Math.max(0, Math.min(1, Number(ev.x) || 0.5));
      const y = Math.max(0, Math.min(1, Number(ev.y) || 0.5));
      setDot({ x, y, visible: true });
      fadeTimerRef.current = window.setTimeout(() => {
        fadeTimerRef.current = null;
        setDot((prev) => ({ ...prev, visible: false }));
      }, 3000);
    })
      .then((handle) => {
        removeHandle = () => {
          handle.remove().catch(() => {});
        };
      })
      .catch(() => {});

    return () => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
      }
      removeHandle?.();
    };
  }, [isIos]);

  if (!isIos || !dot.visible) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-75"
        style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }}
      >
        <span className="absolute -inset-4 animate-ping rounded-full bg-rose-500/45" />
        <span className="relative block h-6 w-6 rounded-full border-2 border-white bg-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.95)]" />
      </div>
    </div>
  );
};
