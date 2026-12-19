import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Copy, Check, PhoneOff, LayoutGrid } from 'lucide-react';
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
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Transparent canvas for frameless floating HUD
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    try {
      const theme = localStorage.getItem('jubaodesk_theme') === 'dark' ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', theme === 'dark');
    } catch {
      // ignore
    }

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
    }, 280);
  };

  const handleExpand = async () => {
    if (!collapsed) return;
    await window.jubaodesk.hudSetCollapsed(false);
    setCollapsed(false);
  };

  const handleCopy = async () => {
    if (!session) return;
    await window.jubaodesk.copy(session.remoteId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const modeLabel = session?.mode === 'file' ? '文件传输' : session?.mode === 'view' ? '仅查看' : '远程桌面';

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
            title="展开 JubaoDesk 远程连接悬浮窗"
            className="group flex h-[76px] w-[34px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-l-2xl border border-r-0 border-blue-200/90 bg-white/95 text-blue-600 shadow-[-6px_8px_24px_rgba(15,23,42,0.18)] backdrop-blur-xl transition-colors hover:bg-blue-50 dark:border-sky-400/35 dark:bg-[#11192B]/95 dark:text-sky-300 dark:hover:bg-[#162544]"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          </motion.button>
        ) : (
          <motion.div
            key="hud-panel"
            initial={{ x: 310, opacity: 0.4 }}
            animate={{ x: isSlidingOut ? 310 : 0, opacity: isSlidingOut ? 0.35 : 1 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }}
            className="flex h-[96px] w-[332px] items-stretch overflow-hidden rounded-l-2xl border border-r-0 border-slate-200/95 bg-white/95 shadow-[-10px_14px_34px_rgba(15,23,42,0.2)] backdrop-blur-xl dark:border-white/12 dark:bg-[#11192B]/95 dark:shadow-[-12px_16px_38px_rgba(0,0,0,0.55)]"
          >
            {/* Main Session Info & Controls */}
            <div className="flex flex-1 flex-col justify-between px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <BrandMark size={20} />
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <span className="truncate text-[12.5px] font-bold text-slate-900 dark:text-white">
                    {session?.alias || (session ? formatDeviceId(session.remoteId) : '正在连接...')}
                  </span>
                </div>
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-blue-700 dark:bg-[#162544] dark:text-sky-300">
                  {elapsed}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    {modeLabel}
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {session ? formatDeviceId(session.remoteId) : ''}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleCopy}
                    title="复制对方设备 ID"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/90 bg-slate-50 text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-[#162544] dark:hover:text-sky-300"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.jubaodesk.hudShowMain()}
                    title="打开 JubaoDesk 主界面"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/90 bg-slate-50 text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-[#162544] dark:hover:text-sky-300"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => window.jubaodesk.hudDisconnect()}
                    title="断开当前远程连接"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-500 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-600"
                  >
                    <PhoneOff className="h-3 w-3" />
                    <span>断开</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Edge-Dock Collapse Trigger */}
            <button
              type="button"
              onClick={handleCollapse}
              title="贴边隐藏"
              className="flex w-7 shrink-0 cursor-pointer flex-col items-center justify-center border-l border-slate-200/80 bg-slate-50/90 text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-slate-400 dark:hover:bg-[#162544] dark:hover:text-sky-300"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
