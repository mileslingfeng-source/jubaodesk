import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, PhoneOff, LayoutGrid, ShieldCheck } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { formatDeviceId } from './RemoteView';
import type { ActiveRemoteHudState } from '../types';

function formatElapsed(startedAt: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function SessionHud() {
  const [session, setSession] = useState<ActiveRemoteHudState | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [isSlidingOut, setIsSlidingOut] = useState(false);
  const [elapsed, setElapsed] = useState('00:00');

  useEffect(() => {
    // 100% transparent root canvas for frameless floating HUD
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const rootEl = document.getElementById('root');
    if (rootEl) rootEl.style.background = 'transparent';

    const fetchState = () => {
      window.jubaodesk
        .hudGetState()
        .then((st) => {
          if (st) {
            setSession(st);
            setElapsed(formatElapsed(st.startedAt));
          }
        })
        .catch(() => {});
    };
    fetchState();
    const off = window.jubaodesk.onHudState?.((st) => {
      setSession(st);
      setElapsed(formatElapsed(st.startedAt));
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => {
      setElapsed(formatElapsed(session.startedAt));
    }, 1000);
    return () => clearInterval(t);
  }, [session]);

  const handleCollapse = () => {
    if (collapsed || isSlidingOut) return;
    setIsSlidingOut(true);
    setTimeout(async () => {
      setCollapsed(true);
      setIsSlidingOut(false);
      await window.jubaodesk.hudSetCollapsed(true);
    }, 260);
  };

  const handleExpand = async () => {
    if (!collapsed) return;
    await window.jubaodesk.hudSetCollapsed(false);
    setCollapsed(false);
  };

  return (
    <div className="flex h-screen w-screen items-center justify-end overflow-hidden bg-transparent select-none">
      <AnimatePresence mode="wait" initial={false}>
        {collapsed ? (
          <motion.button
            key="hud-handle"
            type="button"
            initial={{ x: 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            whileHover={{ x: -3 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            onClick={handleExpand}
            title="展开远程受控悬浮窗"
            className="group flex h-[74px] w-[32px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-l-2xl border border-r-0 border-white/25 bg-slate-950/30 text-white shadow-[-4px_6px_20px_rgba(0,0,0,0.22)] backdrop-blur-md transition-colors hover:bg-slate-950/45"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <ChevronLeft className="h-4 w-4 drop-shadow transition-transform group-hover:-translate-x-0.5" />
          </motion.button>
        ) : (
          <motion.div
            key="hud-panel"
            initial={{ x: 310, opacity: 0.2 }}
            animate={{ x: isSlidingOut ? 310 : 0, opacity: isSlidingOut ? 0.2 : 1 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }}
            className="flex h-[90px] w-[328px] items-stretch overflow-hidden rounded-l-2xl border border-r-0 border-white/25 bg-slate-950/28 text-white shadow-[-8px_12px_30px_rgba(0,0,0,0.24)] backdrop-blur-md"
          >
            {/* Left Edge-Dock Collapse Trigger (on the LEFT side of the floating HUD) */}
            <button
              type="button"
              onClick={handleCollapse}
              title="贴边隐藏"
              className="flex w-7 shrink-0 cursor-pointer flex-col items-center justify-center border-r border-white/15 bg-white/[0.06] text-white/80 transition-colors hover:bg-white/[0.16] hover:text-white"
            >
              <ChevronRight className="h-4 w-4 drop-shadow" />
            </button>

            {/* Transparent Main Session Info & Controls (Controlled Side Only) */}
            <div className="flex flex-1 flex-col justify-between px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <BrandMark size={19} />
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                  </span>
                  <span className="truncate text-[12.5px] font-semibold tracking-tight text-white drop-shadow-xs">
                    {session?.alias || '正在被远程控制'}
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-white">
                  {elapsed}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] text-white/85">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                    <ShieldCheck className="h-3 w-3" />
                    安全受控中
                  </span>
                  {session?.remoteId && (
                    <span className="font-mono text-[10.5px] text-white/75">{formatDeviceId(session.remoteId)}</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => window.jubaodesk.hudShowMain()}
                    title="打开 JubaoDesk 主界面"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white/90 transition-colors hover:bg-white/20 hover:text-white"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => window.jubaodesk.hudDisconnect()}
                    title="立即断开远程控制"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-500/90 px-2.5 text-[11px] font-semibold text-white shadow-xs transition-colors hover:bg-rose-500"
                  >
                    <PhoneOff className="h-3 w-3" />
                    <span>断开</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
